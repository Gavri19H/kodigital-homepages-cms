import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { mintFunnelAttempt } from "../src/public/leadgen/attempt";
import { computeSectionOrderHash } from "../src/public/leadgen/config-dto";
import * as resolver from "../src/public/leadgen/resolver";
import { loadAuctionBundle, runAuction, type AuctionBundle } from "../src/public/leadgen/auction/engine";
import { dynamicCardBundle, serveLeadgenAuction } from "../src/public/leadgen/serve-auction";
import { fillFromSource, presentCards, reserveSource } from "../src/public/leadgen/dynamic/auction-presentation";
import {
  attachOffer, carrierBody, ctxCapture, makeResolved, NO_BINDING, seedAuction, seedAuctionOffer, stubLeadgenFetch,
} from "./helpers/leadgen-analytics-harness";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const db = createDb();
const bindings = env(db);
let bundle: AuctionBundle;
beforeAll(async () => {
  const auction = seedAuction(db);
  bundle = await loadAuctionBundle(bindings.DB, {
    ...auction, render_mode: "progressive", backfill: "enabled", backfill_trigger: "on_click",
  }, null);
});
afterAll(() => db.close());

function split(settings: string | null): AuctionBundle {
  return { ...bundle, auction: { ...bundle.auction, dyn_settings_json: settings } };
}

it.each([10, 0])("restricts opted-in backfill without changing the winner or rebidding (floor %i)", async floor => {
  const auction = seedAuction(db, { floor_type: "absolute_bid", floor_value: floor, banner_slots_count: 2, multi_offer: "disabled" });
  const first = seedAuctionOffer(db), second = seedAuctionOffer(db);
  attachOffer(db, auction.id, first);
  attachOffer(db, auction.id, second, 1);
  db.prepare("UPDATE leadgen_offers SET endpoint_production=? WHERE id=?")
    .run("https://second.invalid/quote", second.offer_id);
  const input = await loadAuctionBundle(bindings.DB, {
    ...auction, max_carriers_per_offer: 1, backfill: "enabled_unique", backfill_source_offer_id: second.offer_id,
  }, null);
  const resolved = { ...makeResolved(), dyn: { quote: {} } };
  const { providerCalls } = stubLeadgenFetch(url => new Response(carrierBody(url.startsWith("https://second.invalid/")
    ? [{ name: "Selected spare", bid: 2 }]
    : [{ name: "Winner", bid: 20 }, { name: "Highest spare", bid: 8 }])));
  async function run(settings: string | null, source = second.offer_id) {
    const original = { ...input, auction: { ...input.auction, dyn_settings_json: settings, backfill_source_offer_id: source } };
    // #11: the check only says "dynamic"; the engine adjusts its own fill, the source pool is picked after.
    const prepared = await dynamicCardBundle(bindings, resolved, original);
    const before = providerCalls.length;
    const primary = await runAuction(bindings, {
      resolved, bundle: original, environment: "production", binding: NO_BINDING,
      session_id: null, raw_answers: {}, clicked: [], ...(prepared ? { dynamic_cards: true as const } : {}),
    }, { dryRun: true });
    const reserve = prepared ? reserveSource(original, primary) : undefined;
    const result = reserve ? await fillFromSource(bindings.DB, reserve, primary, [],
      new Request("https://site.invalid/lg/auction"), resolved) : primary;
    if (!prepared) expect(presentCards(original.auction, result)).toBe(result.banners_html);
    expect(providerCalls.length - before).toBe(2);
    expect(result.explain.winner?.offer_id).toBe(first.offer_public_id);
    expect(JSON.parse(result.result_log_row!.carriers_shown_json)).toEqual(result.banners.map(b => ({
      offer_id: b.offer_public_id, carrier_key: b.carrier_key, slot: b.slot, bid: b.bid,
    })));
    expect(result.impression_rows.filter(r => r.event_type === "carrier_impression").map(r => r.offer_id))
      .toEqual(result.banners.map(b => b.offer_public_id));
    if (prepared && source !== first.offer_id) {
      expect(result.banners_html).not.toContain("Highest spare");
      if (source === second.offer_id) {
        expect(result.banners_html).toContain("Selected spare");
        expect(result.banners_html).toContain("/lg/lc/" + second.offer_public_id);
        expect(result.impression_rows.slice(-2)).toMatchObject(["carrier_impression", "offer_impression"].map(event_type =>
          ({ event_type, slot_index: 2, banner_render_id: result.banner_render_ids[1], placement_id: second.placement_external_id })));
      }
    }
    expect(result.impression_rows.filter(r => r.event_type === "offer_impression").map(r => r.offer_id))
      .toEqual([...new Set(result.banners.map(b => b.offer_public_id))]);
    return result.banners.map(card => [card.offer_public_id, card.bid]);
  }
  try {
    const winner = [first.offer_public_id, 20];
    expect(await run(null)).toEqual([winner, [first.offer_public_id, 8]]);
    expect(await run('{"dynamic_cards":true}')).toEqual([winner, [second.offer_public_id, 2]]);
    expect(await run('{"dynamic_cards":true}', first.offer_id)).toEqual([winner, [first.offer_public_id, 8]]);
    expect(await run('{"dynamic_cards":true}', -1)).toEqual([winner]);
  } finally { vi.unstubAllGlobals(); }
});

