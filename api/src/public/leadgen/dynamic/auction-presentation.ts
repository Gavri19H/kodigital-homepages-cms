import type { LeadgenAuctionRow } from "../../../admin/leadgen/db-types";
import type { AuctionShare, AuctionShareSettings } from "../../../leadgen/auction-buckets";
import { applyBackfill, applyRemoveClicked, carrierIdentity, toAuctionCarrier, type ClickedRef } from "../../../leadgen/auction-core";
import { normalizeCarrierBidsToUsd } from "../../../leadgen/fx";
import { buildLeadgenRuntimeContext } from "../../../leadgen/runtime-context";
import { requestOrigin, staticCreativeDisplay } from "../../../leadgen/static-creative";
import { renderBanners, type BannerRenderResult } from "../auction/banner";
import type { AuctionBundle, AuctionBundleOffer, RunAuctionResult } from "../auction/engine";
import { toResultLogRow } from "../auction/explain";
import { staticCarrier } from "../auction/offer-parse";
import type { LeadgenParsedCarrier } from "../auction/parse";
import { getBannerDesign } from "../designs/registry";
import type { ResolvedActivatedFunnel } from "../resolver";

// The old render mode and backfill values alone must never put a live
// request on the optional path. A missing setting costs no config or KV read.
// #11: the fill choices live on each share. The shares are already in the
// loaded bundle, so checking them reads nothing; without shares (a database
// before 0097) the auction row's own fill choices count, as before.
export function wantsDynamicCards(a: LeadgenAuctionRow, shares?: readonly Pick<AuctionShare, "settings">[]): boolean {
  try {
    const settings = a.dyn_settings_json;
    if (typeof settings !== "string" || !settings.includes('"dynamic_cards"')) return false;
    const fills = (shares ?? []).flatMap(share => share.settings ? [share.settings] : []);
    const backfill = (fills.length ? fills : [a]).some(fillsLater);
    return (a.render_mode === "progressive" || backfill) && JSON.parse(settings)?.dynamic_cards === true;
  } catch {
    return false;
  }
}

type FillChoice = Pick<AuctionShareSettings, "backfill" | "backfill_trigger" | "backfill_source_offer_id">;

function fillsLater(f: FillChoice): boolean {
  return f.backfill !== "disabled" && (!!f.backfill_source_offer_id || f.backfill_trigger === "on_click" ||
    f.backfill_trigger === "on_dismiss" || f.backfill_trigger === "on_nothing_left");
}

// Every share of the loaded bundle (empty for an auction without Buckets).
export function bundleShares(bundle: Pick<AuctionBundle, "buckets">): AuctionShare[] {
  return (bundle.buckets?.buckets ?? []).flatMap(bucket => bucket.shares);
}

// The settings the engine used. A result without them (an early exit, a
// hand-built one) falls back to the auction row, which is today's source.
type UsedSettings = Pick<AuctionShareSettings, "show_at_most" | "multi_offer"> & FillChoice;

function usedSettings(a: LeadgenAuctionRow, result: { settings?: AuctionShareSettings }): UsedSettings {
  return result.settings ?? { ...a, show_at_most: Math.min(a.banner_slots_count, a.max_total_carriers) };
}

// 0 means "No limit" (#11 K8), never 0 cards.
function cardLimit(showAtMost: number): number {
  return showAtMost === 0 ? Number.MAX_SAFE_INTEGER : showAtMost;
}

type ReserveSource = Pick<AuctionBundle, "auction" | "offers" | "banner" | "banner_config_json">;

// "Fill from offer": the empty slots are filled only from that offer's own
// results, after the run. The engine left them open (it gets dynamic_cards
// and turns its own fill off for a source that is a real subset); a source
// that is every offer, or none of them, is filled by the engine as before.
// K11: "When nothing else is left" cards exist only with the click flag.
export function reserveSource(
  bundle: AuctionBundle, result: Partial<Pick<RunAuctionResult, "settings" | "click_hide">>,
): ReserveSource | undefined {
  try {
    const settings = result.settings;
    const id = settings?.backfill_source_offer_id;
    if (!settings || settings.backfill === "disabled" || id == null) return undefined;
    if (settings.backfill_trigger === "on_nothing_left" && !result.click_hide) return undefined;
    const offers = bundle.offers.filter(row => row.offer.id === id);
    if (offers.length === bundle.offers.length) return undefined;
    return { auction: bundle.auction, offers, banner: bundle.banner, banner_config_json: bundle.banner_config_json };
  } catch {
    // A bad source keeps the cards the engine drew.
    return undefined;
  }
}

