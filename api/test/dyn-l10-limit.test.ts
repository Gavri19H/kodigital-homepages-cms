import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { addSite, createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const host = "payment-limit.example";
const siteOrigin = "https://" + host;
const returnPath = "paypro/return";
const paymentRoutes = ["prepare", "stripe/intent", "stripe/finalize", "stripe/one-tap", "paypro/mint", "paypro/completed", "paypro/technical-failure"];
const ip = "203.0.113.24";
const otherIp = "2001:db8::81";
let sqlite: SqliteDb;
let env: Env;
let limiter: { limit: ReturnType<typeof vi.fn<(options: RateLimitOptions) => Promise<RateLimitOutcome>>> };

/** Behaves like the local simulator of Cloudflare's simple rate limit: a count per key in the current period. */
function nativeLimiter(limit = 30) {
  const hits = new Map<string, number>();
  return { limit: vi.fn(async ({ key }: RateLimitOptions): Promise<RateLimitOutcome> => {
    const used = hits.get(key) ?? 0;
    if (used >= limit) return { success: false };
    hits.set(key, used + 1);
    return { success: true };
  }) };
}

beforeEach(async () => {
  sqlite = createDb("0090");
  limiter = nativeLimiter();
  env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "payment-limit-fixture", PAY_RATE_LIMIT: limiter };
  addSite(sqlite, "payment-limit", "Payment limit", "health");
  await env.DB.prepare("INSERT INTO domains (site_id, hostname, kind, is_primary, status) VALUES (?, ?, ?, ?, ?)")
    .bind("payment-limit", host, "canonical", 1, "active").run();
  vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 7, 10, 0, 45));
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected outbound request"); }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sqlite.close();
});

function request(route: string, { address = ip, method = "POST", origin = siteOrigin, forwarded = ip }: {
  address?: string | null; method?: string; origin?: string | null; forwarded?: string;
} = {}) {
  const headers = new Headers({ "X-Forwarded-For": forwarded, "Content-Type": "application/json" });
  if (address !== null) headers.set("CF-Connecting-IP", address);
  if (origin !== null) headers.set("Origin", origin);
  return leadgenPublicRouter.request(siteOrigin + "/lg/dyn/pay/" + route, {
    method, body: method === "POST" ? "{}" : undefined,
    headers,
  }, env);
}

it.each(paymentRoutes)("requires the exact tenant Origin on POST %s before counting the request", async route => {
  for (const origin of [null, "null", "*", "https://*.example", "http://" + host, siteOrigin + ":8443", siteOrigin + ".other.example"]) {
    const denied = await request(route, { origin });
    expect(denied.status).toBe(403);
    expect(denied.headers.get("Cache-Control")).toBe("no-store");
    expect(await denied.json()).toEqual({ error: {
      code: "ORIGIN_FORBIDDEN", message: "Checkout isn't available right now. Please refresh the page and try again in a moment.",
    } });
  }
  expect(limiter.limit).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("shares thirty POSTs across routes and exempts the cross-site return from the Origin check", async () => {
  const storeOrigin = "https://store.payproglobal.com";
  for (let call = 0; call < 15; call++) {
    expect((await request("prepare")).status).toBe(400);
    expect((await request(returnPath, { origin: storeOrigin })).status).toBe(303);
    expect((await request(returnPath, { method: "GET", origin: null })).status).toBe(303);
  }
  for (const route of [...paymentRoutes, returnPath]) {
    const blocked = await request(route + "?retry=1", { forwarded: otherIp });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Cache-Control")).toBe("no-store");
    expect(blocked.headers.get("Retry-After")).toBeNull();
    expect(await blocked.json()).toEqual({ error: {
      code: "RATE_LIMIT_EXCEEDED", message: "Too many payment attempts. Please wait a minute and try again.",
    } });
  }
  expect((await request(returnPath, { method: "GET" })).status).toBe(303);
  expect((await request("prepare", { origin: null })).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});

it("allows finalize after thirty regular price reads from the same IP", async () => {
  for (let call = 0; call < 30; call++) {
    expect((await request("regular-prices")).status).toBe(400);
  }
  expect(limiter.limit).toHaveBeenCalledTimes(30);
  expect(limiter.limit).toHaveBeenLastCalledWith({ key: "prices:" + ip });
  expect((await request("stripe/finalize")).status).toBe(400);
  expect(limiter.limit).toHaveBeenLastCalledWith({ key: ip });
});

it("admits thirty concurrent POSTs for one IP and keeps a second IP independent", async () => {
  const responses = await Promise.all(Array.from({ length: 34 }, () => request(returnPath)));
  expect(responses.filter(res => res.status === 303)).toHaveLength(30);
  expect(responses.filter(res => res.status === 429)).toHaveLength(4);
  expect((await request(returnPath, { address: otherIp })).status).toBe(303);
  expect((await request("stripe/one-tap")).status).toBe(429);
});

it("keys the binding only on the raw cf-connecting-ip value", async () => {
  await request("prepare", { forwarded: otherIp });
  expect(limiter.limit.mock.calls).toEqual([[{ key: ip }]]);
});

it("allows a missing or blank edge IP, logs it, and ignores forwarded addresses", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const address of [null, " "]) {
    expect((await request(returnPath, { address, forwarded: otherIp })).status).toBe(303);
  }
  expect(limiter.limit).not.toHaveBeenCalled();
  expect(log.mock.calls).toEqual([["RATELIMIT_UNAVAILABLE reason=ip-missing"], ["RATELIMIT_UNAVAILABLE reason=ip-missing"]]);
});

it("allows payment handlers to run and logs a reason when the binding is absent or the limiter fails", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  limiter.limit.mockRejectedValueOnce(new Error("private limiter detail"));
  expect((await request(returnPath)).status).toBe(303);
  limiter.limit.mockResolvedValueOnce({} as RateLimitOutcome);
  expect((await request(returnPath)).status).toBe(303);
  env.PAY_RATE_LIMIT = { limit: "not a function" } as unknown as RateLimit;
  expect((await request(returnPath)).status).toBe(303);
  env.PAY_RATE_LIMIT = undefined;
  expect((await request(returnPath)).status).toBe(303);
  expect(log.mock.calls).toEqual([
    ["RATELIMIT_UNAVAILABLE reason=limiter-error"], ["RATELIMIT_UNAVAILABLE reason=limiter-error"],
    ["RATELIMIT_UNAVAILABLE reason=binding-absent"], ["RATELIMIT_UNAVAILABLE reason=binding-absent"],
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it("declares PAY_RATE_LIMIT at 30 per 60 s in every wrangler environment, like the live payment Worker", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const blocks = Array.from(toml.matchAll(/\[\[((?:env\.\w+\.)?)ratelimits\]\]\nname = "PAY_RATE_LIMIT"\nnamespace_id = "(\d+)"\nsimple = \{ limit = (\d+), period = (\d+) \}/g),
    m => ({ scope: m[1], namespace: m[2], limit: m[3], period: m[4] }));
  expect(blocks.map(b => b.scope).sort()).toEqual(["", "env.perfstage.", "env.production.", "env.staging."]);
  expect(blocks.every(b => b.limit === "30" && b.period === "60")).toBe(true);
  const namespaces = Array.from(toml.matchAll(/namespace_id = "(\d+)"/g), m => m[1]);
  expect(new Set(namespaces).size).toBe(namespaces.length);
});