it("serves signed dynamic requests with the saved timing, exclusions and matching persisted slots", async () => {
  const auction = seedAuction(db, { floor_type: "absolute_bid", floor_value: 10, banner_slots_count: 2 });
  const first = seedAuctionOffer(db), second = seedAuctionOffer(db);
  attachOffer(db, auction.id, first);
  attachOffer(db, auction.id, second, 1);
  db.prepare("UPDATE leadgen_offers SET endpoint_production=? WHERE id=?").run("https://second.invalid/", second.offer_id);
  db.prepare(`UPDATE leadgen_auctions SET render_mode='progressive', backfill='enabled_unique',
    backfill_trigger='on_dismiss', backfill_source_offer_id=?, remove_clicked_offers=1, removal_scope='carrier' WHERE id=?`)
    .run(second.offer_id, auction.id);
  const environment = { ...bindings, LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() };
  const resolved = { ...makeResolved(), dyn: { quote: {} } };
  resolved.variant.auction_id = auction.id;
  const attempt = await mintFunnelAttempt(environment, resolved);
  db.prepare("INSERT INTO leadgen_session_clicked_offers (funnel_attempt_id, offer_id, carrier_key) VALUES (?, ?, ?)")
    .run(attempt.funnel_attempt_id, second.offer_id, "clicked");
  const lookup = vi.spyOn(resolver, "resolveActivatedFunnelByVariant").mockResolvedValue(resolved);
  const { providerCalls } = stubLeadgenFetch(url => new Response(carrierBody(url.startsWith("https://second.invalid/")
    ? [{ name: "W-in-ner", bid: 9 }, { name: "Clicked", bid: 7 }, { name: "Available", bid: 2 }]
    : [{ name: "Winner", bid: 20 }, { name: "Other", bid: 8 }])));
  async function serve(pageViewId = "pv-1") {
    const { ctx, promises } = ctxCapture();
    const raw = new Request("https://site.invalid/lg/auction", { method: "POST", body: JSON.stringify({
      ...attempt, funnel_variant_id: resolved.variant.public_id, section_order_hash: computeSectionOrderHash(resolved),
      page_view_id: pageViewId,
    }) });
    const response = await serveLeadgenAuction({
      req: { raw, url: raw.url, header: () => undefined, json: () => raw.json() },
      env: environment, executionCtx: ctx, get: () => ({ siteId: resolved.site_quote.site_id }),
    } as never);
    await Promise.all(promises);
    expect(response.status).toBe(200);
    return await response.json() as { auction_instance_id: string; banners_html: string; banners: unknown[]; impressions: unknown[] };
  }
  try {
    const ordinary = await serve();
    expect(ordinary.banners).toHaveLength(1);
    expect(ordinary.banners_html).not.toMatch(/data-lg-(reserve|dismiss-card|progressive)|lg-card-in/);
    db.prepare("UPDATE leadgen_auctions SET dyn_settings_json=? WHERE id=?").run('{"dynamic_cards":true}', auction.id);
    const page = await serve("pv-2");
    expect(providerCalls).toHaveLength(4);
    expect(page.banners).toMatchObject([{ source: "winner", bid: 20 }, { source: "backfill", bid: 2 }]);
    expect(page.banners_html).toContain('data-lg-reserve="dismiss" hidden');
    expect(page.banners_html).toContain("data-lg-dismiss-card");
    expect(page.banners_html).toContain('data-lg-progressive="1"');
    expect(page.impressions).toHaveLength(4);
    const log = db.prepare("SELECT carriers_shown_json FROM leadgen_auction_result_log WHERE auction_instance_id=?")
      .get(page.auction_instance_id) as { carriers_shown_json: string };
    expect(JSON.parse(log.carriers_shown_json)).toMatchObject([{ slot: 1, bid: 20 }, { slot: 2, bid: 2 }]);
  } finally { lookup.mockRestore(); vi.unstubAllGlobals(); }
});