// Only the final tier can supply reserves. Use its already parsed cards and
// redacted click context, never a second request or the private debug record.
function sourceCards(source: ReserveSource, result: RunAuctionResult, request: Request) {
  const cards = new Map<string, { carrier: LeadgenParsedCarrier; row: AuctionBundleOffer; response: unknown }>();
  const tiers = result.explain.waterfall?.tiers ?? [];
  const last = tiers.filter(t => t.outcome === "shown" || t.outcome === "no_result").at(-1);
  for (const row of source.offers) {
    const { offer } = row;
    if (tiers.length && !last?.offer_ids.includes(offer.public_id)) continue;
    if (offer.calls_provider_api !== 1) {
      const carrier = { ...staticCarrier(offer, row.static_bid_override), ...staticCreativeDisplay(offer, requestOrigin(request.url)) };
      cards.set(carrier.carrier_key, { carrier, row, response: null });
      continue;
    }
    const log = result.provider_log_rows.find(r => r.auction_request_id === result.auction_request_id &&
      r.offer_public_id === offer.public_id && r.placement_public_id === row.placement_public_id);
    if (!log) continue;
    const response: unknown = log.response_redacted_json ? JSON.parse(log.response_redacted_json) : null;
    const parsed: LeadgenParsedCarrier[] = JSON.parse(log.parsed_carriers_json);
    // The click resolver uses the first occurrence of a key in each response.
    const seen = new Set<string>();
    for (const carrier of parsed) {
      if (seen.has(carrier.carrier_key)) continue;
      seen.add(carrier.carrier_key);
      cards.set(carrier.carrier_key, { carrier, row, response });
    }
  }
  return cards;
}

// The engine records a USD bid for eligible cards. Below-floor cards are
// the only other allowed pool, and still need their native bid normalized.
export async function fillFromSource(
  db: D1Database, source: ReserveSource, result: RunAuctionResult, clicked: readonly ClickedRef[],
  request: Request, resolved: ResolvedActivatedFunnel,
): Promise<RunAuctionResult> {
  const a = source.auction;
  const settings = usedSettings(a, result);
  const limit = cardLimit(settings.show_at_most);
  if (!["ok", "unfilled", "no_bid"].includes(result.status) || result.banners.length >= limit ||
      result.explain.unfilled_reason === "present_only_offer_unavailable") return result;
  try {
    const start = result.events.find(e => e.event_type === "auction_start");
    if (!start) return result;
    const cards = sourceCards(source, result, request);
    const id = source.offers[0]?.offer.public_id;
    const eligible = result.events.filter(e => e.event_type === "auction_carrier_eligible" &&
      e.auction_request_id === result.auction_request_id);
    const bids = new Map(eligible.filter(e => e.offer_id === id).map(e => [e.carrier_key, e.bid_value ?? 0]));
    const below = result.carriers_filtered.filter(c => c.offer_id === id && c.carrier_filtered_reason === "below_floor" &&
      cards.has(c.carrier_key) && !bids.has(c.carrier_key));
    const normalized = await normalizeCarrierBidsToUsd(db, below.map(c => {
      const { bid, bid_currency } = cards.get(c.carrier_key)!.carrier;
      return { carrier_key: c.carrier_key, offer_public_id: c.offer_id, bid: bid ?? 0, bid_currency };
    }));
    for (const c of normalized) bids.set(c.carrier_key, c.usd_bid);
    const remaining = [...cards.values()].filter(({ carrier }) => bids.has(carrier.carrier_key))
      .map(({ carrier, row }) => toAuctionCarrier(carrier, row.offer.public_id, bids.get(carrier.carrier_key)!));
    const fill = applyBackfill({
      rendered: result.banners.map(card => {
        const match = eligible.find(e => e.offer_id === card.offer_public_id && e.carrier_key === card.carrier_key);
        return { ...card, carrier_identity: carrierIdentity(match?.carrier_name, card.carrier_key) };
      }),
      remaining: a.remove_clicked_offers === 1 ? applyRemoveClicked(remaining, clicked, a.removal_scope) : remaining,
      mode: settings.backfill, bannerSlotsCount: limit, maxTotalCarriers: limit,
      multiOfferUnique: settings.multi_offer === "enabled_unique",
    });
    const entries = fill.filled.map(slot => {
      const { carrier, row, response } = cards.get(slot.carrier_key)!;
      const { offer } = row;
      // The start event carries the verified landing URL. Other request
      // fields come from the current request, as for the primary cards.
      const context = offer.banner_url_template ? buildLeadgenRuntimeContext(
        { url: start.url || request.url, headers: request.headers, cf: request.cf } as Request,
        { session_id: start.session_id, page_view_id: start.page_view_id, funnel_attempt_id: start.funnel_attempt_id,
          quote: resolved.quote, funnel: resolved.funnel, variant: resolved.variant, auction_config_id: a.public_id,
          offer: { offer_id: offer.public_id, offer_name: offer.offer_name, placement_id: row.placement_external_id ?? undefined } },
      ) : undefined;
      return { ...slot, carrier, clickout_offer: offer, banner_url_template: offer.banner_url_template,
        response_context: response, canonical_macros: context?.macros };
    });
    const render = renderBanners(entries,
      { auction_instance_id: result.auction_instance_id, funnel_attempt_id: start.funnel_attempt_id },
      { mode: source.banner?.mode ?? "automatic", field_map_json: source.banner?.field_map_json,
        banner_config_json: source.banner_config_json },
      getBannerDesign(a.banner_design_id),
      // #11 S3: "Fill from offer" cards follow the engine's cards.
      result.click_hide ? { click_hide: true } : undefined,
    );
    return appendReserves(result, render, fill.unfilled_reason, cards, start);
  } catch {
    // A bad reserve must never lose a winning card or retry a provider.
    return result;
  }
}

