import { creation } from "./create-once";
// LeadGen admin JSON API — the contract 03 §8.2 **Auction** block (Phase 9
// Stage B). Configures auctions; it does NOT run them — the §19 `/lg/auction`
// runtime + provider fetch + explainability is Phase 10. `/auctions/:id/simulate`
// is therefore a documented P10 SEAM (501) here.
//
// Consumes Stage-A engine modules verbatim (never modifies them): the
// `conditionsHash` canonical hash (auction-rules.ts) for the §21.4
// `conditions_hash` column, and `validateBannerFieldMap` (banner-default/
// styles.ts) so an automatic banner map may reference ONLY canonical Carrier
// fields (07 §20). Shared handler plumbing (paging, dual-id, JSON parsing,
// date range) is reused from offers-handlers.ts — single copy, per 03 §8.1/§8.5.
//
// Enum const arrays are LOCAL here (mirroring offers-handlers' local
// LEADGEN_OFFER_STATUSES + validation.ts' LEADGEN_* arrays), typed `satisfies
// readonly Leadgen*[]` with a compile-time completeness assertion so they can
// never drift from the db-types CHECK-derived unions. db-types stays purely
// declarative (its stated convention) — no runtime arrays added there. Parsed
// carrier_match_json / field_map_json reuse the Stage-A `LeadgenCarrierMatch`
// (auction-rules.ts) / `LeadgenBannerFieldMap` (banner-default/styles.ts).

import { bannerTag, offersTag, rowUnchanged, ruleTag, sentRule, settingsTag, takeSent, takeSettings, unchanged, withTag } from "./auction-tags";
import { sampleAnswerComputed, sampleAnswerComputedByOffer, sampleVehicleAnswers } from "../../leadgen/sample-computed";
import { mintPublicId } from "../../leadgen/ids";
import { capExceeded, effectiveCountBy, readCapStatus, type LeadgenCapOffer } from "../../leadgen/caps";
import { conditionsHash, orGroupConditionError, parseWaterfallTiers } from "../../leadgen/auction-rules";
import { ruleClockConditionError } from "../../leadgen/computed";
import type { LeadgenCarrierMatch } from "../../leadgen/auction-rules";
import {
  effectiveLeadgenTestStatus,
  evaluateDynamicOffersEligibility,
  type LeadgenOfferTestStatus,
} from "../../leadgen/validation";
import { resolveAllowedOutboundSecretReference } from "../../env";
import { offerApiTokenSealed } from "../../leadgen/offer-api-token";
import { attachVehicleAnswers, buildPayload } from "../../leadgen/payload";
import { redactPii, REDACTED_VALUE } from "../../leadgen/redact";
import { readAnswerBindings } from "../../leadgen/answer-bindings";
import { buildLeadgenRuntimeContext } from "../../leadgen/runtime-context";
import { validateBannerFieldMap } from "../../public/leadgen/designs/banner-default/styles";
import { loadAuctionBundle, runAuction } from "../../public/leadgen/auction/engine";
import type { AuctionShareSettings } from "../../leadgen/auction-buckets";
import { isSendOnlyOffer, sendOnlyReasonLabel } from "../../leadgen/send-only";
import type { FunnelAssignment, ResolvedActivatedFunnel } from "../../public/leadgen/resolver";
import { buildWhereClause, type FilterCondition } from "../query-filters";
import {
  auctionClickScriptBump,
  commitLeadgenContentChange,
  competesAtFixedPrice,
  buildPaging,
  escapeLike,
  idSelector,
  parseDateRange,
  parseJsonColumn,
  parsePaging,
  readJsonBody,
  recomputeAuctionTypes,
  type AdminContext,
} from "./offers-handlers";
import type {
  LeadgenAuctionApi,
  LeadgenAuctionBannerRow,
  LeadgenAuctionRow,
  LeadgenOfferRow,
  LeadgenAuctionRuleAction,
  LeadgenAuctionRuleApi,
  LeadgenAuctionRuleRow,
  LeadgenAuctionStatus,
  LeadgenAuctionType,
  LeadgenBackfillMode,
  LeadgenBackfillTrigger,
  LeadgenBannerMode,
  LeadgenConditionOp,
  LeadgenFloorType,
  LeadgenFunnelRow,
  LeadgenFunnelVariantRow,
  LeadgenQuoteRow,
  LeadgenSiteQuoteRow,
  LeadgenMultiOfferMode,
  LeadgenApiTokenPlacement,
  LeadgenRenderMode,
  LeadgenRemovalScope,
  LeadgenRequestExecutionMode,
  LeadgenRuleAction,
  LeadgenRuleConditionGroup,
  LeadgenRuleConditions,
  LeadgenRuleLevel,
  LeadgenWaterfallTier,
  LeadgenWinnerLogic,
} from "./db-types";

// ---------------------------------------------------------------------------
// Enum const arrays (DDL 0036 CHECK constraints) — local, drift-proof
// ---------------------------------------------------------------------------

const AUCTION_TYPES = ["static", "dynamic"] as const satisfies readonly LeadgenAuctionType[];
const WINNER_LOGICS = ["highest_bid", "average_bid", "sum_bids"] as const satisfies readonly LeadgenWinnerLogic[];
const FLOOR_TYPES = ["percentage_of_max", "absolute_bid"] as const satisfies readonly LeadgenFloorType[];
const MULTI_OFFER_MODES = ["disabled", "enabled", "enabled_unique"] as const satisfies readonly LeadgenMultiOfferMode[];
const RENDER_MODES = ["all_at_once", "progressive"] as const satisfies readonly LeadgenRenderMode[];
const BACKFILL_MODES = ["disabled", "enabled", "enabled_unique"] as const satisfies readonly LeadgenBackfillMode[];
const BACKFILL_TRIGGERS = ["on_slot_exhaustion", "on_click", "on_dismiss"] as const satisfies readonly LeadgenBackfillTrigger[];
const REMOVAL_SCOPES = ["offer", "carrier"] as const satisfies readonly LeadgenRemovalScope[];
const AUCTION_STATUSES = ["active", "paused", "archived"] as const satisfies readonly LeadgenAuctionStatus[];
const RULE_LEVELS = ["offer", "carrier", "tier"] as const satisfies readonly LeadgenRuleLevel[];
const RULE_ACTIONS = ["include_only", "exclude", "allow_list", "block_list", "waterfall"] as const satisfies readonly LeadgenAuctionRuleAction[];
// 0062 waterfall bounds: enough for any realistic path, small enough to read.
const WATERFALL_MAX_TIERS = 10;
const WATERFALL_MAX_OFFERS_PER_TIER = 20;
const BANNER_MODES = ["manual", "automatic"] as const satisfies readonly LeadgenBannerMode[];
const CONDITION_OPS = ["eq", "neq", "gt", "lt", "gte", "lte", "range", "in", "not_in"] as const satisfies readonly LeadgenConditionOp[];

// Compile-time completeness: each array must cover its FULL union (satisfies
// only proves membership, not exhaustiveness). Fails the build if a CHECK enum
// gains a member the array is missing — the banner-default `_IsComplete` idiom.
type _Assert<T extends true> = T;
type _Complete<Union, Arr extends readonly Union[]> = [Union] extends [Arr[number]] ? true : false;
type _EnumsComplete = _Assert<
  _Complete<LeadgenAuctionType, typeof AUCTION_TYPES> &
    _Complete<LeadgenWinnerLogic, typeof WINNER_LOGICS> &
    _Complete<LeadgenFloorType, typeof FLOOR_TYPES> &
    _Complete<LeadgenMultiOfferMode, typeof MULTI_OFFER_MODES> &
    _Complete<LeadgenRenderMode, typeof RENDER_MODES> &
    _Complete<LeadgenBackfillMode, typeof BACKFILL_MODES> &
    _Complete<LeadgenBackfillTrigger, typeof BACKFILL_TRIGGERS> &
    _Complete<LeadgenRemovalScope, typeof REMOVAL_SCOPES> &
    _Complete<LeadgenAuctionStatus, typeof AUCTION_STATUSES> &
    _Complete<LeadgenRuleLevel, typeof RULE_LEVELS> &
    _Complete<LeadgenAuctionRuleAction, typeof RULE_ACTIONS> &
    _Complete<LeadgenBannerMode, typeof BANNER_MODES> &
    _Complete<LeadgenConditionOp, typeof CONDITION_OPS>
>;
const _enumsComplete: _EnumsComplete = true;
void _enumsComplete;

// ---------------------------------------------------------------------------
// small local helpers (the offers/quotes/sections private idiom)
// ---------------------------------------------------------------------------

type FieldErrors = Record<string, string>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function asToggle(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === 1) return true;
  if (value === 0) return false;
  return null;
}

// Sentinel-free integer-id parse: a positive integer, or null (absent/cleared),
// or the INVALID symbol (a present-but-malformed value → a clean 400).
const INVALID = Symbol("invalid-int");
function asIntId(value: unknown): number | null | typeof INVALID {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const n = parseInt(value.trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : INVALID;
  }
  return INVALID;
}

function asFiniteNumber(value: unknown): number | typeof INVALID {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return INVALID;
}

// D1 100-binding safety: chunk IN(?) reads at 80 (d1-database-safety rule).
function chunk<T>(items: readonly T[], size = 80): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function jsonStringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.trim() === "" ? null : value;
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Row resolution + Row→API mapping (03 §8.5)
// ---------------------------------------------------------------------------

export async function resolveAuctionRow(
  db: D1Database,
  idParam: string,
): Promise<LeadgenAuctionRow | null> {
  const selector = idSelector("auction", idParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_auctions WHERE id = ? LIMIT 1"
      : "SELECT * FROM leadgen_auctions WHERE public_id = ? LIMIT 1";
  const row = await db.prepare(sql).bind(selector.value).first<LeadgenAuctionRow>();
  return row ?? null;
}

// 03 §8.5: INTEGER bools → boolean, banner_config_json → parsed. Exported so
// router.ts maps auction rows through the single canonical mapper.
export function auctionRowToApi(row: LeadgenAuctionRow): LeadgenAuctionApi {
  const settings = parseJsonColumn(row.dyn_settings_json ?? null);
  return {
    ...row,
    ...(isRecord(settings) && settings.dynamic_cards === true && { dynamic_cards: true }),
    mixed_payout_warn: row.mixed_payout_warn !== 0,
    surface_static_bid_offers: row.surface_static_bid_offers !== 0,
    remove_clicked_offers: row.remove_clicked_offers !== 0,
    banner_config_json: parseJsonColumn(row.banner_config_json),
  };
}

function auctionRuleRowToApi(row: LeadgenAuctionRuleRow): LeadgenAuctionRuleApi {
  const { tiers_json: tiersJson, ...rest } = row;
  return {
    ...rest,
    conditions_json: (parseJsonColumn(row.conditions_json) as LeadgenRuleConditions | null) ?? { groups: [] },
    carrier_match_json: parseJsonColumn(row.carrier_match_json),
    strictly_override: row.strictly_override !== 0,
    enabled: row.enabled !== 0,
    traffic_share_pct: typeof row.traffic_share_pct === "number" ? row.traffic_share_pct : null,
    tiers: row.action === "waterfall" || row.rule_level === "tier" ? parseWaterfallTiers(tiersJson) : null,
  };
}

// ---------------------------------------------------------------------------
// §18.1 settings validation — shared by POST (create) + PATCH (merge)
// ---------------------------------------------------------------------------

interface AuctionSettings {
  dynamic_cards?: boolean;
  auction_type: LeadgenAuctionType;
  banner_design_id: string;
  winner_logic: LeadgenWinnerLogic;
  floor_type: LeadgenFloorType;
  floor_value: number;
  mixed_payout_warn: number;
  multi_offer: LeadgenMultiOfferMode;
  surface_static_bid_offers: number;
  banner_slots_count: number;
  max_carriers_per_offer: number;
  max_total_carriers: number;
  render_mode: LeadgenRenderMode;
  backfill: LeadgenBackfillMode;
  backfill_source_offer_id: number | null;
  backfill_trigger: LeadgenBackfillTrigger;
  remove_clicked_offers: number;
  removal_scope: LeadgenRemovalScope;
  timeout_ms: number;
  carrier_normalization_version: number;
  banner_config_json: string | null;
  status: LeadgenAuctionStatus;
}

// Merge the §18.1 settings over a baseline (create → DDL defaults; patch →
// the existing row). Every provided field is validated against the DDL CHECK
// (enums) / grammar (numerics with `??` defaults, never `||`, so 0 is honored).
// The enum / integer / toggle readers both setting validators use (the
// auction's §18.1 settings and, #11, a Bucket share's settings).
function settingReaders(body: Record<string, unknown>, errors: FieldErrors) {
  const enumField = <T extends string>(
    key: string,
    allowed: readonly T[],
    assign: (val: T) => void,
  ): void => {
    if (body[key] === undefined) return;
    const raw = body[key];
    if (typeof raw !== "string" || !(allowed as readonly string[]).includes(raw)) {
      errors[key] = `${key} must be one of ${allowed.join("|")}`;
      return;
    }
    assign(raw as T);
  };

  const intField = (key: string, assign: (val: number) => void, min = 0, refusal = `${key} must be an integer >= ${min}`): void => {
    if (body[key] === undefined) return;
    const raw = body[key];
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < min) {
      errors[key] = refusal;
      return;
    }
    assign(raw);
  };

  const toggleField = (key: string, assign: (val: number) => void): void => {
    if (body[key] === undefined) return;
    const t = asToggle(body[key]);
    if (t === null) errors[key] = `${key} must be a boolean`;
    else assign(t ? 1 : 0);
  };
  return { enumField, intField, toggleField };
}

function buildAuctionSettings(
  body: Record<string, unknown>,
  base: AuctionSettings,
): { errors: FieldErrors; value: AuctionSettings } {
  const errors: FieldErrors = {};
  const v: AuctionSettings = { ...base };
  const { enumField, intField, toggleField } = settingReaders(body, errors);

  enumField("auction_type", AUCTION_TYPES, (val) => (v.auction_type = val));
  enumField("winner_logic", WINNER_LOGICS, (val) => (v.winner_logic = val));
  enumField("floor_type", FLOOR_TYPES, (val) => (v.floor_type = val));
  enumField("multi_offer", MULTI_OFFER_MODES, (val) => (v.multi_offer = val));
  enumField("render_mode", RENDER_MODES, (val) => (v.render_mode = val));
  enumField("backfill", BACKFILL_MODES, (val) => (v.backfill = val));
  enumField("backfill_trigger", BACKFILL_TRIGGERS, (val) => (v.backfill_trigger = val));
  enumField("removal_scope", REMOVAL_SCOPES, (val) => (v.removal_scope = val));
  enumField("status", AUCTION_STATUSES, (val) => (v.status = val));

  if (body["banner_design_id"] !== undefined) {
    v.banner_design_id = trimmedString(body["banner_design_id"]) ?? "default"; // §14.1 blank → default
  }

  if (body["floor_value"] !== undefined) {
    const n = asFiniteNumber(body["floor_value"]);
    if (n === INVALID || n < 0) errors["floor_value"] = "floor_value must be a non-negative number";
    else v.floor_value = n;
  }

  intField("banner_slots_count", (n) => (v.banner_slots_count = n), 0);
  intField("max_carriers_per_offer", (n) => (v.max_carriers_per_offer = n), 0);
  intField("max_total_carriers", (n) => (v.max_total_carriers = n), 0);
  intField("timeout_ms", (n) => (v.timeout_ms = n), 0);
  if (v.timeout_ms > 30000) errors["timeout_ms"] = waitMessage;
  intField("carrier_normalization_version", (n) => (v.carrier_normalization_version = n), 1, "The card matching version must be a whole number, 1 or more.");

  toggleField("dynamic_cards", (n) => (v.dynamic_cards = n === 1));
  toggleField("mixed_payout_warn", (n) => (v.mixed_payout_warn = n));
  toggleField("surface_static_bid_offers", (n) => (v.surface_static_bid_offers = n));
  toggleField("remove_clicked_offers", (n) => (v.remove_clicked_offers = n));

  if (body["backfill_source_offer_id"] !== undefined) {
    const parsed = asIntId(body["backfill_source_offer_id"]);
    if (parsed === INVALID) errors["backfill_source_offer_id"] = "backfill_source_offer_id must be an integer id";
    else v.backfill_source_offer_id = parsed;
  }

  if (body["banner_config_json"] !== undefined) {
    const raw = body["banner_config_json"];
    if (raw === null) v.banner_config_json = null;
    else if (isRecord(raw)) v.banner_config_json = JSON.stringify(raw);
    else if (typeof raw === "string") v.banner_config_json = jsonStringOrNull(raw);
    else errors["banner_config_json"] = "banner_config_json must be an object";
  }

  return { errors, value: v };
}

const DEFAULT_SETTINGS: AuctionSettings = {
  auction_type: "static",
  banner_design_id: "default",
  winner_logic: "highest_bid",
  floor_type: "percentage_of_max",
  floor_value: 10,
  mixed_payout_warn: 1,
  multi_offer: "disabled",
  surface_static_bid_offers: 1,
  banner_slots_count: 5,
  max_carriers_per_offer: 3,
  max_total_carriers: 10,
  render_mode: "all_at_once",
  backfill: "disabled",
  backfill_source_offer_id: null,
  backfill_trigger: "on_slot_exhaustion",
  remove_clicked_offers: 0,
  removal_scope: "offer",
  timeout_ms: 2500,
  carrier_normalization_version: 1,
  banner_config_json: null,
  status: "active",
};

export { asIntId, buildAuctionSettings, DEFAULT_SETTINGS, trimmedString };

// #11 (K8): a new Bucket's first share runs as a new auction did: the create
// defaults above. In both counters 0 means "No limit".
export function defaultShareSettings(): AuctionShareSettings {
  const d = DEFAULT_SETTINGS;
  return {
    timeout_ms: d.timeout_ms,
    winner_logic: d.winner_logic,
    floor_type: d.floor_type,
    floor_value: d.floor_value,
    floor_counts: "all",
    mixed_payout_warn: d.mixed_payout_warn ? 1 : 0,
    multi_offer: d.multi_offer,
    surface_static_bid_offers: d.surface_static_bid_offers ? 1 : 0,
    show_at_most: Math.min(d.banner_slots_count, d.max_total_carriers),
    per_offer_at_most: d.max_carriers_per_offer,
    backfill: d.backfill,
    backfill_trigger: d.backfill_trigger,
    backfill_source_offer_id: d.backfill_source_offer_id,
  };
}

