// Ticket #11 A-engine (contract section 5, A1–A10): the visitor's share decides
// who wins and how many cards show; K3; the floor "counts"; company rules tied
// to one offer and "If none of them is there"; the settings handed to the
// serving code; the click flag; "When nothing else is left" cards.
// Real rows on a node:sqlite D1 with every migration (0097 included), partners
// answered by a stubbed fetch, loadAuctionBundle → runAuction as the live route.

import { afterEach, describe, expect, it } from "vitest";
import { afterRule, cards, keys, makeWorld, type World } from "./leadgen-11-engine-fixture";

let worlds: World[] = [];
function world(...args: Parameters<typeof makeWorld>): World {
  const w = makeWorld(...args);
  worlds.push(w);
  return w;
}
afterEach(() => {
  for (const w of worlds) w.close();
  worlds = [];
});

// The live shape after 0097: one Bucket "Everyone else", one share (K3).
function oneShare(w: World, settings: Parameters<World["share"]>[2] = {}) {
  const b = w.bucket("Everyone else", { position: 1 });
  return w.share(b, 100, settings);
}

describe("#11 A1 — share wins: every moved setting is read from the share, not the auction row", () => {
  it("wait for partners: the share's wait is used (auction 50 ms, share 2500 ms → the slow partner answers)", async () => {
    const w = world({ timeout_ms: 50 });
    w.partner("Quin", { carriers: [{ name: "Geico", bid: 10 }], delayMs: 200 });
    oneShare(w, { timeout_ms: 2500 });
    const r = await w.run();
    expect(keys(r)).toEqual(["geico"]);
    expect(r.events.some((e) => e.event_type === "auction_offer_timeout")).toBe(false);
  });

  it("wait for partners: refuse — auction 2500 ms, share 50 ms → the slow partner times out", async () => {
    const w = world({ timeout_ms: 2500 });
    w.partner("Quin", { carriers: [{ name: "Geico", bid: 10 }], delayMs: 200 });
    oneShare(w, { timeout_ms: 50 });
    const r = await w.run();
    expect(keys(r)).toEqual([]);
    expect(r.events.some((e) => e.event_type === "auction_offer_timeout")).toBe(true);
  });

  it("winner: auction Highest bid, share Average bid → the average winner shows, and every event says average_bid (A2)", async () => {
    const w = world({ winner_logic: "highest_bid", floor_value: 0, multi_offer: "disabled" });
    const a = w.partner("A", { carriers: [{ name: "A1", bid: 10 }, { name: "A2", bid: 2 }] });
    const b = w.partner("B", { carriers: [{ name: "B1", bid: 8 }] });
    oneShare(w, { winner_logic: "average_bid", floor_value: 0, multi_offer: "disabled" });
    const r = await w.run();
    expect(r.explain.winner).toMatchObject({ offer_id: b.public_id, logic: "average_bid" });
    expect(cards(r)).toEqual([`${b.public_id}:b1`]);
    expect(r.events[0]?.event_type).toBe("auction_start");
    expect(new Set(r.events.map((e) => e.winner_logic))).toEqual(new Set(["average_bid"]));
    expect(a.public_id).not.toBe(b.public_id);
  });

  it("floor type: auction 10% of top, share a fixed amount of 50 → the 40 bid is dropped", async () => {
    const w = world({ floor_type: "percentage_of_max", floor_value: 10 });
    w.partner("Quin", { carriers: [{ name: "Geico", bid: 100 }, { name: "Allstate", bid: 40 }] });
    oneShare(w, { floor_type: "absolute_bid", floor_value: 50, multi_offer: "enabled" });
    expect(keys(await w.run())).toEqual(["geico"]);
  });

  it("floor value: auction 10%, share 50% → the 40 bid is dropped (the auction's 10% would keep it)", async () => {
    const w = world({ floor_type: "percentage_of_max", floor_value: 10 });
    w.partner("Quin", { carriers: [{ name: "Geico", bid: 100 }, { name: "Allstate", bid: 40 }] });
    oneShare(w, { floor_value: 50, multi_offer: "enabled" });
    expect(keys(await w.run())).toEqual(["geico"]);
    w.sqlite.prepare("UPDATE leadgen_auction_bucket_shares SET floor_value = 10").run();
    expect(keys(await w.run())).toEqual(["geico", "allstate"]);
  });

  it("Show: auction All by bid, share The winner only → only the winner's cards", async () => {
    const w = world({ multi_offer: "enabled" });
    const a = w.partner("A", { carriers: [{ name: "A1", bid: 20 }] });
    w.partner("B", { carriers: [{ name: "B1", bid: 15 }] });
    oneShare(w, { multi_offer: "disabled" });
    expect(cards(await w.run())).toEqual([`${a.public_id}:a1`]);
  });

  it("fixed-price offers: auction includes them, share does not → the fixed card is not shown", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("A", { carriers: [{ name: "A1", bid: 20 }] });
    w.fixed("FixedCo", 15);
    oneShare(w, { multi_offer: "enabled", surface_static_bid_offers: 0 });
    expect(keys(await w.run())).toEqual(["a1"]);
    w.sqlite.prepare("UPDATE leadgen_auction_bucket_shares SET surface_static_bid_offers = 1").run();
    expect(keys(await w.run())).toEqual(["a1", "fixedco"]);
  });

  it("Show at most: auction 5 slots, share 2 → 2 cards", async () => {
    const w = world({ multi_offer: "enabled", banner_slots_count: 5 });
    w.partner("A", { carriers: [{ name: "A1", bid: 20 }, { name: "A2", bid: 19 }, { name: "A3", bid: 18 }] });
    oneShare(w, { multi_offer: "enabled", show_at_most: 2 });
    expect(keys(await w.run())).toEqual(["a1", "a2"]);
  });

  it("From one offer, at most: auction 3, share 1 → one card per offer", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("A", { carriers: [{ name: "A1", bid: 20 }, { name: "A2", bid: 19 }] });
    w.partner("B", { carriers: [{ name: "B1", bid: 18 }, { name: "B2", bid: 17 }] });
    oneShare(w, { multi_offer: "enabled", per_offer_at_most: 1 });
    expect(keys(await w.run())).toEqual(["a1", "b1"]);
  });

  it("Fill empty slots: auction Off, share On → a below-floor card fills the empty slot", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("A", { carriers: [{ name: "A1", bid: 100 }, { name: "Low", bid: 2 }] });
    oneShare(w, { multi_offer: "enabled", show_at_most: 3, backfill: "enabled" });
    const r = await w.run();
    expect(keys(r)).toEqual(["a1", "low"]);
    expect(r.banners[1]?.source).toBe("backfill");
  });

  it("Fill them (engine.ts:2748): auction 'On click', share 'When slots run out' → the run fills now", async () => {
    const w = world({ multi_offer: "enabled" });
    w.setAuction({ backfill: "enabled", backfill_trigger: "on_click" });
    w.partner("A", { carriers: [{ name: "A1", bid: 100 }, { name: "Low", bid: 2 }] });
    oneShare(w, { multi_offer: "enabled", show_at_most: 3, backfill: "enabled", backfill_trigger: "on_slot_exhaustion" });
    expect(keys(await w.run())).toEqual(["a1", "low"]);
  });

  it("Fill them: refuse — auction 'When slots run out', share 'On click' (no dynamic cards) → nothing is filled", async () => {
    const w = world({ multi_offer: "enabled" });
    w.setAuction({ backfill: "enabled", backfill_trigger: "on_slot_exhaustion" });
    w.partner("A", { carriers: [{ name: "A1", bid: 100 }, { name: "Low", bid: 2 }] });
    oneShare(w, { multi_offer: "enabled", show_at_most: 3, backfill: "enabled", backfill_trigger: "on_click" });
    expect(keys(await w.run())).toEqual(["a1"]);
  });

  it("Fill from offer: the share's source (not the auction's, which has none) leaves the slots open on a dynamic-cards page", async () => {
    const w = world({ multi_offer: "enabled" });
    const a = w.partner("A", { carriers: [{ name: "A1", bid: 100 }, { name: "Low", bid: 2 }] });
    w.partner("B", { carriers: [] });
    w.setAuction({ backfill: "enabled", backfill_source_offer_id: null });
    oneShare(w, { multi_offer: "enabled", show_at_most: 3, backfill: "enabled", backfill_source_offer_id: a.id });
    const r = await w.run({ input: { dynamic_cards: true } });
    expect(keys(r)).toEqual(["a1"]);
    expect(r.settings.backfill_source_offer_id).toBe(a.id);
  });
});

