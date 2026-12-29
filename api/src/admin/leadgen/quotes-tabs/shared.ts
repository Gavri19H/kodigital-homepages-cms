import { DIALOG_SHADE } from "../studio/messages";
// LeadGen admin UI — Quotes editor, SHARED cross-tab module (LEADGEN-REWORK-03
// §12 P3a mechanical split of ui-quotes.ts). Holds: the structure/API-shape
// types every tab renders (StructureBody/VariantNode/PageNode/... — the
// /structure response shape), the persistent editor "chrome" rendered
// regardless of active tab (variant selector, preview-site selector, the
// publish/preflight-derived page data blob), the shared CSS, and the small
// generic form-widget builders (frameControl/frameSelect/mediaPickerControl/
// ...) reused across the Funnel builder / Templates / Themes tabs. Nothing in
// this file imports from a sibling quotes-tabs/* module — every tab module
// (and the ui-quotes.ts composer) imports FROM here, never the reverse, so
// P3b/P4's rewrites of the other tab modules cannot destabilize this one.
// PURE MOVE from ui-quotes.ts — zero logic/behavior change (P3a phase gate:
// test/leadgen-p3a-split-parity.test.ts asserts byte-identical SSR output).

import { COLOUR_NAMES } from "../colour-names";
import { escapeHtml } from "../../templates/layout";
import { resolveTokens, type Problem } from "../../../public/leadgen/designs/theme";
import { getFunnelDesign } from "../../../public/leadgen/designs/registry";
import { renderRulesBuilderPanel } from "../ui-rules-builder";


// ---------------------------------------------------------------------------
// API shapes (quotes-handlers.ts)
// ---------------------------------------------------------------------------

export interface QuoteListItem {
  id: number;
  public_id: string;
  quote_name: string;
  activity: string;
  verticals_json: string[];
  status: string;
  variant_count: number;
  active_sites_count: number;
  ab_status: string;
}


export interface RuleNode {
  id: number;
  public_id: string;
  rule_type: string;
  conditions_json: unknown;
  target_offer_id: number | null;
  target_section_id: number | null;
  redirect_url: string | null;
  redirect_url_allowlisted: boolean;
  priority: number;
  enabled: boolean;
  // Round-4 P4b rule-model v2 additive fields (quotes-handlers.ts ruleRowToApi
  // spreads these straight from the row; optional here so a stale/legacy
  // fixture without them still decodes — the unified builder defaults them).
  rule_name?: string | null;
  status?: string;
  match_mode?: string | null;
  target_funnel_variant_id?: number | null;
  value_multiplier?: number | null;
  checkpoint_page?: number | null;
  // §15.5 (0044, P4a fix round) — the redirect_direct_offer session-sticky
  // percentage gate.
  redirect_pct?: number | null;
}


export interface VariantSectionNode {
  position: number;
  section_id: number;
  section_public_id: string;
  section_name: string;
  activity: string;
  vertical: string;
  status: string;
  // DEV-59 ADDITIVE (quotes-handlers readVariantSections): the per-section
  // Offer-mapping verdict for the structure-panel dot. Optional so stale
  // structure bodies (pre-DEV-59) decode as "none".
  mapping_status?: "complete" | "incomplete" | "none";
}


export interface VariantNode {
  id: number;
  public_id: string;
  funnel_id: string;
  funnel_variant_id: string;
  variant_label: string;
  traffic_allocation_bp: number;
  // P6 fixes3 (E1): the row's lifecycle status ('active' | 'archived' | …),
  // carried by variantRowToApi's `...row` spread. Optional so pre-existing
  // hand-built structure literals in tests still typecheck; the A/B panel
  // treats a missing value as 'active' (the pre-status default).
  status?: string;
  funnel_design_id: string;
  auction_id: number | null;
  lander_enabled: boolean;
  lander_cta_json?: { dynamic_popup?: boolean } | null;
  lander_headline: string | null;
  lander_subheadline: string | null;
  lander_hero_media_url: string | null;
  sections: VariantSectionNode[];
  rules: RuleNode[];
  auction_entry_position: number | null;
  // v2.5 §4.5 — the sparse per-arm frame/theme override patch (0041 column,
  // parsed by variantRowToApi; null on legacy rows).
  frame_overrides_json: Record<string, unknown> | null;
  // Rework M5 (§8.5 template A/B) — the arm's frame_template_id override
  // (NULL = inherit the funnel's). Rides the variantRowToApi `...row` spread;
  // optional so pre-M5 bodies decode.
  frame_template_id?: number | null;
  // Round-4 P3b — the FULL page/slot tree, sourced by the SSR editor via
  // loadVariantPages (buildPageNodes) and attached to the SELECTED variant
  // only (the structure panel renders one variant). Absent on the non-selected
  // arms and on the raw structure-endpoint projection.
  pages?: PageNode[];
}


// --- Round-4 P3b page/slot node model (structure panel) ----------------------
// A client-friendly projection of P3a's ResolvedFunnelPage: every raw-integer
// section_id in a slot's rules/allocations is resolved HERE (server-side, via
// the candidate order the loader returns) to its public_id + display name, so
// the ES5 island never sees a bare integer id nor has to re-derive the
// int→public mapping. A `fixed` slot carries one section ref; a `ruled` slot a
// list of cases (each an entry-known condition group → a section) plus a
// required default; an `ab` slot a list of {section, bp} allocations (Σbp ==
// 10000). slot_revision rides along so the A/B re-bucket note can surface it.
export interface SectionRef {
  section_id: string; // the section's public_id (what preparePages/resolveRef accepts)
  section_name: string;
  // The section's raw-integer DB id — ONLY set on a fixed slot's ref, where the
  // rendered .lg-section-row keeps its historical NUMERIC data-section-id (the
  // collectSections()/slideStillPresent() readers + the seam harness's
  // `data-section-id="(\d+)"` row regex both require digits).
  num_id?: number;
}

export interface AbEntryNode extends SectionRef {
  bp: number;
}

export interface RuledCaseNode extends SectionRef {
  conditions: { groups: unknown[] };
}

export interface PageSlotNode {
  slot_revision: number;
  kind: "fixed" | "ruled" | "ab";
  fixed: SectionRef | null;
  ab: AbEntryNode[] | null;
  ruled: { cases: RuledCaseNode[]; default_section: SectionRef } | null;
}

export interface PageNode {
  name: string | null;
  slots: PageSlotNode[];
}


export interface AbTestNode {
  id: number;
  public_id: string;
  funnel_id: number;
  name: string;
  revision: number;
  status: string;
  started_at: number | null;
  stopped_at: number | null;
}


// --- P3b (§8.2 board) additive projections -----------------------------------
// A funnel column renders the ACTIVE variant's PAGES as section-chip cards; the
// board reads the page tree (pageToApi shape) rather than the flat per-variant
// `sections` list. A slot is one chip; its candidates name it (fixed = one
// section; ab/ruled = the alternatives that slot resolves between).
export interface BoardPageSlot {
  slot_id: number;
  position: number;
  slot_revision: number;
  kind: "fixed" | "ab" | "ruled";
  rules: unknown;
  allocations: unknown;
  // mapping_status (DEV-59 parity, P3b follow-up): quoteStructureHandler's
  // attachMappingStatusToPages batch-attaches this per candidate; optional so
  // a stale/pre-attach body still decodes (the board renders "none" for it).
  candidates: Array<{ section_id: string; section_name: string; mapping_status?: "complete" | "incomplete" | "none" }>;
}

export interface BoardPage {
  page_id: string;
  position: number;
  name: string | null;
  slots: BoardPageSlot[];
}

// The quote-owned shared first page (sharedPageJson shape) — a single page with
// a FLAT ordered `sections` list (owner axis = quote_id, not variant_id).
export interface SharedPageSection {
  position: number;
  section_id: number;
  section_public_id: string;
  section_name: string;
  activity: string;
  vertical: string;
  status: string;
  mapping_status?: "complete" | "incomplete" | "none";
}

export interface SharedPageBody {
  page_id: string;
  position: number;
  name: string | null;
  sections: SharedPageSection[];
}


export interface FunnelNode {
  id: number;
  public_id: string;
  funnel_id: string;
  funnel_name: string;
  name_tag?: string;
  shares_tag?: string;
  status: string;
  variants: VariantNode[];
  ab_tests: AbTestNode[];
  // P3b (§8.2 board) ADDITIVE — ride the funnelRowToApi `...row` spread + the
  // quoteStructureHandler board projection; optional so pre-P3b structure
  // bodies (and the flat variant-only callers) decode unchanged.
  display_order?: number | null;
  frame_template_id?: number | null;
  theme_json?: Record<string, unknown> | null;
  frame_config_json?: Record<string, unknown> | null;
  active_variant_public_id?: string | null;
  active_variant_pages?: BoardPage[];
}


export interface StructureBody {
  quote: {
    id: number;
    public_id: string;
    quote_id: string;
    quote_name: string;
    activity: string;
    verticals_json: string[];
    status: string;
    // P3b (§4.3-1/-7 board) — the quote's default funnel (numeric leadgen_funnels
    // .id; the board resolves it to a column by FunnelNode.id). Rides the
    // quoteRowToApi `...row` spread; optional for pre-M4 bodies.
    default_funnel_id?: number | null;
    default_tag?: string;
    order_tag?: string;
  };
  funnels: FunnelNode[];
  // P3b (§4.3-1/§8.2) — the quote-owned shared first page (or null).
  shared_page?: SharedPageBody | null;
}


export interface AvailableSection {
  id: number;
  public_id: string;
  section_name: string;
  activity: string;
  vertical: string;
  status: string;
  display_mode?: string | null;
  // Present on the sections list body (LeadgenSectionApi) — the B3 rules-
  // builder `fields` derivation reads component internal_fields from it.
  content_json?: unknown;
  // §9.3 list derivation (listSectionsHandler overallCompleteness) — DEV-59:
  // the add-picker threads it onto a freshly added row's mapping dot so a
  // client-side add shows REAL status without a reload.
  completeness?: "complete" | "incomplete" | "invalid" | "none";
}


export interface AuctionListItem {
  id: number;
  public_id: string;
  auction_name: string;
}


export interface ActivationSite {
  site_id: string;
  site_name: string;
  domain: string | null;
  activated: boolean;
  /** A row exists, also one that only Draft made (then `activated` is false). */
  stored?: boolean;
  enabled: boolean;
  slug: string | null;
  settings_overrides_json?: unknown;
  preview_url: string;
  etag?: string;
}


// The 05 §5.2 (R5) activation-preflight verdict — additive on the activation
// GET, the variant PUT and the activation PUT; the EXACT normative report
// shape rides the activation 409 (quotes-handlers.computeQuoteActivationPreflight).
export interface ActivationPreflightBlock {
  section_id: string;
  section_name: string;
  offer_id: string;
  offer_name: string;
  code: string;
  fields: string[];
  fix_links: { section_mapping?: string; offer_schema?: string };
}


export interface ActivationPreflight {
  ok: boolean;
  quote_id: string;
  funnel_id: string;
  funnel_variant_id: string;
  blocks: ActivationPreflightBlock[];
  computed_at: number;
  // v2.5 14 §14.1 — the additive §3.6 problems projection (frame/theme/
  // branding/chrome rows). Optional: pre-v2.5 stored verdicts lack it.
  problems?: Problem[];
}


export interface ActivationBody {
  quote_id: string;
  sites: ActivationSite[];
  activation_preflight?: ActivationPreflight | null;
}


// --- v2.5 04 §4.8 bodies the studio SSR embeds (frame-handlers.ts) ----------

export interface FrameGetBody {
  frame_config: Record<string, unknown> | null;
  effective_frame: Record<string, unknown>;
  unmatched_presets?: string[];
  unmatched_notes?: Record<string, string>;
  template_defaults: Record<string, unknown>;
  problems: Problem[];
}


export interface ThemeGetBody {
  theme: Record<string, unknown> | null;
  effective_tokens: Record<string, string>;
  problems: Problem[];
}


export interface FrameTemplateItem {
  id: string;
  label: string;
  arrangement: string;
  thumbnail_html: string;
  defaults: Record<string, unknown>;
}


export interface OfferListItem {
  id: number;
  public_id: string;
  offer_name: string;
  // leadgen_offers.status — rides the list's row spread (active|paused|archived).
  status?: string;
  // Can be a redirect target (offerRowToApi has_own_click_url).
  has_own_click_url?: boolean;
}


// The §10.5 site-selector option: ALL CMS sites + the status badge derived
// from this quote's leadgen_site_quotes rows (the activation GET the page
// already queries — no new SQL).
export interface PreviewSiteOption {
  site_id: string;
  site_name: string;
  badge: "Active" | "Activation off" | "Not activated yet";
}


