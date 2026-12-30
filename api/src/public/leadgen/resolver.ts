// LeadGen §17.2 public resolution: host → site → path → quote → funnel →
// (running A/B assignment | single control) → ordered sections. READ-ONLY;
// every query is parameterized via .bind() (never template-literal interpolation).
//
// The host→site hop is already owned by the public Worker middleware
// (public/middleware.ts → site/site-context.ts resolveSiteByHostname), which
// hands downstream handlers a SiteContext.site_id. This module takes that
// resolved `site_id` (a string, the sites.id) + an optional `quote_slug` and
// completes the rest of the §17.2 chain, mirroring how listicle/resolver.ts
// resolves an already-site-scoped request.
//
// A/B (contract 06 §16, P8): when the quote's active funnel has a RUNNING
// leadgen_funnel_ab_tests (status='running', guarded by uq_leadgen_abtest_running
// → 0..1 per funnel), the §16.2 deterministic edge hash (Stage-A assignVariant)
// picks one of the funnel's active variants from the caller-supplied session_id;
// with NO running test the is_control=1 variant serves via singleControlAssignment.
// Either way the resolved bundle carries a `FunnelAssignment` so serve/config/
// attempt can stamp the §16.3 tracking dims. The arms of the running test are the
// funnel's ACTIVE variants (ab_test_id is not populated by the admin lifecycle;
// a funnel has exactly one running test, so its active variants ARE its arms —
// the same funnel-scoping getControlVariantForFunnel already uses).
//
// Missing / disabled activation → returns null (the caller 404s per §17.2).
import { servedFirstSql, servedVersion } from "../../leadgen/served-version";
import type { Env } from "../../env";
import type { MediaRow } from "../../db";
import type {
  LeadgenSiteQuoteRow,
  LeadgenQuoteRow,
  LeadgenFunnelRow,
  LeadgenFunnelVariantRow,
  LeadgenFunnelAbTestRow,
  LeadgenSectionRow,
  LeadgenRuleConditions,
} from "../../admin/leadgen/db-types";
import {
  assignVariant,
  singleControlAssignment,
  pickVariantByBucket,
  abBucket,
  type AbVariantLike,
  type LeadgenAssignmentReason,
} from "./ab-hash";
import { isFunnelVariantId, shouldRedirectForSession } from "../../leadgen/funnel";
import { IMAGE_SIZE_HEADER_BYTES, parseImageSize } from "../../media/image-size";
import {
  LEADGEN_BRANDING_SETTINGS_KEYS, resolveSiteBranding, siteBrandingFromSettings, type SiteBranding,
} from "../../leadgen/branding";
// Round-4 P3a (D-3 pages model): slot RULES reuse the EXISTING §21.4
// composed-group evaluator (07 §21.4; the same one funnel offer/carrier
// rules already share) so a slot rule and a future P4 routing rule can never
// diverge on operator meaning. Read-only reuse — this module is not edited.
import { conditionsMatch, pickTrafficSlice, trafficBucket } from "../../leadgen/auction-rules";
import { sha256Hex } from "./auction/parse";
// Round-4 P4a (D-2): the ONE canonical component parser/expander (no drift)
// used to derive which page each ANSWER field becomes known on (the auto-
// CHECKPOINT). Imported as VALUES; config-dto imports THIS module type-only
// (`import type`), so there is no runtime import cycle.
import {
  parseSectionComponents, expandPublicComponents, parseDynamicJson, hasPublicDynamicValue,
  type LeadgenPublicConfig, type PublicSectionComponent,
} from "./config-dto";
import { ensureDynamicRegistered } from "./dynamic";
import { dynConfigProjectors, dynQuoteAreas } from "./dynamic/registry";
import { applyQuotePartLooks, mergedLooks, PART_LOOKS_AREA } from "./dynamic/r6-m02/looks";
import { flattenComponents, type LeadgenComponentNode, type LeadgenSectionContent } from "./components/content-schema";
import { sectionLogoUrls, type LogoDimensions, type ShellLogoNode } from "./components/presets";
import { COMPONENT_CATALOG } from "./components/registry";
import { frameLogoUrls } from "./designs/frame";
// Round-4 P4a-adj: reuse frame-only resolution and the P2a composed-group
// evaluator here so a CTA condition and a section dependency conditional can never
// diverge on operator meaning. Deliberately resolver.ts (not serve.ts): serve.ts
// imports mintFunnelAttempt FROM attempt.ts, so attempt.ts importing this back
// FROM serve.ts would be circular; resolver.ts sits BELOW both (serve.ts and
// attempt.ts each already import resolver.ts, never the reverse).
import { effectiveFrame, validateFrameConfig, parseSavedFrameTemplateDefaults, footerLegalPagePicks } from "./designs/frames";
import type { EffectiveFrameConfig, FrameOverrides, StoredFrameConfig, FrameCtaSlotConfig } from "./designs/frames";
import { frameForValidation } from "./look/precedence";
import { conditionalMet, type LeadgenPayloadConditional, type LeadgenPayloadConditionGroup } from "../../leadgen/payload";
import { offerHasOwnClickUrl } from "../../leadgen/macros";
// LeadGen Rework §4.3-3: the ONE pure checkpoint-plane derivation (shared by
// this runtime evaluator AND the admin builder). Imported for the os-inclusive
// entry-known set + the quote-rule plane partition; rule-checkpoint.ts imports
// nothing back from here (one-directional edge).
import {
  ENTRY_KNOWN_ROUTING_FIELDS,
  isEntryPlane as isQuoteRuleEntryPlane,
  routingSharePct,
  TRAFFIC_SHARE_ROUTING_FIELD,
} from "../../leadgen/rule-checkpoint";

// One ordered section of the resolved variant (position + the full section
// row). Ordered ascending by position; the auction runs after the MAX position
// (§15.3 — derived, not stored).
export interface ResolvedFunnelSection {
  position: number;
  section: LeadgenSectionRow;
}

// ---------------------------------------------------------------------------
// Round-4 P3a (D-3, FULL pages model) — page/slot resolution
// ---------------------------------------------------------------------------
//
// A page holds >=1 ordered SLOTS; each slot resolves to exactly ONE candidate
// section per attempt: "fixed" (its one candidate), "slot_rule" (ENTRY-KNOWN
// conditions pick a case, else the slot's default), or "slot_ab" (session-
// sticky hash over its bp allocations). `sections` on ResolvedActivatedFunnel
// stays the FULL, session-INDEPENDENT candidate catalog (every candidate of
// every slot) — this is what the visitor-invariant cacheable shell/config
// need (every candidate ships server-rendered, hidden until the attempt-time
// plan reveals the winner); it is what section_order_hash/answer_mapping_hash
// already hash today, so those anti-tamper legs need ZERO changes. The
// SESSION-DEPENDENT resolved plan (which candidate won each slot) is a
// SEPARATE, additive concept — resolvePagePlan below — computed once per
// attempt (never at shell-serve time) and carried by the signed
// `page_plan_hash` (attempt.ts), never by the cacheable config.

// Entry-known field registry for slot RULES (roast MAJOR-4): conditions may
// reference ONLY these — never an answer `internal_field`.
//
// OWNER 2026-09-01: this used to carry a documented SUBSTITUTION — utm_campaign
// was "not part of this system's macro vocabulary", so a rule on the campaign
// silently evaluated `utm_content`. The taxonomy is now the standard FOUR:
// utm_campaign is captured off the landing URL (runtime-context.ts
// TRAFFIC_PARAM_KEYS), is a canonical macro (macros.ts), and evaluates as
// itself here. Verified before changing it: 0 rows in leadgen_auction_rules /
// leadgen_funnel_rules / leadgen_quote_routing_rules referenced utm_campaign in
// production, so no existing rule's meaning moved.
export const ENTRY_KNOWN_SLOT_FIELDS: ReadonlySet<string> = new Set([
  "state",
  "device",
  "utm_source",
  "utm_medium",
  "utm_content",
  "utm_campaign",
  "hour",
  "weekday",
]);

// Save-time validator (quotes-handlers.ts) — rejects any slot-rule condition
// field outside ENTRY_KNOWN_SLOT_FIELDS with the plain-language guidance the
// dispatch mandates. Pure; never throws.
export function validateSlotRuleFieldScope(conditions: LeadgenRuleConditions): string | null {
  for (const group of conditions.groups ?? []) {
    if (!ENTRY_KNOWN_SLOT_FIELDS.has(group.field)) {
      return "answer-based visibility lives on the section's own show/hide rules";
    }
  }
  return null;
}

// One ruled-slot case: entry-known conditions -> the section that wins when
// they match. Cases evaluate in array order; the first match wins.
export interface SlotRuleCase {
  conditions: LeadgenRuleConditions;
  section_id: number;
}

// A ruled slot ALWAYS resolves (every slot must produce exactly one winner):
// default_section_id is REQUIRED (validated at save) for a slot carrying
// rules_json.
export interface SlotRules {
  cases: SlotRuleCase[];
  default_section_id: number;
}

export interface SlotAbAllocation {
  section_id: number;
  bp: number; // Sigma across a slot's allocations == 10000 (validated at save)
}

export interface ResolvedPageSlotCandidate {
  variant_section_id: number;
  section: LeadgenSectionRow;
}

export interface ResolvedPageSlot {
  // A REAL slot's DB id, or a synthetic negative sentinel for a pre-page-
  // model row resolved on the fly (see loadVariantPages) — never a real id
  // (leadgen_funnel_page_slots.id is an AUTOINCREMENT PK, always >= 1).
  id: number;
  position: number;
  slot_revision: number;
  rules: SlotRules | null;
  ab_allocations: SlotAbAllocation[] | null;
  candidates: ResolvedPageSlotCandidate[];
}

export interface ResolvedFunnelPage {
  id: number;
  public_id: string;
  position: number;
  name: string | null;
  slots: ResolvedPageSlot[];
}

// The attempt batch reads the stored JSON, while resolved pages already hold parsed slots.
export function isFixedSlot(
  candidateCount: number, rules: SlotRules | string | null, allocations: SlotAbAllocation[] | string | null,
): boolean {
  if (candidateCount !== 1) return false;
  const slotRules = typeof rules === "string" ? parseSlotRules(rules) : rules;
  const slotAllocations = typeof allocations === "string" ? parseSlotAbAllocations(allocations) : allocations;
  return slotRules === null && slotAllocations === null;
}

export function fixedSlotSection(slot: ResolvedPageSlot): LeadgenSectionRow | undefined {
  if (isFixedSlot(slot.candidates.length, slot.rules, slot.ab_allocations)) {
    return slot.candidates[0]!.section;
  }
  return undefined;
}

// A10: a fixed repeat on the first variant page shows the shared question to every visitor twice.
export function dedupeSharedFirstPage(pages: ResolvedFunnelPage[], sharedPageCount: number): ResolvedFunnelPage[] {
  const firstVariantPage = pages[sharedPageCount];
  if (sharedPageCount === 0 || !firstVariantPage) return pages;

  const sharedIds = new Set<number>();
  for (const slot of pages[0]!.slots) {
    const section = fixedSlotSection(slot);
    if (section) sharedIds.add(section.id);
  }
  if (sharedIds.size === 0) return pages;
  const slots = firstVariantPage.slots.filter(slot => {
    const section = fixedSlotSection(slot);
    return !section || !sharedIds.has(section.id);
  });
  if (slots.length === firstVariantPage.slots.length) return pages;

  const result = pages.slice();
  if (slots.length === 0) result.splice(sharedPageCount, 1);
  else result[sharedPageCount] = { ...firstVariantPage, slots };
  return result;
}

// The §16.3 tracking dims for the resolved variant, computed once by the
// resolver and threaded to serve/config/attempt so all three stamp IDENTICAL
// assignment metadata. `funnel_ab_test_id`/`funnel_ab_test_revision` are the
// running test's public_id/revision (""/0 on the single_control path);
// `variant_label`/`traffic_allocation_bp` come from the ASSIGNED variant;
// `assignment_bucket` is the §16.2 bucket (0..9999) on the ab_hash edge path and
// null when either no session is present (the cacheable config path) or there is
// no running test (single_control). `assignment_reason` is the shared vocabulary.
export interface FunnelAssignment {
  funnel_ab_test_id: string;
  funnel_ab_test_revision: number;
  variant_label: string;
  traffic_allocation_bp: number;
  assignment_bucket: number | null;
  // The variant-scoped fallback reason baked into the CACHEABLE config (stays
  // the closed {ab_hash,single_control} vocabulary so config-dto's cacheable
  // DTO is unchanged). An ENTRY-routed variant sets this to 'single_control'
  // (it serves as-is, no A/B bucket) and carries the routing hash SEPARATELY —
  assignment_reason: LeadgenAssignmentReason;
  // Round-4 P4a (D-2): set ONLY on an entry-routed assignment. The PER-REQUEST
  // §16.3 reason (`routing_rule:<conditions_hash>`, the analytics attribution
  // key) is emitted from this by serve.ts injectAssignment onto the RESPONSE
  // global — NEVER baked into the shared cacheable config/shell body (which a
  // second request to the same variant would otherwise inherit).
  routing_rule_hash?: string;
}

export type FunnelSiteBranding = SiteBranding & { logoDimensions?: LogoDimensions };

export interface ResolvedActivatedFunnel {
  site_quote: LeadgenSiteQuoteRow;
  quote: LeadgenQuoteRow;
  funnel: LeadgenFunnelRow; // funnel.public_id is the stable lgf_ funnel_id
  variant: LeadgenFunnelVariantRow; // variant.public_id is the lgn_ funnel_variant_id (the ASSIGNED variant)
  sections: ResolvedFunnelSection[]; // ordered by position ASC
  // Set only on a page widened with routeCandidateSections: the funnel's own
  // sections, which alone decide the order hash and the progress total.
  own_sections?: ResolvedFunnelSection[];
  // Route targets share a single copy of each section in the shell.
  route_pages?: string[][];
  popups?: ResolvedFunnelSection[]; // Active pop-ups attached outside the page plan.
  header?: ResolvedFunnelSection[]; // The quote's active header, outside the page plan.
  // Round-4 P3a (D-3): the variant's ordered pages -> ordered slots -> ALL
  // candidate sections (session-independent; see the module-header note
  // above `ResolvedFunnelSection`). Optional in the TYPE only (the
  // site_branding precedent, same file): hand-built minimal bundles
  // (admin/leadgen/auctions-handlers.ts's dry-run + several test fixtures)
  // stay valid without this field; BOTH resolver functions below always
  // populate it (real page/slot rows when the variant has them, else a
  // synthetic 1-page/1-slot-per-row fallback — pre-P3a raw-seeded fixtures
  // resolve byte-identically with no migration backfill of THEIR rows).
  pages?: ResolvedFunnelPage[];
  // GA4 measurement id resolved from the activation's settings_overrides_json
  // (contract 08 §28 "measurement id from settings"); null when unset. Kept on
  // the resolved bundle so the pure config-dto builder needs no env access.
  ga4_measurement_id: string | null;
  dyn?: LeadgenPublicConfig["dyn"];
  // The §16.3 A/B assignment metadata for `variant` (contract 06 §16.2/§16.3).
  assignment: FunnelAssignment;
  // Redesign v2.5 §10.2 (D4): the resolved site's branding projection
  // (leadgen/branding.ts resolveSiteBranding — site_name / logo ladder /
  // tagline / legal links) so the frame can bake per-site chrome into the
  // (already site-scoped, lg-shell:{site_id}:…) cached shell. Optional in the
  // TYPE only so hand-built minimal bundles (the auction dry-run in
  // admin/leadgen/auctions-handlers.ts + test fixtures) stay valid; BOTH
  // resolver functions below always populate it.
  site_branding?: FunnelSiteBranding;
  // Request-local inputs shared by entry selection, rendering and attempt minting.
  // An empty rule set or null defaults are completed reads. Fixtures may omit them.
  routing_rules?: readonly ParsedQuoteRule[];
  saved_template_defaults?: EffectiveFrameConfig | null;
}

// Apply the same top-level frame-chrome filter as renderVariantSectionsHtml.
function sectionLogoNodes(nodes: LeadgenComponentNode[], framed: boolean) {
  const visible = framed ? nodes.filter(node => node && COMPONENT_CATALOG[node.type]?.scope !== "frame") : nodes;
  return flattenComponents(visible).flatMap((node: ShellLogoNode) => {
    const urls = node ? sectionLogoUrls(node).filter((url): url is string => url !== null) : [];
    return urls.length ? [{ node, urls }] : [];
  });
}

