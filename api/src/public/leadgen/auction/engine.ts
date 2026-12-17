// LeadGen S19 auction runtime engine (contract 07 S19 steps 1-15 + S19.1
// anti-tamper + S19.2 explainability). Phase 10 STAGE B.
//
// This is the ORCHESTRATOR the `/lg/auction` route (runtime-routes.ts) and the
// `/auctions/:id/simulate` admin dry-run (auctions-handlers.ts) both drive. It
// COMPOSES the frozen engines -- it re-implements NONE of them:
//   * P9 auction-core: computeFloor / selectWinner / surfaceCarriers /
//     applyRemoveClicked / applyBackfill / backfillExhausted / toAuctionCarrier
//   * P9 auction-rules: evaluateOfferRules (offer participation) +
//     evaluateCarrierRules (carrier exclude PRE-floor, include-only POST-winner)
//   * P4 rules.ts evaluateRegionRules + caps.ts readCapStatus/capExceeded (READ
//     only -- the auction NEVER increments a cap; caps bump on click, P11)
//   * P4 payload.ts buildPayload (via fetch.ts) + parse.ts parseProviderResponse
//   * Stage-A fx.normalizeCarrierBidsToUsd, fetch.fetchProvidersParallel,
//     banner.renderBanners, explain.buildExplainTrace / toResultLogRow
//   * P7 attempt.verifyConfigToken + config-dto.computeSectionOrderHash,
//     answers.normalizeAnswers (server-side re-normalization -- never trust the
//     client's answer values, RED LINE 3)
//
// RED LINES honored here + at the route:
//   1. SECRET HANDLING (S30.2/S30.3). fetch.ts returns `redacted_log` (secrets
//      masked, PII hashed -- the ONLY thing that reaches D1) AND a separate
//      `debug` record carrying the FULL request incl. the secret IN CLEAR. This
//      engine passes `debug` through UNTOUCHED to the caller as `debug_record`;
//      persistAuctionResult encrypts it as an AES-GCM blob (KV lg-debug:<id>,
//      72h TTL) and stores ONLY an opaque debug_ref. The `debug` value NEVER
//      binds to a D1 column. Absent key => NO blob + NULL debug_ref.
//   2. ANTI-TAMPER (S19.1). runAuction step 1 (non-dry) validates the signed
//      binding BEFORE any provider call or FX/cap read: a mismatch => status
//      "tampered", http_status 422, traffic_quality_flag "tampered", NO provider
//      calls, NO writes.
//   3. NO CLIENT TRUST. Answers are re-normalized server-side from the section
//      content + the client-submitted raw answers (never the client values).
//
// dryRun=true (OQ-10): compute everything, WRITE NOTHING -- the caller does not
// call persistAuctionResult and no cap is incremented / no revenue booked.

import type { Env } from "../../../env";
import { ulid } from "../../../leadgen/ids";
import { easternRuleClock } from "../../../leadgen/computed";
import { shouldRedirectForSession } from "../../../leadgen/funnel";
import {
  computeAttemptBindingExtras,
  verifyConfigTokenDetailed,
  type ConfigTokenTuple,
} from "../attempt";
import { computeSectionOrderHash } from "../config-dto";
import type { ResolvedActivatedFunnel } from "../resolver";
import { computedForOffer, normalizeAnswers, type LeadgenRawAnswers } from "../../../leadgen/answers";
import {
  readAnswerBindings,
  type LeadgenOfferAnswerBindings,
} from "../../../leadgen/answer-bindings";
import type { LeadgenSectionContent } from "../components/content-schema";
import {
  conditionsMatch,
  evaluateCarrierRules,
  evaluateOfferRules,
  parseWaterfallTiers,
  pickWaterfall,
  ruleAppliesToVisitor,
  type CarrierRuleInput,
  type LeadgenCarrierMatch,
  type OfferRuleInput,
  unmetShowOnlyRules,
  type WaterfallRuleInput,
} from "../../../leadgen/auction-rules";
import {
  bucketLogRecord,
  decideBucket,
  sortBuckets,
  type AuctionBucket,
  type AuctionShare,
  type AuctionShareSettings,
  type BucketDecision,
  type BucketLogRecord,
  type StoredSharePick,
} from "../../../leadgen/auction-buckets";
import { evaluateRegionRules, type LeadgenRegionRuleInput } from "../../../leadgen/rules";
import { capExceeded, readCapStatus } from "../../../leadgen/caps";
import { normalizeCarrierBidsToUsd, normalizeToUsd, type CarrierBidInput } from "../../../leadgen/fx";
import {
  applyBackfill,
  applyRemoveClicked,
  carrierIdentity,
  computeFloor,
  selectWinner,
  surfaceCarriersExplained,
  toAuctionCarrier,
  type AuctionCarrier,
  type AuctionCoreSettings,
  type ClickedRef,
  type SurfacedCarrier,
  type SurfaceOffer,
} from "../../../leadgen/auction-core";
import {
  parseProviderResponse,
  parseStaticBidProviderResponse,
  slugifyCarrierName,
  type LeadgenParseError,
  type LeadgenParsedCarrier,
} from "./parse";
import { fetchProvidersParallel, type FetchProviderResult, type ParallelProviderRequest } from "./fetch";
import {
  renderBanners,
  renderedCardBrandAndLogo,
  renderLeadSentBanner,
  type BannerRenderCarrier,
  type CarrierImpression,
  type RenderedBannerSlot,
} from "./banner";
import { getBannerDesign } from "../designs/registry";
import {
  buildExplainTrace,
  toResultLogRow,
  type AuctionBucketTrace,
  type AuctionExplainTrace,
  type AuctionResultLogRowInsert,
  type AuctionWaterfallTrace,
  type ExplainDeduplicatedCarrier,
  type ExplainLeadSent,
  type ExplainSendOnlyOutcome,
  type ExplainFilteredCarrier,
  type ExplainProviderRequested,
  type ExplainProviderResponded,
} from "./explain";
import {
  attachVehicleAnswers,
  validatePayloadSchema,
  type LeadgenPayloadSchema,
  type LeadgenVehicleAnswerValue,
} from "../../../leadgen/payload";
import {
  resolveVehicleAnswerValues,
  vehicleQuestionsOfOffers,
  vehicleQuestionsOfSections,
  type VehicleQuestion,
} from "../../../leadgen/vehicle-answers";
import {
  buildLeadgenRuntimeContext,
  type LeadGenRuntimeContext,
  type LeadgenRuntimeRequestSource,
} from "../../../leadgen/runtime-context";
import {
  dynamicAuctionEligibility,
  type LeadgenOfferTestStatus,
} from "../../../leadgen/validation";
import {
  blankLeadgenEvent,
  stampAuctionIds,
  type LeadgenAuctionEventStamp,
  type LeadgenEvent,
} from "../../../analytics/leadgen-events";
import { buildAuctionMetaUserData } from "../../../analytics/leadgen-enrich";
import { readFbpCookie, type MetaUserData } from "../../../leadgen/meta-hash";
import {
  DEBUG_BLOB_TTL_SECONDS,
  DEBUG_ENCRYPTION_SECRET_NAME,
  DEBUG_REF_PREFIX,
  encryptDebugBlob,
  randomHex,
} from "../../../admin/leadgen/payload-builder-handlers";
import { readEnvSecret } from "../../../env";
import { requestOrigin, resolveCreativeLogo, staticCreativeDisplay } from "../../../leadgen/static-creative";
import {
  evaluateSendOnlyAcceptance,
  sendOnlyConfigFor,
  sendOnlyReasonLabel,
  type SendOnlyOutcome,
} from "../../../leadgen/send-only";
import type { TrafficQualityFlags } from "../../../analytics/listicle-quality";
import type {
  LeadgenAuctionConsideredOffer,
  LeadgenAuctionExcludedOffer,
  LeadgenAuctionRow,
  LeadgenAuctionRuleRow,
  LeadgenEnvironment,
  LeadgenFunnelRuleType,
  LeadgenOfferHeaderRow,
  LeadgenOfferRow,
  LeadgenRuleConditions,
} from "../../../admin/leadgen/db-types";
import { offerHasOwnClickUrl } from "../../../leadgen/macros";
import { staticBidProviderOffer, staticCarrier, parseOfferProviderResponse } from "./offer-parse";
import {
  REDIRECT_SHOW_SECONDS_MAX,
  REDIRECT_SHOW_SECONDS_MIN,
  type RedirectAfterInstruction,
  type RedirectLogRecord,
  type RedirectStayHides,
} from "../redirect/types";

// ---------------------------------------------------------------------------
// Loaded auction bundle (READ-ONLY; safe to load in dry-run)
// ---------------------------------------------------------------------------

// The dynamic Offer's active-schema state (fix-contract v2.4 05 §5.1). The
// EMPTY_SCHEMA degradation is DELETED: a missing/unparseable/invalid schema is
// carried as its typed state and the R4 eligibility gate excludes the Offer —
// an empty payload is never silently POSTed to a provider.
export type AuctionOfferSchemaState = "none" | "invalid" | "valid";

// One participating Offer + everything the pipeline needs to run it: the full
// Offer row, its resolved placement, headers, active payload schema (parsed +
// validated), carrier_parse config, region rules, and the §5.1 eligibility
// inputs (schema state + version, Test status).
export interface AuctionBundleOffer {
  offer: LeadgenOfferRow;
  placement_public_id: string | null;
  // The provider-facing placement identifier (leadgen_offer_placements.
  // placement_id) — the value the `placement` macro / source:"placement"
  // resolve to (04 §4.5); placement_public_id stays the log identifier.
  placement_external_id: string | null;
  static_bid_override: number | null;
  static_order: number | null;
  headers: LeadgenOfferHeaderRow[];
  // null unless schema_state === "valid" (no fallback-to-empty).
  payload_schema: LeadgenPayloadSchema | null;
  schema_state: AuctionOfferSchemaState;
  // The ACTIVE schema's version number (§5.4 payload_schema_version stamp).
  schema_version: number | null;
  carrier_parse_json: unknown;
  carrier_parse_version: number | null;
  // The DURABLE Test status on the Offer row (migration 0057):
  // 'passed' | 'failed' | 'untested' (§5.1 test_* codes).
  last_test_status: LeadgenOfferTestStatus;
  // X11: who wrote it — 'test' (an operator's Test) | 'auction' (a live call),
  // NULL when unknown. The gate blocks on 'failed' only when it did not come
  // from a live call (validation.ts effectiveLeadgenTestStatus).
  last_test_source: string | null;
  region_rules: LeadgenRegionRuleInput[];
}

// One funnel rule (leadgen_funnel_rules) in the runtime shape used at step 4.
export interface AuctionFunnelRule {
  public_id: string;
  rule_type: LeadgenFunnelRuleType;
  conditions: LeadgenRuleConditions | null;
  target_offer_id: number | null;
  target_section_id: number | null;
  redirect_url: string | null;
  redirect_url_allowlisted: number;
  priority: number;
  enabled: number;
  // "Match: ALL / ANY of the following" (0043 match_mode; NULL = all). It was
  // saved by the rules pop-up and never read here, so every ANY rule ran as ALL.
  match_mode?: "any" | "all" | null;
  // §15.5 (0044, additive REAL NULL): the redirect_direct_offer session-sticky
  // percentage gate. `?? 0` (funnel.ts resolveRedirectPct/shouldRedirectForSession)
  // — NULL/absent means never redirect, preserving every PRE-0044 rule's
  // 100%-on-match behavior byte-for-byte until an operator sets it.
  redirect_pct: number | null;
  // A redirect_direct_offer rule's target Offer has a URL of its own
  // (leadgen/macros.ts offerHasOwnClickUrl) — /lg/lc can send a visitor there
  // with no provider response behind the click. Loaded by loadAuctionBundle.
  target_has_own_click_url?: boolean;
  // F11 (0066) "When to redirect": null/absent = "Straight away, before the
  // auction" (today); a number = "After the offer is shown" for that many
  // seconds — the auction runs as normal and the results page shows the
  // target Offer's top card, then opens it. Absent on a database without 0066.
  redirect_show_seconds?: number | null;
  // F11 (0066) "What the visitor sees" with "After": null = the banner.
  redirect_display?: "banner" | "animation" | null;
  // F11: the target Offer's public id (the redirect log names the Offer by it
  // even when the Offer takes no part in this auction). Loaded by
  // loadAuctionBundle with the own-URL fact.
  target_offer_public_id?: string | null;
}

export interface AuctionBundle {
  auction: LeadgenAuctionRow;
  offers: AuctionBundleOffer[];
  // Raw S21 rules (both levels) -- split by rule_level at evaluation time.
  offer_rules: OfferRuleInput[];
  carrier_rules: CarrierRuleInput[];
  // 0062 offer waterfalls (enabled, this auction's). Absent on hand-built
  // bundles = no waterfall.
  waterfalls?: WaterfallRuleInput[];
  // 0063 Tier-level SHOW rules (include family): when one applies to the
  // visitor, the offers it names are shown together (offerwall). Their
  // include/exclude effect itself rides offer_rules (one entry per offer).
  tier_show_rules?: Array<{ rule_id: string; conditions: LeadgenRuleConditions | null; traffic_share_pct: number | null; offer_ids?: string[]; priority?: number }>;
  banner: { mode: "manual" | "automatic"; field_map_json: unknown } | null;
  banner_config_json: unknown;
  funnel_rules: AuctionFunnelRule[];
  // F27 (0084) Buckets. Absent = the Auction has no Bucket: its rules above
  // run for every visitor, exactly as before. Present = the visitor is placed
  // in the first Bucket whose conditions match, then in a share by taking
  // turns, and ONLY that share's rules run (the Auction-level rules above are
  // not used — owner ruling: in an Auction with Buckets every rule sits
  // inside a share).
  buckets?: AuctionBundleBuckets;
}

// One share's rules, in the same runtime shape as the Auction's own rules.
export interface AuctionRuleSet {
  offer_rules: OfferRuleInput[];
  carrier_rules: CarrierRuleInput[];
  waterfalls: WaterfallRuleInput[];
  tier_show_rules: NonNullable<AuctionBundle["tier_show_rules"]>;
}

