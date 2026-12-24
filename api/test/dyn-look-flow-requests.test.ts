// Values no button of today sends, sent straight to the server: refused with a sentence that names them, nothing stored.
// Run: cd api && npx vitest run test/dyn-look-flow-requests.test.ts   (no browser)
// Each case first sends a good value the same way and reads it back, so a refusal can't come from a wrong address.
import { describe, expect, it } from "vitest";
import { saveLooks, type SaveLooksResult } from "../src/public/leadgen/look/save";
import { brokenTest, halves, halvesStopped, live, shares } from "./helpers/dyn-look-flow-table";
import { API, changed, ORIGIN, startWorld, type Obj, type World } from "./helpers/dyn-look-flow-world";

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

// One save of a screen and a theme together, the theme refused: the screen is put back by itself. No button sends this today.
describe("a joined save that is refused halfway", () => {
  const joined = async (w: World, cutUndo: boolean) => {
    const section = w.ids.sections["part-button"]!, sent: string[] = [];
    const result: SaveLooksResult = await (saveLooks as unknown as (changes: unknown, o: unknown) => Promise<SaveLooksResult>)([
      { scope: "part", targetId: section, role: "button", part: { partType: "ContinueButton", partIndex: 0 }, changes: { "box.pad.top": 9 } },
      { scope: "theme", targetId: w.ids.theme, role: "headline", changes: { "text.size": 33 } },
    ], { scope: "part", admin: ORIGIN, async fetch(url: string, init: RequestInit) {
      const path = new URL(url).pathname.replace(API, ""), name = `${init.method ?? "GET"} ${path}`;
      if (name.startsWith("PATCH /themes/")) { sent.push("theme"); return new Response(null, { status: 500 }); }
      const headers = Object.fromEntries(new Headers(init.headers)), reply = await w.send(path + new URL(url).search, { ...init, headers });
      if (name.startsWith("PATCH /sections/")) { sent.push("screen"); if (cutUndo && sent.length === 3) throw new TypeError("Connection lost"); }
      return reply;
    } });
    if (sent.join() !== "screen,theme,screen") throw new Error(`SETUP (not a red): sent ${sent.join()}; ${JSON.stringify(result).slice(0, 500)}`);
    return { result, section };
  };
  const screen = (w: World) => JSON.parse(w.sql("SELECT content_json FROM leadgen_sections WHERE public_id = ?", w.ids.sections["part-button"]!)[0]!.content_json);
  it("[B194] the screen is stored as it was before", async () => {
    const w = await startWorld();
    try { const before = screen(w); await joined(w, false); expect(screen(w)).toEqual(before); } finally { await w.stop(); }
  }, 60_000);
  it("[B195] the answer of putting back is lost: the screen isn't listed as written", async () => {
    const w = await startWorld();
    try {
      const before = screen(w), { result, section } = await joined(w, true);
      expect(screen(w), "it was put back").toEqual(before);
      expect(result.written.filter(x => x.url.includes(section) && x.status !== 0), "listed as surely written").toEqual([]);
    } finally { await w.stop(); }
  }, 60_000);
});

// Two windows, one server: the second one's change is stored between the read and the write of the first one's save.
describe("a save of version A crossed by another window", () => {
  const saves: [string, (w: World) => unknown][] = [
    ["its lander", () => ({ lander_headline: "Flow" })], ["its look", w => ({ frame_overrides_json: { theme_id: w.ids.theme } })],
    ["its pages", w => ({ pages: [{ name: "one", slots: [{ kind: "fixed", section_id: w.ids.sections["part-text"] }] }] })],
  ];
  const cross = async (w: World, on: RegExp, act: () => Promise<unknown>, first: () => Promise<{ status: number; text: string }>) => {
    let met = false;
    w.midway = { on, act: async () => { met = true; await act(); } };
    const reply = await first();
    if (!met) throw new Error(`SETUP (not a red): it never came to its write: ${reply.status} ${reply.text.slice(0, 300)}`);
    return reply;
  };
  it.each(saves)("%s, while the other adds version B with half of the visitors", async (_, body) => {
    const w = await startWorld();
    try {
      await live(w);
      await cross(w, /^PUT \/variants\//, async () => {
        const r = await w.try("POST", `/variants/${w.ids.variant}/fork`, { arm: { share_bp: 5000, start: true } });
        if (r.status > 299) throw new Error(`SETUP (not a red): ${r.status} ${r.text.slice(0, 300)}`);
      }, () => w.try("PUT", `/variants/${w.ids.variant}`, body(w)));
      expect(shares(w)).toEqual({ shares: [50, 50], test: ["running"] });
    } finally { await w.stop(); }
  }, 60_000);
  it.each(saves)("%s, while the other saves 70/30 on the running test", async (_, body) => {
    const w = await startWorld();
    try {
      await halves(w);
      const [a, b] = w.sql("SELECT v.public_id id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.id", w.ids.funnel).map(v => v.id as string);
      await cross(w, /^PUT \/variants\//, () => w.api("PUT", `/funnels/${w.ids.funnel}/traffic`, { shares: { [a!]: 7000, [b!]: 3000 } }), () => w.try("PUT", `/variants/${a}`, body(w)));
      expect(shares(w)).toEqual({ shares: [70, 30], test: ["running"] });
    } finally { await w.stop(); }
  }, 60_000);
  it.each(["Delete B, crossed by Start", "Start, crossed by Delete B"])("%s: never a running test with one version at 50 %", async name => {
    const w = await startWorld();
    try {
      await halvesStopped(w);
      const b = w.sql("SELECT v.public_id id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.id", w.ids.funnel)[1]!.id;
      const start = () => w.try("POST", `/experiments/${w.sql("SELECT public_id FROM leadgen_funnel_ab_tests")[0]!.public_id}/start`), gone = () => w.try("DELETE", `/variants/${b}`);
      const reply = name.startsWith("Delete") ? await cross(w, /^DELETE \/variants\//, start, gone) : await cross(w, /^POST \/experiments\/[^/]+\/start/, gone, start);
      expect(brokenTest(w), `${reply.status} ${JSON.stringify(shares(w))}`).toBe(false);
    } finally { await w.stop(); }
  }, 60_000);
});