export const SHARE_SETTING_KEYS = [
  "timeout_ms", "winner_logic", "floor_type", "floor_value", "floor_counts", "mixed_payout_warn", "multi_offer",
  "surface_static_bid_offers", "show_at_most", "per_offer_at_most", "backfill", "backfill_trigger", "backfill_source_offer_id",
] as const satisfies readonly (keyof AuctionShareSettings)[];

const FLOOR_COUNTS = ["all", "bidding"] as const satisfies readonly AuctionShareSettings["floor_counts"][];
const SHARE_BACKFILL_TRIGGERS = [...BACKFILL_TRIGGERS, "on_nothing_left"] as const satisfies readonly AuctionShareSettings["backfill_trigger"][];
export const FILL_NEEDS_A_NUMBER = "Fill needs a number in Show at most.";

// #11 (C1): a share's settings, merged over `base`, with the auction
// validator's allowed values plus floor_counts and on_nothing_left. Keys are
// the column names; unknown keys are ignored.
export function buildShareSettings(
  raw: unknown,
  base: AuctionShareSettings,
): { errors: FieldErrors; value: AuctionShareSettings } {
  const errors: FieldErrors = {};
  const v: AuctionShareSettings = { ...base };
  if (raw === undefined || raw === null) return { errors, value: v };
  if (!isRecord(raw)) return { errors: { settings: "settings must be an object" }, value: v };
  const { enumField, intField, toggleField } = settingReaders(raw, errors);
  enumField("winner_logic", WINNER_LOGICS, (val) => (v.winner_logic = val));
  enumField("floor_type", FLOOR_TYPES, (val) => (v.floor_type = val));
  enumField("floor_counts", FLOOR_COUNTS, (val) => (v.floor_counts = val));
  enumField("multi_offer", MULTI_OFFER_MODES, (val) => (v.multi_offer = val));
  enumField("backfill", BACKFILL_MODES, (val) => (v.backfill = val));
  enumField("backfill_trigger", SHARE_BACKFILL_TRIGGERS, (val) => (v.backfill_trigger = val));
  intField("timeout_ms", (n) => (v.timeout_ms = n), 0);
  if (v.timeout_ms > 30000) errors["timeout_ms"] = waitMessage;
  intField("show_at_most", (n) => (v.show_at_most = n), 0);
  intField("per_offer_at_most", (n) => (v.per_offer_at_most = n), 0);
  toggleField("mixed_payout_warn", (n) => (v.mixed_payout_warn = n === 1 ? 1 : 0));
  toggleField("surface_static_bid_offers", (n) => (v.surface_static_bid_offers = n === 1 ? 1 : 0));
  if (raw["floor_value"] !== undefined) {
    const n = asFiniteNumber(raw["floor_value"]);
    if (n === INVALID || n < 0) errors["floor_value"] = "floor_value must be a non-negative number";
    else v.floor_value = n;
  }
  if (raw["backfill_source_offer_id"] !== undefined) {
    const parsed = asIntId(raw["backfill_source_offer_id"]);
    if (parsed === INVALID) errors["backfill_source_offer_id"] = "backfill_source_offer_id must be an integer id";
    else v.backfill_source_offer_id = parsed;
  }
  if (errors["show_at_most"] === undefined && v.backfill !== "disabled" && v.show_at_most === 0 && v.backfill_trigger !== "on_nothing_left") {
    errors["show_at_most"] = FILL_NEEDS_A_NUMBER;
  }
  return { errors, value: v };
}

// One share row's INSERT with every setting (#11, 0097). The share's Bucket is
// given by its row id, or by its public id when it is inserted in the same batch.
export function insertShareStatement(
  db: D1Database,
  share: { public_id: string; name: string; share_pct: number; position: number; settings: AuctionShareSettings },
  bucket: { id: number } | { public_id: string },
  now: number,
): D1PreparedStatement {
  const columns = SHARE_SETTING_KEYS.join(", ");
  const marks = SHARE_SETTING_KEYS.map(() => "?").join(", ");
  const values = SHARE_SETTING_KEYS.map((k) => share.settings[k]);
  return "id" in bucket
    ? db
        .prepare(`INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position, created_at, ${columns}) VALUES (?, ?, ?, ?, ?, ?, ${marks})`)
        .bind(share.public_id, bucket.id, share.name, share.share_pct, share.position, now, ...values)
    : db
        .prepare(
          `INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position, created_at, ${columns})
           SELECT ?, id, ?, ?, ?, ?, ${marks} FROM leadgen_auction_buckets WHERE public_id = ?`,
        )
        .bind(share.public_id, share.name, share.share_pct, share.position, now, ...values, bucket.public_id);
}

function rowToSettings(row: LeadgenAuctionRow): AuctionSettings {
  return {
    auction_type: row.auction_type,
    banner_design_id: row.banner_design_id,
    winner_logic: row.winner_logic,
    floor_type: row.floor_type,
    floor_value: row.floor_value,
    mixed_payout_warn: row.mixed_payout_warn,
    multi_offer: row.multi_offer,
    surface_static_bid_offers: row.surface_static_bid_offers,
    banner_slots_count: row.banner_slots_count,
    max_carriers_per_offer: row.max_carriers_per_offer,
    max_total_carriers: row.max_total_carriers,
    render_mode: row.render_mode,
    backfill: row.backfill,
    backfill_source_offer_id: row.backfill_source_offer_id,
    backfill_trigger: row.backfill_trigger,
    remove_clicked_offers: row.remove_clicked_offers,
    removal_scope: row.removal_scope,
    timeout_ms: row.timeout_ms,
    carrier_normalization_version: row.carrier_normalization_version,
    banner_config_json: row.banner_config_json,
    status: row.status,
  };
}

// FK existence for the optional attribution + backfill-source references — a
// clean 400 rather than a D1 constraint 500 on a dangling id.
export async function checkFkExists(db: D1Database, table: string, id: number): Promise<boolean> {
  const row = await db.prepare(`SELECT id FROM ${table} WHERE id = ? LIMIT 1`).bind(id).first<{ id: number }>();
  return row !== null;
}

// ---------------------------------------------------------------------------
// GET /auctions — list + §9.5 filters (search/quote/type/status) + participating
// count + quote attribution. §18.9 analytics hydrate after-paint (the P4–P8
// offers/quotes list idiom: list SQL carries CONFIG counts, analytics come from
// /auctions/:id/analytics).
// ---------------------------------------------------------------------------

type AuctionListRow = LeadgenAuctionRow & {
  quote_name: string | null;
  quote_public_id: string | null;
  participating_count: number;
};

export async function listAuctionsHandler(c: AdminContext): Promise<Response> {
  const search = c.req.query("search")?.trim() ?? "";
  const quote = c.req.query("quote")?.trim() ?? "";
  const type = c.req.query("type")?.trim() ?? "";
  const status = c.req.query("status")?.trim() ?? "";

  if (type !== "" && !(AUCTION_TYPES as readonly string[]).includes(type)) {
    return c.json({ error: "Validation failed", fields: { type: `type must be one of ${AUCTION_TYPES.join("|")}` } }, 400);
  }
  // X03 (owner 2026-11-18): the Auction LIST PAGE opens on "Active and paused"
  // (archived hidden). Two list-only values carry that without changing what
  // an absent status means for other callers (Section Studio's ?quote= lookup
  // and any script still expect "no status" = every Auction):
  //   active_paused → status IN ('active','paused');  all → no status filter.
  const LIST_STATUS_FILTERS: readonly string[] = [...AUCTION_STATUSES, "active_paused", "all"];
  if (status !== "" && !LIST_STATUS_FILTERS.includes(status)) {
    return c.json({ error: "Validation failed", fields: { status: `status must be one of ${LIST_STATUS_FILTERS.join("|")}` } }, 400);
  }
  const statusIsOne = status !== "" && status !== "all" && status !== "active_paused";

  // `quote` filter accepts a numeric quote id OR a quote public_id (lgq_).
  const quoteSelector = quote === "" ? null : idSelector("quote", quote);
  if (quote !== "" && quoteSelector === null) {
    return c.json({ error: "Validation failed", fields: { quote: "quote must be a quote id or public_id" } }, 400);
  }

  const like = `%${escapeLike(search)}%`;
  const filters: FilterCondition[] = [
    { when: search !== "", clause: "a.auction_name LIKE ? ESCAPE '\\'", params: [like] },
    { when: type !== "", clause: "a.auction_type = ?", params: [type] },
    { when: statusIsOne, clause: "a.status = ?", params: [status] },
    { when: status === "active_paused", clause: "a.status IN ('active','paused')", params: [] },
    {
      when: quoteSelector !== null && quoteSelector.column === "id",
      clause: "a.quote_id = ?",
      params: quoteSelector !== null && quoteSelector.column === "id" ? [quoteSelector.value as number] : [],
    },
    {
      when: quoteSelector !== null && quoteSelector.column === "public_id",
      clause: "a.quote_id = (SELECT id FROM leadgen_quotes WHERE public_id = ?)",
      params: quoteSelector !== null && quoteSelector.column === "public_id" ? [quoteSelector.value as string] : [],
    },
  ];
  const { clause, params } = buildWhereClause(filters);
  const { page, pageSize, offset } = parsePaging(c);

  const rows = await c.env.DB.prepare(
    `SELECT a.*, q.quote_name AS quote_name, q.public_id AS quote_public_id,
       (SELECT COUNT(*) FROM leadgen_auction_offers ao WHERE ao.auction_id = a.id) AS participating_count
     FROM leadgen_auctions a
     LEFT JOIN leadgen_quotes q ON q.id = a.quote_id
     WHERE ${clause} ORDER BY a.updated_at DESC, a.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, offset)
    .all<AuctionListRow>();
  const totalRow = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM leadgen_auctions a WHERE ${clause}`)
    .bind(...params)
    .first<{ n: number }>();
  const total = Number(totalRow?.n ?? 0);

  return c.json({
    items: (rows.results ?? []).map((row) => ({
      ...auctionRowToApi(row),
      quote_name: row.quote_name ?? null,
      quote_public_id: row.quote_public_id ?? null,
      participating_count: Number(row.participating_count ?? 0),
    })),
    paging: buildPaging(page, pageSize, total),
  });
}

// ---------------------------------------------------------------------------
// POST /auctions — create (§18.1 required auction_name + quote_id attribution)
// ---------------------------------------------------------------------------

export async function createAuctionHandler(c: AdminContext): Promise<Response> {
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  // #11 (C3, #283 review 11): the moved settings are ignored on create exactly as on save.
  stripMovedAuctionFields(body);
  const errors: FieldErrors = {};
  const auctionName = trimmedString(body["auction_name"]);
  if (auctionName === null) errors["auction_name"] = "auction_name is required";

  // §18.1: quote_id is the REQUIRED attribution.
  const quoteId = asIntId(body["quote_id"]);
  if (quoteId === INVALID || quoteId === null) errors["quote_id"] = "quote_id is required (integer id)";

  const { errors: settingsErrors, value } = buildAuctionSettings(body, DEFAULT_SETTINGS);
  Object.assign(errors, settingsErrors);

  // optional attribution refs
  let funnelId: number | null = null;
  if (body["funnel_id"] !== undefined) {
    const parsed = asIntId(body["funnel_id"]);
    if (parsed === INVALID) errors["funnel_id"] = "funnel_id must be an integer id";
    else funnelId = parsed;
  }
  let funnelVariantId: number | null = null;
  if (body["funnel_variant_id"] !== undefined) {
    const parsed = asIntId(body["funnel_variant_id"]);
    if (parsed === INVALID) errors["funnel_variant_id"] = "funnel_variant_id must be an integer id";
    else funnelVariantId = parsed;
  }

  if (Object.keys(errors).length > 0 || auctionName === null || quoteId === null || quoteId === INVALID) {
    return c.json({ error: "Validation failed", fields: errors }, 400);
  }

  // FK existence (clean 400, not a D1 500).
  if (!(await checkFkExists(c.env.DB, "leadgen_quotes", quoteId))) {
    return c.json({ error: "Validation failed", fields: { quote_id: `quote ${quoteId} does not exist` } }, 400);
  }
  if (funnelId !== null && !(await checkFkExists(c.env.DB, "leadgen_funnels", funnelId))) {
    return c.json({ error: "Validation failed", fields: { funnel_id: `funnel ${funnelId} does not exist` } }, 400);
  }
  if (funnelVariantId !== null && !(await checkFkExists(c.env.DB, "leadgen_funnel_variants", funnelVariantId))) {
    return c.json({ error: "Validation failed", fields: { funnel_variant_id: `funnel variant ${funnelVariantId} does not exist` } }, 400);
  }
  if (value.backfill_source_offer_id !== null && !(await checkFkExists(c.env.DB, "leadgen_offers", value.backfill_source_offer_id))) {
    return c.json({ error: "Validation failed", fields: { backfill_source_offer_id: `offer ${value.backfill_source_offer_id} does not exist` } }, 400);
  }

  const publicId = mintPublicId("auction");
  await c.env.DB.prepare(
    `INSERT INTO leadgen_auctions
       (public_id, auction_name, quote_id, funnel_id, funnel_variant_id, auction_type, banner_design_id,
        winner_logic, floor_type, floor_value, mixed_payout_warn, multi_offer, surface_static_bid_offers,
        banner_slots_count, max_carriers_per_offer, max_total_carriers, render_mode, backfill,
        backfill_source_offer_id, backfill_trigger, remove_clicked_offers, removal_scope, timeout_ms,
        carrier_normalization_version, banner_config_json, status${value.dynamic_cards ? ", dyn_settings_json" : ""})
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${value.dynamic_cards ? ", ?" : ""})`,
  )
    .bind(
      publicId, auctionName, quoteId, funnelId, funnelVariantId, value.auction_type, value.banner_design_id,
      value.winner_logic, value.floor_type, value.floor_value, value.mixed_payout_warn, value.multi_offer, value.surface_static_bid_offers,
      value.banner_slots_count, value.max_carriers_per_offer, value.max_total_carriers, value.render_mode, value.backfill,
      value.backfill_source_offer_id, value.backfill_trigger, value.remove_clicked_offers, value.removal_scope, value.timeout_ms,
      value.carrier_normalization_version, value.banner_config_json, value.status,
      ...(value.dynamic_cards ? [JSON.stringify({ dynamic_cards: true })] : []),
    )
    .run();

  const row = await c.env.DB.prepare("SELECT * FROM leadgen_auctions WHERE public_id = ? LIMIT 1").bind(publicId).first<LeadgenAuctionRow>();
  if (!row) return c.json({ error: "Insert failed" }, 500);
  await createEveryoneElse(c.env.DB, row.id);
  return c.json(auctionRowToApi(row), 201);
}