export function previewSiteOptions(activation: ActivationBody | null): PreviewSiteOption[] {
  const sites = activation?.sites ?? [];
  const options = sites.map((s): PreviewSiteOption => ({
    site_id: s.site_id,
    site_name: s.site_name,
    badge: s.enabled ? "Active" : s.activated ? "Activation off" : "Not activated yet",
  }));
  // §10.5: activated sites list first.
  return options.sort((a, b) => {
    const rank = (o: PreviewSiteOption): number => (o.badge === "Active" ? 0 : o.badge === "Activation off" ? 1 : 2);
    return rank(a) - rank(b) || a.site_name.localeCompare(b.site_name);
  });
}

const SITE_BRANDING_FIELDS = [
  ["site_name", "Site name"], ["favicon_url", "Icon"], ["brand_color", "Brand colour"], ["logo_url", "Logo"],
] as const;

// One site's four lines inside its own row (the newer editor). SITE_BRANDING_SCRIPT fills them.
export function renderSiteBrandingLines(site: ActivationSite): string {
  if (!site.activated) return "";
  return `<div data-branding-site="${escapeHtml(site.site_id)}">
      <dl>${SITE_BRANDING_FIELDS.map(([key, label]) => `<div><dt>${label}</dt> <dd data-branding-value="${key}"></dd></div>`).join("")}</dl>
      <p role="status" data-branding-status>Loading branding…</p>
      <a href="/admin/settings?site_id=${escapeHtml(encodeURIComponent(site.site_id))}">Open site settings ›</a>
    </div>`;
}

export function renderSiteBranding(activation: ActivationBody | null): string {
  const sites = activation?.sites.filter(site => site.activated) ?? [];
  if (!sites.length) return "";
  const fields = SITE_BRANDING_FIELDS.map(([key, label]) =>
    `<dt>${label}</dt><dd data-branding-value="${key}"></dd>`).join("");
  return `<section class="card" data-publish-branding>
    <h3>Branding read from the site</h3>
    <p class="form-help">Branding is edited in the site’s settings; the preview reads it.</p>
    ${sites.map(site => `<section data-branding-site="${escapeHtml(site.site_id)}">
      <h4>${escapeHtml(site.site_name)}</h4>
      <dl>${fields}</dl>
      <p class="form-help" role="status" data-branding-status>Loading branding…</p>
      <a class="btn btn-sm btn-outline" href="/admin/settings?site_id=${escapeHtml(encodeURIComponent(site.site_id))}">Open site settings ›</a>
    </section>`).join("")}
  </section>`;
}

export const SITE_BRANDING_SCRIPT = `
(function () {
  var block = document.querySelector('[data-publish-branding]');
  if (!block) return;
  var panel = document.querySelector('[data-panel="activation"]');
  function loadSite(site) {
    var id = site.getAttribute('data-branding-site');
    var status = site.querySelector('[data-branding-status]');
    fetch('/api/admin/leadgen/sites/' + encodeURIComponent(id) + '/branding', { credentials: 'same-origin' })
      .then(function (response) {
        if (!response.ok) throw new Error();
        return response.json();
      }).then(function (branding) {
        var fields = site.querySelectorAll('[data-branding-value]');
        for (var i = 0; i < fields.length; i++) {
          var value = branding[fields[i].getAttribute('data-branding-value')];
          fields[i].textContent = typeof value === 'string' && value.trim() ? value : 'Not set';
        }
        status.hidden = true;
      }).catch(function () { status.textContent = 'Could not load branding. Reload to try again.'; });
  }
  block.addEventListener('lg:branding', function (event) {
    if (event.target.hasAttribute('data-branding-site')) loadSite(event.target);
  });
  function load() {
    var sites = block.querySelectorAll('[data-branding-site]');
    for (var i = 0; i < sites.length; i++) loadSite(sites[i]);
  }
  if (panel.classList.contains('active') || typeof MutationObserver === 'undefined') {
    load();
  } else {
    var observer = new MutationObserver(function () {
      if (!panel.classList.contains('active')) return;
      observer.disconnect();
      load();
    });
    observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
  }
}());
`;


// ---------------------------------------------------------------------------
// 05 §5.2 preflight rendering (SSR + the ES5 re-renderer share these maps)
// ---------------------------------------------------------------------------

// Operator-English labels for every block code computeVariantPreflightBlocks /
// computeQuoteActivationPreflight emits. The normative copy pattern is
// "<label>: <fields…>" — e.g. "Missing required provider fields:
// current_insurance.carrier". offer_ineligible fields are §5.1 reason CODES
// and map through LEADGEN_ELIGIBILITY_REASON_LABELS instead of rendering raw.
export const PREFLIGHT_BLOCK_CODE_LABELS: Readonly<Record<string, string>> = {
  missing_required_provider_fields: "Missing required provider fields",
  orphaned_provider_fields: "Mapped provider fields no longer exist in the active payload schema",
  type_conversion_invalid: "Answer type conversion is invalid for provider fields",
  payload_schema_version_missing: "The selected offer has no active payload schema version",
  dependency_missing_field: "A visibility condition references a missing field",
  mapping_incomplete: "Offer mapping is incomplete",
  auction_config_invalid: "Auction configuration is invalid",
  offer_ineligible: "Participating offer is not eligible for live auction",
};


// ---------------------------------------------------------------------------
// v2.5 14 §14.2 (C2 LIVE, Phase D) — Activation-tab problems[] surfacing: the
// additive §3.6 rows render GROUPED BY SCOPE with severity chips and each
// problem's server-provided fix_url as a deep link. Blocking semantics mirror
// the activation PUT: blocks OR any error-severity problem ⇒ blocked;
// warnings never block. The ES5 re-renderer mirrors this markup exactly.
// ---------------------------------------------------------------------------

export const PROBLEM_SCOPE_ORDER: ReadonlyArray<string> = [
  "frame",
  "theme",
  "section",
  "component",
  "choice",
  "mapping",
];


// P8 M9.3 (contract §6 M9 item 3): `section: "Slides"` named a thing the
// product does not have — the operator authors PAGES made of SECTIONS, and
// every other surface (the board's "＋ section", the Section library, the
// Sections tab) says section. The scope KEY is unchanged (the server emits
// `scope: "section"`); only the human label is corrected. Rendered by
// activation.ts's problem-group <h4> and mirrored into funnel.ts's ES5
// island as PROBLEM_SCOPE_NAMES, so both surfaces move together.
export const PROBLEM_SCOPE_LABELS: Readonly<Record<string, string>> = {
  frame: "Funnel layout",
  theme: "Theme",
  section: "Sections",
  component: "Components",
  choice: "Choices",
  mapping: "Offer mapping",
};


// The PASS state renders green itemized checks — the §5.2 block conditions,
// inverted (each one verified clean by the server verdict).
export const PREFLIGHT_PASS_CHECKS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "section_mappings_complete", label: "Selected-offer mappings complete for every active section" },
  { id: "required_provider_fields_mapped", label: "All required provider fields mapped" },
  { id: "no_orphaned_provider_fields", label: "No mapped provider fields missing from active schemas" },
  { id: "type_conversions_valid", label: "All answer-to-provider type conversions valid" },
  { id: "payload_schema_versions_present", label: "Every selected dynamic offer has an active payload schema version" },
  { id: "dependencies_resolve", label: "All visibility conditions reference existing fields" },
  { id: "auction_config_valid", label: "Auction configuration valid" },
  { id: "participating_offers_eligible", label: "All participating dynamic offers eligible for live auction" },
];

/** The same checks in the words of Launch, Status (check-list.ts). */
export const LAUNCH_PASSES: ReadonlyArray<{ id: string; label: string }> = [
  { id: "section_mappings_complete", label: "Offers mapped" },
  { id: "required_provider_fields_mapped", label: "Required fields mapped" },
  { id: "no_orphaned_provider_fields", label: "No mapped field is gone" },
  { id: "type_conversions_valid", label: "Answer types fit" },
  { id: "payload_schema_versions_present", label: "Offers have a field list" },
  { id: "dependencies_resolve", label: "Conditions fit" },
  { id: "auction_config_valid", label: "Auction set up" },
  { id: "participating_offers_eligible", label: "Offers can join the auction" },
];


// ---------------------------------------------------------------------------
// v2.5 09 §9.1 — semantic role metadata (label + "Used by", verbatim from the
// contract table). The ONLY color vocabulary on normal surfaces; the island
// paints swatches from `effective_tokens` — no hex is ever SSR'd as text.
//
// R2 P8 M2 / S3.11 — FIVE more roles of the SAME class S3.6/S3.9/S3.10 closed
// for success/error/accent: a phrase here promising a surface that no role
// applier actually writes (a "frozen copy" — a component slot that HAPPENS to
// start at the role's own default hex but is never re-written when the role is
// authored). MEASURED at this HEAD (grep + tokens.ts literal cross-reference;
// test/leadgen-p8-m2-role-usedby.test.ts pins the surviving claims to the REAL
// generated stylesheet):
//   - brand_primary: "selected borders" (iconCard.selectedBorderColor, frozen)
//     / "logo text" (header.logoColor, frozen) never move — neither is written
//     by setRoleToken or any applier. Replaced with the two surfaces that DO:
//     the range stepper button (rest state) and the card/answer-button focus
//     ring, both direct `color.primary` reads.
//     R2 P8-3 FIX ROUND F3 (MINOR-4) — "progress fill" was ALSO dropped in
//     that pass and that was WRONG: the drop looked only at the token
//     (`progress.fillColor`, default-funnel/tokens.ts:84, which is indeed a
//     frozen `linear-gradient(90deg,#1B3A5C,#2A5080)` literal) and missed the
//     rule that actually paints the live frame. designs/frames.ts:645 gives
//     EVERY frame `progress.color_role: "brand_primary"` by default, and
//     default-funnel/styles.ts:2553-2558 emits, per role,
//     `.lg-frame-progress--role-<role> .lg-progress-fill{background:
//     baseTokenForRole(design,role)!important}` — the `!important` is there
//     precisely to beat the frozen token. So on the default frame the progress
//     fill DOES move with brand_primary. Restored; pinned by
//     test/leadgen-p8-m2-role-usedby.test.ts's I2 sentinel sweep against that
//     exact selector. "selected borders"/"logo text" stay out — measured
//     frozen, no such role rule exists for them.
//   - surface_wash: "selected fills"/"quiet panels" — color.primaryWash's only
//     consumer is a range-dial focus ring; the CardPanel/BackgroundPanel
//     "wash" background option and the answer-button wash-selected fill both
//     read SEPARATE frozen tokens (cardPanel.backgroundWash /
//     iconCard.selectedBackground), not this role.
//   - text_primary: "headlines" (headline.color, frozen, a DIFFERENT hex from
//     page.textColor) / "labels" (page.textSecondaryColor — text_muted's own
//     token, not this one) never move. Replaced with the two direct
//     page.textColor reads: the page's own body-text cascade and `.lg-input`.
//   - text_muted: "subheadlines" (subheadline.color, frozen) / "helper"
//     (validation.helperColor, a THIRD frozen token) never move via THIS role.
//     Replaced with `.lg-label` and the disclosure fine-print, both direct
//     page.textSecondaryColor reads.
//   - button_secondary_bg: "back button-style" (backButton carries no
//     background field at all) / "quiet buttons" (the only button-shaped
//     reads of color.primaryGhost are :hover states) never move at rest.
//     Replaced with the two resting backgrounds that DO: the benefit bar and
//     the top-bar disclosure band.
//   card_background: "question card, answer cards" -> "question card, answer
//     cards, input fields" — R2 P8-3 FIX ROUND F8 (the MINOR-4 "help text
//     must not describe LESS than the control does" corollary, one more
//     role). The role's token (color.card) is ALSO the resting background of
//     `.lg-input` (default-funnel/styles.ts:1845), so an operator repainting
//     "Card background" repaints every text field too — measured as the
//     label->target sweep's own residual (test/leadgen-r2-dead-controls-
//     guard.test.ts LABEL_TARGET_RESIDUALS, now removed: the widened text
//     covers the coordinate instead of exempting it). No other surface is
//     added: `.lg-frame-background`/`--lg-card` only move when the operator
//     ALSO points the frame's OWN Background role control at
//     "card_background" (FrameBackgroundConfig.role, a different control) —
//     not exercised by editing this swatch alone, so not claimed here.
// brand_secondary/accent/success/error/page_background/border/
// button_primary_bg/button_primary_text were audited too and are unchanged
// (each phrase maps to a real, direct consumer).
//
// R2 P8-3 FIX ROUND F10 (review-p8-3b MINOR-3) reported TWO phrases as
// measured-false but left them byte-identical because their literals were
// hard-pinned in test files that slice did not own. R2 P8-3 FIX ROUND F11 owns
// all of them and lands both corrections.
//
//   brand_primary: "buttons" -> "stepper buttons". F10's drive:
//   palette.brand_primary = #FF00AA moved `.lg-progress-fill` to rgb(255,0,170)
//   while the Continue button stayed rgb(27,58,92) — every button a funnel
//   renders follows button_primary_bg, which has its own row below. F11
//   re-measured it as an EXHAUSTIVE sentinel sweep of the REAL
//   resolveTokens+funnelChromeCss pair (every declaration in the generated
//   stylesheet that moves when, and only when, this one role is authored):
//   15 declarations move, and the ONLY button-shaped one is
//   `.lg-range-stepper-btn` (border + color) — the range stepper's +/- keys.
//   The other movers are the focus rings (`.lg-card:focus-visible`,
//   `.lg-btn.lg-btn-answer:focus-visible`), the progress fill, and
//   opt-in-only frame regions (`--role-brand_primary` / `--color-brand_primary`
//   classes the operator must point a SEPARATE control at, so not claimed
//   here). "Stepper" is the operator's OWN word for that control
//   (ui-section-studio.ts:2325 slider-type option `{ value: "stepper", name:
//   "Stepper" }`), not a new coinage.
//
//   border: "card/input borders" -> "answer card/input borders". F10's drive:
//   border #D2D9E5 -> #00FF00 moved the `input.lg-input` borders and the
//   answer-card borders while `.lg-question-card` stayed rgb(233,237,243).
//   F11's sweep agrees: of 12 moving declarations the three unconditional
//   component borders are `.lg-card` (the choice/answer card — a
//   `<button role="radio">` in `.lg-card-grid`, components/presets.ts:1687),
//   `.lg-btn.lg-btn-answer` and `.lg-input`. The bare noun "card" reads as the
//   QUESTION card in this very rail (card_background's own row says "question
//   card"), so it named a surface this role does not paint; "answer card"
//   is the same rail's existing word for the surface it does.
//
// Both phrases are pinned to the real generated stylesheet by
// test/leadgen-p8-m2-role-usedby.test.ts (I1 completeness + I2 sentinel sweep),
// converged with ui-theme-manager.ts by its I4 leg, and re-pinned as literals
// in test/leadgen-quote-builder-ui.test.ts, test/leadgen-theme-manager-ui.test.ts
// and test/leadgen-v31-gate2-strings.test.ts.
//
// FIX ROUND F13 (review-p8-3c MINOR-4 + MINOR-5) — the same rule, applied to
// what those two sweeps still did NOT say. F11 named the movers it judged
// operator-facing and left five UNCONDITIONAL painted declarations unnamed;
// review #3 re-ran both sentinel sweeps through the real PUT route and listed
// them. "Must not describe LESS than the control does" does not have an
// implicit "unless it is small", so they are named, in the operator's own
// words, and each new phrase gets its own audited SURFACES row:
//   brand_primary (15 movers) + "trust-row icons"
//       `.lg-frame-trustrow-icon{color}` — the tick/shield icons in the frame's
//       trust row (styles.ts:2845).
//     + "list check marks"
//       `.lg-frame-freetext-list--check li::before{color}` (:2760) and
//       `.lg-frame-footer2-list--check li::before{color}` (:3019) — the same
//       check glyph in two frame regions, so ONE phrase with two audited rows.
//   border (12 movers) + "progress steps"
//       `.lg-frame-progress--numbered .lg-step{border:2px solid}` (:3099).
//     + "progress track"
//       `.lg-frame-progress--percent .lg-progress-track{box-shadow:inset}`
//       (:3228).
// All five are region rules a frame renders without any further opt-in (unlike
// the `--role-*`/`--color-*` classes, which need a separate control pointed at
// them and stay unclaimed). Measured after the change, driven at 1280 and 375:
// every `.lg-used-by` line and every manager `sub` line wraps inside its own
// box — scrollWidth == clientWidth on all 14 rail rows and all 14 manager rows
// — so the longer words are not a new clip.
// ---------------------------------------------------------------------------

