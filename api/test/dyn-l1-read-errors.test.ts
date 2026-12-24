// The Variables tab must never show an empty list for values it could not read: the next save would replace all of them.
// Red on the base: one read of two fails, the tab gets empty lists WITH the right revision, and one added calculation wipes the rest.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL1AdminRoutes } from "../src/admin/leadgen/dynamic/l1/variables-routes";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import type { L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/l1/variables", header = "X-L1-Revision", quoteId = 17, publicId = mintPublicId("quote");
const calc = (id: string, label: string) => ({ id, label, tree: { op: "add" as const, args: [{ num: 1 }, { num: 2 }] } });
/** With spaces, as an older version may have left it: the row has to stay byte for byte. */
const STORED = JSON.stringify({ v: 1, calcs: [calc("c1", "Weight to lose"), calc("c2", "Weeks")], timers: [{ id: "t1", label: "Offer ends", start: "first_seen", seconds: 600 }], samples: { "ready:currency": "EUR" } }, null, 1);
const SAYS = { later: "The stored values of this funnel can't be read right now. Nothing was changed. Try again in a moment.",
  never: "The stored values of this funnel can't be understood. They stay as they are, and nothing can be saved over them here." };

describe("values that can't be read", () => {
  let sqlite: SqliteDb, bindings: ReturnType<typeof env>, ctx: ExecutionContext, failing = 0, why = "";
  beforeEach(() => {
    sqlite = createDb("0084");
    const real = env(sqlite), prepare = real.DB.prepare.bind(real.DB);
    failing = 0; why = "D1_ERROR: Network connection lost.";
    // The next `failing` reads of this one record fail; every other statement works.
    real.DB.prepare = ((sql: string) => {
      const statement = prepare(sql);
      if (!/^\s*SELECT json FROM leadgen_dyn_quote_settings/.test(sql)) return statement;
      const bind = statement.bind.bind(statement);
      statement.bind = (...values: unknown[]) => {
        const bound = bind(...values), first = bound.first.bind(bound) as () => Promise<unknown>;
        bound.first = (async () => { if (failing > 0) { failing--; throw new Error(why); } return first(); }) as never;
        return bound;
      };
      return statement;
    }) as never;
    bindings = real;
    ctx = ctxCapture().ctx;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL1AdminRoutes }]);
    vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => ({ site_id: siteId, cache_keys_deleted: 0 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    sqlite.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Walk', 'quote_funnel', '[]')").run(quoteId, publicId);
    store(STORED);
  });
  afterEach(() => { vi.restoreAllMocks(); __resetDynamicRegistryForTests(); sqlite.close(); });

  const store = (json: string) => sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'variables', ?) ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json").run(quoteId, json);
  const stored = () => (sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'variables'").get(quoteId) as { json: string } | undefined)?.json;
  const load = (more = "") => admin.request(`${endpoint}?quote_id=${publicId}${more}`, {}, bindings, ctx);
  const save = (settings: L1Settings, revision: string | null) => admin.request(`${endpoint}?quote_id=${publicId}`,
    { method: "PUT", headers: { "content-type": "application/json", ...(revision && { [header]: revision }) }, body: JSON.stringify(settings) }, bindings, ctx);
  /** What the tab does: it shows what it got, the person adds one calculation and saves. */
  const addOne = async (opened: Response) => {
    if (!opened.ok) return null; // the tab has no list, so nothing can be added or saved
    const { settings } = await opened.json() as { settings: L1Settings };
    return save({ ...settings, calcs: [...settings.calcs, calc("c9", "Added")] }, opened.headers.get(header));
  };

  it.each([1, 2])("%i failed read(s) on opening: said, no list and no revision; the row stays byte for byte", async times => {
    failing = times;
    const opened = await load(), copy = opened.clone();
    failing = 0;
    await addOne(opened);
    expect(stored()).toBe(STORED);
    expect([copy.status, await copy.json(), copy.headers.get(header)]).toEqual([503, { error: SAYS.later }, null]);
  });

  it("a failed read just before the save: said, nothing is written, and the same save works a moment later", async () => {
    const opened = await load(), revision = opened.headers.get(header), { settings } = await opened.json() as { settings: L1Settings };
    const next = { ...settings, calcs: [...settings.calcs, calc("c9", "Added")] };
    failing = 1;
    const refused = await save(next, revision);
    expect([refused.status, await refused.json()]).toEqual([503, { error: SAYS.later }]);
    expect(stored()).toBe(STORED);
    expect((await save(next, revision)).status).toBe(200);
    expect((JSON.parse(stored()!) as L1Settings).calcs.map(({ label }) => label)).toEqual(["Weight to lose", "Weeks", "Added"]);
  });

  it.each([["cut off", STORED.slice(0, -20)], ["of a later version", JSON.stringify({ v: 2, lists: [] })], ["empty", ""]])("a stored record that is %s: said on opening, refused on save, kept byte for byte", async (_name, json) => {
    store(json);
    const opened = await load(), copy = opened.clone();
    await addOne(opened);
    expect(stored()).toBe(json);
    expect([copy.status, await copy.json()]).toEqual([409, { error: SAYS.never }]);
    for (const revision of [null, "0".repeat(16)]) {
      const refused = await save({ v: 1, calcs: [calc("c9", "Added")], timers: [], samples: {} }, revision);
      expect([refused.status, await refused.json()]).toEqual([409, { error: SAYS.never }]);
    }
    expect(stored()).toBe(json);
  });

  it("the lists other editors pick from say it too, instead of offering nothing", async () => {
    failing = 2;
    expect((await load("&answer_refs=1")).status).toBe(503);
  });

  it("nothing stored, and a database from before the table, still open with empty lists", async () => {
    sqlite.prepare("DELETE FROM leadgen_dyn_quote_settings").run();
    const none = await load();
    expect([none.status, (await none.json() as { settings: L1Settings }).settings]).toEqual([200, { v: 1, calcs: [], timers: [], samples: expect.any(Object) }]);
    why = "D1_ERROR: no such table: leadgen_dyn_quote_settings: SQLITE_ERROR";
    failing = 2;
    expect((await load()).status).toBe(200);
  });
});
