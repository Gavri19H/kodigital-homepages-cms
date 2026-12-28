import { creation } from "./create-once";
// LeadGen Offers admin API — the full contract 03 §8.2 Offers block (Phase-4
// Stage B1): list/create/search/read/update/archive + usage + analytics +
// cap status + payload-schema versioning (04 §10–§11). Registered from
// router.ts, so the Cloudflare Access gate + ADMIN_HOST 404 wall + no-store
// headers apply unchanged (03 §8.1).
//
// Conventions (03 §8.4/§8.5, mirroring admin/listicles):
//   success → `{ ...entity }` / `{ items, paging }`; failure → `{ error,
//   fields? }` with 4xx. Handlers map Row→API on read (INTEGER bools →
//   boolean, *_json parsed) and validate API→Row on write via the Stage-A
//   validators (src/leadgen/validation.ts). All SQL is .bind()
//   parameterized over fixed-literal table names.
//
// Contract notes carried by this module (04 §10.4 / §11.8):
//   * 03 §8.2 defines NO dedicated offers-rules route; §10.4 puts region
//     rules in the Offer editor — so `region_rules[]` (and `headers[]`)
//     ride the Offer GET/PATCH as replace-set nested collections.
//   * `placements[]` rides the same PATCH replace-set surface (03 §9.2
//     Basics "placement id" + 04 §10.1 "≥1 placement, exactly one default")
//     with one mechanical difference: leadgen_auction_offers references
//     placement rows BY NUMERIC ID (§7.4), so preserved rows (incoming
//     lgpl_ public_id) are UPDATEd in place — never delete-and-reinsert —
//     and a placement referenced by an auction refuses deletion.
//   * every payload-schema save creates the NEXT immutable version AND
//     makes it the offer's active schema (§11.8 "every save = a new
//     immutable version"); versions are never updated or deleted.
//   * the 03 §8.2 Shared `/verticals` + `/activities` endpoints live here
//     too — DISTINCT filter options unioned across the three
//     vertical/activity-carrying entities (fixed-literal reads).

import type { Context } from "hono";
import { leadgenPublicChange } from "../../edge/leadgen-change";
import { cacheExecutionCtx } from "../../public/html-pipeline";
import { parseQuoteRoutingRule } from "../../public/leadgen/resolver";
import {
  resolveAllowedOutboundSecretReference,
  type Env,
  type OutboundSecretReferenceFailureCode,
} from "../../env";
import { isPublicId, mintPublicId, type PublicIdKind } from "../../leadgen/ids";
// The offer API-token vault: the operator pastes a token, we seal it here and
// store only ciphertext. Only offerHolds opens one, to compare it.
import {
  OFFER_API_TOKEN_VALUE_MAX,
  offerApiTokenVaultAvailable,
  resolveOfferApiToken,
  sealOfferApiToken,
} from "../../leadgen/offer-api-token";
import { timingSafeEqualBytes } from "../../public/leadgen/attempt";
import { readCapStatus, capExceeded } from "../../leadgen/caps";
import {
  CLICKOUT_META_DATASET_RE,
  CLICKOUT_META_EVENT_NAMES,
  CLICKOUT_META_MULTIPLIER_MAX,
  CLICKOUT_META_TEST_CODE_RE,
  clickoutMetaEventName,
} from "../../leadgen/clickout-meta";
import { STATIC_CREATIVE_FIELDS, validateStaticCreativeField } from "../../leadgen/static-creative";
import { normalizeToUsd } from "../../leadgen/fx";
import { isSendOnlyOffer, normalizeSendOnlyInput, parseSendOnly } from "../../leadgen/send-only";
import { validateBannerUrlTemplate, normalizeTemplate, findUnknownMacros } from "../../leadgen/macros";
import { parseWaterfallTiers } from "../../leadgen/auction-rules";
import { guardNumbered, guardRecord, numberedTag, recordTag, staleRecord, wantsLookVersion } from "./record-etag";
import {
  inferSchemaFromExample,
  splitPayloadSchemaErrors,
  validatePayloadSchema,
  type LeadgenPayloadNode,
} from "../../leadgen/payload";
import { COMPONENT_CATALOG } from "../../public/leadgen/components/registry";
import { flattenComponents, type LeadgenComponentNode } from "../../public/leadgen/components/content-schema";
// R2 P5 F9 (SRC-6B): THE canonical answer-space derivation — the same function
// normalizeAnswers runs over the submitted envelope. Imported (never re-listed,
// never per-type re-derived) so the §6.2 picker cannot drift from the keys the
// visitor actually records, for EVERY component type.
import { fieldsOf as leadgenAnswerFieldsOf } from "../../leadgen/answers";
// P8-5 L1: the renderer's OWN section-context pair — which node answers which
// key (collectAnswerKeyClaims) and therefore which keys are foreign to a given
// node (foreignAnswerKeysIn). Passing them to the derivation above resolves a
// maps.fills rename exactly as renderSectionComponents resolves it, so this
// picker offers the key the markup will carry and never both candidates.
import {
  collectAnswerKeyClaims,
  foreignAnswerKeysIn,
} from "../../public/leadgen/components/presets";
import {
  LEADGEN_BID_SOURCES,
  LEADGEN_CAP_COUNT_BY,
  LEADGEN_EXECUTION_MODES,
  LEADGEN_HEADER_VALUE_KINDS,
  LEADGEN_OFFER_TYPES,
  LEADGEN_REQUEST_METHODS,
  LEADGEN_TEST_STATUS_SUBSELECT,
  LEADGEN_TOKEN_PLACEMENTS,
  LEADGEN_TRACKING_METHODS,
  effectiveLeadgenTestStatus,
  evaluateDynamicOffersEligibility,
  isAbsoluteHttpUrl,
  isValidTimezone,
  validateClientModeConstraints,
  validateOfferCapFields,
  validateOfferCreate,
  orderProblem,
  validateRegionRule,
  type FieldErrors,
  type LeadgenDynamicEligibilityVerdict,
  type LeadgenOfferTestStatus,
  type LeadgenRegionRuleCreateInput,
} from "../../leadgen/validation";
import { buildWhereClause, type FilterCondition } from "../query-filters";
import type {
  LeadgenHeaderValueKind,
  LeadgenOfferApi,
  LeadgenOfferHeaderRow,
  LeadgenOfferPayloadSchemaRow,
  LeadgenOfferPlacementRow,
  LeadgenOfferRegionRuleRow,
  LeadgenOfferRow,
  LeadgenOfferStatus,
  LeadgenPayloadSchemaSource,
  LeadgenQuoteRoutingRuleRow,
} from "./db-types";
import { offerHasOwnClickUrl } from "../../leadgen/macros";

export type AdminContext = Context<{ Bindings: Env }>;

// Capture affected variant IDs in the content transaction. Shell writers also
// bump their KV key and ETag here, using UPDATE ... RETURNING id for the scope.
export async function commitLeadgenContentChange(
  c: AdminContext, writes: D1PreparedStatement[], variantScope: D1PreparedStatement, reason: string,
): Promise<number> {
  const [affected] = await c.env.DB.batch<{ id: number }>([variantScope, ...writes]);
  const variantIds = (affected?.results ?? []).map(row => row.id);
  if (variantIds.length) {
    await leadgenPublicChange(c.env, cacheExecutionCtx(c) as ExecutionContext | undefined, { variantIds, reason });
  }
  return Number(affected?.meta.changes ?? 0);
}

// #11 (K2): an auction's stored type is worked out from its offers, never at
// run time: "dynamic" when any attached offer (any status) asks its partner for
// a price, else "static". Run after the offer list or an offer's
// calls_provider_api changes; a row already right is not written.
const AUCTION_TYPE_FROM_OFFERS = `CASE WHEN EXISTS (SELECT 1 FROM leadgen_auction_offers ao JOIN leadgen_offers o ON o.id = ao.offer_id
  WHERE ao.auction_id = leadgen_auctions.id AND o.calls_provider_api = 1) THEN 'dynamic' ELSE 'static' END`;
export function recomputeAuctionTypes(db: D1Database, auctionWhere: string, id: number): D1PreparedStatement {
  return db
    .prepare(`UPDATE leadgen_auctions SET auction_type = ${AUCTION_TYPE_FROM_OFFERS} WHERE ${auctionWhere} AND auction_type IS NOT ${AUCTION_TYPE_FROM_OFFERS}`)
    .bind(id);
}

// Every bundle stores clickEvents. A valid funnel pixel already installs the
// listener, so those consumers need the purge alone.
export async function auctionClickScriptBump(
  db: D1Database, changedAuctionsSql: string, ...bindings: unknown[]
): Promise<D1PreparedStatement | null> {
  // 0058 introduced offer tracking, 0064 the independent funnel pixel.
  const schema = await db.prepare(`SELECT
    EXISTS (SELECT 1 FROM pragma_table_info('leadgen_offers') WHERE name = 'clickout_meta_conversion') AS offers,
    EXISTS (SELECT 1 FROM pragma_table_info('leadgen_funnels') WHERE name = 'meta_pixel_id') AS funnels`)
    .first<{ offers: number; funnels: number }>();
  if (!schema?.offers) return null;
  // The admin stores a trimmed ID. Match funnelMetaPixelId's 5–20 digits,
  // including its trim of older stored values.
  const pixel = schema.funnels ? "trim(meta_pixel_id, ?)" : "NULL";
  const bump = db.prepare(`WITH changed_auctions(id) AS (` + changedAuctionsSql + `),
    active_funnels AS (SELECT id AS active_id, ` + pixel + ` AS pixel FROM leadgen_funnels WHERE status = 'active')
    UPDATE leadgen_funnel_variants SET content_version = content_version + CASE
      WHEN length(pixel) BETWEEN 5 AND 20 AND pixel NOT GLOB '*[^0-9]*' THEN 0 ELSE 1 END
    FROM active_funnels WHERE funnel_id = active_id AND status = 'active'
      AND auction_id IN (SELECT id FROM changed_auctions) RETURNING id`);
  // SQLite trim defaults to one ASCII space. JS String.trim() also accepts
  // these whitespace and line terminator characters on the serving path.
  const whitespace = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
  return schema.funnels ? bump.bind(...bindings, whitespace) : bump.bind(...bindings);
}

// 03 §8.4: paging shape identical to Listicles.
export interface Paging {
  page: number;
  page_size: number;
  total: number;
  has_next: boolean;
  has_prev: boolean;
}