export const ROLE_META: ReadonlyArray<{ role: string; label: string; used_by: string }> = [
  { role: "brand_primary", label: "Brand primary", used_by: "stepper buttons, progress fill, focus ring, trust-row icons, list check marks" },
  { role: "brand_secondary", label: "Brand secondary", used_by: "gradients, secondary emphasis" },
  { role: "accent", label: "Accent", used_by: "category label, highlights, recommended (when readable)" },
  { role: "success", label: "Success", used_by: "reassurance, valid states" },
  { role: "error", label: "Error", used_by: "validation errors" },
  { role: "page_background", label: "Page background", used_by: "frame background" },
  { role: "card_background", label: "Card background", used_by: "question card, answer cards, input fields" },
  { role: "surface_wash", label: "Soft fill", used_by: "range-slider focus ring" },
  { role: "border", label: "Border", used_by: "answer card/input borders, progress steps, progress track" },
  { role: "text_primary", label: "Text", used_by: "body text, input text" },
  { role: "text_muted", label: "Muted text", used_by: "labels, disclosure text" },
  { role: "button_primary_bg", label: "Button", used_by: "Continue/CTA background" },
  { role: "button_primary_text", label: "Button text", used_by: "Continue/CTA text" },
  { role: "button_secondary_bg", label: "Secondary button", used_by: "benefit bar, disclosure bar" },
];


export function roleLabel(role: string): string {
  return ROLE_META.find((r) => r.role === role)?.label ?? role.replace(/_/g, " ");
}


// The §4.1 clickable frame regions → operator labels (data-frame-region
// values stamped by renderQuoteFrame; `logo` clicks land on the Header
// inspector — the logo is header config).
// DEV-60 (a) — the curated benefit-bar icon vocabulary (04 §4.4 "icon
// picker"). The runtime preset (renderTrustBar via renderBenefitRegion)
// renders the icon STRING verbatim as a glyph — the design system's own
// defaults are the "✓" and "🔒" glyphs (components/presets.ts), so the closed
// list is a glyph set, not free text. Stored legacy values outside this list
// are PRESERVED by the island (appended as a "(stored)" option on populate).
export const BENEFIT_BAR_ICONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "✓", label: "Check" },
  { value: "★", label: "Star" },
  { value: "\u{1F512}", label: "Lock" },
  { value: "\u{1F6E1}", label: "Shield" },
  { value: "⏱", label: "Clock" },
  { value: "\u{1F4B2}", label: "Dollar" },
  { value: "❤", label: "Heart" },
  { value: "☎", label: "Phone" },
];


export const FRAME_REGION_LABELS: Readonly<Record<string, string>> = {
  header: "Header",
  progress: "Progress",
  back: "Back",
  disclosure: "Disclosure",
  footer: "Footer",
  trust_strip: "Trust strip",
  benefit_bar: "Benefit bar",
  background: "Background",
  section_slot: "Section slot",
};


// §4.5 override-group labels (the switchable inspector groups + theme).
export const OVERRIDE_GROUP_LABELS: Readonly<Record<string, string>> = {
  ...FRAME_REGION_LABELS,
  mobile: "Mobile behavior",
  theme: "Theme colors",
};


// ---------------------------------------------------------------------------
// Styles
//
// R2 P7 D2 fallout: four rules were removed from this sheet —
// `.lg-canvas-toolbar`, `.lg-slot-banner`,
// `.lg-structure-row button[data-select-slide]` and `.lg-step-controls`. Each
// styled DOM the P3b board rewrite (§8.2/§10) deleted and 87f64f0 finished
// removing from the island (the frame-studio canvas toolbar, the slot-interior
// banner, the old structure panel's slide-select button, the all-slides
// stepper controls). Grep-proven at removal time: ZERO emitters anywhere under
// src/ — the only surviving mentions were the rules themselves and 87f64f0's
// own removal note in quotes-tabs/funnel.ts. This sheet ships on EVERY leadgen
// admin page, so the note lives here in TS (0 bytes served) rather than inside
// the template literal.
//
// R2 P8-3 FIX ROUND F3 (BLOCKER-1) — `.lg-scalars`: THE SELECT BOX, NOT THE
// STRING. FAIL-BEFORE (reviewer, driven at 1280): `repeat(2,1fr)` inside the
// theme rail cut every scalar select to w=151 / content=125.00px, so THREE of
// the 16 selects displayed a truncated version of their own selected value —
// "Literata (shows as default font)" 191.43px (+66.43), "System (…)" 191.41
// (+66.41), "Sora (…)" 174.31 (+49.31), "Bigger + check badge" 135.82
// (+10.82). The previous round shortened one string and left the container, so
// the next labels this phase wrote overflowed the same box: the container was
// always the cause.
//   MECHANISM: auto-fit + a minmax() floor. A column is never narrower than
//   220px; a container that cannot seat two 220px columns plus the 12px gap
//   collapses to ONE full-width column instead of halving every box.
//   CORRECTION (FIX ROUND F10, review-p8-3b MINOR-4): this line used to call
//   the rail "the only consumer of this rule". IT IS NOT. `.lg-scalars` is
//   also emitted by ui-quotes.ts:630, quotes-tabs/templates.ts:324/371/546/607
//   and ui-auctions.ts (a dozen sites, under that file's own duplicate rule).
//   The change was still safe — driven, no regression: /admin/leadgen/quotes/
//   new collapses its empty tracks (460px 460px 0px 0px at 1280, 293px at
//   375), the Templates inspector's 3-cell grids render single-column at
//   318/317px, the auctions editor keeps 460px 460px — but a false
//   "only consumer" claim is exactly what lets the next edit skip the
//   re-measure. THIS STYLESHEET IS EMITTED ON EVERY ADMIN PAGE: any rule
//   changed here moves fixtures for pages this slice never opened.
//   ARITHMETIC for the rail this defect was reported against
//   (quotes-tabs/themes.ts — flex:0 1 340px, min-width:280px, max-width:380px,
//   inside .lg-panel-card padding:12px + border:1px): panel content 254..354px, and
//   2*220+12 = 452 > 354, so the rail is single-column at EVERY width it can
//   take. Worst-case select content = 254 - 26 = 228.00px against the longest
//   label the rail emits (191.43px measured / 214.3px by the conservative
//   model). It holds for labels longer than today's because the box now scales
//   WITH the rail instead of being halved, and because the 220px floor stops a
//   2-up layout from ever going below 220-26 = 194px of content.
//   test/leadgen-p8-n-theme-ui.test.ts recomputes this arithmetic FROM THIS
//   DECLARATION for every option of every select in the real rail markup, so a
//   revert to repeat(2,1fr) — or a label longer than the box — fails there.
//   The old `@media (max-width:640px)` companion is GONE as dead weight:
//   auto-fit already yields one column at every width this rail reaches, so
//   the query could not change the outcome.
//
// R2 P8-3 FIX ROUND F3 (MAJOR-2) — `.lg-preset-apply-row .btn:disabled` +
// `.lg-preset-help-blocked`: a disabled preset action must LOOK unavailable.
// FAIL-BEFORE (reviewer, both states, 1280 and 375): the `disabled` property
// flipped true/false while colour, background, border, opacity, filter and
// text-decoration stayed IDENTICAL and `cursor` read `pointer` in BOTH — a
// control that looks live and does nothing. `.btn` (templates/layout.ts:452)
// carries no :disabled state at all, so nothing painted the difference. Six
// computed properties now differ: background, border-color, color, opacity,
// cursor, box-shadow. Scoped to this row (the two controls N11 names) rather
// than a global `.btn:disabled`, which would repaint every disabled button on
// every admin page — that global gap is reported to the conductor, not fixed
// here. `.lg-preset-help-blocked` is what puts the REASON on screen instead of
// only in a `title`; THEMES_TAB_SCRIPT adds it only once the zero-preset state
// is CONFIRMED, so an ordinary load never flashes a false alarm.
// ---------------------------------------------------------------------------