// #11 (C2): every auction ends with "Everyone else" (no conditions, on) and
// its one share "Everyone" at 100% with the create defaults, the shape
// migration 0097 gives the auctions that had no Bucket. Best effort: if it
// fails (a database before 0097), the auction is still created as before and
// runs with no Bucket, as every auction did before Buckets.
async function createEveryoneElse(db: D1Database, auctionId: number): Promise<void> {
  const bucketPublicId = mintPublicId("auction_bucket");
  const none: LeadgenRuleConditions = { groups: [] };
  const now = Math.floor(Date.now() / 1000);
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO leadgen_auction_buckets
             (public_id, auction_id, name, conditions_json, conditions_hash, position, enabled, revision, created_at, updated_at)
           VALUES (?, ?, 'Everyone else', ?, ?, 1, 1, 1, ?, ?)`,
        )
        .bind(bucketPublicId, auctionId, JSON.stringify(none), conditionsHash(none), now, now),
      insertShareStatement(
        db,
        { public_id: mintPublicId("auction_share"), name: "Everyone", share_pct: 100, position: 1, settings: defaultShareSettings() },
        { public_id: bucketPublicId },
        now,
      ),
    ]);
  } catch (err) {
    console.log(JSON.stringify({ event: "leadgen_auction_everyone_else_skipped", auction_id: auctionId, error: String(err) }));
  }
}

// ---------------------------------------------------------------------------
// GET /auctions/:id — detail
// ---------------------------------------------------------------------------

export async function getAuctionHandler(c: AdminContext): Promise<Response> {
  const row = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  return c.json(auctionRowToApi(row));
}

// ---------------------------------------------------------------------------
// PATCH /auctions/:id — honors every §18.1 setting + mixed_payout_warn + the
// attribution refs (merge-over-existing).
// ---------------------------------------------------------------------------

export const patchAuctionHandler = withTag(async (c, held) => {
  const row = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  // #11 (C3): who wins and how many cards show moved to the Bucket shares, and
  // the auction type is worked out from the offers (K2). An older client may
  // still send them: they are ignored, and a body with nothing else writes
  // nothing (not even updated_at).
  stripMovedAuctionFields(body);
  if (Object.keys(body).length === 0) return c.json(auctionRowToApi(row));

  const shown = held && await settingsTag(auctionRowToApi(row));
  // Archive and Reactivate confirm the auction shown, including its name.
  // Ordinary setting edits still compare only the fields they send.
  const statusAction = body["status"] !== undefined && Object.keys(body).length === 1;
  if (held && shown) {
    held.is(statusAction ? shown : takeSettings(held.tag, shown, body));
    // A truncated reply can leave the new tag here already. A retry needs no second update.
    if (statusAction && row.status === body["status"]) {
      c.header("ETag", takeSettings(held.tag, shown, body));
      return c.json(auctionRowToApi(row));
    }
  }

  const errors: FieldErrors = {};

  let clickBehavior: LeadgenAuctionRow["click_behavior"] | undefined;
  if (body["click_behavior"] !== undefined) {
    const raw = body["click_behavior"];
    if (raw !== "keep" && raw !== "new_tab_hide") errors["click_behavior"] = "click_behavior must be one of keep|new_tab_hide";
    else clickBehavior = raw;
  }

  let auctionName = row.auction_name;
  if (body["auction_name"] !== undefined) {
    const v = trimmedString(body["auction_name"]);
    if (v === null) errors["auction_name"] = "auction_name cannot be empty";
    else auctionName = v;
  }

  let quoteId = row.quote_id;
  if (body["quote_id"] !== undefined) {
    const parsed = asIntId(body["quote_id"]);
    if (parsed === INVALID || parsed === null) errors["quote_id"] = "quote_id must be an integer id";
    else quoteId = parsed;
  }
  let funnelId = row.funnel_id;
  if (body["funnel_id"] !== undefined) {
    const parsed = asIntId(body["funnel_id"]);
    if (parsed === INVALID) errors["funnel_id"] = "funnel_id must be an integer id";
    else funnelId = parsed;
  }
  let funnelVariantId = row.funnel_variant_id;
  if (body["funnel_variant_id"] !== undefined) {
    const parsed = asIntId(body["funnel_variant_id"]);
    if (parsed === INVALID) errors["funnel_variant_id"] = "funnel_variant_id must be an integer id";
    else funnelVariantId = parsed;
  }

  const { errors: settingsErrors, value } = buildAuctionSettings(body, rowToSettings(row));
  Object.assign(errors, settingsErrors);
  if (value.timeout_ms !== row.timeout_ms) {
    const wait = await checkWaterfallWait(c.env.DB, row.id, value.timeout_ms);
    if (wait) errors["timeout_ms"] = wait;
  }
  // The editor owns only this switch, never the other dynamic settings.
  let cardSettings: string | null | undefined;
  if (value.dynamic_cards !== undefined) {
    const settings = row.dyn_settings_json == null ? {} : parseJsonColumn(row.dyn_settings_json);
    if (!isRecord(settings)) {
      errors.dynamic_cards = "Choose whether to use dynamic cards with valid split settings.";
    } else {
      if (value.dynamic_cards) settings.dynamic_cards = true;
      else delete settings.dynamic_cards;
      cardSettings = Object.keys(settings).length ? JSON.stringify(settings) : null;
    }
  }

  if (Object.keys(errors).length > 0) {
    return c.json({ error: "Validation failed", fields: errors }, 400);
  }

  if (quoteId !== null && quoteId !== row.quote_id && !(await checkFkExists(c.env.DB, "leadgen_quotes", quoteId))) {
    return c.json({ error: "Validation failed", fields: { quote_id: `quote ${quoteId} does not exist` } }, 400);
  }
  if (funnelId !== null && funnelId !== row.funnel_id && !(await checkFkExists(c.env.DB, "leadgen_funnels", funnelId))) {
    return c.json({ error: "Validation failed", fields: { funnel_id: `funnel ${funnelId} does not exist` } }, 400);
  }
  if (funnelVariantId !== null && funnelVariantId !== row.funnel_variant_id && !(await checkFkExists(c.env.DB, "leadgen_funnel_variants", funnelVariantId))) {
    return c.json({ error: "Validation failed", fields: { funnel_variant_id: `funnel variant ${funnelVariantId} does not exist` } }, 400);
  }
  if (value.backfill_source_offer_id !== null && value.backfill_source_offer_id !== row.backfill_source_offer_id && !(await checkFkExists(c.env.DB, "leadgen_offers", value.backfill_source_offer_id))) {
    return c.json({ error: "Validation failed", fields: { backfill_source_offer_id: `offer ${value.backfill_source_offer_id} does not exist` } }, 400);
  }
  // An unchanged choice (the Settings form always sends it) is not written.
  if (clickBehavior !== undefined && clickBehavior === (row.click_behavior ?? "keep")) clickBehavior = undefined;
  if (clickBehavior !== undefined) {
    const clickError = await clickBehaviorError(c.env.DB, row.id, clickBehavior);
    if (clickError !== null) return c.json({ error: clickError, fields: { click_behavior: clickError } }, 400);
  }

  let saved: string | null = null;
  if (held && shown) {
    const written = await settingsTag(auctionRowToApi({
      ...row, auction_name: auctionName, quote_id: quoteId, funnel_id: funnelId, funnel_variant_id: funnelVariantId,
      banner_design_id: value.banner_design_id, render_mode: value.render_mode, status: value.status,
      carrier_normalization_version: value.carrier_normalization_version, banner_config_json: value.banner_config_json,
      ...(cardSettings !== undefined && { dyn_settings_json: cardSettings }), ...(clickBehavior !== undefined && { click_behavior: clickBehavior }),
    }));
    saved = takeSettings(held.tag, written, body);
    const done = held.answer(saved === takeSettings(held.tag, shown, body), takeSettings(held.tag, shown, body), auctionRowToApi(row));
    if (done) return done;
  }

  const bindingVersion = body["carrier_normalization_version"] === undefined ? null : value.carrier_normalization_version;
  const update = c.env.DB.prepare(
    `UPDATE leadgen_auctions SET
       auction_name = ?, quote_id = ?, funnel_id = ?, funnel_variant_id = ?, auction_type = ?, banner_design_id = ?,
       winner_logic = ?, floor_type = ?, floor_value = ?, mixed_payout_warn = ?, multi_offer = ?, surface_static_bid_offers = ?,
       banner_slots_count = ?, max_carriers_per_offer = ?, max_total_carriers = ?, render_mode = ?, backfill = ?,
       backfill_source_offer_id = ?, backfill_trigger = ?, remove_clicked_offers = ?, removal_scope = ?, timeout_ms = ?,
       carrier_normalization_version = COALESCE(?, carrier_normalization_version), banner_config_json = ?, status = ?, ${cardSettings === undefined ? "" : "dyn_settings_json = ?, "}${clickBehavior === undefined ? "" : "click_behavior = ?, "}updated_at = unixepoch()
     WHERE id = ?`,
  )
    .bind(
      auctionName, quoteId, funnelId, funnelVariantId, value.auction_type, value.banner_design_id,
      value.winner_logic, value.floor_type, value.floor_value, value.mixed_payout_warn, value.multi_offer, value.surface_static_bid_offers,
      value.banner_slots_count, value.max_carriers_per_offer, value.max_total_carriers, value.render_mode, value.backfill,
      value.backfill_source_offer_id, value.backfill_trigger, value.remove_clicked_offers, value.removal_scope, value.timeout_ms,
      bindingVersion, value.banner_config_json, value.status, ...(cardSettings === undefined ? [] : [cardSettings]),
      ...(clickBehavior === undefined ? [] : [clickBehavior]), row.id,
    );
  if (bindingVersion === null) {
    if (held) await c.env.DB.batch([rowUnchanged(c.env.DB, "leadgen_auctions", row), update]);
    else await update.run();
  } else {
    // The attempt binds the auction selected by the variant. An auction's own
    // attribution fields can name a different quote. Compare at commit time.
    const consumers = c.env.DB.prepare(`SELECT v.id FROM leadgen_auctions a
      JOIN leadgen_funnel_variants v ON v.auction_id = a.id AND v.status = 'active'
      JOIN leadgen_funnels f ON f.id = v.funnel_id AND f.status = 'active'
      WHERE a.id = ? AND a.carrier_normalization_version != ?`).bind(row.id, bindingVersion);
    await commitLeadgenContentChange(c, held ? [rowUnchanged(c.env.DB, "leadgen_auctions", row), update] : [update], consumers, "leadgen.auction.update");
  }

  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_auctions WHERE id = ? LIMIT 1").bind(row.id).first<LeadgenAuctionRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  if (saved !== null) c.header("ETag", saved);
  return c.json(auctionRowToApi(updated));
});

// #11 (C3): the settings that moved to the Bucket shares (and the derived
// auction type, K2). POST and PATCH /auctions ignore them (stripMovedAuctionFields).
const MOVED_AUCTION_FIELDS = [
  "auction_type", "winner_logic", "floor_type", "floor_value", "floor_counts", "mixed_payout_warn", "multi_offer",
  "surface_static_bid_offers", "banner_slots_count", "max_carriers_per_offer", "max_total_carriers", "timeout_ms",
  "backfill", "backfill_trigger", "backfill_source_offer_id", "remove_clicked_offers", "removal_scope",
] as const;

function stripMovedAuctionFields(body: Record<string, unknown>): void {
  for (const key of MOVED_AUCTION_FIELDS) delete body[key];
}

export const CLICK_HIDE_REDIRECT_ERROR = 'Not allowed with an "After the offer is shown" redirect rule.';
export const NOTHING_LEFT_NEEDS_CLICK_HIDE =
  '"When nothing else is left" works only with "Open the partner in a new tab and hide that card".';

// K4: "Open in a new tab and hide" can't run with an "After the offer is shown"
// redirect rule on a funnel variant using this auction. K11: going back to
// "Keep the page as it is" while a share fills "When nothing else is left".
async function clickBehaviorError(db: D1Database, auctionId: number, next: LeadgenAuctionRow["click_behavior"]): Promise<string | null> {
  if (next === "new_tab_hide") {
    const rule = await db
      .prepare(
        `SELECT 1 AS x FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id
          WHERE v.auction_id = ? AND r.rule_type = 'redirect_direct_offer' AND r.redirect_show_seconds IS NOT NULL LIMIT 1`,
      )
      .bind(auctionId)
      .first<{ x: number }>();
    return rule ? CLICK_HIDE_REDIRECT_ERROR : null;
  }
  const share = await db
    .prepare(
      `SELECT 1 AS x FROM leadgen_auction_bucket_shares s JOIN leadgen_auction_buckets b ON b.id = s.bucket_id
        WHERE b.auction_id = ? AND b.deleted_at IS NULL AND s.deleted_at IS NULL AND s.backfill_trigger = 'on_nothing_left' LIMIT 1`,
    )
    .bind(auctionId)
    .first<{ x: number }>();
  return share ? NOTHING_LEFT_NEEDS_CLICK_HIDE : null;
}

// Round-4 D-8 (lifecycle parity, row R4-38): an Auction is "in use" when any
// funnel variant references it as its live auction (leadgen_funnel_variants.
// auction_id — the variant's render-time banner source, §16). ONE query
// feeds both the DELETE guard and auctionUsageHandler's delete_eligibility so
// the two can never disagree about "in use." Surfaced at the QUOTE grain
// (quote_name — funnel_name (variant_label)) for operator recognition even
// though the FK itself lives on the variant.
interface AuctionUsageItem {
  id: number;
  public_id: string;
  name: string;
  link: string;
}

async function auctionReferencingVariants(db: D1Database, auctionId: number): Promise<AuctionUsageItem[]> {
  const result = await db
    .prepare(
      `SELECT v.id AS id, v.public_id AS public_id,
              q.quote_name || ' — ' || f.funnel_name || ' (' || v.variant_label || ')' AS name,
              '/admin/leadgen/quotes/' || q.public_id || '/edit' AS link
       FROM leadgen_funnel_variants v
       JOIN leadgen_funnels f ON f.id = v.funnel_id
       JOIN leadgen_quotes q ON q.id = f.quote_id
       WHERE v.auction_id = ?
       ORDER BY q.quote_name, f.funnel_name, v.variant_label`,
    )
    .bind(auctionId)
    .all<AuctionUsageItem>();
  return result.results ?? [];
}

// Any trace that this Auction ever ran for a visitor. Its ABSENCE (plus no
// referencing variant) is what makes a permanent delete safe: money-related
// history is archived, never deleted (owner decision 3, 2026-11-18 — rules and
// participating Offers are setup, not history). The engine writes the
// Auction's lga_ public id as auction_config_id on every result-log row;
// clicks keep the numeric id; the ClickHouse mirrors keep the public id.
async function auctionHasRunHistory(db: D1Database, auctionId: number, publicId: string): Promise<boolean> {
  const r = await db
    .prepare(
      `SELECT
         EXISTS(SELECT 1 FROM leadgen_auction_result_log WHERE auction_config_id = ?) AS result_log,
         EXISTS(SELECT 1 FROM leadgen_session_clicked_offers WHERE auction_id = ?) AS clicks,
         EXISTS(SELECT 1 FROM leadgen_analytics_auction WHERE auction_public_id = ?) AS stats_auction,
         EXISTS(SELECT 1 FROM leadgen_analytics_auction_drilldown WHERE auction_public_id = ?) AS stats_drilldown,
         EXISTS(SELECT 1 FROM leadgen_analytics_carrier WHERE auction_public_id = ?) AS stats_carrier,
         EXISTS(SELECT 1 FROM leadgen_analytics_provider_diagnostics WHERE auction_public_id = ?) AS stats_provider`,
    )
    .bind(publicId, auctionId, publicId, publicId, publicId, publicId)
    .first<Record<string, number>>();
  // Fail closed: no answer at all counts as history (never delete on doubt).
  if (r === null) return true;
  return Object.values(r).some((v) => Number(v) !== 0);
}

// DELETE /auctions/:id — archive (status flip, reversible; matches Listicles).
// X03 (owner 2026-11-18): `?mode=hard` is the guarded PERMANENT delete, the
// same contract as DELETE /offers/:id?mode=hard — allowed only when no Funnel
// variant uses the Auction and it never ran. Without a mode, DELETE keeps
// archiving exactly as before (other callers rely on it).
export async function deleteAuctionHandler(c: AdminContext): Promise<Response> {
  const row = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  if ((c.req.query("mode") ?? "") === "hard") return hardDeleteAuction(c, row);
  // Round-4 D-8: DELETE stays archive-semantics, but an Auction referenced by
  // a live funnel variant is REFUSED outright — fail closed to Archive
  // (PATCH {status:'archived'} is already reachable + unrestricted, see
  // patchAuctionHandler's generic status merge via buildAuctionSettings).
  const referencing = await auctionReferencingVariants(c.env.DB, row.id);
  if (referencing.length > 0) {
    return c.json(
      {
        error: "This auction is used by a live funnel variant — archive it instead",
        usage: { variants: referencing },
      },
      409,
    );
  }
  await c.env.DB.prepare("UPDATE leadgen_auctions SET status = 'archived', updated_at = unixepoch() WHERE id = ?").bind(row.id).run();
  return c.json({ id: row.id, public_id: row.public_id, status: "archived" });
}

// The `?mode=hard` leg. 409 bodies carry `reason` ("in_use" | "has_history")
// and the Auction's current `status`, so the list's Delete window can say
// "used by …" (with links) or "Already archived. It has history, …" without
// guessing. Same order of checks as the Offers handler: usage first.
async function hardDeleteAuction(c: AdminContext, row: LeadgenAuctionRow): Promise<Response> {
  const referencing = await auctionReferencingVariants(c.env.DB, row.id);
  if (referencing.length > 0) {
    return c.json(
      {
        error: "This Auction is used by a Funnel. Archive it instead.",
        reason: "in_use",
        status: row.status,
        usage: { variants: referencing },
      },
      409,
    );
  }
  if (await auctionHasRunHistory(c.env.DB, row.id, row.public_id)) {
    return c.json(
      {
        error: "This Auction has already run, so it can't be deleted. Archive it instead.",
        reason: "has_history",
        status: row.status,
      },
      409,
    );
  }

  // Cheap scalar COUNTs before the batch, for the structured log (?? not ||
  // so a real 0 survives).
  const counts = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM leadgen_auction_rules WHERE auction_id = ?) AS rules,
       (SELECT COUNT(*) FROM leadgen_auction_offers WHERE auction_id = ?) AS offers,
       (SELECT COUNT(*) FROM leadgen_auction_banners WHERE auction_id = ?) AS banners`,
  )
    .bind(row.id, row.id, row.id)
    .first<{ rules: number; offers: number; banners: number }>();

  // The Auction's OWN setup goes with it, in one atomic batch. The schema says
  // ON DELETE CASCADE, but D1 does not enforce these links (the Offers handler
  // notes the same), so every child table is deleted explicitly. Logs, clicks
  // and analytics are never touched — their absence is what allowed this.
  // Each statement re-checks "no variant uses it" inside the batch, so a
  // variant assigned between the checks above and this batch keeps its
  // Auction (and its setup) instead of pointing at a deleted row.
  const unused = "NOT EXISTS (SELECT 1 FROM leadgen_funnel_variants WHERE auction_id = ?)";
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM leadgen_auction_rules WHERE auction_id = ? AND ${unused}`).bind(row.id, row.id),
    c.env.DB.prepare(`DELETE FROM leadgen_auction_offers WHERE auction_id = ? AND ${unused}`).bind(row.id, row.id),
    c.env.DB.prepare(`DELETE FROM leadgen_auction_banners WHERE auction_id = ? AND ${unused}`).bind(row.id, row.id),
    c.env.DB.prepare(`DELETE FROM leadgen_auctions WHERE id = ? AND ${unused}`).bind(row.id, row.id),
  ]);
  const stillThere = await c.env.DB.prepare("SELECT 1 AS x FROM leadgen_auctions WHERE id = ? LIMIT 1").bind(row.id).first<{ x: number }>();
  if (stillThere !== null) {
    const nowUsing = await auctionReferencingVariants(c.env.DB, row.id);
    return c.json(
      { error: "This Auction is used by a Funnel. Archive it instead.", reason: "in_use", status: row.status, usage: { variants: nowUsing } },
      409,
    );
  }
  console.log(
    JSON.stringify({
      event: "leadgen_auction_hard_delete",
      auction_public_id: row.public_id,
      auction_name: row.auction_name,
      cascaded: {
        leadgen_auction_rules: counts?.rules ?? 0,
        leadgen_auction_offers: counts?.offers ?? 0,
        leadgen_auction_banners: counts?.banners ?? 0,
      },
    }),
  );
  return c.json({ ok: true, id: row.id, public_id: row.public_id, deleted: "hard" });
}

// ---------------------------------------------------------------------------
// GET /auctions/:id/usage (Round-4 A-2, row R4-38) — where-used, matching the
// offers usage response shape (offers-handlers.ts buildOfferUsageReport):
// {kinds:[{kind,count,items,warning_only}], delete_eligibility}.
// ---------------------------------------------------------------------------

export async function auctionUsageHandler(c: AdminContext): Promise<Response> {
  const row = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const referencing = await auctionReferencingVariants(c.env.DB, row.id);
  const kinds = [
    { kind: "variants_referencing", count: referencing.length, items: referencing, warning_only: false },
  ];
  const blocking = kinds.filter((k) => !k.warning_only && k.count > 0).map((k) => k.kind);
  return c.json({
    auction: { id: row.id, public_id: row.public_id, name: row.auction_name },
    usage: { kinds, delete_eligibility: { eligible: blocking.length === 0, blocking_kinds: blocking } },
  });
}

// ---------------------------------------------------------------------------
// GET/PUT /auctions/:id/offers — participating placements (§18.5)
// ---------------------------------------------------------------------------

interface AuctionOfferJoinRow extends LeadgenCapOffer {
  offer_placement_id: number;
  static_order: number | null;
  static_bid_override: number | null;
  enabled: number;
  placement_public_id: string | null;
  placement_label: string | null;
  placement_external_id: string | null;
  offer_public_id: string | null;
  offer_name: string | null;
  provider: string | null;
  activity: string | null;
  vertical: string | null;
  offer_type: string | null;
  offer_status: string | null;
  calls_provider_api: number | null;
  active_payload_schema_id: number | null;
  schema_version: number | null;
  last_test_status: LeadgenOfferTestStatus | null;
  last_test_source: string | null;
}

async function readAuctionOffers(db: D1Database, auctionId: number): Promise<AuctionOfferJoinRow[]> {
  // last_test_status: the DURABLE verdict on the Offer (migration 0057), the
  // SAME column the R4 engine gate + evaluateDynamicOffersEligibility read.
  //
  // OWNER 2026-09-03, second pass: this panel was a FOURTH reader of the old
  // subselect over the 7-day-pruned provider-request log. After the fix landed
  // it still reported "untested" for two Offers the offers list, the offer
  // editor's "Eligible for live auction" banner AND the engine all agreed were
  // `passed` — caught by reading this endpoint on production. A panel that
  // disagrees with the gate is how an operator gets sent to re-test something
  // that is already serving.
  //
  // X11 (OWNER 2026-11-05): read with `last_test_source` through the gate's
  // own rule (effectiveLeadgenTestStatus), so a 'failed' a live request left
  // behind shows the 'passed' the gate acts on.
  const result = await db
    .prepare(
      `SELECT ao.offer_placement_id, o.id, ao.static_order, ao.static_bid_override, ao.enabled,
              p.public_id AS placement_public_id, p.label AS placement_label, p.placement_id AS placement_external_id,
              o.public_id AS offer_public_id, o.offer_name, o.provider, o.activity, o.vertical, o.offer_type,
              o.status AS offer_status, o.calls_provider_api, o.cap_enabled, o.active_payload_schema_id,
              o.cap_amount, o.cap_count_by, o.cap_timezone, o.cap_fallback_offer_id, o.cap_fallback_url,
              s.version AS schema_version,
              o.last_test_status AS last_test_status, o.last_test_source AS last_test_source
       FROM leadgen_auction_offers ao
       JOIN leadgen_offer_placements p ON p.id = ao.offer_placement_id
       JOIN leadgen_offers o ON o.id = ao.offer_id
       LEFT JOIN leadgen_offer_payload_schemas s ON s.id = o.active_payload_schema_id
       WHERE ao.auction_id = ?
       ORDER BY ao.static_order IS NULL, ao.static_order ASC, o.offer_name ASC`,
    )
    .bind(auctionId)
    .all<AuctionOfferJoinRow>();
  return result.results ?? [];
}

function auctionOfferRowToApi(row: AuctionOfferJoinRow): Record<string, unknown> {
  return {
    offer_placement_id: row.offer_placement_id,
    offer_id: row.id,
    offer_public_id: row.offer_public_id,
    offer_name: row.offer_name,
    provider: row.provider,
    activity: row.activity,
    vertical: row.vertical,
    offer_type: row.offer_type,
    offer_status: row.offer_status,
    calls_provider_api: (row.calls_provider_api ?? 0) !== 0,
    cap_enabled: (row.cap_enabled ?? 0) !== 0,
    placement_public_id: row.placement_public_id,
    placement_label: row.placement_label,
    placement_external_id: row.placement_external_id,
    active_payload_schema_id: row.active_payload_schema_id,
    schema_version: row.schema_version,
    last_test_status: effectiveLeadgenTestStatus(row.last_test_status, row.last_test_source) ?? "untested",
    static_order: row.static_order,
    static_bid_override: row.static_bid_override,
    enabled: row.enabled !== 0,
  };
}

// Same read and threshold as offerCapHandler (offers-handlers.ts:2845–2856).
async function readOfferCapToday(db: D1Database, offer: LeadgenCapOffer) {
  const status = await readCapStatus(db, offer);
  const countBy = effectiveCountBy(offer);
  return {
    count: countBy === "conversions" ? status.conversion_count : status.click_count,
    amount: offer.cap_amount,
    count_by: countBy,
    exceeded: capExceeded(status, offer),
  };
}

export type AuctionOfferCapToday = Awaited<ReturnType<typeof readOfferCapToday>>;

export async function getAuctionOffersHandler(c: AdminContext): Promise<Response> {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const rows = await readAuctionOffers(c.env.DB, auction.id);
  // Multiple placements of an offer share its counter and its read for this request.
  const caps = new Map<number, Promise<AuctionOfferCapToday | undefined>>();
  const items = await Promise.all(rows.map(async row => {
    const item = auctionOfferRowToApi(row);
    if (row.cap_enabled === 1) {
      let cap = caps.get(row.id);
      if (!cap) {
        // An unavailable counter must not hide the placement from the editor.
        cap = readOfferCapToday(c.env.DB, row).catch(() => undefined);
        caps.set(row.id, cap);
      }
      item.cap_today = await cap;
    }
    return item;
  }));
  return c.json({ items });
}

interface PlacementRefRow {
  placement_id: number;
  offer_id: number;
  offer_activity: string;
  offer_vertical: string;
  offer_status: LeadgenOfferRow["status"];
  offer_name: string;
  bid_source: LeadgenOfferRow["bid_source"];
  send_only_json?: string | null;
  static_bid_value: number | null;
}

interface PreparedPlacement {
  offer_placement_id: number;
  offer_id: number;
  static_order: number | null;
  static_bid_override: number | null;
  enabled: number;
}

// PUT /auctions/:id/offers — REPLACE-SET into leadgen_auction_offers (one atomic
// batch). Each placement must EXIST + belong to an ACTIVE Offer matching the
// attributed Quote's activity + one of its verticals (the §12.4 section-picker
// rule, applied to the auction's Quote).
export const putAuctionOffersHandler = withTag(async (c, held) => {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const listSql = `(SELECT json_group_array(json_array(offer_placement_id, static_order, static_bid_override, enabled))
    FROM (SELECT * FROM leadgen_auction_offers WHERE auction_id = ? ORDER BY offer_placement_id))`;
  const list = held && (await c.env.DB.prepare(`SELECT ${listSql} AS list`).bind(auction.id).first<{ list: string }>())?.list;
  const shown = held && await offersTag(await readAuctionOffers(c.env.DB, auction.id));
  if (held && shown) held.is(shown);

  const rawOffers = body["offers"];
  if (!Array.isArray(rawOffers)) {
    return c.json({ error: "Validation failed", fields: { offers: "offers must be an array" } }, 400);
  }

  const errors: FieldErrors = {};
  const parsed: PreparedPlacement[] = [];
  const seen = new Set<number>();
  const placementIds: number[] = [];

  for (let i = 0; i < rawOffers.length; i++) {
    const entry = rawOffers[i];
    if (!isRecord(entry)) {
      errors[`offers.${i}`] = "each participating offer must be an object";
      continue;
    }
    const placementId = asIntId(entry["offer_placement_id"]);
    if (placementId === INVALID || placementId === null) {
      errors[`offers.${i}.offer_placement_id`] = "offer_placement_id is required (integer id)";
      continue;
    }
    if (seen.has(placementId)) {
      errors[`offers.${i}.offer_placement_id`] = `duplicate offer_placement_id ${placementId}`;
      continue;
    }
    seen.add(placementId);
    placementIds.push(placementId);

    let staticOrder: number | null = null;
    if (entry["static_order"] !== undefined && entry["static_order"] !== null) {
      // static_order is a 0-based sort index (numeric only — a stringized "2" is
      // REJECTED, never silently dropped to NULL). asIntId rejects 0, so the
      // non-negative-integer check is done directly here.
      const raw = entry["static_order"];
      if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) staticOrder = raw;
      else errors[`offers.${i}.static_order`] = "Order must be a non-negative integer";
    }
    let staticBid: number | null = null;
    if (entry["static_bid_override"] !== undefined && entry["static_bid_override"] !== null) {
      const sb = asFiniteNumber(entry["static_bid_override"]);
      if (sb === INVALID || sb < 0) errors[`offers.${i}.static_bid_override`] = "static_bid_override must be a non-negative number";
      else staticBid = sb;
    }
    const enabled = asToggle(entry["enabled"]) ?? true;
    parsed.push({ offer_placement_id: placementId, offer_id: 0, static_order: staticOrder, static_bid_override: staticBid, enabled: enabled ? 1 : 0 });
  }

  if (Object.keys(errors).length > 0) {
    return c.json({ error: "Validation failed", fields: errors }, 400);
  }

  // Resolve placement → offer (chunked IN(?) reads — 100-binding-safe).
  const placementMap = new Map<number, PlacementRefRow>();
  for (const ids of chunk(placementIds)) {
    if (ids.length === 0) continue;
    const marks = ids.map(() => "?").join(",");
    const res = await c.env.DB.prepare(
      // o.*: send_only_json is not there before migration 0068.
      `SELECT o.*, p.id AS placement_id, p.offer_id AS offer_id,
              o.activity AS offer_activity, o.vertical AS offer_vertical, o.status AS offer_status
       FROM leadgen_offer_placements p JOIN leadgen_offers o ON o.id = p.offer_id
       WHERE p.id IN (${marks})`,
    )
      .bind(...ids)
      .all<PlacementRefRow>();
    for (const r of res.results ?? []) placementMap.set(r.placement_id, r);
  }

  // The attributed Quote's activity + verticals gate participation (§12.4-style).
  let quoteActivity: string | null = null;
  let quoteVerticals: string[] = [];
  if (auction.quote_id !== null) {
    const quote = await c.env.DB.prepare("SELECT activity, verticals_json FROM leadgen_quotes WHERE id = ? LIMIT 1")
      .bind(auction.quote_id)
      .first<{ activity: string; verticals_json: string }>();
    if (quote) {
      quoteActivity = quote.activity;
      const parsedV = parseJsonColumn(quote.verticals_json);
      quoteVerticals = Array.isArray(parsedV) ? parsedV.filter((v): v is string => typeof v === "string") : [];
    }
  }

  const { results: savedRows } = await c.env.DB.prepare(
    "SELECT offer_placement_id, static_bid_override, enabled FROM leadgen_auction_offers WHERE auction_id = ?",
  ).bind(auction.id).all<Pick<PreparedPlacement, "offer_placement_id" | "static_bid_override" | "enabled">>();
  const saved = new Map(savedRows.map((r) => [r.offer_placement_id, r]));

  for (let i = 0; i < parsed.length; i++) {
    const p = parsed[i]!;
    const ref = placementMap.get(p.offer_placement_id);
    if (ref === undefined) {
      errors[`offers.${i}.offer_placement_id`] = `placement ${p.offer_placement_id} does not exist`;
      continue;
    }
    p.offer_id = ref.offer_id;
    if (ref.offer_status !== "active") {
      errors[`offers.${i}.offer_placement_id`] = `offer for placement ${p.offer_placement_id} is not active`;
      continue;
    }
    if (quoteActivity !== null) {
      if (ref.offer_activity !== quoteActivity || (quoteVerticals.length > 0 && !quoteVerticals.includes(ref.offer_vertical))) {
        errors[`offers.${i}.offer_placement_id`] = "offer activity/vertical does not match the auction's Quote";
        continue;
      }
    }
    // A fixed-price offer that is on here without a price competes at 0. So would one its partner prices, with a 0 typed
    // here, once it is changed to a fixed price. One that already stood here so saves on.
    const fixed = competesAtFixedPrice({ ...ref, status: ref.offer_status });
    const priceless = (row: Pick<PreparedPlacement, "static_bid_override" | "enabled"> | undefined) =>
      row?.enabled === 1 && (fixed ? !((row.static_bid_override ?? ref.static_bid_value ?? 0) > 0) : row.static_bid_override === 0);
    if ((ref.send_only_json ?? null) === null && priceless(p) && !priceless(saved.get(p.offer_placement_id))) {
      errors[`offers.${i}.static_bid_override`] = fixed
        ? `"${ref.offer_name}" needs a price above 0 here. Type its price for this split, or give the offer a price.`
        : `"${ref.offer_name}" can't have a price of 0 here. Type a price above 0, or leave it empty.`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return c.json({ error: "Validation failed", fields: errors }, 400);
  }

  const written = held && await offersTag(parsed);
  if (held && shown) {
    const done = held.answer(written === shown, shown, { items: (await readAuctionOffers(c.env.DB, auction.id)).map(auctionOfferRowToApi) });
    if (done) return done;
  }

  // One atomic replace-set batch: DELETE all, then single-row INSERTs
  // (≤6 bindings each — 100-binding-safe, so no multi-row VALUES chunking).
  const statements: D1PreparedStatement[] = [
    ...(held ? [unchanged(c.env.DB, `${listSql} IS ?`, [auction.id, list])] : []),
    c.env.DB.prepare("DELETE FROM leadgen_auction_offers WHERE auction_id = ?").bind(auction.id),
  ];
  for (const p of parsed) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id, static_order, static_bid_override, enabled)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(auction.id, p.offer_placement_id, p.offer_id, p.static_order, p.static_bid_override, p.enabled),
    );
  }
  // #11 (K2): the stored type follows the new offer list, in the same batch.
  statements.push(recomputeAuctionTypes(c.env.DB, "id = ?", auction.id));
  // Compare membership in the replace transaction. Bids, ordering and
  // replacing one tracking offer with another leave the cached script intact.
  const enabledOffers = parsed.filter(p => p.enabled).map(p => p.offer_id);
  const bump = await auctionClickScriptBump(c.env.DB, `WITH tracking_offers AS (
      SELECT id FROM leadgen_offers
      WHERE status = 'active' AND clickout_meta_conversion = 1 AND clickout_meta_dataset_id IS NOT NULL
    )
    SELECT ?1 WHERE EXISTS (
      SELECT 1 FROM leadgen_auction_offers ao JOIN tracking_offers o ON o.id = ao.offer_id
      WHERE ao.auction_id = ?1 AND ao.enabled = 1
    ) != EXISTS (SELECT 1 FROM tracking_offers WHERE id IN (SELECT value FROM json_each(?2)))`,
    auction.id, JSON.stringify(enabledOffers));
  if (bump) await commitLeadgenContentChange(c, statements, bump, "leadgen.auction.offers");
  else await c.env.DB.batch(statements);
  if (written) c.header("ETag", written);

  // 05 §5.1 site 2 (R4): per-offer eligibility WARNINGS on the saved set —
  // the save is ACCEPTED (draft auctions may reference not-yet-ready Offers);
  // the R5 activation gate is what blocks attaching an ineligible set to an
  // ACTIVE Quote. Live participation checks production endpoints.
  const eligibility = await evaluateDynamicOffersEligibility(
    c.env.DB,
    parsed.map((p) => p.offer_id),
    "production",
  );
  const warnings: Array<{ offer_id: string; eligible: false; reasons: string[] }> = [];
  for (const p of parsed) {
    const row = eligibility.get(p.offer_id);
    if (row !== undefined && !row.verdict.eligible) {
      warnings.push({ offer_id: row.offer_public_id, eligible: false, reasons: [...row.verdict.reasons] });
    }
  }

  const rows = await readAuctionOffers(c.env.DB, auction.id);
  return c.json({ items: rows.map(auctionOfferRowToApi), warnings });
});

