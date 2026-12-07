import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL12AdminRoutes } from "../src/admin/leadgen/dynamic/l12/flow-routes";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import type { L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { testVisitSecret, verifyTestToken } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import * as invalidation from "../src/public/leadgen/invalidate";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen/dyn/l12";
const quoteId = 27;
const otherId = 28;
const publicId = mintPublicId("quote");
const enabled = [
  { domain: "first.example", slug: "walk" },
  { domain: "root.example", slug: null },
  { domain: "second.example", slug: "join" },
];
type TestLink = {
  token: string;
  expires_at: string;
  links: Array<{ domain: string; slug: string | null; url: string }>;
};

let sqlite: SqliteDb;
let bindings: Env;
let ctx: ExecutionContext;
let completedPurges: string[];

function addQuote(db: SqliteDb, id: number, publicQuoteId: string) {
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'Walk', 'quote_funnel', '[]')`).run(id, publicQuoteId);
}

beforeEach(() => {
  sqlite = createDb("0084");
  bindings = sqliteEnv(sqlite);
  ctx = ctxCapture().ctx;
  addQuote(sqlite, quoteId, publicId);
  addQuote(sqlite, otherId, mintPublicId("quote"));
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, { register: registerL12AdminRoutes }]);
  completedPurges = [];
  vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => {
    await new Promise<void>(resolve => setImmediate(resolve));
    completedPurges.push(siteId);
    return { site_id: siteId, cache_keys_deleted: 0 };
  });
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
  sqlite.close();
});

function request(method: string, route: string, id: string | number, body?: unknown, env = bindings) {
  return admin.request(`${api}/${route}?quote_id=${encodeURIComponent(id)}`, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, env, ctx);
}

function seedSites() {
  const insert = sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, slug, enabled) VALUES (?, ?, ?, ?)");
  for (const [site, owner, slug, on] of [
    ["second", quoteId, "join", 1], ["root", quoteId, null, 1], ["first", quoteId, "walk", 1],
    ["disabled", quoteId, "off", 0], ["other", otherId, "elsewhere", 1],
  ] as const) {
    addSite(sqlite, site, site, "home");
    insert.run(site, owner, slug, on);
  }
}

function addScreen(id: number, name: string, public_id = mintPublicId("section")) {
  sqlite.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, ?, 'quote_funnel', 'life', 'Screen', '{}')`).run(id, public_id, name);
  return { public_id, name };
}

function seedScreens() {
  const paywall = addScreen(1, "Paywall");
  const details = addScreen(2, "Details");
  const entry = addScreen(3, "Welcome");
  const otherVariant = addScreen(4, "Second variant");
  const foreign = addScreen(5, "Other quote");
  sqlite.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (1, ?, ?, 'Walk')")
    .run(mintPublicId("funnel"), quoteId);
  const variant = sqlite.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (?, ?, 1, ?)");
  variant.run(11, mintPublicId("funnel_variant"), "A");
  variant.run(12, mintPublicId("funnel_variant"), "B");
  const place = sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, variant_id, position) VALUES (?, ?, ?, ?)");
  place.run(1, null, 11, 2);
  place.run(2, null, 11, 1);
  place.run(2, null, 12, 2);
  place.run(3, quoteId, null, 0);
  place.run(4, null, 12, 0);
  place.run(5, otherId, null, 0);
  return { screens: [entry, details, paywall, otherVariant], entry, paywall, foreign };
}

function stored(id = quoteId, area = "flow") {
  const row = sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .get(id, area) as { json: string } | undefined;
  return row && JSON.parse(row.json);
}

function withKey(): Env {
  return { ...bindings, LEADGEN_CONFIG_SIGNING_KEY: "local-flow-signing-fixture" };
}