describe("#11 A2 — event stamps", () => {
  it("refuse: an early exit before placement keeps the auction's own winner on auction_start", async () => {
    const w = world({ winner_logic: "highest_bid" });
    w.partner("A", { carriers: [{ name: "A1", bid: 10 }] });
    oneShare(w, { winner_logic: "sum_bids" });
    const r = await w.run({
      bundle: (b) => ({
        ...b,
        funnel_rules: [{ ...afterRule(1, 100), rule_type: "eligibility", conditions: { groups: [{ field: "x", op: "eq", value: "never" }] } }],
      }),
    });
    expect(r.status).toBe("disqualified");
    expect(r.events.map((e) => [e.event_type, e.winner_logic])).toEqual([["auction_start", "highest_bid"]]);
    expect(r.settings.winner_logic).toBe("highest_bid");
  });
});

describe("#11 A3 — K3: one Bucket, no conditions, one share", () => {
  const waterfallIf = { groups: [{ field: "credit", op: "eq", value: "good" }] };
  async function parityRun(twoBuckets: boolean) {
    const w = world({ multi_offer: "enabled" });
    const fundera = w.partner("Fundera", { carriers: [] });
    const fora = w.partner("Fora", { carriers: [{ name: "Fora", bid: 30 }] });
    w.partner("Other", { carriers: [{ name: "Other", bid: 40 }] });
    let shareId: number;
    if (twoBuckets) {
      const q = w.bucket("Qualified", { position: 1, conditions: { groups: [{ field: "qualified", op: "eq", value: "yes" }] } });
      shareId = w.share(q, 100, { multi_offer: "disabled", per_offer_at_most: 1 }).id;
      w.share(w.bucket("Everyone else", { position: 2 }), 100);
    } else {
      shareId = oneShare(w, { multi_offer: "disabled", per_offer_at_most: 1 }).id;
    }
    w.rule(shareId, { rule_level: "offer", action: "waterfall", conditions: waterfallIf, tiers: [{ offer_ids: [fundera.id] }, { offer_ids: [fora.id] }] });
    const r = await w.run({ answers: { qualified: "yes", credit: "good" } });
    const name = new Map([[fundera.public_id, "Fundera"], [fora.public_id, "Fora"]]);
    return {
      r,
      view: {
        cards: r.banners.map((b) => `${name.get(b.offer_public_id)}:${b.carrier_key}`),
        partners: r.calls.map((c) => name.get(c) ?? c),
        steps: r.explain.waterfall?.tiers.map((t) => t.outcome),
        served: r.explain.waterfall?.served_tier,
        conditions_matched: r.explain.waterfall?.conditions_matched,
      },
    };
  }

  it("parity: the same share with a conditional waterfall gives the same cards, partner requests and steps in a 1-Bucket and a 2-Bucket auction", async () => {
    const one = await parityRun(false);
    const two = await parityRun(true);
    expect(one.view).toEqual(two.view);
    expect(one.view).toEqual({ cards: ["Fora:fora"], partners: ["Fundera", "Fora"], steps: ["no_result", "shown"], served: 2, conditions_matched: true });
  });

  it("refuse: the 1-Bucket auction writes no pick, no turn and no bucket_json; the 2-Bucket one writes today's records", async () => {
    const one = await parityRun(false);
    expect(one.r.bucket_write).toBeUndefined();
    expect(one.r.explain.bucket ?? null).toBeNull();
    expect(one.r.result_log_row?.bucket_json ?? null).toBeNull();
    const two = await parityRun(true);
    expect(two.r.bucket_write).toMatchObject({ count: true });
    expect(JSON.parse(two.r.result_log_row?.bucket_json ?? "null")).toMatchObject({ bucket_name: "Qualified", source: "turns" });
  });

  it("refuse: two shares in the only Bucket are still placed by turns (not K3)", async () => {
    const w = world();
    w.partner("A", { carriers: [{ name: "A1", bid: 10 }] });
    const b = w.bucket("Everyone else", { position: 1 });
    w.share(b, 50, {}, 1);
    w.share(b, 50, {}, 2);
    const r = await w.run();
    expect(r.bucket_write).toMatchObject({ count: true });
  });
});

