// Auction Buckets (F27, migration 0084) — PURE, deterministic, no I/O.
//
// OWNER 2026-12-06/07 (Ido): the visitor completes the funnel → the Auction
// reads the answers → the visitor is placed in the FIRST Bucket (set up in the
// CMS Admin, in order) whose conditions match → inside the Bucket the traffic
// is split by % into shares, given out by TAKING TURNS (the share furthest
// behind its % gets the next visitor) → the share's own full Rules set runs,
// exactly like an Auction's rules today. An Auction without Buckets runs its
// rules for every visitor, exactly as before.
//
// The conditions use the one §21.4 evaluator (`conditionsMatch`), so a Bucket
// and a rule can never disagree on what an answer means.

import type { LeadgenAuctionRow, LeadgenRuleConditions } from "../admin/leadgen/db-types";
import { conditionsMatch, trafficBucket, trafficShareBp } from "./auction-rules";

// #11: who wins and how many cards show, per share (migration 0097). The one
// definition every layer uses. In both counters 0 means "No limit".
export interface AuctionShareSettings {
  timeout_ms: number;
  winner_logic: LeadgenAuctionRow["winner_logic"];
  floor_type: LeadgenAuctionRow["floor_type"];
  floor_value: number;
  floor_counts: "all" | "bidding";
  mixed_payout_warn: 0 | 1;
  multi_offer: LeadgenAuctionRow["multi_offer"];
  surface_static_bid_offers: 0 | 1;
  show_at_most: number;
  per_offer_at_most: number;
  backfill: LeadgenAuctionRow["backfill"];
  backfill_trigger: LeadgenAuctionRow["backfill_trigger"] | "on_nothing_left";
  backfill_source_offer_id: number | null;
}

export interface AuctionShare {
  id: number;
  public_id: string;
  name: string;
  share_pct: number;
  position: number;
  settings: AuctionShareSettings;
}

export interface AuctionBucket {
  id: number;
  public_id: string;
  name: string;
  conditions: LeadgenRuleConditions | null;
  position: number;
  enabled: boolean;
  revision: number;
  // Live shares only (soft-deleted ones never reach the engine), in order.
  shares: AuctionShare[];
}

// The share a visitor was given earlier (leadgen_auction_share_picks).
export interface StoredSharePick {
  bucket_id: number;
  bucket_revision: number;
  share_id: number;
}

// How the share was chosen, for the results log and the daily check:
//   memory   — the visitor already had this share (a reload): not counted again
//   turns    — taking turns by the live counts (the normal case)
//   fallback — the counts could not be read: a %-weighted pick by the visitor
//              key (the plan's "coin flip"), still counted
//   forced   — the admin Simulator forced this share
export type SharePickSource = "memory" | "turns" | "fallback" | "forced";

export interface BucketDecision {
  bucket: AuctionBucket;
  share: AuctionShare;
  source: SharePickSource;
  // Visitors already counted per share in this Bucket revision BEFORE this
  // visitor (null when the counts could not be read).
  counts: Record<string, number> | null;
  // True when this visitor adds one to the share's count (a new placement).
  counted: boolean;
}

export function sortBuckets(buckets: readonly AuctionBucket[]): AuctionBucket[] {
  return [...buckets].sort((a, b) => a.position - b.position || a.id - b.id);
}

export function sortShares(shares: readonly AuctionShare[]): AuctionShare[] {
  return [...shares].sort((a, b) => a.position - b.position || a.id - b.id);
}

// The first turned-on Bucket, in Admin order, whose conditions match. A Bucket
// with no conditions matches everyone (a catch-all). A Bucket with no live
// share can't place anyone, so it is passed over. Null = no Bucket matched.
export function matchBucket(
  buckets: readonly AuctionBucket[],
  context: Readonly<Record<string, unknown>>,
): AuctionBucket | null {
  for (const bucket of sortBuckets(buckets)) {
    if (!bucket.enabled || bucket.shares.length === 0) continue;
    if (conditionsMatch(bucket.conditions, context)) return bucket;
  }
  return null;
}

// Taking turns: the share whose count is furthest behind its % once this
// visitor is counted gets the visitor. With visitors arriving one after the
// other every share stays within 1 visitor of its % (two at the very same
// moment can both see the old counts, so within 2). Ties go to the share that
// comes first in the Admin order.
export function pickShareByTurns(
  shares: readonly AuctionShare[],
  counts: Readonly<Record<string, number>>,
): AuctionShare | null {
  const ordered = sortShares(shares);
  if (ordered.length === 0) return null;
  const totalPct = ordered.reduce((sum, s) => sum + Math.max(0, s.share_pct), 0);
  if (totalPct <= 0) return ordered[0] ?? null;
  const total = ordered.reduce((sum, s) => sum + Math.max(0, counts[String(s.id)] ?? 0), 0) + 1;
  let best: AuctionShare | null = null;
  let bestDeficit = -Infinity;
  for (const share of ordered) {
    const deficit = (Math.max(0, share.share_pct) / totalPct) * total - Math.max(0, counts[String(share.id)] ?? 0);
    if (deficit > bestDeficit + 1e-9) {
      best = share;
      bestDeficit = deficit;
    }
  }
  return best;
}