export const LG_QUOTES_STYLES = `
.lg-editor-head{display:flex;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap}
.lg-editor-title{margin:0;font-size:20px}
.lg-editor-pubid{color:var(--c-muted);font-size:12px}
.lg-editor-spacer{flex:1}
.lg-qtabs{display:flex;gap:4px;margin:12px 0;border-bottom:1px solid var(--c-border);flex-wrap:wrap}
.lg-qtab{padding:8px 14px;color:var(--c-muted);font-weight:500;border-bottom:2px solid transparent;margin-bottom:-1px;background:none;border-top:none;border-left:none;border-right:none;cursor:pointer}
.lg-qtab.active{color:var(--c-primary);border-bottom-color:var(--c-primary)}
.lg-qpanel{display:none}
.lg-qpanel.active{display:block}
.lg-qpanel[data-panel="activation"]:not(.active)+[data-publish-branding]{display:none}
[data-branding-site] dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px}
[data-branding-site] dd{margin:0;overflow-wrap:anywhere}
.lg-scalars{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.lg-section-row{display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--c-border);border-radius:6px;margin-bottom:6px}
.lg-section-row .lg-grow{flex:1}
.lg-auction-entry-mark{background:var(--c-warn-bg,#fff4e5);color:var(--c-warn,#8a5300);border:1px dashed var(--c-warn,#e0a04a);border-radius:6px;padding:8px;margin:6px 0;font-size:13px}
.lg-rule-row{border:1px solid var(--c-border);border-radius:6px;padding:10px;margin-bottom:8px}
.lg-rule-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
@media (max-width:640px){.lg-rule-grid{grid-template-columns:1fr}}
.lg-activation-row{display:flex;align-items:center;gap:10px;padding:8px;border-bottom:1px solid var(--c-border);flex-wrap:wrap}
.lg-site-analytics{flex:1 1 21rem;min-width:0}
.lg-preflight-blocked-title{font-weight:600;color:var(--c-danger,#8a1f11);margin:0 0 8px}
.lg-preflight-ok-title{font-weight:600;color:var(--c-success,#186a3b);margin:0 0 8px}
.lg-preflight-block{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:var(--c-danger-bg,#fdecea);color:var(--c-danger,#8a1f11);border:1px solid var(--c-danger,#e5a49a);border-radius:6px;padding:10px 12px;margin-bottom:8px;font-size:13px}
.lg-preflight-pass{list-style:none;margin:0;padding:0}
.lg-preflight-pass li{color:var(--c-success,#186a3b);font-size:13px;padding:3px 0}
/* 14 §14.2 problems[] groups (C2 LIVE): scope groups + severity chips */
.lg-problem-group{margin:10px 0}
.lg-problem-group-title{margin:0 0 6px;font-size:13px}
.lg-problem-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border:1px solid var(--c-border);border-radius:6px;padding:8px 10px;margin-bottom:6px;font-size:13px}
.lg-problem-row[data-problem-severity=error]{background:var(--c-danger-bg,#fdecea);border-color:var(--c-danger,#e5a49a);color:var(--c-danger,#8a1f11)}
.lg-problem-row[data-problem-severity=warning]{background:#fff8e1;border-color:#e6c229;color:#664d03}
.lg-problem-chip{border-radius:999px;padding:0 8px;font-size:11px;font-weight:600;border:1px solid currentColor;text-transform:uppercase;letter-spacing:.02em}
.lg-problem-msg{flex:1;min-width:200px}
.lg-preview-frame{width:100%;height:640px;border:1px solid var(--c-border);border-radius:8px;background:#fff}
.lg-num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
/* --- v2.5 04 §4.1 frame studio ------------------------------------------- */
.lg-studio{display:grid;grid-template-columns:260px minmax(0,1fr) 320px;gap:12px;align-items:start}
@media (max-width:1100px){.lg-studio{grid-template-columns:1fr}}
.lg-studio-left{display:flex;flex-direction:column;gap:12px}
.lg-chip{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--c-border);border-radius:999px;padding:2px 10px;font-size:12px;color:var(--c-muted);background:var(--c-bg,#f6f7f9)}
.lg-chip strong{color:var(--c-text)}
.lg-publish-chip[data-publish-verdict=blocked]{background:var(--c-danger-bg,#fdecea);color:var(--c-danger,#8a1f11);border-color:var(--c-danger,#e5a49a)}
.lg-publish-chip[data-publish-verdict=ok]{background:var(--c-success-bg,#e9f7ef);color:var(--c-success,#186a3b);border-color:var(--c-success,#a9dfbf)}
/* R2 P7 — the reasons behind "Blocked (N errors)", stated in the head bar so the
   operator never has to open another tab to learn WHY. flex-basis:100% makes it
   wrap onto its own full-width line inside .lg-editor-head (flex-wrap:wrap). */
.lg-publish-why{flex:1 0 100%;order:99;background:var(--c-danger-bg,#fdecea);border:1px solid var(--c-danger,#e5a49a);border-radius:8px;padding:8px 12px;font-size:12.5px;color:var(--c-danger,#8a1f11)}
.lg-publish-why-title{display:block;font-weight:700;margin-bottom:4px}
.lg-publish-why-list{margin:0;padding-left:18px}
.lg-publish-why-list li{margin:2px 0;line-height:1.45}
.lg-publish-why-fix{margin-left:8px;font-weight:600;color:inherit;text-decoration:underline}
/* R2 P7 FIX-FIRST (owner D1): the reason's affordance is a BUTTON that reveals
   the control clearing it (the <a> branch survives only for genuine
   cross-screen fixes), so it must read as the same inline link it replaced. */
button.lg-publish-why-fix{background:none;border:0;padding:0;font:inherit;cursor:pointer}
button.lg-publish-why-fix:focus-visible{outline:2px solid currentColor;outline-offset:2px}
/* The revealed control, flashed on arrival so "it took me somewhere" is
   visible without hunting. */
[data-publish-fix-flash]{outline:2px solid var(--c-danger,#b23a2c);outline-offset:3px;border-radius:6px;animation:lgFixFlash 1.6s ease-in-out 2}
@keyframes lgFixFlash{0%,100%{box-shadow:0 0 0 0 rgba(178,58,44,.45)}50%{box-shadow:0 0 0 7px rgba(178,58,44,0)}}
@media (prefers-reduced-motion:reduce){[data-publish-fix-flash]{animation:none}}
/* R2 P7 FIX-FIRST (owner D2): the blocking page says so ON the board — quiet
   whenever nothing blocks (the marker is only inserted for a named reason). */
.lg-col[data-col-blocking]{box-shadow:inset 0 0 0 2px var(--c-danger,#e5a49a)}
.lg-col-block{display:flex;gap:6px;align-items:flex-start;margin-top:8px;padding:6px 8px;border-radius:6px;background:var(--c-danger-bg,#fdecea);color:var(--c-danger,#8a1f11);font-size:11.5px;line-height:1.4;font-weight:600}
.lg-col-block-ico{flex:0 0 auto}
.lg-scope-head{font-size:12px;color:var(--c-muted);border-bottom:1px solid var(--c-border);padding-bottom:6px;margin-bottom:8px}
.lg-scope-head strong{color:var(--c-text)}
.lg-scope-chip{display:inline-block;border:1px solid var(--c-border);border-radius:999px;padding:0 8px;font-size:11px;margin-left:6px;color:var(--c-muted)}
.lg-inspector-panel{display:none}
.lg-inspector-panel.active{display:block}
.lg-inspector-panel .form-group{margin-bottom:10px}
.lg-region-note{color:var(--c-muted);font-size:12px;margin:6px 0 0}
/* Round-4 P5b (Image15 ruling): aligned rows, the mark RIGHT of the label —
   see renderProgressInspector's doc comment. Flexbox lays out EVERY direct
   child (incl. a block-level .lg-tpl-band thumbnail span) in a single row
   regardless of the child's own display type, which is what kills the old
   orphaned-circle-above-bar wrap. */
.lg-progress-style-opt{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--c-border);border-radius:6px;cursor:pointer}
.lg-progress-style-label{white-space:nowrap}
.lg-advanced{border:1px dashed var(--c-border);border-radius:6px;padding:6px 10px;margin-top:10px}
.lg-advanced summary{cursor:pointer;color:var(--c-muted);font-size:12px}
.lg-role-strip{display:flex;flex-wrap:wrap;gap:4px}
.lg-role-swatch{width:22px;height:22px;border-radius:6px;border:1px solid var(--c-border);cursor:pointer;padding:0}
.lg-role-swatch.selected{outline:2px solid var(--c-primary);outline-offset:1px}
.lg-structure-row{display:flex;align-items:center;gap:6px;padding:6px;border:1px solid var(--c-border);border-radius:6px;margin-bottom:6px}
.lg-structure-row .lg-grow{flex:1;min-width:0}
.lg-structure-row.lg-slide-current{border-color:var(--c-primary)}
/* --- Round-4 P3b: pages-first structure panel (fixes 10J/Image41) ----------
   ONE grid/stack model for the section rows replaces the old .lg-section-row
   / .lg-structure-row flex SPLIT that wrapped and crowded at the 260px rail.
   Arm rows (plain .lg-structure-row) keep the flex layout; a row carrying
   BOTH .lg-section-row and .lg-structure-row switches to the stacked layout.
   (§10/S5.1: the identity-line classes this rule once stacked — drag handle/
   position dot/ellipsizing name cell — and the sibling .lg-slot-row variant
   of this same compound rule were deleted as confirmed dead; only the
   .lg-section-row.lg-structure-row combination above still ships.) */
.lg-page{border:1px solid var(--c-border);border-radius:8px;padding:8px;margin-bottom:10px;background:var(--c-bg,#f6f7f9)}
.lg-page-head{display:flex;align-items:center;gap:6px;margin-bottom:6px;min-width:0}
.lg-page-num{font-variant-numeric:tabular-nums;font-weight:600;font-size:12px;background:var(--c-card,#fff);border:1px solid var(--c-border);border-radius:999px;min-width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;flex:none}
.lg-slot{background:var(--c-card,#fff);border:1px solid var(--c-border);border-radius:6px;overflow:hidden}
.lg-section-row.lg-structure-row{display:flex;flex-direction:column;align-items:stretch;gap:4px;padding:6px;margin-bottom:0;border:0;border-radius:0;min-width:0}
.lg-row-rail{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px}
.lg-row-rail .btn{flex:none}
.lg-ab-cand,.lg-ruled-case{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.lg-ab-cand .lg-grow,.lg-ruled-case .lg-grow{flex:1;min-width:80px}
.form-select-sm,.form-input-sm{padding:2px 6px;font-size:12px;height:auto;min-height:0}
.lg-map-dot{width:10px;height:10px;border-radius:50%;display:inline-block;background:var(--c-border);flex:none}
/* DEV-59 real tri-state: green complete · amber incomplete · gray none */
.lg-map-dot[data-mapping-status="complete"]{background:#198754}
.lg-map-dot[data-mapping-status="incomplete"]{background:#ffc107}
.lg-map-dot[data-mapping-status="none"]{background:var(--c-border)}
.lg-tpl-thumb{display:flex;flex-direction:column;gap:3px;padding:6px;border-radius:6px;background:var(--c-bg,#f6f7f9);min-height:64px;justify-content:center}
.lg-tpl-band{display:block;height:6px;border-radius:3px;background:var(--c-border)}
.lg-tpl-logo{width:40%;margin:0 auto}
.lg-tpl-logo--left{margin:0}
/* R2 P8 F2 (N12 fallout): --center needs no override (the base rule above
   already centers), but --right was MISSING - a right-aligned funnel's
   thumbnail silently fell through to the centered look, lying about the
   arrangement. Mirrors --left's one-property override. */
.lg-tpl-logo--right{margin:0 0 0 auto}
.lg-tpl-progress{background:var(--c-primary);opacity:.5}
.lg-tpl-slot{height:22px;background:#fff;border:1px solid var(--c-border)}
.lg-tpl-slot--bare{background:none;border-style:dashed}
.lg-tpl-thumb--bg-brand,.lg-tpl-thumb--bg-brand_gradient{background:var(--c-primary);opacity:.85}
.lg-theme-role-row{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--c-border);flex-wrap:wrap}
.lg-theme-role-row .lg-grow{flex:1;min-width:180px}
.lg-theme-swatch{width:28px;height:28px;border-radius:6px;border:1px solid var(--c-border);flex:none}
.lg-used-by{color:var(--c-muted);font-size:12px}
.lg-inherit-tag{font-size:11px;border:1px solid var(--c-border);border-radius:999px;padding:0 8px;color:var(--c-muted)}
.lg-harmony-row{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
.lg-harmony-step{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--c-border);border-radius:6px;background:none;cursor:pointer;padding:4px 8px;font-size:12px;color:var(--c-text)}
.lg-harmony-chip{width:14px;height:14px;border-radius:4px;border:1px solid var(--c-border);display:inline-block}
.lg-media-field{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
.lg-media-thumb{width:40px;height:30px;object-fit:contain;border:1px solid var(--c-border);border-radius:4px;background:#fff}
.lg-media-picker-overlay{position:fixed;top:0;right:0;bottom:0;left:0;background:rgba(15,23,42,.45);z-index:50;display:flex;align-items:center;justify-content:center;padding:24px}
.lg-media-picker-panel{background:var(--c-card,#fff);border:1px solid var(--c-border);border-radius:10px;max-width:720px;width:100%;max-height:80vh;overflow:auto;padding:16px}
.lg-media-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;margin-top:10px}
.lg-media-item{border:1px solid var(--c-border);border-radius:8px;background:none;cursor:pointer;padding:6px;display:flex;flex-direction:column;gap:4px;align-items:center}
.lg-media-item img{max-width:100%;height:64px;object-fit:contain}
.lg-media-item span{font-size:11px;color:var(--c-muted);word-break:break-all}
.lg-section-row.lg-drag-over{outline:2px dashed var(--c-primary,#2563eb);outline-offset:-2px}
.lg-rename-editor{display:inline-flex;gap:6px;align-items:center}
.lg-list-row{display:flex;gap:6px;align-items:center;margin-bottom:6px;flex-wrap:wrap}
.lg-list-row .form-input{flex:1;min-width:90px}
.lg-override-switch{display:flex;gap:12px;align-items:center;border:1px dashed var(--c-border);border-radius:6px;padding:6px 10px;margin-bottom:10px;font-size:12px;flex-wrap:wrap}
/* P8-1 J1 (F-2): the override switch's own disclosure line — filled by
   quotes-tabs/funnel.ts's syncOverrideSwitches when the switch cannot be
   honoured for the funnel this panel currently targets. */
.lg-override-note{flex-basis:100%;margin:0;color:var(--c-muted);font-size:11px;line-height:1.4}
.lg-panel-card{border:1px solid var(--c-border);border-radius:8px;padding:12px;background:var(--c-card,#fff)}
.lg-panel-card h3{margin:0 0 8px;font-size:14px}
.lg-panel-card h4{margin:14px 0 8px;font-size:13px}
/* --- Round-4 P5b: Templates-tab per-element dynamic-list styles ------------ */
.lg-tplbox-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;margin-bottom:12px}
.lg-tplbox-card{display:flex;flex-direction:column;align-items:center;gap:4px;border:1px solid var(--c-border);border-radius:8px;padding:10px 8px;cursor:pointer;background:none;text-align:center}
.lg-tplbox-card.selected{border-color:var(--c-primary)}
.lg-tplbox-card-letter{width:26px;height:26px;border-radius:50%;background:var(--c-bg,#f6f7f9);border:1px solid var(--c-border);display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:13px}
.lg-tplbox-editor{border-top:1px solid var(--c-border);padding-top:12px}
.lg-tplbox-row{border:1px solid var(--c-border);border-radius:6px;padding:8px;margin-bottom:8px}
.lg-tplbox-cond{border-top:1px dashed var(--c-border);margin-top:8px;padding-top:8px}
.lg-tplbox-block{border:1px dashed var(--c-border);border-radius:6px;padding:8px;margin:6px 0}
.lg-tplbox-toolbar{display:flex;gap:4px;margin-bottom:6px}
.lg-tplbox-pagetarget{border-top:1px dashed var(--c-border);margin-top:8px;padding-top:8px}
.lg-tplbox-persona{border-top:1px dashed var(--c-border);margin-top:8px;padding-top:8px}
.lg-hidden{display:none}
/* --- P6b: Themes-tab presets (apply picker + embedded theme-manager) ------- */
.lg-preset-apply-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}
.lg-preset-apply-row select{flex:1 1 220px;min-width:160px}
.lg-preset-apply-row .btn:disabled{background:var(--c-bg-alt);border-color:var(--c-border);color:var(--c-muted);opacity:.55;cursor:not-allowed;box-shadow:none}
.lg-preset-apply-row .btn:disabled:hover{background:var(--c-bg-alt);border-color:var(--c-border);color:var(--c-muted)}
.lg-preset-help-blocked{color:var(--c-warn,#8a5300);background:var(--c-warn-bg,#fff4e5);border:1px dashed var(--c-warn,#e0a04a);border-radius:6px;padding:6px 8px;font-weight:600}
.lg-theme-presets-frame{display:block;width:100%;height:820px;border:1px solid var(--c-border);border-radius:8px;margin-top:10px}
/* === P3b (§8.2) — Funnel-builder BOARD ==================================== */
/* Geometry pinned to docs/leadgen/rework/design-pack/board.html: 292px left
   library rail / fluid center board (h-scroll INSIDE .lg-board only) / 344px
   right routing-rules mount. navy = --c-primary (#1B3A5C golden master).

   P8 B5 (contract §5 B5 — "in the middle create different funnels side by
   side ... how he can see them side by side?"): the three lane widths and the
   funnel-column width are TOKENS, and they step down below the design-pack's
   own 1600px reference width. At 1280 the pinned 292/344 rails left a 344px
   centre — ONE 288px column, and the shared column ate that one — so no two
   funnels could ever be seen side by side. Both rails STAY (owner-required,
   §5 B5 acceptance); they narrow, they never disappear, and at >=1600 every
   number below is the design-pack value byte-for-byte. Measured on the live
   board (5 funnels): fully-visible funnel columns 375 -> 1, 1280 -> 2,
   1440 -> 2, 1600 -> 2, 1920 -> 3. */
.lg-board-shell{--lg-rail-l:292px;--lg-rail-r:344px;--lg-col-w:288px;--lg-col-gap:14px;--lg-board-pad:16px;display:flex;min-height:620px;border:1px solid var(--c-border);border-radius:10px;overflow:hidden;background:#EDF0F4;align-items:stretch}
@media (max-width:1599px){.lg-board-shell{--lg-rail-l:256px;--lg-rail-r:308px;--lg-col-w:248px;--lg-col-gap:12px;--lg-board-pad:14px}}
@media (max-width:1439px){.lg-board-shell{--lg-rail-l:216px;--lg-rail-r:276px;--lg-col-w:216px;--lg-col-gap:12px;--lg-board-pad:12px}}
.lg-board-left{flex:0 0 var(--lg-rail-l);width:var(--lg-rail-l);background:#fff;border-right:1px solid var(--c-border);display:flex;flex-direction:column;min-height:0}
.lg-board-center{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;min-height:0}
.lg-board-right{flex:0 0 var(--lg-rail-r);width:var(--lg-rail-r);background:#fff;border-left:1px solid var(--c-border);display:flex;flex-direction:column;min-height:0;overflow-y:auto}
/* the board is the ONLY horizontal scroller (AC: board h-scroll internal) */
.lg-board{flex:1 1 auto;min-height:0;overflow:auto;padding:var(--lg-board-pad)}
.lg-board-cols{display:flex;gap:var(--lg-col-gap);align-items:flex-start;min-height:100%}
.lg-col{flex:0 0 var(--lg-col-w);width:var(--lg-col-w);background:#F7F9FB;border:1px solid var(--c-border);border-radius:12px;display:flex;flex-direction:column;max-height:560px}
/* P8 B5: the shared first page is a BAND above the funnel lane, not a column
   inside it. Its old position:sticky;left:0 never pinned anything (measured x
   583 -> -825 as the board scrolled, while the island's comment claimed it
   "is pinned and never scrolls"): a sticky box only sticks within its
   scrollport, and .lg-board-cols is that scrollport's content, so the shared
   column scrolled away with everything else. Sitting in .lg-board-center
   ABOVE .lg-board, the band is OUTSIDE the horizontal scroller altogether —
   genuinely always visible — and it hands its 288px back to the funnel lane,
   which is what makes two funnel columns fit at 1280. It is also the truer
   picture of the owner's own sentence: "the first page is shared by **all**
   the funnels". Drop target, chips, kebabs and [data-shared-col] hooks are
   unchanged. */
.lg-col-shared{flex:0 0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:10px 14px;background:#fff;border-bottom:1px solid var(--c-border)}
.lg-col-shared .lg-col-head{flex:1 1 210px;min-width:170px;max-width:300px;padding:0;border:0;background:none;border-radius:0}
.lg-col-shared .lg-col-body{flex:4 1 300px;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:0;overflow:visible}
.lg-col-shared .lg-col-meta{margin-top:4px}
.lg-col-shared .lg-page-card{flex:3 1 240px;min-width:0;margin:0;display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.lg-col-shared .lg-page-head{margin:0}
.lg-col-shared .lg-chip-list{flex:1 1 180px;min-width:0;flex-direction:row;flex-wrap:wrap;gap:6px}
.lg-col-shared .lg-sec-chip{margin-bottom:0;max-width:100%}
.lg-col-shared .lg-add-section{padding:0}
.lg-col-shared .lg-hint-neutral{flex:1 1 150px;min-width:0;margin:0}
.lg-col-funnel.is-default{border-color:var(--c-primary)}
.lg-col-funnel.lg-drop-target,.lg-page-card.lg-drop-target,.lg-col-shared.lg-drop-target{outline:2px dashed var(--c-primary,#1B3A5C);outline-offset:-2px;background:#EAF0F6}
.lg-col-head{flex:0 0 auto;padding:12px;border-bottom:1px solid var(--c-border)}
.lg-col-tag{display:inline-flex;align-items:center;gap:5px;font-size:9.5px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:var(--c-primary,#1B3A5C);margin-bottom:6px}
.lg-col-title-row{display:flex;align-items:center;gap:8px}
.lg-col-title{font-size:14px;font-weight:800;color:var(--c-text);flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-bottom:1.5px dashed transparent;padding:1px 2px;cursor:text}
.lg-col-title.is-editing{border-bottom-color:var(--c-primary);white-space:normal;overflow:visible}
.lg-col-help{font-size:11.5px;color:#8A93A3;line-height:1.45}
.lg-col-meta{display:flex;align-items:center;gap:6px;margin-top:9px;flex-wrap:wrap}
.lg-col-actions{display:flex;align-items:center;gap:8px;margin-top:10px}
.lg-col-body{flex:1 1 auto;overflow-y:auto;padding:12px}
.lg-pickchip{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--c-text);background:#fff;border:1px solid var(--c-border);border-radius:7px;padding:4px 8px;cursor:pointer}
.lg-badge-default{position:relative;display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;color:#fff;background:var(--c-primary,#1B3A5C);padding:2px 8px;border-radius:20px;cursor:default}
.lg-badge-default .lg-tip{display:none;position:absolute;top:calc(100% + 6px);left:0;z-index:20;background:#111726;color:#fff;font-size:11.5px;font-weight:500;letter-spacing:0;text-transform:none;line-height:1.4;padding:7px 10px;border-radius:7px;width:200px;box-shadow:0 6px 18px rgba(20,32,54,.28)}
.lg-badge-default:hover .lg-tip,.lg-badge-default:focus .lg-tip,.lg-badge-default:focus-within .lg-tip{display:block}
.lg-badge-ab{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:800;color:#fff;background:#2E6BB0;padding:2px 8px;border-radius:6px;cursor:pointer;border:0}
.lg-col-preview{display:inline-flex;align-items:center;gap:5px;margin-left:auto;padding:5px 10px;font-size:12px;font-weight:600;color:var(--c-muted);background:#fff;border:1px solid var(--c-border);border-radius:8px;cursor:pointer}
.lg-page-card{background:#fff;border:1px solid #E9EDF3;border-radius:10px;padding:10px 11px 12px;margin-bottom:10px;position:relative}
.lg-page-card.lg-dragging{box-shadow:0 14px 30px rgba(20,32,54,.20);opacity:.9;border-color:var(--c-primary)}
.lg-page-head{display:flex;align-items:center;gap:8px;margin-bottom:9px}
.lg-page-num{font-size:10px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:#8A93A3;flex:1 1 auto}
.lg-chip-list{display:flex;flex-direction:column}
.lg-sec-chip{display:flex;align-items:center;gap:7px;background:#EAF0F6;border:1px solid #C7D6E6;border-radius:8px;padding:7px 8px;margin-bottom:6px}
.lg-sec-chip.lg-dragging{opacity:.6}
.lg-sec-chip .lg-sc-name{font-size:12.5px;font-weight:600;color:var(--c-primary,#1B3A5C);flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lg-chip-grip,.lg-page-grip{cursor:grab;color:#5E799B;flex:0 0 auto;display:inline-flex}
.lg-chip-kebab,.lg-page-kebab{cursor:pointer;flex:0 0 auto;color:#5E799B;display:inline-flex;padding:1px;border-radius:4px}
.lg-add-section{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--c-primary,#1B3A5C);cursor:pointer;padding:6px 4px 2px}
.lg-add-page{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;padding:10px;border:1px dashed #D5DCE6;border-radius:10px;color:var(--c-muted);font-size:12.5px;font-weight:600;cursor:pointer;background:#fff}
.lg-empty-col-body{flex:1 1 auto;display:flex;flex-direction:column;gap:12px;padding:16px}
.lg-empty-hint{border:1.5px dashed #D5DCE6;border-radius:10px;padding:20px 14px;text-align:center;font-size:12.5px;color:#78818F;line-height:1.5}
.lg-hint-neutral{display:block;background:#F6F8FB;border-radius:8px;padding:10px 12px;font-size:11.5px;color:#7C889A;line-height:1.45;margin-top:2px}
.lg-stub-col{flex:0 0 var(--lg-col-w);width:var(--lg-col-w);align-self:stretch;min-height:220px;border:1.5px dashed #D5DCE6;border-radius:12px;background:rgba(255,255,255,.5);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;padding:20px;cursor:pointer;text-align:center}
.lg-plus-ring{width:40px;height:40px;border-radius:50%;background:#EAF0F6;display:inline-flex;align-items:center;justify-content:center;color:var(--c-primary,#1B3A5C)}
.lg-stub-title{font-size:14px;font-weight:800;color:var(--c-primary,#1B3A5C)}
.lg-stub-sub{font-size:11.5px;color:#8A93A3;line-height:1.45;max-width:180px}
/* left library */
.lg-lib-head{flex:0 0 auto;padding:15px 16px 10px}
.lg-lib-title{font-size:13px;font-weight:800;color:var(--c-text);margin-bottom:11px}
.lg-lib-search{position:relative;margin-bottom:10px}
.lg-lib-search input{width:100%;padding:9px 12px 9px 34px;font-size:13px;border:1px solid var(--c-border);border-radius:8px;outline:none;background:#F8FAFC;font-family:inherit;color:var(--c-text)}
.lg-lib-search-ico{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:#9AA3B2;display:inline-flex}
.lg-lib-filters{display:flex;gap:6px;flex-wrap:wrap}
.lg-filter-pill{display:inline-flex;align-items:center;font-size:11.5px;font-weight:600;color:var(--c-muted);background:#fff;border:1px solid var(--c-border);border-radius:20px;padding:5px 10px;cursor:pointer}
.lg-filter-pill.active{color:var(--c-primary,#1B3A5C);background:#EAF0F6;border-color:#C7D6E6;font-weight:700}
.lg-lib-list{flex:1 1 auto;overflow-y:auto;padding:4px 16px 18px}
.lg-lib-card{display:block;width:100%;padding:11px 12px;border:1px solid var(--c-border);border-radius:9px;background:#fff;cursor:grab;margin-bottom:8px;position:relative;text-align:left}
.lg-lib-card:hover{border-color:var(--c-primary);background:#F7F9FC;box-shadow:0 2px 6px rgba(16,24,40,.07)}
.lg-lib-card.in-current{opacity:.72}
.lg-lib-card.lg-dragging{opacity:.5}
.lg-lc-top{display:flex;align-items:center;gap:8px}
.lg-lc-name{font-size:13px;font-weight:700;color:var(--c-text);flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lg-lc-meta{display:flex;align-items:center;gap:6px;margin-top:7px;flex-wrap:wrap;padding-left:20px}
.lg-chip-activity{display:inline-flex;align-items:center;font-size:11px;font-weight:600;color:#8A93A3;background:#F3F5F8;border-radius:20px;padding:3px 9px}
.lg-chip-inuse{display:inline-flex;align-items:center;font-size:9.5px;letter-spacing:.3px;padding:2px 7px;font-weight:700;color:#98A1B0;background:#EEF1F6;border-radius:20px}
.lg-chip-inuse-here{display:inline-flex;align-items:center;font-size:9.5px;letter-spacing:.3px;padding:2px 7px;font-weight:700;color:var(--c-primary,#1B3A5C);background:#EAF0F6;border-radius:20px}
.lg-lib-card .lg-grip{color:#C2CACF;flex:0 0 auto;display:inline-flex;position:relative}
/* P8-2 F-2: a finger needs more than the icon's own box to grab; the target is
   widened with a pseudo-element so the card's layout does not move a pixel. */
.lg-lib-card .lg-grip::after{content:"";position:absolute;left:-9px;top:-9px;right:-9px;bottom:-9px}
/* P8 B5 / P8-2 F-2: the drag GRIPS claim the touch gesture for themselves (the
   island's touchstart/touchmove engine), so a finger press-and-drag on a grip
   drags the section instead of scrolling the page. This used to name the whole
   .lg-lib-card — i.e. essentially the entire left rail — and a plain vertical
   swipe there stopped scrolling the page (measured 0px of travel), painted a
   drag ghost and ended in a red "Dropped outside a funnel". The rail must
   still scroll: every surface except the grips is left to the browser. */
.lg-chip-grip,.lg-page-grip,.lg-lib-card .lg-grip{touch-action:none}
/* board drag ghost + drop insertion line */
.lg-drag-ghost{position:fixed;z-index:60;pointer-events:none;width:220px;padding:10px 12px;border:1px solid var(--c-primary,#1B3A5C);border-radius:9px;background:#fff;box-shadow:0 12px 28px rgba(20,32,54,.22);font-size:13px;font-weight:700;color:var(--c-primary,#1B3A5C);opacity:.96}
/* §10/S5.1: .lg-drop-indicator(+::before) deleted — 0 references (P5 CSS orphan-scan). */
/* menus + guard dialog */
.lg-board-menus{position:relative}
.lg-menu{position:fixed;z-index:70;background:#fff;border:1px solid var(--c-border);border-radius:10px;box-shadow:0 12px 30px rgba(20,32,54,.18);padding:5px;min-width:186px}
.lg-menu-item{display:flex;align-items:center;gap:9px;font-size:12.5px;font-weight:600;color:var(--c-text);padding:8px 10px;border-radius:6px;cursor:pointer}
.lg-menu-item:hover,.lg-menu-item:focus{background:#EAF0F6;color:var(--c-primary,#1B3A5C);outline:none}
.lg-menu-item.danger{color:#B23A2C}
.lg-menu-sep{height:1px;background:#EEF1F6;margin:4px 6px}
.lg-template-menu{position:fixed;z-index:70;background:#fff;border:1px solid var(--c-border);border-radius:10px;box-shadow:0 12px 30px rgba(20,32,54,.18);padding:5px;min-width:180px}
.lg-board-guard{position:fixed;inset:0;z-index:80;background:${DIALOG_SHADE};display:flex;align-items:center;justify-content:center;padding:24px}
/* .lg-hidden is defined earlier; this display-setting overlay needs an explicit
   compound override so the SSR-hidden guard stays hidden until the island opens it. */
.lg-board-guard.lg-hidden{display:none}
.lg-board-guard-panel{width:460px;max-width:100%;background:#fff;border-radius:14px;box-shadow:0 24px 64px rgba(20,28,46,.34);overflow:hidden}
.lg-board-guard-head{padding:16px 18px 12px;border-bottom:1px solid #EEF1F6}
.lg-board-guard-head h3{margin:0;font-size:16px;font-weight:800;color:var(--c-text)}
.lg-board-guard-body{padding:16px 18px;font-size:13px;color:#B23A2C;line-height:1.5}
.lg-board-guard-body .lg-guard-blocker{display:flex;gap:8px;align-items:flex-start;background:#FBEEEC;border:1px solid rgba(178,58,44,.28);border-radius:10px;padding:11px 13px;margin-bottom:8px}
.lg-board-guard-foot{padding:12px 18px;border-top:1px solid #EEF1F6;display:flex;justify-content:flex-end;gap:10px;background:#FBFCFD}
.lg-fsettings-body{padding:16px 18px;color:var(--c-text);font-size:13px;max-height:70vh;overflow-y:auto}
/* P8-2 F-3: the refusal is only a "visible reason" if it can be read. It is
   placed by the island (placeInlineErr) into a column/block host rather than
   beside a flex-row item; these two lines keep it inside whatever host it
   lands in instead of widening it. */
.lg-board-inline-err{color:#B23A2C;font-size:12px;font-weight:600;line-height:1.45;margin:6px 0;padding:8px 10px;background:#FBEEEC;border:1px solid rgba(178,58,44,.28);border-radius:8px;box-sizing:border-box;max-width:100%;min-width:0}
@media (max-width:1100px){.lg-board-shell{flex-direction:column}.lg-board-left,.lg-board-right{flex:1 1 auto;width:auto;border:0;border-bottom:1px solid var(--c-border)}}
`;


