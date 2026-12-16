// #11 A-serve (contract section 5, S1-S4): the serving code reads the share the
// engine used (result.settings), keeps the dynamic-cards check free of reads,
// passes the click flag to the cards it draws, and hides the "When nothing
// else is left" cards. Full /lg/auction path: real engine, real cards, real
// local database (every migration, 0097 included); only the partners are
// stubbed and the funnel lookup is mocked, as in dyn-r7-auction-presentation.
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { AuctionShareSettings } from "../src/leadgen/auction-buckets";
import type { RenderedBannerSlot } from "../src/public/leadgen/auction/banner";
import { mintFunnelAttempt } from "../src/public/leadgen/attempt";
import { computeSectionOrderHash } from "../src/public/leadgen/config-dto";
import * as resolver from "../src/public/leadgen/resolver";
import { loadAuctionBundle } from "../src/public/leadgen/auction/engine";
import * as presentation from "../src/public/leadgen/dynamic/auction-presentation";
import { dynamicCardBundle, serveLeadgenAuction } from "../src/public/leadgen/serve-auction";
import {
  attachOffer, carrierBody, ctxCapture, makeResolved, seedAuction, seedAuctionOffer, stubLeadgenFetch, type SeededOffer,
} from "./helpers/leadgen-analytics-harness";
import { createDb, env } from "./helpers/x06-a2-sqlite";

// The "base" of the S2 read test: the same request with the dynamic-cards
// step switched off entirely.
// fills counts the "Fill from offer" calls the route makes.
const gate = vi.hoisted(() => ({ off: false, fills: 0, empties: 0 }));
vi.mock("../src/public/leadgen/dynamic/auction-presentation", async (original) => {
  const real = await original<typeof import("../src/public/leadgen/dynamic/auction-presentation")>();
  return {
    ...real,
    wantsDynamicCards: (...args: Parameters<typeof real.wantsDynamicCards>) => !gate.off && real.wantsDynamicCards(...args),
    fillFromSource: (...args: Parameters<typeof real.fillFromSource>) => { gate.fills++; return real.fillFromSource(...args); },
    presentEmptyReserves: (...args: Parameters<typeof real.presentEmptyReserves>) => { gate.empties++; return real.presentEmptyReserves(...args); },
  };
});