// When the counts can't be read: the visitor's place in a %-weighted split,
// salted with the Bucket and its revision (the same hash idiom as A/B tests),
// so the same visitor lands in the same share. With no visitor key, the first
// share.
export function pickShareFallback(
  bucket: AuctionBucket,
  visitorKey: string,
): AuctionShare | null {
  const ordered = sortShares(bucket.shares);
  if (ordered.length === 0) return null;
  if (visitorKey === "") return ordered[0] ?? null;
  const totalBp = ordered.reduce((sum, s) => sum + trafficShareBp(Math.max(0, s.share_pct)), 0);
  if (totalBp <= 0) return ordered[0] ?? null;
  const point = Math.floor((trafficBucket(`auction_bucket:${bucket.public_id}:${bucket.revision}`, visitorKey) * totalBp) / 10000);
  let from = 0;
  for (const share of ordered) {
    const to = from + trafficShareBp(Math.max(0, share.share_pct));
    if (point >= from && point < to) return share;
    from = to;
  }
  return ordered[ordered.length - 1] ?? null;
}

export interface DecideBucketInput {
  buckets: readonly AuctionBucket[];
  context: Readonly<Record<string, unknown>>;
  visitorKey: string;
  // Visitors per share id for the CURRENT revision of each Bucket; null when
  // the counts could not be read.
  counts: Readonly<Record<string, number>> | null;
  stored: StoredSharePick | null;
  // Admin Simulator only: force a Bucket and/or a share by public id.
  forcedBucketPublicId?: string | null;
  forcedSharePublicId?: string | null;
}

// Bucket by answers, then the share. Null = no Bucket matched (the visitor
// gets the Auction with no rules — owner ruling: in an Auction with Buckets
// every rule sits inside a share).
export function decideBucket(input: DecideBucketInput): BucketDecision | null {
  const forcedBucket =
    input.forcedBucketPublicId !== undefined && input.forcedBucketPublicId !== null && input.forcedBucketPublicId !== ""
      ? input.buckets.find((b) => b.public_id === input.forcedBucketPublicId && b.shares.length > 0) ?? null
      : null;
  const bucket = forcedBucket ?? matchBucket(input.buckets, input.context);
  if (bucket === null) return null;
  const countsForBucket = (): Record<string, number> | null => {
    if (input.counts === null) return null;
    const out: Record<string, number> = {};
    for (const s of bucket.shares) out[String(s.id)] = Math.max(0, input.counts[String(s.id)] ?? 0);
    return out;
  };
  const counts = countsForBucket();

  if (input.forcedSharePublicId !== undefined && input.forcedSharePublicId !== null && input.forcedSharePublicId !== "") {
    const forced = bucket.shares.find((s) => s.public_id === input.forcedSharePublicId);
    if (forced !== undefined) return { bucket, share: forced, source: "forced", counts, counted: false };
  }

  // Same visitor, same path: a reload keeps the share, as long as the answers
  // still place the visitor in the same Bucket and the Bucket wasn't edited.
  const stored = input.stored;
  if (stored !== null && stored.bucket_id === bucket.id && stored.bucket_revision === bucket.revision) {
    const kept = bucket.shares.find((s) => s.id === stored.share_id);
    if (kept !== undefined) return { bucket, share: kept, source: "memory", counts, counted: false };
  }

  if (counts !== null) {
    const share = pickShareByTurns(bucket.shares, counts);
    if (share !== null) return { bucket, share, source: "turns", counts, counted: true };
  }
  const share = pickShareFallback(bucket, input.visitorKey);
  if (share === null) return null;
  return { bucket, share, source: "fallback", counts, counted: true };
}

// The results-log record (leadgen_auction_result_log.bucket_json).
export interface BucketLogRecord {
  bucket_id: string;
  bucket_name: string;
  bucket_revision: number;
  share_id: string;
  share_name: string;
  share_pct: number;
  source: SharePickSource;
  // The share's count before this visitor (null when unread).
  share_count_before: number | null;
}

export function bucketLogRecord(decision: BucketDecision): BucketLogRecord {
  return {
    bucket_id: decision.bucket.public_id,
    bucket_name: decision.bucket.name,
    bucket_revision: decision.bucket.revision,
    share_id: decision.share.public_id,
    share_name: decision.share.name,
    share_pct: decision.share.share_pct,
    source: decision.source,
    share_count_before: decision.counts === null ? null : decision.counts[String(decision.share.id)] ?? 0,
  };
}