// Mirrors the listicles pager: page >= 1, page_size 1-100 (default 25).
export function parsePaging(c: AdminContext): { page: number; pageSize: number; offset: number } {
  const pageRaw = parseInt(c.req.query("page") ?? "1", 10);
  const sizeRaw = parseInt(c.req.query("page_size") ?? "25", 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const pageSize = Number.isFinite(sizeRaw) && sizeRaw > 0 && sizeRaw <= 100 ? sizeRaw : 25;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function buildPaging(page: number, pageSize: number, total: number): Paging {
  return {
    page,
    page_size: pageSize,
    total,
    has_next: (page - 1) * pageSize + pageSize < total,
    has_prev: page > 1,
  };
}

// :id route params accept EITHER the internal numeric id (repo convention)
// or the stable public id (03 §8.1 — resolved through the ids.ts checker,
// so a malformed value or another kind's public id is a plain 404).
export function idSelector(
  kind: PublicIdKind,
  idParam: string,
): { column: "id" | "public_id"; value: number | string } | null {
  const trimmed = idParam.trim();
  if (trimmed === "") return null;
  if (/^\d+$/.test(trimmed)) {
    const id = parseInt(trimmed, 10);
    if (!Number.isFinite(id) || id <= 0) return null;
    return { column: "id", value: id };
  }
  if (isPublicId(kind, trimmed)) return { column: "public_id", value: trimmed };
  return null;
}

// JSON columns parse defensively on read: a corrupt stored value maps to
// null instead of failing the whole response (dedicated try/catch, D1 rule).
export function parseJsonColumn(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export async function readJsonBody(c: AdminContext): Promise<Record<string, unknown> | null> {
  try {
    const body = (await c.req.json()) as unknown;
    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

// Escape LIKE wildcards in user-supplied search text; every LIKE clause in
// this module pairs with ESCAPE '\'.
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// --- small local helpers (the validation.ts private idiom) ------------------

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

const LEADGEN_OFFER_STATUSES = [
  "active",
  "paused",
  "archived",
] as const satisfies readonly LeadgenOfferStatus[];

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
// Wrangler secret names are env keys — identifier grammar keeps readEnvSecret
// lookups well-formed (§30.2: the secret NAME is what lives in D1).
const SECRET_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
// RFC 9110 token grammar for header/param names — rejects header injection
// (colons, CR/LF, spaces) at save time.
const HTTP_TOKEN_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

function outboundSecretReferenceError(code: OutboundSecretReferenceFailureCode): string {
  switch (code) {
    case "invalid_syntax":
      return "must be a valid secret binding name";
    case "infrastructure_reference":
      return "must not reference an infrastructure, signing, storage, or database credential";
    case "prefix_required":
      return "new outbound secret references must use the OFFER_TOKEN_ prefix";
    case "not_allowed":
      return "must be explicitly listed in LEADGEN_ALLOWED_OUTBOUND_SECRET_REFS";
    case "binding_missing":
      return "the allowlisted secret binding is missing or empty";
  }
}

// ---------------------------------------------------------------------------
// Row resolution + Row→API mapping (03 §8.5)
// ---------------------------------------------------------------------------

export async function resolveOfferRow(
  db: D1Database,
  idParam: string,
): Promise<LeadgenOfferRow | null> {
  const selector = idSelector("offer", idParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_offers WHERE id = ? LIMIT 1"
      : "SELECT * FROM leadgen_offers WHERE public_id = ? LIMIT 1";
  const row = await db.prepare(sql).bind(selector.value).first<LeadgenOfferRow>();
  return row ?? null;
}

export function offerRowToApi(row: LeadgenOfferRow): LeadgenOfferApi {
  // The vault columns are DELETED from the projection, not merely omitted from
  // the type: `...row` would otherwise carry the ciphertext into every offer
  // response (and from there into the editor page). Only presence + the paste
  // timestamp are operator-visible.
  const { api_token_cipher, api_token_key_id, ...rest } = row;
  return {
    ...rest,
    calls_provider_api: row.calls_provider_api !== 0,
    cap_enabled: row.cap_enabled !== 0,
    clickout_meta_conversion: (row.clickout_meta_conversion ?? 0) !== 0,
    clickout_meta_dataset_id: row.clickout_meta_dataset_id ?? null,
    clickout_meta_event_name: row.clickout_meta_event_name ?? null,
    clickout_meta_value: row.clickout_meta_value ?? null,
    clickout_meta_value_multiplier: row.clickout_meta_value_multiplier ?? 1,
    clickout_meta_test_event_code: row.clickout_meta_test_event_code ?? null,
    clickout_meta_last_status: row.clickout_meta_last_status ?? null,
    clickout_meta_last_detail: row.clickout_meta_last_detail ?? null,
    clickout_meta_last_at: row.clickout_meta_last_at ?? null,
    static_brand_name: row.static_brand_name ?? null,
    static_logo_url: row.static_logo_url ?? null,
    static_headline: row.static_headline ?? null,
    static_subheadline: row.static_subheadline ?? null,
    static_disclaimer: row.static_disclaimer ?? null,
    send_only_json: row.send_only_json ?? null,
    api_token_present: typeof api_token_cipher === "string" && api_token_cipher.trim() !== ""
      && (api_token_key_id === "lgok1" || api_token_key_id === "lgok2"),
    api_token_updated_at: row.api_token_updated_at ?? null,
    // Can be a redirect target: the click route can send a visitor to this
    // Offer with no provider response behind the click (its own URL).
    has_own_click_url: offerHasOwnClickUrl(row.banner_url_template),
    // 0068: "Send the lead only, no card" in the static-bid request mode — the
    // Offer never shows a card, so pickers leave it out of redirect targets.
    send_only: isSendOnlyOffer(row),
  };
}

function placementRowToApi(row: LeadgenOfferPlacementRow): Record<string, unknown> {
  return { ...row, is_default: row.is_default !== 0 };
}

function regionRuleRowToApi(row: LeadgenOfferRegionRuleRow): Record<string, unknown> {
  return {
    ...row,
    values_json: parseJsonColumn(row.values_json),
    enabled: row.enabled !== 0,
  };
}

function schemaRowToApi(row: LeadgenOfferPayloadSchemaRow): Record<string, unknown> {
  return {
    ...row,
    schema_json: parseJsonColumn(row.schema_json),
    sample_response_json: parseJsonColumn(row.sample_response_json),
    carrier_parse_json: parseJsonColumn(row.carrier_parse_json),
  };
}

// v2.5 12 §12.5: the ADDITIVE `field_label` on schema-field projections —
// DERIVED from the schema, no storage change. The schema node's authored
// `label` wins; absent one, the leaf path segment is humanized (snake/kebab →
// spaces, first letter capitalized: `loan_amount` → "Loan amount") so the
// §12.1 mapping panel always has an operator-readable Field cell and the raw
// path can retreat to tooltip + Advanced.
export function deriveFieldLabel(label: unknown, path: string): string {
  if (typeof label === "string" && label.trim() !== "") return label.trim();
  const leaf = path.split(".").pop() ?? path;
  const words = leaf.replace(/[_-]+/g, " ").trim();
  if (words === "") return path;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export async function readOfferHeaders(db: D1Database, offerId: number): Promise<LeadgenOfferHeaderRow[]> {
  const result = await db
    .prepare(
      "SELECT id, offer_id, header_name, value_kind, value_text, created_at FROM leadgen_offer_headers WHERE offer_id = ? ORDER BY id ASC",
    )
    .bind(offerId)
    .all<LeadgenOfferHeaderRow>();
  return result.results ?? [];
}

export async function readOfferPlacements(
  db: D1Database,
  offerId: number,
): Promise<LeadgenOfferPlacementRow[]> {
  const result = await db
    .prepare(
      "SELECT * FROM leadgen_offer_placements WHERE offer_id = ? ORDER BY is_default DESC, id ASC",
    )
    .bind(offerId)
    .all<LeadgenOfferPlacementRow>();
  return result.results ?? [];
}

// fix-contract v2.4 05 §5.1 (R4): the ADDITIVE per-offer eligibility verdict
// riding the Offer GET/list responses — the SAME shared loader the auctions
// PUT warnings + the R5 activation preflight consume (never recomputed
// client-side). Live auctions run against production endpoints, so the admin
// surfaces evaluate "production". Static offers come back trivially eligible;
// the UI keys its rendering on calls_provider_api. A loader failure yields
// null (the UI renders nothing) — the read surfaces stay fail-open.
async function offerEligibilityVerdicts(
  db: D1Database,
  offerIds: readonly number[],
): Promise<Map<number, LeadgenDynamicEligibilityVerdict>> {
  const out = new Map<number, LeadgenDynamicEligibilityVerdict>();
  if (offerIds.length === 0) return out;
  try {
    const rows = await evaluateDynamicOffersEligibility(db, offerIds, "production");
    for (const [id, row] of rows) {
      out.set(id, { eligible: row.verdict.eligible, reasons: [...row.verdict.reasons] });
    }
  } catch (err) {
    /* additive read — never break the GET/list on an eligibility read error,
       but leave a diagnostic trace (m9): a silently-null verdict is
       indistinguishable from "not evaluated" in the UI. */
    console.warn("[lg-eligibility] loader failed", err instanceof Error ? err.name : String(err));
  }
  return out;
}

// §6.1 (fix-contract v2.4): the ADDITIVE `last_test_at` riding the Offer
// detail responses. OWNER 2026-09-03: this read MAX(created_at) over the
// Offer's Test-tool provider-log rows — the same 7-day-pruned table the
// eligibility gate read — so the operator's "last tested" display ALSO went
// blank after a week, right as the Offer silently became ineligible. It now
// reads the durable verdict timestamp (migration 0057), the same column
// LEADGEN_TEST_STATUS_SUBSELECT resolves, so the display and the gate can
// never disagree. Fail-open: a read error yields nulls.
// X11 (OWNER 2026-11-05, decision 3): `last_test_source` ('test' | 'auction')
// rides beside it, so the "Blocked from live auction" banner and the Test tab
// note can say a failure came "from the Test tab at <time> UTC".
// X11 review 1: a 'failed' left by a live call (source 'auction', written
// before X11) counts as tested, so every screen shows it as passed
// (effectiveLeadgenTestStatus). Its stored time is the time of that live
// FAILURE, so it returns no time: the Payload tab chip then reads plain
// "Test: passed", never "passed at <time of the failure>". The next live 2xx
// writes 'passed' with a fresh time and the time comes back.
async function offerLastTest(
  db: D1Database,
  offerPublicId: string,
): Promise<{ last_test_at: string | null; last_test_source: string | null }> {
  try {
    const row = await db
      .prepare(
        "SELECT last_test_status AS status, last_test_at AS t, last_test_source AS src FROM leadgen_offers WHERE public_id = ?",
      )
      .bind(offerPublicId)
      .first<{ status: string | null; t: number | null; src: string | null }>();
    const t = row?.t;
    const failedByLiveCall = row?.status === "failed" && row?.src === "auction";
    return {
      last_test_at:
        !failedByLiveCall && typeof t === "number" && Number.isFinite(t) ? new Date(t * 1000).toISOString() : null,
      last_test_source: typeof row?.src === "string" ? row.src : null,
    };
  } catch (err) {
    console.warn("[lg-last-test] loader failed", err instanceof Error ? err.name : String(err));
    return { last_test_at: null, last_test_source: null };
  }
}

// ---------------------------------------------------------------------------
// fix-contract v2.4 12 Phase-2: the ADDITIVE `builder_context` projection the
// rebuilt payload-builder UI reads off the Offer GET — the ACTIVE schema's
// parsed node list (per-node `source` included, §6.2 grouped source picker)
// plus the ANSWER-FIELD UNIVERSE feeding the §6.2 "User answer" picker and the
// §6.10 condition-field dropdown.
// ---------------------------------------------------------------------------

// One answer key a funnel question records. The pinned builder_context row
// projects {internal_field, section_public_id, section_name, answer_type,
// choice_count}; the extra component fields feed the B4 sample-answer
// generator (payload-builder-handlers.ts) so both surfaces read ONE loader.
export interface LeadgenAnswerFieldEntry {
  internal_field: string;
  section_public_id: string;
  section_name: string;
  answer_type: string;
  choice_count: number;
  component_type: string;
  choices: Array<{ value: string | number | boolean; label: string }>;
  props: Record<string, unknown>;
}

function isChoicePrimitive(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

// The ANSWER-FIELD UNIVERSE: every answer key a funnel question records, from
// EVERY active Section — parse each Section's content_json and project EVERY
// component through the ONE canonical answer-space derivation (answers.ts
// fieldsOf — see the SRC-6B block below), so each component contributes exactly
// the answer keys the visitor will record: the two {base}_min/{base}_max
// numbers of a dual_range/from_to slider, an Address's sub-fields, a
// NameFieldsGroup's first/last, the scalar internal_field of every other
// question — and NOTHING for a non-producing node. answer_type is the
// derivation's own type, falling back to the catalog's `produces` only when a
// node carries an empty one. ONE query, no bound params; rows ordered by
// section_name for a deterministic picker; per-Section duplicate
// internal_fields keep the first (the SAME key declared by two Sections keeps
// both rows — the picker groups by Section and says who declares what).
//
// OWNER RULING 2026-08-11 (verbatim): "in the funnel itself we are mapping for
// each question the field that should be filled by the user's answer. you made
// it mandatory to map the section that is answering the field in the payload
// which makes no sense! we are doing the opposite, we are mapping questions
// with the right field and not the fields with sections!"
//
// So the universe is NOT scoped by the Offer↔Section relationship
// (leadgen_section_available_offers) any more. That join was the defect: the
// table had ZERO rows product-wide, so the §6.2 answer picker was EMPTY for
// every Offer and the panel told the operator to go link Sections to the Offer
// — the inverted direction — before he could map a single answer. A payload
// field references a FIELD NAME (the one a question declares in the Section
// studio's "Field name" input); which Section happens to ask it is INFORMATION
// the picker shows, never a precondition.
//
// Nor is it scoped by vertical/activity: those are free-text on both sides and
// already disagree in production (the ADT offer is "Home Security"/"Leadgen"
// while its Sections are "Home"/"Insurance"), so scoping would re-create the
// same empty-picker dead end. Volume is bounded by the Section inventory (33
// active Sections ⇒ ~35 keys in production today) and the picker is searchable.
export async function readAnswerFieldUniverse(
  db: D1Database,
): Promise<LeadgenAnswerFieldEntry[]> {
  const sections = await db
    .prepare(
      `SELECT s.public_id, s.section_name, s.content_json
       FROM leadgen_sections s
       WHERE s.status = 'active'
       ORDER BY s.section_name ASC, s.id ASC`,
    )
    .all<{ public_id: string; section_name: string; content_json: string }>();

  const out: LeadgenAnswerFieldEntry[] = [];
  for (const section of sections.results ?? []) {
    const parsed = parseJsonColumn(section.content_json);
    if (!isRecord(parsed) || !Array.isArray(parsed["components"])) continue;
    const seen = new Set<string>();
    // §8.5: iterate the canonical FLATTENED projection so a question nested
    // inside a layout container (Stack/CardPanel/…) still contributes its
    // internal_field to the §6.2 answer-field picker, the condition `when`
    // source list, and the sample-answer enum metadata. flattenComponents is
    // THE shared consumer path (content-schema.ts §8.5); flat legacy content
    // flattens to itself so a container-free Section's projection (order +
    // fields) is unchanged. The per-node isRecord guard + `seen` dedupe below
    // are preserved unchanged.
    const topLevel = parsed["components"] as unknown as LeadgenComponentNode[];
    // P8-5 L1 — the section's answer-key ownership map, computed ONCE per
    // section from the whole tree, exactly the shape (and the exact function)
    // renderSectionComponents computes once per render. It is what turns each
    // entry below from "one of the names this node MIGHT record under" into
    // "the name it WILL record under": a props.maps.fills.<slot> rename onto a
    // key a SIBLING question already answers is DECLINED by the renderer
    // (presets.ts m9AddressRenderedFieldName), so the box carries
    // `{base}_{slot}` instead. Without this context the projection listed BOTH
    // names, and §4 R3's corollary forbids that here: this list is not an
    // internal universe, it is the §6.2 picker's <option> set — an operator maps
    // the key they pick to a buyer field, and a key no box records is a buyer
    // field empty forever and a §6.10 condition that can never fire.
    const answerKeyClaims = collectAnswerKeyClaims(topLevel);
    for (const raw of flattenComponents(topLevel) as unknown[]) {
      if (!isRecord(raw)) continue;
      // The node's own key, used ONLY to tell a DERIVED sub-field apart from
      // the scalar base below. A node may carry none (NameFieldsGroup) — the
      // derivation still speaks for it, so this is no longer a skip condition.
      const internalField = typeof raw["internal_field"] === "string" ? raw["internal_field"] : "";
      const componentType = typeof raw["type"] === "string" ? raw["type"] : "";
      const catalogProduces = Object.prototype.hasOwnProperty.call(COMPONENT_CATALOG, componentType)
        ? COMPONENT_CATALOG[componentType as keyof typeof COMPONENT_CATALOG].produces
        : null;
      const choices: Array<{ value: string | number | boolean; label: string }> = [];
      if (Array.isArray(raw["choices"])) {
        for (const choice of raw["choices"]) {
          if (!isRecord(choice) || !isChoicePrimitive(choice["value"])) continue;
          choices.push({
            value: choice["value"],
            label: typeof choice["label"] === "string" ? choice["label"] : String(choice["value"]),
          });
        }
      }
      // R2 P5 F9 (SRC-6B) — EVERY component projects the answer keys the
      // VISITOR ACTUALLY RECORDS, from the ONE canonical derivation.
      //
      // Owner A.1 #6 (verbatim): "Also, be aware that every component that
      // include more than one field- each field is potentially answering
      // another offer field in different formats per offer!!!" — that is only
      // authorable by CLICKING (contract §5.6: through the payload builder's
      // UI, never raw JSON) if each sub-field's IDENTITY is offered here.
      //
      // F8 fixed the ADDRESS case by name. That was type-specific and the
      // owner's clause is not: `fieldsOf` (answers.ts — the derivation
      // normalizeAnswers runs over the submitted envelope) already expands a
      // dual_range/from_to slider into {base}_min/{base}_max NUMBERS (§6.8 M7),
      // a NameFieldsGroup into its first/last, an Address into its recorded
      // sub-fields, and returns NOTHING for a non-producing node — its own
      // comment says these exist "so the field universe, rules pickers and
      // per-offer mapping see them", and this picker is that per-offer mapping.
      // So the per-type branch is GONE: one derivation, every consumer, every
      // component type — including any future one, with no second list to drift
      // (the ADJ-N24 class).
      //
      // Consequences, all deliberate: a from_to slider offers its two sub-
      // fields and NOT the base (no visitor ever records the base); a
      // NameFieldsGroup carrying no internal_field of its own now surfaces at
      // all; a ValidationError/HelperText that REFERENCES a question's field
      // stops claiming one; and a lone `full_address` Address takes the
      // derivation's "string" (it is one text input), not the catalog's
      // "object". Each entry's answer_type is the derivation's, falling back to
      // the catalog only for a node carrying an empty one.
      for (const spec of leadgenAnswerFieldsOf(
        raw as unknown as LeadgenComponentNode,
        foreignAnswerKeysIn(answerKeyClaims, raw as unknown as LeadgenComponentNode),
      )) {
        if (seen.has(spec.field)) continue;
        seen.add(spec.field);
        // A DERIVED sub-field carries no enum domain of its own ⇒ 0 choices.
        // The scalar base entry keeps the node's own metadata exactly as before.
        const isDerivedSubField = spec.field !== internalField;
        // Stored content_json is untyped JSON: a node CAN carry answer_type ""
        // (which the derivation passes straight through), so the catalog
        // fallback the pre-F9 projection applied is preserved for that case.
        const derivedType: string = spec.answerType;
        out.push({
          internal_field: spec.field,
          section_public_id: section.public_id,
          section_name: section.section_name,
          answer_type: derivedType !== "" ? derivedType : (catalogProduces ?? "string"),
          choice_count: isDerivedSubField ? 0 : choices.length,
          component_type: componentType,
          choices: isDerivedSubField ? [] : choices,
          props: isRecord(raw["props"]) ? (raw["props"] as Record<string, unknown>) : {},
        });
      }
    }
  }
  return out;
}

// The Section-owned bindings for ONE Offer, projected for the payload builder's
// READ-ONLY "filled from Sections" card (owner ruling 2026-08-12: the payload
// builder shows who fills a field, it never authors it). Keyed by the payload
// field path — the same identity payload.ts bindAnswerNode resolves through.
export interface LeadgenOfferAnswerMappingRow {
  path: string;
  section_public_id: string;
  section_name: string;
  question_key: string;
  internal_field: string;
  answer_type: string;
  has_value_map: boolean;
  has_transform: boolean;
  mapping_status: string;
}

export async function readOfferAnswerMappings(
  db: D1Database,
  offerId: number,
): Promise<LeadgenOfferAnswerMappingRow[]> {
  const res = await db
    .prepare(
      `SELECT m.offer_payload_field_path AS path, s.public_id AS section_public_id,
              s.section_name AS section_name, m.question_key AS question_key,
              m.internal_field AS internal_field, m.answer_type AS answer_type,
              m.output_value_map_json AS output_value_map_json, m.transform_json AS transform_json,
              m.mapping_status AS mapping_status
         FROM leadgen_section_answer_maps m
         JOIN leadgen_sections s ON s.id = m.section_id
        WHERE m.offer_id = ?
        ORDER BY s.section_name ASC, m.id ASC`,
    )
    .bind(offerId)
    .all<{
      path: string;
      section_public_id: string;
      section_name: string;
      question_key: string;
      internal_field: string;
      answer_type: string;
      output_value_map_json: string | null;
      transform_json: string | null;
      mapping_status: string;
    }>();
  return (res.results ?? []).map((r) => ({
    path: r.path,
    section_public_id: r.section_public_id,
    section_name: r.section_name,
    question_key: r.question_key,
    internal_field: r.internal_field,
    answer_type: r.answer_type,
    has_value_map: r.output_value_map_json !== null && r.output_value_map_json.trim() !== "",
    has_transform: r.transform_json !== null && r.transform_json.trim() !== "",
    mapping_status: r.mapping_status,
  }));
}

// Follow a payload-field rename with its Section mappings: exact path match +
// dotted-prefix descendants, per rename, in ONE batch. Returns how many rows
// moved (0 when the body carries no renames). Deliberately tolerant — a
// malformed entry is skipped, never a 400: the schema version is already saved
// and losing the rewrite must not lose the save.
async function rewriteAnswerMapPaths(
  db: D1Database,
  offerId: number,
  raw: unknown,
): Promise<number> {
  if (!Array.isArray(raw) || raw.length === 0) return 0;
  const statements = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const from = typeof entry["from"] === "string" ? entry["from"].trim() : "";
    const to = typeof entry["to"] === "string" ? entry["to"].trim() : "";
    if (from === "" || to === "" || from === to) continue;
    statements.push(
      db
        .prepare(
          `UPDATE leadgen_section_answer_maps
              SET offer_payload_field_path = ?
            WHERE offer_id = ? AND offer_payload_field_path = ?`,
        )
        .bind(to, offerId, from),
      db
        .prepare(
          `UPDATE leadgen_section_answer_maps
              SET offer_payload_field_path = ? || substr(offer_payload_field_path, ?)
            WHERE offer_id = ? AND offer_payload_field_path LIKE ? ESCAPE '\\'`,
        )
        .bind(to, from.length + 1, offerId, `${escapeLike(from)}.%`),
    );
  }
  if (statements.length === 0) return 0;
  const results = await db.batch(statements);
  let moved = 0;
  for (const r of results) {
    const changes = (r.meta as { changes?: number } | undefined)?.changes;
    if (typeof changes === "number") moved += changes;
  }
  return moved;
}

// The ACTIVE schema's parsed node list (defensive: an unreadable stored
// schema yields nodes:[] — the B7 gates own error surfacing, this projection
// only feeds the tree/editor).
async function offerBuilderContext(
  db: D1Database,
  row: LeadgenOfferRow,
): Promise<Record<string, unknown>> {
  let activeSchema: Record<string, unknown> | null = null;
  if (row.active_payload_schema_id !== null) {
    const schemaRow = await db
      .prepare(
        "SELECT id, public_id, version, schema_json FROM leadgen_offer_payload_schemas WHERE id = ? LIMIT 1",
      )
      .bind(row.active_payload_schema_id)
      .first<{ id: number; public_id: string; version: number; schema_json: string }>();
    if (schemaRow) {
      const parsed = parseJsonColumn(schemaRow.schema_json);
      const rawNodes: LeadgenPayloadNode[] =
        isRecord(parsed) && isRecord(parsed["root"]) && Array.isArray(parsed["root"]["children"])
          ? (parsed["root"]["children"].filter(isRecord) as unknown as LeadgenPayloadNode[])
          : [];
      // 12 §12.5: every projected schema node rides an ADDITIVE `field_label`
      // (authored label > humanized leaf) — derived, never stored.
      const nodes = rawNodes.map((node) => ({
        ...node,
        field_label: deriveFieldLabel(node.label, typeof node.path === "string" ? node.path : ""),
      }));
      activeSchema = {
        id: schemaRow.id,
        public_id: schemaRow.public_id,
        version: schemaRow.version,
        nodes,
      };
    }
  }
  const answerFields = await readAnswerFieldUniverse(db);
  // answer_mappings = WHO fills each answer field (the Section tab's rows, the
  // one binding truth). answer_fields stays for the §6.10 condition `when`
  // picker ONLY — a condition is a predicate over the answer space, not a
  // binding, so offering the field universe there creates no second truth.
  const answerMappings = await readOfferAnswerMappings(db, row.id);
  return {
    active_schema: activeSchema,
    answer_mappings: answerMappings,
    answer_fields: answerFields.map((f) => ({
      internal_field: f.internal_field,
      section_public_id: f.section_public_id,
      section_name: f.section_name,
      answer_type: f.answer_type,
      choice_count: f.choice_count,
      // §6.10 (F-1): the field's Section choices ({label, value}) ride the
      // projection so the condition-value input can render a typed dropdown /
      // chips entry for enum fields. Additive — readAnswerFieldUniverse
      // already collected them; the projection just stopped dropping them.
      choices: f.choices,
    })),
  };
}

// The Offer detail shape: the mapped API row + its three editor collections
// (placements seed with the offer, §10.1, and ride the PATCH replace-set;
// headers + region rules ride the editor tabs, §10.4/§11.3 — no dedicated
// routes in 03 §8.2) + the additive 05 §5.1 `eligibility` verdict + the
// additive Phase-2 `builder_context` projection (above) + the additive §6.1
// `last_test_at` timestamp + (X11) the additive `last_test_source`.
async function offerDetailJson(
  db: D1Database,
  row: LeadgenOfferRow,
): Promise<Record<string, unknown>> {
  const placements = await readOfferPlacements(db, row.id);
  const headers = await readOfferHeaders(db, row.id);
  const rules = await db
    .prepare(
      "SELECT * FROM leadgen_offer_region_rules WHERE offer_id = ? ORDER BY priority ASC, id ASC",
    )
    .bind(row.id)
    .all<LeadgenOfferRegionRuleRow>();
  const eligibility = await offerEligibilityVerdicts(db, [row.id]);
  return {
    ...offerRowToApi(row),
    placements: placements.map(placementRowToApi),
    headers,
    region_rules: (rules.results ?? []).map(regionRuleRowToApi),
    eligibility: eligibility.get(row.id) ?? null,
    builder_context: await offerBuilderContext(db, row),
    ...(await offerLastTest(db, row.public_id)),
  };
}

// ---------------------------------------------------------------------------
// GET /offers — list + the 7 §8.2/§9.2 filters + pager
// ---------------------------------------------------------------------------

// The list row carries the DEFAULT placement (LEFT JOIN on the §7.1 partial
// unique index) so the §9.2 "placement id" column renders without an N+1,
// plus the F5 (07 §7.1) per-row Test-status chip value (correlated subselect
// — still ONE query for the whole page).
type LeadgenOfferListRow = LeadgenOfferRow & {
  default_placement_id: string | null;
  default_placement_public_id: string | null;
  test_status: LeadgenOfferTestStatus | null;
  test_source: string | null;
};

export async function listOffersHandler(c: AdminContext): Promise<Response> {
  const search = c.req.query("search")?.trim() ?? "";
  const provider = c.req.query("provider")?.trim() ?? "";
  const vertical = c.req.query("vertical")?.trim() ?? "";
  const activity = c.req.query("activity")?.trim() ?? "";
  const status = c.req.query("status")?.trim() ?? "";
  const offerType = c.req.query("offer_type")?.trim() ?? "";
  const dynamicRaw = c.req.query("dynamic")?.trim() ?? "";

  if (status !== "" && !(LEADGEN_OFFER_STATUSES as readonly string[]).includes(status)) {
    return c.json(
      {
        error: "Validation failed",
        fields: { status: `status must be one of ${LEADGEN_OFFER_STATUSES.join("|")}` },
      },
      400,
    );
  }
  if (offerType !== "" && !(LEADGEN_OFFER_TYPES as readonly string[]).includes(offerType)) {
    return c.json(
      {
        error: "Validation failed",
        fields: { offer_type: `offer_type must be one of ${LEADGEN_OFFER_TYPES.join("|")}` },
      },
      400,
    );
  }
  // §8.2 `dynamic` filter maps onto the calls_provider_api flag (§10.2).
  let dynamicFlag: number | null = null;
  if (dynamicRaw !== "") {
    if (dynamicRaw === "1" || dynamicRaw === "true") dynamicFlag = 1;
    else if (dynamicRaw === "0" || dynamicRaw === "false") dynamicFlag = 0;
    else {
      return c.json(
        { error: "Validation failed", fields: { dynamic: "dynamic must be one of 1|0|true|false" } },
        400,
      );
    }
  }

  const like = `%${escapeLike(search)}%`;
  const filters: FilterCondition[] = [
    {
      when: search !== "",
      clause:
        "(offer_name LIKE ? ESCAPE '\\' OR provider LIKE ? ESCAPE '\\' OR vertical LIKE ? ESCAPE '\\' OR activity LIKE ? ESCAPE '\\' OR tag LIKE ? ESCAPE '\\')",
      params: [like, like, like, like, like],
    },
    { when: provider !== "", clause: "provider = ?", params: [provider] },
    { when: vertical !== "", clause: "vertical = ?", params: [vertical] },
    { when: activity !== "", clause: "activity = ?", params: [activity] },
    { when: status !== "", clause: "status = ?", params: [status] },
    { when: offerType !== "", clause: "offer_type = ?", params: [offerType] },
    {
      when: dynamicFlag !== null,
      clause: "calls_provider_api = ?",
      params: [dynamicFlag ?? 0],
    },
  ];
  const { clause, params } = buildWhereClause(filters);
  const { page, pageSize, offset } = parsePaging(c);

  const rows = await c.env.DB.prepare(
    `SELECT o.*, dp.placement_id AS default_placement_id, dp.public_id AS default_placement_public_id,
            ${LEADGEN_TEST_STATUS_SUBSELECT} AS test_status, o.last_test_source AS test_source
     FROM leadgen_offers o
     LEFT JOIN leadgen_offer_placements dp ON dp.offer_id = o.id AND dp.is_default = 1
     WHERE ${clause} ORDER BY o.updated_at DESC, o.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, offset)
    .all<LeadgenOfferListRow>();
  const totalRow = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM leadgen_offers WHERE ${clause}`)
    .bind(...params)
    .first<{ n: number }>();
  const total = Number(totalRow?.n ?? 0);

  // 05 §5.1: one chunked eligibility read for the whole page (additive field
  // on every item — the §9.2 list badge column is server-verdict-driven).
  const pageRows = rows.results ?? [];
  const eligibility = await offerEligibilityVerdicts(
    c.env.DB,
    pageRows.map((row) => row.id),
  );

  return c.json({
    items: pageRows.map((row) => ({
      ...offerRowToApi(row),
      default_placement_id: row.default_placement_id ?? null,
      default_placement_public_id: row.default_placement_public_id ?? null,
      eligibility: eligibility.get(row.id) ?? null,
      // F5 (07 §7.1): the additive Test-status chip value — the durable
      // verdict on the Offer (LEADGEN_TEST_STATUS_SUBSELECT); NULL → untested.
      // X11: read through the gate's own rule, so a 'failed' a live request
      // left behind shows "Passed" beside the "Eligible" badge, never "Failed".
      test_status: effectiveLeadgenTestStatus(row.test_status, row.test_source) ?? "untested",
    })),
    paging: buildPaging(page, pageSize, total),
  });
}

type FixedPrice = Pick<LeadgenOfferRow, "status" | "bid_source" | "send_only_json" | "static_bid_value" | "static_bid_currency">;
/** The offer bids its own fixed price, so a price that counts as 0 never wins. A send-only offer bids nothing here. */
export const competesAtFixedPrice = (offer: Pick<FixedPrice, "status" | "bid_source"> & Partial<Pick<FixedPrice, "send_only_json">>): boolean =>
  offer.status === "active" && offer.bid_source === "static" && (offer.send_only_json ?? null) === null;
/** The auction counts a price in a currency without a rate as 0 (leadgen/fx.ts, onMissingRate "zero"). */
async function unratedCurrency(db: D1Database, offer: FixedPrice): Promise<string | null> {
  if (!competesAtFixedPrice(offer) || (await normalizeToUsd(db, 1, offer.static_bid_currency)).usd !== null) return null;
  return `There is no exchange rate for ${offer.static_bid_currency} yet, so this price would count as 0. Choose USD, or ask for the rate to be added.`;
}

// ---------------------------------------------------------------------------
// POST /offers — the §10.1 create modal
// ---------------------------------------------------------------------------

// Creates the §10.1 draft Offer + its default placement ATOMICALLY (one D1
// batch). "Draft" is lifecycle prose, not a status enum value — the §7.1 DDL
// deliberately models draft only for quotes; the offer takes the DDL default
// status ('active') and stays out of live auctions through the §11.8 publish
// gate / static-completeness checks until it is actually configured. The
// FIRST placement in the request becomes the default (is_default=1,
// satisfying uq_leadgen_offerplacement_default).
export async function createOfferHandler(c: AdminContext): Promise<Response> {
  const { id: publicId, stored: alreadyCreated } = await creation(c.env.DB, "leadgen_offers", mintPublicId("offer"), c.req.header("X-Creation-Id"));
  if (alreadyCreated) return c.json({ public_id: publicId });
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const { errors, value } = validateOfferCreate(body);
  if (value === null) return c.json({ error: "Validation failed", fields: errors }, 400);
  const unrated = await unratedCurrency(c.env.DB, { ...value, status: "active", send_only_json: null });
  if (unrated !== null) return c.json({ error: "Validation failed", fields: { static_bid_currency: unrated } }, 400);

  const statements = [
    c.env.DB.prepare(
      `INSERT INTO leadgen_offers
         (public_id, offer_name, provider, activity, vertical, tag,
          conversion_tracking_method, offer_type, calls_provider_api, bid_source,
          static_bid_value, static_bid_currency, static_order, cap_enabled, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      publicId,
      value.offer_name,
      value.provider,
      value.activity,
      value.vertical,
      value.tag,
      value.conversion_tracking_method,
      value.offer_type,
      value.calls_provider_api ? 1 : 0,
      value.bid_source,
      value.static_bid_value,
      value.static_bid_currency,
      value.static_order,
      value.cap_enabled ? 1 : 0,
      null,
    ),
    ...value.placements.map((placementId, index) =>
      c.env.DB.prepare(
        `INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id, is_default)
         VALUES (?, (SELECT id FROM leadgen_offers WHERE public_id = ?), ?, ?)`,
      ).bind(mintPublicId("offer_placement"), publicId, placementId, index === 0 ? 1 : 0),
    ),
  ];
  await c.env.DB.batch(statements);

  const row = await c.env.DB.prepare("SELECT * FROM leadgen_offers WHERE public_id = ? LIMIT 1")
    .bind(publicId)
    .first<LeadgenOfferRow>();
  if (!row) return c.json({ error: "Insert failed" }, 500);
  return c.json(await offerDetailJson(c.env.DB, row), 201);
}

// ---------------------------------------------------------------------------
// GET /offers/search — typeahead (03 §8.2; registered BEFORE /offers/:id)
// ---------------------------------------------------------------------------

// Section/Auction picker feed: ACTIVE offers only, name-matched, filtered by
// activity + vertical, alphabetical, ≤ 20 rows.
export async function searchOffersHandler(c: AdminContext): Promise<Response> {
  const q = c.req.query("q")?.trim() ?? "";
  const activity = c.req.query("activity")?.trim() ?? "";
  const vertical = c.req.query("vertical")?.trim() ?? "";

  const like = `%${escapeLike(q)}%`;
  const filters: FilterCondition[] = [
    { when: true, clause: "status = 'active'", params: [] },
    { when: q !== "", clause: "offer_name LIKE ? ESCAPE '\\'", params: [like] },
    { when: activity !== "", clause: "activity = ?", params: [activity] },
    { when: vertical !== "", clause: "vertical = ?", params: [vertical] },
  ];
  const { clause, params } = buildWhereClause(filters);
  const rows = await c.env.DB.prepare(
    `SELECT id, public_id, offer_name, provider, activity, vertical, offer_type,
            calls_provider_api, bid_source, status
     FROM leadgen_offers WHERE ${clause}
     ORDER BY offer_name ASC, id ASC LIMIT 20`,
  )
    .bind(...params)
    .all<
      Pick<
        LeadgenOfferRow,
        | "id"
        | "public_id"
        | "offer_name"
        | "provider"
        | "activity"
        | "vertical"
        | "offer_type"
        | "calls_provider_api"
        | "bid_source"
        | "status"
      >
    >();
  return c.json({
    items: (rows.results ?? []).map((row) => ({
      ...row,
      calls_provider_api: row.calls_provider_api !== 0,
    })),
    q,
  });
}

// ---------------------------------------------------------------------------
// GET /offers/:id — detail (+ placements, headers, region_rules)
// ---------------------------------------------------------------------------

export async function getOfferHandler(c: AdminContext): Promise<Response> {
  const row = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  return c.json(await offerDetailJson(c.env.DB, row));
}

// ---------------------------------------------------------------------------
// PATCH /offers/:id — partial update + nested replace-set collections
// ---------------------------------------------------------------------------

// Allow-listed §7.1 scalar columns. active_payload_schema_id is deliberately
// absent — the schema pointer moves ONLY through the payload-schemas POST
// path (§11.8). Placements are a nested replace-set (like headers /
// region_rules), not a scalar column.
const OFFER_PATCH_COLUMNS = [
  "offer_name",
  "provider",
  "activity",
  "vertical",
  "tag",
  "conversion_tracking_method",
  "offer_type",
  "calls_provider_api",
  "bid_source",
  "request_execution_mode",
  "static_bid_value",
  "static_bid_currency",
  "static_order",
  "banner_url_template",
  "static_fallback_banner_url",
  "request_method",
  "endpoint_production",
  "endpoint_staging",
  "api_token_secret_ref",
  "api_token_placement",
  "api_token_param_name",
  "cap_enabled",
  "cap_amount",
  "cap_timezone",
  "cap_count_by",
  "cap_fallback_offer_id",
  "cap_fallback_url",
  "status",
  // 0058 clickout Meta conversion — 0064: every Offer (owner 2026-10-08, R2),
  // plus the multiplier applied to the clicked card's bid.
  "clickout_meta_conversion",
  "clickout_meta_dataset_id",
  "clickout_meta_event_name",
  "clickout_meta_value",
  "clickout_meta_value_multiplier",
  "clickout_meta_test_event_code",
  // 0060 static-Offer banner creative (validated by leadgen/static-creative.ts).
  ...STATIC_CREATIVE_FIELDS,
  // 0068 Send-only Offers: "What the visitor sees" + "Accepted when", one JSON
  // column (leadgen/send-only.ts owns the format).
  "send_only_json",
] as const;

interface HeaderInput {
  header_name: string;
  value_kind: LeadgenHeaderValueKind;
  value_text: string;
}

interface RegionRuleInput {
  public_id: string | null;
  value: LeadgenRegionRuleCreateInput;
}

interface PlacementInput {
  public_id: string | null;
  placement_id: string;
  label: string | null;
  is_default: boolean;
}

// Validate the provided scalar PATCH fields into a column→value map. Enum /
// type / URL / template guards run per field; merged-state rules (flag combo,
// cap coherence, client mode) run in the handler over the merge result.
export function collectScalarUpdates(body: Record<string, unknown>, errors: FieldErrors, storedOrder?: number | null): Map<string, unknown> {
  const updates = new Map<string, unknown>();

  for (const key of ["offer_name", "activity", "vertical"] as const) {
    if (body[key] === undefined) continue;
    const v = trimmedString(body[key]);
    if (v === null) errors[key] = `${key} must be a non-empty string`;
    else updates.set(key, v);
  }

  for (const key of ["provider", "tag", "static_bid_currency"] as const) {
    if (body[key] === undefined) continue;
    if (body[key] === null) {
      updates.set(key, null);
      continue;
    }
    const v = trimmedString(body[key]);
    if (v === null) errors[key] = `${key} must be a non-empty string or null`;
    else updates.set(key, v);
  }

  const enums: ReadonlyArray<{ key: string; allowed: readonly string[]; nullable: boolean }> = [
    { key: "conversion_tracking_method", allowed: LEADGEN_TRACKING_METHODS, nullable: false },
    { key: "offer_type", allowed: LEADGEN_OFFER_TYPES, nullable: false },
    { key: "bid_source", allowed: LEADGEN_BID_SOURCES, nullable: false },
    { key: "request_execution_mode", allowed: LEADGEN_EXECUTION_MODES, nullable: false },
    { key: "status", allowed: LEADGEN_OFFER_STATUSES, nullable: false },
    { key: "request_method", allowed: LEADGEN_REQUEST_METHODS, nullable: true },
    { key: "api_token_placement", allowed: LEADGEN_TOKEN_PLACEMENTS, nullable: true },
    { key: "cap_count_by", allowed: LEADGEN_CAP_COUNT_BY, nullable: true },
  ];
  for (const { key, allowed, nullable } of enums) {
    if (body[key] === undefined) continue;
    if (body[key] === null && nullable) {
      updates.set(key, null);
      continue;
    }
    const v = body[key];
    if (typeof v !== "string" || !allowed.includes(v)) {
      errors[key] = `${key} must be one of ${allowed.join("|")}`;
    } else {
      updates.set(key, v);
    }
  }

  for (const key of ["calls_provider_api", "cap_enabled", "clickout_meta_conversion"] as const) {
    if (body[key] === undefined) continue;
    const toggled = asToggle(body[key]);
    if (toggled === null) errors[key] = `${key} must be a boolean`;
    else updates.set(key, toggled ? 1 : 0);
  }

  if (body["static_bid_value"] !== undefined) {
    const v = body["static_bid_value"];
    if (v === null) updates.set("static_bid_value", null);
    else if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) {
      errors["static_bid_value"] = "static_bid_value must be a positive number";
    } else updates.set("static_bid_value", v);
  }
  for (const key of ["static_order", "cap_amount", "cap_fallback_offer_id"] as const) {
    if (body[key] === undefined) continue;
    const v = body[key];
    if (v === null) {
      updates.set(key, null);
      continue;
    }
    const orderIssue = key === "static_order" ? orderProblem("Order", v, storedOrder) : null;
    if (orderIssue !== null) {
      errors[key] = orderIssue;
    } else if (key === "cap_amount" && (typeof v !== "number" || !Number.isInteger(v) || v <= 0)) {
      errors[key] = "The daily cap must be a whole number, 1 or more.";
    } else if (typeof v !== "number" || !Number.isInteger(v)) {
      errors[key] = `${key} must be an integer`;
    } else if (key === "cap_fallback_offer_id" && v <= 0) {
      errors[key] = `${key} must be a positive integer`;
    } else {
      updates.set(key, v);
    }
  }

  // §10.5 template guards run at SAVE; the persisted value is the
  // alias-normalized template.
  if (body["banner_url_template"] !== undefined) {
    const v = body["banner_url_template"];
    if (v === null) updates.set("banner_url_template", null);
    else if (typeof v !== "string") {
      errors["banner_url_template"] = "banner_url_template must be a string";
    } else {
      const verdict = validateBannerUrlTemplate(v);
      if (!verdict.ok) {
        errors["banner_url_template"] = verdict.errors[0]?.message ?? "banner_url_template is invalid";
      } else {
        updates.set("banner_url_template", verdict.normalized);
      }
    }
  }

  for (const key of [
    "static_fallback_banner_url",
    "endpoint_production",
    "endpoint_staging",
    "cap_fallback_url",
  ] as const) {
    if (body[key] === undefined) continue;
    if (body[key] === null) {
      updates.set(key, null);
      continue;
    }
    const v = trimmedString(body[key]);
    if (v === null || !isAbsoluteHttpUrl(v)) {
      errors[key] = `${key} must be an absolute http(s) URL`;
    } else {
      updates.set(key, v);
    }
  }

  if (body["api_token_secret_ref"] !== undefined) {
    const v = body["api_token_secret_ref"];
    if (v === null) updates.set("api_token_secret_ref", null);
    else {
      const name = trimmedString(v);
      if (name === null || !SECRET_NAME_RE.test(name)) {
        errors["api_token_secret_ref"] = "api_token_secret_ref must be a wrangler secret name";
      } else {
        updates.set("api_token_secret_ref", name);
      }
    }
  }
  if (body["api_token_param_name"] !== undefined) {
    const v = body["api_token_param_name"];
    if (v === null) updates.set("api_token_param_name", null);
    else {
      const name = trimmedString(v);
      if (name === null || !HTTP_TOKEN_RE.test(name)) {
        errors["api_token_param_name"] = "api_token_param_name must be a header/param token";
      } else {
        updates.set("api_token_param_name", name);
      }
    }
  }
  // 0058: the Meta event name is a closed list (Meta standard events); null /
  // "" means the default by offer type (fix round 1, review m4 — clickout-meta.ts
  // clickoutMetaDefaultEvent: CPC Purchase, CPL/CPA/CPI Lead), resolved at send
  // time, so a saved name is never rewritten. The fixed value is optional — null
  // means "use the click's bid x the multiplier" (clickout-meta.ts
  // clickoutMetaValue).
  if (body["clickout_meta_event_name"] !== undefined) {
    const v = body["clickout_meta_event_name"];
    if (v === null || v === "") updates.set("clickout_meta_event_name", null);
    else if (typeof v !== "string" || !(CLICKOUT_META_EVENT_NAMES as readonly string[]).includes(v)) {
      errors["clickout_meta_event_name"] = `clickout_meta_event_name must be one of ${CLICKOUT_META_EVENT_NAMES.join("|")}`;
    } else updates.set("clickout_meta_event_name", v);
  }
  if (body["clickout_meta_dataset_id"] !== undefined) {
    const v = body["clickout_meta_dataset_id"];
    const id = typeof v === "string" ? v.trim() : v;
    if (id === null || id === "") updates.set("clickout_meta_dataset_id", null);
    else if (typeof id !== "string" || !CLICKOUT_META_DATASET_RE.test(id)) {
      errors["clickout_meta_dataset_id"] = "Meta dataset (pixel) ID must be the number shown in Meta Events Manager";
    } else updates.set("clickout_meta_dataset_id", id);
  }
  if (body["clickout_meta_value"] !== undefined) {
    const v = body["clickout_meta_value"];
    if (v === null) updates.set("clickout_meta_value", null);
    else if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) {
      errors["clickout_meta_value"] = "clickout_meta_value must be a positive number or empty";
    } else updates.set("clickout_meta_value", v);
  }
  // 0064: value = the clicked card's USD bid x this multiplier (NOT NULL,
  // default 1 — null / "" resets it to 1).
  if (body["clickout_meta_value_multiplier"] !== undefined) {
    const v = body["clickout_meta_value_multiplier"];
    if (v === null || v === "") updates.set("clickout_meta_value_multiplier", 1);
    else if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > CLICKOUT_META_MULTIPLIER_MAX) {
      errors["clickout_meta_value_multiplier"] = `clickout_meta_value_multiplier must be a number above 0 and at most ${CLICKOUT_META_MULTIPLIER_MAX}`;
    } else updates.set("clickout_meta_value_multiplier", v);
  }
  if (body["clickout_meta_test_event_code"] !== undefined) {
    const v = body["clickout_meta_test_event_code"];
    const code = typeof v === "string" ? v.trim() : v;
    if (code === null || code === "") updates.set("clickout_meta_test_event_code", null);
    else if (typeof code !== "string" || !CLICKOUT_META_TEST_CODE_RE.test(code)) {
      errors["clickout_meta_test_event_code"] = "clickout_meta_test_event_code must be letters, digits, - or _ (Meta's TEST… code)";
    } else updates.set("clickout_meta_test_event_code", code);
  }

  for (const key of STATIC_CREATIVE_FIELDS) {
    if (body[key] === undefined) continue;
    const verdict = validateStaticCreativeField(key, body[key]);
    if (verdict.ok) updates.set(key, verdict.value);
    else errors[key] = verdict.error;
  }

  // 0068 Send-only Offers: an object ({display:"card"} / {display:"send_only",
  // accept:{...}}), its JSON text, or null. Stored canonical, or NULL for "Show
  // a card". The mode / logo / headline rules run on the merged row.
  if (body["send_only_json"] !== undefined) {
    const verdict = normalizeSendOnlyInput(body["send_only_json"]);
    const keys = Object.keys(verdict.errors);
    if (keys.length > 0) {
      for (const k of keys) errors[k] = verdict.errors[k] as string;
    } else {
      updates.set("send_only_json", verdict.stored);
    }
  }

  if (body["cap_timezone"] !== undefined) {
    const v = body["cap_timezone"];
    if (v === null) updates.set("cap_timezone", null);
    else {
      const tz = trimmedString(v);
      if (tz === null || !isValidTimezone(tz)) {
        errors["cap_timezone"] = "cap_timezone must be a valid IANA timezone";
      } else {
        updates.set("cap_timezone", tz);
      }
    }
  }

  return updates;
}

// §11.3 headers: value_kind static|macro|secret_ref. secret_ref rows store
// the secret NAME only (§30.2); macro rows store an alias-normalized
// template validated against the canonical registry; every value is
// control-char-free (header injection is a save error).
function collectHeaderInputs(raw: unknown, errors: FieldErrors): HeaderInput[] | null {
  if (!Array.isArray(raw)) {
    errors["headers"] = "headers must be an array";
    return null;
  }
  const out: HeaderInput[] = [];
  const seen = new Set<string>();
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      errors[`headers[${index}]`] = "header must be an object";
      return;
    }
    const name = trimmedString(item["header_name"]);
    if (name === null || !HTTP_TOKEN_RE.test(name)) {
      errors[`headers[${index}].header_name`] = "header_name must be an HTTP header token";
      return;
    }
    if (seen.has(name.toLowerCase())) {
      errors[`headers[${index}].header_name`] = `duplicate header '${name}'`;
      return;
    }
    seen.add(name.toLowerCase());
    const kind = item["value_kind"];
    if (typeof kind !== "string" || !(LEADGEN_HEADER_VALUE_KINDS as readonly string[]).includes(kind)) {
      errors[`headers[${index}].value_kind`] =
        `value_kind must be one of ${LEADGEN_HEADER_VALUE_KINDS.join("|")}`;
      return;
    }
    const valueKind = kind as LeadgenHeaderValueKind;
    const rawValue = item["value_text"];
    if (typeof rawValue !== "string" || rawValue.trim() === "") {
      errors[`headers[${index}].value_text`] = "value_text is required";
      return;
    }
    if (CONTROL_CHARS_RE.test(rawValue)) {
      errors[`headers[${index}].value_text`] = "value_text must not contain control characters";
      return;
    }
    let valueText = rawValue;
    if (valueKind === "macro") {
      valueText = normalizeTemplate(rawValue);
      const unknown = findUnknownMacros(valueText);
      if (unknown.length > 0) {
        errors[`headers[${index}].value_text`] = `unknown macro {${unknown[0]}}`;
        return;
      }
    }
    if (valueKind === "secret_ref" && !SECRET_NAME_RE.test(rawValue.trim())) {
      errors[`headers[${index}].value_text`] = "secret_ref value_text must be a wrangler secret name";
      return;
    }
    out.push({
      header_name: name,
      value_kind: valueKind,
      value_text: valueKind === "secret_ref" ? rawValue.trim() : valueText,
    });
  });
  return out;
}

// §10.4 region rules (replace-set): validated by the Stage-A validator; an
// incoming row may carry its existing lgrr_ public_id (preserved across the
// replace), new rows mint a fresh one at write.
function collectRegionRuleInputs(raw: unknown, errors: FieldErrors, stored: ReadonlyMap<unknown, number>): RegionRuleInput[] | null {
  if (!Array.isArray(raw)) {
    errors["region_rules"] = "region_rules must be an array";
    return null;
  }
  const out: RegionRuleInput[] = [];
  raw.forEach((item, index) => {
    const { errors: ruleErrors, value } = validateRegionRule(item, isRecord(item) ? stored.get(item["public_id"]) : undefined);
    if (value === null) {
      for (const [field, message] of Object.entries(ruleErrors)) {
        errors[`region_rules[${index}].${field}`] = message;
      }
      return;
    }
    let publicId: string | null = null;
    if (isRecord(item) && item["public_id"] !== undefined && item["public_id"] !== null) {
      const provided = item["public_id"];
      if (typeof provided !== "string" || !isPublicId("offer_region_rule", provided)) {
        errors[`region_rules[${index}].public_id`] = "public_id must be an lgrr_ public id";
        return;
      }
      publicId = provided;
    }
    out.push({ public_id: publicId, value });
  });
  return out;
}

// §10.1 placements (replace-set): rows carrying an existing lgpl_ public_id
// are PRESERVED (updated in place — auctions reference the numeric row id,
// §7.4); rows without one mint a fresh lgpl_ at write. Set-level §10.1/§7.1
// invariants enforced here: ≥1 placement, EXACTLY one default
// (uq_leadgen_offerplacement_default), no duplicate placement_id
// (UNIQUE(offer_id, placement_id)).
function collectPlacementInputs(raw: unknown, errors: FieldErrors): PlacementInput[] | null {
  if (!Array.isArray(raw)) {
    errors["placements"] = "placements must be an array";
    return null;
  }
  if (raw.length === 0) {
    errors["placements"] = "at least one placement is required";
    return null;
  }
  const out: PlacementInput[] = [];
  const seenPlacementIds = new Set<string>();
  const seenPublicIds = new Set<string>();
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      errors[`placements[${index}]`] = "placement must be an object";
      return;
    }
    const placementId = trimmedString(item["placement_id"]);
    if (placementId === null) {
      errors[`placements[${index}].placement_id`] = "placement_id must be a non-empty string";
      return;
    }
    if (seenPlacementIds.has(placementId)) {
      errors[`placements[${index}].placement_id`] = `duplicate placement_id '${placementId}'`;
      return;
    }
    seenPlacementIds.add(placementId);
    let label: string | null = null;
    if (item["label"] !== undefined && item["label"] !== null) {
      if (typeof item["label"] !== "string") {
        errors[`placements[${index}].label`] = "label must be a string or null";
        return;
      }
      const trimmed = item["label"].trim();
      label = trimmed === "" ? null : trimmed;
    }
    let isDefault = false;
    if (item["is_default"] !== undefined) {
      const toggled = asToggle(item["is_default"]);
      if (toggled === null) {
        errors[`placements[${index}].is_default`] = "is_default must be a boolean";
        return;
      }
      isDefault = toggled;
    }
    let publicId: string | null = null;
    if (item["public_id"] !== undefined && item["public_id"] !== null) {
      const provided = item["public_id"];
      if (typeof provided !== "string" || !isPublicId("offer_placement", provided)) {
        errors[`placements[${index}].public_id`] = "public_id must be an lgpl_ public id";
        return;
      }
      if (seenPublicIds.has(provided)) {
        errors[`placements[${index}].public_id`] = "duplicate placement public_id";
        return;
      }
      seenPublicIds.add(provided);
      publicId = provided;
    }
    out.push({ public_id: publicId, placement_id: placementId, label, is_default: isDefault });
  });
  // Enforce the default-count invariant only once every row parsed — a row
  // error already explains the failure, and a partial count would mislead.
  if (out.length === raw.length) {
    const defaults = out.filter((p) => p.is_default).length;
    if (defaults !== 1) {
      errors["placements"] = `exactly one placement must be the default (got ${defaults})`;
    }
  }
  return out;
}

function mergedNumber(
  existing: LeadgenOfferRow,
  updates: Map<string, unknown>,
  key: "calls_provider_api" | "cap_enabled" | "clickout_meta_conversion",
): number {
  return ((updates.has(key) ? updates.get(key) : existing[key]) ?? 0) as number;
}

function mergedField<K extends keyof LeadgenOfferRow>(
  existing: LeadgenOfferRow,
  updates: Map<string, unknown>,
  key: K,
): LeadgenOfferRow[K] {
  return (updates.has(key) ? updates.get(key) : existing[key]) as LeadgenOfferRow[K];
}

// The offer's tag before and after a write, read inside its transaction. A page that knew the one before takes the next.
interface OfferTags { etag_before: string; etag: string }
async function commitOfferChange(
  c: AdminContext, writes: D1PreparedStatement[], offer: LeadgenOfferRow, updates: Map<string, unknown>, reason: string, tagging = false,
): Promise<OfferTags | undefined> {
  if (tagging) writes = [readOfferRecord(c.env.DB, offer), ...writes, readOfferRecord(c.env.DB, offer)];
  const readsAndBumps: D1PreparedStatement[] = [];
  const editsTracking = updates.has("status") || updates.has("clickout_meta_conversion") || updates.has("clickout_meta_dataset_id");
  if (editsTracking && "clickout_meta_conversion" in offer) {
    // Two offers can be archived concurrently. Test the offer and its peers
    // inside the write transaction so the last one to disappear moves the key.
    const bump = await auctionClickScriptBump(c.env.DB, `SELECT ao.auction_id
      FROM leadgen_auction_offers ao JOIN leadgen_offers o ON o.id = ao.offer_id
      WHERE ao.offer_id = ? AND ao.enabled = 1
        AND (o.status = 'active' AND o.clickout_meta_conversion = 1 AND o.clickout_meta_dataset_id IS NOT NULL) !=
            (COALESCE(?, o.status) = 'active' AND COALESCE(?, o.clickout_meta_conversion) = 1
             AND COALESCE(?, o.clickout_meta_dataset_id IS NOT NULL))
        AND NOT EXISTS (
          SELECT 1 FROM leadgen_auction_offers other JOIN leadgen_offers peer ON peer.id = other.offer_id
          WHERE other.auction_id = ao.auction_id AND other.offer_id != ao.offer_id AND other.enabled = 1
            AND peer.status = 'active' AND peer.clickout_meta_conversion = 1 AND peer.clickout_meta_dataset_id IS NOT NULL
        )`, offer.id, updates.get("status") ?? null, updates.get("clickout_meta_conversion") ?? null,
      updates.has("clickout_meta_dataset_id") ? Number(updates.get("clickout_meta_dataset_id") != null) : null);
    if (bump) readsAndBumps.push(bump);
  }
  const hasBump = readsAndBumps.length > 0;
  const editsUrl = updates.has("banner_url_template");
  if (editsUrl) {
    // Capture both the prior URL and its active routing rules in the write
    // transaction. Only entry rules put this offer in a gateway snapshot.
    readsAndBumps.push(c.env.DB.prepare(`SELECT r.*, o.banner_url_template FROM leadgen_quote_routing_rules r
      JOIN leadgen_offers o ON o.id = r.target_offer_id
      WHERE o.id = ? AND r.status = 'active' ORDER BY r.quote_id`).bind(offer.id));
  }
  type RedirectRule = LeadgenQuoteRoutingRuleRow & { banner_url_template: string | null };
  const committed = await c.env.DB.batch<{ id: number } | RedirectRule>([...readsAndBumps, ...writes]);
  const variantIds = hasBump ? (committed[0]?.results ?? []).map(row => row.id) : [];
  const rules = editsUrl ? (committed[readsAndBumps.length - 1]?.results ?? []).filter(row => "banner_url_template" in row) : [];
  const quoteIds = new Set<number>();
  // A usable URL is stored as /lg/lc/<public_id>. Changing between two usable
  // URLs leaves the snapshot identical and the click route reads the new URL.
  if (rules[0] && offerHasOwnClickUrl(rules[0].banner_url_template) !== offerHasOwnClickUrl(mergedField(offer, updates, "banner_url_template"))) {
    for (const rule of rules) {
      try {
        if (!parseQuoteRoutingRule(rule).entry_only) continue;
      } catch {
        // A malformed legacy rule makes the snapshot builder fall back. Evict
        // this quote's previous snapshot so the gateway makes the same choice.
      }
      quoteIds.add(rule.quote_id);
    }
  }
  if (variantIds.length || quoteIds.size) {
    await leadgenPublicChange(c.env, cacheExecutionCtx(c) as ExecutionContext | undefined, {
      ...(variantIds.length ? { variantIds } : {}), ...(quoteIds.size ? { quoteIds: [...quoteIds] } : {}), reason,
    });
  }
  if (!tagging) return undefined;
  const tagOf = (result: D1Result<unknown> | undefined) => offerRecordTag(result?.results?.[0] as OfferRecord | undefined);
  return { etag_before: await tagOf(committed[readsAndBumps.length]), etag: await tagOf(committed[committed.length - 1]) };
}

// 0068: every saved redirect rule that targets an Offer — Funnel eligibility
// "Redirect to offer" rules (both timings, any status) and Quote routing rules'
// redirect target. Names in id order (Funnel rules first), at most 3.
async function redirectRulesTargetingOffer(
  db: D1Database,
  offerId: number,
): Promise<{ names: string[]; total: number }> {
  const funnel = await db
    .prepare(
      "SELECT rule_name FROM leadgen_funnel_rules WHERE rule_type = 'redirect_direct_offer' AND target_offer_id = ? ORDER BY id ASC",
    )
    .bind(offerId)
    .all<{ rule_name: string | null }>();
  const quote = await db
    .prepare("SELECT rule_name FROM leadgen_quote_routing_rules WHERE target_offer_id = ? ORDER BY id ASC")
    .bind(offerId)
    .all<{ rule_name: string | null }>();
  const all = [...(funnel.results ?? []), ...(quote.results ?? [])].map((r) =>
    typeof r.rule_name === "string" && r.rule_name.trim() !== "" ? r.rule_name.trim() : "Unnamed redirect rule",
  );
  return { names: all.slice(0, 3), total: all.length };
}

function describeRedirectRulesBlockSendOnly(blocking: { names: string[]; total: number }): string {
  const listed = blocking.names.map((n) => `"${n}"`).join(", ");
  const more = blocking.total > blocking.names.length ? ` and ${blocking.total - blocking.names.length} more` : "";
  return `Redirect rules still open this Offer: ${listed}${more}. Point them at another offer first, because a send-only Offer never shows a card.`;
}

// All that a Save of the whole form writes over, as one text: the row's own settings, headers, region rules, placements.
// What the offer sends has its own tag (payloadVersionTag). D1 takes at most 32 arguments in one function.
const REAL_COLUMNS: ReadonlySet<string> = new Set(["static_bid_value", "clickout_meta_value", "clickout_meta_value_multiplier"]);
// `before`: these columns as they were, one ? each, in the order of the row's columns.
const recordColumns = (row: LeadgenOfferRow): string[] => [...OFFER_PATCH_COLUMNS, "api_token_cipher"].filter((column) => column in row);
function offerRecordSql(row: LeadgenOfferRow, more = "", before?: ReadonlyMap<string, unknown>): string {
  // A bound number arrives as a REAL: outside the money columns it is a whole number again.
  const columns = recordColumns(row).map((column) => !before?.has(column) ? `o.${column}`
    : typeof before.get(column) !== "number" ? "?" : `CAST(? AS ${REAL_COLUMNS.has(column) ? "REAL" : "INTEGER"})`);
  const parts: string[] = [];
  for (let i = 0; i < columns.length; i += 25) parts.push(`json_array(${columns.slice(i, i + 25).join(", ")})`);
  return `SELECT json_array(${parts.join(", ")},
    (SELECT json_group_array(json_array(h.header_name, h.value_kind, h.value_text) ORDER BY h.id) FROM leadgen_offer_headers h WHERE h.offer_id = o.id),
    (SELECT json_group_array(json_array(r.public_id, r.dimension, r.action, r.values_json, r.priority, r.enabled) ORDER BY r.id)
      FROM leadgen_offer_region_rules r WHERE r.offer_id = o.id),
    (SELECT json_group_array(json_array(p.public_id, p.placement_id, p.label, p.is_default) ORDER BY p.id)
      FROM leadgen_offer_placements p WHERE p.offer_id = o.id)) AS record${more} FROM leadgen_offers o WHERE o.id = ?`;
}
// With the row's running number: every write of the offer moves updated_at up, also twice in one second.
interface OfferRecord { record: string; number: number }
const readOfferRecord = (db: D1Database, row: LeadgenOfferRow): D1PreparedStatement =>
  db.prepare(offerRecordSql(row, ", o.updated_at AS number")).bind(row.id);
const offerRecordTag = (read: OfferRecord | null | undefined): Promise<string> => numberedTag(read?.record ?? null, read?.number ?? 0);

// For the editor page, which asks before it reads the values it shows: a change in between makes the tag the older one.
export async function offerFormTag(db: D1Database, id: string): Promise<string> {
  const row = await resolveOfferRow(db, id);
  return row === null ? "" : offerRecordTag(await readOfferRecord(db, row).first<OfferRecord>());
}

// Is all that this Save writes stored already (its answer was lost)? A pasted token is compared here and goes nowhere.
async function offerHolds(env: Env, id: number, body: Record<string, unknown>): Promise<boolean> {
  const db = env.DB;
  const row = await resolveOfferRow(db, String(id));
  if (row === null || (body["api_token_clear"] === true && row.api_token_cipher)) return false;
  const pasted = typeof body["api_token_value"] === "string" ? body["api_token_value"].trim() : "";
  if (pasted !== "") {
    const token = await resolveOfferApiToken(env, row);
    if (token.kind !== "stored" || !timingSafeEqualBytes(new TextEncoder().encode(pasted), new TextEncoder().encode(token.value))) return false;
  }
  const errors: FieldErrors = {};
  const stored = row as unknown as Record<string, unknown>;
  for (const [column, value] of collectScalarUpdates(body, errors, row.static_order)) {
    if ((value ?? null) !== (stored[column] ?? null)) return false;
  }
  const same = (sent: unknown[], kept: unknown[]) =>
    JSON.stringify(sent.map((item) => JSON.stringify(item)).sort()) === JSON.stringify(kept.map((item) => JSON.stringify(item)).sort());
  if (body["headers"] !== undefined) {
    const sent = collectHeaderInputs(body["headers"], errors) ?? [];
    const kept = await readOfferHeaders(db, id);
    if (!same(sent.map((h) => [h.header_name, h.value_kind, h.value_text]), kept.map((h) => [h.header_name, h.value_kind, h.value_text]))) return false;
  }
  if (body["region_rules"] !== undefined) {
    const kept = (await db.prepare(
      "SELECT public_id, dimension, action, values_json, priority, enabled FROM leadgen_offer_region_rules WHERE offer_id = ?",
    ).bind(id).all<{ public_id: string; dimension: string; action: string; values_json: string; priority: number; enabled: number }>()).results;
    const sent = collectRegionRuleInputs(body["region_rules"], errors, new Map(kept.map((r) => [r.public_id, r.priority]))) ?? [];
    if (!same(sent.map(({ value: r }) => [r.dimension, r.action, JSON.stringify(r.values), r.priority, r.enabled ? 1 : 0]),
      kept.map((r) => [r.dimension, r.action, r.values_json, r.priority, r.enabled]))) return false;
  }
  if (body["placements"] !== undefined) {
    const sent = collectPlacementInputs(body["placements"], errors) ?? [];
    const kept = await readOfferPlacements(db, id);
    if (!same(sent.map((p) => [p.placement_id, p.label, p.is_default]), kept.map((p) => [p.placement_id, p.label, Number(p.is_default) === 1]))) return false;
  }
  return Object.keys(errors).length === 0;
}

// The form's page stored things it doesn't know of (`lost`, in the order in which their answers came or were lost; a
// setting alone and Archive with what each had `read`). Is the offer one of its whole forms with the settings stored after
// it, or, with those settings set back, the one the form had read?
async function ownSavesOnly(c: AdminContext, row: LeadgenOfferRow, lost: Record<string, unknown>[]): Promise<boolean> {
  let later: Record<string, unknown> = {};
  const undo: Record<string, unknown> = {};
  for (const { read, ...sent } of [...lost].reverse()) {
    if (!isRecord(read)) {
      if (await offerHolds(c.env, row.id, { ...sent, ...later })) return true;
      continue;
    }
    // Read but not sent: the same write empties it (send_only_json).
    for (const key of Object.keys(read)) {
      if (!(key in sent) && (row as unknown as Record<string, unknown>)[key] === null) sent[key] = null;
    }
    if (!await offerHolds(c.env, row.id, sent)) continue;
    later = { ...sent, ...later };
    for (const key of Object.keys(sent)) if (!(key in undo)) undo[key] = read[key];
  }
  const before: ReadonlyMap<string, unknown> = collectScalarUpdates(undo, {}, row.static_order);
  if (before.size === 0) return false;
  const values = recordColumns(row).filter((column) => before.has(column)).map((column) => before.get(column) ?? null);
  const was = await c.env.DB.prepare(offerRecordSql(row, "", before)).bind(...values, row.id).first<{ record: string }>();
  const tag = await numberedTag(was?.record ?? null, 0);
  return c.req.header("If-Match")?.includes(tag.slice(0, tag.indexOf(".") + 1)) === true;
}

// Settings stored alone (native-host.ts): `read` is what the page had read of each, and the row's updated_at. One of them
// stored by someone else since: refused. Only the number moved, or what is stored is the page's own Save without an answer
// (`lost`): `moved`, with what the page needs to send once more.
interface SettingsRead { read: Record<string, unknown>; lost: Record<string, unknown>[] }
async function settingsRefused(c: AdminContext, row: LeadgenOfferRow, body: Record<string, unknown>, { read, lost }: SettingsRead): Promise<Response | null> {
  const now = await offerDetailJson(c.env.DB, row);
  const own: Record<string, unknown> = {};
  for (const [field, next] of Object.entries(body)) {
    if (read[field] === undefined || JSON.stringify(read[field]) === JSON.stringify(now[field] ?? null)) continue;
    if (await offerHolds(c.env, row.id, { [field]: next })) continue;
    let mine = false;
    for (const sent of lost) mine ||= sent[field] !== undefined && await offerHolds(c.env, row.id, { [field]: sent[field] });
    if (!mine) return staleRecord(c);
    own[field] = now[field] ?? null;
  }
  return typeof read["updated_at"] === "number" && read["updated_at"] !== row.updated_at
    ? staleRecord(c, { moved: true, updated_at: row.updated_at, stored: own }) : null;
}

// Merge-then-revalidate (listicles pattern): a partial update can never
// break a merged-state rule — §10.2 flag combo, §10.6 cap coherence, §10.3
// client-mode secret bans (checked against the EFFECTIVE header set: the
// incoming replace-set when provided, else the stored rows).
export async function patchOfferHandler(c: AdminContext): Promise<Response> {
  const existing = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);

  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  // The whole form from an older window is refused (If-Match). `lost` are that page's own earlier Saves without an
  // answer: when they alone made what is stored, the page gets that and sends once more.
  const tagging = c.req.header("If-Match") !== undefined || wantsLookVersion(c);
  let checked: OfferRecord | null = null;
  if (c.req.header("If-Match") !== undefined) {
    const lost = Array.isArray(body["lost"]) ? body["lost"].filter(isRecord) : [];
    delete body["lost"];
    const before = await readOfferRecord(c.env.DB, existing).first<OfferRecord>();
    if (before === null) return c.json({ error: "Not Found" }, 404);
    const guarded = await guardNumbered(c, before.record, before.number);
    if (guarded instanceof Response) {
      if (await offerHolds(c.env, existing.id, body)) {
        return c.json({ ...await offerDetailJson(c.env.DB, existing), etag: await offerRecordTag(before) });
      }
      return await ownSavesOnly(c, existing, lost)
        ? staleRecord(c, { moved: true, etag: await offerRecordTag(before), stored: await offerDetailJson(c.env.DB, existing) }) : guarded;
    }
    if (guarded) checked = before;
  }
  let alone: SettingsRead | null = null;
  if (c.req.header("If-Match") === undefined && isRecord(body["read"])) {
    alone = { read: body["read"], lost: Array.isArray(body["lost"]) ? body["lost"].filter(isRecord) : [] };
    delete body["read"];
    delete body["lost"];
    const refused = await settingsRefused(c, existing, body, alone);
    if (refused !== null) return refused;
  }

  const errors: FieldErrors = {};
  const updates = collectScalarUpdates(body, errors, existing.static_order);
  const headerInputs = body["headers"] !== undefined ? collectHeaderInputs(body["headers"], errors) : null;
  const ruleInputs = body["region_rules"] !== undefined
    ? collectRegionRuleInputs(body["region_rules"], errors, new Map((await c.env.DB.prepare(
      "SELECT public_id, priority FROM leadgen_offer_region_rules WHERE offer_id = ?",
    ).bind(existing.id).all<{ public_id: string; priority: number }>()).results.map((r) => [r.public_id, r.priority])))
    : null;
  const placementInputs =
    body["placements"] !== undefined ? collectPlacementInputs(body["placements"], errors) : null;

  // Conversions plan §18.7: validate database-selected outbound references at
  // save time and require every newly introduced name to use OFFER_TOKEN_. A
  // pre-existing legacy reference may be re-saved only while it remains
  // explicitly allowlisted and backed by a non-empty binding.
  if (updates.has("api_token_secret_ref")) {
    const candidate = updates.get("api_token_secret_ref");
    if (typeof candidate === "string") {
      const resolution = resolveAllowedOutboundSecretReference(c.env, candidate, {
        requireNewPrefix: candidate !== existing.api_token_secret_ref,
      });
      if (!resolution.ok) {
        errors["api_token_secret_ref"] = outboundSecretReferenceError(resolution.code);
      }
    }
  }
  // --- the pasted API token (0056 vault) ---------------------------------
  // Field semantics, chosen so an ordinary Request-tab save can never destroy a
  // working credential:
  //   api_token_value absent / ""  → the stored token is UNCHANGED
  //   api_token_value "<token>"    → sealed and replaces whatever was stored
  //   api_token_clear true         → the stored token is removed
  // The plaintext exists only inside this block: it is sealed into
  // `api_token_cipher` and never logged, echoed, or written anywhere else.
  const clearToken = body["api_token_clear"] === true;
  const pastedToken = typeof body["api_token_value"] === "string" ? body["api_token_value"].trim() : "";
  if (body["api_token_clear"] !== undefined && typeof body["api_token_clear"] !== "boolean") {
    errors["api_token_clear"] = "api_token_clear must be a boolean";
  } else if (body["api_token_value"] !== undefined && body["api_token_value"] !== null
      && typeof body["api_token_value"] !== "string") {
    errors["api_token_value"] = "api_token_value must be a string";
  } else if (clearToken && pastedToken !== "") {
    errors["api_token_value"] = "cannot save and remove the API token in one request";
  } else if (clearToken) {
    updates.set("api_token_cipher", null);
    updates.set("api_token_key_id", null);
    updates.set("api_token_updated_at", null);
  } else if (pastedToken !== "") {
    if (pastedToken.length > OFFER_API_TOKEN_VALUE_MAX) {
      errors["api_token_value"] = `api_token_value must be at most ${OFFER_API_TOKEN_VALUE_MAX} characters`;
    } else if (!offerApiTokenVaultAvailable(c.env)) {
      // Fail CLOSED: never fall back to storing a token in plaintext.
      errors["api_token_value"] = "token storage is unavailable in this environment";
    } else {
      const sealed = await sealOfferApiToken(c.env, pastedToken);
      if (!sealed.ok) {
        errors["api_token_value"] = "the API token could not be stored securely";
      } else {
        updates.set("api_token_cipher", sealed.cipher);
        updates.set("api_token_key_id", sealed.keyId);
        updates.set("api_token_updated_at", Math.floor(Date.now() / 1000));
      }
    }
  }

  if (headerInputs !== null) {
    const existingSecretRefs = new Set(
      (await readOfferHeaders(c.env.DB, existing.id))
        .filter((row) => row.value_kind === "secret_ref")
        .map((row) => row.value_text ?? ""),
    );
    headerInputs.forEach((header, index) => {
      if (header.value_kind !== "secret_ref") return;
      const resolution = resolveAllowedOutboundSecretReference(c.env, header.value_text, {
        requireNewPrefix: !existingSecretRefs.has(header.value_text),
      });
      if (!resolution.ok) {
        errors[`headers[${index}].value_text`] = outboundSecretReferenceError(resolution.code);
      }
    });
  }

  // The two write-only token inputs are accepted body keys but NOT columns —
  // the vault columns themselves stay out of OFFER_PATCH_COLUMNS, so a client
  // that tries to PATCH api_token_cipher/api_token_key_id directly is rejected
  // here as an unknown field.
  const unknownScalars = Object.keys(body).filter(
    (key) =>
      key !== "headers" &&
      key !== "region_rules" &&
      key !== "placements" &&
      key !== "api_token_value" &&
      key !== "api_token_clear" &&
      !(OFFER_PATCH_COLUMNS as readonly string[]).includes(key),
  );
  for (const key of unknownScalars) errors[key] = `${key} is not an updatable field`;
  // "Nothing to do" is judged on what was PROVIDED, not on what validated —
  // a provided-but-invalid field must surface its field error, never this.
  const providedAnything =
    body["headers"] !== undefined ||
    body["region_rules"] !== undefined ||
    body["placements"] !== undefined ||
    body["api_token_value"] !== undefined ||
    body["api_token_clear"] !== undefined ||
    (OFFER_PATCH_COLUMNS as readonly string[]).some((key) => body[key] !== undefined);
  if (!providedAnything && unknownScalars.length === 0) {
    return c.json({ error: "No updatable fields provided" }, 400);
  }

  // --- merged-state rules ----------------------------------------------
  const mergedCalls = mergedNumber(existing, updates, "calls_provider_api");
  const mergedBidSource = mergedField(existing, updates, "bid_source");
  if (mergedCalls === 0 && mergedBidSource === "response" && errors["bid_source"] === undefined) {
    // §10.2: the three legal kinds are (0,static), (1,static), (1,response).
    errors["bid_source"] = "bid_source 'response' requires calls_provider_api";
  }

  // 0068 Send-only Offers (plan "Send-only Offers"). "Send the lead only, no
  // card" exists only in the "Provider request · static bid (CPL)" mode, and
  // the banner a visitor may see instead of "no match" is built from the
  // Offer's own logo and headline, so both are required.
  //   * a save that ASKS for send-only on another mode is refused;
  //   * a save that moves a send-only Offer to another mode clears the setting
  //     in the same update, so a stale value can never come back later.
  // A database without 0068 (no send_only_json key on the row) never stores
  // "Show a card" — there is nothing to clear.
  if (updates.has("send_only_json") && updates.get("send_only_json") === null && !("send_only_json" in existing)) {
    updates.delete("send_only_json");
  }
  const sendOnlyInputBad =
    errors["send_only_display"] !== undefined ||
    errors["send_only_accept_kind"] !== undefined ||
    errors["send_only_accept_field"] !== undefined ||
    errors["send_only_accept_value"] !== undefined;
  if (!sendOnlyInputBad && parseSendOnly(mergedField(existing, updates, "send_only_json") ?? null) !== null) {
    const staticBidMode = mergedCalls === 1 && mergedBidSource === "static";
    if (!staticBidMode) {
      if (updates.has("send_only_json")) {
        errors["send_only_display"] = 'Send the lead only works with "Provider request · static bid (CPL)".';
      } else {
        updates.set("send_only_json", null);
      }
    } else {
      if ((mergedField(existing, updates, "static_logo_url") ?? null) === null && errors["static_logo_url"] === undefined) {
        errors["static_logo_url"] = "A send-only Offer needs a logo. Add it in the Static tab, under Banner creative.";
      }
      if ((mergedField(existing, updates, "static_headline") ?? null) === null && errors["static_headline"] === undefined) {
        errors["static_headline"] = "A send-only Offer needs a headline. Add it in the Static tab, under Banner creative.";
      }
      // A CPL send-only Offer books its fixed bid on every accepted lead, so it
      // needs one (a CPA books nothing and may leave it empty).
      const mergedBid = mergedField(existing, updates, "static_bid_value");
      if (
        mergedField(existing, updates, "offer_type") === "cpl" &&
        !(typeof mergedBid === "number" && mergedBid > 0) &&
        errors["static_bid_value"] === undefined
      ) {
        errors["static_bid_value"] = "A send-only CPL Offer needs a fixed bid: it is the price booked for each accepted lead.";
      }
      // An Offer becoming send-only must not be a redirect target: a "Straight
      // away" rule would send the visitor to its own URL before the auction, so
      // the lead would never be posted. Checked only on the change (an Offer
      // that is already send-only saving other fields is not re-checked).
      if (!isSendOnlyOffer(existing) && errors["send_only_display"] === undefined) {
        const blocking = await redirectRulesTargetingOffer(c.env.DB, existing.id);
        if (blocking.total > 0) errors["send_only_display"] = describeRedirectRulesBlockSendOnly(blocking);
      }
    }
  }
  // An active fixed-price Offer without a price competes at 0. A save may not leave it so; one that already was so
  // (a new Offer starts active, before its price is typed) saves on. A send-only CPA Offer books nothing, so it needs
  // none; a send-only CPL is refused above.
  const next: FixedPrice = {
    status: mergedField(existing, updates, "status"),
    bid_source: mergedField(existing, updates, "bid_source"),
    send_only_json: mergedField(existing, updates, "send_only_json") ?? null,
    static_bid_value: mergedField(existing, updates, "static_bid_value") ?? null,
    static_bid_currency: mergedField(existing, updates, "static_bid_currency") ?? null,
  };
  const priceless = (offer: FixedPrice) => competesAtFixedPrice(offer) && !((offer.static_bid_value ?? 0) > 0);
  if (priceless(next) && !priceless(existing) && errors["static_bid_value"] === undefined) {
    errors["static_bid_value"] = "This offer needs a price. Type a number, or change how it gets its price.";
  }
  if ((!competesAtFixedPrice(existing) || next.static_bid_currency !== existing.static_bid_currency) && errors["static_bid_currency"] === undefined) {
    const unrated = await unratedCurrency(c.env.DB, next);
    if (unrated !== null) errors["static_bid_currency"] = unrated;
  }
  // 0064 (owner 2026-10-08, R2): the click event is available on EVERY Offer
  // — the 0058 "Static — no provider request only" rule is gone. ON needs
  // somewhere to send to.
  if (
    mergedNumber(existing, updates, "clickout_meta_conversion") === 1 &&
    (mergedField(existing, updates, "clickout_meta_dataset_id") ?? null) === null &&
    errors["clickout_meta_dataset_id"] === undefined
  ) {
    errors["clickout_meta_dataset_id"] = "Meta dataset (pixel) ID is required to fire on clickout";
  }
  // A7: Purchase with no value only makes sense on a CPC offer (its value is
  // the click's bid x the multiplier); any other type must give a fixed one.
  const mergedOfferType = mergedField(existing, updates, "offer_type") ?? null;
  if (
    mergedNumber(existing, updates, "clickout_meta_conversion") === 1 &&
    clickoutMetaEventName({
      clickout_meta_event_name: mergedField(existing, updates, "clickout_meta_event_name") ?? null,
      offer_type: mergedOfferType,
    }) === "Purchase" &&
    (mergedOfferType ?? "").trim().toLowerCase() !== "cpc" &&
    !((mergedField(existing, updates, "clickout_meta_value") ?? 0) > 0) &&
    errors["clickout_meta_value"] === undefined &&
    errors["clickout_meta_event_name"] === undefined
  ) {
    errors["clickout_meta_value"] = "Purchase needs a fixed value per click for this offer type. Enter the amount, or choose Lead.";
  }

  const capErrors = validateOfferCapFields({
    cap_enabled: mergedNumber(existing, updates, "cap_enabled"),
    cap_amount: mergedField(existing, updates, "cap_amount"),
    cap_timezone: mergedField(existing, updates, "cap_timezone"),
    cap_count_by: mergedField(existing, updates, "cap_count_by"),
    cap_fallback_offer_id: mergedField(existing, updates, "cap_fallback_offer_id"),
    cap_fallback_url: mergedField(existing, updates, "cap_fallback_url"),
  });
  for (const [field, message] of Object.entries(capErrors)) {
    if (errors[field] === undefined) errors[field] = message;
  }

  // §10.3: client-mode Offers may never reference a secret; endpoints must
  // be https. The check sees the EFFECTIVE headers after this PATCH.
  const mergedExecutionMode = mergedField(existing, updates, "request_execution_mode");
  if (mergedExecutionMode === "client") {
    const effectiveHeaders =
      headerInputs !== null
        ? headerInputs
        : (await readOfferHeaders(c.env.DB, existing.id)).map((row) => ({
            header_name: row.header_name,
            value_kind: row.value_kind,
          }));
    const mergedCipher = mergedField(existing, updates, "api_token_cipher");
    const clientErrors = validateClientModeConstraints(
      {
        request_execution_mode: mergedExecutionMode,
        api_token_secret_ref: mergedField(existing, updates, "api_token_secret_ref"),
        endpoint_production: mergedField(existing, updates, "endpoint_production"),
        endpoint_staging: mergedField(existing, updates, "endpoint_staging"),
        api_token_stored: typeof mergedCipher === "string" && mergedCipher.trim() !== "",
      },
      effectiveHeaders,
    );
    for (const [field, message] of Object.entries(clientErrors)) {
      if (errors[field] === undefined) errors[field] = message;
    }
  }

  const mergedFallbackId = mergedField(existing, updates, "cap_fallback_offer_id");
  if (typeof mergedFallbackId === "number" && errors["cap_fallback_offer_id"] === undefined) {
    if (mergedFallbackId === existing.id) {
      errors["cap_fallback_offer_id"] = "an offer cannot be its own cap fallback";
    } else {
      const fallback = await c.env.DB.prepare("SELECT id FROM leadgen_offers WHERE id = ? LIMIT 1")
        .bind(mergedFallbackId)
        .first<{ id: number }>();
      if (!fallback) errors["cap_fallback_offer_id"] = "unknown fallback offer";
    }
  }

  // --- placements referential guards (§10.1 replace-set) -----------------
  // A provided lgpl_ must belong to THIS offer; a row the replace-set drops
  // must not be an auction participant (leadgen_auction_offers joins the
  // CONCRETE placement row, §7.4 — deleting it would orphan the auction).
  let existingPlacements: LeadgenOfferPlacementRow[] = [];
  let removedPlacements: LeadgenOfferPlacementRow[] = [];
  if (placementInputs !== null) {
    existingPlacements = await readOfferPlacements(c.env.DB, existing.id);
    const existingByPublicId = new Map(existingPlacements.map((p) => [p.public_id, p]));
    placementInputs.forEach((input, index) => {
      if (
        input.public_id !== null &&
        !existingByPublicId.has(input.public_id) &&
        errors[`placements[${index}].public_id`] === undefined
      ) {
        errors[`placements[${index}].public_id`] = "unknown placement public_id for this offer";
      }
    });
    const keptPublicIds = new Set(
      placementInputs.map((p) => p.public_id).filter((v): v is string => v !== null),
    );
    removedPlacements = existingPlacements.filter((p) => !keptPublicIds.has(p.public_id));
    if (removedPlacements.length > 0) {
      const referenced = await c.env.DB.prepare(
        "SELECT DISTINCT offer_placement_id FROM leadgen_auction_offers WHERE offer_id = ?",
      )
        .bind(existing.id)
        .all<{ offer_placement_id: number }>();
      const referencedIds = new Set((referenced.results ?? []).map((r) => r.offer_placement_id));
      const blocked = removedPlacements.find((p) => referencedIds.has(p.id));
      if (blocked !== undefined && errors["placements"] === undefined) {
        errors["placements"] =
          `placement '${blocked.placement_id}' participates in an auction and cannot be removed`;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return c.json({ error: "Validation failed", fields: errors }, 400);
  }

  // --- atomic write (offer row + replace-set collections) ----------------
  const statements: D1PreparedStatement[] = [];
  // The write itself checks what guardRecord compared: another Save can have come in between.
  if (checked !== null) {
    statements.push(c.env.DB.prepare(`SELECT CASE WHEN (${offerRecordSql(existing)}) = ?
      AND (SELECT updated_at FROM leadgen_offers WHERE id = ?) = ? THEN 1 ELSE json('changed ' || ?) END`)
      .bind(existing.id, checked.record, existing.id, checked.number, existing.id));
  }
  if (alone !== null) {
    statements.push(c.env.DB.prepare("SELECT CASE WHEN (SELECT updated_at FROM leadgen_offers WHERE id = ?) = ? THEN 1 ELSE json('changed ' || ?) END")
      .bind(existing.id, existing.updated_at, existing.id));
  }
  // Two people at once: one empties the price, the other starts the offer, and each check is right on the row it read.
  // So the whole batch fails ("malformed JSON") when that row's price has changed since, except to what this save writes
  // (Save pressed twice).
  const priced = (["status", "bid_source", "send_only_json", "static_bid_value", "static_bid_currency"] as const).filter((column) => column in existing);
  if (priced.some((column) => updates.has(column))) {
    statements.push(
      c.env.DB.prepare(
        `SELECT CASE WHEN ${priced.map((column) => `(${column} IS ? OR ${column} IS ?)`).join(" AND ")} THEN 1 ELSE json('changed ' || id) END FROM leadgen_offers WHERE id = ?`,
      ).bind(...priced.flatMap((column) => [existing[column] ?? null, next[column] ?? null]), existing.id),
    );
  }
  if (updates.size > 0) {
    const columns = [...updates.keys()];
    const setClauses = columns.map((column) => `${column} = ?`);
    setClauses.push("updated_at = MAX(updated_at + 1, unixepoch())");
    statements.push(
      c.env.DB.prepare(`UPDATE leadgen_offers SET ${setClauses.join(", ")} WHERE id = ?`).bind(
        ...columns.map((column) => updates.get(column) ?? null),
        existing.id,
      ),
    );
  } else {
    statements.push(
      c.env.DB.prepare("UPDATE leadgen_offers SET updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ?").bind(
        existing.id,
      ),
    );
  }
  if (headerInputs !== null) {
    statements.push(
      c.env.DB.prepare("DELETE FROM leadgen_offer_headers WHERE offer_id = ?").bind(existing.id),
    );
    for (const header of headerInputs) {
      statements.push(
        c.env.DB.prepare(
          "INSERT INTO leadgen_offer_headers (offer_id, header_name, value_kind, value_text) VALUES (?, ?, ?, ?)",
        ).bind(existing.id, header.header_name, header.value_kind, header.value_text),
      );
    }
  }
  if (ruleInputs !== null) {
    statements.push(
      c.env.DB.prepare("DELETE FROM leadgen_offer_region_rules WHERE offer_id = ?").bind(existing.id),
    );
    for (const rule of ruleInputs) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO leadgen_offer_region_rules
             (public_id, offer_id, dimension, action, values_json, priority, enabled)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          rule.public_id ?? mintPublicId("offer_region_rule"),
          existing.id,
          rule.value.dimension,
          rule.value.action,
          JSON.stringify(rule.value.values),
          rule.value.priority,
          rule.value.enabled ? 1 : 0,
        ),
      );
    }
  }
  if (placementInputs !== null) {
    const existingByPublicId = new Map(existingPlacements.map((p) => [p.public_id, p]));
    // Ordering discipline for the two §7.1 unique constraints:
    //   1. deletes free their placement_id first;
    //   2. renamed preserved rows PARK on a collision-proof temp id (their
    //      own lgpl_ public id) so an intra-batch swap can never trip
    //      UNIQUE(offer_id, placement_id) mid-transaction (SQLite checks
    //      per statement, not deferred);
    //   3. every kept/new row lands with is_default=0;
    //   4. ONE final flip satisfies uq_leadgen_offerplacement_default.
    for (const removed of removedPlacements) {
      statements.push(
        c.env.DB.prepare("DELETE FROM leadgen_offer_placements WHERE id = ?").bind(removed.id),
      );
    }
    for (const input of placementInputs) {
      if (input.public_id === null) continue;
      const current = existingByPublicId.get(input.public_id);
      if (current !== undefined && current.placement_id !== input.placement_id) {
        statements.push(
          c.env.DB.prepare("UPDATE leadgen_offer_placements SET placement_id = ? WHERE id = ?").bind(
            `~${current.public_id}`,
            current.id,
          ),
        );
      }
    }
    let defaultPublicId: string | null = null;
    for (const input of placementInputs) {
      if (input.public_id !== null) {
        const current = existingByPublicId.get(input.public_id);
        if (current === undefined) continue; // guarded above; defensive
        statements.push(
          c.env.DB.prepare(
            "UPDATE leadgen_offer_placements SET placement_id = ?, label = ?, is_default = 0 WHERE id = ?",
          ).bind(input.placement_id, input.label, current.id),
        );
        if (input.is_default) defaultPublicId = input.public_id;
      } else {
        const minted = mintPublicId("offer_placement");
        statements.push(
          c.env.DB.prepare(
            "INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id, label, is_default) VALUES (?, ?, ?, ?, 0)",
          ).bind(minted, existing.id, input.placement_id, input.label),
        );
        if (input.is_default) defaultPublicId = minted;
      }
    }
    if (defaultPublicId !== null) {
      statements.push(
        c.env.DB.prepare("UPDATE leadgen_offer_placements SET is_default = 1 WHERE public_id = ?").bind(
          defaultPublicId,
        ),
      );
    }
  }
  if (updates.has("calls_provider_api")) {
    statements.push(recomputeAuctionTypes(c.env.DB, "id IN (SELECT auction_id FROM leadgen_auction_offers WHERE offer_id = ?)", existing.id));
  }
  let tags: OfferTags | undefined;
  try {
    tags = await commitOfferChange(c, statements, existing, updates, "leadgen.offer.update", tagging);
  } catch (err) {
    // Safety net for the two placement uniques (validation catches the
    // in-set cases; this types any residual constraint race as a 400
    // instead of a 500 — the batch rolled back atomically).
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("malformed JSON")) {
      if (alone !== null) {
        const row = await resolveOfferRow(c.env.DB, String(existing.id));
        return (row && await settingsRefused(c, row, body, alone)) ?? staleRecord(c);
      }
      const now = checked && await readOfferRecord(c.env.DB, existing).first<OfferRecord>();
      const refused = now && await guardNumbered(c, now.record, now.number);
      return refused instanceof Response ? refused : staleRecord(c);
    }
    if (placementInputs !== null && message.includes("leadgen_offer_placements")) {
      return c.json(
        {
          error: "Validation failed",
          fields: { placements: "placement ids conflict with existing rows (UNIQUE offer_id + placement_id)" },
        },
        400,
      );
    }
    throw err;
  }

  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_offers WHERE id = ? LIMIT 1")
    .bind(existing.id)
    .first<LeadgenOfferRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  return c.json({ ...await offerDetailJson(c.env.DB, updated), ...tags });
}

// ---------------------------------------------------------------------------
// DELETE /offers/:id — archive (03 §9.6: status flip, never a hard delete)
// ---------------------------------------------------------------------------

export async function deleteOfferHandler(c: AdminContext): Promise<Response> {
  const row = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);

  // A1 (07 §7.2): default DELETE stays ARCHIVE (contract-safe). `?mode=hard`
  // is the guarded permanent delete — allowed ONLY at zero references across
  // the full §7.4 inventory (explicit-query guard; D1 FKs are not enforced).
  const mode = c.req.query("mode") ?? "";
  if (mode !== "hard") {
    const archive = c.env.DB.prepare(
      "UPDATE leadgen_offers SET status = 'archived', updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ?",
    ).bind(row.id);
    const tags = await commitOfferChange(c, [archive], row, new Map([["status", "archived"]]), "leadgen.offer.archive", wantsLookVersion(c));
    return c.json({ ok: true, id: row.id, public_id: row.public_id, status: "archived", ...tags });
  }

  const usage = await buildOfferUsageReport(c.env.DB, row.id);
  if (!usage.delete_eligibility.eligible) {
    // Referenced somewhere → 409 + the usage report (07 §7.2). The UI renders
    // it as the "in use" modal with per-kind links + "Archive instead".
    return c.json({ error: "offer_in_use", usage }, 409);
  }

  // F6 (07 §7.2): the repo has NO admin-audit-row pattern, so the contract's
  // else-branch applies — a structured log records the hard delete with the
  // per-child-table cascaded row counts (cheap scalar COUNTs BEFORE the
  // delete batch; ?? not || so a real 0 survives, D1 rule).
  const cascadeCounts = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM leadgen_offer_region_rules WHERE offer_id = ?) AS region_rules,
       (SELECT COUNT(*) FROM leadgen_offer_headers WHERE offer_id = ?) AS headers,
       (SELECT COUNT(*) FROM leadgen_offer_cap_counters WHERE offer_id = ?) AS cap_counters,
       (SELECT COUNT(*) FROM leadgen_offer_payload_schemas WHERE offer_id = ?) AS payload_schemas,
       (SELECT COUNT(*) FROM leadgen_offer_placements WHERE offer_id = ?) AS placements`,
  )
    .bind(row.id, row.id, row.id, row.id, row.id)
    .first<{ region_rules: number; headers: number; cap_counters: number; payload_schemas: number; placements: number }>();

  // Clean → cascade the offer's OWN children only, in one batch. Logs/analytics
  // are never deleted (their ABSENCE is what made the offer deletable). The
  // active-schema pointer clears FIRST: leadgen_offers.active_payload_schema_id
  // references leadgen_offer_payload_schemas(id), so deleting schema rows while
  // the pointer still holds one violates the FK where enforced.
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE leadgen_offers SET active_payload_schema_id = NULL WHERE id = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM leadgen_offer_region_rules WHERE offer_id = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM leadgen_offer_headers WHERE offer_id = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM leadgen_offer_cap_counters WHERE offer_id = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM leadgen_offer_payload_schemas WHERE offer_id = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM leadgen_offer_placements WHERE offer_id = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM leadgen_offers WHERE id = ?").bind(row.id),
  ]);
  console.log(
    JSON.stringify({
      event: "leadgen_offer_hard_delete",
      offer_public_id: row.public_id,
      offer_name: row.offer_name,
      cascaded: {
        leadgen_offer_region_rules: cascadeCounts?.region_rules ?? 0,
        leadgen_offer_headers: cascadeCounts?.headers ?? 0,
        leadgen_offer_cap_counters: cascadeCounts?.cap_counters ?? 0,
        leadgen_offer_payload_schemas: cascadeCounts?.payload_schemas ?? 0,
        leadgen_offer_placements: cascadeCounts?.placements ?? 0,
      },
    }),
  );
  return c.json({ ok: true, id: row.id, public_id: row.public_id, deleted: "hard" });
}

// ---------------------------------------------------------------------------
// A2 duplicate — POST /offers/:id/duplicate (07 §7.3; Q3 copy-set)
// ---------------------------------------------------------------------------

export async function duplicateOfferHandler(c: AdminContext): Promise<Response> {
  const src = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (src === null) return c.json({ error: "Not Found" }, 404);

  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const rawName = typeof body["name"] === "string" ? (body["name"] as string).trim() : "";
  const name = rawName !== "" ? rawName : `${src.offer_name} (copy)`;
  const newDefaultPlacementId =
    typeof body["default_placement_id"] === "string" ? (body["default_placement_id"] as string).trim() : "";
  if (newDefaultPlacementId === "") {
    // §7.3: source placement ids are NEVER copied verbatim — a fresh default
    // placement id is required input (two offers must never serve the same
    // provider feed id by accident).
    return c.json(
      { error: "Validation failed", fields: { default_placement_id: "a new default placement id is required" } },
      400,
    );
  }
  if (/^__needs_value__/.test(newDefaultPlacementId)) {
    // "__needs_value__…" is the reserved sentinel namespace for the blanked
    // extra placements cloned below — a user-supplied default inside it would
    // collide with a sentinel row MID-batch on UNIQUE(offer_id, placement_id)
    // (an atomic rollback, but a 500). Typed 400 instead, before any write.
    return c.json(
      {
        error: "Validation failed",
        fields: { default_placement_id: "ids starting with __needs_value__ are a reserved value" },
      },
      400,
    );
  }
  // Copy toggles (§7.3 defaults): region rules ON, endpoint/request config ON
  // (refs only — secrets never move), cap settings OFF (copied disabled).
  const copyRegionRules = body["copy_region_rules"] !== false;
  const copyEndpointConfig = body["copy_endpoint_config"] !== false;
  const copyCapSettings = body["copy_cap_settings"] === true;

  const newPublic = mintPublicId("offer");
  // The offer clone: status paused (the enum's inactive value — there is no
  // 'draft'; the untested new-v1 schema keeps it out of live auctions via the
  // R4 gate regardless). Endpoint/token refs copied only when the box is checked.
  const endpointProd = copyEndpointConfig ? src.endpoint_production : null;
  const endpointStaging = copyEndpointConfig ? src.endpoint_staging : null;
  const tokenRef = copyEndpointConfig ? src.api_token_secret_ref : null;
  const tokenPlacement = copyEndpointConfig ? src.api_token_placement : null;
  const tokenParam = copyEndpointConfig ? src.api_token_param_name : null;
  const requestMethod = copyEndpointConfig ? src.request_method : null;
  if (tokenRef !== null) {
    const resolution = resolveAllowedOutboundSecretReference(c.env, tokenRef, { requireNewPrefix: true });
    if (!resolution.ok) {
      return c.json(
        { error: "Validation failed", fields: { api_token_secret_ref: outboundSecretReferenceError(resolution.code) } },
        400,
      );
    }
  }

  // Source placements read BEFORE any write: the F13 guard below + the
  // blank-sentinel cloning both consume them, and §7.3 "one transaction"
  // means every read happens first, then ONE batch writes everything.
  const srcPlacements = await c.env.DB.prepare(
    "SELECT placement_id, label, is_default FROM leadgen_offer_placements WHERE offer_id = ? ORDER BY is_default DESC, id ASC",
  )
    .bind(src.id)
    .all<{ placement_id: string; label: string | null; is_default: number }>();
  const srcPlacementRows = srcPlacements.results ?? [];
  // F13 (07 §7.3): a new default placement id equal to ANY source placement
  // id recreates the exact hazard the required input exists to prevent (two
  // offers serving the same provider feed id) — typed 400, never a clone.
  if (srcPlacementRows.some((p) => p.placement_id === newDefaultPlacementId)) {
    return c.json(
      {
        error: "Validation failed",
        fields: {
          default_placement_id:
            "default_placement_id must differ from every placement id of the source offer",
        },
      },
      400,
    );
  }

  // §7.3 "one transaction": the offer INSERT rides the SAME batch as every
  // child row — children resolve offer_id via (SELECT id FROM leadgen_offers
  // WHERE public_id = ?) subqueries (the active-schema-pointer pattern), so
  // a mid-batch failure rolls the WHOLE clone back: no compensating delete,
  // no crash window leaving an inert parent.
  // 0068: copied only when the database has the column (the row read with
  // SELECT * carries the key), so an older database still duplicates.
  const copySendOnly = "send_only_json" in src;
  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO leadgen_offers
         (public_id, offer_name, provider, activity, vertical, tag,
          conversion_tracking_method, offer_type, calls_provider_api, bid_source,
          request_execution_mode, static_bid_value, static_bid_currency, static_order,
          banner_url_template, static_fallback_banner_url, request_method,
          endpoint_production, endpoint_staging, api_token_secret_ref,
          api_token_placement, api_token_param_name,
          cap_enabled, cap_amount, cap_timezone, cap_count_by,
          cap_fallback_offer_id, cap_fallback_url,
          static_brand_name, static_logo_url, static_headline, static_subheadline, static_disclaimer,
          ${copySendOnly ? "send_only_json, " : ""}status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${copySendOnly ? "?, " : ""}'paused')`,
    ).bind(
      newPublic, name, src.provider, src.activity, src.vertical, src.tag,
      src.conversion_tracking_method, src.offer_type, src.calls_provider_api, src.bid_source,
      src.request_execution_mode, src.static_bid_value, src.static_bid_currency, src.static_order,
      // §7.3: banner template + response-macro fallbacks copy; caps disabled unless checked.
      src.banner_url_template, src.static_fallback_banner_url, requestMethod,
      endpointProd, endpointStaging, tokenRef, tokenPlacement, tokenParam,
      0, // the clone always starts cap-disabled (§7.3) even when cap settings are copied
      copyCapSettings ? src.cap_amount : null,
      copyCapSettings ? src.cap_timezone : null,
      copyCapSettings ? src.cap_count_by : null,
      // F13 (07 §7.3): cap_fallback_offer_id is part of "cap settings" — it
      // copies under the same checkbox (the clone still lands cap_enabled=0;
      // it was silently never copied before).
      copyCapSettings ? src.cap_fallback_offer_id : null,
      copyCapSettings ? src.cap_fallback_url : null,
      // 0060: a static Offer's creative IS its card — it copies like a request
      // Offer's parser (its creative) does via the copied schema version.
      src.static_brand_name ?? null, src.static_logo_url ?? null, src.static_headline ?? null,
      src.static_subheadline ?? null, src.static_disclaimer ?? null,
      // 0068: "What the visitor sees" + "Accepted when" copy with the Offer.
      ...(copySendOnly ? [src.send_only_json ?? null] : []),
    ),
  ];

  // Placements: the required new default; additional source placements cloned
  // with BLANK placement ids flagged "needs value" (never the source id).
  const defaultPlPublic = mintPublicId("offer_placement");
  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id, label, is_default)
       VALUES (?, (SELECT id FROM leadgen_offers WHERE public_id = ?), ?, ?, 1)`,
    ).bind(defaultPlPublic, newPublic, newDefaultPlacementId, null),
  );
  let extraPlacements = 0;
  for (const p of srcPlacementRows) {
    if (p.is_default === 1) continue; // its slot is the new required default
    extraPlacements += 1;
    // blank placement id (NOT NULL column → a unique needs-value sentinel per row)
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO leadgen_offer_placements (public_id, offer_id, placement_id, label, is_default)
         VALUES (?, (SELECT id FROM leadgen_offers WHERE public_id = ?), ?, ?, 0)`,
      ).bind(mintPublicId("offer_placement"), newPublic, `__needs_value__${extraPlacements}`, p.label),
    );
  }

  // ACTIVE payload schema → new v1 (fresh lgp_, no history); parser copied.
  let schemaCopied = false;
  if (src.active_payload_schema_id !== null && src.active_payload_schema_id !== undefined) {
    const active = await c.env.DB.prepare(
      "SELECT schema_json, carrier_parse_json, carrier_parse_version FROM leadgen_offer_payload_schemas WHERE id = ?",
    )
      .bind(src.active_payload_schema_id)
      .first<{ schema_json: string; carrier_parse_json: string | null; carrier_parse_version: number }>();
    if (active !== null) {
      const schemaPublic = mintPublicId("payload_schema_version");
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO leadgen_offer_payload_schemas
             (public_id, offer_id, version, schema_json, sample_response_json, carrier_parse_json, carrier_parse_version)
           VALUES (?, (SELECT id FROM leadgen_offers WHERE public_id = ?), 1, ?, NULL, ?, ?)`,
        ).bind(schemaPublic, newPublic, active.schema_json, active.carrier_parse_json, active.carrier_parse_version),
        // point the clone's active pointer at its new v1 (Test status stays
        // untested — sample_response_json is NULL → R4 blocks live auction).
        c.env.DB.prepare(
          "UPDATE leadgen_offers SET active_payload_schema_id = (SELECT id FROM leadgen_offer_payload_schemas WHERE public_id = ?) WHERE public_id = ?",
        ).bind(schemaPublic, newPublic),
      );
      schemaCopied = true;
    }
  }

  // Headers (part of request config) copied only with the endpoint box.
  if (copyEndpointConfig) {
    const headers = await c.env.DB.prepare(
      "SELECT header_name, value_kind, value_text FROM leadgen_offer_headers WHERE offer_id = ?",
    )
      .bind(src.id)
      .all<{ header_name: string; value_kind: string; value_text: string | null }>();
    for (const h of headers.results ?? []) {
      if (h.value_kind === "secret_ref" && h.value_text !== null) {
        const resolution = resolveAllowedOutboundSecretReference(c.env, h.value_text, {
          requireNewPrefix: true,
        });
        if (!resolution.ok) {
          return c.json(
            {
              error: "Validation failed",
              fields: { headers: outboundSecretReferenceError(resolution.code) },
            },
            400,
          );
        }
      }
      stmts.push(
        c.env.DB.prepare(
          "INSERT INTO leadgen_offer_headers (offer_id, header_name, value_kind, value_text) VALUES ((SELECT id FROM leadgen_offers WHERE public_id = ?), ?, ?, ?)",
        ).bind(newPublic, h.header_name, h.value_kind, h.value_text),
      );
    }
  }

  // Region rules (default ON).
  let regionRulesCopied = 0;
  if (copyRegionRules) {
    const rules = await c.env.DB.prepare(
      "SELECT dimension, action, values_json, priority, enabled FROM leadgen_offer_region_rules WHERE offer_id = ?",
    )
      .bind(src.id)
      .all<{ dimension: string; action: string; values_json: string; priority: number; enabled: number }>();
    for (const r of rules.results ?? []) {
      regionRulesCopied += 1;
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO leadgen_offer_region_rules (public_id, offer_id, dimension, action, values_json, priority, enabled)
           VALUES (?, (SELECT id FROM leadgen_offers WHERE public_id = ?), ?, ?, ?, ?, ?)`,
        ).bind(mintPublicId("offer_region_rule"), newPublic, r.dimension, r.action, r.values_json, r.priority, r.enabled),
      );
    }
  }

  // Atomicity (§7.3 "one transaction"): the offer AND all its children land
  // in ONE batch — a D1 batch is a single implicit transaction, so any
  // failing statement rolls the parent back too. A placement-less paused
  // clone can never persist, even across a crash mid-request.
  await c.env.DB.batch(stmts);

  // Post-batch re-read: the response reflects the COMMITTED clone (including
  // the active_payload_schema_id pointer the batch just set).
  const dup = await c.env.DB.prepare("SELECT * FROM leadgen_offers WHERE public_id = ?")
    .bind(newPublic)
    .first<LeadgenOfferRow>();
  if (dup === null) return c.json({ error: "duplicate failed" }, 500);

  // NEVER copied: analytics, cap counters, provider logs, Test results, revenue.
  return c.json(
    {
      offer: offerRowToApi(dup),
      duplicated_from: { id: src.id, public_id: src.public_id, name: src.offer_name },
      copied: {
        active_schema_as_v1: schemaCopied,
        region_rules: regionRulesCopied,
        endpoint_config: copyEndpointConfig,
        cap_settings_copied_disabled: copyCapSettings,
        extra_placements_blanked: extraPlacements,
      },
      not_copied: ["analytics", "cap_counters", "provider_logs", "test_results", "revenue"],
      test_status: "untested",
    },
    201,
  );
}

// ---------------------------------------------------------------------------
// A3 usage inventory (07 §7.4) — the FULL reference set. ONE query set drives
// both GET /offers/:id/usage and the A1 delete guard.
// ---------------------------------------------------------------------------

// F8 (07 §7.4): every emitted entry carries kind/count/items/warning_only
// EXPLICITLY — `count` is the TRUE row count for the kind (warning kinds keep
// ONE synthetic display item, so count may exceed items.length; it is never
// smuggled inside public_id/name strings).
interface OfferUsageKind {
  kind: string;
  count: number;
  items: Array<{ id: number; public_id: string; name: string; link: string }>;
  warning_only: boolean;
}
export interface OfferUsageReport {
  kinds: OfferUsageKind[];
  delete_eligibility: { eligible: boolean; blocking_kinds: string[] };
}

async function countRefs(
  db: D1Database,
  sql: string,
  offerId: number,
): Promise<Array<{ id: number; public_id: string; name: string; link: string }>> {
  const res = await db
    .prepare(sql)
    .bind(offerId)
    .all<{ id: number; public_id: string; name: string; link: string }>();
  return res.results ?? [];
}

// F27 (0084): a rule of a deleted Bucket or share never runs and the Admin no
// longer shows it, so it is not a use of the Offer (else the Offer could never
// be deleted). "" on a database without the Bucket tables: every rule counts,
// exactly as before.
const LIVE_RULE_FILTER =
  " AND (r.share_id IS NULL OR r.share_id IN (SELECT s.id FROM leadgen_auction_bucket_shares s" +
  " JOIN leadgen_auction_buckets b ON b.id = s.bucket_id WHERE s.deleted_at IS NULL AND b.deleted_at IS NULL))";
async function liveRuleFilter(db: D1Database): Promise<string> {
  try {
    // Names every column the filter uses in the SELECT list: SQLite skips
    // checking names inside a WHERE it can prove false (e.g. "WHERE 0 AND …"),
    // so such a probe would pass on a database without the Bucket tables.
    await db
      .prepare(
        "SELECT r.share_id, s.id, s.bucket_id, s.deleted_at, b.id, b.deleted_at" +
          " FROM leadgen_auction_rules r, leadgen_auction_bucket_shares s, leadgen_auction_buckets b LIMIT 0",
      )
      .all();
    return LIVE_RULE_FILTER;
  } catch {
    return "";
  }
}

export async function buildOfferUsageReport(db: D1Database, offerId: number): Promise<OfferUsageReport> {
  // Blocking reference kinds (any → hard-delete refused). Provider logs,
  // revenue, and analytics mirrors are WARNING-ONLY (historical rows; their
  // presence does not block a delete — 07 §7.4).
  const kinds: OfferUsageKind[] = [];
  const blocking: string[] = [];
  const add = (
    kind: string,
    items: OfferUsageKind["items"],
    opts: { warning_only?: boolean; count?: number } = {},
  ): void => {
    const warningOnly = opts.warning_only === true;
    // ?? not ||: an explicit true count of 0 must not fall back (D1 rule).
    const count = opts.count ?? items.length;
    kinds.push({ kind, count, items, warning_only: warningOnly });
    if (!warningOnly && count > 0) blocking.push(kind);
  };

  add(
    "sections_available",
    await countRefs(
      db,
      `SELECT s.id, s.public_id, s.section_name AS name, '/admin/leadgen/sections/' || s.public_id || '/edit' AS link
       FROM leadgen_section_available_offers sao JOIN leadgen_sections s ON s.id = sao.section_id
       WHERE sao.offer_id = ? GROUP BY s.id ORDER BY s.section_name`,
      offerId,
    ),
  );
  add(
    "answer_maps",
    await countRefs(
      db,
      `SELECT s.id, s.public_id, s.section_name || ' (' || COUNT(*) || ' fields)' AS name,
              '/admin/leadgen/sections/' || s.public_id || '/edit#mapping' AS link
       FROM leadgen_section_answer_maps m JOIN leadgen_sections s ON s.id = m.section_id
       WHERE m.offer_id = ? GROUP BY s.id ORDER BY s.section_name`,
      offerId,
    ),
  );
  add(
    "auctions_participating",
    await countRefs(
      db,
      `SELECT a.id, a.public_id, a.auction_name AS name, '/admin/leadgen/auction/' || a.public_id || '/edit' AS link
       FROM leadgen_auction_offers ao JOIN leadgen_auctions a ON a.id = ao.auction_id
       WHERE ao.offer_id = ? GROUP BY a.id ORDER BY a.auction_name`,
      offerId,
    ),
  );
  const liveRules = await liveRuleFilter(db);
  const rulesTargeting = await countRefs(
    db,
    `SELECT a.id, a.public_id, a.auction_name AS name, '/admin/leadgen/auction/' || a.public_id || '/edit#rules' AS link
     FROM leadgen_auction_rules r JOIN leadgen_auctions a ON a.id = r.auction_id
     WHERE r.target_offer_id = ?${liveRules} GROUP BY a.id ORDER BY a.auction_name`,
    offerId,
  );
  // 0062/0063: a waterfall or a Tier-level rule names its offers inside
  // tiers_json, read here in code. SELECT r.*: a database without 0062 has no
  // tiers_json and neither kind of rule.
  const waterfallRows = await db
    .prepare(
      `SELECT r.*, a.public_id AS auction_public_id, a.auction_name AS auction_name
       FROM leadgen_auction_rules r JOIN leadgen_auctions a ON a.id = r.auction_id
       WHERE (r.action = 'waterfall' OR r.rule_level = 'tier')${liveRules}`,
    )
    .all<{ auction_id: number; tiers_json?: string | null; auction_public_id: string; auction_name: string }>();
  for (const w of waterfallRows.results ?? []) {
    if (!parseWaterfallTiers(w.tiers_json).some((t) => t.offer_ids.includes(offerId))) continue;
    if (rulesTargeting.some((x) => x.id === w.auction_id)) continue;
    rulesTargeting.push({
      id: w.auction_id,
      public_id: w.auction_public_id,
      name: w.auction_name,
      link: `/admin/leadgen/auction/${w.auction_public_id}/edit#rules`,
    });
  }
  rulesTargeting.sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
  add("auction_rules_targeting", rulesTargeting);
  add(
    "cap_fallback_referenced_by",
    await countRefs(
      db,
      `SELECT o.id, o.public_id, o.offer_name AS name, '/admin/leadgen/offers/' || o.public_id || '/edit' AS link
       FROM leadgen_offers o WHERE o.cap_fallback_offer_id = ? ORDER BY o.offer_name`,
      offerId,
    ),
  );
  // BLOCKER (adversarial): a funnel redirect rule that targets this Offer
  // (§11 direct_offer_redirect) is a live wired reference — deleting the Offer
  // would break the redirect. Blocking.
  // Rework M2 reader sweep (examined, unchanged): leadgen_funnel_rules.
  // variant_id stays NOT NULL in this migration wave — M2 only re-axises
  // leadgen_funnel_pages + leadgen_funnel_variant_sections. Quote-scoped
  // routing (a NEW leadgen_quote_routing_rules table) is §5-M3, a separate,
  // later migration — out of this slice's scope.
  add(
    "funnel_rules_targeting",
    await countRefs(
      db,
      `SELECT r.id, r.public_id, COALESCE(f.funnel_name, 'funnel rule') AS name,
              '/admin/leadgen/quotes' AS link
       FROM leadgen_funnel_rules r
       LEFT JOIN leadgen_funnel_variants v ON v.id = r.variant_id
       LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
       WHERE r.target_offer_id = ? ORDER BY r.id`,
      offerId,
    ),
  );
  // 0061 review: a quote routing rule that redirects to this Offer
  // (target_offer_id) or presents only it (force_offer_id) is a live wired
  // reference — deleting the Offer would silently empty that rule's traffic.
  // Blocking.
  add(
    "quote_routing_rules_targeting",
    await countRefs(
      db,
      `SELECT r.id, r.public_id, q.quote_name || ' — ' || r.rule_name AS name,
              '/admin/leadgen/quotes/' || q.public_id || '/edit' AS link
       FROM leadgen_quote_routing_rules r JOIN leadgen_quotes q ON q.id = r.quote_id
       WHERE r.target_offer_id = ?1 OR r.force_offer_id = ?1 ORDER BY q.quote_name, r.rule_name`,
      offerId,
    ),
  );
  // BLOCKER (adversarial): an Auction using this Offer as its backfill source
  // (leadgen_auctions.backfill_source_offer_id — write-enforced FK) would be
  // left dangling + un-saveable. Blocking.
  // #11: a Bucket share's "Fill from offer" names the Offer the same way (a
  // live share of a live Bucket), so it blocks too, naming the auction. Best
  // effort: a database before 0097 has no such column and reads the auctions
  // alone, as before.
  const backfillByAuction = `SELECT a.id, a.public_id, a.auction_name AS name, '/admin/leadgen/auction/' || a.public_id || '/edit' AS link
       FROM leadgen_auctions a WHERE a.backfill_source_offer_id = ?1`;
  const backfillSources = await countRefs(
    db,
    `${backfillByAuction} OR a.id IN (SELECT b.auction_id FROM leadgen_auction_bucket_shares s
         JOIN leadgen_auction_buckets b ON b.id = s.bucket_id
        WHERE s.backfill_source_offer_id = ?1 AND s.deleted_at IS NULL AND b.deleted_at IS NULL)
     ORDER BY a.auction_name`,
    offerId,
  ).catch(() => countRefs(db, `${backfillByAuction} ORDER BY a.auction_name`, offerId));
  add("auction_backfill_source", backfillSources);
  // MAJOR (adversarial): the §7.4-named kinds that were missing. quotes_indirect
  // (Quotes whose Sections select this Offer) is blocking; region_rules (own —
  // cascade-deleted on clean delete) is INFORMATIONAL (warning-only, never
  // blocks — the cascade handles it); revenue_attribution is warning-only.
  // Rework M2 (§4.3-1 "shared first page"): a Section referencing this Offer
  // can ALSO be placed directly on a Quote's shared page
  // (leadgen_funnel_variant_sections.quote_id set, variant_id NULL) instead
  // of via any funnel variant. The inner two joins go LEFT so a quote-owned
  // row (no owning variant/funnel) still reaches the final join; COALESCE
  // picks whichever owner axis is actually set (the table's CHECK constraint
  // guarantees exactly one) to resolve the owning Quote. An unqualified
  // INNER JOIN through `fv.id = fvs.variant_id` (the pre-rework shape) would
  // silently drop quote-owned usage here — since this is a BLOCKING kind
  // (see `add` below), that would wrongly let a still-referenced Offer's
  // hard-delete guard pass.
  add(
    "quotes_indirect",
    await countRefs(
      db,
      `SELECT DISTINCT q.id, q.public_id, q.quote_name AS name, '/admin/leadgen/quotes/' || q.public_id || '/edit' AS link
       FROM leadgen_section_available_offers sao
       JOIN leadgen_funnel_variant_sections fvs ON fvs.section_id = sao.section_id
       LEFT JOIN leadgen_funnel_variants fv ON fv.id = fvs.variant_id
       LEFT JOIN leadgen_funnels f ON f.id = fv.funnel_id
       JOIN leadgen_quotes q ON q.id = COALESCE(f.quote_id, fvs.quote_id)
       WHERE sao.offer_id = ? ORDER BY q.quote_name`,
      offerId,
    ),
  );
  add(
    "region_rules",
    await countRefs(
      db,
      `SELECT id, public_id, dimension AS name, '' AS link
       FROM leadgen_offer_region_rules WHERE offer_id = ? ORDER BY id`,
      offerId,
    ),
    { warning_only: true }, // own children — cascade-deleted; informational, never blocks
  );
  add(
    "cap_counters_active",
    await countRefs(
      db,
      `SELECT ROW_NUMBER() OVER (ORDER BY cap_date) AS id, cap_date AS public_id, cap_date AS name, '' AS link
       FROM leadgen_offer_cap_counters WHERE offer_id = ? AND (click_count > 0 OR conversion_count > 0)`,
      offerId,
    ),
  );
  // Warning-only historical rows — keyed on offer_public_id. Each kind keeps
  // ONE synthetic display item; `count` is the TRUE summed row count (F8 —
  // never smuggled inside public_id/name). Never blocks a delete.
  const offerPublicRow = await db
    .prepare("SELECT public_id FROM leadgen_offers WHERE id = ?")
    .bind(offerId)
    .first<{ public_id: string }>();
  const offerPublicId = offerPublicRow?.public_id ?? "";
  const providerLog = await db
    .prepare(
      `SELECT COUNT(*) AS n, MAX(created_at) AS latest FROM leadgen_provider_request_log
       WHERE offer_public_id = ?`,
    )
    .bind(offerPublicId)
    .first<{ n: number; latest: number | null }>();
  const providerLogCount = providerLog?.n ?? 0;
  add(
    "provider_request_logs",
    providerLogCount > 0
      ? [{ id: 1, public_id: "", name: `${providerLogCount} provider requests (latest ts ${providerLog?.latest ?? "?"})`, link: "" }]
      : [],
    { warning_only: true, count: providerLogCount },
  );
  // F8 (07 §7.2 "leadgen_analytics_offer etc."): ALL 0037 analytics mirror
  // tables keyed by offer_public_id — offer, auction_drilldown, carrier,
  // provider_diagnostics. The section/answer-distribution/quote(+drilldown)/
  // auction mirrors carry no offer key and are skipped.
  const analyticsRow = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM leadgen_analytics_offer WHERE offer_public_id = ?) AS offer_rows,
         (SELECT COUNT(*) FROM leadgen_analytics_auction_drilldown WHERE offer_public_id = ?) AS drilldown_rows,
         (SELECT COUNT(*) FROM leadgen_analytics_carrier WHERE offer_public_id = ?) AS carrier_rows,
         (SELECT COUNT(*) FROM leadgen_analytics_provider_diagnostics WHERE offer_public_id = ?) AS diagnostics_rows`,
    )
    .bind(offerPublicId, offerPublicId, offerPublicId, offerPublicId)
    .first<{ offer_rows: number; drilldown_rows: number; carrier_rows: number; diagnostics_rows: number }>();
  const analyticsCount =
    (analyticsRow?.offer_rows ?? 0) +
    (analyticsRow?.drilldown_rows ?? 0) +
    (analyticsRow?.carrier_rows ?? 0) +
    (analyticsRow?.diagnostics_rows ?? 0);
  add(
    "analytics_mirror_rows",
    analyticsCount > 0
      ? [{ id: 1, public_id: "", name: `${analyticsCount} analytics rows across the offer-keyed mirrors`, link: "" }]
      : [],
    { warning_only: true, count: analyticsCount },
  );
  // revenue_attribution — warning-only (§7.4): revenue_raw + postback_log +
  // conversion_log rows keyed by offer_public_id (historical attribution).
  // leadgen_revenue_unmatched carries no offer key (click_id/provider only) — skipped.
  const revenueRow = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM leadgen_revenue_raw WHERE offer_public_id = ?) AS revenue_rows,
         (SELECT COUNT(*) FROM leadgen_postback_log WHERE offer_public_id = ?) AS postback_rows,
         (SELECT COUNT(*) FROM leadgen_conversion_log WHERE offer_public_id = ?) AS conversion_rows`,
    )
    .bind(offerPublicId, offerPublicId, offerPublicId)
    .first<{ revenue_rows: number; postback_rows: number; conversion_rows: number }>();
  const revenueCount =
    (revenueRow?.revenue_rows ?? 0) + (revenueRow?.postback_rows ?? 0) + (revenueRow?.conversion_rows ?? 0);
  add(
    "revenue_attribution",
    revenueCount > 0
      ? [{ id: 1, public_id: "", name: `${revenueCount} revenue/postback/conversion rows`, link: "" }]
      : [],
    { warning_only: true, count: revenueCount },
  );

  return { kinds, delete_eligibility: { eligible: blocking.length === 0, blocking_kinds: blocking } };
}