describe("Flow settings through the dynamic admin dispatcher", () => {
  it("reads defaults and lists this quote's screens once, in placement order, with only enabled sites", async () => {
    seedSites();
    const { screens } = seedScreens();
    const res = await request("GET", "flow", publicId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      settings: { v: 1 }, screens, activations: enabled, has_signing_key: false,
    });
  });

  it("inserts and replaces only the selected quote's Flow settings and awaits one purge per enabled site per save", async () => {
    seedSites();
    const { screens, entry, paywall } = seedScreens();
    const insert = sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)");
    insert.run(otherId, "flow", '{"v":1,"codes":true}');
    insert.run(quoteId, "other", '{"keep":true}');
    const initial: L12Settings = { v: 1, remember: { days: 30 }, links: [
      { id: "start", section: entry.public_id, who: "anyone" },
      { id: "pay", section: paywall.public_id, who: "returning" },
    ] };
    for (const [id, settings] of [[publicId, initial], [quoteId, { v: 1, test_all: true }]] as const) {
      completedPurges.length = 0;
      vi.mocked(invalidation.invalidateOnQuoteActivation).mockClear();
      const saved = await request("PUT", "flow", id, settings);
      expect(saved.status).toBe(200);
      expect(await saved.json()).toEqual({ settings });
      expect(stored()).toEqual(settings);
      expect(completedPurges.sort()).toEqual(["first", "root", "second"]);
      for (const site of completedPurges) {
        expect(invalidation.invalidateOnQuoteActivation).toHaveBeenCalledWith(bindings, site, publicId, ctx);
      }
      const read = await request("GET", "flow", quoteId, undefined, withKey());
      expect(read.status).toBe(200);
      expect(await read.json()).toEqual({ settings, screens, activations: enabled, has_signing_key: true });
      expect(invalidation.invalidateOnQuoteActivation).toHaveBeenCalledTimes(3);
    }
    expect(stored(otherId)).toEqual({ v: 1, codes: true });
    expect(stored(quoteId, "other")).toEqual({ keep: true });
  });

  it("rejects links to a different quote or a missing screen and keeps the saved settings", async () => {
    seedSites();
    const { entry, foreign } = seedScreens();
    const previous = { v: 1, codes: true };
    expect((await request("PUT", "flow", publicId, previous)).status).toBe(200);
    vi.mocked(invalidation.invalidateOnQuoteActivation).mockClear();

    const res = await request("PUT", "flow", publicId, { v: 1, links: [
      { id: "start", section: entry.public_id, who: "anyone" },
      { id: "foreign", section: foreign.public_id, who: "anyone" },
      { id: "missing", section: "PLACEHOLDER", who: "anyone" },
    ] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ issues: [
      { path: "links[1].section", code: "unknown_link_section", message: "Choose a screen from this quote for link 2." },
      { path: "links[2].section", code: "unknown_link_section", message: "Choose a screen from this quote for link 3." },
    ] });
    expect(stored()).toEqual(previous);
    expect(invalidation.invalidateOnQuoteActivation).not.toHaveBeenCalled();
  });

  it("returns validation issues without writing settings or purging", async () => {
    seedSites();
    const res = await request("PUT", "flow", quoteId, { v: 1, remember: { days: 0 } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ issues: [{ path: "remember.days", code: "invalid_remember_days", message: expect.any(String) }] });
    expect(stored()).toBeUndefined();
    expect(invalidation.invalidateOnQuoteActivation).not.toHaveBeenCalled();
  });

  it("accepts exactly 64 KiB of UTF-8 JSON and rejects one extra byte before saving", async () => {
    seedSites();
    const screen = addScreen(1, "Paywall", "é");
    sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, position) VALUES (1, ?, 0)").run(quoteId);
    const settings = { v: 1, links: [{ id: "pay", section: screen.public_id, who: "anyone" }] };
    const json = JSON.stringify(settings);
    const exact = json + " ".repeat(64 * 1024 - Buffer.byteLength(json));
    function putText(body: string) {
      return admin.request(`${api}/flow?quote_id=${publicId}`, { method: "PUT", body }, bindings, ctx);
    }
    expect((await putText(exact + " ")).status).toBe(413);
    const malformed = await putText("{");
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ issues: [{ code: "invalid_flow" }] });
    expect(stored()).toBeUndefined();
    expect(invalidation.invalidateOnQuoteActivation).not.toHaveBeenCalled();
    expect((await putText(exact)).status).toBe(200);
    expect(stored()).toEqual(settings);
  });

  it("reads the disabled defaults on a database from before the settings migration", async () => {
    const older = createDb("0083");
    try {
      addQuote(older, quoteId, publicId);
      const res = await request("GET", "flow", publicId, undefined, sqliteEnv(older));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ settings: { v: 1 }, screens: [], activations: [], has_signing_key: false });
    } finally {
      older.close();
    }
  });
});