export async function loadShellLogoDimensions(
  env: Pick<Env, "DB" | "MEDIA">, resolved: ResolvedActivatedFunnel, frame: EffectiveFrameConfig | null,
  onReadError: () => void,
): Promise<LogoDimensions | undefined> {
  const urls = frame ? frameLogoUrls(frame, resolved.site_branding ?? null) : [];
  for (const { section } of resolved.sections) {
    for (const logo of sectionLogoNodes(parseSectionComponents(section.content_json), frame !== null)) {
      urls.push(...logo.urls);
    }
  }
  // /media/<integer> is the legacy media-id route. All other local refs
  // address a storage key. Bind the whole set once, even above 100 logos.
  const refs: Record<string, { id?: number; key?: string; host?: string }> = {};
  for (const url of new Set(urls)) {
    if (!url) continue;
    let path = url;
    let host: string | undefined;
    if (/^(?:https?:)?\/\//i.test(url)) {
      try {
        const absolute = new URL(url.startsWith("//") ? "https:" + url : url);
        path = absolute.pathname;
        host = absolute.host;
      } catch { continue; }
    }
    if (!path.startsWith("/media/")) continue;
    const key = path.slice("/media/".length).split(/[?#]/, 1)[0];
    if (key) refs[url] = /^\d+$/.test(key) ? { id: Number(key), host } : { key, host };
  }
  if (!Object.keys(refs).length) return undefined;
  try {
    const { results } = await env.DB.prepare(
      `SELECT ref.key AS url, m.storage_key, m.width, m.height
       FROM json_each(?1) AS ref CROSS JOIN media AS m
         ON m.storage_key = json_extract(ref.value, '$.key') OR m.id = json_extract(ref.value, '$.id')
       WHERE (m.site_id = ?2 OR m.site_id IS NULL)
         AND (json_extract(ref.value, '$.host') IS NULL OR EXISTS (
           SELECT 1 FROM domains d WHERE d.hostname = json_extract(ref.value, '$.host') AND d.site_id = ?2 AND d.status = 'active'
         ))`,
    ).bind(JSON.stringify(refs), resolved.site_quote.site_id)
      .all<Pick<MediaRow, "storage_key" | "width" | "height"> & { url: string }>();
    const sizes: Record<string, { width: number; height: number }> = {};
    const missing = new Map<string, string[]>();
    for (const { url, storage_key, width, height } of results) {
      if (typeof width === "number" && width > 0 && typeof height === "number" && height > 0) {
        sizes[url] = { width, height };
      } else {
        const aliases = missing.get(storage_key) ?? [];
        aliases.push(url);
        missing.set(storage_key, aliases);
      }
    }
    // A numeric media ID and a storage-key URL may name the same logo.
    await Promise.all(Array.from(missing, async ([key, aliases]) => {
      try {
        const head = await env.MEDIA.get(key, { range: { offset: 0, length: IMAGE_SIZE_HEADER_BYTES } });
        const size = head && parseImageSize(await head.arrayBuffer());
        if (size) {
          for (const url of aliases) sizes[url] = size;
        }
      } catch {
        // Keep the other sizes for this render and retry a transient R2 failure on the next build.
        onReadError();
      }
    }));
    return sizes;
  } catch {
    // The shell still has its original per-preset box on older schemas or a failed read.
    return undefined;
  }
}

// Only the flat render projection needs dimensions on a section node. The
// authored page tree stays intact in KV and the public config reads only props.
export function withShellLogoDimensions(
  resolved: ResolvedActivatedFunnel, sizes: LogoDimensions | undefined,
): ResolvedActivatedFunnel {
  if (!sizes || !Object.keys(sizes).length) return resolved;
  const sections = resolved.sections.map(row => {
    let content: LeadgenSectionContent | null;
    try { content = JSON.parse(row.section.content_json); } catch { return row; }
    if (!Array.isArray(content?.components)) return row;
    let changed = false;
    for (const { node, urls } of sectionLogoNodes(content.components, false)) {
      const known = urls.filter(url => sizes[url]);
      if (known.length) {
        node.logoDimensions = Object.fromEntries(known.map(url => [url, sizes[url]!]));
        changed = true;
      }
    }
    if (!changed) return row;
    const section = { ...row.section, content_json: JSON.stringify(content) };
    return { ...row, section: omitUnsetDynamicSectionColumns(section) };
  });
  return {
    ...resolved, sections,
    site_branding: resolved.site_branding && { ...resolved.site_branding, logoDimensions: sizes },
  };
}

export interface ResolveFunnelArgs {
  site_id: string;
  // Absent/empty → the site's single enabled root activation (NULL slug);
  // otherwise the enabled row whose slug matches.
  quote_slug?: string | null;
  // §16.2 sticky assignment input — the ko_sid session id the runtime already
  // uses (serve.ts reads it from the request cookie). Absent/empty → the
  // single_control seam serves the is_control variant (no running-test bucket is
  // drawn), so preview / no-cookie callers resolve deterministically.
  session_id?: string | null;
  // Round-4 P4a (D-2): the request's ENTRY-KNOWN attributes (CF geo state, UA
  // device, landing-URL UTM, visitor clock hour/weekday). When supplied
  // (serve.ts serveFunnelShell populates it), ENTRY routing rules on the
  // funnel's control variant evaluate over these BEFORE funnel A/B (precedence
  // ladder: entry routing ≻ A/B). Absent (preview, tests, config/attempt reverse
  // lookups) → no entry routing, pure §16 A/B, byte-identical to pre-P4a.
  entry_ctx?: EntryKnownContext;
}

// The single_control §16.3 dims for a KNOWN variant (no running test): ""/0 test
// identity, the variant's own label/allocation, a null bucket. Shared by the
// resolver's single_control branch and the reverse variant lookup (serve.ts).
export function singleControlAssignmentDims(
  variant: AbVariantLike,
): FunnelAssignment {
  const picked = singleControlAssignment(variant);
  return {
    funnel_ab_test_id: "",
    funnel_ab_test_revision: 0,
    variant_label: variant.variant_label,
    traffic_allocation_bp: variant.traffic_allocation_bp,
    assignment_bucket: picked.assignment_bucket, // null
    assignment_reason: picked.assignment_reason, // "single_control"
  };
}

// The ab_hash §16.3 dims for a KNOWN variant already proven to be an arm of the
// running test — WITHOUT drawing a session bucket (the cacheable /lg/config path
// has no session; the client recomputes the bucket per §16.2 edge/client parity
// from funnel_ab_test_id + revision + its own ko_sid). assignment_bucket=null.
export function abHashAssignmentDims(
  abTest: Pick<LeadgenFunnelAbTestRow, "public_id" | "revision">,
  variant: AbVariantLike,
): FunnelAssignment {
  return {
    funnel_ab_test_id: abTest.public_id,
    funnel_ab_test_revision: abTest.revision,
    variant_label: variant.variant_label,
    traffic_allocation_bp: variant.traffic_allocation_bp,
    assignment_bucket: null,
    assignment_reason: "ab_hash",
  };
}

// Extract the GA4 measurement id from a settings_overrides_json string, if
// present. Dedicated try/catch → a corrupt blob yields null (never throws,
// never blocks resolution) per the D1 JSON-parse safety rule.
function readGa4MeasurementId(settingsOverridesJson: string | null): string | null {
  if (settingsOverridesJson === null || settingsOverridesJson.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(settingsOverridesJson);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const v = (parsed as Record<string, unknown>)["ga4_measurement_id"];
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

// §17.2 path → enabled leadgen_site_quotes row. Root path (`/lg`, no slug) →
// the enabled NULL-slug row; `/lg/:quote_slug` → the enabled row for that slug.
async function resolveEnabledSiteQuote(
  db: D1Database,
  siteId: string,
  quoteSlug: string | null | undefined,
): Promise<LeadgenSiteQuoteRow | null> {
  if (quoteSlug === undefined || quoteSlug === null || quoteSlug === "") {
    const row = await db
      .prepare(
        `SELECT id, site_id, quote_id, enabled, slug, settings_overrides_json, created_at, updated_at
         FROM leadgen_site_quotes
         WHERE site_id = ? AND slug IS NULL AND enabled = 1 LIMIT 1`,
      )
      .bind(siteId)
      .first<LeadgenSiteQuoteRow>();
    return row ?? null;
  }
  const row = await db
    .prepare(
      `SELECT id, site_id, quote_id, enabled, slug, settings_overrides_json, created_at, updated_at
       FROM leadgen_site_quotes
       WHERE site_id = ? AND slug = ? AND enabled = 1 LIMIT 1`,
    )
    .bind(siteId, quoteSlug)
    .first<LeadgenSiteQuoteRow>();
  return row ?? null;
}

export async function getQuoteById(db: D1Database, quoteId: number): Promise<LeadgenQuoteRow | null> {
  // SELECT * (not an explicit list) so the M4 `default_funnel_id` rides the row
  // WHERE it exists and a pre-M4 harness DB simply yields `undefined` (read as
  // "no default funnel" → first active funnel) instead of erroring the resolve —
  // the same pre-migration-serveable discipline the funnel/variant reads use.
  const row = await db
    .prepare(`SELECT * FROM leadgen_quotes WHERE id = ? LIMIT 1`)
    .bind(quoteId)
    .first<LeadgenQuoteRow>();
  return row ?? null;
}

interface BundleQuoteSettings {
  quote_settings_json?: string | null;
}

function hasRegisteredQuoteAreas(): boolean {
  ensureDynamicRegistered();
  return dynQuoteAreas().length > 0;
}

export function getBundleQuote(db: D1Database, quoteId: number): Promise<(LeadgenQuoteRow & BundleQuoteSettings) | null> {
  if (!hasRegisteredQuoteAreas()) return getQuoteById(db, quoteId);
  return db.prepare(`SELECT q.*, (
      SELECT json_group_object(area, json) FROM leadgen_dyn_quote_settings WHERE quote_id = q.id
    ) AS quote_settings_json FROM leadgen_quotes q WHERE q.id = ? LIMIT 1`)
    .bind(quoteId).first<LeadgenQuoteRow & BundleQuoteSettings>();
}

// LeadGen Rework §4.3-1/§5-M4: a Quote may own MULTIPLE active funnels. This is
// the set-returning replacement for the old single-funnel getActiveFunnelForQuote
// (a Quote → ONE active funnel). §4.3 governs SELECTION among them (entry rules
// pre-select; unmatched → the quote's default funnel; see resolveActivatedFunnel).
// Board order = display_order ASC, id ASC (display_order is backfilled to id in
// M4, so this is byte-identical to the old "oldest by id" for single-funnel
// quotes). COALESCE guards a pre-M4 harness DB whose column is absent/NULL.
//
// v2.5 §13.3 projection note: SELECT * so the resolved rows carry the 0041/M4/M5
// columns (frame_config_json/theme_json/display_order/frame_template_id — the
// LeadgenFunnelRow type declares them). SELECT * also keeps pre-0041 harness DBs
// serveable: an absent column simply yields `undefined` (read as NULL → the
// legacy path) rather than erroring the whole resolve.
export async function getActiveFunnelsForQuote(db: D1Database, quoteId: number): Promise<LeadgenFunnelRow[]> {
  const result = await db
    .prepare(`SELECT * FROM leadgen_funnels WHERE quote_id = ? AND status = 'active'`)
    .bind(quoteId)
    .all<LeadgenFunnelRow>();
  const rows = result.results ?? [];
  // Board order = display_order ASC then id ASC (M4; display_order backfills to
  // id, so byte-identical to the old "oldest by id" for a single-funnel quote).
  // Sorted in JS (not SQL ORDER BY) so a pre-M4 harness DB with no display_order
  // column never errors — an absent column reads as undefined → sort by id.
  return rows.sort((a, b) => {
    const ao = a.display_order ?? a.id;
    const bo = b.display_order ?? b.id;
    return ao - bo || a.id - b.id;
  });
}

// An active funnel by its internal id (the reverse variant→funnel hop for
// /lg/config + /lg/attempt). Full row so the resolved bundle carries funnel_name.
async function getActiveFunnelById(db: D1Database, funnelId: number): Promise<LeadgenFunnelRow | null> {
  const row = await db
    .prepare(
      `SELECT * FROM leadgen_funnels
       WHERE id = ? AND status = 'active' LIMIT 1`,
    )
    .bind(funnelId)
    .first<LeadgenFunnelRow>();
  return row ?? null;
}

// The variant projection (shared by the control-variant + arms queries so both
// hydrate an identical LeadgenFunnelVariantRow). `*` since 0041 — see the
// projection note above (the row type is the authoritative field list).
const VARIANT_COLUMNS = "*";

// The funnel's PRIMARY active variant — the single_control path when no test
// runs. LeadGen Rework §4.3-10 (M1): there is NO `is_control` concept anymore;
// with no running test the largest stored share wins. Equal shares go to
// the oldest active version, even after a rename.
// Name kept for its existing
// callers (runtime-routes.ts + the reverse-lookup servability check).
export async function getControlVariantForFunnel(
  db: D1Database,
  funnelId: number,
): Promise<LeadgenFunnelVariantRow | null> {
  const row = await db
    .prepare(
      `SELECT ${VARIANT_COLUMNS}
       FROM leadgen_funnel_variants
       WHERE funnel_id = ? AND status = 'active'
       ORDER BY ${servedFirstSql()} LIMIT 1`,
    )
    .bind(funnelId)
    .first<LeadgenFunnelVariantRow>();
  return row ?? null;
}

// The funnel's single RUNNING A/B test, if any (uq_leadgen_abtest_running caps
// this at 0..1 per funnel). Its arms are the funnel's active variants (below).
async function getRunningAbTestForFunnel(
  db: D1Database,
  funnelId: number,
): Promise<LeadgenFunnelAbTestRow | null> {
  const row = await db
    .prepare(
      `SELECT id, public_id, funnel_id, name, revision, status, started_at, stopped_at, created_at
       FROM leadgen_funnel_ab_tests
       WHERE funnel_id = ? AND status = 'running' LIMIT 1`,
    )
    .bind(funnelId)
    .first<LeadgenFunnelAbTestRow>();
  return row ?? null;
}

// The running test's ARMS = the funnel's active variants (deterministic order —
// variant_label ASC then id ASC, §4.3-10 — so the arm set is stable across
// requests; the §16.2 assignment itself re-sorts by variant_label internally).
async function getActiveVariantsForFunnel(
  db: D1Database,
  funnelId: number,
): Promise<LeadgenFunnelVariantRow[]> {
  const result = await db
    .prepare(
      `SELECT ${VARIANT_COLUMNS}
       FROM leadgen_funnel_variants
       WHERE funnel_id = ? AND status = 'active'
       ORDER BY variant_label ASC, id ASC`,
    )
    .bind(funnelId)
    .all<LeadgenFunnelVariantRow>();
  return result.results ?? [];
}

// Drop unset 0084 columns from section records to preserve legacy bundle bytes.
function omitUnsetDynamicSectionColumns(section: LeadgenSectionRow): LeadgenSectionRow {
  if (section.display_mode == null) delete section.display_mode;
  if (section.continue_timing_json == null) delete section.continue_timing_json;
  if (section.dyn_json == null) delete section.dyn_json;
  return section;
}

// The variant's ordered sections (position ASC), each joined to its section
// row. The section readers use s.* so older schemas and rows with the
// additive dynamic columns both resolve in the same query.
async function getOrderedVariantSections(
  db: D1Database,
  variantId: number,
): Promise<(ResolvedFunnelSection & { variant_section_id: number })[]> {
  const result = await db
    .prepare(
      `SELECT fvs.id AS variant_section_id, fvs.position AS position,
              s.*
       FROM leadgen_funnel_variant_sections fvs
       JOIN leadgen_sections s ON s.id = fvs.section_id
       WHERE fvs.variant_id = ? ORDER BY fvs.position ASC`,
    )
    .bind(variantId)
    .all<LeadgenSectionRow & { position: number; variant_section_id: number }>();
  const rows = result.results ?? [];
  return rows.map((r) => {
    const { position, variant_section_id, ...section } = r;
    return { position, variant_section_id, section: omitUnsetDynamicSectionColumns(section) };
  });
}

// ---------------------------------------------------------------------------
// Round-4 P3a — page/slot loading (real rows, or a synthetic fallback)
// ---------------------------------------------------------------------------

// Dedicated JSON-object read (D1 JSON-parse safety): a corrupt/absent blob
// yields null — never throws, degrades to "no rules"/"no allocations".
function parseSlotRules(raw: string | null): SlotRules | null {
  if (raw === null || raw.trim() === "") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const cases = (parsed as { cases?: unknown }).cases;
    const defaultId = (parsed as { default_section_id?: unknown }).default_section_id;
    if (!Array.isArray(cases) || typeof defaultId !== "number") return null;
    return { cases: cases as SlotRuleCase[], default_section_id: defaultId };
  } catch {
    return null;
  }
}

function parseSlotAbAllocations(raw: string | null): SlotAbAllocation[] | null {
  if (raw === null || raw.trim() === "") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed as SlotAbAllocation[];
  } catch {
    return null;
  }
}

// Real page + slot rows for a variant (leadgen_funnel_pages/_page_slots).
async function loadRealPageRows(
  db: D1Database,
  variantId: number,
): Promise<{ id: number; public_id: string; position: number; name: string | null }[]> {
  const result = await db
    .prepare(
      `SELECT id, public_id, position, name FROM leadgen_funnel_pages
       WHERE variant_id = ? ORDER BY position ASC`,
    )
    .bind(variantId)
    .all<{ id: number; public_id: string; position: number; name: string | null }>();
  return result.results ?? [];
}

// One page's slot row as stored (the JSON columns still unparsed).
export interface VariantPageSlotRow {
  id: number;
  position: number;
  slot_revision: number;
  rules_json: string | null;
  ab_allocations_json: string | null;
}

export async function loadRealSlotRows(
  db: D1Database,
  pageIds: readonly number[],
): Promise<Map<number, VariantPageSlotRow[]>> {
  const byPage = new Map<number, VariantPageSlotRow[]>();
  if (pageIds.length === 0) return byPage;
  const result = await db
    .prepare(
      `SELECT id, page_id, position, slot_revision, rules_json, ab_allocations_json
       FROM leadgen_funnel_page_slots WHERE page_id IN (SELECT value FROM json_each(?))
       ORDER BY position ASC`,
    )
    .bind(JSON.stringify(pageIds))
    .all<VariantPageSlotRow & { page_id: number }>();
  for (const row of result.results ?? []) {
    const list = byPage.get(row.page_id) ?? [];
    list.push(row);
    byPage.set(row.page_id, list);
  }
  return byPage;
}

// Real candidate variant-section rows for a variant, keyed by their slot_id
// (every row post-migration carries one; see loadVariantPages for the
// pre-page-model fallback branch, which never calls this).
async function loadRealCandidateRows(
  db: D1Database,
  variantId: number,
): Promise<Map<number, ResolvedPageSlotCandidate[]>> {
  const result = await db
    .prepare(
      `SELECT fvs.id AS variant_section_id, fvs.slot_id AS slot_id,
              s.*
       FROM leadgen_funnel_variant_sections fvs
       JOIN leadgen_sections s ON s.id = fvs.section_id
       WHERE fvs.variant_id = ? AND fvs.slot_id IS NOT NULL
       ORDER BY fvs.id ASC`,
    )
    .bind(variantId)
    .all<LeadgenSectionRow & { variant_section_id: number; slot_id: number }>();
  const bySlot = new Map<number, ResolvedPageSlotCandidate[]>();
  for (const r of result.results ?? []) {
    const { variant_section_id, slot_id, ...section } = r;
    const list = bySlot.get(slot_id) ?? [];
    list.push({ variant_section_id, section: omitUnsetDynamicSectionColumns(section) });
    bySlot.set(slot_id, list);
  }
  return bySlot;
}

// The variant's ordered pages -> ordered slots -> ALL candidate sections.
// Real page/slot rows win when the variant has any (the common, post-P3a
// path). NO real pages -> a SYNTHETIC 1-page/1-fixed-slot-per-row fallback,
// mirroring the migration's own wrap logic in-memory: a variant whose rows
// were seeded directly (bypassing quotes-handlers.ts — several pre-P3a test
// fixtures do this) resolves byte-identically without needing a persisted
// backfill for those specific rows. Synthetic slot ids are negative
// sentinels (real leadgen_funnel_page_slots.id is an AUTOINCREMENT PK, >=1).
export async function loadVariantPages(
  db: D1Database,
  variantId: number,
): Promise<ResolvedFunnelPage[]> {
  const realPages = await loadRealPageRows(db, variantId);
  if (realPages.length === 0) {
    const legacy = await getOrderedVariantSections(db, variantId);
    return syntheticVariantPages(legacy);
  }

  const [slotsByPage, candidatesBySlot] = await Promise.all([
    loadRealSlotRows(db, realPages.map((p) => p.id)),
    loadRealCandidateRows(db, variantId),
  ]);

  return composeVariantPages(realPages, slotsByPage, candidatesBySlot);
}

type SectionPlacement = ResolvedFunnelSection & { variant_section_id: number };

function fixedSlot(id: number, position: number, row: SectionPlacement): ResolvedPageSlot {
  return {
    id, position, slot_revision: 0, rules: null, ab_allocations: null,
    candidates: [{ variant_section_id: row.variant_section_id, section: row.section }],
  };
}

function syntheticVariantPages(legacy: SectionPlacement[]): ResolvedFunnelPage[] {
  return legacy.map((row, i) => ({
    id: -(i + 1),
    public_id: `lgpg_v${row.variant_section_id}`,
    position: row.position,
    name: null,
    slots: [fixedSlot(-(i + 1), 0, row)],
  }));
}

// ---------------------------------------------------------------------------
// BATCHED page loading — the admin builder's read path
//
// loadVariantPages above resolves ONE variant. The quote editor's structure endpoint needs
// the pages of every funnel's active variant, so per-variant loading made the
// page pay that chain once per funnel, stacked on top of the quote/funnel/
// variant chain before it.
//
// DEPTH is the cost, not row volume. Measured on the owner's real quote in
// production (2 funnels, 16 pages — a tiny dataset): the structure endpoint
// took 1,396 ms server-side for ~8 sequential D1 hops, while the cheapest
// single-hop endpoints on the same page each took ~107 ms. That ~100 ms floor
// is the network round trip to D1; at this row count query execution is noise.
//
// These primitives load the same rows for MANY variants at once AND expose the
// waves separately, so the caller can overlap them:
//   wave A: loadRealPageRowsBatched || loadRealCandidateRowsBatched
//   wave B: loadRealSlotRows        (needs wave A's page ids)
// then composeVariantPages assembles in memory. Same columns, same ORDER BY,
// same grouping as the per-variant path — so the emitted tree is byte-identical
// (verified by diffing the endpoint's whole JSON body before/after against the
// same database).
//
// ---------------------------------------------------------------------------

export interface VariantPageRow {
  id: number;
  public_id: string;
  position: number;
  name: string | null;
}

// Assembles pages -> slots -> candidates in memory. Extracted verbatim from
// loadVariantPages (which now calls it) so the batched path cannot drift from
// the single-variant path: one composition, two loaders.
export function composeVariantPages(
  pageRows: readonly VariantPageRow[],
  slotsByPage: Map<number, VariantPageSlotRow[]>,
  candidatesBySlot: Map<number, ResolvedPageSlotCandidate[]>,
): ResolvedFunnelPage[] {
  return pageRows.map((p) => ({
    id: p.id,
    public_id: p.public_id,
    position: p.position,
    name: p.name,
    slots: (slotsByPage.get(p.id) ?? []).map((s) => ({
      id: s.id,
      position: s.position,
      slot_revision: s.slot_revision,
      rules: parseSlotRules(s.rules_json),
      ab_allocations: parseSlotAbAllocations(s.ab_allocations_json),
      candidates: candidatesBySlot.get(s.id) ?? [],
    })),
  }));
}

// Real page rows for MANY variants — one statement per 80 ids instead of one
// per variant. Every requested variant gets an entry (empty when it has no
// real pages, which is how the caller detects the synthetic-fallback shape).
export async function loadRealPageRowsBatched(
  db: D1Database,
  variantIds: readonly number[],
): Promise<Map<number, VariantPageRow[]>> {
  const byVariant = new Map<number, VariantPageRow[]>();
  for (const id of variantIds) byVariant.set(id, []);
  if (variantIds.length === 0) return byVariant;
  // Chunked IN(?) <= 80 (D1 100-binding rule).
  for (let i = 0; i < variantIds.length; i += 80) {
    const chunk = variantIds.slice(i, i + 80);
    const marks = chunk.map(() => "?").join(",");
    const result = await db
      .prepare(
        `SELECT id, public_id, position, name, variant_id FROM leadgen_funnel_pages
         WHERE variant_id IN (${marks}) ORDER BY position ASC`,
      )
      .bind(...chunk)
      .all<VariantPageRow & { variant_id: number }>();
    for (const row of result.results ?? []) {
      const { variant_id, ...page } = row;
      const list = byVariant.get(variant_id);
      if (list === undefined) byVariant.set(variant_id, [page]);
      else list.push(page);
    }
  }
  return byVariant;
}

// Candidate rows for MANY variants, keyed variant -> slot -> candidates. Same
// projection and ORDER BY as loadRealCandidateRows; the extra variant_id column
// is the grouping key and is stripped back off each section row.
export async function loadRealCandidateRowsBatched(
  db: D1Database,
  variantIds: readonly number[],
): Promise<Map<number, Map<number, ResolvedPageSlotCandidate[]>>> {
  const byVariant = new Map<number, Map<number, ResolvedPageSlotCandidate[]>>();
  for (const id of variantIds) byVariant.set(id, new Map());
  if (variantIds.length === 0) return byVariant;
  for (let i = 0; i < variantIds.length; i += 80) {
    const chunk = variantIds.slice(i, i + 80);
    const result = await db
      .prepare(
        `SELECT fvs.id AS variant_section_id, fvs.slot_id AS slot_id, fvs.variant_id AS owner_variant_id,
                s.*
         FROM leadgen_funnel_variant_sections fvs
         JOIN leadgen_sections s ON s.id = fvs.section_id
         WHERE fvs.variant_id IN (SELECT value FROM json_each(?)) AND fvs.slot_id IS NOT NULL
         ORDER BY fvs.id ASC`,
      )
      .bind(JSON.stringify(chunk))
      .all<LeadgenSectionRow & { variant_section_id: number; slot_id: number; owner_variant_id: number }>();
    for (const r of result.results ?? []) {
      const { variant_section_id, slot_id, owner_variant_id, ...section } = r;
      let bySlot = byVariant.get(owner_variant_id);
      if (bySlot === undefined) {
        bySlot = new Map();
        byVariant.set(owner_variant_id, bySlot);
      }
      const list = bySlot.get(slot_id) ?? [];
      list.push({ variant_section_id, section: omitUnsetDynamicSectionColumns(section) });
      bySlot.set(slot_id, list);
    }
  }
  return byVariant;
}

// ---------------------------------------------------------------------------
// LeadGen Rework §4.3-1/§4.3-2 — the QUOTE-OWNED shared first page
// ---------------------------------------------------------------------------
//
// M2 gave leadgen_funnel_pages / _variant_sections an owner axis (variant_id
// NULLable + quote_id NULLable, exactly-one). A Quote owns its shared first
// page directly (quote_id set, variant_id NULL). The resolved plan is the
// shared page FIRST (§4.3-2) then the served variant's pages — so this loads
// the quote-owned pages with the SAME slot/candidate machinery as the variant
// path (in-page A/B, slot rules, page-plan hash, signed bindings apply to the
// quote page unchanged). Real quote-owned pages win; if none exist but
// quote-owned sections do (a raw-seeded / pre-real-page shape), they wrap into
// ONE synthetic shared page (§4.3-1 "exactly one shared page") — never N pages
// (that is the variant fallback's shape, not the shared page's). A quote with
// NO shared page (every legacy quote, all live data) yields [] here → the plan
// is variant-pages-only, byte-identical to pre-rework (the L-192 legacy seam).
async function loadRealQuotePageRows(
  db: D1Database,
  quoteId: number,
): Promise<{ id: number; public_id: string; position: number; name: string | null }[]> {
  const result = await db
    .prepare(
      `SELECT id, public_id, position, name FROM leadgen_funnel_pages
       WHERE quote_id = ? ORDER BY position ASC`,
    )
    .bind(quoteId)
    .all<{ id: number; public_id: string; position: number; name: string | null }>();
  return result.results ?? [];
}

async function loadRealQuoteCandidateRows(
  db: D1Database,
  quoteId: number,
): Promise<Map<number, ResolvedPageSlotCandidate[]>> {
  const result = await db
    .prepare(
      `SELECT fvs.id AS variant_section_id, fvs.slot_id AS slot_id,
              s.*
       FROM leadgen_funnel_variant_sections fvs
       JOIN leadgen_sections s ON s.id = fvs.section_id
       WHERE fvs.quote_id = ? AND fvs.slot_id IS NOT NULL
       ORDER BY fvs.id ASC`,
    )
    .bind(quoteId)
    .all<LeadgenSectionRow & { variant_section_id: number; slot_id: number }>();
  const bySlot = new Map<number, ResolvedPageSlotCandidate[]>();
  for (const r of result.results ?? []) {
    const { variant_section_id, slot_id, ...section } = r;
    const list = bySlot.get(slot_id) ?? [];
    list.push({ variant_section_id, section: omitUnsetDynamicSectionColumns(section) });
    bySlot.set(slot_id, list);
  }
  return bySlot;
}

// LeadGen Rework §4.3-11 fix (conductor extension round 3): a REAL shared page
// row (leadgen_funnel_pages, quote_id-owned) whose sections were authored
// DIRECTLY against that page (`leadgen_funnel_variant_sections.page_id` set)
// but with NO `leadgen_funnel_page_slots` row yet — the current shape until
// the shared-page pages+slots admin surface ships (§4.3-1 note: "Route wiring
// for POST/PUT /quotes/:id/shared-page is mid-flight in another round").
// loadRealQuoteCandidateRows requires `slot_id IS NOT NULL` (the fully-
// migrated pages+slots shape), so a page in THIS half-real shape resolved
// ZERO sections — undercounting the §4.3-11 progress total on the LIVE serve
// path relative to /sections/preview's own rough "quote_id section COUNT"
// convenience (sections-handlers.ts resolveSectionPreviewFrame), which counts
// every quote_id row regardless of slot_id. This reader closes that gap:
// every section keyed to a specific page by page_id, position-ordered,
// independent of slot_id.
async function loadDirectPageSections(
  db: D1Database,
  pageIds: number[],
): Promise<Map<number, (ResolvedFunnelSection & { variant_section_id: number })[]>> {
  const byPage = new Map<number, (ResolvedFunnelSection & { variant_section_id: number })[]>();
  if (pageIds.length === 0) return byPage;
  const result = await db
    .prepare(
      `SELECT fvs.page_id, fvs.id AS variant_section_id, fvs.position AS position,
              s.*
       FROM leadgen_funnel_variant_sections fvs
       JOIN leadgen_sections s ON s.id = fvs.section_id
       WHERE fvs.page_id IN (SELECT value FROM json_each(?))
       ORDER BY fvs.page_id ASC, fvs.position ASC`,
    )
    .bind(JSON.stringify(pageIds))
    .all<LeadgenSectionRow & { page_id: number; position: number; variant_section_id: number }>();
  for (const { page_id, position, variant_section_id, ...section } of result.results ?? []) {
    const list = byPage.get(page_id) ?? [];
    list.push({ position, variant_section_id, section: omitUnsetDynamicSectionColumns(section) });
    byPage.set(page_id, list);
  }
  return byPage;
}

// Quote-owned sections ordered by position (the synthetic-fallback source when
// a shared page has sections but no real page/slot rows).
async function getOrderedQuoteSections(
  db: D1Database,
  quoteId: number,
): Promise<(ResolvedFunnelSection & { variant_section_id: number })[]> {
  const result = await db
    .prepare(
      `SELECT fvs.id AS variant_section_id, fvs.position AS position,
              s.*
       FROM leadgen_funnel_variant_sections fvs
       JOIN leadgen_sections s ON s.id = fvs.section_id
       WHERE fvs.quote_id = ? ORDER BY fvs.position ASC`,
    )
    .bind(quoteId)
    .all<LeadgenSectionRow & { position: number; variant_section_id: number }>();
  const rows = result.results ?? [];
  return rows.map((r) => {
    const { position, variant_section_id, ...section } = r;
    return { position, variant_section_id, section: omitUnsetDynamicSectionColumns(section) };
  });
}

// The quote's shared first page(s), resolved to the SAME ResolvedFunnelPage
// shape the variant path produces. Fail-safe on a pre-M2 DB (no quote_id
// column): the read throws → caller degrades to [] (variant-pages-only plan).
export async function loadSharedPages(db: D1Database, quoteId: number): Promise<ResolvedFunnelPage[]> {
  const realPages = await loadRealQuotePageRows(db, quoteId);
  if (realPages.length > 0) {
    const pageIds = realPages.map((p) => p.id);
    const [slotsByPage, candidatesBySlot] = await Promise.all([
      loadRealSlotRows(db, pageIds),
      loadRealQuoteCandidateRows(db, quoteId),
    ]);
    // A slotless page uses its own page-linked sections, one fixed slot per row.
    const directByPage = await loadDirectPageSections(db, pageIds.filter((id) => !slotsByPage.has(id)));
    return composeSharedPages(realPages, slotsByPage, candidatesBySlot, directByPage);
  }
  // Synthetic fallback: quote-owned sections with no real page → ONE shared
  // page whose fixed slots are the sections in position order (§4.3-1 one page).
  const legacy = await getOrderedQuoteSections(db, quoteId);
  return syntheticSharedPages(quoteId, legacy);
}

function composeSharedPages(
  realPages: VariantPageRow[],
  slotsByPage: Map<number, VariantPageSlotRow[]>,
  candidatesBySlot: Map<number, ResolvedPageSlotCandidate[]>,
  directByPage: Map<number, SectionPlacement[]>,
): ResolvedFunnelPage[] {
  const pages = composeVariantPages(realPages, slotsByPage, candidatesBySlot);
  for (const page of pages) {
    if (page.slots.length === 0) {
      // The attachment id makes these synthetic slots unique across pages.
      page.slots = (directByPage.get(page.id) ?? []).map(row => fixedSlot(-row.variant_section_id, row.position, row));
    }
  }
  return pages;
}

function syntheticSharedPages(quoteId: number, legacy: SectionPlacement[]): ResolvedFunnelPage[] {
  if (legacy.length === 0) return [];
  return [
    {
      id: -1_000_000, // negative sentinel (real page ids are AUTOINCREMENT >= 1)
      public_id: `lgpg_shared_q${quoteId}`,
      position: 0,
      name: null,
      slots: legacy.map((row, i) => fixedSlot(-(1_000_000 + i + 1), i, row)),
    },
  ];
}

// Flatten pages -> slots -> ALL candidates into the session-independent flat
// list `ResolvedActivatedFunnel.sections` needs (config-dto/serve/auction
// consumers — see the module-header note). Order: page.position, slot.
// position, candidate insertion order (stable, DB `id ASC`).
export function sectionsFromPages(pages: readonly ResolvedFunnelPage[]): ResolvedFunnelSection[] {
  const out: ResolvedFunnelSection[] = [];
  let position = 0;
  for (const page of pages) {
    for (const slot of page.slots) {
      for (const candidate of slot.candidates) {
        // Cache hits rebuild this list from stored pages. Both views share the section record.
        out.push({ position: position++, section: omitUnsetDynamicSectionColumns(candidate.section) });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Round-4 P3a — per-attempt plan resolution (server-side, ONCE per attempt)
// ---------------------------------------------------------------------------

// The entry-known context a slot RULE or slot A/B hash may use. `hour`/
// `weekday` are SERVER-clock (UTC) at resolution time — a DIFFERENT,
// documented semantic from the client-side visitor-LOCAL __hour/__weekday
// P2a added for CTA display rules (those evaluate per-render, client-side;
// this evaluates ONCE, server-side, at plan-resolution time — dayparting for
// WHICH SECTION SHOWS, not a live per-request UI toggle).
export interface EntryKnownContext {
  state?: string;
  device?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_content?: string;
  utm_campaign?: string;
  // M10 (§4.3-3a): the server-derived OS bucket, joined to the entry-known
  // routing universe with the same client/server parity intent as `device`.
  // Optional — a caller that does not derive it (or a pre-M10 reverse lookup)
  // leaves it unset and os-conditioned rules simply never match.
  os?: string;
  hour: number;
  weekday: number;
}

// M10: derive the OS bucket from a User-Agent string, EXACTLY where state/
// device derive (server-side). Match order is contract-M10 VERBATIM — first
// match wins, case-sensitive substrings as written:
//   iPhone/iPad/iPod → ios; Android → android; "Windows NT" → windows;
//   "Mac OS X" → macos; Linux → linux; else other.
// (iOS is tested before macOS because an iPad UA also contains "Mac OS X".)
export type LeadgenOs = "ios" | "android" | "windows" | "macos" | "linux" | "other";
export function deriveOs(userAgent: string | null | undefined): LeadgenOs {
  const ua = userAgent ?? "";
  if (ua.includes("iPhone") || ua.includes("iPad") || ua.includes("iPod")) return "ios";
  if (ua.includes("Android")) return "android";
  if (ua.includes("Windows NT")) return "windows";
  if (ua.includes("Mac OS X")) return "macos";
  if (ua.includes("Linux")) return "linux";
  return "other";
}

export type SlotAssignmentReason = "fixed" | "slot_rule" | "slot_ab";

export interface ResolvedSlotWinner {
  page_id: string;
  slot_id: number;
  section_public_id: string;
  assignment_reason: SlotAssignmentReason;
}

export interface ResolvedPagePlanEntry {
  page_id: string;
  section_public_ids: string[]; // this page's winning sections, in slot order
}

export interface ResolvedPagePlan {
  pages: ResolvedPagePlanEntry[];
  winners: ResolvedSlotWinner[]; // flat, for analytics/engine lookup by section_public_id
  hash: string;
}

// Resolve ONE slot to its winning candidate. Never throws; a malformed/
// inconsistent rules_json (e.g. an unknown default_section_id) degrades to
// the slot's FIRST candidate (fail-safe — a slot must always resolve to
// something rather than leave a page with a missing section).
function resolveSlot(
  page: ResolvedFunnelPage,
  slot: ResolvedPageSlot,
  ctx: EntryKnownContext,
  sessionId: string,
): { section_public_id: string; reason: SlotAssignmentReason } {
  const byId = new Map(slot.candidates.map((c) => [c.section.id, c.section.public_id]));
  const first = slot.candidates[0]?.section.public_id ?? "";

  if (slot.rules !== null) {
    const flatCtx: Record<string, unknown> = {
      state: ctx.state ?? "",
      device: ctx.device ?? "",
      utm_source: ctx.utm_source ?? "",
      utm_medium: ctx.utm_medium ?? "",
      utm_content: ctx.utm_content ?? "",
      utm_campaign: ctx.utm_campaign ?? "",
      hour: ctx.hour,
      weekday: ctx.weekday,
    };
    for (const c of slot.rules.cases) {
      if (conditionsMatch(c.conditions, flatCtx)) {
        return { section_public_id: byId.get(c.section_id) ?? first, reason: "slot_rule" };
      }
    }
    return { section_public_id: byId.get(slot.rules.default_section_id) ?? first, reason: "slot_rule" };
  }

  if (slot.ab_allocations !== null && slot.ab_allocations.length > 0) {
    // Per-slot decorrelation (refines the dispatch's page_id:slot_revision:
    // session_id shorthand — a page with TWO A/B slots at the same revision
    // would otherwise draw the IDENTICAL bucket for both; slot.id makes each
    // slot's hash independent, matching the stated "per-slot decorrelation"
    // property literally).
    const bucket = abBucket(`${page.public_id}:${slot.id}`, slot.slot_revision, sessionId);
    const shims = slot.ab_allocations.map((a) => ({
      variant_label: String(a.section_id),
      traffic_allocation_bp: a.bp,
    }));
    const picked = pickVariantByBucket(bucket, shims);
    const sectionId = Number(picked.variant_label);
    return { section_public_id: byId.get(sectionId) ?? first, reason: "slot_ab" };
  }

  // Fixed slot (0 or 1 candidate — validated at save to be exactly 1).
  return { section_public_id: first, reason: "fixed" };
}

// The FULL per-attempt resolution: every page's every slot resolved ONCE
// (rules-first, else A/B, else fixed), producing the ordered page plan +
// its deterministic hash (attempt.ts signs this hash into the token).
export function resolvePagePlan(
  pages: readonly ResolvedFunnelPage[],
  ctx: EntryKnownContext,
  sessionId: string,
): ResolvedPagePlan {
  const planPages: ResolvedPagePlanEntry[] = [];
  const winners: ResolvedSlotWinner[] = [];
  for (const page of pages) {
    const sectionIds: string[] = [];
    for (const slot of page.slots) {
      if (slot.candidates.length === 0) continue; // an empty slot contributes nothing (defensive)
      const { section_public_id, reason } = resolveSlot(page, slot, ctx, sessionId);
      sectionIds.push(section_public_id);
      winners.push({
        page_id: page.public_id,
        slot_id: slot.id,
        section_public_id,
        assignment_reason: reason,
      });
    }
    planPages.push({ page_id: page.public_id, section_public_ids: sectionIds });
  }
  const hash = sha256Hex(
    JSON.stringify(winners.map((w) => `${w.page_id}:${w.slot_id}:${w.section_public_id}`)),
  );
  return { pages: planPages, winners, hash };
}

// Parse the four standard UTMs off a landing URL's query string — the SAME
// vocabulary the client's acquisitionParams(location.search) /
// runtime-context.ts traffic slice use. Malformed/absent -> {} (never
// throws; a slot rule referencing an unparseable field just evaluates false).
type LandingUtms = Pick<EntryKnownContext, "utm_source" | "utm_medium" | "utm_content" | "utm_campaign">;
export function parseUtmFromLandingUrl(landingUrl: string): LandingUtms {
  if (landingUrl === "") return {};
  try {
    const params = new URL(landingUrl).searchParams;
    const out: LandingUtms = {};
    const source = params.get("utm_source");
    const medium = params.get("utm_medium");
    const content = params.get("utm_content");
    const campaign = params.get("utm_campaign");
    if (source !== null && source !== "") out.utm_source = source;
    if (medium !== null && medium !== "") out.utm_medium = medium;
    if (content !== null && content !== "") out.utm_content = content;
    if (campaign !== null && campaign !== "") out.utm_campaign = campaign;
    return out;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// §10/S5.1 removal note — Round-4 P4a (D-2) funnel ROUTING rules (rule model v2)
// ---------------------------------------------------------------------------
//
// This section used to hold the FIRST-generation per-VARIANT routing-rule model
// (`route_funnel_variant` rows in leadgen_funnel_rules, condition groups over an
// ENTRY-known field registry + CHECKPOINT auto-derivation, two evaluation planes,
// Image42's "rules of which funnel name each user sees"). Migration M3 moved
// every such row OUT of leadgen_funnel_rules into the quote-scoped
// leadgen_quote_routing_rules table (§4.3-4/§4.3-9 below) and tightened
// leadgen_funnel_rules' rule_type CHECK to forbid it going forward — the ENTIRE
// evaluation chain this comment used to introduce (RoutingRuleRow/
// ParsedRoutingRule/RoutingMatch, isEntryOnly/parseRoutingRule/loadRoutingRules,
// byPriorityAsc/evaluateEntryRouting/evaluateCheckpointRouting,
// deriveRuleCheckpointPage/deriveCheckpointPages, detectRoutingRuleConflicts,
// isActiveRoutingTargetOnFunnel, and this ROUTING_ENTRY_KNOWN_FIELDS registry)
// was verified to have ZERO live callers left anywhere (every caller either had
// none at all, or — isActiveRoutingTargetOnFunnel / detectRoutingRuleConflicts —
// queried/filtered on `rule_type = 'route_funnel_variant'`, a value the schema
// can no longer produce, making the branch permanently unreachable) and was
// deleted. The M3 replacement (ParsedQuoteRule / loadQuoteRoutingRules /
// evaluateQuoteEntryRouting / evaluateQuoteCheckpointRouting /
// deriveQuoteCheckpointPages, below) is the live mechanism; it reuses this
// section's SHARED helpers that survive unchanged: `parseRoutingConditions`,
// `entryFlatCtx`, `fieldToPageIndex`, `computeResumeSection`,
// `checkpointPageAnchors`. rule-checkpoint.ts's OWN os-inclusive
// `ENTRY_KNOWN_ROUTING_FIELDS` (not this file's registry) is what the live
// quote-rule model uses for entry-plane classification.

// D1 JSON-parse safety: a corrupt/absent blob degrades to "no conditions"
// (never throws). Empty groups = a catch-all rule (matches all traffic).
function parseRoutingConditions(raw: string): LeadgenRuleConditions {
  try {
    const p = JSON.parse(raw) as unknown;
    if (p !== null && typeof p === "object" && Array.isArray((p as { groups?: unknown }).groups)) {
      return p as LeadgenRuleConditions;
    }
  } catch {
    /* fall through */
  }
  return { groups: [] };
}

// The entry-attribute evaluation map (bare field names — "state"/"utm_source"/
// … — the SAME names the slot-rule ctx uses).
//
// OWNER 2026-09-01: utm_campaign used to be assigned utm_content's value here —
// so an operator who built a rule on the campaign was silently testing the
// creative id. It now carries its own captured param.
function entryFlatCtx(ctx: EntryKnownContext): Record<string, unknown> {
  return {
    state: ctx.state ?? "",
    device: ctx.device ?? "",
    utm_source: ctx.utm_source ?? "",
    utm_medium: ctx.utm_medium ?? "",
    utm_content: ctx.utm_content ?? "",
    utm_campaign: ctx.utm_campaign ?? "",
    os: ctx.os ?? "", // M10 — joined to the entry-known evaluation context
    hour: ctx.hour,
    weekday: ctx.weekday,
  };
}

// R2 P1 §① — expandPublicComponents (config-dto's 1:1 projector, §10/M6) does
// NOT descend into a QuestionGrid's own `children`: each child answers its
// OWN field (owner A.1 #1 — "Each one of this questions is answering another
// field"), so any seam deriving the variant's known/routable internal_field
// universe from content_json must see them too. One level only (a grid child
// is schema-restricted to a leaf question type — registry.ts: "children are
// question components only" — never another grid). Exported so
// runtime-routes.ts's checkpointKnownFields (the SAME non-recursive gap)
// reuses this ONE walk instead of a second copy.
export function expandWithGridChildren(node: LeadgenComponentNode): PublicSectionComponent[] {
  const out: PublicSectionComponent[] = [];
  for (const comp of expandPublicComponents(node)) {
    out.push(comp);
    if (Array.isArray(comp.children)) out.push(...comp.children);
  }
  return out;
}

// internal_field -> page index (0-based, page.position order) over a variant's
// pages: a field becomes answerable at the page whose ANY candidate section
// maps it; a field on multiple pages maps to its MAX (last) page (all known
// only after the last). Uses config-dto's ONE parser/expander (MQG rows +
// Address roles expand to their real internal_fields) PLUS expandWithGrid-
// Children's one extra level for a QuestionGrid's own children (R2 P1 §①).
// STABLE across attempts (candidate-based, not winner-based) — the engine
// page index == this index.
export function fieldToPageIndex(pages: readonly ResolvedFunnelPage[]): Map<string, number> {
  const out = new Map<string, number>();
  pages.forEach((page, idx) => {
    for (const slot of page.slots) {
      for (const c of slot.candidates) {
        for (const node of parseSectionComponents(c.section.content_json ?? "")) {
          for (const comp of expandWithGridChildren(node)) {
            const f = comp.internal_field;
            if (f !== undefined && f !== "") out.set(f, idx); // later page overwrites -> max
          }
        }
      }
    }
  });
  return out;
}

// P4a: the prefix-rule RESUME point after a mid-funnel switch — the target
// plan's FIRST page carrying any unanswered REQUIRED field (carried answers by
// field name; no question repeats). Returns "" when EVERY target required field
// is already satisfied → the attempt proceeds directly to the auction. Winners
// are the FLAT per-slot list (attempt.ts page_plan); pages carry the section
// rows the required-field extraction reads (config-dto's ONE expander PLUS
// expandWithGridChildren's one extra level for a QuestionGrid's own
// independently-required children, R2 P1 §①).
export function computeResumeSection(
  winners: readonly ResolvedSlotWinner[],
  pages: readonly ResolvedFunnelPage[],
  answers: Readonly<Record<string, unknown>>,
  // The pages of the funnel the visitor comes from. A page outside them that
  // asks nothing required (a text, an optional question) is new to the visitor
  // and must be shown: it can't count as already answered.
  from?: readonly Pick<ResolvedFunnelPage, "public_id">[],
): string {
  const known = from && new Set(from.map(page => page.public_id));
  const reqBySection = new Map<string, string[]>();
  for (const page of pages) {
    for (const slot of page.slots) {
      for (const c of slot.candidates) {
        if (reqBySection.has(c.section.public_id)) continue;
        const req: string[] = [];
        for (const node of parseSectionComponents(c.section.content_json ?? "")) {
          for (const comp of expandWithGridChildren(node)) {
            if (comp.required === true && comp.internal_field !== undefined && comp.internal_field !== "") {
              req.push(comp.internal_field);
            }
          }
        }
        reqBySection.set(c.section.public_id, req);
      }
    }
  }
  const answered = (f: string): boolean => {
    const v = answers[f];
    return v !== undefined && v !== null && String(v) !== "";
  };
  // Group winners into pages in first-seen page_id order (== page order).
  const order: string[] = [];
  const byPage = new Map<string, string[]>();
  for (const w of winners) {
    let list = byPage.get(w.page_id);
    if (list === undefined) {
      list = [];
      byPage.set(w.page_id, list);
      order.push(w.page_id);
    }
    list.push(w.section_public_id);
  }
  for (const pid of order) {
    const sids = byPage.get(pid) ?? [];
    if (known && !known.has(pid) && sids.every(sid => !reqBySection.get(sid)?.length)) return sids[0]!;
    for (const sid of sids) {
      const req = reqBySection.get(sid) ?? [];
      if (req.some((f) => !answered(f))) return sids[0] ?? sid;
    }
  }
  return "";
}

// Convert checkpoint PAGE NUMBERS (deriveQuoteCheckpointPages) to their ANCHOR
// (first winning) section_public_id, over the RESOLVED plan's page entries —
// the wire form the engine echo carries. Byte-lean by design: the client can
// then gate on `currentSection().section_public_id` membership directly (it
// is always the page's anchor per the P3a same-screen-page model — the FIRST
// section of whatever page store.setSectionIndex entered), with NO client-side
// page-number lookup at all. A page number outside the resolved plan (should
// not happen — checkpoint pages are derived from the SAME variant's pages)
// is defensively skipped rather than emitting an unresolvable anchor.
export function checkpointPageAnchors(
  checkpointPageIndexes: readonly number[],
  planPages: readonly ResolvedPagePlanEntry[],
): string[] {
  const out: string[] = [];
  for (const idx of checkpointPageIndexes) {
    const sid = planPages[idx]?.section_public_ids[0];
    if (sid !== undefined) out.push(sid);
  }
  return out;
}

// §10/S5.1: getActiveVariantByIdOnFunnel deleted — its sole caller,
// isActiveRoutingTargetOnFunnel (the OLD per-variant routing widening this
// sweep removed from resolveActivatedFunnelByVariant), is gone, leaving this
// helper with 0 references anywhere (P5 orphan-scan tier-1 GATING).

// ---------------------------------------------------------------------------
// LeadGen Rework §4.3-4/§4.3-9 — QUOTE-scoped multi-action routing (rule v3)
// ---------------------------------------------------------------------------
//
// Routing moved from per-VARIANT single-action rules (leadgen_funnel_rules,
// removed from that table in M3) to QUOTE-scoped multi-action rules
// (leadgen_quote_routing_rules). A rule targets a FUNNEL (target_funnel_id),
// carries a full action set (target_funnel / feed_name / value_multiplier /
// redirect_pct + redirect_target), and its PLANE is derived from its condition
// fields (rule-checkpoint.ts). Selection (§4.3-4): priority ASC (1 = highest;
// tie → lower id first, the SELECT's `ORDER BY priority ASC, id ASC`), the
// first matching rule applies its ENTIRE action set, no merging across rules.

// A quote routing rule as READ for server evaluation. `entry_only` = every
// condition field is entry-known (os-inclusive, §4.3-3a) → ENTRY plane; else a
// CHECKPOINT-plane rule (shared or in-funnel).
export interface ParsedQuoteRule {
  public_id: string;
  hash: string;
  priority: number;
  conditions: LeadgenRuleConditions;
  match_mode: "any" | "all";
  entry_only: boolean;
  // action set (each optional individually; ≥1 enforced at save by S1.4):
  target_funnel_id: number | null;
  feed_name: string | null;
  value_multiplier: number | null;
  redirect_pct: number | null;
  target_offer_id: number | null;
  redirect_url: string | null;
  redirect_url_allowlisted: boolean;
  // 0061 "Present only this offer" — the attempt's auction runs with this
  // offer as its only participant (recorded on the routing outcome).
  force_offer_id: number | null;
}

interface QuoteRuleRow {
  public_id: string;
  conditions_json: string;
  conditions_hash: string;
  priority: number;
  match_mode: string | null;
  target_funnel_id: number | null;
  feed_name: string | null;
  value_multiplier: number | null;
  redirect_pct: number | null;
  target_offer_id: number | null;
  redirect_url: string | null;
  redirect_url_allowlisted: number | null;
  force_offer_id: number | null;
}

function conditionFieldsOf(conditions: LeadgenRuleConditions): string[] {
  return (conditions.groups ?? []).map((g) => g.field);
}

export function parseQuoteRoutingRule(row: QuoteRuleRow): ParsedQuoteRule {
  const conditions = parseRoutingConditions(row.conditions_json);
  return {
    public_id: row.public_id,
    hash: row.conditions_hash,
    priority: row.priority,
    conditions,
    match_mode: row.match_mode === "any" ? "any" : "all",
    entry_only: isQuoteRuleEntryPlane(conditionFieldsOf(conditions)),
    target_funnel_id: row.target_funnel_id,
    feed_name: row.feed_name,
    value_multiplier: row.value_multiplier,
    redirect_pct: row.redirect_pct,
    target_offer_id: row.target_offer_id,
    redirect_url: row.redirect_url,
    redirect_url_allowlisted: row.redirect_url_allowlisted === 1,
    force_offer_id: row.force_offer_id ?? null,
  };
}

// A snapshot must distinguish an empty rule set from a failed read. Caching
// the latter as [] could route visitors past a rule until the next publish.
export async function readQuoteRoutingRules(db: D1Database, quoteId: number): Promise<ParsedQuoteRule[]> {
  const res = await db
    .prepare(
      `SELECT public_id, conditions_json, conditions_hash, priority, match_mode,
              target_funnel_id, feed_name, value_multiplier, redirect_pct,
              target_offer_id, redirect_url, redirect_url_allowlisted, force_offer_id
       FROM leadgen_quote_routing_rules
       WHERE quote_id = ? AND status = 'active'
       ORDER BY priority ASC, id ASC`,
    )
    .bind(quoteId)
    .all<QuoteRuleRow>();
  return (res.results ?? []).map(parseQuoteRoutingRule);
}

// A quote's ACTIVE routing rules, priority ASC then id ASC (§4.3-4). Fail-safe
// (loadRoutingRules discipline): a query failure (a pre-M3 DB with no
// leadgen_quote_routing_rules table, a transient read hiccup) degrades to "no
// rules" rather than 500ing every /lg shell serve — an unreadable rule set can
// only ever SUPPRESS a routing effect, never fabricate one.
export async function loadQuoteRoutingRules(db: D1Database, quoteId: number): Promise<ParsedQuoteRule[]> {
  try {
    return await readQuoteRoutingRules(db, quoteId);
  } catch {
    return [];
  }
}

// The matched rule's ENTIRE action set (§4.3-9) — never a partial merge.
export interface QuoteRoutingMatch {
  // S6.2 fix round: NULLABLE. §4.3-4/§4.3-9 — the winner is the first
  // condition-matching rule REGARDLESS of which actions it carries (M3's
  // ≥1-action save gate permits a redirect-only or feed-only rule; it is a
  // valid authored winner). null means the winner carries no funnel action —
  // callers fall through to the default-funnel semantics (§4.3-7), NEVER to a
  // lower-priority rule (that would violate first-match-wins).
  target_funnel_id: number | null;
  // The rule's own identity — the §4.3-9 redirect leg's session-sticky bucket
  // is keyed on it (shouldRedirectForSession(ruleKey=public_id)) so one rule's
  // redirect split never correlates with another rule's or an A/B test's.
  public_id: string;
  hash: string;
  feed_name: string | null;
  value_multiplier: number | null;
  redirect_pct: number | null;
  target_offer_id: number | null;
  redirect_url: string | null;
  redirect_url_allowlisted: boolean;
  force_offer_id: number | null;
}

function quoteMatch(r: ParsedQuoteRule): QuoteRoutingMatch {
  return {
    target_funnel_id: r.target_funnel_id, // may be null (S6.2: a valid, action-carrying winner)
    public_id: r.public_id,
    hash: r.hash,
    feed_name: r.feed_name,
    value_multiplier: r.value_multiplier,
    redirect_pct: r.redirect_pct,
    target_offer_id: r.target_offer_id,
    redirect_url: r.redirect_url,
    redirect_url_allowlisted: r.redirect_url_allowlisted,
    force_offer_id: r.force_offer_id,
  };
}

// OWNER 2026-10-18 — "Share of traffic" (e.g. "10% of all traffic runs a
// different funnel"). Prior owner ruling reused (auction waterfalls, #209):
// shares split like an A/B test — each share is its own slice, slices never
// overlap, total ≤ 100%, the leftover gets normal behaviour.
//
// The visitor the routing rules are evaluated for: the quote (salts the
// bucket) + the ko_sid session (places the visitor). Every live evaluator call
// site passes it (shell serve, /lg/attempt attribution, /lg/ck checkpoint).
export interface RoutingVisitor {
  quote_public_id: string;
  session_id: string;
}

// The quote's ACTIVE rules that carry a share condition take consecutive
// slices of ONE per-visitor bucket — sha256("routing_share:" + quote_public_id
// + ":" + session_id) % 10000, the trafficBucket/abBucket shape — in rule
// priority order (priority ASC, id ASC: loadQuoteRoutingRules' ORDER BY, kept
// by the stable priority sort). Returns the public_id of the rule whose slice
// holds this visitor, or null (no session, no share rules, or the leftover).
// Same visitor + same rules ⇒ same owner on every request (sticky for the
// ko_sid cookie's lifetime, like A/B). A rule whose stored share is unusable
// owns no slice. Disabled rules never reach here (loadQuoteRoutingRules reads
// status='active' only), so disabling a rule frees its slice.
function routingShareOwner(rules: readonly ParsedQuoteRule[], visitor: RoutingVisitor | undefined): string | null {
  if (visitor === undefined || visitor.session_id === "") return null;
  const sharers = [...rules].sort((a, b) => a.priority - b.priority).filter((r) => routingSharePct(r.conditions) !== null);
  if (sharers.length === 0) return null;
  const bucket = trafficBucket(`routing_share:${visitor.quote_public_id}`, visitor.session_id);
  const hit = pickTrafficSlice(sharers, (r) => routingSharePct(r.conditions) ?? 0, bucket);
  return hit === null ? null : hit.item.public_id;
}

// One rule's conditions over the flat context. A share condition is met when
// this visitor's bucket lies in THIS rule's slice (shareOwner); the rule's
// other conditions combine with it under its match mode exactly as before (the
// share entry is evaluated as a yes/no fact through the same conditionsMatch).
// The save gate refuses a share inside an "or" group (orGroupConditionError);
// the entry's or_group is still carried over so the fact is evaluated in
// exactly the unit the stored rule names.
function quoteRuleMatches(r: ParsedQuoteRule, flat: Readonly<Record<string, unknown>>, shareOwner: string | null): boolean {
  const groups = r.conditions.groups ?? [];
  if (!groups.some((g) => g.field === TRAFFIC_SHARE_ROUTING_FIELD)) return conditionsMatch(r.conditions, flat, r.match_mode);
  const shareAsFact: LeadgenRuleConditions = {
    groups: groups.map((g) =>
      g.field === TRAFFIC_SHARE_ROUTING_FIELD
        ? { field: g.field, op: "eq" as const, value: true, ...(g.or_group !== undefined ? { or_group: g.or_group } : {}) }
        : g,
    ),
  };
  return conditionsMatch(shareAsFact, { ...flat, [TRAFFIC_SHARE_ROUTING_FIELD]: shareOwner === r.public_id }, r.match_mode);
}

// ENTRY plane (§4.3-3a): the highest-priority entry-only rule matching the
// request attributes — or null. Rules already arrive priority-sorted from
// loadQuoteRoutingRules; the defensive re-sort keeps §4.3-4 intact for a
// future/alternate caller handing over an unsorted array (a stable sort
// preserves id-order for a genuine priority tie).
//
// S6.2 fix round: the winner is the first CONDITION match, full stop — it is
// NO LONGER required to carry a target_funnel_id. §4.3-4 "first match wins
// entirely" and M3's ≥1-action save gate together mean a redirect-only or
// feed-only rule is a legitimate, higher-priority winner that must PREEMPT a
// lower-priority funnel-carrying rule (the prior `|| r.target_funnel_id ===
// null` skip let such a winner go invisible, so a lower-priority rule's
// funnel incorrectly won — a first-match-wins violation). Every caller
// (resolveActivatedFunnel below, runtime-routes.ts's /lg/attempt outcome
// re-confirmation, resolveEntryRedirect) already treats a null
// target_funnel_id as "no funnel action → fall through to the default-funnel
// semantics (§4.3-7)" rather than "no match" — so this is safe to widen here,
// the single shared evaluation point every entry-plane caller shares.
//
// `visitor` (2026-10-18): places the visitor for share-of-traffic conditions
// (routingShareOwner). Absent ⇒ no session ⇒ a share condition never matches.
export function evaluateQuoteEntryRouting(
  rules: readonly ParsedQuoteRule[],
  ctx: EntryKnownContext,
  visitor?: RoutingVisitor,
): QuoteRoutingMatch | null {
  const flat = entryFlatCtx(ctx);
  const shareOwner = routingShareOwner(rules, visitor);
  for (const r of [...rules].sort((a, b) => a.priority - b.priority)) {
    if (!r.entry_only) continue;
    if (quoteRuleMatches(r, flat, shareOwner)) return quoteMatch(r);
  }
  return null;
}

// S6.2 fix round — shared by every caller that must re-CONFIRM an entry-plane
// match's implied funnel choice against a funnel that was ALREADY served
// (rather than re-deriving it): runtime-routes.ts's /lg/attempt independently
// re-evaluates entry routing over a fresh entryCtx (a SEPARATE HTTP request
// from the shell-serve that already chose `servedFunnelId`, the documented
// "OPEN CONCERN" clock-boundary caveat) and must decide whether to trust that
// re-evaluation's match enough to record its feed_name/value_multiplier.
//   • A funnel-carrying winner (target_funnel_id set) agrees iff it names the
//     EXACT served funnel — unchanged from pre-S6.2 behavior.
//   • A winner with NO funnel action (redirect-only/feed-only, target_funnel_id
//     null) implies its funnel choice fell through to the quote's DEFAULT
//     funnel (§4.3-7) — so it agrees iff the served funnel IS that default.
//     When the quote has no default set, there is no further signal available
//     without an extra funnels query; trusted (best-effort, matches the
//     existing non-blocking attribution posture — the outcome recording this
//     guards is itself wrapped in a swallow-all try/catch).
export function entryMatchImpliesFunnel(
  match: QuoteRoutingMatch,
  servedFunnelId: number,
  quoteDefaultFunnelId: number | null,
): boolean {
  if (match.target_funnel_id !== null) return match.target_funnel_id === servedFunnelId;
  return quoteDefaultFunnelId === null || servedFunnelId === quoteDefaultFunnelId;
}

// CHECKPOINT plane (§4.3-3b/c): the highest-priority checkpoint rule (>=1 answer
// field) matching entry attributes UNION the server-re-normalized answers AND
// naming a target funnel — or null. Evaluating over the CURRENTLY-answered
// fields scopes a class-(c) in-funnel rule to a visitor whose current funnel
// actually collects those fields (an unanswered field never matches).
//
// UNCHANGED by the S6.2 fix round (scoped to the ENTRY plane — the coordinator's
// grounding questions, required regressions, and #11C's own worked example are
// all entry-plane; a checkpoint-plane winner with no funnel action would need
// NEW recording semantics /lg/ck does not have today — a "matched, no switch,
// but still record feed/multiplier" outcome shape the contract does not define
// — so this filter is deliberately left in place rather than invented; see the
// S6.2 follow-up report's open concern).
// `visitor` (2026-10-18): as evaluateQuoteEntryRouting — the SAME slices (every
// active share rule, entry or checkpoint plane, takes its slice in one space).
export function evaluateQuoteCheckpointRouting(
  rules: readonly ParsedQuoteRule[],
  ctx: EntryKnownContext,
  answers: Readonly<Record<string, unknown>>,
  visitor?: RoutingVisitor,
): QuoteRoutingMatch | null {
  const flat = { ...entryFlatCtx(ctx), ...answers };
  const shareOwner = routingShareOwner(rules, visitor);
  for (const r of [...rules].sort((a, b) => a.priority - b.priority)) {
    if (r.entry_only || r.target_funnel_id === null) continue;
    if (quoteRuleMatches(r, flat, shareOwner)) return quoteMatch(r);
  }
  return null;
}

// A number identifies a governed offer whose click route must be resolved.
// A string is an allowlisted raw location. Null keeps the visitor in the funnel.
export function selectEntryRedirectTarget(match: QuoteRoutingMatch | null, sessionId: string): number | string | null {
  if (match === null || match.redirect_pct === null || match.force_offer_id !== null) return null;
  if (!shouldRedirectForSession(match.redirect_pct, match.public_id, sessionId)) return null;
  if (match.target_offer_id !== null) return match.target_offer_id;
  return match.redirect_url_allowlisted ? match.redirect_url : null;
}

interface RedirectOfferRow {
  public_id: string;
  banner_url_template: string | null;
}

export function offerEntryRedirectLocation(offer: RedirectOfferRow | null): string | null {
  // Provider offers without their own click URL would return 204 at /lg/lc.
  if (offer === null || offer.public_id === "" || !offerHasOwnClickUrl(offer.banner_url_template)) return null;
  return `/lg/lc/${encodeURIComponent(offer.public_id)}`;
}

export async function loadOfferEntryRedirectLocation(db: D1Database, offerId: number): Promise<string | null> {
  const offer = await db
    .prepare("SELECT public_id, banner_url_template FROM leadgen_offers WHERE id = ? LIMIT 1")
    .bind(offerId)
    .first<RedirectOfferRow>();
  return offerEntryRedirectLocation(offer);
}

// LeadGen Rework §4.3-9 — the live ENTRY-plane REDIRECT leg. Evaluated at the
// /lg shell serve (serve.ts, the visitor's entry point). The matched entry rule
// (the SAME first-match-wins rule that pre-selected the funnel) may carry a
// `redirect_pct`: its share of matched sessions is redirected to the redirect
// TARGET *instead of* our funnel; the remainder fall through to the served
// funnel (feed/multiplier recorded when the engine then calls /lg/attempt).
//
// The split is the EXISTING gated + sticky machinery (funnel.ts
// shouldRedirectForSession, keyed on the rule's public_id): pure function of
// (rule, session) — deterministic, so a redirected session stays redirected on
// reload (§4.3-6 sticky) and the ~pct% split holds across sessions. `?? 0`
// semantics: NULL/0 pct ⇒ never; 100 ⇒ always.
//
// Destination (returns the URL to 302 to, else null = no redirect → continue):
//   • target_offer_id → the OFFER-GOVERNED URL: the same-origin governed click
//     route /lg/lc/<offer_public_id> — click.ts re-resolves the offer's
//     destination + governs the click ("through the existing offer-url
//     resolution used by /lg/lc"). A missing/deleted offer ⇒ null.
//   • redirect_url → the raw URL, honored ONLY when redirect_url_allowlisted is
//     true — a RUNTIME fail-closed re-check independent of the admin save gate,
//     so a saved-flag mismatch can never 302 to a non-allowlisted host.
// No redirect target, this session outside the bucket, or an unresolvable /
// non-allowlisted target all ⇒ null (fail CLOSED — never a broken redirect).
export async function resolveEntryRedirect(
  db: D1Database,
  quote: { id: number; public_id: string },
  ctx: EntryKnownContext,
  sessionId: string,
  rules?: readonly ParsedQuoteRule[],
): Promise<string | null> {
  const match = evaluateQuoteEntryRouting(rules ?? await loadQuoteRoutingRules(db, quote.id), ctx, {
    quote_public_id: quote.public_id,
    session_id: sessionId,
  });
  const target = selectEntryRedirectTarget(match, sessionId);
  if (typeof target !== "number") return target;
  try {
    return await loadOfferEntryRedirectLocation(db, target);
  } catch {
    return null; // fail-safe: an unreadable offer row never redirects
  }
}

// The DISTINCT checkpoint page indexes (over the RESOLVED plan's combined pages)
// the /lg/attempt echo carries so the engine knows which page-completions to
// POST /lg/ck at. Quote-rule twin of deriveCheckpointPages: os-inclusive
// entry-known skip (§4.3-3a) so an `os` condition alongside an answer field
// never mis-derives the checkpoint to the last page. Empty when the quote has
// no checkpoint-plane rules.
export function deriveQuoteCheckpointPages(
  pages: readonly ResolvedFunnelPage[],
  rules: readonly ParsedQuoteRule[],
): number[] {
  const checkpointRules = rules.filter((r) => !r.entry_only && r.target_funnel_id !== null);
  if (checkpointRules.length === 0 || pages.length === 0) return [];
  const f2p = fieldToPageIndex(pages);
  const lastPage = pages.length - 1;
  const set = new Set<number>();
  for (const r of checkpointRules) {
    let max = -1;
    for (const g of r.conditions.groups ?? []) {
      if (ENTRY_KNOWN_ROUTING_FIELDS.has(g.field)) continue;
      const p = f2p.get(g.field);
      max = Math.max(max, p === undefined ? lastPage : p);
    }
    set.add(max === -1 ? lastPage : max);
  }
  return [...set].filter((p) => p >= 0).sort((a, b) => a - b);
}

// A/B-assign a variant within a funnel at funnel ENTRY (§4.3-10): a RUNNING test
// buckets the session across the funnel's active variants (ab_hash); with no
// running test the largest share serves (single_control), with ties
// going to the oldest active version. Returns null
// only when the funnel has NO active variant (a mis-activated funnel → 404).
export interface FunnelEntryVariants<V extends AbVariantLike> {
  abTest: Pick<LeadgenFunnelAbTestRow, "public_id" | "revision"> | null;
  variants: V[];
}

export async function loadFunnelEntryVariants(
  db: D1Database,
  funnelId: number,
  hasSession = true,
): Promise<FunnelEntryVariants<LeadgenFunnelVariantRow>> {
  if (!hasSession) {
    const control = await getControlVariantForFunnel(db, funnelId);
    return { abTest: null, variants: control === null ? [] : [control] };
  }
  const [abTest, variants] = await Promise.all([
    getRunningAbTestForFunnel(db, funnelId),
    getActiveVariantsForFunnel(db, funnelId),
  ]);
  if (abTest !== null) return { abTest, variants };
  const winner = servedVersion(variants);
  return { abTest, variants: winner ? [winner] : [] };
}

export function selectFunnelEntryVariant<V extends AbVariantLike>(
  { abTest, variants }: FunnelEntryVariants<V>,
  sessionId: string,
  routedHash: string | null = null,
): { variant: V; assignment: FunnelAssignment } | null {
  const first = variants[0];
  if (first === undefined) return null;
  let variant = first;
  let assignment: FunnelAssignment;
  if (abTest !== null && sessionId !== "") {
    const picked = assignVariant(abTest.public_id, abTest.revision, sessionId, variants);
    variant = picked.variant;
    assignment = { ...abHashAssignmentDims(abTest, variant), assignment_bucket: picked.assignment_bucket };
  } else {
    assignment = singleControlAssignmentDims(variant);
  }
  if (routedHash !== null) assignment.routing_rule_hash = routedHash;
  return { variant, assignment };
}

async function assignVariantForFunnel(
  db: D1Database,
  funnel: LeadgenFunnelRow,
  sessionId: string,
  routedHash: string | null = null,
): Promise<{ variant: LeadgenFunnelVariantRow; assignment: FunnelAssignment } | null> {
  const rows = await loadFunnelEntryVariants(db, funnel.id, sessionId !== "");
  return selectFunnelEntryVariant(rows, sessionId, routedHash);
}

// LeadGen Rework §4.3-8/§4.3-10: the served variant of a target funnel at
// funnel ENTRY — used by the /lg/ck checkpoint SWITCH to pick the variant of
// the funnel a matched checkpoint rule routes to (A/B applies at funnel entry).
// The funnel must be ACTIVE (getActiveFunnelById); null on an inactive/missing
// funnel or a funnel with no active variant. The caller re-resolves the full
// bundle via resolveActivatedFunnelByVariant(variant.public_id).
export async function resolveFunnelEntryVariant(
  db: D1Database,
  funnelId: number,
  sessionId: string,
): Promise<LeadgenFunnelVariantRow | null> {
  const funnel = await getActiveFunnelById(db, funnelId);
  if (funnel === null) return null;
  const assigned = await assignVariantForFunnel(db, funnel, sessionId);
  return assigned?.variant ?? null;
}

// An answer rule moves the visitor to another funnel after the page is drawn.
// /lg/ck names that funnel's sections, so the page must already hold them; the
// attempt's plan keeps them out of the way until then. Every variant is
// included because the shell is shared by visitors of all A/B arms.
export async function routeCandidateSections(
  env: Env, resolved: ResolvedActivatedFunnel,
): Promise<{ sections: ResolvedFunnelSection[]; pages: string[][]; version: string }> {
  const none = { sections: [], pages: [], version: "" };
  if (env.DB === undefined) return none;
  try {
    const rules = resolved.routing_rules ?? await loadQuoteRoutingRules(env.DB, resolved.quote.id);
    const ids = new Set(rules.flatMap(rule => rule.entry_only || rule.target_funnel_id === null ||
      rule.target_funnel_id === resolved.funnel.id ? [] : [rule.target_funnel_id]));
    if (ids.size === 0) return none;
    const variants = (await Promise.all([...ids].map(id => getActiveVariantsForFunnel(env.DB, id)))).flat();
    const targets = await Promise.all(variants.map(variant =>
      resolveActivatedFunnelByVariant(env, resolved.site_quote.site_id, variant.public_id)));
    const seen = new Set(resolved.sections.map(row => row.section.public_id));
    const sections: ResolvedFunnelSection[] = [];
    const pages: string[][] = [];
    const version: string[] = [];
    for (const target of targets) {
      if (target === null || target.quote.id !== resolved.quote.id) continue;
      version.push(`${target.variant.public_id}:${target.variant.content_version}`);
      for (const page of target.pages ?? []) {
        pages.push(page.slots.flatMap(slot => slot.candidates.map(({ section }) => section.public_id)));
      }
      for (const row of target.sections) {
        if (seen.has(row.section.public_id)) continue;
        seen.add(row.section.public_id);
        sections.push(row);
      }
    }
    return { sections, pages, version: version.join("|") };
  } catch {
    return none;
  }
}

// Compose the resolved bundle: the quote's shared first page FIRST (§4.3-2)
// then the served variant's pages, flattened to the session-independent
// sections list. Shared-page load is fail-safe (a pre-M2 DB with no quote_id
// column → variant-pages-only plan, the L-192 legacy seam). §10.2 branding
// rides the bundle. Byte-identical to pre-rework for a quote with no shared page.
async function composeResolvedBundle(
  db: D1Database,
  siteId: string,
  siteQuote: LeadgenSiteQuoteRow,
  quoteRow: LeadgenQuoteRow & BundleQuoteSettings,
  funnel: LeadgenFunnelRow,
  variant: LeadgenFunnelVariantRow,
  assignment: FunnelAssignment,
  routingRules?: readonly ParsedQuoteRule[],
): Promise<ResolvedActivatedFunnel> {
  const { quote_settings_json, ...quote } = quoteRow;
  // The serving site's footer links depend on the effective template. Both
  // page trees can load while we resolve that template and its branding.
  const defaults = resolveSavedFrameTemplateDefaultsFor(db, { funnel, variant, quote }).catch(() => null);
  const [sharedPages, variantPages, savedTemplateDefaults, siteBranding] = await Promise.all([
    loadSharedPages(db, quote.id).catch(() => []),
    loadVariantPages(db, variant.id),
    defaults,
    defaults.then((saved) => {
      const frame = resolveEffectiveFrameOnly({
        frame_config_json: funnel.frame_config_json,
        theme_json: funnel.theme_json,
        frame_overrides_json: variant.frame_overrides_json,
        saved_template_defaults: saved,
      });
      return resolveSiteBranding(db, siteId, footerLegalPagePicks(frame));
    }),
  ]);
  const pages = dedupeSharedFirstPage([...sharedPages, ...variantPages], sharedPages.length);
  return resolvedBundle(db, siteQuote, quote, funnel, variant, assignment, pages,
    siteBranding, savedTemplateDefaults, quote_settings_json, routingRules);
}

async function resolvedBundle(
  db: D1Database,
  siteQuote: LeadgenSiteQuoteRow,
  quote: LeadgenQuoteRow,
  funnel: LeadgenFunnelRow,
  variant: LeadgenFunnelVariantRow,
  assignment: FunnelAssignment,
  pages: ResolvedFunnelPage[],
  siteBranding: SiteBranding,
  savedTemplateDefaults: EffectiveFrameConfig | null,
  quoteSettingsJson: string | null | undefined,
  routingRules?: readonly ParsedQuoteRule[],
): Promise<ResolvedActivatedFunnel> {
  const resolved: ResolvedActivatedFunnel = {
    site_quote: siteQuote,
    quote,
    funnel,
    variant,
    sections: sectionsFromPages(pages),
    pages,
    ga4_measurement_id: readGa4MeasurementId(siteQuote.settings_overrides_json),
    assignment,
    site_branding: siteBranding,
    saved_template_defaults: savedTemplateDefaults,
    routing_rules: routingRules,
  };
  const { dyn, popupIds, headerId } = await resolveQuoteDyn(db, quoteSettingsJson,
    { quoteId: quote.id, funnelId: funnel.id, variantId: variant.id }, funnel.theme_json);
  if (dyn !== undefined) {
    resolved.dyn = dyn;
    // M02: every part of a kind draws its funnel look where the part sets none (quote area part_looks).
    applyQuotePartLooks(resolved.sections, dyn);
    for (const page of resolved.pages ?? []) for (const slot of page.slots) applyQuotePartLooks(slot.candidates, dyn);
  }

  if (headerId !== undefined && !resolved.sections.some(({ section }) => section.public_id === headerId)) {
    try {
      const section = await db.prepare(`SELECT s.* FROM leadgen_sections s
        WHERE s.public_id = ? AND s.display_mode = 'header' AND s.status = 'active'`)
        .bind(headerId).first<LeadgenSectionRow>();
      if (section) {
        resolved.header = [{ position: 0, section: omitUnsetDynamicSectionColumns(section) }];
        applyQuotePartLooks(resolved.header, dyn);
      }
    } catch {
      // A failed header lookup must leave the screens and pop-ups available.
    }
  }

  if (popupIds.size === 0 || resolved.sections.length === 0) return resolved;
  for (const { section } of resolved.sections) popupIds.delete(section.public_id);
  if (popupIds.size === 0) return resolved;
  try {
    const { results } = await db.prepare(`SELECT s.* FROM json_each(?) ref
      JOIN leadgen_sections s ON s.public_id = ref.value
      WHERE s.display_mode = 'popup' AND s.status = 'active'
      ORDER BY ref.key`).bind(JSON.stringify([...popupIds])).all<LeadgenSectionRow>();
    if (results.length > 0) {
      resolved.popups = results.map((section, i) => ({
        position: resolved.sections.length + i,
        section: omitUnsetDynamicSectionColumns(section),
      }));
      applyQuotePartLooks(resolved.popups, resolved.dyn);
    }
  } catch {
    // Keep the placed screens available if the optional lookup fails.
  }
  return resolved;
}

// The page's dyn config from the quote's saved dyn settings (json_group_object(area, json)) and the
// registered config projectors. The live bundle and the Studio preview's dyn-page check share it.
export async function resolveQuoteDyn(
  db: D1Database,
  quoteSettingsJson: string | null | undefined,
  ids: { quoteId: number; funnelId: number; variantId: number },
  themeJson?: string | null,
): Promise<{ dyn: Record<string, unknown> | undefined; popupIds: Set<string>; headerId?: string }> {
  const ctx = { db, ...ids };
  ensureDynamicRegistered();
  const areas = dynQuoteAreas();
  const projectors = dynConfigProjectors();
  const popupIds = new Set<string>();
  if (areas.length === 0 && projectors.length === 0) return { dyn: undefined, popupIds };

  // SQLite encoded the map. Each authored value still goes through its own safe parser.
  const stored: Record<string, string> | undefined = quoteSettingsJson == null ? undefined : JSON.parse(quoteSettingsJson);
  const quoteFields: [string, unknown][] = [];
  let headerId: string | undefined;
  for (const def of areas) {
    let value = parseDynamicJson(stored?.[def.area]);
    if (def.area === PART_LOOKS_AREA && themeJson) {
      const own = (parseDynamicJson(themeJson) as { part_looks?: unknown } | null)?.part_looks;
      if (own) value = mergedLooks(value, own);
    }
    if (value === undefined) continue;
    const projected = def.project(value);
    if (!hasPublicDynamicValue(projected)) continue;
    quoteFields.push([def.area, projected]);
    const sectionIds = def.sections?.(projected) ?? [];
    if (def.area === "header") {
      headerId = sectionIds[0];
    } else {
      for (const id of sectionIds) popupIds.add(id);
    }
  }
  const fields: [string, unknown][] = [];
  if (quoteFields.length > 0) fields.push(["quote", Object.fromEntries(quoteFields)]);
  for (const projector of projectors) {
    const extra = await projector.project(ctx);
    for (const [key, value] of Object.entries(extra ?? {})) {
      if (hasPublicDynamicValue(value)) fields.push([key, value]);
    }
  }
  const dyn = fields.length > 0 ? Object.fromEntries(fields) : undefined;
  return headerId === undefined ? { dyn, popupIds } : { dyn, popupIds, headerId };
}

// Only the winning rule can name the served funnel. A feed-only winner or a
// target outside this quote's active funnels falls through to its default.
export function selectQuoteEntryFunnel<F extends { id: number }>(
  funnels: readonly F[],
  defaultFunnelId: number | null,
  match: QuoteRoutingMatch | null,
): { funnel: F; routedHash: string | null } | null {
  if (match !== null && match.target_funnel_id !== null) {
    const target = funnels.find((f) => f.id === match.target_funnel_id);
    if (target !== undefined) return { funnel: target, routedHash: match.hash };
  }
  const funnel = funnels.find((f) => f.id === defaultFunnelId) ?? funnels[0];
  return funnel === undefined ? null : { funnel, routedHash: null };
}

// Resolve the activated funnel for a site + optional quote slug (§17.2 / §4.3).
// Any unresolved hop (no enabled activation, missing quote/funnel/variant) →
// null, which the caller answers with a 404.
//
// LeadGen Rework §4.3: a Quote may own MULTIPLE active funnels + a shared first
// page + quote-scoped routing rules + a default funnel. Selection:
//   1. Entry-plane quote rules (all fields entry-known incl os, §4.3-3a) are
//      evaluated over `entry_ctx` (supplied by serve.ts serveFunnelShell); the
//      first match (§4.3-4) PRE-SELECTS its target funnel (§4.3-2 — the shared
//      page still serves first; entry rules only pick the funnel).
//   2. Unmatched (or no entry_ctx — preview/reverse lookup) → the quote's
//      DEFAULT funnel (§4.3-7), else the first active funnel (board order;
//      byte-identical to the old single-funnel path for a one-funnel quote).
//   3. A/B assigns a variant within the served funnel at funnel ENTRY (§4.3-10).
// The resolved plan = shared page + that variant's pages (composeResolvedBundle).
// An entry-routed funnel carries the matched rule hash on the assignment
// (routing_rule_hash) for §16.3 analytics attribution; the SERVER-authoritative
// routing OUTCOME (funnel/feed/multiplier) is written at /lg/attempt.
export async function resolveActivatedFunnel(
  env: Env,
  args: ResolveFunnelArgs,
): Promise<ResolvedActivatedFunnel | null> {
  const db = env.DB;

  const siteQuote = await resolveEnabledSiteQuote(db, args.site_id, args.quote_slug);
  if (siteQuote === null) return null;

  const [quote, funnels, rules] = await Promise.all([
    getBundleQuote(db, siteQuote.quote_id),
    getActiveFunnelsForQuote(db, siteQuote.quote_id),
    args.entry_ctx === undefined ? undefined : loadQuoteRoutingRules(db, siteQuote.quote_id),
  ]);
  if (quote === null || funnels.length === 0) return null;

  const sessionId = args.session_id ?? "";

  const match = args.entry_ctx === undefined ? null : evaluateQuoteEntryRouting(
    rules ?? [],
    args.entry_ctx,
    { quote_public_id: quote.public_id, session_id: sessionId },
  );
  const served = selectQuoteEntryFunnel(funnels, quote.default_funnel_id, match);
  if (served === null) return null;

  // (3) A/B within the served funnel (§4.3-10).
  const assigned = await assignVariantForFunnel(db, served.funnel, sessionId, served.routedHash);
  if (assigned === null) return null;
  return composeResolvedBundle(db, args.site_id, siteQuote, quote, served.funnel, assigned.variant, assigned.assignment, rules);
}

interface VariantBundleHeader {
  siteQuote: LeadgenSiteQuoteRow;
  quote: LeadgenQuoteRow;
  variant: LeadgenFunnelVariantRow;
  abTest: Pick<LeadgenFunnelAbTestRow, "public_id" | "revision"> | null;
  frameJson: string | null;
  domain: string | null;
  settings: Record<string, string>;
  pages: (VariantPageRow & { quote_id: number | null })[];
  slots: (VariantPageSlotRow & { page_id: number })[];
  rules: QuoteRuleRow[] | null;
}

interface BundlePlacement extends SectionPlacement {
  variant_id: number | null;
  quote_id: number | null;
  page_id: number | null;
  slot_id: number | null;
}

// One SELECT on the bookmark session. Scope every branch to the served
// activation, including an explicit root slug and the no-test primary arm.
// Keep each section body in its own row. Only the header carries f.* so a
// pre-0064 funnel can still omit meta_pixel_id, just like the individual read.
const VARIANT_BUNDLE_SQL = `WITH served AS (
    SELECT v.id AS variant_id, f.id AS funnel_id, q.id AS quote_id, sq.id AS activation_id,
           sq.site_id, ab.public_id AS test_id, ab.revision AS test_revision
    FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id = v.funnel_id AND f.status = 'active'
    JOIN leadgen_quotes q ON q.id = f.quote_id
    JOIN leadgen_site_quotes sq ON sq.quote_id = q.id AND sq.enabled = 1
    LEFT JOIN leadgen_funnel_ab_tests ab ON ab.funnel_id = f.id AND ab.status = 'running'
    WHERE v.public_id = ? AND v.status = 'active' AND sq.site_id = ?
      AND (? = 0 OR sq.slug IS ?)
      AND (ab.id IS NOT NULL OR v.id = (
        SELECT id FROM leadgen_funnel_variants WHERE funnel_id = f.id AND status = 'active'
        ORDER BY ${servedFirstSql()} LIMIT 1
      ))
  ), bundle_pages AS (
    SELECT id, public_id, position, name, quote_id FROM leadgen_funnel_pages
    WHERE variant_id = (SELECT variant_id FROM served) OR quote_id = (SELECT quote_id FROM served)
  ), bundle_slots AS (
    SELECT id, page_id, position, slot_revision, rules_json, ab_allocations_json
    FROM leadgen_funnel_page_slots WHERE page_id IN (SELECT id FROM bundle_pages)
  ), direct_pages AS (
    SELECT id FROM bundle_pages WHERE quote_id IS NOT NULL AND id NOT IN (SELECT page_id FROM bundle_slots)
  ), placement_ids AS (
    SELECT id FROM leadgen_funnel_variant_sections WHERE variant_id = (SELECT variant_id FROM served)
      AND (slot_id IN (SELECT id FROM bundle_slots) OR NOT EXISTS (SELECT 1 FROM bundle_pages WHERE quote_id IS NULL))
    UNION
    SELECT id FROM leadgen_funnel_variant_sections WHERE quote_id = (SELECT quote_id FROM served)
      AND (slot_id IN (SELECT id FROM bundle_slots) OR NOT EXISTS (SELECT 1 FROM bundle_pages WHERE quote_id IS NOT NULL))
    UNION
    -- page_id has no placement index. Enter its scan once, only for a slotless shared page.
    SELECT fvs.id FROM (SELECT 1 FROM direct_pages LIMIT 1) AS has_direct_page
    CROSS JOIN leadgen_funnel_variant_sections fvs WHERE fvs.page_id IN (SELECT id FROM direct_pages)
  ), records(funnel_id, payload) AS (
    SELECT served.funnel_id, json_object(
      'siteQuote', json_object('id', sq.id, 'site_id', sq.site_id, 'quote_id', sq.quote_id,
        'enabled', sq.enabled, 'slug', sq.slug, 'settings_overrides_json', sq.settings_overrides_json,
        'created_at', sq.created_at, 'updated_at', sq.updated_at),
      'quote', json_object('id', q.id, 'public_id', q.public_id, 'quote_name', q.quote_name,
        'activity', q.activity, 'verticals_json', q.verticals_json, 'status', q.status,
        'created_by', q.created_by, 'created_at', q.created_at, 'updated_at', q.updated_at,
        'default_funnel_id', q.default_funnel_id),
      'variant', json_object('id', v.id, 'public_id', v.public_id, 'funnel_id', v.funnel_id,
        'ab_test_id', v.ab_test_id, 'variant_label', v.variant_label,
        'traffic_allocation_bp', v.traffic_allocation_bp, 'funnel_design_id', v.funnel_design_id,
        'auction_id', v.auction_id, 'lander_enabled', v.lander_enabled, 'lander_headline', v.lander_headline,
        'lander_subheadline', v.lander_subheadline, 'lander_body_json', v.lander_body_json,
        'lander_hero_media_id', v.lander_hero_media_id, 'lander_hero_media_url', v.lander_hero_media_url,
        'lander_cta_json', v.lander_cta_json, 'content_version', v.content_version, 'status', v.status,
        'created_at', v.created_at, 'frame_overrides_json', v.frame_overrides_json, 'frame_template_id', v.frame_template_id),
      'abTest', CASE WHEN served.test_id IS NOT NULL THEN
        json_object('public_id', served.test_id, 'revision', served.test_revision) END,
      'frameJson', ft.frame_json,
      'domain', (SELECT domain FROM sites WHERE id = served.site_id),
      'settings', (SELECT json_group_object(key, value) FROM site_settings
        WHERE site_id = served.site_id AND typeof(value) = 'text' AND key IN (SELECT value FROM json_each(?))),
      'pages', (SELECT json_group_array(json_object('id', id, 'public_id', public_id, 'position', position,
        'name', name, 'quote_id', quote_id) ORDER BY position) FROM bundle_pages),
      'slots', (SELECT json_group_array(json_object('id', id, 'page_id', page_id, 'position', position,
        'slot_revision', slot_revision, 'rules_json', rules_json, 'ab_allocations_json', ab_allocations_json
        ) ORDER BY position) FROM bundle_slots),
      -- Preserve both REALs beyond SQLite's default 15-digit JSON conversion.
      'rules', CASE WHEN ? THEN (
        SELECT json_group_array(json_object(
          'public_id', public_id, 'conditions_json', conditions_json, 'conditions_hash', conditions_hash,
          'priority', priority, 'match_mode', match_mode, 'target_funnel_id', target_funnel_id,
          'feed_name', feed_name,
          'value_multiplier', json(CASE WHEN value_multiplier IS NOT NULL THEN printf('%!.26g', value_multiplier) END),
          'redirect_pct', json(CASE WHEN redirect_pct IS NOT NULL THEN printf('%!.26g', redirect_pct) END),
          'target_offer_id', target_offer_id, 'redirect_url', redirect_url,
          'redirect_url_allowlisted', redirect_url_allowlisted, 'force_offer_id', force_offer_id
        ) ORDER BY priority, id)
        FROM leadgen_quote_routing_rules WHERE quote_id = served.quote_id AND status = 'active'
      ) END
    )
    FROM served
    JOIN leadgen_site_quotes sq ON sq.id = served.activation_id
    JOIN leadgen_quotes q ON q.id = served.quote_id
    JOIN leadgen_funnels f ON f.id = served.funnel_id
    JOIN leadgen_funnel_variants v ON v.id = served.variant_id
    LEFT JOIN leadgen_quote_default_template qdt ON qdt.quote_public_id = q.public_id
    LEFT JOIN leadgen_frame_templates ft ON ft.id = COALESCE(v.frame_template_id, f.frame_template_id, qdt.frame_template_id)
    UNION ALL
    SELECT NULL, json_object(
      'variant_section_id', fvs.id, 'variant_id', fvs.variant_id, 'quote_id', fvs.quote_id,
      'page_id', fvs.page_id, 'slot_id', fvs.slot_id, 'position', fvs.position,
      'section', json_object('id', s.id, 'public_id', s.public_id, 'section_name', s.section_name,
        'activity', s.activity, 'vertical', s.vertical, 'headline_text', s.headline_text,
        'subheadline_text', s.subheadline_text, 'image_json', s.image_json, 'content_json', s.content_json,
        'content_html', s.content_html, 'continue_mode', s.continue_mode,
        'display_mode', s.display_mode, 'continue_timing_json', s.continue_timing_json, 'dyn_json', s.dyn_json,
        'design_overrides_json', s.design_overrides_json, 'address_validation_enabled', s.address_validation_enabled,
        'section_mapping_version', s.section_mapping_version, 'content_version', s.content_version,
        'status', s.status, 'created_by', s.created_by, 'created_at', s.created_at, 'updated_at', s.updated_at)
    )
    FROM placement_ids
    JOIN leadgen_funnel_variant_sections fvs ON fvs.id = placement_ids.id
    -- The first column of each name wins. Before 0084 the trailing NULLs
    -- supply the missing columns without forcing individual fallback reads.
    JOIN (SELECT *, NULL AS display_mode, NULL AS continue_timing_json, NULL AS dyn_json
          FROM leadgen_sections) s ON s.id = fvs.section_id
  )
  SELECT records.payload AS bundle_row, f.*
  FROM records LEFT JOIN leadgen_funnels f ON f.id = records.funnel_id`;

// Only the header has a funnel id. Read the served quote's settings once, even
// for a large page tree. The plain query also works on schemas before 0084.
const VARIANT_BUNDLE_WITH_QUOTE_SETTINGS_SQL = `SELECT bundle.*, CASE WHEN bundle.id IS NOT NULL THEN (
    SELECT json_group_object(area, json) FROM leadgen_dyn_quote_settings WHERE quote_id = bundle.quote_id
  ) END AS quote_settings_json FROM (` + VARIANT_BUNDLE_SQL + `) AS bundle`;

// Bind the groups of 80 as one JSON value, even for a large A/B test.
async function planRows<T>(db: D1Database, sql: string, ids: readonly (number | string)[]): Promise<T[]> {
  if (!ids.length) return [];
  const lists = [];
  for (let i = 0; i < ids.length; i += 80) lists.push(ids.slice(i, i + 80));
  const select = "SELECT item.value FROM json_each(?) batch, json_each(batch.value) item";
  return (await db.prepare(sql.replace(":ids", select)).bind(JSON.stringify(lists)).all<T>()).results;
}

// Page/slot pairs and attachments are independent. The live bundle assembler also handles
// slotless shared pages, original pages without slots and candidate order.
export async function planPages(db: D1Database, owner: "quote_id" | "variant_id", ids: number[]) {
  const shared = owner === "quote_id";
  // A null page confirms an owner has no real pages. A missing owner cannot justify synthesizing pages.
  type Page = VariantPageRow & { owner: number; slots: string };
  const pages = planRows<Page | { owner: number; id: null }>(db, `SELECT p.id, p.public_id, p.position, p.name, i.value AS owner,
      (SELECT json_group_array(json_object('id', id, 'page_id', page_id, 'position', position, 'slot_revision', slot_revision,
        'rules_json', rules_json, 'ab_allocations_json', ab_allocations_json) ORDER BY position)
        FROM leadgen_funnel_page_slots WHERE page_id = p.id) AS slots
      FROM (:ids) i LEFT JOIN leadgen_funnel_pages p ON p.${owner} = i.value ORDER BY p.position`, ids);
  const rows = planRows<Omit<BundlePlacement, "section"> & LeadgenSectionRow>(db, `WITH owners AS (:ids)
      SELECT fvs.id AS variant_section_id, fvs.position, fvs.variant_id, fvs.quote_id, fvs.page_id, fvs.slot_id, s.* FROM leadgen_funnel_variant_sections fvs
      JOIN leadgen_sections s ON s.id = fvs.section_id WHERE ${shared ? `fvs.id IN (
        SELECT id FROM leadgen_funnel_variant_sections WHERE quote_id IN (SELECT value FROM owners)
        UNION SELECT a.id FROM leadgen_funnel_pages p CROSS JOIN leadgen_funnel_variant_sections a ON a.page_id = p.id
        WHERE p.quote_id IN (SELECT value FROM owners) AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots WHERE page_id = p.id))`
        : "fvs.variant_id IN (SELECT value FROM owners)"} ORDER BY fvs.position, fvs.id`, ids);
  const [results, attached] = await Promise.all([pages, rows]);
  if (ids.some(id => !results.some(p => p.owner === id))) throw Error("Missing page owner");
  const pageRows = results.filter((p): p is Page => p.id !== null);
  if (pageRows.some(p => !ids.includes(p.owner)) || attached.some(r =>
    !ids.includes(r[owner]!) && !(shared && pageRows.some(p => p.id === r.page_id)))) throw Error("Unexpected page owner");
  return new Map(ids.map(id => {
    const owned = pageRows.filter(p => p.owner === id);
    const placements = attached.filter(r => r[owner] === id || (shared && owned.some(p => p.id === r.page_id)))
      .map(({ variant_section_id, position, variant_id, quote_id, page_id, slot_id, ...s }) =>
      ({ variant_section_id, position, variant_id, quote_id, page_id, slot_id, section: omitUnsetDynamicSectionColumns(s) }));
    const parts = pagesFromBundleRows({ quote: { id: shared ? id : -1 }, variant: { id: shared ? -1 : id },
      pages: owned.map(p => ({ ...p, quote_id: shared ? id : null })), slots: owned.flatMap(p => JSON.parse(p.slots)) }, placements);
    return [id, parts] as const;
  }));
}

function pagesFromBundleRows(header: Pick<VariantBundleHeader, "pages" | "slots"> & { quote: { id: number }; variant: { id: number } },
  placements: BundlePlacement[]): ResolvedFunnelPage[] {
  const slotsByPage = new Map<number, VariantPageSlotRow[]>();
  for (const slot of header.slots) {
    const slots = slotsByPage.get(slot.page_id) ?? [];
    slots.push(slot);
    slotsByPage.set(slot.page_id, slots);
  }
  const shared = header.pages.filter(p => p.quote_id !== null);
  const variant = header.pages.filter(p => p.quote_id === null);
  const sharedCandidates = new Map<number, ResolvedPageSlotCandidate[]>();
  const variantCandidates = new Map<number, ResolvedPageSlotCandidate[]>();
  for (const row of placements.sort((a, b) => a.variant_section_id - b.variant_section_id)) {
    if (row.slot_id === null) continue;
    if (row.variant_id !== header.variant.id && row.quote_id !== header.quote.id) continue;
    const bySlot = row.quote_id === header.quote.id ? sharedCandidates : variantCandidates;
    const candidates = bySlot.get(row.slot_id) ?? [];
    candidates.push({ variant_section_id: row.variant_section_id, section: row.section });
    bySlot.set(row.slot_id, candidates);
  }
  const directByPage = new Map<number, SectionPlacement[]>();
  for (const row of placements.sort((a, b) => a.position - b.position)) {
    if (row.page_id === null || slotsByPage.has(row.page_id)) continue;
    const direct = directByPage.get(row.page_id) ?? [];
    direct.push(row);
    directByPage.set(row.page_id, direct);
  }
  const sharedPages = shared.length
    ? composeSharedPages(shared, slotsByPage, sharedCandidates, directByPage)
    : syntheticSharedPages(header.quote.id, placements.filter(p => p.quote_id === header.quote.id));
  const variantPages = variant.length
    ? composeVariantPages(variant, slotsByPage, variantCandidates)
    : syntheticVariantPages(placements.filter(p => p.variant_id === header.variant.id));
  return dedupeSharedFirstPage([...sharedPages, ...variantPages], sharedPages.length);
}

async function readVariantBundle(
  db: D1Database,
  siteId: string,
  publicId: string,
  quoteSlug: string | null | undefined,
  includeRoutingRules: boolean,
): Promise<ResolvedActivatedFunnel | null> {
  const query = hasRegisteredQuoteAreas() ? VARIANT_BUNDLE_WITH_QUOTE_SETTINGS_SQL : VARIANT_BUNDLE_SQL;
  const { results } = await db.prepare(query)
    .bind(publicId, siteId, Number(quoteSlug !== undefined), quoteSlug ?? null,
      JSON.stringify([...LEADGEN_BRANDING_SETTINGS_KEYS]), Number(includeRoutingRules))
    .all<(LeadgenFunnelRow | { id: null }) & { bundle_row: string } & BundleQuoteSettings>();
  if (results.length === 0) return null;
  const head = results.find((row): row is typeof row & LeadgenFunnelRow => row.id !== null);
  if (!head) throw new Error("Missing funnel in variant bundle");
  const { bundle_row, quote_settings_json, ...funnel } = head;
  // The caller guards this decode and retries the individual readers. Authored
  // JSON is carried as text and still goes through the original safe parsers.
  const header: VariantBundleHeader = JSON.parse(bundle_row);
  const placements = results.filter(row => row !== head).map(row => {
    const placement = JSON.parse(row.bundle_row) as BundlePlacement;
    omitUnsetDynamicSectionColumns(placement.section);
    return placement;
  });
  const { siteQuote, quote, variant } = header;
  const assignment = header.abTest === null ? singleControlAssignmentDims(variant) : abHashAssignmentDims(header.abTest, variant);
  const saved = parseSavedFrameTemplateDefaults(header.frameJson);
  const frame = resolveEffectiveFrameOnly({
    frame_config_json: funnel.frame_config_json,
    theme_json: funnel.theme_json,
    frame_overrides_json: variant.frame_overrides_json,
    saved_template_defaults: saved,
  });
  const branding = await siteBrandingFromSettings(db, siteId, header.settings, header.domain, footerLegalPagePicks(frame));
  return resolvedBundle(db, siteQuote, quote, funnel, variant, assignment, pagesFromBundleRows(header, placements),
    branding, saved, quote_settings_json, header.rules?.map(parseQuoteRoutingRule));
}

// Reverse resolution for /lg/config + /lg/attempt: a specific funnel_variant_id
// on THIS site → its resolved bundle, or null (the caller 404s). Anti-leak
// (§30.4): NEVER return a config/attempt for a variant that is not actively
// SERVED on this host. A variant is served iff it is active, under an active
// funnel of an ENABLED activation on this site, AND either the funnel has a
// RUNNING test (every active variant is an arm → served) OR — no running test —
// the variant IS the control variant. The §16.3 dims are computed for the KNOWN
// variant WITHOUT a session bucket: /lg/config is cacheable + session-free
// (§8.3/§30.4); the client recomputes the bucket (§16.2). All queries are
// .bind()-parameterized (fixed table names).
export async function resolveActivatedFunnelByVariant(
  env: Env,
  siteId: string,
  variantPublicId: string,
  options: { quoteSlug?: string | null; includeRoutingRules?: boolean } = {},
): Promise<ResolvedActivatedFunnel | null> {
  // Shape guard: a param that is not a well-formed lgn_ id can never be a real
  // variant — refuse before touching the DB (no cross-tenant existence oracle).
  if (!isFunnelVariantId(variantPublicId)) return null;

  const db = env.DB;

  try {
    return await readVariantBundle(db, siteId, variantPublicId, options.quoteSlug, options.includeRoutingRules === true);
  } catch {
    // A missing optional table/column or a failed read keeps the original
    // independent fallback behavior for pages, branding, defaults and rules.
    // The prepared-bundle reader also observes a D1 failure and skips its KV put.
  }

  const variant = await db
    .prepare(
      `SELECT ${VARIANT_COLUMNS} FROM leadgen_funnel_variants WHERE public_id = ? AND status = 'active' LIMIT 1`,
    )
    .bind(variantPublicId)
    .first<LeadgenFunnelVariantRow>();
  if (variant === null) return null;

  const funnel = await getActiveFunnelById(db, variant.funnel_id);
  if (funnel === null) return null;

  // UNIQUE(site_id, quote_id) → at most one activation per quote per site; the
  // enabled filter makes a disabled activation a clean 404.
  const siteQuote = await db
    .prepare(
      `SELECT id, site_id, quote_id, enabled, slug, settings_overrides_json, created_at, updated_at
       FROM leadgen_site_quotes WHERE site_id = ? AND quote_id = ? AND enabled = 1 LIMIT 1`,
    )
    .bind(siteId, funnel.quote_id)
    .first<LeadgenSiteQuoteRow>();
  if (siteQuote === null || (options.quoteSlug !== undefined && siteQuote.slug !== options.quoteSlug)) return null;

  const [quote, abTest, rules] = await Promise.all([
    getBundleQuote(db, funnel.quote_id),
    getRunningAbTestForFunnel(db, funnel.id),
    options.includeRoutingRules ? loadQuoteRoutingRules(db, funnel.quote_id) : undefined,
  ]);
  if (quote === null) return null;

  // Servability + §16.3 dims. A running test makes every active variant a served
  // arm (ab_hash); otherwise ONLY the control variant is served (single_control).
  // §10/S5.1: the P4a (D-2) widening that ALSO served a non-control variant
  // named as an ACTIVE route_funnel_variant rule's target (isActiveRoutingTarget
  // OnFunnel) is REMOVED — that rule_type was migrated OUT of leadgen_funnel_rules
  // by M3 (its CHECK now forbids it), so the widening's own query could never
  // match a row again; it was a permanently-unreachable branch, proven by the
  // schema, not merely unobserved. A non-control variant now always falls
  // through to `return null` exactly as it did before this widening existed.
  let assignment: FunnelAssignment;
  if (abTest !== null) {
    assignment = abHashAssignmentDims(abTest, variant);
  } else {
    const control = await getControlVariantForFunnel(db, funnel.id);
    if (control !== null && control.id === variant.id) {
      assignment = singleControlAssignmentDims(variant);
    } else {
      return null;
    }
  }

  // LeadGen Rework §4.3-2: the resolved plan is the quote's shared first page
  // THEN the variant's pages — the SAME composition resolveActivatedFunnel
  // produces, so section_order_hash / page_plan / signed bindings match the
  // shell byte-for-byte across the /lg (shell) and /lg/config·/lg/attempt·
  // /lg/auction (reverse-lookup) paths. §10.2 branding rides the bundle.
  return composeResolvedBundle(db, siteId, siteQuote, quote, funnel, variant, assignment, rules);
}

// ---------------------------------------------------------------------------
// Round-4 P4a-adj (P5a runtime seam #1) — CTA visibility verdict, server-side
// ---------------------------------------------------------------------------
//
// P5a authored the MARKUP (frame.ts renderCtaSlot): a cta_slots[] entry with a
// `condition` server-renders `hidden` + `data-lg-node="<id>"` +
// `data-lg-cta-condition="<compiled group JSON>"`. It deliberately left the
// EVALUATION seam open (frame.ts is server-render-only, zero runtime bytes).
// The byte-minimal design: evaluate HERE (server, already has the answers +
// entry ctx in hand at /lg/attempt mint and /lg/ck checkpoint) and hand the
// client a compact id LIST of which conditional CTAs are currently visible —
// the client leg is then a trivial DOM applier, never a condition evaluator
// (no compiled-group parsing/dispatch ships to the browser at all).

// Structural (not the serve.ts-owned LeadgenFrameSource type, to avoid a
// resolver.ts -> serve.ts import): any object carrying these three raw 0041
// columns satisfies it. Dedicated try/catch JSON-object read (D1 safety): a
// corrupt blob degrades to null (the caller's fail-safe legacy/no-frame path).
function parseFrameJsonColumn(raw: string | null | undefined): Record<string, unknown> | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

// The frame-ONLY half of serve.ts's resolveFrameComposition — parse+validate
// the stored config, merge the variant's frame_overrides_json, NO theme/tokens
// (a KV-free, synchronous read). serve.ts's resolveFrameComposition calls this
// too (one source of truth for the frame-group-merge step, no divergent copy).
//
// Rework M5 (§5, S2.2 follow-up): `saved_template_defaults` is an OPTIONAL
// structural field — a caller may populate it with an ALREADY-RESOLVED
// `leadgen_frame_templates` row (variant.frame_template_id ?? funnel.
// frame_template_id, parsed via frames.ts's parseSavedFrameTemplateDefaults).
// This function stays synchronous/DB-agnostic (no query happens here; the row
// fetch is the CALLER's job — the same division of labor effectiveFrame's own
// 4th-arg comment documents). Every CURRENT caller of resolveEffectiveFrameOnly
// (runtime-routes.ts x2, serve.ts, attempt.ts) omits this field, so they keep
// compiling unchanged and stay byte-identical (an absent optional field ⇒
// `undefined` ⇒ effectiveFrame's legacy templateId-string branch, unchanged).
export function resolveEffectiveFrameOnly(source: {
  frame_config_json: string | null | undefined;
  theme_json: string | null | undefined;
  frame_overrides_json: string | null | undefined;
  saved_template_defaults?: EffectiveFrameConfig | null;
}): EffectiveFrameConfig | null {
  const rawFrame = parseFrameJsonColumn(source.frame_config_json ?? null);
  // R2 P3 BLOCKER FIX (leg 1 of 2 — "a saved template alone is a frame").
  // parseFrameJsonColumn collapses TWO states to null (R4-48, mirrored from
  // serve.ts resolveFrameComposition): (a) the column is a TRUE SQL-NULL /
  // absent / blank — never configured; (b) it holds a non-empty string that
  // failed to parse. Only (a) may compose from the saved template; a
  // present-but-corrupt frame stays on the EXACT legacy fail-safe (return
  // null) path unconditionally, template or not.
  //
  // Before this fix a funnel whose design comes from an APPLIED SAVED TEMPLATE
  // (frame_template_id set, frame_config_json never written — the normal state
  // after "apply template", which writes ONLY frame_template_id) returned null
  // here, so it served with NO frame at all: no header, no slot chrome, and —
  // the reported blocker — no footer, however complete the saved template's
  // footer.blocks were. saved_template_defaults was already threaded in by
  // every live caller (serve.ts, attempt.ts) and simply discarded by this
  // early return.
  const frameColumnTrulyAbsent =
    typeof source.frame_config_json !== "string" || source.frame_config_json.trim() === "";
  const savedDefaults = source.saved_template_defaults ?? null;
  const savedTemplateOnly = rawFrame === null && frameColumnTrulyAbsent && savedDefaults !== null;
  if (rawFrame === null && !savedTemplateOnly) return null;
  // The saved-template-only case has no funnel layer to validate; effectiveFrame
  // composes FRAME_TEMPLATES[savedDefaults.template].defaults ⊕ savedDefaults
  // (⊕ the variant overrides below) — the same merge order as every other path.
  const frameValidation = rawFrame === null ? { config: null } : validateFrameConfig(frameForValidation(rawFrame, source.theme_json));
  if (frameValidation.config === null && !savedTemplateOnly) return null;
  const rawOverrides = parseFrameJsonColumn(source.frame_overrides_json ?? null);
  let frameOverrides: FrameOverrides | null = null;
  if (rawOverrides !== null) {
    const { theme: _overridesTheme, ...frameParts } = rawOverrides;
    const overridesValidation = validateFrameConfig(frameParts);
    if (overridesValidation.config !== null) frameOverrides = overridesValidation.config as FrameOverrides;
  }
  const { frame } = effectiveFrame(
    frameValidation.config as StoredFrameConfig | null,
    null,
    frameOverrides,
    savedDefaults,
  );
  return frame;
}

// LeadGen Rework M5 (§5, mini-round) — resolve the ALREADY-VALIDATED saved
// frame-template defaults for a ResolvedActivatedFunnel: precedence
// variant.frame_template_id ?? funnel.frame_template_id (a variant is ALWAYS
// in scope at every one of this function's 4 callers — runtime-routes.ts x2,
// serve.ts x2 internal call sites, attempt.ts x1 — unlike quotes-handlers.ts's
// admin-side activation preflight, which sometimes has no variant in scope
// yet and collapses to funnel.frame_template_id alone). SHARED here rather
// than duplicated 4x because every caller shares this EXACT precedence over
// the EXACT SAME ResolvedActivatedFunnel shape; mirrors quotes-handlers.ts's
// own loadSavedFrameTemplateDefaults local-loader convention (same table,
// same parser, same null-degrade), the one cross-cutting exception layering
// allows since resolver.ts already owns frame-source resolution
// (resolveEffectiveFrameOnly, just above). NULL/absent ftid or a since-
// deleted/corrupt row degrades to null ⇒ the caller omits
// resolveEffectiveFrameOnly's 4th-arg-equivalent source field ⇒
// effectiveFrame's legacy templateId-string branch (byte-identical, A-6a).
// R2 D5 (contract §7 D5): the per-quote default (leadgen_quote_default_template,
// migration 0055) is the FINAL fallback when NEITHER the variant NOR the funnel
// carries an explicit frame_template_id — precedence STANDS as
// variant.frame_template_id ?? funnel.frame_template_id ?? per-quote-default ??
// none (today's behavior). It never overrides an explicit ftid at either level
// (the ftid !== null branch below is completely unchanged) and never re-
// templates an existing funnel — this only widens what "none" degrades to.
// Fail-safe: a pre-0055 schema (no leadgen_quote_default_template table yet)
// degrades to null exactly like a since-deleted/corrupt row, never throwing.
export async function resolveSavedFrameTemplateDefaultsFor(
  db: D1Database,
  resolved: Pick<ResolvedActivatedFunnel, "funnel" | "variant" | "quote">,
): Promise<EffectiveFrameConfig | null> {
  const ftid = resolved.variant.frame_template_id ?? resolved.funnel.frame_template_id;
  if (ftid !== null && ftid !== undefined) {
    const row = await db
      .prepare("SELECT frame_json FROM leadgen_frame_templates WHERE id = ? LIMIT 1")
      .bind(ftid)
      .first<{ frame_json: string | null }>();
    return row === null ? null : parseSavedFrameTemplateDefaults(row.frame_json);
  }
  try {
    const perQuote = await db
      .prepare(
        `SELECT ft.frame_json AS frame_json
           FROM leadgen_quote_default_template qdt
           JOIN leadgen_frame_templates ft ON ft.id = qdt.frame_template_id
          WHERE qdt.quote_public_id = ? LIMIT 1`,
      )
      .bind(resolved.quote.public_id)
      .first<{ frame_json: string | null }>();
    return perQuote === null ? null : parseSavedFrameTemplateDefaults(perQuote.frame_json);
  } catch {
    return null;
  }
}

// The __-prefixed synthetic ctx keys a CTA condition may reference — SAME
// shape as the client twin (runtime/dependencies.ts buildCtxFields), so a
// condition authored against __state/__device/__page evaluates identically
// whether it runs server-side (here) or client-side. __hour/__weekday are
// SERVER UTC-clock-derived here (the attempt/checkpoint request has no
// visitor-local clock) — a documented, narrow divergence from the client
// twin's OWN getHours()/getDay(); no CTA condition in the current authoring
// surface references either key, so this is not yet an observed gap.
export function buildFrameCtaCtx(
  entryCtx: { state?: string; device?: string; hour: number; weekday: number },
  pageIndex: number,
): Record<string, unknown> {
  const out: Record<string, unknown> = { __page: pageIndex, __hour: entryCtx.hour, __weekday: entryCtx.weekday };
  if (entryCtx.state !== undefined && entryCtx.state !== "") out["__state"] = entryCtx.state;
  if (entryCtx.device !== undefined && entryCtx.device !== "") out["__device"] = entryCtx.device;
  return out;
}

// The SAME id-derivation renderCtaSlot uses (frame.ts) — an authored `id`
// wins, else `frame_cta_<slot>_<index>` — so a verdict id always matches the
// rendered `data-lg-node` attribute byte for byte. A CTA with no `condition`
// is not evaluated (it never server-renders hidden, so the client never
// needs to touch it).
export function computeCtaVerdict(
  ctaSlots: readonly FrameCtaSlotConfig[] | undefined,
  ctx: Readonly<Record<string, unknown>>,
): string[] {
  const visible: string[] = [];
  (ctaSlots ?? []).forEach((slot, i) => {
    if (slot.condition === null || slot.condition === undefined) return;
    const id = typeof slot.id === "string" && slot.id.trim() !== "" ? slot.id : `frame_cta_${slot.slot}_${i}`;
    const cond = slot.condition as unknown as LeadgenPayloadConditional | LeadgenPayloadConditionGroup;
    if (conditionalMet(cond, ctx)) visible.push(id);
  });
  return visible;
}