const db = createDb();
afterAll(() => db.close());
afterEach(() => { gate.off = false; gate.fills = 0; gate.empties = 0; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// Partner replies: the first offer has a winner and a below-floor card, the
// second ("Fill from offer") only below-floor cards.
beforeEach(() => {
  stubLeadgenFetch(url => new Response(carrierBody(url.startsWith("https://second.invalid/")
    ? [{ name: "Spare One", bid: 3 }, { name: "Spare Two", bid: 2 }]
    : [{ name: "Winner", bid: 20 }, { name: "Other", bid: 8 }])));
});

// The share columns exactly as migration 0097 names them.
type ShareColumns = Omit<AuctionShareSettings, "backfill_source_offer_id"> & { backfill_source_offer_id: number | null };
const SHARE: ShareColumns = {
  timeout_ms: 2500, winner_logic: "highest_bid", floor_type: "absolute_bid", floor_value: 10, floor_counts: "all",
  mixed_payout_warn: 1, multi_offer: "enabled", surface_static_bid_offers: 1, show_at_most: 3, per_offer_at_most: 3,
  backfill: "enabled", backfill_trigger: "on_click", backfill_source_offer_id: null,
};

interface Setup { auctionId: number; first: SeededOffer; second: SeededOffer }

// An auction whose own row says "fill Off, 1 card" (so only the share can
// explain a reserve), one Bucket with no conditions and one share (K3).
function setup(share: Partial<ShareColumns>, auction: { dyn?: string | null; click?: "keep" | "new_tab_hide" } = {}): Setup {
  const row = seedAuction(db, { floor_type: "absolute_bid", floor_value: 50, banner_slots_count: 1 });
  const first = seedAuctionOffer(db), second = seedAuctionOffer(db);
  attachOffer(db, row.id, first);
  attachOffer(db, row.id, second, 1);
  db.prepare("UPDATE leadgen_offers SET endpoint_production=? WHERE id=?").run("https://second.invalid/quote", second.offer_id);
  db.prepare("UPDATE leadgen_auctions SET dyn_settings_json=?, click_behavior=? WHERE id=?")
    .run(auction.dyn === undefined ? '{"dynamic_cards":true}' : auction.dyn, auction.click ?? "keep", row.id);
  const bucket = mintPublicId("auction_bucket");
  db.prepare("INSERT INTO leadgen_auction_buckets (public_id, auction_id, name) VALUES (?, ?, 'Everyone else')").run(bucket, row.id);
  const { id: bucketId } = db.prepare("SELECT id FROM leadgen_auction_buckets WHERE public_id=?").get(bucket) as { id: number };
  const cols = { ...SHARE, ...share };
  const names = Object.keys(cols);
  db.prepare(`INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, ${names.join(", ")})
    VALUES (?, ?, 'Everyone', 100, ${names.map(() => "?").join(", ")})`)
    .run(mintPublicId("auction_share"), bucketId, ...Object.values(cols));
  return { auctionId: row.id, first, second };
}

interface Served { banners_html: string; banners: Array<Pick<RenderedBannerSlot, "source" | "offer_public_id" | "carrier_key">> }

// One POST /lg/auction, as the existing dynamic-cards route test sends it.
async function serve(s: Setup, opts: { dynPage?: boolean; spy?: { sql: string[]; kv: string[] } } = {}): Promise<Served> {
  const resolved = { ...makeResolved(), ...(opts.dynPage === false ? {} : { dyn: { quote: {} } }) };
  resolved.variant.auction_id = s.auctionId;
  if (opts.dynPage === false) {
    // A classic page: only the theme can say it runs dynamic cards (a KV read).
    resolved.quote.public_id = mintPublicId("quote");
    resolved.funnel.public_id = mintPublicId("funnel");
    resolved.variant.public_id = mintPublicId("funnel_variant");
    resolved.funnel.theme_json = '{"theme_id":"thm_example"}';
  }
  const base = env(db);
  const environment = { ...base, LEADGEN_CONFIG_SIGNING_KEY: "k".repeat(64) };
  const attempt = await mintFunnelAttempt(environment, resolved);
  if (opts.spy) {
    const { sql, kv } = opts.spy;
    const real = base.DB;
    environment.DB = { prepare: (q: string) => { sql.push(q); return real.prepare(q); },
      batch: (st: D1PreparedStatement[]) => real.batch(st) } as unknown as D1Database;
    environment.CACHE = { get: async (key: string) => { kv.push(key); return null; } } as unknown as KVNamespace;
  }
  vi.spyOn(resolver, "resolveActivatedFunnelByVariant").mockResolvedValue(resolved);
  const { ctx, promises } = ctxCapture();
  const raw = new Request("https://site.invalid/lg/auction", { method: "POST", body: JSON.stringify({
    ...attempt, funnel_variant_id: resolved.variant.public_id, section_order_hash: computeSectionOrderHash(resolved),
  }) });
  const response = await serveLeadgenAuction({
    req: { raw, url: raw.url, header: () => undefined, json: () => raw.json() },
    env: environment, executionCtx: ctx, get: () => ({ siteId: resolved.site_quote.site_id }),
  } as never);
  await Promise.all(promises);
  expect(response.status).toBe(200);
  return await response.json() as Served;
}

// The card anchors (the clickable card itself), in page order.
const anchors = (html: string) => (html.match(/<a\s[^>]*>/g) ?? []).filter(a => a.includes('class="lg-banner"'));
const visible = (html: string) => anchors(html).filter(a => !/\shidden[\s>]/.test(a));

// ---------------------------------------------------------------------------
// S1 settings after the run
// ---------------------------------------------------------------------------

it("S1 allow: a share with fill On click from one source offer still reserves that offer's cards", async () => {
  const s = setup({});
  db.prepare("UPDATE leadgen_auction_bucket_shares SET backfill_source_offer_id=? WHERE bucket_id IN (SELECT id FROM leadgen_auction_buckets WHERE auction_id=?)")
    .run(s.second.offer_id, s.auctionId);
  const page = await serve(s);
  // The auction row says fill Off and 1 card: only the share explains these.
  expect(page.banners.map(b => [b.source, b.offer_public_id])).toEqual([
    ["winner", s.first.offer_public_id], ["backfill", s.second.offer_public_id], ["backfill", s.second.offer_public_id],
  ]);
  expect(page.banners_html).not.toContain("Other");
  expect(anchors(page.banners_html).filter(a => a.includes('data-lg-reserve="click" hidden style="display:none"'))).toHaveLength(2);
  expect(visible(page.banners_html)).toHaveLength(1);
});

it("S1 refuse: a live-shaped share (fill Off) takes no new branch and the page is the engine's own cards", async () => {
  const s = setup({ backfill: "disabled", backfill_trigger: "on_slot_exhaustion" }, { dyn: null });
  const page = await serve(s);
  expect(page.banners.map(b => b.source)).toEqual(["winner"]);
  expect(page.banners_html).not.toMatch(/data-lg-(reserve|dismiss-card|progressive|hide-on-click)|lg-card-in/);
  expect(gate.fills).toBe(0);
});

it("S1: presentCards marks spares by the share's trigger, not the auction row's", () => {
  const row = { ...setupRow(), backfill_trigger: "on_click" as const, backfill: "enabled" as const, render_mode: "all_at_once" as const };
  const banners = [card("winner", 1), card("backfill", 2)];
  const html = banners.map(b => b.html).join("");
  const settings = { ...SHARE, backfill_trigger: "on_dismiss" as const };
  const out = presentation.presentCards(row, { banners, banners_html: html, settings });
  expect(out).toContain('data-lg-reserve="dismiss" hidden');
  expect(out).toContain("data-lg-dismiss-card");
  // Refuse: the share says fill Off, so the row's On click is not used.
  expect(presentation.presentCards(row, { banners, banners_html: html, settings: { ...SHARE, backfill: "disabled" } })).toBe(html);
});

// ---------------------------------------------------------------------------
// S2 the dynamic-cards check stays auction-level, with no read
// ---------------------------------------------------------------------------

it("S2 refuse: a live-style request (no dynamic_cards) makes no extra database or KV read, even with share fill on", async () => {
  const s = setup({ backfill_trigger: "on_click" }, { dyn: null });
  const live = { sql: [] as string[], kv: [] as string[] };
  await serve(s, { dynPage: false, spy: live });
  gate.off = true;
  const base = { sql: [] as string[], kv: [] as string[] };
  await serve(s, { dynPage: false, spy: base });
  expect(live.sql.length).toBeGreaterThan(0);
  expect(live.sql).toEqual(base.sql);
  expect(live.kv).toEqual(base.kv);
  expect(live.kv).toEqual([]);
});

it("S2 allow: the same spy sees the theme read once the auction opts in (the spy can fail)", async () => {
  const s = setup({ backfill_trigger: "on_click" });
  const seen = { sql: [] as string[], kv: [] as string[] };
  await serve(s, { dynPage: false, spy: seen });
  expect(seen.kv).toHaveLength(1);
});

it("S2: the fill part reads the shares already in the loaded bundle", async () => {
  const on = setup({ backfill_trigger: "on_nothing_left" });
  const off = setup({ backfill: "disabled" });
  // The auction row says fill On click: with shares present it no longer counts.
  db.prepare("UPDATE leadgen_auctions SET backfill='enabled', backfill_trigger='on_click', render_mode='all_at_once' WHERE id=?").run(off.auctionId);
  const load = async (id: number) => {
    const auction = db.prepare("SELECT * FROM leadgen_auctions WHERE id=?").get(id) as never;
    return loadAuctionBundle(env(db).DB, auction, null);
  };
  const bundleOn = await load(on.auctionId), bundleOff = await load(off.auctionId);
  expect(presentation.bundleShares(bundleOn).map(sh => sh.settings.backfill_trigger)).toEqual(["on_nothing_left"]);
  expect(presentation.wantsDynamicCards(bundleOn.auction, presentation.bundleShares(bundleOn))).toBe(true);
  expect(presentation.wantsDynamicCards(bundleOff.auction, presentation.bundleShares(bundleOff))).toBe(false);
  // Without dynamic_cards nothing is read, whatever the shares say.
  const touch = vi.fn(() => { throw Error("Unexpected read"); });
  const noOptIn = { ...bundleOn, auction: { ...bundleOn.auction, dyn_settings_json: null } };
  expect(dynamicCardBundle(new Proxy(env(db), { get: touch }), new Proxy(makeResolved(), { get: touch }), noOptIn)).toBeNull();
  expect(touch).not.toHaveBeenCalled();
});

// ---------------------------------------------------------------------------
// S3 the click flag on every card
// ---------------------------------------------------------------------------

it.each([
  ["engine fill (On click)", null],
  ["Fill from offer", "second"],
] as const)("S3 allow: with 'open in a new tab and hide' every drawn card carries the flag (%s)", async (_name, source) => {
  const s = setup({}, { click: "new_tab_hide" });
  if (source) {
    db.prepare("UPDATE leadgen_auction_bucket_shares SET backfill_source_offer_id=? WHERE bucket_id IN (SELECT id FROM leadgen_auction_buckets WHERE auction_id=?)")
      .run(s.second.offer_id, s.auctionId);
  }
  const page = await serve(s);
  const kinds = page.banners.map(b => b.source);
  expect(kinds[0]).toBe("winner");
  expect(kinds.filter(k => k === "backfill").length).toBeGreaterThan(0);
  if (source) expect(page.banners.filter(b => b.source === "backfill").every(b => b.offer_public_id === s.second.offer_public_id)).toBe(true);
  const all = anchors(page.banners_html);
  expect(all).toHaveLength(page.banners.length);
  for (const a of all) expect(a).toMatch(/ target="_blank" rel="noopener" data-lg-hide-on-click="1" data-lg-company="[^"]+"/);
});

it("S3 refuse: with 'keep' no card carries the flag, and the page markup has no new-tab attributes", async () => {
  const s = setup({}, { click: "keep" });
  db.prepare("UPDATE leadgen_auction_bucket_shares SET backfill_source_offer_id=? WHERE bucket_id IN (SELECT id FROM leadgen_auction_buckets WHERE auction_id=?)")
    .run(s.second.offer_id, s.auctionId);
  const page = await serve(s);
  expect(page.banners.length).toBeGreaterThan(1);
  expect(page.banners_html).not.toMatch(/data-lg-hide-on-click|data-lg-company|target="_blank"/);
});

// ---------------------------------------------------------------------------
// S4 "When nothing else is left" cards
// ---------------------------------------------------------------------------

it("S4 allow: 'When nothing else is left' cards are in the HTML, marked empty and hidden", async () => {
  const s = setup({ backfill_trigger: "on_nothing_left", show_at_most: 2 }, { click: "new_tab_hide" });
  const page = await serve(s);
  expect(page.banners.map(b => b.source)).toEqual(["winner", "backfill"]);
  const empty = anchors(page.banners_html).filter(a => a.includes('data-lg-reserve="empty"'));
  expect(empty).toHaveLength(1);
  expect(empty[0]).toContain('data-lg-reserve="empty" hidden style="display:none"');
});

it("S4 refuse: none of them is visible on load, and without the click flag none is built (K11)", async () => {
  const flagged = setup({ backfill_trigger: "on_nothing_left", show_at_most: 2 }, { click: "new_tab_hide" });
  const page = await serve(flagged);
  expect(visible(page.banners_html)).toHaveLength(page.banners.filter(b => b.source !== "backfill").length);
  expect(visible(page.banners_html).some(a => a.includes("data-lg-reserve"))).toBe(false);
  // Without "open in a new tab and hide": no spare at all, from the engine or from a source offer.
  for (const source of [false, true]) {
    const plain = setup({ backfill_trigger: "on_nothing_left", show_at_most: 2 }, { click: "keep" });
    if (source) {
      db.prepare("UPDATE leadgen_auction_bucket_shares SET backfill_source_offer_id=? WHERE bucket_id IN (SELECT id FROM leadgen_auction_buckets WHERE auction_id=?)")
        .run(plain.second.offer_id, plain.auctionId);
    }
    const out = await serve(plain);
    expect(out.banners.map(b => b.source)).toEqual(["winner"]);
    expect(out.banners_html).not.toContain("data-lg-reserve");
  }
});

// L-K11: the same cards on a classic page (no dynamic_cards, no dynamic runtime).
it("S4 allow (classic page): with the click flag the 'nothing else is left' cards are present, all hidden and marked empty, with no extra read", async () => {
  const s = setup({ backfill_trigger: "on_nothing_left", show_at_most: 3 }, { dyn: null, click: "new_tab_hide" });
  const seen = { sql: [] as string[], kv: [] as string[] };
  const page = await serve(s, { dynPage: false, spy: seen });
  expect(page.banners.map(b => b.source)).toEqual(["winner", "backfill", "backfill"]);
  const all = anchors(page.banners_html);
  expect(all).toHaveLength(3);
  const spares = all.slice(1);
  for (const a of spares) expect(a).toContain('data-lg-reserve="empty" hidden style="display:none"');
  expect(visible(page.banners_html)).toEqual([all[0]]);
  expect(page.banners_html).not.toMatch(/data-lg-progressive|lg-card-in|data-lg-dismiss-card/);
  expect(seen.kv).toEqual([]);
});

it("S4 refuse (classic page): with 'keep' none is built, and a live-shaped request takes no new branch", async () => {
  const keep = setup({ backfill_trigger: "on_nothing_left", show_at_most: 3 }, { dyn: null, click: "keep" });
  const plain = await serve(keep, { dynPage: false });
  expect(plain.banners.map(b => b.source)).toEqual(["winner"]);
  expect(plain.banners_html).not.toContain("data-lg-reserve");
  const live = setup({ backfill: "disabled", backfill_trigger: "on_slot_exhaustion" }, { dyn: null, click: "keep" });
  const page = await serve(live, { dynPage: false });
  expect(page.banners.map(b => b.source)).toEqual(["winner"]);
  expect(page.banners_html).not.toMatch(/data-lg-(reserve|dismiss-card|progressive|hide-on-click)|lg-card-in/);
  expect(gate.empties).toBe(0);
  expect(gate.fills).toBe(0);
});

it("a reserve source that throws keeps the engine's cards (best effort)", () => {
  const bundle = { auction: setupRow(), banner: null, banner_config_json: null, get offers(): never { throw Error("offers unavailable"); } };
  expect(presentation.reserveSource(bundle as never, { settings: { ...SHARE, backfill_source_offer_id: 1 } })).toBeUndefined();
});

// --- small fixtures for the pure checks -------------------------------------

function setupRow() {
  const row = seedAuction(db);
  db.prepare("UPDATE leadgen_auctions SET dyn_settings_json='{\"dynamic_cards\":true}' WHERE id=?").run(row.id);
  return db.prepare("SELECT * FROM leadgen_auctions WHERE id=?").get(row.id) as unknown as ReturnType<typeof seedAuction>;
}

function card(source: "winner" | "backfill", slot: number): RenderedBannerSlot {
  return { slot, carrier_key: "c" + slot, offer_public_id: "lgo_x", source, bid: 10 - slot,
    html: `<div class="lg-slot"><a class="lg-banner" href="/lg/lc/${slot}">Card ${slot}</a></div>` } as RenderedBannerSlot;
}
