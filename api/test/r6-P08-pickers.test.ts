import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as widgets from "../src/admin/leadgen/inspector/widgets/r6/p08";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { hasSnapshot, loadSellSnapshot } from "./helpers/sell-snapshot";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

interface Choice { id: string; label: string }
interface Choices { screens: Choice[]; popups: Choice[]; prices: Choice[] }
const section = "lgs_01M9AXWGR3GEG0SGXSNT83X0CP"; // WF P2 scratch_gift, row 125.
const popup = "lgs_01M9AXS6A8W666PJ4N1W8SGTT9";
const walkStages = "lgs_01M99F1Q4Z3B4H0F3SWP1QZDPQ";

describe.skipIf(!hasSnapshot)("P08 funnel pickers on the Walk and Walk-fit snapshot", () => {
  let db: SqliteDb;
  beforeAll(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = createDb();
    loadSellSnapshot(db);
    // Make list isolation observable: the snapshot uses the same key in both product offers.
    db.prepare("UPDATE leadgen_dyn_price_lists SET key = 'fit_extra' WHERE product_offer_id = 3 AND kind = 'extra'").run();
  });
  afterAll(() => {
    db.close();
    __resetDynamicRegistryForTests();
    vi.unstubAllGlobals();
  });

  function picker() {
    const requests: string[] = [];
    const fetch = async (url: string) => {
      requests.push(url);
      const response = await call(db, "GET", url);
      return Response.json(response.json, { status: response.status });
    };
    const window = { __LG_INSPECTOR__: { studio: { state: () => ({ public_id: section }) } } };
    const find = new Function("fetch", "window", Reflect.get(widgets, "funnelChoicesScript") + "\nreturn p08FunnelChoices;")
      (fetch, window) as (ctx: { quoteId: number | null }) => Promise<Choices>;
    return { find, requests };
  }

  it("uses the requested funnel and offers only lists the scratch action can apply", async () => {
    const { find, requests } = picker();
    const fit = await find({ quoteId: 17 });
    expect(fit.popups.map(p => p.id)).toContain(popup);
    expect(fit.prices.map(p => p.id)).toEqual(["fit_extra"]);
    expect(fit.screens.map(s => s.id)).not.toContain(walkStages);
    const walk = await find({ quoteId: 16 });
    expect(walk.screens.map(s => s.id)).toContain(walkStages);
    expect(walk.prices.map(p => p.id)).toEqual(["exit_discount"]);
    expect(requests.some(path => path.endsWith("/usage"))).toBe(false);
  });

  it("unions and deduplicates the funnels that use a section when opened from the Sections list", async () => {
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, position) VALUES (125, 16, 980)").run();
    const before = db.prepare("SELECT * FROM leadgen_sections WHERE id = 125").get();
    const { find, requests } = picker();
    const choices = await find({ quoteId: null });
    expect(requests).toContain("/api/admin/leadgen/sections/" + section + "/usage");
    expect(choices.screens.map(s => s.id)).toContain(walkStages);
    expect(choices.popups.map(p => p.id)).toContain(popup);
    expect(choices.prices.map(p => p.id).sort()).toEqual(["exit_discount", "fit_extra"]);
    for (const group of Object.values(choices) as Choice[][]) {
      expect(new Set(group.map(c => c.id)).size).toBe(group.length);
      expect(group.every(c => c.label.trim())).toBe(true);
    }
    expect(db.prepare("SELECT * FROM leadgen_sections WHERE id = 125").get()).toEqual(before);
  });
});