// Publish the same slots to the page, the viewability observer and the
// result log. The offer impression belongs to its first rendered card.
function appendReserves(
  result: RunAuctionResult, render: BannerRenderResult, reason: string | null,
  cards: ReturnType<typeof sourceCards>, start: RunAuctionResult["events"][number],
): RunAuctionResult {
  const added = render.slots.length > 0;
  // A send-only banner is the fallback when no clickable card renders.
  // Replacing it leaves send_only_accepted (the booking input) intact.
  if (!added && result.fill_reason === "lead_sent") return result;
  const firstCards = added && result.banners.length === 0;
  const impressions = [...result.impression_rows];
  const seen = new Set(result.banners.map(card => card.offer_public_id));
  for (const card of render.slots) {
    const placement = cards.get(card.carrier_key)!.row.placement_external_id ?? "";
    const row = { offer_id: card.offer_public_id, placement_id: placement, slot_index: card.slot,
      auction_result_id: result.auction_result_id, banner_render_id: render.banner_render_id };
    impressions.push({ ...row, event_type: "carrier_impression", carrier_key: card.carrier_key });
    if (!seen.has(row.offer_id)) impressions.push({ ...row, event_type: "offer_impression" });
    seen.add(row.offer_id);
  }
  const ids = firstCards ? [] : [...result.banner_render_ids];
  if (added) ids.push(render.banner_render_id);
  const filtered = [...result.carriers_filtered, ...render.dropped.map(d => ({
    carrier_key: d.carrier_key, offer_id: d.offer_public_id, carrier_filtered_reason: d.carrier_filtered_reason,
  }))];
  const unfilled = reason ?? (!added && !result.banners.length && render.dropped.length ? "carriers_dropped_at_render" : null);
  const explain = { ...result.explain, banner_render_ids: ids, unfilled_reason: unfilled, carriers_filtered: filtered,
    carriers_shown: [...result.explain.carriers_shown, ...render.slots.map(c => ({
      carrier_key: c.carrier_key, offer_id: c.offer_public_id, slot: c.slot, bid: c.bid,
    }))] };
  if (added && explain.waterfall?.served_tier === null) {
    const tier = explain.waterfall.tiers.filter(t => t.outcome === "no_result").at(-1);
    if (tier) explain.waterfall = { ...explain.waterfall, served_tier: tier.tier,
      tiers: explain.waterfall.tiers.map(t => t === tier ? { ...t, outcome: "shown" } : t) };
  }
  const events = result.events.map(e => {
    if (firstCards && (e.event_type === "auction_unfilled" || e.event_type === "auction_filled")) {
      return { ...start, event_id: e.event_id, event_type: "auction_filled",
        auction_request_id: result.auction_request_id, banner_render_id: render.banner_render_id };
    }
    return e.event_type === "auction_unfilled" ? { ...e, auction_unfilled_reason: unfilled ?? e.auction_unfilled_reason } : e;
  });
  const { fill_reason, ...primary } = result;
  if (fill_reason === "lead_sent") {
    delete explain.fill_reason;
    delete explain.lead_sent;
  }
  return {
    ...primary, status: added ? "ok" : result.status, events, explain, carriers_filtered: filtered,
    result_log_row: result.result_log_row && { ...result.result_log_row, ...toResultLogRow(explain) },
    banners: [...result.banners, ...render.slots], banners_html: (firstCards ? "" : result.banners_html) + (added ? render.html : ""),
    banner_render_ids: ids, carrier_impressions: [...result.carrier_impressions, ...render.impressions], impression_rows: impressions,
  };
}