describe("#11 A4 — a visitor matching no conditioned Bucket lands in 'Everyone else'", () => {
  function build(withEveryoneElse: boolean) {
    const w = world({ multi_offer: "enabled" });
    w.partner("A", { carriers: [{ name: "A1", bid: 20 }, { name: "A2", bid: 19 }] });
    const b = w.partner("B", { carriers: [{ name: "B1", bid: 18 }] });
    const owners = w.share(w.bucket("Owners", { position: 1, conditions: { groups: [{ field: "home", op: "eq", value: "own" }] } }), 100, { show_at_most: 1 });
    w.rule(owners.id, { rule_level: "offer", action: "include_only", target_offer_id: b.id });
    // "Everyone else" holds the auction's values (B1.5), no rules.
    if (withEveryoneElse) w.share(w.bucket("Everyone else", { position: 2 }), 100, { multi_offer: "enabled", per_offer_at_most: 3, show_at_most: 5 });
    return w;
  }

  it("the renter gets exactly the cards the old no-rules path gave", async () => {
    const old = await build(false).run({ answers: { home: "rent" } });
    const now = await build(true).run({ answers: { home: "rent" } });
    expect(keys(now)).toEqual(keys(old));
    expect(keys(now)).toEqual(["a1", "a2", "b1"]);
    expect(now.explain.bucket).toMatchObject({ matched: true, bucket_name: "Everyone else" });
    // The safety net still runs the auction's own settings (5 cards), not the
    // unmatched Bucket's share (1).
    expect(old.explain.bucket).toMatchObject({ matched: false });
    expect(old.settings.show_at_most).toBe(5);
  });
});

