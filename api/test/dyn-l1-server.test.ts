import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { questionRuleFields } from "../src/admin/leadgen/rule-fields";
import { serverRuleFieldLookup } from "../src/leadgen/dependencies";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { L1_AREA, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { registerL1Clone } from "../src/public/leadgen/dynamic/l1/clone";
import { registerL1RuleFields } from "../src/public/leadgen/dynamic/l1/rules";
import { registerL1VisitorRoute } from "../src/public/leadgen/dynamic/l1/visitor-route";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([
    { register: registerL1VisitorRoute }, { register: registerL1RuleFields }, { register: registerL1Clone },
  ]);
});
afterEach(__resetDynamicRegistryForTests);

function database(migration = "0084") {
  const sqlite = createDb(migration);
  onTestFinished(() => sqlite.close());
  return { sqlite, bindings: env(sqlite) };
}

function variables(...starts: string[]): L1Settings {
  return {
    v: 1,
    calcs: [{ id: "c1", label: "Walks", tree: { var: "answer:walks" } }],
    timers: starts.map((start, i) => ({
      id: "t" + (i + 1), label: "Countdown " + (i + 1), start, seconds: 60 * (i + 1),
    })),
    samples: { "answer:walks": 0 },
  };
}

function saveSettings(db: D1Database, quoteId: number, json: string) {
  return db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at) VALUES (?, ?, ?, ?)")
    .bind(quoteId, L1_AREA, json, "2026-12-01").run();
}

function settingsRow(db: D1Database, quoteId: number) {
  return db.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(quoteId, L1_AREA).first<{ json: string; updated_at: string }>();
}

describe("GET /lg/dyn/l1/visitor", () => {
  it.each([
    { name: "Cloudflare country and region", cf: { country: "US", regionCode: "CA", region: "California", city: "Oakland" }, country: "US", region: "CA", region_name: "California", city: "Oakland" },
    { name: "no Cloudflare metadata", cf: undefined, country: null, region: null, region_name: null, city: null },
    { name: "a non-string country", cf: { country: 12, regionCode: "BC" }, country: null, region: "BC", region_name: null, city: null },
    { name: "a non-string region", cf: { country: "JP", regionCode: 13 }, country: "JP", region: null, region_name: null, city: null },
    { name: "a non-string region name and city", cf: { country: "US", regionCode: "FL", region: 7, city: ["Miami"] }, country: "US", region: "FL", region_name: null, city: null },
  ])("returns uncached location JSON for $name", async ({ cf, country, region, region_name, city }) => {
    const { sqlite, bindings } = database();
    const site = "l1-visitor";
    const host = site + ".example";
    addSite(sqlite, site, "Visitor test", "health");
    await bindings.DB.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").bind(site, host).run();
    const request = new Request(`https://${host}/lg/dyn/l1/visitor`);
    if (cf !== undefined) Object.assign(request, { cf });
    const response = await leadgenPublicRouter.fetch(request, bindings);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ country, region, region_name, city });
  });
});

it("adds the quote's calculations and timer-end choices to the rule picker, with browser-only values", async () => {
  const { DB: db } = database().bindings;
  await saveSettings(db, 17, JSON.stringify(variables(mintPublicId("section")), null, 2));
  const fields = await questionRuleFields([], { db, quoteId: 17 });
  expect(fields).toEqual([
    { internal_field: "dyn:l1:calc_c1", label: "Walks (calculation)", group: "question", value_type: "number" },
    {
      internal_field: "dyn:l1:timer_t1_ended", label: "Countdown 1 has ended", group: "question",
      choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
      stored_choices: [{ label: "Yes", stored: true }, { label: "No", stored: false }],
    },
  ]);
  const answers = { "dyn:l1:calc_c1": 3, "dyn:l1:timer_t1_ended": true };
  const lookup = serverRuleFieldLookup(answers, { answers, facts: {} });
  for (const field of fields) expect(lookup[field.internal_field]).toBeUndefined();
  expect(await questionRuleFields([], { db, quoteId: 18 })).toEqual([]);
});