type PresentedResult = Pick<RunAuctionResult, "banners_html" | "banners"> & { settings?: AuctionShareSettings };

export function presentCards(a: LeadgenAuctionRow, result: PresentedResult) {
  if (!wantsDynamicCards(a, result.settings ? [{ settings: result.settings }] : undefined)) return result.banners_html;
  try { return decorateCards(a, result); }
  catch { return result.banners_html; }
}

// #11 L-K11: a classic page (no dynamic cards) gets only the "When nothing
// else is left" marks, so those cards wait hidden there too. Nothing is read.
export function presentEmptyReserves(a: LeadgenAuctionRow, result: PresentedResult) {
  if (result.settings?.backfill_trigger !== "on_nothing_left") return result.banners_html;
  try { return decorateCards({ ...a, render_mode: "all_at_once" }, result); }
  catch { return result.banners_html; }
}

// Spare cards keep the click flag the engine or fillFromSource rendered them
// with; this only adds the reserve and timing marks.
function decorateCards(a: LeadgenAuctionRow, result: PresentedResult) {
  const trigger = usedSettings(a, result).backfill_trigger;
  const primary = result.banners.some(card => card.source !== "backfill");
  const dismiss = trigger === "on_dismiss";
  // #11 K11: "When nothing else is left" spares wait hidden until the page
  // has hidden the last shown card.
  const reserve = dismiss ? "dismiss" : trigger === "on_nothing_left" ? "empty" : "click";
  const defer = primary && (dismiss || trigger === "on_click" || trigger === "on_nothing_left") &&
    result.banners.some(card => card.source === "backfill");
  const progressive = a.render_mode === "progressive";
  let html = result.banners_html;
  if (!defer && !progressive) return html;
  for (const [i, card] of result.banners.entries()) {
    const spare = card.source === "backfill";
    let attrs = "";
    if (defer && spare) attrs += ' data-lg-reserve="' + reserve + '" hidden style="display:none"';
    if (progressive && i > 0) attrs += ' data-lg-progressive="' + i + '"';
    const button = defer && dismiss && !spare ? '<button type="button" data-lg-dismiss-card>Dismiss</button>' : "";
    html = html.replace(card.html, () => card.html.replace("<a ", "<a" + attrs + " ") + button);
  }
  if (progressive) {
    const steps = result.banners.slice(1).map((_, i) =>
      '[data-lg-progressive="' + (i + 1) + '"]{animation:lg-card-in 150ms ease ' + Math.min(1200, (i + 1) * 180) + 'ms backwards}');
    html += "<style>@media(prefers-reduced-motion:no-preference){@keyframes lg-card-in{from{opacity:0;visibility:hidden}to{opacity:1;visibility:visible}}" + steps.join("") + "}</style>";
  }
  return html;
}