export async function offerUsageHandler(c: AdminContext): Promise<Response> {
  const row = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const usage = await buildOfferUsageReport(c.env.DB, row.id);
  return c.json({ offer: { id: row.id, public_id: row.public_id, name: row.offer_name }, usage });
}

// ---------------------------------------------------------------------------
// GET /offers/:id/analytics — §10.7 over leadgen_analytics_offer (0037)
// ---------------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function utcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export interface DateRange {
  from: string;
  to: string;
}

// ?from&to (YYYY-MM-DD) — the repo's API-side timeframe convention (the UI's
// resolveTimeframe(range) select resolves to this pair). Default: last 30
// days UTC.
export function parseDateRange(c: AdminContext): DateRange | { error: string } {
  const now = new Date();
  const defaultTo = utcDateString(now);
  const defaultFrom = utcDateString(new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000));
  const from = c.req.query("from") ?? defaultFrom;
  const to = c.req.query("to") ?? defaultTo;
  if (!DATE_RE.test(from)) return { error: "from must be YYYY-MM-DD" };
  if (!DATE_RE.test(to)) return { error: "to must be YYYY-MM-DD" };
  if (from > to) return { error: "from must be <= to" };
  return { from, to };
}

interface OfferMetricRow {
  offer_impressions: number | null;
  clicks: number | null;
  unique_clicks: number | null;
  conversions: number | null;
  revenue: number | null;
  ctr: number | null;
  cvr: number | null;
  rpc: number | null;
  rpm: number | null;
  // F11 (0066): redirect clicks are a part of `clicks`, never added to it.
  redirect_clicks: number | null;
  visitor_clicks: number | null;
  visitor_ctr: number | null;
}