it.each([false, true])("shows a lone reserve immediately and preserves accepted leads (send-only %s)", async sendOnly => {
  const auction = seedAuction(db, { floor_type: "absolute_bid", floor_value: 10, banner_slots_count: 1 });
  const first = seedAuctionOffer(db), second = seedAuctionOffer(db);
  attachOffer(db, auction.id, first);
  attachOffer(db, auction.id, second, 1);
  if (sendOnly) {
    db.prepare(`UPDATE leadgen_offers SET offer_type='cpl', bid_source='static', static_bid_value=15, send_only_json=? WHERE id=?`)
      .run(JSON.stringify({ display: "send_only", accept: { kind: "any_ok" } }), first.offer_id);
  }
  const original = await loadAuctionBundle(bindings.DB, {
    ...auction, backfill: "enabled", backfill_source_offer_id: second.offer_id, backfill_trigger: "on_click",
    dyn_settings_json: '{"dynamic_cards":true}',
  }, null);
  const resolved = makeResolved();
  const { providerCalls } = stubLeadgenFetch(() => new Response(carrierBody([{ name: "Available", bid: 2 }])));
  try {
    const primary = await runAuction(bindings, { resolved, bundle: original, environment: "production", binding: NO_BINDING,
      session_id: null, raw_answers: {}, clicked: [], dynamic_cards: true }, { dryRun: true });
    const source = reserveSource(original, primary);
    expect(primary.banners).toHaveLength(0);
    expect(primary.fill_reason).toBe(sendOnly ? "lead_sent" : undefined);
    const page = await fillFromSource(bindings.DB, source!, primary, [], new Request("https://site.invalid/"), resolved);
    expect(providerCalls).toHaveLength(2);
    expect(page.send_only_accepted).toBe(primary.send_only_accepted);
    expect(page.banners).toMatchObject([{ source: "backfill", offer_public_id: second.offer_public_id, slot: 1 }]);
    expect(page.status).toBe("ok");
    expect(page.fill_reason).toBeUndefined();
    expect(page.result_log_row?.unfilled_reason).toBeNull();
    expect(page.result_log_row?.winner_json).toBeNull();
    expect(page.events.filter(e => e.event_type === "auction_filled")).toHaveLength(1);
    expect(presentCards(original.auction, page)).not.toMatch(/data-lg-reserve|lg-lead-sent/);
  } finally { vi.unstubAllGlobals(); }
});