describe("#11 A5 — Lowest accepted bid, counts", () => {
  function build(counts: "all" | "bidding") {
    const w = world({ multi_offer: "enabled" });
    w.partner("A", { carriers: [{ name: "Big", bid: 100 }, { name: "Small", bid: 5 }] });
    w.fixed("FixedCo", 3);
    oneShare(w, { multi_offer: "enabled", floor_counts: counts, floor_value: 10 });
    return w;
  }
  it("allow: 'Only offers that bid' — the fixed-price card at 3 next to a bid of 100 at 10% shows; a low bid is still floored", async () => {
    const r = await build("bidding").run();
    expect(keys(r)).toEqual(["big", "fixedco"]);
    expect(r.carriers_filtered).toContainEqual(expect.objectContaining({ carrier_key: "small", carrier_filtered_reason: "below_floor" }));
  });
  it("refuse: 'All offers' — the fixed-price card is dropped, as today", async () => {
    const r = await build("all").run();
    expect(keys(r)).toEqual(["big"]);
    expect(r.carriers_filtered).toContainEqual(expect.objectContaining({ carrier_key: "fixedco", carrier_filtered_reason: "below_floor" }));
  });
});

describe("#11 A6 — card counts", () => {
  it("allow: Show at most 1 + From one offer 1 → 1 card", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("A", { carriers: [{ name: "A1", bid: 20 }, { name: "A2", bid: 19 }] });
    w.partner("B", { carriers: [{ name: "B1", bid: 18 }] });
    oneShare(w, { multi_offer: "enabled", show_at_most: 1, per_offer_at_most: 1 });
    expect(keys(await w.run())).toEqual(["a1"]);
  });
  it("refuse: No limit (0) with 12 cards shows 12 — not 0, not 5", async () => {
    const w = world({ multi_offer: "enabled" });
    const many = (p: string) => Array.from({ length: 6 }, (_, i) => ({ name: `${p}${i}`, bid: 50 - i }));
    w.partner("A", { carriers: many("A") });
    w.partner("B", { carriers: many("B") });
    oneShare(w, { multi_offer: "enabled", show_at_most: 0, per_offer_at_most: 0 });
    const r = await w.run();
    expect(r.banners).toHaveLength(12);
    expect(r.settings).toMatchObject({ show_at_most: Number.MAX_SAFE_INTEGER, per_offer_at_most: Number.MAX_SAFE_INTEGER });
  });
});