export interface AuctionBundleBuckets {
  buckets: AuctionBucket[];
  // Rules per share id (String(share.id)).
  share_rules: Record<string, AuctionRuleSet>;
  // Visitors per share id in each Bucket's current revision; null when the
  // counts could not be read (the visitor then gets the %-weighted fallback).
  counts: Record<string, number> | null;
  // The share this visitor was given before (a reload), if any.
  stored_pick: StoredSharePick | null;
  // The visitor key the stored pick was read for.
  visitor_key: string;
  // D1's own execution time of the Bucket statements (they ride the rules'
  // one round trip, so this is all the time Buckets add to the lookup).
  db_ms: number;
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

// Parse a stored schema_json into a typed schema state (05 §5.1). The former
// EMPTY_SCHEMA degradation is DELETED: a broken/absent/invalid schema returns
// its typed state (the R4 gate then excludes the Offer) — buildPayload never
// runs against a silently-emptied schema.
function parseSchema(raw: string | null): { schema: LeadgenPayloadSchema | null; state: AuctionOfferSchemaState } {
  const parsed = parseJson(raw);
  if (parsed === null) return { schema: null, state: "none" };
  const validation = validatePayloadSchema(parsed);
  if (!validation.ok) return { schema: null, state: "invalid" };
  return { schema: parsed as LeadgenPayloadSchema, state: "valid" };
}

function parseConditions(raw: string | null): LeadgenRuleConditions | null {
  const parsed = parseJson(raw);
  if (parsed === null || typeof parsed !== "object") return null;
  const groups = (parsed as { groups?: unknown }).groups;
  return Array.isArray(groups) ? (parsed as LeadgenRuleConditions) : null;
}

// The rule rows → the runtime rule shapes (one Auction's, or one share's).
// `inShare` (F27): inside a share a waterfall covers the whole share — the
// split is set on the shares — so its stored "Share of traffic" is not used
// (a waterfall moved into a share by the switch-over keeps its old value,
// untouched, for a rollback) and it is never skipped for having none.
function buildRuleSet(
  rows: readonly LeadgenAuctionRuleRow[],
  offerIdToPublic: ReadonlyMap<number, string>,
  inShare: boolean,
): AuctionRuleSet {
  const offer_rules: OfferRuleInput[] = [];
  const carrier_rules: CarrierRuleInput[] = [];
  const waterfalls: WaterfallRuleInput[] = [];
  const tier_show_rules: NonNullable<AuctionBundle["tier_show_rules"]> = [];
  for (const r of rows) {
    const conditions = parseConditions(r.conditions_json);
    const trafficSharePct = typeof r.traffic_share_pct === "number" ? r.traffic_share_pct : null;
    if (r.action === "waterfall") {
      // A tier keeps only the offers that take part in THIS auction (enabled
      // and active). A tier left with none stays in place (so Tier N in the
      // trace is Tier N on the Rules tab) and is skipped at run time. A
      // waterfall with no offer left in any tier keeps its share, so every
      // other waterfall's visitors stay where they are, and its own visitors
      // get the normal auction (runAuction).
      const tiers = parseWaterfallTiers(r.tiers_json).map((t) => ({
        offer_ids: t.offer_ids.map((id) => offerIdToPublic.get(id)).filter((id): id is string => id !== undefined),
      }));
      if (inShare) {
        waterfalls.push({ rule_id: r.public_id, traffic_share_pct: 100, conditions, tiers, priority: r.priority });
      } else if (trafficSharePct !== null) {
        waterfalls.push({ rule_id: r.public_id, traffic_share_pct: trafficSharePct, conditions, tiers, priority: r.priority });
      }
      continue;
    }
    if (r.rule_level === "tier") {
      // 0063: one include/exclude per offer of the group — the offer-rule
      // evaluator's include union then shows exactly these offers. An offer
      // that no longer takes part in the auction is skipped.
      const tierOffers = (parseWaterfallTiers(r.tiers_json)[0]?.offer_ids ?? [])
        .map((id) => offerIdToPublic.get(id))
        .filter((id): id is string => id !== undefined);
      for (const target of tierOffers) {
        offer_rules.push({
          rule_id: r.public_id,
          target_offer_id: target,
          action: r.action,
          conditions,
          strictly_override: r.strictly_override,
          priority: r.priority,
          enabled: r.enabled,
          traffic_share_pct: trafficSharePct,
        });
      }
      if ((r.action === "include_only" || r.action === "allow_list") && tierOffers.length > 0) {
        tier_show_rules.push({ rule_id: r.public_id, conditions, traffic_share_pct: trafficSharePct, offer_ids: tierOffers, priority: r.priority });
      }
      continue;
    }
    if (r.rule_level === "offer") {
      const targetPublic = r.target_offer_id === null ? "" : offerIdToPublic.get(r.target_offer_id) ?? "";
      offer_rules.push({
        rule_id: r.public_id,
        target_offer_id: targetPublic,
        action: r.action,
        conditions,
        strictly_override: r.strictly_override,
        priority: r.priority,
        enabled: r.enabled,
        traffic_share_pct: trafficSharePct,
      });
    } else {
      const carrierMatch = parseJson(r.carrier_match_json);
      carrier_rules.push({
        rule_id: r.public_id,
        action: r.action,
        conditions,
        carrier_match: (carrierMatch as LeadgenCarrierMatch | null) ?? null,
        priority: r.priority,
        enabled: r.enabled,
        traffic_share_pct: trafficSharePct,
        // #11 A7: "From offer" (by public id, as offer rules; an Offer not in
        // this auction → "", which touches no carrier) and "If none of them is
        // there" (Show only: 0 = show the others, 1 = show nothing).
        target_offer_id: r.target_offer_id === null ? null : offerIdToPublic.get(r.target_offer_id) ?? "",
        strictly_override: r.strictly_override,
      });
    }
  }
  return { offer_rules, carrier_rules, waterfalls, tier_show_rules };
}

// F27: the statements that ride the rules' round trip.
const RULES_SQL = "SELECT * FROM leadgen_auction_rules WHERE auction_id = ? AND enabled = 1 ORDER BY priority ASC, id ASC";
const BUCKETS_SQL =
  "SELECT id, public_id, name, conditions_json, position, enabled, revision FROM leadgen_auction_buckets WHERE auction_id = ? AND deleted_at IS NULL ORDER BY position ASC, id ASC";
const SHARES_SQL =
  `SELECT s.id, s.public_id, s.bucket_id, s.name, s.share_pct, s.position,
          s.timeout_ms, s.winner_logic, s.floor_type, s.floor_value, s.floor_counts, s.mixed_payout_warn,
          s.multi_offer, s.surface_static_bid_offers, s.show_at_most, s.per_offer_at_most,
          s.backfill, s.backfill_trigger, s.backfill_source_offer_id
     FROM leadgen_auction_bucket_shares s JOIN leadgen_auction_buckets b ON b.id = s.bucket_id
    WHERE b.auction_id = ? AND b.deleted_at IS NULL AND s.deleted_at IS NULL
    ORDER BY s.position ASC, s.id ASC`;
const TURNS_SQL =
  `SELECT t.share_id, t.visitors
     FROM leadgen_auction_share_turns t
     JOIN leadgen_auction_bucket_shares s ON s.id = t.share_id
     JOIN leadgen_auction_buckets b ON b.id = s.bucket_id
    WHERE b.auction_id = ? AND t.bucket_revision = b.revision AND b.deleted_at IS NULL AND s.deleted_at IS NULL`;
const PICK_SQL =
  "SELECT bucket_id, bucket_revision, share_id FROM leadgen_auction_share_picks WHERE auction_id = ? AND visitor_key = ? LIMIT 1";

type BucketRowRaw = { id: number; public_id: string; name: string; conditions_json: string | null; position: number; enabled: number; revision: number };
type ShareRowRaw = { id: number; public_id: string; bucket_id: number; name: string; share_pct: number; position: number } & AuctionShareSettings;

interface LoadedRulesAndBuckets {
  rules: LeadgenAuctionRuleRow[];
  // null = the Bucket tables could not be read (a database without 0084):
  // the Auction runs exactly as before.
  buckets: Omit<AuctionBundleBuckets, "share_rules"> | null;
}

function assembleBuckets(
  bucketRows: readonly BucketRowRaw[],
  shareRows: readonly ShareRowRaw[],
  turnRows: ReadonlyArray<{ share_id: number; visitors: number }> | null,
  pickRow: StoredSharePick | null,
  visitorKey: string,
  dbMs: number,
): Omit<AuctionBundleBuckets, "share_rules"> {
  const sharesByBucket = new Map<number, AuctionShare[]>();
  for (const s of shareRows) {
    const list = sharesByBucket.get(s.bucket_id) ?? [];
    list.push({
      id: s.id,
      public_id: s.public_id,
      name: s.name,
      share_pct: Number(s.share_pct),
      position: s.position,
      // #11 (0097): who wins and how many cards show, per share.
      settings: {
        timeout_ms: s.timeout_ms,
        winner_logic: s.winner_logic,
        floor_type: s.floor_type,
        floor_value: Number(s.floor_value),
        floor_counts: s.floor_counts,
        mixed_payout_warn: s.mixed_payout_warn,
        multi_offer: s.multi_offer,
        surface_static_bid_offers: s.surface_static_bid_offers,
        show_at_most: s.show_at_most,
        per_offer_at_most: s.per_offer_at_most,
        backfill: s.backfill,
        backfill_trigger: s.backfill_trigger,
        backfill_source_offer_id: s.backfill_source_offer_id,
      },
    });
    sharesByBucket.set(s.bucket_id, list);
  }
  const buckets: AuctionBucket[] = sortBuckets(
    bucketRows.map((b) => ({
      id: b.id,
      public_id: b.public_id,
      name: b.name,
      conditions: parseConditions(b.conditions_json),
      position: b.position,
      enabled: b.enabled === 1,
      revision: b.revision,
      shares: sharesByBucket.get(b.id) ?? [],
    })),
  );
  let counts: Record<string, number> | null = null;
  if (turnRows !== null) {
    counts = {};
    for (const t of turnRows) counts[String(t.share_id)] = Number(t.visitors) || 0;
  }
  return { buckets, counts, stored_pick: pickRow, visitor_key: visitorKey, db_ms: dbMs };
}

function d1Duration(res: unknown): number {
  const d = (res as { meta?: { duration?: unknown } } | null)?.meta?.duration;
  return typeof d === "number" && Number.isFinite(d) ? d : 0;
}

// The rules exactly as before + the Auction's Buckets, in ONE D1 batch (one
// round trip). A database that predates 0084 (or a test double without a
// D1-shaped batch) falls back to the statements one by one: the rules first,
// exactly as before; a Bucket table that can't be read means "no Buckets";
// turn counts that can't be read mean the %-weighted fallback.
async function loadRuleRowsAndBuckets(db: D1Database, auctionId: number, visitorKey: string): Promise<LoadedRulesAndBuckets> {
  const statements = [
    db.prepare(RULES_SQL).bind(auctionId),
    db.prepare(BUCKETS_SQL).bind(auctionId),
    db.prepare(SHARES_SQL).bind(auctionId),
    db.prepare(TURNS_SQL).bind(auctionId),
    db.prepare(PICK_SQL).bind(auctionId, visitorKey),
  ];
  if (typeof (db as { batch?: unknown }).batch === "function") {
    try {
      const res = (await db.batch(statements)) as unknown[];
      const results = res.map((r) => (r as { results?: unknown } | null)?.results);
      if (res.length === statements.length && results.every((r) => Array.isArray(r))) {
        const [rules, bucketRows, shareRows, turnRows, pickRows] = results as [
          LeadgenAuctionRuleRow[],
          BucketRowRaw[],
          ShareRowRaw[],
          Array<{ share_id: number; visitors: number }>,
          StoredSharePick[],
        ];
        const dbMs = d1Duration(res[1]) + d1Duration(res[2]) + d1Duration(res[3]) + d1Duration(res[4]);
        return {
          rules,
          buckets: assembleBuckets(bucketRows, shareRows, turnRows, visitorKey === "" ? null : pickRows[0] ?? null, visitorKey, dbMs),
        };
      }
    } catch {
      // fall through: one by one (a database without 0084 fails the batch)
    }
  }
  const ruleRows = await db.prepare(RULES_SQL).bind(auctionId).all<LeadgenAuctionRuleRow>();
  const rules = ruleRows.results ?? [];
  let bucketRows: BucketRowRaw[];
  try {
    bucketRows = (await db.prepare(BUCKETS_SQL).bind(auctionId).all<BucketRowRaw>()).results ?? [];
  } catch {
    return { rules, buckets: null };
  }
  if (bucketRows.length === 0) return { rules, buckets: null };
  let shareRows: ShareRowRaw[] = [];
  try {
    shareRows = (await db.prepare(SHARES_SQL).bind(auctionId).all<ShareRowRaw>()).results ?? [];
  } catch {
    shareRows = [];
  }
  let turnRows: Array<{ share_id: number; visitors: number }> | null;
  try {
    turnRows = (await db.prepare(TURNS_SQL).bind(auctionId).all<{ share_id: number; visitors: number }>()).results ?? [];
  } catch {
    turnRows = null;
  }
  let pick: StoredSharePick | null = null;
  if (visitorKey !== "") {
    try {
      pick = await db.prepare(PICK_SQL).bind(auctionId, visitorKey).first<StoredSharePick>();
    } catch {
      pick = null;
    }
  }
  return { rules, buckets: assembleBuckets(bucketRows, shareRows, turnRows, pick, visitorKey, 0) };
}

// Load the full S19 bundle for an auction (READ-ONLY). `variantId` scopes the
// funnel rules (step 4). Every query is .bind()-parameterized over fixed tables.
export async function loadAuctionBundle(
  db: D1Database,
  auction: LeadgenAuctionRow,
  variantId: number | null,
  // F27: the visitor key (session, else attempt) the visitor's earlier share
  // is looked up by. Absent/"" = no earlier share (the Simulator, a new run).
  opts?: { visitorKey?: string },
): Promise<AuctionBundle> {
  // --- participating offers (enabled) + placement -------------------------
  // last_test_status: the DURABLE verdict on the Offer row (migration 0057).
  // OWNER 2026-09-03: this used to be a subselect over the newest Test-tool
  // `leadgen_provider_request_log` row — a table pruned to 7 days by the §30.3
  // retention cron — so a working Offer silently became `test_untested` a week
  // after its last Test and the whole auction emptied out. NULL still means
  // "never tested" and is still refused by §5.1.
  // X11: last_test_source rides along so the gate can tell an operator's
  // failed Test (blocks) from a 'failed' a live call left behind (does not).
  const offerJoin = await db
    .prepare(
      `SELECT ao.static_order AS static_order, ao.static_bid_override AS static_bid_override,
              p.public_id AS placement_public_id, p.placement_id AS placement_external_id, o.id AS offer_id,
              o.last_test_status AS last_test_status, o.last_test_source AS last_test_source
         FROM leadgen_auction_offers ao
         JOIN leadgen_offer_placements p ON p.id = ao.offer_placement_id
         JOIN leadgen_offers o ON o.id = ao.offer_id
        WHERE ao.auction_id = ? AND ao.enabled = 1 AND o.status = 'active'
        ORDER BY ao.static_order IS NULL, ao.static_order ASC, o.id ASC`,
    )
    .bind(auction.id)
    .all<{
      static_order: number | null;
      static_bid_override: number | null;
      placement_public_id: string;
      placement_external_id: string | null;
      offer_id: number;
      last_test_status: LeadgenOfferTestStatus | null;
      last_test_source: string | null;
    }>();

  const offers: AuctionBundleOffer[] = [];
  for (const join of offerJoin.results ?? []) {
    const offer = await db
      .prepare("SELECT * FROM leadgen_offers WHERE id = ? LIMIT 1")
      .bind(join.offer_id)
      .first<LeadgenOfferRow>();
    if (offer === null) continue;

    const headers = await db
      .prepare("SELECT * FROM leadgen_offer_headers WHERE offer_id = ?")
      .bind(offer.id)
      .all<LeadgenOfferHeaderRow>();

    let payloadSchema: LeadgenPayloadSchema | null = null;
    let schemaState: AuctionOfferSchemaState = "none";
    let schemaVersion: number | null = null;
    let carrierParseJson: unknown = null;
    let carrierParseVersion: number | null = null;
    if (offer.active_payload_schema_id !== null) {
      const schemaRow = await db
        .prepare(
          "SELECT schema_json, carrier_parse_json, carrier_parse_version, version FROM leadgen_offer_payload_schemas WHERE id = ? LIMIT 1",
        )
        .bind(offer.active_payload_schema_id)
        .first<{ schema_json: string; carrier_parse_json: string | null; carrier_parse_version: number; version: number }>();
      if (schemaRow !== null) {
        const parsed = parseSchema(schemaRow.schema_json);
        payloadSchema = parsed.schema;
        schemaState = parsed.state;
        schemaVersion = schemaRow.version;
        carrierParseJson = parseJson(schemaRow.carrier_parse_json);
        carrierParseVersion = schemaRow.carrier_parse_version;
      }
    }

    const regionRows = await db
      .prepare(
        "SELECT id, public_id, dimension, action, values_json, priority, enabled FROM leadgen_offer_region_rules WHERE offer_id = ? AND enabled = 1 ORDER BY priority ASC, id ASC",
      )
      .bind(offer.id)
      .all<{
        id: number;
        public_id: string;
        dimension: LeadgenRegionRuleInput["dimension"];
        action: LeadgenRegionRuleInput["action"];
        values_json: string;
        priority: number;
        enabled: number;
      }>();
    const region_rules: LeadgenRegionRuleInput[] = (regionRows.results ?? []).map((r) => {
      const values = parseJson(r.values_json);
      return {
        id: r.id,
        public_id: r.public_id,
        dimension: r.dimension,
        action: r.action,
        values: Array.isArray(values) ? (values.filter((v) => typeof v === "string") as string[]) : [],
        priority: r.priority,
        enabled: r.enabled,
      };
    });

    offers.push({
      offer,
      placement_public_id: join.placement_public_id,
      placement_external_id: join.placement_external_id,
      static_bid_override: join.static_bid_override,
      static_order: join.static_order,
      headers: headers.results ?? [],
      payload_schema: payloadSchema,
      schema_state: schemaState,
      schema_version: schemaVersion,
      carrier_parse_json: carrierParseJson,
      carrier_parse_version: carrierParseVersion,
      last_test_status: join.last_test_status ?? "untested",
      last_test_source: join.last_test_source ?? null,
      region_rules,
    });
  }

  // --- S21 auction rules (offer + carrier) + F27 Buckets --------------------
  // ONE round trip: the rules query exactly as before, with the Buckets,
  // their shares, the turn counts and this visitor's earlier share riding the
  // same D1 batch (F27 speed rule: Buckets add no lookup).
  const loaded = await loadRuleRowsAndBuckets(db, auction.id, opts?.visitorKey ?? "");

  // Map numeric target_offer_id -> the offer public_id the S21 offer-rule
  // evaluator keys on (its candidate ids are public_ids).
  const offerIdToPublic = new Map<number, string>();
  for (const b of offers) offerIdToPublic.set(b.offer.id, b.offer.public_id);

  // Auction-level rules (share_id NULL) — every rule before F27.
  const auctionRules = buildRuleSet(
    loaded.rules.filter((r) => r.share_id === null || r.share_id === undefined),
    offerIdToPublic,
    false,
  );
  const { offer_rules, carrier_rules, waterfalls, tier_show_rules } = auctionRules;

  let buckets: AuctionBundleBuckets | undefined;
  if (loaded.buckets !== null && loaded.buckets.buckets.length > 0) {
    const shareIds = new Set<number>();
    for (const b of loaded.buckets.buckets) for (const sh of b.shares) shareIds.add(sh.id);
    const share_rules: Record<string, AuctionRuleSet> = {};
    for (const id of shareIds) {
      share_rules[String(id)] = buildRuleSet(
        loaded.rules.filter((r) => r.share_id === id),
        offerIdToPublic,
        true,
      );
    }
    buckets = { ...loaded.buckets, share_rules };
  }

  // --- banner (mode + field_map) ------------------------------------------
  const bannerRow = await db
    .prepare("SELECT mode, field_map_json FROM leadgen_auction_banners WHERE auction_id = ? LIMIT 1")
    .bind(auction.id)
    .first<{ mode: "manual" | "automatic"; field_map_json: string }>();
  const banner = bannerRow === null ? null : { mode: bannerRow.mode, field_map_json: parseJson(bannerRow.field_map_json) };

  // --- funnel rules (step 4) ----------------------------------------------
  const funnel_rules: AuctionFunnelRule[] = [];
  if (variantId !== null) {
    // enabled (0036, legacy INTEGER toggle) AND status (0043, 'active'|
    // 'disabled' TEXT, additive DEFAULT 'active') are TWO INDEPENDENTLY
    // writable signals over the SAME "is this rule on" concept — the admin
    // save path (quotes-handlers.ts prepareRules) can leave `enabled` at its
    // stale/default value while `status` alone is toggled (its rules-builder
    // UI's "Disable"/"Enable" button writes ONLY {status}, never {enabled} —
    // see ui-rules-builder.ts's data-rule-toggle-status handler). A rule must
    // be affirmatively on by BOTH signals to participate; either one being
    // "off" excludes it (fail-safe: a disabled-by-either-axis rule never
    // fires, never the reverse).
    //
    // `status` (0043) and `redirect_pct` (0044) are additive columns this
    // query now references. A DB not yet on ONE of those two migrations (a
    // transient rolling-deploy window, or an older fixture that predates
    // them) must NOT lose its funnel_rules entirely — a broad try/catch
    // degrading straight to [] was tried and REJECTED here: it silently
    // dropped every rule (disqualification/redirect/auction_entry included)
    // for such a DB, which is a correctness regression for callers who never
    // touch status/redirect_pct at all (confirmed against
    // leadgen-r1-auction-roundtrip.test.ts / leadgen-r4b-maps-runtime.test.ts,
    // both frozen at 0042 — their seeded disqualification rules stopped
    // firing under the broad-catch version).
    //
    // Review minor-4: a SINGLE-STEP fallback straight to the fully-legacy
    // (no status, no redirect_pct) shape was ALSO wrong — a DB with 0043
    // applied but not yet 0044 (status exists, redirect_pct doesn't) would
    // take that same fallback and lose its status FILTER too, letting a
    // status='disabled' rule fire during that window. TWO-STEP fallback
    // instead: (1) full query; (2) on failure, retry WITH status but WITHOUT
    // redirect_pct (the 0043-without-0044 window — status still gates,
    // redirect_pct implicitly null/never-redirect); (3) only on a SECOND
    // failure, the fully-legacy pre-0043 shape (no status column exists AT
    // ALL there, so there is nothing a status filter could have caught —
    // enabled=1 remains the only, and only ever was the only, signal).
    let frRows: D1Result<{
      public_id: string;
      rule_type: LeadgenFunnelRuleType;
      conditions_json: string;
      target_offer_id: number | null;
      target_section_id: number | null;
      redirect_url: string | null;
      redirect_url_allowlisted: number;
      priority: number;
      enabled: number;
      redirect_pct: number | null;
    }>;
    try {
      frRows = await db
        .prepare(
          "SELECT public_id, rule_type, conditions_json, target_offer_id, target_section_id, redirect_url, redirect_url_allowlisted, priority, enabled, redirect_pct FROM leadgen_funnel_rules WHERE variant_id = ? AND enabled = 1 AND status != 'disabled' ORDER BY priority ASC, id ASC",
        )
        .bind(variantId)
        .all();
    } catch {
      try {
        // Step 2: 0043-without-0044 — status exists and still gates; only
        // redirect_pct is dropped (implicitly null below).
        const statusOnlyRows = await db
          .prepare(
            "SELECT public_id, rule_type, conditions_json, target_offer_id, target_section_id, redirect_url, redirect_url_allowlisted, priority, enabled FROM leadgen_funnel_rules WHERE variant_id = ? AND enabled = 1 AND status != 'disabled' ORDER BY priority ASC, id ASC",
          )
          .bind(variantId)
          .all<{
            public_id: string;
            rule_type: LeadgenFunnelRuleType;
            conditions_json: string;
            target_offer_id: number | null;
            target_section_id: number | null;
            redirect_url: string | null;
            redirect_url_allowlisted: number;
            priority: number;
            enabled: number;
          }>();
        frRows = {
          ...statusOnlyRows,
          results: (statusOnlyRows.results ?? []).map((r) => ({ ...r, redirect_pct: null })),
        };
      } catch {
        // Step 3: fully pre-0043 — no status column exists at all here.
        const legacyRows = await db
          .prepare(
            "SELECT public_id, rule_type, conditions_json, target_offer_id, target_section_id, redirect_url, redirect_url_allowlisted, priority, enabled FROM leadgen_funnel_rules WHERE variant_id = ? AND enabled = 1 ORDER BY priority ASC, id ASC",
          )
          .bind(variantId)
          .all<{
            public_id: string;
            rule_type: LeadgenFunnelRuleType;
            conditions_json: string;
            target_offer_id: number | null;
            target_section_id: number | null;
            redirect_url: string | null;
            redirect_url_allowlisted: number;
            priority: number;
            enabled: number;
          }>();
        frRows = {
          ...legacyRows,
          results: (legacyRows.results ?? []).map((r) => ({ ...r, redirect_pct: null })),
        };
      }
    }
    // match_mode (0043) read on its own, so a database without the column
    // keeps every rule (each then matches ALL of its conditions, as before).
    const matchModeById = new Map<string, string | null>();
    try {
      const mm = await db
        .prepare("SELECT public_id, match_mode FROM leadgen_funnel_rules WHERE variant_id = ?")
        .bind(variantId)
        .all<{ public_id: string; match_mode: string | null }>();
      for (const m of mm.results ?? []) matchModeById.set(m.public_id, m.match_mode);
    } catch (e) {
      // pre-0043: no match_mode column — only THAT is tolerated; any other
      // failure is real and surfaces like every other bundle read.
      if (!/no such column/i.test(String((e as { message?: unknown })?.message ?? e))) throw e;
    }
    // F11 (0066) "When to redirect" / "What the visitor sees", read on their
    // own like match_mode above, so the rule reads above stay exactly as they
    // were and a database without 0066 keeps every rule "Straight away".
    const redirectAfterById = new Map<string, { seconds: number | null; display: string | null }>();
    // Only read when the variant has a "Redirect to offer" rule at all, so
    // every other auction pays no extra round trip.
    if ((frRows.results ?? []).some((r) => r.rule_type === "redirect_direct_offer")) try {
      const ra = await db
        .prepare("SELECT public_id, redirect_show_seconds, redirect_display FROM leadgen_funnel_rules WHERE variant_id = ? AND redirect_show_seconds IS NOT NULL")
        .bind(variantId)
        .all<{ public_id: string; redirect_show_seconds: number | null; redirect_display: string | null }>();
      for (const r of ra.results ?? []) redirectAfterById.set(r.public_id, { seconds: r.redirect_show_seconds, display: r.redirect_display });
    } catch (e) {
      // pre-0066: no such columns — only THAT is tolerated (every rule then
      // stays "Straight away"); any other failure surfaces.
      if (!/no such column/i.test(String((e as { message?: unknown })?.message ?? e))) throw e;
    }
    for (const r of frRows.results ?? []) {
      funnel_rules.push({
        match_mode: matchModeById.get(r.public_id) === "any" ? "any" : "all",
        public_id: r.public_id,
        rule_type: r.rule_type,
        conditions: parseConditions(r.conditions_json),
        target_offer_id: r.target_offer_id,
        target_section_id: r.target_section_id,
        redirect_url: r.redirect_url,
        redirect_url_allowlisted: r.redirect_url_allowlisted,
        priority: r.priority,
        enabled: r.enabled,
        redirect_pct: r.redirect_pct,
        ...(r.rule_type === "redirect_direct_offer" && typeof redirectAfterById.get(r.public_id)?.seconds === "number"
          ? {
              redirect_show_seconds: redirectAfterById.get(r.public_id)?.seconds ?? null,
              redirect_display: redirectAfterById.get(r.public_id)?.display === "animation" ? ("animation" as const) : ("banner" as const),
            }
          : {}),
      });
    }
    // Which redirect targets can actually be sent to (their own URL). One read
    // for the variant's few redirect rules; a read error marks none reachable
    // (those rules then do not redirect — the auction runs as normal).
    const targetIds = [
      ...new Set(
        funnel_rules
          .filter((fr) => fr.rule_type === "redirect_direct_offer" && fr.target_offer_id !== null)
          .map((fr) => fr.target_offer_id as number),
      ),
    ].slice(0, 80);
    if (targetIds.length > 0) {
      const ownUrl = new Set<number>();
      const publicIdOf = new Map<number, string>();
      try {
        const rows = await db
          .prepare(`SELECT id, public_id, banner_url_template FROM leadgen_offers WHERE id IN (${targetIds.map(() => "?").join(",")})`)
          .bind(...targetIds)
          .all<{ id: number; public_id: string; banner_url_template: string | null }>();
        for (const row of rows.results ?? []) {
          if (offerHasOwnClickUrl(row.banner_url_template)) ownUrl.add(row.id);
          publicIdOf.set(row.id, row.public_id);
        }
      } catch (err) {
        // none reachable for this request — logged, since it makes every
        // Offer-target redirect rule of the variant inert until the next read
        console.log(
          JSON.stringify({
            event: "leadgen_redirect_targets_read_failed",
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      for (const fr of funnel_rules) {
        if (fr.target_offer_id !== null) {
          fr.target_has_own_click_url = ownUrl.has(fr.target_offer_id);
          if (fr.redirect_show_seconds !== undefined) fr.target_offer_public_id = publicIdOf.get(fr.target_offer_id) ?? null;
        }
      }
    }
  }

  return {
    auction, offers, offer_rules, carrier_rules, waterfalls, tier_show_rules, banner,
    banner_config_json: parseJson(auction.banner_config_json), funnel_rules,
    ...(buckets !== undefined ? { buckets } : {}),
  };
}

// Whether a funnel redirect rule has a destination a browser can be sent to
// (see the step-4 skip in runAuction): an Offer target with its own URL, or an
// allowlisted absolute http(s) URL (serve-auction.ts redirectDestination tries
// them in that order).
function redirectCanLand(fr: AuctionFunnelRule): boolean {
  const offerOk = fr.target_offer_id !== null && fr.target_has_own_click_url === true;
  const urlOk =
    fr.redirect_url_allowlisted === 1 && typeof fr.redirect_url === "string" && /^https?:\/\//i.test(fr.redirect_url.trim());
  return offerOk || urlOk;
}

// ---------------------------------------------------------------------------
// S19.1 anti-tamper (RED LINE 2)
// ---------------------------------------------------------------------------

export interface AntiTamperInput {
  // The client-submitted binding.
  funnel_variant_id: string;
  funnel_attempt_id: string;
  section_order_hash: string;
  signed_config_token: string;
  // Optional additional S19.1 checks (the P7 HMAC token does NOT sign these --
  // see the reconciliation note below; present => equality-checked, mismatch =>
  // tamper; absent => skipped since P7 config-dto does not expose them yet).
  answer_mapping_versions?: readonly (string | number)[];
  auction_config_version?: string | number;
  session_id?: string | null;
}

export type AntiTamperReason =
  | "variant_mismatch"
  | "section_order_hash_mismatch"
  | "signed_token_invalid"
  | "answer_mapping_version_mismatch"
  | "auction_config_version_mismatch"
  | "routing_completion_mismatch";

export type AntiTamperVerdict =
  // `landing_url` = the VERIFIED attempt-context funnel-page URL persisted in
  // the signed token at /lg/attempt time (04 §4.2) — the auction path rebuilds
  // its traffic slice from THIS, never from its own request URL.
  | { ok: true; landing_url: string }
  | { ok: false; reason: AntiTamperReason };

// Validate the S19.1 binding against the freshly-RESOLVED funnel.
//
// v2 TUPLE (fix-contract v2.4 05 §5.3 — supersedes the P7 reconciliation
// note): the signed tuple now BINDS {funnel_variant_id, section_order_hash,
// content_version, funnel_attempt_id, session_id, answer_mapping_hash,
// auction_config_version}. The expected values are recomputed server-side
// HERE (computeAttemptBindingExtras — the SAME function the mint used), so:
//   * session_id — CRYPTO-bound: the auction's binding-verified session must
//     equal the session the attempt was minted for;
//   * answer_mapping_hash — SHA-256 over the ordered per-section
//     answer-mapping versions; a mid-session remap breaks the tuple;
//   * auction_config_version — the auction's carrier_normalization_version
//     proxy; a mid-session auction re-version breaks the tuple.
// The pre-v2 NON-crypto equality checks (client-sent answer_mapping_versions
// array vs section_mapping_version; client-sent auction_config_version) are
// KEPT additively below.

export async function validateAntiTamper(
  env: Env,
  resolved: ResolvedActivatedFunnel,
  auction: LeadgenAuctionRow,
  input: AntiTamperInput,
): Promise<AntiTamperVerdict> {
  // (a) forged variant -- the client-declared variant must be the served one.
  if (input.funnel_variant_id !== resolved.variant.public_id) {
    return { ok: false, reason: "variant_mismatch" };
  }

  // (b) reordered sections / stale content -- the client-submitted hash must
  // equal the server recomputation (also bound cryptographically below).
  const serverHash = computeSectionOrderHash(resolved);
  if (input.section_order_hash !== serverHash) {
    return { ok: false, reason: "section_order_hash_mismatch" };
  }

  // (c) the signed HMAC binding -- the v2 tuple, expected values recomputed
  // server-side by the SAME computation the mint used.
  const extras = await computeAttemptBindingExtras(env, resolved);
  const tuple: ConfigTokenTuple = {
    funnel_variant_id: resolved.variant.public_id,
    section_order_hash: serverHash,
    content_version: resolved.variant.content_version,
    funnel_attempt_id: input.funnel_attempt_id,
    session_id: input.session_id ?? "",
    answer_mapping_hash: extras.answer_mapping_hash,
    auction_config_version: extras.auction_config_version,
  };
  // requireSigned: the live /lg/auction path (validateAntiTamper is invoked
  // ONLY on the non-dry money path) must FAIL CLOSED — an unsigned token is
  // rejected even when LEADGEN_CONFIG_SIGNING_KEY is absent, so a misconfigured
  // deploy can never silently void anti-tamper.
  const verification = await verifyConfigTokenDetailed(env, input.signed_config_token, tuple, { requireSigned: true });
  if (!verification.ok) return { ok: false, reason: "signed_token_invalid" };
  // Round-4 P3a review round (adversarial MAJOR-1, 2026-07-20): there is
  // DELIBERATELY no further check on verification.page_plan_hash here. An
  // earlier revision of this function RE-RESOLVED the plan (fresh
  // resolvePagePlan over the auction-verify-time resolved.pages) and
  // rejected on any hash drift, reasoning it was "a documented, narrow,
  // retry-absorbed volatility." The reviewer PROVED that framing wrong with
  // concrete repros: an hour-boundary dayparting rule, geo drift between
  // mint and verify, and a mid-session slot_revision edit ALL flip the fresh
  // recomputation's winner relative to what was minted — none of those are
  // tampering, and the false rejection cost real, legitimate conversions.
  // The check ALSO added zero anti-tamper value: page_plan_hash rides
  // inside the SAME signed tuple verifyConfigTokenDetailed already
  // cryptographically validated above, so a forged hash is caught by
  // signed_token_invalid regardless (leadgen-auction-runtime.test.ts's
  // page-model describeDb block, item (b), pins this). The minted plan is
  // authoritative for the attempt's entire lifetime — a visitor's funnel
  // does not reshuffle mid-attempt just because the clock crossed an hour
  // boundary or an operator edited an unrelated slot — so removing the
  // re-resolution is the CORRECT product semantics, not a relaxed gate.

  // (d) answer_mapping_version(s) -- reconcile against the resolved sections
  // (order-sensitive) when the client sends them.
  if (input.answer_mapping_versions !== undefined) {
    const serverVersions = resolved.sections.map((s) => s.section.section_mapping_version);
    const client = input.answer_mapping_versions;
    if (client.length !== serverVersions.length) {
      return { ok: false, reason: "answer_mapping_version_mismatch" };
    }
    for (let i = 0; i < serverVersions.length; i++) {
      if (String(client[i]) !== String(serverVersions[i])) {
        return { ok: false, reason: "answer_mapping_version_mismatch" };
      }
    }
  }

  // (e) auction_config_version -- reconcile against the auction's version proxy
  // when the client sends it.
  if (input.auction_config_version !== undefined) {
    if (String(input.auction_config_version) !== String(auction.carrier_normalization_version)) {
      return { ok: false, reason: "auction_config_version_mismatch" };
    }
  }

  // (f) Review minor-2 (completion ownership): once P4a routing has recorded
  // an outcome for THIS attempt, the attempt's completion belongs to the
  // ROUTED-TO variant only. A pre-switch (origin) token stays independently
  // well-signed forever -- nothing revokes it -- so without this check a
  // stale token could still book the auction/conversion against the origin
  // variant even after the visitor was switched away from it. If a routing
  // outcome row exists and its routed_to_variant is NOT the variant THIS
  // request resolved to, reject (the same 422/tampered class as every other
  // anti-tamper failure). Fail-SAFE on a DB read error (matches
  // resolveRoutingMultiplier's own discipline): an unreadable outcome table
  // must never block an otherwise-legitimate, unrouted conversion.
  const db = (env as { DB?: D1Database }).DB;
  if (db !== undefined && input.funnel_attempt_id !== "") {
    try {
      const outcome = await db
        .prepare("SELECT routed_to_variant FROM leadgen_routing_outcomes WHERE funnel_attempt_id = ? LIMIT 1")
        .bind(input.funnel_attempt_id)
        .first<{ routed_to_variant: string }>();
      if (outcome !== null && outcome.routed_to_variant !== resolved.variant.public_id) {
        return { ok: false, reason: "routing_completion_mismatch" };
      }
    } catch {
      /* fail-safe: an unreadable outcome table never blocks a legitimate conversion */
    }
  }

  return { ok: true, landing_url: verification.landing_url };
}

// ---------------------------------------------------------------------------
// runAuction -- S19 steps 1-15
// ---------------------------------------------------------------------------

export interface RunAuctionInput {
  resolved: ResolvedActivatedFunnel;
  bundle: AuctionBundle;
  environment: LeadgenEnvironment;
  // The anti-tamper binding (validated at step 1 when !dryRun).
  binding: AntiTamperInput;
  session_id: string | null;
  // The UNTRUSTED client raw answers (re-normalized server-side, RED LINE 3).
  raw_answers: LeadgenRawAnswers;
  // Request-derived rule dims (device/geo) merged into the S21.4 eval context.
  request_context?: Readonly<Record<string, unknown>>;
  // v3.1 §9 (S3-6) — the ZIP-derived auction LOCATION FACET, derived in
  // serve-auction.ts from the answers' auction-job Maps fields. The MIDDLE tier
  // of the eval context: a DECLARED answer (state/city/zip) still wins; the
  // facet beats CF-derived request geo. Absent ⇒ merged as {} (byte-identical to
  // pre-facet). NEVER set by the admin dry-run (config exploration, no answers).
  location_facet?: Readonly<Record<string, unknown>>;
  // 04 §4.7 site 1: the live request the canonical runtime context is built
  // from (ip/ua/referer/language/cf slices) + the client-minted page_view_id
  // (POSTed, binding-verified upstream). The TRAFFIC slice comes from the
  // VERIFIED token's landing_url (04 §4.2), never from this request's URL.
  // Absent (legacy harnesses / providerResultsOverride paths) ⇒ the engine
  // builds the context from a synthetic empty request so a context ALWAYS
  // exists (fetch.ts treats absence as a programming error).
  runtime?: {
    source: LeadgenRuntimeRequestSource;
    page_view_id?: string;
  };
  // Already-clicked offers/carriers for this funnel_attempt (remove-clicked).
  clicked: readonly ClickedRef[];
  // 0061 "Present only this offer" (partner QA): the numeric offer id a matched
  // quote routing rule narrowed this attempt to (serve-auction.ts reads it off
  // the attempt's routing outcome). Set ⇒ the auction's ONLY participant is
  // that offer; every other participating offer is excluded with reason
  // `present_only_rule`. The offer not being a live participant of THIS
  // auction ⇒ nothing is shown (fail closed, unfilled_reason
  // `present_only_offer_unavailable`) — never the other offers. Absent/null ⇒
  // the normal auction.
  present_only_offer_id?: number | null;
  // Admin dry-run (/simulate) only — which 0062 offer waterfall to run:
  // "auto" (default) = by the visitor's place in the traffic, "none" = the
  // normal auction, or a waterfall rule's public id = that path. The live
  // route never sets it.
  waterfall_choice?: string;
  // Admin dry-run only: the visitor identity used to place this run in the
  // traffic (the Simulator mints a fresh one per run, like a new visitor).
  traffic_visitor_key?: string;
  // Admin dry-run (/simulate) only — F27: force a Bucket and/or one of its
  // shares by public id. Absent/"" = placed by the answers and taking turns,
  // exactly as live. The live route never sets it.
  bucket_choice?: { bucket?: string | null; share?: string | null };
  // Injectables for deterministic tests.
  mintId?: () => string;
  now?: number;
  // Optional pre-baked provider results (bypasses fetch; tests may pass these
  // instead of stubbing global fetch). When absent, providers are fetched.
  providerResultsOverride?: { auction_request_id: string; results: FetchProviderResult[] };
  // Admin dry-run (/simulate) only: use these ALREADY-normalized internal
  // answers directly instead of re-normalizing from the resolved sections. The
  // live /lg/auction route NEVER sets this -- it always re-normalizes the raw
  // client answers server-side (RED LINE 3). A dry-run is an admin config-
  // exploration tool (Cloudflare Access gated, writes nothing), so it may
  // supply the internal answer space directly.
  normalizedAnswersOverride?: Readonly<Record<string, unknown>>;
  // OWNER 2026-09-28 — the calculated dates that go with that override (the
  // admin simulate derives them from the Sections that map its Offers).
  answerComputedOverride?: Readonly<Record<string, string>>;
  // Admin dry-run (/simulate) only: a simulate has no funnel session, so no
  // Sections the lead passed through (its resolved sections are empty) — the
  // question->field bindings come from EVERY Section that maps the Offers, as
  // the simulate's own payload preview reads them. Without this the dry run
  // posted every provider an answer-less body while the preview showed the
  // answers. The live route never sets it.
  answerBindingsFromAllSections?: boolean;
  // Admin dry-run (/simulate) only: each Offer's calculated dates from the
  // Sections that map THAT Offer (review F7: one answer key calculated
  // differently by two Sections previewed the other Offer's date). Falls back
  // to the shared answerComputed for an Offer not in the map.
  answerComputedByOffer?: ReadonlyMap<number, Readonly<Record<string, string>>>;
  // Send-only Offers (plan "Send-only Offers", 0068, D2): the visitor's traffic
  // quality, computed by the live route exactly as the click route computes
  // it (computeTrafficQuality). Team (ko_internal=1) and preview traffic never
  // posts a send-only Offer — it is excluded before any request with reason
  // "team_or_preview_traffic"; every other Offer is unaffected. Absent = clean
  // (every existing caller and test is unchanged).
  // Bot traffic is skipped too (owner 2026-11-22, D16): it is never booked,
  // so a Provider must never receive it either ("bot_traffic").
  traffic_quality?: Pick<TrafficQualityFlags, "is_internal" | "is_preview"> & { is_bot?: boolean };
  // Admin Simulator only: the Simulator makes REAL Provider calls and is team
  // traffic, so it never posts a send-only Offer either (reason
  // "send_only_not_sent_simulator"; the Offer's Test button sends a test lead).
  send_only_simulator?: boolean;
  // #11 A8: the serving code's dynamic-cards check passed (the page really
  // runs dynamic cards). Only then does the run fill its own working copy of
  // the share's fill settings the way prepareBackfill did: a "Fill from offer"
  // source leaves the slots open for the serving code, any other trigger is
  // filled now (and revealed later by the page). Absent = exactly today's run.
  dynamic_cards?: true;
}

export type RunAuctionStatus = "ok" | "tampered" | "disqualified" | "redirect" | "unfilled" | "no_bid";

// A provider_request_log row to persist, plus the SEPARATE unredacted debug
// record (RED LINE 1) -- the caller encrypts `debug_record` into the AES blob
// and stores ONLY the resulting opaque debug_ref. `debug_record` NEVER binds to
// a D1 column.
// OWNER 2026-08-27 — the two formatters that turn dropped-carrier parse errors
// into the operator-readable pair the provider log already has columns for.
// SHORT and STABLE: the reason is the first error's code (what to grep), the
// text names every distinct code with a count and the first message (what to
// act on). Bounded so a provider returning 500 malformed listings cannot write
// a megabyte into D1.
function parseErrorReason(errors: readonly LeadgenParseError[]): string | null {
  return errors.length === 0 ? null : (errors[0] as LeadgenParseError).code;
}

function parseErrorText(errors: readonly LeadgenParseError[]): string | null {
  if (errors.length === 0) return null;
  const byCode = new Map<string, { n: number; message: string }>();
  for (const e of errors) {
    const seen = byCode.get(e.code);
    if (seen === undefined) byCode.set(e.code, { n: 1, message: e.message });
    else seen.n += 1;
  }
  const parts: string[] = [];
  for (const [code, { n, message }] of byCode) {
    parts.push(n > 1 ? `${code} x${n}: ${message}` : `${code}: ${message}`);
  }
  return parts.join(" | ").slice(0, 500);
}

// Send-only (0068): the provider-log reason / text for a 2xx reply the
// acceptance rule did NOT accept (null for an accepted lead or a non-send-only
// call; a timeout / error reply keeps the fetch stage's own reason).
function sendOnlyLogReason(outcome: SendOnlyOutcome | undefined): string | null {
  return outcome === undefined || outcome.accepted ? null : `send_only_not_accepted:${outcome.reason}`;
}

function sendOnlyLogText(outcome: SendOnlyOutcome | undefined): string | null {
  return outcome === undefined || outcome.accepted ? null : `Send-only lead not accepted: ${sendOnlyReasonLabel(outcome.reason)}`;
}

export interface ProviderLogRowToPersist {
  auction_instance_id: string;
  auction_request_id: string;
  provider_request_id: string;
  offer_public_id: string;
  placement_public_id: string | null;
  carrier_parse_version: number | null;
  environment: LeadgenEnvironment;
  status_code: number | null;
  latency_ms: number | null;
  request_headers_redacted_json: string;
  request_payload_redacted_json: string;
  response_redacted_json: string | null;
  parsed_carriers_json: string;
  provider_error_reason: string | null;
  error_text: string | null;
  // ENCRYPT-ONLY -- the full unredacted request/response (secret in clear). The
  // caller AES-encrypts this; it is NEVER a D1 column value.
  debug_record: unknown;
}

// One /lg/auction impression row (fix-contract v2.4 03 §3.6 — R7): the server
// half. carrier_impression = one per rendered slot; offer_impression = one per
// DISTINCT rendered Offer (§6.4 dedupe identity (auction_instance_id,
// offer_id) — slot_index is the Offer's first rendered slot).
export interface AuctionImpressionRow {
  event_type: "carrier_impression" | "offer_impression";
  offer_id: string;
  placement_id: string;
  carrier_key?: string;
  slot_index: number;
  auction_result_id: string;
  banner_render_id: string;
}

export interface RunAuctionResult {
  status: RunAuctionStatus;
  http_status: number;
  traffic_quality_flag: "tampered" | null;
  auction_instance_id: string;
  auction_result_id: string;
  auction_config_id: string;
  // 07 §19 step 7 grouping id ("" when no provider batch ran) — §5.4 stamp.
  auction_request_id: string;
  // Banner render output (empty on tamper/disqualify).
  banners_css: string;
  banners_html: string;
  banners: RenderedBannerSlot[];
  banner_render_ids: string[];
  carrier_impressions: CarrierImpression[];
  // 03 §3.6 response impressions (returned to the client engine — R7).
  impression_rows: AuctionImpressionRow[];
  // 04 §4.6 REDACTED macro snapshot (session/traffic/offer-scoped keys only —
  // NO raw ip/ua/request-scoped values) persisted to
  // leadgen_auction_result_log.macro_context_json by persistAuctionResult.
  macro_context_snapshot: Record<string, string>;
  // OWNER 2026-10-08 — the visitor's Meta user_data, HASHED (each value the
  // lowercase hex SHA-256 of the Meta-normalised answer; absent keys omitted).
  // persistAuctionResult writes it into macro_context_json under the key
  // `meta_user_data` for the server-side Meta sender. Never plain values.
  meta_user_data?: MetaUserData;
  // 10 §10.2 auction-path events (server-owned; §5.4-stamped). The LIVE route
  // emits them; a dry-run caller discards them (writes nothing).
  events: LeadgenEvent[];
  // S19.2 trace + the persistable result-log row.
  explain: AuctionExplainTrace;
  result_log_row: AuctionResultLogRowInsert | null;
  provider_log_rows: ProviderLogRowToPersist[];
  // Set when a funnel rule redirects (status "redirect").
  redirect: { target_offer_id: number | null; redirect_url: string | null } | null;
  // F11: set only when the first matching funnel rule is a "Redirect to
  // offer" rule set to "After the offer is shown": the first matching such
  // rule whose Offer has a card in these results (X16), when the visitor
  // falls inside its sticky "Redirect %" draw. It opens that Offer's top
  // card after the rule's seconds (serve-auction.ts
  // turns it into the redirect screen). Absent on every other result.
  redirect_after?: RedirectAfterInstruction;
  // Convenience aggregate of every reason a carrier was filtered post-parse.
  carriers_filtered: ExplainFilteredCarrier[];
  // Send-only Offers (0068): every send-only Offer whose lead the Provider
  // ACCEPTED in this auction (one entry per Offer, every tier tried) —
  // whether or not a card showed. The live route books each one and sends its
  // lead_sent event (serve-auction.ts settleSendOnlyLeads); a dry run ignores
  // it. Absent when none was accepted.
  send_only_accepted?: SendOnlyAcceptedLead[];
  // "lead_sent": no card rendered and a send-only lead was accepted, so the
  // result is the accepted Offer's non-clickable banner and the auction
  // counts as filled (explain.fill_reason / explain.lead_sent say which).
  fill_reason?: "lead_sent";
  // F27: what persistAuctionResult saves AFTER the response for an Auction
  // with Buckets — the visitor's share (so a reload keeps it) and +1 on the
  // share's turn count. Absent when nothing is to be saved (no Bucket
  // matched, a reload of the same share, a forced Simulator path).
  bucket_write?: BucketWrite;
  // #11 A8: the settings this run used (the visitor's share, else the
  // auction's), counters already mapped (0 → Number.MAX_SAFE_INTEGER) and the
  // STORED fill values — the run's dynamic-cards adjustments are not in here.
  settings: AuctionShareSettings;
  // #11 A9: the engine-drawn cards carry "open in a new tab and hide": the
  // auction's click choice is new_tab_hide and no "After the offer is shown"
  // funnel rule matched this visit (K4). The serving code flags its own cards
  // with it.
  click_hide: boolean;
}

export interface BucketWrite {
  auction_id: number;
  visitor_key: string;
  bucket_id: number;
  bucket_revision: number;
  share_id: number;
  // +1 on the share's count (a new placement).
  count: boolean;
}

// Send-only Offers (0068): one accepted lead, as the live route needs it to
// book the Offer's fixed price and report the lead.
export interface SendOnlyAcceptedLead {
  offer_public_id: string;
  offer_type: string;
  // The Offer's fixed bid in its own currency (static_bid_value /
  // static_bid_currency) and in USD (null when no FX rate is known).
  bid_value: number | null;
  bid_currency: string | null;
  usd_bid: number | null;
  provider_request_id: string;
  // The lead_sent event, built with everything an auction event carries
  // (session, quote/funnel/variant, traffic + sub1..sub5, auction ids, the
  // Offer). NOT in `events`: the live route fills its money fields and emits
  // it only when its once-per-attempt claim is new.
  event: LeadgenEvent;
}

// Send-only Offers (0068): the accepted Offer whose banner shows — the
// highest fixed bid (compared in USD when the currencies differ; an unknown
// rate ranks last), then the auction's Offer order, then the first.
function pickLeadSentOffer<T extends { b: AuctionBundleOffer; bid_value: number | null; bid_currency: string | null; usd_bid: number | null }>(
  accepted: readonly T[],
): T | null {
  const first = accepted[0];
  if (first === undefined) return null;
  const cur = (c: T): string => (c.bid_currency ?? "").trim().toUpperCase() || "USD";
  const sameCurrency = accepted.every((c) => cur(c) === cur(first));
  const score = (c: T): number => (sameCurrency ? c.bid_value : c.usd_bid) ?? Number.NEGATIVE_INFINITY;
  const order = (c: T): number => c.b.static_order ?? c.b.offer.static_order ?? Number.POSITIVE_INFINITY;
  let best = first;
  for (const c of accepted.slice(1)) {
    if (score(c) > score(best) || (score(c) === score(best) && order(c) < order(best))) best = c;
  }
  return best;
}

// #11: the settings one run uses — the core engine's, plus the ones the
// engine reads itself. From the auction row until the visitor is placed in a
// share, then from that share (shareSettings).
type RunSettings = AuctionCoreSettings &
  Pick<
    AuctionShareSettings,
    "timeout_ms" | "floor_counts" | "mixed_payout_warn" | "show_at_most" | "per_offer_at_most" | "backfill_trigger" | "backfill_source_offer_id"
  > & { remove_clicked_offers: number };

function auctionSettings(auction: LeadgenAuctionRow): RunSettings {
  return {
    winner_logic: auction.winner_logic,
    floor_type: auction.floor_type,
    floor_value: auction.floor_value,
    multi_offer: auction.multi_offer,
    surface_static_bid_offers: auction.surface_static_bid_offers !== 0,
    banner_slots_count: auction.banner_slots_count,
    max_carriers_per_offer: auction.max_carriers_per_offer,
    max_total_carriers: auction.max_total_carriers,
    backfill: auction.backfill,
    removal_scope: auction.removal_scope,
    timeout_ms: auction.timeout_ms,
    floor_counts: "all",
    mixed_payout_warn: auction.mixed_payout_warn === 0 ? 0 : 1,
    show_at_most: Math.min(auction.banner_slots_count, auction.max_total_carriers),
    per_offer_at_most: auction.max_carriers_per_offer,
    backfill_trigger: auction.backfill_trigger,
    backfill_source_offer_id: auction.backfill_source_offer_id,
    remove_clicked_offers: auction.remove_clicked_offers,
  };
}

// #11: the visitor's share decides who wins and how many cards show. A
// counter of 0 means "No limit": the largest safe number, never Infinity
// (applyBackfill turns a non-finite number into 0). "Show at most" is both
// the card slots and the total, so their old min logic gives the same count.
// "Remove offers once clicked" and its scope stay frozen on the auction (K5).
function shareSettings(auction: LeadgenAuctionRow, share: AuctionShare): RunSettings {
  const s = share.settings;
  const limit = (n: number): number => (n === 0 ? Number.MAX_SAFE_INTEGER : n);
  const showAtMost = limit(s.show_at_most);
  const perOfferAtMost = limit(s.per_offer_at_most);
  return {
    winner_logic: s.winner_logic,
    floor_type: s.floor_type,
    floor_value: s.floor_value,
    multi_offer: s.multi_offer,
    surface_static_bid_offers: s.surface_static_bid_offers !== 0,
    banner_slots_count: showAtMost,
    max_carriers_per_offer: perOfferAtMost,
    max_total_carriers: showAtMost,
    backfill: s.backfill,
    removal_scope: auction.removal_scope,
    timeout_ms: s.timeout_ms,
    floor_counts: s.floor_counts,
    mixed_payout_warn: s.mixed_payout_warn,
    show_at_most: showAtMost,
    per_offer_at_most: perOfferAtMost,
    backfill_trigger: s.backfill_trigger,
    backfill_source_offer_id: s.backfill_source_offer_id,
    remove_clicked_offers: auction.remove_clicked_offers,
  };
}

// #11 A8: the settings the run used, for the serving code (counters already
// mapped, the stored fill values — never the run's working adjustments).
function resultSettings(s: RunSettings): AuctionShareSettings {
  return {
    timeout_ms: s.timeout_ms,
    winner_logic: s.winner_logic,
    floor_type: s.floor_type,
    floor_value: s.floor_value,
    floor_counts: s.floor_counts,
    mixed_payout_warn: s.mixed_payout_warn,
    multi_offer: s.multi_offer,
    surface_static_bid_offers: s.surface_static_bid_offers ? 1 : 0,
    show_at_most: s.show_at_most,
    per_offer_at_most: s.per_offer_at_most,
    backfill: s.backfill,
    backfill_trigger: s.backfill_trigger,
    backfill_source_offer_id: s.backfill_source_offer_id,
  };
}

// Section content_json -> the component list normalizeAnswers reads. Dedicated
// try/catch (D1 JSON-parse safety) -> an empty content on a corrupt blob.
function sectionContent(contentJson: string): LeadgenSectionContent {
  const parsed = parseJson(contentJson);
  if (parsed === null || typeof parsed !== "object") return { components: [] };
  const components = (parsed as { components?: unknown }).components;
  return { components: Array.isArray(components) ? components : [] } as LeadgenSectionContent;
}

// Which offer calls a provider (04 S10.2): calls_provider_api=1 (both
// request_dynamic_bid and request_static_bid). A static_no_request Offer
// (calls_provider_api=0) contributes a synthesized static carrier instead.
function callsProvider(offer: LeadgenOfferRow): boolean {
  return offer.calls_provider_api === 1;
}

// staticBidProviderOffer / staticCarrier / parseOfferProviderResponse live in
// offer-parse.ts: the admin Test tool shares the parser choice, and importing
// it from this module would tie the admin handlers into the engine's graph.

// OWNER 2026-09-27 — a "Static — no provider request" Offer's card carries the
// creative authored on its Static tab (0060; leadgen/static-creative.ts):
// brand, logo, headline, subheadline, disclaimer. carrier_key is NOT derived
// from the brand — it stays the Provider/Offer-name slug it always was, so
// remove-clicked, dedupe and analytics keys do not move when marketing edits
// the copy. A Media-library logo resolves against the funnel's own origin.
function staticNoRequestCarrier(
  offer: LeadgenOfferRow,
  staticBidOverride: number | null,
  origin: string | null,
): LeadgenParsedCarrier {
  return { ...staticCarrier(offer, staticBidOverride), ...staticCreativeDisplay(offer, origin) };
}

// The per-carrier working record threaded through the pipeline: the parsed
// canonical carrier + its Offer + the raw provider response context (for
// {response:*} click-url resolution) + the USD bid.
interface WorkingCarrier {
  parsed: LeadgenParsedCarrier;
  offer: AuctionBundleOffer;
  usd_bid: number;
  response_context: unknown;
}

// ---------------------------------------------------------------------------
// 04 §4.6 / §4.7 runtime-context plumbing
// ---------------------------------------------------------------------------

// The macro keys the REDACTED result-log snapshot may carry (04 §4.6):
// session/traffic/offer-scoped ONLY. Request-scoped values (ip/ua/url/referer/
// language/device family/geo/page) are NEVER persisted — the click resolver
// re-derives them fresh from ITS request.
const SNAPSHOT_MACRO_KEYS = [
  "session_id",
  "lander_v",
  "utm_source",
  "utm_medium",
  "utm_content",
  "traffic_source",
  "placement",
  "sub1",
  "sub2",
  "sub3",
  "sub4",
  "sub5",
  "cpc",
  "fbc",
  "fbclid",
  "offer_id",
  "offer_name",
] as const;

// Project a macro map onto the redacted snapshot whitelist (empty values are
// dropped — the click-time merge treats an absent key as "no persisted value,
// fresh may fill").
export function redactedMacroSnapshot(macros: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of SNAPSHOT_MACRO_KEYS) {
    const value = macros[key];
    if (typeof value === "string" && value !== "") out[key] = value;
  }
  return out;
}

// The runtime-context builder consumes only `.url` / `.headers` / `.cf` off
// its request source (rawRequestOf → headers.get / url / readCfSignals).
// This synthesizes a source carrying the VERIFIED landing URL as its url
// while keeping the LIVE request's headers + cf — the 04 §4.2 split:
// request-scoped slices from the live request, traffic (+ url/page macros)
// from the persisted attempt context, never from the auction POST's URL.
function requestSourceWithUrl(
  source: LeadgenRuntimeRequestSource,
  url: string,
): LeadgenRuntimeRequestSource {
  const raw = "req" in source ? source.req.raw : source;
  return {
    url,
    headers: raw.headers,
    cf: (raw as unknown as { cf?: unknown }).cf,
  } as unknown as Request;
}

// A deliberately-empty request source for callers that supply none (admin
// dry-run without a threaded request / legacy harnesses): the context then
// carries empty request/cf slices but REAL session/offer/computed values —
// the builder always runs, so fetch.ts's `no_runtime_context` programming-
// error branch can never trigger from the engine path.
function syntheticRequestSource(): LeadgenRuntimeRequestSource {
  return new Request("http://leadgen.invalid/");
}

// Run the S19 pipeline. Steps 1-15 in order. dryRun => compute everything, write
// nothing (the caller does not persist; no cap is incremented). Never throws.
// One carrier per carrier_key within ONE provider answer, first entry kept.
function firstPerCarrierKey(carriers: readonly LeadgenParsedCarrier[]): LeadgenParsedCarrier[] {
  const seen = new Set<string>();
  const out: LeadgenParsedCarrier[] = [];
  for (const carrier of carriers) {
    if (seen.has(carrier.carrier_key)) continue;
    seen.add(carrier.carrier_key);
    out.push(carrier);
  }
  return out;
}

export async function runAuction(
  env: Env,
  input: RunAuctionInput,
  opts: { dryRun: boolean },
): Promise<RunAuctionResult> {
  const mintId = input.mintId ?? ulid;
  const nowMs = input.now ?? Date.now();
  const auction = input.bundle.auction;
  // #11 A1: the auction's settings until the visitor is placed in a share.
  let settings: RunSettings = auctionSettings(auction);

  // Step 2: mint the 1:1 instance + result ids up front (needed by the trace).
  const auctionInstanceId = mintId();
  const auctionResultId = mintId();
  const auctionConfigId = auction.public_id;

  const baseTrace = {
    auction_instance_id: auctionInstanceId,
    auction_result_id: auctionResultId,
    auction_config_id: auctionConfigId,
    session_id: input.session_id,
    funnel_attempt_id: input.binding.funnel_attempt_id,
    funnel_id: input.resolved.funnel.public_id,
    funnel_variant_id: input.resolved.variant.public_id,
  };

  // 10 §10.2: the server-owned auction-path event list (clients never own
  // auction truth). Built during the run; the LIVE route emits, dry-run
  // discards. Empty on tamper (a tampered request produces NO records).
  const events: LeadgenEvent[] = [];

  const empty = (
    status: RunAuctionStatus,
    httpStatus: number,
    tampered: "tampered" | null,
    unfilledReason: string | null,
    redirect: RunAuctionResult["redirect"],
  ): RunAuctionResult => {
    const trace = buildExplainTrace({ ...baseTrace, unfilled_reason: unfilledReason });
    return {
      status,
      http_status: httpStatus,
      traffic_quality_flag: tampered,
      auction_instance_id: auctionInstanceId,
      auction_result_id: auctionResultId,
      auction_config_id: auctionConfigId,
      auction_request_id: "",
      banners_css: "",
      banners_html: "",
      banners: [],
      banner_render_ids: [],
      carrier_impressions: [],
      impression_rows: [],
      macro_context_snapshot: {},
      events: status === "tampered" ? [] : [...events],
      explain: trace,
      // A tampered request writes NOTHING (RED LINE 2); a disqualify/redirect
      // still records the result log so analytics see the terminal state.
      result_log_row: status === "tampered" ? null : toResultLogRow(trace),
      provider_log_rows: [],
      redirect,
      carriers_filtered: [],
      settings: resultSettings(settings),
      click_hide: false,
    };
  };

  // Step 1: anti-tamper (RED LINE 2). Skipped in dry-run (admin simulate has no
  // real client binding). A mismatch => 422, tampered flag, NO calls, NO writes.
  // A pass yields the VERIFIED attempt-context landing URL (04 §4.2).
  let landingUrl = "";
  if (!opts.dryRun) {
    const verdict = await validateAntiTamper(env, input.resolved, auction, input.binding);
    if (!verdict.ok) {
      return empty("tampered", 422, "tampered", null, null);
    }
    landingUrl = verdict.landing_url;
  }

  // 04 §4.7 site 1: build the canonical runtime context via THE ONE builder.
  // Request-scoped slices come from the live request; the traffic slice (and
  // the url/page macros) from the VERIFIED landing URL persisted at
  // /lg/attempt time — never from the auction POST's URL. Public routes never
  // pass overrides (B5 is the Test tool's alone).
  const liveSource = input.runtime?.source ?? syntheticRequestSource();
  const contextSource = landingUrl !== "" ? requestSourceWithUrl(liveSource, landingUrl) : liveSource;
  const contextOptsBase = {
    session_id: input.session_id ?? "",
    page_view_id: input.runtime?.page_view_id ?? "",
    funnel_attempt_id: input.binding.funnel_attempt_id,
    quote: input.resolved.quote,
    funnel: input.resolved.funnel,
    variant: input.resolved.variant,
    auction_config_id: auctionConfigId,
    now: nowMs,
  };
  // The auction-level (offer-less) context: snapshot + envelope dims.
  const baseContext = buildLeadgenRuntimeContext(contextSource, contextOptsBase);
  // Per-Offer contexts (offer identity + PARTICIPATING placement — 04 §4.5;
  // the provider-facing placement_external_id is the macro/payload value).
  // Keyed by (offer, placement_external_id): one Offer may participate once
  // per placement row (PK (auction_id, offer_placement_id), mig 0036), and
  // EACH participating row's payload must carry ITS OWN placement in the
  // `placement` macro and the source:"placement" field — never a sibling
  // row's (04 §4.5/§4.9 multi-placement).
  const contextByOfferPlacement = new Map<string, LeadGenRuntimeContext>();
  const contextFor = (b: AuctionBundleOffer): LeadGenRuntimeContext => {
    const key = `${b.offer.public_id}\0${b.placement_external_id ?? ""}`;
    const existing = contextByOfferPlacement.get(key);
    if (existing !== undefined) return existing;
    const ctx = buildLeadgenRuntimeContext(contextSource, {
      ...contextOptsBase,
      offer: {
        offer_id: b.offer.public_id,
        offer_name: b.offer.offer_name,
        placement_id: b.placement_external_id ?? undefined,
      },
    });
    contextByOfferPlacement.set(key, ctx);
    return ctx;
  };

  // §5.4 base stamp + the 08 §22.2 envelope dims every auction-path event
  // carries. Traffic/geo/device dims come from the canonical context macros.
  const auctionConfigVersion = String(auction.carrier_normalization_version);
  const baseStamp: LeadgenAuctionEventStamp = {
    auction_config_id: auctionConfigId,
    auction_config_version: auctionConfigVersion,
    auction_instance_id: auctionInstanceId,
    auction_result_id: auctionResultId,
  };
  const m = baseContext.macros;
  // OWNER 2026-10-08: Meta's _fbp browser id from the live request's cookie
  // (shape-checked) — stamped on the auction-path events and persisted in the
  // macro snapshot so the click (and the server-side Meta event) can carry it.
  const fbp = (() => {
    const src = input.runtime?.source;
    if (src === undefined) return "";
    try {
      return readFbpCookie(("req" in src ? src.req.raw : src).headers.get("cookie"));
    } catch {
      return "";
    }
  })();
  const quoteName = typeof input.resolved.quote.quote_name === "string" ? input.resolved.quote.quote_name : "";
  const funnelName = typeof input.resolved.funnel.funnel_name === "string" ? input.resolved.funnel.funnel_name : "";
  // buildEvent: an auction-path event with the full auction context, NOT added
  // to `events` (the send-only lead_sent event is emitted by the live route
  // only once its booking claim is new). pushEvent = buildEvent + record.
  const buildEvent = (
    eventType: string,
    fill?: (e: LeadgenEvent) => void,
  ): LeadgenEvent => {
    const e = blankLeadgenEvent(eventType, nowMs);
    e.event_id = mintId();
    e.session_id = input.session_id ?? "";
    e.page_view_id = input.runtime?.page_view_id ?? "";
    e.funnel_attempt_id = input.binding.funnel_attempt_id;
    e.site_id = input.resolved.site_quote.site_id;
    e.quote_id = input.resolved.quote.public_id;
    e.quote_name = quoteName;
    e.funnel_id = input.resolved.funnel.public_id;
    e.funnel_name = funnelName;
    e.funnel_variant_id = input.resolved.variant.public_id;
    e.fbp = fbp;
    e.auction_type = auction.auction_type;
    e.winner_logic = settings.winner_logic;
    e.url = landingUrl;
    e.utm_source = m["utm_source"] ?? "";
    e.utm_medium = m["utm_medium"] ?? "";
    e.utm_content = m["utm_content"] ?? "";
    e.traffic_source = m["traffic_source"] ?? "";
    e.placement = m["placement"] ?? "";
    e.cpc = m["cpc"] ?? "";
    e.fbc = m["fbc"] ?? "";
    e.fbclid = m["fbclid"] ?? "";
    e.sub1 = m["sub1"] ?? "";
    e.sub2 = m["sub2"] ?? "";
    e.sub3 = m["sub3"] ?? "";
    e.sub4 = m["sub4"] ?? "";
    e.sub5 = m["sub5"] ?? "";
    e.device = m["device"] ?? "";
    e.os = m["os"] ?? "";
    e.os_version = m["os_version"] ?? "";
    e.browser = m["browser"] ?? "";
    e.browser_version = m["browser_version"] ?? "";
    e.country = m["country"] ?? "";
    e.state = m["state"] ?? "";
    e.city = m["city"] ?? "";
    stampAuctionIds(e, baseStamp);
    if (fill !== undefined) fill(e);
    return e;
  };
  const pushEvent = (
    eventType: string,
    fill?: (e: LeadgenEvent) => void,
  ): LeadgenEvent => {
    const e = buildEvent(eventType, fill);
    events.push(e);
    return e;
  };
  // Per-Offer event identity + §5.4 per-offer stamps.
  const fillOffer = (e: LeadgenEvent, b: AuctionBundleOffer): void => {
    e.offer_id = b.offer.public_id;
    e.offer_name = b.offer.offer_name;
    e.placement_id = b.placement_external_id ?? "";
    e.offer_type = b.offer.offer_type;
    if (b.offer.provider !== null) e.provider = b.offer.provider;
    if (b.schema_version !== null) e.payload_schema_version = String(b.schema_version);
  };

  // 10 §10.2: auction_start — the auction began (post-anti-tamper).
  const startEvent = pushEvent("auction_start");

  // Step 3: re-normalize answers server-side (RED LINE 3 -- never trust client
  // values). Merge each section's normalized answers into one internal space.
  // The admin dry-run may instead supply the internal answer space directly.
  const normalizedAnswers: Record<string, unknown> = {};
  // OWNER 2026-09-15 (moneylantern.com/lg/business-loans) — normalizeAnswers
  // returns TWO halves, and this loop was keeping only the first. The second is
  // the 2026-08-27 per-answer `value_calc` result: the ISO date a selected
  // choice calculates ("2+ Years" carries {kind:date_ago, amount:2,
  // unit:years}). It was dropped here and never reached buildPayload, so his
  // Fundera POST carried business_inception "2" -- the raw saved value -- and
  // came back {"success":false,"errors":{"company":{"business_inception":"is
  // not a valid date"}}} (leadgen_provider_request_log row 213). The feature
  // was built, validated and authored; only the live auction never used it.
  const answerComputed: Record<string, string> = {};
  // F09 — a MIXED calculated choice: the Offer ids that get its date (every
  // other Offer gets the literal, i.e. its fixed Provider value).
  const answerComputedOffers: Record<string, number[]> = {};
  if (input.normalizedAnswersOverride !== undefined) {
    for (const [field, value] of Object.entries(input.normalizedAnswersOverride)) normalizedAnswers[field] = value;
    for (const [field, value] of Object.entries(input.answerComputedOverride ?? {})) answerComputed[field] = value;
  } else {
    for (const rs of input.resolved.sections) {
      const content = sectionContent(rs.section.content_json);
      const { answers, computed, computed_offers } = normalizeAnswers(content, input.raw_answers);
      for (const [field, value] of Object.entries(answers)) normalizedAnswers[field] = value;
      for (const [field, value] of Object.entries(computed)) {
        answerComputed[field] = value;
        const only = computed_offers[field];
        if (only === undefined) delete answerComputedOffers[field];
        else answerComputedOffers[field] = only;
      }
    }
  }
  // F18 (owner decision Q4) — what Offers receive for Vehicle database
  // answers: the display name by default ("Toyota", "Corolla"; the year as a
  // number), or the stored id per Offer field ("Send as: ID"). The lead keeps
  // the ids (normalizedAnswers is untouched); the names ride each Offer's
  // answer bindings (attachVehicleAnswers below), so the live auction, the
  // dry-run and the Simulator share this one expansion. The Simulator has no
  // lead Sections, so its vehicle questions come from the Sections that map
  // its Offers (as its bindings do). Reads nothing when no vehicle question is
  // in play; never throws (an unreadable list sends the stored answer).
  let vehicleQuestions: VehicleQuestion[] = [];
  try {
    vehicleQuestions =
      input.answerBindingsFromAllSections === true
        ? await vehicleQuestionsOfOffers(env.DB, input.bundle.offers.map((b) => b.offer.id))
        : vehicleQuestionsOfSections(input.resolved.sections.map((rs) => rs.section));
  } catch (err) {
    console.warn("[vehicles] vehicle question read failed", err instanceof Error ? err.message : "unknown");
  }
  const vehicleValues: Record<string, LeadgenVehicleAnswerValue> =
    vehicleQuestions.length === 0 ? {} : await resolveVehicleAnswerValues(env, vehicleQuestions, normalizedAnswers);

  // OWNER 2026-10-08 — the visitor's contact answers as HASHED Meta user_data
  // (server-normalized answers of the sections they passed through; the
  // ZIP-derived facet fills a missing city/state/zip). Never throws.
  const metaUserData = await buildAuctionMetaUserData(
    input.resolved.sections.map((rs) => rs.section),
    normalizedAnswers,
    input.location_facet,
  );

  // The S21.4 evaluation namespace: request dims (device/geo) UNDER the
  // server-normalized answers -- the lead's DECLARED location (answered
  // state/zip/city) drives region + answer rules, while request dims (device,
  // and any geo dim the lead did not answer) fill the gaps. Client-submitted
  // answer VALUES are never trusted raw (they were re-normalized above).
  // v3.1 §9 (S3-6) precedence: request dims (CF geo/device) UNDER the ZIP-derived
  // location facet UNDER the server-normalized DECLARED answers. So a lead's
  // answered state/city/zip wins over the facet, the facet wins over CF geo, and
  // an absent facet ({}) leaves the context byte-identical to pre-facet.
  // OWNER 2026-10-01 (PM: rules on Date, State, Time of day, OS, UTM Source,
  // FB Placement): visitor facts every funnel and auction rule can test, under
  // the request dims. Traffic comes from the VERIFIED landing URL (the
  // auction-level context), OS from the user agent, the clock is US Eastern.
  // An unknown fact is left out, so a rule on it never matches by accident.
  const visitorFacts: Record<string, unknown> = { ...easternRuleClock(nowMs) };
  if (baseContext.macros.os) visitorFacts["os"] = baseContext.macros.os;
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "placement"] as const) {
    const value = baseContext.traffic[key];
    if (typeof value === "string" && value !== "") visitorFacts[key] = value;
  }
  const ruleContext: Record<string, unknown> = {
    ...visitorFacts,
    ...(input.request_context ?? {}),
    ...(input.location_facet ?? {}),
    ...normalizedAnswers,
  };
  // #13: Bot score comes only from the server's Google check (serve-auction.ts), never from an
  // answer: a funnel question keyed bot_score can't set it or fake it.
  delete ruleContext["bot_score"];
  const serverBotScore = input.request_context?.["bot_score"];
  if (typeof serverBotScore === "number") ruleContext["bot_score"] = serverBotScore;
  const geo = {
    country: typeof ruleContext["country"] === "string" ? (ruleContext["country"] as string) : null,
    state: typeof ruleContext["state"] === "string" ? (ruleContext["state"] as string) : null,
    city: typeof ruleContext["city"] === "string" ? (ruleContext["city"] as string) : null,
    zip: typeof ruleContext["zip"] === "string" ? (ruleContext["zip"] as string) : null,
  };

  // Step 4: funnel rules (reuse the shared S21.4 condition evaluator + funnel.ts
  // redirect semantics). Only the AUCTION-GATING kinds are terminal here:
  // disqualification (-> no auction) and redirect_direct_offer (-> redirect, no
  // auction). skip_section/show_section are per-section navigation owned by the
  // P11 client engine and never gate the terminal auction. auction_entry: when
  // any exists, at least one must match for the auction to run.
  // 0061 "Present only this offer": set when a quote routing rule narrowed
  // this attempt to one offer (see RunAuctionInput.present_only_offer_id).
  const presentOnly = input.present_only_offer_id ?? null;
  const funnelRules = [...input.bundle.funnel_rules].sort((a, b) => a.priority - b.priority);
  // OWNER 2026-10-01: Eligibility rules gate who gets results — when the
  // funnel has any, a visitor matching none of them is not eligible (they get
  // the no-match page, no offers). Checked FIRST (PM follow-up 2026-10-02): a
  // redirect is a result too, so an ineligible visitor is never redirected.
  const eligibilityRules = funnelRules.filter((r) => r.rule_type === "eligibility");
  if (eligibilityRules.length > 0 && !eligibilityRules.some((r) => conditionsMatch(r.conditions, ruleContext, r.match_mode === "any" ? "any" : "all"))) {
    return empty("disqualified", 200, null, "not_eligible", null);
  }
  // F11 — "Redirect to offer" → "After the offer is shown". Redirect rules are
  // checked in priority order. When the first matching one is an "After" rule
  // the auction is NOT stopped: every matching "After" rule (that one and the
  // ones below it) is remembered here, in priority order, each with whether
  // this visitor falls inside its own sticky "Redirect %" draw. "Straight
  // away" rules below the first matching "After" rule no longer fire for this
  // visitor (they only act before the auction, which must now run). The
  // auction runs exactly as it would without the rules — the gates below
  // (disqualification, auction entry) still apply, so a rule never adds a
  // card. Which rule (if any) acts is decided once the cards are built: the
  // first one whose Offer has a card (X16 — see "F11 — the open instruction").
  const afterRules: Array<{ rule: AuctionFunnelRule; in_draw: boolean }> = [];
  for (const fr of funnelRules) {
    if (fr.rule_type === "disqualification" && conditionsMatch(fr.conditions, ruleContext, fr.match_mode === "any" ? "any" : "all")) {
      return empty("disqualified", 200, null, "disqualified", null);
    }
    if (fr.rule_type === "redirect_direct_offer" && afterRules.length > 0 && typeof fr.redirect_show_seconds !== "number") continue;
    // A present-only attempt is shown that one offer, so a funnel redirect to
    // anything else (another offer, a raw URL) does not apply to it — it would
    // send the partner's QA visitor to a different offer. A redirect to the
    // SAME offer still applies. Disqualification / auction_entry gates stay:
    // they can only show nothing, never a different offer.
    if (fr.rule_type === "redirect_direct_offer" && presentOnly !== null && fr.target_offer_id !== presentOnly) continue;
    // F11: an "After the offer is shown" rule needs no URL of its own (it
    // opens the Offer's card, whatever the Offer's type) — only an Offer,
    // which the save already requires.
    if (fr.rule_type === "redirect_direct_offer" && typeof fr.redirect_show_seconds === "number") {
      if (fr.target_offer_id === null) continue;
      if (conditionsMatch(fr.conditions, ruleContext, fr.match_mode === "any" ? "any" : "all")) {
        afterRules.push({ rule: fr, in_draw: shouldRedirectForSession(fr.redirect_pct, fr.public_id, input.session_id ?? "") });
      }
      continue;
    }
    // A redirect with nowhere to go is no redirect: its Offer has no URL of its
    // own (a provider Offer — /lg/lc could only answer 204), or its raw URL is
    // not allowlisted / not http(s). The rule is passed over like a non-match,
    // so the visitor gets the normal auction instead of an empty results page.
    if (fr.rule_type === "redirect_direct_offer" && !redirectCanLand(fr)) continue;
    if (fr.rule_type === "redirect_direct_offer" && conditionsMatch(fr.conditions, ruleContext, fr.match_mode === "any" ? "any" : "all")) {
      // §15.5 redirect_pct session-sticky gate (0044): a match alone is not
      // enough — this session must also fall inside the rule's percentage
      // bucket. `?? 0` (NULL/absent -> never) preserves every pre-0044 rule's
      // ALWAYS-on-match behavior until an operator sets a value. A session
      // outside the bucket is treated exactly as a non-match: keep scanning
      // (a lower-priority redirect or the auction_entry gate below still runs).
      if (!shouldRedirectForSession(fr.redirect_pct, fr.public_id, input.session_id ?? "")) continue;
      // 10 §10.2 redirect producers (server, where the rule triggers):
      // redirect_rule_triggered = a redirect funnel rule fired;
      // direct_offer_redirect = the redirect targets a direct Offer.
      const redirectUrl = fr.redirect_url_allowlisted === 1 ? fr.redirect_url : null;
      // The Offer is where the visitor goes only when it has its own URL; a
      // rule that falls through to its URL (redirectCanLand) is not an Offer
      // redirect, in the events or in the response.
      const offerTarget = fr.target_offer_id !== null && fr.target_has_own_click_url === true ? fr.target_offer_id : null;
      pushEvent("redirect_rule_triggered");
      if (offerTarget !== null) {
        pushEvent("direct_offer_redirect", (e) => {
          const target = input.bundle.offers.find((b) => b.offer.id === offerTarget);
          if (target !== undefined) fillOffer(e, target);
        });
      }
      return empty("redirect", 200, null, "redirect", {
        target_offer_id: offerTarget,
        redirect_url: redirectUrl,
      });
    }
  }
  const entryRules = funnelRules.filter((r) => r.rule_type === "auction_entry");
  if (entryRules.length > 0 && !entryRules.some((r) => conditionsMatch(r.conditions, ruleContext, r.match_mode === "any" ? "any" : "all"))) {
    return empty("disqualified", 200, null, "no_auction_entry", null);
  }

  // Step 5: offer participation -- region rules + caps (READ only) + offer-level
  // answer rules -> candidate Offers (+ chosen placement).
  const offersConsidered: LeadgenAuctionConsideredOffer[] = [];
  const offersExcluded: LeadgenAuctionExcludedOffer[] = [];
  const regionCapSurvivors: AuctionBundleOffer[] = [];
  const presentOnlyUnavailable = presentOnly !== null && !input.bundle.offers.some((b) => b.offer.id === presentOnly);
  for (const b of input.bundle.offers) {
    offersConsidered.push({ offer_id: b.offer.public_id, placement_id: b.placement_public_id ?? "" });
    // 0061: a "Present only this offer" routing rule narrowed this attempt.
    if (presentOnly !== null && b.offer.id !== presentOnly) {
      offersExcluded.push({ offer_id: b.offer.public_id, reason: "present_only_rule" });
      continue;
    }
    // Region rules (Offer-scoped geo block).
    const region = evaluateRegionRules(b.region_rules, geo);
    if (!region.participate) {
      offersExcluded.push({ offer_id: b.offer.public_id, reason: region.blocked_by.reason });
      continue;
    }
    // Caps -- READ the counter, never increment at auction time (S10.6 bumps on
    // click, P11). A capped-out Offer does not participate (05 §5.1: the
    // runtime-only exclusion, surfaced in explainability as `cap_reached`).
    if (b.offer.cap_enabled === 1) {
      const status = await readCapStatus(env.DB, b.offer, new Date(nowMs));
      if (capExceeded(status, b.offer)) {
        offersExcluded.push({ offer_id: b.offer.public_id, reason: "cap_reached" });
        pushEvent("auction_carrier_filtered", (e) => {
          fillOffer(e, b);
          e.carrier_filtered_reason = "cap_reached";
        });
        continue;
      }
    }
    regionCapSurvivors.push(b);
  }

  // 0062: the visitor's place in the traffic — the bound session (anti-tamper
  // v2 signs it), else the attempt id. A rule limited to a share of traffic
  // that this visitor is outside of is dropped before evaluation.
  const visitorKey =
    input.traffic_visitor_key ??
    (typeof input.session_id === "string" && input.session_id !== "" ? input.session_id : input.binding.funnel_attempt_id ?? "");

  // F27 Buckets: an Auction with Buckets places the visitor in the first
  // Bucket their answers match, then in one of its shares by taking turns,
  // and runs ONLY that share's rules from here on. No Bucket matched → the
  // Auction with no rules. An Auction without Buckets keeps its own rules,
  // exactly as before.
  const bucketing = placeInBucket(input, ruleContext, visitorKey);
  const activeRules = bucketing.rules;
  // #11 A1/A2: from here on the visitor's share decides who wins and how many
  // cards show. auction_start keeps its place; it carries the share's winner.
  if (bucketing.share !== null) {
    settings = shareSettings(auction, bucketing.share);
    startEvent.winner_logic = settings.winner_logic;
  }
  // #11 A9 / K4: "Open the partner in a new tab and hide that card" — never
  // in a visit where an "After the offer is shown" rule matched (whatever its
  // outcome), because that screen opens the card by script.
  const clickHide = auction.click_behavior === "new_tab_hide" && afterRules.length === 0;
  const renderOpts = clickHide ? { mintId, click_hide: true as const } : { mintId };
  // #11 A8: the run's working copy of the fill settings (prepareBackfill's two
  // adjustments, only on a dynamic-cards page). A10 / K11: "When nothing else
  // is left" cards are built now, on any page, but only with the click flag:
  // they are the fill cards after the shown ones (source "backfill"), which
  // the serving code sends hidden and the page reveals after the last click.
  let fillMode = settings.backfill;
  let fillTrigger = settings.backfill_trigger;
  if (fillTrigger === "on_nothing_left" && !clickHide) fillMode = "disabled";
  if (input.dynamic_cards === true && fillMode !== "disabled") {
    const source = settings.backfill_source_offer_id;
    if (source !== null && source !== undefined && input.bundle.offers.some((b) => b.offer.id !== source)) {
      fillMode = "disabled";
    } else {
      fillTrigger = "on_slot_exhaustion";
    }
  }
  if (fillTrigger === "on_nothing_left") fillTrigger = "on_slot_exhaustion";

  const offerRulesForVisitor = activeRules.offer_rules.filter((r) =>
    ruleAppliesToVisitor(r.traffic_share_pct, String(r.rule_id ?? ""), visitorKey),
  );
  const carrierRulesForVisitor = activeRules.carrier_rules.filter((r) =>
    ruleAppliesToVisitor(r.traffic_share_pct, String(r.rule_id ?? ""), visitorKey),
  );

  // Offer-level answer rules (S21 include/exclude -- issue 4).
  const participation = evaluateOfferRules(offerRulesForVisitor, {
    context: ruleContext,
    candidate_offer_ids: regionCapSurvivors.map((b) => b.offer.public_id),
  });
  for (const ex of participation.excluded) offersExcluded.push(ex);
  const participatingSet = new Set(participation.participating);
  const ruleSurvivors = regionCapSurvivors.filter((b) => participatingSet.has(b.offer.public_id));

  // Step 5.5 — the R4 dynamic-Offer eligibility gate (05 §5.1), BEFORE any
  // payload build: a dynamic Offer with an invalid/missing schema, an
  // untested/failed Test status, a missing endpoint for this environment,
  // unresolvable headers, or a missing/invalid response parser is EXCLUDED
  // with the typed eligibility reason(s), emits auction_carrier_filtered, and
  // is recorded in explainability. The provider is NEVER called for it (the
  // former EMPTY_SCHEMA degradation is deleted — an empty payload is never
  // POSTed). Static Offers pass through (the §18.2 static path).
  // Send-only Offers (0068, D2): team / preview traffic and the admin
  // Simulator never post a send-only Offer. Decided AFTER the eligibility
  // gate, so a not-ready Offer still names its real fault.
  const sendOnlySkipReason: string | null =
    input.send_only_simulator === true
      ? "send_only_not_sent_simulator"
      : input.traffic_quality !== undefined && (input.traffic_quality.is_internal || input.traffic_quality.is_preview)
        ? "team_or_preview_traffic"
        : input.traffic_quality !== undefined && input.traffic_quality.is_bot === true
          ? "bot_traffic"
          : null;
  const candidates: AuctionBundleOffer[] = [];
  for (const b of ruleSurvivors) {
    if (!callsProvider(b.offer)) {
      candidates.push(b);
      continue;
    }
    // A send-only Offer passes its own row (bid_source + send_only_json): it
    // never becomes a card, so the gate skips the response-parser checks.
    const verdict = dynamicAuctionEligibility(
      b.offer,
      b.schema_state === "none" ? null : { ok: b.schema_state === "valid", errors: [] },
      b.last_test_status,
      {
        endpoint:
          input.environment === "staging" ? b.offer.endpoint_staging : b.offer.endpoint_production,
        headers: b.headers.map((h) => ({
          header_name: h.header_name,
          value_kind: h.value_kind,
          value_text: h.value_text,
        })),
        carrier_parse: b.carrier_parse_json,
      },
      b.last_test_source,
    );
    if (!verdict.eligible) {
      const reason = verdict.reasons.join(",");
      offersExcluded.push({ offer_id: b.offer.public_id, reason });
      pushEvent("auction_carrier_filtered", (e) => {
        fillOffer(e, b);
        e.carrier_filtered_reason = reason;
      });
      continue;
    }
    if (sendOnlySkipReason !== null && sendOnlyConfigFor(b.offer) !== null) {
      offersExcluded.push({ offer_id: b.offer.public_id, reason: sendOnlySkipReason });
      continue;
    }
    candidates.push(b);
  }

  // 0062 offer waterfall: the waterfall owning this visitor's share of the
  // traffic (the auction's waterfalls split it like an A/B test). A "Present
  // only this offer" attempt is shown that one offer, never a waterfall.
  const waterfalls = activeRules.waterfalls;
  let waterfall: { rule: WaterfallRuleInput; bucket: number | null; forced: boolean } | null = null;
  if (presentOnly === null && waterfalls.length > 0) {
    const choice = input.waterfall_choice ?? "auto";
    if (choice === "auto" && bucketing.in_share) {
      // F27: inside a share a waterfall covers the whole share — the first
      // one (by priority) whose IF conditions match; none matching → the
      // first, so the trace shows its conditions did not match.
      const ordered = [...waterfalls].sort(
        (a, b) => (a.priority ?? 100) - (b.priority ?? 100) || (a.rule_id < b.rule_id ? -1 : a.rule_id > b.rule_id ? 1 : 0),
      );
      const hit = ordered.find((w) => conditionsMatch(w.conditions, ruleContext)) ?? ordered[0];
      if (hit !== undefined) waterfall = { rule: hit, bucket: null, forced: false };
    } else if (choice === "auto") {
      const pick = pickWaterfall(waterfalls, auction.public_id, visitorKey);
      if (pick !== null) waterfall = { rule: pick.rule, bucket: pick.bucket, forced: false };
    } else if (choice !== "none") {
      const forced = waterfalls.find((w) => w.rule_id === choice);
      if (forced !== undefined) waterfall = { rule: forced, bucket: null, forced: true };
    }
  }
  const waterfallHasOffers = waterfall !== null && waterfall.rule.tiers.some((t) => t.offer_ids.length > 0);
  const waterfallConditionsMet = waterfall !== null && conditionsMatch(waterfall.rule.conditions, ruleContext);
  const waterfallMatched = waterfallHasOffers && waterfallConditionsMet;

  // Steps 6-14 run over a SLICE of the candidates. A normal auction runs ONE
  // slice over every candidate (exactly as before). OWNER 2026-10-01 offer
  // waterfall: one slice per tier, in order — a lower tier's provider is called
  // only if the tier above showed nothing — and the first tier that renders is
  // what the visitor sees (owner rulings 2026-10-01).
  // The origin the page is served from, used to make a static Offer's
  // Media-library logo absolute: the tenant domain on the live /lg/auction
  // request; the admin host on the Auction simulator (auctions-handlers passes
  // its request). With no request at all the logo is simply not emitted.
  // (Also the send-only "lead sent" banner's logo.)
  const pageOrigin = (() => {
    const src = input.runtime?.source;
    if (src === undefined) return null;
    try {
      return requestOrigin(("req" in src ? src.req.raw : src).url);
    } catch {
      return null;
    }
  })();

  const runSlice = async (sliceCandidates: AuctionBundleOffer[], sliceSettings: typeof settings) => {
    // Steps 6-7: build payloads + fire provider requests in parallel (dynamic
    // Offers only; every one is R4-eligible ⇒ payload_schema is non-null).
    // Each request carries ITS Offer's canonical runtime context (04 §4.7.1):
    // macros + computed + the offer/placement slice from THE builder.
    const dynamicCandidates = sliceCandidates.filter((b) => callsProvider(b.offer));
    // The question→field bindings for THIS lead: the Section tab's mapping rows
    // for the Sections the lead actually passed through, in funnel order (owner
    // ruling 2026-08-12 — the payload node no longer carries its own pivot, so
    // without these an answer field resolves absent). ONE query for the whole
    // candidate set; skipped entirely when no dynamic Offer will POST.
    const answerBindings =
      dynamicCandidates.length === 0
        ? new Map<number, LeadgenOfferAnswerBindings>()
        : await readAnswerBindings(
            env.DB,
            dynamicCandidates.map((b) => b.offer.id),
            input.answerBindingsFromAllSections === true ? undefined : input.resolved.sections.map((rs) => rs.section.id),
          );
    const requests: ParallelProviderRequest[] = dynamicCandidates.flatMap((b) => {
      // R4 invariant: an eligible dynamic Offer HAS a valid schema. The guard is
      // defensive only — it can never fabricate an empty schema to POST.
      if (b.payload_schema === null) return [];
      const ctx = contextFor(b);
      return [
        {
          offer: b.offer,
          headers: b.headers,
          payloadSchema: b.payload_schema,
          ctx: {
            answers: normalizedAnswers,
            answer_bindings: attachVehicleAnswers(answerBindings.get(b.offer.id) ?? {}, vehicleValues),
            answer_computed:
              input.answerComputedByOffer?.get(b.offer.id) ??
              computedForOffer(answerComputed, answerComputedOffers, b.offer.id),
            macros: ctx.macros,
            computed: ctx.computed,
            offer: ctx.offer,
            timeout_ms: settings.timeout_ms,
            carrier_parse_version: b.carrier_parse_version,
            placement_public_id: b.placement_public_id,
            mintId,
          },
        },
      ];
    });

    let fetchBatch: { auction_request_id: string; results: FetchProviderResult[] };
    if (input.providerResultsOverride !== undefined) {
      fetchBatch = input.providerResultsOverride;
    } else if (requests.length > 0) {
      fetchBatch = await fetchProvidersParallel(env, requests, input.environment, { mintId });
    } else {
      fetchBatch = { auction_request_id: mintId(), results: [] };
    }
    const auctionRequestId = fetchBatch.auction_request_id;

    // Provider log rows (redacted + SEPARATE debug record, RED LINE 1) + S19.2
    // requested/responded views + the 10 §10.2 per-offer events
    // (auction_offer_request/response/timeout/error, §5.4-stamped). One row per
    // dynamic request.
    const providersRequested: ExplainProviderRequested[] = [];
    const providersResponded: ExplainProviderResponded[] = [];
    const providerLogRows: ProviderLogRowToPersist[] = [];
    // OWNER 2026-08-27 — the parse errors, kept so the provider log can carry the
    // reason a carrier was dropped (see the parse site below).
    const parseErrorsByRow = new Map<string, LeadgenParseError[]>();
    const parseErrorsByOffer = new Map<string, LeadgenParseError[]>();
    // Result/bundle lookups are keyed by the bundle ROW identity
    // (offer_public_id, placement_public_id): an Offer participating with TWO
    // placements fires two requests whose offer_public_id collides (04 §4.5
    // multi-placement — an offer-keyed map is last-write-wins and would hand a
    // sibling row's response/placement to the wrong row). fetch.ts threads
    // ctx.placement_public_id into redacted_log, so each result names its own
    // row. The offer-keyed maps stay as FALLBACKS for legacy
    // providerResultsOverride shapes that omit placement_public_id (a
    // single-row Offer behaves identically on either key).
    const rowKey = (offerPublicId: string, placementPublicId: string | null): string =>
      `${offerPublicId} ${placementPublicId ?? ""}`;
    const resultByRow = new Map<string, FetchProviderResult>();
    const resultByOffer = new Map<string, FetchProviderResult>();
    // OWNER 2026-10-08 ("recived bids per offer"): each Offer's
    // auction_offer_response event, to stamp its best USD bid + bid count.
    const responseEventsByRow = new Map<string, LeadgenEvent[]>();
    // Send-only Offers (0068): the Provider's verdict on each lead a
    // send-only Offer posted (evaluateSendOnlyAcceptance — the one rule the
    // Test tool and the Simulator share), keyed by provider request.
    const sendOnlyOutcomes: Array<{ b: AuctionBundleOffer; provider_request_id: string; auction_request_id: string; outcome: SendOnlyOutcome }> = [];
    const sendOnlyByRequest = new Map<string, SendOnlyOutcome>();
    const bundleByRowKey = new Map<string, AuctionBundleOffer>();
    const bundleByPublicId = new Map<string, AuctionBundleOffer>();
    for (const b of input.bundle.offers) {
      bundleByRowKey.set(rowKey(b.offer.public_id, b.placement_public_id), b);
      bundleByPublicId.set(b.offer.public_id, b);
    }
    for (const result of fetchBatch.results) {
      resultByRow.set(rowKey(result.offer_public_id, result.redacted_log.placement_public_id), result);
      resultByOffer.set(result.offer_public_id, result);
      providersRequested.push({
        offer_id: result.offer_public_id,
        provider_request_id: result.provider_request_id,
        environment: result.environment,
      });
      providersResponded.push({
        offer_id: result.offer_public_id,
        provider_request_id: result.provider_request_id,
        status: result.status,
        latency_ms: result.latency_ms,
        provider_error_reason: result.error_reason,
      });
      const bundleOffer =
        bundleByRowKey.get(rowKey(result.offer_public_id, result.redacted_log.placement_public_id)) ??
        bundleByPublicId.get(result.offer_public_id);
      const sendOnlyRule = bundleOffer !== undefined ? sendOnlyConfigFor(bundleOffer.offer) : null;
      const sendOnlyOutcome =
        sendOnlyRule === null
          ? null
          : evaluateSendOnlyAcceptance(sendOnlyRule.accept, { status: result.status, timed_out: result.timed_out, parsed: result.parsed });
      if (sendOnlyOutcome !== null && bundleOffer !== undefined) {
        sendOnlyOutcomes.push({ b: bundleOffer, provider_request_id: result.provider_request_id, auction_request_id: auctionRequestId, outcome: sendOnlyOutcome });
        sendOnlyByRequest.set(result.provider_request_id, sendOnlyOutcome);
      }
      const perOffer = (e: LeadgenEvent): void => {
        if (bundleOffer !== undefined) fillOffer(e, bundleOffer);
        stampAuctionIds(e, {
          auction_request_id: auctionRequestId,
          provider_request_id: result.provider_request_id,
        });
      };
      pushEvent("auction_offer_request", perOffer);
      if (result.timed_out) {
        pushEvent("auction_offer_timeout", (e) => {
          perOffer(e);
          e.provider_error_reason = "timeout";
        });
      } else if (result.error_reason !== null) {
        pushEvent("auction_offer_error", (e) => {
          perOffer(e);
          e.provider_error_reason = result.error_reason ?? "";
        });
      } else {
        const responseEvent = pushEvent("auction_offer_response", perOffer);
        // Send-only (0068): a 2xx the acceptance rule did NOT accept (the
        // reply field missing / another value) says so on its response event.
        // An accepted lead leaves the field empty; a timeout / error reply has
        // its own timeout / error event above, exactly as for any Offer.
        if (sendOnlyOutcome !== null && !sendOnlyOutcome.accepted) {
          responseEvent.provider_error_reason = `send_only_not_accepted:${sendOnlyOutcome.reason}`;
        }
        // bid_value / bids_count are filled once the response is parsed + FX-
        // normalized (below); keyed by the bundle ROW this response belongs to.
        if (bundleOffer !== undefined) {
          const key = rowKey(bundleOffer.offer.public_id, bundleOffer.placement_public_id);
          const list = responseEventsByRow.get(key) ?? [];
          list.push(responseEvent);
          responseEventsByRow.set(key, list);
        } else {
          responseEvent.bids_count = 0;
        }
      }
    }

    // Step 8: parse each dynamic response -> canonical carriers; FX-normalize bids
    // to USD. Static Offers contribute their synthesized static carrier. Each
    // bundle ROW parses ITS OWN request's response (resultByRow — 04 §4.5
    // multi-placement); parsedByRow mirrors that identity for the provider-log
    // rows below (parsedByOffer stays as the legacy-override fallback).
    const parsedByRow = new Map<string, LeadgenParsedCarrier[]>();
    const parsedByOffer = new Map<string, LeadgenParsedCarrier[]>();
    // the carriers each row brings INTO the auction (one per carrier_key)
    const auctionCarriersByRow = new Map<string, LeadgenParsedCarrier[]>();
    const bidInputs: CarrierBidInput[] = [];
    const carrierMeta = new Map<string, { offer: AuctionBundleOffer; parsed: LeadgenParsedCarrier; response_context: unknown }>();

    const metaKey = (offerPublicId: string, carrierKey: string): string => `${offerPublicId} ${carrierKey}`;

    for (const b of sliceCandidates) {
      if (callsProvider(b.offer) && sendOnlyConfigFor(b.offer) !== null) {
        // Send-only (0068): posted like any static-bid Offer, but its answer
        // is NEVER parsed into a carrier — not on an accepted lead, and not on
        // a timeout / error, where the CPL parser would otherwise build a card
        // from the Offer's own Static-tab URL. Its outcome is above.
        parsedByRow.set(rowKey(b.offer.public_id, b.placement_public_id), []);
        parsedByOffer.set(b.offer.public_id, []);
        auctionCarriersByRow.set(rowKey(b.offer.public_id, b.placement_public_id), []);
        continue;
      }
      if (callsProvider(b.offer)) {
        const result =
          resultByRow.get(rowKey(b.offer.public_id, b.placement_public_id)) ??
          resultByOffer.get(b.offer.public_id);
        // Carrier/banner projections also consume the scrubbed response. The
        // only surviving raw provider bytes are in the encrypt-only debug record;
        // an echoed credential can never become public carrier copy or a URL.
        const responseContext = result?.parsed ?? (result?.body ?? null);
        // OWNER 2026-09-15 (moneylantern.com/lg/business-loans): a
        // `request_static_bid` Offer — calls_provider_api=1 AND
        // bid_source='static', the admin's "Provider request · static bid (CPL)"
        // — was routed through the CPC carrier-list parser, which reads every
        // configured field as a dotted path into a carrier item. A CPL answer is
        // an accept/reject with no carrier list, so its identity/brand fields are
        // CONSTANTS; all of them resolved to undefined and the carrier was dropped
        // for having no identity. The CPL half now has its own parser (literal by
        // default, `{response:…}` reads the answer) seeded from the Offer's own
        // static carrier, so identity can never be underivable.
        const parsed = result === undefined
          ? { carriers: [], errors: [] }
          : parseOfferProviderResponse(b.offer, b.carrier_parse_json, result.parsed ?? result.body ?? "", b.static_bid_override);
        // OWNER 2026-09-28: every listing of an answer is now a carrier, so ONE
        // answer can name the same carrier twice (§18.8: same provider id, or
        // same name + logo → same carrier_key). The auction below keys a
        // carrier by offer + carrier_key (bid, copy, floor, render), so the
        // answer's carriers are made unique HERE, keeping the FIRST entry — the
        // one /lg/lc resolves the click from (runtime-routes.ts
        // findParsedCarrier returns the first match). Keeping both rendered two
        // identical cards, each with the LAST entry's copy and bid over the
        // FIRST entry's click. The provider log keeps the parser's full list.
        const parseResult = { carriers: firstPerCarrierKey(parsed.carriers), errors: parsed.errors };
        parsedByRow.set(rowKey(b.offer.public_id, b.placement_public_id), parsed.carriers);
        parsedByOffer.set(b.offer.public_id, parsed.carriers);
        auctionCarriersByRow.set(rowKey(b.offer.public_id, b.placement_public_id), parseResult.carriers);
        // OWNER 2026-08-27: "I finished to build this funnel, clicked it to the end
        // of the funnel, and the auction wasn't running - I got to an empty page."
        //
        // MEASURED on his own attempt (auction_instance 01M11ESQ5TQ36KDCXFV8746XPP):
        // QuinStreet returned HTTP 200 with numListingsReturned "1" and a real
        // cpc of 32.50 — and parsed_carriers_json was []. His parse config maps
        // identity to `company`/`displayname`, which that provider's listing does
        // not contain, so parse.ts could derive no carrier_key and DROPPED the
        // carrier. It produced a typed error saying exactly that… and this loop
        // threw parseResult.errors on the floor, which is why
        // provider_error_reason and error_text were both NULL and he had nothing
        // to read. A dropped carrier is a LOST BID; it must leave a trace.
        if (parseResult.errors.length > 0) {
          parseErrorsByRow.set(rowKey(b.offer.public_id, b.placement_public_id), parseResult.errors);
          parseErrorsByOffer.set(b.offer.public_id, parseResult.errors);
        }
        for (const carrier of parseResult.carriers) {
          bidInputs.push({
            carrier_key: carrier.carrier_key,
            offer_public_id: b.offer.public_id,
            bid: typeof carrier.bid === "number" ? carrier.bid : 0,
            bid_currency: carrier.bid_currency,
          });
          carrierMeta.set(metaKey(b.offer.public_id, carrier.carrier_key), { offer: b, parsed: carrier, response_context: responseContext });
        }
      } else {
        const carrier = staticNoRequestCarrier(b.offer, b.static_bid_override, pageOrigin);
        parsedByRow.set(rowKey(b.offer.public_id, b.placement_public_id), [carrier]);
        parsedByOffer.set(b.offer.public_id, [carrier]);
        auctionCarriersByRow.set(rowKey(b.offer.public_id, b.placement_public_id), [carrier]);
        bidInputs.push({
          carrier_key: carrier.carrier_key,
          offer_public_id: b.offer.public_id,
          bid: typeof carrier.bid === "number" ? carrier.bid : 0,
          bid_currency: carrier.bid_currency,
        });
        carrierMeta.set(metaKey(b.offer.public_id, carrier.carrier_key), { offer: b, parsed: carrier, response_context: null });
      }
    }

    const usdBids = await normalizeCarrierBidsToUsd(env.DB, bidInputs, { onMissingRate: "zero" });
    const usdByKey = new Map<string, number>();
    for (const nb of usdBids) usdByKey.set(metaKey(nb.offer_public_id, nb.carrier_key), nb.usd_bid);

    // OWNER 2026-10-08: auction_offer_response carries what the Offer bid —
    // bid_value = its best USD bid, bids_count = how many carriers (bids) its
    // answer brought into the auction (0 on a no-bid ⇒ bid_value null).
    for (const [key, responseEvents] of responseEventsByRow) {
      const carriers = auctionCarriersByRow.get(key) ?? [];
      let best: number | null = null;
      for (const carrier of carriers) {
        const offerPublicId = key.slice(0, key.indexOf(" "));
        const usd = usdByKey.get(metaKey(offerPublicId, carrier.carrier_key));
        if (usd !== undefined && (best === null || usd > best)) best = usd;
      }
      for (const responseEvent of responseEvents) {
        responseEvent.bids_count = carriers.length;
        responseEvent.bid_value = carriers.length > 0 ? best : null;
        if (carriers.length > 0 && best !== null) responseEvent.bid_currency = "USD";
      }
    }

    // Send-only (0068): an ACCEPTED lead is a bid at the Offer's fixed price,
    // not a "no bid" (ClickHouse lg_auction_daily / lg_provider_diagnostics_daily
    // count `auction_offer_response AND bid_value=0` as no_bid). Its response
    // event carries the fixed bid in USD and bids_count 1. A 2xx that was NOT
    // accepted stays a no-bid (the Provider declined the lead).
    for (const so of sendOnlyOutcomes) {
      if (!so.outcome.accepted) continue;
      const raw = so.b.offer.static_bid_value;
      if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) continue;
      let usd: number | null = null;
      try {
        usd = (await normalizeToUsd(env.DB, raw, so.b.offer.static_bid_currency)).usd;
      } catch {
        usd = null;
      }
      const key = rowKey(so.b.offer.public_id, so.b.placement_public_id);
      for (const responseEvent of responseEventsByRow.get(key) ?? []) {
        if (responseEvent.provider_request_id !== so.provider_request_id) continue;
        responseEvent.bids_count = 1;
        if (usd !== null) {
          responseEvent.bid_value = usd;
          responseEvent.bid_currency = "USD";
        } else {
          // No FX rate: the fixed bid in its own currency (never fabricated).
          responseEvent.bid_value = raw;
          responseEvent.bid_currency = (so.b.offer.static_bid_currency ?? "").trim().toUpperCase() || "USD";
        }
      }
    }

    // Assemble the working carrier set with USD bids (per bundle ROW — each
    // row contributes the carriers ITS response parsed, 04 §4.5).
    const working: WorkingCarrier[] = [];
    for (const b of sliceCandidates) {
      for (const carrier of auctionCarriersByRow.get(rowKey(b.offer.public_id, b.placement_public_id)) ?? []) {
        const usd = usdByKey.get(metaKey(b.offer.public_id, carrier.carrier_key)) ?? 0;
        const meta = carrierMeta.get(metaKey(b.offer.public_id, carrier.carrier_key));
        working.push({ parsed: carrier, offer: b, usd_bid: usd, response_context: meta?.response_context ?? null });
      }
    }

    // Step 10 (pre-floor half): carrier EXCLUDE rules -- excluded carriers must
    // NOT set the floor (S21). Record carrier_filtered_reason.
    const carriersFiltered: ExplainFilteredCarrier[] = [];
    const afterExclude: WorkingCarrier[] = [];
    // #11 A7: a company rule tied to one Offer is judged against the Offer
    // that carried the card.
    const ruleTarget = (w: WorkingCarrier) => ({
      carrier_key: w.parsed.carrier_key,
      carrier_name: w.parsed.carrier_name,
      offer_public_id: w.offer.offer.public_id,
    });
    for (const w of working) {
      const verdict = evaluateCarrierRules(carrierRulesForVisitor, ruleTarget(w), ruleContext);
      if (verdict.excluded_pre_floor) {
        const reason = verdict.matched.find((m) => m.reason.startsWith("carrier_exclude") || m.reason.startsWith("carrier_block"))?.reason ?? "carrier_excluded";
        carriersFiltered.push({ carrier_key: w.parsed.carrier_key, offer_id: w.offer.offer.public_id, carrier_filtered_reason: reason });
        continue;
      }
      afterExclude.push(w);
    }

    // Step 9: floor (S18.3) over the surviving carriers (auction-wide).
    const floorCarriers: AuctionCarrier[] = afterExclude.map((w) =>
      toAuctionCarrier({ carrier_key: w.parsed.carrier_key }, w.offer.offer.public_id, w.usd_bid),
    );
    // CPC Offers (bid_source=response) are the bidders: the winner-logic
    // candidates, and (#11 A5) with "counts: Only offers that bid" the only
    // carriers that set the floor; fixed-price carriers then always qualify.
    const cpcOfferIds = new Set(sliceCandidates.filter((b) => b.offer.bid_source === "response").map((b) => b.offer.public_id));
    const floorFromBidsOnly = settings.floor_counts === "bidding";
    const floorResult = computeFloor(
      floorFromBidsOnly ? floorCarriers.filter((c) => cpcOfferIds.has(c.offer_public_id)) : floorCarriers,
      settings.floor_type,
      settings.floor_value,
    );
    const qualifiedKeys = new Set(floorResult.qualified.map((c) => metaKey(c.offer_public_id, c.carrier_key)));
    if (floorFromBidsOnly) {
      for (const c of floorCarriers) if (!cpcOfferIds.has(c.offer_public_id)) qualifiedKeys.add(metaKey(c.offer_public_id, c.carrier_key));
    }
    const belowFloorKeys = new Set(floorResult.below_floor.map((c) => metaKey(c.offer_public_id, c.carrier_key)));

    // Step 10 (post-winner half): carrier INCLUDE-ONLY restriction. Active when
    // any include rule's context matched; only carriers it matched survive.
    // #11 A7 (D6): "Show only" is judged on the qualified (after-floor)
    // carriers: a "Show the others" rule none of whose companies qualified
    // (in its Offer scope) is left out. The same verdict also keeps a
    // below-floor carrier out of the fill and spare pool.
    const qualifiedWorking = afterExclude.filter((w) => qualifiedKeys.has(metaKey(w.offer.offer.public_id, w.parsed.carrier_key)));
    const unmetShowOnly = unmetShowOnlyRules(carrierRulesForVisitor, qualifiedWorking.map(ruleTarget), ruleContext);
    const showOnlyRules = unmetShowOnly.size === 0 ? carrierRulesForVisitor : carrierRulesForVisitor.filter((r) => !unmetShowOnly.has(r));
    const failsShowOnly = (w: WorkingCarrier): boolean => {
      const verdict = evaluateCarrierRules(showOnlyRules, ruleTarget(w), ruleContext);
      return verdict.include_only_active && !verdict.included_post_winner;
    };
    // Record below-floor carriers as filtered (available only for backfill).
    for (const w of afterExclude) {
      const key = metaKey(w.offer.offer.public_id, w.parsed.carrier_key);
      if (!belowFloorKeys.has(key)) continue;
      if (failsShowOnly(w)) {
        belowFloorKeys.delete(key);
        carriersFiltered.push({ carrier_key: w.parsed.carrier_key, offer_id: w.offer.offer.public_id, carrier_filtered_reason: "carrier_include_only_restriction" });
        continue;
      }
      carriersFiltered.push({ carrier_key: w.parsed.carrier_key, offer_id: w.offer.offer.public_id, carrier_filtered_reason: "below_floor" });
    }

    const includeSurviving: WorkingCarrier[] = [];
    for (const w of qualifiedWorking) {
      if (failsShowOnly(w)) {
        carriersFiltered.push({ carrier_key: w.parsed.carrier_key, offer_id: w.offer.offer.public_id, carrier_filtered_reason: "carrier_include_only_restriction" });
        continue;
      }
      includeSurviving.push(w);
    }

    // 10 §10.2: auction_carrier_eligible — one per carrier that survived rules +
    // floor into surfacing candidacy (§5.4-stamped; carrier identity + USD bid).
    for (const w of includeSurviving) {
      pushEvent("auction_carrier_eligible", (e) => {
        fillOffer(e, w.offer);
        stampAuctionIds(e, { auction_request_id: auctionRequestId });
        e.carrier_key = w.parsed.carrier_key;
        e.carrier_name = typeof w.parsed.carrier_name === "string" ? w.parsed.carrier_name : "";
        e.bid_value = w.usd_bid;
      });
    }

    // Step 11: winner logic (S18.4) over the eligible carriers grouped by Offer.
    const eligibleByOffer = new Map<string, AuctionCarrier[]>();
    for (const w of includeSurviving) {
      const list = eligibleByOffer.get(w.offer.offer.public_id) ?? [];
      // X10: the shown carrier_name is the "same Carrier" identity for the
      // uniqueness checks in surfacing.
      list.push(toAuctionCarrier({ carrier_key: w.parsed.carrier_key, carrier_name: w.parsed.carrier_name }, w.offer.offer.public_id, w.usd_bid));
      eligibleByOffer.set(w.offer.offer.public_id, list);
    }
    const winnerOffers = [...eligibleByOffer.entries()]
      .filter(([offerId]) => cpcOfferIds.has(offerId))
      .map(([offer_public_id, carriers]) => ({ offer_public_id, carriers }));
    const winner = selectWinner(winnerOffers, settings.winner_logic);

    // Step 11-12: surface (winner + multi_offer + static/CPL merge) + limits.
    const surfaceOffers: SurfaceOffer[] = [...eligibleByOffer.entries()].map(([offer_public_id, carriers]) => ({
      offer_public_id,
      carriers,
      bid_source: cpcOfferIds.has(offer_public_id) ? "cpc" : "static",
    }));
    // 0061: a present-only attempt's one offer is presented even when this
    // auction does not surface static-bid offers (it is the only participant, so
    // this can only let THAT offer show — "forced presentation").
    const surfaceSettings = presentOnly !== null ? { ...sliceSettings, surface_static_bid_offers: true } : sliceSettings;
    const surfacing = surfaceCarriersExplained(surfaceOffers, winner.winner, surfaceSettings);
    let surfaced = surfacing.surfaced;
    // X10 decision 4: each copy dropped as "the same Carrier" becomes one
    // Simulator line (names from the parsed carrier + the Offer).
    const carriersDeduplicated: ExplainDeduplicatedCarrier[] = surfacing.duplicates.map((d) => {
      const dropped = carrierMeta.get(metaKey(d.dropped.offer_public_id, d.dropped.carrier_key));
      const kept = carrierMeta.get(metaKey(d.kept.offer_public_id, d.kept.carrier_key));
      return {
        carrier_name: typeof dropped?.parsed.carrier_name === "string" && dropped.parsed.carrier_name.trim() !== "" ? dropped.parsed.carrier_name.trim() : d.carrier_identity,
        dropped: { offer_id: d.dropped.offer_public_id, offer_name: dropped?.offer.offer.offer_name ?? null, carrier_key: d.dropped.carrier_key, bid: d.dropped.bid },
        kept: { offer_id: d.kept.offer_public_id, offer_name: kept?.offer.offer.offer_name ?? null, carrier_key: d.kept.carrier_key, bid: d.kept.bid },
      };
    });

    // Step 13: remove-clicked (reuse applyRemoveClicked as the authority; keep
    // slot/source by intersecting on the survivor identity, then re-slot).
    if (settings.remove_clicked_offers === 1 && input.clicked.length > 0) {
      const survivorIds = new Set(
        applyRemoveClicked(surfaced, input.clicked, settings.removal_scope).map((c) => `${c.offer_public_id} ${c.carrier_key}`),
      );
      surfaced = surfaced
        .filter((s) => survivorIds.has(`${s.offer_public_id} ${s.carrier_key}`))
        .map((s, i) => ({ ...s, slot: i + 1 }));
    }

    // Step 14: render banners (winner + multi_offer + static). ONE banner_render_id.
    const design = getBannerDesign(auction.banner_design_id);
    const bannerConfig = {
      mode: input.bundle.banner?.mode ?? "automatic",
      field_map_json: input.bundle.banner?.field_map_json,
      banner_config_json: input.bundle.banner_config_json,
    };
    // P11 §19 step 16 / §18.7: thread the per-session funnel_attempt_id into the
    // banner render context so the LIVE governed /lg/lc href carries faid=<attempt>
    // (buildLeadgenClickUrl). The binding's attempt id is the anti-tamper-validated
    // one on the live path; a dry-run/simulate passes its placeholder unchanged.
    // 04 §4.7 site 4: banner URL canonical macros resolve with the AUCTION-TIME
    // context — the render-level set is the auction-level context's macros and
    // each entry carries ITS Offer's per-offer projection ({response:*} stays
    // click-time; {click_id} stays empty until /lg/lc mints it).
    const bannerCtx = {
      auction_instance_id: auctionInstanceId,
      banner_design_id: auction.banner_design_id,
      funnel_attempt_id: input.binding.funnel_attempt_id,
      canonical_macros: baseContext.macros,
    };

    const toRenderCarrier = (s: SurfacedCarrier): BannerRenderCarrier => {
      const meta = carrierMeta.get(metaKey(s.offer_public_id, s.carrier_key));
      return {
        carrier: meta?.parsed ?? { carrier_key: s.carrier_key, carrier_key_source: "slug" },
        offer_public_id: s.offer_public_id,
        slot: s.slot,
        source: s.source,
        bid: s.bid,
        banner_url_template: meta?.offer.offer.banner_url_template ?? null,
        // OWNER 2026-10-08: the card carries its Offer's Facebook click-event
        // settings (data-lg-px/-event/-value) so the browser fires the same
        // event id the server sends from /lg/lc.
        clickout_offer: meta?.offer.offer ?? null,
        response_context: meta?.response_context ?? null,
        ...(meta !== undefined ? { canonical_macros: contextFor(meta.offer).macros } : {}),
      };
    };

    const primaryRender = renderBanners(surfaced.map(toRenderCarrier), bannerCtx, bannerConfig, design, renderOpts);
    const bannerRenderIds: string[] = [primaryRender.banner_render_id];
    const impressions: CarrierImpression[] = [...primaryRender.impressions];
    let cssOut = primaryRender.css;
    let htmlOut = primaryRender.html;
    const renderedSlots: RenderedBannerSlot[] = [...primaryRender.slots];
    // A banner drop (missing click_url / required response field) is a filtered
    // carrier (S29 dedicated reason).
    // Keyed separately from carriersFiltered (which also holds rule/floor/
    // include-only filters) so the unfilled_reason below can tell "the banner
    // layer dropped everything" from "the pool was exhausted".
    const bannerDroppedKeys = new Set<string>();
    for (const d of primaryRender.dropped) {
      carriersFiltered.push({ carrier_key: d.carrier_key, offer_id: d.offer_public_id, carrier_filtered_reason: d.carrier_filtered_reason });
      bannerDroppedKeys.add(metaKey(d.offer_public_id, d.carrier_key));
    }

    // Provider log rows (redacted + SEPARATE debug record, RED LINE 1). Stamp the
    // grouping ids + parsed carriers onto each redacted shape.
    for (const result of fetchBatch.results) {
      // Each provider-log row carries the carriers parsed from ITS OWN response
      // (row-keyed; offer-keyed fallback for legacy override shapes — 04 §4.5).
      const parsed =
        parsedByRow.get(rowKey(result.offer_public_id, result.redacted_log.placement_public_id)) ??
        parsedByOffer.get(result.offer_public_id) ??
        [];
      const parseErrors =
        parseErrorsByRow.get(rowKey(result.offer_public_id, result.redacted_log.placement_public_id)) ??
        parseErrorsByOffer.get(result.offer_public_id) ??
        [];
      providerLogRows.push({
        auction_instance_id: auctionInstanceId,
        auction_request_id: auctionRequestId,
        provider_request_id: result.redacted_log.provider_request_id,
        offer_public_id: result.redacted_log.offer_public_id,
        placement_public_id: result.redacted_log.placement_public_id,
        carrier_parse_version: result.redacted_log.carrier_parse_version,
        environment: result.environment,
        status_code: result.redacted_log.status_code,
        latency_ms: result.redacted_log.latency_ms,
        request_headers_redacted_json: result.redacted_log.request_headers_redacted_json,
        request_payload_redacted_json: result.redacted_log.request_payload_redacted_json,
        response_redacted_json: result.redacted_log.response_redacted_json,
        parsed_carriers_json: JSON.stringify(parsed),
        // OWNER 2026-08-27 — a 200 whose carriers could not be parsed left BOTH of
        // these NULL, so an operator staring at an empty page had no reason to
        // read. The fetch stage's own reason always wins (an HTTP/transport
        // failure is the more fundamental fact); parse errors fill the silence
        // that used to follow a successful call with an unusable body.
        // Send-only (0068): a 2xx the acceptance rule did not accept says why,
        // the same way a parse error fills the silence after a 2xx.
        provider_error_reason:
          result.redacted_log.provider_error_reason ??
          parseErrorReason(parseErrors) ??
          sendOnlyLogReason(sendOnlyByRequest.get(result.provider_request_id)),
        error_text:
          result.redacted_log.error_text ??
          parseErrorText(parseErrors) ??
          sendOnlyLogText(sendOnlyByRequest.get(result.provider_request_id)),
        debug_record: result.debug,
      });
    }

    return {
      auctionRequestId, providersRequested, providersResponded, parsedByOffer, parseErrorsByOffer,
      carrierMeta, bundleByPublicId, metaKey, includeSurviving, afterExclude, belowFloorKeys, surfaced,
      winner, toRenderCarrier, bannerCtx, bannerConfig, design, bannerRenderIds, impressions, cssOut,
      htmlOut, renderedSlots, bannerDroppedKeys, carriersFiltered, providerLogRows, carriersDeduplicated,
      sendOnlyOutcomes,
    };
  };

  // A tier is an offerwall when it holds several offers: all of them show,
  // whatever the auction's multi-offer setting (owner 2026-10-01: "Tier 3 …
  // can include more than 1 specific offer, so it's kinda like an Offerwall").
  // Waterfall tiers and Tier-level show rules (0063) both present this way.
  const tierSettings = {
    ...settings,
    multi_offer: settings.multi_offer === "disabled" ? ("enabled" as const) : settings.multi_offer,
    surface_static_bid_offers: true,
  };
  // 0063: a Tier-level SHOW rule applies to this visitor → exactly its group is
  // shown, all together (ruling: "show only those offers, all together"). An
  // offer another include rule let in is not added to the group; with several
  // matching show rules the first by priority wins.
  const tierShown =
    activeRules.tier_show_rules
      .filter((r) => ruleAppliesToVisitor(r.traffic_share_pct, r.rule_id, visitorKey) && conditionsMatch(r.conditions, ruleContext))
      .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0) || (a.rule_id < b.rule_id ? -1 : a.rule_id > b.rule_id ? 1 : 0))[0] ?? null;
  const tierGroup = tierShown?.offer_ids === undefined ? null : new Set(tierShown.offer_ids);

  type AuctionSlice = Awaited<ReturnType<typeof runSlice>>;
  const slices: AuctionSlice[] = [];
  // The tier whose slice the visitor's page comes from (backfill below may
  // still fill it when its main render was empty).
  let lastRunTier: number | null = null;
  let waterfallTrace: AuctionWaterfallTrace | null = null;
  let slice: AuctionSlice;
  if (waterfall !== null && waterfallMatched) {
    const tiers: AuctionWaterfallTrace["tiers"] = [];
    let servedTier: number | null = null;
    for (let i = 0; i < waterfall.rule.tiers.length; i++) {
      const tierOfferIds = waterfall.rule.tiers[i]?.offer_ids ?? [];
      if (servedTier !== null) {
        tiers.push({ tier: i + 1, offer_ids: tierOfferIds, outcome: "not_reached" });
        continue;
      }
      // An offer the visitor does not qualify for (its region rules, cap,
      // auction rules, readiness) already left `candidates` in step 5.
      const inTier = new Set(tierOfferIds);
      const tierCandidates = candidates.filter((b) => inTier.has(b.offer.public_id));
      if (tierCandidates.length === 0) {
        tiers.push({ tier: i + 1, offer_ids: tierOfferIds, outcome: "no_qualifying_offer" });
        continue;
      }
      const tierSlice = await runSlice(tierCandidates, tierSettings);
      slices.push(tierSlice);
      lastRunTier = i + 1;
      if (tierSlice.renderedSlots.length > 0) {
        servedTier = i + 1;
        tiers.push({ tier: i + 1, offer_ids: tierOfferIds, outcome: "shown" });
      } else {
        tiers.push({ tier: i + 1, offer_ids: tierOfferIds, outcome: "no_result" });
      }
    }
    if (slices.length === 0) slices.push(await runSlice([], tierSettings));
    slice = slices[slices.length - 1] as AuctionSlice;
    waterfallTrace = {
      rule_id: waterfall.rule.rule_id,
      traffic_share_pct: waterfall.rule.traffic_share_pct,
      bucket: waterfall.bucket,
      forced: waterfall.forced,
      conditions_matched: true,
      no_offers_left: false,
      served_tier: servedTier,
      tiers,
    };
  } else {
    slice = tierShown !== null
      ? await runSlice(tierGroup === null ? candidates : candidates.filter((b) => tierGroup.has(b.offer.public_id)), tierSettings)
      : await runSlice(candidates, settings);
    slices.push(slice);
    if (waterfall !== null) {
      // In this waterfall's share, but its IF conditions do not match this
      // visitor, or none of its offers takes part any more: the normal auction.
      waterfallTrace = {
        rule_id: waterfall.rule.rule_id,
        traffic_share_pct: waterfall.rule.traffic_share_pct,
        bucket: waterfall.bucket,
        forced: waterfall.forced,
        conditions_matched: waterfallConditionsMet,
        no_offers_left: !waterfallHasOffers,
        served_tier: null,
        tiers: [],
      };
    }
  }
  const {
    auctionRequestId, parsedByOffer, parseErrorsByOffer, carrierMeta, bundleByPublicId, metaKey,
    includeSurviving, afterExclude, belowFloorKeys, surfaced, winner, toRenderCarrier, bannerCtx,
    bannerConfig, design, bannerRenderIds, impressions, renderedSlots, bannerDroppedKeys,
  } = slice;
  let cssOut = slice.cssOut;
  let htmlOut = slice.htmlOut;
  // Every provider call really made (every tier tried) is logged and explained.
  const providersRequested = slices.flatMap((sl) => sl.providersRequested);
  const providersResponded = slices.flatMap((sl) => sl.providersResponded);
  const providerLogRows = slices.flatMap((sl) => sl.providerLogRows);
  const carriersFiltered = slices.flatMap((sl) => sl.carriersFiltered);
  // X10: only the slice whose page the visitor gets (a waterfall tier that
  // showed nothing is not what they saw).
  const carriersDeduplicated = slice.carriersDeduplicated;
  // Send-only (0068): every lead really posted (every tier tried). An
  // accepted lead does not stop a later tier: tiers still run on "nothing
  // rendered", so a later tier's card still wins over the banner.
  const sendOnlyOutcomes = slices.flatMap((sl) => sl.sendOnlyOutcomes);

  // Step 15: backfill on trigger. The auction-time trigger is
  // on_slot_exhaustion; on_click / on_dismiss are client-fired later (P11).
  let unfilledReason: string | null = null;
  if (fillMode !== "disabled" && fillTrigger === "on_slot_exhaustion") {
    const renderedKeys = new Set(renderedSlots.map((s) => `${s.offer_public_id} ${s.carrier_key}`));
    // Remaining pool = qualified-not-rendered, then below-floor (S18.3
    // "below-floor available only for backfill"), excluding clicked.
    const remainingWorking = [...includeSurviving, ...afterExclude.filter((w) => belowFloorKeys.has(metaKey(w.offer.offer.public_id, w.parsed.carrier_key)))]
      .filter((w) => !renderedKeys.has(`${w.offer.offer.public_id} ${w.parsed.carrier_key}`));
    let remaining: AuctionCarrier[] = remainingWorking.map((w) => toAuctionCarrier({ carrier_key: w.parsed.carrier_key, carrier_name: w.parsed.carrier_name }, w.offer.offer.public_id, w.usd_bid));
    if (settings.remove_clicked_offers === 1 && input.clicked.length > 0) {
      remaining = applyRemoveClicked(remaining, input.clicked, settings.removal_scope);
    }
    const backfill = applyBackfill({
      remaining,
      // X10: a rendered Carrier's identity, so "unique" backfill never brings
      // back the same Carrier from another Provider.
      rendered: renderedSlots.map((s) => ({
        carrier_key: s.carrier_key,
        offer_public_id: s.offer_public_id,
        bid: s.bid,
        source: s.source,
        slot: s.slot,
        carrier_identity: carrierIdentity(carrierMeta.get(metaKey(s.offer_public_id, s.carrier_key))?.parsed.carrier_name, s.carrier_key),
      })),
      mode: fillMode,
      bannerSlotsCount: settings.banner_slots_count,
      maxTotalCarriers: settings.max_total_carriers,
      multiOfferUnique: settings.multi_offer === "enabled_unique",
    });
    unfilledReason = backfill.unfilled_reason;
    if (backfill.filled.length > 0) {
      const backfillRender = renderBanners(backfill.filled.map(toRenderCarrier), bannerCtx, bannerConfig, design, renderOpts);
      bannerRenderIds.push(backfillRender.banner_render_id);
      impressions.push(...backfillRender.impressions);
      renderedSlots.push(...backfillRender.slots);
      cssOut = cssOut === "" ? backfillRender.css : cssOut;
      htmlOut = htmlOut + backfillRender.html;
      for (const d of backfillRender.dropped) {
        carriersFiltered.push({ carrier_key: d.carrier_key, offer_id: d.offer_public_id, carrier_filtered_reason: d.carrier_filtered_reason });
        bannerDroppedKeys.add(metaKey(d.offer_public_id, d.carrier_key));
      }
    }
  }

  // A waterfall's last tier tried showed nothing in its main render but its
  // backfill did: that tier is what the visitor sees, so the trace says so.
  if (waterfallTrace !== null && waterfallTrace.served_tier === null && renderedSlots.length > 0 && lastRunTier !== null) {
    waterfallTrace.served_tier = lastRunTier;
    const tierEntry = waterfallTrace.tiers[lastRunTier - 1];
    if (tierEntry !== undefined) tierEntry.outcome = "shown";
  }

  // Send-only Offers (0068): the accepted leads — one per Offer (the first
  // call that accepted), with the Offer's fixed bid in USD for the pick below
  // and for the live route's lead_sent event.
  const acceptedSendOnly: Array<{
    b: AuctionBundleOffer;
    provider_request_id: string;
    auction_request_id: string;
    bid_value: number | null;
    bid_currency: string | null;
    usd_bid: number | null;
  }> = [];
  for (const so of sendOnlyOutcomes) {
    if (!so.outcome.accepted || acceptedSendOnly.some((a) => a.b.offer.public_id === so.b.offer.public_id)) continue;
    const raw = so.b.offer.static_bid_value;
    const bidValue = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    let usdBid: number | null = null;
    if (bidValue !== null) {
      try {
        usdBid = (await normalizeToUsd(env.DB, bidValue, so.b.offer.static_bid_currency)).usd;
      } catch {
        usdBid = null; // an FX read error leaves the USD bid unknown, never fabricated
      }
    }
    acceptedSendOnly.push({
      b: so.b,
      provider_request_id: so.provider_request_id,
      auction_request_id: so.auction_request_id,
      bid_value: bidValue,
      bid_currency: so.b.offer.static_bid_currency ?? null,
      usd_bid: usdBid,
    });
  }
  // ONLY when no card rendered at all (after every tier and backfill): the
  // page shows ONE non-clickable banner for the accepted Offer with the
  // highest fixed bid, and the auction counts as filled ("lead_sent").
  const leadSentPick = renderedSlots.length === 0 ? pickLeadSentOffer(acceptedSendOnly) : null;
  const leadSentRenderId = bannerRenderIds[0] ?? "";
  let leadSent: ExplainLeadSent | null = null;
  if (leadSentPick !== null) {
    const o = leadSentPick.b.offer;
    const text = (v: string | null | undefined): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
    htmlOut = renderLeadSentBanner({
      banner_render_id: leadSentRenderId,
      logo_url: resolveCreativeLogo(o.static_logo_url ?? null, pageOrigin),
      headline: text(o.static_headline) ?? text(o.static_brand_name),
      subheadline: text(o.static_subheadline),
    });
    leadSent = {
      offer_id: o.public_id,
      bid_value: leadSentPick.bid_value,
      bid_currency: (leadSentPick.bid_currency ?? "").trim().toUpperCase() || "USD",
      usd_bid: leadSentPick.usd_bid,
    };
    unfilledReason = null;
  }

  // Unfilled when no slot rendered and the pool was exhausted (S18.6). A pure
  // no_bid (every CPC Offer all-zero + nothing surfaced) is its own status.
  let status: RunAuctionStatus = "ok";
  if (renderedSlots.length === 0 && leadSentPick === null) {
    // OWNER 2026-08-27 — say WHICH kind of empty this is. The old blanket
    // default claimed every carrier had already been shown, on a fresh session,
    // for an auction whose carriers were dropped at parse: the one line of
    // diagnosis the product offered was false. Order matters — an unparsed
    // carrier is a CONFIG fault the operator can fix, and it out-ranks
    // "nobody bid", which is the market's answer and not actionable.
    //
    // OWNER 2026-09-15 — and a carrier that reached banner render and was
    // dropped there out-ranks BOTH: the parser worked, the pool was never
    // exhausted, and the actionable fact is the drop (its
    // carrier_filtered_reason is on the same result). Without this a CPL Offer
    // whose provider declined the lead reported "all_carriers_shown" on a
    // fresh session — the 2026-08-27 lie, one layer later.
    // 0061: the routing rule's offer is not a live participant of this
    // auction (removed, disabled, archived) — the root cause, so it out-ranks
    // every downstream reason.
    if (presentOnlyUnavailable) unfilledReason = "present_only_offer_unavailable";
    if (unfilledReason === null) {
      const anyParseErrors = parseErrorsByOffer.size > 0;
      const anyCarriers = [...parsedByOffer.values()].some((list) => list.length > 0);
      const anyRenderDrops = bannerDroppedKeys.size > 0;
      unfilledReason = anyRenderDrops
        ? "carriers_dropped_at_render"
        : anyParseErrors
          ? "carriers_unparsed"
          : anyCarriers
            ? "all_carriers_shown"
            : "no_carriers_returned";
    }
    status = !presentOnlyUnavailable && winner.winner === null && surfaced.length === 0 ? "no_bid" : "unfilled";
  }

  // 10 §10.2: auction_carrier_filtered — one per post-parse filtered carrier
  // (carrier rules / below_floor / include-only / banner drops); the pre-fetch
  // offer-level exclusions (eligibility, cap_reached) already emitted theirs.
  for (const cf of carriersFiltered) {
    pushEvent("auction_carrier_filtered", (e) => {
      // The filtered carrier's OWN participating row via carrierMeta (04 §4.5
      // multi-placement — bundleByPublicId is last-write across sibling rows).
      const bundleOffer =
        carrierMeta.get(metaKey(cf.offer_id, cf.carrier_key))?.offer ??
        bundleByPublicId.get(cf.offer_id);
      if (bundleOffer !== undefined) fillOffer(e, bundleOffer);
      stampAuctionIds(e, { auction_request_id: auctionRequestId });
      e.carrier_key = cf.carrier_key;
      e.carrier_filtered_reason = cf.carrier_filtered_reason;
    });
  }

  // 03 §3.6 impressions (R7): one carrier_impression per rendered slot + one
  // offer_impression per DISTINCT rendered Offer — RETURNED to the client
  // (never discarded); the client engine beacons them on viewability.
  const impressionRows: AuctionImpressionRow[] = [];
  const seenImpressionOffers = new Set<string>();
  for (const imp of impressions) {
    // 04 §4.5: the impression's placement_id resolves from the WINNING
    // request's own row — carrierMeta records which bundle row parsed this
    // carrier — never from a bundleByPublicId last-write sibling
    // (multi-placement same-Offer auctions).
    const bundleOffer =
      carrierMeta.get(metaKey(imp.offer_public_id, imp.carrier_key))?.offer ??
      bundleByPublicId.get(imp.offer_public_id);
    const placementId = bundleOffer?.placement_external_id ?? "";
    impressionRows.push({
      event_type: "carrier_impression",
      offer_id: imp.offer_public_id,
      placement_id: placementId,
      carrier_key: imp.carrier_key,
      slot_index: imp.slot,
      auction_result_id: auctionResultId,
      banner_render_id: imp.banner_render_id,
    });
    if (!seenImpressionOffers.has(imp.offer_public_id)) {
      seenImpressionOffers.add(imp.offer_public_id);
      impressionRows.push({
        event_type: "offer_impression",
        offer_id: imp.offer_public_id,
        placement_id: placementId,
        slot_index: imp.slot,
        auction_result_id: auctionResultId,
        banner_render_id: imp.banner_render_id,
      });
    }
  }

  // 10 §10.2 terminal event: auction_filled / auction_unfilled (§5.4-stamped;
  // the filled event carries the primary banner_render_id).
  if (renderedSlots.length > 0) {
    pushEvent("auction_filled", (e) => {
      stampAuctionIds(e, { auction_request_id: auctionRequestId, banner_render_id: bannerRenderIds[0] ?? "" });
      if (winner.winner !== null) {
        // The winner's OWN participating row: resolve through its first
        // rendered slot's carrier meta (04 §4.5 — bundleByPublicId is
        // last-write across a multi-placement Offer's sibling rows).
        const winnerSlot = renderedSlots.find((s) => s.offer_public_id === winner.winner);
        const winnerOffer =
          (winnerSlot !== undefined
            ? carrierMeta.get(metaKey(winner.winner, winnerSlot.carrier_key))?.offer
            : undefined) ?? bundleByPublicId.get(winner.winner);
        if (winnerOffer !== undefined) fillOffer(e, winnerOffer);
      }
    });
  } else if (leadSentPick !== null) {
    // Send-only (0068): the banner filled the auction — "lead_sent".
    pushEvent("auction_filled", (e) => {
      stampAuctionIds(e, { auction_request_id: leadSentPick.auction_request_id, banner_render_id: leadSentRenderId });
      fillOffer(e, leadSentPick.b);
    });
  } else {
    pushEvent("auction_unfilled", (e) => {
      stampAuctionIds(e, { auction_request_id: auctionRequestId });
      e.auction_unfilled_reason = unfilledReason ?? "";
    });
  }

  // F11 — the open instruction. Only when the first matching redirect rule
  // was an "After the offer is shown" rule (step 4). The Auction's own
  // settings already decided every card above; this only reads them. The
  // matching "After" rules are tried in priority order (X16):
  //   * the rule's Offer has no card here (the Provider said no, a cap, a
  //     click earlier, the card limits…) → the rule is passed over and the
  //     next one is tried; when no rule's Offer has a card → "no_card" for the
  //     first rule: the page is exactly as today. Except when the visitor
  //     already clicked that Offer in this visit: then "no_card" for that
  //     rule, and no lower rule is tried (at most one automatic redirect);
  //   * the first rule whose Offer has a card decides, and no lower rule is
  //     tried. Outside its "Redirect %" draw → "held_back": the page is
  //     exactly as today (owner, X16 D1: the draw is a test split, so its
  //     held-back half stays a clean comparison);
  //   * a card and inside the draw → "opened": the instruction for that
  //     Offer's TOP card (the first one on the page), and the redirect events
  //     fire — then, and only then.
  // "Stay here" hides what the Auction's "Remove clicked offers" + "Removal
  // scope" would hide after a click on that card (the Auction always wins).
  let redirectAfter: RedirectAfterInstruction | undefined;
  let redirectLog: RedirectLogRecord | null = null;
  const passedOver: Array<{ rule_id: string; offer_id: string }> = [];
  for (const candidate of afterRules) {
    const fr = candidate.rule;
    const targetBundle = input.bundle.offers.find((b) => b.offer.id === fr.target_offer_id);
    const targetPublicId = targetBundle?.offer.public_id ?? fr.target_offer_public_id ?? String(fr.target_offer_id);
    const top = renderedSlots.find((sl) => sl.offer_public_id === targetPublicId);
    if (top === undefined) {
      // Owner (X16, 19 Nov): no card because the visitor ALREADY CLICKED this
      // Offer in this visit (the Auction removed it) stops the fallback — a
      // visitor coming back to the results page is never sent on to a second
      // partner automatically. "no_card" for this rule; lower rules untried.
      if (input.clicked.some((c) => c.offer_public_id === targetPublicId)) {
        redirectLog = {
          rule_id: fr.public_id,
          offer_id: targetPublicId,
          outcome: "no_card",
          ...(passedOver.length > 0 ? { passed_over: passedOver } : {}),
        };
        break;
      }
      passedOver.push({ rule_id: fr.public_id, offer_id: targetPublicId });
      continue;
    }
    redirectLog = {
      rule_id: fr.public_id,
      offer_id: targetPublicId,
      outcome: candidate.in_draw ? "opened" : "held_back",
      ...(passedOver.length > 0 ? { passed_over: passedOver } : {}),
    };
    if (candidate.in_draw) {
      const card = renderedCardBrandAndLogo(top, bannerConfig.mode);
      const stayHides: RedirectStayHides =
        settings.remove_clicked_offers !== 1
          ? { mode: "none" }
          : settings.removal_scope === "carrier"
            ? { mode: "carrier", carrier_key: top.carrier_key }
            : { mode: "offer", offer_public_id: targetPublicId };
      const brid = impressions.find(
        (imp) => imp.offer_public_id === top.offer_public_id && imp.carrier_key === top.carrier_key && imp.slot === top.slot,
      )?.banner_render_id;
      const seconds = Math.min(
        REDIRECT_SHOW_SECONDS_MAX,
        Math.max(REDIRECT_SHOW_SECONDS_MIN, Math.round(fr.redirect_show_seconds ?? REDIRECT_SHOW_SECONDS_MIN)),
      );
      redirectAfter = {
        rule_public_id: fr.public_id,
        offer_public_id: targetPublicId,
        slot: top.slot,
        carrier_key: top.carrier_key,
        seconds,
        display: fr.redirect_display === "animation" ? "animation" : "banner",
        brand: card.brand,
        logo_url: card.logo_url,
        stay_hides: stayHides,
        ...(brid !== undefined ? { banner_render_id: brid } : {}),
      };
      // 10 §10.2 redirect producers: the rule fired, and it targets an Offer.
      pushEvent("redirect_rule_triggered");
      pushEvent("direct_offer_redirect", (e) => {
        const b = carrierMeta.get(metaKey(top.offer_public_id, top.carrier_key))?.offer ?? targetBundle;
        if (b !== undefined) fillOffer(e, b);
      });
    }
    break;
  }
  // No matching rule's Offer has a card: "no_card" for the first rule, with
  // the others listed as passed over.
  if (redirectLog === null && passedOver.length > 0) {
    const rest = passedOver.slice(1);
    redirectLog = {
      rule_id: passedOver[0]!.rule_id,
      offer_id: passedOver[0]!.offer_id,
      outcome: "no_card",
      ...(rest.length > 0 ? { passed_over: rest } : {}),
    };
  }

  // Assemble the S19.2 trace + the persistable result-log row.
  const carriersShown = renderedSlots.map((s) => ({ carrier_key: s.carrier_key, offer_id: s.offer_public_id, bid: s.bid, slot: s.slot }));
  const trace = buildExplainTrace({
    ...baseTrace,
    offers_considered: offersConsidered,
    offers_excluded: offersExcluded,
    carriers_shown: carriersShown,
    winner: winner.winner === null ? null : { offer_id: winner.winner, logic: winner.logic, score: winner.score },
    banner_render_ids: bannerRenderIds,
    unfilled_reason: unfilledReason,
    carriers_filtered: carriersFiltered,
    carriers_deduplicated: carriersDeduplicated,
    providers_requested: providersRequested,
    providers_responded: providersResponded,
    waterfall: waterfallTrace,
    bucket: bucketing.trace,
    send_only: sendOnlyOutcomes.map(
      (so): ExplainSendOnlyOutcome => ({
        offer_id: so.b.offer.public_id,
        provider_request_id: so.provider_request_id,
        accepted: so.outcome.accepted,
        reason: so.outcome.reason,
      }),
    ),
    fill_reason: leadSent !== null ? "lead_sent" : null,
    lead_sent: leadSent,
  });

  // Send-only (0068): what the live route books and reports, one per
  // accepted Offer (CPL books its fixed price, every type sends lead_sent).
  const sendOnlyAccepted: SendOnlyAcceptedLead[] = acceptedSendOnly.map((a) => ({
    offer_public_id: a.b.offer.public_id,
    offer_type: a.b.offer.offer_type,
    bid_value: a.bid_value,
    bid_currency: a.bid_currency,
    usd_bid: a.usd_bid,
    provider_request_id: a.provider_request_id,
    event: buildEvent("lead_sent", (e) => {
      fillOffer(e, a.b);
      stampAuctionIds(e, { auction_request_id: a.auction_request_id, provider_request_id: a.provider_request_id });
    }),
  }));


  return {
    status,
    http_status: 200,
    traffic_quality_flag: null,
    auction_instance_id: auctionInstanceId,
    auction_result_id: auctionResultId,
    auction_config_id: auctionConfigId,
    auction_request_id: auctionRequestId,
    banners_css: cssOut,
    banners_html: htmlOut,
    banners: renderedSlots,
    banner_render_ids: bannerRenderIds,
    carrier_impressions: impressions,
    impression_rows: impressionRows,
    // 04 §4.6: the REDACTED snapshot (session/traffic/offer-scoped macros of
    // the auction-level context — the SNAPSHOT_MACRO_KEYS whitelist; NO
    // computed keys; request-scoped values are re-derived at click).
    macro_context_snapshot: {
      ...redactedMacroSnapshot(baseContext.macros),
      // OWNER 2026-10-08: the visitor's Meta _fbp (cookie, shape-checked).
      ...(fbp !== "" ? { fbp } : {}),
    },
    ...(Object.keys(metaUserData).length > 0 ? { meta_user_data: metaUserData } : {}),
    events,
    explain: trace,
    result_log_row:
      redirectLog === null ? toResultLogRow(trace) : { ...toResultLogRow(trace), redirect_json: JSON.stringify(redirectLog) },
    provider_log_rows: providerLogRows,
    redirect: null,
    ...(redirectAfter !== undefined ? { redirect_after: redirectAfter } : {}),
    carriers_filtered: carriersFiltered,
    ...(sendOnlyAccepted.length > 0 ? { send_only_accepted: sendOnlyAccepted } : {}),
    ...(leadSent !== null ? { fill_reason: "lead_sent" as const } : {}),
    ...(bucketing.write !== null ? { bucket_write: bucketing.write } : {}),
    settings: resultSettings(settings),
    click_hide: clickHide,
  };
}