// ---------------------------------------------------------------------------
// Editor page (03 §9.4) — five-tab full-page editor
// ---------------------------------------------------------------------------

// Rework M1 (§5-M1, §4.3-10): `is_control` no longer exists on
// leadgen_funnel_variants — "no control concept anywhere." Replacement
// semantics: with no running test a funnel has exactly one active variant
// (validation enforces this); the deterministic pick/tie-break order is
// variant_label ASC, id ASC (labels A/B/C). This recovers, purely from data
// already on hand, "the" variant a funnel edits directly — the same role
// is_control played for the frame/theme override-target split (§4.5), the
// A/B tab's diff baseline, and the default-variant fallback — without any
// DB flag. Every one of ui-quotes.ts's verified is_control read-sites (§5-M1
// inventory) is a caller of this one function.
export function primaryVariantOf(variants: readonly VariantNode[]): VariantNode | null {
  let best: VariantNode | null = null;
  for (const v of variants) {
    if (best === null || v.variant_label < best.variant_label || (v.variant_label === best.variant_label && v.id < best.id)) {
      best = v;
    }
  }
  return best;
}


export function findSelectedVariant(structure: StructureBody, wanted: string): VariantNode | null {
  let firstAny: VariantNode | null = null;
  for (const f of structure.funnels) {
    for (const v of f.variants) {
      if (firstAny === null) firstAny = v;
      if (v.public_id === wanted) return v;
    }
  }
  const firstFunnel = structure.funnels[0] ?? null;
  const primary = firstFunnel ? primaryVariantOf(firstFunnel.variants) : null;
  return primary ?? firstAny;
}