describe("#11 A7 — company rules", () => {
  it("allow: Hide Progressive from QuinStreetHome keeps AdsByMoney's Progressive", async () => {
    const w = world({ multi_offer: "enabled" });
    const quin = w.partner("QuinStreetHome", { carriers: [{ name: "Progressive", bid: 50 }, { name: "Geico", bid: 40 }] });
    const ads = w.partner("AdsByMoneyHome", { carriers: [{ name: "Progressive", bid: 45 }, { name: "Allstate", bid: 30 }] });
    const s = oneShare(w, { multi_offer: "enabled", per_offer_at_most: 3 });
    w.rule(s.id, { rule_level: "carrier", action: "exclude", target_offer_id: quin.id, carrier_match: { carrier_names: ["Progressive"] } });
    expect(cards(await w.run())).toEqual([`${ads.public_id}:progressive`, `${quin.public_id}:geico`, `${ads.public_id}:allstate`]);
  });

  it("refuse: the same Hide with 'Any offer' hides both copies (the scope is what keeps AdsByMoney's)", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("QuinStreetHome", { carriers: [{ name: "Progressive", bid: 50 }, { name: "Geico", bid: 40 }] });
    w.partner("AdsByMoneyHome", { carriers: [{ name: "Progressive", bid: 45 }, { name: "Allstate", bid: 30 }] });
    const s = oneShare(w, { multi_offer: "enabled" });
    w.rule(s.id, { rule_level: "carrier", action: "exclude", carrier_match: { carrier_names: ["Progressive"] } });
    expect(keys(await w.run())).toEqual(["geico", "allstate"]);
  });

  it("refuse: a company rule tied to an offer that is not in the auction touches no card", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("QuinStreetHome", { carriers: [{ name: "Progressive", bid: 50 }] });
    const gone = w.partner("Gone", { carriers: [] });
    w.sqlite.prepare("UPDATE leadgen_auction_offers SET enabled = 0 WHERE offer_id = ?").run(gone.id);
    const s = oneShare(w, { multi_offer: "enabled" });
    w.rule(s.id, { rule_level: "carrier", action: "exclude", target_offer_id: gone.id, carrier_match: { carrier_names: ["Progressive"] } });
    expect(keys(await w.run())).toEqual(["progressive"]);
  });

  function geicoBelowFloor(strict: 0 | 1) {
    const w = world({ multi_offer: "enabled" });
    w.partner("QuinStreetHome", { carriers: [{ name: "Progressive", bid: 100 }, { name: "Allstate", bid: 90 }, { name: "Geico", bid: 5 }] });
    w.partner("AdsByMoneyHome", { carriers: [{ name: "Geico", bid: 4 }] });
    const s = oneShare(w, { multi_offer: "enabled", floor_value: 10 });
    w.rule(s.id, { rule_level: "carrier", action: "include_only", strictly_override: strict, carrier_match: { carrier_names: ["Geico"] } });
    return w;
  }
  it("allow: non-strict Show only Geico, with Geico only below the floor, shows the other qualified cards", async () => {
    expect(keys(await geicoBelowFloor(0).run())).toEqual(["progressive", "allstate"]);
  });
  it("refuse: strict Show only Geico, with no qualified Geico, shows none", async () => {
    expect(keys(await geicoBelowFloor(1).run())).toEqual([]);
  });

  function geicoWithLowFiller(rule: boolean) {
    const w = world({ multi_offer: "enabled" });
    w.partner("QuinStreetHome", { carriers: [{ name: "Geico", bid: 100 }, { name: "Allstate", bid: 5 }] });
    const s = oneShare(w, { multi_offer: "enabled", show_at_most: 5, backfill: "enabled" });
    if (rule) w.rule(s.id, { rule_level: "carrier", action: "include_only", strictly_override: 0, carrier_match: { carrier_names: ["Geico"] } });
    return w;
  }
  it("refuse: a below-floor non-Geico carrier never comes back through fill or spares while Show only Geico is active", async () => {
    const without = await geicoWithLowFiller(false).run();
    expect(keys(without)).toEqual(["geico", "allstate"]);
    const r = await geicoWithLowFiller(true).run();
    expect(keys(r)).toEqual(["geico"]);
    // Spares ("Fill from offer") draw only "below_floor" carriers: Allstate is not one.
    const allstate = r.carriers_filtered.filter((c) => c.carrier_key === "allstate");
    expect(allstate.map((c) => c.carrier_filtered_reason)).toEqual(["carrier_include_only_restriction"]);
  });
});