const EMPTY_RULE_SET: AuctionRuleSet = { offer_rules: [], carrier_rules: [], waterfalls: [], tier_show_rules: [] };

// F27: the Bucket placement of one run (see runAuction). PURE apart from the
// bundle it reads; the turn count and the visitor's share are saved by
// persistAuctionResult after the response (bucket_write), never here.
function placeInBucket(
  input: RunAuctionInput,
  ruleContext: Readonly<Record<string, unknown>>,
  visitorKey: string,
): {
  rules: AuctionRuleSet;
  in_share: boolean;
  trace: AuctionBucketTrace | null;
  write: BucketWrite | null;
  // #11: the share whose settings run (null = the auction's own settings).
  share: AuctionShare | null;
} {
  const bb = input.bundle.buckets;
  if (bb === undefined || bb.buckets.length === 0) {
    return {
      rules: {
        offer_rules: input.bundle.offer_rules,
        carrier_rules: input.bundle.carrier_rules,
        waterfalls: input.bundle.waterfalls ?? [],
        tier_show_rules: input.bundle.tier_show_rules ?? [],
      },
      in_share: false,
      trace: null,
      write: null,
      share: null,
    };
  }
  // #11 K3: the only Bucket is on, has no conditions and one share — a visitor
  // with nothing to choose. That share runs (in_share, so its waterfall covers
  // it), with no trace and nothing to remember: no pick, no turn, no
  // bucket_json, exactly like an auction without Buckets.
  const only = bb.buckets.length === 1 ? bb.buckets[0] : undefined;
  if (only !== undefined && only.enabled && (only.conditions === null || only.conditions.groups.length === 0) && only.shares.length === 1) {
    const share = only.shares[0]!;
    return { rules: bb.share_rules[String(share.id)] ?? EMPTY_RULE_SET, in_share: true, trace: null, write: null, share };
  }
  // The earlier share is only this visitor's when it was read for this key.
  const stored = bb.visitor_key !== "" && bb.visitor_key === visitorKey ? bb.stored_pick : null;
  const decision: BucketDecision | null = decideBucket({
    buckets: bb.buckets,
    context: ruleContext,
    visitorKey,
    counts: bb.counts,
    stored,
    forcedBucketPublicId: input.bucket_choice?.bucket ?? null,
    forcedSharePublicId: input.bucket_choice?.share ?? null,
  });
  const checked = sortBuckets(bb.buckets).map((b) => ({
    bucket_id: b.public_id,
    name: b.name,
    enabled: b.enabled,
    matched: b.enabled && b.shares.length > 0 && conditionsMatch(b.conditions, ruleContext),
  }));
  if (decision === null) {
    return {
      rules: EMPTY_RULE_SET,
      in_share: true,
      trace: {
        matched: false,
        bucket_id: null,
        bucket_name: null,
        bucket_revision: null,
        share_id: null,
        share_name: null,
        share_pct: null,
        source: null,
        share_count_before: null,
        buckets_checked: checked,
      },
      write: null,
      share: null,
    };
  }
  const record: BucketLogRecord = bucketLogRecord(decision);
  const write: BucketWrite | null =
    decision.source === "forced" || decision.source === "memory"
      ? null
      : {
          auction_id: input.bundle.auction.id,
          visitor_key: visitorKey,
          bucket_id: decision.bucket.id,
          bucket_revision: decision.bucket.revision,
          share_id: decision.share.id,
          count: decision.counted,
        };
  return {
    rules: bb.share_rules[String(decision.share.id)] ?? EMPTY_RULE_SET,
    in_share: true,
    trace: {
      matched: true,
      bucket_id: record.bucket_id,
      bucket_name: record.bucket_name,
      bucket_revision: record.bucket_revision,
      share_id: record.share_id,
      share_name: record.share_name,
      share_pct: record.share_pct,
      source: record.source,
      share_count_before: record.share_count_before,
      buckets_checked: checked,
    },
    write,
    share: decision.share,
  };
}

