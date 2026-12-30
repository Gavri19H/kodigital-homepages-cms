// LeadGen Quotes admin API — the full contract 03 §8.2 Quotes block (Phase-7
// Stage B). Registered from router.ts, so the Cloudflare Access gate +
// ADMIN_HOST 404 wall + no-store headers apply unchanged (03 §8.1).
//
// Conventions (03 §8.4/§8.5, mirroring admin/listicles + leadgen offers +
// sections): success → `{ ...entity }` / `{ items, paging }`; failure →
// `{ error, fields? }` with 4xx. Handlers map Row→API on read (INTEGER bools →
// boolean, *_json parsed) and validate API→Row on write via the PURE Stage-A
// domain module (leadgen/funnel.ts — validateFunnelBuilder / validateFunnelRule
// / validateActivation + the branded funnel_id≠funnel_variant_id constructors).
// All SQL is .bind() parameterized over fixed-literal table names; JSON columns
// parse defensively (D1 rule).
//
// The SAVE path (PUT /variants/:id) is the §15.3/§15.5 replace-set: validate →
// resolve section refs → validate contiguous positions (auction runs after the
// MAX position, no "final" flag) → validate each funnel rule (redirect safety +
// the admin raw-URL allowlist) → replace-set leadgen_funnel_variant_sections +
// leadgen_funnel_rules in ONE atomic batch. The ordered sections + rules can
// never drift from the variant (idempotent replace-on-save).
//
// A/B lifecycle (§16.2 allocation / assignment / % traffic UI) is the P8 seam:
// this phase creates the leadgen_funnel_ab_tests row and flips its draft →
// running → stopped status (guarded by uq_leadgen_abtest_running), but NEVER
// computes traffic_allocation_bp buckets or session assignment — that ships in
// P8. Variant `/fork` is a real editable-clone (new lgn_), also a P8-adjacent
// affordance. Each seam is commented at its handler.
import { servedVersion } from "../../leadgen/served-version";
import { isPublicId, mintPublicId, type PublicIdKind } from "../../leadgen/ids";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { dynCloneSteps, dynQuoteAreas, dynRuleFieldProviders, dynServerRuleEvaluators } from "../../public/leadgen/dynamic/registry";
import { funnelLooksOf, hasPhoneInsetLooks, hasStoredLooks, mergeThemeLooks } from "../../public/leadgen/look/css";
import { MAP_ROWS } from "../../public/leadgen/look/map/index";
import { markupRecord } from "../../public/leadgen/look/reader";
import { frameConfigWithLooks, frameForValidation, funnelLooksWithOldFields, sectionsWithOldLooks } from "../../public/leadgen/look/precedence";
import { decideEngine, readEngineMarker } from "../../public/leadgen/look/engine";
import { engineSwitchRefusal, rowAfterSave } from "../../public/leadgen/look/engine-guard";
import { answerMediaPreviewCss } from "../../public/leadgen/dynamic/l2/media";
import { applyQuotePartLooks } from "../../public/leadgen/dynamic/r6-m02/looks";
import { withPlainMediaUrls } from "../../public/templates/responsive-img";
import { takeCleared } from "../../public/leadgen/look/write-through";
import { frameLooksThrough } from "./frame-handlers";
import { CLONE_PUBLIC_ID_SQL, loadPreviewHeader, nextCloneId, prepareSectionDuplicate, renderPreviewHeader, retryCloneIdConflict, versionAsks, withOwnQuestions } from "./sections-handlers";
import { CLICKOUT_META_DATASET_RE } from "../../leadgen/clickout-meta";
// Round-4 P3a (D-3 pages model): the SAME loader the public runtime resolves
// through (parity by construction — the admin structure panel and the live
// serve/attempt path can never disagree on a variant's page/slot shape), plus
// the entry-known field-scope validator for slot rules.
import {
  fixedSlotSection,
  loadVariantPages,
  validateSlotRuleFieldScope,
  type ResolvedFunnelPage,
  type ResolvedPageSlot,
  // §4.3-11 parity addendum: the SAME shared-page loader + page→sections
  // flattener composeResolvedBundle (the live serve path, resolver.ts,
  // unexported) uses — imported read-only so the composed variant preview
  // (composedVariantPreviewResponse below) can never diverge from serve on
  // section composition. No query is duplicated here.
  dedupeSharedFirstPage,
  loadSharedPages,
  sectionsFromPages,
  // R2 P3 (element J) D2 — the SAME pure, synchronous frame-merge
  // composeResolvedBundle (resolver.ts) uses to find a footer's picked
  // legal-links leg before resolveSiteBranding.
  resolveEffectiveFrameOnly,
  // Structure-endpoint latency (see the BATCHED page loading block in
  // resolver.ts): the same page/slot/candidate rows for MANY variants at once,
  // with the waves exposed so this file can overlap them.
  composeVariantPages,
  loadRealPageRowsBatched,
  loadRealCandidateRowsBatched,
  loadRealSlotRows,
} from "../../public/leadgen/resolver";
import type { Env } from "../../env";
import { leadgenPublicChange } from "../../edge/leadgen-change";
import { cacheExecutionCtx } from "../../public/html-pipeline";
import {
  auctionEntryPosition,
  resolveFunnelIdentity,
  toFunnelId,
  toFunnelVariantId,
  toQuoteId,
  validateActivation,
  validateFunnelBuilder,
  validateFunnelRule,
  type ActivationRowInput,
  type FunnelBuilderSection,
  type FunnelRuleInput,
} from "../../leadgen/funnel";
import { sha256Hex } from "../../public/leadgen/auction/parse";
// Rework §4.3-3: the ONE shared checkpoint-plane derivation (imported read-only;
// the runtime resolver imports the SAME module — the admin advisory cache can
// never diverge from the runtime's own partition). We build the field universes
// from the SAME component expander the runtime uses; the derivation itself is
// never re-implemented here.
import {
  deriveRuleCheckpoint,
  isEntryPlane,
  isValidTrafficSharePct,
  routingSharePct,
  TRAFFIC_SHARE_ROUTING_FIELD,
  type RuleCheckpointFunnel,
} from "../../leadgen/rule-checkpoint";
import { orGroupConditionError } from "../../leadgen/auction-rules";
import { offerHasOwnClickUrl } from "../../leadgen/macros";
import { isSendOnlyOffer } from "../../leadgen/send-only";
import { REDIRECT_SHOW_SECONDS_MAX, REDIRECT_SHOW_SECONDS_MIN } from "../../public/leadgen/redirect/types";
import {
  rebuildDerivedIndexes,
  requiredFieldGaps,
  sectionValidationStatus,
  type LeadgenAnswerMapEdge,
  type OfferSchemaInfo,
} from "../../leadgen/sections";
import { evaluateDynamicOffersEligibility, orderProblem } from "../../leadgen/validation";
// F18 Vehicle database: preview data + the "Publish…" link/order checks.
import { loadVehicleRenderData, type VehicleRenderData } from "../../leadgen/vehicles/store";
import { readAnswerSendAs } from "../../leadgen/payload";
import { collectVehicleQuestions, componentsOfContentJson, type VehicleQuestion } from "../../leadgen/vehicle-answers";
import { vehicleSnapshotFieldOf } from "../../leadgen/vehicles/props";
import type { LeadgenPayloadNodeType, LeadgenTransformStep } from "../../leadgen/payload";
import { getFunnelDesign, FUNNEL_DESIGNS } from "../../public/leadgen/designs/registry";
import type { FunnelDesign } from "../../public/leadgen/designs/registry";
import { funnelChromeCss, FUNNEL_DESIGN_SCOPE_ATTR, stuckLayoutResetCss } from "../../public/leadgen/designs/default-funnel/styles";
import {
  renderProgressBar,
  renderSectionComponents,
  renderStepIndicator,
} from "../../public/leadgen/components/presets";
import type { ComponentType } from "../../public/leadgen/components/presets";
import {
  collectKnownAnswerFields,
  conditionalFieldRefs,
  flattenComponents,
  type LeadgenComponentNode,
} from "../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../public/leadgen/components/registry";
import { buildPublicConfig, hasPublicDynamicValue, parseDynamicJson, type LeadgenPublicConfig } from "../../public/leadgen/config-dto";
import { projectPagePicks } from "../../public/leadgen/dynamic/l9/page-picks";
// Round-4 P4b: the SAME component parser/expander resolver.ts's private
// fieldToPageIndex uses (config-dto.ts, both EXPORTED) — reused here to mirror
// that exact field->page derivation locally (see computeFieldToPageIndex
// below). resolver.ts's own fieldToPageIndex helper is NOT exported and
// resolver.ts is not in this slice's file ownership, so this module keeps its
// own drift-pinned copy of the algorithm rather than widening that file.
import { parseSectionComponents, expandPublicComponents } from "../../public/leadgen/config-dto";
import { headerScreenFor, type HeaderScreen, type ProgressSettings } from "../../public/leadgen/dynamic/l6/progress-types";
import type { L12PublicSettings } from "../../public/leadgen/dynamic/l12/area";
import { screenBackgroundCss } from "./studio/screen-background";
// v2.5 A7 (13 §13.1/§13.3 + 14 §14.1): the composed-variant preview renders
// through the SAME serve-owned pieces as the live /lg frame path
// (resolveFrameComposition + renderVariantSectionsHtml + renderQuoteFrame —
// parity by construction, never a fork), and the activation preflight adopts
// the 03 §3.6 problems[] projection over the frozen frame/theme validators.
import { dynamicPageCss, onDemandFonts, renderVariantSectionsHtml, resolveFrameComposition } from "../../public/leadgen/serve";
import { renderLegacyShell, renderQuoteFrame, LG_BANNERS_MOUNT_HTML } from "../../public/leadgen/designs/frame";
import {
  validateFrameConfig, effectiveFrame, parseSavedFrameTemplateDefaults, footerLegalPagePicks,
  registeredFrameProgressStyle,
  type EffectiveFrameConfig, type StoredFrameConfig,
} from "../../public/leadgen/designs/frames";
import { dynFrameCss } from "../../public/leadgen/designs/dyn-frame";
import { carriedThemeProblems, readThemeForDisplay, sentThemeProblems } from "../../public/leadgen/designs/theme-display";
import {
  contrastRatioAA,
  editorThemeJson,
  followTheme,
  type EffectiveTokens,
  resolveTokens,
  validateTheme,
  winnerCardAccentVerdict,
  winningThemeId,
  withFunnelOwnValues,
  withoutFunnelOwnValues,
  WCAG_AA_MIN_CONTRAST,
  WINNER_CARD_MIN_CONTRAST,
} from "../../public/leadgen/designs/theme";
import type {
  EffectiveFunnelDesign,
  FunnelTokenRole,
  Problem,
  ThemeJson,
  ThemeRecord,
  VariantThemeOverrides,
} from "../../public/leadgen/designs/theme";
// v3.1 §10.1: a variant's frame_overrides_json.theme_id assignment (A/B
// theme override) needs "theme_id must exist in the store"; §12 (fix round):
// the composed quote/variant preview resolves the SAME theme_id the live path
// does — both read through theme-store.ts (the public KV module; avoids a
// public→admin import edge from serve.ts).
import { getThemeRecord, themeRecordExists } from "../../public/leadgen/designs/theme-store";
import { savedThemeOf } from "./dynamic/check/saved-theme";
import { withPreviewProgress } from "./dynamic/l6/preview-progress";
import { guardRecord, recordTag, staleRecord, wantsLookVersion } from "./record-etag";
import { resolveSiteBranding, type SiteBranding } from "../../leadgen/branding";
import { SITE_LINK_IS_HISTORY } from "../../leadgen/site-link";
import {
  invalidateOnQuoteActivation,
  evictVariantPublishKv,
} from "../../public/leadgen/invalidate";
import type {
  ResolvedActivatedFunnel,
  ResolvedFunnelSection,
} from "../../public/leadgen/resolver";
import { getActiveFunnelsForQuote, getBundleQuote, resolveQuoteDyn, selectQuoteEntryFunnel, singleControlAssignmentDims } from "../../public/leadgen/resolver";
import { tabletColumnsCss } from "../../public/leadgen/dynamic/r6-p07";
import { funnelOwnDyn, touchSafeAnswerHover } from "../../public/leadgen/designs/theme-dyn";
// §16.2 Stage-A engine (consumed, never modified): the Σ==10000 allocation gate
// + the deterministic assignment (reused by the admin assignment preview so it
// can never drift from the runtime resolver's bucketing).
import { validateAbAllocations, assignVariant } from "../../public/leadgen/ab-hash";
import { escapeHtml } from "../templates/layout";
import { buildWhereClause, type FilterCondition } from "../query-filters";
import {
  buildPaging,
  escapeLike,
  idSelector,
  parseDateRange,
  parseJsonColumn,
  parsePaging,
  readJsonBody,
  type AdminContext,
} from "./offers-handlers";
import type {
  LeadgenFunnelAbTestRow,
  LeadgenFunnelRow,
  LeadgenFunnelRuleRow,
  LeadgenFunnelRuleType,
  LeadgenFunnelVariantRow,
  LeadgenFrameTemplateRow,
  LeadgenQuoteRoutingRuleRow,
  LeadgenQuoteRow,
  LeadgenRuleConditions,
  LeadgenQuoteStatus,
  LeadgenSectionRow,
  LeadgenSiteQuoteRow,
} from "./db-types";
import { withRequestReadCache } from "./request-read-cache";

// ---------------------------------------------------------------------------
// small local helpers
// ---------------------------------------------------------------------------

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

// Sentinel for a syntactically-invalid integer input (distinct from a legit
// null = "absent"). Declared before its first use (TDZ-safe).
const INVALID = Symbol("invalid-int");

// numeric FK from either a number or a numeric string; null when absent/blank;
// INVALID when present but not an integer.
function asIntOrNull(value: unknown): number | null | typeof INVALID {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isInteger(value) ? value : INVALID;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return parseInt(value.trim(), 10);
  return INVALID;
}

// Parse a JSON string / array into a string[] (drops non-strings). Used for
// quote verticals_json (§15.1 verticals_json).
function parseStringArray(raw: unknown): string[] {
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(arr) ? arr.filter((v): v is string => typeof v === "string") : [];
}

const QUOTE_STATUSES = ["draft", "active", "archived"] as const satisfies readonly LeadgenQuoteStatus[];

// ---------------------------------------------------------------------------
// Round-4 P4b (D-2 rule-model v2) — additive local types
// ---------------------------------------------------------------------------
// db-types.ts's LeadgenFunnelRuleType/LeadgenFunnelRuleRow/LeadgenFunnelRuleApi
// and leadgen/funnel.ts's validateFunnelRule/FunnelRuleInput do NOT know the
// migration-0043 v2 columns (target_funnel_variant_id, value_multiplier,
// checkpoint_page, match_mode, rule_name, status) -- neither file is in the
// P4b slice's file ownership (its dispatch lists only ui-rules-builder.ts /
// ui-quotes.ts / quotes-handlers.ts / router.ts). resolver.ts's own P4a
// comment anticipated this ("db-types.ts's LeadgenFunnelRuleRow, which P4b
// extends for the admin API") but the widening was never added to either
// shared file. Rather than touch two files outside this slice, the v2
// surface is expressed with local, additive types here (SEAM -- reported to
// the conductor rather than silently widening db-types.ts/leadgen/funnel.ts).
//
// §10/S5.1: this used to be `LeadgenFunnelRuleType | "route_funnel_variant"`.
// That extra union member is REMOVED — proven dead: leadgen_funnel_rules'
// CHECK (migration 0048/M3) forbids the value going forward, and M3's own
// table recreation excluded every such row up front (they were migrated to
// leadgen_quote_routing_rules), so a read of this column can never actually
// produce it. Narrowed the union rather than deleting the type name (still
// used at LeadgenFunnelRuleRowV2.rule_type / PreparedRule.ruleType / the
// ruleType-as-cast below). NOTE (out of this slice's file ownership, flagged
// not fixed): db-types.ts's OWN LeadgenFunnelRuleType still includes
// "skip_section"/"show_section", which the SAME M3 CHECK also forbids now —
// a pre-existing, separate staleness in a file this slice does not own.
type FunnelRuleTypeV2 = LeadgenFunnelRuleType;

interface LeadgenFunnelRuleRowV2 extends Omit<LeadgenFunnelRuleRow, "rule_type"> {
  rule_type: FunnelRuleTypeV2;
  target_funnel_variant_id: number | null;
  value_multiplier: number | null;
  checkpoint_page: number | null;
  match_mode: string | null;
  rule_name: string | null;
  status: string;
  // 0044 (P4a fix round) — the §15.5 redirect_direct_offer session-sticky
  // percentage gate (funnel.ts resolveRedirectPct/shouldRedirectForSession).
  redirect_pct: number | null;
}

// Rework M3/D5 (§5-M3): leadgen_funnel_rules is RECREATED with its CHECK
// tightened to EXACTLY the four auction-domain rule types (0048). Routing
// (route_funnel_variant) moved to the quote-scoped leadgen_quote_routing_rules
// table; skip_section/show_section are no longer persisted here (0048 aborts if
// any exist). So the variant-rule replace-set accepts ONLY these four — anything
// else is rejected at save with a clear rule_type error BEFORE the INSERT would
// hit the DB CHECK. Their UI relocates to the Auction tab in a later phase.
const FUNNEL_RULE_TYPES = [
  "redirect_direct_offer",
  "eligibility",
  "disqualification",
  "auction_entry",
] as const satisfies readonly FunnelRuleTypeV2[];

// The §21.4 condition-op vocabulary — reused by validateRoutingConditionsShape
// below, which now validates the QUOTE routing rules' conditions_json (M3).
const CONDITION_OPS_V2: ReadonlySet<string> = new Set([
  "eq",
  "neq",
  "gt",
  "lt",
  "gte",
  "lte",
  "range",
  "in",
  "not_in",
]);

// Share of traffic (OWNER 2026-10-18): one condition entry
// {"field":"traffic_share","op":"eq","value":<pct>} — a percentage above 0 and
// at most 100 with up to 2 decimals, at most ONE per rule.
const TRAFFIC_SHARE_VALUE_MESSAGE =
  "Share of traffic must be a percentage above 0 and at most 100, with up to 2 decimals.";
const TRAFFIC_SHARE_TWICE_MESSAGE = "A rule can have only one Share of traffic condition.";

// Mirrors leadgen/funnel.ts's private validateRuleConditions (same §21.4
// shape check); duplicated locally because that function is not exported and
// its file is outside this slice. Returns a plain-language error, or null
// when the shape is acceptable.
function validateRoutingConditionsShape(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return "conditions_json must be an object { groups: [...] }";
  const groups = (value as { groups?: unknown }).groups;
  if (!Array.isArray(groups)) return "conditions_json.groups must be an array";
  let shareSeen = false;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (typeof g !== "object" || g === null || Array.isArray(g)) return `conditions_json.groups[${i}] must be an object`;
    const group = g as Record<string, unknown>;
    if (typeof group["field"] !== "string" || group["field"].trim() === "") {
      return `conditions_json.groups[${i}].field is required`;
    }
    const op = group["op"];
    if (typeof op !== "string" || !CONDITION_OPS_V2.has(op)) {
      return `conditions_json.groups[${i}].op must be one of ${[...CONDITION_OPS_V2].join("|")}`;
    }
    if (op === "range" && (typeof group["from"] !== "number" || typeof group["to"] !== "number")) {
      return `conditions_json.groups[${i}] range op requires numeric from + to`;
    }
    if ((op === "in" || op === "not_in") && !Array.isArray(group["values"])) {
      return `conditions_json.groups[${i}] ${op} op requires a values array`;
    }
    const orGroupError = orGroupConditionError(group, `conditions_json.groups[${i}]`);
    if (orGroupError !== null) return orGroupError;
    if (group["field"] === TRAFFIC_SHARE_ROUTING_FIELD) {
      if (shareSeen) return TRAFFIC_SHARE_TWICE_MESSAGE;
      shareSeen = true;
      if (op !== "eq" || !isValidTrafficSharePct(group["value"])) return TRAFFIC_SHARE_VALUE_MESSAGE;
    }
  }
  return null;
}

// The share of traffic (basis points) the quote's OTHER active routing rules
// already take — every active share rule owns a slice of one bucket space
// (resolver.ts routingShareOwner), so together they can cover at most 100%.
async function activeShareBpOfOtherRules(db: D1Database, quoteId: number, excludeRuleId: number | null): Promise<number> {
  const res = await db
    .prepare("SELECT id, conditions_json FROM leadgen_quote_routing_rules WHERE quote_id = ? AND status = 'active'")
    .bind(quoteId)
    .all<{ id: number; conditions_json: string }>();
  let bp = 0;
  for (const r of res.results ?? []) {
    if (r.id === excludeRuleId) continue;
    const pct = routingSharePct(safeParseJson(r.conditions_json));
    if (pct !== null) bp += Math.round(pct * 100);
  }
  return bp;
}

function describeShareTotal(totalBp: number): string {
  return `Shares of traffic add up to ${totalBp / 100}% — at most 100%`;
}

// §10/S5.1: three route_funnel_variant-era local mirrors were removed here
// (computeFieldToPageIndex, routingRuleIsEntryOnly, resolveRoutingTargetVariantId)
// — confirmed ZERO callers anywhere in this file. They existed to serve the
// P4a per-variant routing-rule admin CRUD (rule_type='route_funnel_variant'
// rows in leadgen_funnel_rules), which migration M3 moved entirely to the
// quote-scoped leadgen_quote_routing_rules table + its own dedicated admin
// handlers; these three were stranded scaffolding, never wired to it.

type FieldErrors = Record<string, string>;

// §15.5 admin raw-redirect allowlist: hosts an allowlisted raw `redirect_url`
// may target. Operator-configured via the optional LEADGEN_REDIRECT_URL_ALLOWLIST
// env var (comma-separated hosts); absent ⇒ [] ⇒ NO raw redirect is honored (the
// normal redirect_direct_offer→target_offer_id path is unaffected). Read through
// a local widening cast so the shared Env interface stays untouched.
function redirectAllowlist(env: AdminContext["env"]): string[] {
  const raw = (env as unknown as { LEADGEN_REDIRECT_URL_ALLOWLIST?: string })
    .LEADGEN_REDIRECT_URL_ALLOWLIST;
  if (typeof raw !== "string" || raw.trim() === "") return [];
  return raw
    .split(",")
    .map((h) => h.trim())
    .filter((h) => h !== "");
}

// ---------------------------------------------------------------------------
// Per-request edge purge context and background §28 KV eviction
// ---------------------------------------------------------------------------

function executionContext(c: AdminContext): ExecutionContext | undefined {
  return cacheExecutionCtx(c) as ExecutionContext | undefined;
}

// §28 variant-publish invalidation — the content_version bump is the correctness
// mechanism (a new key); this courtesy pass evicts the orphaned entries across
// EVERY site the funnel's quote is activated on, narrowed to that funnel. Resolves
// the funnel + its activated sites in the BACKGROUND (waitUntil) so the admin write
// returns immediately; fail-open. Used by both the variant SAVE and the fork.
function scheduleVariantPublishInvalidate(c: AdminContext, variant: LeadgenFunnelVariantRow): void {
  const eviction = (async () => {
    const funnel = await c.env.DB.prepare(
      "SELECT public_id, quote_id FROM leadgen_funnels WHERE id = ? LIMIT 1",
    )
      .bind(variant.funnel_id)
      .first<{ public_id: string; quote_id: number }>();
    if (funnel === null) return;
    const sites = await readSiteQuotesForQuote(c.env.DB, funnel.quote_id);
    await Promise.all(sites.map((r) => evictVariantPublishKv(c.env, r.site_id, funnel.public_id)));
  })().catch(() => {});
  executionContext(c)?.waitUntil(eviction);
}

// ---------------------------------------------------------------------------
// Row → API mapping (03 §8.5)
// ---------------------------------------------------------------------------

function quoteRowToApi(row: LeadgenQuoteRow): Record<string, unknown> {
  return { ...row, verticals_json: parseStringArray(row.verticals_json) };
}

// ---------------------------------------------------------------------------
// Quote status as the admin shows it (quote-status-labels, 2 Dec 2026).
// Only "archived" is a stored choice. "active" / "draft" are WORKED OUT from
// whether the quote is turned on (leadgen_site_quotes.enabled = 1) for at
// least one site, so the label can never drift from what visitors are served
// (before this, every live quote kept the "draft" it was created with).
// Serving never reads leadgen_quotes.status — this is an admin-only view.
// ---------------------------------------------------------------------------

function effectiveQuoteStatusSql(alias: string): string {
  return `(CASE WHEN ${alias}.status = 'archived' THEN 'archived'
    WHEN EXISTS (SELECT 1 FROM leadgen_site_quotes esq WHERE esq.quote_id = ${alias}.id AND esq.enabled = 1) THEN 'active'
    ELSE 'draft' END)`;
}

// What gets STORED: only archived vs not. A non-archived quote is stored as
// "draft"; whether it shows "active" comes from its sites.
function storedQuoteStatus(status: LeadgenQuoteStatus): LeadgenQuoteStatus {
  return status === "archived" ? "archived" : "draft";
}

// The sites a quote is turned on for, by domain (falling back to the site's
// admin name). A funnel-specific lookup checks its current status in the
// same read as the enabled site links.
async function liveSiteLabels(db: D1Database, quoteId: number, activeFunnelId?: number): Promise<string[]> {
  const funnelFilter = activeFunnelId === undefined ? "" :
    " AND EXISTS (SELECT 1 FROM leadgen_funnels f WHERE f.id = ? AND f.quote_id = sq.quote_id AND f.status = 'active')";
  const rows = await db
    .prepare(
      `SELECT COALESCE(NULLIF(s.domain, ''), s.name, sq.site_id) AS label
         FROM leadgen_site_quotes sq LEFT JOIN sites s ON s.id = sq.site_id
        WHERE sq.quote_id = ? AND sq.enabled = 1${funnelFilter}
        ORDER BY label`,
    )
    .bind(quoteId, ...(activeFunnelId === undefined ? [] : [activeFunnelId]))
    .all<{ label: string }>();
  return (rows.results ?? []).map((r) => String(r.label));
}

async function effectiveQuoteStatus(db: D1Database, quote: LeadgenQuoteRow): Promise<LeadgenQuoteStatus> {
  if (quote.status === "archived") return "archived";
  const live = await db
    .prepare("SELECT 1 AS x FROM leadgen_site_quotes WHERE quote_id = ? AND enabled = 1 LIMIT 1")
    .bind(quote.id)
    .first<{ x: number }>();
  return live ? "active" : "draft";
}

// leadgen_funnels row: scalar columns are API-stable (no INTEGER bools); the
// 0041 v2.5 columns (frame_config_json / theme_json) parse defensively like
// every *_json column, and the stable funnel_id (lgf_) is stamped via the
// branded constructor (G4). `?? null` keeps pre-0041 test harnesses (rows
// without the columns) mapping to the same explicit nulls. S2-R7: theme_json is the editor's view (editorThemeJson —
// no looks / engine marker; a looks-only value reads as null).
function funnelRowToApi(row: LeadgenFunnelRow): Record<string, unknown> {
  return {
    ...row,
    funnel_id: toFunnelId(row.public_id) as string,
    frame_config_json: parseJsonColumn(row.frame_config_json ?? null),
    theme_json: editorThemeJson(parseJsonColumn(row.theme_json ?? null)),
  };
}

function abTestRowToApi(row: LeadgenFunnelAbTestRow): Record<string, unknown> {
  return { ...row };
}

function variantRowToApi(row: LeadgenFunnelVariantRow): Record<string, unknown> {
  return {
    ...row,
    // G4: the variant's public_id IS the funnel_variant_id (lgn_) — branded so
    // it can never be aliased into a funnel_id slot.
    // Rework M1 (§4.3-10): no is_control axis — with no running test a funnel
    // has exactly one active variant; the deterministic order is variant_label
    // ASC. frame_template_id (M5 A/B override, NULL = inherit) rides `...row`.
    funnel_variant_id: toFunnelVariantId(row.public_id) as string,
    lander_enabled: row.lander_enabled !== 0,
    lander_body_json: parseJsonColumn(row.lander_body_json),
    lander_cta_json: parseJsonColumn(row.lander_cta_json),
    // 0041 (v2.5 §4.5): the sparse frame/theme override patch, parsed like
    // every *_json column; `?? null` covers pre-0041 harness rows.
    frame_overrides_json: parseJsonColumn(row.frame_overrides_json ?? null),
  };
}

function ruleRowToApi(row: LeadgenFunnelRuleRowV2): Record<string, unknown> {
  return {
    ...row,
    conditions_json: parseJsonColumn(row.conditions_json),
    redirect_url_allowlisted: row.redirect_url_allowlisted !== 0,
    enabled: row.enabled !== 0,
    // v2 columns (target_funnel_variant_id, value_multiplier, checkpoint_page,
    // match_mode, rule_name, status) ride the `...row` spread verbatim --
    // NULLable/plain-string, no transform needed. The admin client resolves
    // target_funnel_variant_id -> a display name against the SAME quote's
    // funnel-variants list it already loads (no server-side name join here,
    // matching how target_offer_id/target_section_id already work).
  };
}

function siteQuoteRowToApi(row: LeadgenSiteQuoteRow): Record<string, unknown> {
  return {
    ...row,
    enabled: row.enabled !== 0,
    settings_overrides_json: parseJsonColumn(row.settings_overrides_json),
  };
}

// ---------------------------------------------------------------------------
// dual-id resolution (03 §8.1) — either the numeric id or the public id
// ---------------------------------------------------------------------------

async function resolveRow<Row>(
  db: D1Database,
  table:
    | "leadgen_quotes"
    | "leadgen_funnels"
    | "leadgen_funnel_variants"
    | "leadgen_funnel_ab_tests",
  kind: PublicIdKind,
  idParam: string,
): Promise<Row | null> {
  const selector = idSelector(kind, idParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? `SELECT * FROM ${table} WHERE id = ? LIMIT 1`
      : `SELECT * FROM ${table} WHERE public_id = ? LIMIT 1`;
  const row = await db.prepare(sql).bind(selector.value).first<Row>();
  return row ?? null;
}

const resolveQuoteRow = (db: D1Database, id: string): Promise<LeadgenQuoteRow | null> =>
  resolveRow<LeadgenQuoteRow>(db, "leadgen_quotes", "quote", id);
// EXPORTED (v2.5 04 §4.8): frame-handlers.ts resolves its /funnels/:id/frame|theme
// targets through the same dual-id helper — one resolution implementation.
export const resolveFunnelRow = (db: D1Database, id: string): Promise<LeadgenFunnelRow | null> =>
  resolveRow<LeadgenFunnelRow>(db, "leadgen_funnels", "funnel", id);
const resolveVariantRow = (db: D1Database, id: string): Promise<LeadgenFunnelVariantRow | null> =>
  resolveRow<LeadgenFunnelVariantRow>(db, "leadgen_funnel_variants", "funnel_variant", id);
const resolveAbTestRow = (db: D1Database, id: string): Promise<LeadgenFunnelAbTestRow | null> =>
  resolveRow<LeadgenFunnelAbTestRow>(db, "leadgen_funnel_ab_tests", "funnel_ab_test", id);

// The quote that owns a variant (variant → funnel → quote). Needed for the
// §15.3 activity/vertical section-membership checks on PUT.
async function quoteOfVariant(
  db: D1Database,
  variant: LeadgenFunnelVariantRow,
): Promise<{ funnel: LeadgenFunnelRow; quote: LeadgenQuoteRow } | null> {
  const funnel = await db
    .prepare("SELECT * FROM leadgen_funnels WHERE id = ? LIMIT 1")
    .bind(variant.funnel_id)
    .first<LeadgenFunnelRow>();
  if (!funnel) return null;
  const quote = await db
    .prepare("SELECT * FROM leadgen_quotes WHERE id = ? LIMIT 1")
    .bind(funnel.quote_id)
    .first<LeadgenQuoteRow>();
  if (!quote) return null;
  return { funnel, quote };
}

// ---------------------------------------------------------------------------
// variant detail (variant + ordered sections + rules) — the §15.3 tree leaf
// ---------------------------------------------------------------------------

interface OrderedVariantSection {
  position: number;
  section_id: number;
  section_public_id: string;
  section_name: string;
  activity: string;
  vertical: string;
  status: string;
  // v2.5 DEV-59 ADDITIVE: the per-section Offer-mapping verdict the Quote
  // Builder's structure-panel dot renders (real data, no placeholder).
  mapping_status: "complete" | "incomplete" | "none";
}

type VariantSectionRow = Omit<OrderedVariantSection, "mapping_status"> & {
  mapped_offer_count: number;
  invalid_offer_count: number;
  incomplete_offer_count: number;
  error_edge_count: number;
};

// DEV-59: decode the aggregate counts into the structure-panel tri-state.
// Parity contract: this is the SQL form of the sections LIST badge —
// listSectionsHandler's overallCompleteness (worst state across the Section's
// linked Offer rows; its 4th state `invalid` folds into the dot's amber) —
// strengthened by the fourth aggregate: any non-complete answer-map edge also
// turns the dot amber (mappingSummaryOf's per-edge leg). It is deliberately
// NOT the §12.11 publish verdict (sectionValidationStatus): a `selected` row
// with required_fields_total=0 IS publishable per that gate, but the dot
// keeps the Sections-list amber for it — an Offer linked with mapping not
// started is a workflow nudge, and one section must show ONE color across
// both admin surfaces (corner pinned by the DEV-59 dot tests). No linked
// Offers at all → `none`.
// Pure decode, factored out of variantSectionMappingStatus (P3b follow-up)
// so the board's per-candidate mapping-status projection (sectionMappingStatusMap
// below) can share the SAME tri-state logic instead of a second copy —
// output-identical, no behavior change for any existing caller.
function mappingStatusFromCounts(counts: {
  mapped_offer_count: number;
  invalid_offer_count: number;
  incomplete_offer_count: number;
  error_edge_count: number;
}): OrderedVariantSection["mapping_status"] {
  if (Number(counts.mapped_offer_count ?? 0) === 0) return "none";
  if (
    Number(counts.invalid_offer_count ?? 0) > 0 ||
    Number(counts.incomplete_offer_count ?? 0) > 0 ||
    Number(counts.error_edge_count ?? 0) > 0
  ) {
    return "incomplete";
  }
  return "complete";
}

function variantSectionMappingStatus(row: VariantSectionRow): OrderedVariantSection["mapping_status"] {
  return mappingStatusFromCounts(row);
}

// P3b follow-up (§8.2 board, DEV-59 parity) — the SAME per-section mapping-
// status aggregate readVariantSections/readSharedPageSections compute, keyed
// by an explicit section-id set instead of a variant/quote owner axis: the
// board's funnel-page chips resolve a slot's CANDIDATE sections (fixed/ab/
// ruled alike) straight from loadVariantPages, which carries no mapping-status
// join. Chunked at 80 ids per the D1 100-binding-per-statement rule.
async function sectionMappingStatusMap(
  db: D1Database,
  sectionIds: readonly number[],
): Promise<Map<number, OrderedVariantSection["mapping_status"]>> {
  const out = new Map<number, OrderedVariantSection["mapping_status"]>();
  const unique = Array.from(new Set(sectionIds));
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    if (chunk.length === 0) continue;
    const placeholders = chunk.map(() => "?").join(",");
    const rows = await db
      .prepare(
        `SELECT s.id AS section_id,
                (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id) AS mapped_offer_count,
                (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id AND sao.mapping_state = 'invalid') AS invalid_offer_count,
                (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id AND sao.mapping_state IN ('incomplete','selected')) AS incomplete_offer_count,
                (SELECT COUNT(*) FROM leadgen_section_answer_maps sam WHERE sam.section_id = s.id AND sam.mapping_status != 'complete') AS error_edge_count
         FROM leadgen_sections s WHERE s.id IN (${placeholders})`,
      )
      .bind(...chunk)
      .all<{ section_id: number; mapped_offer_count: number; invalid_offer_count: number; incomplete_offer_count: number; error_edge_count: number }>();
    for (const row of rows.results ?? []) out.set(row.section_id, mappingStatusFromCounts(row));
  }
  return out;
}

async function readVariantSections(
  db: D1Database,
  variantId: number,
): Promise<OrderedVariantSection[]> {
  // DEV-59: the three per-section leadgen_section_available_offers aggregates
  // mirror listSectionsHandler's overallCompleteness derivation; the fourth
  // (non-complete answer-map edges) mirrors mappingSummaryOf's per-edge leg.
  const result = await db
    .prepare(
      `SELECT fvs.position AS position, s.id AS section_id, s.public_id AS section_public_id,
              s.section_name AS section_name, s.activity AS activity, s.vertical AS vertical, s.status AS status,
              (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id) AS mapped_offer_count,
              (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id AND sao.mapping_state = 'invalid') AS invalid_offer_count,
              (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id AND sao.mapping_state IN ('incomplete','selected')) AS incomplete_offer_count,
              (SELECT COUNT(*) FROM leadgen_section_answer_maps sam WHERE sam.section_id = s.id AND sam.mapping_status != 'complete') AS error_edge_count
       FROM leadgen_funnel_variant_sections fvs
       JOIN leadgen_sections s ON s.id = fvs.section_id
       WHERE fvs.variant_id = ? ORDER BY fvs.position ASC`,
    )
    .bind(variantId)
    .all<VariantSectionRow>();
  return (result.results ?? []).map((row) => {
    const { mapped_offer_count, invalid_offer_count, incomplete_offer_count, error_edge_count, ...rest } = row;
    void mapped_offer_count;
    void invalid_offer_count;
    void incomplete_offer_count;
    void error_edge_count;
    return { ...rest, mapping_status: variantSectionMappingStatus(row) };
  });
}

async function readVariantRules(db: D1Database, variantId: number): Promise<LeadgenFunnelRuleRowV2[]> {
  const result = await db
    .prepare(
      "SELECT * FROM leadgen_funnel_rules WHERE variant_id = ? ORDER BY priority ASC, id ASC",
    )
    .bind(variantId)
    .all<LeadgenFunnelRuleRowV2>();
  return result.results ?? [];
}

// ---------------------------------------------------------------------------
// Rework M3 (§4.3-3..9) — quote-scoped, multi-action routing rules
// (leadgen_quote_routing_rules). Priority ascending (1 = highest, tie → lower
// id first, §4.3-4). The reader is shared by the CRUD handlers + the quote
// duplicate + the analytics/structure projections.
// ---------------------------------------------------------------------------

async function readQuoteRoutingRules(
  db: D1Database,
  quoteId: number,
): Promise<LeadgenQuoteRoutingRuleRow[]> {
  const result = await db
    .prepare(
      "SELECT * FROM leadgen_quote_routing_rules WHERE quote_id = ? ORDER BY priority ASC, id ASC",
    )
    .bind(quoteId)
    .all<LeadgenQuoteRoutingRuleRow>();
  return result.results ?? [];
}

// Row → API: conditions_json parsed; redirect_url_allowlisted → boolean; the
// action columns (target_funnel_id / feed_name / value_multiplier / redirect_pct
// / target_offer_id / redirect_url) ride the spread verbatim. The admin client
// resolves target_funnel_id → a name against the quote's funnels list it already
// loads (no server-side join, mirroring how target_offer_id already works).
function quoteRoutingRuleRowToApi(row: LeadgenQuoteRoutingRuleRow): Record<string, unknown> {
  return {
    ...row,
    conditions_json: parseJsonColumn(row.conditions_json),
    redirect_url_allowlisted: row.redirect_url_allowlisted !== 0,
  };
}

// A redirect target must have a URL of its own (offerHasOwnClickUrl): a
// provider Offer gets its click URL only from its provider's response, and a
// redirect happens before any provider is asked — so it would go nowhere.
function describeNoOwnClickUrl(offerName: string): string {
  return `“${offerName}” has no URL of its own (a provider offer gets one only from its provider's response), so a redirect has nowhere to send the visitor. Give it a URL, or pick an offer that has one.`;
}

// 0068 Send-only Offers: a send-only Offer posts the lead to its Provider and
// never shows a card, so no redirect (either timing) can open it.
function describeSendOnlyRedirectTarget(offerName: string): string {
  return `“${offerName}” only sends the lead and never shows a card, so a redirect can't open it. Pick another offer.`;
}

// The Offer columns a redirect-target check reads. SELECT * keeps a database
// without 0068 working (send_only_json is simply absent ⇒ not send-only).
interface RedirectTargetOfferRow {
  id: number;
  offer_name: string;
  banner_url_template: string | null;
  calls_provider_api?: number | null;
  bid_source?: string | null;
  send_only_json?: string | null;
}

// F11 — "Redirect to offer" → "When to redirect" → "After the offer is shown"
// (plan Section 3 A): the save refuses these, each with a plain message.
const REDIRECT_SECONDS_RANGE_MESSAGE =
  `“Show the offer for (seconds)” must be a whole number from ${REDIRECT_SHOW_SECONDS_MIN} to ${REDIRECT_SHOW_SECONDS_MAX}.`;
const REDIRECT_AFTER_NEEDS_OFFER_MESSAGE =
  "“After the offer is shown” needs an offer: pick the offer to show in “Redirect to offer”.";
const REDIRECT_AFTER_NO_RAW_URL_MESSAGE =
  "“After the offer is shown” can’t use a raw redirect URL, because a URL has no offer card to show. Remove the URL, or choose “Straight away, before the auction”.";
const REDIRECT_DISPLAY_MESSAGE =
  "“What the visitor sees” must be “The redirect banner” or “Only the animation”.";

// Appendix A-11 (verbatim, asserted in CI): a rule with no action is rejected.
const ROUTING_RULE_MIN_ACTION_MESSAGE = "Pick at least one action for this rule.";
const PRESENT_ONLY_WITH_REDIRECT_MESSAGE =
  "Present only this offer keeps visitors in the funnel, so it can't share a rule with a Redirect. Turn Redirect % and Redirect target off, or use a separate rule.";
const ROUTING_ACTION_KEYS = [
  "target_funnel_id", "feed_name", "value_multiplier", "redirect_pct", "target_offer_id", "redirect_url", "force_offer_id",
] as const;

async function resolveQuoteRoutingRuleRow(
  db: D1Database,
  idParam: string,
): Promise<LeadgenQuoteRoutingRuleRow | null> {
  const selector = idSelector("quote_routing_rule", idParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_quote_routing_rules WHERE id = ? LIMIT 1"
      : "SELECT * FROM leadgen_quote_routing_rules WHERE public_id = ? LIMIT 1";
  return (await db.prepare(sql).bind(selector.value).first<LeadgenQuoteRoutingRuleRow>()) ?? null;
}

// The field names a rule's §21.4 conditions reference (groups[].field).
function routingConditionFields(conditions: unknown): string[] {
  if (!isRecord(conditions)) return [];
  const groups = (conditions as { groups?: unknown }).groups;
  if (!Array.isArray(groups)) return [];
  const out: string[] = [];
  for (const g of groups) {
    if (isRecord(g) && typeof g["field"] === "string" && g["field"].trim() !== "") out.push(g["field"]);
  }
  return out;
}

// Advisory checkpoint_page cache (§4.3-3): the in-funnel page position at which a
// rule can first apply, via the SHARED deriveRuleCheckpoint. NULL for the entry/
// shared/unreachable planes — and the runtime + the (P3) builder display BOTH
// re-derive with the same pure module, so nothing critical reads this cache. The
// field universes are built from the SAME collectKnownAnswerFields expander the
// runtime uses. Best-effort: any DB/shape error degrades to NULL.
async function deriveRoutingRuleCheckpointPage(
  db: D1Database,
  quote: LeadgenQuoteRow,
  conditionFields: readonly string[],
): Promise<number | null> {
  if (conditionFields.length === 0) return null;
  try {
    const sharedFields = new Set<string>();
    const sharedRows = await db
      .prepare(
        "SELECT s.content_json AS content_json FROM leadgen_funnel_variant_sections fvs JOIN leadgen_sections s ON s.id = fvs.section_id WHERE fvs.quote_id = ?",
      )
      .bind(quote.id)
      .all<{ content_json: string | null }>();
    for (const r of sharedRows.results ?? []) {
      for (const f of collectKnownAnswerFields(parseSectionComponents(r.content_json ?? ""))) sharedFields.add(f);
    }
    const funnels = (await readQuoteFunnels(db, quote.id))
      .filter((f) => f.status === "active")
      .sort((a, b) => (a.display_order ?? a.id) - (b.display_order ?? b.id));
    const cpFunnels: RuleCheckpointFunnel[] = [];
    for (const f of funnels) {
      const variant = (await readActiveFunnelVariants(db, f.id))[0];
      if (variant === undefined) continue;
      const pages = await loadVariantPages(db, variant.id);
      cpFunnels.push({
        id: f.id,
        publicId: f.public_id,
        name: f.funnel_name,
        pages: pages.map((p) => {
          const fields = new Set<string>();
          for (const slot of p.slots) {
            for (const cand of slot.candidates) {
              for (const cf of collectKnownAnswerFields(parseSectionComponents(cand.section.content_json ?? ""))) fields.add(cf);
            }
          }
          return { position: p.position, fields };
        }),
      });
    }
    return deriveRuleCheckpoint(conditionFields, sharedFields, cpFunnels).pagePosition ?? null;
  } catch {
    return null;
  }
}

interface RoutingRuleFields {
  ruleName: string;
  priority: number;
  status: string;
  matchMode: string | null;
  conditionsJson: string;
  conditionsHash: string;
  checkpointPage: number | null;
  targetFunnelId: number | null;
  feedName: string | null;
  valueMultiplier: number | null;
  redirectPct: number | null;
  targetOfferId: number | null;
  redirectUrl: string | null;
  redirectUrlAllowlisted: number;
  forceOfferId: number | null;
}

// The Traffic tag (feed_name) charset — the column's own CHECK (0048) — and
// the one message the rule modal shows for it (OWNER 2026-09-27: the modal
// said only "Validation failed" when a tag had a space in it).
const TRAFFIC_TAG_RE = /^[A-Za-z0-9_-]+$/;
const TRAFFIC_TAG_MESSAGE = "Traffic tag must be 1–64 characters: letters, digits, underscore (_) or hyphen (-).";

// Validate + resolve a quote routing rule's columns (§4.3-3..9, M3). `existing`
// null ⇒ create (defaults applied); set ⇒ PATCH (merge — an absent body key
// keeps the stored value). Returns {value:null,errors} on any validation
// failure. Action gate (§4.3-9 / A-11): ≥1 of {target funnel, feed name,
// multiplier, a coherent redirect}. Redirect target = an Offer ref OR an
// allowlisted raw URL (reuses the §15.5 redirectAllowlist), paired with a
// redirect %. checkpoint_page is left NULL here (advisory cache; the runtime
// re-derives per §4.3-3 — see the module note: S1.3's deriveRuleCheckpoint
// populates the advisory cache once it lands).
async function buildRoutingRuleFields(
  db: D1Database,
  quote: LeadgenQuoteRow,
  body: Record<string, unknown>,
  existing: LeadgenQuoteRoutingRuleRow | null,
  allowlist: string[],
): Promise<{ value: RoutingRuleFields | null; errors: FieldErrors }> {
  const errors: FieldErrors = {};

  // rule_name — required, ≤80 (§4.3 / M3).
  let ruleName = existing?.rule_name ?? "";
  if (existing === null || body["rule_name"] !== undefined) {
    const v = trimmedString(body["rule_name"]);
    if (v === null) errors["rule_name"] = "Rule name is required.";
    else if (v.length > 80) errors["rule_name"] = "Rule name must be at most 80 characters.";
    else ruleName = v;
  }

  // priority — 1..100 integer (1 = highest, §4.3-4); default 100.
  let priority = existing?.priority ?? 100;
  if (body["priority"] !== undefined) {
    const p = body["priority"];
    if (typeof p !== "number" || !Number.isInteger(p) || p < 1 || p > 100) {
      errors["priority"] = "Priority must be a whole number from 1 to 100.";
    } else priority = p;
  }

  // status — active|disabled (enable/disable rides this key on PATCH).
  let status = existing?.status ?? "active";
  if (body["status"] !== undefined) {
    const s = body["status"];
    if (s !== "active" && s !== "disabled") errors["status"] = "status must be one of active|disabled";
    else status = s;
  }

  // match_mode — all|any (NULL == all, the migration/evaluator convention).
  let matchMode = existing?.match_mode ?? null;
  if (body["match_mode"] !== undefined) {
    const m = body["match_mode"];
    if (m === "any") matchMode = "any";
    else if (m === "all" || m === null || m === "") matchMode = null;
    else errors["match_mode"] = "match_mode must be one of all|any";
  }

  // conditions_json — §21.4 shape + conditions_hash (same shape/hash as 0043).
  let conditionsJson = existing?.conditions_json ?? JSON.stringify({ groups: [] });
  let conditionsHash = existing?.conditions_hash ?? sha256Hex(conditionsJson);
  if (existing === null || body["conditions_json"] !== undefined || body["conditions"] !== undefined) {
    const conditions = body["conditions_json"] ?? body["conditions"] ?? { groups: [] };
    const shapeError = validateRoutingConditionsShape(conditions);
    if (shapeError !== null) errors["conditions_json"] = shapeError;
    else {
      conditionsJson = JSON.stringify(conditions);
      conditionsHash = sha256Hex(conditionsJson);
    }
  }

  // Share of traffic (2026-10-18): the quote's ACTIVE shares add up to at
  // most 100%. Checked on every save that leaves this rule active with a share
  // — create, edit, and the rail's on/off switch (a status-only PATCH) — and
  // never for a disabled rule: disabling a rule frees its share.
  if (errors["conditions_json"] === undefined && errors["status"] === undefined && status === "active") {
    const ownShare = routingSharePct(safeParseJson(conditionsJson));
    if (ownShare !== null) {
      const totalBp = Math.round(ownShare * 100) + (await activeShareBpOfOtherRules(db, quote.id, existing?.id ?? null));
      if (totalBp > 10000) errors["traffic_share"] = describeShareTotal(totalBp);
    }
  }

  // --- actions (each optional; ≥1 required, §4.3-9) -------------------------
  // target_funnel_id accepts EITHER a numeric id or a funnel public id (lgf_…),
  // the 03 §8.1 dual-id convention; it must belong to THIS quote.
  let targetFunnelId = existing?.target_funnel_id ?? null;
  if (body["target_funnel_id"] !== undefined) {
    const raw = body["target_funnel_id"];
    if (raw === null || raw === "") targetFunnelId = null;
    else {
      const f = await resolveFunnelRow(db, String(raw));
      if (f === null || f.quote_id !== quote.id) errors["target_funnel_id"] = "Choose a target funnel from this board.";
      else targetFunnelId = f.id;
    }
  }

  let feedName = existing?.feed_name ?? null;
  if (body["feed_name"] !== undefined) {
    const raw = body["feed_name"];
    if (raw === null || raw === "") feedName = null;
    else {
      const v = trimmedString(raw);
      if (v === null || v.length > 64 || !TRAFFIC_TAG_RE.test(v)) {
        errors["feed_name"] = TRAFFIC_TAG_MESSAGE;
      } else feedName = v;
    }
  }

  let valueMultiplier = existing?.value_multiplier ?? null;
  if (body["value_multiplier"] !== undefined) {
    const raw = body["value_multiplier"];
    if (raw === null || raw === "") valueMultiplier = null;
    else if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
      errors["value_multiplier"] = "FB multiplier must be a number above 0.";
    } else valueMultiplier = raw;
  }

  let redirectPct = existing?.redirect_pct ?? null;
  if (body["redirect_pct"] !== undefined) {
    const raw = body["redirect_pct"];
    if (raw === null || raw === "") redirectPct = null;
    else if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 100) {
      errors["redirect_pct"] = "Redirect % must be a number from 0 to 100.";
    } else redirectPct = raw;
  }

  let targetOfferId = existing?.target_offer_id ?? null;
  if (body["target_offer_id"] !== undefined) {
    const parsed = asIntOrNull(body["target_offer_id"]);
    if (parsed === INVALID) errors["target_offer_id"] = "Pick the redirect offer from the list.";
    else if (parsed === null) targetOfferId = null;
    else {
      const ex = await db
        .prepare("SELECT * FROM leadgen_offers WHERE id = ? LIMIT 1")
        .bind(parsed)
        .first<RedirectTargetOfferRow>();
      if (!ex) errors["target_offer_id"] = describeMissingReference("Offer");
      else if (isSendOnlyOffer(ex)) errors["target_offer_id"] = describeSendOnlyRedirectTarget(ex.offer_name);
      else if (!offerHasOwnClickUrl(ex.banner_url_template)) errors["target_offer_id"] = describeNoOwnClickUrl(ex.offer_name);
      else targetOfferId = parsed;
    }
  }

  // redirect target = offer ref OR an allowlisted raw URL (§15.5 machinery).
  let redirectUrl = existing?.redirect_url ?? null;
  let redirectUrlAllowlisted = existing?.redirect_url_allowlisted ?? 0;
  if (body["redirect_url"] !== undefined) {
    const v = trimmedString(body["redirect_url"]);
    if (v === null) {
      redirectUrl = null;
      redirectUrlAllowlisted = 0;
    } else {
      let host = "";
      try {
        host = new URL(v).hostname;
      } catch {
        host = "";
      }
      if (host === "" || !allowlist.includes(host)) {
        errors["redirect_url"] = "That URL's host is not on the redirect allowlist.";
      } else {
        redirectUrl = v;
        redirectUrlAllowlisted = 1;
      }
    }
  }

  // "Present only this offer" (0061, partner QA): the matched attempt's
  // auction runs with this offer as its only participant. It must be a real,
  // active offer at save time; the runtime fails CLOSED (no offers at all) if
  // it later stops being live in the funnel's auction.
  let forceOfferId = existing?.force_offer_id ?? null;
  if (body["force_offer_id"] !== undefined) {
    const parsed = asIntOrNull(body["force_offer_id"]);
    if (parsed === INVALID) errors["force_offer_id"] = "Pick the offer to present from the list.";
    else if (parsed === null) forceOfferId = null;
    else {
      const ex = await db
        .prepare("SELECT id, status FROM leadgen_offers WHERE id = ? LIMIT 1")
        .bind(parsed)
        .first<{ id: number; status: string }>();
      if (!ex) errors["force_offer_id"] = describeMissingReference("Offer");
      else if (ex.status !== "active") errors["force_offer_id"] = `That offer is ${ex.status} — pick an active offer to present.`;
      else forceOfferId = parsed;
    }
  }

  // --- redirect coherence + ≥1-action gate ----------------------------------
  if (targetOfferId !== null && redirectUrl !== null) {
    errors["redirect_url"] = "Pick a redirect offer OR a URL, not both.";
  }
  const hasRedirectTarget = targetOfferId !== null || redirectUrl !== null;
  if (hasRedirectTarget !== (redirectPct !== null) && !["redirect_pct", "target_offer_id", "redirect_url"].some((k) => k in errors)) {
    errors["redirect_pct"] = "A redirect needs both a Redirect % and a Redirect target (offer or URL).";
  }
  // An answer-conditioned rule runs only at a mid-funnel checkpoint, and a
  // checkpoint rule only takes effect when it switches funnel (resolver.ts
  // evaluateQuoteCheckpointRouting). "Present only" on such a rule without a
  // Target funnel would save and then never happen — refuse it here instead.
  // Only when this save touches one of the three inputs: a status-only PATCH
  // (the rail's on/off switch) must still work on a rule a funnel deletion
  // left without its Target funnel — the card's warning names that case.
  const touchesPresentOnly =
    existing === null ||
    body["force_offer_id"] !== undefined ||
    body["target_funnel_id"] !== undefined ||
    body["conditions_json"] !== undefined ||
    body["conditions"] !== undefined;
  if (
    touchesPresentOnly &&
    forceOfferId !== null &&
    targetFunnelId === null &&
    !isEntryPlane(routingConditionFields(safeParseJson(conditionsJson)))
  ) {
    errors["force_offer_id"] =
      "Present only this offer needs entry conditions (UTM, device, state, OS, hour, weekday, share of traffic). With answer conditions, also pick a Target funnel.";
  }
  // Present only keeps the visitor IN the funnel; a redirect on the same rule
  // sends a share of the same visitors away (the entry redirect runs first), so
  // the QA link would land on the other target. One rule does one or the other.
  if (forceOfferId !== null && (hasRedirectTarget || redirectPct !== null)) {
    errors["force_offer_id"] = PRESENT_ONLY_WITH_REDIRECT_MESSAGE;
  }
  const anyAction =
    targetFunnelId !== null || feedName !== null || valueMultiplier !== null || hasRedirectTarget || redirectPct !== null || forceOfferId !== null;
  // An action that was supplied but refused already carries its own reason;
  // "pick at least one action" on top of it would be wrong (the operator DID
  // pick one — e.g. a Traffic tag with a space in it).
  const actionRefused = ROUTING_ACTION_KEYS.some((k) => errors[k] !== undefined);
  if (!anyAction && !actionRefused) errors["actions"] = ROUTING_RULE_MIN_ACTION_MESSAGE;

  if (Object.keys(errors).length > 0) return { value: null, errors };
  // Advisory §4.3-3 checkpoint cache via the shared deriveRuleCheckpoint (the
  // runtime + builder display re-derive; this only accelerates the display).
  let parsedConditions: unknown = {};
  try {
    parsedConditions = JSON.parse(conditionsJson);
  } catch {
    parsedConditions = {};
  }
  const checkpointPage = await deriveRoutingRuleCheckpointPage(db, quote, routingConditionFields(parsedConditions));
  return {
    value: {
      ruleName,
      priority,
      status,
      matchMode,
      conditionsJson,
      conditionsHash,
      checkpointPage,
      targetFunnelId,
      feedName,
      valueMultiplier,
      redirectPct,
      targetOfferId,
      redirectUrl,
      redirectUrlAllowlisted,
      forceOfferId,
    },
    errors,
  };
}

function safeParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

// Keep the revision and the null-safe write predicate on the same PATCH columns.
const ruleColumns = [
  "rule_name", "priority", "status", "match_mode", "conditions_json", "conditions_hash",
  "checkpoint_page", "target_funnel_id", "feed_name", "value_multiplier", "redirect_pct",
  "target_offer_id", "redirect_url", "redirect_url_allowlisted", "force_offer_id",
] as const;
const rulePredicate = ruleColumns.map(column => ` AND ${column} IS ?`).join("");

function storedRule(row: LeadgenQuoteRoutingRuleRow) {
  return ruleColumns.map(column => row[column] ?? null);
}

async function taggedRule(row: LeadgenQuoteRoutingRuleRow) {
  return { ...quoteRoutingRuleRowToApi(row), etag: await recordTag(storedRule(row)) };
}

// GET /quotes/:id/routing-rules — the quote's routing rules, priority-ascending.
export async function listQuoteRoutingRulesHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const rules = await readQuoteRoutingRules(c.env.DB, quote.id);
  return c.json({ items: await Promise.all(rules.map(taggedRule)) });
}

// The page makes a new rule's id itself and sends it with every try, so a press after a lost answer never makes a second rule.
function sentRuleId(body: Record<string, unknown>): string | null {
  const id = body["public_id"];
  return typeof id === "string" && isPublicId("quote_routing_rule", id) ? id : null;
}
const quoteRuleById = async (db: D1Database, quoteId: number, publicId: string) =>
  (await db.prepare("SELECT * FROM leadgen_quote_routing_rules WHERE public_id = ? AND quote_id = ? LIMIT 1")
    .bind(publicId, quoteId).first<LeadgenQuoteRoutingRuleRow>()) ?? null;

// POST /quotes/:id/routing-rules — create a routing rule (§4.3-3..9, M3).
export async function createQuoteRoutingRuleHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  const sent = sentRuleId(body);
  const stored = sent === null ? null : await quoteRuleById(c.env.DB, quote.id, sent);
  const { value, errors } = await buildRoutingRuleFields(c.env.DB, quote, body, null, redirectAllowlist(c.env));
  // Sent once more after a lost answer: other conditions than those sent mean another window changed them since.
  if (stored !== null) return value && value.conditionsHash !== stored.conditions_hash ? staleRecord(c) : c.json(await taggedRule(stored), 201);
  if (value === null) return c.json({ error: "Validation failed", fields: errors }, 400);

  const publicId = sent ?? mintPublicId("quote_routing_rule");
  const added = await c.env.DB.prepare(
    `INSERT INTO leadgen_quote_routing_rules
       (public_id, quote_id, rule_name, priority, status, match_mode, conditions_json, conditions_hash,
        checkpoint_page, target_funnel_id, feed_name, value_multiplier, redirect_pct, target_offer_id,
        redirect_url, redirect_url_allowlisted, force_offer_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(public_id) DO NOTHING`,
  )
    .bind(
      publicId, quote.id, value.ruleName, value.priority, value.status, value.matchMode, value.conditionsJson,
      value.conditionsHash, value.checkpointPage, value.targetFunnelId, value.feedName, value.valueMultiplier,
      value.redirectPct, value.targetOfferId, value.redirectUrl, value.redirectUrlAllowlisted, value.forceOfferId,
    )
    .run();
  if (added.meta.changes) await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [quote.id], reason: "leadgen.routing-rule.create" });
  const row = await quoteRuleById(c.env.DB, quote.id, publicId);
  if (!row) return c.json({ error: "Insert failed" }, added.meta.changes ? 500 : 409); // the id belongs to another quote
  return c.json(await taggedRule(row), 201);
}

// PATCH /routing-rules/:rule_id — update (incl. enable/disable via `status`).
export async function updateQuoteRoutingRuleHandler(c: AdminContext): Promise<Response> {
  const existing = await resolveQuoteRoutingRuleRow(c.env.DB, c.req.param("rule_id") ?? c.req.param("id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);
  const quote = await c.env.DB.prepare("SELECT * FROM leadgen_quotes WHERE id = ? LIMIT 1")
    .bind(existing.quote_id)
    .first<LeadgenQuoteRow>();
  if (!quote) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const { value, errors } = await buildRoutingRuleFields(c.env.DB, quote, body, existing, redirectAllowlist(c.env));
  const stored = storedRule(existing);
  if (value === null) {
    const guard = await guardRecord(c, stored);
    return guard instanceof Response ? guard : c.json({ error: "Validation failed", fields: errors }, 400);
  }
  // INT-F12a: a save that repeats every stored value writes nothing and purges nothing.
  const next = [
    value.ruleName, value.priority, value.status, value.matchMode, value.conditionsJson, value.conditionsHash,
    value.checkpointPage, value.targetFunnelId, value.feedName, value.valueMultiplier, value.redirectPct,
    value.targetOfferId, value.redirectUrl, value.redirectUrlAllowlisted, value.forceOfferId,
  ];
  if (next.every((v, i) => v === stored[i])) {
    return c.json({ ...await taggedRule(existing), unchanged: true });
  }
  const guarded = await guardRecord(c, stored);
  if (guarded instanceof Response) return guarded;
  const row = await c.env.DB.prepare(
    `UPDATE leadgen_quote_routing_rules SET ${ruleColumns.map(column => column + " = ?").join(", ")}
     WHERE id = ?${guarded ? rulePredicate : ""} RETURNING *`,
  ).bind(...next, existing.id, ...(guarded ? stored : [])).first<LeadgenQuoteRoutingRuleRow>();
  if (!row) return guarded ? staleRecord(c) : c.json({ error: "Update failed" }, 500);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [quote.id], reason: "leadgen.routing-rule.update" });
  return c.json(await taggedRule(row));
}

// POST /routing-rules/:rule_id/duplicate — copy a rule (new lgqr_, name "(copy)").
export async function duplicateQuoteRoutingRuleHandler(c: AdminContext): Promise<Response> {
  const src = await resolveQuoteRoutingRuleRow(c.env.DB, c.req.param("rule_id") ?? c.req.param("id") ?? "");
  if (src === null) return c.json({ error: "Not Found" }, 404);
  const sent = sentRuleId((await readJsonBody(c)) ?? {});
  const stored = sent === null ? null : await quoteRuleById(c.env.DB, src.quote_id, sent);
  if (stored !== null) return c.json({ ...quoteRoutingRuleRowToApi(stored), duplicated_from: src.public_id }, 201);
  // Share of traffic (2026-10-18): an active copy takes ANOTHER slice of the
  // quote's traffic, so it must still fit the 100% (the copy keeps the
  // source's status — duplicating a disabled rule always fits).
  const srcShare = src.status === "active" ? routingSharePct(safeParseJson(src.conditions_json)) : null;
  if (srcShare !== null) {
    const totalBp = Math.round(srcShare * 100) + (await activeShareBpOfOtherRules(c.env.DB, src.quote_id, null));
    if (totalBp > 10000) return c.json({ error: "Validation failed", fields: { traffic_share: describeShareTotal(totalBp) } }, 400);
  }
  const publicId = sent ?? mintPublicId("quote_routing_rule");
  const name = src.rule_name.length > 73 ? `${src.rule_name.slice(0, 73)} (copy)` : `${src.rule_name} (copy)`;
  const added = await c.env.DB.prepare(
    `INSERT INTO leadgen_quote_routing_rules
       (public_id, quote_id, rule_name, priority, status, match_mode, conditions_json, conditions_hash,
        checkpoint_page, target_funnel_id, feed_name, value_multiplier, redirect_pct, target_offer_id,
        redirect_url, redirect_url_allowlisted, force_offer_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(public_id) DO NOTHING`,
  )
    .bind(
      publicId, src.quote_id, name, src.priority, src.status, src.match_mode, src.conditions_json,
      src.conditions_hash, src.checkpoint_page, src.target_funnel_id, src.feed_name, src.value_multiplier,
      src.redirect_pct, src.target_offer_id, src.redirect_url, src.redirect_url_allowlisted, src.force_offer_id ?? null,
    )
    .run();
  if (added.meta.changes) await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [src.quote_id], reason: "leadgen.routing-rule.duplicate" });
  const row = await quoteRuleById(c.env.DB, src.quote_id, publicId);
  if (!row) return c.json({ error: "Duplicate failed" }, added.meta.changes ? 500 : 409); // the id belongs to another quote
  return c.json({ ...quoteRoutingRuleRowToApi(row), duplicated_from: src.public_id }, 201);
}

// DELETE /routing-rules/:rule_id — hard-delete (rules are cheap, no history).
export async function deleteQuoteRoutingRuleHandler(c: AdminContext): Promise<Response> {
  const existing = await resolveQuoteRoutingRuleRow(c.env.DB, c.req.param("rule_id") ?? c.req.param("id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);
  const stored = storedRule(existing);
  const guarded = await guardRecord(c, stored);
  if (guarded instanceof Response) return guarded;
  const deleted = await c.env.DB.prepare(
    `DELETE FROM leadgen_quote_routing_rules WHERE id = ?${guarded ? rulePredicate : ""} RETURNING id`,
  ).bind(existing.id, ...(guarded ? stored : [])).first();
  if (!deleted) return guarded ? staleRecord(c) : c.json({ error: "Not Found" }, 404);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [existing.quote_id], reason: "leadgen.routing-rule.delete" });
  return c.json({ ok: true, id: existing.id, public_id: existing.public_id });
}

// R2 SRC-11C-B (contract §7 / A.1 #11-C follow-up — the operator-path gap the
// owner flagged: a funnel-page ruled chip showed only the first candidate's
// bare name, no way to see WHAT the rule actually does): resolves a ruled
// slot's cases + default to their candidate NAMES, right where the numeric
// section id (rules.cases[].section_id / default_section_id) and the name
// (slot.candidates[].section.section_name, keyed by the SAME numeric
// section.id) are jointly available — funnel.ts's board owns the actual
// PLAIN-LANGUAGE SENTENCE phrasing (reused from ui-rules-builder.ts's
// conditionsSentence, the quote-level routing rules' own generator); this
// only resolves ids to names, never re-deriving the field/op vocabulary.
function ruledSlotSummary(
  slot: ResolvedPageSlot,
): { cases: Array<{ field: string; op: string; value: unknown; section_name: string }>; default_section_name: string } | null {
  const rules = slot.rules;
  if (rules === null) return null;
  const nameByNumId = new Map(slot.candidates.map((c) => [c.section.id, c.section.section_name]));
  const cases = rules.cases.map((rc) => {
    const group = rc.conditions.groups[0];
    return {
      field: group?.field ?? "",
      op: group?.op ?? "eq",
      value: group?.value ?? null,
      section_name: nameByNumId.get(rc.section_id) ?? "a section",
    };
  });
  return { cases, default_section_name: nameByNumId.get(rules.default_section_id) ?? "a section" };
}

// Round-4 P3a: API-safe projection of a resolved page/slot/candidate tree
// (loadVariantPages — the SAME loader the public runtime uses). A "fixed"
// slot (exactly 1 candidate, no rules/allocations) surfaces kind:"fixed" so
// the structure panel (P3b) never has to re-derive it from the absence of
// rules/allocations.
function pageToApi(page: ResolvedFunnelPage): Record<string, unknown> {
  return {
    page_id: page.public_id,
    position: page.position,
    name: page.name,
    slots: page.slots.map((slot) => ({
      slot_id: slot.id,
      position: slot.position,
      slot_revision: slot.slot_revision,
      kind: slot.rules !== null ? "ruled" : slot.ab_allocations !== null ? "ab" : "fixed",
      rules: slot.rules,
      rule_summary: ruledSlotSummary(slot),
      allocations: slot.ab_allocations,
      candidates: slot.candidates.map((c) => ({
        section_id: c.section.public_id,
        section_name: c.section.section_name,
        // P3b follow-up (§8.2 board, DEV-59 parity): the section's numeric id,
        // server-internal — quoteStructureHandler's board projection batches
        // these to attach mapping_status (below), then this key is stripped
        // (never a public wire field; VariantSectionNode already exposes a
        // numeric section_id elsewhere, but this candidate shape's `section_id`
        // is the PUBLIC id by established convention — kept distinct to avoid
        // overloading that key with two different types).
        section_num_id: c.section.id,
      })),
    })),
  };
}

// P3b follow-up (§8.2 board, DEV-59 parity) — attach each page-slot candidate's
// mapping_status (sectionMappingStatusMap) onto the ALREADY-BUILT pageToApi
// JSON in place, then strip the server-internal section_num_id carrier. Pages
// is the loosely-typed Record<string, unknown>[] readVariantPagesApi returns;
// walked defensively (a shape drift here degrades to "no dot" it never throws).
function attachMappingStatusToPages(
  pages: Record<string, unknown>[],
  statusMap: Map<number, OrderedVariantSection["mapping_status"]>,
): void {
  for (const page of pages) {
    const slots = (page as { slots?: unknown }).slots;
    if (!Array.isArray(slots)) continue;
    for (const slot of slots as Record<string, unknown>[]) {
      const candidates = (slot as { candidates?: unknown }).candidates;
      if (!Array.isArray(candidates)) continue;
      for (const cand of candidates as Record<string, unknown>[]) {
        const numId = cand["section_num_id"];
        delete cand["section_num_id"];
        if (typeof numId === "number") cand["mapping_status"] = statusMap.get(numId) ?? "none";
      }
    }
  }
}

// Every candidate section's numeric id across a set of pages (pageToApi
// shape) — the collection half of attachMappingStatusToPages's batch query.
function collectCandidateSectionIds(pages: Record<string, unknown>[]): number[] {
  const ids: number[] = [];
  for (const page of pages) {
    const slots = (page as { slots?: unknown }).slots;
    if (!Array.isArray(slots)) continue;
    for (const slot of slots as Record<string, unknown>[]) {
      const candidates = (slot as { candidates?: unknown }).candidates;
      if (!Array.isArray(candidates)) continue;
      for (const cand of candidates as Record<string, unknown>[]) {
        const numId = (cand as { section_num_id?: unknown }).section_num_id;
        if (typeof numId === "number") ids.push(numId);
      }
    }
  }
  return ids;
}

// EXPORTED (Round-4 P3a item 5, P3b request): the structure panel's builder
// SSR reads this directly instead of re-deriving its own projection of
// loadVariantPages — one source of the page/slot API shape.
export async function readVariantPagesApi(db: D1Database, variantId: number): Promise<Record<string, unknown>[]> {
  const pages = await loadVariantPages(db, variantId);
  return pages.map(pageToApi);
}

async function variantDetailJson(
  db: D1Database,
  variant: LeadgenFunnelVariantRow,
): Promise<Record<string, unknown>> {
  // Three independent reads — they used to be three sequential awaits, and on
  // the save path (which the funnel board issues for every add-section /
  // add-page) each one is a network round trip in production. Same reads, same
  // values; the page/slot tree still rides alongside the flat `sections`
  // projection (untouched — legacy single-page-per-section callers read EXACTLY
  // what they always have; Round-4 P3a).
  const [sections, rules, pages] = await Promise.all([
    readVariantSections(db, variant.id),
    readVariantRules(db, variant.id),
    readVariantPagesApi(db, variant.id),
  ]);
  return {
    ...variantRowToApi(variant),
    sections,
    pages,
    rules: rules.map(ruleRowToApi),
    // §15.3 the auction runs after the MAX position section (derived, no
    // "final" flag). null when the variant has no sections yet.
    auction_entry_position: auctionEntryPosition(sections),
  };
}

// EXPORTED (v2.5 04 §4.8): frame-handlers.ts reads the funnel's base-design
// head to resolve the theme editor's base design. Rework M1 (§4.3-10): the
// deterministic order is variant_label ASC, id ASC (no is_control axis) — so
// [0] is the A-labelled variant (the single active variant with no test).
export async function readFunnelVariants(
  db: D1Database,
  funnelId: number,
): Promise<LeadgenFunnelVariantRow[]> {
  const result = await db
    .prepare(
      "SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY variant_label ASC, id ASC",
    )
    .bind(funnelId)
    .all<LeadgenFunnelVariantRow>();
  return result.results ?? [];
}

// The funnel's ACTIVE variants — the arms of its running A/B test (the same
// funnel-scoping the runtime resolver assigns over). Drives the §16.2 Σ==10000
// gate on start + on a running-test allocation save.
async function readActiveFunnelVariants(
  db: D1Database,
  funnelId: number,
): Promise<LeadgenFunnelVariantRow[]> {
  const result = await db
    .prepare(
      "SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label ASC, id ASC",
    )
    .bind(funnelId)
    .all<LeadgenFunnelVariantRow>();
  return result.results ?? [];
}

// The funnel's RUNNING A/B test ROW (0..1 per funnel, uq_leadgen_abtest_running),
// or null. EXPORTED-shape reader (row, not boolean) — forkVariantHandler's new
// arm-bootstrap branch (conductor extension round 2) needs the test's id to
// bump its revision on a clean re-bucket; funnelHasRunningTest below is kept as
// a thin boolean wrapper so its existing callers (the B1 arm-set/label freeze,
// the allocation-PUT Σ guard) are unchanged.
async function getRunningAbTest(db: D1Database, funnelId: number): Promise<LeadgenFunnelAbTestRow | null> {
  return (
    (await db
      .prepare("SELECT * FROM leadgen_funnel_ab_tests WHERE funnel_id = ? AND status = 'running' LIMIT 1")
      .bind(funnelId)
      .first<LeadgenFunnelAbTestRow>()) ?? null
  );
}

// True iff the funnel has a RUNNING A/B test (status='running',
// uq_leadgen_abtest_running → 0..1 per funnel). The single running-test detection
// reused by the allocation-PUT Σ guard AND the B1 arm-set/label freeze below.
async function funnelHasRunningTest(db: D1Database, funnelId: number): Promise<boolean> {
  return (await getRunningAbTest(db, funnelId)) !== null;
}

// Even split of 10000 bp across n arms (§4.3-10 "equal arms, Σbp=10000"); any
// remainder (10000 is not evenly divisible by n) goes to the FIRST arms in the
// caller's iteration order — deterministic because every caller iterates the
// file's established variant_label ASC, id ASC sort.
function equalSplitBp(n: number): number[] {
  const base = Math.floor(10000 / n);
  const remainder = 10000 - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < remainder ? 1 : 0));
}

// B1 (contract 06 §16.2 line 35 / 09 §29 line 24): while a funnel has a RUNNING
// test, its ACTIVE-variant SET and the variant sort keys (variant_label — the
// ab-hash arm order, §16.2) are FROZEN. Runtime arms = the funnel's active
// variants (resolver.getActiveVariantsForFunnel); the §16.2 Σ==10000 gate + the
// revision bump run ONLY at start. A live relabel reorders the arms so a session's
// bucket maps to a DIFFERENT arm; a live add/fork grows Σ past 10000 — both with
// NO revision bump and NO Σ re-gate, silently corrupting the running comparison.
// The safe operator path is stop → edit → start (start re-gates Σ==10000, bumps
// the revision, and cleanly re-buckets). 409 Conflict = the funnel is in a running
// state that conflicts with the mutation. The allocation-PUT guard (which keeps
// Σ==10000 for allowed live allocation edits) is unchanged.
const RUNNING_TEST_ARM_LOCK_MESSAGE =
  "stop the running A/B test before changing its variants/labels";
/** A write that checks once more puts no share (or name) where the check fails, so its whole batch fails with this. */
const SHARE_REFUSED = /NOT NULL constraint failed: leadgen_funnel_variants\.(traffic_allocation_bp|variant_label)\b/;
const LAST_ACTIVE_VARIANT_MESSAGE = "Can't delete this variant: a funnel must have at least one active variant.";

// Rework M1 (§4.3-10): "with no running test a funnel has exactly one active
// variant (validation enforces this)." A second active variant is legal ONLY
// as an arm of a running A/B test — arms are added via the A/B tab, never a raw
// variant create/fork. The mutating endpoints that could create that state
// (createVariantUnderFunnel, forkVariantHandler) reject with this 409.
const SINGLE_ACTIVE_VARIANT_MESSAGE =
  "This funnel already has an active variant. A second active variant is only allowed as an arm of a running A/B test — set one up from the A/B tab.";

// The funnel's A/B tests (newest first) — surfaced in the builder structure so
// the A/B tab shows lifecycle status + drives start/stop + the §16.2 assignment
// preview. At most one is status='running' (uq_leadgen_abtest_running).
async function readFunnelAbTests(
  db: D1Database,
  funnelId: number,
): Promise<LeadgenFunnelAbTestRow[]> {
  const result = await db
    .prepare("SELECT * FROM leadgen_funnel_ab_tests WHERE funnel_id = ? ORDER BY id DESC")
    .bind(funnelId)
    .all<LeadgenFunnelAbTestRow>();
  return result.results ?? [];
}

async function readQuoteFunnels(db: D1Database, quoteId: number): Promise<LeadgenFunnelRow[]> {
  const result = await db
    .prepare("SELECT * FROM leadgen_funnels WHERE quote_id = ? ORDER BY id ASC")
    .bind(quoteId)
    .all<LeadgenFunnelRow>();
  return result.results ?? [];
}

// Every variant / A/B test of a QUOTE, reached through its funnels in one hop.
//
// The structure endpoint used to read the funnel list first and only then ask
// for variants (and then A/B tests) — three round trips deep before any real
// work started. Joining through leadgen_funnels means these need only the quote
// id, so all three fire together. `SELECT v.*` / `SELECT t.*` project exactly
// the owning table's columns, and the ORDER BY is the per-funnel readers'
// ORDER BY verbatim (readFunnelVariants: variant_label ASC, id ASC; the A/B
// list: id DESC) — grouping by funnel_id afterwards preserves each funnel's
// relative order, so the emitted tree is unchanged.
async function readQuoteFunnelVariants(db: D1Database, quoteId: number): Promise<LeadgenFunnelVariantRow[]> {
  const result = await db
    .prepare(
      `SELECT v.* FROM leadgen_funnel_variants v
       JOIN leadgen_funnels f ON f.id = v.funnel_id
       WHERE f.quote_id = ? ORDER BY v.variant_label ASC, v.id ASC`,
    )
    .bind(quoteId)
    .all<LeadgenFunnelVariantRow>();
  return result.results ?? [];
}

async function readQuoteFunnelAbTests(db: D1Database, quoteId: number): Promise<LeadgenFunnelAbTestRow[]> {
  const result = await db
    .prepare(
      `SELECT t.* FROM leadgen_funnel_ab_tests t
       JOIN leadgen_funnels f ON f.id = t.funnel_id
       WHERE f.quote_id = ? ORDER BY t.id DESC`,
    )
    .bind(quoteId)
    .all<LeadgenFunnelAbTestRow>();
  return result.results ?? [];
}

// R2 D5 (contract §7 D5): the quote's per-quote default template override
// (leadgen_quote_default_template, migration 0055) resolved to its PUBLIC id,
// or null when the quote has no override row (the global is_default stays the
// cross-quote fallback — reported by the frame-template-records list, not
// here). Fail-safe: a pre-0055 schema degrades to null, never throwing —
// mirrors every other M5 fallback's read discipline in this file.
async function resolveQuoteDefaultTemplatePublicId(db: D1Database, quotePublicId: string): Promise<string | null> {
  try {
    const row = await db
      .prepare(
        `SELECT ft.public_id AS public_id
           FROM leadgen_quote_default_template qdt
           JOIN leadgen_frame_templates ft ON ft.id = qdt.frame_template_id
          WHERE qdt.quote_public_id = ? LIMIT 1`,
      )
      .bind(quotePublicId)
      .first<{ public_id: string }>();
    return row?.public_id ?? null;
  } catch {
    return null;
  }
}

// Quote detail: the quote + its funnels, each with its variants (summary, no
// per-variant sections/rules — the full tree is /quotes/:id/structure).
async function quoteDetailJson(
  db: D1Database,
  quote: LeadgenQuoteRow,
): Promise<Record<string, unknown>> {
  const funnels = await readQuoteFunnels(db, quote.id);
  const funnelJson: Record<string, unknown>[] = [];
  for (const f of funnels) {
    const variants = await readFunnelVariants(db, f.id);
    funnelJson.push({ ...funnelRowToApi(f), variants: variants.map(variantRowToApi) });
  }
  return {
    ...quoteRowToApi(quote),
    status: await effectiveQuoteStatus(db, quote),
    funnels: funnelJson,
    default_template_id: await resolveQuoteDefaultTemplatePublicId(db, quote.public_id),
  };
}

// ---------------------------------------------------------------------------
// GET /quotes — list + §9.4 filters (search/activity/status) + counts + pager
// ---------------------------------------------------------------------------

type QuoteListRow = LeadgenQuoteRow & {
  effective_status: LeadgenQuoteStatus;
  variant_count: number;
  active_sites_count: number;
  running_ab_count: number;
};

export async function listQuotesHandler(c: AdminContext): Promise<Response> {
  const search = c.req.query("search")?.trim() ?? "";
  const activity = c.req.query("activity")?.trim() ?? "";
  const status = c.req.query("status")?.trim() ?? "";

  if (status !== "" && !(QUOTE_STATUSES as readonly string[]).includes(status)) {
    return c.json(
      { error: "Validation failed", fields: { status: `status must be one of ${QUOTE_STATUSES.join("|")}` } },
      400,
    );
  }

  const like = `%${escapeLike(search)}%`;
  const filters: FilterCondition[] = [
    { when: search !== "", clause: "(quote_name LIKE ? ESCAPE '\\' OR activity LIKE ? ESCAPE '\\')", params: [like, like] },
    { when: activity !== "", clause: "activity = ?", params: [activity] },
    { when: status !== "", clause: `${effectiveQuoteStatusSql("q")} = ?`, params: [status] },
  ];
  const { clause, params } = buildWhereClause(filters);
  const { page, pageSize, offset } = parsePaging(c);

  const rows = await c.env.DB.prepare(
    `SELECT q.*,
       ${effectiveQuoteStatusSql("q")} AS effective_status,
       (SELECT COUNT(*) FROM leadgen_funnel_variants v
          JOIN leadgen_funnels f ON f.id = v.funnel_id
          WHERE f.quote_id = q.id AND v.status = 'active') AS variant_count,
       (SELECT COUNT(*) FROM leadgen_site_quotes sq
          WHERE sq.quote_id = q.id AND sq.enabled = 1) AS active_sites_count,
       (SELECT COUNT(*) FROM leadgen_funnel_ab_tests x
          JOIN leadgen_funnels f2 ON f2.id = x.funnel_id
          WHERE f2.quote_id = q.id AND x.status = 'running') AS running_ab_count
     FROM leadgen_quotes q
     WHERE ${clause} ORDER BY q.updated_at DESC, q.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, offset)
    .all<QuoteListRow>();
  const totalRow = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM leadgen_quotes q WHERE ${clause}`)
    .bind(...params)
    .first<{ n: number }>();
  const total = Number(totalRow?.n ?? 0);

  return c.json({
    items: (rows.results ?? []).map(({ effective_status, ...row }) => ({
      ...quoteRowToApi(row),
      status: effective_status,
      variant_count: Number(row.variant_count ?? 0),
      active_sites_count: Number(row.active_sites_count ?? 0),
      ab_status: Number(row.running_ab_count ?? 0) > 0 ? "running" : "none",
    })),
    paging: buildPaging(page, pageSize, total),
  });
}

// ---------------------------------------------------------------------------
// POST /quotes — create (§15.1) + auto-seed one Funnel (lgf_) + its single
// active Variant (lgn_, label 'A') so "every Quote has ≥1 funnel variant"
// holds on create (Rework M1 §4.3-10: no control concept — the seed is the
// one active variant, deterministic label 'A').
// ---------------------------------------------------------------------------

function validateQuoteCreate(body: Record<string, unknown>): {
  errors: FieldErrors;
  value: { quote_name: string; activity: string; verticals: string[]; status: LeadgenQuoteStatus } | null;
} {
  const errors: FieldErrors = {};
  const quoteName = trimmedString(body["quote_name"]);
  if (quoteName === null) errors["quote_name"] = "Funnel name is required";
  const activity = trimmedString(body["activity"]);
  if (activity === null) errors["activity"] = "Activity is required";
  const verticals = parseStringArray(body["verticals"] ?? body["verticals_json"]);
  if (verticals.length === 0) errors["verticals"] = "At least one vertical is required";
  const statusRaw = body["status"];
  let status: LeadgenQuoteStatus = "draft";
  if (statusRaw !== undefined && statusRaw !== null) {
    if (typeof statusRaw !== "string" || !(QUOTE_STATUSES as readonly string[]).includes(statusRaw)) {
      errors["status"] = `status must be one of ${QUOTE_STATUSES.join("|")}`;
    } else {
      status = statusRaw as LeadgenQuoteStatus;
    }
  }
  if (Object.keys(errors).length > 0 || quoteName === null || activity === null) {
    return { errors, value: null };
  }
  return { errors, value: { quote_name: quoteName, activity, verticals, status } };
}

// Rework M5 / §11D — "the default template seeds new funnels": the current
// default saved frame template's numeric id, or null. This is a CREATE-TIME
// seed (not a resolve-time fallback — "seeds" is creation vocabulary): a funnel
// captures the default AT CREATION, so a later "Set as default" swap never
// retroactively re-skins an existing funnel. Fail-safe: any read error (a
// pre-M5 money-path harness with no leadgen_frame_templates table) ⇒ null ⇒ the
// funnel is created with NO template, exactly as before.
//
// R2 D5 (contract §7 D5, owner ruling on A.1 #11-D/ADJ-B2): the per-quote
// override (leadgen_quote_default_template, migration 0055) now REPLACES the
// global is_default as this seed — checked FIRST when a quotePublicId is
// given — with the global is_default staying the cross-quote FALLBACK when
// the quote has no override row (or a pre-0055 schema has no such table yet).
async function resolveDefaultFrameTemplateId(db: D1Database, quotePublicId?: string): Promise<number | null> {
  if (quotePublicId !== undefined) {
    try {
      const perQuote = await db
        .prepare("SELECT frame_template_id FROM leadgen_quote_default_template WHERE quote_public_id = ? LIMIT 1")
        .bind(quotePublicId)
        .first<{ frame_template_id: number | null }>();
      if (perQuote !== null && perQuote.frame_template_id !== null && perQuote.frame_template_id !== undefined) {
        return perQuote.frame_template_id;
      }
    } catch {
      /* pre-0055 schema (no leadgen_quote_default_template table yet) — fall through to the global default */
    }
  }
  try {
    const row = await db
      .prepare("SELECT id FROM leadgen_frame_templates WHERE is_default = 1 LIMIT 1")
      .first<{ id: number }>();
    return row?.id ?? null;
  } catch {
    return null;
  }
}

export async function createQuoteHandler(c: AdminContext): Promise<Response> {
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);
  const { errors, value } = validateQuoteCreate(body);
  if (value === null) return c.json({ error: "Validation failed", fields: errors }, 400);

  const quotePublicId = mintPublicId("quote");
  const funnelPublicId = mintPublicId("funnel");
  const variantPublicId = mintPublicId("funnel_variant");
  const funnelName = trimmedString(body["funnel_name"]) ?? `${value.quote_name} — Funnel A`;

  // One atomic batch: quote → funnel (linked by the just-inserted quote's
  // public_id) → single active variant (linked by the funnel's public_id). This
  // core batch touches ONLY pre-rework columns, so it applies on any leadgen
  // schema (some money-path harnesses still replay only 0036–0044; theme_json is 0041: a new funnel is born on the newer engine).
  const [insertedQuote] = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(quotePublicId, value.quote_name, value.activity, JSON.stringify(value.verticals), storedQuoteStatus(value.status)),
    c.env.DB.prepare(
      `INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, theme_json)
       VALUES (?, (SELECT id FROM leadgen_quotes WHERE public_id = ?), ?, 'active', '{"engine":"dyn"}')`,
    ).bind(funnelPublicId, quotePublicId, funnelName),
    c.env.DB.prepare(
      `INSERT INTO leadgen_funnel_variants
         (public_id, funnel_id, variant_label, traffic_allocation_bp, funnel_design_id, status)
       VALUES (?, (SELECT id FROM leadgen_funnels WHERE public_id = ?), 'A', 10000, 'default', 'active')`,
    ).bind(variantPublicId, funnelPublicId),
  ]);
  // Rework M4 (§4.3-1/§4.3-7): the seed funnel is the board's first column
  // (display_order = 1) and the quote's default funnel — so a fresh single-funnel
  // quote is activatable (mirrors the 0049 backfill). Best-effort: a pre-rework
  // schema (no display_order / default_funnel_id column) rolls this back and the
  // quote is created without them (the old behavior), never failing the create.
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE leadgen_funnels SET display_order = 1 WHERE public_id = ?").bind(funnelPublicId),
      c.env.DB.prepare(
        "UPDATE leadgen_quotes SET default_funnel_id = (SELECT id FROM leadgen_funnels WHERE public_id = ?) WHERE public_id = ?",
      ).bind(funnelPublicId, quotePublicId),
    ]);
  } catch {
    /* pre-rework schema without the M4 columns — leave them unset */
  }

  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [insertedQuote!.meta.last_row_id], reason: "leadgen.quote.create" });
  const quote = await c.env.DB.prepare("SELECT * FROM leadgen_quotes WHERE public_id = ? LIMIT 1")
    .bind(quotePublicId)
    .first<LeadgenQuoteRow>();
  if (!quote) return c.json({ error: "Insert failed" }, 500);
  return c.json(await quoteDetailJson(c.env.DB, quote), 201);
}

export async function getQuoteHandler(c: AdminContext): Promise<Response> {
  const row = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  return c.json(await quoteDetailJson(c.env.DB, row));
}

export async function patchQuoteHandler(c: AdminContext): Promise<Response> {
  const existing = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const errors: FieldErrors = {};
  let quoteName = existing.quote_name;
  let activity = existing.activity;
  let verticalsJson = existing.verticals_json;
  let status: LeadgenQuoteStatus = existing.status;
  let touched = false;

  if (body["quote_name"] !== undefined) {
    const v = trimmedString(body["quote_name"]);
    if (v === null) errors["quote_name"] = "Funnel name cannot be empty";
    else { quoteName = v; touched = true; }
  }
  if (body["activity"] !== undefined) {
    const v = trimmedString(body["activity"]);
    if (v === null) errors["activity"] = "activity cannot be empty";
    else { activity = v; touched = true; }
  }
  if (body["verticals"] !== undefined || body["verticals_json"] !== undefined) {
    const v = parseStringArray(body["verticals"] ?? body["verticals_json"]);
    if (v.length === 0) errors["verticals"] = "At least one vertical is required";
    else { verticalsJson = JSON.stringify(v); touched = true; }
  }
  if (body["status"] !== undefined) {
    const s = body["status"];
    if (typeof s !== "string" || !(QUOTE_STATUSES as readonly string[]).includes(s)) {
      errors["status"] = `status must be one of ${QUOTE_STATUSES.join("|")}`;
    } else { status = s as LeadgenQuoteStatus; touched = true; }
  }
  // R2 D5 (contract §7 D5): PATCH is the vehicle for "Set as default" going
  // PER-QUOTE (the Templates tab writes/updates THIS quote's row in
  // leadgen_quote_default_template, migration 0055 — reusing this ALREADY-
  // routed endpoint rather than a new one; the global is_default stays the
  // cross-quote fallback, untouched). null clears the override (falls back
  // to the global default); an integer id must reference a real saved
  // template.
  let defaultTemplateAction: { kind: "none" } | { kind: "clear" } | { kind: "set"; frameTemplateId: number } = {
    kind: "none",
  };
  if (body["default_template_id"] !== undefined) {
    const parsed = asIntOrNull(body["default_template_id"]);
    if (parsed === INVALID) {
      errors["default_template_id"] = "default_template_id must be an integer id or null";
    } else if (parsed === null) {
      defaultTemplateAction = { kind: "clear" };
      touched = true;
    } else {
      const ex = await c.env.DB.prepare("SELECT id FROM leadgen_frame_templates WHERE id = ? LIMIT 1")
        .bind(parsed)
        .first<{ id: number }>();
      if (!ex) errors["default_template_id"] = describeMissingReference("Template");
      else { defaultTemplateAction = { kind: "set", frameTemplateId: parsed }; touched = true; }
    }
  }
  if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
  if (!touched) return c.json({ error: "No updatable fields provided" }, 400);

  // quote-status-labels (D2, 2 Dec 2026): archiving a quote that is still
  // turned on for a site is refused — archive alone never stops serving, so it
  // would hide a live funnel under "archived". Turn it off on its sites first.
  if (status === "archived" && existing.status !== "archived") {
    const sites = await liveSiteLabels(c.env.DB, existing.id);
    if (sites.length > 0) {
      return c.json(
        {
          error: `Can't archive ${existing.quote_name}. It's live on ${sites.join(", ")}. Turn it off there first (Activation tab), then archive it.`,
          live_sites: sites,
        },
        409,
      );
    }
  }
  status = storedQuoteStatus(status);
  // Slice 3.1e: a default template draws every funnel of the quote that has no template of its own (nor its version);
  // a change that would switch one's engine is refused.
  const refused = defaultTemplateAction.kind === "none" ? null : await engineSwitchRefusal(c.env, { quoteDefaultTemplates: [{
    quoteId: existing.id, templateId: defaultTemplateAction.kind === "set" ? defaultTemplateAction.frameTemplateId : null }] });
  if (refused) return c.json(refused, 409);

  let templateWrite: D1PreparedStatement | undefined;
  if (defaultTemplateAction.kind === "set") {
    templateWrite = c.env.DB.prepare(
      `INSERT INTO leadgen_quote_default_template (quote_public_id, frame_template_id) VALUES (?, ?)
       ON CONFLICT(quote_public_id) DO UPDATE SET frame_template_id = excluded.frame_template_id`,
    ).bind(existing.public_id, defaultTemplateAction.frameTemplateId);
  } else if (defaultTemplateAction.kind === "clear") {
    templateWrite = c.env.DB.prepare("DELETE FROM leadgen_quote_default_template WHERE quote_public_id = ?")
      .bind(existing.public_id);
  }

  const quoteWrite = c.env.DB.prepare(
    `UPDATE leadgen_quotes SET quote_name = ?, activity = ?, verticals_json = ?, ${body["status"] === undefined ? "" : "status = ?, "}updated_at = unixepoch()
     WHERE id = ?`,
  ).bind(quoteName, activity, verticalsJson, ...(body["status"] === undefined ? [] : [status]), existing.id);
  if (templateWrite) await c.env.DB.batch([templateWrite, quoteWrite]);
  else await quoteWrite.run();
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [existing.id], reason: "leadgen.quote.update" });
  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_quotes WHERE id = ? LIMIT 1")
    .bind(existing.id)
    .first<LeadgenQuoteRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  return c.json(await quoteDetailJson(c.env.DB, updated));
}

// Round-4 D-8 (lifecycle parity, row R4-38): "live history" for a Quote — any
// site activation row (leadgen_site_quotes) OR any row in the quote-level
// analytics mirror (leadgen_analytics_quote, 0037 — keyed by quote_public_id).
// ONE check feeds both the DELETE guard below and quoteUsageHandler's
// delete_eligibility, so the two can never disagree about "in use."
// An off row that only Draft made does not count: SITE_LINK_IS_HISTORY, read by the guard and the usage list.
interface QuoteLiveHistory {
  site_activations: number;
  analytics_rows: number;
}

async function quoteLiveHistory(db: D1Database, quote: LeadgenQuoteRow): Promise<QuoteLiveHistory> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM leadgen_site_quotes sq WHERE sq.quote_id = ? AND ${SITE_LINK_IS_HISTORY}) AS site_activations,
         (SELECT COUNT(*) FROM leadgen_analytics_quote WHERE quote_public_id = ?) AS analytics_rows`,
    )
    .bind(quote.id, quote.public_id)
    .first<{ site_activations: number; analytics_rows: number }>();
  return {
    // ?? not || (D1 rule) — a true 0 must survive.
    site_activations: Number(row?.site_activations ?? 0),
    analytics_rows: Number(row?.analytics_rows ?? 0),
  };
}

export async function deleteQuoteHandler(c: AdminContext): Promise<Response> {
  const row = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);
  // Round-4 D-8: DELETE stays archive-semantics (status flip), but a Quote
  // carrying live history is REFUSED outright — fail closed to Archive
  // (PATCH {status:'archived'} is already reachable + unrestricted, see
  // patchQuoteHandler's generic status merge) rather than silently
  // "deleting" a quote that real sites/traffic still reference.
  const history = await quoteLiveHistory(c.env.DB, row);
  if (history.site_activations > 0 || history.analytics_rows > 0) {
    return c.json(
      { error: "This funnel has live history — archive it instead", usage: history },
      409,
    );
  }
  await c.env.DB.prepare("UPDATE leadgen_quotes SET status = 'archived', updated_at = unixepoch() WHERE id = ?")
    .bind(row.id)
    .run();
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [row.id], reason: "leadgen.quote.delete" });
  return c.json({ ok: true, id: row.id, public_id: row.public_id, status: "archived" });
}

// ---------------------------------------------------------------------------
// GET /quotes/:id/usage (Round-4 A-2, row R4-38) — where-used, matching the
// offers usage response shape (offers-handlers.ts buildOfferUsageReport):
// {kinds:[{kind,count,items,warning_only}], delete_eligibility}. Both kinds
// are blocking (never warning_only) so `eligible` mirrors EXACTLY the
// condition deleteQuoteHandler enforces above.
// ---------------------------------------------------------------------------

interface QuoteUsageItem {
  id: string | number;
  public_id: string;
  name: string;
  link: string;
}
interface QuoteUsageKind {
  kind: string;
  count: number;
  items: QuoteUsageItem[];
  warning_only: boolean;
}

export async function quoteUsageHandler(c: AdminContext): Promise<Response> {
  const row = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (row === null) return c.json({ error: "Not Found" }, 404);

  const sites = await c.env.DB.prepare(
    `SELECT s.id AS id, s.id AS public_id, s.name AS name,
            '/admin/leadgen/quotes/' || ? || '/edit#activation' AS link
     FROM leadgen_site_quotes sq JOIN sites s ON s.id = sq.site_id
     WHERE sq.quote_id = ? AND ${SITE_LINK_IS_HISTORY} ORDER BY s.name`,
  )
    .bind(row.public_id, row.id)
    .all<QuoteUsageItem>();
  const siteItems = sites.results ?? [];

  const history = await quoteLiveHistory(c.env.DB, row);
  const kinds: QuoteUsageKind[] = [
    { kind: "site_activations", count: siteItems.length, items: siteItems, warning_only: false },
    {
      kind: "analytics_history",
      count: history.analytics_rows,
      items:
        history.analytics_rows > 0
          ? [{ id: 1, public_id: "", name: `${history.analytics_rows} analytics rows`, link: "" }]
          : [],
      warning_only: false,
    },
  ];
  const blocking = kinds.filter((k) => !k.warning_only && k.count > 0).map((k) => k.kind);
  return c.json({
    quote: { id: row.id, public_id: row.public_id, name: row.quote_name },
    usage: { kinds, delete_eligibility: { eligible: blocking.length === 0, blocking_kinds: blocking } },
  });
}

// ---------------------------------------------------------------------------
// POST /quotes/:id/duplicate (Round-4 A-2, row R4-02) — deep-copy the quote +
// every funnel's single ACTIVE variant's ordered sections/rules (the SAME clone
// shape forkVariantHandler already uses for one variant, looped over the whole
// quote tree, plus the funnel's own frame_config_json/theme_json/display_order/
// frame_template_id — a "coherent, publishable draft quote" needs its visual
// template + board order, not just section order) + the quote-scoped routing
// rules (Rework M3), with target_funnel_id + default_funnel_id remapped to the
// CLONE's funnels. NEVER copied: site activations, analytics/attempt history,
// A/B tests. Rework M1 (§4.3-10): with no running test a funnel has exactly ONE
// active variant, so the clone copies that single active variant per funnel
// (traffic_allocation_bp reset to 10000 — the full-traffic single variant); a
// source funnel mid-test (>1 active) copies only its active arms' content, but
// the copy is a fresh no-test draft (ab_test_id NULL; A/B is re-created on the
// copy intentionally, the SAME "never copied" discipline duplicateOfferHandler
// documents for analytics/cap-counters/test-results).
// ---------------------------------------------------------------------------

interface QuoteDuplicateCounts {
  funnels: number;
  variants: number;
  sections: number;
  rules: number;
  // Rework M3: the quote-scoped routing rules copied (distinct from `rules`,
  // which counts the per-variant auction-domain leadgen_funnel_rules).
  routing_rules: number;
}

// ---------------------------------------------------------------------------
// Round-4 P4b fix round (conductor ruling, consolidated commit): the v2
// envelope (rule_name/status/match_mode/checkpoint_page/target_funnel_
// variant_id/value_multiplier/redirect_pct) is now UNCONDITIONAL — every rule
// type gets the full migration-0043/0044 column set (the reference's table
// shows names+statuses on every row, not just route_funnel_variant). This
// REVERSES the prior round's route_funnel_variant-only scoping: that scoping
// existed only because 6 non-owned vitest files hardcoded a pre-0043/0044
// migration replay list; the conductor has since granted the one-line fix to
// each of those 6 files (0043 + 0044 added — verified clean replay), so the
// schema landmine this worked around no longer exists.
// `variantIdSql`/`variantIdBindValue` are either a direct "?" + numeric id
// (putVariantHandler, forkVariantHandler — both write into an id that is
// already resolved/known) or a "(SELECT id FROM leadgen_funnel_variants
// WHERE public_id = ?)" subquery + a public id (duplicateQuoteHandler, whose
// new variant row is minted in the SAME batch). `targetVariantIdSql`/
// `targetVariantIdBindValue` default to a direct bind of the ALREADY-
// resolved target_funnel_variant_id; duplicateQuoteHandler overrides both
// with its OWN remap subquery (a cloned quote's target must point at the
// CLONE's variant, not the original's).
// ---------------------------------------------------------------------------
interface RuleInsertRow {
  publicId: string;
  ruleType: string;
  conditionsJson: string;
  conditionsHash: string;
  targetOfferId: number | null;
  targetSectionId: number | null;
  redirectUrl: string | null;
  redirectAllowlisted: number;
  priority: number;
  enabled: number;
  targetFunnelVariantId: number | null;
  valueMultiplier: number | null;
  checkpointPage: number | null;
  matchMode: string | null;
  ruleName: string | null;
  status: string;
  redirectPct: number | null;
  // F11 (0066) — optional: absent/null on every rule that is not an "After
  // the offer is shown" redirect.
  redirectShowSeconds?: number | null;
  redirectDisplay?: string | null;
}
function insertRuleStatement(
  db: D1Database,
  variantIdSql: string,
  variantIdBindValue: number | string,
  r: RuleInsertRow,
  targetVariantIdSql = "?",
  targetVariantIdBindValue: number | string | null = r.targetFunnelVariantId,
): D1PreparedStatement {
  // F11 (0066): the two "After the offer is shown" columns are written only
  // when the rule carries a value, so every other rule's INSERT is the same
  // statement as before and a database without 0066 keeps saving them.
  const redirectAfter =
    (r.redirectShowSeconds ?? null) !== null || (r.redirectDisplay ?? null) !== null;
  const afterCols = redirectAfter ? ", redirect_show_seconds, redirect_display" : "";
  const afterMarks = redirectAfter ? ", ?, ?" : "";
  const afterBinds = redirectAfter ? [r.redirectShowSeconds ?? null, r.redirectDisplay ?? null] : [];
  return db
    .prepare(
      `INSERT INTO leadgen_funnel_rules
         (public_id, variant_id, rule_type, conditions_json, conditions_hash, target_offer_id, target_section_id,
          redirect_url, redirect_url_allowlisted, priority, enabled,
          target_funnel_variant_id, value_multiplier, checkpoint_page, match_mode, rule_name, status, redirect_pct${afterCols})
       VALUES (?, ${variantIdSql}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${targetVariantIdSql}, ?, ?, ?, ?, ?, ?${afterMarks})`,
    )
    .bind(
      r.publicId, variantIdBindValue, r.ruleType, r.conditionsJson, r.conditionsHash, r.targetOfferId, r.targetSectionId,
      r.redirectUrl, r.redirectAllowlisted, r.priority, r.enabled,
      targetVariantIdBindValue, r.valueMultiplier, r.checkpointPage, r.matchMode, r.ruleName, r.status, r.redirectPct,
      ...afterBinds,
    );
}

export async function duplicateQuoteHandler(c: AdminContext): Promise<Response> {
  const src = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (src === null) return c.json({ error: "Not Found" }, 404);

  const body = (await readJsonBody(c)) ?? {};
  const rawName = trimmedString(body["quote_name"] ?? body["name"]);
  if (body.copy_sections !== undefined && typeof body.copy_sections !== "boolean") {
    return c.json({ error: "Validation failed", fields: { copy_sections: "Copy the screens too must be true or false." } }, 400);
  }
  const copySections = body.copy_sections === true;
  const name = rawName ?? `${src.quote_name} ${copySections ? "(copy, own screens)" : "(copy)"}`;
  return retryCloneIdConflict(c, () => copyQuote(c, src, name, copySections));
}

// Duplication inserts the source theme_json verbatim. Check every copy before starting the batch.
function checkCopiedTheme(c: AdminContext, funnel: LeadgenFunnelRow): Response | undefined {
  if (funnel.theme_json == null) return;
  const problems = carriedThemeProblems(parseJsonColumn(funnel.theme_json));
  // Both duplicate actions display error without reading problems.
  if (problems.length) return c.json({ error: problems.map(p => p.message).join(" "), problems }, 400);
}

async function copyQuote(c: AdminContext, src: LeadgenQuoteRow, name: string, copySections: boolean): Promise<Response> {
  ensureDynamicRegistered();
  const [funnels, sharedPages, settingsTable] = await Promise.all([
    readQuoteFunnels(c.env.DB, src.id),
    copySections ? loadSharedPages(c.env.DB, src.id) : [],
    c.env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .bind("leadgen_dyn_quote_settings").first(),
  ]);
  for (const funnel of funnels) {
    const refusal = checkCopiedTheme(c, funnel);
    if (refusal) return refusal;
  }
  const sources = await Promise.all(funnels.map(async funnel => {
    const rows = await readActiveFunnelVariants(c.env.DB, funnel.id);
    const variants = await Promise.all(rows.map(async variant => ({
      variant, pages: await loadVariantPages(c.env.DB, variant.id),
    })));
    return { funnel, variants };
  }));
  const newQuotePublicId = mintPublicId("quote");
  const toQuoteId = dynCloneSteps().some(step => step.onQuoteCopy) ? await nextCloneId(c.env.DB, "leadgen_quotes") : null;
  // §7.3-style one transaction (offers duplicate idiom): the quote AND every
  // funnel/variant/section/rule land in ONE batch via public_id subqueries —
  // a mid-batch failure rolls the WHOLE clone back, never a half-cloned quote.
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status)
       VALUES (` + CLONE_PUBLIC_ID_SQL + `, ?, ?, ?, 'draft')`,
    ).bind(newQuotePublicId, toQuoteId, "leadgen_quotes", name, src.activity, src.verticals_json),
  ];

  const counts: QuoteDuplicateCounts = { funnels: 0, variants: 0, sections: 0, rules: 0, routing_rules: 0 };
  const sectionIdMap = new Map<number, number>();
  if (copySections) {
    const sectionIds = new Set<number>();
    const variantPages = sources.flatMap(({ variants }) => variants.flatMap(({ pages }) => pages));
    for (const page of [...variantPages, ...sharedPages]) {
      for (const slot of page.slots) {
        for (const { section } of slot.candidates) sectionIds.add(section.id);
        for (const allocation of slot.ab_allocations ?? []) sectionIds.add(allocation.section_id);
        if (slot.rules) {
          for (const entry of slot.rules.cases) sectionIds.add(entry.section_id);
          sectionIds.add(slot.rules.default_section_id);
        }
      }
    }
    // A rule-only pop-up has no placement, but its clone still needs an entry in sectionIdMap.
    const areas = dynQuoteAreas().filter(def => def.sections);
    if (settingsTable && areas.length > 0) {
      const settings = await c.env.DB.prepare(`SELECT area, json FROM leadgen_dyn_quote_settings
        WHERE quote_id = ? AND area IN (SELECT value FROM json_each(?))`)
        .bind(src.id, JSON.stringify(areas.map(def => def.area))).all<{ area: string; json: string }>();
      const byArea = new Map(settings.results.map(row => [row.area, row.json]));
      const publicIds = new Set<string>();
      for (const def of areas) {
        const value = parseDynamicJson(byArea.get(def.area));
        if (value === undefined) continue;
        const projected = def.project(value);
        if (!hasPublicDynamicValue(projected)) continue;
        for (const publicId of def.sections?.(projected) ?? []) publicIds.add(publicId);
      }
      if (publicIds.size > 0) {
        const referenced = await c.env.DB.prepare(`SELECT s.id FROM json_each(?) ref
          JOIN leadgen_sections s ON s.public_id = ref.value
          WHERE s.display_mode = 'popup' AND s.status = 'active' ORDER BY ref.key`)
          .bind(JSON.stringify([...publicIds])).all<{ id: number }>();
        for (const { id } of referenced.results) sectionIds.add(id);
      }
    }
    // Copy the stored rows, including settings an older page projection can omit.
    const [firstId, sections] = await Promise.all([
      nextCloneId(c.env.DB, "leadgen_sections"),
      c.env.DB.prepare(`SELECT s.* FROM json_each(?) ref JOIN leadgen_sections s ON s.id = ref.value
        ORDER BY ref.key`).bind(JSON.stringify([...sectionIds])).all<LeadgenSectionRow>(),
    ]);
    if (sections.results.length !== sectionIds.size) {
      return c.json({ error: "A screen referenced by a page no longer exists. Check the page before copying its screens." }, 409);
    }
    const copies = await Promise.all(sections.results.map((section, index) => {
      const toSectionId = firstId + index;
      sectionIdMap.set(section.id, toSectionId);
      return prepareSectionDuplicate(c.env.DB, section, toSectionId);
    }));
    for (const copy of copies) statements.push(...copy.statements);
    const shared = pushPageCloneStatements(c.env.DB, statements, newQuotePublicId, sharedPages, sectionIdMap, "quote");
    counts.sections += shared.candidates;
  }

  // Rework M3/M4: source funnel id -> clone's new funnel public id (for the
  // routing-rule target_funnel_id remap + the default_funnel_id remap below).
  const newFunnelPublicIds = new Map<number, string>();
  for (const { funnel, variants } of sources) {
    const newFunnelPublicId = mintPublicId("funnel");
    newFunnelPublicIds.set(funnel.id, newFunnelPublicId);
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, frame_config_json, theme_json, display_order, frame_template_id)
         VALUES (?, (SELECT id FROM leadgen_quotes WHERE public_id = ?), ?, 'active', ?, ?, ?, ?)`,
      ).bind(
        newFunnelPublicId, newQuotePublicId, funnel.funnel_name, funnel.frame_config_json, funnel.theme_json,
        funnel.display_order, funnel.frame_template_id,
      ),
    );
    counts.funnels += 1;

    // Rework M1 (§4.3-10): copy the funnel's ACTIVE variant(s) — with no running
    // test that is exactly one (no is_control axis). A/B tests are never copied,
    // so the clone is a fresh no-test draft. Pre-mint each clone's public id
    // BEFORE any INSERT so a rule targeting a SIBLING variant of this SAME funnel
    // remaps regardless of loop order.
    const newControlVariantPublicIds = new Map<number, string>();
    for (const { variant } of variants) {
      newControlVariantPublicIds.set(variant.id, mintPublicId("funnel_variant"));
    }
    for (const { variant, pages } of variants) {
      const newVariantPublicId = newControlVariantPublicIds.get(variant.id)!;
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO leadgen_funnel_variants
             (public_id, funnel_id, ab_test_id, variant_label, traffic_allocation_bp, funnel_design_id,
              auction_id, lander_enabled, lander_headline, lander_subheadline, lander_body_json,
              lander_hero_media_id, lander_hero_media_url, lander_cta_json, content_version, status,
              frame_overrides_json, frame_template_id)
           VALUES (?, (SELECT id FROM leadgen_funnels WHERE public_id = ?), NULL, ?, 10000, ?, ?, ?, ?, ?, ?,
                   ?, ?, ?, 1, 'active', ?, ?)`,
        ).bind(
          newVariantPublicId, newFunnelPublicId, variant.variant_label,
          variant.funnel_design_id, variant.auction_id, variant.lander_enabled,
          variant.lander_headline, variant.lander_subheadline, variant.lander_body_json,
          variant.lander_hero_media_id, variant.lander_hero_media_url, variant.lander_cta_json,
          variant.frame_overrides_json, variant.frame_template_id,
        ),
      );
      counts.variants += 1;

      // Round-4 P3a review round (minor-3): clone the source variant's REAL
      // page/slot structure (fresh ids, rules/allocations preserved,
      // slot_revision reset to 0) instead of bare variant-section rows --
      // the OLD loop here (readVariantSections + a flat INSERT) silently
      // flattened any A/B or ruled slot into sequential mandatory pages.
      // `counts.sections` keeps its EXISTING response meaning (one count
      // per cloned candidate/variant-section row, not per page/slot).
      const cloneCounts = pushPageCloneStatements(c.env.DB, statements, newVariantPublicId, pages, sectionIdMap);
      counts.sections += cloneCounts.candidates;

      const rules = await readVariantRules(c.env.DB, variant.id);
      for (const r of rules) {
        // Round-4 P4b: a route_funnel_variant target is remapped to the
        // clone's new public id ONLY when the target was itself one of this
        // funnel's cloned CONTROL variants; a target on a non-control sibling
        // (the common case -- adversarial-review finding 4 clones ONLY the
        // control arm) has no clone to point at, so it is dropped to NULL
        // rather than carry the WRONG (foreign/original-quote) internal id.
        // The impossible-sentinel public_id ('') makes the subquery resolve
        // to NULL uniformly -- no conditional SQL text/bind-arity needed.
        const remappedTargetPublicId =
          r.target_funnel_variant_id !== null
            ? (newControlVariantPublicIds.get(r.target_funnel_variant_id) ?? "")
            : "";
        statements.push(
          insertRuleStatement(
            c.env.DB,
            "(SELECT id FROM leadgen_funnel_variants WHERE public_id = ?)",
            newVariantPublicId,
            {
              publicId: mintPublicId("funnel_rule"),
              ruleType: r.rule_type,
              conditionsJson: r.conditions_json,
              conditionsHash: r.conditions_hash,
              targetOfferId: r.target_offer_id,
              targetSectionId: r.target_section_id === null ? null : sectionIdMap.get(r.target_section_id) ?? r.target_section_id,
              redirectUrl: r.redirect_url,
              redirectAllowlisted: r.redirect_url_allowlisted,
              priority: r.priority,
              enabled: r.enabled,
              targetFunnelVariantId: r.target_funnel_variant_id,
              valueMultiplier: r.value_multiplier,
              checkpointPage: r.checkpoint_page,
              matchMode: r.match_mode,
              ruleName: r.rule_name,
              status: r.status,
              redirectPct: r.redirect_pct,
              redirectShowSeconds: r.redirect_show_seconds ?? null,
              redirectDisplay: r.redirect_display ?? null,
            },
            "(SELECT id FROM leadgen_funnel_variants WHERE public_id = ?)",
            remappedTargetPublicId,
          ),
        );
        counts.rules += 1;
      }
    }
  }

  // Rework M3: copy the quote-scoped routing rules, remapping target_funnel_id
  // to the CLONE's funnel (impossible-sentinel '' → NULL when absent/undeivable,
  // the same idiom the variant-target remap uses). target_offer_id + redirect_url
  // are carried AS-IS (offers/URLs are shared entities, not cloned). feed_name +
  // multiplier + redirect_pct + force_offer_id + conditions + priority + status
  // all preserved.
  const srcRoutingRules = await readQuoteRoutingRules(c.env.DB, src.id);
  for (const rr of srcRoutingRules) {
    const remappedFunnelPublicId =
      rr.target_funnel_id !== null ? (newFunnelPublicIds.get(rr.target_funnel_id) ?? "") : "";
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO leadgen_quote_routing_rules
           (public_id, quote_id, rule_name, priority, status, match_mode, conditions_json, conditions_hash,
            checkpoint_page, target_funnel_id, feed_name, value_multiplier, redirect_pct, target_offer_id,
            redirect_url, redirect_url_allowlisted, force_offer_id)
         VALUES (?, (SELECT id FROM leadgen_quotes WHERE public_id = ?), ?, ?, ?, ?, ?, ?, ?,
                 (SELECT id FROM leadgen_funnels WHERE public_id = ?), ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        mintPublicId("quote_routing_rule"), newQuotePublicId, rr.rule_name, rr.priority, rr.status, rr.match_mode,
        rr.conditions_json, rr.conditions_hash, rr.checkpoint_page, remappedFunnelPublicId, rr.feed_name,
        rr.value_multiplier, rr.redirect_pct, rr.target_offer_id, rr.redirect_url, rr.redirect_url_allowlisted,
        rr.force_offer_id ?? null,
      ),
    );
    counts.routing_rules += 1;
  }

  // Rework M4: remap the clone's default_funnel_id to the clone of the source's
  // default funnel (NULL when the source had none, or its default funnel was
  // not among the cloned funnels — defensive).
  const defaultFunnelClonePublicId =
    src.default_funnel_id !== null ? (newFunnelPublicIds.get(src.default_funnel_id) ?? "") : "";
  statements.push(
    c.env.DB.prepare(
      `UPDATE leadgen_quotes SET default_funnel_id = (SELECT id FROM leadgen_funnels WHERE public_id = ?)
       WHERE public_id = ?`,
    ).bind(defaultFunnelClonePublicId, newQuotePublicId),
  );

  // On a pre-0084 database there are no settings to copy. On a migrated
  // database the INSERT reads all areas in the transaction, even for a quote
  // that shares its sections or has no registered lane hooks.
  if (settingsTable) {
    statements.push(c.env.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
      SELECT (SELECT id FROM leadgen_quotes WHERE public_id = ?), area, json, updated_at
      FROM leadgen_dyn_quote_settings WHERE quote_id = ?`).bind(newQuotePublicId, src.id));
  }
  if (toQuoteId !== null) {
    for (const step of dynCloneSteps()) {
      if (step.onQuoteCopy) statements.push(...await step.onQuoteCopy(c.env.DB, { fromQuoteId: src.id, toQuoteId, sectionIdMap }));
    }
  }

  const [insertedQuote] = await c.env.DB.batch(statements);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [insertedQuote!.meta.last_row_id], reason: "leadgen.quote.duplicate" });
  const dup = await c.env.DB.prepare("SELECT * FROM leadgen_quotes WHERE public_id = ? LIMIT 1")
    .bind(newQuotePublicId)
    .first<LeadgenQuoteRow>();
  if (!dup) return c.json({ error: "Duplicate failed" }, 500);
  return c.json(
    {
      ...(await quoteDetailJson(c.env.DB, dup)),
      duplicated_from: { id: src.id, public_id: src.public_id, name: src.quote_name },
      copied: counts,
      not_copied: ["site_activations", "analytics", "ab_tests", "ab_variants"],
    },
    201,
  );
}

// ---------------------------------------------------------------------------
// Funnels under a Quote (§6.2 / §15.1) — GET/POST /quotes/:id/funnels;
// GET/PATCH/DELETE /funnels/:id
// ---------------------------------------------------------------------------

export async function listQuoteFunnelsHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const funnels = await readQuoteFunnels(c.env.DB, quote.id);
  const items: Record<string, unknown>[] = [];
  for (const f of funnels) {
    const variants = await readFunnelVariants(c.env.DB, f.id);
    items.push({ ...funnelRowToApi(f), variants: variants.map(variantRowToApi) });
  }
  return c.json({ items });
}

// Create a stable Funnel (lgf_) under the Quote + its control Variant (lgn_).
export async function createQuoteFunnelHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  const funnelName = trimmedString(body["funnel_name"]);
  if (funnelName === null) return c.json({ error: "Validation failed", fields: { funnel_name: "funnel_name is required" } }, 400);

  const funnelPublicId = mintPublicId("funnel");
  const variantPublicId = mintPublicId("funnel_variant");
  // Rework M5 / §11D: the current is_default template SEEDS this new funnel
  // (create-time). null when no default set / pre-M5 schema ⇒ frame_template_id
  // stays null (the pre-rework behavior). The variant stays NULL (inherits the
  // funnel's template per M5 effectiveFrame: variant.ftid ?? funnel.ftid).
  const defaultTemplateId = await resolveDefaultFrameTemplateId(c.env.DB, quote.public_id);
  // Rework M4 (§4.3-1): funnels are unlimited; a new funnel appends to the board
  // (display_order = MAX+1). Rework M1: seed its single active variant (label 'A'). Born on the newer engine, as in createQuoteHandler.
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, display_order, frame_template_id, theme_json)
       VALUES (?, ?, ?, 'active', (SELECT COALESCE(MAX(display_order), 0) + 1 FROM leadgen_funnels WHERE quote_id = ?), ?, '{"engine":"dyn"}')`,
    ).bind(funnelPublicId, quote.id, funnelName, quote.id, defaultTemplateId),
    c.env.DB.prepare(
      `INSERT INTO leadgen_funnel_variants
         (public_id, funnel_id, variant_label, traffic_allocation_bp, funnel_design_id, status)
       VALUES (?, (SELECT id FROM leadgen_funnels WHERE public_id = ?), 'A', 10000, 'default', 'active')`,
    ).bind(variantPublicId, funnelPublicId),
  ]);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [quote.id], reason: "leadgen.funnel.create" });
  const funnel = await c.env.DB.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ? LIMIT 1")
    .bind(funnelPublicId)
    .first<LeadgenFunnelRow>();
  if (!funnel) return c.json({ error: "Insert failed" }, 500);
  const variants = await readFunnelVariants(c.env.DB, funnel.id);
  return c.json({ ...funnelRowToApi(funnel), variants: variants.map(variantRowToApi) }, 201);
}

export async function getFunnelHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const [variants, liveSites] = await Promise.all([
    readFunnelVariants(c.env.DB, funnel.id),
    c.req.query("live_sites") === "1" ? liveSiteLabels(c.env.DB, funnel.quote_id, funnel.id) : undefined,
  ]);
  return c.json({ ...funnelRowToApi(funnel), variants: variants.map(variantRowToApi),
    ...(liveSites !== undefined && { live_sites: liveSites }) });
}

// `read` = per field sent, what the window had read. The same field stored anew by another window (and not as this save
// wants it) refuses the save; a change of another field never does. Each side is compared as it is stored.
function changedElsewhere(read: Record<string, unknown>, fields: readonly (readonly [field: string, was: unknown, stored: unknown, next: unknown])[]): boolean {
  return fields.some(([field, was, stored, next]) => read[field] !== undefined && was !== stored && next !== stored);
}

// The row's own number, as the window had read it in `read`. It moves up at every write, so a late save doesn't fit again
// when a field was changed and set back. `moved` tells the page: none of its own fields, read again and send once more.
function numberMoved(read: Record<string, unknown>, field: "content_version" | "updated_at", stored: number): boolean {
  return typeof read[field] === "number" && read[field] !== stored;
}

export async function patchFunnelHandler(c: AdminContext): Promise<Response> {
  const existing = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  let funnelName = existing.funnel_name;
  let status = existing.status;
  // 0064: the funnel's Facebook (Meta) pixel id (owner 2026-10-08, R2 —
  // PageView / Lead / AddToCart from the funnel's pages). Same digits rule as
  // the Offer's dataset id; "" / null clears it.
  const priorPixel = typeof existing.meta_pixel_id === "string" ? existing.meta_pixel_id : null;
  let metaPixelId: string | null = priorPixel;
  // 0094 (#13): the Google reCAPTCHA bot check switch, off by default.
  const priorBotCheck = existing.bot_check === 1 ? 1 : 0;
  let botCheck: number = priorBotCheck;
  // 0095 (#14): "Show earlier answers in later boxes" — 1 only for the stored 1.
  const priorShow = existing.show_prior_answers === 1 ? 1 : 0;
  let showPrior = priorShow;
  let touched = false;
  const errors: FieldErrors = {};
  if (body["funnel_name"] !== undefined) {
    const v = trimmedString(body["funnel_name"]);
    if (v === null) errors["funnel_name"] = "funnel_name cannot be empty";
    else { funnelName = v; touched = true; }
  }
  if (body["status"] !== undefined) {
    const s = body["status"];
    if (typeof s !== "string" || !(QUOTE_STATUSES as readonly string[]).includes(s)) {
      errors["status"] = `status must be one of ${QUOTE_STATUSES.join("|")}`;
    } else { status = s as LeadgenQuoteStatus; touched = true; }
  }
  if (body["meta_pixel_id"] !== undefined) {
    const v = body["meta_pixel_id"];
    const id = v === null ? "" : typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : null;
    if (id === null || (id !== "" && !CLICKOUT_META_DATASET_RE.test(id))) {
      errors["meta_pixel_id"] = "Facebook pixel ID must be the number shown in Meta Events Manager";
    } else { metaPixelId = id === "" ? null : id; touched = true; }
  }
  if (body["bot_check"] !== undefined) {
    const v = body["bot_check"];
    if (v === true || v === 1) { botCheck = 1; touched = true; }
    else if (v === false || v === 0) { botCheck = 0; touched = true; }
    else errors["bot_check"] = "bot_check must be true or false";
  }
  if (body["show_prior_answers"] !== undefined) {
    const v = body["show_prior_answers"];
    if (v === true || v === 1) { showPrior = 1; touched = true; }
    else if (v === false || v === 0) { showPrior = 0; touched = true; }
    else errors["show_prior_answers"] = "Show earlier answers must be on or off";
  }
  if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
  if (!touched) return c.json({ error: "No updatable fields provided" }, 400);
  const read = isRecord(body["read"]) ? body["read"] : {};
  if (changedElsewhere(read, [
    ["meta_pixel_id", trimmedString(read["meta_pixel_id"]), priorPixel, metaPixelId],
    ["bot_check", asToggle(read["bot_check"]) ? 1 : 0, priorBotCheck, botCheck],
    ["show_prior_answers", asToggle(read["show_prior_answers"]) ? 1 : 0, priorShow, showPrior],
  ])) return staleRecord(c);
  if (numberMoved(read, "updated_at", existing.updated_at)) return staleRecord(c, { moved: true });
  // INT-F12a (owner: "saving without a change never changes a live page"): a
  // save that repeats the stored values writes nothing and purges nothing.
  if (funnelName === existing.funnel_name && status === existing.status && metaPixelId === priorPixel && botCheck === priorBotCheck && showPrior === priorShow) {
    const variants = await readFunnelVariants(c.env.DB, existing.id);
    return c.json({ ...funnelRowToApi(existing), name_tag: await recordTag(funnelName), variants: variants.map(variantRowToApi) });
  }
  // Only a sent name is compared and written; the whole save hangs on the name read above.
  const renames = body["funnel_name"] !== undefined;
  const guarded = renames && await guardRecord(c, existing.funnel_name);
  if (guarded instanceof Response) return guarded;
  // Slice 3.1c: a save that would switch the funnel's engine is refused.
  const refused = await engineSwitchRefusal(c.env, { funnels: [rowAfterSave(existing, { funnel_name: funnelName, status,
    meta_pixel_id: metaPixelId, bot_check: botCheck, show_prior_answers: showPrior })] });
  if (refused) return c.json(refused, 409);

  const nameRead = guarded ? [existing.funnel_name] : [];
  const where = `WHERE id = ?${guarded ? " AND funnel_name = ?" : ""}`;
  const funnelWrite = c.env.DB.prepare(
    `UPDATE leadgen_funnels SET ${renames ? "funnel_name = ?, " : ""}${body["status"] === undefined ? "" : "status = ?, "}updated_at = MAX(updated_at + 1, unixepoch()) ${where}`,
  ).bind(...(renames ? [funnelName] : []), ...(body["status"] === undefined ? [] : [status]), existing.id, ...nameRead); // a rename never writes back a status read earlier
  let written: D1Result | undefined;
  if (metaPixelId !== priorPixel || botCheck !== priorBotCheck || showPrior !== priorShow) {
    // Publish the shell's pixel / bot check / the setting and its legacy cache version together.
    // The name goes last: until then every write still finds the name it asks for.
    // First of all: a field stored anew since the read above fails the whole batch (no value = NOT NULL), then it is read again.
    const held: (readonly [field: string, stored: string | number | null])[] = ([["meta_pixel_id", existing.meta_pixel_id ?? null], ["bot_check", existing.bot_check ?? null],
      ["show_prior_answers", existing.show_prior_answers ?? null]] as const).filter(([field]) => body[field] !== undefined && read[field] !== undefined);
    if (typeof read["updated_at"] === "number") held.push(["updated_at", existing.updated_at]);
    const batch = [
      ...(held.length > 0
        ? [c.env.DB.prepare(`UPDATE leadgen_funnels SET status = CASE WHEN ${held.map(([field]) => `${field} IS ?`).join(" AND ")} THEN status END WHERE id = ?`)
          .bind(...held.map(([, value]) => value), existing.id)] : []),
      ...(metaPixelId !== priorPixel
        ? [c.env.DB.prepare(`UPDATE leadgen_funnels SET meta_pixel_id = ? ${where}`).bind(metaPixelId, existing.id, ...nameRead)] : []),
      ...(botCheck !== priorBotCheck
        ? [c.env.DB.prepare(`UPDATE leadgen_funnels SET bot_check = ? ${where}`).bind(botCheck, existing.id, ...nameRead)] : []),
      ...(showPrior !== priorShow
        ? [c.env.DB.prepare(`UPDATE leadgen_funnels SET show_prior_answers = ? ${where}`).bind(showPrior, existing.id, ...nameRead)] : []),
      activeVariantVersionBump(c.env.DB, [existing.id], guarded ? existing.funnel_name : undefined),
      funnelWrite,
    ];
    try {
      written = (await c.env.DB.batch(batch)).at(-1);
    } catch (error) {
      if (held.length === 0 || !/NOT NULL constraint failed: leadgen_funnels\.status\b/.test(String(error))) throw error;
      return patchFunnelHandler(c);
    }
  } else {
    written = await funnelWrite.run();
  }
  if (guarded && !written?.meta?.changes) return staleRecord(c);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [existing.quote_id], reason: "leadgen.funnel.update" });
  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_funnels WHERE id = ? LIMIT 1")
    .bind(existing.id)
    .first<LeadgenFunnelRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  const variants = await readFunnelVariants(c.env.DB, updated.id);
  return c.json({ ...funnelRowToApi(updated), name_tag: await recordTag(funnelName), variants: variants.map(variantRowToApi) });
}

// Appendix A-5 (verbatim, asserted in CI): funnel-delete guard messages.
const A5_DELETE_DEFAULT_FUNNEL = (funnel: string): string =>
  `Can't delete '${funnel}': it is the default funnel.`;
const A5_DELETE_RULE_TARGET = (funnel: string, rule: string): string =>
  `Can't delete '${funnel}': it is the target of rule '${rule}'.`;

const DELETE_RUNNING_TEST = (funnel: string, test: string): string =>
  `Can't delete '${funnel}': its A/B test '${test}' is running. Stop the test first.`;

// DELETE /funnels/:id — §4.3-14 delete guards + a real cascade. A funnel cannot
// be deleted while it is the quote's default OR the target of any ENABLED
// (status='active') quote routing rule; the 409 names EVERY blocker with the
// Appendix A-5 strings verbatim. When allowed, the funnel + its variants/pages/
// slots/sections/rules/tests are deleted EXPLICITLY (D1 runs FK OFF, so the
// declared ON DELETE CASCADE does not fire in production — sections-handlers
// documents this; explicit deletes are the deterministic path). Any DISABLED
// routing rule still pointing at the funnel has its target_funnel_id nulled so
// no dangling reference remains.
export async function deleteFunnelHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const quote = await c.env.DB.prepare("SELECT * FROM leadgen_quotes WHERE id = ? LIMIT 1")
    .bind(funnel.quote_id)
    .first<LeadgenQuoteRow>();

  const blockers: string[] = [];
  // T133: the same, by code: the newer editor writes its own lines from these.
  const reasons: Array<{ code: "default" | "rule" | "test"; rule?: string }> = [];
  if (quote?.default_funnel_id === funnel.id) {
    reasons.push({ code: "default" });
    blockers.push(A5_DELETE_DEFAULT_FUNNEL(funnel.funnel_name));
  }
  const targeting = await c.env.DB.prepare(
    "SELECT rule_name FROM leadgen_quote_routing_rules WHERE target_funnel_id = ? AND status = 'active' ORDER BY priority ASC, id ASC",
  )
    .bind(funnel.id)
    .all<{ rule_name: string }>();
  for (const r of targeting.results ?? []) {
    blockers.push(A5_DELETE_RULE_TARGET(funnel.funnel_name, r.rule_name));
    reasons.push({ code: "rule", rule: r.rule_name });
  }
  const test = await c.env.DB.prepare("SELECT name FROM leadgen_funnel_ab_tests WHERE funnel_id = ? AND status = 'running' LIMIT 1")
    .bind(funnel.id)
    .first<{ name: string }>();
  if (test) {
    blockers.push(DELETE_RUNNING_TEST(funnel.funnel_name, test.name));
    reasons.push({ code: "test" });
  }
  // Without a working default the visitor page serves the first active funnel, so that one is switched on too.
  if (quote && blockers.length === 0) {
    const live = await c.env.DB.prepare("SELECT 1 FROM leadgen_site_quotes WHERE quote_id = ? AND enabled = 1 LIMIT 1").bind(quote.id).first();
    const served = live && selectQuoteEntryFunnel(await getActiveFunnelsForQuote(c.env.DB, quote.id), quote.default_funnel_id, null);
    if (served && served.funnel.id === funnel.id) {
      reasons.push({ code: "default" });
      blockers.push(`Can't delete '${funnel.funnel_name}': visitors get it now, because ${quote.default_funnel_id == null ? "no default funnel is set" : "the default funnel isn't active"}. Set another funnel as default first.`);
    }
  }
  if (blockers.length > 0) {
    return c.json({ error: "funnel_delete_blocked", funnel: funnel.public_id, blockers, reasons }, 409);
  }

  // Allowed → explicit cascade (children first; each DELETE's subquery must
  // still resolve, so page_slots/variant_sections precede pages/variants).
  const vsub = "(SELECT id FROM leadgen_funnel_variants WHERE funnel_id = ?)";
  const psub = `(SELECT id FROM leadgen_funnel_pages WHERE variant_id IN ${vsub})`;
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM leadgen_funnel_page_slots WHERE page_id IN ${psub}`).bind(funnel.id),
    c.env.DB.prepare(`DELETE FROM leadgen_funnel_variant_sections WHERE variant_id IN ${vsub}`).bind(funnel.id),
    c.env.DB.prepare(`DELETE FROM leadgen_funnel_pages WHERE variant_id IN ${vsub}`).bind(funnel.id),
    c.env.DB.prepare(`DELETE FROM leadgen_funnel_rules WHERE variant_id IN ${vsub}`).bind(funnel.id),
    c.env.DB.prepare("DELETE FROM leadgen_funnel_variants WHERE funnel_id = ?").bind(funnel.id),
    c.env.DB.prepare("DELETE FROM leadgen_funnel_ab_tests WHERE funnel_id = ?").bind(funnel.id),
    // Disabled rules that still target this funnel: null the ref (enabled ones
    // were blocked above, so only disabled remain).
    c.env.DB.prepare("UPDATE leadgen_quote_routing_rules SET target_funnel_id = NULL WHERE target_funnel_id = ?").bind(funnel.id),
    c.env.DB.prepare("DELETE FROM leadgen_funnels WHERE id = ?").bind(funnel.id),
  ]);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [funnel.quote_id], reason: "leadgen.funnel.delete" });
  return c.json({ ok: true, id: funnel.id, public_id: funnel.public_id, deleted: true });
}

// POST /funnels/:id/duplicate — clone a funnel WITHIN its quote (§8.2 kebab).
// New funnel (name "(copy)", display_order appended) + its active variant(s)'
// pages/rules (the SAME clone shape duplicateQuote uses). Quote routing rules
// are NOT copied (they target the SOURCE funnel; a fresh clone is untargeted).
export async function duplicateFunnelHandler(c: AdminContext): Promise<Response> {
  const src = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (src === null) return c.json({ error: "Not Found" }, 404);
  const refusal = checkCopiedTheme(c, src);
  if (refusal) return refusal;
  const body = (await readJsonBody(c)) ?? {};
  const name = trimmedString(body["funnel_name"]) ?? `${src.funnel_name} (copy)`;

  const newFunnelPublicId = mintPublicId("funnel");
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, frame_config_json, theme_json, display_order, frame_template_id)
       VALUES (?, ?, ?, 'active', ?, ?, (SELECT COALESCE(MAX(display_order), 0) + 1 FROM leadgen_funnels WHERE quote_id = ?), ?)`,
    ).bind(newFunnelPublicId, src.quote_id, name, src.frame_config_json, src.theme_json, src.quote_id, src.frame_template_id),
  ];
  const variants = await readActiveFunnelVariants(c.env.DB, src.id);
  for (const variant of variants) {
    const newVariantPublicId = mintPublicId("funnel_variant");
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO leadgen_funnel_variants
           (public_id, funnel_id, ab_test_id, variant_label, traffic_allocation_bp, funnel_design_id,
            auction_id, lander_enabled, lander_headline, lander_subheadline, lander_body_json,
            lander_hero_media_id, lander_hero_media_url, lander_cta_json, content_version, status,
            frame_overrides_json, frame_template_id)
         VALUES (?, (SELECT id FROM leadgen_funnels WHERE public_id = ?), NULL, ?, 10000, ?, ?, ?, ?, ?, ?,
                 ?, ?, ?, 1, 'active', ?, ?)`,
      ).bind(
        newVariantPublicId, newFunnelPublicId, variant.variant_label,
        variant.funnel_design_id, variant.auction_id, variant.lander_enabled,
        variant.lander_headline, variant.lander_subheadline, variant.lander_body_json,
        variant.lander_hero_media_id, variant.lander_hero_media_url, variant.lander_cta_json,
        variant.frame_overrides_json, variant.frame_template_id,
      ),
    );
    const pages = await loadVariantPages(c.env.DB, variant.id);
    pushPageCloneStatements(c.env.DB, statements, newVariantPublicId, pages);
    const rules = await readVariantRules(c.env.DB, variant.id);
    for (const r of rules) {
      statements.push(
        insertRuleStatement(c.env.DB, "(SELECT id FROM leadgen_funnel_variants WHERE public_id = ?)", newVariantPublicId, {
          publicId: mintPublicId("funnel_rule"),
          ruleType: r.rule_type,
          conditionsJson: r.conditions_json,
          conditionsHash: r.conditions_hash,
          targetOfferId: r.target_offer_id,
          targetSectionId: r.target_section_id,
          redirectUrl: r.redirect_url,
          redirectAllowlisted: r.redirect_url_allowlisted,
          priority: r.priority,
          enabled: r.enabled,
          targetFunnelVariantId: null,
          valueMultiplier: r.value_multiplier,
          checkpointPage: r.checkpoint_page,
          matchMode: r.match_mode,
          ruleName: r.rule_name,
          status: r.status,
          redirectPct: r.redirect_pct,
          redirectShowSeconds: r.redirect_show_seconds ?? null,
          redirectDisplay: r.redirect_display ?? null,
        }),
      );
    }
  }
  await c.env.DB.batch(statements);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [src.quote_id], reason: "leadgen.funnel.duplicate" });
  const funnel = await c.env.DB.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ? LIMIT 1")
    .bind(newFunnelPublicId)
    .first<LeadgenFunnelRow>();
  if (!funnel) return c.json({ error: "Duplicate failed" }, 500);
  const newVariants = await readFunnelVariants(c.env.DB, funnel.id);
  return c.json({ ...funnelRowToApi(funnel), variants: newVariants.map(variantRowToApi), duplicated_from: src.public_id }, 201);
}

// What a window that saves the order, or the shares, has seen: the tag's text. The same text stands in SQL inside the write.
const storedOrder = (funnels: LeadgenFunnelRow[]) =>
  [...funnels].sort((a, b) => (a.display_order || a.id) - (b.display_order || b.id) || a.id - b.id).map((f) => f.id).join(",");
const STORED_ORDER = "(SELECT COALESCE(group_concat(id), '') FROM (SELECT id FROM leadgen_funnels WHERE quote_id = ?1 ORDER BY COALESCE(NULLIF(display_order, 0), id), id))";
const storedShares = (versions: LeadgenFunnelVariantRow[], running: { id: number; revision: number } | null | undefined) =>
  [...versions].sort((a, b) => a.id - b.id).map((v) => `${v.id}:${v.status}:${v.traffic_allocation_bp}`).join(",") + (running ? `;${running.id}:${running.revision}` : "");
const STORED_SHARES = `((SELECT COALESCE(group_concat(one), '') FROM (SELECT id || ':' || status || ':' || traffic_allocation_bp AS one FROM leadgen_funnel_variants WHERE funnel_id = ?1 ORDER BY id))
  || COALESCE((SELECT ';' || id || ':' || revision FROM leadgen_funnel_ab_tests WHERE funnel_id = ?1 AND status = 'running'), ''))`;
const storedDefault = (id: number | null | undefined) => String(id ?? "");

// PUT /quotes/:id/funnel-order — reorder the board (§8.2, M4 display_order). The
// body's `order` is a permutation of the quote's funnel ids (int or public);
// display_order is reassigned 1..n in that order in ONE atomic batch.
export async function reorderQuoteFunnelsHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  const rawOrder = body["order"] ?? body["funnel_ids"];
  if (!Array.isArray(rawOrder)) {
    return c.json({ error: "Validation failed", fields: { order: "order must be an array of funnel ids" } }, 400);
  }
  const funnels = await readQuoteFunnels(c.env.DB, quote.id);
  const tagged = c.req.header("If-Match") !== undefined;
  const before = storedOrder(funnels);
  // The order asked for is stored already (a press after a lost answer): done. Anything else needs the order this window saw.
  if (tagged && funnels.length === rawOrder.length && before === rawOrder.map((id) => funnels.find((f) => f.public_id === id)?.id).join(",")) {
    return c.json({ items: funnels.map(funnelRowToApi), order_tag: await recordTag(before) });
  }
  const guarded = await guardRecord(c, before);
  if (guarded instanceof Response) return guarded;
  const byId = new Map<number, LeadgenFunnelRow>();
  const byPublic = new Map<string, LeadgenFunnelRow>();
  for (const f of funnels) {
    byId.set(f.id, f);
    byPublic.set(f.public_id, f);
  }
  const orderedIds: number[] = [];
  const seen = new Set<number>();
  for (const raw of rawOrder) {
    let f: LeadgenFunnelRow | undefined;
    if (typeof raw === "number" && Number.isInteger(raw)) f = byId.get(raw);
    else if (typeof raw === "string") f = /^\d+$/.test(raw.trim()) ? byId.get(parseInt(raw.trim(), 10)) : byPublic.get(raw.trim());
    if (f === undefined) return c.json({ error: "Validation failed", fields: { order: `Funnel '${String(raw)}' is not on this board` } }, 400);
    if (seen.has(f.id)) return c.json({ error: "Validation failed", fields: { order: "order must not repeat a funnel" } }, 400);
    seen.add(f.id);
    orderedIds.push(f.id);
  }
  if (orderedIds.length !== funnels.length) {
    return c.json({ error: "Validation failed", fields: { order: "List each funnel on this board exactly once" } }, 400);
  }
  if (guarded) {
    const written = await c.env.DB.prepare(
      `UPDATE leadgen_funnels SET display_order = (SELECT key + 1 FROM json_each(?2) WHERE value = leadgen_funnels.id), updated_at = MAX(updated_at + 1, unixepoch())
       WHERE quote_id = ?1 AND ${STORED_ORDER} = ?3`,
    ).bind(quote.id, JSON.stringify(orderedIds), before).run();
    if (!written.meta.changes) return staleRecord(c);
  } else await c.env.DB.batch(
    orderedIds.map((id, idx) =>
      c.env.DB.prepare("UPDATE leadgen_funnels SET display_order = ?, updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ?").bind(idx + 1, id),
    ),
  );
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [quote.id], reason: "leadgen.funnel.reorder" });
  const reordered = await readQuoteFunnels(c.env.DB, quote.id);
  return c.json({ items: reordered.map(funnelRowToApi), ...(tagged && { order_tag: await recordTag(orderedIds.join(",")) }) });
}

// PUT /quotes/:id/default-funnel — set/unset the quote's default funnel (M4,
// §4.3-7). Body {funnel_id} (int/public) sets it (must be an ACTIVE funnel of
// this quote); {funnel_id:null} or absent unsets it. The activation preflight
// (§4.3-15) is the hard gate; this endpoint keeps the pointer coherent.
export async function setQuoteDefaultFunnelHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  const raw = body["funnel_id"] ?? body["default_funnel_id"] ?? null;
  let defaultFunnelId: number | null = null;
  if (raw !== null && raw !== undefined && raw !== "") {
    const funnel = await resolveFunnelRow(c.env.DB, String(raw));
    if (funnel === null || funnel.quote_id !== quote.id) {
      return c.json({ error: "Validation failed", fields: { funnel_id: "Choose a funnel from this board" } }, 400);
    }
    if (funnel.status !== "active") {
      return c.json({ error: "Validation failed", fields: { funnel_id: "the default funnel must be active" } }, 400);
    }
    defaultFunnelId = funnel.id;
  }
  const stored = quote.default_funnel_id ?? null;
  const tagged = c.req.header("If-Match") !== undefined;
  if (!tagged || stored !== defaultFunnelId) { // stored already (a press after a lost answer): nothing is written
    const guarded = await guardRecord(c, storedDefault(stored));
    if (guarded instanceof Response) return guarded;
    const written = await c.env.DB.prepare(`UPDATE leadgen_quotes SET default_funnel_id = ?, updated_at = unixepoch() WHERE id = ?${guarded ? " AND default_funnel_id IS ?" : ""}`)
      .bind(defaultFunnelId, quote.id, ...(guarded ? [stored] : []))
      .run();
    if (guarded && !written.meta.changes) return staleRecord(c);
    await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [quote.id], reason: "leadgen.quote.default-funnel" });
  }
  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_quotes WHERE id = ? LIMIT 1")
    .bind(quote.id)
    .first<LeadgenQuoteRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  return c.json({ ...await quoteDetailJson(c.env.DB, updated), ...(tagged && { default_tag: await recordTag(storedDefault(defaultFunnelId)) }) });
}

// ---------------------------------------------------------------------------
// Rework §4.3-13 — section uniqueness (Appendix A-4, verbatim)
// ---------------------------------------------------------------------------

// A-4 (verbatim, CI-asserted): a section id may appear at most once within
// {shared page ∪ any single funnel's plan}.
//
// N19 (P8-6): ONE sentence used to describe that whole union — "'X' is already
// in this funnel" — so a section sitting on the quote-owned SHARED page was
// reported as already being IN a funnel the operator had just left EMPTY. The
// rule is sanctioned; the sentence named the wrong surface, sending the
// operator to hunt a chip that is not in that column. Two sentences now, one
// per side of the union. The shared one reuses the board's OWN words for that
// surface, quoted from quotes-tabs/funnel.ts (grep them, not line numbers —
// that file moves): the column title `title="Shared first page">Shared first
// page`, the same string as the drop pick-list entry `label: 'Shared first
// page'`, plus that column's own explanation of why the page counts against
// every funnel, `Every visitor sees this first — entry rules only pre-select
// the funnel.` So the message and the thing it points at read the same.
//
// Q1 (P8-6 FIX-FIRST): N19 picked its sentence from "is the id in the SHARED
// list?", and on a shared-page save the shared list is the one being SUBMITTED
// — so a section that actually sits in a funnel came back as "already on the
// Shared first page", the same wrongness pointing the other way (driven:
// PUT /quotes/:id/shared-page {slots:[shared, X]} with X in Funnel A). The
// deciding question is not which list an id is in but WHICH SURFACE ALREADY
// HOLDS IT: on a save that is always the surface the operator is NOT editing;
// at the activation preflight neither surface is being edited, both copies are
// already saved, and the honest answer is BOTH. And "this funnel" only has an
// antecedent when the operator is standing in that funnel (the variant PUT) —
// from the Shared column or a quote-level publish report it names nothing, so
// those paths name the funnel by the board's own column title (funnel.ts
// `data-funnel-name ... title="${escapeHtml(funnel.funnel_name)}"`), the same
// funnel_name the sibling publish blocker already says out loud ("Funnel 'X'
// needs at least one page with a section.").
const A4_SECTION_DUP_SHARED = (section: string): string =>
  `'${section}' is already on the Shared first page — every visitor sees that page first, so a section can appear once per funnel.`;
const A4_SECTION_DUP_FUNNEL = (section: string, funnelPhrase: string): string =>
  `'${section}' is already in ${funnelPhrase} — a section can appear once per funnel.`;
const A4_SECTION_DUP_BOTH = (section: string, funnelPhrase: string): string =>
  `'${section}' is on the Shared first page and in ${funnelPhrase} — a section can appear once per funnel.`;

// Where the union being checked sits, so a message can name the real surface.
interface A4Scope {
  // The surface whose plan the operator is SAVING — the one side of a
  // cross-surface collision that is only PROSPECTIVE, so the message must
  // attribute the existing copy to the OTHER side. `null` = neither (the
  // activation preflight re-checks two already-saved surfaces).
  readonly saving: "shared" | "funnel" | null;
  // The funnel whose plan `variantIds` is, named as the board's column titles
  // it; `null` when the operator is standing in that funnel (variant PUT) or
  // when no funnel is in scope at all (`variantIds` empty) — then "this funnel".
  readonly funnelName: string | null;
}
const a4FunnelPhrase = (scope: A4Scope): string =>
  scope.funnelName === null ? "this funnel" : `the funnel '${scope.funnelName}'`;

// M5 remediation (P8-5 FIX-FIRST round 2, H2b): the 3 nameOf() fallbacks below
// (sharedPageUniquenessErrors, variantSaveUniquenessErrors, and the activation
// preflight's own copy of this same check) used to paper over a name-lookup
// miss with the raw numeric DB row id, substituted straight into the A-4
// message's quotes as if it were a name ("'section 42' is already in this
// funnel..."). That is WORSE than a ULID: a bare number in that slot
// reads as a quantity, not an id. The case is an orphaned reference (the row
// this id once named no longer resolves — e.g. deleted between read and
// check) — say that, not the number.
const ORPHANED_SECTION_LABEL = "a section that no longer exists";

// Pure core: given the shared page's section ids and ONE funnel-variant's
// section ids, return one A-4 message per section id that appears more than
// once in their UNION (an internal repeat, or a section shared+funnel both).
// Q1: the message names the surface that ALREADY holds the section —
//   * a repeat inside ONE list  → that list's own surface;
//   * a cross-surface collision → the surface `scope.saving` is NOT (both
//     surfaces, when nothing is being saved and both copies are real).
function sectionUniquenessMessages(
  sharedIds: readonly number[],
  variantIds: readonly number[],
  nameOf: (id: number) => string,
  scope: A4Scope,
): string[] {
  const tally = (ids: readonly number[]): Map<number, number> => {
    const m = new Map<number, number>();
    for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  };
  const sharedCounts = tally(sharedIds);
  const variantCounts = tally(variantIds);
  const out: string[] = [];
  const done = new Set<number>();
  for (const id of [...sharedIds, ...variantIds]) {
    if (done.has(id)) continue;
    done.add(id);
    const inShared = sharedCounts.get(id) ?? 0;
    const inVariant = variantCounts.get(id) ?? 0;
    if (inShared + inVariant <= 1) continue;
    const name = nameOf(id);
    if (inShared > 0 && inVariant > 0) {
      // Cross-surface: the copy that is NOT the one being saved is the one the
      // operator has to go find.
      if (scope.saving === "shared") out.push(A4_SECTION_DUP_FUNNEL(name, a4FunnelPhrase(scope)));
      else if (scope.saving === "funnel") out.push(A4_SECTION_DUP_SHARED(name));
      else out.push(A4_SECTION_DUP_BOTH(name, a4FunnelPhrase(scope)));
    } else if (inShared > 0) {
      out.push(A4_SECTION_DUP_SHARED(name));
    } else {
      out.push(A4_SECTION_DUP_FUNNEL(name, a4FunnelPhrase(scope)));
    }
  }
  return out;
}

// N19 (P8-6) — the field key. The three A-4 save-time call sites keyed their
// errors `sections.${seen.size}`: the running count of DISTINCT messages, a
// 1-based dedupe counter wearing the costume of `sections.<arrayIndex>`, which
// is what resolveSectionOrder (this file, the `sections.${i}` block) means by
// that key — the 0-based index of the offending entry in the operator's array.
// One namespace, two meanings: the first uniqueness error on a plan whose only
// entry is index 0 came back as `sections.1`. It can also never BE an index on
// the `pages`/`slots` save path, where the prospective ids are a flatMap over
// slots and the payload has no `sections` array at all. The two shapes never
// legitimately co-occur (both shared-page handlers return on
// resolveSectionOrder's errors before uniqueness runs; the variant PUT runs
// uniqueness only while the error map is still empty), so the fix is to stop
// minting a fake index rather than to invent an index for a path that has
// none: `sections.uniqueness.<n>` is a plain 1-based ordinal over the distinct
// A-4 messages and cannot be read as an array position. Nothing binds a row by
// this key — every board caller renders the first VALUE (funnel.ts
// firstFieldError) and the other save paths stringify the whole map. One mint
// for all three sites so they cannot drift apart again.
function addUniquenessError(errors: FieldErrors, seen: Set<string>, message: string): void {
  if (seen.has(message)) return;
  seen.add(message);
  errors[`sections.uniqueness.${seen.size}`] = message;
}

// section_id → section_name for the involved ids (batched, ≤80 per IN chunk per
// the D1 100-binding rule; these lists are tiny in practice).
async function sectionNameMap(db: D1Database, ids: readonly number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  const unique = Array.from(new Set(ids));
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    if (chunk.length === 0) continue;
    const placeholders = chunk.map(() => "?").join(",");
    const rows = await db
      .prepare(`SELECT id, section_name FROM leadgen_sections WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all<{ id: number; section_name: string }>();
    for (const r of rows.results ?? []) map.set(r.id, r.section_name);
  }
  return map;
}

// The quote-owned shared page's section ids, in position order.
async function sharedPageSectionIds(db: D1Database, quoteId: number): Promise<number[]> {
  const rows = await db
    .prepare("SELECT section_id FROM leadgen_funnel_variant_sections WHERE quote_id = ? ORDER BY position ASC, id ASC")
    .bind(quoteId)
    .all<{ section_id: number }>();
  return (rows.results ?? []).map((r) => r.section_id);
}

// A variant's section ids, in position order.
// Section ids for MANY variants in one round trip, grouped by variant. Same
// columns and same "position ASC, id ASC" order as variantSectionIds below, so
// each variant's list is byte-for-byte what the per-variant read returned.
async function variantSectionIdsBatched(
  db: D1Database,
  variantIds: readonly number[],
): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>();
  const unique = [...new Set(variantIds)];
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    if (chunk.length === 0) continue;
    const rows = await db
      .prepare(
        `SELECT variant_id, section_id FROM leadgen_funnel_variant_sections WHERE variant_id IN (${chunk.map(() => "?").join(",")}) ORDER BY position ASC, id ASC`,
      )
      .bind(...chunk)
      .all<{ variant_id: number; section_id: number }>();
    for (const r of rows.results ?? []) {
      const list = out.get(r.variant_id);
      if (list === undefined) out.set(r.variant_id, [r.section_id]);
      else list.push(r.section_id);
    }
  }
  return out;
}

async function variantSectionIds(db: D1Database, variantId: number): Promise<number[]> {
  const rows = await db
    .prepare("SELECT section_id FROM leadgen_funnel_variant_sections WHERE variant_id = ? ORDER BY position ASC, id ASC")
    .bind(variantId)
    .all<{ section_id: number }>();
  return (rows.results ?? []).map((r) => r.section_id);
}

// ---------------------------------------------------------------------------
// Rework §4.3-1 — the quote's ONE shared first page (M2 owner axis)
// ---------------------------------------------------------------------------

interface SharedPageRow {
  id: number;
  public_id: string;
  position: number;
  name: string | null;
}

async function readSharedPageRow(db: D1Database, quoteId: number): Promise<SharedPageRow | null> {
  return (
    (await db
      .prepare("SELECT id, public_id, position, name FROM leadgen_funnel_pages WHERE quote_id = ? ORDER BY position ASC, id ASC LIMIT 1")
      .bind(quoteId)
      .first<SharedPageRow>()) ?? null
  );
}

// The shared page's sections, in order (same projection shape readVariantSections
// yields, keyed by the quote owner axis instead of variant_id).
async function readSharedPageSections(db: D1Database, quoteId: number): Promise<OrderedVariantSection[]> {
  const result = await db
    .prepare(
      `SELECT fvs.position AS position, s.id AS section_id, s.public_id AS section_public_id,
              s.section_name AS section_name, s.activity AS activity, s.vertical AS vertical, s.status AS status,
              (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id) AS mapped_offer_count,
              (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id AND sao.mapping_state = 'invalid') AS invalid_offer_count,
              (SELECT COUNT(*) FROM leadgen_section_available_offers sao WHERE sao.section_id = s.id AND sao.mapping_state IN ('incomplete','selected')) AS incomplete_offer_count,
              (SELECT COUNT(*) FROM leadgen_section_answer_maps sam WHERE sam.section_id = s.id AND sam.mapping_status != 'complete') AS error_edge_count
       FROM leadgen_funnel_variant_sections fvs
       JOIN leadgen_sections s ON s.id = fvs.section_id
       WHERE fvs.quote_id = ? ORDER BY fvs.position ASC`,
    )
    .bind(quoteId)
    .all<VariantSectionRow>();
  return (result.results ?? []).map((row) => {
    const { mapped_offer_count, invalid_offer_count, incomplete_offer_count, error_edge_count, ...rest } = row;
    void mapped_offer_count;
    void invalid_offer_count;
    void incomplete_offer_count;
    void error_edge_count;
    return { ...rest, mapping_status: variantSectionMappingStatus(row) };
  });
}

async function sharedPageJson(db: D1Database, quote: LeadgenQuoteRow): Promise<Record<string, unknown> | null> {
  // The three reads below are independent — each needs only the quote id — and
  // used to be three sequential awaits. In production that is three network
  // round trips (~100 ms each) on a path the quote editor waits for; overlapped
  // they cost one. Same reads, same values: `page === null` still short-circuits
  // to null below, it just does so after the other two have already resolved.
  const [page, sections, resolvedShared] = await Promise.all([
    readSharedPageRow(db, quote.id),
    readSharedPageSections(db, quote.id),
    loadSharedPages(db, quote.id),
  ]);
  if (page === null) return null;
  // Rework §8.2 (S5.3): the shared page's SLOTS in the SAME BoardPageSlot shape
  // the funnel columns use (pageToApi), resolved through the SAME loader the
  // runtime serves (loadSharedPages) so kind / A-B allocations / slot rules match
  // exactly what the visitor gets — this powers the board's shared-chip menu
  // editors ("A/B this slot" / "Slot rule"). The flat `sections` list stays for
  // pre-slot consumers (rules-rail field derivation, uniqueness probes).
  const slots = resolvedShared.length > 0 ? (pageToApi(resolvedShared[0]!).slots as Record<string, unknown>[]) : [];
  // Attach each candidate's Offer-mapping dot + strip the internal
  // section_num_id carrier (the SAME batch quoteStructureHandler runs for funnel
  // pages), so the shared chips carry a real mapping status on first paint.
  const wrap = [{ slots }];
  attachMappingStatusToPages(wrap, await sectionMappingStatusMap(db, collectCandidateSectionIds(wrap)));
  return { page_id: page.public_id, position: page.position, name: page.name, sections, slots };
}

// §3.1 cache coherence (S5.3): the shared page is part of EVERY active funnel-
// variant's resolved plan, but the shell/config cache key carries the VARIANT's
// content_version (serve.ts leadgenShellKey/leadgenConfigKey) — so every shared-
// page write (create, update, delete) bumps the quote's active variants or
// visitors keep serving the stale composition.
function bumpQuoteActiveVariants(db: D1Database, quoteId: number, checkedVersions: string | null = null): D1PreparedStatement {
  // Shared and variant saves both bump this NOT NULL counter. Like the clone
  // id guard, a stale read rolls the whole batch back so it can be revalidated.
  const increment = checkedVersions === null ? "content_version + 1"
    : `CASE WHEN content_version = json_extract(?, '$."' || id || '"') THEN content_version + 1 END`;
  return db
    .prepare(
      `UPDATE leadgen_funnel_variants SET content_version = ${increment}
         WHERE status = 'active' AND funnel_id IN (SELECT id FROM leadgen_funnels WHERE quote_id = ?)`,
    )
    .bind(...(checkedVersions === null ? [] : [checkedVersions]), quoteId);
}

async function retryChangedPagePlan(c: AdminContext, save: () => Promise<Response>): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await save();
    } catch (error) {
      if (!isPagePlanConflict(error)) throw error;
      if (attempt === 2) return c.json({ error: "The pages changed while you were saving. Please try again." }, 409);
    }
  }
}

function isPagePlanConflict(error: unknown): boolean {
  const message = error instanceof Error ? `${error.message} ${error.cause ?? ""}` : String(error);
  return /NOT NULL constraint failed: leadgen_funnel_variants\.content_version\b/.test(message);
}

// Compare only the placements being saved with the opposite side's first page(s).
// The stored candidate supplies the section name for either direction of the edit.
function firstPageOverlapFields(proposedFixedIds: readonly number[], oppositePages: readonly (ResolvedFunnelPage | undefined)[]): FieldErrors {
  const ids = new Set(proposedFixedIds);
  const fields: FieldErrors = {};
  let count = 0;
  for (const page of oppositePages) {
    for (const slot of page?.slots ?? []) {
      const section = fixedSlotSection(slot);
      if (section && ids.delete(section.id)) {
        fields[`sections.overlap.${++count}`] =
          `Visitors would see '${section.section_name}' twice. Keep it fixed on either the Shared first page or page 1 of the funnel.`;
      }
    }
  }
  return fields;
}

function preparedFixedIds(slots: readonly PreparedSlot[]): number[] {
  return slots.flatMap(slot =>
    slot.rulesJson === null && slot.abAllocationsJson === null && slot.candidateSectionIds.length === 1
      ? slot.candidateSectionIds : []);
}

async function checkSharedPagePlacements(db: D1Database, quoteId: number, fixedIds: number[]) {
  if (fixedIds.length === 0) return { fields: {}, versions: null };
  // Read every active revision in one hop. Only open a variant's page tree if
  // it contains a proposed section, so ordinary saves skip the page/slot reads.
  const { results: variants } = await db.prepare(`
    SELECT v.id, v.content_version, EXISTS (
      SELECT 1 FROM leadgen_funnel_variant_sections p WHERE p.variant_id = v.id
        AND p.section_id IN (SELECT value FROM json_each(?))
    ) AS has_candidate
    FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.quote_id = ? AND v.status = 'active' ORDER BY v.variant_label, v.id
  `).bind(JSON.stringify(fixedIds), quoteId).all<{ id: number; content_version: number; has_candidate: number }>();
  const firstPages = await Promise.all(variants.filter(v => v.has_candidate).map(async variant =>
    (await loadVariantPages(db, variant.id))[0]));
  const versions = JSON.stringify(Object.fromEntries(variants.map(v => [v.id, v.content_version])));
  return { fields: firstPageOverlapFields(fixedIds, firstPages), versions };
}

// GET /quotes/:id/shared-page — the quote's shared first page (or null).
export async function getSharedPageHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  return c.json({ shared_page: await sharedPageJson(c.env.DB, quote) });
}

// POST /quotes/:id/shared-page — create the ONE quote-owned shared page (§4.3-1:
// at most one per quote; the schema permits more, the API refuses a second).
// Optional `sections` seeds the page's section list (validated + uniqueness).
export async function createSharedPageHandler(c: AdminContext): Promise<Response> {
  return retryChangedPagePlan(c, () => createSharedPage(c));
}

async function createSharedPage(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  if ((await readSharedPageRow(c.env.DB, quote.id)) !== null) {
    return c.json({ error: "A funnel can have exactly one shared first page. This funnel already has one." }, 409);
  }
  const body = (await readJsonBody(c)) ?? {};
  const name = trimmedString(body["name"]);

  let sectionItems: SectionOrderItem[] = [];
  let checkedVersions: string | null = null;
  if (body["sections"] !== undefined) {
    const resolved = await resolveSectionOrder(c.env.DB, quote, body["sections"]);
    if (Object.keys(resolved.errors).length > 0) return c.json({ error: "Validation failed", fields: resolved.errors }, 400);
    sectionItems = resolved.items;
    const check = await checkSharedPagePlacements(c.env.DB, quote.id, sectionItems.map(item => item.section_id));
    if (Object.keys(check.fields).length) return c.json({ error: "Validation failed", fields: check.fields }, 400);
    checkedVersions = check.versions;
  }
  // Slice 3.1e: a new shared page that would switch a funnel's engine is refused (it is on all the quote's funnels).
  const refused = await engineSwitchRefusal(c.env, { pages: [{ quoteId: quote.id,
    plan: [{ slots: sectionItems.map(item => ({ candidateSectionIds: [item.section_id] })) }] }] });
  if (refused) return c.json(refused, 409);

  const pagePublicId = mintPublicId("funnel_page");
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      "INSERT INTO leadgen_funnel_pages (public_id, quote_id, position, name) VALUES (?, ?, 0, ?)",
    ).bind(pagePublicId, quote.id, name),
  ];
  for (const s of sectionItems) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position, page_id)
         VALUES (?, ?, ?, (SELECT id FROM leadgen_funnel_pages WHERE public_id = ?))`,
      ).bind(quote.id, s.section_id, s.position, pagePublicId),
    );
  }
  // T11: a new shared page joins every active variant's plan — same bump as the PUT.
  statements.push(bumpQuoteActiveVariants(c.env.DB, quote.id, checkedVersions));
  await c.env.DB.batch(statements);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [quote.id], reason: "leadgen.shared-page.create" });
  return c.json({ shared_page: await sharedPageJson(c.env.DB, quote) }, 201);
}

// PUT /quotes/:id/shared-page — rename + replace-set the shared page's section
// order (add/remove/reorder in one atomic operation). Creates the page if it
// does not exist yet (idempotent authoring).
export async function updateSharedPageHandler(c: AdminContext): Promise<Response> {
  return retryChangedPagePlan(c, () => updateSharedPage(c));
}

// Check the exact placement read for If-Match before any destructive step.
// A failed NOT NULL check aborts the entire D1 batch, even with no active variants.
function guardSharedPage(db: D1Database, quoteId: number, pages: ResolvedFunnelPage[]): D1PreparedStatement {
  const page = pages[0];
  const slots = page?.slots ?? [];
  const sections = slots.flatMap(slot => slot.candidates.map(candidate =>
    [candidate.variant_section_id, candidate.section.id, page?.id,
      slot.id > 0 ? slot.id : null, slot.id > 0 ? null : slot.position] as const,
  )).sort((a, b) => a[0] - b[0]);
  return db.prepare(`
    INSERT INTO leadgen_funnel_pages (public_id, quote_id, position)
    SELECT NULL, ?, 0 WHERE
      (SELECT count(*) FROM leadgen_funnel_pages WHERE quote_id = ?) != ?
      OR EXISTS (SELECT 1 FROM leadgen_funnel_pages WHERE quote_id = ?
                 AND (id IS NOT ? OR public_id IS NOT ? OR name IS NOT ? OR position IS NOT ?))
      OR (SELECT json_group_array(json_array(id, position, slot_revision)) FROM
            (SELECT id, position, slot_revision FROM leadgen_funnel_page_slots WHERE page_id = ? ORDER BY position, id)) != ?
      OR (SELECT json_group_array(json_array(id, section_id, page_id, slot_id, direct_position)) FROM
            (SELECT id, section_id, page_id, slot_id, CASE WHEN slot_id IS NULL THEN position END AS direct_position
             FROM leadgen_funnel_variant_sections WHERE quote_id = ? ORDER BY id)) != ?
  `).bind(quoteId, quoteId, pages.length, quoteId, page?.id ?? null, page?.public_id ?? null,
    page?.name ?? null, page?.position ?? null, page?.id ?? null,
    JSON.stringify(slots.filter(slot => slot.id > 0).map(slot => [slot.id, slot.position, slot.slot_revision])),
    quoteId, JSON.stringify(sections));
}

async function updateSharedPage(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const sectionsProvided = body["sections"] !== undefined;
  let replaceSlots = body["slots"] !== undefined;
  // §8.2 (S5.3): `slots` (full fixed/ab/ruled descriptors — the board's shared-
  // chip menu editors) and the legacy flat `sections` replace-set both rewrite
  // the SAME shared-page rows; accepting both in one call would let the atomic
  // batch order silently pick a winner (the SAME guard putVariantHandler applies
  // to its pages-vs-sections pair).
  if (sectionsProvided && replaceSlots) {
    return c.json({ error: "Validation failed", fields: { slots: "slots and sections cannot both be provided in the same save" } }, 400);
  }
  const ifMatch = c.req.header("If-Match");
  const guarded = ifMatch !== undefined && ifMatch !== "*";
  const opened = guarded ? await loadSharedPages(c.env.DB, quote.id) : null;
  if (opened && !pageTagMatches(ifMatch, opened)) return staleRecord(c);
  const existing = opened ? opened[0] ?? null : await readSharedPageRow(c.env.DB, quote.id);
  const name = submittedPageName(body["name"], existing?.name ?? null);
  const pagePublicId = existing?.public_id ?? mintPublicId("funnel_page");

  // Validate the prospective plan (either shape) fully BEFORE any statement.
  let sectionItems: SectionOrderItem[] = [];
  let preparedSharedSlots: PreparedSlot[] = [];
  if (sectionsProvided) {
    const resolved = await resolveSectionOrder(c.env.DB, quote, body["sections"]);
    if (Object.keys(resolved.errors).length > 0) return c.json({ error: "Validation failed", fields: resolved.errors }, 400);
    sectionItems = resolved.items;
  } else if (replaceSlots) {
    // Reuse the variant page/slot validator over the ONE shared page (§4.3-1):
    // fixed/ruled/ab shape checks, ruled default-required + entry-known field
    // scope, A/B Sigma==10000, AND slot_revision carry-forward (an unchanged
    // slot keeps its revision; an edited one bumps — the A/B re-bucket note
    // machinery, :2880-2889). oldPages = the shared page's CURRENT resolved slots.
    const oldShared = opened ?? await loadSharedPages(c.env.DB, quote.id);
    replaceSlots = existing === null || !sameStoredSlots(body["slots"], oldShared[0]?.slots ?? []);
    if (replaceSlots) {
      const prep = await preparePages(c.env.DB, quote, [{ name, slots: body["slots"] }], oldShared);
      if (Object.keys(prep.errors).length > 0) return c.json({ error: "Validation failed", fields: prep.errors }, 400);
      preparedSharedSlots = prep.pages[0]?.slots ?? [];
    }
  }
  let checkedVersions: string | null = null;
  if (sectionsProvided || replaceSlots) {
    const fixedIds = sectionsProvided ? sectionItems.map(item => item.section_id) : preparedFixedIds(preparedSharedSlots);
    const check = await checkSharedPagePlacements(c.env.DB, quote.id, fixedIds);
    if (Object.keys(check.fields).length) return c.json({ error: "Validation failed", fields: check.fields }, 400);
    checkedVersions = check.versions;
  }
  // Slice 3.1d: a placement save that would switch a funnel's engine is refused (the shared page is on all its funnels).
  const refused = await engineSwitchRefusal(c.env, { pages: sectionsProvided || replaceSlots ? [{ quoteId: quote.id,
    plan: [{ slots: sectionsProvided ? sectionItems.map(item => ({ candidateSectionIds: [item.section_id] })) : preparedSharedSlots }] }] : [] });
  if (refused) return c.json(refused, 409);

  const statements: D1PreparedStatement[] = [];
  if (existing === null) {
    statements.push(
      c.env.DB.prepare("INSERT INTO leadgen_funnel_pages (public_id, quote_id, position, name) VALUES (?, ?, 0, ?)").bind(
        pagePublicId,
        quote.id,
        name ?? null,
      ),
    );
  } else if (name !== existing.name) {
    statements.push(c.env.DB.prepare("UPDATE leadgen_funnel_pages SET name = ? WHERE id = ?").bind(name, existing.id));
  }
  if (sectionsProvided) {
    // Flat replace-set: clear every quote-owned candidate AND any slot rows a
    // prior slotted save left, so the two representations never coexist.
    statements.push(c.env.DB.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE quote_id = ?").bind(quote.id));
    statements.push(
      c.env.DB.prepare("DELETE FROM leadgen_funnel_page_slots WHERE page_id = (SELECT id FROM leadgen_funnel_pages WHERE public_id = ?)").bind(pagePublicId),
    );
    for (const s of sectionItems) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position, page_id)
           VALUES (?, ?, ?, (SELECT id FROM leadgen_funnel_pages WHERE public_id = ?))`,
        ).bind(quote.id, s.section_id, s.position, pagePublicId),
      );
    }
  } else if (replaceSlots) {
    // Slotted replace-set — the SAME atomic idiom putVariantHandler uses for a
    // variant's pages (pre-minted page public_id + slot-position subquery link),
    // keyed by quote_id instead of variant_id. Clears then reinserts slot rows +
    // slot_id-linked candidate rows; loadSharedPages resolves them via its real-
    // slot path (in-page A/B, slot rules) unchanged.
    statements.push(c.env.DB.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE quote_id = ?").bind(quote.id));
    statements.push(
      c.env.DB.prepare("DELETE FROM leadgen_funnel_page_slots WHERE page_id = (SELECT id FROM leadgen_funnel_pages WHERE public_id = ?)").bind(pagePublicId),
    );
    let sectionRowPosition = 0;
    for (let si = 0; si < preparedSharedSlots.length; si++) {
      const slot = preparedSharedSlots[si]!;
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO leadgen_funnel_page_slots (page_id, position, slot_revision, rules_json, ab_allocations_json)
           VALUES ((SELECT id FROM leadgen_funnel_pages WHERE public_id = ?), ?, ?, ?, ?)`,
        ).bind(pagePublicId, si, slot.slotRevision, slot.rulesJson, slot.abAllocationsJson),
      );
      for (const sectionId of slot.candidateSectionIds) {
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position, page_id, slot_id)
             VALUES (?, ?, ?,
               (SELECT id FROM leadgen_funnel_pages WHERE public_id = ?),
               (SELECT s.id FROM leadgen_funnel_page_slots s
                  JOIN leadgen_funnel_pages p ON p.id = s.page_id
                 WHERE p.public_id = ? AND s.position = ?))`,
          ).bind(quote.id, sectionId, sectionRowPosition++, pagePublicId, pagePublicId, si),
        );
      }
    }
  }
  // §3.1 cache coherence (S5.3): the shared page is part of EVERY active funnel-
  // variant's resolved plan, but the shell/config cache key carries the VARIANT's
  // content_version (serve.ts leadgenShellKey/leadgenConfigKey) — so a shared-page
  // plan change must bump the quote's active variants or visitors keep serving the
  // stale composition. Bump like the sibling mutating verbs (putVariantHandler).
  if (sectionsProvided || replaceSlots) {
    statements.push(bumpQuoteActiveVariants(c.env.DB, quote.id, checkedVersions));
  }
  if (statements.length > 0) {
    if (opened) statements.unshift(guardSharedPage(c.env.DB, quote.id, opened));
    try {
      await c.env.DB.batch(statements);
    } catch (error) {
      const message = error instanceof Error ? `${error.message} ${error.cause ?? ""}` : String(error);
      if (opened && /NOT NULL constraint failed: leadgen_funnel_pages\.public_id\b/.test(message)) return staleRecord(c);
      throw error;
    }
    await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [quote.id], reason: "leadgen.shared-page.update" });
  }
  return c.json({ shared_page: await sharedPageJson(c.env.DB, quote) });
}

// DELETE /quotes/:id/shared-page — remove the shared page + its sections.
export async function deleteSharedPageHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const existing = await readSharedPageRow(c.env.DB, quote.id);
  if (existing === null) return c.json({ error: "Not Found" }, 404);
  // Slice 3.1e: removing the shared page is refused when it would switch a funnel's engine.
  const refused = await engineSwitchRefusal(c.env, { pages: [{ quoteId: quote.id, plan: [] }] });
  if (refused) return c.json(refused, 409);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE quote_id = ?").bind(quote.id),
    c.env.DB.prepare("DELETE FROM leadgen_funnel_pages WHERE quote_id = ?").bind(quote.id),
    // T11: removing the shared page changes every active variant's plan — same bump as the PUT.
    bumpQuoteActiveVariants(c.env.DB, quote.id),
  ]);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [quote.id], reason: "leadgen.shared-page.delete" });
  return c.json({ ok: true, quote_id: quote.public_id, deleted: true });
}

// §4.3-13 at a SHARED-PAGE save: the prospective shared ids must not collide
// with themselves, nor with any active funnel-variant's plan (that funnel).
async function sharedPageUniquenessErrors(
  db: D1Database,
  quote: LeadgenQuoteRow,
  prospectiveSharedIds: readonly number[],
): Promise<FieldErrors> {
  const errors: FieldErrors = {};
  const funnels = await readQuoteFunnels(db, quote.id);
  const involved = new Set<number>(prospectiveSharedIds);
  // Q1: carry each plan's OWNING FUNNEL, not just its ids — from the Shared
  // column the operator needs the funnel's name to find the other copy.
  const perVariant: Array<{ funnelName: string; ids: number[] }> = [];
  for (const f of funnels) {
    if (f.status !== "active") continue;
    for (const v of await readActiveFunnelVariants(db, f.id)) {
      const ids = await variantSectionIds(db, v.id);
      perVariant.push({ funnelName: f.funnel_name, ids });
      for (const id of ids) involved.add(id);
    }
  }
  const nameMap = await sectionNameMap(db, [...involved]);
  const nameOf = (id: number): string => nameMap.get(id) ?? ORPHANED_SECTION_LABEL;
  const seen = new Set<string>();
  // internal dup within the shared page itself (no funnel in scope)
  for (const m of sectionUniquenessMessages(prospectiveSharedIds, [], nameOf, { saving: "shared", funnelName: null })) {
    addUniquenessError(errors, seen, m);
  }
  // shared ∪ each funnel-variant plan
  for (const { funnelName, ids } of perVariant) {
    for (const m of sectionUniquenessMessages(prospectiveSharedIds, ids, nameOf, { saving: "shared", funnelName })) {
      addUniquenessError(errors, seen, m);
    }
  }
  return errors;
}

// §4.3-13 at a VARIANT save: the prospective variant plan must not repeat a
// section within itself, nor collide with the quote's shared page (that funnel).
async function variantSaveUniquenessErrors(
  db: D1Database,
  quote: LeadgenQuoteRow,
  prospectiveVariantIds: readonly number[],
): Promise<FieldErrors> {
  const errors: FieldErrors = {};
  try {
    // sharedPageSectionIds probes leadgen_funnel_variant_sections.quote_id (a
    // rework-only column). On a pre-rework schema it throws → there is no shared
    // page, so uniqueness against it is vacuous: skip (no violations).
    const sharedIds = await sharedPageSectionIds(db, quote.id);
    const involved = new Set<number>([...sharedIds, ...prospectiveVariantIds]);
    const nameMap = await sectionNameMap(db, [...involved]);
    const nameOf = (id: number): string => nameMap.get(id) ?? ORPHANED_SECTION_LABEL;
    const seen = new Set<string>();
    // Q1: the operator IS standing in this funnel (the variant PUT), so a
    // cross-surface collision points at the shared page and an internal repeat
    // says "this funnel" — the only path where that phrase has an antecedent.
    for (const m of sectionUniquenessMessages(sharedIds, prospectiveVariantIds, nameOf, { saving: "funnel", funnelName: null })) {
      addUniquenessError(errors, seen, m);
    }
  } catch {
    return {};
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Variants — list/create under a Quote or a Funnel; the big PUT; fork; preview
// ---------------------------------------------------------------------------

// The Funnel a new variant attaches to: explicit funnel_id in the body, else
// the Quote's oldest funnel (auto-seeded on quote create).
async function pickFunnelForNewVariant(
  db: D1Database,
  quote: LeadgenQuoteRow,
  body: Record<string, unknown>,
): Promise<LeadgenFunnelRow | null | { error: string }> {
  const explicit = body["funnel_id"];
  if (explicit !== undefined && explicit !== null && explicit !== "") {
    const f = await resolveFunnelRow(db, String(explicit));
    if (f === null || f.quote_id !== quote.id) return { error: "Choose a funnel from this board" };
    return f;
  }
  const funnels = await readQuoteFunnels(db, quote.id);
  return funnels[0] ?? null;
}

async function createVariantUnderFunnel(
  c: AdminContext,
  funnel: LeadgenFunnelRow,
  body: Record<string, unknown>,
): Promise<Response> {
  // B1: adding an ACTIVE variant to a funnel with a RUNNING test grows the arm set
  // (Σ past 10000) with no revision bump / Σ re-gate — refuse until the test stops.
  // Covers POST /quotes/:id/variants + POST /funnels/:id/variants (both land here).
  if (await funnelHasRunningTest(c.env.DB, funnel.id)) {
    return c.json({ error: RUNNING_TEST_ARM_LOCK_MESSAGE }, 409);
  }
  const existing = await readFunnelVariants(c.env.DB, funnel.id);
  // Rework M1 (§4.3-10): forbid a SECOND active variant when there is no running
  // test (there is none — the guard above returned early otherwise). A funnel
  // with 0 active variants (all archived) may still get one.
  if (existing.some((v) => v.status === "active")) {
    return c.json({ error: SINGLE_ACTIVE_VARIANT_MESSAGE }, 409);
  }
  const label = trimmedString(body["variant_label"]) ?? String.fromCharCode(65 + existing.length); // A, B, C…
  const designId = trimmedString(body["funnel_design_id"]) ?? "default";
  const variantPublicId = mintPublicId("funnel_variant");
  // G2 (S2-T3w, R-h): the new blank version must draw with the engine of the funnel's last archived version.
  const refused = await engineSwitchRefusal(c.env, { served: [{ funnelId: funnel.id, blank: {
    id: 0, public_id: variantPublicId, funnel_id: funnel.id, ab_test_id: null, variant_label: label, traffic_allocation_bp: 10000,
    funnel_design_id: designId, auction_id: null, lander_enabled: 0, lander_headline: null, lander_subheadline: null,
    lander_body_json: null, lander_hero_media_id: null, lander_hero_media_url: null, lander_cta_json: null, content_version: 1,
    status: "active", created_at: 0, frame_overrides_json: null, frame_template_id: null } }] });
  if (refused) return c.json(refused, 409);
  // Still no active version at the write: one made in another window meanwhile would share its visitors with this one.
  const created = await c.env.DB.prepare(
    `INSERT INTO leadgen_funnel_variants
       (public_id, funnel_id, variant_label, traffic_allocation_bp, funnel_design_id, status)
     SELECT ?, ?, ?, ?, ?, 'active' WHERE NOT EXISTS (SELECT 1 FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active')`,
  )
    .bind(variantPublicId, funnel.id, label, 10000, designId, funnel.id)
    .run();
  if (!created.meta.changes) return c.json({ error: SINGLE_ACTIVE_VARIANT_MESSAGE }, 409);
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [funnel.quote_id], reason: "leadgen.variant.create" });
  const variant = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ? LIMIT 1")
    .bind(variantPublicId)
    .first<LeadgenFunnelVariantRow>();
  if (!variant) return c.json({ error: "Insert failed" }, 500);
  return c.json(await variantDetailJson(c.env.DB, variant), 201);
}

export async function listQuoteVariantsHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const result = await c.env.DB.prepare(
    `SELECT v.* FROM leadgen_funnel_variants v
       JOIN leadgen_funnels f ON f.id = v.funnel_id
       WHERE f.quote_id = ? ORDER BY v.funnel_id ASC, v.variant_label ASC, v.id ASC`,
  )
    .bind(quote.id)
    .all<LeadgenFunnelVariantRow>();
  return c.json({ items: (result.results ?? []).map(variantRowToApi) });
}

export async function createQuoteVariantHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  const funnel = await pickFunnelForNewVariant(c.env.DB, quote, body);
  if (funnel === null) return c.json({ error: "Validation failed", fields: { funnel_id: "Add a funnel to the board before adding a variant" } }, 400);
  if ("error" in funnel) return c.json({ error: "Validation failed", fields: { funnel_id: funnel.error } }, 400);
  return createVariantUnderFunnel(c, funnel, body);
}

export async function listFunnelVariantsHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const variants = await readFunnelVariants(c.env.DB, funnel.id);
  return c.json({ items: variants.map(variantRowToApi) });
}

export async function createFunnelVariantHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  return createVariantUnderFunnel(c, funnel, body);
}

// --- PUT /variants/:id — save lander/design/auction + section-order + rules ---

interface SectionOrderItem {
  section_id: number;
  position: number;
}

// Resolve + validate the ordered section list against the owning Quote
// (§15.3): each ref exists, is active, and matches the quote's activity + a
// quote vertical; positions are contiguous 0..n-1 (validateFunnelBuilder).
//
// Round-4 P3a (D-3 pages model) design note: this function is DELIBERATELY
// left untouched — "existing single-page-per-section funnels keep working
// untouched" means the flat `sections` PUT contract must stay byte-identical.
// The page-model "evolution" of section-order resolution lives in the NEW,
// PARALLEL `preparePages` (below, near putVariantHandler) — it reuses the
// SAME per-item membership checks (active/activity/vertical) this function
// performs, over the page/slot shape instead of a flat list. The two paths
// are mutually exclusive per save (putVariantHandler rejects a body
// carrying both `sections` and `pages`).
// M5 remediation (P8-5 FIX-FIRST, M-2): the section-vertical mismatch used to
// surface the raw public_id + bare stored key on an operator-facing error
// surface ("section lgs_01... vertical 'finance' is not one of the quote
// verticals") — a raw ULID with no action. Name the section by the label the
// operator gave it (section_name — the SAME field the §8.2 library cards and
// list view show), keep "Vertical"/"Verticals" because that is the exact word
// the section editor (renderActivityVerticalPickers) and the quote-settings
// form (`Verticals * (select one or more)`) already use, and name the action:
// pick a section in an allowed vertical, or widen the quote's Verticals.
// Both call sites below share this ONE function so the message can never
// drift between them (contract R5: reuse the register, invent no new copy).
//
// Q1 (P8-6 FIX-FIRST, MINOR): this read "is a ${section.vertical} section" —
// "is a auto section" for the commonest value in the fixtures. There is no
// article to compute: Activity and Vertical are OPERATOR-AUTHORED free text
// (ui-section-studio.ts's "+ New activity…" / "+ New vertical…" allow-create),
// so the value can begin with any letter and any sound ("an hour-1 lead", "a
// u-verse offer") — a leading-vowel rule would be wrong for a knowable share
// of real inputs and there is no closed registry to look the word up in. The
// fix is therefore to stop requiring an article: name the field the way the
// section editor's own pickers do (renderActivityVerticalPickers: "Activity",
// "Vertical"), which is also how the sibling in this register already reads
// ("'X' is archived — …", no article).
function describeVerticalMismatch(section: LeadgenSectionRow, allowedVerticals: Set<string>): string {
  const allowed = [...allowedVerticals].join(", ");
  return `'${section.section_name}' is in the ${section.vertical} Vertical, but this funnel's Verticals only include ${allowed} — pick a section in one of those verticals, or add ${section.vertical} to the funnel's Verticals.`;
}

// M5 remediation (P8-5 FIX-FIRST round 2, MAJOR-1): the sibling activity-
// mismatch check sits THREE LINES above each describeVerticalMismatch call
// site and runs FIRST, short-circuiting it — so for a section whose activity
// (not just vertical) doesn't match the quote, the operator was still getting
// the raw-ULID/bare-key message ("section lgs_01... activity 'x' does not
// match the quote activity 'y'") the vertical fix never reached. Same
// register as describeVerticalMismatch (contract R5: reuse, invent no new
// copy) — name the section by section_name, keep "Activity" because that is
// the exact word the sections list column ("Activity / Vertical"), the
// section editor (renderActivityVerticalPickers's "Activity" label), and the
// quote-settings/new-quote form ("Activity *") already use, and name the
// action: pick a section under the quote's Activity, or change the quote's
// Activity to match. Both call sites below share this ONE function so the
// message can never drift between them.
// (Q1 MINOR: "is a ${section.activity} section" carried the same broken article
// as describeVerticalMismatch above — see that note for why the article is
// removed rather than computed.)
function describeActivityMismatch(section: LeadgenSectionRow, quoteActivity: string): string {
  return `'${section.section_name}' is under the ${section.activity} Activity, but this funnel's Activity is ${quoteActivity} — pick a section under ${quoteActivity}, or change the funnel's Activity to ${section.activity}.`;
}

// M5 remediation (P8-5 FIX-FIRST round 2, H2b): the inactive-section check
// sits 4 lines above describeActivityMismatch/describeVerticalMismatch and
// shared their exact old defect — a raw public_id with no action. "active"/
// "archived" is already the operator's own word (ui.ts's statusBadge renders
// section.status verbatim as the Sections list's status pill), so only the
// id needs replacing (section_name) and an action needs naming: reactivate
// it — the EXACT verb ui-sections.ts's kebab-menu button and confirm dialog
// ("Reactivate this Section?") use — or pick a different active section.
function describeInactiveSection(section: LeadgenSectionRow): string {
  return `'${section.section_name}' is ${section.status} — only active sections can be ordered; reactivate it from the Sections list, or pick a different active section.`;
}

// M5 remediation (P8-5 FIX-FIRST round 2, H2b): "unknown section ${ref}"
// belongs to the same class (no action named) even though — unlike the
// public_id/numeric-id leaks above — echoing `ref` here is defensible: it is
// exactly what the caller submitted, and there is no section row left to
// name. Keep the echo, add the action.
function describeUnknownSectionRef(ref: string): string {
  return `no section matches '${ref}' — check the Sections list and pick an existing section.`;
}

// M5 remediation (P8-5 FIX-FIRST round 2, H2b): every "<label> ${id} does not
// exist" FK-existence check in this file (Offer/Auction/Template targets)
// shares the SAME shape as the section-order checks above — a raw internal
// database row id with no action. None of these ids are ever typed by the
// operator: Offer (ui-rules-builder.ts's "Redirect to offer" field / "Offer"
// segment label), Auction (quotes-tabs/funnel.ts's `for="lg-auction-id">
// Auction<`), and Template (quotes-tabs/templates.ts's Template pickers, the
// Templates tab) are all NAME dropdowns — the id is only the selected
// option's value attribute. Once the referenced row is gone there is no name
// left to show, so say that plainly and name the action (the list is stale —
// refresh and pick again) instead of echoing the number. (target_section_id
// is NOT part of this register — see the two sites below that keep its old
// text, with the dead-path evidence.)
function describeMissingReference(label: string): string {
  return `the selected ${label} no longer exists — refresh the page and pick another ${label}.`;
}

async function resolveSectionOrder(
  db: D1Database,
  quote: LeadgenQuoteRow,
  raw: unknown,
): Promise<{ items: SectionOrderItem[]; errors: FieldErrors }> {
  const errors: FieldErrors = {};
  if (!Array.isArray(raw)) {
    errors["sections"] = "sections must be an array of { section_id | section_public_id, position? }";
    return { items: [], errors };
  }
  const quoteVerticals = new Set(parseStringArray(quote.verticals_json));
  const items: SectionOrderItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!isRecord(entry)) {
      errors[`sections.${i}`] = "each section entry must be an object";
      continue;
    }
    const ref = entry["section_id"] ?? entry["section_public_id"];
    if (ref === undefined || ref === null || ref === "") {
      errors[`sections.${i}`] = "section_id or section_public_id is required";
      continue;
    }
    const section = await resolveRowSection(db, String(ref));
    if (section === null) {
      errors[`sections.${i}`] = describeUnknownSectionRef(String(ref));
      continue;
    }
    if (section.status !== "active") {
      errors[`sections.${i}`] = describeInactiveSection(section);
      continue;
    }
    if (section.activity !== quote.activity) {
      errors[`sections.${i}`] = describeActivityMismatch(section, quote.activity);
      continue;
    }
    if (quoteVerticals.size > 0 && !quoteVerticals.has(section.vertical)) {
      errors[`sections.${i}`] = describeVerticalMismatch(section, quoteVerticals);
      continue;
    }
    const posRaw = entry["position"];
    const position = typeof posRaw === "number" ? posRaw : i;
    items.push({ section_id: section.id, position });
  }
  return { items, errors };
}

// Section resolver (dual-id) — local (sections-handlers owns the canonical one;
// this read stays inside the quotes module to keep the coupling one-directional).
async function resolveRowSection(db: D1Database, idParam: string): Promise<LeadgenSectionRow | null> {
  const selector = idSelector("section", idParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_sections WHERE id = ? LIMIT 1"
      : "SELECT * FROM leadgen_sections WHERE public_id = ? LIMIT 1";
  const row = await db.prepare(sql).bind(selector.value).first<LeadgenSectionRow>();
  return row ?? null;
}

interface PreparedRule {
  publicId: string;
  ruleType: FunnelRuleTypeV2;
  conditionsJson: string;
  conditionsHash: string;
  targetOfferId: number | null;
  targetSectionId: number | null;
  redirectUrl: string | null;
  redirectAllowlisted: number;
  priority: number;
  enabled: number;
  // Round-4 P4b rule-model v2 additive fields — EVERY rule type persists the
  // full envelope (conductor ruling, consolidated fix round): rule_name/
  // status/match_mode/redirect_pct apply uniformly; target_funnel_variant_id/
  // value_multiplier/checkpoint_page stay meaningful only for route_funnel_
  // variant (null otherwise) and redirect_pct only for redirect_direct_offer
  // (null otherwise) — both simply unused/ignored by the runtime for other
  // types, never fabricated.
  ruleName: string | null;
  status: string;
  matchMode: string | null;
  targetFunnelVariantId: number | null;
  valueMultiplier: number | null;
  checkpointPage: number | null;
  redirectPct: number | null;
  // F11 (0066): "When to redirect" — null = "Straight away, before the
  // auction" (today's redirect); 2..30 = "After the offer is shown" for this
  // many seconds. redirect_direct_offer only (null for every other type).
  redirectShowSeconds: number | null;
  // F11 (0066): "What the visitor sees" — 'banner' | 'animation', or null
  // (= banner). Kept only on an "After" rule.
  redirectDisplay: string | null;
}

// D5 mini-round: the SINGLE-rule validation core, extracted out of the array
// loop below so the variant-scoped rule CRUD (list/create/update/delete,
// mirroring the quote-routing-rules conventions — buildRoutingRuleFields) and
// the variant-PUT replace-set share the EXACT SAME validation and can never
// diverge. Pure (no DB reads — this module's routing-target resolution moved
// to quote_routing_rules in M3, so nothing here needs `db`/`variantId`/
// `funnelId` any more). Mechanical extraction only: identical short-circuit-
// per-field behavior (the FIRST error wins, matching the original loop's
// `continue`-on-first-error semantics byte-for-byte), identical Stage-A
// validateFunnelRule call, identical conditions_hash computation. Returns
// UNPREFIXED field-error keys (rule_type/target_offer_id/target_section_id/
// status/match_mode/value_multiplier/redirect_pct, plus `rule` for the whole-
// rule Stage-A verdict or a non-object entry) — prepareRules (below) prefixes
// them `rules.${i}.…`/`rules.${i}` for its array context; the CRUD handlers
// (createVariantRuleHandler/updateVariantRuleHandler) use them as-is. Verified
// behaviorally neutral for the array/replace-set path by re-running every
// existing covering suite after this extraction (leadgen-quotes-api.test.ts
// etc. — see the mini-round report), not asserted by reasoning alone.
function prepareOneRule(
  entry: unknown,
  allowlist: string[],
  storedPriority?: number,
): { rule: PreparedRule | null; errors: FieldErrors } {
  const errors: FieldErrors = {};
  if (!isRecord(entry)) {
    errors["rule"] = "each rule must be an object";
    return { rule: null, errors };
  }
  const ruleType = entry["rule_type"];
  if (typeof ruleType !== "string" || !(FUNNEL_RULE_TYPES as readonly string[]).includes(ruleType)) {
    errors["rule_type"] = `rule_type must be one of ${FUNNEL_RULE_TYPES.join("|")}`;
    return { rule: null, errors };
  }
  const targetOfferId = asIntOrNull(entry["target_offer_id"]);
  if (targetOfferId === INVALID) {
    errors["target_offer_id"] = "target_offer_id must be an integer id";
    return { rule: null, errors };
  }
  const targetSectionId = asIntOrNull(entry["target_section_id"]);
  if (targetSectionId === INVALID) {
    errors["target_section_id"] = "target_section_id must be an integer id";
    return { rule: null, errors };
  }
  const conditions = entry["conditions_json"] ?? entry["conditions"] ?? { groups: [] };
  const redirectUrl = trimmedString(entry["redirect_url"]);
  const redirectAllowlisted = asToggle(entry["redirect_url_allowlisted"]) ?? false;
  // Only an absent one is 100; orderProblem refuses what is no number.
  const priority = (entry["priority"] ?? 100) as number;
  const priorityIssue = orderProblem("Priority", priority, storedPriority);
  if (priorityIssue !== null) {
    errors["priority"] = priorityIssue;
    return { rule: null, errors };
  }

  // --- v2 envelope (rule_name / status / match_mode) — every rule type ---
  const ruleName = trimmedString(entry["rule_name"]);
  const statusRaw = entry["status"];
  const statusProvided = statusRaw === "active" || statusRaw === "disabled";
  if (statusRaw !== undefined && statusRaw !== null && statusRaw !== "" && !statusProvided) {
    errors["status"] = "status must be one of active|disabled";
    return { rule: null, errors };
  }
  const enabledRaw = entry["enabled"];
  const enabledExplicit = enabledRaw !== undefined && enabledRaw !== null && enabledRaw !== "";
  let status: string;
  let enabled: boolean;
  if (statusProvided) {
    status = statusRaw as string;
    // Round-4 P4b fix round (P4a's cited save-side bug, resolver.ts/
    // auction/engine.ts commits eb1969c/32990e8): BOTH evaluation planes
    // now gate on `enabled = 1 AND status != 'disabled'` — two
    // independently-writable axes over the SAME "is this rule on" concept.
    // When the envelope carries status WITHOUT an explicit enabled, derive
    // enabled FROM status (never default enabled=true independent of what
    // status says — the prior bug: an operator's Disable click could
    // persist status='disabled' while enabled stayed true/default, an
    // incoherent stored row).
    enabled = enabledExplicit ? (asToggle(enabledRaw) ?? true) : status !== "disabled";
  } else {
    enabled = asToggle(enabledRaw) ?? true;
    status = enabled ? "active" : "disabled";
  }
  const matchModeRaw = entry["match_mode"];
  let matchMode: string | null;
  if (matchModeRaw === "any") {
    matchMode = "any";
  } else if (matchModeRaw === "all" || matchModeRaw === undefined || matchModeRaw === null || matchModeRaw === "") {
    matchMode = null; // migration convention: NULL == 'all' (the default)
  } else {
    errors["match_mode"] = "match_mode must be one of all|any";
    return { rule: null, errors };
  }
  const valueMultiplierRaw = entry["value_multiplier"];
  let valueMultiplier: number | null = null;
  if (valueMultiplierRaw !== undefined && valueMultiplierRaw !== null && valueMultiplierRaw !== "") {
    if (typeof valueMultiplierRaw !== "number" || !Number.isFinite(valueMultiplierRaw) || valueMultiplierRaw <= 0) {
      errors["value_multiplier"] = "value_multiplier must be a positive number";
      return { rule: null, errors };
    }
    valueMultiplier = valueMultiplierRaw;
  }
  // §15.5 redirect_pct (0044, REAL NULL) — funnel.ts's resolveRedirectPct/
  // shouldRedirectForSession treat `redirect_pct ?? 0` as authoritative:
  // NULL/absent -> never redirect; an explicit 0 ALSO never redirects (both
  // legitimate, not errors); 100 -> always; anything outside 0..100 or
  // non-numeric is rejected. Meaningful only for redirect_direct_offer, but
  // parsed uniformly (harmless/unused by the runtime for other types).
  const redirectPctRaw = entry["redirect_pct"];
  let redirectPct: number | null = null;
  if (redirectPctRaw !== undefined && redirectPctRaw !== null && redirectPctRaw !== "") {
    if (typeof redirectPctRaw !== "number" || !Number.isFinite(redirectPctRaw) || redirectPctRaw < 0 || redirectPctRaw > 100) {
      errors["redirect_pct"] = "redirect_pct must be a number between 0 and 100";
      return { rule: null, errors };
    }
    redirectPct = redirectPctRaw;
  }

  // F11 (0066) — "When to redirect" on a "Redirect to offer" rule. Absent /
  // null / "" = "Straight away, before the auction" (today's redirect, exactly
  // as before); a whole number 2..30 = "After the offer is shown" for that
  // many seconds. "After" needs an Offer (its card is what is shown) and never
  // takes a raw URL (a URL has no card). "What the visitor sees" is a closed
  // value; it is kept only on an "After" rule. Checked before the Stage-A
  // verdict below so the operator reads these plain messages first. Other
  // rule types never carry either value.
  let redirectShowSeconds: number | null = null;
  let redirectDisplay: string | null = null;
  if (ruleType === "redirect_direct_offer") {
    const secondsRaw = entry["redirect_show_seconds"];
    if (secondsRaw !== undefined && secondsRaw !== null && secondsRaw !== "") {
      if (
        typeof secondsRaw !== "number" ||
        !Number.isInteger(secondsRaw) ||
        secondsRaw < REDIRECT_SHOW_SECONDS_MIN ||
        secondsRaw > REDIRECT_SHOW_SECONDS_MAX
      ) {
        errors["redirect_show_seconds"] = REDIRECT_SECONDS_RANGE_MESSAGE;
        return { rule: null, errors };
      }
      redirectShowSeconds = secondsRaw;
    }
    const displayRaw = entry["redirect_display"];
    if (displayRaw !== undefined && displayRaw !== null && displayRaw !== "") {
      if (displayRaw !== "banner" && displayRaw !== "animation") {
        errors["redirect_display"] = REDIRECT_DISPLAY_MESSAGE;
        return { rule: null, errors };
      }
      redirectDisplay = displayRaw;
    }
    if (redirectShowSeconds !== null) {
      if (targetOfferId === null) {
        errors["target_offer_id"] = REDIRECT_AFTER_NEEDS_OFFER_MESSAGE;
        return { rule: null, errors };
      }
      if (redirectUrl !== null) {
        errors["redirect_url"] = REDIRECT_AFTER_NO_RAW_URL_MESSAGE;
        return { rule: null, errors };
      }
    } else {
      redirectDisplay = null;
    }
  }

  // Rework M3/D5: the four auction-domain rule types NEVER carry a routing
  // target or a checkpoint (routing lives in leadgen_quote_routing_rules now)
  // — target_funnel_variant_id / checkpoint_page stay NULL. Every accepted
  // type is validated by the shared Stage-A validator (no local branch).
  const targetFunnelVariantId: number | null = null;
  const checkpointPage: number | null = null;

  const ruleInput: FunnelRuleInput = {
    rule_type: ruleType,
    target_offer_id: targetOfferId,
    target_section_id: targetSectionId,
    redirect_url: redirectUrl,
    redirect_url_allowlisted: redirectAllowlisted,
    conditions_json: conditions,
    // No priority: orderProblem has judged it above, and a stored fraction may stay.
  };
  const verdict = validateFunnelRule(ruleInput, allowlist);
  if (!verdict.ok) {
    errors["rule"] = verdict.errors.map((e) => `${e.code}: ${e.message}`).join("; ");
    return { rule: null, errors };
  }

  const conditionsJson = JSON.stringify(conditions);
  return {
    rule: {
      publicId: mintPublicId("funnel_rule"),
      ruleType: ruleType as FunnelRuleTypeV2,
      conditionsJson,
      conditionsHash: sha256Hex(conditionsJson),
      targetOfferId,
      targetSectionId,
      redirectUrl,
      redirectAllowlisted: redirectAllowlisted ? 1 : 0,
      redirectPct,
      priority,
      enabled: enabled ? 1 : 0,
      ruleName,
      status,
      matchMode,
      targetFunnelVariantId,
      valueMultiplier,
      checkpointPage,
      redirectShowSeconds,
      redirectDisplay,
    },
    errors: {},
  };
}

// Validate + prepare the funnel-rule replace-set (§15.5 + Round-4 P4b rule-
// model v2). Every rule type runs through prepareOneRule (the shared Stage-A
// validateFunnelRule core, above); `funnelId`/`variantId`/`db` are retained for
// signature stability (the save path passes them) though unused — routing-
// target + checkpoint derivation moved out to the quote routing rules, so no
// per-rule page lookup happens here any more.
async function prepareRules(
  db: D1Database,
  variantId: number,
  funnelId: number,
  raw: unknown,
  allowlist: string[],
): Promise<{ rules: PreparedRule[]; errors: FieldErrors }> {
  void funnelId;
  const errors: FieldErrors = {};
  if (!Array.isArray(raw)) {
    errors["rules"] = "rules must be an array";
    return { rules: [], errors };
  }
  const rules: PreparedRule[] = [];
  // Rules stored below 0 or with a fraction before that was refused: they save on as they are.
  const older = raw.some((r) => isRecord(r) && typeof r["priority"] === "number" && orderProblem("Priority", r["priority"]) !== null)
    ? (await db.prepare("SELECT public_id, priority FROM leadgen_funnel_rules WHERE variant_id = ?")
      .bind(variantId).all<{ public_id: string; priority: number }>()).results
    : [];

  for (let i = 0; i < raw.length; i++) {
    const entry: unknown = raw[i];
    const old = isRecord(entry)
      ? older.find((r) => r.priority === entry["priority"] && (typeof entry["public_id"] !== "string" || r.public_id === entry["public_id"]))
      : undefined;
    const { rule, errors: oneErrors } = prepareOneRule(entry, allowlist, old?.priority);
    if (Object.keys(oneErrors).length > 0) {
      for (const [key, message] of Object.entries(oneErrors)) {
        // "rule" (whole-entry/whole-rule errors) -> `rules.${i}`; every other
        // (field-specific) key -> `rules.${i}.${key}` — byte-identical to the
        // ORIGINAL loop's own prefixing before this extraction.
        errors[key === "rule" ? `rules.${i}` : `rules.${i}.${key}`] = message;
      }
      continue;
    }
    rules.push(rule!);
  }
  return { rules, errors };
}

// ---------------------------------------------------------------------------
// Round-4 P3a (D-3 pages model) — page/slot replace-set preparation
// ---------------------------------------------------------------------------

interface PreparedSlot {
  candidateSectionIds: number[];
  rulesJson: string | null;
  abAllocationsJson: string | null;
  slotRevision: number;
}

interface PreparedPage {
  name: string | null;
  slots: PreparedSlot[];
}

// The board submits a whole plan. Detect a stale tab even when the intervening
// edit was just an author label (which does not bump the visitor's version).
export function boardPagesTag(pages: readonly [pageId: string, name: string | null, slots: [id: number, revision: number][]][]): string {
  return '"' + sha256Hex(JSON.stringify(pages)) + '"';
}

function resolvedPagesTag(pages: ResolvedFunnelPage[], placementVariant?: string): string {
  const tag = boardPagesTag(pages.map(p => [p.public_id, p.name, p.slots.map(s => [s.id, s.slot_revision])]));
  // Empty page lists on two different versions must still have distinct tags.
  return placementVariant ? '"' + placementVariant + '-' + tag.slice(1) : tag;
}

function pageTagMatches(ifMatch: string | undefined, pages: ResolvedFunnelPage[], placementVariant?: string): boolean {
  if (ifMatch === undefined || ifMatch === "*") return true;
  const tag = resolvedPagesTag(pages, placementVariant);
  return ifMatch.split(",").some(t => t.trim().replace(/^W\//, "") === tag);
}

// Compare the submitted descriptors with the persisted slots before validating
// a replacement. An unchanged placement can predate today's authoring choices.
function sameStoredSlots(raw: unknown, stored: readonly ResolvedPageSlot[]): boolean {
  if (!Array.isArray(raw) || raw.length !== stored.length) return false;
  return stored.every((slot, i) => {
    const input = raw[i];
    if (!isRecord(input)) return false;
    const matchesRef = (ref: unknown, id: number) => ref === id || ref === String(id) ||
      slot.candidates.some(({ section }) => section.id === id && section.public_id === ref);
    if (slot.rules !== null) {
      const cases = input["cases"];
      return input["kind"] === "ruled" && matchesRef(input["default_section_id"], slot.rules.default_section_id) &&
        Array.isArray(cases) && cases.length === slot.rules.cases.length && slot.rules.cases.every((saved, j) =>
          isRecord(cases[j]) && matchesRef(cases[j].section_id, saved.section_id) &&
          JSON.stringify(cases[j].conditions) === JSON.stringify(saved.conditions));
    }
    if (slot.ab_allocations !== null) {
      const allocations = input["allocations"];
      return input["kind"] === "ab" && Array.isArray(allocations) && allocations.length === slot.ab_allocations.length &&
        slot.ab_allocations.every((saved, j) => isRecord(allocations[j]) &&
          matchesRef(allocations[j].section_id, saved.section_id) && allocations[j].bp === saved.bp);
    }
    const fixed = slot.candidates[0];
    return input["kind"] === "fixed" && fixed !== undefined && matchesRef(input["section_id"], fixed.section.id);
  });
}

function submittedPageName(input: unknown, stored: string | null): string | null {
  return input === undefined || input === stored ? stored : trimmedString(input);
}

// null means a structural save. An empty map means the submitted plan needs no writes.
function pageNameEdits(raw: unknown, stored: readonly ResolvedFunnelPage[]): Map<string, string | null> | null {
  if (!Array.isArray(raw) || raw.length !== stored.length) return null;
  const edits = new Map<string, string | null>();
  for (const [i, page] of stored.entries()) {
    const input = raw[i];
    if (!isRecord(input) || (input.page_id !== undefined && input.page_id !== page.public_id) ||
        !sameStoredSlots(input.slots, page.slots)) return null;
    const name = submittedPageName(input.name, page.name);
    if (name === page.name) continue;
    if (page.id < 0) return null; // A synthetic legacy page must be materialised to store a name.
    edits.set(page.public_id, name);
  }
  return edits;
}

// True when the plan only takes pages or slots away: every page sent is a stored
// one (by page_id, else by its place) under its stored name, holding only its own
// stored slots, unchanged and in the stored order. So it can name no new screen.
function onlyRemoves(raw: unknown, stored: readonly ResolvedFunnelPage[]): boolean {
  if (!Array.isArray(raw)) return false;
  let removed = raw.length < stored.length;
  let last = -1;
  for (const [i, input] of raw.entries()) {
    if (!isRecord(input) || !Array.isArray(input.slots)) return false;
    const at = input.page_id === undefined ? i : stored.findIndex(page => page.public_id === input.page_id);
    const page = stored[at];
    if (page === undefined || at <= last || submittedPageName(input.name, page.name) !== page.name) return false;
    last = at;
    let next = 0;
    for (const sent of input.slots) {
      while (next < page.slots.length && !sameStoredSlot(sent, page.slots[next]!)) next++;
      if (next++ >= page.slots.length) return false;
    }
    if (input.slots.length < page.slots.length) removed = true;
  }
  return removed;
}

// A fixed slot holds one screen; with more, the plan sent can't name them all.
function sameStoredSlot(sent: unknown, slot: ResolvedPageSlot): boolean {
  return (slot.rules !== null || slot.ab_allocations !== null || slot.candidates.length === 1) && sameStoredSlots([sent], [slot]);
}

// A label edit does not change content_version. Check both the version and the
// labels in the write itself so a concurrent rename cannot be lost in a rebuild.
const boardPlanCurrent = `content_version = ? AND NOT EXISTS (
  SELECT 1 FROM json_each(?) saved LEFT JOIN leadgen_funnel_pages p
    ON p.variant_id = leadgen_funnel_variants.id AND p.public_id = saved.key
  WHERE p.id IS NULL OR p.name IS NOT saved.value)`;

// Byte-lean content compare for the revision-diff below — re-serializes the
// OLD (parsed) shape the SAME way the new one is built, so an unchanged
// slot keeps its revision and an edited one bumps (§16.2 discipline).
function slotContentKey(rulesJson: string | null, abAllocationsJson: string | null): string {
  return `${rulesJson ?? ""}|${abAllocationsJson ?? ""}`;
}

// Validate + prepare the FULL pages/slots/candidates replace-set (§15.3
// membership rules apply identically to page-model sections — the SAME
// activity/vertical/active checks resolveSectionOrder already enforces,
// reused via resolveRowSection). `oldPages` (the variant's CURRENT resolved
// structure, loaded before the caller's atomic delete+reinsert) is used
// ONLY to carry forward a slot's revision when its rules/allocations are
// byte-unchanged at the same (page, slot) coordinate — any content change,
// added/removed slot, or reordering bumps it (a fresh, clean re-bucket).
// Collects every `*section_id` value anywhere in a pages payload. Deliberately
// tolerant and shape-agnostic: it is only a prefetch hint (see preparePages),
// so over-collecting costs nothing and under-collecting costs one extra read.
function collectSectionRefStrings(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectSectionRefStrings(item, out);
    return;
  }
  if (!isRecord(node)) return;
  for (const [key, value] of Object.entries(node)) {
    if (key.endsWith("section_id") && (typeof value === "string" || typeof value === "number")) {
      const s = String(value);
      if (s !== "") out.add(s);
    } else {
      collectSectionRefStrings(value, out);
    }
  }
}

// Resolves those refs in one wave per id KIND, keyed by the original ref string
// so callers look up with exactly what the payload carried. Section refs are
// dual-id (numeric row id or public id), which is why they split into two
// statements — the same split resolveRowSection makes one ref at a time.
async function prefetchSectionRefs(db: D1Database, raw: unknown): Promise<Map<string, LeadgenSectionRow>> {
  const out = new Map<string, LeadgenSectionRow>();
  const refs = new Set<string>();
  collectSectionRefStrings(raw, refs);
  if (refs.size === 0) return out;

  const byNumericId = new Map<number, string>();
  const byPublicId = new Map<string, string>();
  for (const ref of refs) {
    const selector = idSelector("section", ref);
    if (selector === null) continue; // malformed — resolveRowSection reports it
    if (selector.column === "id") byNumericId.set(Number(selector.value), ref);
    else byPublicId.set(String(selector.value), ref);
  }

  const loadChunked = async <K extends string | number>(
    column: "id" | "public_id",
    keys: Map<K, string>,
  ): Promise<void> => {
    const list = [...keys.keys()];
    for (let i = 0; i < list.length; i += 80) {
      const chunk = list.slice(i, i + 80);
      if (chunk.length === 0) continue;
      const rows = await db
        .prepare(`SELECT * FROM leadgen_sections WHERE ${column} IN (${chunk.map(() => "?").join(",")})`)
        .bind(...chunk)
        .all<LeadgenSectionRow>();
      for (const row of rows.results ?? []) {
        const ref = keys.get((column === "id" ? row.id : row.public_id) as K);
        if (ref !== undefined) out.set(ref, row);
      }
    }
  };

  await Promise.all([loadChunked("id", byNumericId), loadChunked("public_id", byPublicId)]);
  return out;
}

async function preparePages(
  db: D1Database,
  quote: LeadgenQuoteRow,
  raw: unknown,
  oldPages: readonly ResolvedFunnelPage[],
  placementSource?: LeadgenSectionRow,
  removal = false,
): Promise<{ pages: PreparedPage[]; errors: FieldErrors }> {
  const errors: FieldErrors = {};
  if (!Array.isArray(raw) || raw.length === 0) {
    errors["pages"] = "pages must be a non-empty array";
    return { pages: [], errors };
  }
  const quoteVerticals = new Set(parseStringArray(quote.verticals_json));

  // Every section this payload references, resolved in ONE wave rather than one
  // round trip per slot (16 of the save's 95 waves on a 16-page variant, and it
  // grew with the page count — the reason a big quote felt so much worse than a
  // small one). The pre-scan is a HINT ONLY: resolveRef still falls back to a
  // live read for anything the walker did not collect, so no correctness here
  // depends on the walker being exhaustive, and the checks below are unchanged.
  const prefetchedSections = await prefetchSectionRefs(db, raw);
  // Library validation and duplication use one source snapshot. The batch
  // checks its versions and membership fields before committing the placement.
  if (placementSource) prefetchedSections.set(String(placementSource.id), placementSource);

  const resolveRef = async (ref: unknown, path: string): Promise<number | null> => {
    if (ref === undefined || ref === null || ref === "") {
      errors[path] = "section_id is required";
      return null;
    }
    const section = prefetchedSections.get(String(ref)) ?? (await resolveRowSection(db, String(ref)));
    if (section === null) {
      errors[path] = describeUnknownSectionRef(String(ref));
      return null;
    }
    // Every screen in a removal is stored already: one that no longer fits may stay.
    if (removal) return section.id;
    if (section.status !== "active") {
      errors[path] = describeInactiveSection(section);
      return null;
    }
    if (section.activity !== quote.activity) {
      errors[path] = describeActivityMismatch(section, quote.activity);
      return null;
    }
    if (quoteVerticals.size > 0 && !quoteVerticals.has(section.vertical)) {
      errors[path] = describeVerticalMismatch(section, quoteVerticals);
      return null;
    }
    return section.id;
  };

  const pages: PreparedPage[] = [];
  for (let pi = 0; pi < raw.length; pi++) {
    const pageRaw = raw[pi];
    const pagePath = `pages.${pi}`;
    if (!isRecord(pageRaw)) {
      errors[pagePath] = "each page must be an object";
      continue;
    }
    const storedPage = pageRaw["page_id"] === undefined ? oldPages[pi]
      : oldPages.find(page => page.public_id === pageRaw["page_id"]);
    const name = submittedPageName(pageRaw["name"], storedPage?.name ?? null);
    const slotsRaw = pageRaw["slots"];
    if (!Array.isArray(slotsRaw)) {
      errors[`${pagePath}.slots`] = "slots must be an array";
      continue;
    }
    // Rework §4.3-15 (S5.3): an EMPTY page (slots: []) is a LEGAL authoring
    // state, not a save-time error. The board's "+ Add page" persists an empty
    // placeholder the operator fills next (its A-1 empty-state copy literally
    // says "...or click + Add page."), and the ">=1 page with >=1 section"
    // guarantee is an ACTIVATION-preflight check (computeReworkActivationProblems
    // — "Funnel '<name>' needs at least one page with a section."), NOT a
    // per-save rejection. The old `slotsRaw.length === 0 -> 400` 400'd every
    // "+ Add page" on a fresh funnel. An empty page persists as a page row with
    // zero slot rows; the resolver composes it as a no-op (sectionsFromPages
    // skips slotless pages — no empty step, progress denominator unchanged).
    if (slotsRaw.length === 0) {
      pages.push({ name, slots: [] });
      continue;
    }
    const slots: PreparedSlot[] = [];
    for (let si = 0; si < slotsRaw.length; si++) {
      const slotRaw = slotsRaw[si];
      const path = `${pagePath}.slots.${si}`;
      if (!isRecord(slotRaw)) {
        errors[path] = "each slot must be an object";
        continue;
      }
      const kind = slotRaw["kind"];
      if (kind === "fixed") {
        const sectionId = await resolveRef(slotRaw["section_id"], `${path}.section_id`);
        if (sectionId === null) continue;
        slots.push({ candidateSectionIds: [sectionId], rulesJson: null, abAllocationsJson: null, slotRevision: 0 });
      } else if (kind === "ruled") {
        const casesRaw = slotRaw["cases"];
        if (!Array.isArray(casesRaw) || casesRaw.length === 0) {
          errors[`${path}.cases`] = "a ruled slot requires at least one case";
          continue;
        }
        const candidateIds = new Set<number>();
        const cases: { conditions: { groups: unknown[] }; section_id: number }[] = [];
        let bad = false;
        for (let ci = 0; ci < casesRaw.length; ci++) {
          const caseRaw = casesRaw[ci];
          const casePath = `${path}.cases.${ci}`;
          if (!isRecord(caseRaw)) {
            errors[casePath] = "each case must be an object";
            bad = true;
            continue;
          }
          const conditions = caseRaw["conditions"];
          if (!isRecord(conditions) || !Array.isArray(conditions["groups"])) {
            errors[`${casePath}.conditions`] = "conditions must be an object { groups: [...] }";
            bad = true;
            continue;
          }
          // OWNER 2026-10-22: an "or" group across conditions must be named
          // like every other rule's (auction-rules.ts orGroupConditionError).
          const groupsRaw = conditions["groups"] as unknown[];
          let orGroupError: string | null = null;
          for (let gi = 0; gi < groupsRaw.length && orGroupError === null; gi++) {
            const g = groupsRaw[gi];
            if (isRecord(g)) orGroupError = orGroupConditionError(g, `conditions.groups[${gi}]`);
          }
          if (orGroupError !== null) {
            errors[`${casePath}.conditions`] = orGroupError;
            bad = true;
            continue;
          }
          // Entry-known-only field scope (roast MAJOR-4): an answer-field
          // condition is REJECTED with plain language, never a jargon code.
          const scopeError = validateSlotRuleFieldScope({
            groups: conditions["groups"] as { field: string; op: string }[],
          } as Parameters<typeof validateSlotRuleFieldScope>[0]);
          if (scopeError !== null) {
            errors[`${casePath}.conditions`] = scopeError;
            bad = true;
            continue;
          }
          const sectionId = await resolveRef(caseRaw["section_id"], `${casePath}.section_id`);
          if (sectionId === null) {
            bad = true;
            continue;
          }
          candidateIds.add(sectionId);
          cases.push({ conditions: conditions as { groups: unknown[] }, section_id: sectionId });
        }
        const defaultSectionId = await resolveRef(slotRaw["default_section_id"], `${path}.default_section_id`);
        if (defaultSectionId === null) bad = true;
        else candidateIds.add(defaultSectionId);
        if (bad) continue;
        slots.push({
          candidateSectionIds: [...candidateIds],
          rulesJson: JSON.stringify({ cases, default_section_id: defaultSectionId }),
          abAllocationsJson: null,
          slotRevision: 0,
        });
      } else if (kind === "ab") {
        const allocRaw = slotRaw["allocations"];
        if (!Array.isArray(allocRaw) || allocRaw.length === 0) {
          errors[`${path}.allocations`] = "an A/B slot requires at least one allocation";
          continue;
        }
        const allocations: { section_id: number; bp: number }[] = [];
        let sum = 0;
        let bad = false;
        for (let ai = 0; ai < allocRaw.length; ai++) {
          const a = allocRaw[ai];
          const allocPath = `${path}.allocations.${ai}`;
          if (!isRecord(a)) {
            errors[allocPath] = "each allocation must be an object";
            bad = true;
            continue;
          }
          const sectionId = await resolveRef(a["section_id"], `${allocPath}.section_id`);
          const bp = a["bp"];
          if (typeof bp !== "number" || !Number.isInteger(bp) || bp < 0 || bp > 10000) {
            errors[`${allocPath}.bp`] = "bp must be an integer 0..10000";
            bad = true;
          }
          if (sectionId === null) {
            bad = true;
            continue;
          }
          if (typeof bp === "number" && Number.isInteger(bp)) {
            allocations.push({ section_id: sectionId, bp });
            sum += bp;
          }
        }
        if (!bad && sum !== 10000) {
          errors[`${path}.allocations`] = `an A/B slot's allocations must sum to 10000 (100%), got ${sum}`;
          bad = true;
        }
        if (bad) continue;
        slots.push({
          candidateSectionIds: allocations.map((a) => a.section_id),
          rulesJson: null,
          abAllocationsJson: JSON.stringify(allocations),
          slotRevision: 0,
        });
      } else {
        errors[path] = "a slot's kind must be one of fixed|ruled|ab";
      }
    }
    pages.push({ name, slots });
  }

  // slot_revision diffing: position-matched against the PRE-SAVE structure.
  // Unchanged content at the same (page, slot) coordinate keeps its revision;
  // anything else (new content, new slot, reordering) starts a fresh
  // revision-0 lineage bump from the old value (or 0 for a brand-new slot).
  for (let pi = 0; pi < pages.length; pi++) {
    const oldPage = oldPages[pi];
    const page = pages[pi];
    if (page === undefined) continue;
    for (let si = 0; si < page.slots.length; si++) {
      const newSlot = page.slots[si];
      const oldSlot = oldPage?.slots[si];
      if (newSlot === undefined) continue;
      const newKey = slotContentKey(newSlot.rulesJson, newSlot.abAllocationsJson);
      if (oldSlot === undefined) {
        // A brand-new slot has no PRIOR bucketing to invalidate — start clean.
        newSlot.slotRevision = 0;
      } else {
        // BUG GUARD: JSON.stringify(null) is the 4-char STRING "null", not
        // actual null — feeding that through unconditionally would make
        // slotContentKey's `?? ""` fallback never fire on the OLD side,
        // permanently mismatching a genuinely unchanged null/null slot
        // against the NEW side's real `null` values.
        const oldKey = slotContentKey(
          oldSlot.rules === null ? null : JSON.stringify(oldSlot.rules),
          oldSlot.ab_allocations === null ? null : JSON.stringify(oldSlot.ab_allocations),
        );
        newSlot.slotRevision = oldKey === newKey ? oldSlot.slot_revision : oldSlot.slot_revision + 1;
      }
    }
  }

  return { pages, errors };
}

// Round-4 P3a item 4 (P3b-found coherence gap): the legacy `sections`
// replace-set used to leave a page-bearing variant's leadgen_funnel_pages /
// _page_slots rows ORPHANED — nothing re-links them once their
// variant_sections rows are replaced, so loadVariantPages kept resolving a
// STALE page/slot tree alongside the freshly-saved flat section list. This
// wraps the fresh, already-ordered section list into one page + one fixed
// slot per section — the SAME shape 0042's migration backfills a legacy row
// into — so a `sections` save never goes stale, whether or not the variant
// previously had a REAL page/slot structure (a variant that has never used
// `pages` simply gets one minted fresh, every save; harmless and idempotent).
//
// Statement shape mirrors forkVariantHandler's clone batch (below): every
// page/slot is pre-minted a public_id app-side, then linked via a
// `(SELECT id FROM ... WHERE public_id = ?)` subquery — no `.meta.last_row_id`
// forwarding, so this joins the SAME atomic `statements` array/batch as the
// variant_sections delete+reinsert the caller just pushed (must be called
// AFTER that, so the UPDATE below finds live rows to attach to).
function pushSectionPageWrapStatements(
  db: D1Database,
  statements: D1PreparedStatement[],
  variantId: number,
  sectionItems: readonly SectionOrderItem[],
): void {
  statements.push(db.prepare("DELETE FROM leadgen_funnel_pages WHERE variant_id = ?").bind(variantId));
  for (const item of sectionItems) {
    const pagePublicId = mintPublicId("funnel_page");
    statements.push(
      db
        .prepare("INSERT INTO leadgen_funnel_pages (public_id, variant_id, position, name) VALUES (?, ?, ?, NULL)")
        .bind(pagePublicId, variantId, item.position),
    );
    statements.push(
      db
        .prepare(
          `INSERT INTO leadgen_funnel_page_slots (page_id, position, slot_revision, rules_json, ab_allocations_json)
           VALUES ((SELECT id FROM leadgen_funnel_pages WHERE public_id = ?), 0, 0, NULL, NULL)`,
        )
        .bind(pagePublicId),
    );
    statements.push(
      db
        .prepare(
          `UPDATE leadgen_funnel_variant_sections
             SET page_id = (SELECT id FROM leadgen_funnel_pages WHERE public_id = ?),
                 slot_id = (SELECT s.id FROM leadgen_funnel_page_slots s
                              JOIN leadgen_funnel_pages p ON p.id = s.page_id
                             WHERE p.public_id = ?)
           WHERE variant_id = ? AND section_id = ? AND position = ?`,
        )
        .bind(pagePublicId, pagePublicId, variantId, item.section_id, item.position),
    );
  }
}

// Round-4 P3a review round (adversarial minor-3): forkVariantHandler and
// duplicateQuoteHandler used to clone a source variant's sections as bare
// leadgen_funnel_variant_sections rows -- silently FLATTENING any real page/
// slot structure (an A/B or ruled slot with N candidates) into N sequential
// MANDATORY single-candidate pages. This is the shared clone both handlers
// now call instead: fresh page/slot public ids, rules_json/ab_allocations_
// json copied VERBATIM (their embedded section_id values reference the
// GLOBAL leadgen_sections catalog, not a per-variant row, so they stay
// valid across variants; a quote that copies screens remaps those ids), slot_revision RESET to 0 (a
// fresh lineage -- the clone has never been re-bucketed), candidates re-
// keyed to the NEW variant's OWN leadgen_funnel_variant_sections rows (the
// source's variant_section rows belong to a DIFFERENT variant_id and can
// never be reused). Subquery-linked into the caller's SAME atomic
// `statements` array/batch -- the same public-id-subquery idiom this file
// already uses throughout. A shared first page and its candidates belong to
// the new quote directly. Both owner types resolve by public id in the batch.
function pushPageCloneStatements(
  db: D1Database,
  statements: D1PreparedStatement[],
  newOwnerPublicId: string,
  sourcePages: readonly ResolvedFunnelPage[],
  sectionIdMap?: ReadonlyMap<number, number>,
  owner: "variant" | "quote" = "variant",
): { pages: number; slots: number; candidates: number } {
  const sectionId = (id: number): number => sectionIdMap?.get(id) ?? id;
  const insertPage = owner === "quote"
    ? `INSERT INTO leadgen_funnel_pages (public_id, quote_id, position, name)
       VALUES (?, (SELECT id FROM leadgen_quotes WHERE public_id = ?), ?, ?)`
    : `INSERT INTO leadgen_funnel_pages (public_id, variant_id, position, name)
       VALUES (?, (SELECT id FROM leadgen_funnel_variants WHERE public_id = ?), ?, ?)`;
  const insertCandidate = (owner === "quote"
    ? `INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position, page_id, slot_id)
       VALUES ((SELECT id FROM leadgen_quotes WHERE public_id = ?), ?, ?, `
    : `INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position, page_id, slot_id)
       VALUES ((SELECT id FROM leadgen_funnel_variants WHERE public_id = ?), ?, ?, `) +
    `(SELECT id FROM leadgen_funnel_pages WHERE public_id = ?),
     (SELECT s.id FROM leadgen_funnel_page_slots s JOIN leadgen_funnel_pages p ON p.id = s.page_id
      WHERE p.public_id = ? AND s.position = ?))`;
  let pages = 0;
  let slots = 0;
  let candidates = 0;
  let sectionRowPosition = 0;
  for (const page of sourcePages) {
    const pagePublicId = mintPublicId("funnel_page");
    statements.push(db.prepare(insertPage).bind(pagePublicId, newOwnerPublicId, page.position, page.name));
    pages += 1;
    for (const slot of page.slots) {
      let rules = slot.rules;
      let allocations = slot.ab_allocations;
      if (sectionIdMap?.size) {
        if (rules) rules = {
          ...rules,
          cases: rules.cases.map(entry => ({ ...entry, section_id: sectionId(entry.section_id) })),
          default_section_id: sectionId(rules.default_section_id),
        };
        if (allocations) allocations = allocations.map(entry => ({ ...entry, section_id: sectionId(entry.section_id) }));
      }
      statements.push(
        db
          .prepare(
            `INSERT INTO leadgen_funnel_page_slots (page_id, position, slot_revision, rules_json, ab_allocations_json)
             VALUES ((SELECT id FROM leadgen_funnel_pages WHERE public_id = ?), ?, 0, ?, ?)`,
          )
          .bind(
            pagePublicId,
            slot.position,
            rules !== null ? JSON.stringify(rules) : null,
            allocations !== null ? JSON.stringify(allocations) : null,
          ),
      );
      slots += 1;
      for (const candidate of slot.candidates) {
        statements.push(db.prepare(insertCandidate).bind(
          newOwnerPublicId, sectionId(candidate.section.id), sectionRowPosition++, pagePublicId, pagePublicId, slot.position,
        ));
        candidates += 1;
      }
    }
  }
  return { pages, slots, candidates };
}

interface LibraryPlacement {
  variant: LeadgenFunnelVariantRow;
  oldPages: ResolvedFunnelPage[];
  pageIndex: number;
  source: LeadgenSectionRow;
  copyId: number | null;
  own: Awaited<ReturnType<typeof withOwnQuestions>>;
}

// The read API nests ruled values under rules and fixed ids under candidates.
// Build the same write descriptors as the board's slotToPut from stored pages.
function pagesWithPlacement({ oldPages, pageIndex, source }: LibraryPlacement) {
  const pages = oldPages.map(page => ({
    name: page.name,
    slots: page.slots.map((slot): Record<string, unknown> => {
      if (slot.rules) return { kind: "ruled", ...slot.rules };
      if (slot.ab_allocations) return { kind: "ab", allocations: slot.ab_allocations };
      return { kind: "fixed", section_id: slot.candidates[0]?.section.id };
    }),
  }));
  if (pageIndex === pages.length) pages.push({ name: null, slots: [] });
  pages[pageIndex]!.slots.push({ kind: "fixed", section_id: source.id });
  return pages;
}

// Persist only the addition. The legacy resolver synthesizes one page and slot
// per flat attachment until the first real page exists, so materialize those
// wrappers together and link their original candidate rows in place.
function pushLibraryPlacement(db: D1Database, statements: D1PreparedStatement[], placement: LibraryPlacement): void {
  const { variant, oldPages, pageIndex, source, copyId } = placement;
  const pageId = `(SELECT p.id FROM leadgen_funnel_pages p JOIN leadgen_funnel_variants v ON v.id = p.variant_id
    WHERE p.public_id = ?1)`;
  const slotId = `(SELECT id FROM leadgen_funnel_page_slots WHERE page_id = ${pageId} AND position = ?2)`;
  function insertPage(position: number, name: string | null): string {
    const publicId = mintPublicId("funnel_page");
    statements.push(db.prepare(`INSERT INTO leadgen_funnel_pages (public_id, variant_id, position, name)
      VALUES (?, (SELECT id FROM leadgen_funnel_variants WHERE id = ?), ?, ?)`)
      .bind(publicId, variant.id, position, name));
    return publicId;
  }
  function insertFixedSlot(publicId: string, position: number): void {
    statements.push(db.prepare(`INSERT INTO leadgen_funnel_page_slots (page_id, position, slot_revision)
      VALUES (${pageId}, ?2, 0)`).bind(publicId, position));
  }
  const target = oldPages[pageIndex];
  let targetId = target?.public_id;
  for (const page of oldPages) {
    if (page.id > 0) continue;
    const publicId = insertPage(page.position, page.name);
    insertFixedSlot(publicId, 0);
    statements.push(db.prepare(`UPDATE leadgen_funnel_variant_sections SET page_id = ${pageId}, slot_id = ${slotId}
      WHERE id = ?3 AND variant_id = ?4`).bind(publicId, 0, page.slots[0]!.candidates[0]!.variant_section_id, variant.id));
    if (target === page) targetId = publicId;
  }
  targetId ??= insertPage((oldPages.at(-1)?.position ?? -1) + 1, null);
  const slotPosition = (target?.slots.at(-1)?.position ?? -1) + 1;
  insertFixedSlot(targetId, slotPosition);
  // Since migration 0042, candidate.position is a per-variant unique tiebreaker.
  // Page and slot positions carry the visitor order.
  statements.push(db.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position, page_id, slot_id)
    VALUES (?3, ?4, (SELECT COALESCE(MAX(position), -1) + 1 FROM leadgen_funnel_variant_sections WHERE variant_id = ?3),
            ${pageId}, ${slotId})`).bind(targetId, slotPosition, variant.id, copyId ?? source.id));
}

export async function placeFunnelSectionHandler(c: AdminContext): Promise<Response> {
  const invalid = (fields: FieldErrors) => c.json({ error: "Validation failed", fields }, 400);
  const body = await readJsonBody(c);
  if (!body) return invalid({ body: "Invalid JSON body" });
  const { section_id: sectionId, page, as } = body;
  if (typeof sectionId !== "string" || !sectionId.trim()) return invalid({ section_id: "section_id is required" });
  if (page !== "new" && (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1)) {
    return invalid({ page: "Choose an existing page or a new page at the end." });
  }
  if (as !== "copy" && as !== "same") return invalid({ as: "Choose a copy or the same section." });
  const db = c.env.DB;
  const funnel = await resolveFunnelRow(db, c.req.param("id") ?? "");
  if (!funnel) return invalid({ funnel: "Funnel not found." });
  const variant = (await readActiveFunnelVariants(db, funnel.id))[0];
  if (!variant) return invalid({ funnel: "This funnel has no active variant to save into." });
  const [oldPages, source] = await Promise.all([loadVariantPages(db, variant.id), resolveRowSection(db, sectionId)]);
  const stalePage = "The pages changed. Reload the board and try again.";
  if (!pageTagMatches(c.req.header("If-Match"), oldPages, variant.public_id)) return invalid({ page: stalePage });
  const pageIndex = page === "new" ? oldPages.length : page - 1;
  if (page !== "new" && !oldPages[pageIndex]) return invalid({ page: "Choose an existing page or a new page at the end." });
  if (!source) return invalid({ [`pages.${pageIndex}.slots.${oldPages[pageIndex]?.slots.length ?? 0}.section_id`]: describeUnknownSectionRef(sectionId) });
  // Slice 3.1c: a placement that would switch the funnel's engine is refused (a copy draws as its source).
  const refused = await engineSwitchRefusal(c.env, { placed: [{ variantId: variant.id, section: source }] });
  if (refused) return c.json(refused, 409);

  // A copy keeps its questions only where the funnel doesn't ask them yet.
  const own = as === "copy" && await versionAsks(db, variant.public_id, [source]) ? await withOwnQuestions(c, source) : null;
  // A fresh clone id can be retried. Keep the chosen version and page snapshot
  // throughout: a concurrent board change must never redirect a placement.
  const place = async () => putVariant(c, {
    variant, oldPages, pageIndex, source, own, copyId: as === "copy" ? await nextCloneId(db, "leadgen_sections") : null,
  });
  try {
    const response = await retryCloneIdConflict(c, place);
    if (response.status === 404) return invalid({ page: stalePage });
    if (response.status === 409) return invalid({ section_id: ((await response.json()) as { error: string }).error });
    return response;
  } catch (error) {
    if (isPagePlanConflict(error)) return invalid({ page: stalePage });
    // A concurrently deleted variant has no row left to bump. The FK / NOT
    // NULL page links still roll the whole batch back, including the clone.
    if (!await resolveVariantRow(db, variant.public_id)) return invalid({ page: stalePage });
    throw error;
  }
}

export async function putVariantHandler(c: AdminContext): Promise<Response> {
  return retryChangedPagePlan(c, () => putVariant(c));
}

async function putVariant(c: AdminContext, placement?: LibraryPlacement): Promise<Response> {
  const variant = placement?.variant ?? await resolveVariantRow(c.env.DB, c.req.param("id") ?? "");
  if (variant === null) return c.json({ error: "Not Found" }, 404);
  const body: Record<string, unknown> | null = placement ? { pages: pagesWithPlacement(placement) } : await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const owner = await quoteOfVariant(c.env.DB, variant);
  if (owner === null) return c.json({ error: "Not Found" }, 404);

  // B1: refuse a variant_label CHANGE on an ACTIVE arm while the funnel has a
  // running test — relabelling reorders the ab-hash arm set (assignVariant sorts
  // by variant_label), silently remapping every session's bucket to a DIFFERENT
  // arm with no revision bump. Only a real change is blocked (a no-op relabel or a
  // save that omits variant_label is unaffected, as are allocation/lander edits).
  if (body["variant_label"] !== undefined) {
    const newLabel = trimmedString(body["variant_label"]);
    if (
      newLabel !== null &&
      newLabel !== variant.variant_label &&
      variant.status === "active" &&
      (await funnelHasRunningTest(c.env.DB, variant.funnel_id))
    ) {
      return c.json({ error: RUNNING_TEST_ARM_LOCK_MESSAGE }, 409);
    }
  }

  const errors: FieldErrors = {};

  // --- scalar / lander / design / auction fields (merge over existing) ------
  let landerEnabled = variant.lander_enabled;
  if (body["lander_enabled"] !== undefined) {
    const v = asToggle(body["lander_enabled"]);
    if (v === null) errors["lander_enabled"] = "lander_enabled must be a boolean";
    else landerEnabled = v ? 1 : 0;
  }
  const landerHeadline = body["lander_headline"] !== undefined ? trimmedString(body["lander_headline"]) : variant.lander_headline;
  const landerSub = body["lander_subheadline"] !== undefined ? trimmedString(body["lander_subheadline"]) : variant.lander_subheadline;
  const landerBody = body["lander_body_json"] !== undefined ? jsonStringOrNull(body["lander_body_json"]) : variant.lander_body_json;
  let landerCta = body["lander_cta_json"] !== undefined ? jsonStringOrNull(body["lander_cta_json"]) : variant.lander_cta_json;
  if (body.lander_popup !== undefined) {
    const cta = landerCta === null ? {} : parseJsonColumn(landerCta);
    if (typeof body.lander_popup !== "boolean" || !isRecord(cta)) {
      errors.lander_popup = "Choose whether to show the lander as a pop-up with valid button settings.";
    } else if (body.lander_popup !== (cta.dynamic_popup === true)) {
      if (body.lander_popup) cta.dynamic_popup = true;
      else delete cta.dynamic_popup;
      landerCta = Object.keys(cta).length ? JSON.stringify(cta) : null;
    }
  }
  const landerHeroUrl = body["lander_hero_media_url"] !== undefined ? trimmedString(body["lander_hero_media_url"]) : variant.lander_hero_media_url;

  let designId = variant.funnel_design_id;
  if (body["funnel_design_id"] !== undefined) {
    const v = trimmedString(body["funnel_design_id"]);
    designId = v ?? "default"; // §14.1 unknown/blank id resolves to default at render
    // INT-F12a: the picker shows a stored alias ('default') by its resolved id
    // ('default-funnel'). The same design is not a change; keep the stored id.
    if (getFunnelDesign(designId).id === getFunnelDesign(variant.funnel_design_id).id) designId = variant.funnel_design_id;
  }

  let auctionId: number | null = variant.auction_id;
  if (body["auction_id"] !== undefined) {
    const parsed = asIntOrNull(body["auction_id"]);
    if (parsed === INVALID) errors["auction_id"] = "auction_id must be an integer id";
    else if (parsed === null) auctionId = null;
    else {
      // §15 "optional FK picker" — the auction is created in P9; here we only
      // verify the referenced leadgen_auctions row exists.
      const exists = await c.env.DB.prepare("SELECT id FROM leadgen_auctions WHERE id = ? LIMIT 1").bind(parsed).first<{ id: number }>();
      if (!exists) errors["auction_id"] = describeMissingReference("Auction");
      else auctionId = parsed;
    }
  }

  let variantLabel = variant.variant_label;
  if (body["variant_label"] !== undefined) {
    const v = trimmedString(body["variant_label"]);
    if (v !== null) variantLabel = v;
  }
  // Rework M1 (§4.3-10): no is_control axis — a variant is the funnel's single
  // active variant (no test) or an A/B arm; there is no control flag to set.
  // Rework M5: a variant's A/B frame_template_id override (NULL = inherit the
  // funnel's template). Absent key = column untouched.
  let frameTemplateId: number | null = variant.frame_template_id;
  if (body["frame_template_id"] !== undefined) {
    const parsed = asIntOrNull(body["frame_template_id"]);
    if (parsed === INVALID) errors["frame_template_id"] = "frame_template_id must be an integer id";
    else if (parsed === null) frameTemplateId = null;
    else {
      const ex = await c.env.DB.prepare("SELECT id FROM leadgen_frame_templates WHERE id = ? LIMIT 1").bind(parsed).first<{ id: number }>();
      if (!ex) errors["frame_template_id"] = describeMissingReference("Template");
      else frameTemplateId = parsed;
    }
  }
  let trafficBp = variant.traffic_allocation_bp;
  if (body["traffic_allocation_bp"] !== undefined) {
    const v = body["traffic_allocation_bp"];
    // Range-check here; a CHANGE on a running test's active arm is refused
    // below (§16.2 — rebalance via stop→edit→start). Draft allocations are
    // tuned freely (start is the hard Σ gate). UI sends bp (= percent * 100).
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 10000) errors["traffic_allocation_bp"] = "traffic_allocation_bp must be an integer 0..10000";
    else trafficBp = v;
  }

  // --- v2.5 §4.5/§4.7: frame_overrides_json (ADDITIVE — absent key = column
  // untouched, so pre-0041 callers/harnesses are byte-unaffected). Validation
  // reuses the serve-side split (resolveFrameComposition): the frame groups
  // through validateFrameConfig-over-sparse, the `theme` part through
  // validateTheme (palette-role rules). 400 + §3.6 problems on any
  // error-severity row (14 §14.3 — an invalid overrides patch is never
  // persisted); warnings persist WITH the save.
  const overridesProvided = body["frame_overrides_json"] !== undefined;
  let overridesJson: string | null = null;
  const overridesProblems: Problem[] = [];
  if (overridesProvided) {
    const raw = body["frame_overrides_json"];
    if (raw === null) {
      overridesJson = null; // explicit clear — back to "no overrides"
    } else if (!isRecord(raw)) {
      errors["frame_overrides_json"] = "frame_overrides_json must be a JSON object or null";
    } else {
      // §4.5: `template`/`version` are funnel-level fields — the overrides
      // merge DROPS them (effectiveFrame layer 3), so accepting them here
      // would silently ignore operator intent (an overrides patch may never
      // switch templates). REJECT with a path-precise problem rather than
      // stripping.
      for (const funnelLevelKey of ["template", "version"] as const) {
        if (raw[funnelLevelKey] !== undefined) {
          overridesProblems.push({
            path: `frame_overrides.${funnelLevelKey}`,
            scope: "frame",
            severity: "error",
            message:
              funnelLevelKey === "template"
                ? "Variant overrides can't switch the funnel-layout template — the template is a funnel-level setting (change it in the funnel's layout settings)."
                : "Variant overrides can't carry a version field — it belongs to the funnel-level layout settings.",
          });
        }
      }
      // v3.1 §10.1: `theme_id` is a NEW top-level key (frame_overrides_json.
      // theme_id) — an A/B assignment of a KV lg-funnel-themes record,
      // distinct from the existing `theme.palette` ad hoc override above.
      // Extracted BEFORE validateFrameConfig for the SAME reason `theme` is
      // (else it would reject theme_id as an unrecognised frame group).
      const { theme: themePart, theme_id: themeIdPart, ...frameParts } = raw;
      overridesProblems.push(...validateFrameConfig(frameParts).problems);
      if (themePart !== undefined) {
        if (!isRecord(themePart)) {
          overridesProblems.push({
            path: "theme",
            scope: "theme",
            severity: "error",
            message: "The variant theme overrides must be a group of palette colours.",
          });
        } else {
          overridesProblems.push(...validateTheme(themePart).problems);
        }
      }
      if (themeIdPart !== undefined) {
        if (typeof themeIdPart !== "string" || themeIdPart.trim() === "") {
          overridesProblems.push({
            path: "frame_overrides.theme_id",
            scope: "theme",
            severity: "error",
            message: "theme_id must be a non-empty theme id.",
          });
        } else if (!(await themeRecordExists(c.env.CACHE, themeIdPart))) {
          overridesProblems.push({
            path: "frame_overrides.theme_id",
            scope: "theme",
            severity: "error",
            // H2b: same register as describeMissingReference's other 7 call
            // sites — themeIdPart is a raw system id (thm_…, per
            // quotes-tabs/theme-preset-resolve.ts's own {"theme_id":"thm_..."}
            // shape), never typed by the operator (a Theme picker's value
            // attribute), and this Problem[] reaches the operator the SAME
            // way auction_id/frame_template_id do (saveFailureText's
            // `res.body.problems` branch).
            message: describeMissingReference("Theme"),
          });
        }
      }
      if (!overridesProblems.some((p) => p.severity === "error")) {
        // `raw` (not `frameParts`) — theme_id (and `theme`) ride the
        // persisted JSON unchanged; they were only split out above for
        // validation scoping (additive key, existing keys preserved).
        overridesJson = JSON.stringify(raw);
      }
    }
  }

  // --- section order (§15.3 replace-set) ------------------------------------
  const sectionsProvided = body["sections"] !== undefined;
  let sectionItems: SectionOrderItem[] = [];
  if (sectionsProvided) {
    const resolved = await resolveSectionOrder(c.env.DB, owner.quote, body["sections"]);
    Object.assign(errors, resolved.errors);
    sectionItems = resolved.items;
    if (Object.keys(resolved.errors).length === 0) {
      const forValidation: FunnelBuilderSection[] = sectionItems.map((s) => ({ position: s.position }));
      const verdict = validateFunnelBuilder(forValidation);
      if (!verdict.ok) {
        errors["sections"] = verdict.errors.map((e) => `${e.code}: ${e.message}`).join("; ");
      }
    }
  }

  // --- Round-4 P3a pages/slots (D-3 replace-set) ----------------------------
  // MUTUALLY EXCLUSIVE with `sections` on the SAME PUT call: both replace the
  // SAME underlying leadgen_funnel_variant_sections rows via a delete+reinsert
  // batch (pages ALSO owns leadgen_funnel_pages/_page_slots) — accepting both
  // in one request would make the atomic batch's statement order decide which
  // one silently wins. Existing single-page-per-section callers keep using
  // `sections` untouched; the page-aware structure panel (P3b) uses `pages`.
  const pagesProvided = body["pages"] !== undefined;
  let preparedPages: PreparedPage[] = [];
  let boardNames: string | null = null;
  if (pagesProvided && sectionsProvided) {
    errors["pages"] = "pages and sections cannot both be provided in the same save";
  } else if (pagesProvided) {
    const oldPages = placement?.oldPages ?? await loadVariantPages(c.env.DB, variant.id);
    const raw = body["pages"];
    const ifMatch = c.req.header("If-Match");
    const pagesOnly = Object.keys(body).every(key => key === "pages" || key === "clear_all");
    if (!placement && !pageTagMatches(ifMatch, oldPages)) {
      // A structural save replaces page and slot ids. Acknowledge only the
      // exact ordered plan in this snapshot, without even writing preflight.
      if (pagesOnly && c.req.header("X-Board-Retry") === "1" && Array.isArray(raw) &&
          raw.length === oldPages.length && oldPages.every((page, i) => {
            const sent = raw[i];
            return isRecord(sent) && sent.name === page.name && sameStoredSlots(sent.slots, page.slots);
          })) {
        return c.json({ pages: oldPages.map(pageToApi) });
      }
      return c.json({ error: "The pages changed. Reload the board and try again." }, 412);
    }
    const names = JSON.stringify(Object.fromEntries(oldPages.filter(p => p.id > 0).map(p => [p.public_id, p.name])));
    if (placement || ifMatch !== undefined) boardNames = names;

    // Page names are author labels (0042_leadgen_pages.sql:21). With the
    // same placements, one rename needs one row update and no public change.
    const edits = pagesOnly ? pageNameEdits(raw, oldPages) : null;
    if (edits !== null) {
      if (edits.size > 0) {
        const result = await c.env.DB.prepare(`UPDATE leadgen_funnel_pages AS p SET name = edit.value
          FROM json_each(?) edit WHERE p.public_id = edit.key AND p.variant_id = ?
            AND EXISTS (SELECT 1 FROM leadgen_funnel_variants WHERE id = ? AND ${boardPlanCurrent})`)
          .bind(JSON.stringify(Object.fromEntries(edits)), variant.id, variant.id, variant.content_version, names).run();
        if (result.meta.changes !== edits.size) return c.json({ error: "The pages changed. Reload the board and try again." }, 409);
      }
      const [detail, preflight] = await Promise.all([
        variantDetailJson(c.env.DB, variant), storeVariantPreflight(c, variant, owner.quote, false),
      ]);
      return c.json({ ...detail, activation_preflight: preflight });
    }
    const removal = !placement && pagesOnly && onlyRemoves(raw, oldPages);
    // Judged against this snapshot, so stored only while it is still the plan.
    if (removal) boardNames = names;
    const prep = await preparePages(c.env.DB, owner.quote, raw, oldPages, placement?.source, removal);
    Object.assign(errors, prep.errors);
    preparedPages = prep.pages;
    if (placement && placement.copyId !== null && Object.keys(prep.errors).length === 0) {
      // Validate the source's activity, vertical and status through the ordinary
      // save. The shared-page overlap check compares the actual placement id.
      preparedPages[placement.pageIndex]!.slots.at(-1)!.candidateSectionIds = [placement.copyId];
    }
  }

  // OWNER RULING (2026-08-09) — funnel-wide section uniqueness is retired.
  // The rule was "a section can appear once per funnel". The owner's words:
  // "if I put 3 sections in the same page - to not allowed to use one of them
  // is absurd, if for a certain user we showed in this page one section, and
  // didn't showed the remain two sections due to rule or AB test, we may want
  // to show them in another page." A page slot holds CANDIDATES chosen at serve
  // time by rules/A-B, so a section listed twice in a funnel is not two
  // showings - it is one showing in each of two mutually-exclusive branches.
  // Refusing the save made legitimate authoring impossible AND wedged the
  // builder (the board keeps a refused section in its unsaved model). Storage
  // allows it: the only uniqueness the schema has is (variant_id, position) /
  // (quote_id, position), never section_id.
  let checkedVersion: number | null = boardNames === null ? null : variant.content_version;
  if ((pagesProvided || sectionsProvided) && variant.status === "active" && Object.keys(errors).length === 0) {
    // A flat variant save wraps each section in its own page at its stored position.
    const fixedIds = pagesProvided ? preparedFixedIds(preparedPages[0]?.slots ?? [])
      : sectionItems.filter(item => item.position === 0).map(item => item.section_id);
    if (fixedIds.length > 0) {
      const sharedPages = await loadSharedPages(c.env.DB, owner.quote.id).catch((err: unknown) => {
        // Before migration 0047 the pages have no quote owner, so there is no shared page.
        if (/no such column: (?:\w+\.)?quote_id\b/i.test(String(err))) return [];
        throw err;
      });
      Object.assign(errors, firstPageOverlapFields(fixedIds, [sharedPages[0]]));
      checkedVersion = variant.content_version;
    }
  }

  // --- funnel rules (§15.5 replace-set) -------------------------------------
  const rulesProvided = body["rules"] !== undefined;
  let preparedRules: PreparedRule[] = [];
  if (rulesProvided) {
    const prep = await prepareRules(c.env.DB, variant.id, variant.funnel_id, body["rules"], redirectAllowlist(c.env));
    Object.assign(errors, prep.errors);
    preparedRules = prep.rules;
    // FK existence for rule targets (leadgen_funnel_rules FKs are enforced by
    // D1) — a clean 400 rather than a 500 on a dangling target_offer_id /
    // target_section_id.
    if (Object.keys(errors).length === 0) {
      const offerIds = Array.from(new Set(preparedRules.map((r) => r.targetOfferId).filter((v): v is number => v !== null)));
      const sectionIds = Array.from(new Set(preparedRules.map((r) => r.targetSectionId).filter((v): v is number => v !== null)));
      // F11: the own-URL check guards "Straight away" redirects only — an
      // "After the offer is shown" rule opens its Offer's card, whatever the
      // Offer's type, so any Offer may be its target.
      const redirectOfferIds = new Set(
        preparedRules
          .filter((r) => r.ruleType === "redirect_direct_offer" && r.redirectShowSeconds === null && !r.redirectUrl)
          .map((r) => r.targetOfferId),
      );
      // 0068: a send-only Offer never shows a card, so neither timing can
      // redirect to it.
      const anyRedirectOfferIds = new Set(
        preparedRules.filter((r) => r.ruleType === "redirect_direct_offer").map((r) => r.targetOfferId),
      );
      for (const oid of offerIds) {
        const ex = await c.env.DB.prepare("SELECT * FROM leadgen_offers WHERE id = ? LIMIT 1")
          .bind(oid)
          .first<RedirectTargetOfferRow>();
        if (!ex) errors[`rules.target_offer_id.${oid}`] = describeMissingReference("Offer");
        else if (anyRedirectOfferIds.has(oid) && isSendOnlyOffer(ex)) {
          errors[`rules.target_offer_id.${oid}`] = describeSendOnlyRedirectTarget(ex.offer_name);
        } else if (redirectOfferIds.has(oid) && !offerHasOwnClickUrl(ex.banner_url_template)) {
          errors[`rules.target_offer_id.${oid}`] = describeNoOwnClickUrl(ex.offer_name);
        }
      }
      // target_section_id is NOT part of the describeMissingReference register
      // (H2b): the 3 removed rule types (route_funnel_variant/skip_section/
      // show_section) were the only ones that ever set it, and grep across
      // every client that builds a rule payload (ui-rules-builder.ts,
      // ui-quotes.ts, quotes-tabs/funnel.ts) is 0 hits for target_section_id —
      // no live UI control can submit a non-null value, so this branch cannot
      // fire through the admin UI today. Left as-is (no string nobody reads).
      for (const sid of sectionIds) {
        const ex = await c.env.DB.prepare("SELECT id FROM leadgen_sections WHERE id = ? LIMIT 1").bind(sid).first<{ id: number }>();
        if (!ex) errors[`rules.target_section_id.${sid}`] = `section ${sid} does not exist`;
      }
    }
  }

  // §16.2 line 35: "changing allocations … bumps the revision and cleanly
  // re-buckets." A running test must therefore NEVER take a silent in-place
  // allocation edit — the stored split would diverge from the actual (unchanged-
  // revision) session assignment, silently corrupting the comparison (§29). So
  // — consistently with the B1 arm-set/label freeze — a traffic_allocation_bp
  // CHANGE on an ACTIVE variant whose funnel has a RUNNING test is REFUSED (409):
  // the operator rebalances via stop → edit → start, and START bumps the
  // revision + re-gates Σ==10000 + cleanly re-buckets. Draft tuning is free
  // (no running test → range-check only, start is the hard gate).
  if (
    body["traffic_allocation_bp"] !== undefined &&
    trafficBp !== variant.traffic_allocation_bp &&
    variant.status === "active" &&
    (await funnelHasRunningTest(c.env.DB, variant.funnel_id))
  ) {
    return c.json({ error: RUNNING_TEST_ARM_LOCK_MESSAGE }, 409);
  }

  if (Object.keys(errors).length > 0) return c.json({ error: "Validation failed", fields: errors }, 400);
  // v2.5 §14.3: schema-invalid overrides → 400 with the path-precise §3.6
  // problems (additive next to the {error, fields} convention).
  if (overridesProblems.some((p) => p.severity === "error")) {
    return c.json(
      {
        error: "Validation failed",
        fields: { frame_overrides_json: "frame/theme overrides failed validation" },
        problems: overridesProblems,
      },
      400,
    );
  }

  // B2-G4 (operator data loss): a board save sent before the board had loaded its
  // pages emptied every page of a live quote. A `pages` save that would remove
  // EVERY placement from a variant that has placements is refused unless the
  // request says so explicitly (`clear_all: true`, sent by the board only from
  // an explicit removal of the last placement).
  if (pagesProvided && body["clear_all"] !== true) {
    const kept = preparedPages.reduce(
      (n, page) => n + page.slots.reduce((m, slot) => m + slot.candidateSectionIds.length, 0),
      0,
    );
    if (kept === 0) {
      const current = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM leadgen_funnel_variant_sections WHERE variant_id = ?")
        .bind(variant.id)
        .first<{ n: number }>();
      if ((current?.n ?? 0) > 0) {
        return c.json({ error: "This would empty every page. Reload the board and try again." }, 409);
      }
    }
  }

  const read = isRecord(body["read"]) ? body["read"] : {};
  const popupOf = (cta: string | null): boolean => { const value = parseJsonColumn(cta); return isRecord(value) && value["dynamic_popup"] === true; };
  const overridesOf = (value: unknown): string => isRecord(value) && Object.keys(value).length > 0 ? JSON.stringify(value) : ""; // null and {}: none
  if (changedElsewhere(read, [
    ["lander_enabled", asToggle(read["lander_enabled"]) ? 1 : 0, variant.lander_enabled, landerEnabled],
    ["lander_popup", read["lander_popup"] === true, popupOf(variant.lander_cta_json), popupOf(landerCta)],
    ["lander_headline", trimmedString(read["lander_headline"]), variant.lander_headline, landerHeadline],
    ["lander_subheadline", trimmedString(read["lander_subheadline"]), variant.lander_subheadline, landerSub],
    ["lander_hero_media_url", trimmedString(read["lander_hero_media_url"]), variant.lander_hero_media_url, landerHeroUrl],
    ["funnel_design_id", getFunnelDesign(trimmedString(read["funnel_design_id"]) ?? "default").id,
      getFunnelDesign(variant.funnel_design_id).id, getFunnelDesign(designId).id],
    ["auction_id", asIntOrNull(read["auction_id"]), variant.auction_id, auctionId],
    ...(overridesProvided ? [["frame_overrides_json", overridesOf(read["frame_overrides_json"]),
      overridesOf(parseJsonColumn(variant.frame_overrides_json ?? null)), overridesOf(parseJsonColumn(overridesJson))] as const] : []),
  ])) return staleRecord(c);
  if (numberMoved(read, "content_version", variant.content_version)) return staleRecord(c, { moved: true });

  // INT-F12a (owner: "saving without a change never changes a live page"): a
  // settings save that repeats every stored value writes nothing, bumps no
  // content_version and purges nothing.
  if (!placement && !pagesProvided && !sectionsProvided && !rulesProvided && !overridesProvided &&
      frameTemplateId === variant.frame_template_id && variantLabel === variant.variant_label &&
      trafficBp === variant.traffic_allocation_bp && designId === variant.funnel_design_id &&
      auctionId === variant.auction_id && landerEnabled === variant.lander_enabled &&
      landerHeadline === variant.lander_headline && landerSub === variant.lander_subheadline &&
      landerBody === variant.lander_body_json && landerHeroUrl === variant.lander_hero_media_url &&
      landerCta === variant.lander_cta_json) {
    const [detail, preflight] = await Promise.all([
      variantDetailJson(c.env.DB, variant), storeVariantPreflight(c, variant, owner.quote, false),
    ]);
    return c.json({ ...detail, activation_preflight: preflight });
  }
  // Slice 3.1d: a save that would switch the funnel's engine is refused (a library placement has its own guard).
  const refused = placement ? null : await engineSwitchRefusal(c.env, {
    variants: [rowAfterSave(variant, { variant_label: variantLabel, traffic_allocation_bp: trafficBp, funnel_design_id: designId,
      auction_id: auctionId, lander_enabled: landerEnabled, lander_headline: landerHeadline, lander_subheadline: landerSub,
      lander_body_json: landerBody, lander_hero_media_url: landerHeroUrl, lander_cta_json: landerCta,
      frame_template_id: frameTemplateId, frame_overrides_json: overridesProvided ? overridesJson : undefined })],
    pages: pagesProvided || sectionsProvided ? [{ variantId: variant.id, plan: pagesProvided ? preparedPages
      : sectionItems.map(item => ({ slots: [{ candidateSectionIds: [item.section_id] }] })) }] : [],
  });
  if (refused) return c.json(refused, 409);

  // --- one atomic replace-set batch -----------------------------------------
  // Rework M1: no is_control column. frame_template_id (Rework M5 A/B override)
  // is written as a SEPARATE conditional statement below — like frame_overrides_
  // json — so a pre-rework schema (no such column) is byte-unaffected unless the
  // caller actually sends the key.
  let versionGuard = boardNames === null ? "content_version = ?" : boardPlanCurrent;
  const versionArgs: (string | number | null)[] = checkedVersion === null ? [] : [checkedVersion];
  if (boardNames !== null) versionArgs.push(boardNames);
  if (placement) {
    // Another arm may become primary without changing the old arm's pages.
    // Recheck source eligibility and quote membership alongside the page guard.
    versionGuard += ` AND id = (SELECT v.id FROM leadgen_funnel_variants v WHERE v.funnel_id = ?
      AND v.status = 'active' ORDER BY v.variant_label, v.id LIMIT 1)
      AND EXISTS (SELECT 1 FROM leadgen_sections WHERE id = ? AND status = 'active' AND activity = ? AND vertical = ?
        AND content_version = ? AND section_mapping_version = ? AND section_name = ?)
      AND EXISTS (SELECT 1 FROM leadgen_quotes WHERE id = ? AND activity = ? AND verticals_json IS ?)`;
    const s = placement.source;
    versionArgs.push(variant.funnel_id, s.id, s.activity, s.vertical, s.content_version, s.section_mapping_version,
      s.section_name, owner.quote.id, owner.quote.activity, owner.quote.verticals_json);
  }
  // Name and share are written only when this save sent them: another window may have stored new ones since this request read the version.
  // A change of either in a running test fails the whole save (no value = NOT NULL), also when the test started meanwhile.
  const armFields = ([["variant_label", variantLabel], ["traffic_allocation_bp", trafficBp]] as const).filter(([field]) => body[field] !== undefined);
  const armUpdate = armFields.map(([field]) => `${field} = CASE WHEN ${field} = ? OR status <> 'active'
         OR NOT EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests t WHERE t.funnel_id = leadgen_funnel_variants.funnel_id AND t.status = 'running') THEN ? END, `).join("");
  // So too every other setting: [column, the value to store, as read above], only what this save sent.
  const sentFields = ([["funnel_design_id", designId, variant.funnel_design_id], ["auction_id", auctionId, variant.auction_id],
    ["lander_enabled", landerEnabled, variant.lander_enabled], ["lander_headline", landerHeadline, variant.lander_headline],
    ["lander_subheadline", landerSub, variant.lander_subheadline], ["lander_body_json", landerBody, variant.lander_body_json],
    ["lander_hero_media_url", landerHeroUrl, variant.lander_hero_media_url], ["lander_cta_json", landerCta, variant.lander_cta_json],
  ] as const).filter(([field]) => body[field] !== undefined || (field === "lander_cta_json" && body["lander_popup"] !== undefined));
  const scalarUpdate = placement ? "" : armUpdate + sentFields.map(([field]) => `${field} = ?, `).join("");
  const scalarArgs = placement ? [] : [...armFields.flatMap(([, value]) => [value, value]), ...sentFields.map(([, value]) => value)];
  // A field the window had read, and the button settings the pop-up switch is put into, must still stand as read above:
  // else the save fails as a whole (no value = NOT NULL) and retryChangedPagePlan reads and compares again.
  const heldFields: (readonly [field: string, stored: string | number | null])[] = sentFields
    .filter(([field]) => read[field] !== undefined || (field === "lander_cta_json" && body["lander_popup"] !== undefined))
    .map(([field, , stored]) => [field, stored] as const);
  if (overridesProvided && read["frame_overrides_json"] !== undefined) heldFields.push(["frame_overrides_json", variant.frame_overrides_json ?? null]);
  if (typeof read["content_version"] === "number") heldFields.push(["content_version", variant.content_version]);
  const writeGuard = [...(checkedVersion === null ? [] : [versionGuard]), ...heldFields.map(([field]) => `${field} IS ?`)].join(" AND ");
  versionArgs.push(...heldFields.map(([, stored]) => stored));
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE leadgen_funnel_variants SET ${scalarUpdate}content_version = ${writeGuard === ""
           ? "content_version + 1" : `CASE WHEN ${writeGuard} THEN content_version + 1 END`}
       WHERE id = ?`,
    ).bind(...scalarArgs, ...versionArgs, variant.id),
  ];
  // Rework M5: only touch frame_template_id when the caller set it (the column
  // exists only on the rework schema; the validation above ran the same guard).
  // Cache-coherence mini-round: a saved-template re-point is a visitor-facing
  // layout change exactly like a frame_config_json/theme_json edit — it MUST
  // bump content_version so the shell/config cache key changes (03 §3.1, the
  // SAME convention putFunnelFrameHandler/putFunnelThemeHandler/
  // applyFrameTemplateToFunnelHandler already follow). Bumped IN THIS SAME
  // statement (not relying on the core statement above, which happens to also
  // bump on every PUT today but is NOT a guarantee tied to this field — see
  // the mini-round report) so the invariant is self-contained and can never
  // silently break if the core statement's shape changes later. A harmless
  // double-bump can occur in the same request when the core statement's own
  // bump also fires (content_version is monotonic — only used to differ the
  // cache key, never compared for parity/count).
  if (body["frame_template_id"] !== undefined) {
    statements.push(
      c.env.DB.prepare("UPDATE leadgen_funnel_variants SET frame_template_id = ?, content_version = content_version + 1 WHERE id = ?").bind(frameTemplateId, variant.id),
    );
  }
  // v2.5 §4.5: the overrides column rides the SAME atomic batch, and ONLY when
  // the body carried the key — pre-0041 databases never see the column name.
  if (overridesProvided) {
    statements.push(
      c.env.DB.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = ? WHERE id = ?").bind(
        overridesJson,
        variant.id,
      ),
    );
  }
  if (sectionsProvided) {
    statements.push(c.env.DB.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id = ?").bind(variant.id));
    for (const s of sectionItems) {
      statements.push(
        c.env.DB.prepare(
          "INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, ?)",
        ).bind(variant.id, s.section_id, s.position),
      );
    }
    // Round-4 P3a item 4 (P3b-found coherence gap) — see
    // pushSectionPageWrapStatements' doc comment: a `sections` save always
    // wraps the fresh list into pages/slots too, so page rows never go
    // orphaned/stale relative to the section list actually being saved.
    // Must run AFTER the delete+reinsert above (its UPDATE targets the rows
    // just inserted); same statements array => same atomic batch.
    pushSectionPageWrapStatements(c.env.DB, statements, variant.id, sectionItems);
  }
  if (rulesProvided) {
    statements.push(c.env.DB.prepare("DELETE FROM leadgen_funnel_rules WHERE variant_id = ?").bind(variant.id));
    for (const r of preparedRules) {
      statements.push(insertRuleStatement(c.env.DB, "?", variant.id, r));
    }
  }
  // Round-4 P3a item 3 (was an OPEN CONCERN in the prior round): pages/
  // slots/candidates now join the SAME atomic `statements` batch instead of
  // running as a separate sequential-`.run()` pass after it. D1's batch()
  // can't forward an earlier statement's auto-generated id into a later
  // statement's bind params — so instead of reading back `.meta.last_row_id`,
  // every page (and, transitively, its slots) is pre-minted a public_id
  // app-side and linked via a `(SELECT id FROM ... WHERE public_id = ?)`
  // subquery, exactly the idiom forkVariantHandler already uses below to
  // link its cloned sections/rules to the not-yet-committed new variant row.
  // The whole pages+slots+candidates write now commits or rolls back with
  // the rest of the save — no partial-write window.
  let placedSection: { public_id: string; name: string } | null = null;
  if (placement) {
    const source = placement.source;
    if (placement.copyId === null) {
      placedSection = { public_id: source.public_id, name: source.section_name };
    } else {
      const name = source.section_name + " (copy)";
      const copy = await prepareSectionDuplicate(c.env.DB, source, placement.copyId, name, true, placement.own);
      statements.push(...copy.statements);
      placedSection = { public_id: copy.publicId, name };
    }
    pushLibraryPlacement(c.env.DB, statements, placement);
  } else if (pagesProvided) {
    statements.push(c.env.DB.prepare("DELETE FROM leadgen_funnel_pages WHERE variant_id = ?").bind(variant.id));
    let sectionRowPosition = 0;
    for (let pi = 0; pi < preparedPages.length; pi++) {
      const page = preparedPages[pi];
      if (page === undefined) continue;
      const pagePublicId = mintPublicId("funnel_page");
      statements.push(
        c.env.DB.prepare(
          "INSERT INTO leadgen_funnel_pages (public_id, variant_id, position, name) VALUES (?, ?, ?, ?)",
        ).bind(pagePublicId, variant.id, pi, page.name),
      );
      for (let si = 0; si < page.slots.length; si++) {
        const slot = page.slots[si];
        if (slot === undefined) continue;
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO leadgen_funnel_page_slots
               (page_id, position, slot_revision, rules_json, ab_allocations_json)
             VALUES ((SELECT id FROM leadgen_funnel_pages WHERE public_id = ?), ?, ?, ?, ?)`,
          ).bind(pagePublicId, si, slot.slotRevision, slot.rulesJson, slot.abAllocationsJson),
        );
        for (const sectionId of slot.candidateSectionIds) {
          statements.push(
            c.env.DB.prepare(
              `INSERT INTO leadgen_funnel_variant_sections
                 (variant_id, section_id, position, page_id, slot_id)
               VALUES (?, ?, ?,
                 (SELECT id FROM leadgen_funnel_pages WHERE public_id = ?),
                 (SELECT s.id FROM leadgen_funnel_page_slots s
                    JOIN leadgen_funnel_pages p ON p.id = s.page_id
                   WHERE p.public_id = ? AND s.position = ?))`,
            ).bind(variant.id, sectionId, sectionRowPosition++, pagePublicId, pagePublicId, si),
          );
        }
      }
    }
  }
  try {
    await c.env.DB.batch(statements);
  } catch (error) {
    if (!SHARE_REFUSED.test(String(error))) throw error;
    return c.json({ error: RUNNING_TEST_ARM_LOCK_MESSAGE }, 409);
  }
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [owner.quote.id], reason: "leadgen.variant.update" });

  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = ? LIMIT 1")
    .bind(variant.id)
    .first<LeadgenFunnelVariantRow>();
  if (!updated) return c.json({ error: "Update failed" }, 500);
  // §28: the content_version bump above already mints a fresh lg-shell:/lg-config:
  // key; evict the orphaned prior entries (courtesy) across the funnel's activated
  // sites. Non-blocking; never breaks the save.
  scheduleVariantPublishInvalidate(c, variant);
  // R5 (05 §5.2a): every variant save RECOMPUTES + stores the activation
  // preflight verdict (advisory copy; the activation PUT recomputes its own).
// The advisory preflight verdict and the response detail are INDEPENDENT reads
  // of the just-written state (the detail never reads the stored verdict), so
  // they run together instead of one after the other. The board consumes
  // activation_preflight from this response to repaint the publish banner
  // (quotes-tabs/funnel.ts renderPreflight), so it stays in the response.
  const [preflight, detail] = await Promise.all([
    storeVariantPreflight(c, updated, owner.quote),
    placement ? null : variantDetailJson(c.env.DB, updated),
  ]);
  if (placement) return c.json({ section: placedSection, page: placement.pageIndex + 1 });
  // v2.5 §3.6 (additive): overrides warnings persist WITH the save and ride
  // the success body so the builder can surface them.
  if (overridesProvided && overridesProblems.length > 0) {
    return c.json({ ...detail, activation_preflight: preflight, problems: overridesProblems });
  }
  return c.json({ ...detail, activation_preflight: preflight });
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

// POST /variants/:id/fork — clone a variant to a new editable copy (new lgn_).
// Rework M1 (§4.3-10/§8.2): the "Fork this variant" affordance is REMOVED from
// the builder UI; the handler is retained but enforces the single-active-variant
// invariant (a fork's new active variant is refused unless the funnel has no
// active variant — see the guard below). The running-allocation lifecycle
// remains the P8 seam.
export async function forkVariantHandler(c: AdminContext): Promise<Response> {
  const arm = (await readJsonBody(c))?.["arm"];
  return retryCloneIdConflict(c, () => forkVariant(c, isRecord(arm) ? arm : null));
}

// `arm` { share_bp, start?, frame_template_id?, theme_id? }: the new version with its own share, template or theme, and with
// start: true the test itself, all in the ONE batch below. Whatever fails, no visitor gets an unfinished version.
async function forkVariant(c: AdminContext, arm: Record<string, unknown> | null): Promise<Response> {
  const source = await resolveVariantRow(c.env.DB, c.req.param("id") ?? "");
  if (source === null) return c.json({ error: "Not Found" }, 404);

  const runningTest = await getRunningAbTest(c.env.DB, source.funnel_id);
  const existing = await readFunnelVariants(c.env.DB, source.funnel_id);
  const activeExisting = existing.filter((v) => v.status === "active");

  // Rework M1 (§4.3-10) + conductor extension round 2 (P1 regression fix): a
  // fork adding a SECOND active variant is legal ONLY as the bootstrap of a
  // RUNNING test's 2nd arm — exactly one active variant already exists AND a
  // test is running on this funnel. Fork is the file's designated arm-creation
  // path (not createVariantUnderFunnel — an arm should start as a COPY of the
  // control's content, matching "fork clones the arm", §4.5). Every OTHER
  // "already active" state still 409s with the SAME message as before:
  //   * no running test at all (the pre-A/B-test state) — B1 test (d) after
  //     stop: 2 active arms persist, no running test, fork stays blocked.
  //   * a running test that ALREADY has ≥2 arms — adding a 3rd+ arm is NEVER
  //     allowed (B1 test (c): forking a running arm when 2 already exist 409s;
  //     the arm SET is frozen once it reaches its running shape — only the
  //     bootstrap 1→2 transition is a sanctioned mutation).
  // A funnel with ZERO active variants (all archived) forks freely — unaffected
  // legacy path (e.g. leadgen-quotes-api.test.ts's clone-mechanics fork, which
  // archives the source first).
  const starts = arm?.["start"] === true && runningTest === null;
  const canBootstrapArm = (runningTest !== null || starts) && activeExisting.length === 1;
  if ((activeExisting.length > 0 || starts) && !canBootstrapArm) {
    return c.json({ error: SINGLE_ACTIVE_VARIANT_MESSAGE }, 409);
  }
  const share = arm?.["share_bp"], templateId = arm?.["frame_template_id"], themeId = arm?.["theme_id"];
  if (arm !== null) {
    const refuse = (error: string) => c.json({ error }, 400);
    if (typeof share !== "number" || !Number.isInteger(share) || share < 0 || share > 10000) return refuse("The new version's share must be between 0 and 100 %.");
    if (templateId !== undefined && !(Number.isInteger(templateId)
      && await c.env.DB.prepare("SELECT id FROM leadgen_frame_templates WHERE id = ? LIMIT 1").bind(templateId).first())) return refuse(describeMissingReference("Template"));
    if (themeId !== undefined && !(typeof themeId === "string" && themeId.trim() !== "" && await themeRecordExists(c.env.CACHE, themeId))) return refuse(describeMissingReference("Theme"));
  }
  const armTemplate = (templateId as number | undefined) ?? source.frame_template_id;
  const armOverrides = themeId === undefined ? source.frame_overrides_json ?? null : JSON.stringify({ theme_id: themeId });
  // Slice 3.1e: the fork is a new active version drawn as its source is; with a running test it is an arm visitors get,
  // so a source drawn with another engine is refused (a funnel with no active version has no page to switch).
  // The arm is its source with another template or theme: would the source change engine with them, so does the arm.
  const refused = await engineSwitchRefusal(c.env, { served: [{ funnelId: source.funnel_id, copyOf: source.id }] })
    ?? (templateId === undefined && themeId === undefined ? null
      : await engineSwitchRefusal(c.env, { variants: [rowAfterSave(source, { frame_template_id: armTemplate, frame_overrides_json: armOverrides })] }));
  if (refused) return c.json(refused, 409);

  // §4.3-10 "equal arms, Σbp=10000": bootstrapping the 2nd arm rebalances BOTH
  // now-active arms to an even split (always a 1→2 transition here — a 3rd+ is
  // refused above, so a general N-way split is future-proofing, not a live
  // path) and bumps the running test's revision so every session cleanly
  // re-buckets against the new arm set (B1's own "changing... bumps the
  // revision and cleanly re-buckets" philosophy — the SAME idiom
  // startExperimentHandler already uses when Σ is re-gated at start).
  const rebalanceStatements: D1PreparedStatement[] = [];
  let newVariantBp = typeof share === "number" ? share : source.traffic_allocation_bp;
  if (canBootstrapArm) {
    const shares = typeof share === "number" ? [10000 - share, share] : equalSplitBp(activeExisting.length + 1);
    activeExisting.forEach((v, i) => {
      rebalanceStatements.push(
        c.env.DB.prepare("UPDATE leadgen_funnel_variants SET traffic_allocation_bp = ? WHERE id = ?").bind(shares[i], v.id),
      );
    });
    newVariantBp = shares[shares.length - 1]!;
    // A test made on the A/B tab and not started yet is the one that starts. No revision = the whole batch fails: a version
    // added or a test started or stopped in another window meanwhile never leaves a third version or a half one.
    const draft = runningTest ?? await c.env.DB.prepare("SELECT id FROM leadgen_funnel_ab_tests WHERE funnel_id = ? AND status = 'draft' ORDER BY id DESC LIMIT 1")
      .bind(source.funnel_id).first<{ id: number }>();
    const revision = (next: string, status: string) => `CASE WHEN (SELECT COUNT(*) FROM leadgen_funnel_variants WHERE funnel_id = ?2 AND status = 'active') = 2${status} THEN ${next} END`;
    rebalanceStatements.push(
      runningTest !== null
        ? c.env.DB.prepare(`UPDATE leadgen_funnel_ab_tests SET revision = ${revision("revision + 1", " AND status = 'running'")} WHERE id = ?1`).bind(runningTest.id, source.funnel_id)
        : draft !== null
          ? c.env.DB.prepare(`UPDATE leadgen_funnel_ab_tests SET revision = ${revision("revision + 1", " AND status = 'draft'")}, status = 'running', started_at = unixepoch() WHERE id = ?1`).bind(draft.id, source.funnel_id)
          : c.env.DB.prepare(`INSERT INTO leadgen_funnel_ab_tests (public_id, funnel_id, name, revision, status, started_at)
              SELECT ?1, id, funnel_name || ' A/B', ${revision("1", "")}, 'running', unixepoch() FROM leadgen_funnels WHERE id = ?2`)
            .bind(mintPublicId("funnel_ab_test"), source.funnel_id),
    );
  } else {
    // Without a test the copy is the only active version, also when another window made one meanwhile.
    rebalanceStatements.push(c.env.DB.prepare(`UPDATE leadgen_funnel_variants SET traffic_allocation_bp = CASE WHEN
        (SELECT COUNT(*) FROM leadgen_funnel_variants WHERE funnel_id = ?1 AND status = 'active') = 1 THEN traffic_allocation_bp END
      WHERE funnel_id = ?1 AND status = 'active'`).bind(source.funnel_id));
  }

  // Rework M1 ("Labels A/B/C"): the SAME deterministic-letter scheme
  // createVariantUnderFunnel uses (was the pre-rework "-fork-N" suffix; no test
  // asserts that string — verified — so the naming can align with M1 cleanly).
  const newLabel = String.fromCharCode(65 + existing.length);
  const variantPublicId = mintPublicId("funnel_variant");

  // Read the source's ordered pages (loadVariantPages -- the SAME loader the
  // live runtime resolves through, real page/slot rows OR the synthetic
  // legacy-flat fallback; either way it is the fidelity-preserving read) +
  // rules BEFORE the write batch. Round-4 P3a review round minor-3:
  // srcSections/readVariantSections is NO LONGER the clone source -- it
  // flattened A/B/ruled slots into sequential mandatory fixed pages.
  const srcPages = await loadVariantPages(c.env.DB, source.id);
  const srcRules = await readVariantRules(c.env.DB, source.id);

  // v2.5 04 §4.5: "a fork clones the arm" — frame_overrides_json rides the
  // clone. The column name enters the INSERT ONLY when the source carries a
  // value (`?? null` = pre-0041 rows/harnesses without the column), so the
  // legacy statement below stays byte-identical for legacy databases and a
  // NULL source clones to the column's NULL default either way.
  ensureDynamicRegistered();
  const toVariantId = dynCloneSteps().some(step => step.onVariantFork)
    ? await nextCloneId(c.env.DB, "leadgen_funnel_variants") : null;

  // ONE atomic batch (mirrors the POST /quotes create idiom): the variant
  // INSERT runs first, then the section + rule clones link to it via a
  // `(SELECT id FROM leadgen_funnel_variants WHERE public_id = ?)` subquery — so
  // the whole fork commits or rolls back together and a mid-failure can never
  // orphan a variant with no sections/rules. Each INSERT is single-row
  // (≤18 bindings) — 100-binding-safe.
  // Rework M1: no is_control column. Rework M5: frame_template_id rides the
  // clone (a fork clones the arm, §4.5). Both columns exist in the rework schema
  // (0041/0049), so the fork writes them unconditionally.
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO leadgen_funnel_variants
         (public_id, funnel_id, ab_test_id, variant_label, traffic_allocation_bp, funnel_design_id,
          auction_id, lander_enabled, lander_headline, lander_subheadline, lander_body_json,
          lander_hero_media_id, lander_hero_media_url, lander_cta_json, content_version, status,
          frame_overrides_json, frame_template_id)
       VALUES (` + CLONE_PUBLIC_ID_SQL + `, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?)`,
    ).bind(
      variantPublicId, toVariantId, "leadgen_funnel_variants", source.funnel_id, newLabel, newVariantBp, source.funnel_design_id,
      source.auction_id, source.lander_enabled, source.lander_headline, source.lander_subheadline, source.lander_body_json,
      source.lander_hero_media_id, source.lander_hero_media_url, source.lander_cta_json,
      armOverrides, armTemplate,
    ),
  ];
  // Round-4 P3a review round (minor-3): clone the source's REAL page/slot
  // structure (fresh ids, rules/allocations preserved, slot_revision reset
  // to 0) rather than bare variant-section rows.
  pushPageCloneStatements(c.env.DB, statements, variantPublicId, srcPages);
  for (const r of srcRules) {
    // Round-4 P4b: a fork stays WITHIN the source's own funnel (funnel_id is
    // reused verbatim above), so a route_funnel_variant rule's target_funnel_
    // variant_id (a sibling variant of that SAME funnel) is copied AS-IS --
    // unlike duplicateQuoteHandler's cross-quote clone, no remapping is
    // needed (the target variant is never touched/replaced by a fork).
    statements.push(
      insertRuleStatement(c.env.DB, "(SELECT id FROM leadgen_funnel_variants WHERE public_id = ?)", variantPublicId, {
        publicId: mintPublicId("funnel_rule"),
        ruleType: r.rule_type,
        conditionsJson: r.conditions_json,
        conditionsHash: r.conditions_hash,
        targetOfferId: r.target_offer_id,
        targetSectionId: r.target_section_id,
        redirectUrl: r.redirect_url,
        redirectAllowlisted: r.redirect_url_allowlisted,
        priority: r.priority,
        enabled: r.enabled,
        targetFunnelVariantId: r.target_funnel_variant_id,
        valueMultiplier: r.value_multiplier,
        checkpointPage: r.checkpoint_page,
        matchMode: r.match_mode,
        ruleName: r.rule_name,
        status: r.status,
        redirectPct: r.redirect_pct,
        redirectShowSeconds: r.redirect_show_seconds ?? null,
        redirectDisplay: r.redirect_display ?? null,
      }),
    );
  }
  // The sibling-arm bp rebalance + running-test revision bump (only present
  // when canBootstrapArm) ride the SAME atomic batch as the new variant's
  // INSERT — the arm-add and the rebalance commit or roll back together.
  statements.push(...rebalanceStatements);
  if (toVariantId !== null) {
    for (const step of dynCloneSteps()) {
      if (step.onVariantFork) statements.push(...await step.onVariantFork(c.env.DB, { fromVariantId: source.id, toVariantId }));
    }
  }
  try {
    await c.env.DB.batch(statements);
  } catch (error) {
    if (!SHARE_REFUSED.test(String(error)) && !/constraint failed: (leadgen_funnel_ab_tests\.(revision|funnel_id)|index 'uq_leadgen_abtest_running')/.test(String(error))) throw error;
    return c.json({ error: "This funnel's versions changed in another window. Reload the page and look at its A/B test." }, 409);
  }
  await leadgenPublicChange(c.env, executionContext(c), { funnelIds: [source.funnel_id], reason: "leadgen.variant.fork" });

  const forked = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ? LIMIT 1")
    .bind(variantPublicId)
    .first<LeadgenFunnelVariantRow>();
  if (!forked) return c.json({ error: "Insert failed" }, 500);

  // §28: a fork is a variant-publish-class event — evict the source funnel's
  // orphaned entries across its activated sites (courtesy). Non-blocking; fail-open.
  scheduleVariantPublishInvalidate(c, source);
  return c.json({ forked_from: source.public_id, ...(await variantDetailJson(c.env.DB, forked)) }, 201);
}

// DELETE /variants/:id — §8.5/AC #11C ("delete-variant exists") — closes the
// known A/B-tab gap: after a test concludes, the operator deletes the losing
// arm (or any stale non-last variant). Guards: (a) the funnel's ARM SET is
// FROZEN while a test is RUNNING — the SAME B1 invariant every other arm-set
// mutation already respects (relabel/add-variant/fork-of-a-running-arm,
// §16.2/§29) — refused with the SAME message, so delete can never be the
// endpoint that quietly bypasses the freeze the other three enforce; (b) a
// funnel must always have something to serve — deleting its LAST ACTIVE
// variant is refused. An ARCHIVED variant deletes freely (not part of the
// live/frozen arm set). Cascade mirrors deleteFunnelHandler's explicit-delete
// pattern (D1 does not enforce ON DELETE CASCADE in production — sections-
// handlers.ts's own documented finding); leadgen_auctions rows referencing
// this variant (0046's inbound-FK inventory) have funnel_variant_id nulled
// rather than left dangling (buildSimulateResolved already degrades a null/
// missing variant to its synthetic-stub path, so this is pure hygiene).
export async function deleteVariantHandler(c: AdminContext): Promise<Response> {
  const variant = await resolveVariantRow(c.env.DB, c.req.param("id") ?? "");
  if (variant === null) return c.json({ error: "Not Found" }, 404);

  if (variant.status === "active") {
    if (await funnelHasRunningTest(c.env.DB, variant.funnel_id)) {
      return c.json({ error: RUNNING_TEST_ARM_LOCK_MESSAGE }, 409);
    }
    const activeSiblings = await readActiveFunnelVariants(c.env.DB, variant.funnel_id);
    if (activeSiblings.length <= 1) {
      return c.json({ error: LAST_ACTIVE_VARIANT_MESSAGE }, 409);
    }
    // Slice 3.1e: with no running test the page serves the first active version (resolver.ts
    // getControlVariantForFunnel); deleting it serves the next one, refused when that one draws with another engine. A
    // later active version is not served (a running test refuses above), and an archived one never is.
    if (servedVersion(activeSiblings)?.id === variant.id) {
      const refused = await engineSwitchRefusal(c.env, { served: [{ funnelId: variant.funnel_id, drop: variant.id }] });
      if (refused) return c.json(refused, 409);
    }
  }

  const psub = "(SELECT id FROM leadgen_funnel_pages WHERE variant_id = ?)";
  try {
    await c.env.DB.batch([
      // The checks above once more, first in the batch: a test started, or the other version deleted, in another window since then.
      c.env.DB.prepare(`UPDATE leadgen_funnel_variants SET traffic_allocation_bp = CASE WHEN status <> 'active' OR (
          NOT EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests WHERE funnel_id = ?2 AND status = 'running')
          AND (SELECT COUNT(*) FROM leadgen_funnel_variants WHERE funnel_id = ?2 AND status = 'active') > 1) THEN traffic_allocation_bp END
        WHERE id = ?1`).bind(variant.id, variant.funnel_id),
      c.env.DB.prepare(`DELETE FROM leadgen_funnel_page_slots WHERE page_id IN ${psub}`).bind(variant.id),
      c.env.DB.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id = ?").bind(variant.id),
      c.env.DB.prepare("DELETE FROM leadgen_funnel_pages WHERE variant_id = ?").bind(variant.id),
      c.env.DB.prepare("DELETE FROM leadgen_funnel_rules WHERE variant_id = ?").bind(variant.id),
      c.env.DB.prepare("UPDATE leadgen_funnel_rules SET target_funnel_variant_id = NULL WHERE target_funnel_variant_id = ?").bind(variant.id),
      c.env.DB.prepare("UPDATE leadgen_auctions SET funnel_variant_id = NULL WHERE funnel_variant_id = ?").bind(variant.id),
      c.env.DB.prepare("DELETE FROM leadgen_funnel_variants WHERE id = ?").bind(variant.id),
    ]);
  } catch (error) {
    if (!SHARE_REFUSED.test(String(error))) throw error;
    return c.json({ error: await funnelHasRunningTest(c.env.DB, variant.funnel_id) ? RUNNING_TEST_ARM_LOCK_MESSAGE : LAST_ACTIVE_VARIANT_MESSAGE }, 409);
  }
  await leadgenPublicChange(c.env, executionContext(c), { funnelIds: [variant.funnel_id], reason: "leadgen.variant.delete" });
  return c.json({ ok: true, id: variant.id, public_id: variant.public_id, deleted: true });
}

// --- POST /variants/:id/preview — server-render the whole funnel (no persist) -

// Build a preview ResolvedActivatedFunnel bundle from a variant WITHOUT a site
// activation (preview is standalone). buildPublicConfig reads only
// quote/funnel/variant/sections/ga4 — never the synthesized site_quote row.
function buildPreviewResolved(
  quote: LeadgenQuoteRow,
  funnel: LeadgenFunnelRow,
  variant: LeadgenFunnelVariantRow,
  sections: LeadgenSectionRow[],
): ResolvedActivatedFunnel {
  const previewSiteQuote: LeadgenSiteQuoteRow = {
    id: 0, site_id: "preview", quote_id: quote.id, enabled: 0, slug: null,
    settings_overrides_json: null, created_at: 0, updated_at: 0,
  };
  const resolvedSections: ResolvedFunnelSection[] = sections.map((section, index) => ({ position: index, section }));
  return {
    site_quote: previewSiteQuote,
    quote,
    funnel,
    variant,
    sections: resolvedSections,
    ga4_measurement_id: null,
    // Preview renders the chosen variant directly (no site activation, no
    // running test) → the single_control §16.3 dims for that variant.
    assignment: singleControlAssignmentDims(variant),
  };
}

function parseSectionNodes(contentJson: string): LeadgenComponentNode[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contentJson);
  } catch {
    return [];
  }
  if (!isRecord(parsed)) return [];
  const components = parsed["components"];
  return Array.isArray(components) ? (components as LeadgenComponentNode[]) : [];
}

// §15.2 opening-lander preview block — plain, fully escaped author text.
function renderLanderHtml(variant: LeadgenFunnelVariantRow): string {
  if (variant.lander_enabled === 0) return "";
  const headline = variant.lander_headline ?? "";
  const sub = variant.lander_subheadline ?? "";
  const hero = variant.lander_hero_media_url;
  const heroHtml = hero ? `<img class="lg-lander-hero" src="${escapeHtml(hero)}" alt="" />` : "";
  return `<div class="lg-lander" data-lander="1">
  ${heroHtml}
  ${headline ? `<h1 class="lg-lander-headline">${escapeHtml(headline)}</h1>` : ""}
  ${sub ? `<p class="lg-lander-sub">${escapeHtml(sub)}</p>` : ""}
</div>`;
}

// ---------------------------------------------------------------------------
// D5 mini-round — variant-scoped rule CRUD (leadgen_funnel_rules, the FOUR
// auction-domain types only: eligibility/disqualification/auction_entry/
// redirect_direct_offer). The relocated Auction-tab editor (P3b) needs real
// REST endpoints instead of the variant-PUT hidden-carrier chain (`rules` on
// the §15.5 replace-set) — added ALONGSIDE that chain, not replacing it (the
// variant PUT's `rules` array key keeps working byte-identically for any
// caller still using it). Both paths share prepareOneRule (above) for
// validation, so they can never diverge. Mirrors this file's established
// quote-routing-rules CRUD conventions (buildRoutingRuleFields/
// resolveQuoteRoutingRuleRow/list-create-update-delete) at the SAME
// granularity, scoped to a variant instead of a quote. The existing
// POST /variants/:variant_id/rules/:rule_id/duplicate (below, unchanged) is
// now this surface's 5th verb.
// ---------------------------------------------------------------------------

// Resolve a rule by dual-id (numeric or public lgfr_), SCOPED to the given
// variant — mirrors duplicateRuleHandler's own WHERE ... AND variant_id = ?
// scoping (below), so a rule_id can never be read/mutated through a foreign
// variant's URL.
async function resolveVariantRuleRow(
  db: D1Database,
  variantId: number,
  ruleIdParam: string,
): Promise<LeadgenFunnelRuleRowV2 | null> {
  const selector = idSelector("funnel_rule", ruleIdParam);
  if (selector === null) return null;
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_funnel_rules WHERE id = ? AND variant_id = ? LIMIT 1"
      : "SELECT * FROM leadgen_funnel_rules WHERE public_id = ? AND variant_id = ? LIMIT 1";
  return (await db.prepare(sql).bind(selector.value, variantId).first<LeadgenFunnelRuleRowV2>()) ?? null;
}

// An existing rule ROW, reshaped into the same "entry" fields prepareOneRule
// accepts (conditions_json PARSED back to a structural value, booleans as
// booleans) — the PATCH merge baseline. Used ONLY to build `{...candidate,
// ...body}` before re-validating through prepareOneRule; never persisted
// directly (prepareOneRule always re-derives conditions_hash + re-runs the
// Stage-A verdict, so a PATCH can never drift from a POST's validation).
function ruleRowToCandidateEntry(row: LeadgenFunnelRuleRowV2): Record<string, unknown> {
  return {
    rule_type: row.rule_type,
    target_offer_id: row.target_offer_id,
    target_section_id: row.target_section_id,
    conditions_json: parseJsonColumn(row.conditions_json) ?? { groups: [] },
    redirect_url: row.redirect_url,
    redirect_url_allowlisted: row.redirect_url_allowlisted !== 0,
    priority: row.priority,
    rule_name: row.rule_name,
    status: row.status,
    enabled: row.enabled !== 0,
    match_mode: row.match_mode,
    value_multiplier: row.value_multiplier,
    redirect_pct: row.redirect_pct,
    // F11 (0066): absent on a database without the migration (= "Straight
    // away"), so a PATCH that does not touch them keeps the saved values.
    redirect_show_seconds: row.redirect_show_seconds ?? null,
    redirect_display: row.redirect_display ?? null,
  };
}

// FK existence for a single prepared rule's target_offer_id/target_section_id
// (leadgen_funnel_rules FKs are enforced by D1) — mirrors putVariantHandler's
// own per-target existence check (§15.5 replace-set) so a dangling id 400s
// cleanly here too, never a raw FK-constraint 500.
async function ruleTargetFkErrors(
  db: D1Database,
  rule: PreparedRule,
  opts: { checkOwnUrl: boolean } = { checkOwnUrl: true },
): Promise<FieldErrors> {
  const errors: FieldErrors = {};
  if (rule.targetOfferId !== null) {
    const ex = await db
      .prepare("SELECT * FROM leadgen_offers WHERE id = ? LIMIT 1")
      .bind(rule.targetOfferId)
      .first<RedirectTargetOfferRow>();
    if (!ex) errors["target_offer_id"] = describeMissingReference("Offer");
    // 0068: a send-only Offer never shows a card — refused for BOTH timings.
    // Like the own-URL check, a PATCH that does not touch the target (Disable,
    // a rename) still saves an older rule.
    else if (opts.checkOwnUrl && rule.ruleType === "redirect_direct_offer" && isSendOnlyOffer(ex)) {
      errors["target_offer_id"] = describeSendOnlyRedirectTarget(ex.offer_name);
    }
    // prepareOneRule already checked the fallback flag, protocol and
    // host against the server allowlist. redirectDestination can use this
    // URL for an immediate rule targeting an offer without its own link.
    else if (
      opts.checkOwnUrl &&
      rule.ruleType === "redirect_direct_offer" &&
      rule.redirectShowSeconds === null && !rule.redirectUrl &&
      !offerHasOwnClickUrl(ex.banner_url_template)
    ) {
      errors["target_offer_id"] = describeNoOwnClickUrl(ex.offer_name);
    }
  }
  // target_section_id: same H2b non-register decision as prepareRules' own
  // FK-existence loop above — 0 live UI producer (grep evidence there).
  if (rule.targetSectionId !== null) {
    const ex = await db.prepare("SELECT id FROM leadgen_sections WHERE id = ? LIMIT 1").bind(rule.targetSectionId).first<{ id: number }>();
    if (!ex) errors["target_section_id"] = `section ${rule.targetSectionId} does not exist`;
  }
  return errors;
}

// D5 cache-coherence mini-round precedent (frame_template_id): rule edits via
// the variant-PUT replace-set bump content_version TODAY (verified empirically
// — the replace-set's own core UPDATE statement always bumps it, on ANY save
// including a rules-only one), so these NEW standalone endpoints must too —
// self-contained (not relying on a sibling statement's incidental behavior),
// matching the SAME §3.1 convention putFunnelFrameHandler/putFunnelThemeHandler/
// applyFrameTemplateToFunnelHandler/the frame_template_id PUT statement all
// follow (the shell/config cache keys carry the content_version axis; the
// bump is what busts them — no new cache axis). Returns a D1PreparedStatement
// (not an awaited run) so create/update/delete below can include the bump IN
// THE SAME ATOMIC BATCH as the rule write — mirrors the frame_template_id
// fix's "same statement/transaction" discipline, one shared helper so all
// three call sites can never drift apart on the exact SQL text.
// `rule` holds the bump to the comparison of the rule write that follows it.
function bumpVariantContentVersionStatement(
  db: D1Database, variantId: number, rule?: { id: number; predicate: string; stored: unknown[] },
): D1PreparedStatement {
  const only = rule ? ` AND EXISTS (SELECT 1 FROM leadgen_funnel_rules WHERE id = ?${rule.predicate})` : "";
  return db.prepare(`UPDATE leadgen_funnel_variants SET content_version = content_version + 1 WHERE id = ?${only}`)
    .bind(variantId, ...(rule ? [rule.id, ...rule.stored] : []));
}

// As for the quote's rules: revision, comparison and write share the PATCH columns.
// A database without 0066 has no "After the offer is shown" columns.
const variantRuleColumns = [
  "rule_type", "conditions_json", "conditions_hash", "target_offer_id", "target_section_id", "redirect_url",
  "redirect_url_allowlisted", "priority", "enabled", "value_multiplier", "match_mode", "rule_name", "status",
  "redirect_pct", "redirect_show_seconds", "redirect_display",
] as const;

function storedVariantRule(row: LeadgenFunnelRuleRowV2) {
  const columns = variantRuleColumns.filter(column => column in row);
  return {
    id: row.id,
    predicate: columns.map(column => ` AND ${column} IS ?`).join(""),
    stored: columns.map(column => row[column] ?? null),
  };
}

async function taggedVariantRule(row: LeadgenFunnelRuleRowV2) {
  return { ...ruleRowToApi(row), etag: await recordTag(storedVariantRule(row).stored) };
}

// GET /variants/:id/rules — list (the four auction-domain types only; the
// table itself carries no other type post-M3/D5, so no filter is needed).
export async function listVariantRulesHandler(c: AdminContext): Promise<Response> {
  const variant = await resolveVariantRow(c.env.DB, c.req.param("id") ?? "");
  if (variant === null) return c.json({ error: "Not Found" }, 404);
  const rules = await readVariantRules(c.env.DB, variant.id);
  return c.json({ items: await Promise.all(rules.map(taggedVariantRule)) });
}

// POST /variants/:id/rules — create one rule via the SAME prepareOneRule the
// variant-PUT replace-set uses (never a locally-diverging validator).
export async function createVariantRuleHandler(c: AdminContext): Promise<Response> {
  const variant = await resolveVariantRow(c.env.DB, c.req.param("id") ?? "");
  if (variant === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};

  const { rule, errors } = prepareOneRule(body, redirectAllowlist(c.env));
  if (rule === null) return c.json({ error: "Validation failed", fields: errors }, 400);
  const fkErrors = await ruleTargetFkErrors(c.env.DB, rule);
  if (Object.keys(fkErrors).length > 0) return c.json({ error: "Validation failed", fields: fkErrors }, 400);

  await c.env.DB.batch([
    insertRuleStatement(c.env.DB, "?", variant.id, rule),
    bumpVariantContentVersionStatement(c.env.DB, variant.id),
  ]);
  await leadgenPublicChange(c.env, executionContext(c), { variantIds: [variant.id], reason: "leadgen.variant-rule.create" });
  const created = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_rules WHERE public_id = ? LIMIT 1")
    .bind(rule.publicId)
    .first<LeadgenFunnelRuleRowV2>();
  if (!created) return c.json({ error: "Insert failed" }, 500);
  return c.json(ruleRowToApi(created), 201);
}

// PATCH /variants/:id/rules/:rule_id — partial update: merge the body over the
// EXISTING row's fields (mirrors buildRoutingRuleFields's merge-over-existing
// convention), then re-validate the FULL merged candidate through the SAME
// prepareOneRule a POST uses — conditions_hash + the Stage-A verdict are
// always freshly re-derived from the merged shape, never carried over stale.
export async function updateVariantRuleHandler(c: AdminContext): Promise<Response> {
  const variant = await resolveVariantRow(c.env.DB, c.req.param("id") ?? "");
  if (variant === null) return c.json({ error: "Not Found" }, 404);
  const existing = await resolveVariantRuleRow(c.env.DB, variant.id, c.req.param("rule_id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Invalid JSON body" }, 400);

  const merged: Record<string, unknown> = { ...ruleRowToCandidateEntry(existing), ...body };
  // P4b status/enabled coherence (the SAME rule prepareOneRule enforces on
  // CREATE): a PATCH that sets `status` WITHOUT ALSO setting `enabled` means
  // "derive enabled from the NEW status" — not "keep the row's OLD enabled".
  // The blanket merge above always fills `enabled` (from the body or from
  // `existing`), which would make prepareOneRule see it as "explicitly
  // provided" either way and skip the derivation. Deleting the carried-over
  // value here (ONLY in this one case) restores "absent" so prepareOneRule
  // re-derives fresh, exactly as a POST with the same body would.
  if (body["status"] !== undefined && body["enabled"] === undefined) {
    delete merged["enabled"];
  }
  const { rule, errors } = prepareOneRule(merged, redirectAllowlist(c.env), existing.priority);
  const record = storedVariantRule(existing);
  const invalid = async (fields: FieldErrors) => {
    const guard = await guardRecord(c, record.stored);
    return guard instanceof Response ? guard : c.json({ error: "Validation failed", fields }, 400);
  };
  if (rule === null) return invalid(errors);
  // The own-URL check guards choosing a redirect target; a PATCH that does not
  // touch the target or type (Disable, a rename, a priority) must still work on
  // an older rule whose target has no URL — the engine passes that rule over.
  // F11: switching "When to redirect" back to "Straight away" re-chooses the
  // redirect's destination too, so it gets the own-URL check like a new target.
  const touchesTarget =
    body["target_offer_id"] !== undefined || body["rule_type"] !== undefined || body["redirect_show_seconds"] !== undefined ||
    body["redirect_url"] !== undefined || body["redirect_url_allowlisted"] !== undefined;
  const fkErrors = await ruleTargetFkErrors(c.env.DB, rule, { checkOwnUrl: touchesTarget });
  if (Object.keys(fkErrors).length > 0) return invalid(fkErrors);

  // F11 (0066): the "After the offer is shown" columns are written whenever
  // the database has them (SELECT * returned the keys — so an edit can also
  // clear them), or when the rule now carries a value. A database without
  // 0066 that saves an ordinary rule runs the same UPDATE as before.
  const hasAfterColumns = "redirect_show_seconds" in existing || "redirect_display" in existing;
  const writeAfter = hasAfterColumns || rule.redirectShowSeconds !== null || rule.redirectDisplay !== null;
  const columns: readonly (typeof variantRuleColumns)[number][] = writeAfter ? variantRuleColumns : variantRuleColumns.slice(0, -2);
  const next = [
    rule.ruleType, rule.conditionsJson, rule.conditionsHash, rule.targetOfferId, rule.targetSectionId, rule.redirectUrl,
    rule.redirectAllowlisted, rule.priority, rule.enabled, rule.valueMultiplier, rule.matchMode, rule.ruleName, rule.status,
    rule.redirectPct, ...(writeAfter ? [rule.redirectShowSeconds, rule.redirectDisplay] : []),
  ];
  // A save that repeats every stored value writes nothing and purges nothing.
  if (columns.every((column, i) => next[i] === (existing[column] ?? null))) {
    return c.json({ ...await taggedVariantRule(existing), unchanged: true });
  }
  const guarded = await guardRecord(c, record.stored);
  if (guarded instanceof Response) return guarded;
  const [, written] = await c.env.DB.batch([
    bumpVariantContentVersionStatement(c.env.DB, variant.id, guarded ? record : undefined),
    c.env.DB.prepare(
      `UPDATE leadgen_funnel_rules SET ${columns.map(column => column + " = ?").join(", ")}
       WHERE id = ?${guarded ? record.predicate : ""}`,
    ).bind(...next, existing.id, ...(guarded ? record.stored : [])),
  ]);
  if (!written?.meta.changes) return guarded ? staleRecord(c) : c.json({ error: "Update failed" }, 500);
  await leadgenPublicChange(c.env, executionContext(c), { variantIds: [variant.id], reason: "leadgen.variant-rule.update" });
  // The revision is that of the values written, never of a second read.
  return c.json(await taggedVariantRule({ ...existing, ...Object.fromEntries(columns.map((column, i) => [column, next[i]])) }));
}

// DELETE /variants/:id/rules/:rule_id — hard-delete (rules are cheap, no
// history) + the SAME content_version bump (removing a rule changes auction/
// eligibility behavior exactly like adding/editing one).
export async function deleteVariantRuleHandler(c: AdminContext): Promise<Response> {
  const variant = await resolveVariantRow(c.env.DB, c.req.param("id") ?? "");
  if (variant === null) return c.json({ error: "Not Found" }, 404);
  const existing = await resolveVariantRuleRow(c.env.DB, variant.id, c.req.param("rule_id") ?? "");
  if (existing === null) return c.json({ error: "Not Found" }, 404);

  const record = storedVariantRule(existing);
  const guarded = await guardRecord(c, record.stored);
  if (guarded instanceof Response) return guarded;
  const [, deleted] = await c.env.DB.batch([
    bumpVariantContentVersionStatement(c.env.DB, variant.id, guarded ? record : undefined),
    c.env.DB.prepare(`DELETE FROM leadgen_funnel_rules WHERE id = ?${guarded ? record.predicate : ""}`)
      .bind(existing.id, ...(guarded ? record.stored : [])),
  ]);
  if (guarded && !deleted?.meta.changes) return staleRecord(c);
  await leadgenPublicChange(c.env, executionContext(c), { variantIds: [variant.id], reason: "leadgen.variant-rule.delete" });
  return c.json({ ok: true, id: existing.id, public_id: existing.public_id, deleted: true });
}

// POST /variants/:variant_id/rules/:rule_id/duplicate — Round-4 P4b, this
// surface's 5th verb (D5 mini-round: list/create/update/delete added above,
// unchanged here per the dispatch — "the existing POST .../duplicate stays").
// Each rule carries its own stable id/public_id (migration 0043), so a
// single-row clone is a safe, isolated INSERT that persists IMMEDIATELY --
// mirrors the existing duplicateSectionHandler/duplicateOfferHandler
// precedent (instant 201 + the new row, never touching sibling rows, never
// requiring the operator to hit the variant's main Save first). Micro-round
// fix (found-issue-fixed-now, was an OPEN CONCERN in the D5 mini-round): a
// duplicated rule is a NEW active rule affecting auction/eligibility behavior
// exactly like create/update/delete — now bumps content_version atomically in
// the SAME batch as the INSERT, via the SAME bumpVariantContentVersionStatement
// helper the other 3 mutating verbs use (no longer the lone unbumped verb).
export async function duplicateRuleHandler(c: AdminContext): Promise<Response> {
  const variant = await resolveVariantRow(c.env.DB, c.req.param("variant_id") ?? "");
  if (variant === null) return c.json({ error: "Not Found" }, 404);

  const selector = idSelector("funnel_rule", c.req.param("rule_id") ?? "");
  if (selector === null) return c.json({ error: "Not Found" }, 404);
  const sql =
    selector.column === "id"
      ? "SELECT * FROM leadgen_funnel_rules WHERE id = ? AND variant_id = ? LIMIT 1"
      : "SELECT * FROM leadgen_funnel_rules WHERE public_id = ? AND variant_id = ? LIMIT 1";
  const src = await c.env.DB.prepare(sql).bind(selector.value, variant.id).first<LeadgenFunnelRuleRowV2>();
  if (src === null) return c.json({ error: "Not Found" }, 404);

  const newPublicId = mintPublicId("funnel_rule");
  const newName = src.rule_name !== null && src.rule_name !== "" ? `${src.rule_name} (copy)` : src.rule_name;
  await c.env.DB.batch([
    insertRuleStatement(c.env.DB, "?", variant.id, {
      publicId: newPublicId,
      ruleType: src.rule_type,
      conditionsJson: src.conditions_json,
      conditionsHash: src.conditions_hash,
      targetOfferId: src.target_offer_id,
      targetSectionId: src.target_section_id,
      redirectUrl: src.redirect_url,
      redirectAllowlisted: src.redirect_url_allowlisted,
      priority: src.priority,
      enabled: src.enabled,
      targetFunnelVariantId: src.target_funnel_variant_id,
      valueMultiplier: src.value_multiplier,
      checkpointPage: src.checkpoint_page,
      matchMode: src.match_mode,
      ruleName: newName,
      status: src.status,
      redirectPct: src.redirect_pct,
      redirectShowSeconds: src.redirect_show_seconds ?? null,
      redirectDisplay: src.redirect_display ?? null,
    }),
    bumpVariantContentVersionStatement(c.env.DB, variant.id),
  ]);
  await leadgenPublicChange(c.env, executionContext(c), { variantIds: [variant.id], reason: "leadgen.variant-rule.duplicate" });

  const dup = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_rules WHERE public_id = ? LIMIT 1")
    .bind(newPublicId)
    .first<LeadgenFunnelRuleRowV2>();
  if (!dup) return c.json({ error: "Duplicate failed" }, 500);
  return c.json(ruleRowToApi(dup), 201);
}

// v2.5 13 §13.4: the additive body keys that route a preview POST to the
// COMPOSED path. A body without ANY of them (the current admin UI posts
// exactly `{}`) takes the legacy branch below UNTOUCHED — the committed
// leadgen-legacy-pin fixture enforces byte identity.
const V25_PREVIEW_KEYS = [
  "mode",
  "site_id",
  "viewport",
  "section_public_id",
  "draft_frame_config",
  "draft_theme",
  "draft_frame_overrides", // DEV-58 (Phase D): per-arm overrides draft
  "page", // Phase D stepper perf: mode:"all" lazy per-page fetch
  "sample_section", // R2 §3 ②: empty-funnel sample row inside the real frame
] as const;

export async function previewVariantHandler(c: AdminContext): Promise<Response> {
  const variant = await resolveVariantRow(c.env.DB, c.req.param("id") ?? "");
  if (variant === null) return c.json({ error: "Not Found" }, 404);
  const owner = await quoteOfVariant(c.env.DB, variant);
  if (owner === null) return c.json({ error: "Not Found" }, 404);

  // Reading the body first is output-neutral for the legacy branch (which
  // never consumed it); a missing/invalid JSON body stays legacy.
  const body = (await readJsonBody(c)) ?? {};
  if (V25_PREVIEW_KEYS.some((key) => body[key] !== undefined)) {
    return composedVariantPreviewResponse(c, owner, variant, body);
  }

  const orderedRefs = await readVariantSections(c.env.DB, variant.id);
  const sections: LeadgenSectionRow[] = [];
  for (const ref of orderedRefs) {
    const row = await c.env.DB.prepare("SELECT * FROM leadgen_sections WHERE id = ? LIMIT 1")
      .bind(ref.section_id)
      .first<LeadgenSectionRow>();
    if (row) sections.push(row);
  }

  const design = getFunnelDesign(variant.funnel_design_id);
  const resolved = buildPreviewResolved(owner.quote, owner.funnel, variant, sections);
  // Reuse the Stage-A pure config-dto builder — this also exercises the G4
  // branded funnel_id≠funnel_variant_id constructors on the preview path.
  const config: LeadgenPublicConfig = buildPublicConfig(resolved, design);

  // R-h′ (§6 rule 4): the version's engine with the page's own inputs, as serve.ts renderFunnelShell decides it: the
  // winning saved theme's dyn groups, the frame's progress packs and the funnel's marker. The theme and frame reads are
  // the ones the newer-engine branch made; a classic page decides as before and keeps the base design.
  const { frame_config_json, theme_json } = owner.funnel;
  const { frame_overrides_json } = variant;
  const themeId = winningThemeId(parseJsonColumn(theme_json ?? null), parseJsonColumn(frame_overrides_json ?? null));
  // D9/B3: with the funnel's own values beside theme_id on top, as the live page draws it.
  const themeRecord = withFunnelOwnValues(themeId === null ? null : await getThemeRecord(c.env.CACHE, themeId), theme_json);
  const saved_template_defaults = await loadSavedFrameTemplateDefaults(
    c.env.DB, variant.frame_template_id ?? owner.funnel.frame_template_id, owner.quote.public_id,
  );
  const composition = resolveFrameComposition(
    { frame_config_json, theme_json, frame_overrides_json, saved_template_defaults }, design, themeRecord);
  const framePacks = registeredFrameProgressStyle(composition?.frame.progress?.style)?.packs ?? [];
  const classic = decideEngine({ config, themeDyn: themeRecord?.dyn, framePacks: framePacks.length,
    marker: readEngineMarker(theme_json) }) !== "dyn";
  const previewDesign: EffectiveFunnelDesign = classic ? design : composition?.effectiveTokens.design ?? design;

  const maxPosition = auctionEntryPosition(resolved.sections.map((s) => ({ position: s.position })));
  // F18: Vehicle database questions preview the real list (Year / Model with
  // the sample make). Reads nothing when no Section has one; a Section without
  // one keeps the legacy no-ctx render byte for byte.
  const nodesBySection = resolved.sections.map((rs) => parseSectionNodes(rs.section.content_json));
  const vehicle = await loadVehicleRenderData(c.env, nodesBySection.flat(), { sample: true });
  // Review-4 F4: the board shows this HTML on the admin host, which has no
  // /cdn-cgi/image/ resizing, so pictures ask for the plain /media/ address
  // like the Studio canvas and the composed preview do (responsive-img.ts G-J2).
  // A section with no picture renders byte for byte as before.
  const sectionsHtml = withPlainMediaUrls(() => resolved.sections
    .map((rs, index) => {
      const nodes = nodesBySection[index] ?? [];
      const hasVehicle = vehicle !== null && collectVehicleQuestions([nodes]).length > 0;
      const body = hasVehicle
        ? renderSectionComponents(nodes, design, {
            headline_text: rs.section.headline_text,
            subheadline_text: rs.section.subheadline_text,
            vehicle,
          })
        : renderSectionComponents(nodes, design);
      const auctionMark =
        maxPosition !== null && rs.position === maxPosition
          ? `<div class="lg-auction-entry" data-auction-after-position="${rs.position}">Auction runs after this section (max position)</div>`
          : "";
      return `<section class="lg-funnel-section" data-position="${rs.position}"><h2 class="lg-section-headline">${escapeHtml(rs.section.headline_text)}</h2><div class="lg-content">${body}</div>${auctionMark}</section>`;
    })
    .join(""));

  const inner = `${renderLanderHtml(variant)}${sectionsHtml}`;
  const wrap = (viewport: "desktop" | "mobile", maxWidth: string): string =>
    `<div data-funnel-design="${design.id}" data-viewport="${viewport}" class="lg-preview lg-preview-${viewport}" style="max-width:${maxWidth};margin:0 auto">${inner}</div>`;

  return c.json({
    preview: {
      // The board's Preview tab runs no client script: answer-layout and
      // answer-media rules ride here ("" when no part uses them).
      css: funnelChromeCss(design) + answerMediaPreviewCss(nodesBySection.flat(), classic, previewDesign) + tabletColumnsCss(inner),
      desktop: wrap("desktop", design.header.contentMaxWidth),
      mobile: wrap("mobile", design.breakpoints.mobileMax),
      section_count: resolved.sections.length,
      auction_entry_position: maxPosition,
    },
    config,
  });
}

// ---------------------------------------------------------------------------
// v2.5 A7 + B1 — the COMPOSED variant preview (13 §13.4).
//
// The legacy previewVariantHandler path above stays BYTE-IDENTICAL (the
// committed leadgen-frame-legacy-pin fixture enforces it, `<h2 class=
// "lg-section-headline">` duplicate included). THIS function is the composed
// renderer the §13.4 preview modes consume: it renders the variant's sections
// WITH the 03 §3.4 sectionCtx (bound headline text from the Section columns,
// NO h2 duplicate — the §3.4 h2 removal applies to the NEW composed paths)
// inside the funnel's effective frame via the SAME serve-owned composition
// pieces the live /lg frame path uses (resolveFrameComposition +
// renderVariantSectionsHtml + renderQuoteFrame + funnelChromeCss{frameRegions}
// — parity by construction, 13 §13.5 legs 1+3).
//
// Phase-B additive params (§13.4): `mode` ("frame" = slot placeholder ·
// "section" = chosen/current Section visible · "all" = pages[], one composed
// document per Section with correct per-step progress values), `visibleIndex`,
// and the C5 `draftFrameConfig`/`draftTheme` substitutions (this render only —
// nothing persists). Phase-D additive params: `draftFrameOverrides` (DEV-58 —
// the per-arm overrides draft, substituted for the stored column so re-edited
// stored overrides preview exactly) and `page` (mode:"all" lazy per-step
// render). Called WITHOUT `mode` (the Phase-A shape) it still
// returns null for a legacy/invalid frame; WITH a mode it never returns null —
// the legacy path composes through the byte-pinned renderLegacyShell, the
// same fail-safe fork serve.ts takes (§13.1).
// ---------------------------------------------------------------------------

// §4.1 mode:"frame" slot placeholder — the canvas copy for the section slot.
export const LG_SLOT_PLACEHOLDER_HTML =
  '<div class="lg-slot-placeholder" data-lg-slot-placeholder>' +
  "This area is the Section’s question unit — edit it in the Section Builder." +
  "</div>";

// ---------------------------------------------------------------------------
// R2 §3 ② (A.1 #11-D) — the SAMPLE section for an EMPTY funnel.
//
// Owner truth: "the canvas should include one section in the middle so the
// user could see a real reference of how is design is gonna look like in real
// life". Before this, an empty funnel took a SECOND preview endpoint
// (POST /sections/preview) that renders a BARE section card with NO frame —
// so nothing the Funnel-layout boxes edit was visible. There is now ONE
// preview path: the composed variant preview serves the empty funnel too, and
// the caller opts in with `sample_section:true`. The synthetic row rides the
// SAME `sections` array as real rows, so frame composition, progress totals
// (1 of 1), footer show_on and the §15.4 config echo are computed exactly the
// way a real one-section funnel computes them — never a special render path.
// It is never persisted and never leaves this request.
// ---------------------------------------------------------------------------

export const LG_SAMPLE_SECTION_PUBLIC_ID = "lgs_sample_preview";
export const LG_SAMPLE_SECTION_HEADLINE = "Sample question";
// The design pack's Appendix A-9 no-sections copy, VERBATIM — the same string
// the retired client-side fixture carried, so the words the operator reads on
// an empty funnel are unchanged; only where they render moved (inside the
// composed frame now, not a bare card). templates.ts's canvas status line
// carries the same literal.
export const LG_SAMPLE_SECTION_HELPER = "Sample section (add sections to preview your own).";

export function buildSamplePreviewSection(
  quote: LeadgenQuoteRow,
  variant: LeadgenFunnelVariantRow,
): LeadgenSectionRow {
  const content = {
    components: [
      {
        type: "ButtonAnswerGroup",
        question_id: "lg_sample_q1",
        internal_field: "lg_sample_answer",
        choices: [
          { label: "Option A", value: "option_a" },
          { label: "Option B", value: "option_b" },
        ],
        props: { label: LG_SAMPLE_SECTION_HEADLINE, helper: LG_SAMPLE_SECTION_HELPER },
      },
      { type: "ContinueButton", question_id: "lg_sample_continue", props: { label: "Continue" } },
    ],
  };
  return {
    id: 0,
    public_id: LG_SAMPLE_SECTION_PUBLIC_ID,
    section_name: LG_SAMPLE_SECTION_HEADLINE,
    activity: quote.activity,
    vertical: quote.activity,
    headline_text: LG_SAMPLE_SECTION_HEADLINE,
    subheadline_text: LG_SAMPLE_SECTION_HELPER,
    image_json: null,
    content_json: JSON.stringify(content),
    content_html: null,
    continue_mode: "button",
    design_overrides_json: null,
    address_validation_enabled: 0,
    section_mapping_version: 1,
    content_version: variant.content_version,
    status: "active",
    created_by: null,
    created_at: 0,
    updated_at: 0,
  };
}

export interface ComposedVariantPreviewInput {
  quote: LeadgenQuoteRow;
  funnel: LeadgenFunnelRow;
  variant: LeadgenFunnelVariantRow;
  sections: LeadgenSectionRow[]; // ordered (variant section order)
  header?: ResolvedActivatedFunnel["header"];
  siteBranding?: SiteBranding | null;
  progressCounter?: Parameters<typeof renderQuoteFrame>[0]["progressCounter"];
  // R6-INT3: the quote's saved dyn as the live config carries it (readPreviewQuoteDyn); absent = none saved.
  quoteDyn?: LeadgenPublicConfig["dyn"];
  // --- v2.5 13 §13.4 additive (Phase B) --------------------------------------
  mode?: "frame" | "section" | "all";
  visibleIndex?: number; // mode:"section" — the ordered index shown (default 0)
  // C5 draft substitutions: undefined = the stored column; null = substitute
  // nothing (renders the legacy path); an object = THIS render only.
  draftFrameConfig?: Record<string, unknown> | null;
  draftTheme?: Record<string, unknown> | null;
  // DEV-58 (Phase D, additive): the per-arm frame_overrides draft — same
  // undefined/null/object semantics as the two above, substituted for the
  // STORED variant.frame_overrides_json in resolveFrameComposition, so
  // re-editing a field that already has a stored override previews the
  // WORKING value exactly (render-only; nothing persists).
  draftFrameOverrides?: Record<string, unknown> | null;
  // Phase D stepper perf (additive): with mode:"all", a 1-based step — the
  // renderer composes ONLY that page (returned as `html` + `page`) instead of
  // the full pages[] (lazy per-step fetch for long funnels). Clamped into
  // [1..section_count]. Absent → the full pages[] exactly as before.
  page?: number;
  // v3.1 §10.1/§12 (fix round, ADDITIVE): the ALREADY-FETCHED KV record for
  // whichever theme_id wins (variant frame_overrides_json.theme_id over
  // funnel theme_json.theme_id — winningThemeId, respecting draftTheme/
  // draftFrameOverrides when given). This function stays synchronous/pure —
  // composedVariantPreviewResponse (its async caller) resolves the id and
  // fetches the record. Absent/null = today's behavior unchanged.
  themeRecord?: ThemeRecord | null;
  // F18 (ADDITIVE): the vehicle list for "Vehicle database" questions, loaded
  // by the async caller (loadVehicleRenderData with the Toyota sample), so this
  // stays synchronous. Absent/null = every Section renders exactly as before.
  vehicle?: VehicleRenderData | null;
  // Play takes its frame from here (play_header). Absent = a script-free preview.
  place?: "play" | "preview";
  // Round-4 P5b (10B admin leg, conductor-granted): threads renderQuoteFrame's
  // adminPreview flag (frame.ts renderNoLogoHint — the admin-preview-only
  // no-logo hint, [data-admin-preview-hint="1"]). Defaults to false/absent so
  // this function's OTHER caller — test/leadgen-preview-runtime-parity-v25
  // .test.ts's direct, mode-less call proving renderComposedVariantPreview's
  // html is BYTE-IDENTICAL to the live /lg serve path — is unaffected (the
  // live serve never sets adminPreview, so parity only holds when this also
  // defaults off). ONLY composedVariantPreviewResponse (the REAL admin
  // builder/Templates preview route) opts in.
  adminPreview?: boolean;
  /** Preview and Play show the visitor's page, so they leave the no-logo hint out: it would push everything down. */
  asVisitor?: boolean;
  // Rework §8.8 (follow-up round, conductor-granted): the admin "Open Site
  // settings" link frame.ts renders ONLY when adminPreview AND this are both
  // set (never a guessed/fabricated href). Same pass-through discipline as
  // adminPreview — absent/undefined for the byte-parity test caller, so its
  // live-serve-identical contract is unaffected.
  siteSettingsHref?: string | null;
  // R2 P3 BLOCKER FIX (leg 3 of 3 — one truth, both surfaces): the
  // CALLER-resolved leadgen_frame_templates row for
  // variant.frame_template_id ?? funnel.frame_template_id ?? the per-quote
  // default (loadSavedFrameTemplateDefaults, this file). resolveFrameComposition
  // now composes a frame from a saved template even when frame_config_json is
  // NULL; without this field the Templates canvas would go on rendering the
  // pre-fix "no frame at all" for exactly the funnels the live page now serves
  // a footer for — the admin surface blind to the very defect it is meant to
  // show. Absent/undefined keeps this function synchronous-pure and
  // byte-identical for its OTHER caller (test/leadgen-preview-runtime-parity-
  // v25.test.ts's live-serve-identical contract), same discipline as
  // themeRecord/adminPreview above.
  savedTemplateDefaults?: EffectiveFrameConfig | null;
}

export interface ComposedVariantPreview {
  playHeader?: { progress?: ProgressSettings; flow?: { screens: HeaderScreen[] } };
  css: string; // the SAME resolveTokens+funnelChromeCss string the runtime shell embeds
  html?: string; // modes "frame"/"section" (+ the Phase-A default): one composed body
  pages?: string[]; // mode "all" without `page`: one composed document per Section
  page?: number; // mode "all" with `page`: the clamped 1-based step `html` composes
  section_count: number;
  config: LeadgenPublicConfig; // the §15.4 config echo (effective design tokens)
  playFrame?: true; // Play needs the authored slot around the runtime draft.
  pageMargin?: true;
  composition?: { effectiveTokens: EffectiveTokens };
  fonts?: string; // the page's extra font files (serve.ts onDemandFonts)
  dynEngine?: true; // Fix round 1 (R-f): the page engine (decideEngine), so Play loads the dyn engine as the page does.
}

// Advance the baked step-1 frame progress markup to `step` (§13.4 "correct
// per-step progress values"). renderQuoteFrame is pure and always bakes step
// 1; this re-runs the SAME preset calls frame.ts synthesizes (identical node
// shape through renderProgressBar/renderStepIndicator) to compute the exact
// step-1 substring and its step-k replacement — an exact swap, never a fuzzy
// regex. All four §3.3 progress positions render BEFORE the sections in
// document order, so the first occurrence is always the frame's own mount
// even when a legacy section embeds identical progress markup.
function advanceFrameProgress(
  pageHtml: string,
  frame: EffectiveFrameConfig,
  design: FunnelDesign,
  step: number,
  sectionCount: number,
): string {
  const p = frame.progress;
  if (p.style === "hidden") return pageHtml;
  const total = Math.max(1, Math.round(sectionCount));
  const target = Math.min(Math.max(1, Math.round(step)), total);
  if (target === 1) return pageHtml;
  const node = (type: ComponentType, props: Record<string, unknown>): LeadgenComponentNode => ({
    type,
    question_id: "frame_progress",
    props,
  });
  let from: string;
  let to: string;
  if (p.style === "dots") {
    from = renderStepIndicator(node("StepIndicator", { steps: total, current: 1 }), design);
    to = renderStepIndicator(node("StepIndicator", { steps: total, current: target }), design);
  } else if (p.style === "percent") {
    const pctProps = (s: number): Record<string, unknown> => {
      const pct = Math.round((s / total) * 100);
      const props: Record<string, unknown> = { mode: "percent", percent: pct };
      if (p.show_label) props["label"] = `${pct}%`;
      return props;
    };
    from = renderProgressBar(node("ProgressBar", pctProps(1)), design);
    to = renderProgressBar(node("ProgressBar", pctProps(target)), design);
  } else {
    // bar | numbered — step semantics over the section-order total.
    from = renderProgressBar(node("ProgressBar", { mode: "step", step: 1, totalSteps: total }), design);
    to = renderProgressBar(node("ProgressBar", { mode: "step", step: target, totalSteps: total }), design);
  }
  const at = pageHtml.indexOf(from);
  return at === -1 ? pageHtml : pageHtml.slice(0, at) + to + pageHtml.slice(at + from.length);
}

// Toggle which <section data-lg-section> is visible inside a composed body
// (mode:"section" chosen Section; mode:"all" page k) — the runtime engine
// flips the SAME `hidden` attribute at step time. The wrapper suffix is
// recomputed EXACTLY as renderVariantSectionsHtml emits it (index + escaped
// screen label + hidden flag), so the swap is an exact string replacement;
// authored content can never collide (its quotes render escaped).
function toggleVisibleSection(
  html: string,
  sections: readonly LeadgenSectionRow[],
  index: number,
): string {
  if (index <= 0 || index >= sections.length) return html;
  const marker = (i: number, hidden: boolean): string => {
    const section = sections[i];
    if (section === undefined) return "";
    const label = `${String(i + 1).padStart(2, "0")} · ${section.headline_text}`;
    return ` data-lg-index="${i}" data-screen-label="${escapeHtml(label)}"${hidden ? " hidden" : ""}>`;
  };
  return html
    .replace(marker(0, false), () => marker(0, true))
    .replace(marker(index, true), () => marker(index, false));
}

// Mirror the ENGINE's footer show_on rule per composed page (13 §13.4 parity
// with render.ts updateFooterVisibility): page k shows a show_on:"final"
// footer only on the LAST page and a show_on:"first" footer only on page 1.
// renderQuoteFrame always bakes the STEP-1 truth ("final" arrives hidden when
// the funnel has more than one Section; everything else arrives visible —
// frame.ts renderFooterRegion), so this swaps the baked state only when page
// k disagrees with it. Same exact-substring idiom as advanceFrameProgress:
// the ` data-show-on="…"` attribute suffix is emitted ONLY by
// renderFooterRegion (authored content renders escaped), so the swap can
// never collide. show_on:"all" needs no per-page toggle; a disabled/"never"
// footer renders no [data-show-on] node at all.
function setFrameFooterVisibility(
  pageHtml: string,
  frame: EffectiveFrameConfig,
  step: number,
  sectionCount: number,
): string {
  const f = frame.footer;
  if (!f.enabled || (f.show_on !== "final" && f.show_on !== "first")) return pageHtml;
  const total = Math.max(1, Math.round(sectionCount));
  const target = Math.min(Math.max(1, Math.round(step)), total);
  const ssrHidden = f.show_on === "final" && total > 1; // the frame.ts step-1 bake
  const pageHidden = f.show_on === "final" ? target !== total : target !== 1;
  if (pageHidden === ssrHidden) return pageHtml;
  const attrs = (hidden: boolean): string => ` data-show-on="${f.show_on}"${hidden ? " hidden" : ""}>`;
  const from = attrs(ssrHidden);
  const at = pageHtml.indexOf(from);
  return at === -1 ? pageHtml : pageHtml.slice(0, at) + attrs(pageHidden) + pageHtml.slice(at + from.length);
}

export function renderComposedVariantPreview(
  input: ComposedVariantPreviewInput,
): ComposedVariantPreview | null {
  const design = getFunnelDesign(input.variant.funnel_design_id);
  // C5 + DEV-58 draft substitution — the resolver consumes strings exactly as
  // serve does; the stored columns are never written.
  const frameSource = {
    frame_config_json:
      input.draftFrameConfig === undefined
        ? input.funnel.frame_config_json
        : input.draftFrameConfig === null
          ? null
          : JSON.stringify(input.draftFrameConfig),
    theme_json:
      input.draftTheme === undefined
        ? input.funnel.theme_json
        : input.draftTheme === null
          ? null
          : JSON.stringify(input.draftTheme),
    frame_overrides_json:
      input.draftFrameOverrides === undefined
        ? input.variant.frame_overrides_json
        : input.draftFrameOverrides === null
          ? null
          : JSON.stringify(input.draftFrameOverrides),
    saved_template_defaults: input.savedTemplateDefaults ?? null,
  };
  const plainComposition = resolveFrameComposition(frameSource, design, input.themeRecord ?? null);
  // Phase-A contract: a mode-less call still reports "no composed frame".
  if (plainComposition === null && input.mode === undefined) return null;

  const resolved = buildPreviewResolved(input.quote, input.funnel, input.variant, input.sections);
  const effectiveDesign = plainComposition === null ? design : plainComposition.effectiveTokens.design;
  const scope = `[${FUNNEL_DESIGN_SCOPE_ATTR}="${design.id}"]`;
  const chromeCss =
    plainComposition === null
      ? funnelChromeCss(design, scope)
      : funnelChromeCss(plainComposition.effectiveTokens.design, scope, { frameRegions: true });
  // The same §15.4 config echo the legacy preview carries — over the EFFECTIVE
  // design tokens on the frame path, exactly like the served shell (09 §9.2).
  const config = buildPublicConfig(resolved, effectiveDesign);
  // R6-INT3: serve.ts renderFunnelShell's dyn-page check — the live config carries the quote's saved dyn as
  // config.dyn — over the winning theme and the frame's progress packs; a dyn page serves the touch-safe answer
  // hover (W2-D). The echoed config keeps its bytes.
  const framePacks = registeredFrameProgressStyle(plainComposition?.frame.progress?.style)?.packs ?? [];
  const page = { themeDyn: input.themeRecord?.dyn, framePacks: framePacks.length, headerEnabled: !!plainComposition?.frame.header.enabled };
  const storedFrame = frameSource.frame_config_json;
  const funnelTheme = parseJsonColumn(frameSource.theme_json ?? null);
  const looks = { saved: input.themeRecord?.looks, theme: input.themeRecord, funnelTheme,
    funnel: funnelLooksWithOldFields(funnelLooksOf(funnelTheme), input.themeRecord?.looks, funnelTheme, storedFrame) };
  const header = input.header && sectionsWithOldLooks({ sections: input.header }, looks).sections;
  // The visitor projection removes the header setting (including empty dyn parents)
  // and publishes only the detached parts on a page already using the newer engine.
  const liveConfig = input.quoteDyn?.quote?.header !== undefined
    ? buildPublicConfig({ ...resolved, dyn: input.quoteDyn, header }, effectiveDesign, undefined, null, page)
    : input.quoteDyn === undefined ? config : { ...config, dyn: input.quoteDyn };
  const dynamicPage = decideEngine({ config: liveConfig.header ? { ...liveConfig, header: undefined } : liveConfig,
    themeDyn: page.themeDyn, framePacks: page.framePacks,
    marker: readEngineMarker(input.funnel.theme_json) }) === "dyn";
  // As in serve.ts, recover colours and strip layout first, then draw markup at funnel precedence.
  // The original style has already chosen the packs. Variant overrides still apply last.
  let shownFrame = storedFrame;
  let playProgress = false;
  if (dynamicPage && (looks.saved || looks.funnel)) {
    const parsed = parseJsonColumn(storedFrame);
    // A saved template supplies its own defaults. A theme alone keeps its minimal frame and header visibility.
    const fallback = plainComposition && !input.savedTemplateDefaults
      ? { template: plainComposition.frame.template, header: { enabled: plainComposition.frame.header.enabled } }
      : {};
    const source: StoredFrameConfig = isRecord(parsed) ? parsed : fallback;
    const recovered = frameConfigWithLooks(source, looks) as StoredFrameConfig;
    const view = plainComposition ? markupRecord(recovered, mergeThemeLooks(looks.saved, looks.funnel),
      MAP_ROWS.filter(row => row.binding?.owner === "frame")) : recovered;
    if (view !== source) {
      // Play mounts progress through playHeader. A supplied field can equal the template default.
      playProgress = view.progress?.style !== source.progress?.style ||
        view.progress?.position !== source.progress?.position ||
        view.progress?.show_label !== source.progress?.show_label ||
        view.mobile?.progress_position !== source.mobile?.progress_position;
      shownFrame = JSON.stringify(view);
    }
  }
  const composition = shownFrame === storedFrame ? plainComposition
    : resolveFrameComposition({ ...frameSource, frame_config_json: shownFrame }, design, input.themeRecord ?? null);
  let headerSlots: Parameters<typeof renderQuoteFrame>[0]["headerSlots"];
  let headerNodes: LeadgenComponentNode[] = [];
  if (dynamicPage && composition?.frame.header.enabled && header?.[0] && liveConfig.header) {
    config.header = liveConfig.header;
    headerNodes = parseSectionComponents(header[0].section.content_json);
    headerSlots = renderPreviewHeader(header[0].section, config.header.slots, composition.effectiveTokens, input.siteBranding, headerNodes);
  }
  const hasHeaderParts = headerSlots && Object.keys(headerSlots).length > 0;
  const markup = dynamicPage
    ? resolved.sections.map(({ section }) => ({ nodes: parseSectionComponents(section.content_json) })) : undefined;
  // A page on the newer engine carries the visitor's own sheet (serve.ts dynamicPageCss), with or without header parts:
  // the saved looks, the dimmed Continue, the flat phone background and the sticky-area columns are drawn there.
  const css = (dynamicPage ? touchSafeAnswerHover(chromeCss, scope) +
    dynamicPageCss(liveConfig, input.themeRecord ?? null, composition?.effectiveTokens.roles ?? resolveTokens(design).roles, framePacks,
      dynFrameCss(composition?.frame, design.breakpoints, effectiveDesign, hasStoredLooks(looks), hasPhoneInsetLooks(looks)) + stuckLayoutResetCss(design.breakpoints),
      funnelOwnDyn(frameSource.theme_json), effectiveDesign,
      { ...looks, frame: composition?.frame, place: input.place ?? "preview", parts: headerNodes.concat(markup?.flatMap(screen => screen.nodes) ?? []) }, undefined, readEngineMarker(input.funnel.theme_json)) : chromeCss) +
    // The board runs no packs. Use the same dynamic-page decision for its answer styles as for the frame.
    (input.adminPreview ? answerMediaPreviewCss(input.sections.flatMap(s => componentsOfContentJson(s.content_json)), !dynamicPage, effectiveDesign) : "");

  // ONE body renderer for every mode: renderQuoteFrame when a frame resolves,
  // the byte-pinned legacy shell otherwise (the same §13.1 serve fork).
  const renderBody = (sectionsHtml: string, step: number): string => {
    if (composition === null) {
      return renderLegacyShell({
        designId: design.id,
        funnelId: toFunnelId(input.funnel.public_id) as string,
        funnelVariantId: toFunnelVariantId(input.variant.public_id) as string,
        quoteId: input.quote.public_id,
        contentVersion: input.variant.content_version,
        sectionsHtml,
        bannersMountHtml: LG_BANNERS_MOUNT_HTML,
      });
    }
    const page = renderQuoteFrame({
      effectiveTokens: composition.effectiveTokens,
      frame: composition.frame,
      siteBranding: input.siteBranding ?? null,
      progressCounter: input.progressCounter,
      headerSlots,
      headerScreen: headerScreenFor(liveConfig, input.mode === "frame" ? undefined : input.sections[step - 1]?.public_id),
      // Round-4 P5b (10B admin leg, conductor-granted): the no-logo hint
      // (frame.ts renderNoLogoHint, [data-admin-preview-hint="1"]) is gated
      // behind adminPreview — PASSED THROUGH from the caller (see
      // ComposedVariantPreviewInput.adminPreview's doc comment), never
      // hardcoded, so this function's OTHER caller (the byte-parity test)
      // keeps its live-serve-identical contract when it omits the flag.
      adminPreview: input.adminPreview === true && !input.asVisitor,
      siteSettingsHref: input.siteSettingsHref ?? null,
      sectionsHtml,
      bannersMountHtml: LG_BANNERS_MOUNT_HTML,
      sectionCount: input.sections.length,
      root: {
        funnelId: toFunnelId(input.funnel.public_id),
        funnelVariantId: toFunnelVariantId(input.variant.public_id),
        quoteId: input.quote.public_id,
        contentVersion: input.variant.content_version,
      },
    });
    return setFrameFooterVisibility(
      advanceFrameProgress(page, composition.frame, effectiveDesign as FunnelDesign, step, input.sections.length),
      composition.frame,
      step,
      input.sections.length,
    );
  };

  const drawnPage = (html: string) => ({ css: css + tabletColumnsCss(html), html });

  // As serve.ts writes <body>: an older page without a theme keeps the browser's own 8px.
  const pageMargin = dynamicPage || (composition && followTheme(composition.effectiveTokens)) ? {} : { pageMargin: true as const };
  if (input.mode === "frame") {
    // Play already asks for this composition. Pass only its header settings, never
    // the rest of the quote (connectors, reporting rules, etc.) into that sandbox.
    const frame = composition?.frame;
    const quote = input.quoteDyn?.quote as { progress?: ProgressSettings; flow?: { screens?: HeaderScreen[] } } | undefined;
    const counter = quote?.progress?.counter;
    const screens = quote?.flow?.screens ?? [];
    // Play sets the header and its progress up from them (studio/play.ts), so a page on the newer engine
    // always sends them. The list is the older engine's, whose preview stays as it was.
    const customHeader = frame && (dynamicPage || hasHeaderParts || framePacks.length || playProgress ||
      frame.header.brand_name_mode || frame.header.row_height_px ||
      counter?.place === "header" || (frame.progress.style === "bar" && composition?.effectiveTokens.progressTrack) ||
      frame.back.style === "arrow_only" || (frame.back.style === "icon_text" && frame.back.label === "") ||
      counter?.total || counter?.start_offset !== undefined || screens.some(s => s.logo_align || s.counter_number || s.back_button === "arrow_only"));
    // Slot placeholder instead of the section list — the frame-only canvas.
    return {
      ...(customHeader && { playHeader: {
        progress: quote?.progress,
        flow: { screens: screens.map(({ section, header, logo, logo_align, back_button, counter_number }) =>
          ({ section, header, logo, logo_align, back_button, counter_number })) },
      } }),
      ...drawnPage(renderBody(LG_SLOT_PLACEHOLDER_HTML, 1)),
      section_count: input.sections.length,
      config,
      ...(composition ? { playFrame: true } : {}),
      ...(dynamicPage ? { dynEngine: true } : {}),
      ...pageMargin,
    };
  }

  // v3.1 §7/§12 (adversarial review MAJOR-1): thread the resolved theme_
  // controls into the composed-variant preview's sectionCtx too — the SAME
  // resolveTokens output the live /lg path now feeds (serve.ts renderFunnel
  // Shell), so "runtime, quote preview, and section-in-frame preview share
  // identical resolution" holds for the §7 field-size tier as well.
  const allSectionsHtml = renderVariantSectionsHtml(
    resolved.sections,
    effectiveDesign,
    composition === null ? null : composition.frame,
    composition === null ? undefined : composition.effectiveTokens.theme_controls,
    input.vehicle ?? null,
    dynamicPage ? input.siteBranding ?? null : undefined,
    markup,
  );

  if (input.mode === "all") {
    // Phase D stepper perf (additive): `page` asks for ONE composed step —
    // render it lazily instead of composing every page. Clamped like
    // visibleIndex below; page-less calls keep the eager pages[] byte-shape.
    if (input.page !== undefined) {
      const step = Math.min(
        Math.max(1, Math.round(input.page)),
        Math.max(input.sections.length, 1),
      );
      return {
        ...drawnPage(renderBody(toggleVisibleSection(allSectionsHtml, input.sections, step - 1), step)),
        page: step,
        section_count: input.sections.length,
        config,
      };
    }
    // One composed document per Section: section k visible, progress at step
    // k of N — the §4.1 "step through all slides" mode.
    const pages = input.sections.map((_, index) =>
      renderBody(toggleVisibleSection(allSectionsHtml, input.sections, index), index + 1));
    return {
      css: css + tabletColumnsCss(pages[0] ?? ""),
      pages,
      section_count: input.sections.length,
      config,
    };
  }

  // mode "section" (and the Phase-A mode-less default): the full composed
  // body with the chosen Section visible. Index 0 — the default — applies
  // ZERO toggling and step-1 progress, so it stays BYTE-IDENTICAL to the
  // runtime shell body for the same inputs (13 §13.5 leg 1).
  const index = Math.min(
    Math.max(input.visibleIndex ?? 0, 0),
    Math.max(input.sections.length - 1, 0),
  );
  return {
    ...drawnPage(renderBody(toggleVisibleSection(allSectionsHtml, input.sections, index), index + 1)),
    section_count: input.sections.length,
    config,
    ...pageMargin,
    ...(composition && { composition }),
    fonts: onDemandFonts(effectiveDesign, [input.themeRecord, frameSource, resolved, input.quoteDyn, headerNodes]),
  };
}

// ---------------------------------------------------------------------------
// The §13.4 composed preview route branch (previewVariantHandler dispatches
// here when the body carries ANY v2.5 key). Response: {preview:{css, html |
// pages, section_count}, config} + additive `problems` warnings (§3.6).
// ---------------------------------------------------------------------------

const PREVIEW_MODES = ["frame", "section", "all"] as const;
type PreviewMode = (typeof PREVIEW_MODES)[number];
const PREVIEW_VIEWPORTS = ["desktop", "mobile"] as const;

// R6-INT3: ONE read of the quote's saved dyn settings, projected by the live resolver's own resolveQuoteDyn —
// both preview routes take the header counter (dyn.quote.progress.counter) and the dyn-page check from it.
export async function readPreviewQuoteDyn(
  db: D1Database, ids: { quoteId: number; funnelId: number; variantId: number }, themeJson?: string | null,
): Promise<Record<string, unknown> | undefined> {
  try {
    const bundle = await getBundleQuote(db, ids.quoteId);
    return (await resolveQuoteDyn(db, bundle?.quote_settings_json, ids, themeJson)).dyn;
  } catch (error) {
    // Pre-0084 schemas have no area table (dynamic/l6/clone.ts:46).
    const missingTable = /no such table: (?:main\.)?leadgen_dyn_quote_settings\b/i;
    if (missingTable.test(String(error)) || (error instanceof Error && missingTable.test(String(error.cause)))) {
      return undefined;
    }
    throw error;
  }
}

export function previewProgressCounter(dyn: Record<string, unknown> | undefined): ComposedVariantPreviewInput["progressCounter"] {
  return (dyn?.quote as { progress?: { counter?: ComposedVariantPreviewInput["progressCounter"] } } | undefined)?.progress?.counter;
}

async function composedVariantPreviewResponse(
  c: AdminContext,
  owner: { funnel: LeadgenFunnelRow; quote: LeadgenQuoteRow },
  variant: LeadgenFunnelVariantRow,
  body: Record<string, unknown>,
): Promise<Response> {
  const fields: FieldErrors = {};
  const problems: Problem[] = [];

  // mode — default "section" (the current-slide canvas render).
  let mode: PreviewMode = "section";
  if (body["mode"] !== undefined) {
    const raw = body["mode"];
    if (typeof raw !== "string" || !(PREVIEW_MODES as readonly string[]).includes(raw)) {
      fields["mode"] = `mode must be one of ${PREVIEW_MODES.join("|")}`;
    } else {
      mode = raw as PreviewMode;
    }
  }

  // viewport — accepted + validated for the §13.4 body shape; css/html are
  // viewport-invariant (the builder iframes the real 1280/375 widths, §8.9).
  if (body["viewport"] !== undefined) {
    const raw = body["viewport"];
    if (typeof raw !== "string" || !(PREVIEW_VIEWPORTS as readonly string[]).includes(raw)) {
      fields["viewport"] = `viewport must be one of ${PREVIEW_VIEWPORTS.join("|")}`;
    }
  }

  // draft_frame_config / draft_theme (C5 preview-before-apply): validated up
  // front so the template picker gets path-precise §3.6 problems instead of a
  // silent legacy fallback. Error severity → 400; warnings ride the response
  // and never block the render (14 §14.3 severity split).
  let draftFrameConfig: Record<string, unknown> | null | undefined;
  if (body["draft_frame_config"] !== undefined) {
    const raw = body["draft_frame_config"];
    if (raw === null) {
      draftFrameConfig = null;
    } else if (!isRecord(raw)) {
      fields["draft_frame_config"] = "draft_frame_config must be a JSON object or null";
    } else {
      const theme = body["draft_theme"] === undefined ? owner.funnel.theme_json : body["draft_theme"];
      const sent = structuredClone(raw);
      takeCleared(sent); // "Follow the template" is sent as null; frameLooksThrough below still needs it in raw
      const v = validateFrameConfig(frameForValidation(sent, theme));
      problems.push(...v.problems);
      if (v.config !== null) draftFrameConfig = raw;
    }
  }
  let draftTheme: Record<string, unknown> | null | undefined;
  if (body["draft_theme"] !== undefined) {
    const raw = body["draft_theme"];
    if (raw === null) {
      draftTheme = null;
    } else if (!isRecord(raw)) {
      fields["draft_theme"] = "draft_theme must be a JSON object or null";
    } else {
      const v = readThemeForDisplay(raw);
      problems.push(...v.problems);
      if (v.theme !== null) problems.push(...sentThemeProblems(raw, parseJsonColumn(owner.funnel.theme_json)));
      if (v.theme !== null) draftTheme = raw;
    }
  }

  // draft_frame_overrides (DEV-58, Phase D): validated EXACTLY like the stored
  // column (PUT /variants/:id frame_overrides_json) — template/version are
  // funnel-level and rejected, the frame groups go through
  // validateFrameConfig-over-sparse, the `theme` part through validateTheme.
  // Render-only: nothing persists. Errors → 400 + problems; warnings ride.
  let draftFrameOverrides: Record<string, unknown> | null | undefined;
  if (body["draft_frame_overrides"] !== undefined) {
    const raw = body["draft_frame_overrides"];
    if (raw === null) {
      draftFrameOverrides = null;
    } else if (!isRecord(raw)) {
      fields["draft_frame_overrides"] = "draft_frame_overrides must be a JSON object or null";
    } else {
      // The stored PUT's assignment idiom, mirrored locally: collect THIS
      // key's problems and assign the draft only when NONE is an error — the
      // raw is never held as a schema-invalid draft. (The shared error gate
      // below 400s the request in exactly those cases, so behavior is
      // unchanged; this keeps the validity local and non-accidental instead
      // of leaning on that distant gate.)
      const overridesProblems: Problem[] = [];
      for (const funnelLevelKey of ["template", "version"] as const) {
        if (raw[funnelLevelKey] !== undefined) {
          overridesProblems.push({
            path: `frame_overrides.${funnelLevelKey}`,
            scope: "frame",
            severity: "error",
            message:
              funnelLevelKey === "template"
                ? "Variant overrides can't switch the funnel-layout template — the template is a funnel-level setting (change it in the funnel's layout settings)."
                : "Variant overrides can't carry a version field — it belongs to the funnel-level layout settings.",
          });
        }
      }
      const { theme: themePart, ...frameParts } = raw;
      overridesProblems.push(...validateFrameConfig(frameParts).problems);
      if (themePart !== undefined) {
        if (!isRecord(themePart)) {
          overridesProblems.push({
            path: "theme",
            scope: "theme",
            severity: "error",
            message: "The variant theme overrides must be a group of palette colours.",
          });
        } else {
          overridesProblems.push(...validateTheme(themePart).problems);
        }
      }
      problems.push(...overridesProblems);
      if (!overridesProblems.some((p) => p.severity === "error")) draftFrameOverrides = raw;
    }
  }

  // `page` (Phase D stepper perf): a 1-based step for the mode:"all" lazy
  // per-page protocol. Type errors → 400; range clamps like visibleIndex.
  let page: number | undefined;
  if (body["page"] !== undefined && body["page"] !== null) {
    const raw = body["page"];
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) {
      fields["page"] = "page must be a positive integer (1-based step)";
    } else if (mode !== "all") {
      fields["page"] = 'page is only valid with mode:"all"';
    } else {
      page = raw;
    }
  }

  const siteIdRaw = body["site_id"];
  if (siteIdRaw !== undefined && siteIdRaw !== null) {
    if (typeof siteIdRaw !== "string" || siteIdRaw.trim() === "") {
      fields["site_id"] = "site_id must be a site id string";
    }
  }

  // R2 §3 ② — `sample_section` (additive, boolean): with NO sections of its
  // own this variant renders the synthetic sample row INSIDE the composed
  // frame (see buildSamplePreviewSection). Ignored when the variant HAS
  // sections — a real section always wins over the sample.
  let sampleSection = false;
  if (body["sample_section"] !== undefined && body["sample_section"] !== null) {
    const raw = body["sample_section"];
    if (typeof raw !== "boolean") {
      fields["sample_section"] = "sample_section must be a boolean";
    } else {
      sampleSection = raw;
    }
  }

  if (Object.keys(fields).length > 0) {
    return c.json({ error: "Validation failed", fields }, 400);
  }
  if (problems.some((p) => p.severity === "error")) {
    return c.json({ error: "Validation failed", problems }, 400);
  }

  // An unsaved frame is drawn as its save would store it: a changed setting replaces its look (frame-handlers.ts PUT), and
  // an unsaved theme keeps the funnel's looks, as the theme save does. Else the older saved look would win on the canvas.
  if (draftFrameConfig || draftTheme !== undefined) {
    const through = draftFrameConfig ? await frameLooksThrough(c, owner.funnel, draftFrameConfig) : undefined;
    const theme = parseJsonColumn(through ?? owner.funnel.theme_json ?? null);
    const looks = isRecord(theme) ? theme["looks"] : undefined;
    if (draftTheme === undefined) { if (through && isRecord(theme)) draftTheme = theme; }
    else {
      if (looks !== undefined && draftTheme?.["looks"] === undefined) draftTheme = { ...draftTheme, looks };
      if (isRecord(theme) && theme.part_looks !== undefined) draftTheme = { ...draftTheme, part_looks: theme.part_looks };
    }
  }

  // R2 P3 BLOCKER FIX (leg 3 of 3): the SAME saved-template row the live serve
  // path resolves (resolver.ts resolveSavedFrameTemplateDefaultsFor), read here
  // through this file's own local loader with the IDENTICAL precedence —
  // variant.frame_template_id ?? funnel.frame_template_id ?? the per-quote
  // default. One row read per composed preview, degrading to null exactly like
  // the live path (deleted/corrupt row, pre-0055 schema). Resolved BEFORE the
  // site_id branch because the picks lookup below needs it too: a saved
  // template's picked link_row must resolve against the preview site's Pages
  // the same way the served page does.
  const previewSavedTemplateDefaults = await loadSavedFrameTemplateDefaults(
    c.env.DB,
    variant.frame_template_id ?? owner.funnel.frame_template_id,
    owner.quote.public_id,
  );

  // site_id (C4): ANY CMS site is legal — branding is read-only site_settings
  // data; previewing under a site's branding needs NO activation and creates
  // none. Unknown site → 404.
  let siteBranding: SiteBranding | null = null;
  // Rework §8.8 (follow-up round): the SAME SITE_SETTINGS_LINK(siteId) helper
  // this file's own activation-preflight "fix_url" already uses (below) — no
  // new URL invented. Only ever set when a real site_id resolved.
  let siteSettingsHref: string | null = null;
  if (typeof siteIdRaw === "string" && siteIdRaw.trim() !== "") {
    const siteId = siteIdRaw.trim();
    const site = await c.env.DB.prepare("SELECT id FROM sites WHERE id = ? LIMIT 1")
      .bind(siteId)
      .first<{ id: string }>();
    if (site === null) return c.json({ error: "Not Found" }, 404);
    // R2 P3 (element J) D2 — this IS the draft-aware preview render, so the
    // picks lookup must see the SAME draft substitution renderComposedVariantPreview
    // applies moments later (draft_frame_config/draft_frame_overrides over
    // the stored columns) — otherwise picking "From Pages" and previewing
    // before Save would resolve against the STALE stored footer instead of
    // what is about to render.
    const previewFrame = resolveEffectiveFrameOnly({
      frame_config_json: draftFrameConfig === undefined ? owner.funnel.frame_config_json : draftFrameConfig === null ? null : JSON.stringify(draftFrameConfig),
      theme_json: draftTheme === undefined ? owner.funnel.theme_json : draftTheme === null ? null : JSON.stringify(draftTheme),
      frame_overrides_json: draftFrameOverrides === undefined ? variant.frame_overrides_json : draftFrameOverrides === null ? null : JSON.stringify(draftFrameOverrides),
      // R2 P3 BLOCKER FIX: without this a template-seeded funnel resolved NO
      // frame here, so footerLegalPagePicks saw nothing and the canvas fell
      // back to the site's own legal_links instead of the template's picks.
      saved_template_defaults: previewSavedTemplateDefaults,
    });
    siteBranding = await resolveSiteBranding(c.env.DB, siteId, footerLegalPagePicks(previewFrame));
    siteSettingsHref = SITE_SETTINGS_LINK(siteId);
  }

  // Ordered sections — §4.3-11 parity fix (conductor addendum round): the
  // quote's shared first page FIRST, then this variant's own pages, EXACTLY
  // the composeResolvedBundle order the live serve path uses (resolver.ts) —
  // preview and serve must stay byte-parity twins. loadSharedPages is fail-
  // safe on a pre-M2 DB (no quote_id column) and returns [] for a legacy quote
  // with no shared page, so this is byte-identical to the prior variant-only
  // read in that case (the SAME loadVariantPages call this handler already
  // made via readVariantSections's underlying table, now read through the
  // canonical page/slot loader instead of the flat admin-only projection).
  let sharedPages: ResolvedFunnelPage[] = [];
  try {
    sharedPages = await loadSharedPages(c.env.DB, owner.quote.id);
  } catch {
    sharedPages = [];
  }
  const variantPages = await loadVariantPages(c.env.DB, variant.id);
  // As resolver.ts for a visitor: a shared question stored again on the version's own first page is there once. Drawn twice, Play's
  // scripts followed the hidden second one, so an answer's message lost its own look.
  const pages = dedupeSharedFirstPage([...sharedPages, ...variantPages], sharedPages.length);
  const storedSections: LeadgenSectionRow[] = sectionsFromPages(pages).map((rs) => rs.section);
  // R2 §3 ② — ONE preview path: an EMPTY funnel composes the SAMPLE section
  // inside the real frame instead of falling back to a second, frameless
  // endpoint. `usingSample` rides the response so the caller can say so.
  const usingSample = sampleSection && storedSections.length === 0;
  const sections: LeadgenSectionRow[] = usingSample
    ? [buildSamplePreviewSection(owner.quote, variant)]
    : storedSections;

  // section_public_id → the visible ordered index (mode:"section").
  let visibleIndex = 0;
  if (body["section_public_id"] !== undefined && body["section_public_id"] !== null) {
    const raw = body["section_public_id"];
    const at = typeof raw === "string" ? sections.findIndex((s) => s.public_id === raw.trim()) : -1;
    if (at === -1) {
      return c.json(
        {
          error: "Validation failed",
          fields: { section_public_id: "section_public_id is not a section of this variant" },
        },
        400,
      );
    }
    visibleIndex = at;
  }

  // v3.1 §10.1/§12 (fix round): resolve the WINNING theme_id (winningThemeId)
  // over the SAME effective theme_json/frame_overrides_json the renderer
  // itself substitutes (draftTheme/draftFrameOverrides win when given,
  // undefined falls back to the stored column, null means "nothing") — one KV
  // read, hoisted here since renderComposedVariantPreview stays synchronous.
  // "quote preview... share[s] identical resolution" with the live path.
  const effectiveThemeJsonForTheme: unknown =
    draftTheme === undefined ? parseJsonColumn(owner.funnel.theme_json ?? null) : draftTheme;
  const effectiveOverridesForTheme: unknown =
    draftFrameOverrides === undefined ? parseJsonColumn(variant.frame_overrides_json ?? null) : draftFrameOverrides;
  const winningId = winningThemeId(effectiveThemeJsonForTheme, effectiveOverridesForTheme);
  // D9/B3: with the funnel's own values beside theme_id on top, as the live page draws it.
  const themeRecord: ThemeRecord | null = withFunnelOwnValues(
    winningId !== null ? await getThemeRecord(c.env.CACHE, winningId) : null, effectiveThemeJsonForTheme);

  // F18: "Preview in a quote" shows the real vehicle list (Year / Model with
  // the sample make). Reads nothing when no Section has a vehicle question.
  const vehicle = await loadVehicleRenderData(
    c.env,
    sections.flatMap((s) => componentsOfContentJson(s.content_json)),
    { sample: true },
  );
  const quoteDyn = await readPreviewQuoteDyn(c.env.DB, { quoteId: owner.quote.id, funnelId: owner.funnel.id, variantId: variant.id }, owner.funnel.theme_json);
  const header = await loadPreviewHeader(c.env.DB, quoteDyn, sections);
  // M02: the composed preview draws the funnel's part looks (in-memory rows only).
  applyQuotePartLooks(sections.map(section => ({ section })), quoteDyn);
  const progressCounter = previewProgressCounter(quoteDyn);
  const preview = withPlainMediaUrls(() => renderComposedVariantPreview({
    quote: owner.quote,
    funnel: owner.funnel,
    variant,
    sections,
    header,
    siteBranding,
    progressCounter,
    quoteDyn,
    vehicle,
    mode,
    visibleIndex,
    draftFrameConfig,
    draftTheme,
    draftFrameOverrides,
    page,
    themeRecord,
    // Round-4 P5b (10B admin leg, conductor-granted): this IS the real admin
    // builder/Templates preview route — the one caller that should show the
    // no-logo hint (see ComposedVariantPreviewInput.adminPreview's comment).
    adminPreview: true,
    asVisitor: typeof body.play_header === "boolean", // only Preview and Play send it
    place: body["play_header"] === true ? "play" : "preview",
    // Rework §8.8 (follow-up round): the previewed site's real Site-settings
    // admin URL, when a site_id was given (null when none was — no fabricated
    // href).
    siteSettingsHref,
    // R2 P3 BLOCKER FIX (leg 3 of 3): same saved template the live serve path
    // composes from — the Templates canvas and /lg now render one truth.
    savedTemplateDefaults: previewSavedTemplateDefaults,
  }));
  // With `mode` set the renderer never yields null (legacy funnels compose
  // through the pinned legacy shell) — this guard is type narrowing only.
  if (preview === null) return c.json({ error: "preview render failed" }, 500);
  const current = sections[visibleIndex], asPage = wantsLookVersion(c); // the Templates tab asks; other callers keep their bytes
  const css = (asPage && preview.fonts || "") + preview.css;
  if (asPage && mode === "section" && preview.html && current && visibleIndex < Math.max(1, sectionsFromPages(pages.slice(0, 1)).length)) {
    // The first screen has no Back (engine.ts setBackVisible), and its row stays only for a progress shown there.
    const flow = (quoteDyn?.quote as { flow?: L12PublicSettings } | undefined)?.flow;
    preview.html = await withPreviewProgress(preview.html.replace(/(<button[^>]* data-lg-back)(?=[ >])/g, "$1 hidden"), {
      db: c.env.DB, cache: c.env.CACHE, body: { match_live: true }, current: current.public_id,
      frame: { quotePublicId: owner.quote.public_id, funnelPublicId: owner.funnel.public_id, variantPublicId: variant.public_id,
        composition: preview.composition ?? null },
      counterNumber: flow?.screens?.find(screen => screen.section === current.public_id)?.counter_number,
    });
  }

  const payload: Record<string, unknown> = {
    preview:
      mode === "all"
        ? page !== undefined
          ? // Phase D lazy leg: ONE composed page + its clamped step echo —
            // the island stepper fetches per step for long funnels.
            {
              css,
              html: preview.html ?? "",
              page: preview.page ?? 1,
              section_count: preview.section_count,
            }
          : { css, pages: preview.pages ?? [], section_count: preview.section_count }
        : { css, html: preview.html ?? "", section_count: preview.section_count },
    config: preview.config,
    ...(body["play_header"] === true && preview.playHeader && { play_header: preview.playHeader }),
  };
  // Play can open an off-board pop-up, even with the frame toggle off.
  // Carry only its paint settings, never the rest of the Flow records.
  if (mode === "frame" && typeof body.play_header === "boolean") {
    projectPagePicks(preview.config.sections, pages);
    const flow = (quoteDyn?.quote as { flow?: L12PublicSettings } | undefined)?.flow;
    const backgrounds = flow?.screens?.flatMap(({ section, background, background_role }) =>
      background === "role" && background_role ? [{ section, background, background_role }] : []);
    if (backgrounds?.length) payload.play_backgrounds = backgrounds;
    const screenCss = body.play_header ? screenBackgroundCss(flow) : "";
    if (screenCss) payload.screen_css = screenCss;
    // Fix round 1 (R-f, §6 rule 4): Play's engine answer is the page's (decideEngine), never its own rule.
    payload.dyn_engine = preview.dynEngine === true;
    if (preview.pageMargin) payload.page_margin = true;
  }
  if (asPage && preview.pageMargin) payload.page_margin = true;
  // R2 §3 ② — honest echo: TRUE only when the composed body carries the
  // synthetic sample row (an empty funnel that opted in), so the canvas can
  // label it without guessing from section_count.
  if (usingSample) payload["sample_section"] = true;
  if (preview.playFrame) payload["play_frame"] = true;
  if (problems.length > 0) payload["problems"] = problems; // §3.6 additive warnings
  return c.json(payload);
}

// ---------------------------------------------------------------------------
// v2.5 03 §3.1 — the frame/theme cache-propagation helper. Saving a funnel's
// frame_config_json/theme_json MUST bump `content_version` on every ACTIVE
// variant of that funnel: the existing shell/config cache keys + ETags already
// carry the content_version axis, so the bump is what makes a frame/theme edit
// reach visitors (NO new cache axis). The Phase-B PUT /funnels/:id/frame|theme
// routes call this after a successful persist. Returns the bumped-row count.
// ---------------------------------------------------------------------------

export async function bumpActiveVariantContentVersions(
  db: D1Database,
  funnelId: number,
  change?: { env: Env; ctx?: ExecutionContext },
): Promise<number> {
  const bumped = await bumpActiveVariantContentVersionsOnly(db, funnelId);
  if (bumped > 0) {
    // Older callers supply just D1. Scope resolution and the pending purge log
    // both use that binding; callers with a request context can purge immediately.
    await leadgenPublicChange(change?.env ?? { DB: db } as Env, change?.ctx, {
      funnelIds: [funnelId], reason: "leadgen.variant.content-version",
    });
  }
  return bumped;
}

function activeVariantVersionBump(db: D1Database, funnelIds: readonly number[], named?: string): D1PreparedStatement {
  return db.prepare(`UPDATE leadgen_funnel_variants SET content_version = content_version + 1
    WHERE status = 'active' AND funnel_id IN (SELECT value FROM json_each(?))${named === undefined ? "" : `
      AND funnel_id IN (SELECT id FROM leadgen_funnels WHERE funnel_name = ?)`}`)
    .bind(JSON.stringify(funnelIds), ...(named === undefined ? [] : [named]));
}

// A theme save bumps all its consumers in one write before merging their tags.
export async function bumpActiveVariantContentVersionsOnly(
  db: D1Database,
  funnelIds: number | readonly number[],
): Promise<number> {
  const ids = typeof funnelIds === "number" ? [funnelIds] : funnelIds;
  const result = await activeVariantVersionBump(db, ids).run();
  return Number(result.meta?.changes ?? 0);
}

// ---------------------------------------------------------------------------
// GET /quotes/:id/structure — the full builder tree (§15.3)
// funnel_id (lgf_) ≠ funnel_variant_id (lgn_) stamped on every node (G4).
// ---------------------------------------------------------------------------

export async function quoteStructureHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);

  // PERFORMANCE (owner-reported ~10 s per funnel-builder action): this endpoint
  // measured 2.4 s of the editor page's 8.5-8.9 s in production, for 18 D1
  // queries and almost no CPU — it awaited each read one at a time, per funnel
  // and then per variant, so the page paid the SUM of every round trip.
  //
  // ROUND 3 — what the first two rounds MISSED. Round 2 turned the per-funnel
  // reads into set reads and moved this endpoint by 25 ms (1,421 -> 1,396 ms
  // server-side, measured on the owner's real quote in production). Fewer
  // QUERIES was never the lever: the owner's quote is 2 funnels / 16 pages, a
  // dataset small enough that execution time is noise. DEPTH is the lever. On
  // the same page load the cheapest single-hop endpoints each cost ~107 ms —
  // that constant is the network round trip to D1 — and this handler was ~14
  // hops deep end to end:
  //     quote -> funnels -> variants -> sections/rules -> pages -> slots
  //           -> candidates -> mapping status -> THEN the whole shared-page
  //           chain (row -> sections -> pages -> slots -> candidates -> status)
  // 14 x ~100 ms is the 1,396 ms that was measured. So this round removes hops
  // instead of queries, in three ways:
  //   1. The shared-page branch needs only the quote — it now runs CONCURRENTLY
  //      with the funnel branch instead of after it (~6 hops off the critical
  //      path).
  //   2. Variants and A/B tests join through leadgen_funnels, so they need only
  //      the quote id and start alongside the funnel list instead of after it.
  //   3. Pages and candidates are batched across every active variant and, since
  //      candidates key off the variant alone, they load in the SAME wave as
  //      pages/sections/rules; slots (which need page ids) and the mapping-status
  //      batch then share the last wave.
  // Result: 4 waves rather than ~14 sequential hops. Every read is the same SQL
  // against the same rows in the same order, so the response is byte-identical —
  // diffed whole-body before/after against the same database.
  //
  // Kicked off FIRST and awaited last: nothing in the funnel tree depends on it.
  const sharedPagePromise = sharedPageJson(c.env.DB, quote);
  const [funnels, variantRows, abTestRows] = await Promise.all([
    readQuoteFunnels(c.env.DB, quote.id),
    readQuoteFunnelVariants(c.env.DB, quote.id),
    readQuoteFunnelAbTests(c.env.DB, quote.id),
  ]);
  const variantsByFunnel = new Map<number, LeadgenFunnelVariantRow[]>();
  for (const v of variantRows) {
    const list = variantsByFunnel.get(v.funnel_id) ?? [];
    list.push(v);
    variantsByFunnel.set(v.funnel_id, list);
  }
  const abTestsByFunnel = new Map<number, LeadgenFunnelAbTestRow[]>();
  for (const ab of abTestRows) {
    const list = abTestsByFunnel.get(ab.funnel_id) ?? [];
    list.push(ab);
    abTestsByFunnel.set(ab.funnel_id, list);
  }
  // P3b (§8.2 board): the funnel column renders the ACTIVE variant's PAGES as
  // section-chip cards. With no running test a funnel has exactly one active
  // variant (M1 replacement semantics); the deterministic primary is the
  // variant_label-ASC head of the active set — the SAME pick
  // readActiveFunnelVariants made, now taken from the rows already in hand.
  const primaryActiveByFunnel = new Map<number, LeadgenFunnelVariantRow | null>();
  for (const funnel of funnels) {
    const variants = variantsByFunnel.get(funnel.id) ?? [];
    primaryActiveByFunnel.set(funnel.id, variants.filter((v) => v.status === "active")[0] ?? variants[0] ?? null);
  }
  const boardVariantIds = funnels
    .map((f) => primaryActiveByFunnel.get(f.id)?.id)
    .filter((id): id is number => typeof id === "number");

  // WAVE 2 — every per-variant read of the whole quote in ONE wave: sections and
  // rules for every variant, plus the board variants' page rows and slot
  // candidates. Candidates key off the variant alone, so unlike the per-variant
  // loader they do not wait behind pages.
  const [sectionsByVariant, rulesByVariant, pageRowsByVariant, candidatesByVariant] = await Promise.all([
    Promise.all(variantRows.map((v) => readVariantSections(c.env.DB, v.id))).then(
      (lists) => new Map(variantRows.map((v, i) => [v.id, lists[i] ?? []])),
    ),
    Promise.all(variantRows.map((v) => readVariantRules(c.env.DB, v.id))).then(
      (lists) => new Map(variantRows.map((v, i) => [v.id, lists[i] ?? []])),
    ),
    loadRealPageRowsBatched(c.env.DB, boardVariantIds),
    loadRealCandidateRowsBatched(c.env.DB, boardVariantIds),
  ]);

  // A board variant with no real page rows predates the page model and resolves
  // through the legacy synthetic wrap in loadVariantPages.
  // Production data has real pages; this stays empty there.
  const legacyVariantIds = boardVariantIds.filter((id) => (pageRowsByVariant.get(id) ?? []).length === 0);

  const boardPageIds: number[] = [];
  for (const id of boardVariantIds) for (const page of pageRowsByVariant.get(id) ?? []) boardPageIds.push(page.id);
  // The mapping-status batch keyed off the COMPOSED pages before, which meant
  // waiting for slots. Candidate rows carry their section id directly, so the
  // ids are known a wave earlier. A candidate whose slot row is gone would add
  // an id the composed walk never had — a wider map, never a different value,
  // because attachMappingStatusToPages only ever looks up ids it finds in the
  // tree it is walking.
  const candidateSectionIds: number[] = [];
  for (const id of boardVariantIds) {
    for (const list of (candidatesByVariant.get(id) ?? new Map()).values()) {
      for (const cand of list) candidateSectionIds.push(cand.section.id);
    }
  }

  // WAVE 3 — slots (the only read that needed page ids), the mapping-status
  // batch, the legacy stragglers, and the shared-page branch that has been
  // running alongside this whole time.
  const [slotsByPage, statusMap, legacyPageLists, sharedPage] = await Promise.all([
    loadRealSlotRows(c.env.DB, boardPageIds),
    sectionMappingStatusMap(c.env.DB, candidateSectionIds),
    Promise.all(legacyVariantIds.map((id) => loadVariantPages(c.env.DB, id))),
    sharedPagePromise,
  ]);

  const pagesByVariant = new Map<number, ResolvedFunnelPage[]>();
  legacyVariantIds.forEach((id, i) => pagesByVariant.set(id, legacyPageLists[i] ?? []));
  for (const id of boardVariantIds) {
    if (pagesByVariant.has(id)) continue;
    pagesByVariant.set(id, composeVariantPages(pageRowsByVariant.get(id) ?? [], slotsByPage, candidatesByVariant.get(id) ?? new Map()));
  }

  // ?all_pages=1 (the delete question of a funnel): the pages of every version, by name, and the screens on them.
  const everyPage = new Map<number, Array<{ name: string | null; screens: string[] }>>();
  if (c.req.query("all_pages") === "1") {
    await Promise.all(funnels.map(async funnel => {
      const lists = await Promise.all((variantsByFunnel.get(funnel.id) ?? []).map(variant => loadVariantPages(c.env.DB, variant.id)));
      everyPage.set(funnel.id, lists.flat().map(page => ({
        name: page.name?.trim() || null,
        screens: page.slots.flatMap(slot => slot.candidates.map(candidate => candidate.section.public_id)),
      })));
    }));
  }
  // Every read is done; the tree assembles synchronously in the funnels' order.
  const nameTags = await Promise.all(funnels.map(funnel => recordTag(funnel.funnel_name)));
  const sharesTags = await Promise.all(funnels.map(funnel => recordTag(storedShares(variantsByFunnel.get(funnel.id) ?? [],
    (abTestsByFunnel.get(funnel.id) ?? []).find(test => test.status === "running")))));
  const funnelTree: Record<string, unknown>[] = funnels.map((funnel, index) => {
    const variants = variantsByFunnel.get(funnel.id) ?? [];
    const abTests = abTestsByFunnel.get(funnel.id) ?? [];
    const variantTree: Record<string, unknown>[] = variants.map((variant) => {
      const sections = sectionsByVariant.get(variant.id) ?? [];
      const rules = rulesByVariant.get(variant.id) ?? [];
      // G4 identity proof: assemble a proven-distinct triple through the
      // Stage-A branded constructors (funnel_id ≠ funnel_variant_id, never
      // aliased). Throws only if the two ever collide — they cannot.
      const identity = resolveFunnelIdentity(quote.public_id, funnel.public_id, variant.public_id);
      return {
        ...variantRowToApi(variant),
        funnel_id: identity.funnel_id as string,
        funnel_variant_id: identity.funnel_variant_id as string,
        sections,
        rules: rules.map(ruleRowToApi),
        auction_entry_position: auctionEntryPosition(sections),
      };
    });
    // `active_variant_pages` is ADDITIVE — the flat per-variant `sections`
    // projection above is untouched, so every pre-P3b consumer reads exactly
    // what it always did.
    const primaryActive = primaryActiveByFunnel.get(funnel.id) ?? null;
    const pages = primaryActive === null ? [] : (pagesByVariant.get(primaryActive.id) ?? []);
    return {
      ...funnelRowToApi(funnel),
      name_tag: nameTags[index],
      shares_tag: sharesTags[index],
      funnel_id: toFunnelId(funnel.public_id) as string,
      variants: variantTree,
      // §16 A/B tests for this funnel (newest first); the running one (0..1)
      // drives the A/B tab's start/stop + the §16.2 assignment preview.
      ab_tests: abTests.map(abTestRowToApi),
      active_variant_public_id: primaryActive?.public_id ?? null,
      active_variant_pages: pages.map(pageToApi),
      ...(everyPage.has(funnel.id) && { all_pages: everyPage.get(funnel.id) }),
      ...(c.req.query("placement") === "1" && primaryActive?.status === "active" && {
        pages_tag: resolvedPagesTag(pages, primaryActive.public_id),
      }),
    };
  });

  // P3b follow-up (§8.2 board, DEV-59 parity): attach each page-slot candidate's
  // mapping_status from the batch above, then strip the internal section_num_id
  // carrier pageToApi added. In memory — the query already happened in wave 3.
  const allPages: Record<string, unknown>[] = [];
  for (const f of funnelTree) {
    const pages = (f as { active_variant_pages?: unknown }).active_variant_pages;
    if (Array.isArray(pages)) allPages.push(...(pages as Record<string, unknown>[]));
  }
  attachMappingStatusToPages(allPages, statusMap);

  return c.json({
    // quote-status-labels: the editor's header badge reads THIS status, so it
    // carries the worked-out one (active / draft / archived), like the list.
    quote: {
      ...quoteRowToApi(quote),
      status: await effectiveQuoteStatus(c.env.DB, quote),
      quote_id: toQuoteId(quote.public_id) as string,
      default_tag: await recordTag(storedDefault(quote.default_funnel_id)),
      order_tag: await recordTag(storedOrder(funnels)),
    },
    funnels: funnelTree,
    // P3b (§4.3-1 / §8.2 board): the quote-owned shared first page (or null) —
    // ADDITIVE top-level key the pinned "Shared first page" column renders.
    // Resolved in wave 3; it loaded alongside the funnel tree, not after it.
    shared_page: sharedPage,
  });
}

// ---------------------------------------------------------------------------
// GET /quotes/:id/analytics — §15.6 per-funnel metrics (NULLIF ratios at read)
// ---------------------------------------------------------------------------

interface QuoteFunnelMetricRow {
  funnel_id: string;
  funnel_name: string | null;
  visits: number | null;
  unique_visits: number | null;
  bounces: number | null;
  completions: number | null;
  clicks: number | null;
  conversions: number | null;
  unfilled: number | null;
  revenue: number | null;
  bounce_rate: number | null;
  completion_rate: number | null;
  cvr_clicks: number | null;
  cvr_completed: number | null;
  unfilled_rate: number | null;
  avg_rpc: number | null;
  avg_rps: number | null;
}

export async function quoteAnalyticsHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const range = parseDateRange(c);
  if ("error" in range) return c.json({ error: "Validation failed", fields: { range: range.error } }, 400);

  // §15.6 per-funnel roll-up keyed by funnel_id + funnel_name; every ratio
  // NULLIF-guarded (a zero denominator → NULL → the UI renders "—", never a
  // fake 0). Both cvr surfaces per §15.6 (conversions/clicks + conversions/
  // completed).
  const perFunnel = await c.env.DB.prepare(
    `SELECT funnel_id, funnel_name,
       SUM(visits) AS visits, SUM(unique_visits) AS unique_visits, SUM(bounces) AS bounces,
       SUM(completions) AS completions, SUM(clicks) AS clicks, SUM(conversions) AS conversions,
       SUM(unfilled) AS unfilled, SUM(revenue) AS revenue,
       CAST(SUM(bounces) AS REAL) / NULLIF(SUM(visits), 0) AS bounce_rate,
       CAST(SUM(completions) AS REAL) / NULLIF(SUM(visits), 0) AS completion_rate,
       CAST(SUM(conversions) AS REAL) / NULLIF(SUM(clicks), 0) AS cvr_clicks,
       CAST(SUM(conversions) AS REAL) / NULLIF(SUM(completions), 0) AS cvr_completed,
       CAST(SUM(unfilled) AS REAL) / NULLIF(SUM(visits), 0) AS unfilled_rate,
       SUM(revenue) / NULLIF(SUM(clicks), 0) AS avg_rpc,
       SUM(revenue) / NULLIF(SUM(visits), 0) AS avg_rps
     FROM leadgen_analytics_quote
     WHERE quote_public_id = ? AND date BETWEEN ? AND ?
     GROUP BY funnel_id, funnel_name
     ORDER BY funnel_id ASC`,
  )
    .bind(quote.public_id, range.from, range.to)
    .all<QuoteFunnelMetricRow>();

  // §15.6 breakdowns from _quote_drilldown (issue 30) — a couple of GROUP BY
  // dimensions (site + traffic_source), same NULLIF-at-read discipline.
  const bySite = await c.env.DB.prepare(
    `SELECT site_id, SUM(views) AS views, SUM(clicks) AS clicks, SUM(conversions) AS conversions, SUM(revenue) AS revenue
     FROM leadgen_analytics_quote_drilldown
     WHERE quote_public_id = ? AND date BETWEEN ? AND ?
     GROUP BY site_id ORDER BY site_id ASC`,
  )
    .bind(quote.public_id, range.from, range.to)
    .all<{ site_id: string | null; views: number | null; clicks: number | null; conversions: number | null; revenue: number | null }>();

  const bySource = await c.env.DB.prepare(
    `SELECT traffic_source, SUM(views) AS views, SUM(clicks) AS clicks, SUM(conversions) AS conversions, SUM(revenue) AS revenue
     FROM leadgen_analytics_quote_drilldown
     WHERE quote_public_id = ? AND date BETWEEN ? AND ?
     GROUP BY traffic_source ORDER BY traffic_source ASC`,
  )
    .bind(quote.public_id, range.from, range.to)
    .all<{ traffic_source: string | null; views: number | null; clicks: number | null; conversions: number | null; revenue: number | null }>();

  // §8.7 ("routed_to_funnel and feed_name join the drilldown dimensions") —
  // the SAME breakdown shape as by_site/by_traffic_source, just above, over
  // the migration-0054 columns. routed_to_funnel/feed_name read "" (never
  // fabricated) until mirror-sync.ts's CH-side column mapping + the
  // ops-owned ClickHouse DDL land (see 0054's own note) — an honest "no
  // routing rule matched yet" state, not a broken one.
  const byRoutedFunnel = await c.env.DB.prepare(
    `SELECT routed_to_funnel, SUM(views) AS views, SUM(clicks) AS clicks, SUM(conversions) AS conversions, SUM(revenue) AS revenue
     FROM leadgen_analytics_quote_drilldown
     WHERE quote_public_id = ? AND date BETWEEN ? AND ?
     GROUP BY routed_to_funnel ORDER BY routed_to_funnel ASC`,
  )
    .bind(quote.public_id, range.from, range.to)
    .all<{ routed_to_funnel: string | null; views: number | null; clicks: number | null; conversions: number | null; revenue: number | null }>();

  const byFeedName = await c.env.DB.prepare(
    `SELECT feed_name, SUM(views) AS views, SUM(clicks) AS clicks, SUM(conversions) AS conversions, SUM(revenue) AS revenue
     FROM leadgen_analytics_quote_drilldown
     WHERE quote_public_id = ? AND date BETWEEN ? AND ?
     GROUP BY feed_name ORDER BY feed_name ASC`,
  )
    .bind(quote.public_id, range.from, range.to)
    .all<{ feed_name: string | null; views: number | null; clicks: number | null; conversions: number | null; revenue: number | null }>();

  return c.json({
    analytics: {
      from: range.from,
      to: range.to,
      funnels: (perFunnel.results ?? []).map((r) => ({
        funnel_id: r.funnel_id,
        funnel_name: r.funnel_name,
        visits: r.visits ?? 0,
        unique_visits: r.unique_visits ?? 0,
        bounces: r.bounces ?? 0,
        completions: r.completions ?? 0,
        clicks: r.clicks ?? 0,
        conversions: r.conversions ?? 0,
        unfilled: r.unfilled ?? 0,
        revenue: r.revenue ?? 0,
        bounce_rate: r.bounce_rate ?? null,
        completion_rate: r.completion_rate ?? null,
        cvr_clicks: r.cvr_clicks ?? null,
        cvr_completed: r.cvr_completed ?? null,
        unfilled_rate: r.unfilled_rate ?? null,
        avg_rpc: r.avg_rpc ?? null,
        avg_rps: r.avg_rps ?? null,
      })),
      breakdowns: {
        by_site: bySite.results ?? [],
        by_traffic_source: bySource.results ?? [],
        by_routed_funnel: byRoutedFunnel.results ?? [],
        by_feed_name: byFeedName.results ?? [],
      },
    },
  });
}

// ---------------------------------------------------------------------------
// Activation (§17) — GET /quotes/:id/activation; PUT/DELETE .../:site_id
// ---------------------------------------------------------------------------

async function readSiteQuotesForQuote(db: D1Database, quoteId: number): Promise<LeadgenSiteQuoteRow[]> {
  const result = await db
    .prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id = ? ORDER BY site_id ASC")
    .bind(quoteId)
    .all<LeadgenSiteQuoteRow>();
  return result.results ?? [];
}

async function readSiteQuotesForSite(db: D1Database, siteId: string): Promise<LeadgenSiteQuoteRow[]> {
  const result = await db
    .prepare("SELECT * FROM leadgen_site_quotes WHERE site_id = ? ORDER BY id ASC")
    .bind(siteId)
    .all<LeadgenSiteQuoteRow>();
  return result.results ?? [];
}

// One site's switch, address and raw overrides: what a Save replaces together. A site without a row is null.
// A tag never comes back, also when the same address or switch does: every stored change moves both dates.
// Off, updated_at counts. On, created_at does: a new logo moves updated_at alone, and refuses no Save.
function activationRecord(row: Pick<LeadgenSiteQuoteRow, "enabled" | "slug" | "settings_overrides_json" | "created_at" | "updated_at"> | null): string | null {
  return row && JSON.stringify([row.enabled, row.slug, row.settings_overrides_json, row.enabled ? row.created_at : row.updated_at]);
}

function previewUrl(domain: string | null, slug: string | null): string {
  const path = slug === null || slug === "" ? "/lg" : `/lg/${slug}`;
  return domain !== null && domain !== "" ? `https://${domain}${path}` : path;
}

export async function quoteActivationHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);

  // All sites LEFT JOIN this quote's activation rows (§17.3 "see all Quotes;
  // view active sites; preview URL per site"). sites.domain drives the §17.2
  // tenant-host preview URL.
  const result = await c.env.DB.prepare(
    `SELECT s.id AS site_id, s.name AS site_name, s.domain AS domain,
            sq.id AS sq_id, sq.enabled AS enabled, sq.slug AS slug, sq.settings_overrides_json AS settings_overrides_json, sq.created_at AS created_at, sq.updated_at AS updated_at,
            ${SITE_LINK_IS_HISTORY} AS activated
     FROM sites s
     LEFT JOIN leadgen_site_quotes sq ON sq.site_id = s.id AND sq.quote_id = ?
     ORDER BY s.id ASC`,
  )
    .bind(quote.id)
    .all<{
      site_id: string; site_name: string; domain: string | null;
      sq_id: number | null; enabled: number | null; slug: string | null; settings_overrides_json: string | null; created_at: number | null; updated_at: number | null;
      activated: number | null;
    }>();

  const sites = await Promise.all((result.results ?? []).map(async (r) => ({
    site_id: r.site_id,
    site_name: r.site_name,
    domain: r.domain,
    activated: r.activated === 1,
    stored: r.sq_id !== null,
    enabled: r.enabled === 1,
    slug: r.slug,
    settings_overrides_json: parseJsonColumn(r.settings_overrides_json),
    preview_url: previewUrl(r.domain, r.slug),
    etag: await recordTag(activationRecord(r.sq_id === null ? null
      : { enabled: r.enabled ?? 0, slug: r.slug, settings_overrides_json: r.settings_overrides_json, created_at: r.created_at ?? 0, updated_at: r.updated_at ?? 0 })),
  })));

  // R5 (05 §5.2 — additive): the quote-level activation preflight verdict the
  // Phase-2 Activation-tab panel renders (PASS state = ok:true, blocks:[]).
  //
  // PERFORMANCE (owner-reported ~10 s per funnel-builder action): recomputing
  // this verdict costs 23 D1 round trips - measured, the single most expensive
  // thing the quote editor renders, and the board reloads the whole page after
  // every add-section / add-page. Every variant save already RECOMPUTES and
  // STORES the verdict in KV (storeVariantPreflight), and the board repaints the
  // banner from that save's response, so the stored copy is current for every
  // action the operator takes on this page.
  // `?preflight=stored` therefore serves the stored verdict (one KV read) and
  // falls back to a full compute when nothing is stored yet. It is ADVISORY
  // only: PUT /quotes/:id/activation/:site_id recomputes from scratch, so a
  // stale banner can never let a broken quote publish.
  const wantStored = (c.req.query("preflight") ?? "") === "stored";
  const variantHint = (c.req.query("variant") ?? "").trim();
  if (wantStored && variantHint !== "") {
    // Anything that is not a usable stored verdict falls through to the real
    // computation: no KV binding at all (the unit harness has none - this threw
    // "c.env.CACHE.get is not a function" and took five Activation-panel tests
    // with it), a miss, or an unparseable value. The fast path is an
    // optimisation, never a behaviour change.
    try {
      // T11: the quote-level checks (default funnel, shared first page,
      // per-funnel sections, rule targets — every `activation.*` row) are
      // recomputed on EVERY read, in parallel with the KV read. Only a variant
      // save stores this verdict, so the stored copy missed every quote-level
      // change made elsewhere — the board's shared-slot save above all: a
      // section placed on the Shared first page still read "The shared first
      // page needs at least one section." while the real gate said nothing.
      // Cheap (two read waves, never throws: a check that couldn't run is a row of its own).
      const freshQuoteChecks = computeReworkActivationProblems(c.env.DB, quote, c.env.CACHE);
      const kv = (c.env as { CACHE?: { get?: (k: string) => Promise<string | null> } }).CACHE;
      const raw = typeof kv?.get === "function" ? await kv.get(preflightKvKey(variantHint)) : null;
      if (raw !== null && raw !== undefined) {
        const stored = JSON.parse(raw) as QuoteActivationPreflight;
        return c.json({ quote_id: quote.public_id, sites, activation_preflight: withFreshQuoteChecks(stored, await freshQuoteChecks) });
      }
    } catch {
      // fall through to the real computation
    }
  }
  const activation_preflight = await computeQuoteActivationPreflight(c.env.DB, quote, Date.now(), { cache: c.env.CACHE });
  return c.json({ quote_id: quote.public_id, sites, activation_preflight });
}

// ---------------------------------------------------------------------------
// R5 — Quote publish/activation preflight (fix-contract v2.4 05 §5.2).
//
// New CALLERS over the EXISTING §12.11 machinery (rebuildDerivedIndexes +
// sectionValidationStatus + the §5.1 eligibility loader) — no new validation
// logic. Computed at (a) variant save (stored verdict, advisory) and (b)
// activation PUT (authoritative recompute → HARD 409 on any block).
// ---------------------------------------------------------------------------

export interface QuoteActivationBlock {
  section_id: string;
  section_name: string;
  offer_id: string;
  offer_name: string;
  code: string;
  fields: string[];
  fix_links: { section_mapping?: string; offer_schema?: string };
  // The version whose auction is gone. A finding stored earlier has neither.
  variant_id?: string;
  variant_name?: string;
}

export interface QuoteActivationPreflight {
  ok: boolean;
  quote_id: string;
  funnel_id: string;
  funnel_variant_id: string;
  blocks: QuoteActivationBlock[];
  computed_at: number;
  // v2.5 14 §14.1 (C2 LIVE since Phase D): the ADDITIVE 03 §3.6 problems
  // projection — every new frame/theme/branding/chrome check row rides here
  // with its contract severity. `ok` stays keyed to `blocks` ONLY (the
  // historical report input, byte-shape pinned); the activation PUT's 409
  // gate fires on (blocks) OR (any error-severity problem) — see
  // putActivationHandler. Warnings never block. A legacy Quote (NULL
  // frame/theme/overrides) yields [] (14 §14.4).
  problems: Problem[];
}

// T11: swap a stored verdict's quote-level rows for freshly computed ones.
// computeReworkActivationProblems is the ONLY producer of `activation.*` paths
// and both verdict builders append its rows LAST (storeVariantPreflight and
// computeQuoteActivationPreflight), so dropping the stored ones and appending
// the fresh ones reproduces a fresh build's order exactly; a quote with no
// quote-level change comes back byte-identical (same rows, same keys, same order).
function withFreshQuoteChecks(stored: QuoteActivationPreflight, fresh: Problem[]): QuoteActivationPreflight {
  const kept = (Array.isArray(stored.problems) ? stored.problems : []).filter(
    (p) => !(p !== null && typeof p === "object" && typeof p.path === "string" && p.path.startsWith("activation.")),
  );
  return { ...stored, problems: [...kept, ...fresh] };
}

// KV key for the stored (advisory) per-variant verdict — the activation gate
// always RECOMPUTES; the stored copy feeds the Phase-2 preflight panel.
export function preflightKvKey(variantPublicId: string): string {
  return `lg-preflight:v2:${variantPublicId}`;
}

interface PreflightOfferRef {
  id: number;
  public_id: string;
  offer_name: string;
  calls_provider_api: number;
  active_payload_schema_id: number | null;
}

const SECTION_MAPPING_LINK = (sectionPublicId: string): string =>
  `/admin/leadgen/sections/${sectionPublicId}/edit#mapping`;
const OFFER_SCHEMA_LINK = (offerPublicId: string): string =>
  `/admin/leadgen/offers/${offerPublicId}/edit#payload`;

// Flat schema field info from a schema_json blob (path → type + required
// paths) — the same projection the §12.11 rebuild consumes.
function schemaInfoFromJson(schemaJson: string | null): {
  fieldTypes: Map<string, LeadgenPayloadNodeType>;
  requiredFieldPaths: string[];
} {
  const fieldTypes = new Map<string, LeadgenPayloadNodeType>();
  const requiredFieldPaths: string[] = [];
  const parsed = parseJsonColumn(schemaJson);
  if (isRecord(parsed) && isRecord(parsed["root"]) && Array.isArray((parsed["root"] as Record<string, unknown>)["children"])) {
    for (const node of (parsed["root"] as { children: unknown[] }).children) {
      if (!isRecord(node)) continue;
      const path = typeof node["path"] === "string" ? node["path"] : "";
      const type = typeof node["type"] === "string" ? node["type"] : "";
      if (path === "" || type === "") continue;
      fieldTypes.set(path, type as LeadgenPayloadNodeType);
      // Same rule as sections-handlers schemaFieldInfo (owner defect
      // 2026-08-12): only an ANSWER-sourced required field is a required
      // MAPPING. A required static/macro/token field is the payload's own
      // business and must never block a Quote from publishing.
      if (node["required"] === true && node["source"] === "answer") requiredFieldPaths.push(path);
    }
  }
  return { fieldTypes, requiredFieldPaths };
}

// Compute the §5.2 preflight for ONE variant. Every check calls the existing
// machinery; blocks carry per-section/per-offer identity + typed code +
// fields[] + fix links (the normative report shape).
interface SectionContentRow {
  id: number;
  public_id: string;
  section_name: string;
  content_json: string;
  design_overrides_json: string | null;
}

// Section content rows for MANY sections in ONE round trip.
//
// SAVE LATENCY (owner-reported "adding a page takes 5-10 seconds"): the save
// path was traced with a fixed cost charged per D1 round trip, on a variant the
// size of the owner's real one (16 pages). It made 102 queries in 95 SEQUENTIAL
// waves, and 78 of those waves were four separate per-section loops that each
// awaited one section at a time. In production every hop is a network round
// trip (~100 ms measured), and the loops scale with the page count — which is
// exactly why a big quote felt so much worse than a small one. Batched by id
// (chunked <= 80 per statement, d1-database-safety's 100-binding ceiling), each
// loop becomes one wave instead of N.
async function readSectionContentRows(
  db: D1Database,
  sectionIds: readonly number[],
): Promise<Map<number, SectionContentRow>> {
  const out = new Map<number, SectionContentRow>();
  const unique = [...new Set(sectionIds)];
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    if (chunk.length === 0) continue;
    const rows = await db
      .prepare(
        `SELECT id, public_id, section_name, content_json, design_overrides_json FROM leadgen_sections WHERE id IN (${chunk.map(() => "?").join(",")})`,
      )
      .bind(...chunk)
      .all<SectionContentRow>();
    for (const r of rows.results ?? []) out.set(r.id, r);
  }
  return out;
}

interface SectionAnswerMapRow {
  question_id: string;
  question_key: string;
  internal_field: string;
  answer_type: string;
  offer_id: number;
  offer_payload_field_path: string;
  provider_expected_type: string;
  output_value_map_json: string | null;
  transform_json: string | null;
  required_for_offer: number;
  default_value: string | null;
  fallback_value: string | null;
  // F18 (0069): "Send as" — absent on a database without 0069 (read via `*`).
  send_as?: string | null;
}

// Stored answer-map rows for MANY sections, grouped by section. `section_id` is
// selected only as the grouping key — the row objects handed to callers carry
// exactly the columns the per-section `SELECT *` returned.
async function readAnswerMapRowsBySection(
  db: D1Database,
  sectionIds: readonly number[],
): Promise<Map<number, SectionAnswerMapRow[]>> {
  const out = new Map<number, SectionAnswerMapRow[]>();
  const unique = [...new Set(sectionIds)];
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    if (chunk.length === 0) continue;
    const rows = await db
      .prepare(
        `SELECT * FROM leadgen_section_answer_maps WHERE section_id IN (${chunk.map(() => "?").join(",")})`,
      )
      .bind(...chunk)
      .all<SectionAnswerMapRow & { section_id: number }>();
    for (const r of rows.results ?? []) {
      const list = out.get(r.section_id);
      if (list === undefined) out.set(r.section_id, [r]);
      else list.push(r);
    }
  }
  return out;
}

// Selected offer ids for MANY sections, grouped by section.
async function readSelectedOfferIdsBySection(
  db: D1Database,
  sectionIds: readonly number[],
): Promise<Map<number, Set<number>>> {
  const out = new Map<number, Set<number>>();
  const unique = [...new Set(sectionIds)];
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    if (chunk.length === 0) continue;
    const rows = await db
      .prepare(
        `SELECT section_id, offer_id FROM leadgen_section_available_offers WHERE section_id IN (${chunk.map(() => "?").join(",")}) AND selected = 1`,
      )
      .bind(...chunk)
      .all<{ section_id: number; offer_id: number }>();
    for (const r of rows.results ?? []) {
      const set = out.get(r.section_id);
      if (set === undefined) out.set(r.section_id, new Set([r.offer_id]));
      else set.add(r.offer_id);
    }
  }
  return out;
}

/** The rows `select` finds for these ids, by id: one read however many there are (one JSON value, not one bound value per id). */
async function readRowsById<T extends { id: number }>(db: D1Database, select: string, ids: Iterable<number>): Promise<Map<number, T>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Map();
  const { results } = await db.prepare(`${select} WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(wanted)).all<T>();
  return new Map((results ?? []).map((row) => [row.id, row]));
}

function createDynamicFieldLookup(db: D1Database, quoteId: number) {
  // All variants in this preflight share the quote's provider fields. Load them
  // only if a condition needs a field outside the registered evaluator prefixes.
  let providerFieldIds: Promise<Set<string>> | undefined;
  return async (field: string): Promise<boolean> => {
    ensureDynamicRegistered();
    if (dynServerRuleEvaluators().some(({ prefix }) => field.startsWith(prefix))) return true;

    providerFieldIds ??= Promise.all(dynRuleFieldProviders().map(provider => provider.fields({ db, quoteId })))
      .then(lists => new Set(lists.flat().map(entry => entry.internal_field)));
    return (await providerFieldIds).has(field);
  };
}

// The per-card checks (dependencies + each selected offer's own mapping rows),
// shared by a funnel variant's cards and the quote's shared first page (#27).
async function sectionPreflightBlocks(
  db: D1Database,
  activeSections: Array<{ section_id: number }>,
  hasDynamicField: (field: string) => Promise<boolean>,
): Promise<QuoteActivationBlock[]> {
  const blocks: QuoteActivationBlock[] = [];

  // The variant-wide internal-field set (dependency targets must exist).
  // Same rows as the per-section reads this replaces (a missing section is
  // simply absent from the map, exactly as `row === null` skipped it before);
  // only Sets and id-keyed Maps are built from it, so result order is not
  // observable.
  const contentRows = await readSectionContentRows(db, activeSections.map((s) => s.section_id));
  const knownFields = new Set<string>();
  const componentsBySection = new Map<number, Record<string, unknown>[]>();
  for (const [sectionId, row] of contentRows) {
    const parsed = parseJsonColumn(row.content_json);
    const topLevel =
      isRecord(parsed) && Array.isArray(parsed["components"]) ? (parsed["components"] as unknown[]) : [];
    // §8.5: the dependency universe is the canonical FLATTENED projection.
    // An internal_field declared on a question NESTED inside a layout
    // container (Stack/CardPanel/…), and a `conditional` on a nested node, are
    // BOTH reached — flattenComponents is THE shared consumer path
    // (content-schema.ts §8.5). Flat legacy content flattens to itself, so
    // knownFields + the per-node conditional walk below are byte-unchanged for
    // container-free Sections; the stored per-section list stays the same
    // Record<string, unknown>[] shape (now the flattened leaves).
    const components = (
      flattenComponents(topLevel as unknown as LeadgenComponentNode[]) as unknown[]
    ).filter(isRecord);
    componentsBySection.set(sectionId, components);
    // Round-4 P7: the dependency universe is the SHARED expanded answer-field
    // set (content-schema.ts collectKnownAnswerFields) — the SAME enumerator
    // save-time validateSectionContent uses. It walks the raw tree itself and
    // expands MQG rows (props.rows[].internal_field), Address role sub-fields,
    // and NameFieldsGroup fields — none of which carry a top-level
    // internal_field, so the prior "collect each flattened node's OWN
    // internal_field" loop never saw them and wrongly flagged a rule referencing
    // one as a missing dependency at activation. Accumulated across ALL active
    // sections (the variant-wide field space).
    for (const f of collectKnownAnswerFields(topLevel)) knownFields.add(f);
  }

  // The same two reads the per-section loop below used to issue one section at
  // a time (2 x N sequential round trips — 32 of the save's 95 waves on a
  // 16-page variant). Fetched for every active section in one wave each and
  // grouped by section_id; the loop's own logic is unchanged, it just reads
  // from these maps. Same rows, same ORDER BY-free semantics (both were
  // unordered .all() reads feeding Sets).
  const activeSectionIds = activeSections.map((s) => s.section_id);
  const [mapRowsBySection, selectedOffersBySection] = await Promise.all([
    readAnswerMapRowsBySection(db, activeSectionIds),
    readSelectedOfferIdsBySection(db, activeSectionIds),
  ]);
  // Every section's offers in one read, then their active schemas in one.
  const offerRows = await readRowsById<PreflightOfferRef>(
    db, "SELECT id, public_id, offer_name, calls_provider_api, active_payload_schema_id FROM leadgen_offers",
    activeSectionIds.flatMap((id) => [...(selectedOffersBySection.get(id) ?? []), ...(mapRowsBySection.get(id) ?? []).map((r) => r.offer_id)]),
  );
  const schemaRows = await readRowsById<{ id: number; public_id: string; schema_json: string | null }>(
    db, "SELECT id, public_id, schema_json FROM leadgen_offer_payload_schemas",
    [...offerRows.values()].flatMap((offer) => offer.active_payload_schema_id ?? []),
  );

  for (const s of activeSections) {
    const content = contentRows.get(s.section_id);
    if (content === undefined) continue;

    // §5.2 "a dependency references a missing field" — the shared conditional
    // shape {when, op, …} over the VARIANT's internal-field space.
    for (const node of componentsBySection.get(s.section_id) ?? []) {
      // Round-4 P7: a `conditional` may be a BARE {when,op,…} OR a composed
      // {match,conditions:[…]} group (A-4 / P2). conditionalFieldRefs
      // (content-schema.ts) yields EVERY `when` reference across both shapes
      // (recursively, nested groups included) — the SAME structural discriminator
      // the runtime evaluator (dependencies.ts isConditionGroup) and the save-time
      // validateConditional use. The prior guard tested only a top-level string
      // `when`, so a composed rule skipped this dependency check ENTIRELY (a
      // second, opposite-direction hole: a group naming a truly-missing field
      // sailed through unblocked). One block per missing reference — byte-identical
      // shape for the bare single-field case.
      for (const when of conditionalFieldRefs(node["conditional"])) {
        const present = knownFields.has(when) || (when.startsWith("dyn:") && await hasDynamicField(when));
        if (!present) {
          blocks.push({
            section_id: content.public_id,
            section_name: content.section_name,
            offer_id: "",
            offer_name: "",
            code: "dependency_missing_field",
            fields: [when],
            fix_links: { section_mapping: SECTION_MAPPING_LINK(content.public_id) },
          });
        }
      }
    }

    // Stored mapping rows + selected offers for THIS section (from the two
    // batched reads above — same rows the per-section queries returned).
    const mapRowsResults = mapRowsBySection.get(s.section_id) ?? [];
    const mapRows = { results: mapRowsResults };
    const selectedOfferIds = selectedOffersBySection.get(s.section_id) ?? new Set<number>();
    const mappedOfferIds = new Set(mapRowsResults.map((r) => r.offer_id));
    const offerIds = [...new Set([...selectedOfferIds, ...mappedOfferIds])];
    if (offerIds.length === 0) continue;

    // Offer refs + active-schema info. An offer that is gone has neither.
    const offerRefs = new Map<number, PreflightOfferRef>();
    for (const id of offerIds) {
      const ref = offerRows.get(id);
      if (ref !== undefined) offerRefs.set(id, ref);
    }
    const offerSchemas = new Map<number, OfferSchemaInfo>();
    for (const [offerId, ref] of offerRefs) {
      const schemaRow = ref.active_payload_schema_id === null ? undefined : schemaRows.get(ref.active_payload_schema_id);
      const info = schemaInfoFromJson(schemaRow?.schema_json ?? null);
      offerSchemas.set(offerId, {
        status: "active",
        activity: "",
        vertical: "",
        active_schema_id: ref.active_payload_schema_id,
        active_schema_public_id: schemaRow?.public_id ?? null,
        fieldTypes: info.fieldTypes,
        requiredFieldPaths: info.requiredFieldPaths,
      });
    }

    // The §12.11 rebuild + verdict — THE existing machinery.
    const edges: LeadgenAnswerMapEdge[] = (mapRows.results ?? []).map((r) => ({
      question_id: r.question_id,
      question_key: r.question_key,
      internal_field: r.internal_field,
      answer_type: r.answer_type,
      offer_id: r.offer_id,
      offer_payload_field_path: r.offer_payload_field_path,
      provider_expected_type: r.provider_expected_type,
      output_value_map: (parseJsonColumn(r.output_value_map_json) as Record<string, unknown> | null) ?? null,
      value_transform: (parseJsonColumn(r.transform_json) as LeadgenTransformStep[] | null) ?? null,
      required_for_offer: r.required_for_offer !== 0,
      default_value: r.default_value,
      fallback_value: r.fallback_value,
      send_as: readAnswerSendAs(r.send_as) ?? null,
    }));
    const rebuilt = rebuildDerivedIndexes({
      content: { components: (componentsBySection.get(s.section_id) ?? []) as never },
      answerMaps: edges,
      offerSchemas,
      selectedOfferIds,
    });
    const verdict = sectionValidationStatus(rebuilt);

    for (const offerVerdict of verdict.offers) {
      // Only SELECTED Offers gate activation (§5.2 "for a selected Offer").
      if (!selectedOfferIds.has(offerVerdict.offer_id)) continue;
      const ref = offerRefs.get(offerVerdict.offer_id);
      const offerPublicId = ref?.public_id ?? String(offerVerdict.offer_id);
      const offerName = ref?.offer_name ?? "";
      const fixLinks = {
        section_mapping: SECTION_MAPPING_LINK(content?.public_id ?? ""),
        offer_schema: OFFER_SCHEMA_LINK(offerPublicId),
      };
      const pushBlock = (code: string, fields: string[]): void => {
        blocks.push({
          section_id: content?.public_id ?? "",
          section_name: content?.section_name ?? "",
          offer_id: offerPublicId,
          offer_name: offerName,
          code,
          fields,
          fix_links: fixLinks,
        });
      };

      // §5.2 "payload schema version missing": a selected DYNAMIC Offer with
      // no active schema cannot be validated at all.
      if (ref !== undefined && ref.calls_provider_api === 1 && ref.active_payload_schema_id === null) {
        pushBlock("payload_schema_version_missing", []);
        continue;
      }
      if (offerVerdict.validation_status !== "error") continue;

      // Typed codes from the rebuilt edge states (the machinery's own rows).
      const offerEdges = rebuilt.answerMaps.filter((r) => r.offer_id === offerVerdict.offer_id);
      const orphaned = offerEdges.filter((r) => r.mapping_completeness === "orphaned").map((r) => r.offer_payload_field_path);
      const mismatched = offerEdges.filter((r) => r.mapping_completeness === "type_mismatch").map((r) => r.offer_payload_field_path);
      if (orphaned.length > 0) pushBlock("orphaned_provider_fields", orphaned);
      if (mismatched.length > 0) pushBlock("type_conversion_invalid", mismatched);
      const missingRequired = offerEdges.filter((r) => r.mapping_completeness === "missing_required").map((r) => r.offer_payload_field_path);
      if (missingRequired.length > 0) pushBlock("missing_required_provider_fields", missingRequired);
      if (orphaned.length === 0 && mismatched.length === 0 && missingRequired.length === 0) {
        // The machinery flagged an error we could not decompose — surface it
        // as the generic incomplete-mapping block (never silently pass).
        pushBlock("mapping_incomplete", offerVerdict.reasons);
      }
    }
  }
  return blocks;
}

async function computeVariantPreflightBlocks(
  db: D1Database,
  variant: LeadgenFunnelVariantRow,
  hasDynamicField: (field: string) => Promise<boolean>,
): Promise<QuoteActivationBlock[]> {
  const [sectionBlocks, auctionBlocks] = await Promise.all([
    readVariantSections(db, variant.id)
      .then((sections) => sectionPreflightBlocks(db, sections.filter((s) => s.status === "active"), hasDynamicField)),
    auctionPreflightBlocks(db, variant),
  ]);
  return [...sectionBlocks, ...auctionBlocks];
}

async function auctionPreflightBlocks(db: D1Database, variant: LeadgenFunnelVariantRow): Promise<QuoteActivationBlock[]> {
  const blocks: QuoteActivationBlock[] = [];
  // §5.2 "the final auction config invalid" + "any participating dynamic
  // Offer ineligible (§5.1)".
  if (variant.auction_id !== null) {
    const auctionRow = await db
      .prepare("SELECT id, public_id FROM leadgen_auctions WHERE id = ? LIMIT 1")
      .bind(variant.auction_id)
      .first<{ id: number; public_id: string }>();
    if (auctionRow === null) {
      blocks.push({
        section_id: "",
        section_name: "",
        offer_id: "",
        offer_name: "",
        code: "auction_config_invalid",
        // H2b: this block's `fields` array renders as literal, joined text on
        // the Activation tab's preflight card (quotes-tabs/activation.ts's
        // renderPreflightBlockCard: `parts.push(...fields.join(", "))`) — a
        // 9th operator-visible site the named list of 7 didn't include, found
        // sweeping this same function for the class. Same register.
        fields: [describeMissingReference("Auction")],
        fix_links: {},
        variant_id: variant.public_id,
        variant_name: variant.variant_label,
      });
    } else {
      const participating = await db
        .prepare("SELECT offer_id FROM leadgen_auction_offers WHERE auction_id = ? AND enabled = 1")
        .bind(auctionRow.id)
        .all<{ offer_id: number }>();
      const eligibility = await evaluateDynamicOffersEligibility(
        db,
        (participating.results ?? []).map((r) => r.offer_id),
        "production",
      );
      for (const row of eligibility.values()) {
        if (row.verdict.eligible) continue;
        blocks.push({
          section_id: "",
          section_name: "",
          offer_id: row.offer_public_id,
          offer_name: row.offer_name,
          code: "offer_ineligible",
          fields: [...row.verdict.reasons],
          fix_links: { offer_schema: OFFER_SCHEMA_LINK(row.offer_public_id) },
        });
      }
    }
  }

  return blocks;
}

// Active section ids among `ids` (chunked ≤80 — D1 binding rule).
async function activeSectionRows(db: D1Database, ids: readonly number[]): Promise<Array<{ section_id: number }>> {
  const out: Array<{ section_id: number }> = [];
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const rows = await db
      .prepare(`SELECT id AS section_id FROM leadgen_sections WHERE id IN (${chunk.map(() => "?").join(",")}) AND status = 'active'`)
      .bind(...chunk)
      .all<{ section_id: number }>();
    out.push(...(rows.results ?? []));
  }
  return out;
}

// #27: can every partner this variant's auction may send to get each required
// field from some card on the funnel's path (shared first page, then its own pages)?
async function auctionPathProblems(
  db: D1Database,
  quote: LeadgenQuoteRow,
  funnel: LeadgenFunnelRow,
  variant: LeadgenFunnelVariantRow,
  sharedPagesPromise: Promise<ResolvedFunnelPage[]>,
  activeVariantCount: number,
): Promise<Problem[]> {
  if (variant.auction_id === null) return [];
  const pages = [...(await sharedPagesPromise), ...(await loadVariantPages(db, variant.id))];
  const slots = pages.flatMap((page) => page.slots.map((slot) => slot.candidates.map((c) => c.section.id)));

  // Asked: each card's complete mapping rows, as "offerId|fieldPath".
  const asked = new Map<number, Set<string>>();
  const sectionIds = [...new Set(slots.flat())];
  for (let i = 0; i < sectionIds.length; i += 80) {
    const chunk = sectionIds.slice(i, i + 80);
    const rows = await db
      .prepare(
        `SELECT section_id, offer_id, offer_payload_field_path FROM leadgen_section_answer_maps WHERE section_id IN (${chunk.map(() => "?").join(",")}) AND mapping_status = 'complete'`,
      )
      .bind(...chunk)
      .all<{ section_id: number; offer_id: number; offer_payload_field_path: string }>();
    for (const r of rows.results ?? []) {
      const set = asked.get(r.section_id) ?? new Set<string>();
      set.add(`${r.offer_id}|${r.offer_payload_field_path}`);
      asked.set(r.section_id, set);
    }
  }

  // Partners: the engine's own filter (engine.ts), one row per partner.
  const offers =
    (
      await db
        .prepare(
          `SELECT DISTINCT o.id, o.public_id, o.offer_name, o.active_payload_schema_id
             FROM leadgen_auction_offers ao
             JOIN leadgen_offer_placements p ON p.id = ao.offer_placement_id
             JOIN leadgen_offers o ON o.id = ao.offer_id
            WHERE ao.auction_id = ? AND ao.enabled = 1 AND o.status = 'active' AND o.calls_provider_api = 1
            ORDER BY o.id`,
        )
        .bind(variant.auction_id)
        .all<{ id: number; public_id: string; offer_name: string; active_payload_schema_id: number | null }>()
    ).results ?? [];
  const schemaIds = [...new Set(offers.flatMap((o) => (o.active_payload_schema_id === null ? [] : [o.active_payload_schema_id])))];
  const schemaJsonById = new Map<number, string | null>();
  for (let i = 0; i < schemaIds.length; i += 80) {
    const chunk = schemaIds.slice(i, i + 80);
    const rows = await db
      .prepare(`SELECT id, schema_json FROM leadgen_offer_payload_schemas WHERE id IN (${chunk.map(() => "?").join(",")})`)
      .bind(...chunk)
      .all<{ id: number; schema_json: string | null }>();
    for (const r of rows.results ?? []) schemaJsonById.set(r.id, r.schema_json);
  }
  // A partner with no active schema is skipped (offer_ineligible covers it).
  const required = offers.flatMap((o) =>
    o.active_payload_schema_id !== null && schemaJsonById.has(o.active_payload_schema_id)
      ? [{ offer_id: o.id, paths: schemaInfoFromJson(schemaJsonById.get(o.active_payload_schema_id) ?? null).requiredFieldPaths }]
      : [],
  );

  const offerById = new Map(offers.map((o) => [o.id, o]));
  const funnelLabel =
    activeVariantCount > 1 ? `${funnel.funnel_name} (variant ${variant.variant_label})` : funnel.funnel_name;
  return requiredFieldGaps(slots, asked, required).map((gap): Problem => {
    const offer = offerById.get(gap.offer_id)!;
    const offerName = offer.offer_name || offer.public_id;
    return {
      path: `mapping.required.${variant.public_id}.${offer.public_id}.${gap.path}`,
      scope: "mapping",
      severity: gap.severity,
      message:
        gap.severity === "error"
          ? `${offerName} needs "${gap.path}", but no screen in "${funnelLabel}" asks it.`
          : `${offerName} needs "${gap.path}", but only some visitors of "${funnelLabel}" are asked it.`,
      fix_url: QUOTE_BUILDER_LINK(quote.public_id),
    };
  });
}

// Compute the quote-level preflight across every ACTIVE variant of every
// funnel. The normative report stamps the FIRST blocking variant's identity
// (the §5.2 shape carries one funnel/variant pair); blocks aggregate.
/** `db`, noting whether a read failed. An older schema without the table or column has nothing to read: that is no failure. */
function watchReads(db: D1Database): { db: D1Database; failed: () => boolean } {
  let failed = false;
  const note = (error: unknown): never => { failed ||= !/no such (table|column)/.test(String(error)); throw error; };
  const real = new WeakMap<object, D1PreparedStatement>();
  const statement = (stmt: D1PreparedStatement): D1PreparedStatement => {
    const watched = {
      bind: (...values: unknown[]) => statement(stmt.bind(...values)),
      first: (...args: []) => stmt.first(...args).catch(note),
      all: () => stmt.all().catch(note), run: () => stmt.run().catch(note), raw: (...args: []) => stmt.raw(...args).catch(note),
    } as unknown as D1PreparedStatement;
    real.set(watched, stmt);
    return watched;
  };
  const watched = {
    prepare: (sql: string) => { try { return statement(db.prepare(sql)); } catch (error) { return note(error); } },
    batch: (stmts: D1PreparedStatement[]) => db.batch(stmts.map(stmt => real.get(stmt) ?? stmt)).catch(note),
  } as unknown as D1Database;
  return { db: watched, failed: () => failed };
}

/** The verdict before publishing. A draft goes on only when EVERY check has answered (S0, REQUESTS 4010 (3)): several checks below skip
 *  a read that failed, so this one place watches all of them, also those added later. */
export async function computeQuoteActivationPreflight(
  db: D1Database, quote: LeadgenQuoteRow, now: number = Date.now(),
  opts?: { site_id?: string | null; cache?: KVNamespace; live?: boolean },
): Promise<QuoteActivationPreflight> {
  // Versions and rules ask much the same: one check sends the same read once. Nothing is kept after it.
  const watched = watchReads(withRequestReadCache(db));
  const isLive = async () => opts?.live || await import("./dynamic/check/live").then(m => m.isLiveQuote(db, quote.id)).catch(() => false);
  let preflight: QuoteActivationPreflight;
  try {
    preflight = await computeActivationChecks(watched.db, quote, now, opts);
  } catch (error) {
    if (!watched.failed() || await isLive()) throw error;
    return { ok: true, quote_id: quote.public_id, funnel_id: "", funnel_variant_id: "", blocks: [], computed_at: now, problems: [checkUnavailable(quote)] };
  }
  if (!watched.failed() || preflight.problems.some(p => p.path.startsWith("activation.check.unavailable"))) return preflight;
  if (await isLive()) return preflight;
  return { ...preflight, problems: [...preflight.problems, checkUnavailable(quote)] };
}

const checkUnavailable = (quote: LeadgenQuoteRow): Problem => ({ path: "activation.check.unavailable", scope: "section", severity: "error",
  message: "The check couldn't run. Try again.", fix_url: QUOTE_BUILDER_LINK(quote.public_id) });

async function computeActivationChecks(
  db: D1Database,
  quote: LeadgenQuoteRow,
  now: number = Date.now(),
  // v2.5 (additive): the activation site in scope, when there is one — the
  // PUT /quotes/:id/activation/:site_id leg threads it so the §14.1
  // site-logo-unresolvable warning can resolve THAT site's branding. The
  // site-agnostic surfaces (GET activation panel, variant-save store) omit it.
  // `cache` holds the saved themes: the contrast checks read the colours the visitor sees.
  opts?: { site_id?: string | null; cache?: KVNamespace; live?: boolean },
): Promise<QuoteActivationPreflight> {
  const funnels = await readQuoteFunnels(db, quote.id);
  let firstFunnelId = "";
  let firstVariantId = "";
  const blocks: QuoteActivationBlock[] = [];
  const problems: Problem[] = [];
  const siteId = opts?.site_id ?? null;

  // PERFORMANCE (owner-reported ~10 s per funnel-builder action). This preflight
  // is the single most expensive thing the quote editor renders: measured in
  // production it is 4.5-4.9 s of the page's 8.5-8.9 s, for 24 D1 queries and
  // ~20 ms of CPU. Every query is a round trip (~30-100 ms measured), and these
  // loops awaited them one at a time, per funnel and then per variant, so the
  // cost was the SUM of every hop.
  //
  // The READS now overlap; the ASSEMBLY below is still strictly sequential in
  // the original order, so `blocks`, `problems`, `firstFunnelId` and
  // `firstVariantId` come out exactly as before (verified by byte-comparing this
  // endpoint's whole JSON body before/after). Nothing about WHAT is checked
  // changes — only how long the page waits for it.
  const activeFunnels = funnels.filter((f) => f.status === "active");
  const hasDynamicField = createDynamicFieldLookup(db, quote.id);
  // #27: the shared first page — read once per quote, for every funnel's
  // auction path and for its own cards' checks. A failure only skips it.
  const sharedPagesPromise = loadSharedPages(db, quote.id).catch((err: unknown) => {
    console.warn("leadgen preflight: shared first page skipped", quote.public_id, String(err));
    return [] as ResolvedFunnelPage[];
  });
  const sharedBlocksPromise = sharedPageSectionIds(db, quote.id)
    .then(async (ids) => ids.length === 0 ? [] : sectionPreflightBlocks(db, await activeSectionRows(db, ids), hasDynamicField))
    .catch((err: unknown) => { console.warn("leadgen preflight: shared first page skipped", quote.public_id, String(err)); return [] as QuoteActivationBlock[]; });
  const [perFunnel, reworkProblems] = await Promise.all([
    Promise.all(
      activeFunnels.map(async (funnel) => {
        // M5: no variant is in scope yet — precedence collapses to
        // funnel.frame_template_id alone.
        const [variants, savedFrameDefaults] = await Promise.all([
          readActiveFunnelVariants(db, funnel.id),
          loadSavedFrameTemplateDefaults(db, funnel.frame_template_id, quote.public_id),
        ]);
        const funnelState = readFunnelV25State(funnel, savedFrameDefaults);
        // v2.5 14 §14.1: the additive problems projection (funnel-level rows
        // once, variant-level rows per active variant). NEVER touches
        // `blocks`/`ok` (the historical report inputs); the activation PUT gates
        // on blocks OR error-severity problems (C2 LIVE, Phase D).
        const [funnelProblems, perVariant] = await Promise.all([
          computeFunnelV25Problems(db, quote, funnel, funnelState, siteId),
          Promise.all(
            variants.map(async (variant) => {
              const [variantBlocks, variantProblems, pathProblems] = await Promise.all([
                computeVariantPreflightBlocks(db, variant, hasDynamicField),
                computeVariantV25Problems(db, quote, funnel, funnelState, variant, opts?.cache),
                auctionPathProblems(db, quote, funnel, variant, sharedPagesPromise, variants.length),
              ]);
              return { variant, variantBlocks, variantProblems: [...variantProblems, ...pathProblems] };
            }),
          ),
        ]);
        return { funnel, variants, funnelProblems, perVariant };
      }),
    ),
    // Rework §4.3-15: the additional activation checks (default funnel, shared
    // page, per-funnel sections, enabled-rule targets, §4.3-13 uniqueness) ride
    // as error-severity problems so the PUT gate blocks on them (same as the
    // existing §14.1 error problems). A legacy quote (no shared page / no
    // default funnel) REPORTS the missing pieces here rather than 500ing
    // (L-192 seam). Independent of the per-funnel work above, so it overlaps it.
    computeReworkActivationProblems(db, quote, opts?.cache, opts?.live),
  ]);

  for (const entry of perFunnel) {
    problems.push(...entry.funnelProblems);
    for (const v of entry.perVariant) {
      if (v.variantBlocks.length > 0 && firstVariantId === "") {
        firstFunnelId = entry.funnel.public_id;
        firstVariantId = v.variant.public_id;
      }
      blocks.push(...v.variantBlocks);
      problems.push(...v.variantProblems);
    }
    if (firstFunnelId === "" && entry.variants.length > 0) {
      firstFunnelId = entry.funnel.public_id;
      firstVariantId = entry.variants[0]?.public_id ?? "";
    }
  }
  blocks.push(...(await sharedBlocksPromise));
  problems.push(...reworkProblems);
  // #27: the same card on several funnels gives identical blocks; report each once (fields kept in the key,
  // so one card's separate findings of one type, e.g. two missing references, all stay).
  // The first of equal findings stays: it names the first version that has it.
  const seenBlocks = new Set<string>();
  const uniqueBlocks = blocks.filter((b) => {
    const key = JSON.stringify([b.section_id, b.offer_id, b.code, b.fields]);
    return !seenBlocks.has(key) && Boolean(seenBlocks.add(key));
  });
  return {
    ok: uniqueBlocks.length === 0,
    quote_id: quote.public_id,
    funnel_id: firstFunnelId,
    funnel_variant_id: firstVariantId,
    blocks: uniqueBlocks,
    computed_at: now,
    problems,
  };
}

// Rework §4.3-15 (§4.3-13 folded in) activation checks. Every failed check is
// an error-severity Problem (blocks the PUT via the existing hasBlockingProblems
// gate). Defensively wrapped: on ANY DB error (e.g. a pre-rework schema without
// the M2/M3/M4 columns) the older checks add no rows, so the preflight never 500s
// (L-192). computeQuoteActivationPreflight notes the failed read: a draft waits.
// `knownLive`: the caller has read that this quote is on; else it is read here.
async function computeReworkActivationProblems(db: D1Database, quote: LeadgenQuoteRow, cache?: KVNamespace, knownLive = false): Promise<Problem[]> {
  const out: Problem[] = [];
  const fix = QUOTE_BUILDER_LINK(quote.public_id);
  const mk = (path: string, message: string): Problem => ({ path, scope: "section", severity: "error", message, fix_url: fix });
  const overlapCandidates: Array<{ variant: LeadgenFunnelVariantRow; pageLabel: string }> = [];
  // Importing the rules at activation time avoids a module initialization cycle.
  // Start the checker here so its reads overlap the existing preflight reads.
  const checkRows = (async (): Promise<Problem[]> => {
    try {
      const [{ checkQuoteProblems }, { publishLevel, publishStateOf }] = await Promise.all([import("./dynamic/check/index"), import("./dynamic/check/live")]);
      const [rows, state] = await Promise.all([checkQuoteProblems(db, quote, undefined, cache), knownLive ? "live" as const : publishStateOf(db, quote.id)]);
      // "Publish is off while the check has a block" (catalogue/specs/50-funnel.js, Status), by the funnel's state: publishLevel.
      return rows.map(row => {
        const rule = row.path.split(".")[2]!;
        if (rule === "unavailable") return state === "live" ? { ...row, severity: "warning" } : row;
        return { ...row, severity: publishLevel(rule, row.severity === "error" ? "block" : "warning", state) === "block" ? "error" : "warning" };
      });
    } catch (error) {
      // An older schema has nothing to check. Else the check couldn't run: a draft waits, a live funnel keeps the existing verdict.
      if (/no such (table|column)/.test(String(error))) return [];
      const live = knownLive || await import("./dynamic/check/live").then(m => m.isLiveQuote(db, quote.id)).catch(() => false);
      return live ? [] : [checkUnavailable(quote)];
    }
  })();
  try {
    // SAVE LATENCY: this whole block used to be a chain of single reads —
    // funnels, then the shared-page section ids, then the shared-page row, then
    // one read per active funnel for its variants, then one per variant for its
    // section ids, then the routing rules. Measured on the owner's real quote
    // that tail was seven sequential waves of the save's eighteen, and the
    // per-funnel/per-variant parts grew with the quote. Every one of these needs
    // only the quote id or ids already in hand, so they collapse into two waves.
    // Same rows, same ORDER BY, same iteration order below — only the waiting
    // changes.
    const [funnels, sharedIds, sharedPage, allVariants, rules] = await Promise.all([
      readQuoteFunnels(db, quote.id),
      sharedPageSectionIds(db, quote.id), // probes leadgen_funnel_variant_sections.quote_id (rework-only)
      readSharedPageRow(db, quote.id),
      // Joined through leadgen_funnels, so it needs only the quote id — and it
      // carries the SAME "variant_label ASC, id ASC" order readActiveFunnelVariants
      // used, so filtering to status='active' and grouping by funnel reproduces
      // that reader's result per funnel exactly.
      readQuoteFunnelVariants(db, quote.id),
      readQuoteRoutingRules(db, quote.id),
    ]);
    const activeFunnels = funnels.filter((f) => f.status === "active");
    const activeVariantsByFunnel = new Map<number, LeadgenFunnelVariantRow[]>();
    for (const v of allVariants) {
      if (v.status !== "active") continue;
      const list = activeVariantsByFunnel.get(v.funnel_id);
      if (list === undefined) activeVariantsByFunnel.set(v.funnel_id, [v]);
      else list.push(v);
    }
    // ...and every active variant's section ids in ONE read rather than one per
    // variant.
    const sectionIdsByVariant = await variantSectionIdsBatched(
      db,
      activeFunnels.flatMap((f) => (activeVariantsByFunnel.get(f.id) ?? []).map((v) => v.id)),
    );

    // default funnel set + active (§4.3-15 / §4.3-7).
    const defId = quote.default_funnel_id;
    if (defId === null || defId === undefined) {
      out.push(mk("activation.default_funnel", "Set a default funnel — unmatched visitors need one to enter."));
    } else {
      const df = funnels.find((f) => f.id === defId) ?? null;
      if (df === null || df.status !== "active") {
        out.push(mk("activation.default_funnel", "Choose an active funnel from this board as the default."));
      }
    }

    // shared page exists with ≥1 section.
    if (sharedPage === null || sharedIds.length === 0) {
      out.push(mk("activation.shared_page", "The shared first page needs at least one section."));
    }

    // every active funnel has ≥1 page with ≥1 section (its active variant).
    const sharedIdSet = new Set(sharedIds);
    for (const f of activeFunnels) {
      const variants = activeVariantsByFunnel.get(f.id) ?? [];
      let hasSections = false;
      for (const v of variants) {
        const ids = sectionIdsByVariant.get(v.id) ?? [];
        if (ids.some(id => sharedIdSet.has(id))) {
          const variantLabel = variants.length > 1 ? ` (variant '${v.variant_label}')` : "";
          overlapCandidates.push({ variant: v, pageLabel: `Page 1 of '${f.funnel_name}'${variantLabel}` });
        }
        if (ids.length > 0) hasSections = true;
      }
      if (variants.length === 0 || !hasSections) {
        // Owner-reported deadlock (2026-08-06): with every section sitting on
        // the Shared first page, this blocker said "needs at least one page
        // with a section" and its fix link said "Add a section to this funnel"
        // — but the section PUT then refused the only section there was
        // ("already on the Shared first page … once per funnel"), so the
        // operator was sent in a circle with no reachable next step. The gate
        // itself is RIGHT: driven with it relaxed, a funnel whose only content
        // is the shared page leaves the visitor on a BLANK page after Continue
        // (the auction fires, nothing renders). So the requirement stands and
        // the message now states it: a funnel needs a section of its OWN.
        // The advice this used to carry ("one that is not already on the Shared
        // first page") described the once-per-funnel rule, which the owner
        // retired on 2026-08-09 — reusing the shared page's section inside the
        // funnel is now a legal way to satisfy this gate, so the sentence must
        // not send the operator looking for a different section.
        out.push(mk(`activation.funnel.${f.public_id}`, `Funnel '${f.funnel_name}' needs at least one page with a section.`));
      }
    }

    // every ENABLED rule's target funnel is active (read in the wave above).
    for (const r of rules) {
      if (r.status !== "active" || r.target_funnel_id === null) continue;
      const tf = funnels.find((f) => f.id === r.target_funnel_id) ?? null;
      if (tf === null || tf.status !== "active") {
        out.push(mk(`activation.rule.${r.public_id}`, `Rule '${r.rule_name}' targets a funnel that is not active.`));
      }
    }
  } catch {
    return await checkRows; // An older check that couldn't run doesn't take this check's block with it.
  }

  // A10 uses the same fixed-on-both rule as the page saves. The flat ids
  // only screen for possible matches, so ordinary quotes need no page reads.
  if (overlapCandidates.length === 0) return out.concat(await checkRows);
  const [shared] = await loadSharedPages(db, quote.id);
  const sharedFixedIds: number[] = [];
  for (const slot of shared?.slots ?? []) {
    const section = fixedSlotSection(slot);
    if (section) sharedFixedIds.push(section.id);
  }
  if (sharedFixedIds.length === 0) return out.concat(await checkRows);
  // INT-F11a ruling: the public page skips a fixed repeat on page 1 (resolver.ts
  // dedupeSharedFirstPage), so a visitor sees the section ONCE. A stored repeat
  // is therefore only untidy data: a warning on every quote, never a block.
  const rows = await Promise.all(overlapCandidates.map(async ({ variant, pageLabel }) => {
    const [firstPage] = await loadVariantPages(db, variant.id);
    return sharedRepeatNames(sharedFixedIds, firstPage).map(name => ({ variant, pageLabel, name }));
  }));
  for (const variantRows of rows) {
    out.push(...variantRows.map(({ variant, pageLabel, name }) => ({
      ...mk(`activation.section_overlap.${variant.public_id}`,
        `${pageLabel} — '${name}' is stored twice, on the Shared first page and on page 1. ` +
        `Visitors see it once because page 1 skips the repeat. Tidy it up: keep it fixed on either ` +
        `the Shared first page or page 1 of the funnel.`),
      severity: "warning" as const,
    })));
  }
  return out.concat(await checkRows);
}

// The names of the shared page's fixed sections that page 1 repeats as fixed
// sections, each once, in page-1 order (the same match firstPageOverlapFields makes).
function sharedRepeatNames(sharedFixedIds: readonly number[], firstPage: ResolvedFunnelPage | undefined): string[] {
  const ids = new Set(sharedFixedIds);
  const names: string[] = [];
  for (const slot of firstPage?.slots ?? []) {
    const section = fixedSlotSection(slot);
    if (section && ids.delete(section.id)) names.push(section.section_name);
  }
  return names;
}

// The EXACT normative report (05 §5.2) — its key set is BYTE-PINNED by test.
// Since Phase D the 409 body is this report spread + the additive `problems`
// key (14 §14.2), composed at the putActivationHandler call site so this
// shape never changes.
export function activationBlockedReport(preflight: QuoteActivationPreflight): Record<string, unknown> {
  return {
    error: "quote_activation_blocked",
    quote_id: preflight.quote_id,
    funnel_id: preflight.funnel_id,
    funnel_variant_id: preflight.funnel_variant_id,
    blocks: preflight.blocks.map((b) => ({
      section_id: b.section_id,
      section_name: b.section_name,
      offer_id: b.offer_id,
      offer_name: b.offer_name,
      code: b.code,
      fields: b.fields,
      fix_links: b.fix_links,
      ...(b.variant_id !== undefined && { variant_id: b.variant_id, variant_name: b.variant_name }),
    })),
  };
}

// ---------------------------------------------------------------------------
// v2.5 14 §14.1 — the NEW preflight check rows, COMPUTED here with their
// contract severities and surfaced through the additive `problems[]`
// projection. The existing hard-409 block list is untouched; since Phase D
// (C2 LIVE) the activation PUT ALSO 409s on any error-severity problem
// (warnings never block) with the report + `problems` body (§14.2).
//
// Every check is conditional on the v2.5 data existing (frame_config_json /
// theme_json / frame_overrides_json non-NULL — §14.4 "activating a legacy
// Quote produces zero NEW errors or warnings"; the section-level chrome/
// continue/headline/hex rows require a CONFIGURED frame, exactly like the C2
// chrome block). Schema rows reuse the FROZEN validators (validateFrameConfig
// / validateTheme); the site-logo row reuses resolveSiteBranding; contrast
// reuses resolveTokens + theme.ts contrastRatioAA.
// ---------------------------------------------------------------------------

const QUOTE_BUILDER_LINK = (quotePublicId: string): string =>
  `/admin/leadgen/quotes/${quotePublicId}/edit`;
const SECTION_EDIT_LINK = (sectionPublicId: string): string =>
  `/admin/leadgen/sections/${sectionPublicId}/edit`;
const SITE_SETTINGS_LINK = (siteId: string): string =>
  `/admin/settings?site_id=${encodeURIComponent(siteId)}`;

// The funnel's parsed v2.5 columns, shared by the funnel- and variant-level
// rows below. `frameConfigured` = a non-NULL, JSON-object frame column (the
// §14.4 conditionality switch); `allowSectionChrome` reads the RAW compat flag
// (readable even when another group is schema-invalid).
interface FunnelV25State {
  frameConfigured: boolean;
  rawFrame: Record<string, unknown> | null;
  effectiveFrameConfig: EffectiveFrameConfig | null; // null when schema-invalid
  allowSectionChrome: boolean;
  theme: ThemeJson | null; // validated theme (null when absent/invalid)
}

// Rework M5 (§5, S2.2 follow-up): resolves a saved frame-template row
// (leadgen_frame_templates.frame_json) for readFunnelV25State's 4th
// effectiveFrame arg. A small LOCAL query — this file's own D1 convention
// (mirrors e.g. storeVariantPreflight's inline SELECT a few lines below)
// rather than a cross-layer import of frame-handlers.ts's
// resolveFrameTemplateRow (that module already imports FROM this one; the
// reverse would cycle). NULL ftid or a since-deleted/corrupt row ⇒ null ⇒
// readFunnelV25State omits effectiveFrame's 4th arg ⇒ byte-identical legacy.
//
// R2 D5 (contract §7 D5): the admin-preflight TWIN of resolver.ts's
// resolveSavedFrameTemplateDefaultsFor — same table, same parser, same
// null-degrade — so the preflight's effectiveFrameConfig preview NEVER
// disagrees with what the live page actually serves. `quotePublicId`, when
// given, is consulted ONLY when ftid is null (an explicit variant/funnel ftid
// is NEVER overridden) via the per-quote default (migration 0055); this reads
// nothing extra and writes nothing — no existing funnel is re-templated.
async function loadSavedFrameTemplateDefaults(
  db: D1Database,
  ftid: number | null,
  quotePublicId?: string,
): Promise<EffectiveFrameConfig | null> {
  if (ftid !== null) {
    const row = await db
      .prepare("SELECT frame_json FROM leadgen_frame_templates WHERE id = ? LIMIT 1")
      .bind(ftid)
      .first<{ frame_json: string | null }>();
    return row === null ? null : parseSavedFrameTemplateDefaults(row.frame_json);
  }
  if (quotePublicId === undefined) return null;
  try {
    const row = await db
      .prepare(
        `SELECT ft.frame_json AS frame_json
           FROM leadgen_quote_default_template qdt
           JOIN leadgen_frame_templates ft ON ft.id = qdt.frame_template_id
          WHERE qdt.quote_public_id = ? LIMIT 1`,
      )
      .bind(quotePublicId)
      .first<{ frame_json: string | null }>();
    return row === null ? null : parseSavedFrameTemplateDefaults(row.frame_json);
  } catch {
    return null;
  }
}

function readFunnelV25State(
  funnel: LeadgenFunnelRow,
  savedTemplateDefaults: EffectiveFrameConfig | null = null,
): FunnelV25State {
  const state: FunnelV25State = {
    frameConfigured: false,
    rawFrame: null,
    effectiveFrameConfig: null,
    allowSectionChrome: false,
    theme: null,
  };
  const frameRaw = funnel.frame_config_json;
  if (typeof frameRaw === "string" && frameRaw.trim() !== "") {
    const parsed = parseJsonColumn(frameRaw);
    if (isRecord(parsed)) {
      state.frameConfigured = true;
      // Both effective-frame checks and computeFunnelV25Problems validate this same funnel layer.
      state.rawFrame = frameForValidation(parsed, funnel.theme_json);
      const compat = parsed["compat"];
      state.allowSectionChrome = isRecord(compat) && compat["allow_section_chrome"] === true;
      const validation = validateFrameConfig(state.rawFrame);
      if (validation.config !== null) {
        const shown = markupRecord(validation.config, funnelLooksOf(funnel.theme_json), MAP_ROWS.filter(row => row.entry === "theme-frame"));
        state.effectiveFrameConfig = effectiveFrame(shown, null, null, savedTemplateDefaults).frame;
      }
    }
  }
  const themeRaw = funnel.theme_json;
  if (typeof themeRaw === "string" && themeRaw.trim() !== "") {
    // S2-R7: looks / the engine marker are not theme data — a looks-only funnel gains no theme lint.
    const parsed = editorThemeJson(parseJsonColumn(themeRaw));
    if (isRecord(parsed)) state.theme = validateTheme(parsed).theme;
  }
  return state;
}

// Funnel-level rows: frame schema (error) · theme schema (error) · trust-strip
// alt (error, dedicated a11y row) · site-logo-unresolvable (warning; only when
// an activation site is in scope).
async function computeFunnelV25Problems(
  db: D1Database,
  quote: LeadgenQuoteRow,
  funnel: LeadgenFunnelRow,
  state: FunnelV25State,
  siteId: string | null,
): Promise<Problem[]> {
  const problems: Problem[] = [];
  const fixQuote = QUOTE_BUILDER_LINK(quote.public_id);

  // --- frame_config_json schema validation (14 §14.1 row 1, error) ----------
  const frameRaw = funnel.frame_config_json;
  if (typeof frameRaw === "string" && frameRaw.trim() !== "") {
    if (state.rawFrame === null) {
      problems.push({
        path: "frame",
        scope: "frame",
        severity: "error",
        message:
          "The funnel's layout has an invalid setting: the stored funnel-layout settings are not readable. Open the Funnel Builder and re-save the funnel layout.",
        fix_url: fixQuote,
      });
    } else {
      const validation = validateFrameConfig(state.rawFrame);
      // --- trust-strip logo missing alt (row 12, error — dedicated
      // accessibility copy). The generic schema validation flags the SAME
      // path (`alt` is a required_text field), so collect the a11y rows FIRST
      // and dedupe by path — one problem per path, the a11y copy wins.
      const trustAltRows: Problem[] = [];
      const trust = state.rawFrame["trust_strip"];
      if (isRecord(trust) && Array.isArray(trust["logos"])) {
        (trust["logos"] as unknown[]).forEach((logo, i) => {
          if (!isRecord(logo)) return;
          const alt = logo["alt"];
          if (typeof alt !== "string" || alt.trim() === "") {
            trustAltRows.push({
              path: `frame.trust_strip.logos[${i}].alt`,
              scope: "frame",
              severity: "error",
              message: `Trust logo ${i + 1} needs alt text so screen readers can announce it.`,
              fix_url: fixQuote,
            });
          }
        });
      }
      const trustAltPaths = new Set(trustAltRows.map((row) => row.path));
      for (const p of validation.problems) {
        if (trustAltPaths.has(p.path)) continue; // deduped: the a11y row below wins
        problems.push({
          ...p,
          message:
            p.severity === "error"
              ? `The funnel's layout has an invalid setting: ${p.message}`
              : p.message,
          fix_url: fixQuote,
        });
      }
      problems.push(...trustAltRows);
    }
  }

  // --- theme_json schema validation (row 2, error) ---------------------------
  const themeRaw = funnel.theme_json;
  if (typeof themeRaw === "string" && themeRaw.trim() !== "") {
    const parsed = parseJsonColumn(themeRaw);
    if (!isRecord(parsed)) {
      problems.push({
        path: "theme",
        scope: "theme",
        severity: "error",
        message:
          "The funnel theme has an invalid value: the stored theme settings are not readable. Open the Funnel Builder and re-save the theme.",
        fix_url: fixQuote,
      });
    } else {
      // D9/B3: the funnel's own values beside theme_id passed the saved theme's own gate when saved.
      const validation = validateTheme(withoutFunnelOwnValues(parsed));
      for (const p of validation.problems) {
        problems.push({
          ...p,
          message:
            p.severity === "error" ? `The funnel theme has an invalid value: ${p.message}` : p.message,
          fix_url: fixQuote,
        });
      }
    }
  }

  // --- disclosure points at a footer that never shows (DEV-57/B registered
  // obligation; 11 §11.4 `location:"footer"` + footer-disabled orphan →
  // preflight warning). Evaluated over the EFFECTIVE frame (template ⊕ stored)
  // so template defaults count; conditional on a valid configured frame
  // (§14.4 — a legacy quote can never gain this row).
  if (state.effectiveFrameConfig !== null) {
    const eff = state.effectiveFrameConfig;
    if (
      eff.disclosure.enabled &&
      eff.disclosure.location === "footer" &&
      (!eff.footer.enabled || eff.footer.show_on === "never")
    ) {
      problems.push({
        path: "frame.disclosure.location",
        scope: "frame",
        severity: "warning",
        message:
          "The advertising disclosure points at the footer, but the footer never shows on this funnel — move the disclosure or enable the footer.",
        fix_url: fixQuote,
      });
    }
  }

  // --- site logo unresolvable while header.logo_source="site" (row 4, warning;
  // 10 §10.4 copy + fix link to that site's Settings). Needs a site in scope
  // (the activation PUT threads it; the site-agnostic GET surface skips it).
  if (
    siteId !== null &&
    state.effectiveFrameConfig !== null &&
    state.effectiveFrameConfig.header.enabled &&
    state.effectiveFrameConfig.header.logo_source === "site"
  ) {
    // R2 P3 (element J) D2 — state.effectiveFrameConfig is ALREADY this
    // funnel's resolved frame (computed above); footerLegalPagePicks just
    // reads its footer.blocks for a picked link_row.
    const branding = await resolveSiteBranding(db, siteId, footerLegalPagePicks(state.effectiveFrameConfig));
    if (branding.logo_url === null) {
      problems.push({
        path: "frame.header.logo_source",
        scope: "frame",
        severity: "warning",
        message: `Site '${branding.site_name}' has no logo — the funnel will show the site name as text.`,
        fix_url: SITE_SETTINGS_LINK(siteId),
      });
    }
  }

  return problems;
}

// Section-content projection for the variant-level rows: EVERY node of the
// whole tree, containers INCLUDED (flattenComponents projects leaves only —
// it would miss the container-shaped chrome types HeaderBar/FooterBar/
// BackgroundPanel, which are exactly the §8.2 scope:"frame" offenders the C2
// rows exist for). Depth-capped like the canonical walks.
function allContentNodes(contentJson: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const walk = (nodes: readonly unknown[], depth: number): void => {
    if (depth > 6) return; // corrupt over-deep data — validator is the gate
    for (const node of nodes) {
      if (!isRecord(node)) continue;
      out.push(node);
      const children = node["children"];
      if (Array.isArray(children)) walk(children, depth + 1);
    }
  };
  walk(parseSectionNodes(contentJson) as unknown[], 1);
  return out;
}

function isFrameScopeType(type: unknown): boolean {
  return (
    typeof type === "string" &&
    Object.prototype.hasOwnProperty.call(COMPONENT_CATALOG, type) &&
    COMPONENT_CATALOG[type as keyof typeof COMPONENT_CATALOG].scope === "frame"
  );
}

// Count legacy `#hex` literal values in a section's override surfaces: the
// section-level design_overrides_json palette + every node's design_overrides
// values (09 §9.4 legacy-literal rule).
function countLegacyHexOverrides(
  sectionRow: Pick<LeadgenSectionRow, "design_overrides_json">,
  nodes: readonly Record<string, unknown>[],
): number {
  let count = 0;
  const sectionOverrides = parseJsonColumn(sectionRow.design_overrides_json);
  if (isRecord(sectionOverrides) && isRecord(sectionOverrides["palette"])) {
    for (const value of Object.values(sectionOverrides["palette"] as Record<string, unknown>)) {
      if (typeof value === "string" && value.startsWith("#")) count++;
    }
  }
  for (const node of nodes) {
    const overrides = node["design_overrides"];
    if (!isRecord(overrides)) continue;
    for (const value of Object.values(overrides)) {
      if (typeof value === "string" && value.startsWith("#")) count++;
    }
  }
  return count;
}

// v3.1 §9.3 — "Save with maps.enabled and zero jobs -> problems[] warning
// maps_no_job (path-precise); the builder shows the amber banner. Activation
// preflight escalates it to a BLOCKING error (same pattern as
// frame_scope_component)." The section-save-time warning already exists
// (content-schema.ts's validateSectionContent, wired through
// sections-handlers.ts's validateSection). THIS is the escalation half —
// runs UNCONDITIONALLY (unlike the frame-scope rows below, which are gated
// on the funnel having a configured funnel layout): a Maps misconfiguration is
// a per-field content concern, not a layout concern, so it must block
// activation even for a legacy Quote with no frame_config_json at all.
async function computeMapsNoJobProblems(
  db: D1Database,
  variant: LeadgenFunnelVariantRow,
): Promise<Problem[]> {
  const problems: Problem[] = [];
  const orderedRefs = await readVariantSections(db, variant.id);
  // One wave for every active section's content row instead of one round trip
  // each (16 of the save's 95 waves on a 16-page variant). The loop below still
  // walks orderedRefs in order, so `problems` is emitted in the same sequence;
  // a section with no row is absent from the map exactly as `row === null`
  // skipped it before.
  const contentById = await readSectionContentRows(
    db,
    orderedRefs.filter((r) => r.status === "active").map((r) => r.section_id),
  );
  for (const ref of orderedRefs) {
    if (ref.status !== "active") continue;
    const row = contentById.get(ref.section_id) ?? null;
    if (row === null) continue;
    const parsed = parseJsonColumn(row.content_json);
    const topLevel = isRecord(parsed) && Array.isArray(parsed["components"]) ? (parsed["components"] as unknown[]) : [];
    const nodes = (flattenComponents(topLevel as unknown as LeadgenComponentNode[]) as unknown[]).filter(isRecord);
    for (const node of nodes) {
      const props = node["props"];
      if (!isRecord(props)) continue;
      const maps = props["maps"];
      if (!isRecord(maps) || maps["enabled"] !== true) continue;
      const jobs = maps["jobs"];
      const anyJob =
        isRecord(jobs) && (jobs["validate"] === true || jobs["auction"] === true || jobs["autocomplete"] === true);
      if (!anyJob) {
        const questionId = typeof node["question_id"] === "string" ? node["question_id"] : "";
        problems.push({
          path: `section.${row.public_id}.components[${questionId}].props.maps`,
          scope: "component",
          severity: "error",
          message: `'${row.section_name}' has a Maps-enabled field with no job selected (validate/auction/autocomplete) — it does nothing at runtime. Pick a job or turn Maps off.`,
          fix_url: SECTION_MAPPING_LINK(row.public_id),
        });
      }
    }
  }
  return problems;
}

// F18 Vehicle database — the "Publish…" link and order checks (plan Section 3
// point 34, Q5). A Year question takes its years from the make the visitor
// picked in the Make question its "Make answer comes from" names; a Model
// question takes its models from that make and the year its "Year answer
// comes from" names. So, in each variant's page order (the Quote's shared
// first page first), the named Make / Year question must exist, be set to the
// right kind, and come on the same page or an earlier one. Every broken link
// is an ERROR row — publishing is blocked with a plain message and a link to
// the Section. Runs UNCONDITIONALLY (like the Maps escalation): it is a
// per-question content concern. Reads only Sections that mention the vehicle
// Source (a cheap LIKE pre-filter; the parse below decides), so a Quote with
// no vehicle question costs one small query and adds no row.
interface VehicleLinkRow {
  fvs_id: number;
  section_id: number;
  quote_id: number | null;
  page_id: number | null;
  public_id: string;
  section_name: string;
  content_json: string;
}

interface VehicleQuestionPlace extends VehicleQuestion {
  page: number;
  question_id: string;
  section_public_id: string;
  section_name: string;
}

const VEHICLE_KIND_LABEL: Record<VehicleQuestion["asks"], string> = { make: "Make", year: "Year", model: "Model" };

export async function computeVehicleLinkProblems(
  db: D1Database,
  quoteId: number,
  variantId: number,
): Promise<Problem[]> {
  try {
    return await vehicleLinkProblems(db, quoteId, variantId);
  } catch (err) {
    // A database without the page tables (a pre-0047 harness) has no vehicle
    // questions to check; never turn a read failure into a blocked publish.
    console.warn("[vehicles] publish link check skipped", err instanceof Error ? err.message : "unknown");
    return [];
  }
}

async function vehicleLinkProblems(db: D1Database, quoteId: number, variantId: number): Promise<Problem[]> {
  const result = await db
    .prepare(
      `SELECT fvs.id AS fvs_id, fvs.section_id AS section_id, fvs.quote_id AS quote_id, fvs.page_id AS page_id,
              s.public_id AS public_id, s.section_name AS section_name, s.content_json AS content_json
         FROM leadgen_funnel_variant_sections fvs
         JOIN leadgen_sections s ON s.id = fvs.section_id
         LEFT JOIN leadgen_funnel_pages p ON p.id = fvs.page_id
        WHERE (fvs.variant_id = ? OR fvs.quote_id = ?)
          AND s.status = 'active'
          AND s.content_json LIKE '%choice_source%vehicle%'
        ORDER BY (fvs.quote_id IS NULL) ASC, COALESCE(p.position, fvs.position) ASC, fvs.position ASC, fvs.id ASC`,
    )
    .bind(variantId, quoteId)
    .all<VehicleLinkRow>();
  const rows = result.results ?? [];
  if (rows.length === 0) return [];

  // Page index in the visitor's order: the shared first page is page 0; a
  // variant row joins its page (several slots on one page share it); a legacy
  // row with no page is its own page.
  const pageIndex = new Map<string, number>();
  const places: VehicleQuestionPlace[] = [];
  for (const row of rows) {
    const key = row.quote_id !== null ? "shared" : row.page_id !== null ? `p${row.page_id}` : `r${row.fvs_id}`;
    if (!pageIndex.has(key)) pageIndex.set(key, pageIndex.size);
    const page = pageIndex.get(key) ?? 0;
    const components = componentsOfContentJson(row.content_json);
    const nodes = (flattenComponents(components as LeadgenComponentNode[]) as unknown[]).filter(isRecord);
    for (const q of collectVehicleQuestions([components])) {
      const node = nodes.find((n) => n["internal_field"] === q.field);
      places.push({
        ...q,
        page,
        question_id: typeof node?.["question_id"] === "string" ? node["question_id"] : "",
        section_public_id: row.public_id,
        section_name: row.section_name,
      });
    }
  }
  if (places.length === 0) return [];

  const problems: Problem[] = [];
  const push = (q: VehicleQuestionPlace, key: "vehicle_make_field" | "vehicle_year_field" | "internal_field", message: string): void => {
    problems.push({
      path: `section.${q.section_public_id}.components[${q.question_id}].${key === "internal_field" ? key : `props.${key}`}`,
      scope: "component",
      severity: "error",
      message: `'${q.section_name}': ${message}`,
      fix_url: SECTION_EDIT_LINK(q.section_public_id),
    });
  };
  const defsOf = (field: string, asks: VehicleQuestion["asks"]): VehicleQuestionPlace[] =>
    places.filter((p) => p.field === field && p.asks === asks);

  // One link: "<kind> needs a <wants> question earlier in this funnel."
  const checkLink = (
    q: VehicleQuestionPlace,
    key: "vehicle_make_field" | "vehicle_year_field",
    field: string | null,
    wants: "make" | "year",
  ): VehicleQuestionPlace[] => {
    const kind = VEHICLE_KIND_LABEL[q.asks];
    const wantsLabel = VEHICLE_KIND_LABEL[wants];
    const label = wants === "make" ? "Make answer comes from" : "Year answer comes from";
    if (field === null) {
      push(q, key, `${kind} needs a ${wantsLabel} question earlier in this funnel. Set '${label}' on the ${kind} question.`);
      return [];
    }
    const defs = defsOf(field, wants);
    if (defs.length === 0) {
      push(
        q,
        key,
        `${kind} needs a ${wantsLabel} question earlier in this funnel. '${label}' names '${field}', but no question in this funnel is set to Vehicle database · ${wantsLabel} with that field.`,
      );
      return [];
    }
    const inOrder = defs.filter((d) => d.page <= q.page);
    if (inOrder.length === 0) {
      push(
        q,
        key,
        `${kind} needs a ${wantsLabel} question earlier in this funnel. The ${wantsLabel} question ('${field}') comes on a later page. Move it to the same page or an earlier one.`,
      );
      return [];
    }
    return inOrder;
  };

  for (const q of places) {
    if (q.asks === "make") continue;
    checkLink(q, "vehicle_make_field", q.make_field, "make");
    if (q.asks === "model") {
      const years = checkLink(q, "vehicle_year_field", q.year_field, "year");
      if (years.length > 0 && q.make_field !== null && !years.some((y) => y.make_field === q.make_field)) {
        const yearMake = years[0]?.make_field ?? "";
        push(
          q,
          "vehicle_year_field",
          `Model and its Year question must use the same Make question. Model uses '${q.make_field}', the Year question uses '${yearMake}'.`,
        );
      }
    }
  }

  // A Make question also saves the vehicle list version under
  // `${field}_snapshot`; another question in this funnel must not use that
  // name (answers from every page land in one set). Read only when needed.
  const makes = places.filter((p) => p.asks === "make");
  if (makes.length > 0) {
    const all = await db
      .prepare(
        `SELECT s.id AS section_id, s.content_json AS content_json
           FROM leadgen_funnel_variant_sections fvs
           JOIN leadgen_sections s ON s.id = fvs.section_id
          WHERE (fvs.variant_id = ? OR fvs.quote_id = ?) AND s.status = 'active'`,
      )
      .bind(variantId, quoteId)
      .all<{ section_id: number; content_json: string }>();
    const fields = new Set<string>();
    const seenSections = new Set<number>();
    for (const r of all.results ?? []) {
      if (seenSections.has(r.section_id)) continue;
      seenSections.add(r.section_id);
      const comps = componentsOfContentJson(r.content_json);
      for (const node of flattenComponents(comps as LeadgenComponentNode[]) as unknown[]) {
        if (isRecord(node) && typeof node["internal_field"] === "string") fields.add(node["internal_field"]);
      }
    }
    const reported = new Set<string>();
    for (const m of makes) {
      const snap = vehicleSnapshotFieldOf(m.field);
      if (fields.has(snap) && !reported.has(m.field)) {
        reported.add(m.field);
        push(
          m,
          "internal_field",
          `this Make question saves the vehicle list version under '${snap}', but another question in this funnel already uses that name. Rename one of them.`,
        );
      }
    }
  }
  return problems;
}

// Variant-level rows: maps_no_job escalation (UNCONDITIONAL, §9.3) · overrides
// schema (error, per-variant message) · contrast lint (warning) · and — when
// the funnel HAS a configured frame (§14.4) — the per-section chrome
// (error/warning per compat, C2) · local progress/back · duplicate Continue ·
// missing headline · legacy-hex rows.
async function computeVariantV25Problems(
  db: D1Database,
  quote: LeadgenQuoteRow,
  funnel: LeadgenFunnelRow,
  state: FunnelV25State,
  variant: LeadgenFunnelVariantRow,
  cache?: KVNamespace,
): Promise<Problem[]> {
  const problems: Problem[] = [];
  // F18: the Vehicle database link / order checks run beside the Maps
  // escalation (independent reads, overlapped), rows in a fixed order.
  const [mapsProblems, vehicleProblems, frameSections] = await Promise.all([
    computeMapsNoJobProblems(db, variant),
    computeVehicleLinkProblems(db, quote.id, variant.id),
    state.frameConfigured ? readVariantSections(db, variant.id).then(async (refs) => ({
      refs, rows: await readSectionContentRows(db, refs.filter((r) => r.status === "active").map((r) => r.section_id)),
    })) : null,
  ]);
  problems.push(...mapsProblems, ...vehicleProblems);
  // §10/S5.1: the route_funnel_variant save-time conflict-flag row
  // (computeRoutingRuleConflictProblems) was removed — its own rule_type
  // filter always emptied (that rule_type was migrated out of
  // leadgen_funnel_rules by M3), so it had been a silent, permanent no-op.
  const fixQuote = QUOTE_BUILDER_LINK(quote.public_id);

  // --- variant frame_overrides_json invalid (row 3, error — per-variant) ----
  let overridesTheme: VariantThemeOverrides | null = null;
  const overridesRaw = variant.frame_overrides_json;
  if (typeof overridesRaw === "string" && overridesRaw.trim() !== "") {
    const parsed = parseJsonColumn(overridesRaw);
    if (!isRecord(parsed)) {
      problems.push({
        path: "frame",
        scope: "frame",
        severity: "error",
        message: `Variant '${variant.variant_label}' has unreadable funnel-layout overrides — re-save its overrides in the Funnel Builder.`,
        fix_url: fixQuote,
      });
    } else {
      const { theme: themePart, ...frameParts } = parsed;
      const validation = validateFrameConfig(frameParts);
      for (const p of validation.problems) {
        problems.push({
          ...p,
          message: `Variant '${variant.variant_label}': ${p.message}`,
          fix_url: fixQuote,
        });
      }
      if (themePart !== undefined) {
        if (!isRecord(themePart)) {
          problems.push({
            path: "theme",
            scope: "theme",
            severity: "error",
            message: `Variant '${variant.variant_label}': the theme overrides must be a group of palette colours.`,
            fix_url: fixQuote,
          });
        } else {
          const tv = validateTheme(themePart);
          for (const p of tv.problems) {
            problems.push({
              ...p,
              message: `Variant '${variant.variant_label}': ${p.message}`,
              fix_url: fixQuote,
            });
          }
          const palette = themePart["palette"];
          if (tv.theme !== null && isRecord(palette)) {
            overridesTheme = { palette: palette as VariantThemeOverrides["palette"] };
          }
        }
      }
    }
  }

  // --- contrast lint (row 11, warning — 09 §9.3 role pairs, resolved through
  // the REAL resolveTokens pipeline for THIS variant's base design). Gated on
  // v2.5 theme data existing (funnel theme or variant palette overrides).
  const savedTheme = await savedThemeOf(cache, parseJsonColumn(funnel.theme_json), parseJsonColumn(overridesRaw));
  if (state.theme !== null || overridesTheme !== null || savedTheme !== null) {
    const design = getFunnelDesign(variant.funnel_design_id);
    const tokens = resolveTokens(design, state.theme, overridesTheme, savedTheme);
    const pairs: Array<[fg: FunnelTokenRole, bg: FunnelTokenRole, label: string]> = [
      ["button_primary_text", "button_primary_bg", "Button text on the button background"],
      ["text_primary", "page_background", "Text on the page background"],
    ];
    for (const [fg, bg, label] of pairs) {
      const verdict = contrastRatioAA(tokens.roles[fg], tokens.roles[bg]);
      if (verdict !== null && !verdict.passes) {
        problems.push({
          path: `theme.palette.${bg}`,
          scope: "theme",
          severity: "warning",
          message: `${label} (${fg} on ${bg}) is ${verdict.ratio}:1 — below the WCAG AA ${WCAG_AA_MIN_CONTRAST}:1 minimum.`,
          fix_url: fixQuote,
        });
      }
    }
    // OWNER 2026-09-28 — an accent too pale to carry the winner card's button
    // text is not painted on that card (theme.ts applyAccentRole); the
    // operator who picked it is told where it did not land, and why.
    const winner = winnerCardAccentVerdict(
      tokens.roles.accent,
      tokens.design.banner.ctaColor,
      tokens.design.banner.recommendedBg,
    );
    if (!winner.readable) {
      // Name the accent the way the operator picked it: a role alias
      // ("brand_primary") is shown with the colour it resolved to.
      const authored = overridesTheme?.palette?.accent ?? state.theme?.palette?.accent;
      const resolved = tokens.roles.accent;
      const named = typeof authored === "string" && !authored.startsWith("#") ? `${authored} (${resolved})` : resolved;
      problems.push({
        path: "theme.palette.accent",
        scope: "theme",
        severity: "warning",
        message:
          `Accent ${named} is too pale for the winner card: its button text would be ` +
          `${winner.ratio}:1 on it (needs ${WINNER_CARD_MIN_CONTRAST}:1). The winner card keeps the ` +
          `design's orange button and border; the category label and logo accent still use ${named}.`,
        fix_url: fixQuote,
      });
    }
  }

  // --- section rows — ONLY when the funnel has a configured frame (§14.4:
  // every new check is conditional on the new data existing; with a NULL
  // frame, chrome-in-section stays the save-time warning it is today).
  if (frameSections === null) return problems;

  const { refs: orderedRefs, rows: sectionRows } = frameSections;
  for (let i = 0; i < orderedRefs.length; i++) {
    const ref = orderedRefs[i];
    if (ref === undefined || ref.status !== "active") continue;
    const row = sectionRows.get(ref.section_id) ?? null;
    if (row === null) continue;
    const slide = i + 1;
    const fixSection = SECTION_EDIT_LINK(row.public_id);
    const nodes = allContentNodes(row.content_json);

    // rows 5/6 — frame-scope components (C2): error by default, warning under
    // the per-funnel Advanced legacy override.
    const chromeTypes = [
      ...new Set(
        nodes.map((n) => n["type"]).filter(isFrameScopeType) as string[],
      ),
    ];
    if (chromeTypes.length > 0) {
      problems.push(
        state.allowSectionChrome
          ? {
              path: `section.${row.public_id}.content`,
              scope: "section",
              severity: "warning",
              message: `Legacy override is ON for this funnel: section ${slide} '${row.section_name}' keeps its own page chrome (${chromeTypes.join(", ")}) — it may appear twice.`,
              fix_url: fixSection,
            }
          : {
              path: `section.${row.public_id}.content`,
              scope: "section",
              severity: "error",
              // §14.1 copy pattern in full — the remedy names the Section
              // Builder's [Move to funnel layout] action (message text only;
              // fix_url stays the [Edit Section] section-edit deep link).
              // P8-4 F-3 (ADJ-P8-16, contract §6 M9): this copy used to say
              // "Slide" on the claim it was Quote-Builder-only vocabulary
              // exempt from the C6 "no slide anywhere" lint (never on a
              // Section-Builder page). That exemption is REVOKED: the product
              // has no slides on ANY surface, so the sentence now says
              // "section" like every other row in this function. U15 fix-round
              // (2026-07-15): the bracketed button-name reference still must
              // match ui-section-studio.ts's renamed "Move to funnel layout"
              // button verbatim — this message must keep pointing at a button
              // that exists.
              message: `Section ${slide} '${row.section_name}' contains funnel-layout elements (${chromeTypes.join(", ")}) that would render twice on the live page. Remove them ([Move to funnel layout] in the Section Builder) or enable the legacy override under Advanced.`,
              fix_url: fixSection,
            },
      );
    }

    // row 8 — Section-local progress/back (11 §11.1 Advanced escapes).
    if (nodes.some((n) => n["type"] === "ProgressBar" || n["type"] === "StepIndicator")) {
      problems.push({
        path: `section.${row.public_id}.progress`,
        scope: "section",
        severity: "warning",
        message: `Section ${slide} '${row.section_name}' renders its own progress indicator — the funnel layout already shows progress on every section.`,
        fix_url: fixSection,
      });
    }
    if (nodes.some((n) => n["type"] === "BackButton")) {
      problems.push({
        path: `section.${row.public_id}.back`,
        scope: "section",
        severity: "warning",
        message: `Section ${slide} '${row.section_name}' renders its own back link — the funnel layout already shows back navigation.`,
        fix_url: fixSection,
      });
    }

    // row 7 — duplicate plain Continue buttons (11 §11.5 duplicate_continue).
    const continueCount = nodes.filter((node) => {
      if (node["type"] !== "ContinueButton") return false;
      const dyn = isRecord(node["props"]) ? node["props"]["dyn"] : undefined;
      return !isRecord(dyn) || Object.keys(dyn).length === 0;
    }).length;
    if (continueCount > 1) {
      problems.push({
        path: `section.${row.public_id}.continue`,
        scope: "section",
        severity: "warning",
        message: `Section ${slide} has more than one Continue button — only the first is shown.`,
        fix_url: fixSection,
      });
    }

    // row 9 — bound headline missing AND no visible headline node.
    const hasBoundHeadline = nodes.some((n) => n["bind"] === "section_headline");
    const hasVisibleHeadline = nodes.some(
      (n) =>
        n["type"] === "QuestionHeadline" &&
        (n["bind"] === "section_headline" ||
          (isRecord(n["props"]) &&
            typeof n["props"]["text"] === "string" &&
            n["props"]["text"].trim() !== "")),
    ) ||
      // R7-041: a Text part set to Heading is the question's headline on many dynamic screens (seven on the walk funnel).
      nodes.some(
        (n) =>
          n["type"] === "TextBlock" &&
          isRecord(n["props"]) &&
          n["props"]["role"] === "heading" &&
          typeof n["props"]["text"] === "string" &&
          n["props"]["text"].trim() !== "",
      );
    if (!hasBoundHeadline && !hasVisibleHeadline) {
      problems.push({
        path: `section.${row.public_id}.headline`,
        scope: "section",
        severity: "warning",
        message: `Section ${slide} shows no question headline.`,
        fix_url: fixSection,
      });
    }

    // row 10 — legacy hex literals in overrides (count + convert prompt).
    const hexCount = countLegacyHexOverrides(row, nodes);
    if (hexCount > 0) {
      problems.push({
        path: `section.${row.public_id}.design_overrides`,
        scope: "section",
        severity: "warning",
        message: `Section ${slide} uses ${hexCount} custom ${hexCount === 1 ? "color" : "colors"} — convert to theme colors.`,
        fix_url: fixSection,
      });
    }
  }

  return problems;
}

// Store the advisory per-variant verdict (variant-save leg — fail-open: KV
// hiccups never break the save; the activation gate recomputes regardless).
async function storeVariantPreflight(
  c: AdminContext,
  variant: LeadgenFunnelVariantRow,
  quote: LeadgenQuoteRow,
  persist = true,
): Promise<QuoteActivationPreflight> {
  const blocks = await computeVariantPreflightBlocks(c.env.DB, variant, createDynamicFieldLookup(c.env.DB, quote.id));
  const funnel = await c.env.DB.prepare("SELECT * FROM leadgen_funnels WHERE id = ? LIMIT 1")
    .bind(variant.funnel_id)
    .first<LeadgenFunnelRow>();
  // v2.5 14 §14.1: the advisory verdict carries the additive problems too
  // (site-agnostic here — the site-logo row is the activation PUT's leg).
  let problems: Problem[] = [];
  if (funnel !== null) {
    // M5: both variant and funnel are in scope here — the full precedence
    // order applies (a variant-level saved template wins over the funnel's).
    const savedFrameDefaults = await loadSavedFrameTemplateDefaults(
      c.env.DB,
      variant.frame_template_id ?? funnel.frame_template_id,
      quote.public_id,
    );
    const funnelState = readFunnelV25State(funnel, savedFrameDefaults);
    // #27: the same auction-path rows the activation gate computes, so this
    // advisory verdict never reads "Ready" while the PUT would 409. Best effort
    // here (a save never fails on it); the activation gate stays fail-closed.
    const sharedPagesPromise = loadSharedPages(c.env.DB, quote.id).catch((err: unknown) => {
      console.warn("leadgen preflight: shared first page skipped", quote.public_id, String(err));
      return [] as ResolvedFunnelPage[];
    });
    const [funnelProblems, variantProblems, pathProblems] = await Promise.all([
      computeFunnelV25Problems(c.env.DB, quote, funnel, funnelState, null),
      computeVariantV25Problems(c.env.DB, quote, funnel, funnelState, variant, c.env.CACHE),
      readActiveFunnelVariants(c.env.DB, funnel.id)
        .then((active) => auctionPathProblems(c.env.DB, quote, funnel, variant, sharedPagesPromise, active.length))
        .catch((err: unknown) => {
          console.warn("leadgen preflight: auction path check skipped", variant.public_id, String(err));
          return [] as Problem[];
        }),
    ]);
    problems = [...funnelProblems, ...variantProblems, ...pathProblems];
  }
  // S0-B1 fix: the rework activation checks (default funnel / shared page /
  // per-funnel sections / enabled-rule targets / §4.3-13 uniqueness) are
  // QUOTE-level and ALWAYS ride the real activation-PUT gate's verdict
  // (computeQuoteActivationPreflight below always includes them). This
  // advisory copy omitted them, so a variant save's re-rendered preflight
  // panel could flip to a false "Ready to activate — all preflight checks
  // pass" while the quote was still hard-blocked by one of these checks —
  // the activation PUT would then 409 with no reason the operator had just
  // seen surfaced. Quote-level, so unconditional (not gated on `funnel`).
  problems = [...problems, ...(await computeReworkActivationProblems(c.env.DB, quote, c.env.CACHE))];
  const preflight: QuoteActivationPreflight = {
    ok: blocks.length === 0,
    quote_id: quote.public_id,
    funnel_id: funnel?.public_id ?? "",
    funnel_variant_id: variant.public_id,
    blocks,
    computed_at: Date.now(),
    problems,
  };
  if (!persist) return preflight;
  try {
    await c.env.CACHE.put(preflightKvKey(variant.public_id), JSON.stringify(preflight));
  } catch {
    /* advisory store is fail-open */
  }
  return preflight;
}

export async function putActivationHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const siteId = (c.req.param("site_id") ?? "").trim();
  if (siteId === "") return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};

  const enabled = asToggle(body["enabled"]) ?? true;
  // quote-status-labels (D2, 2 Dec 2026): an archived quote can't be turned on
  // for a site (it would serve while listed as archived). Turning off stays open.
  if (enabled && quote.status === "archived") {
    return c.json(
      { error: `${quote.quote_name} is archived. Reactivate it first (Funnels list → ⋮ → Reactivate), then turn it on.` },
      409,
    );
  }
  const slug = body["slug"] === undefined ? null : trimmedString(body["slug"]);
  const siteRows = await readSiteQuotesForSite(c.env.DB, siteId);
  const existingForQuote = siteRows.find((r) => r.quote_id === quote.id) ?? null;
  // R7-262: /lg/dyn/* is the visitor API (runtime-routes.ts mounts it before /lg/:quote_slug), so a funnel at
  // /lg/dyn never opens. Refused only when a save adds it: a funnel that already has it stays editable.
  if (slug?.toLowerCase() === "dyn" && existingForQuote?.slug !== "dyn") {
    return c.json({ error: "The address \u201cdyn\u201d is reserved. Choose another one." }, 400);
  }
  // §28 cache-key safety: the slug is a SEGMENT of the lg-shell: cache key
  // (lg-shell:{site}:{slug}:{funnel}:…), so it MUST be URL-safe and colon-free —
  // a ':' (or other metachar) would misalign the funnel-narrowed invalidation
  // split (invalidate.ts) and could over-/under-delete a funnel's shells. Reject
  // anything but a standard slug: lowercase alphanumerics + hyphens.
  if (slug !== null && slug !== "" && !/^[a-z0-9-]+$/.test(slug)) {
    return c.json(
      { error: "invalid slug", fields: { slug: "must be lowercase letters, digits, and hyphens (/^[a-z0-9-]+$/)" } },
      400,
    );
  }
  const overridesProvided = body["settings_overrides_json"] !== undefined || body["settings_overrides"] !== undefined;
  const overridesInput = overridesProvided
    ? jsonStringOrNull(body["settings_overrides_json"] ?? body["settings_overrides"])
    : null;

  // §17.1 validation via the Stage-A engine: at most ONE enabled root (NULL
  // slug) per site; UNIQUE(site_id, quote_id) (self = the row being updated);
  // UNIQUE(site_id, slug). A second enabled root while one is enabled errors.
  const existingRows: ActivationRowInput[] = siteRows.map((r) => ({
    id: r.id, site_id: r.site_id, quote_id: r.quote_id, enabled: r.enabled, slug: r.slug,
  }));
  const newRow: ActivationRowInput = {
    id: existingForQuote?.id ?? null,
    site_id: siteId,
    quote_id: quote.id,
    enabled,
    slug,
  };
  // INT-F12a ("The editor never writes a value you did not change"): an absent
  // overrides key keeps the stored overrides.
  const overrides = overridesProvided ? overridesInput : existingForQuote?.settings_overrides_json ?? null;
  // INT-F12a (owner: "saving without a change never changes a live page"): a
  // re-save of the stored link writes nothing and purges nothing. The blocking
  // verdict below is unchanged (the standing ruling: a keyless Checkout blocks).
  const unchangedLink = existingForQuote !== null && !!existingForQuote.enabled === enabled &&
    (existingForQuote.slug ?? null) === slug && (existingForQuote.settings_overrides_json ?? null) === overrides;
  if (unchangedLink && existingForQuote !== null) {
    const [preflight, domainRow] = await Promise.all([
      computeQuoteActivationPreflight(c.env.DB, quote, Date.now(), { site_id: siteId, cache: c.env.CACHE, live: !!existingForQuote.enabled }),
      c.env.DB.prepare("SELECT domain FROM sites WHERE id = ? LIMIT 1").bind(siteId)
        .first<{ domain: string | null }>().catch(() => null),
    ]);
    if (enabled && (!preflight.ok || preflight.problems.some((p) => p.severity === "error"))) {
      return c.json({ ...activationBlockedReport(preflight), problems: preflight.problems }, 409);
    }
    c.header("ETag", await recordTag(activationRecord(existingForQuote)));
    return c.json({
      ...siteQuoteRowToApi(existingForQuote),
      preview_url: previewUrl(domainRow?.domain ?? null, existingForQuote.slug),
      activation_preflight: preflight,
    });
  }
  // A Save from a window that shows an older state never replaces the newer one. Without If-Match: as before.
  const guarded = await guardRecord(c, activationRecord(existingForQuote));
  if (guarded instanceof Response) return guarded;
  const verdict = validateActivation(existingRows, newRow);
  if (!verdict.ok) {
    const fields: FieldErrors = {};
    for (const e of verdict.errors) fields[e.code] = e.message;
    return c.json({ error: "Validation failed", fields }, 400);
  }

  // R5 (05 §5.2): ENABLING a quote on a site HARD-BLOCKS with the normative
  // 409 report while any preflight block exists (incomplete/orphaned/invalid
  // mappings, unmapped required provider fields, missing schema version,
  // missing dependency fields, invalid auction config, §5.1-ineligible
  // participating dynamic Offers). Disabling is never blocked. The verdict is
  // RECOMPUTED here — the stored variant-save copy is advisory only.
  // v2.5 14 §14.1/§14.2 (C2 LIVE, Phase D): error-severity problems join the
  // blocking decision ADDITIVELY — the 409 fires on (existing blocks) OR (any
  // error-severity problem: schema-invalid frame/theme/overrides, missing
  // trust-logo alt, chrome-in-section under a configured frame with
  // compat.allow_section_chrome=false). Warnings NEVER block. The 409 body is
  // the EXACT historical normative report (activationBlockedReport, byte-shape
  // pinned) + the additive `problems` key. §14.4 stays: a legacy Quote (NULL
  // frame/theme) yields zero problems, so its gate inputs are unchanged. The
  // site rides in so the §14.1 site-logo warning can resolve THIS site's
  // branding.
  const preflight = await computeQuoteActivationPreflight(c.env.DB, quote, Date.now(), {
    site_id: siteId,
    cache: c.env.CACHE,
    live: !!existingForQuote?.enabled,
  });
  const hasBlockingProblems = preflight.problems.some((p) => p.severity === "error");
  if (enabled && (!preflight.ok || hasBlockingProblems)) {
    return c.json({ ...activationBlockedReport(preflight), problems: preflight.problems }, 409);
  }

  // Another window may have written since the read above: then nothing is stored.
  const row = existingForQuote === null
    ? await c.env.DB.prepare(
      `INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug, settings_overrides_json)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT(site_id, quote_id) DO NOTHING RETURNING *`,
    )
      .bind(siteId, quote.id, enabled ? 1 : 0, slug, overrides)
      .first<LeadgenSiteQuoteRow>()
    : await c.env.DB.prepare(
      // Both dates move with every change: activationRecord's tag from before never comes back. created_at stays one
      // less, but equal for a link that was never on: publishStateOf reads "was on once" from the two.
      `UPDATE leadgen_site_quotes SET enabled = ?1, slug = ?2, settings_overrides_json = ?3,
         updated_at = MAX(updated_at + CASE WHEN enabled = 1 OR ?1 = 1 OR updated_at > created_at THEN 2 ELSE 1 END, unixepoch()),
         created_at = CASE WHEN enabled = 1 OR ?1 = 1 OR updated_at > created_at THEN MAX(updated_at + 2, unixepoch()) - 1
           ELSE MAX(updated_at + 1, unixepoch()) END
       WHERE id = ?4${guarded ? " AND enabled = ?5 AND slug IS ?6 AND settings_overrides_json IS ?7 AND (enabled = 1 OR updated_at = ?8) AND created_at = ?9" : ""} RETURNING *`,
    )
      .bind(enabled ? 1 : 0, slug, overrides, existingForQuote.id, ...(guarded
        ? [existingForQuote.enabled, existingForQuote.slug, existingForQuote.settings_overrides_json, existingForQuote.updated_at, existingForQuote.created_at] : []))
      .first<LeadgenSiteQuoteRow>();
  if (!row) return staleRecord(c);

  // Invalidate the committed activation even if a later response read fails.
  await invalidateOnQuoteActivation(c.env, siteId, quote.public_id, executionContext(c));
  const domainRow = await c.env.DB.prepare("SELECT domain FROM sites WHERE id = ? LIMIT 1")
    .bind(siteId)
    .first<{ domain: string | null }>()
    .catch(() => null);
  // Additive (§5.2 — the Phase-2 preflight panel reads it): the recomputed
  // verdict rides the success response (PASS state = ok:true, blocks:[]).
  c.header("ETag", await recordTag(activationRecord(row)));
  return c.json({
    ...siteQuoteRowToApi(row),
    preview_url: previewUrl(domainRow?.domain ?? null, row.slug),
    activation_preflight: preflight,
  });
}

export async function deleteActivationHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const siteId = (c.req.param("site_id") ?? "").trim();
  if (siteId === "") return c.json({ error: "Not Found" }, 404);

  // Deactivate (reversible §9.6): flip enabled → 0, do NOT hard-delete the row.
  const existing = await c.env.DB.prepare(
    "SELECT * FROM leadgen_site_quotes WHERE site_id = ? AND quote_id = ? LIMIT 1",
  )
    .bind(siteId, quote.id)
    .first<LeadgenSiteQuoteRow>();
  // One sent before the row last changed is refused, here and in the write itself. Without If-Match: as before.
  const guarded = await guardRecord(c, activationRecord(existing));
  if (guarded instanceof Response) return guarded;
  // The date moves even for a link that is off already, and a site without a row gets one: a Save still on its way no
  // longer fits. Switched off, created_at moves too and stays one less: activationRecord's tag from before never comes
  // back. A link that was never on moves both alike: publishStateOf reads "was on once" from the two.
  const off = `enabled = 0, updated_at = MAX(updated_at + CASE WHEN enabled = 1 THEN 2 ELSE 1 END, unixepoch()),
    created_at = CASE WHEN enabled = 1 THEN MAX(updated_at + 2, unixepoch()) - 1
      WHEN updated_at <= created_at THEN MAX(updated_at + 1, unixepoch()) ELSE created_at END`;
  const update = () => c.env.DB.prepare(`UPDATE leadgen_site_quotes SET ${off} WHERE site_id = ? AND quote_id = ?${guarded
    ? " AND enabled = ? AND slug IS ? AND settings_overrides_json IS ? AND (enabled = 1 OR updated_at = ?) AND created_at = ?" : ""} RETURNING *`)
    .bind(siteId, quote.id, ...(guarded && existing
      ? [existing.enabled, existing.slug, existing.settings_overrides_json, existing.updated_at, existing.created_at] : []))
    .first<LeadgenSiteQuoteRow>();
  const insert = () => c.env.DB.prepare(
    `INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) SELECT id, ?, 0 FROM sites WHERE id = ?
     ON CONFLICT(site_id, quote_id) DO ${guarded ? "NOTHING" : `UPDATE SET ${off}`} RETURNING *`,
  )
    .bind(quote.id, siteId)
    .first<LeadgenSiteQuoteRow>();
  const switched = guarded ? await (existing ? update() : insert()) : await update() ?? await insert();
  if (!switched) {
    return guarded && (existing || await c.env.DB.prepare("SELECT 1 FROM sites WHERE id = ?").bind(siteId).first())
      ? staleRecord(c) : c.json({ error: "Not Found" }, 404);
  }
  // §28: deactivation changes whether the slug serves — the cached shell would
  // otherwise linger until TTL. Purge the previously live quote on this site.
  await invalidateOnQuoteActivation(c.env, siteId, quote.public_id, executionContext(c));
  if (guarded) c.header("ETag", await recordTag(activationRecord(switched)));
  return c.json({ ok: true, site_id: siteId, quote_id: quote.public_id, enabled: false });
}

// ---------------------------------------------------------------------------
// A/B experiments — the P8 SEAM. Create the leadgen_funnel_ab_tests row +
// flip draft→running→stopped (guarded by uq_leadgen_abtest_running). The §16.2
// traffic allocation (traffic_allocation_bp buckets, session assignment, the %
// UI, the 100k-session distribution) is NOT implemented here — it ships in P8.
//
// Conductor extension round 2 (P1 regression fix) — design decision for "a
// test's creation must yield a RUNNING test with coherent arms" (§4.3-10):
// chose "validate arms exist" (the file's existing draft→running Σ==10000 gate
// at startExperimentHandler below) over "createAbTest atomically forks the 2nd
// arm itself". Rationale: the ab_tests table's OWN semantics are already an
// explicit draft→running→stopped state machine with `start` as the dedicated,
// separate transition that owns Σ-gating + the revision bump (§16.2 line 35);
// collapsing create+fork+start into one call would duplicate/bypass that
// existing machinery rather than compose with it. No code change was needed
// here or in startExperimentHandler: a fresh funnel's single active variant is
// ALREADY at bp=10000 (Σ trivially satisfied), so `start` can run immediately
// on a 1-arm test — the REAL fix is forkVariantHandler's new arm-bootstrap
// branch (below in this file), reachable ONLY once a test is running. The full
// HTTP flow is: create (draft, 1 arm) → start (running, 1 arm, Σ=10000
// trivially) → fork the running variant (NOW ALLOWED — creates the 2nd arm,
// auto-rebalances BOTH to 5000/5000, bumps the test's revision for a clean
// re-bucket) → 2 active variants, equal Σ=10000 arms, §4.3-10-valid.
// ---------------------------------------------------------------------------

async function createAbTest(c: AdminContext, funnel: LeadgenFunnelRow, body: Record<string, unknown>): Promise<Response> {
  const name = trimmedString(body["name"]) ?? `${funnel.funnel_name} A/B`;
  const publicId = mintPublicId("funnel_ab_test");
  await c.env.DB.prepare(
    "INSERT INTO leadgen_funnel_ab_tests (public_id, funnel_id, name, revision, status) VALUES (?, ?, ?, 1, 'draft')",
  )
    .bind(publicId, funnel.id, name)
    .run();
  await leadgenPublicChange(c.env, executionContext(c), { quoteIds: [funnel.quote_id], reason: "leadgen.experiment.create" });
  const row = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_ab_tests WHERE public_id = ? LIMIT 1")
    .bind(publicId)
    .first<LeadgenFunnelAbTestRow>();
  if (!row) return c.json({ error: "Insert failed" }, 500);
  // §16.2: a fresh funnel's single active variant is already at bp=10000 (Σ
  // trivially satisfied) — start immediately, then fork the running variant to
  // bootstrap the 2nd arm (auto-rebalances to equal Σ==10000, §4.3-10).
  return c.json(
    {
      ...abTestRowToApi(row),
      allocation_note:
        "the single active variant is already at Σ=10000 — start the test, then fork it to bootstrap a 2nd equal arm",
    },
    201,
  );
}

export async function createQuoteExperimentHandler(c: AdminContext): Promise<Response> {
  const quote = await resolveQuoteRow(c.env.DB, c.req.param("id") ?? "");
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  const funnel = await pickFunnelForNewVariant(c.env.DB, quote, body);
  if (funnel === null) return c.json({ error: "Validation failed", fields: { funnel_id: "Add a funnel to the board before creating an A/B test" } }, 400);
  if ("error" in funnel) return c.json({ error: "Validation failed", fields: { funnel_id: funnel.error } }, 400);
  return createAbTest(c, funnel, body);
}

export async function createFunnelExperimentHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const body = (await readJsonBody(c)) ?? {};
  return createAbTest(c, funnel, body);
}

const SHARES_NOT_100 = "The shares must add up to 100 %.";

// PUT /funnels/:id/traffic { shares: { <version public id>: bp } }: the split of a funnel in ONE write. A running test keeps
// running: its revision goes up in the same batch, so visitors are re-bucketed cleanly (§16.2) and a page closed half way
// never leaves the test stopped or half changed.
export async function putFunnelTrafficHandler(c: AdminContext): Promise<Response> {
  const funnel = await resolveFunnelRow(c.env.DB, c.req.param("id") ?? "");
  if (funnel === null) return c.json({ error: "Not Found" }, 404);
  const shares = (await readJsonBody(c))?.["shares"];
  const { results: versions } = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY variant_label ASC, id ASC")
    .bind(funnel.id).all<LeadgenFunnelVariantRow>();
  const refuse = (message: string) => c.json({ error: "Validation failed", fields: { traffic_allocation_bp: message } }, 400);
  if (!isRecord(shares) || Object.keys(shares).length === 0) return refuse("Send the share of each version.");
  const running = await c.env.DB.prepare("SELECT id, revision FROM leadgen_funnel_ab_tests WHERE funnel_id = ? AND status = 'running' LIMIT 1")
    .bind(funnel.id).first<{ id: number; revision: number }>();
  const before = storedShares(versions, running);
  // Shares that are stored already (a press after a lost answer) need no tag; any other needs the shares this window saw.
  const same = Object.entries(shares).every(([id, bp]) => versions.some((v) => v.public_id === id && v.traffic_allocation_bp === bp));
  const guarded = same ? false : await guardRecord(c, before);
  if (guarded instanceof Response) return guarded;
  if (Object.keys(shares).some((id) => !versions.some((v) => v.public_id === id))) return refuse("These versions are not all in this funnel. Reload the page and try again.");
  if (Object.values(shares).some((bp) => typeof bp !== "number" || !Number.isInteger(bp) || bp < 0 || bp > 10000)) return refuse("Each share must be between 0 and 100 %.");
  const next = versions.map((v) => ({ ...v, traffic_allocation_bp: (shares[v.public_id] as number | undefined) ?? v.traffic_allocation_bp }));
  if (running) {
    if (!validateAbAllocations(next.filter((v) => v.status === "active")).ok) return refuse(SHARES_NOT_100);
  }
  const changed = next.filter((v, i) => v.traffic_allocation_bp !== versions[i]!.traffic_allocation_bp);
  if (changed.length > 0) {
    // The sum is checked once more inside the batch (no revision = the whole batch fails): a test started in another window
    // meanwhile never runs on shares that miss 100 %.
    const missed = await c.env.DB.batch([
      // Another window stored other shares since they were read: no share, so the whole batch fails.
      ...(guarded ? [c.env.DB.prepare(`UPDATE leadgen_funnel_variants SET traffic_allocation_bp = NULL WHERE funnel_id = ?1 AND ${STORED_SHARES} <> ?2`).bind(funnel.id, before)] : []),
      ...changed.map((v) => c.env.DB.prepare("UPDATE leadgen_funnel_variants SET traffic_allocation_bp = ? WHERE id = ?").bind(v.traffic_allocation_bp, v.id)),
      c.env.DB.prepare("UPDATE leadgen_funnel_ab_tests SET started_at = unixepoch(), revision = CASE WHEN (SELECT SUM(traffic_allocation_bp) FROM leadgen_funnel_variants WHERE funnel_id = ?1 AND status = 'active') = 10000 THEN revision + 1 END WHERE funnel_id = ?1 AND status = 'running'").bind(funnel.id),
    ]).then(() => false, (error: unknown) => {
      if (guarded && /NOT NULL constraint failed: leadgen_funnel_variants\.traffic_allocation_bp\b/.test(String(error))) return staleRecord(c);
      if (/NOT NULL constraint failed: leadgen_funnel_ab_tests\.revision\b/.test(String(error))) return true;
      throw error;
    });
    if (missed instanceof Response) return missed;
    if (missed) return refuse(SHARES_NOT_100);
    await leadgenPublicChange(c.env, executionContext(c), { funnelIds: [funnel.id], reason: "leadgen.experiment.shares" });
  }
  const test = await c.env.DB.prepare("SELECT id, revision FROM leadgen_funnel_ab_tests WHERE funnel_id = ? AND status = 'running' LIMIT 1")
    .bind(funnel.id).first<{ id: number; revision: number }>();
  // The tag is that of the shares written, never of a second read.
  const after = running && { id: running.id, revision: running.revision + (changed.length > 0 ? 1 : 0) };
  return c.json({ ok: true, running_revision: test?.revision ?? null,
    ...(c.req.header("If-Match") !== undefined && { shares_tag: await recordTag(storedShares(next, after)) }) });
}

export async function startExperimentHandler(c: AdminContext): Promise<Response> {
  const test = await resolveAbTestRow(c.env.DB, c.req.param("id") ?? "");
  if (test === null) return c.json({ error: "Not Found" }, 404);
  if (test.status === "running") return c.json({ error: "experiment is already running" }, 400);
  // uq_leadgen_abtest_running: at most one running test per funnel.
  const running = await c.env.DB.prepare(
    "SELECT id FROM leadgen_funnel_ab_tests WHERE funnel_id = ? AND status = 'running' AND id != ? LIMIT 1",
  )
    .bind(test.funnel_id, test.id)
    .first<{ id: number }>();
  if (running) return c.json({ error: "another experiment is already running on this funnel (stop it first)" }, 400);

  // §16.2 Σ==10000 gate — a test CANNOT start unless its arms' traffic_allocation_bp
  // sum to exactly 10000 (a running test must allocate 100% of traffic). Arms are
  // the funnel's active variants (the exact set the runtime resolver buckets over).
  const arms = await readActiveFunnelVariants(c.env.DB, test.funnel_id);
  const verdict = validateAbAllocations(arms);
  if (!verdict.ok) {
    return c.json(
      {
        error: "Validation failed",
        fields: { traffic_allocation_bp: verdict.errors.map((e) => e.message).join("; ") },
      },
      400,
    );
  }

  // Starting bumps the revision (§16.2: the revision is part of the ab-hash input,
  // so a fresh run cleanly re-buckets every session) + stamps started_at.
  // Both checks again in the write itself: another window may have stored other shares, or started a test, since they were read.
  const started = await c.env.DB.prepare(`UPDATE leadgen_funnel_ab_tests SET status = 'running', started_at = unixepoch(), revision = revision + 1
      WHERE id = ?1 AND (SELECT SUM(traffic_allocation_bp) FROM leadgen_funnel_variants WHERE funnel_id = ?2 AND status = 'active') = 10000
        AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests WHERE funnel_id = ?2 AND status = 'running')`)
    .bind(test.id, test.funnel_id)
    .run();
  if (!started.meta.changes) {
    return await getRunningAbTest(c.env.DB, test.funnel_id)
      ? c.json({ error: "A test was started on this funnel in another window. Reload the page." }, 409)
      : c.json({ error: "Validation failed", fields: { traffic_allocation_bp: SHARES_NOT_100 } }, 400);
  }
  await leadgenPublicChange(c.env, executionContext(c), { funnelIds: [test.funnel_id], reason: "leadgen.experiment.start" });
  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_ab_tests WHERE id = ? LIMIT 1")
    .bind(test.id)
    .first<LeadgenFunnelAbTestRow>();
  return c.json({ ...abTestRowToApi(updated as LeadgenFunnelAbTestRow) });
}

export async function stopExperimentHandler(c: AdminContext): Promise<Response> {
  const test = await resolveAbTestRow(c.env.DB, c.req.param("id") ?? "");
  if (test === null) return c.json({ error: "Not Found" }, 404);
  await c.env.DB.prepare(
    "UPDATE leadgen_funnel_ab_tests SET status = 'stopped', stopped_at = unixepoch() WHERE id = ?",
  )
    .bind(test.id)
    .run();
  await leadgenPublicChange(c.env, executionContext(c), { funnelIds: [test.funnel_id], reason: "leadgen.experiment.stop" });
  const updated = await c.env.DB.prepare("SELECT * FROM leadgen_funnel_ab_tests WHERE id = ? LIMIT 1")
    .bind(test.id)
    .first<LeadgenFunnelAbTestRow>();
  return c.json({ ...abTestRowToApi(updated as LeadgenFunnelAbTestRow) });
}

// GET /experiments/:id/assignment-preview?session_id=… — the §16.2 assignment
// preview for the A/B tab. Runs the SAME Stage-A assignVariant the runtime
// resolver uses, over the funnel's active variants (the arms) with the test's
// public_id + current revision, so the preview can never drift from what a
// session is actually served. Returns the picked variant + the §16.2 bucket.
export async function experimentAssignmentPreviewHandler(c: AdminContext): Promise<Response> {
  const test = await resolveAbTestRow(c.env.DB, c.req.param("id") ?? "");
  if (test === null) return c.json({ error: "Not Found" }, 404);
  const sessionId = (trimmedString(c.req.query("session_id")) ?? "");
  if (sessionId === "") {
    return c.json({ error: "Validation failed", fields: { session_id: "session_id is required" } }, 400);
  }
  const arms = await readActiveFunnelVariants(c.env.DB, test.funnel_id);
  if (arms.length === 0) {
    return c.json({ error: "Validation failed", fields: { variants: "the funnel has no active variants to bucket over" } }, 400);
  }
  const picked = assignVariant(test.public_id, test.revision, sessionId, arms);
  return c.json({
    session_id: sessionId,
    funnel_ab_test_id: test.public_id,
    funnel_ab_test_revision: test.revision,
    assignment_bucket: picked.assignment_bucket,
    assignment_reason: picked.assignment_reason,
    variant: {
      funnel_variant_id: toFunnelVariantId(picked.variant.public_id) as string,
      variant_label: picked.variant.variant_label,
      traffic_allocation_bp: picked.variant.traffic_allocation_bp,
    },
  });
}

// The list of available funnel visual designs (§15.4) — read-only registry
// projection for the editor's design selector.
//
// R2 P8-3 S3.7 (§4 R3 corollary "a control that cannot be honoured must not
// be offered" + owner: "theme is only design language!!!! colors, fonts,
// sizes"): FUNNEL_DESIGNS registers exactly ONE distinct design object under
// TWO keys — "default" (the resolver's documented fallback alias) and its
// own canonical id "default-funnel" (registry.ts). One entry per registry
// KEY offered the operator two options that do the identical thing, which
// is not a choice (I1). Dedupe by the design's OWN `.id` — the SAME
// `[...new Set(...)]` idiom ui-section-studio.ts's designPickerOptions
// already uses against this exact registry — so the option set tracks
// DISTINCT designs, not raw registry keys: a future distinct design still
// surfaces automatically, a future alias still collapses automatically.
//
// `label` is computed HERE, once, via funnelDesignLabel/FUNNEL_DESIGN_LABELS
// below — the single source of display labels for this control (I3).
// quotes-tabs/funnel.ts's renderFunnelSettingsDialog renders `d.label` as
// delivered; it does not maintain a second, parallel label map.
//
// R2 P8-3 F5 MINOR-7 (review-p8-3): this runs on EVERY quote-editor render
// (ui-quotes.ts calls it while building the GET /quotes/:id/edit response),
// so funnelDesignLabel below must never throw here — a distinct design id
// added tomorrow with no label would 500 the operator's whole editor rather
// than degrade. See funnelDesignLabel's own doc comment for where the
// completeness guarantee moved.
export function listFunnelDesignOptions(): Array<{ id: string; label: string }> {
  const distinctIds = [...new Set(Object.values(FUNNEL_DESIGNS).map((d) => d.id))];
  return distinctIds.map((id) => ({ id, label: funnelDesignLabel(id) }));
}

// The visible design word for each DISTINCT design this registry resolves
// to (keyed by a design's own canonical id, e.g. "default-funnel" — never a
// fallback alias key like "default", which per I1 is never independently
// offered as its own choice). Owner: "theme is only design language!!!!
// colors, fonts, sizes" — the operator is a marketer, not an engineer; a
// raw registry id is not a design word.
export const FUNNEL_DESIGN_LABELS: Readonly<Record<string, string>> = {
  "default-funnel": "Default Funnel Design",
};

// R2 P8-3 F5 MINOR-7: funnelDesignLabel sits on the OPERATOR'S render path
// (listFunnelDesignOptions above, called by every GET /quotes/:id/edit —
// ui-quotes.ts:928), so it degrades here, it never throws. A distinct
// design id this map does not cover falls back to a neutral, honest word —
// never the raw id, which would reinstate the exact N1 defect S3.7 fixed —
// so a future unlabeled design still renders a usable editor instead of a
// 500. The completeness GUARANTEE a throw used to provide here moves to
// assertFunnelDesignLabelsComplete below: a developer-facing check
// (test/leadgen-p8-n1-design-label.test.ts calls it directly against the
// real registry), never reachable from an operator's request.
// R2 P8-3 FIX ROUND F11 — the lookup is OWN-PROPERTY guarded. A plain object
// literal inherits Object.prototype, so a bare `FUNNEL_DESIGN_LABELS[id]` on
// an inherited key ("constructor", "toString", "valueOf", "__proto__", …)
// returns a FUNCTION, not undefined: the `!== undefined` branch then handed
// that function back through a `string` return type and the operator's editor
// would have rendered "function Object() { [native code] }" as a design word —
// the raw-engineering-identifier class N1 exists to remove, arriving by a
// different door. `id` reaches here from a registry key, and today's registry
// has none of those names, so this is a latent hole rather than a live one;
// the guard closes it for one byte's worth of cost. No throw is reinstated on
// this render path (F5 MINOR-7): an unknown id still degrades to the neutral
// word. Regression: test/leadgen-p8-3-f5-major3-minor5.test.ts ("F11 — the
// design-label lookup is own-property guarded").
export function funnelDesignLabel(id: string): string {
  const label = Object.prototype.hasOwnProperty.call(FUNNEL_DESIGN_LABELS, id) ? FUNNEL_DESIGN_LABELS[id] : undefined;
  return label !== undefined ? label : "Design";
}

// I4, relocated OFF the render path (F5 MINOR-7): throws if any id in
// `ids` (defaulted to every DISTINCT id the REAL registry resolves to) is
// missing from FUNNEL_DESIGN_LABELS — a developer-visible failure (called
// directly by test/leadgen-p8-n1-design-label.test.ts; fits equally into
// any future CI completeness check), never an operator-visible 500. The
// optional `ids` param lets a test prove the throw deterministically
// against a synthetic id, without needing a second real distinct design
// registered in registry.ts.
export function assertFunnelDesignLabelsComplete(
  ids: readonly string[] = [...new Set(Object.values(FUNNEL_DESIGNS).map((d) => d.id))],
): void {
  for (const id of ids) {
    if (FUNNEL_DESIGN_LABELS[id] === undefined) {
      throw new Error(`FUNNEL_DESIGN_LABELS is missing an entry for distinct design id "${id}" — add one before this design reaches an operator`);
    }
  }
}
