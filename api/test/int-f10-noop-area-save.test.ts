// INT-F10: on a live classic funnel with no quote-area rows, opening any quote
// area and saving it without a change must never create a row. A stored row
// turns the dynamic engine on and changes the live page (owner: "Opening,
// previewing or saving without a change never changes a live page.").
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { addSite, call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const base = "/api/admin/leadgen";
const site = "noop-site";
const domain = site + ".example";
type Id = { id: number; public_id: string };

async function request<T = Id>(db: SqliteDb, method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const result = await call(db, method, base + path, body);
  expect(result.status, method + " " + path + " " + JSON.stringify(result.json)).toBe(status);
  return result.json as T;
}

async function classicFunnel(db: SqliteDb) {
  addSite(db, site, "No-op site", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, domain);
  const scope = { activity: "quote_funnel", vertical: "finance" };
  const section = await request(db, "POST", "/sections", { ...scope, section_name: "Start", headline_text: "Ready?",
    content_json: { components: [{ type: "TwoButtonYesNo", question_id: "ready", internal_field: "ready", answer_type: "boolean" }, { type: "ContinueButton", question_id: "continue" }] } }, 201);
  const quote = await request<Id & { funnels: (Id & { variants: Id[] })[] }>(db, "POST", "/quotes",
    { activity: scope.activity, quote_name: "Live classic quote", verticals: [scope.vertical] }, 201);
  const choice = await request(db, "POST", "/sections", { ...scope, section_name: "Coverage", headline_text: "Which coverage?",
    content_json: { components: [{ type: "ButtonAnswerGroup", question_id: "choice", question_key: "coverage_key", internal_field: "coverage",
      answer_type: "enum", choices: [{ label: "Family", value: "family", analytics_id: "family" },
        { label: "Individual", value: "individual", analytics_id: "individual" }] }, { type: "ContinueButton", question_id: "continue" }] } }, 201);
  const variant = quote.funnels[0]!.variants[0]!;
  await request(db, "POST", "/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: section.public_id }] }, 201);
  await request(db, "PUT", "/variants/" + variant.public_id, {
    pages: [{ name: "Coverage", slots: [{ kind: "fixed", section_id: choice.public_id }] }],
  });
  await request(db, "PUT", "/quotes/" + quote.public_id + "/activation/" + site, { enabled: true, slug: "noop" });
  return quote;
}

async function livePage(db: SqliteDb): Promise<string> {
  const tenant = env(db);
  tenant.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
  Object.assign(tenant.CACHE, { async getWithMetadata() { return { value: null, metadata: null }; } });
  const response = await leadgenPublicRouter.request("https://" + domain + "/lg/noop",
    { headers: { Cookie: "ko_sid=00000000-0000-4000-8000-000000000000" } }, tenant);
  expect(response.status).toBe(200);
  return response.text();
}

const areaRows = (db: SqliteDb) => db.prepare("SELECT quote_id, area, json FROM leadgen_dyn_quote_settings ORDER BY area").all();

// What each tab sends when Save is pressed with nothing changed (its opened state).
function areas(quote: Id): { area: string; path: string; body(opened: Record<string, unknown>): unknown }[] {
  return [
    { area: "variables", path: "/dyn/l1/variables?quote_id=" + quote.id, body: r => r.settings },
    { area: "popups", path: "/dyn/l7/settings?quote=" + quote.public_id, body: r => ({ rules: r.rules }) },
    { area: "flow", path: "/dyn/l12/flow?quote_id=" + quote.id, body: r => r.settings },
    { area: "progress", path: "/dyn/l6/progress?quote=" + quote.public_id, body: r => r.settings ?? {} },
    { area: "connectors", path: "/dyn/l11/quotes/" + quote.public_id + "/connectors", body: r => r },
  ];
}

describe.skipIf(!hasSqlite)("INT-F10 — a no-op save never creates a quote-area row (live funnels unchanged)", () => {
  let db: SqliteDb;
  beforeEach(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = createDb();
  });
  afterEach(() => { db.close(); vi.unstubAllGlobals(); });

  for (const name of ["variables", "popups", "flow", "progress", "connectors"]) {
    it(`${name}: open and Save without an edit writes no row and the live page bytes stay identical`, async () => {
      const quote = await classicFunnel(db);
      const before = await livePage(db);
      expect(before).toMatch(/\/lg\/runtime\/[^"']+\.m?js/);
      const area = areas(quote).find(a => a.area === name)!;
      const opened = await request<Record<string, unknown>>(db, "GET", area.path);
      await request(db, "PUT", area.path, area.body(opened));
      expect(areaRows(db)).toEqual([]);
      expect(await livePage(db)).toBe(before);
    });
  }

  it("the absent defaults with explicit empty lists are the same no-op", async () => {
    const quote = await classicFunnel(db);
    const before = await livePage(db);
    await request(db, "PUT", "/dyn/l12/flow?quote_id=" + quote.id, { v: 1, links: [], screens: [], ab_names: [], prefill: [] });
    await request(db, "PUT", "/dyn/l1/variables?quote_id=" + quote.id, { v: 1, calcs: [], timers: [], samples: {} });
    await request(db, "PUT", "/dyn/l11/quotes/" + quote.public_id + "/connectors", { v: 1, connectors: [], plan: [] });
    await request(db, "PUT", "/dyn/l6/progress?quote=" + quote.public_id, {});
    await request(db, "PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [] });
    expect(areaRows(db)).toEqual([]);
    expect(await livePage(db)).toBe(before);
  });

  it("a real edit still saves, and saving it again unchanged writes nothing more", async () => {
    const quote = await classicFunnel(db);
    await markNewerEngine(db); // CR-S2-8 (S0 X24): the Flow save is a newer-engine feature
    await request(db, "PUT", "/dyn/l12/flow?quote_id=" + quote.id, { v: 1, codes: true });
    const saved = areaRows(db);
    expect(saved).toEqual([{ quote_id: quote.id, area: "flow", json: JSON.stringify({ v: 1, codes: true }) }]);
    const stamp = db.prepare("SELECT updated_at FROM leadgen_dyn_quote_settings").all();
    await request(db, "PUT", "/dyn/l12/flow?quote_id=" + quote.id, { v: 1, codes: true });
    expect(areaRows(db)).toEqual(saved);
    expect(db.prepare("SELECT updated_at FROM leadgen_dyn_quote_settings").all()).toEqual(stamp);
  });
});
