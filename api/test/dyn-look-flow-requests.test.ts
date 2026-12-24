// Values no button of today sends, sent straight to the server: refused with a sentence that names them, nothing stored.
// Each case first sends a good value the same way and reads it back, so a refusal can't come from a wrong address.
import { describe, expect, it } from "vitest";
import { changed, startWorld, type Obj, type World } from "./helpers/dyn-look-flow-world";

interface Case { id: string; bench: string; names: RegExp; method: string; path(w: World): string; good(w: World): unknown; bad(w: World): unknown; headers?: true }
const frameOf = (w: World) => w.sql("SELECT frame_config_json f, theme_json t FROM leadgen_funnels WHERE public_id = ?", w.ids.funnel)[0]!;
/** Restore: both texts as they are stored, with one change in the theme text. */
const restore = (w: World, change: (theme: Obj) => void) => { const { f, t } = frameOf(w), theme = JSON.parse(t); change(theme); return { restore: { frame_config_json: f, theme_json: JSON.stringify(theme) } }; };
const rule = (priority: number) => ({ rule_type: "eligibility", target_offer_id: 1, rule_name: "Flow", conditions: { groups: [{ field: "state", op: "eq", value: "CA" }] }, priority });
/** A rule for an offer in the only share of the auction. */
const offerRule = (w: World, priority: number) => ({ rule_level: "offer", action: "exclude", target_offer_id: 1, conditions: { groups: [] }, priority, share_id: w.sql("SELECT public_id FROM leadgen_auction_bucket_shares")[0]?.public_id });
const CASES: Case[] = [
  { id: "a place that only one part can have, saved for a whole theme", bench: "B150", names: /row/i, method: "PATCH", path: w => `/themes/${w.ids.theme}`,
    good: () => ({ looks: { headline: { "text.size": 33 } } }), bad: () => ({ looks: { slot: { "place.row": "with_next" } } }) },
  { id: "the same, saved for a whole funnel", bench: "B150", names: /row/i, method: "PUT", path: w => `/funnels/${w.ids.funnel}/theme`,
    good: () => ({ looks: { headline: { "text.size": 33 } } }), bad: () => ({ looks: { slot: { "place.row": "with_next" } } }) },
  ...([
    ["a theme that is not there", /theme/i, t => { t.theme_id = "thm_gone"; }], ["a group of settings that is not there", /group|setting|nowhere/i, t => { t.dyn = { ...t.dyn, nowhere: { on: true } }; }],
    ["a text size that is not a size", /size/i, t => { t.typography = { ...t.typography, size: "gigantic" }; }], ["another page engine", /engine/i, t => { t.engine = "steam"; }],
  ] as [string, RegExp, (t: Obj) => void][]).map(([what, names, change]): Case => ({ id: `an older version put back with ${what}`, bench: "B168", names, method: "PUT", path: w => `/funnels/${w.ids.funnel}/frame`, headers: true,
    good: w => restore(w, t => { t.looks = { headline: { "text.size": 33 } }; }), bad: w => restore(w, change) })),
  { id: "a priority below one on a funnel rule", bench: "B199", names: /priority|order/i, method: "POST", path: w => `/variants/${w.ids.variant}/rules`, good: () => rule(5), bad: () => rule(-1) },
  { id: "an order below one on a rule of an offer", bench: "B199", names: /priority|order/i, method: "POST", path: w => `/auctions/${w.sql("SELECT public_id FROM leadgen_auctions")[0]!.public_id}/rules`,
    good: w => offerRule(w, 5), bad: w => offerRule(w, -1) },
];

describe("refused by the server, by name", () => {
  it.each(CASES)("[$bench] $id", async c => {
    const w = await startWorld();
    try {
      w.db.prepare(`INSERT INTO leadgen_offers (id, public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type, status) VALUES (1, 'lgo_00000000000000000000000001', 'Partner', 'Sample', 'Sample', 's2s_postback', 'cpl', 'active')`).run();
      await w.api("POST", "/auctions", { auction_name: "Flow", quote_id: 1, status: "active" });
      const send = async (body: unknown) => {
        const headers: Record<string, string> = {};
        if (c.headers) Object.assign(headers, { "X-Look-Version": "1", "If-Match": (await w.head(`/funnels/${w.ids.funnel}/frame`)).get("etag") ?? "" });
        return w.try(c.method, c.path(w), body, headers);
      };
      const before = w.stored(), good = await send(c.good(w));
      if (good.status > 299 || !changed(before, w.stored()).length) throw new Error(`SETUP (not a red): the good value: ${good.status} ${good.text.slice(0, 400)}`);
      const kept = w.stored(), bad = await send(c.bad(w));
      expect.soft(bad.status, `refused; the answer: ${bad.text.slice(0, 200)}`).toBe(400);
      expect.soft(changed(kept, w.stored()), "nothing is stored").toEqual([]);
      if (bad.status === 400) expect(bad.text).toMatch(c.names);
    } finally { await w.stop(); }
  }, 60_000);
});