const OFFER_METRICS_SQL = `SUM(offer_impressions) AS offer_impressions,
       SUM(clicks) AS clicks,
       SUM(unique_clicks) AS unique_clicks,
       SUM(conversions) AS conversions,
       SUM(revenue) AS revenue,
       CAST(SUM(clicks) AS REAL) / NULLIF(SUM(offer_impressions), 0) AS ctr,
       CAST(SUM(conversions) AS REAL) / NULLIF(SUM(clicks), 0) AS cvr,
       SUM(revenue) / NULLIF(SUM(clicks), 0) AS rpc,
       SUM(revenue) / NULLIF(SUM(offer_impressions), 0) * 1000 AS rpm`;

// F11: visitor clicks = clicks - redirect clicks (the page's own clicks when
// an "After the offer is shown" countdown ended); visitor CTR = visitor
// clicks / offer_impressions, NULLIF-guarded like ctr.
const OFFER_REDIRECT_METRICS_SQL = `SUM(redirect_clicks) AS redirect_clicks,
       SUM(clicks) - SUM(redirect_clicks) AS visitor_clicks,
       CAST(SUM(clicks) - SUM(redirect_clicks) AS REAL) / NULLIF(SUM(offer_impressions), 0) AS visitor_ctr`;

async function readOfferMetrics(db: D1Database, offerPublicId: string, range: DateRange): Promise<OfferMetricRow | null> {
  const from = "FROM leadgen_analytics_offer WHERE offer_public_id = ? AND date BETWEEN ? AND ?";
  try {
    return await db
      .prepare(`SELECT ${OFFER_METRICS_SQL}, ${OFFER_REDIRECT_METRICS_SQL} ${from}`)
      .bind(offerPublicId, range.from, range.to)
      .first<OfferMetricRow>();
  } catch (err) {
    // A database a migration behind (0066 not applied yet: no redirect_clicks
    // column) still shows the stats: every click is then a visitor click.
    if (!/no such column:?\s*redirect_clicks/i.test(err instanceof Error ? err.message : String(err))) throw err;
    const base = await db
      .prepare(`SELECT ${OFFER_METRICS_SQL} ${from}`)
      .bind(offerPublicId, range.from, range.to)
      .first<OfferMetricRow>();
    return base === null ? null : { ...base, redirect_clicks: 0, visitor_clicks: base.clicks, visitor_ctr: base.ctr };
  }
}

