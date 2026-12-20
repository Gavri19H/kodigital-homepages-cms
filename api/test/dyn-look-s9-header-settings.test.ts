import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import * as invalidation from "../src/public/leadgen/invalidate";
import { getBundleQuote, resolveQuoteDyn } from "../src/public/leadgen/resolver";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const endpoint = api + "/dyn/header-area/settings";
const quote = mintPublicId("quote", 1);
const path = endpoint + "?quote=" + quote;
const header = { section: "lgs_header", slots: ["right", "left", "centre"] };
const empty = { section: null, slots: [] };
let db: SqliteDb;

function addFunnel(id: number) {
  const publicId = mintPublicId("funnel", id);
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (?, ?, 1, 'Test', 'active')`).run(id, publicId);
  db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)")
    .run(mintPublicId("funnel_variant", id), id);
  return publicId;
}

beforeEach(async () => {
  db = createDb();
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Test', 'quote_funnel', '[]', 'active')`).run(quote);
  addFunnel(1);
  await markNewerEngine(db, 1);
  const text = { type: "TextBlock", props: { text: "Example" } };
  const content = JSON.stringify({ components: [text, { type: "Stack", children: [text, text] }, text] });
  const section = db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, 'Test', 'quote_funnel', 'home', 'Test', ?, ?, ?)`);
  section.run(header.section, content, "header", "active");
  section.run("lgs_screen", content, null, "active");
  section.run("lgs_popup", content, "popup", "active");
  section.run("lgs_archived", content, "header", "archived");
});

afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

const writes = () => db.prepare("SELECT total_changes() AS writes").get();

it("reads and replaces only the quote's header, invalidating the site only on changes", async () => {
  addSite(db, "test", "Test", "home");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('test', 1, 1)").run();
  const purge = vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockResolvedValue({ site_id: "test", cache_keys_deleted: 0 });
  db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
    VALUES (1, 'popups', '{"rules":[]}', 'original')`).run();
  const before = writes();
  expect(await call(db, "GET", path)).toEqual({ status: 200, json: empty });
  expect(writes()).toEqual(before);
  const updated = { ...header, slots: ["right", "centre", "centre"] };
  for (const assignment of [header, updated]) {
    expect(await call(db, "PUT", path, assignment)).toEqual({ status: 200, json: { saved: true } });
    expect(await call(db, "GET", endpoint + "?quote=1")).toEqual({ status: 200, json: assignment });
    expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'header'").get())
      .toEqual({ json: JSON.stringify(assignment) });
  }
  const saved = writes();
  expect((await call(db, "PUT", endpoint + "?quote=1", updated)).status).toBe(200);
  expect(writes()).toEqual(saved);
  expect(purge).toHaveBeenCalledTimes(2);
  expect(db.prepare("SELECT * FROM leadgen_dyn_quote_settings WHERE area <> 'header'").all())
    .toEqual([{ quote_id: 1, area: "popups", json: '{"rules":[]}', updated_at: "original" }]);
  const { DB } = env(db);
  const bundle = await getBundleQuote(DB, 1);
  expect(await resolveQuoteDyn(DB, bundle?.quote_settings_json, { quoteId: 1, funnelId: 1, variantId: 1 }))
    .toMatchObject({ headerId: updated.section, dyn: { quote: { header: updated } } });
});

it("counts top-level parts and rejects excess or invalid slots without replacing an assignment", async () => {
  expect((await call(db, "PUT", path, header)).status).toBe(200);
  const before = writes();
  const excess = await call(db, "PUT", path, { ...header, slots: [...header.slots, "left"] });
  expect(excess).toMatchObject({ status: 400, json: { issues: [{ path: "slots" }] } });
  const short = await call(db, "PUT", path, { ...header, slots: ["right", "left"] });
  expect(short).toMatchObject({ status: 400, json: { issues: [{ path: "slots" }] } });
  const invalid = await call(db, "PUT", path, { ...header, slots: ["right", "middle", "centre"] });
  expect(invalid).toMatchObject({ status: 400, json: { issues: [{ path: "slots[1]", code: "invalid_slot" }] } });
  expect(writes()).toEqual(before);
  expect((await call(db, "GET", path)).json).toEqual(header);
});

it("requires a known quote and an active section in header mode", async () => {
  const before = writes();
  for (const target of [endpoint, endpoint + "?quote=99"]) {
    expect((await call(db, "GET", target)).status).toBe(404);
    expect((await call(db, "PUT", target, header)).status).toBe(404);
  }
  for (const section of ["bad/id", "lgs_missing", "lgs_archived", "lgs_screen", "lgs_popup"]) {
    expect(await call(db, "PUT", path, { ...header, section }), section)
      .toMatchObject({ status: 400, json: { issues: [{ path: "section" }] } });
  }
  expect(writes()).toEqual(before);
});

it("refuses the attachment without writes if any funnel of the quote is classic", async () => {
  const classic = addFunnel(2);
  const engine = async () => (await call(db, "GET", api + "/funnels/" + classic + "/engine")).json.dyn_engine;
  expect(await engine()).toBe(false);
  const before = writes();
  expect(await call(db, "PUT", path, header)).toMatchObject({
    status: 409, json: { error: "Move this funnel to the new engine before using a header section." },
  });
  expect(writes()).toEqual(before);
  expect((await call(db, "GET", path)).json).toEqual(empty);
  expect(await engine()).toBe(false);

  // A stored dynamic feature can select the newer engine without an explicit marker.
  db.prepare("UPDATE leadgen_funnels SET show_prior_answers = 1 WHERE id = 2").run();
  expect(await engine()).toBe(true);
  expect((await call(db, "PUT", path, header)).status).toBe(200);
  expect(db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = 2").get()).toEqual({ theme_json: null });
});
