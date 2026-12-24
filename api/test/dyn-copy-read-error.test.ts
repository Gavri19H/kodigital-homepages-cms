// Copying a funnel with its screens: whatever names a screen (values' timers, Flow, pop-up rules, progress steps) is moved to the copy's
// screens. When such a record can't be read or understood, the copy is refused aloud and nothing of it stays. Red before the repair: the
// copy was made and went on naming the ORIGINAL's screens, or the person saw "Internal Server Error".
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const API = "/api/admin/leadgen", screen = mintPublicId("section");
const popup = mintPublicId("section"), later = '{"v":2}';
const RECORDS: { area: string; stored: string; what: string; moved: string }[] = [
  { area: "variables", what: "values", moved: "its timers", stored: JSON.stringify({ v: 1, calcs: [], timers: [{ id: "t1", label: "Offer ends", start: screen, seconds: 600 }], samples: {} }, null, 1) },
  { area: "flow", what: "Flow settings", moved: "its links and screen settings", stored: JSON.stringify({ v: 1, screens: [{ section: screen, header: "hide" }], links: [{ id: "go", section: screen, who: "anyone" }] }, null, 1) },
  { area: "popups", what: "pop-up rules", moved: "their pop-ups and screens", stored: JSON.stringify({ rules: [{ id: "offer", popup, trigger: { kind: "leave" }, where: [screen], once: false }] }, null, 1) },
  { area: "progress", what: "progress settings", moved: "its steps", stored: JSON.stringify({ sections: { segments: [{ label: "Start", screens: [screen] }], hide_on: [], hide_unmapped: true, count_current: false } }, null, 1) },
];
let sqlite: SqliteDb, quote: Obj, failing = 0, area = "";

beforeEach(async () => {
  failing = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  sqlite = createDb("0084");
  const made = await call(sqlite, "POST", API + "/quotes", { quote_name: "Original", activity: "quote_funnel", verticals: ["life"] });
  expect(made.status, JSON.stringify(made.json)).toBe(201);
  quote = made.json as Obj;
  await markNewerEngine(sqlite);
  sqlite.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'Entry', 'quote_funnel', 'life', 'Entry', '{"components":[]}')`).run(screen);
  sqlite.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (2, ?, 'Offer', 'quote_funnel', 'life', 'Offer', '{"components":[]}', 'popup', 'active')`).run(popup);
  const placed = await call(sqlite, "PUT", `${API}/variants/${quote.funnels[0].variants[0].id}`, { pages: [{ slots: [{ kind: "fixed", section_id: 1 }] }] });
  expect(placed.status, JSON.stringify(placed.json)).toBe(200);
});
afterEach(() => { vi.restoreAllMocks(); sqlite.close(); });

const store = (json: string) => sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?) ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json").run(quote.id, area, json);
/** Every row of every table, so that nothing half-copied can hide. */
const everything = () => Object.fromEntries((sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
  .map(({ name }) => [name, sqlite.prepare(`SELECT * FROM "${name}"`).all()]));
async function copy(own = true) {
  const bindings = env(sqlite), prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = ((sql: string) => {
    const statement = prepare(sql), bind = statement.bind.bind(statement);
    statement.bind = (...values: unknown[]) => {
      const bound = bind(...values);
      if (!/^\s*SELECT json FROM leadgen_dyn_quote_settings/.test(sql) || !values.includes(area)) return bound;
      const first = bound.first.bind(bound) as () => Promise<unknown>;
      bound.first = (async () => { if (failing > 0) { failing--; throw new Error("D1_ERROR: Network connection lost."); } return first(); }) as never;
      return bound;
    };
    return statement;
  }) as never;
  const { ctx, promises } = ctxCapture();
  const res = await admin.request(`${API}/quotes/${quote.public_id}/duplicate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ copy_sections: own }) }, bindings, ctx);
  await Promise.all(promises);
  return { status: res.status, body: await res.json().catch(() => null) as Obj };
}

const NOT_READ = /^Nothing was copied: the stored (values|settings) of this funnel can't be read right now\. Try again in a moment\.$/;
const records = () => (sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = ? ORDER BY quote_id").all(area) as { json: string }[]).map(row => row.json);

describe.each(RECORDS)("$what", record => {
  beforeEach(() => { area = record.area; store(record.stored); });

  it("the read fails once: refused with a sentence, no row of a copy anywhere, and the same copy works a moment later", async () => {
    const before = everything();
    failing = 1;
    const refused = await copy();
    expect(everything()).toEqual(before);
    expect(refused).toEqual({ status: 503, body: { error: expect.stringMatching(NOT_READ) } });
    const made = await copy();
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const ids = new Map((sqlite.prepare("SELECT public_id, section_name FROM leadgen_sections WHERE id > 2").all() as { public_id: string; section_name: string }[]).map(row => [row.section_name.slice(0, 5), row.public_id]));
    const [original, copied] = records();
    expect(original).toBe(record.stored);
    // The progress step writes its record anew; the content counts, not the spaces.
    expect(JSON.parse(copied!)).toEqual(JSON.parse(record.stored.replaceAll(screen, ids.get("Entry")!).replaceAll(popup, ids.get("Offer") ?? popup)));
  });

  it.each([["cut off", record.stored.slice(0, -20)], ["of a later version", later], ["empty", ""]])("a record that is %s: refused with a sentence that names the way out, and the way out works", async (_, json) => {
    store(json);
    const before = everything();
    expect(await copy()).toEqual({ status: 409, body: { error: `Nothing was copied: the stored ${record.what} of this funnel can't be understood, so ${record.moved} can't be moved to the copy's screens. A copy without its own screens still works, but its ${record.what} can't be changed there either.` } });
    expect(everything()).toEqual(before);
    expect((await copy(false)).status).toBe(201);
    expect(records()).toEqual([json, json]);
  });
});

it("a funnel without stored records is copied as before", async () => {
  expect((await copy()).status).toBe(201);
});

it("a screen deleted while the copy is made is said as that, not as a failed read", async () => {
  area = "none";
  const real = sqlite.prepare.bind(sqlite), before = everything();
  // The last look before the write: the screen is gone by then.
  sqlite.prepare = ((sql: string) => {
    if (/SELECT id, public_id FROM leadgen_sections WHERE id IN \(SELECT value/.test(sql)) return real("SELECT id, public_id FROM leadgen_sections WHERE ?1 IS NULL");
    return real(sql);
  }) as never;
  const reply = await copy();
  sqlite.prepare = real as never;
  expect(reply).toEqual({ status: 409, body: { error: "Nothing was copied: a screen of this funnel was deleted in the meantime. Reload the page and copy it again." } });
  expect(everything()).toEqual(before);
});