// REMOVED (P3b follow-up round, §8.2/§10): the variant-selector dropdown +
// "Fork this variant" button — the redline's variant chrome above the tabs.
// The A/B tab (renderAbPanel, ./ab.ts) now owns variant switching/creation
// (its per-arm rows + "Add variant…"); the funnel board (renderBuilderPanel)
// never exposes a raw variant concept at all. ui-quotes.ts's paired removal:
// the variantBar block + this export's only call site are both gone.


// ---------------------------------------------------------------------------
// v2.5 04 §4.1 FRAME STUDIO — SSR renderers. The island populates control
// VALUES from the embedded frame/theme state; SSR owns structure + copy.
// ---------------------------------------------------------------------------

// <select> options over a closed enum set, operator labels via the map.
export function enumOptions(
  values: readonly string[],
  labels?: Readonly<Record<string, string>>,
): string {
  return values
    .map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(labels?.[v] ?? v.replace(/_/g, " "))}</option>`)
    .join("");
}


// A 14-role swatch strip bound to one frame/theme key. Swatch backgrounds are
// painted by the island from effective_tokens (no hex in the SSR text).
export function renderRoleStrip(pickFor: string): string {
  const swatches = ROLE_META.map(
    (r) =>
      `<button type="button" class="lg-role-swatch" data-role-pick="${escapeHtml(r.role)}" data-role-pick-for="${escapeHtml(pickFor)}" title="${escapeHtml(r.label)}" aria-label="${escapeHtml(r.label)}"></button>`,
  ).join("");
  return `<div class="lg-role-strip" data-role-strip="${escapeHtml(pickFor)}">${swatches}</div>`;
}


export function frameControl(label: string, control: string, help?: string): string {
  return `<div class="form-group"><label class="form-label">${escapeHtml(label)}</label>${control}${help === undefined ? "" : `<p class="form-help">${escapeHtml(help)}</p>`}</div>`;
}


export function frameCheck(label: string, key: string): string {
  return `<label class="lg-check"><input type="checkbox" data-frame-key="${escapeHtml(key)}" /> ${escapeHtml(label)}</label>`;
}


export function frameSelect(label: string, key: string, values: readonly string[], labels?: Readonly<Record<string, string>>, help?: string): string {
  return frameControl(label, `<select class="form-select" data-frame-key="${escapeHtml(key)}">${enumOptions(values, labels)}</select>`, help);
}


export function frameInput(label: string, key: string, placeholder = "", help?: string): string {
  return frameControl(label, `<input class="form-input" data-frame-key="${escapeHtml(key)}" placeholder="${escapeHtml(placeholder)}" />`, help);
}

// OWNER 2026-08-23 — frameInput's multi-line sibling, for a frame key whose
// value is a PARAGRAPH rather than a label (the advertising-disclosure text is
// the first: a legal notice typed into a one-line box is unreadable while you
// write it). Same `data-frame-key` carrier, so the island's existing read and
// write paths pick it up with no new wiring: populateAllControls assigns
// `.value` and the change listener reads `.value`, both of which a textarea has.
export function frameTextarea(label: string, key: string, help?: string, rows = 4): string {
  return frameControl(
    label,
    `<textarea class="form-input" rows="${rows}" data-frame-key="${escapeHtml(key)}"></textarea>`,
    help,
  );
}


// DEV-60 (a) — the reusable media-field affordance (04 §4.4 "media picker").
// A HIDDEN input keeps the exact save key (data-frame-key / data-list-field);
// "Choose…" opens the shared in-page Media-library chooser (#lg-media-picker,
// list + upload via the EXISTING /api/admin/media endpoints); the island
// paints the thumb + Clear from the input value. keyAttr is the carrier
// attribute name so the same shape serves single frame keys AND list rows.
export function mediaFieldMarkup(keyAttr: "data-frame-key" | "data-list-field", key: string, label: string): string {
  return `<span class="lg-media-field" data-media-field>
    <input type="hidden" ${keyAttr}="${escapeHtml(key)}" aria-label="${escapeHtml(label)}" />
    <img class="lg-media-thumb lg-hidden" data-media-thumb alt="" />
    <button type="button" class="btn btn-sm btn-secondary" data-media-choose aria-label="Choose ${escapeHtml(label)} from the Media library">Choose&#8230;</button>
    <button type="button" class="btn btn-sm btn-outline lg-hidden" data-media-clear aria-label="Clear ${escapeHtml(label)}">Clear</button>
  </span>`;
}


export function mediaPickerControl(label: string, key: string, help?: string): string {
  return frameControl(label, mediaFieldMarkup("data-frame-key", key, label), help);
}


// DEV-60 (a) — the curated icon dropdown (closed list, no free text). A
// disabled empty placeholder keeps "unset" representable; unknown STORED
// values are appended by the island as "(stored)" options, never destroyed.
export function iconSelectMarkup(field: string, label: string): string {
  const options = BENEFIT_BAR_ICONS.map(
    (i) => `<option value="${escapeHtml(i.value)}">${escapeHtml(i.value)} ${escapeHtml(i.label)}</option>`,
  ).join("");
  return `<select class="form-select" data-list-field="${escapeHtml(field)}" aria-label="${escapeHtml(label)}"><option value="" disabled>Choose an icon</option>${options}</select>`;
}


// §4.5 — the per-group override switch (non-control arms only): "Same as
// funnel (default) / Override for this variant"; writes route the group's
// edits into the sparse frame_overrides_json instead of the funnel frame.
// P8-1 J1 (review #4, MAJOR F-2 / contract §4 R3): that routing is only
// meaningful for the arm THIS page is open on. When the Themes/Templates
// panels target a DIFFERENT funnel there is no reachable arm, so the switch
// cannot be honoured — quotes-tabs/funnel.ts's syncOverrideSwitches disables
// it and fills the note slot below with where the edit really lands. The slot
// is EMPTY and hidden whenever the switch can be honoured (the vast majority
// of the time), so the offered control is unchanged.
export function renderOverrideSwitch(group: string, isControl: boolean): string {
  if (isControl) return "";
  return `<div class="lg-override-switch" data-override-switch="${escapeHtml(group)}">
    <label class="lg-check"><input type="radio" name="lg-ov-${escapeHtml(group)}" value="inherit" data-override-group="${escapeHtml(group)}" checked /> Same as funnel (default)</label>
    <label class="lg-check"><input type="radio" name="lg-ov-${escapeHtml(group)}" value="override" data-override-group="${escapeHtml(group)}" /> Override for this variant</label>
    <p class="lg-override-note lg-hidden" data-override-note="${escapeHtml(group)}"></p>
  </div>`;
}


// §7.1 scope header — first element of every region inspector: "Editing:
// Funnel layout — <Region> · affects every section of this funnel". Trust
// strip + benefit bar additionally carry the C7 "funnel-wide" chip.
// P8-4 F-3 (ADJ-P8-16, contract §6 M9): was "every slide of this funnel" —
// the product has no slides on any surface.
export function scopeHead(regionLabel: string, funnelWide: boolean): string {
  return `<div class="lg-scope-head">Editing: <strong>Funnel layout — ${escapeHtml(regionLabel)}</strong>${funnelWide ? '<span class="lg-scope-chip">funnel-wide</span>' : ""} · affects every section of this funnel</div>`;
}


// One editable list (footer links / trust logos / benefit items): the island
// fills rows from config and collects rows → whole-array replacement (the
// §13.2 arrays-replace-whole merge rule). DEV-60 (a): a field may be a
// "media" kind (hidden input + Choose… + thumb) or an "icon_select" kind
// (curated closed dropdown) instead of a bare text input.
export function renderFrameList(
  key: string,
  addLabel: string,
  fields: Array<{ field: string; label: string; placeholder?: string; kind?: "text" | "media" | "icon_select" }>,
): string {
  const inputs = fields
    .map((f) => {
      if (f.kind === "media") return mediaFieldMarkup("data-list-field", f.field, f.label);
      if (f.kind === "icon_select") return iconSelectMarkup(f.field, f.label);
      return `<input class="form-input" data-list-field="${escapeHtml(f.field)}" placeholder="${escapeHtml(f.placeholder ?? f.label)}" aria-label="${escapeHtml(f.label)}" />`;
    })
    .join("");
  return `<div data-frame-list="${escapeHtml(key)}"></div>
  <template data-frame-list-tpl="${escapeHtml(key)}"><div class="lg-list-row">${inputs}<button type="button" class="btn btn-sm btn-outline" data-remove-list-row aria-label="Remove">&#10005;</button></div></template>
  <button type="button" class="btn btn-sm btn-secondary" data-add-list-row="${escapeHtml(key)}">${escapeHtml(addLabel)}</button>`;
}


// --- canvas toolbar + canvas (§4.1 center) -----------------------------------

export function renderSiteSelect(id: string, sites: PreviewSiteOption[]): string {
  const options = [`<option value="">CMS fallback branding</option>`]
    .concat(
      sites.map(
        (s) =>
          `<option value="${escapeHtml(s.site_id)}" data-badge="${escapeHtml(s.badge)}">${escapeHtml(s.site_name)} — ${escapeHtml(s.badge)}</option>`,
      ),
    )
    .join("");
  return `<select id="${escapeHtml(id)}" class="form-select" data-site-select aria-label="Preview site">${options}</select>`;
}


// §10/S5.1: renderTemplatePicker (the OLD canvas-embedded 6-arrangement
// template picker — id="lg-template-picker"/"lg-template-confirm"/
// "lg-template-apply"/"lg-template-cancel", data-template-pick cards) was
// REMOVED — confirmed ZERO real callers anywhere in the admin/leadgen
// namespace (its own P5b "deliberate non-move" comment's premise, that moving
// it would break a live Playwright regression, could not be re-verified
// against a function nothing calls). The board's own §8.2 M5 per-funnel-
// column template picker (quotes-tabs/funnel.ts's `data-template-picker`
// pickchip + `applyTemplate`) is the current, live, unrelated mechanism.


// ---------------------------------------------------------------------------
// Rules panel (§15.5) — the raw conditions textarea is REPLACED on the normal
// surface by the B3 visual-builder mount (v2.4 06 §6.10); the legacy textarea
// survives BEHIND an Advanced disclosure per row (same [data-rule-conditions]
// carrier → the save path stays byte-compatible).
// ---------------------------------------------------------------------------

// B3 module (v2.4 06 §6.10 visual condition builder) — real implementation in
// ./ui-rules-builder (frozen interface). The local name aliases the module's
// param type so the two can never drift.
export type RulesBuilderData = Parameters<typeof renderRulesBuilderPanel>[0];


// The #lg-quote-data JSON state blob. `<`-escaped so a hostile author value can
// never break out of the <script type="application/json">. Carries the FULL
// studio boot state — the island fetches nothing on boot except previews.
// DEV-60 (a) — the shared in-page Media-library chooser. ONE dialog per page;
// the island points it at the [data-media-field] that opened it. List +
// upload both ride the EXISTING admin media endpoints (GET /api/admin/media,
// POST /api/admin/media/upload) — no new API surface.
// FIX 8c (§8.4): the SAME "Generate with AI" idiom the Section Studio picker
// ships — the EXISTING POST /api/admin/ai/image endpoint (R2 + media row);
// server-hidden when the route is unavailable (no key ⇒ 501).
export function renderMediaPickerModal(aiImageAvailable: boolean): string {
  return `<div class="lg-media-picker-overlay lg-hidden" id="lg-media-picker" role="dialog" aria-modal="true" aria-label="Choose from the Media library">
  <div class="lg-media-picker-panel">
    <div class="lg-editor-head">
      <h3>Media library</h3>
      <span class="lg-editor-spacer"></span>
      <button type="button" class="btn btn-sm btn-outline" id="lg-media-picker-close">Close</button>
    </div>
    <div class="toolbar">
      <input type="file" id="lg-media-upload-file" accept="image/*" aria-label="Upload a new image" />
      <button type="button" class="btn btn-sm btn-secondary" id="lg-media-upload-btn">Upload &amp; use</button>
      <span class="form-help" id="lg-media-picker-status" role="status"></span>
    </div>
    <div class="toolbar" data-media-ai-generate data-ai-image-available="${aiImageAvailable ? "true" : "false"}"${aiImageAvailable ? "" : " hidden"}>
      <input type="text" id="lg-media-ai-prompt" class="form-input" placeholder="Describe the image to generate&#8230;" aria-label="Describe the image to generate" />
      <button type="button" class="btn btn-sm btn-secondary" id="lg-media-ai-generate">Generate with AI</button>
    </div>
    <div class="lg-media-grid" id="lg-media-picker-grid"></div>
  </div>