describe("signed Flow test links", () => {
  it("reports the missing signing key", async () => {
    const res = await request("POST", "test-link", publicId, {});
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Test links need the signing key." });
  });

  it("signs the numeric quote and forced offer for seven days and builds each enabled site's link without writes or purges", async () => {
    seedSites();
    const before = sqlite.prepare("SELECT total_changes() AS n").get();
    const env = withKey();
    const now = 1_800_000_000;
    vi.spyOn(Date, "now").mockReturnValue(now * 1000 + 950);
    const offer = "paypro-".padEnd(63, "a") + "🚶";
    const res = await request("POST", "test-link", publicId, { force_offer: offer }, env);
    expect(res.status).toBe(200);
    const { token, expires_at, links } = await res.json() as TestLink;
    const exp = now + 7 * 24 * 60 * 60;
    const secret = await testVisitSecret(env);
    expect(await verifyTestToken(secret!, token, now)).toEqual({ q: quoteId, test: true, force_offer: offer, exp });
    expect(expires_at).toBe(new Date(exp * 1000).toISOString());
    expect(await verifyTestToken(secret!, token, exp)).toBeNull();
    expect(links.map(({ domain, slug }) => ({ domain, slug }))).toEqual(enabled);
    const bases = ["https://first.example/lg/walk", "https://root.example/lg", "https://second.example/lg/join"];
    for (const [i, link] of links.entries()) {
      expect(link.url === `${bases[i]}?lg_test=${encodeURIComponent(token)}`).toBe(true);
    }
    expect(sqlite.prepare("SELECT total_changes() AS n").get()).toEqual(before);
    expect(invalidation.invalidateOnQuoteActivation).not.toHaveBeenCalled();
  });

  it("mints a token with no forced offer and no links for a quote on no site", async () => {
    const env = withKey();
    const res = await request("POST", "test-link", quoteId, {}, env);
    expect(res.status).toBe(200);
    const { token, links } = await res.json() as TestLink;
    const claims = await verifyTestToken((await testVisitSecret(env))!, token, Math.floor(Date.now() / 1000));
    expect(claims).toEqual({ q: quoteId, test: true, exp: expect.any(Number) });
    expect(links).toEqual([]);
  });

  it("rejects an invalid options body or force_offer", async () => {
    for (const options of [null, [], { force_offer: null }, { force_offer: 12 }, { force_offer: "a".repeat(65) }]) {
      const res = await request("POST", "test-link", quoteId, options, withKey());
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.any(String) });
    }
  });
});

describe.each([["GET", "flow", undefined], ["PUT", "flow", { v: 1 }], ["POST", "test-link", {}]] as const)(
  "%s l12/%s", (method, route, body) => {
    it("returns a JSON 404 for unknown or invalid quote IDs", async () => {
      for (const id of [99, mintPublicId("quote"), "invalid", ""]) {
        const res = await request(method, route, id, body);
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: "Quote not found" });
      }
    });

    it("requires admin access", async () => {
      const res = await request(method, route, quoteId, body, { ...withKey(), DEV_BYPASS_AUTH: "false" });
      expect(res.status).toBe(401);
      expect(stored()).toBeUndefined();
    });
  },
);