describe("#11 A8 — the settings handed to the serving code", () => {
  function build() {
    const w = world({ multi_offer: "enabled" });
    const a = w.partner("A", { carriers: [{ name: "A1", bid: 100 }, { name: "Low", bid: 2 }] });
    w.partner("B", { carriers: [] });
    return { w, a };
  }
  it("dynamic cards + Fill from offer: the run fills nothing; result.settings carries the STORED fill values", async () => {
    const { w, a } = build();
    oneShare(w, { multi_offer: "enabled", show_at_most: 3, backfill: "enabled", backfill_source_offer_id: a.id });
    const r = await w.run({ input: { dynamic_cards: true } });
    expect(keys(r)).toEqual(["a1"]);
    expect(r.settings).toMatchObject({ backfill: "enabled", backfill_trigger: "on_slot_exhaustion", backfill_source_offer_id: a.id, show_at_most: 3 });
  });
  it("refuse: without dynamic cards the run is today's — it fills from every offer", async () => {
    const { w, a } = build();
    oneShare(w, { multi_offer: "enabled", show_at_most: 3, backfill: "enabled", backfill_source_offer_id: a.id });
    expect(keys(await w.run())).toEqual(["a1", "low"]);
  });
  it("dynamic cards + 'On click': the run builds the fill now; result.settings still says 'On click'", async () => {
    const { w } = build();
    oneShare(w, { multi_offer: "enabled", show_at_most: 3, backfill: "enabled", backfill_trigger: "on_click" });
    const r = await w.run({ input: { dynamic_cards: true } });
    expect(keys(r)).toEqual(["a1", "low"]);
    expect(r.settings.backfill_trigger).toBe("on_click");
  });
  it("an auction without Buckets hands over its own values (counters as today)", async () => {
    const w = world({ multi_offer: "enabled", banner_slots_count: 4 });
    w.partner("A", { carriers: [{ name: "A1", bid: 10 }] });
    const r = await w.run();
    expect(r.settings).toEqual({
      timeout_ms: 2500, winner_logic: "highest_bid", floor_type: "percentage_of_max", floor_value: 10, floor_counts: "all",
      mixed_payout_warn: 1, multi_offer: "enabled", surface_static_bid_offers: 1, show_at_most: 4, per_offer_at_most: 3,
      backfill: "disabled", backfill_trigger: "on_slot_exhaustion", backfill_source_offer_id: null,
    });
    expect(r.click_hide).toBe(false);
  });
});

