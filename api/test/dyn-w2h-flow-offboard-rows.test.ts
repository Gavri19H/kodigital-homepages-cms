import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL12AdminRoutes } from "../src/admin/leadgen/dynamic/l12/flow-routes";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l12 from "../src/public/leadgen/dynamic/l12";
import { flowArea, L12_AREA, registerL12Area, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { registerL12Clone } from "../src/public/leadgen/dynamic/l12/clone";
import { registerL12Ready } from "../src/public/leadgen/dynamic/l12/ready";
import { L12_SCREEN_REPORT_NAME } from "../src/public/leadgen/dynamic/l12/report-name";
import { __resetDynamicRegistryForTests, dynReadyVariables, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { loadVariantPages, sectionsFromPages } from "../src/public/leadgen/resolver";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";


// W2-H (B/R4 B4-wf gaps, Flow quote 17): walk-fit kept stored Flow rows of the 7 screens taken off the
// board; the tab no longer lists them but sends them back, and "Save flow settings" refused the rule
// for WF 21 with "Choose a screen from this funnel for screen row 2/7/8/...".
describe("W2-H: Flow rows of screens taken off the board", () => {
  let sqlite: SqliteDb;
  let db: D1Database;
  beforeEach(() => {
    sqlite = createDb("0084");
    db = env(sqlite).DB;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL12Area }, { register: registerL12Ready }, { register: registerL12Clone },
      { register: registerL12AdminRoutes }]);
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  type Entity = { id: number; public_id: string };
  type Quote = Entity & { funnels: Array<{ variants: Entity[] }> };
  async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const result = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    expect(result.status, JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }
  async function stored(quoteId: number) {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, L12_AREA).first<{ json: string }>();
    return row?.json;
  }
  // WF 20 (smartwatch, Yes/No) -> WF 21 (which watch) stay on the board; WF 07 and WF 08 are taken off it.
  async function walkFit() {
    const quote = await request<Quote>("POST", "/quotes", { quote_name: "Walk-fit", activity: "quote_funnel", verticals: ["life"] }, 201);
    await markNewerEngine(sqlite); // CR-S2-8: Flow screen settings (Back, Show when) are a newer-engine feature; the quote's one funnel is the only one
    const made: Record<string, Entity> = {};
    for (const name of ["wf20", "wf21", "wf07", "wf08"]) {
      made[name] = await request<Entity>("POST", "/sections", {
        section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
        content_json: { components: [{ type: "TwoButtonYesNo", question_id: "q_" + name, question_key: name, internal_field: name, answer_type: "boolean" }] },
      }, 201);
    }
    const place = (names: string[]) => request("PUT", `/variants/${quote.funnels[0]!.variants[0]!.id}`, {
      pages: names.map(name => ({ name: null, slots: [{ kind: "fixed", section_id: made[name]!.id }] })),
    });
    await place(["wf07", "wf08", "wf20", "wf21"]);
    const path = `/dyn/l12/flow?quote_id=${quote.public_id}`;
    const id = (name: string) => made[name]!.public_id;
    const before: L12Settings = { v: 1, screens: [
      { section: id("wf07"), report_name: "07 body type" },
      { section: id("wf20"), back: id("wf08"), report_name: "20 smartwatch" },
      { section: id("wf08"), back: id("wf07") },
    ] };
    expect(await request("PUT", path, before)).toEqual({ settings: before });
    // The builder takes WF 07 and WF 08 off the board (C-1); their rows stay stored.
    await place(["wf20", "wf21"]);
    return { quote, path, id, before };
  }
  const yes = (id: (name: string) => string) => ({ section: id("wf21"),
    show_when: { match: "all" as const, conditions: [{ when: "wf20", op: "eq" as const, value: "true" }] } });

  it("saves a rule on a placed screen and keeps the off-board rows exactly as stored", async () => {
    const { quote, path, id, before } = await walkFit();
    const next: L12Settings = { ...before, screens: [...before.screens!, yes(id)] };
    expect(await request("PUT", path, next)).toEqual({ settings: next });
    expect(JSON.parse((await stored(quote.id))!)).toEqual(next);
    // Keys in another order are the same stored row.
    const reordered = { ...next, screens: next.screens!.map(row => Object.fromEntries(Object.entries(row).reverse()) as typeof row) };
    expect((await request<{ settings: L12Settings }>("PUT", path, reordered)).settings.screens).toHaveLength(4);
  });

  it("still refuses an off-board row that this save changes, a new one, and a no-change save", async () => {
    const { quote, path, id, before } = await walkFit();
    const json = await stored(quote.id);
    const changed = { v: 1, screens: [{ ...before.screens![0]!, report_name: "07 renamed" }, ...before.screens!.slice(1), yes(id)] };
    expect(await request("PUT", path, changed, 400)).toEqual({ issues: [
      { path: "screens[0].section", code: "unknown_screen_section", message: "Choose a screen from this funnel for screen row 1." },
    ] });
    const added = { v: 1, screens: [...before.screens!, yes(id), { section: "lgs_elsewhere", report_name: "x" }] };
    expect(await request("PUT", path, added, 400)).toEqual({ issues: [
      { path: "screens[4].section", code: "unknown_screen_section", message: "Choose a screen from this funnel for screen row 5." },
    ] });
    expect((await request<{ issues: Array<{ code: string }> }>("PUT", path, before, 400)).issues.map(issue => issue.code))
      .toEqual(["unknown_screen_section", "unknown_back_screen", "unknown_screen_section", "unknown_back_screen"]);
    expect(await stored(quote.id)).toBe(json);
  });
});
