// Copying a funnel with its screens: its timers are moved to the copy's screens. When the stored values can't be read or understood,
// the copy is refused aloud and nothing of it stays. Red on the base: it is made, and its timers start at the ORIGINAL's screen.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const API = "/api/admin/leadgen", screen = mintPublicId("section");
const VALUES = JSON.stringify({ v: 1, calcs: [], timers: [{ id: "t1", label: "Offer ends", start: screen, seconds: 600 }], samples: {} }, null, 1);
let sqlite: SqliteDb, quote: Obj, failing = 0;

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
  const placed = await call(sqlite, "PUT", `${API}/variants/${quote.funnels[0].variants[0].id}`, { pages: [{ slots: [{ kind: "fixed", section_id: 1 }] }] });
  expect(placed.status, JSON.stringify(placed.json)).toBe(200);
  store(VALUES);
});
afterEach(() => { vi.restoreAllMocks(); sqlite.close(); });

const store = (json: string) => sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'variables', ?) ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json").run(quote.id, json);
/** Every row of every table, so that nothing half-copied can hide. */
const everything = () => Object.fromEntries((sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
  .map(({ name }) => [name, sqlite.prepare(`SELECT * FROM "${name}"`).all()]));
async function copy() {
  const bindings = env(sqlite), prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = ((sql: string) => {
    const statement = prepare(sql), bind = statement.bind.bind(statement);
    statement.bind = (...values: unknown[]) => {
      const bound = bind(...values);
      if (!/^\s*SELECT json FROM leadgen_dyn_quote_settings/.test(sql) || !values.includes("variables")) return bound;
      const first = bound.first.bind(bound) as () => Promise<unknown>;
      bound.first = (async () => { if (failing > 0) { failing--; throw new Error("D1_ERROR: Network connection lost."); } return first(); }) as never;
      return bound;
    };
    return statement;
  }) as never;
  const { ctx, promises } = ctxCapture();
  const res = await admin.request(`${API}/quotes/${quote.public_id}/duplicate`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"copy_sections":true}' }, bindings, ctx);
  await Promise.all(promises);
  return { status: res.status, body: await res.json().catch(() => null) as Obj };
}

it("the read fails once: refused with a sentence, no row of a copy anywhere, and the same copy works a moment later", async () => {
  const before = everything();
  failing = 1;
  const refused = await copy();
  expect(everything()).toEqual(before);
  expect(refused).toEqual({ status: 503, body: { error: "Nothing was copied: the stored values of this funnel can't be read right now. Try again in a moment." } });
  const made = await copy();
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const own = sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE id <> 1").get() as { public_id: string };
  const values = sqlite.prepare("SELECT quote_id, json FROM leadgen_dyn_quote_settings WHERE area = 'variables' ORDER BY quote_id").all() as { quote_id: number; json: string }[];
  expect(values.map(row => row.json)).toEqual([VALUES, VALUES.replace(screen, own.public_id)]);
});

it.each([["cut off", VALUES.slice(0, -20)], ["of a later version", '{"v":2}']])("a record that is %s: refused with a sentence, nothing is copied, the original stays", async (_name, json) => {
  store(json);
  const before = everything();
  expect(await copy()).toEqual({ status: 409, body: { error: "Nothing was copied: the stored values of this funnel can't be understood, so its timers can't be moved to the copy's screens." } });
  expect(everything()).toEqual(before);
});

it("a funnel without stored values is copied as before", async () => {
  sqlite.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE area = 'variables'").run();
  expect((await copy()).status).toBe(201);
});