// §10.7 ratios computed at read, NULLIF-guarded: ctr = clicks /
// offer_impressions (offer_impression is the deduped §6.4 event), cvr =
// conversions/clicks, rpc = revenue/clicks, rpm = revenue/offer_impressions
// × 1000. A zero denominator yields NULL (the UI renders "—", §9.1) — never
// a fake 0 ratio. F11 adds redirect_clicks, visitor_clicks and visitor_ctr;
// clicks and ctr keep their meaning (every click).
export async function offerAnalyticsHandler(c: AdminContext): Promise<Response> {
  const row = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const range = parseDateRange(c);
  if ("error" in range) {
    return c.json({ error: "Validation failed", fields: { range: range.error } }, 400);
  }
  const metrics = await readOfferMetrics(c.env.DB, row.public_id, range);
  const clicks = metrics?.clicks ?? 0;
  const redirectClicks = metrics?.redirect_clicks ?? 0;
  return c.json({
    analytics: {
      from: range.from,
      to: range.to,
      offer_impressions: metrics?.offer_impressions ?? 0,
      clicks,
      unique_clicks: metrics?.unique_clicks ?? 0,
      conversions: metrics?.conversions ?? 0,
      revenue: metrics?.revenue ?? 0,
      ctr: metrics?.ctr ?? null,
      cvr: metrics?.cvr ?? null,
      rpc: metrics?.rpc ?? null,
      rpm: metrics?.rpm ?? null,
      redirect_clicks: redirectClicks,
      visitor_clicks: Math.max(0, metrics?.visitor_clicks ?? clicks - redirectClicks),
      visitor_ctr: metrics?.visitor_ctr ?? null,
    },
  });
}

