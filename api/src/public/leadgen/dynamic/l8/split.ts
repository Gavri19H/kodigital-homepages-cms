import { surfaceCarriersExplained, type SurfaceOffer, type SurfaceResult, type SurfaceSettings } from "../../../../leadgen/auction-core";
import { trafficBucket } from "../../../../leadgen/auction-rules";
import type { DynWinnerLogicDef } from "../registry";

export const SPLIT_LOGIC_KEY = "split_pct";

export function splitShare(settings: unknown, id: string): number {
  if (settings === null || typeof settings !== "object" || Array.isArray(settings) || !Object.hasOwn(settings, id)) return 0;
  const share = (settings as Record<string, unknown>)[id];
  return typeof share === "number" && Number.isFinite(share) && share > 0 ? share : 0;
}

export function surfaceSplitWinner(offers: readonly SurfaceOffer[], winnerId: string | null, settings: SurfaceSettings): SurfaceResult {
  const winner = offers.find(offer => offer.offer_public_id === winnerId);
  if (!winner) return { surfaced: [], duplicates: [] };
  if (settings.multi_offer === "disabled" && settings.surface_static_bid_offers && winner.bid_source === "static") {
    // The primary pool normally holds the winning CPC offer. A static Split
    // pick fills that place, with its usual one copy per carrier identity.
    const others = offers.filter(offer => offer !== winner && offer.bid_source === "static");
    return surfaceCarriersExplained([{ ...winner, bid_source: "cpc" }, ...others], winnerId, {
      ...settings, multi_offer: "enabled_unique",
    });
  }
  const result = surfaceCarriersExplained(offers, winnerId, settings);
  // Keep the offerwall's bid order. A visible static pick also gets the winner badge.
  for (const card of result.surfaced) {
    if (card.offer_public_id === winnerId) card.source = "winner";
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
    for (const candidate of candidates) {
      const id = String(candidate.id);
      shares.set(id, splitShare(settings, id));
    }
    return pickBySplit(candidates, shares, visitorKey, "none");
  },
};