// ---------------------------------------------------------------------------
// §21.4 conditions validation
// ---------------------------------------------------------------------------

export function validateConditions(raw: unknown): { conditions: LeadgenRuleConditions; error: string | null } {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    if (raw.trim() === "") return { conditions: { groups: [] }, error: null };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { conditions: { groups: [] }, error: "conditions must be valid JSON" };
    }
  }
  if (parsed === undefined || parsed === null) return { conditions: { groups: [] }, error: null };
  if (!isRecord(parsed)) return { conditions: { groups: [] }, error: "conditions must be an object with a groups array" };
  const groupsRaw = parsed["groups"];
  if (groupsRaw === undefined) return { conditions: { groups: [] }, error: null };
  if (!Array.isArray(groupsRaw)) return { conditions: { groups: [] }, error: "conditions.groups must be an array" };

  const groups: LeadgenRuleConditionGroup[] = [];
  for (let i = 0; i < groupsRaw.length; i++) {
    const g = groupsRaw[i];
    if (!isRecord(g)) return { conditions: { groups: [] }, error: `conditions.groups[${i}] must be an object` };
    const field = trimmedString(g["field"]);
    if (field === null) return { conditions: { groups: [] }, error: `conditions.groups[${i}].field is required` };
    const op = g["op"];
    if (typeof op !== "string" || !(CONDITION_OPS as readonly string[]).includes(op)) {
      return { conditions: { groups: [] }, error: `conditions.groups[${i}].op must be one of ${CONDITION_OPS.join("|")}` };
    }
    const typedOp = op as LeadgenConditionOp;
    if (typedOp === "range") {
      if (typeof g["from"] !== "number" || typeof g["to"] !== "number") {
        return { conditions: { groups: [] }, error: `conditions.groups[${i}] range op requires numeric from + to` };
      }
    } else if (typedOp === "in" || typedOp === "not_in") {
      if (!Array.isArray(g["values"])) {
        return { conditions: { groups: [] }, error: `conditions.groups[${i}] ${typedOp} op requires a values array` };
      }
    } else if (g["value"] === undefined) {
      return { conditions: { groups: [] }, error: `conditions.groups[${i}] ${typedOp} op requires a value` };
    }
    const group: LeadgenRuleConditionGroup = { field, op: typedOp };
    if (g["value"] !== undefined) group.value = g["value"];
    if (Array.isArray(g["values"])) group.values = g["values"] as unknown[];
    if (typeof g["from"] === "number") group.from = g["from"];
    if (typeof g["to"] === "number") group.to = g["to"];
    // OWNER 2026-10-22: the "or" group across questions is KEPT (it used to be
    // stripped here as an unknown key, so "A or B" saved as "A and B").
    const orGroupError = orGroupConditionError(g, `conditions.groups[${i}]`);
    if (orGroupError !== null) return { conditions: { groups: [] }, error: orGroupError };
    if (typeof g["or_group"] === "string") group.or_group = g["or_group"];
    const clockError = ruleClockConditionError(group);
    if (clockError !== null) return { conditions: { groups: [] }, error: clockError };
    groups.push(group);
  }
  return { conditions: { groups }, error: null };
}