it("offers no L1 rule fields on a database that predates the settings table", async () => {
  const { DB: db } = database("0083").bindings;
  expect(await questionRuleFields([], { db, quoteId: 17 })).toEqual([]);
});

it("validates a Section with an L1 timer condition and rejects an unknown dynamic prefix", () => {
  const validate = (when: string) => validateSectionContent({
    components: [{
      type: "TextBlock", question_id: "sale_over", props: { role: "body", text: "Sale over" },
      conditional: { when, op: "eq", value: true },
    }],
  });

  expect(validate("dyn:l1:timer_t1_ended")).toMatchObject({ ok: true, errors: [] });
  expect(validate("dyn:zz:x")).toMatchObject({
    ok: false,
    errors: [{ code: "conditional_unknown_field", path: "components[0].conditional.when" }],
  });
});

async function post<T>(sqlite: SqliteDb, path: string, body: unknown): Promise<T> {
  const { status, json } = await call(sqlite, "POST", "/api/admin/leadgen" + path, body);
  expect(status, JSON.stringify(json)).toBe(201);
  return json as T;
}

it("remaps only timer starts on copied screens and preserves the original settings bytes after both copy modes", async () => {
  const { sqlite, bindings: { DB: db } } = database();
  const quote = await post<{ id: number }>(sqlite, "/quotes", {
    quote_name: "Walk", activity: "quote_funnel", verticals: ["life"],
  });
  const screen = (name: string) => post<{ id: number; public_id: string }>(sqlite, "/sections", {
    section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
    content_json: { components: [{
      type: "TwoButtonYesNo", question_id: "q1", question_key: "walks", internal_field: "walks", answer_type: "boolean",
    }] },
  });
  const entry = await screen("Entry");
  const offer = await screen("Offer");
  const unused = await screen("Unused");
  await post(sqlite, `/quotes/${quote.id}/shared-page`, {
    name: "Walk", sections: [{ section_id: entry.id }, { section_id: offer.id }],
  });
  const source = {
    ...variables(entry.public_id, offer.public_id, entry.public_id, unused.public_id),
    start: offer.public_id,
  };
  source.samples["answer:reference"] = entry.public_id;
  const escapedLabel = String.raw`"Countdown \u0031"`;
  const storedJson = (settings: L1Settings) => JSON.stringify(settings, null, 2).replace('"Countdown 1"', escapedLabel);
  // The first timer spells its entry ID with an escape. The third stores the same ID literally.
  const sourceJson = storedJson(source).replace('"start": "lgs_', String.raw`"start": "\u006cgs_`);
  await saveSettings(db, quote.id, sourceJson);
  const original = await settingsRow(db, quote.id);
  expect(original?.json).toBe(sourceJson);

  const path = `/quotes/${quote.id}/duplicate`;
  const shared = await post<{ id: number }>(sqlite, path, {});
  expect(await settingsRow(db, shared.id)).toEqual(original);
  expect(await settingsRow(db, quote.id)).toEqual(original);

  const own = await post<{ id: number }>(sqlite, path, { copy_sections: true });
  const { results: screens } = await db.prepare(`SELECT s.public_id FROM leadgen_sections s
    JOIN leadgen_funnel_variant_sections placed ON placed.section_id = s.id
    WHERE placed.quote_id = ? ORDER BY placed.position`).bind(own.id).all<{ public_id: string }>();
  expect(screens).toHaveLength(2);
  const [newEntry, newOffer] = screens.map(s => s.public_id) as [string, string];
  expect(new Set([entry.public_id, offer.public_id, newEntry, newOffer]).size).toBe(4);
  const copied = await settingsRow(db, own.id);
  expect(await settingsRow(db, quote.id)).toEqual(original);
  const expectedSettings = {
    ...source, timers: variables(newEntry, newOffer, newEntry, unused.public_id).timers,
  };
  expect(JSON.parse(copied!.json)).toEqual(expectedSettings);
  expect(copied!.json).toBe(storedJson(expectedSettings));
  expect(copied!.updated_at).toBe(original!.updated_at);
});
