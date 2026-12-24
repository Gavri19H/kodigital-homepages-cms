// R7-262: "/lg/dyn shadows any quote slug "dyn"" -> done when: "dyn" refused as slug.
// PLAN-P09 XS-05: reserved slugs are refused only when a save adds one; a funnel that has it stays editable.
import { afterEach, beforeEach, expect, it } from "vitest";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: { variants: Entity[] }[] };
let db: SqliteDb;
let quote: Quote;

async function request<T>(method: string, path: string, body?: unknown, status = 200) {
  const result = await call(db, method, api + path, body);
  expect(result.status, path + " " + JSON.stringify(result.json)).toBe(status);
  return result.json as T;
}
const activate = (site: string, body: unknown) =>
  call(db, "PUT", `${api}/quotes/${quote.public_id}/activation/${site}`, body) as Promise<{ status: number; json: { error?: string } }>;
const stored = () => db.prepare(`SELECT site_id, enabled, slug, settings_overrides_json FROM leadgen_site_quotes ORDER BY site_id`).all()
  .map(row => ({ ...row as object }));
// The page reads in batches, and the shell cache with metadata (same set-up as dyn-f-serve).
function visit(slug: string) {
  const bindings = env(db);
  bindings.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
  const { kv, store } = makeKvStub();
  bindings.CACHE = Object.assign(kv, { async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; } });
  return leadgenPublicRouter.request("https://west.example/lg/" + slug, {}, bindings);
}

beforeEach(async () => {
  db = createDb();
  quote = await request<Quote>("POST", "/quotes", { quote_name: "Member cover", activity: "quote_funnel", verticals: ["health"] }, 201);
  const screen = (name: string) => request<Entity>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "health", status: "active",
    content_json: { components: [{ type: "ContinueButton", question_id: "continue" }] },
  }, 201);
  const welcome = await screen("Welcome"), details = await screen("Details");
  await request("PUT", `/quotes/${quote.public_id}/shared-page`, { slots: [{ kind: "fixed", section_id: welcome.id }] });
  await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, { pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }] });
  for (const site of ["east", "west"]) {
    addSite(db, site, site, "health");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  }
});
afterEach(() => { db.close(); });

it.each(["dyn", " dyn ", "DYN", "Dyn "])("refuses the address %j, on or off, new or changed, and writes nothing", async slug => {
  for (const enabled of [true, false]) {
    const reply = await activate("west", { enabled, slug });
    expect(reply.status, JSON.stringify(reply.json)).toBe(400);
    expect(reply.json.error).toMatch(/\u201cdyn\u201d.*reserved.*another/i);
  }
  expect(stored()).toEqual([]);
  expect((await activate("west", { enabled: true, slug: "life", settings_overrides: { ga4_measurement_id: "G-1" } })).status).toBe(200);
  const before = stored();
  expect((await activate("west", { enabled: true, slug })).status).toBe(400);
  expect(stored()).toEqual(before);
  expect((await visit("life")).status).toBe(200);
});

it.each(["dyn-2", "my-dyn", "dynamic"])("still saves %s, and visitors can open it", async slug => {
  expect((await activate("west", { enabled: true, slug })).status).toBe(200);
  const page = await visit(slug);
  expect(page.status).toBe(200);
  expect(page.headers.get("content-type")).toContain("text/html");
});

it("keeps a funnel that already has the address editable and loses nothing", async () => {
  const overrides = { other: { keep: true }, ga4_measurement_id: "G-1" };
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug, settings_overrides_json) VALUES ('west', ?, 1, 'dyn', ?)")
    .run(quote.id, JSON.stringify(overrides));
  const row = (enabled: number, slug: string, settings: unknown) =>
    [{ site_id: "west", enabled, slug, settings_overrides_json: JSON.stringify(settings) }];
  expect((await activate("west", { enabled: true, slug: "dyn" })).status).toBe(200);
  expect(stored()).toEqual(row(1, "dyn", overrides));
  const edited = { ...overrides, ga4_measurement_id: "G-2" };
  expect((await activate("west", { enabled: true, slug: "dyn", settings_overrides: edited })).status).toBe(200);
  expect(stored()).toEqual(row(1, "dyn", edited));
  expect((await activate("west", { enabled: false, slug: "dyn" })).status).toBe(200);
  expect(stored()).toEqual(row(0, "dyn", edited));
  expect((await activate("west", { enabled: true, slug: "dyn" })).status).toBe(200);
  // Another site would be a new use of the address.
  expect((await activate("east", { enabled: false, slug: "dyn" })).status).toBe(400);
  expect((await activate("west", { enabled: true, slug: "life" })).status).toBe(200);
  expect(stored()).toEqual(row(1, "life", edited));
  expect((await visit("life")).status).toBe(200);
  expect((await activate("west", { enabled: true, slug: "dyn" })).status).toBe(400);
  expect(stored()).toEqual(row(1, "life", edited));
});