// ---------------------------------------------------------------------------
// GET /offers/:id/cap — §10.6 near-real-time counter status (Stage-A caps.ts)
// ---------------------------------------------------------------------------

export async function offerCapHandler(c: AdminContext): Promise<Response> {
  const row = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const status = await readCapStatus(c.env.DB, row);
  return c.json({
    cap: {
      cap_enabled: row.cap_enabled !== 0,
      cap_amount: row.cap_amount,
      cap_count_by: row.cap_count_by,
      cap_timezone: row.cap_timezone,
      cap_date: status.cap_date,
      timezone: status.timezone,
      click_count: status.click_count,
      conversion_count: status.conversion_count,
      exceeded: capExceeded(status, row),
    },
  });
}

// ---------------------------------------------------------------------------
// GET/POST /offers/:id/payload-schemas (+ /from-example) — §11 versioning
// ---------------------------------------------------------------------------

export async function listPayloadSchemasHandler(c: AdminContext): Promise<Response> {
  const row = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const schemas = await c.env.DB.prepare(
    "SELECT * FROM leadgen_offer_payload_schemas WHERE offer_id = ? ORDER BY version DESC, id DESC",
  )
    .bind(row.id)
    .all<LeadgenOfferPayloadSchemaRow>();
  return c.json({ items: (schemas.results ?? []).map(schemaRowToApi), etag: await payloadVersionTag(row.active_payload_schema_id) });
}