</div>`;
}


export function quoteDataBlob(
  structure: StructureBody,
  selected: VariantNode,
  funnelPublicId: string,
  frame: FrameGetBody | null,
  theme: ThemeGetBody | null,
  templates: FrameTemplateItem[],
  sites: PreviewSiteOption[],
  activation: ActivationBody | null,
  siteTags = false,
): string {
  // Rework M1 replacement semantics — see primaryVariantOf's doc comment.
  // The JSON key name stays `selected_variant_is_control` (the client island
  // reads it verbatim) — only its source computation changes.
  const ownFunnel = structure.funnels.find((f) => f.funnel_id === selected.funnel_id) ?? null;
  const isControl = primaryVariantOf(ownFunnel?.variants ?? [selected])?.public_id === selected.public_id;
  const data = {
    quote_public_id: structure.quote.public_id,
    quote_id: structure.quote.quote_id,
    activity: structure.quote.activity,
    selected_variant: selected.public_id,
    selected_variant_is_control: isControl,
    funnel_public_id: funnelPublicId,
    sections: selected.sections.map((s) => ({ public_id: s.section_public_id, name: s.section_name })),
    frame,
    theme,
    // DEV-60 (d): the BASE design's role→value table (no theme applied) — the
    // island derives the §9.3 harmony steps from these, so a funnel-level
    // palette edit never shifts what "Base / Soft wash / Darker / Lighter"
    // mean (09 §9.3: harmonies derive from the base design).
    base_tokens: resolveTokens(getFunnelDesign(selected.funnel_design_id), null, null).roles,
    templates: templates.map((t) => ({ id: t.id, label: t.label, defaults: t.defaults })),
    sites,
    site_overrides: Object.fromEntries((activation?.sites ?? []).map(site => [site.site_id, site.settings_overrides_json ?? null])),
    // The newer editor saves a site only over the state this page shows.
    ...(siteTags ? { site_tags: Object.fromEntries((activation?.sites ?? []).map(site => [site.site_id, { etag: site.etag, stored: site.stored }])) } : {}),
    overrides: selected.frame_overrides_json,
    preflight: activation?.activation_preflight ?? null,
  };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

// T121 — the approved box with a menu. A native details with the menu over the page.
export const PICK_SCRIPT = `
(function () {
  var editor = document.getElementById('lg-quote-editor') || document.getElementById('site-settings');
  if (!editor || !editor.querySelectorAll || !document.addEventListener) return;
  var exact = document.getElementById('lg-theme-advanced');
  // Every strip of colours becomes the rows of one menu under one box. The buttons stay what is pressed and what is read.
  function rowOf(button, words) {
    var row = document.createElement('div'), name = document.createElement('span');
    row.className = 'lg-pick-row';
    name.textContent = words;
    name.setAttribute('aria-hidden', 'true');
    button.setAttribute('aria-label', words);
    button.parentNode.insertBefore(row, button);
    row.appendChild(button);
    row.appendChild(name);
    row.addEventListener('click', function (ev) {
      if (!button.contains(ev.target)) { ev.stopPropagation(); button.click(); }
    });
  }
  Array.prototype.forEach.call(editor.querySelectorAll('.lg-pick-menu :is([data-harmony-step],[data-role-reset])'), function (button) {
    var words = button.textContent;
    button.textContent = '';
    if (button.hasAttribute('data-harmony-step')) {
      var chip = document.createElement('span');
      chip.className = 'lg-harmony-chip';
      chip.setAttribute('data-harmony-chip', '');
      button.appendChild(chip);
    }
    rowOf(button, words);
  });
  var NAMES = ${JSON.stringify(COLOUR_NAMES)};
  // Nothing chosen: the design draws its own colour there.
  var DRAWN = { 'theme:button_defaults.background_role': 'button_primary_bg', 'theme:button_defaults.text_role': 'button_primary_text', 'theme:card_defaults.background_role': 'card_background', 'theme:card_defaults.border_role': 'border' };
  Array.prototype.forEach.call(editor.querySelectorAll('[data-role-strip],[data-pick-colour]'), function (strip) {
    Array.prototype.forEach.call(strip.querySelectorAll('[data-role-pick]'), function (button) {
      button.title = NAMES[button.getAttribute('data-role-pick')];
      rowOf(button, button.title);
    });
    if (strip.closest('.lg-pick')) return;
    var pick = document.createElement('details'), box = document.createElement('summary'), dot = document.createElement('span');
    var says = document.createElement('span'), menu = document.createElement('div'), label = strip.parentNode.querySelector('.form-label');
    label = label ? label.textContent : 'Colour';
    pick.className = 'lg-pick';
    box.className = 'lg-pick-box';
    box.setAttribute('aria-haspopup', 'dialog');
    dot.className = 'lg-pick-dot';
    says.className = 'lg-pick-says';
    menu.className = 'lg-pick-menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', label);
    box.appendChild(dot);
    box.appendChild(says);
    pick.appendChild(box);
    pick.appendChild(menu);
    strip.parentNode.insertBefore(pick, strip);
    menu.appendChild(strip);
    function show(words, colour) {
      dot.style.background = colour;
      if (says.textContent !== words) says.textContent = words;
      box.setAttribute('aria-label', label + ': ' + words);
    }
    // Site colours store a literal hex. Keep the original input as the only value.
    function paintHex() { show(strip.value, strip.value); }
    if (strip.hasAttribute('data-pick-colour')) {
      rowOf(strip, 'Choose colour');
      strip.addEventListener('input', paintHex);
      strip.addEventListener('change', paintHex);
      paintHex();
      return;
    }
    function paint() {
      var chosen = strip.querySelector('.lg-role-swatch.selected'), kept = strip.querySelector('[data-frame-kept]');
      var words = chosen ? 'follows ' + chosen.getAttribute('aria-label') : kept ? kept.textContent : 'Base design';
      var sample = chosen || strip.querySelector('[data-role-pick="' + DRAWN[strip.getAttribute('data-role-strip')] + '"]');
      dot.hidden = !sample;
      show(words, sample ? sample.style.background : '');
    }
    paint();
    if (typeof MutationObserver === 'function') new MutationObserver(paint).observe(strip, { attributes: true, childList: true, subtree: true, attributeFilter: ['class', 'style'] });
  });
  Array.prototype.forEach.call(editor.querySelectorAll('template'), function (template) {
    Array.prototype.forEach.call(template.content.querySelectorAll('[data-ft-typo-color] option'), function (option) {
      if (NAMES[option.value]) option.textContent = NAMES[option.value];
    });
  });
  // Keep the frame select as the source of the choices and of the saved value.
  // The same menu positioning and close handlers serve the rail and Redirect.
  function redirectMenu(select) {
    if (select.redirectMenu) return;
    var pick = document.createElement('details'), box = document.createElement('summary'), menu = document.createElement('div');
    var host = select.closest('.lg-el-colour');
    if (!host) return;
    pick.className = 'lg-pick';
    box.className = 'lg-pick-box';
    box.setAttribute('aria-haspopup', 'dialog');
    menu.className = 'lg-pick-menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', select.getAttribute('aria-label'));
    pick.appendChild(box);
    pick.appendChild(menu);
    pick.style.flex = '1';
    pick.style.minWidth = '0';
    select.hidden = true;
    select.redirectMenu = pick;
    host.insertBefore(pick, select);
    function show() {
      var option = select.options[select.selectedIndex];
      var words = option ? option.textContent : 'Theme';
      if (box.textContent !== words) box.textContent = words;
      box.setAttribute('aria-label', select.getAttribute('aria-label') + ': ' + words);
    }
    function choices() {
      menu.textContent = '';
      Array.prototype.forEach.call(select.options, function (option) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'lg-pick-row';
        button.textContent = option.textContent;
        button.disabled = option.disabled || select.disabled;
        button.setAttribute('role', 'menuitemradio');
        button.setAttribute('aria-checked', String(option.selected));
        button.onclick = function () {
          select.value = option.value;
          show();
          select.dispatchEvent(new Event('change', { bubbles: true }));
        };
        menu.appendChild(button);
      });
    }
    show();
    box.addEventListener('click', choices);
    select.addEventListener('change', show);
    new MutationObserver(show).observe(select, { childList: true, subtree: true, attributes: true });
    var spot = host.querySelector('[data-el-spot]');
    if (spot) new MutationObserver(show).observe(spot, { attributes: true });
  }
  function redirectMenus() {
    Array.prototype.forEach.call(editor.querySelectorAll('[data-insp-control^="tpl/redirect."] select[data-el-colour]'), redirectMenu);
  }
  redirectMenus();
  if (typeof MutationObserver === 'function') new MutationObserver(redirectMenus).observe(editor, { childList: true, subtree: true });
  function opened() { return editor.querySelector('.lg-pick[open]'); }
  function close(pick, back) { pick.open = false; if (back) pick.firstElementChild.focus({ preventScroll: true }); }
  // Only the wide Themes rail has room for a menu beside it.
  function own(pick) { return window.innerWidth < 900 || !pick.closest('.lg-theme-rail'); }
  function colourRow(pick) { return pick.closest('.lg-set,.form-group') || pick.parentNode; }
  function below() { return Math.max(8, editor.querySelector('.lg-qtabs').getBoundingClientRect().bottom + 4); }
  // Its whole height, read without touching the height it has: that would throw its own scrolling back.
  function whole(menu) { return menu.scrollHeight + menu.offsetHeight - menu.clientHeight; }
  // At opening only: the shortest way of column and page after which box and menu both stand whole in sight. None: nothing moves.
  function reach(pick) {
    var page = document.body, rail = pick.closest('.lg-theme-rail'), menu = pick.querySelector('.lg-pick-menu');
    var box = pick.firstElementChild.getBoundingClientRect(), frame = rail.getBoundingClientRect(), tabs = editor.querySelector('.lg-qtabs').getBoundingClientRect().bottom + 4;
    menu.style.width = Math.max(box.width, 230) + 'px';
    var room = window.innerHeight - 8, high = whole(menu) + 4, best = null;
    var up = -Math.floor(page.scrollTop), down = Math.floor(page.scrollHeight - page.clientHeight - page.scrollTop);
    function test(by, from, to) {
      var top = box.top - by, move = top < from ? Math.floor(top - from) : top > to ? Math.ceil(top - to) : 0;
      if (from > to || rail.scrollTop + move < 0 || rail.scrollTop + move > rail.scrollHeight - rail.clientHeight) return;
      var way = Math.abs(by) + Math.abs(move);
      if (!best || way < best.way) best = { way: way, page: by, rail: move };
    }
    for (var by = up; by <= down; by++) {
      var first = Math.max(8, tabs - by), from = Math.max(0, frame.top - by + 1), end = Math.min(window.innerHeight, frame.bottom - by);
      test(by, from, Math.min(room - high, end) - box.height);
      test(by, Math.max(first + high, from), end - box.height);
    }
    if (!best || !best.way) return;
    rail.scrollTop += best.rail;
    page.scrollTop += best.page;
  }
  function place() {
    var pick = opened(), menu = pick && pick.querySelector('.lg-pick-menu');
    if (!menu) return;
    var box = pick.firstElementChild.getBoundingClientRect(), width = Math.max(box.width, 230), room = window.innerHeight - 8;
    if (own(pick)) {
      menu.style.width = width + 'px';
      var label = colourRow(pick).querySelector('.form-label');
      var nameTop = label ? label.getBoundingClientRect().top : box.top;
      var start = pick.closest('.lg-themes') ? below() : 8, under = Math.max(start, box.bottom + 4), over = Math.min(room, box.top - 4, nameTop - 4), all = whole(menu);
      var down = under + all <= room || (over - all < start && room - under >= over - start);
      menu.style.maxHeight = Math.max(0, down ? room - under : over - start) + 'px';
      menu.style.left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8)) + 'px';
      menu.style.top = (down ? under : over - Math.min(all, over - start)) + 'px';
      return;
    }
    // Look, Themes: the menu stays below the two rows of tabs. In the side column a name stands above its box, so a menu
    // without room below stands beside the column.
    var themes = pick.closest('.lg-themes'), rail = window.innerWidth >= 900 && pick.closest('.lg-theme-rail');
    var first = themes ? below() : 8;
    menu.style.width = width + 'px';
    menu.style.maxHeight = room - first + 'px';
    var high = menu.offsetHeight, top = box.bottom + 4, left = Math.min(box.left, window.innerWidth - width - 8);
    if (rail && (top < first || top + high > room)) {
      left = rail.getBoundingClientRect().left - width - 4;
      top = Math.max(first, Math.min(box.top, room - high));
    } else if (top + high > room) top = box.top - high - 4 >= first ? box.top - high - 4 : Math.max(first, room - high);
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = top + 'px';
  }
  editor.addEventListener('toggle', function (ev) {
    var pick = ev.target;
    if (!pick.open || !pick.classList.contains('lg-pick')) return;
    Array.prototype.forEach.call(editor.querySelectorAll('.lg-pick[open]'), function (other) { if (other !== pick) close(other); });
    // The one box for an exact colour stands in the menu that is open.
    var row = pick.closest('[data-theme-role]');
    if (exact && row) {
      var says = row.querySelector('[data-role-source]').textContent, hint = document.getElementById('lg-theme-hex-hint');
      document.getElementById('lg-theme-hex-role').value = row.getAttribute('data-theme-role');
      document.getElementById('lg-theme-hex-value').value = says.charAt(0) === '#' ? says : '';
      hint.textContent = 'Check the contrast.';
      hint.removeAttribute('role');
      hint.removeAttribute('data-refused');
      pick.querySelector('.lg-pick-menu').insertBefore(exact, row.querySelector('[data-role-reset]').closest('.lg-pick-row'));
      exact.hidden = false;
    }
    // The name above the box comes into sight with it.
    if (own(pick) && row) reach(pick);
    else colourRow(pick).scrollIntoView({ block: 'nearest' });
    place();
  }, true);
  document.addEventListener('click', function (ev) {
    var more = ev.target.closest('[data-exact-colour]');
    if (more) {
      ev.preventDefault();
      more.closest('details').open = true;
      return;
    }
    var pick = opened();
    if (!pick) return;
    if (!pick.contains(ev.target)) close(pick);
    else if (ev.target.closest('.lg-pick-menu :is([role=menuitemradio],[data-role-pick],[data-harmony-step],[data-role-reset])')) close(pick, true);
    else if (ev.target.id === 'lg-theme-hex-apply' && !exact.querySelector('[data-refused=true]')) close(pick, true);
  });
  document.addEventListener('keydown', function (ev) {
    var pick = ev.key === 'Escape' && opened();
    if (pick) { ev.preventDefault(); close(pick, true); }
    if (ev.key === 'Enter' && ev.target.id === 'lg-theme-hex-value') { ev.preventDefault(); document.getElementById('lg-theme-hex-apply').click(); }
  });
  document.addEventListener('focusin', function (ev) {
    var pick = opened();
    if (pick && !pick.contains(ev.target)) close(pick);
  });
  document.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
}());
`;
