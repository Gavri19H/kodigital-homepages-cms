import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { postDynAlert } from "../src/admin/leadgen/dynamic/slack";
import { registerDynAdminPage } from "../src/admin/leadgen/dynamic/slots";
import { branding, leadgenPageShell, type AdminEnv } from "../src/admin/leadgen/ui";
import * as fingerprints from "../src/edge/fingerprint-cron";
import * as edge from "../src/edge/public-change";
import * as speed from "../src/edge/speed-alarms";
import worker from "../src/index";
import { mintPublicId } from "../src/leadgen/ids";
import * as revenue from "../src/leadgen/revenue-recon";
import * as dynamic from "../src/public/leadgen/dynamic";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as registry from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const env = buildEnv(makeFakeDb().db);
const api = "/api/admin/leadgen/dyn";
const ui = "/admin/leadgen/dyn";

// spec modules register lanes at import since L3-17/L3-20 std() (L1-INT3-1)
beforeEach(() => registry.__resetDynamicRegistryForTests());

afterEach(() => {
  registry.__resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("dynamic admin mounts", () => {
  it("registers before dispatch and passes named parameters, query, body and Worker context", async () => {
    const { ctx } = ctxCapture();
    const ensure = vi.spyOn(dynamic, "ensureDynamicRegistered");
    vi.spyOn(foundation, "register").mockImplementation(() => {
      registry.registerDynAdminRoute({
        lane: "f", method: "PATCH", path: "quotes/:id/connectors/:name",
        async handler(c) {
          expect(c.env).toBe(env);
          expect(c.executionCtx).toBe(ctx);
          return c.json({
            params: c.req.param(), name: c.req.param("name"), version: c.req.query("version"),
            body: await c.req.json(),
          });
        },
      });
    });
    const res = await admin.request(`${api}/quotes/27/connectors/a%2Fb?version=2`, {
      method: "PATCH", body: JSON.stringify({ enabled: false }),
    }, env, ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ params: { id: "27", name: "a/b" }, name: "a/b", version: "2", body: { enabled: false } });
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(ensure).toHaveBeenCalledTimes(1);
  });

  it("selects by verb and gives static segments precedence regardless of registration order", async () => {
    registry.registerDynAdminRoute({ lane: "f", method: "GET", path: "offers/:id", handler: async c => c.text("by id") });
    const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
    for (const method of methods) {
      registry.registerDynAdminRoute({ lane: "f", method, path: "offers/new", handler: async c => c.text(method) });
    }
    for (const method of methods) {
      const res = await admin.request(`${api}/offers/new`, { method }, env);
      expect(await res.text()).toBe(method);
    }
  });

  it("awaits one purge per enabled site for the quote returned by publicChange", async () => {
    const db = createDb();
    try {
      const bindings = sqliteEnv(db);
      const { ctx } = ctxCapture();
      const publicId = mintPublicId("quote");
      const quote = db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
        VALUES (?, ?, 'Life quote', 'quote_funnel', '["life"]', 'active')`);
      quote.run(27, publicId);
      quote.run(28, mintPublicId("quote"));
      const activation = db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, ?, ?)");
      activation.run("site-a", 27, 1);
      activation.run("site-b", 27, 1);
      activation.run("disabled", 27, 0);
      activation.run("other-quote", 28, 1);

      const completed: string[] = [];
      const purge = vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => {
        await new Promise<void>(resolve => setImmediate(resolve));
        completed.push(siteId);
        return { site_id: siteId, cache_keys_deleted: 0 };
      });
      registry.registerDynAdminRoute({
        lane: "f", method: "POST", path: "quotes/:id/settings",
        handler: async c => c.json({ saved: true }, 201),
        publicChange: { quoteId: async c => Number(c.req.param("id")) },
      });

      const res = await admin.request(`${api}/quotes/27/settings`, { method: "POST" }, bindings, ctx);
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ saved: true });
      expect(purge).toHaveBeenCalledTimes(2);
      expect(completed.sort()).toEqual(["site-a", "site-b"]);
      for (const siteId of completed) expect(purge).toHaveBeenCalledWith(bindings, siteId, publicId, ctx);
    } finally {
      db.close();
    }
  });

  it("skips quote lookup and purging for a write without publicChange", async () => {
    const lookup = vi.spyOn(env.DB, "prepare");
    const purge = vi.spyOn(invalidation, "invalidateOnQuoteActivation");
    registry.registerDynAdminRoute({
      lane: "f", method: "POST", path: "preview", handler: async c => c.text("preview"),
    });
    const res = await admin.request(`${api}/preview`, { method: "POST" }, env);
    expect(res.status).toBe(200);
    expect(lookup).not.toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
  });

  it("returns a route's 4xx without resolving its public change or purging", async () => {
    const quoteId = vi.fn(async () => 27);
    const purge = vi.spyOn(invalidation, "invalidateOnQuoteActivation");
    registry.registerDynAdminRoute({
      lane: "f", method: "PATCH", path: "quotes/:id/settings", publicChange: { quoteId },
      handler: async c => c.json({ error: "Invalid settings" }, 422),
    });
    const res = await admin.request(`${api}/quotes/27/settings`, { method: "PATCH" }, env);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "Invalid settings" });
    expect(quoteId).not.toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
  });

  it("returns the API's JSON 404 for an unknown path or method", async () => {
    registry.registerDynAdminRoute({ lane: "f", method: "POST", path: "jobs/:id", handler: async c => c.text("job") });
    for (const [method, path] of [["POST", "jobs"], ["POST", "jobs/1/extra"], ["GET", "jobs/1"]] as const) {
      const res = await admin.request(`${api}/${path}`, { method }, env);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: expect.any(String) });
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    }
  });

  it("serves a registered page with the admin identity, layout and response headers", async () => {
    const parent = new Hono<AdminEnv>();
    parent.use("*", (c, next) => {
      c.set("access", { mode: "identity", email: "editor@example.test", claims: {} });
      return next();
    });
    parent.route("/", admin);
    vi.spyOn(foundation, "register").mockImplementation(() => registerDynAdminPage({
      lane: "f", path: "products/:id/edit", title: "Product offers",
      async render(c) {
        return c.html(leadgenPageShell({ ...branding(c), activePath: c.req.path, content: `Product ${c.req.param("id")}` }));
      },
    }));
    const res = await parent.request(`${ui}/products/17/edit`, {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const html = await res.text();
    expect(html).toContain("Product 17");
    expect(html).toContain("editor@example.test");
  });

  it("uses the existing page 404 and gates both mounts before dispatch", async () => {
    const page = vi.fn(async () => new Response("page"));
    registerDynAdminPage({ lane: "f", path: "known", title: "Known", render: page });
    registry.registerDynAdminRoute({ lane: "f", method: "GET", path: "known", handler: page });
    const path = `${ui}/missing`;
    const res = await worker.request(path, {}, env);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not Found", path });
    for (const prefix of [api, ui]) {
      const blocked = await worker.request(`${prefix}/known`, {}, { ...env, DEV_BYPASS_AUTH: "false" });
      expect(blocked.status).toBe(401);
    }
    expect(page).not.toHaveBeenCalled();
  });
});

const scheduledTime = Date.UTC(2026, 11, 7, 12, 1);
function tick(bindings = env, ctx = ctxCapture().ctx) {
  return worker.scheduled({ scheduledTime, cron: "* * * * *", noRetry() {} }, bindings, ctx);
}

describe("dynamic scheduled tasks", () => {
  beforeEach(() => {
    vi.spyOn(fingerprints, "runFingerprintCron").mockResolvedValue(undefined);
  });

  it("gives each task its own waitUntil after existing cron work and logs redacted failures", async () => {
    const bindings = { ...env, LEADGEN_CONFIG_SIGNING_KEY: "fixture-signing-secret" };
    const { ctx } = ctxCapture();
    const waitUntil = vi.spyOn(ctx, "waitUntil");
    const order: string[] = [];
    vi.spyOn(revenue, "runLeadgenRevenueCron").mockImplementation(async () => {
      order.push("revenue");
      return { ship: null, sweep: null, daily_ran: false };
    });
    let existingWaits = 0;
    vi.spyOn(speed, "runSpeedAlarms").mockImplementation(async () => {
      order.push("speed");
      existingWaits = waitUntil.mock.calls.length;
    });
    let finishSlow!: () => void;
    const gate = new Promise<void>(resolve => { finishSlow = resolve; });
    const slow = vi.fn(async () => {
      order.push("slow");
      await gate;
      order.push("finished");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(foundation, "register").mockImplementation(() => {
      registry.registerDynScheduledTask({ lane: "f", name: "slow", run: slow });
      registry.registerDynScheduledTask({ lane: "f", name: "retry-connectors", async run() {
        order.push("rejected");
        throw new Error(`delivery failed for ${bindings.LEADGEN_CONFIG_SIGNING_KEY} at https://example.test/?token=private`);
      } });
      registry.registerDynScheduledTask({ lane: "f", name: "sync-failure", run() {
        order.push("threw");
        throw new Error("invalid response: Bearer private");
      } });
      registry.registerDynScheduledTask({ lane: "f", name: "last", async run() {
        order.push("last");
      } });
    });
    try {
      await tick(bindings, ctx);
      expect(order).toEqual(["revenue", "speed", "slow", "rejected", "threw", "last"]);
      expect(slow).toHaveBeenCalledExactlyOnceWith(bindings, new Date(scheduledTime));
      const tasks = waitUntil.mock.calls.slice(existingWaits).map(([promise]) => promise);
      expect(tasks).toHaveLength(registry.dynScheduledTasks().length);
      await Promise.all(tasks.slice(1));
      expect(error).toHaveBeenCalledWith("[leadgen-dyn] Scheduled task retry-connectors failed: delivery failed for [REDACTED] at [REDACTED]");
      expect(error).toHaveBeenCalledWith("[leadgen-dyn] Scheduled task sync-failure failed: invalid response: [REDACTED]");
      expect(JSON.stringify(error.mock.calls)).not.toMatch(/fixture-signing-secret|private/);
    } finally {
      finishSlow();
      await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
    }
    expect(order.at(-1)).toBe("finished");
  });

  it("makes no task calls with an empty registry and continues the scheduled handler", async () => {
    const run = vi.fn(async () => {});
    registry.registerDynScheduledTask({ lane: "f", name: "previous", run });
    await tick();
    expect(run).toHaveBeenCalledOnce();
    run.mockClear();
    registry.__resetDynamicRegistryForTests();
    registry.registerDynamicLanes([]);
    const next = vi.spyOn(edge, "runEdgePurgeCron").mockResolvedValue(undefined);
    await tick();
    expect(registry.dynScheduledTasks()).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });

  it("skips dynamic registration and tasks on PERFSTAGE", async () => {
    const run = vi.fn(async () => {});
    registry.registerDynScheduledTask({ lane: "f", name: "retry-connectors", run });
    const ensure = vi.spyOn(dynamic, "ensureDynamicRegistered");
    await tick({ ...env, PERFSTAGE: "true" });
    expect(ensure).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("dynamic Slack alerts", () => {
  const bot = { ...env, SLACK_BOT_TOKEN: "test-bot", SLACK_ALERT_CHANNEL: "test-channel" };
  it("posts redacted context to chat.postMessage and preserves the non-sensitive fields", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", send);
    const context = {
      attempt: 0, apiKEY: "private-key", credentials: [{ accessToken: "private-token", destination: "crm" }],
      clientSecret: { nested: "private-secret" }, PaSsWoRd: "private-password",
    };
    expect(await postDynAlert(bot, "Connector failed", context)).toBe(true);
    expect(send).toHaveBeenCalledOnce();
    const [url, init] = send.mock.calls[0]!;
    expect(url).toBe("https://slack.com/api/chat.postMessage");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-bot");
    const body = JSON.parse(String(init?.body));
    expect(body.channel).toBe(bot.SLACK_ALERT_CHANNEL);
    expect(body.text).toContain("Connector failed");
    expect(body.text).not.toContain("private-");
    expect(JSON.parse(body.text.split("\n")[1])).toEqual({
      attempt: 0, apiKEY: "[redacted]", credentials: [{ accessToken: "[redacted]", destination: "crm" }],
      clientSecret: "[redacted]", PaSsWoRd: "[redacted]",
    });
  });

  it("returns false without fetching when either bot binding is missing", async () => {
    const send = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", send);
    for (const missing of ["SLACK_BOT_TOKEN", "SLACK_ALERT_CHANNEL"] as const) {
      expect(await postDynAlert({ ...bot, [missing]: undefined, SLACK_WEBHOOK_URL: "https://webhook.test/" }, "Failed", {})).toBe(false);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("returns false on a Slack rejection or an unserializable context", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: false }));
    vi.stubGlobal("fetch", send);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await postDynAlert(bot, "Failed", {})).toBe(false);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(await postDynAlert(bot, "Failed", circular)).toBe(false);
    expect(send).toHaveBeenCalledOnce();
  });
});
