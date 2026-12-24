import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL12AdminRoutes } from "../src/admin/leadgen/dynamic/l12/flow-routes";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { loadConnectorsArea } from "../src/public/leadgen/dynamic/l11/server/area-cache";
import type { L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { OPENED_WITH_BACK_FIELD } from "../src/public/leadgen/dynamic/l12/rules";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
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
  const versions = (["A", "B"] as const).map((label, i) => {
    const public_id = mintPublicId("funnel_variant");
    variant.run(11 + i, public_id, label);
    return { public_id, label, funnel: "Walk" };
  });
  const place = sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, variant_id, position) VALUES (?, ?, ?, ?)");
  place.run(1, null, 11, 2);
  place.run(2, null, 11, 1);
  place.run(2, null, 12, 2);
  place.run(3, quoteId, null, 0);
  place.run(4, null, 12, 0);
  place.run(5, otherId, null, 0);
  return { screens: [entry, details, paywall, otherVariant], entry, paywall, foreign, versions };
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
    const { screens, versions } = seedScreens();
    const res = await request("GET", "flow", publicId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      settings: { v: 1 }, screens, activations: enabled, has_signing_key: false, versions, questions: [],
      rule_fields: [OPENED_WITH_BACK_FIELD],
    });
  });

  it("inserts and replaces only the selected quote's Flow settings and awaits one purge per enabled site per save", async () => {
    seedSites();
    const { screens, entry, paywall, versions } = seedScreens();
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
      expect(await read.json()).toEqual({
        settings, screens, activations: enabled, has_signing_key: true, versions, questions: [], rule_fields: [OPENED_WITH_BACK_FIELD],
      });
      expect(invalidation.invalidateOnQuoteActivation).toHaveBeenCalledTimes(3);
    }
    expect(stored(otherId)).toEqual({ v: 1, codes: true });
    expect(stored(quoteId, "other")).toEqual({ keep: true });
  });

  it("immediately refreshes the cached test marking after saves by numeric or public quote ID", async () => {
    sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
      .run(quoteId, "connectors", JSON.stringify({ v: 1, connectors: [], plan: [] }));
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    expect((await loadConnectorsArea(bindings.DB, publicId))?.testAll).toBe(false);

    expect((await request("PUT", "flow", quoteId, { v: 1, test_all: true })).status).toBe(200);
    expect((await loadConnectorsArea(bindings.DB, publicId))?.testAll).toBe(true);

    expect((await request("PUT", "flow", publicId, { v: 1 })).status).toBe(200);
    expect((await loadConnectorsArea(bindings.DB, publicId))?.testAll).toBe(false);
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
      // contract C28, L10-02
      { path: "links[1].section", code: "unknown_link_section", message: "Choose a screen from this funnel for link 2." },
      { path: "links[2].section", code: "unknown_link_section", message: "Choose a screen from this funnel for link 3." },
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

  // R7-341: a failed read answered with empty settings, and the next save wrote those over the real ones.
  describe("a stored record that can't be read is never shown as empty and never saved over", () => {
    const full: L12Settings = { v: 1, codes: true, remember: { days: 5 } };
    const text = () => (sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'flow'").get(quoteId) as { json: string } | undefined)?.json;
    const store = (json: string) => sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'flow', ?)").run(quoteId, json);
    /** The next `times` reads of the settings row fail. */
    const failing = (times: number, message = "D1_ERROR: Network connection lost.") => ({ ...bindings, DB: { ...bindings.DB, prepare(sql: string) {
      if (/^\s*SELECT json FROM leadgen_dyn_quote_settings/.test(sql) && times-- > 0) throw new Error(message);
      return bindings.DB.prepare(sql);
    } } as D1Database });

    it.each(["D1_ERROR: Network connection lost.", "D1_ERROR: no such column: json", "D1_ERROR: no such table: leadgen_quotes: SQLITE_ERROR"])("the read fails (%s): 503 with a sentence, no settings", async message => {
      store(JSON.stringify(full));
      const res = await request("GET", "flow", publicId, undefined, failing(1, message));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "The Flow settings of this funnel could not be read just now. Nothing was changed. Try again." });
      expect(await (await request("GET", "flow", publicId)).json()).toMatchObject({ settings: full });
    });
    it("the read fails during a save: 503, and the stored row is as before, byte for byte", async () => {
      store(JSON.stringify(full));
      for (const times of [1, 9]) {
        const res = await request("PUT", "flow", publicId, { v: 1 }, failing(times));
        expect(res.status).toBe(503);
        expect(text()).toBe(JSON.stringify(full));
      }
    });
    it.each([["cut off", '{"v":1,"links":[{"id"'], ["of a later version", '{"v":2,"screens":[]}'], ["with a value that is no setting", '{"v":1,"remember":{"days":"many"}}'], ["empty", ""]])("a row that is %s: said on opening and refused on saving", async (_, json) => {
      store(json);
      const words = { error: "The stored Flow settings of this funnel can't be read. They stay as they are, and nothing can be saved over them here." };
      for (const res of [await request("GET", "flow", publicId), await request("PUT", "flow", publicId, { v: 1 }), await request("PUT", "flow", publicId, full)]) {
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual(words);
      }
      expect(text()).toBe(json);
    });
    it("no row at all is no error: the defaults, and a first save works", async () => {
      expect(await (await request("GET", "flow", publicId)).json()).toMatchObject({ settings: { v: 1 } });
      expect((await request("PUT", "flow", publicId, full)).status).toBe(200);
      expect(text()).toBe(JSON.stringify(full));
    });
  });

  it("reads the disabled defaults on a database from before the settings migration", async () => {
    const older = createDb("0083");
    try {
      addQuote(older, quoteId, publicId);
      const res = await request("GET", "flow", publicId, undefined, sqliteEnv(older));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        settings: { v: 1 }, screens: [], activations: [], has_signing_key: false, versions: [], questions: [],
        rule_fields: [OPENED_WITH_BACK_FIELD],
      });
    } finally {
      older.close();
    }
  });
});

it("returns 404 at the retired L12 test-link endpoint", async () => {
  const res = await request("POST", "test-link", publicId, {}, withKey());
  expect(res.status).toBe(404);
});

describe.each([["GET", "flow", undefined], ["PUT", "flow", { v: 1 }]] as const)(
  "%s l12/%s", (method, route, body) => {
    it("returns a JSON 404 for unknown or invalid quote IDs", async () => {
      for (const id of [99, mintPublicId("quote"), "invalid", ""]) {
        const res = await request(method, route, id, body);
        expect(res.status).toBe(404);
        // contract C28, L10-02
        expect(await res.json()).toEqual({ error: "Funnel not found" });
      }
    });

    it("requires admin access", async () => {
      const res = await request(method, route, quoteId, body, { ...withKey(), DEV_BYPASS_AUTH: "false" });
      expect(res.status).toBe(401);
      expect(stored()).toBeUndefined();
    });
  },
);