// carrier_match_json (07 §21) — carrier_keys / carrier_names string arrays.
function validateCarrierMatch(raw: unknown): { match: LeadgenCarrierMatch | null; error: string | null } {
  let parsed: unknown = raw;
  if (raw === undefined || raw === null) return { match: null, error: null };
  if (typeof raw === "string") {
    if (raw.trim() === "") return { match: null, error: null };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { match: null, error: "carrier_match_json must be valid JSON" };
    }
  }
  if (!isRecord(parsed)) return { match: null, error: "carrier_match_json must be an object" };
  const match: LeadgenCarrierMatch = {};
  if (parsed["carrier_keys"] !== undefined) {
    if (!Array.isArray(parsed["carrier_keys"]) || !parsed["carrier_keys"].every((v) => typeof v === "string")) {
      return { match: null, error: "carrier_match_json.carrier_keys must be a string array" };
    }
    match.carrier_keys = parsed["carrier_keys"] as string[];
  }
  if (parsed["carrier_names"] !== undefined) {
    if (!Array.isArray(parsed["carrier_names"]) || !parsed["carrier_names"].every((v) => typeof v === "string")) {
      return { match: null, error: "carrier_match_json.carrier_names must be a string array" };
    }
    match.carrier_names = parsed["carrier_names"] as string[];
  }
  return { match, error: null };
}

// ---------------------------------------------------------------------------
// Equal-priority override conflict detection (07 §21.4 "conflicts without
// deterministic priority flagged at save"). Two ENABLED rules of the same level
// targeting the same subject at the same priority with OPPOSING action families
// conflict; when BOTH set strictly_override the conflict is HARD (neither wins
// deterministically) → a 409. Otherwise it is a soft WARNING (Stage-A
// precedence still resolves it exclude-first).
// ---------------------------------------------------------------------------

const INCLUDE_ACTIONS: ReadonlySet<LeadgenRuleAction> = new Set(["include_only", "allow_list"]);

interface RuleForConflict {
  key: string; // rule public_id (or a synthetic key for the pending rule)
  rule_level: LeadgenRuleLevel;
  target_offer_id: number | null;
  action: LeadgenRuleAction;
  priority: number;
  strictly_override: boolean;
  enabled: boolean;
  carrier_match: LeadgenCarrierMatch | null;
}

interface ConflictPair {
  rule_a: string;
  rule_b: string;
  reason: string;
}

function carrierSubject(match: LeadgenCarrierMatch | null): string {
  if (match === null) return "*";
  const keys = (match.carrier_keys ?? []).slice().sort();
  const names = (match.carrier_names ?? []).map((n) => n.trim().toLowerCase()).sort();
  return keys.length === 0 && names.length === 0 ? "*" : `k:${keys.join(",")}|n:${names.join(",")}`;
}

function detectRuleConflicts(rules: readonly RuleForConflict[]): { hard: ConflictPair[]; warnings: ConflictPair[] } {
  const active = rules.filter((r) => r.enabled);
  const hard: ConflictPair[] = [];
  const warnings: ConflictPair[] = [];
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (a.rule_level !== b.rule_level) continue;
      if (a.priority !== b.priority) continue; // priority is the deterministic tiebreak
      const opposing = INCLUDE_ACTIONS.has(a.action) !== INCLUDE_ACTIONS.has(b.action);
      if (!opposing) continue;
      const sameSubject =
        a.rule_level === "offer"
          ? a.target_offer_id !== null && a.target_offer_id === b.target_offer_id
          : // #11 company rules may name one offer; "any offer" (null) overlaps every offer (#283 review 10).
            (a.target_offer_id === null || b.target_offer_id === null || a.target_offer_id === b.target_offer_id) &&
            carrierSubject(a.carrier_match) === carrierSubject(b.carrier_match);
      if (!sameSubject) continue;
      const pair: ConflictPair = {
        rule_a: a.key,
        rule_b: b.key,
        reason: `equal-priority (${a.priority}) opposing ${a.action} vs ${b.action}`,
      };
      if (a.strictly_override && b.strictly_override) hard.push(pair);
      else warnings.push(pair);
    }
  }
  return { hard, warnings };
}

// F27: only rules that run together can clash — the same share (or, for an
// Auction without Buckets, no share).
async function readRulesForConflict(
  db: D1Database,
  auctionId: number,
  shareId: number | null,
  hasShares: boolean,
): Promise<RuleForConflict[]> {
  const res = await db
    .prepare(
      `SELECT * FROM leadgen_auction_rules WHERE auction_id = ? AND action != 'waterfall'${hasShares ? " AND share_id IS ?" : ""}`,
    )
    .bind(...(hasShares ? [auctionId, shareId] : [auctionId]))
    .all<LeadgenAuctionRuleRow & { action: LeadgenRuleAction }>();
  return (res.results ?? []).flatMap((r) =>
    conflictEntries(
      {
        rule_level: r.rule_level,
        target_offer_id: r.target_offer_id,
        action: r.action,
        priority: r.priority,
        strictly_override: r.strictly_override,
        enabled: r.enabled,
        carrier_match_json: r.carrier_match_json,
        tiers_json: typeof r.tiers_json === "string" ? r.tiers_json : null,
      },
      r.public_id,
    ),
  );
}

// A rule as the conflict check sees it. A Tier-level rule (0063) acts on each
// of its offers, so it counts as one offer-level entry per offer — a clash
// with an offer rule (or another tier rule) on the SAME offer is found, and two
// tier rules on different offers never clash.
function conflictEntries(
  r: {
    rule_level: LeadgenRuleLevel;
    target_offer_id: number | null;
    action: LeadgenRuleAction;
    priority: number;
    strictly_override: number;
    enabled: number;
    carrier_match_json: string | null;
    tiers_json: string | null;
  },
  key: string,
): RuleForConflict[] {
  const base = {
    key,
    action: r.action,
    priority: r.priority,
    strictly_override: r.strictly_override !== 0,
    enabled: r.enabled !== 0,
  };
  if (r.rule_level === "tier") {
    return (parseWaterfallTiers(r.tiers_json)[0]?.offer_ids ?? []).map((id) => ({
      ...base,
      rule_level: "offer" as const,
      target_offer_id: id,
      carrier_match: null,
    }));
  }
  return [
    {
      ...base,
      rule_level: r.rule_level,
      target_offer_id: r.target_offer_id,
      carrier_match: (parseJsonColumn(r.carrier_match_json) as LeadgenCarrierMatch | null) ?? null,
    },
  ];
}

// F27 (0084) Buckets — shared with auction-buckets-handlers.ts.

// Does the rules table have the 0084 share link? False on a database that
// predates 0084 (a deploy that lands before its migration, or an older test
// fixture): the rule routes then work exactly as before.
export async function rulesHaveShares(db: D1Database): Promise<boolean> {
  try {
    await db.prepare("SELECT share_id FROM leadgen_auction_rules LIMIT 0").all();
    return true;
  } catch {
    return false;
  }
}

// A live share of a live Bucket of this Auction, by its lgas_ id or row id.
// Exported for the rule routes (a rule is saved inside one share).
export async function resolveLiveShare(
  db: D1Database,
  auctionId: number,
  param: unknown,
): Promise<{ id: number; public_id: string; bucket_id: number } | null> {
  const raw = typeof param === "number" ? String(param) : typeof param === "string" ? param : "";
  const selector = idSelector("auction_share", raw);
  if (selector === null) return null;
  const column = selector.column === "id" ? "s.id" : "s.public_id";
  const row = await db
    .prepare(
      `SELECT s.id, s.public_id, s.bucket_id
         FROM leadgen_auction_bucket_shares s JOIN leadgen_auction_buckets b ON b.id = s.bucket_id
        WHERE ${column} = ? AND b.auction_id = ? AND b.deleted_at IS NULL AND s.deleted_at IS NULL
        LIMIT 1`,
    )
    .bind(selector.value, auctionId)
    .first<{ id: number; public_id: string; bucket_id: number }>();
  return row ?? null;
}

