// Ticket #11 A11: one engine test per coverage-matrix case (plan section E),
// each built exactly as its "After the fix" column says: Auction → Who goes
// where → Bucket → share → settings and rules. Same real-rows world as the
// A1–A10 tests (leadgen-11-engine-fixture.ts).

import { afterEach, describe, expect, it } from "vitest";
import { cards, keys, makeWorld, type World } from "./leadgen-11-engine-fixture";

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

const is = (field: string, value: string) => ({ groups: [{ field, op: "eq", value }] });
const flagged = (html: string) => (html.match(/data-lg-hide-on-click="1"/g) ?? []).length;

describe("#11 A11 coverage scenarios (plan section E, 'after' column)", () => {
  it("T1: wait per Bucket — Bucket 'Fast' waits 1500 ms, everyone else 2500 ms", async () => {
    const w = world({ timeout_ms: 2500 });
    w.partner("Quin", { carriers: [{ name: "Geico", bid: 10 }], delayMs: 1600 });
    w.share(w.bucket("Fast", { position: 1, conditions: is("speed", "fast") }), 100, { timeout_ms: 1500 });
    w.share(w.bucket("Everyone else", { position: 2 }), 100, { timeout_ms: 2500 });
    const fast = await w.run({ answers: { speed: "fast" } });
    expect(fast.events.some((e) => e.event_type === "auction_offer_timeout")).toBe(true);
    expect(keys(fast)).toEqual([]);
    const slow = await w.run({ answers: { speed: "slow" }, visitor: "visitor-2" });
    expect(keys(slow)).toEqual(["geico"]);
  });

  it("T2: renters get 1 card through a forced offer; owners get the winner only, between QuinStreet and AdsByMoney, 1 card", async () => {
    const w = world({ multi_offer: "enabled" });
    const quin = w.partner("QuinStreetHome", { carriers: [{ name: "Progressive", bid: 50 }, { name: "Geico", bid: 40 }] });
    const ads = w.partner("AdsByMoneyHome", { carriers: [{ name: "Allstate", bid: 60 }] });
    w.partner("Other", { carriers: [{ name: "State Farm", bid: 70 }] });
    const fixed = w.fixed("FixedCo", 3);
    const renters = w.share(w.bucket("Renters", { position: 1, conditions: is("home", "rent") }), 100, { multi_offer: "enabled", show_at_most: 1 });
    w.rule(renters.id, { rule_level: "offer", action: "include_only", target_offer_id: fixed.id });
    const owners = w.share(w.bucket("Owners", { position: 2, conditions: is("home", "own") }), 100, {
      winner_logic: "highest_bid", multi_offer: "disabled", per_offer_at_most: 1, show_at_most: 1, surface_static_bid_offers: 0,
    });
    w.rule(owners.id, { rule_level: "offer", action: "include_only", target_offer_id: quin.id });
    w.rule(owners.id, { rule_level: "offer", action: "include_only", target_offer_id: ads.id });
    w.share(w.bucket("Everyone else", { position: 3 }), 100, { multi_offer: "enabled" });

    expect(cards(await w.run({ answers: { home: "rent" } }))).toEqual([`${fixed.public_id}:fixedco`]);
    const owner = await w.run({ answers: { home: "own" }, visitor: "visitor-2" });
    expect(cards(owner)).toEqual([`${ads.public_id}:allstate`]);
    expect(owner.explain.winner?.offer_id).toBe(ads.public_id);
  });

  it("T4: in Bucket 'Bundle' Progressive is hidden even when it wins; elsewhere it shows first", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("QuinStreetHome", { carriers: [{ name: "Progressive", bid: 90 }, { name: "Geico", bid: 30 }] });
    w.partner("AdsByMoneyHome", { carriers: [{ name: "Allstate", bid: 50 }] });
    const bundle = w.share(w.bucket("Bundle", { position: 1, conditions: is("bundle", "yes") }), 100, { multi_offer: "enabled" });
    w.rule(bundle.id, { rule_level: "carrier", action: "exclude", carrier_match: { carrier_names: ["Progressive"] } });
    w.share(w.bucket("Everyone else", { position: 2 }), 100, { multi_offer: "enabled" });
    expect(keys(await w.run({ answers: { bundle: "yes" } }))).toEqual(["allstate", "geico"]);
    expect(keys(await w.run({ answers: { bundle: "no" }, visitor: "visitor-2" }))).toEqual(["progressive", "allstate", "geico"]);
  });

  it("T5: QuinStreet shows 5 and every card carries 'open in a new tab and hide that card'", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("QuinStreetHome", { carriers: ["Progressive", "Geico", "Allstate", "Kin", "Lemonade"].map((name, i) => ({ name, bid: 50 - i })) });
    w.setAuction({ click_behavior: "new_tab_hide" });
    w.share(w.bucket("Everyone else", { position: 1 }), 100, { multi_offer: "enabled", show_at_most: 5, per_offer_at_most: 5, floor_value: 0 });
    const r = await w.run();
    expect(keys(r)).toEqual(["progressive", "geico", "allstate", "kin", "lemonade"]);
    expect(flagged(r.banners_html)).toBe(5);
    expect(r.banners.map((b) => /data-lg-company="([^"]+)"/.exec(b.html)?.[1])).toEqual(["progressive", "geico", "allstate", "kin", "lemonade"]);
    expect(r.click_hide).toBe(true);
  });

  it("T6: Fundera's one card is the whole offer, and it carries the click flag", async () => {
    const w = world({ multi_offer: "disabled" });
    w.partner("Fundera", { carriers: [{ name: "Fundera", bid: 40 }, { name: "Fundera Plus", bid: 30 }] });
    w.setAuction({ click_behavior: "new_tab_hide" });
    w.share(w.bucket("Everyone else", { position: 1 }), 100, { multi_offer: "disabled", per_offer_at_most: 1 });
    const r = await w.run();
    expect(keys(r)).toEqual(["fundera"]);
    expect(flagged(r.banners_html)).toBe(1);
    expect(r.banners[0]?.html).toContain('data-lg-company="fundera"');
  });

  it("B1: renters see 1 card, owners up to 4", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("Quin", { carriers: Array.from({ length: 6 }, (_, i) => ({ name: `C${i}`, bid: 50 - i })) });
    w.share(w.bucket("Renters", { position: 1, conditions: is("home_renter", "Rent") }), 100, { multi_offer: "enabled", show_at_most: 1, per_offer_at_most: 0 });
    w.share(w.bucket("Owners", { position: 2 }), 100, { multi_offer: "enabled", show_at_most: 4, per_offer_at_most: 0 });
    expect(keys(await w.run({ answers: { home_renter: "Rent" } }))).toHaveLength(1);
    expect(keys(await w.run({ answers: { home_renter: "Own" }, visitor: "visitor-2" }))).toEqual(["c0", "c1", "c2", "c3"]);
  });

  it("O1: one Bucket, shares 50/50 with floor 10% and 20%, taken in turns", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("Quin", { carriers: [{ name: "Top", bid: 100 }, { name: "Fifteen", bid: 15 }] });
    const b = w.bucket("Everyone else", { position: 1 });
    const ten = w.share(b, 50, { multi_offer: "enabled", floor_value: 10 }, 1);
    const twenty = w.share(b, 50, { multi_offer: "enabled", floor_value: 20 }, 2);
    const first = await w.run({ visitor: "v1" });
    expect(first.explain.bucket?.share_id).toBe(ten.public_id);
    expect(keys(first)).toEqual(["top", "fifteen"]);
    // The first visitor was counted (persistAuctionResult); the next takes the 20% share.
    w.sqlite.prepare("INSERT INTO leadgen_auction_share_turns (share_id, bucket_revision, visitors) VALUES (?, 1, 1)").run(ten.id);
    const second = await w.run({ visitor: "v2" });
    expect(second.explain.bucket?.share_id).toBe(twenty.public_id);
    expect(keys(second)).toEqual(["top"]);
  });

  it("O2: Show only Geico/Progressive from QuinStreetHome, 'Show the others' — scoped to that offer; if neither is there, QuinStreet's others show", async () => {
    const build = (quinCarriers: Array<{ name: string; bid: number }>) => {
      const w = world({ multi_offer: "enabled" });
      const quin = w.partner("QuinStreetHome", { carriers: quinCarriers });
      const ads = w.partner("AdsByMoneyHome", { carriers: [{ name: "Liberty", bid: 45 }, { name: "Farmers", bid: 30 }] });
      const s = w.share(w.bucket("Everyone else", { position: 1 }), 100, { multi_offer: "enabled" });
      w.rule(s.id, { rule_level: "carrier", action: "include_only", strictly_override: 0, target_offer_id: quin.id, carrier_match: { carrier_names: ["Geico", "Progressive"] } });
      return { w, quin, ads };
    };
    const withGeico = build([{ name: "Geico", bid: 50 }, { name: "Allstate", bid: 40 }]);
    expect(cards(await withGeico.w.run())).toEqual([
      `${withGeico.quin.public_id}:geico`, `${withGeico.ads.public_id}:liberty`, `${withGeico.ads.public_id}:farmers`,
    ]);
    const neither = build([{ name: "Allstate", bid: 50 }, { name: "Kin", bid: 40 }]);
    expect(keys(await neither.w.run())).toEqual(["allstate", "liberty", "kin", "farmers"]);
  });

  it("O3: Hide Progressive from AdsByMoneyHome only — QuinStreet's Progressive stays", async () => {
    const w = world({ multi_offer: "enabled" });
    const quin = w.partner("QuinStreetHome", { carriers: [{ name: "Progressive", bid: 50 }] });
    const ads = w.partner("AdsByMoneyHome", { carriers: [{ name: "Progressive", bid: 60 }, { name: "Allstate", bid: 30 }] });
    const s = w.share(w.bucket("Everyone else", { position: 1 }), 100, { multi_offer: "enabled" });
    w.rule(s.id, { rule_level: "carrier", action: "exclude", target_offer_id: ads.id, carrier_match: { carrier_names: ["Progressive"] } });
    expect(cards(await w.run())).toEqual([`${quin.public_id}:progressive`, `${ads.public_id}:allstate`]);
  });

  it("O5: Show 'All, one per company' never shows one company twice across partners", async () => {
    const w = world({ multi_offer: "enabled" });
    const quin = w.partner("QuinStreetHome", { carriers: [{ name: "Progressive", bid: 50 }, { name: "Geico", bid: 40 }] });
    const ads = w.partner("AdsByMoneyHome", { carriers: [{ name: "Progressive", bid: 45 }, { name: "Allstate", bid: 30 }] });
    w.share(w.bucket("Everyone else", { position: 1 }), 100, { multi_offer: "enabled_unique" });
    expect(cards(await w.run())).toEqual([`${quin.public_id}:progressive`, `${quin.public_id}:geico`, `${ads.public_id}:allstate`]);
  });

  it("I4: with 'Include fixed-price offers' and 'counts: Only offers that bid' a fixed-price card is never floored", async () => {
    const w = world({ multi_offer: "disabled" });
    w.partner("Quin", { carriers: [{ name: "Big", bid: 100 }] });
    w.fixed("FixedCo", 3);
    w.share(w.bucket("Everyone else", { position: 1 }), 100, { multi_offer: "disabled", surface_static_bid_offers: 1, floor_counts: "bidding", floor_value: 10 });
    expect(keys(await w.run())).toEqual(["big", "fixedco"]);
  });

  it("I14: 'Show at most: No limit' and 'From one offer: No limit' show every card", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("Quin", { carriers: Array.from({ length: 9 }, (_, i) => ({ name: `C${i}`, bid: 50 - i })) });
    w.share(w.bucket("Everyone else", { position: 1 }), 100, { multi_offer: "enabled", show_at_most: 0, per_offer_at_most: 0 });
    expect(keys(await w.run())).toHaveLength(9);
  });

  it("I16: below-floor cards come only after every card was clicked — built as hidden 'When nothing else is left' spares, after the shown ones", async () => {
    const w = world({ multi_offer: "enabled" });
    w.partner("Quin", { carriers: [{ name: "Big", bid: 100 }, { name: "Mid", bid: 80 }, { name: "Low", bid: 2 }] });
    w.setAuction({ click_behavior: "new_tab_hide" });
    w.share(w.bucket("Everyone else", { position: 1 }), 100, {
      multi_offer: "enabled", show_at_most: 0, backfill: "enabled", backfill_trigger: "on_nothing_left",
    });
    const r = await w.run({ input: { dynamic_cards: true } });
    expect(r.banners.map((b) => [b.carrier_key, b.source === "backfill"])).toEqual([["big", false], ["mid", false], ["low", true]]);
    expect(flagged(r.banners_html)).toBe(3);
    expect(r.settings.backfill_trigger).toBe("on_nothing_left");
  });
});