// Insert the NEXT immutable version and move the offer's active pointer to
// it — one atomic batch (§11.8 "every save = a new immutable version"; the
// new version becomes the active schema). The stored schema_json's `version`
// field is REWRITTEN to the allocated per-offer sequence so the two counters
// can never drift.
//
// R2 P5 F10 (defect 1) — `carrierParseJson` is TRI-STATE:
//   undefined → CARRY FORWARD the offer's currently-ACTIVE version's parse
//               pair (carrier_parse_json + carrier_parse_version) — the SAME
//               pair the §7.3 clone path preserves. Saving a SCHEMA must not
//               silently destroy the RESPONSE-PARSING configuration: the
//               operator changed a schema, not their parser. Before this fix
//               every schema-only save (the "Save schema version" button, which
//               POSTs `{schema_json}` with no parse key, and the §11.2
//               from-example generator) wrote NULL into the new ACTIVE version,
//               so validation.ts pushed `carrier_parse_missing` and activation
//               409'd with "Response parsing (carrier parse) is not configured".
//   null      → EXPLICIT CLEAR (wire: `"carrier_parse_json": null` — the key
//               PRESENT and null). The column goes NULL and carrier_parse_version
//               falls back to the column default (1).
//   string    → EXPLICIT REPLACE (the serialized config), version default 1 —
//               byte-identical to the pre-fix behaviour for this branch.
// A FIRST-EVER schema (no active predecessor) carries nothing and is allowed
// with no parse config, exactly as before.
async function createSchemaVersion(
  db: D1Database,
  offer: LeadgenOfferRow,
  rawSchema: Record<string, unknown>,
  carrierParseJson: string | null | undefined,
  source: LeadgenPayloadSchemaSource,
  guarded: boolean,
): Promise<LeadgenOfferPayloadSchemaRow | null> {
  // FIVE sequential D1 round trips became FOUR (owner incident 2026-08-12: one
  // save took 30.4s of wall clock on 7ms of CPU — the worker was WAITING on D1,
  // so every extra round trip is another chance to wait). The carry-forward
  // parse pair and the next version number now read in ONE statement.
  let parseJson: string | null = carrierParseJson === undefined ? null : carrierParseJson;
  let parseVersion = 1;
  const activeId = offer.active_payload_schema_id;
  const pre = await db
    .prepare(
      `SELECT (SELECT COALESCE(MAX(version), 0) + 1 FROM leadgen_offer_payload_schemas WHERE offer_id = ?) AS v,
              (SELECT carrier_parse_json FROM leadgen_offer_payload_schemas WHERE id = ?) AS active_parse_json,
              (SELECT carrier_parse_version FROM leadgen_offer_payload_schemas WHERE id = ?) AS active_parse_version`,
    )
    .bind(offer.id, activeId ?? -1, activeId ?? -1)
    .first<{ v: number | null; active_parse_json: string | null; active_parse_version: number | null }>();
  if (carrierParseJson === undefined && activeId !== null && activeId !== undefined) {
    parseJson = pre?.active_parse_json ?? null;
    parseVersion = Number(pre?.active_parse_version ?? 1);
  }
  const version = Number(pre?.v ?? 1);
  const publicId = mintPublicId("payload_schema_version");
  const schemaText = JSON.stringify({ ...rawSchema, version });
  await db.batch([
    db
      .prepare(
        `INSERT INTO leadgen_offer_payload_schemas
           (public_id, offer_id, version, schema_json, carrier_parse_json, carrier_parse_version, source, created_by)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?${guarded ? " WHERE (SELECT active_payload_schema_id FROM leadgen_offers WHERE id = ?) IS ?" : ""}`,
      )
      // Guarded: the version in use is still the one this Save was compared with. Else nothing is stored.
      .bind(publicId, offer.id, version, schemaText, parseJson, parseVersion, source, null, ...(guarded ? [offer.id, activeId ?? null] : [])),
    db
      .prepare(
        `UPDATE leadgen_offers
         SET active_payload_schema_id = (SELECT id FROM leadgen_offer_payload_schemas WHERE public_id = ?),
             updated_at = MAX(updated_at + 1, unixepoch())
         WHERE id = ? AND EXISTS (SELECT 1 FROM leadgen_offer_payload_schemas WHERE public_id = ?)`,
      )
      .bind(publicId, offer.id, publicId),
  ]);
  const created = await db
    .prepare("SELECT * FROM leadgen_offer_payload_schemas WHERE public_id = ? LIMIT 1")
    .bind(publicId)
    .first<LeadgenOfferPayloadSchemaRow>();
  return created ?? null;
}