it("does no projection, asynchronous work or theme read without an explicit card setting", () => {
  const touch = vi.fn(() => { throw Error("Unexpected read"); });
  const resolved = new Proxy(makeResolved(), { get: touch });
  const environment = new Proxy(bindings, { get: touch });
  for (const settings of [null, "{}", '{"another":true}', '{"dynamic_cards":', '{"dynamic_cards":1}', '{"dynamic_cards":false}']) {
    const input = split(settings);
    expect(presentCards(input.auction, { banners: [], banners_html: "original" })).toBe("original");
    expect(dynamicCardBundle(environment, resolved, input)).toBeNull();
    input.auction.render_mode = "all_at_once";
    expect(dynamicCardBundle(environment, resolved, input)).toBeNull();
  }
  const disabled = split('{"dynamic_cards":true}');
  disabled.auction.render_mode = "all_at_once";
  disabled.auction.backfill = "disabled";
  expect(dynamicCardBundle(environment, resolved, disabled)).toBeNull();
  Object.defineProperty(disabled.auction, "dyn_settings_json", { get() { throw Error("Settings unavailable"); } });
  expect(dynamicCardBundle(environment, resolved, disabled)).toBeNull();
  expect(touch).not.toHaveBeenCalled();
});

it("measures incremental time per request over returning the live bundle", () => {
  const requests = [split(null), split('{"another":true}')];
  const resolved = makeResolved();
  const count = 100_000;
  function nanosPerRequest(pick: (input: AuctionBundle) => unknown) {
    let unchanged = 0;
    const start = performance.now();
    for (let i = 0; i < count; i++) {
      const request = requests[i % requests.length]!;
      if (pick(request) === request) unchanged++;
    }
    const elapsed = performance.now() - start;
    expect(unchanged).toBe(count);
    return elapsed * 1e6 / count;
  }
  const samples = Array.from({ length: 7 }, () => {
    const live = nanosPerRequest(input => input);
    const guarded = nanosPerRequest(input => dynamicCardBundle(bindings, resolved, input) ?? input);
    return guarded - live;
  }).sort((a, b) => a - b);
  const median = samples[3]!;
  console.info("Absent card setting, median added ns/request", median.toFixed(1));
  expect(median).toBeLessThan(100_000); // 0.1 ms, including local scheduling noise
});

it("falls back on config, theme and presentation failures and preserves the original auction", async () => {
  const input = split('{"dynamic_cards":true}');
  const classic = makeResolved();
  classic.quote.public_id = mintPublicId("quote");
  classic.funnel.public_id = mintPublicId("funnel");
  classic.variant.public_id = mintPublicId("funnel_variant");
  expect(await dynamicCardBundle(bindings, classic, input)).toBeNull();
  const broken = { ...classic };
  const projection = vi.fn(() => { throw Error("Cannot project sections"); });
  Object.defineProperty(broken, "sections", { get: projection });
  expect(await dynamicCardBundle(bindings, broken, input)).toBeNull();
  expect(projection).toHaveBeenCalled();
  const get = vi.fn(async () => { throw Error("Theme unavailable"); });
  const environment = { ...bindings, CACHE: { get } as unknown as KVNamespace };
  classic.funnel.theme_json = '{"theme_id":"thm_example"}';
  expect(await dynamicCardBundle(environment, classic, input)).toBeNull();
  expect(get).toHaveBeenCalledTimes(1);
  const dynamic = { ...classic, dyn: { quote: {} } };
  expect(await dynamicCardBundle(environment, dynamic, input)).toBe(true);
  expect(input.auction.backfill_trigger).toBe("on_click");
  expect(get).toHaveBeenCalledTimes(1);
  const backfill = split('{"dynamic_cards":true}');
  backfill.auction.render_mode = "all_at_once";
  expect(await dynamicCardBundle(environment, dynamic, backfill)).toBe(true);
  backfill.auction.backfill_source_offer_id = 123;
  Object.defineProperty(backfill, "offers", { get() { throw Error("Missing source offers"); } });
  // #11: the source pool is picked after the run; a bad one keeps the engine's cards.
  expect(reserveSource(backfill, { settings: { ...backfill.auction, show_at_most: 2, floor_counts: "all", per_offer_at_most: 3,
    mixed_payout_warn: 1, surface_static_bid_offers: 1 } })).toBeUndefined();
  const banners_html = '<a href="/">Card</a>';
  expect(presentCards(input.auction, {
    banners_html, get banners(): never { throw Error("Unavailable card details"); },
  })).toBe(banners_html);
});
