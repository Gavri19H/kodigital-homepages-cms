import type { SurfaceOffer, SurfaceResult, SurfaceSettings } from "../../../../leadgen/auction-core";
import { trafficBucket } from "../../../../leadgen/auction-rules";
import type { DynWinnerLogicDef } from "../registry";

export const SPLIT_LOGIC_KEY = "split_pct";

// Reserve one slot for the picked offer before applying the usual CPC/static
// merge. Moving a card after surfacing would lose winners to caps or deduplication.
export function surfaceSplitWinner(offers: readonly SurfaceOffer[], winnerId: string, settings: SurfaceSettings): SurfaceResult {
  const ranked = offers.flatMap(offer => offer.carriers.map(carrier => ({ carrier, offer })));
  ranked.sort(({ carrier: a }, { carrier: b }) => {
    if (a.bid !== b.bid) return b.bid - a.bid;
    if (a.offer_public_id !== b.offer_public_id) return a.offer_public_id < b.offer_public_id ? -1 : 1;
    if (a.carrier_key !== b.carrier_key) return a.carrier_key < b.carrier_key ? -1 : 1;
    return 0;
  });
  const first = ranked.find(({ offer }) => offer.offer_public_id === winnerId);
  const result: SurfaceResult = { surfaced: [], duplicates: [] };
  if (!first) return result;

  const cpc = ranked.filter(row => row !== first && row.offer.bid_source === "cpc" &&
    (settings.multi_offer !== "disabled" || row.offer.offer_public_id === winnerId));
  const statics = ranked.filter(row => row !== first && row.offer.bid_source === "static" && settings.surface_static_bid_offers);
  const limit = (value: number) => Number.isFinite(value) ? Math.floor(value) : 0;
  const slots = Math.min(limit(settings.banner_slots_count), limit(settings.max_total_carriers));
  const perOffer = limit(settings.max_carriers_per_offer);
  const used = new Map<string, number>();
  const seen = new Map<string, (typeof ranked)[number]>();
  for (const row of [first, ...cpc, ...statics]) {
    if (result.surfaced.length >= slots) break;
    const { carrier, offer } = row;
    const count = used.get(offer.offer_public_id) ?? 0;
    if (count >= perOffer) continue;
    const identity = carrier.carrier_identity ?? carrier.carrier_key;
    const kept = seen.get(identity);
    // A static copy and a CPC copy of the same brand share one place, even
    // when ordinary multi-offer allows repeats between two CPC providers.
    const isStatic = offer.bid_source === "static";
    if (kept && (isStatic || kept.offer.bid_source === "static" || settings.multi_offer === "enabled_unique")) {
      result.duplicates.push({ carrier_identity: identity, dropped: carrier, kept: kept.carrier });
      continue;
    }
    const isWinner = row === first || (!isStatic && offer.offer_public_id === winnerId);
    const source = isWinner ? "winner" : isStatic ? "static_bid" : "multi_offer";
    result.surfaced.push({ ...carrier, source, slot: result.surfaced.length + 1 });
    used.set(offer.offer_public_id, count + 1);
    if (!kept) seen.set(identity, row);
  }
  return result;
}

export function pickBySplit<T extends { id: string | number }>(
  candidates: readonly T[],
  shares: Map<string, number>,
  visitorKey: string,
  onNoShare: "first" | "none" = "first",
): T | null {
  const eligible: Array<{ candidate: T; id: string; share: number }> = [];
  let highestShare = 0;
  for (const candidate of candidates) {
    const id = String(candidate.id);
    const share = shares.get(id) ?? 0;
    if (!Number.isFinite(share) || share <= 0) continue;
    eligible.push({ candidate, id, share });
    highestShare = Math.max(highestShare, share);
  }
  eligible.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const [first] = eligible;
  if (!first) return onNoShare === "none" ? null : candidates[0] ?? null;

  if (visitorKey === "") {
    return eligible.find(({ share }) => share === highestShare)?.candidate ?? first.candidate;
  }

  const bucketShare = trafficBucket("lgsplit", visitorKey) / 10_000;
  // Even the smallest positive share covers bucket zero at the start of the split.
  if (bucketShare === 0) return first.candidate;

  let total = eligible.reduce((sum, { share }) => sum + share, 0);
  // Rescale if adding finite weights overflowed.
  const divisor = Number.isFinite(total) ? 1 : highestShare;
  if (divisor !== 1) {
    total = eligible.reduce((sum, { share }) => sum + share / divisor, 0);
  }

  let cumulative = 0;
  for (const { candidate, share } of eligible) {
    cumulative += share / divisor;
    if (bucketShare < cumulative / total) return candidate;
  }
  return eligible.at(-1)?.candidate ?? first.candidate;
}

export const splitWinnerLogic: DynWinnerLogicDef = {
  lane: "l8",
  key: SPLIT_LOGIC_KEY,
  label: "Split by percentage",
  pick(candidates, { visitorKey, settings }) {
    const shares = new Map<string, number>();
    if (settings !== null && typeof settings === "object" && !Array.isArray(settings)) {
      for (const [id, share] of Object.entries(settings)) {
        if (typeof share === "number") shares.set(id, share);
      }
    }
    return pickBySplit(candidates, shares, visitorKey, "none");
  },
};