// What an offer sends, as one record: the version in use. None yet is a value of its own.
const versionInUse = (id: number | null | undefined): string | null => id == null ? null : String(id);
export const payloadVersionTag = (id: number | null | undefined): Promise<string> => recordTag(versionInUse(id));

export async function createPayloadSchemaHandler(c: AdminContext): Promise<Response> {
  const row = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const guarded = await guardRecord(c, versionInUse(row.active_payload_schema_id));
  if (guarded instanceof Response) return guarded;

  const rawSchema = body["schema_json"];
  if (rawSchema === undefined) {
    return c.json(
      { error: "Validation failed", fields: { schema_json: "schema_json is required" } },
      400,
    );
  }
  // B7 pre-save gate (fix-contract v2.4 05 §5.5): BLOCKING-class errors
  // reject the save (the full typed error list rides along for the §6.11
  // validation panel); warning-class findings persist WITH the version and
  // ride the 201 response as `warnings[]`.
  const validation = validatePayloadSchema(rawSchema);
  const { blocking, warnings } = splitPayloadSchemaErrors(validation.errors);
  if (blocking.length > 0) {
    return c.json(
      {
        error: "Validation failed",
        fields: { schema_json: blocking[0]?.message ?? "schema_json is invalid" },
        schema_errors: validation.errors,
      },
      400,
    );
  }

  // R2 P5 F10 (defect 1) — the wire distinguishes ABSENT from EXPLICIT NULL:
  //   key absent      → `undefined` → createSchemaVersion CARRIES FORWARD the
  //                     active version's parse pair (a schema-only save never
  //                     destroys the operator's response-parsing config);
  //   `..._json: null` → `null`      → EXPLICIT CLEAR;
  //   an object        → validated + serialized → EXPLICIT REPLACE.
  let carrierParseJson: string | null | undefined;
  const rawParse = body["carrier_parse_json"];
  if (rawParse === null) {
    carrierParseJson = null;
  } else if (rawParse !== undefined) {
    // Mirror parseProviderResponse's own config gate (§11.7): an object with
    // a fields map, rejected at SAVE instead of degrading every parse.
    if (!isRecord(rawParse) || !isRecord(rawParse["fields"])) {
      return c.json(
        {
          error: "Validation failed",
          fields: { carrier_parse_json: "carrier_parse_json must be an object with a fields map" },
        },
        400,
      );
    }
    carrierParseJson = JSON.stringify(rawParse);
  }

  const created = await createSchemaVersion(
    c.env.DB,
    row,
    rawSchema as Record<string, unknown>,
    carrierParseJson,
    "manual",
    guarded,
  );
  if (created === null) return guarded ? staleRecord(c) : c.json({ error: "Insert failed" }, 500);
  // A Section mapping binds a payload field BY PATH (owner ruling 2026-08-12 —
  // see leadgen/answer-bindings.ts), so renaming a field here would orphan every
  // question that maps it and the field would silently go empty on the money
  // path. The builder sends the session's renames with the save; the rows follow
  // the field. Prefix-aware: renaming a GROUP moves its children's mappings too.
  const remapped = await rewriteAnswerMapPaths(c.env.DB, row.id, body["renamed_paths"]);
  // Additive B7 field: ALWAYS present (empty when clean) so the §6.11 panel
  // footer reads one stable shape.
  return c.json({ ...schemaRowToApi(created), warnings, remapped_answer_maps: remapped, etag: await payloadVersionTag(created.id) }, 201);
}

// §11.2 automatic generation: paste an example provider payload → inferred
// EDITABLE schema (Stage-A inferSchemaFromExample) → the same
// create-and-activate path with source='auto_from_example'.
export async function createPayloadSchemaFromExampleHandler(c: AdminContext): Promise<Response> {
  const row = await resolveOfferRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const guarded = await guardRecord(c, versionInUse(row.active_payload_schema_id));
  if (guarded instanceof Response) return guarded;

  let example = body["example"];
  if (example === undefined) {
    return c.json({ error: "Validation failed", fields: { example: "example is required" } }, 400);
  }
  if (typeof example === "string") {
    try {
      example = JSON.parse(example) as unknown;
    } catch {
      return c.json(
        { error: "Validation failed", fields: { example: "example must be valid JSON" } },
        400,
      );
    }
  }

  const schema = inferSchemaFromExample(example);
  const validation = validatePayloadSchema(schema);
  if (!validation.ok) {
    // inferSchemaFromExample emits valid schemas by construction — this is a
    // defensive surface for degenerate inputs, never the normal path.
    return c.json(
      {
        error: "Validation failed",
        fields: { example: validation.errors[0]?.message ?? "inferred schema is invalid" },
        schema_errors: validation.errors,
      },
      400,
    );
  }

  // R2 P5 F10 (defect 1): `undefined`, NOT `null` — this endpoint's wire has no
  // carrier_parse_json key at all, so it is the "key absent ⇒ carry forward"
  // case. Generating a schema from a pasted example must not destroy the
  // offer's response-parsing config any more than the manual save may.
  const created = await createSchemaVersion(
    c.env.DB,
    row,
    schema as unknown as Record<string, unknown>,
    undefined,
    "auto_from_example",
    guarded,
  );
  if (created === null) return guarded ? staleRecord(c) : c.json({ error: "Insert failed" }, 500);
  return c.json({ ...schemaRowToApi(created), etag: await payloadVersionTag(created.id) }, 201);
}

// ---------------------------------------------------------------------------
// GET /verticals + /activities — 03 §8.2 Shared ("DISTINCT filter options,
// fixed-literal reads, like Listicles distinctOfferValues")
// ---------------------------------------------------------------------------

// DISTINCT non-empty values unioned from the three vertical/activity-carrying
// entities. Both statements are FIXED LITERALS — no user input, no column
// interpolation. Quotes store verticals as a JSON ARRAY (§7.3
// `verticals_json`), so that leg reads through json_each over the
// json_valid-filtered rows; sections/offers carry scalar columns.
const SHARED_VERTICALS_SQL = `SELECT DISTINCT v FROM (
  SELECT vertical AS v FROM leadgen_offers
  UNION SELECT vertical AS v FROM leadgen_sections
  UNION SELECT je.value AS v
    FROM (SELECT verticals_json FROM leadgen_quotes
          WHERE verticals_json IS NOT NULL AND json_valid(verticals_json)) q,
         json_each(q.verticals_json) AS je
) WHERE v IS NOT NULL AND v <> '' ORDER BY v ASC LIMIT 200`;

const SHARED_ACTIVITIES_SQL = `SELECT DISTINCT v FROM (
  SELECT activity AS v FROM leadgen_offers
  UNION SELECT activity AS v FROM leadgen_sections
  UNION SELECT activity AS v FROM leadgen_quotes
) WHERE v IS NOT NULL AND v <> '' ORDER BY v ASC LIMIT 200`;

// R8-179: a funnel's activity is picked from those that offers and sections use, not from what other quotes were called.
const ACTIVITIES_IN_USE_SQL = `SELECT DISTINCT v FROM (
  SELECT activity AS v FROM leadgen_offers
  UNION SELECT activity AS v FROM leadgen_sections
) WHERE v IS NOT NULL AND v <> '' ORDER BY v ASC LIMIT 200`;

// §8.2 (E1, fix-contract v2.4 08): the OPTIONAL `?activity=` filter — each
// UNION leg filters by ITS OWN activity column (quotes: scalar activity column
// + json_each over the verticals array). Same fixed-literal discipline as the
// global statement; the activity value rides .bind() three times.
const SHARED_VERTICALS_BY_ACTIVITY_SQL = `SELECT DISTINCT v FROM (
  SELECT vertical AS v FROM leadgen_offers WHERE activity = ?
  UNION SELECT vertical AS v FROM leadgen_sections WHERE activity = ?
  UNION SELECT je.value AS v
    FROM (SELECT verticals_json FROM leadgen_quotes
          WHERE activity = ? AND verticals_json IS NOT NULL AND json_valid(verticals_json)) q,
         json_each(q.verticals_json) AS je
) WHERE v IS NOT NULL AND v <> '' ORDER BY v ASC LIMIT 200`;

// Non-string union members (a number in a quote's verticals array) are
// dropped here, mirroring the defensive filter the toolbar helper used.
async function distinctSharedValues(
  db: D1Database,
  sql: string,
  binds: readonly string[] = [],
): Promise<string[]> {
  const result = await db.prepare(sql).bind(...binds).all<{ v: unknown }>();
  return (result.results ?? [])
    .map((r) => r.v)
    .filter((v): v is string => typeof v === "string" && v.length > 0);
}

export async function listVerticalsHandler(c: AdminContext): Promise<Response> {
  // §8.2: additive `?activity=` — absent/empty keeps the global DISTINCT union
  // (byte-compatible with the pre-D2 response).
  const activity = c.req.query("activity")?.trim() ?? "";
  if (activity !== "") {
    return c.json({
      items: await distinctSharedValues(c.env.DB, SHARED_VERTICALS_BY_ACTIVITY_SQL, [
        activity,
        activity,
        activity,
      ]),
    });
  }
  return c.json({ items: await distinctSharedValues(c.env.DB, SHARED_VERTICALS_SQL) });
}

export async function listActivitiesHandler(c: AdminContext): Promise<Response> {
  return c.json({ items: await distinctSharedValues(c.env.DB, c.req.query("in_use") === "1" ? ACTIVITIES_IN_USE_SQL : SHARED_ACTIVITIES_SQL) });
}