// ---------------------------------------------------------------------------
// persistAuctionResult -- the S19 step-14/S28 non-blocking writes (RED LINE 1)
// ---------------------------------------------------------------------------
//
// Called ONLY for a non-dry run (dryRun writes nothing -- OQ-10) and ONLY when
// status is not "tampered" (a tampered request books no revenue/writes -- RED
// LINE 2). The caller registers this on ctx.waitUntil so it never blocks the
// response; every statement is individually try/caught so one write failure
// (fail-open, S28) never breaks the auction response or the sibling writes.
//
// RED LINE 1: for each provider row, the FULL unredacted `debug_record` (secret
// in clear) is AES-GCM encrypted into KV (lg-debug:<id>, 72h TTL) and ONLY the
// opaque debug_ref is stored on the D1 row. Absent LEADGEN_DEBUG_ENCRYPTION_KEY
// => NO blob + NULL debug_ref. The debug_record NEVER binds to a D1 column -- the
// redacted_* columns (secrets masked, PII hashed) are all that reach D1.
export async function persistAuctionResult(
  env: Env,
  result: RunAuctionResult,
): Promise<void> {
  const encryptionSecret = readEnvSecret(env, DEBUG_ENCRYPTION_SECRET_NAME);

  // F27 Buckets: count this visitor in their share and remember the share for
  // a reload — FIRST, so the next visitor's turn sees it as soon as possible.
  // After the response (ctx.waitUntil), never on the visitor's wait; one
  // round trip; fail-open like every write here (a lost count only makes the
  // next visitor's turn slightly less exact).
  const bw = result.bucket_write;
  if (bw !== undefined) {
    const now = Math.floor(Date.now() / 1000);
    const writes: D1PreparedStatement[] = [];
    if (bw.visitor_key !== "") {
      writes.push(
        env.DB.prepare(
          `INSERT INTO leadgen_auction_share_picks
             (auction_id, visitor_key, bucket_id, bucket_revision, share_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(auction_id, visitor_key) DO UPDATE SET
             bucket_id = excluded.bucket_id,
             bucket_revision = excluded.bucket_revision,
             share_id = excluded.share_id,
             created_at = excluded.created_at`,
        ).bind(bw.auction_id, bw.visitor_key, bw.bucket_id, bw.bucket_revision, bw.share_id, now),
      );
    }
    if (bw.count) {
      writes.push(
        env.DB.prepare(
          `INSERT INTO leadgen_auction_share_turns (share_id, bucket_revision, visitors)
           VALUES (?, ?, 1)
           ON CONFLICT(share_id, bucket_revision) DO UPDATE SET visitors = visitors + 1`,
        ).bind(bw.share_id, bw.bucket_revision),
      );
    }
    if (writes.length > 0) {
      try {
        await env.DB.batch(writes);
      } catch {
        // fail-open (S28).
      }
    }
  }

  // Provider request log rows + encrypted debug blob.
  for (const row of result.provider_log_rows) {
    let debugRef: string | null = null;
    if (encryptionSecret !== undefined) {
      try {
        const ref = `${DEBUG_REF_PREFIX}${randomHex(16)}`;
        const blob = JSON.stringify({ ...(typeof row.debug_record === "object" && row.debug_record !== null ? row.debug_record : { debug: row.debug_record }), created_at: new Date().toISOString() });
        await env.CACHE.put(ref, await encryptDebugBlob(encryptionSecret, blob), { expirationTtl: DEBUG_BLOB_TTL_SECONDS });
        debugRef = ref;
      } catch {
        debugRef = null; // best-effort blob; the redacted row still lands
      }
    }
    try {
      await env.DB.prepare(
        `INSERT INTO leadgen_provider_request_log
           (auction_instance_id, auction_request_id, provider_request_id, offer_public_id,
            placement_public_id, carrier_parse_version, environment, status_code, latency_ms,
            request_headers_redacted_json, request_payload_redacted_json, response_redacted_json,
            parsed_carriers_json, debug_ref, provider_error_reason, error_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          row.auction_instance_id,
          row.auction_request_id,
          row.provider_request_id,
          row.offer_public_id,
          row.placement_public_id,
          row.carrier_parse_version,
          row.environment,
          row.status_code,
          row.latency_ms,
          row.request_headers_redacted_json,
          row.request_payload_redacted_json,
          row.response_redacted_json,
          row.parsed_carriers_json,
          debugRef,
          row.provider_error_reason,
          row.error_text,
        )
        .run();
    } catch {
      // fail-open (S28): a provider-log write failure never breaks the response.
    }
    // OWNER 2026-09-03: refresh the DURABLE eligibility verdict (migration
    // 0057) from this LIVE call, so an Offer that is demonstrably answering
    // never decays into `test_untested` and empties the funnel — the class of
    // outage his blank results page was.
    // X11 (OWNER 2026-11-05, decision 1): a live call only ever refreshes
    // 'passed'. A 2xx writes 'passed' (source 'auction'); ANY other status
    // code writes NOTHING to the Offer. It used to write 'failed', and the
    // step-5.5 gate then never called the Provider again — one visitor's bad
    // answer switched "QuinStreetHome" off for every visitor, with no way
    // back. Only an operator's Test may block an Offer. The request-log row
    // above still records every answer with its status code, exactly as
    // before. A transport error (status_code null) writes nothing, as before.
    // X11 review 1: the 'passed' write also skips an Offer whose status is a
    // 'failed' that blocks — any source but 'auction': 'test', or NULL, which
    // the gate treats the same way (the WHERE below mirrors validation.ts
    // effectiveLeadgenTestStatus exactly). Without this, a live call already
    // in flight when the operator's Production Test failed could land a moment
    // later and write 'passed' over it, silently unblocking an Offer the
    // operator just watched fail. Only a Production Test can lift an
    // operator's failure. A 'failed' left by a live call before X11 (source
    // 'auction') is still rewritten to 'passed'. The check sits in the UPDATE
    // itself, so there is no read-then-write gap.
    // Fail-open on the same S28 grounds as the log row above.
    const liveStatus = row.status_code;
    if (liveStatus !== null && liveStatus !== undefined && liveStatus >= 200 && liveStatus < 300) {
      try {
        await env.DB.prepare(
          `UPDATE leadgen_offers SET last_test_status = 'passed', last_test_at = ?, last_test_source = 'auction'
            WHERE public_id = ?
              AND NOT (COALESCE(last_test_status, '') = 'failed' AND COALESCE(last_test_source, '') <> 'auction')`,
        )
          .bind(Math.floor(Date.now() / 1000), row.offer_public_id)
          .run();
      } catch {
        // never breaks the auction response
      }
    }
  }

  // The 1:1 auction result log (explainability) + the 04 §4.6 REDACTED macro
  // snapshot (migration 0040 `macro_context_json`: session/traffic/offer-
  // scoped macros ONLY — the engine's redactedMacroSnapshot whitelist
  // guarantees no raw ip/ua/request-scoped value can reach this column).
  // NULL result_log_row => nothing to persist (tampered).
  const log = result.result_log_row;
  if (log !== null) {
    // 0062: waterfall_json is written only when a waterfall ran, so a database
    // that predates the migration keeps logging every normal auction.
    const waterfallCol = log.waterfall_json !== null ? ", waterfall_json" : "";
    const waterfallMark = log.waterfall_json !== null ? ", ?" : "";
    const waterfallBind = log.waterfall_json !== null ? [log.waterfall_json] : [];
    // F11 (0066): the same rule for redirect_json — written only when an
    // "After the offer is shown" rule matched first.
    const redirectCol = log.redirect_json !== undefined ? ", redirect_json" : "";
    const redirectMark = log.redirect_json !== undefined ? ", ?" : "";
    const redirectBind = log.redirect_json !== undefined ? [log.redirect_json] : [];
    // F27 (0084): bucket_json (an Auction with Buckets) and timing_json (set
    // by every results request) — written only when present. timing_json is
    // on every row, so if the row can't be written with them (a database
    // that predates 0084, e.g. code live a moment before its migration) it is
    // written again without them: the log row itself is never lost to F27.
    // #13 (0094): bot_score rides the same list, only when known (unknown adds no column).
    const f27Cols: string[] = [];
    const f27Bind: unknown[] = [];
    if (log.bucket_json !== undefined) {
      f27Cols.push("bucket_json");
      f27Bind.push(log.bucket_json);
    }
    if (log.timing_json !== undefined) {
      f27Cols.push("timing_json");
      f27Bind.push(log.timing_json);
    }
    if (log.bot_score !== undefined) { f27Cols.push("bot_score"); f27Bind.push(log.bot_score); }
    const insertLog = (withF27: boolean) => {
      const cols = withF27 ? f27Cols : [];
      return env.DB.prepare(
        `INSERT INTO leadgen_auction_result_log
           (auction_instance_id, auction_result_id, auction_config_id, session_id,
            funnel_attempt_id, funnel_id, funnel_variant_id, banner_render_ids_json,
            offers_considered_json, offers_excluded_json, carriers_shown_json, winner_json, unfilled_reason,
            macro_context_json${waterfallCol}${redirectCol}${cols.map((c) => `, ${c}`).join("")})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${waterfallMark}${redirectMark}${cols.map(() => ", ?").join("")})`,
      )
        .bind(
          log.auction_instance_id,
          log.auction_result_id,
          log.auction_config_id,
          log.session_id,
          log.funnel_attempt_id,
          log.funnel_id,
          log.funnel_variant_id,
          log.banner_render_ids_json,
          log.offers_considered_json,
          log.offers_excluded_json,
          log.carriers_shown_json,
          log.winner_json,
          log.unfilled_reason,
          JSON.stringify({
            ...result.macro_context_snapshot,
            // OWNER 2026-10-08: hashed Meta user_data for the server-side
            // Meta event (SHA-256 values only — never plain contact data).
            ...(result.meta_user_data !== undefined && Object.keys(result.meta_user_data).length > 0
              ? { meta_user_data: result.meta_user_data }
              : {}),
          }),
          ...waterfallBind,
          ...redirectBind,
          ...(withF27 ? f27Bind : []),
        )
        .run();
    };
    try {
      try {
        await insertLog(true);
      } catch (err) {
        if (f27Cols.length === 0) throw err;
        await insertLog(false);
      }
    } catch {
      // fail-open (S28).
    }
  }
}