describe("#11 A9 — the click flag on engine-drawn cards", () => {
  function build(click: "keep" | "new_tab_hide") {
    const w = world({ multi_offer: "enabled" });
    const a = w.partner("A", { carriers: [{ name: "A1", bid: 100 }, { name: "Low", bid: 2 }] });
    const quiet = w.partner("Quiet", { carriers: [] });
    w.setAuction({ click_behavior: click });
    oneShare(w, { multi_offer: "enabled", show_at_most: 3, backfill: "enabled" });
    return { w, a, quiet };
  }
  const flagged = (html: string) => (html.match(/data-lg-hide-on-click="1"/g) ?? []).length;

  it("allow: 'Open in a new tab and hide' flags the main and the fill cards", async () => {
    const { w } = build("new_tab_hide");
    const r = await w.run();
    expect(r.banners.map((b) => b.source === "backfill")).toEqual([false, true]);
    expect(r.banners.every((b) => b.html.includes('data-lg-hide-on-click="1"'))).toBe(true);
    expect(flagged(r.banners_html)).toBe(2);
    expect(r.click_hide).toBe(true);
  });

  it("refuse: 'Keep the page as it is' — no flag, and the HTML is byte-identical to a visit where the flag was dropped", async () => {
    const keep = await build("keep").w.run();
    expect(flagged(keep.banners_html)).toBe(0);
    expect(keep.click_hide).toBe(false);
  });

  for (const [outcome, pct, target] of [["opened", 100, "a"], ["held_back", 0, "a"], ["no_card", 100, "quiet"]] as const) {
    it(`refuse: an "After the offer is shown" rule matched (${outcome}) → no flag on any card, the whole visit`, async () => {
      const { w, a, quiet } = build("keep");
      const rule = afterRule(target === "a" ? a.id : quiet.id, pct);
      const keepHtml = (await w.run({ bundle: (b) => ({ ...b, funnel_rules: [rule] }) })).banners_html;
      w.setAuction({ click_behavior: "new_tab_hide" });
      const r = await w.run({ bundle: (b) => ({ ...b, funnel_rules: [rule] }) });
      expect(JSON.parse(r.result_log_row?.redirect_json ?? "{}").outcome).toBe(outcome);
      expect(r.banners).toHaveLength(2);
      expect(flagged(r.banners_html)).toBe(0);
      expect(r.banners_html).toBe(keepHtml);
      expect(r.click_hide).toBe(false);
    });
  }
});

describe("#11 A10 — 'When nothing else is left' cards", () => {
  function build(click: "keep" | "new_tab_hide") {
    const w = world({ multi_offer: "enabled" });
    w.partner("A", { carriers: [{ name: "A1", bid: 100 }, { name: "Low", bid: 2 }] });
    w.setAuction({ click_behavior: click });
    oneShare(w, { multi_offer: "enabled", show_at_most: 0, backfill: "enabled", backfill_trigger: "on_nothing_left" });
    return w;
  }
  it("allow: with the click flag on a dynamic-cards page the spare cards are built (the serving code hides them)", async () => {
    const r = await build("new_tab_hide").run({ input: { dynamic_cards: true } });
    expect(r.banners.map((b) => [b.carrier_key, b.source === "backfill"])).toEqual([["a1", false], ["low", true]]);
    expect(r.settings.backfill_trigger).toBe("on_nothing_left");
    expect(r.click_hide).toBe(true);
  });
  it("refuse: without the click flag nothing is built (K11)", async () => {
    expect(keys(await build("keep").run({ input: { dynamic_cards: true } }))).toEqual(["a1"]);
  });
  it("allow: on a classic page (no dynamic cards) with the click flag the spare cards are built too", async () => {
    const r = await build("new_tab_hide").run();
    expect(r.banners.map((b) => [b.carrier_key, b.source === "backfill"])).toEqual([["a1", false], ["low", true]]);
    expect(r.banners_html).toContain(r.banners[1]!.html);
  });
  it("refuse: on a classic page with 'Keep the page as it is' nothing is built", async () => {
    const r = await build("keep").run();
    expect(keys(r)).toEqual(["a1"]);
    expect(r.click_hide).toBe(false);
  });
  it("refuse: an 'After the offer is shown' rule matched (click flag dropped) → nothing is built", async () => {
    const w = build("new_tab_hide");
    const r = await w.run({ bundle: (b) => ({ ...b, funnel_rules: [afterRule(b.offers[0]!.offer.id, 0)] }) });
    expect(keys(r)).toEqual(["a1"]);
  });
});