// Does this Auction have at least one live Bucket? (Then every rule lives in a
// share.) Fail-closed to false on a database without 0084.
export async function auctionHasBuckets(db: D1Database, auctionId: number): Promise<boolean> {
  try {
    const row = await db
      .prepare("SELECT 1 AS x FROM leadgen_auction_buckets WHERE auction_id = ? AND deleted_at IS NULL LIMIT 1")
      .bind(auctionId)
      .first<{ x: number }>();
    return row !== null && row !== undefined;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// GET/POST/PATCH/DELETE /auctions/:id/rules — §21 offer + carrier rules
// ---------------------------------------------------------------------------

export async function listAuctionRulesHandler(c: AdminContext): Promise<Response> {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const level = c.req.query("rule_level")?.trim() ?? "";
  if (level !== "" && !(RULE_LEVELS as readonly string[]).includes(level)) {
    return c.json({ error: "Validation failed", fields: { rule_level: `rule_level must be one of ${RULE_LEVELS.join("|")}` } }, 400);
  }
  // F27: ?share=<lgas_ id> lists that share's rules; without it, the rules
  // that sit in no share (every rule of an Auction without Buckets).
  const shareParam = c.req.query("share")?.trim() ?? "";
  const hasShares = await rulesHaveShares(c.env.DB);
  let shareId: number | null = null;
  if (shareParam !== "") {
    if (!hasShares) return c.json({ error: "Not Found" }, 404);
    const share = await resolveLiveShare(c.env.DB, auction.id, shareParam);
    if (share === null) return c.json({ error: "Not Found" }, 404);
    shareId = share.id;
  }
  const filters: FilterCondition[] = [
    { when: true, clause: "auction_id = ?", params: [auction.id] },
    { when: level !== "", clause: "rule_level = ?", params: [level] },
    { when: hasShares && shareId !== null, clause: "share_id = ?", params: [shareId ?? 0] },
    { when: hasShares && shareId === null, clause: "share_id IS NULL", params: [] },
  ];
  const { clause, params } = buildWhereClause(filters);
  const res = await c.env.DB.prepare(
    `SELECT * FROM leadgen_auction_rules WHERE ${clause} ORDER BY rule_level ASC, priority ASC, id ASC`,
  )
    .bind(...params)
    .all<LeadgenAuctionRuleRow>();
  return c.json({ items: (res.results ?? []).map(auctionRuleRowToApi), companies_seen: await companiesSeen(c.env.DB, auction.public_id) });
}

// #11 (C5): the companies this auction's offers showed in the last 7 days,
// newest first: the rule form's suggestions. Read from the small daily
// analytics mirror (one row per auction, offer, company and day), by its
// primary key's first column, so the rules page never scans the provider log
// on a live database (#283 review 3). At most 200 companies; each is
// { name, key } (name may be empty). Best effort: an unreadable table gives
// no suggestions, never a failed rules list.
// ponytail: only companies that were shown appear (the mirror counts shown
// cards); a company hidden everywhere can still be typed into the tag box.
async function companiesSeen(db: D1Database, auctionPublicId: string): Promise<Array<{ name: string; key: string }>> {
  try {
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    const res = await db
      .prepare(
        `SELECT carrier_key, COALESCE(carrier_name, '') AS carrier_name, MAX(date) AS last_date
           FROM leadgen_analytics_carrier
          WHERE auction_public_id = ? AND date >= ?
          GROUP BY carrier_key, carrier_name
          ORDER BY last_date DESC, carrier_name ASC, carrier_key ASC
          LIMIT 1000`,
      )
      .bind(auctionPublicId, since)
      .all<{ carrier_key: string; carrier_name: string }>();
    const out: Array<{ name: string; key: string }> = [];
    const seen = new Set<string>();
    for (const row of res.results ?? []) {
      const key = (row.carrier_key ?? "").trim();
      if (key === "") continue;
      const name = (row.carrier_name ?? "").trim();
      const id = name !== "" ? `n:${name.toLowerCase()}` : `k:${key}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ name, key });
      if (out.length >= 200) break;
    }
    return out;
  } catch {
    return [];
  }
}

interface PreparedRule {
  rule_level: LeadgenRuleLevel;
  action: LeadgenAuctionRuleAction;
  target_offer_id: number | null;
  conditions_json: string;
  conditions_hash: string;
  carrier_match_json: string | null;
  strictly_override: number;
  priority: number;
  enabled: number;
  traffic_share_pct: number | null;
  tiers_json: string | null;
}

// Validate a rule body into a PreparedRule (conditions_hash via Stage-A
// `conditionsHash` — the CANONICAL/stable hash, distinct from the funnel-rule
// raw-JSON sha). Offer rules need target_offer_id; carrier rules may carry
// carrier_match_json.
// PM follow-up (2026-10-02): a Tier-level rule has ONE group of offers, so the
// waterfall's per-tier wording ("tick one or remove the tier") does not fit it.
function tierGroupError(waterfallError: string): string {
  if (waterfallError.startsWith("tier 1 needs at least one offer")) return "a tier-level rule needs at least one offer: tick one";
  const tooMany = /^tier 1 has more than (\d+) offers$/.exec(waterfallError);
  if (tooMany) return `a tier-level rule has at most ${tooMany[1]} offers`;
  if (waterfallError.startsWith("tier 1: ")) return `tier offers: ${waterfallError.slice("tier 1: ".length)}`;
  const twice = /^offer (\d+) appears in more than one tier$/.exec(waterfallError);
  if (twice) return `offer ${twice[1]} is ticked twice`;
  return waterfallError;
}

// 0062: a waterfall's tiers, as posted: [{offer_ids:[…]}, …] (a bare id array
// per tier is accepted too). Ids are offer row ids; an offer may sit in ONE
// tier only (it would otherwise be called twice for the same visitor).
function validateWaterfallTiers(raw: unknown): { value: LeadgenWaterfallTier[] | null; error: string | null } {
  if (!Array.isArray(raw)) return { value: null, error: "tiers must be an array of tiers" };
  if (raw.length === 0) return { value: null, error: "a waterfall needs at least one tier with an offer" };
  if (raw.length > WATERFALL_MAX_TIERS) return { value: null, error: `a waterfall has at most ${WATERFALL_MAX_TIERS} tiers` };
  const seen = new Set<number>();
  const tiers: LeadgenWaterfallTier[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i];
    const ids = Array.isArray(t) ? t : t !== null && typeof t === "object" ? (t as { offer_ids?: unknown }).offer_ids : undefined;
    if (!Array.isArray(ids) || ids.length === 0) {
      return { value: null, error: `tier ${i + 1} needs at least one offer: tick one or remove the tier` };
    }
    if (ids.length > WATERFALL_MAX_OFFERS_PER_TIER) return { value: null, error: `tier ${i + 1} has more than ${WATERFALL_MAX_OFFERS_PER_TIER} offers` };
    const offerIds: number[] = [];
    for (const id of ids) {
      if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) return { value: null, error: `tier ${i + 1}: offer ids must be integer ids` };
      if (seen.has(id)) return { value: null, error: `offer ${id} appears in more than one tier` };
      seen.add(id);
      offerIds.push(id);
    }
    tiers.push({ offer_ids: offerIds });
  }
  return { value: tiers, error: null };
}

// 0062: the enabled waterfalls of an auction split its traffic, so their
// shares may add up to 100% at most. Basis points of the OTHER waterfalls.
async function otherWaterfallShareBp(
  db: D1Database,
  auctionId: number,
  excludeRuleId: number | null,
  hasShares: boolean,
): Promise<number> {
  const res = await db
    // F27: only the waterfalls that sit in no share split the Auction's traffic.
    .prepare(
      `SELECT id, traffic_share_pct FROM leadgen_auction_rules WHERE auction_id = ? AND action = 'waterfall' AND enabled = 1${hasShares ? " AND share_id IS NULL" : ""}`,
    )
    .bind(auctionId)
    .all<{ id: number; traffic_share_pct: number | null }>();
  let total = 0;
  for (const r of res.results ?? []) {
    if (r.id === excludeRuleId || typeof r.traffic_share_pct !== "number") continue;
    total += Math.round(r.traffic_share_pct * 100);
  }
  return total;
}

function waterfallShareError(value: PreparedRule, otherBp: number): string | null {
  if (value.action !== "waterfall" || value.enabled === 0 || value.traffic_share_pct === null) return null;
  const totalBp = otherBp + Math.round(value.traffic_share_pct * 100);
  if (totalBp <= 10000) return null;
  return `Waterfalls in this auction would cover ${totalBp / 100}% of traffic; together they can cover at most 100%. Lower this share or another waterfall's.`;
}

const waitMessage = "Keep the total wait within 30 seconds.";

export async function checkWaterfallWait(db: D1Database, auctionId: number, timeout: number, share?: string) {
  if (timeout > 30000) return waitMessage;
  const scope = share ? " AND share_id = (SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = ?)"
    : await rulesHaveShares(db) ? " AND share_id IS NULL" : "";
  const rows = await db.prepare(`SELECT tiers_json FROM leadgen_auction_rules WHERE auction_id = ? AND action = 'waterfall'${scope}`)
    .bind(auctionId, ...(share ? [share] : [])).all<{ tiers_json: string }>();
  return rows.results.some(rule => parseWaterfallTiers(rule.tiers_json).length * timeout > 30000) ? waitMessage : null;
}

async function prepareRule(
  db: D1Database,
  auctionId: number,
  body: Record<string, unknown>,
  base: Partial<PreparedRule> | null,
  // F27: a rule inside a Bucket share. A waterfall there covers the whole
  // share (the split is set on the shares), so it needs no share of traffic.
  shareId: number | null,
): Promise<{ errors: FieldErrors; value: PreparedRule | null }> {
  const inShare = shareId !== null;
  const errors: FieldErrors = {};

  let ruleLevel: LeadgenRuleLevel | null = base?.rule_level ?? null;
  if (body["rule_level"] !== undefined) {
    const raw = body["rule_level"];
    if (typeof raw !== "string" || !(RULE_LEVELS as readonly string[]).includes(raw)) {
      errors["rule_level"] = `rule_level must be one of ${RULE_LEVELS.join("|")}`;
    } else ruleLevel = raw as LeadgenRuleLevel;
  }
  if (ruleLevel === null) errors["rule_level"] = "rule_level is required";

  let action: LeadgenAuctionRuleAction | null = base?.action ?? null;
  if (body["action"] !== undefined) {
    const raw = body["action"];
    if (typeof raw !== "string" || !(RULE_ACTIONS as readonly string[]).includes(raw)) {
      errors["action"] = `action must be one of ${RULE_ACTIONS.join("|")}`;
    } else if (raw === "allow_list" || raw === "block_list") {
      // #11 (K7): they were copies of Show only and Hide.
      errors["action"] = "Use Show only or Hide.";
    } else action = raw as LeadgenAuctionRuleAction;
  }
  if (action === null && errors["action"] === undefined) errors["action"] = "action is required";
  // A waterfall chooses between offers, so it is an offer-level rule by nature.
  if (action === "waterfall" && ruleLevel === null && body["rule_level"] === undefined) {
    ruleLevel = "offer";
    delete errors["rule_level"];
  }

  let targetOfferId: number | null = base?.target_offer_id ?? null;
  if (body["target_offer_id"] !== undefined) {
    const rawTarget = body["target_offer_id"];
    // OWNER 2026-10-01 (PM): the editor shows offers by their "lgo_…" id, so a
    // pasted public id works as well as the row id.
    if (typeof rawTarget === "string" && rawTarget.trim().startsWith("lgo_")) {
      const found = await db.prepare("SELECT id FROM leadgen_offers WHERE public_id = ? LIMIT 1").bind(rawTarget.trim()).first<{ id: number }>();
      if (found) targetOfferId = found.id;
      else errors["target_offer_id"] = `offer ${rawTarget.trim()} does not exist`;
    } else {
      const parsed = asIntId(rawTarget);
      if (parsed === INVALID) errors["target_offer_id"] = "target_offer_id must be an offer (its lgo_ id or row id)";
      else targetOfferId = parsed;
    }
  }

  // conditions
  let conditionsJson = base?.conditions_json ?? JSON.stringify({ groups: [] });
  let conditionsHashValue = base?.conditions_hash ?? conditionsHash({ groups: [] });
  if (body["conditions_json"] !== undefined || body["conditions"] !== undefined) {
    const rawConditions = body["conditions_json"] ?? body["conditions"];
    const { conditions, error } = validateConditions(rawConditions);
    if (error !== null) errors["conditions_json"] = error;
    else {
      conditionsJson = JSON.stringify(conditions);
      conditionsHashValue = conditionsHash(conditions);
    }
  }

  // carrier_match_json
  let carrierMatchJson: string | null = base?.carrier_match_json ?? null;
  if (body["carrier_match_json"] !== undefined || body["carrier_match"] !== undefined) {
    const rawMatch = body["carrier_match_json"] ?? body["carrier_match"];
    const { match, error } = validateCarrierMatch(rawMatch);
    if (error !== null) errors["carrier_match_json"] = error;
    else carrierMatchJson = match === null ? null : JSON.stringify(match);
  }

  // K10: a new company Show only rule shows nothing when none of its
  // companies is there (today's strict behaviour), unless it says otherwise.
  let strictly = base?.strictly_override ?? (ruleLevel === "carrier" && action === "include_only" ? 1 : 0);
  if (body["strictly_override"] !== undefined) {
    const t = asToggle(body["strictly_override"]);
    if (t === null) errors["strictly_override"] = "strictly_override must be a boolean";
    else strictly = t ? 1 : 0;
  }
  let priority = base?.priority ?? 100;
  if (body["priority"] !== undefined) {
    const raw = body["priority"];
    if (typeof raw !== "number" || !Number.isInteger(raw)) errors["priority"] = "order must be a whole number";
    // R8-120: 1 is the first, as the editor's own field says. A lower one stored before stays and can be saved again.
    else if (raw < 1 && raw !== base?.priority) errors["priority"] = "The order must be 1 or higher.";
    else priority = raw;
  }
  let enabled = base?.enabled ?? 1;
  if (body["enabled"] !== undefined) {
    const t = asToggle(body["enabled"]);
    if (t === null) errors["enabled"] = "enabled must be a boolean";
    else enabled = t ? 1 : 0;
  }

  // 0062: the share of traffic the rule applies to (null/"" = every visitor).
  let trafficSharePct: number | null = base?.traffic_share_pct ?? null;
  if (body["traffic_share_pct"] !== undefined) {
    const raw = body["traffic_share_pct"];
    if (raw === null || raw === "") trafficSharePct = null;
    else if (inShare) errors["traffic_share_pct"] = "Shares split traffic.";
    else if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > 100) {
      errors["traffic_share_pct"] = "the share of traffic must be above 0% and at most 100%";
    } else if (Math.abs(raw * 100 - Math.round(raw * 100)) > 1e-9) {
      errors["traffic_share_pct"] = "the share of traffic allows at most 2 decimals";
    } else trafficSharePct = raw;
  }
  // 0062: a waterfall's tiers.
  let tiers: LeadgenWaterfallTier[] | null =
    typeof base?.tiers_json === "string" ? parseWaterfallTiers(base.tiers_json) : null;
  if (body["tiers"] !== undefined) {
    const parsedTiers = validateWaterfallTiers(body["tiers"]);
    if (parsedTiers.error !== null) errors["tiers"] = parsedTiers.error;
    else tiers = parsedTiers.value;
  }
  // 0063: a Tier-level rule's group of offers, as one tier.
  if (body["tier_offer_ids"] !== undefined) {
    const parsedGroup = validateWaterfallTiers([body["tier_offer_ids"]]);
    if (parsedGroup.error !== null) errors["tier_offer_ids"] = tierGroupError(parsedGroup.error);
    else tiers = parsedGroup.value;
  }

  if (action === "waterfall" && tiers?.length) {
    const timeout = await db.prepare(shareId === null
      ? "SELECT timeout_ms FROM leadgen_auctions WHERE id = ?"
      : "SELECT timeout_ms FROM leadgen_auction_bucket_shares WHERE id = ?")
      .bind(shareId ?? auctionId).first<number>("timeout_ms");
    if (tiers.length * (timeout ?? DEFAULT_SETTINGS.timeout_ms) > 30000) errors["tiers"] = waitMessage;
  }
  // level-specific structural checks
  if (ruleLevel === "tier") {
    if (action === "waterfall") errors["action"] = "a tier-level rule shows its offers (Show only) or hides them (Hide); a waterfall is an offer-level rule";
    if ((tiers === null || tiers.length === 0 || (tiers[0]?.offer_ids.length ?? 0) === 0) && errors["tier_offer_ids"] === undefined) {
      errors["tier_offer_ids"] = "a tier-level rule needs at least one offer";
    }
  } else if (action === "waterfall") {
    if (ruleLevel === "carrier") errors["rule_level"] = "a waterfall is an offer-level rule";
    if (!inShare && trafficSharePct === null && errors["traffic_share_pct"] === undefined) {
      errors["traffic_share_pct"] = "a waterfall needs the share of traffic it applies to";
    }
    if ((tiers === null || tiers.length === 0) && errors["tiers"] === undefined) {
      errors["tiers"] = "a waterfall needs at least one tier with an offer";
    }
  } else if (ruleLevel === "offer" && action !== null) {
    if (targetOfferId === null && errors["target_offer_id"] === undefined) errors["target_offer_id"] = "offer-level rules require target_offer_id";
  }

  if (Object.keys(errors).length > 0) return { errors, value: null };

  // FK existence for target_offer_id (clean 400, not a D1 500).
  if (action !== "waterfall" && ruleLevel !== "tier" && targetOfferId !== null && !(await checkFkExists(db, "leadgen_offers", targetOfferId))) {
    errors["target_offer_id"] = `offer ${targetOfferId} does not exist`;
    return { errors, value: null };
  }
  // #11 (C5): a company rule may act on one offer's companies only; that offer
  // must take part in this auction. Checked when the offer is written, so a
  // rule whose offer has since left can still be switched off.
  if (ruleLevel === "carrier" && targetOfferId !== null && body["target_offer_id"] !== undefined) {
    const inAuction = await db
      .prepare("SELECT 1 AS x FROM leadgen_auction_offers WHERE auction_id = ? AND offer_id = ? LIMIT 1")
      .bind(auctionId, targetOfferId)
      .first<{ x: number }>();
    if (!inAuction) {
      errors["target_offer_id"] = "Pick one of this auction's offers.";
      return { errors, value: null };
    }
  }

  // A tier can only show an offer that takes part in this auction. Checked when
  // the tiers are written, not on every later PATCH: a waterfall whose offer
  // has since left the auction must still be switchable off (the engine skips
  // an offer that no longer takes part).
  const groupWritten = body["tiers"] !== undefined || body["tier_offer_ids"] !== undefined;
  if ((action === "waterfall" || ruleLevel === "tier") && tiers !== null && groupWritten) {
    const res = await db
      .prepare("SELECT DISTINCT offer_id FROM leadgen_auction_offers WHERE auction_id = ?")
      .bind(auctionId)
      .all<{ offer_id: number }>();
    const participating = new Set((res.results ?? []).map((r) => r.offer_id));
    const missing = tiers.flatMap((t) => t.offer_ids).filter((id) => !participating.has(id));
    if (missing.length > 0) {
      errors[ruleLevel === "tier" ? "tier_offer_ids" : "tiers"] = `offer ${missing[0]} is not a participating offer of this auction (add it under Participating Offers first)`;
      return { errors, value: null };
    }
  }

  return {
    errors,
    value: {
      rule_level: ruleLevel as LeadgenRuleLevel,
      action: action as LeadgenRuleAction,
      target_offer_id: ruleLevel === "tier" || action === "waterfall" ? null : targetOfferId,
      conditions_json: conditionsJson,
      conditions_hash: conditionsHashValue,
      carrier_match_json: ruleLevel === "carrier" ? carrierMatchJson : null,
      strictly_override: action === "waterfall" ? 0 : strictly,
      priority,
      enabled,
      traffic_share_pct: trafficSharePct,
      tiers_json: (action === "waterfall" || ruleLevel === "tier") && tiers !== null ? JSON.stringify({ tiers }) : null,
    },
  };
}

export async function createAuctionRuleHandler(c: AdminContext): Promise<Response> {
  const { id: publicId, stored: alreadyCreated } = await creation(c.env.DB, "leadgen_auction_rules", mintPublicId("auction_rule"), c.req.header("X-Creation-Id"));
  if (alreadyCreated) return c.json({ public_id: publicId });
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  // F27: in an Auction with Buckets every rule sits in a share.
  const hasShares = await rulesHaveShares(c.env.DB);
  let shareId: number | null = null;
  if (!hasShares) {
    // a database before 0084: no Buckets, every rule as before
  } else if (body["share_id"] !== undefined && body["share_id"] !== null && body["share_id"] !== "") {
    const share = await resolveLiveShare(c.env.DB, auction.id, body["share_id"]);
    if (share === null) {
      return c.json({ error: "Validation failed", fields: { share_id: "That share is not part of this Auction's Buckets." } }, 400);
    }
    shareId = share.id;
  } else if (await auctionHasBuckets(c.env.DB, auction.id)) {
    return c.json(
      { error: "Validation failed", fields: { share_id: "This Auction has Buckets: add the rule inside one of their shares." } },
      400,
    );
  }

  const { errors, value } = await prepareRule(c.env.DB, auction.id, body, null, shareId);
  if (value === null) return c.json({ error: "Validation failed", fields: errors }, 400);
  const shareError =
    shareId !== null ? null : waterfallShareError(value, await otherWaterfallShareBp(c.env.DB, auction.id, null, hasShares));
  if (shareError !== null) return c.json({ error: shareError, fields: { traffic_share_pct: shareError } }, 400);

  // Conflict check against the resulting rule set (existing + this new rule).
  // A waterfall never includes/excludes, so it cannot conflict with one.
  const existing = await readRulesForConflict(c.env.DB, auction.id, shareId, hasShares);
  const { hard, warnings } =
    value.action === "waterfall"
      ? { hard: [], warnings: [] }
      : detectRuleConflicts([...existing, ...conflictEntries({ ...value, action: value.action }, "(new)")]);
  if (hard.length > 0) {
    return c.json({ error: "Rule conflict: equal-priority strictly_override rules with opposing actions", conflicts: hard }, 409);
  }

  // F27: share_id is written only for a rule in a share, so a database that
  // predates 0084 keeps saving every rule of an Auction without Buckets.
  const shareCol = shareId !== null ? ", share_id" : "";
  const shareMark = shareId !== null ? ", ?" : "";
  const shareBind = shareId !== null ? [shareId] : [];
  await c.env.DB.prepare(
    `INSERT INTO leadgen_auction_rules
       (public_id, auction_id, rule_level, target_offer_id, action, conditions_json, conditions_hash,
        carrier_match_json, strictly_override, priority, enabled, traffic_share_pct, tiers_json${shareCol})
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${shareMark})`,
  )
    .bind(
      publicId, auction.id, value.rule_level, value.target_offer_id, value.action, value.conditions_json, value.conditions_hash,
      value.carrier_match_json, value.strictly_override, value.priority, value.enabled, value.traffic_share_pct, value.tiers_json,
      ...shareBind,
    )
    .run();

  const row = await c.env.DB.prepare("SELECT * FROM leadgen_auction_rules WHERE public_id = ? LIMIT 1").bind(publicId).first<LeadgenAuctionRuleRow>();
  if (!row) return c.json({ error: "Insert failed" }, 500);
  return c.json({ ...auctionRuleRowToApi(row), warnings }, 201);
}

async function resolveRuleRow(db: D1Database, auctionId: number, ruleParam: string): Promise<LeadgenAuctionRuleRow | null> {
  const selector = idSelector("auction_rule", ruleParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_auction_rules WHERE id = ? AND auction_id = ? LIMIT 1"
      : "SELECT * FROM leadgen_auction_rules WHERE public_id = ? AND auction_id = ? LIMIT 1";
  const row = await db.prepare(sql).bind(selector.value, auctionId).first<LeadgenAuctionRuleRow>();
  return row ?? null;
}

export const patchAuctionRuleHandler = withTag(async (c, held) => {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const existingRow = await resolveRuleRow(c.env.DB, auction.id, c.req.param("rule_id") ?? "");
  if (existingRow === null) return c.json({ error: "Not Found" }, 404);
  const shown = held && await ruleTag(auctionRuleRowToApi(existingRow));
  if (held && shown) held.is(shown);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const base: Partial<PreparedRule> = {
    rule_level: existingRow.rule_level,
    action: existingRow.action,
    target_offer_id: existingRow.target_offer_id,
    conditions_json: existingRow.conditions_json,
    conditions_hash: existingRow.conditions_hash,
    carrier_match_json: existingRow.carrier_match_json,
    strictly_override: existingRow.strictly_override,
    priority: existingRow.priority,
    enabled: existingRow.enabled,
    traffic_share_pct: typeof existingRow.traffic_share_pct === "number" ? existingRow.traffic_share_pct : null,
    tiers_json: typeof existingRow.tiers_json === "string" ? existingRow.tiers_json : null,
  };
  // F27: a rule stays in its share (a PATCH never moves it).
  const ruleShareId = typeof existingRow.share_id === "number" ? existingRow.share_id : null;
  const hasShares = await rulesHaveShares(c.env.DB);
  const { errors, value } = await prepareRule(c.env.DB, auction.id, body, base, ruleShareId);
  if (value === null) return c.json({ error: "Validation failed", fields: errors }, 400);
  if (held && shown) {
    const stored = existingRow as unknown as Record<string, unknown>;
    const same = Object.entries(value).every(([key, v]) => !(key in stored) || (stored[key] ?? null) === (v ?? null));
    const done = held.answer(same, takeSent(held.tag, shown, sentRule(body, value)), { ...auctionRuleRowToApi(existingRow), warnings: [] });
    if (done) return done;
  }
  const shareError =
    ruleShareId !== null
      ? null
      : waterfallShareError(value, await otherWaterfallShareBp(c.env.DB, auction.id, existingRow.id, hasShares));
  if (shareError !== null) return c.json({ error: shareError, fields: { traffic_share_pct: shareError } }, 400);

  // Conflict check against the rule set with THIS rule updated in place.
  const others = (await readRulesForConflict(c.env.DB, auction.id, ruleShareId, hasShares)).filter(
    (r) => r.key !== existingRow.public_id,
  );
  const { hard, warnings } =
    value.action === "waterfall"
      ? { hard: [], warnings: [] }
      : detectRuleConflicts([...others, ...conflictEntries({ ...value, action: value.action }, existingRow.public_id)]);
  if (hard.length > 0) {
    return c.json({ error: "Rule conflict: equal-priority strictly_override rules with opposing actions", conflicts: hard }, 409);
  }

  const update = c.env.DB.prepare(
    `UPDATE leadgen_auction_rules SET
       rule_level = ?, target_offer_id = ?, action = ?, conditions_json = ?, conditions_hash = ?,
       carrier_match_json = ?, strictly_override = ?, priority = ?, enabled = ?, traffic_share_pct = ?, tiers_json = ?
     WHERE id = ?`,
  )
    .bind(
      value.rule_level, value.target_offer_id, value.action, value.conditions_json, value.conditions_hash,
      value.carrier_match_json, value.strictly_override, value.priority, value.enabled, value.traffic_share_pct, value.tiers_json,
      existingRow.id,
    );
  if (held) await c.env.DB.batch([rowUnchanged(c.env.DB, "leadgen_auction_rules", existingRow), update]);
  else await update.run();

  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_auction_rules WHERE id = ? LIMIT 1").bind(existingRow.id).first<LeadgenAuctionRuleRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  if (held) {
    const written = Object.fromEntries(Object.entries(value).filter(([key]) => key in existingRow));
    c.header("ETag", await ruleTag(auctionRuleRowToApi({ ...existingRow, ...written })));
  }
  return c.json({ ...auctionRuleRowToApi(updated), warnings });
});

export const deleteAuctionRuleHandler = withTag(async (c, held) => {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const rule = await resolveRuleRow(c.env.DB, auction.id, c.req.param("rule_id") ?? "");
  if (rule === null) return c.json({ error: "Not Found" }, 404);
  // Rules are pure config (no status column in the DDL) → hard delete.
  const remove = c.env.DB.prepare("DELETE FROM leadgen_auction_rules WHERE id = ?").bind(rule.id);
  if (held) {
    const shown = await ruleTag(auctionRuleRowToApi(rule));
    held.is(shown);
    const done = held.answer(false, shown, auctionRuleRowToApi(rule));
    if (done) return done;
    await c.env.DB.batch([rowUnchanged(c.env.DB, "leadgen_auction_rules", rule), remove]);
  } else await remove.run();
  return c.json({ id: rule.id, public_id: rule.public_id, deleted: true });
});

// ---------------------------------------------------------------------------
// GET/PUT /auctions/:id/banner — §20 banner builder (manual config vs automatic
// canonical-Carrier field map). Mode + field_map live in leadgen_auction_banners
// (UNIQUE(auction_id) upsert); the manual banner_config_json lives on
// leadgen_auctions.
// ---------------------------------------------------------------------------

export async function getAuctionBannerHandler(c: AdminContext): Promise<Response> {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const banner = await c.env.DB.prepare("SELECT * FROM leadgen_auction_banners WHERE auction_id = ? LIMIT 1")
    .bind(auction.id)
    .first<LeadgenAuctionBannerRow>();
  return c.json({
    auction_id: auction.id,
    // no banner row yet → the §20 default (automatic, empty canonical map).
    mode: banner?.mode ?? "automatic",
    field_map_json: banner ? parseJsonColumn(banner.field_map_json) : {},
    banner_config_json: parseJsonColumn(auction.banner_config_json),
  });
}

export const putAuctionBannerHandler = withTag(async (c, held) => {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const existing = await c.env.DB.prepare("SELECT * FROM leadgen_auction_banners WHERE auction_id = ? LIMIT 1")
    .bind(auction.id)
    .first<LeadgenAuctionBannerRow>();

  const shownBanner = {
    auction_id: auction.id,
    mode: existing?.mode ?? "automatic",
    field_map_json: existing ? parseJsonColumn(existing.field_map_json) : {},
    banner_config_json: parseJsonColumn(auction.banner_config_json),
  };
  const shown = held && await bannerTag(shownBanner);
  if (held && shown) held.is(shown);

  const errors: FieldErrors = {};
  let mode: LeadgenBannerMode = existing?.mode ?? "automatic";
  if (body["mode"] !== undefined) {
    const raw = body["mode"];
    if (typeof raw !== "string" || !(BANNER_MODES as readonly string[]).includes(raw)) {
      errors["mode"] = `mode must be one of ${BANNER_MODES.join("|")}`;
    } else if (raw === "manual") {
      // #11 (K6): "Cards made: By hand" is gone; a card's text comes from its offer.
      errors["mode"] = "Cards are made from each offer's own card. By hand is no longer available.";
    } else mode = raw as LeadgenBannerMode;
  }

  // field_map_json (NOT NULL in the DDL). automatic → validated canonical map;
  // manual → keep existing or default to an empty object.
  let fieldMapJson: string = existing?.field_map_json ?? "{}";
  if (mode === "automatic") {
    const rawMap = body["field_map_json"] ?? body["field_map"] ?? (existing ? parseJsonColumn(existing.field_map_json) : {});
    const validation = validateBannerFieldMap(rawMap);
    if (!validation.valid) {
      return c.json({ error: "Validation failed", fields: { field_map_json: validation.errors.join("; ") } }, 400);
    }
    fieldMapJson = JSON.stringify(validation.field_map ?? {});
  } else if (body["field_map_json"] !== undefined || body["field_map"] !== undefined) {
    // manual mode may still carry a map; if provided it must still be canonical.
    const validation = validateBannerFieldMap(body["field_map_json"] ?? body["field_map"]);
    if (!validation.valid) {
      return c.json({ error: "Validation failed", fields: { field_map_json: validation.errors.join("; ") } }, 400);
    }
    fieldMapJson = JSON.stringify(validation.field_map ?? {});
  }

  // manual banner_config_json (headline/subheadline/logo/cta/legal).
  let bannerConfigJson: string | null = auction.banner_config_json;
  if (body["banner_config_json"] !== undefined || body["banner_config"] !== undefined) {
    const rawConfig = body["banner_config_json"] ?? body["banner_config"];
    if (rawConfig === null) bannerConfigJson = null;
    else if (isRecord(rawConfig)) {
      // R6 P17 H2: the banner's copy fields are text (the editor only sends strings; reject any other JSON leaf).
      const bad = bannerCopyNotText(rawConfig);
      if (bad) errors["banner_config_json"] = `banner_config_json.${bad} must be text`;
      else bannerConfigJson = JSON.stringify(rawConfig);
    }
    else if (typeof rawConfig === "string") {
      bannerConfigJson = jsonStringOrNull(rawConfig);
      let parsed: unknown = null;
      try { parsed = bannerConfigJson === null ? null : JSON.parse(bannerConfigJson); } catch { parsed = null; }
      const bad = isRecord(parsed) ? bannerCopyNotText(parsed) : null;
      if (bad) errors["banner_config_json"] = `banner_config_json.${bad} must be text`;
    }
    else errors["banner_config_json"] = "banner_config_json must be an object";
  }

  if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);

  const written = held && await bannerTag({ mode, field_map_json: parseJsonColumn(fieldMapJson), banner_config_json: parseJsonColumn(bannerConfigJson) });
  if (held && shown) {
    const done = held.answer(written === shown, shown, shownBanner);
    if (done) return done;
  }

  // Atomic: UNIQUE(auction_id) upsert on the banner row + the auction's manual
  // config column, together.
  await c.env.DB.batch([
    ...(held ? [unchanged(c.env.DB, `(SELECT banner_config_json FROM leadgen_auctions WHERE id = ?) IS ?
      AND (SELECT json_array(mode, field_map_json) FROM leadgen_auction_banners WHERE auction_id = ?) IS ?`,
      [auction.id, auction.banner_config_json, auction.id, existing ? JSON.stringify([existing.mode, existing.field_map_json]) : null])] : []),
    c.env.DB.prepare(
      `INSERT INTO leadgen_auction_banners (auction_id, mode, field_map_json) VALUES (?, ?, ?)
       ON CONFLICT(auction_id) DO UPDATE SET mode = excluded.mode, field_map_json = excluded.field_map_json`,
    ).bind(auction.id, mode, fieldMapJson),
    c.env.DB.prepare("UPDATE leadgen_auctions SET banner_config_json = ?, updated_at = unixepoch() WHERE id = ?").bind(bannerConfigJson, auction.id),
  ]);

  if (written) c.header("ETag", written);
  return c.json({
    auction_id: auction.id,
    mode,
    field_map_json: parseJsonColumn(fieldMapJson),
    banner_config_json: parseJsonColumn(bannerConfigJson),
  });
});

// ---------------------------------------------------------------------------
// GET /auctions/:id/analytics — §18.9 (NULLIF ratios at read). `auctions` =
// countDistinct(auction_instance_id), mirrored to leadgen_analytics_auction;
// per-carrier from leadgen_analytics_carrier. Rate denominators: the per-auction
// base is `auctions`; carrier_ctr over carrier_impressions; avg_bid over
// eligible_bid_count; avg_rpc over carrier_clicks (documented readings of §18.9).
// ---------------------------------------------------------------------------

interface AuctionMetricRow {
  auctions: number | null;
  carrier_impressions: number | null;
  offer_impressions: number | null;
  carrier_clicks: number | null;
  revenue: number | null;
  avg_imp_per_auction: number | null;
  avg_bid: number | null;
  avg_rpc: number | null;
  avg_clicks_per_auction: number | null;
  fill_rate: number | null;
  unfilled_rate: number | null;
  timeout_rate: number | null;
  below_floor_rate: number | null;
  malformed_response_rate: number | null;
  no_bid_rate: number | null;
  carrier_ctr: number | null;
  average_latency: number | null;
  provider_error_rate: number | null;
}

interface CarrierMetricRow {
  carrier_key: string;
  carrier_name: string | null;
  offer_public_id: string;
  carrier_impressions: number | null;
  clicks: number | null;
  unique_clicks: number | null;
  conversions: number | null;
  bid_value_sum: number | null;
  revenue: number | null;
  carrier_ctr: number | null;
  avg_rpc: number | null;
}

export async function auctionAnalyticsHandler(c: AdminContext): Promise<Response> {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const range = parseDateRange(c);
  if ("error" in range) return c.json({ error: "Validation failed", fields: { range: range.error } }, 400);

  const metrics = await c.env.DB.prepare(
    `SELECT
       SUM(auctions) AS auctions,
       SUM(carrier_impressions) AS carrier_impressions,
       SUM(offer_impressions) AS offer_impressions,
       SUM(carrier_clicks) AS carrier_clicks,
       SUM(revenue) AS revenue,
       CAST(SUM(carrier_impressions) AS REAL) / NULLIF(SUM(auctions), 0) AS avg_imp_per_auction,
       SUM(bid_value_sum) / NULLIF(SUM(eligible_bid_count), 0) AS avg_bid,
       SUM(revenue) / NULLIF(SUM(carrier_clicks), 0) AS avg_rpc,
       CAST(SUM(carrier_clicks) AS REAL) / NULLIF(SUM(auctions), 0) AS avg_clicks_per_auction,
       CAST(SUM(filled_auctions) AS REAL) / NULLIF(SUM(auctions), 0) AS fill_rate,
       CAST(SUM(unfilled_auctions) AS REAL) / NULLIF(SUM(auctions), 0) AS unfilled_rate,
       CAST(SUM(timeouts) AS REAL) / NULLIF(SUM(auctions), 0) AS timeout_rate,
       CAST(SUM(below_floor) AS REAL) / NULLIF(SUM(auctions), 0) AS below_floor_rate,
       CAST(SUM(malformed) AS REAL) / NULLIF(SUM(auctions), 0) AS malformed_response_rate,
       CAST(SUM(no_bid) AS REAL) / NULLIF(SUM(auctions), 0) AS no_bid_rate,
       CAST(SUM(carrier_clicks) AS REAL) / NULLIF(SUM(carrier_impressions), 0) AS carrier_ctr,
       CAST(SUM(latency_ms_sum) AS REAL) / NULLIF(SUM(auctions), 0) AS average_latency,
       CAST(SUM(provider_errors) AS REAL) / NULLIF(SUM(auctions), 0) AS provider_error_rate
     FROM leadgen_analytics_auction
     WHERE auction_public_id = ? AND date BETWEEN ? AND ?`,
  )
    .bind(auction.public_id, range.from, range.to)
    .first<AuctionMetricRow>();

  const carriers = await c.env.DB.prepare(
    `SELECT carrier_key, carrier_name, offer_public_id,
       SUM(carrier_impressions) AS carrier_impressions, SUM(clicks) AS clicks, SUM(unique_clicks) AS unique_clicks,
       SUM(conversions) AS conversions, SUM(bid_value_sum) AS bid_value_sum, SUM(revenue) AS revenue,
       CAST(SUM(clicks) AS REAL) / NULLIF(SUM(carrier_impressions), 0) AS carrier_ctr,
       SUM(revenue) / NULLIF(SUM(clicks), 0) AS avg_rpc
     FROM leadgen_analytics_carrier
     WHERE auction_public_id = ? AND date BETWEEN ? AND ?
     GROUP BY carrier_key, carrier_name, offer_public_id
     ORDER BY carrier_impressions DESC, carrier_key ASC`,
  )
    .bind(auction.public_id, range.from, range.to)
    .all<CarrierMetricRow>();

  return c.json({
    analytics: {
      from: range.from,
      to: range.to,
      auctions: metrics?.auctions ?? 0,
      impressions: metrics?.carrier_impressions ?? 0,
      offer_impressions: metrics?.offer_impressions ?? 0,
      carrier_clicks: metrics?.carrier_clicks ?? 0,
      revenue: metrics?.revenue ?? 0,
      avg_imp_per_auction: metrics?.avg_imp_per_auction ?? null,
      avg_bid: metrics?.avg_bid ?? null,
      avg_rpc: metrics?.avg_rpc ?? null,
      avg_clicks_per_auction: metrics?.avg_clicks_per_auction ?? null,
      fill_rate: metrics?.fill_rate ?? null,
      unfilled_rate: metrics?.unfilled_rate ?? null,
      timeout_rate: metrics?.timeout_rate ?? null,
      below_floor_rate: metrics?.below_floor_rate ?? null,
      malformed_response_rate: metrics?.malformed_response_rate ?? null,
      no_bid_rate: metrics?.no_bid_rate ?? null,
      carrier_ctr: metrics?.carrier_ctr ?? null,
      average_latency: metrics?.average_latency ?? null,
      provider_error_rate: metrics?.provider_error_rate ?? null,
      by_carrier: (carriers.results ?? []).map((r) => ({
        carrier_key: r.carrier_key,
        carrier_name: r.carrier_name,
        offer_public_id: r.offer_public_id,
        carrier_impressions: r.carrier_impressions ?? 0,
        clicks: r.clicks ?? 0,
        unique_clicks: r.unique_clicks ?? 0,
        conversions: r.conversions ?? 0,
        bid_value_sum: r.bid_value_sum ?? 0,
        revenue: r.revenue ?? 0,
        carrier_ctr: r.carrier_ctr ?? null,
        avg_rpc: r.avg_rpc ?? null,
      })),
    },
  });
}

// ---------------------------------------------------------------------------
// POST /auctions/:id/simulate — the §19.2 dry-run explainability trace (P10).
// Runs the FULL §19 pipeline (runAuction dryRun=true) against admin-supplied
// sample answers + optional context and returns the trace: offers considered /
// excluded / requested / responded / carriers shown / carriers filtered /
// winner / banners / unfilled_reason. WRITES NOTHING — no result log, no
// provider log, no debug blob, no cap increment, no revenue (OQ-10). Provider
// requests hit STAGING endpoints (bounded, fail-open) — a bid request books no
// revenue; a dry-run never mutates state. Admin-gated by the /api/admin/* CF
// Access wall (03 §8.1). anti-tamper (§19.1) is skipped: a dry-run has no real
// client binding (the admin is trusted behind CF Access).
// ---------------------------------------------------------------------------

// Build a minimal ResolvedActivatedFunnel for the dry-run. The bound variant +
// funnel are loaded when present (so the trace carries their public ids); the
// site_quote/quote/assignment/ga4 fields are unread by runAuction in dry-run
// (anti-tamper skipped, sections replaced by the sample answers) and are typed
// stubs. sections is [] because the sample answers ARE the normalized space.
// PM follow-up (review, 2026-10-02): which funnel's rules a simulation runs.
// Funnels point at their auction (leadgen_funnel_variants.auction_id); the old
// auction → variant link (auctions.funnel_variant_id) is empty in production,
// so every simulation ran with NO funnel rules — an Eligibility rule the live
// funnel applies never ran here. `choice`: a variant public id that uses this
// auction, "none" (auction rules only), or absent (the old link, else the
// first funnel that uses the auction).
async function simulateVariant(
  db: D1Database,
  auction: LeadgenAuctionRow,
  choice: string | null,
): Promise<{ variant: LeadgenFunnelVariantRow | null; error: string | null }> {
  if (choice === "none") return { variant: null, error: null };
  if (choice !== null) {
    const chosen = await db
      .prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ? AND auction_id = ? LIMIT 1")
      .bind(choice, auction.id)
      .first<LeadgenFunnelVariantRow>();
    return chosen === null ? { variant: null, error: "that funnel does not use this auction" } : { variant: chosen, error: null };
  }
  if (auction.funnel_variant_id !== null) {
    const bound = await db
      .prepare("SELECT * FROM leadgen_funnel_variants WHERE id = ? LIMIT 1")
      .bind(auction.funnel_variant_id)
      .first<LeadgenFunnelVariantRow>();
    if (bound !== null) return { variant: bound, error: null };
  }
  const first = await db
    .prepare("SELECT * FROM leadgen_funnel_variants WHERE auction_id = ? ORDER BY id ASC LIMIT 1")
    .bind(auction.id)
    .first<LeadgenFunnelVariantRow>();
  return { variant: first, error: null };
}

async function buildSimulateResolved(
  db: D1Database,
  auction: LeadgenAuctionRow,
  variant: LeadgenFunnelVariantRow | null,
): Promise<ResolvedActivatedFunnel> {
  let funnel: LeadgenFunnelRow | null = null;
  const funnelId = variant?.funnel_id ?? auction.funnel_id;
  if (funnelId !== null && funnelId !== undefined) {
    funnel = await db.prepare("SELECT * FROM leadgen_funnels WHERE id = ? LIMIT 1").bind(funnelId).first<LeadgenFunnelRow>();
  }

  // Rework M1: no is_control column. Rework M5: frame_template_id (NULL = the
  // funnel's template / legacy frame_config). A dry-run's synthetic variant is
  // the single active variant of its funnel.
  const variantRow: LeadgenFunnelVariantRow = variant ?? {
    id: 0, public_id: "", funnel_id: funnel?.id ?? 0, ab_test_id: null, variant_label: "A",
    traffic_allocation_bp: 10000, funnel_design_id: "default", auction_id: auction.id, lander_enabled: 0,
    lander_headline: null, lander_subheadline: null, lander_body_json: null, lander_hero_media_id: null,
    lander_hero_media_url: null, lander_cta_json: null, content_version: 1, status: "active", created_at: 0,
    frame_overrides_json: null, frame_template_id: null,
  };
  // Rework M4: display_order (board column order). Rework M5: frame_template_id.
  const funnelRow: LeadgenFunnelRow = funnel ?? {
    id: 0, public_id: "", quote_id: auction.quote_id ?? 0, funnel_name: auction.auction_name,
    active_ab_test_id: null, status: "active", created_at: 0, updated_at: 0,
    frame_config_json: null, theme_json: null, display_order: null, frame_template_id: null,
  };
  const siteQuote: LeadgenSiteQuoteRow = {
    id: 0, site_id: "", quote_id: funnelRow.quote_id, enabled: 1, slug: null, settings_overrides_json: null,
    created_at: 0, updated_at: 0,
  };
  // Rework M4: default_funnel_id (unmatched-visitor funnel; NULL on the stub).
  const quote: LeadgenQuoteRow = {
    id: funnelRow.quote_id, public_id: "", quote_name: "", activity: "", verticals_json: "[]",
    status: "active", created_by: null, created_at: 0, updated_at: 0, default_funnel_id: null,
  };
  const assignment: FunnelAssignment = {
    funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: variantRow.variant_label,
    traffic_allocation_bp: variantRow.traffic_allocation_bp, assignment_bucket: null, assignment_reason: "single_control",
  };
  return { site_quote: siteQuote, quote, funnel: funnelRow, variant: variantRow, sections: [], ga4_measurement_id: null, assignment };
}

// GET /auctions/:id/funnels — the funnels (variants) that run this auction,
// for the Simulator's "Funnel" picker.
export async function auctionFunnelsHandler(c: AdminContext): Promise<Response> {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const rows = await c.env.DB.prepare(
    `SELECT v.public_id AS funnel_variant_id, v.variant_label AS variant_label, f.funnel_name AS funnel_name, q.quote_name AS quote_name
     FROM leadgen_funnel_variants v
     JOIN leadgen_funnels f ON f.id = v.funnel_id
     LEFT JOIN leadgen_quotes q ON q.id = f.quote_id
     WHERE v.auction_id = ?
     ORDER BY v.id ASC`,
  )
    .bind(auction.id)
    .all<{ funnel_variant_id: string; variant_label: string | null; funnel_name: string | null; quote_name: string | null }>();
  return c.json({ items: rows.results ?? [] });
}

export async function auctionSimulateHandler(c: AdminContext): Promise<Response> {
  const auction = await resolveAuctionRow(c.env.DB, c.req.param("id") ?? "");
  if (auction === null) return c.json({ error: "Not Found" }, 404);

  const body = await readJsonBody(c);
  const sampleAnswers =
    body !== null && typeof body["sample_answers"] === "object" && body["sample_answers"] !== null && !Array.isArray(body["sample_answers"])
      ? (body["sample_answers"] as Record<string, unknown>)
      : {};
  const context =
    body !== null && typeof body["context"] === "object" && body["context"] !== null && !Array.isArray(body["context"])
      ? (body["context"] as Record<string, unknown>)
      : {};

  // 0062: which offer waterfall to simulate — "auto" places this run in the
  // traffic like a new visitor; "none" = the normal auction; or a waterfall
  // rule's public id.
  const waterfallChoice =
    body !== null && typeof body["waterfall"] === "string" && body["waterfall"].trim() !== "" ? body["waterfall"].trim() : "auto";

  // F27 Buckets: by default the run is placed like the next visitor (the
  // first Bucket the answers match, the share next in turn — read from the
  // live counts; a dry run never counts as a turn). bucket_id / share_id
  // (lgab_ / lgas_) force a Bucket and share, to test a path that isn't next.
  const bucketChoice = {
    bucket: body !== null && typeof body["bucket_id"] === "string" && body["bucket_id"].trim() !== "" ? body["bucket_id"].trim() : null,
    share: body !== null && typeof body["share_id"] === "string" && body["share_id"].trim() !== "" ? body["share_id"].trim() : null,
  };

  const funnelChoice =
    body !== null && typeof body["funnel_variant_id"] === "string" && body["funnel_variant_id"].trim() !== "" ? body["funnel_variant_id"].trim() : null;
  const chosen = await simulateVariant(c.env.DB, auction, funnelChoice);
  if (chosen.error !== null) return c.json({ error: "Validation failed", fields: { funnel_variant_id: chosen.error } }, 400);
  const resolved = await buildSimulateResolved(c.env.DB, auction, chosen.variant);
  const bundle = await loadAuctionBundle(c.env.DB, auction, resolved.variant.id === 0 ? null : resolved.variant.id);
  // OWNER 2026-09-28: a calculated choice previews its DATE (as the live
  // auction sends it), from the Sections that map this auction's Offers.
  const sampleComputed = await sampleAnswerComputed(
    c.env.DB,
    bundle.offers.map((b) => b.offer.id),
    sampleAnswers,
  );
  // review F7: and per Offer — each answer's date from the Section whose
  // mapping sends that answer to THAT Offer.
  const sampleComputedByOffer = await sampleAnswerComputedByOffer(
    c.env.DB,
    bundle.offers.map((b) => b.offer.id),
    sampleAnswers,
  );

  const result = await runAuction(
    c.env,
    {
      resolved,
      bundle,
      environment: "staging",
      binding: {
        funnel_variant_id: resolved.variant.public_id,
        funnel_attempt_id: "",
        section_order_hash: "",
        signed_config_token: "",
        session_id: null,
      },
      session_id: null,
      raw_answers: {},
      normalizedAnswersOverride: sampleAnswers,
      answerComputedOverride: sampleComputed,
      answerComputedByOffer: sampleComputedByOffer,
      answerBindingsFromAllSections: true,
      request_context: context,
      // 04 §4.7: the dry-run builds its runtime context from the admin
      // request (a simulate has no funnel session; payload macros resolve
      // from the admin's own request slices). Events are built but NEVER
      // emitted (dry-run writes nothing).
      runtime: { source: c.req.raw },
      clicked: [],
      waterfall_choice: waterfallChoice,
      bucket_choice: bucketChoice,
      traffic_visitor_key: `sim_${crypto.randomUUID()}`,
      // Send-only Offers (plan "Send-only Offers", 0068, D2): the Simulator
      // makes REAL Provider calls and is team traffic, so it never posts a
      // send-only Offer's lead (no real lead may reach a Provider from here).
      // Such an Offer shows "not sent from the Simulator" — the Offer's Test
      // button is where a test lead is sent.
      send_only_simulator: true,
    },
    { dryRun: true },
  );

  // Send-only (0068): one line per send-only Offer — not sent from the
  // Simulator, or (if a run ever carries a Provider verdict) "Lead sent (no
  // card)" / "Not accepted: <reason>". Absent for every other Offer.
  const sendOnlyIds = new Set(bundle.offers.filter((b) => isSendOnlyOffer(b.offer)).map((b) => b.offer.public_id));
  const sendOnlyView = (offerId: string, excludedReason: string | null): { status: string; label: string } | null => {
    if (!sendOnlyIds.has(offerId)) return null;
    if (excludedReason === "send_only_not_sent_simulator") {
      return { status: "not_sent", label: "Send-only: not sent from the Simulator. Use the Offer's Test button." };
    }
    const verdicts = (result.explain.send_only ?? []).filter((v) => v.offer_id === offerId);
    if (verdicts.some((v) => v.accepted)) return { status: "accepted", label: "Lead sent (no card)" };
    const last = verdicts[verdicts.length - 1];
    return last === undefined ? null : { status: "not_accepted", label: `Not accepted: ${sendOnlyReasonLabel(last.reason)}` };
  };

  // S1 (07 §7.6): per-considered-offer explainability — the EXACT generated
  // payload (redacted via redactPii), the parser id + version, the expected
  // response fields, and the placement used. Re-derived here with the SAME
  // buildPayload + sample answers (simulate is dry + admin-side; nothing is
  // sent). Excluded offers carry their exclusion reason (already in
  // offers_excluded). Never a throw — a bad schema yields a null preview.
  const consideredWithPlacements = [
    ...result.explain.offers_considered,
    ...result.explain.offers_excluded.map((e) => ({ offer_id: e.offer_id, placement_id: "" })),
  ];
  const excludedReasonByOffer = new Map(result.explain.offers_excluded.map((e) => [e.offer_id, e.reason]));
  const offerPublicIds = [...new Set(consideredWithPlacements.map((o) => o.offer_id))].filter((x) => x !== "");
  const placementByOffer = new Map(
    consideredWithPlacements.filter((o) => o.placement_id !== "").map((o) => [o.offer_id, o.placement_id]),
  );
  // MAJOR (adversarial §7.6): the preview must be the EXACT generated payload —
  // built with the SAME macros/computed/placement the engine threads, not
  // answers alone. The offer slice (offer_id/offer_name/placement) varies per
  // offer AND feeds three macros (`contextToMacros` derives offer_id/offer_name/
  // placement from ctx.offer), so the runtime context is rebuilt PER OFFER inside
  // the loop with that offer's slice — request/traffic/computed are identical
  // each time; only the offer slice differs. These base opts are the invariant part.
  const baseCtxOpts = {
    session_id: "",
    page_view_id: "",
    funnel_attempt_id: "",
    quote: resolved.quote,
    funnel: resolved.funnel,
    variant: resolved.variant,
    overrides: context as never, // simulated-context bag (B5 — admin dry-run only)
  } as const;
  const payloadExplain: Array<Record<string, unknown>> = [];
  for (const ids of chunk(offerPublicIds)) {
    if (ids.length === 0) continue;
    const marks = ids.map(() => "?").join(",");
    // The provider-facing EXTERNAL placement_id (not the lgpl_ public id) is
    // what source:"placement" resolves to at runtime (04 §4.5) — join the
    // offer's participating placement in THIS auction so the preview matches
    // what the engine actually sends.
    const rows = await c.env.DB.prepare(
      `SELECT o.id AS offer_row_id, o.public_id AS offer_public_id, o.offer_name AS offer_name,
              o.api_token_placement AS api_token_placement, o.request_execution_mode AS request_execution_mode,
              o.api_token_secret_ref AS api_token_secret_ref,
              o.api_token_cipher AS api_token_cipher, o.api_token_key_id AS api_token_key_id,
              s.public_id AS parser_id, s.schema_json,
              s.carrier_parse_json, s.carrier_parse_version, pl.placement_id AS ext_placement
       FROM leadgen_offers o
       LEFT JOIN leadgen_offer_payload_schemas s ON s.id = o.active_payload_schema_id
       LEFT JOIN leadgen_auction_offers ao ON ao.offer_id = o.id AND ao.auction_id = ?
       LEFT JOIN leadgen_offer_placements pl ON pl.id = ao.offer_placement_id
       WHERE o.public_id IN (${marks})`,
    )
      .bind(auction.id, ...ids)
      .all<{
        offer_row_id: number;
        offer_public_id: string;
        offer_name: string | null;
        api_token_placement: string | null;
        request_execution_mode: string | null;
        api_token_secret_ref: string | null;
        api_token_cipher: string | null;
        api_token_key_id: string | null;
        parser_id: string | null;
        schema_json: string | null;
        carrier_parse_json: string | null;
        carrier_parse_version: number | null;
        ext_placement: string | null;
      }>();
    // The Section tab's question→field bindings for this chunk's Offers (owner
    // ruling 2026-08-12 — the ONE binding source; without them a source:"answer"
    // field previews absent, exactly as the live engine would send it). Every
    // Section that maps the Offer counts here: a dry run has no lead, so it shows
    // what production would send once those Sections are in the funnel.
    const previewBindings = await readAnswerBindings(
      c.env.DB,
      (rows.results ?? []).map((r) => r.offer_row_id),
    );
    // F18 (owner decision Q4): the Vehicle database names production sends
    // (the dry-run auction above expands them the same way inside runAuction).
    const previewVehicle = await sampleVehicleAnswers(
      c.env,
      (rows.results ?? []).map((r) => r.offer_row_id),
      sampleAnswers,
    );
    for (const r of rows.results ?? []) {
      const placementForOffer = placementByOffer.get(r.offer_public_id) ?? "";
      // PROVIDER-FACING external placement id (04 §4.5) — never the lgpl_ public id.
      const externalPlacement = r.ext_placement ?? placementForOffer;
      let payloadPreview: unknown = null;
      if (r.schema_json !== null) {
        try {
          const parsedSchema = JSON.parse(r.schema_json) as Parameters<typeof buildPayload>[0];
          // Rebuild the runtime context WITH this offer's slice so the three
          // offer-scoped macros (`offer_id`/`offer_name`/`placement`) resolve
          // exactly as the engine threads them — not empty (as they would be
          // from an offer-less context). Mirrors the Test-tool peer in
          // payload-builder-handlers.ts.
          const offerCtx = buildLeadgenRuntimeContext(
            { req: { raw: c.req.raw } },
            { ...baseCtxOpts, offer: { offer_id: r.offer_public_id, offer_name: r.offer_name ?? "", placement_id: externalPlacement } },
          );
          // §7.6 "masked": a source:"token" node renders present-but-MASKED, but
          // ONLY when the engine would actually inject it — payload placement +
          // server mode AND a secret that RESOLVES in this env (fetch.ts + the
          // Test-tool peer gate identically). We use the allowlisted outbound
          // wrapper purely as a boolean presence gate; the REAL value NEVER enters the preview
          // — the masked sentinel does. An offer with a missing/undeployed secret
          // therefore shows NO token field, exactly as the live payload would.
          const secretRef =
            typeof r.api_token_secret_ref === "string" && r.api_token_secret_ref.trim() !== ""
              ? r.api_token_secret_ref.trim()
              : null;
          // 0056: a VAULTED token counts exactly like a resolvable reference —
          // presence + a bound key source, no decrypt (this is a mask decision,
          // not a request). The vault wins, mirroring fetch.ts's order.
          const tokenResolution =
            secretRef === null ? null : resolveAllowedOutboundSecretReference(c.env, secretRef);
          const tokenResolvable = offerApiTokenSealed(c.env, r) || tokenResolution?.ok === true;
          // EXACT payload: answers + this offer's macros/computed + its
          // provider-facing placement (source:"placement"). redactPii masks any
          // PII in the resolved fields before return.
          payloadPreview = redactPii(
            buildPayload(parsedSchema, {
              answers: sampleAnswers,
              answer_bindings: attachVehicleAnswers(previewBindings.get(r.offer_row_id) ?? {}, previewVehicle),
              answer_computed: sampleComputedByOffer.get(r.offer_row_id) ?? sampleComputed,
              macros: offerCtx.macros,
              computed: offerCtx.computed,
              offer: { offer_id: r.offer_public_id, placement_id: externalPlacement },
              token: {
                ...(tokenResolvable ? { value: REDACTED_VALUE } : {}),
                api_token_placement: r.api_token_placement as LeadgenApiTokenPlacement | null,
                request_execution_mode: (r.request_execution_mode ?? "server") as LeadgenRequestExecutionMode,
              },
            }),
          );
        } catch {
          payloadPreview = null; // malformed stored schema → null preview, never throw
        }
      }
      let expectedResponseFields: string[] = [];
      if (r.carrier_parse_json !== null) {
        try {
          const parsed = JSON.parse(r.carrier_parse_json) as unknown;
          // F3 (07 §7.6): the expected field names live under the parser's
          // `fields` map — the canonical carrier_parse shape is
          // {carriers_path, fields: {...}}, so keys of the WHOLE config would
          // always read ["carriers_path","fields"], never the field names.
          if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
            const fields = (parsed as Record<string, unknown>)["fields"];
            if (fields !== null && typeof fields === "object" && !Array.isArray(fields)) {
              expectedResponseFields = Object.keys(fields as Record<string, unknown>);
            }
          }
        } catch {
          /* leave empty */
        }
      }
      const sendOnly = sendOnlyView(r.offer_public_id, excludedReasonByOffer.get(r.offer_public_id) ?? null);
      payloadExplain.push({
        offer_id: r.offer_public_id,
        placement_id: placementForOffer,
        parser_id: r.parser_id,
        carrier_parse_version: r.carrier_parse_version,
        expected_response_fields: expectedResponseFields,
        payload_preview: payloadPreview,
        excluded_reason: excludedReasonByOffer.get(r.offer_public_id) ?? null,
        ...(sendOnly !== null ? { send_only: sendOnly } : {}),
      });
    }
  }

  // The full §19.2 trace. WRITES NOTHING (dryRun) — persistAuctionResult is
  // never called. Provider requested/responded + carriers filtered are the
  // §19.2 join-surfaced extras (not result-log columns).
  return c.json({
    dry_run: true,
    auction_public_id: auction.public_id,
    // the funnel whose rules ran (null = auction rules only)
    funnel_variant_id: chosen.variant?.public_id ?? null,
    status: result.status,
    winner: result.explain.winner,
    unfilled_reason: result.explain.unfilled_reason,
    // Send-only (0068): "lead_sent" when the run would end on the Offer's
    // non-clickable banner (no card + an accepted lead).
    ...(result.explain.fill_reason !== undefined ? { fill_reason: result.explain.fill_reason, lead_sent: result.explain.lead_sent ?? null } : {}),
    ...(result.explain.send_only !== undefined ? { send_only: result.explain.send_only } : {}),
    waterfall: result.explain.waterfall,
    // F27: the Bucket and share this run was placed in (null = the Auction
    // has no Buckets). Admin-only: Bucket and share names never leave the Admin.
    bucket: result.explain.bucket ?? null,
    offers_considered: result.explain.offers_considered,
    offers_payload_explain: payloadExplain, // S1 (07 §7.6)
    offers_excluded: result.explain.offers_excluded,
    providers_requested: result.explain.providers_requested,
    providers_responded: result.explain.providers_responded,
    carriers_shown: result.explain.carriers_shown,
    carriers_filtered: result.explain.carriers_filtered,
    // X10 decision 4: copies hidden as the same Carrier (one Simulator line each)
    carriers_deduplicated: result.explain.carriers_deduplicated,
    banner_render_ids: result.explain.banner_render_ids,
    banners: result.banners.map((b) => ({
      slot: b.slot,
      carrier_key: b.carrier_key,
      offer_public_id: b.offer_public_id,
      source: b.source,
      bid: b.bid,
      click_url: b.click_url,
    })),
    banners_html: result.banners_html,
  });
}

// R6 P17 H2: the first banner copy field holding anything but text (null when all are text or absent).
function bannerCopyNotText(config: Record<string, unknown>): string | null {
  return ["headline", "subheadline", "logo", "legal", "cta", "badge"]
    .find(key => config[key] !== undefined && typeof config[key] !== "string") ?? null;
}
