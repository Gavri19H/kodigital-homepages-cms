// LeadGen redesign-contract-v3.1 §10 — the Themes MANAGER page (Concern 2,
// Phase D). Standalone full page at GET /admin/leadgen/themes (golden
// golden-master-source.dc.html lines 627-721 render it as an in-studio
// overlay `<sc-if value="{{ viewThemes }}">`; this build renders the SAME
// chrome as a real page, matching the established Section-Studio precedent —
// ui-sections.ts's sectionEditorHtml wraps its content in leadgenPageShell
// (the normal admin shell chrome) rather than reproducing the golden's outer
// `position:fixed;width:1440px;height:944px` floating-card wrapper, which is
// the DC-mockup's own "simulated browser frame" convention, not a literal
// build instruction (confirmed: ui-section-studio.ts's SECTION_STUDIO_STYLES
// never uses position:fixed for its own layout either). Per-element inline
// style strings ARE copied verbatim from the golden where they are the
// asserted chrome (§13 Gate 1a); `style-hover` DC pseudo-attributes are
// translated into real CSS :hover classes (mirroring ui-section-studio.ts's
// own ".studio-back:hover{...}" translation of the same golden pattern).
//
// §0 fidelity-vs-function + §10.5 fixture-value rule: the golden's `pal()`
// lookup (hardcoded Navy/Bold Yellow/Minimal hex + "Assigned to Auto
// Insurance..." strings) is a DEMO STAND-IN. This build renders LIVE data:
// - LEFT list cards + badges (LIVE·<label> / A/B·<label> / DRAFT) and the
//   CENTER "themeUse" subtitle are computed by scanVariantThemeUsage() below,
//   which mirrors themes-handlers.ts's own findFunnelsReferencingTheme scan
//   (§10.5 "computed by scanning funnels/variants for the theme_id — no
//   back-reference stored") but is its own read-only query (this file's
//   slice does not modify themes-handlers.ts) additionally resolving EACH
//   active variant's WINNING theme_id via theme.ts's own winningThemeId
//   (variant frame_overrides_json.theme_id wins over the funnel's
//   theme_json.theme_id — §10.1), so a card's badge/use-line/right-panel
//   content is one single live computation, never a hardcode.
// - The RIGHT A/B panel is scoped to the CENTER-selected theme's PRIMARY
//   funnel (the first usage match, preferring a primary/"LIVE" match — §5-M1
//   replacement semantics, VariantThemeUsage.isControl below),
//   rendering THAT funnel's full active-variant set (§10.5 "Both variants
//   share the same questions — only the theme differs"), then any OTHER
//   funnels referencing the same theme_id below. This is an interpretation
//   of an under-specified corner of §10.5 (the golden's RIGHT panel carries
//   NO `{{ }}` bindings at all — it is 100% static demo markup) — see the
//   phase report for the reasoning trace.
//
// The colour pickers and Advanced hex rows edit the same stored roles.
// The ES5 island refreshes the selected theme's section preview after a save.
//
// §10.4 note: there is NO "Spacing" control (PROPOSED, storage key reserved
// only, §0/§10.4) — none is rendered here.

import type { Env } from "../../env";
import { escapeHtml } from "../templates/layout";
import { builderDevices, builderDeviceScript } from "./builder-design";
import { hostSave, renderScreenHost, savedThemeProviderScript, screenHostScript, THEME_SCREEN_ENTRIES } from "./inspector/screen-host";
import { themeScreenClientScript } from "./inspector/spec/screens-theme";
import { studioRecordsScript } from "./inspector/studio-records";
import { apiJson, leadgenPageShell, leadgenStandalonePageShell, branding, useInspectorV2, type UiContext } from "./ui";
import { parseJsonColumn } from "./offers-handlers";
import { getThemeRecord, validateThemeBody } from "./themes-handlers";
import { THEME_LIBRARY_ACTIONS } from "./quotes-tabs/themes";
import { colourBaseData, colourLinksHtml, colourModeHtml, COLOUR_TOOLS_SCRIPT, COLOUR_TOOLS_STYLE } from "./inspector/widgets/colour";
import {
  FONT_NOT_SERVED_NOTE, THEME_FONT_PREVIEW_CSS, THEME_HEADING_FONT_PICTURES, THEME_RECORD_FONT_LEGACY_NAMES,
} from "./inspector/widgets/font";
export { FONT_NOT_SERVED_NOTE, THEME_RECORD_FONT_LEGACY_NAMES };
import { getFunnelDesign } from "../../public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { dynThemeGroups } from "../../public/leadgen/dynamic/registry";
import { DYN_THEME_GROUP_KEYS } from "../../public/leadgen/dynamic/shared/theme-groups";
import { themeLinkColour } from "../../public/leadgen/dynamic/theme-page";
import {
  dynThemeShapesOptions, dynThemeTabs, dynThemeTabSections, type DynThemeTab,
  type DynThemeTabSection, type DynThemeShapesOption,
} from "./dynamic/slots";
// §8.4 live canvas: an in-process self-request to the SAME existing
// POST /sections/preview endpoint apiJson (above) already reaches for GET —
// leadgenApi.request(path, init, env) is the identical mechanism ui.ts's
// apiJson wraps, just with an explicit method/body for this POST. No new
// route, no new handler — sections-handlers.ts's previewSectionHandler is
// consumed exactly as authored (its existing `theme_id` preview-override
// body param, §10.6/§12, already resolves an ARBITRARY saved ThemeRecord
// independent of any funnel, which is exactly this page's "preview a
// preset that may not be assigned to any funnel yet" situation).
import leadgenApi from "./router";
import {
  THEME_BUTTON_LAYOUTS,
  THEME_BUTTON_SELECTED_STYLES,
  THEME_BUTTON_STYLES,
  FUNNEL_TOKEN_ROLES,
  THEME_DISPLAY_SIZE_SCALES,
  THEME_HEADLINE_PX_OPTIONS,
  THEME_HEADLINE_WEIGHT_LABELS,
  THEME_HEADLINE_WEIGHTS,
  THEME_RECORD_BUTTON_SIZES,
  THEME_RECORD_CORNERS,
  THEME_RECORD_EXTRA_ROLE_KEYS,
  THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE,
  THEME_RECORD_FIELD_HEIGHTS,
  THEME_RECORD_FONT_NAMES,
  THEME_RECORD_FONT_STACKS,
  THEME_RECORD_ROLE_KEYS,
  THEME_RECORD_ROLE_TO_TOKEN_ROLE,
  WCAG_AA_MIN_CONTRAST,
  compositeHexOver,
  contrastRatioAA,
  editorThemeJson,
  funnelTokenRoleLabel,
  isFunnelTokenRole,
  isThemeIdRef,
  parseHexColor,
  resolveTokens,
  themeFooterPalette,
  winningThemeId,
  type EffectiveTokens,
  type FunnelTokenRole,
  type ThemeButtonLayout,
  type ThemeButtonSelectedStyle,
  type ThemeButtonStyle,
  type ThemeDisplaySizeScale,
  type ThemeRecord,
  type ThemeRecordButtonSize,
  type ThemeRecordCorners,
  type ThemeRecordExtraRoleKey,
  type ThemeRecordFieldHeight,
  type ThemeRecordFontName,
  type ThemeRecordRoleKey,
} from "../../public/leadgen/designs/theme";
import { dynThemeCssVars, type ThemeRecordDyn } from "../../public/leadgen/designs/theme-dyn";
import { NEW_THEME_CONTROLS } from "../../public/leadgen/look/save";
import { LOOK_VERSION } from "./record-etag";

// ---------------------------------------------------------------------------
// Colour / geometry constants — literal hex copied from the golden (line
// refs inline), named per this codebase's STUDIO_COLOR-style convention
// (ui-section-studio.ts) so each value is written once.
// ---------------------------------------------------------------------------

const TM_COLOR = {
  topbarBg: "#fff",
  topbarBorder: "#E4E8EF", // golden :631
  back: "#41495B", // golden :632
  backIcon: "#5A6470",
  backHover: "#F5F7FA",
  backHoverBorder: "#CDD5E1",
  lineControl: "#E1E6EE", // golden :632
  divider: "#E4E8EF", // golden :633
  title: "#111726", // golden :634
  subtitle: "#8A93A3", // golden :634
  navy: "#1B3A5C", // golden :635
  navyHover: "#16324f", // golden :635 style-hover
  appBg: "#EDF0F4", // golden :638
  eyebrow: "#8A93A3", // golden :642
  cardActiveBorder: "#1B3A5C", // golden :770 themeCard(true)
  cardActiveBg: "#F7F9FC",
  cardBorder: "#E4E8EF", // golden :771 themeCard(false)
  cardName: "#1A1F36", // golden :645
  footerBorder: "#EEF1F6", // golden :657
  footerBg: "#F8FAFC",
  footerText: "#7C889A",
  footerStrong: "#41495B",
  liveBadgeText: "#0E7C3A", // golden :645
  liveBadgeBg: "#E4F2E9",
  abBadgeText: "#8a6d00", // golden :649
  abBadgeBg: "#FBF0CF",
  draftBadgeText: "#8A93A3", // golden :653
  draftBadgeBg: "#F1F3F7",
  swatchBorder: "#E1E6EE", // golden :948/:949
  themeTitle: "#111726", // golden :664
  themeUse: "#8A93A3", // golden :667
  sectionEyebrow: "#9BA3B1", // golden :669
  roleLabel: "#2A3346", // golden :671
  roleSub: "#98A1B0", // golden :671
  noteBg: "#F6F8FB", // golden :678
  noteText: "#7C889A",
  noteIcon: "#9AA3B2",
  fieldLabel: "#5A6470", // golden :682
  fontPreview: "#2A3346",
  chevron: "#8A93A3",
  segBg: "#EDF0F5", // golden :689
  segActiveText: "#1B3A5C",
  segInactiveText: "#6B7486",
  advBorder: "#E7EBF1", // golden :695
  advHoverBg: "#FBFCFD",
  advIcon: "#98A1B0",
  advChevron: "#B4BCC9",
  advTitle: "#41495B", // golden :697
  advSub: "#98A1B0",
  monoText: "#98A1B0", // golden :698
  monoBg: "#F3F5F8",
  monoTextStrong: "#41495B",
  rightBorder: "#E7EBF1", // golden :704
  rightEyebrow: "#8A93A3",
  rightFunnel: "#1A1F36", // golden :706
  abIcon: "#1B3A5C", // golden :708
  abHeading: "#41495B",
  variantLabel: "#2A3346", // golden :709
  variantSub: "#98A1B0",
  pct: "#1B3A5C",
  rightNote: "#7C889A", // golden :713
  rightNoteStrong: "#41495B",
  otherIcon: "#9AA3B2", // golden :715
  otherText: "#5A6470",
  otherEmpty: "#98A1B0",
  neutralGray: "#C7CFDB", // no-theme bar segment fallback
  errText: "#B23A2C",
} as const;

// Samples and both selects use the visitor renderer's exact fallback stacks.
const TM_FONT_PREVIEW_STACK = THEME_RECORD_FONT_STACKS;

// ---------------------------------------------------------------------------
// Defense in depth (mirrors theme-store.ts's isThemeRecordShape /
// theme.ts's safeThemeRecordFontStack doc comments): a role hex value is
// gated at write time (themes-handlers.ts validateThemeBody's HEX_RE) and
// again at KV-read time (theme-store.ts's isThemeRecordShape); this is a
// THIRD, harmless layer specific to this render path — never trust a string
// into a `background:` style attribute without re-checking the shape here.
// ---------------------------------------------------------------------------

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const SHORT_HEX = /^#(.)(.)(.)$/;
const EXPANDED_HEX = "#$1$1$2$2$3$3";

// X3 (ruling 3c): the theme screens' header, progress and page-frame rows belong to a funnel (catalogue 40-theme.js:
// "the strip at the top of every screen", "everything around the questions"). On the Themes page they edit the
// funnels that show the selected theme: the page's funnel first, a "Which funnel?" pick when several do
// (studio-records.ts resolveFunnel reads this list).
function themePageFunnelsScript(themeId: string, usage: VariantThemeUsage[], first: string | undefined): string {
  const ids = [...new Set(usageForTheme(usage, themeId).map(u => u.funnelPublicId))];
  const ordered = first && ids.includes(first) ? [first, ...ids.filter(id => id !== first)] : ids;
  // Fix round 2 (fix1d R-j): the selected theme's id, so the look panel starts on this page (its screen record has none).
  return `window.__LG_THEME_FUNNELS__ = ${JSON.stringify(ordered).replace(/</g, "\\u003c")};`
    + `window.__LG_THEME_ID__ = ${JSON.stringify(themeId).replace(/</g, "\\u003c")};`;
}

function safeHex(value: string | undefined | null): string {
  return typeof value === "string" && HEX_RE.test(value) ? value : TM_COLOR.neutralGray;
}

// ---------------------------------------------------------------------------
// §10.5 live usage scan — "computed by scanning funnels/variants for the
// theme_id — no back-reference stored." A SEPARATE, read-only query from
// themes-handlers.ts's own findFunnelsReferencingTheme (that file is outside
// this slice's ownership); this one returns EVERY active variant's resolved
// winning theme_id (or null), so per-theme classification is a pure in-memory
// filter over ONE query result rather than N per-theme scans.
// ---------------------------------------------------------------------------

// Rework M1 (§5-M1, §4.3-10): `is_control` no longer exists on
// leadgen_funnel_variants — "no control concept anywhere." Replacement
// semantics: with no running test a funnel has exactly one active variant
// (validation enforces this); the deterministic pick/tie-break order is
// variant_label ASC, id ASC (labels A/B/C). `isControl` below keeps its NAME
// (and every downstream badge/primary-usage consumer keeps working
// unchanged) but is now DERIVED — true for whichever variant sorts first,
// per funnel, under that order — rather than read off a DB column.
export interface VariantThemeUsage {
  funnelId: number;
  funnelPublicId: string;
  funnelName: string;
  variantLabel: string;
  isControl: boolean;
  trafficAllocationBp: number;
  themeId: string | null;
}

interface UsageScanRow {
  funnel_id: number;
  funnel_public_id: string;
  funnel_name: string;
  funnel_theme_json: string | null;
  variant_label: string;
  traffic_allocation_bp: number;
  frame_overrides_json: string | null;
}

export interface SavedFunnelTheme {
  funnelId: number;
  funnelPublicId: string;
  funnelName: string;
  quotePublicId: string;
  quoteName: string;
  themeId: string | null;
  hasInlineTheme: boolean;
}

// The preview picker is a funnel inventory. Usage badges separately count
// active variants referencing a particular saved theme.
export async function listSavedFunnels(db: D1Database): Promise<SavedFunnelTheme[]> {
  const { results } = await db.prepare(
    `SELECT f.id AS funnelId, f.public_id AS funnelPublicId, f.funnel_name AS funnelName,
            q.public_id AS quotePublicId, q.quote_name AS quoteName, f.theme_json AS themeJson
       FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id = f.quote_id
      ORDER BY q.quote_name COLLATE NOCASE, f.funnel_name COLLATE NOCASE, f.id`,
  ).all<Omit<SavedFunnelTheme, "themeId" | "hasInlineTheme"> & { themeJson: string | null }>();
  return results.map(({ themeJson, ...funnel }) => {
    const theme = editorThemeJson(parseJsonColumn(themeJson)); // S2-R7: looks-only is no inline theme
    const themeId = isThemeIdRef(theme) ? theme.theme_id : null;
    return { ...funnel, themeId, hasInlineTheme: theme !== null && themeId === null };
  });
}

export async function scanVariantThemeUsage(db: D1Database): Promise<VariantThemeUsage[]> {
  const result = await db
    .prepare(
      `SELECT f.id AS funnel_id, f.public_id AS funnel_public_id, f.funnel_name AS funnel_name,
              f.theme_json AS funnel_theme_json, v.variant_label AS variant_label,
              v.traffic_allocation_bp AS traffic_allocation_bp,
              v.frame_overrides_json AS frame_overrides_json
         FROM leadgen_funnel_variants v
         JOIN leadgen_funnels f ON f.id = v.funnel_id
        WHERE f.status = 'active' AND v.status = 'active'
        ORDER BY f.id ASC, v.variant_label ASC, v.id ASC`,
    )
    .all<UsageScanRow>();
  // Rows arrive pre-ordered (variant_label ASC, id ASC WITHIN each funnel) —
  // the first row seen for a given funnel_id is that funnel's primary/
  // "isControl" variant (§5-M1 replacement semantics); every later row for
  // the same funnel_id is a non-primary A/B arm.
  const seenFunnels = new Set<number>();
  return (result.results ?? []).map((row) => {
    const funnelTheme = parseJsonColumn(row.funnel_theme_json);
    const variantOverrides = parseJsonColumn(row.frame_overrides_json);
    const isPrimary = !seenFunnels.has(row.funnel_id);
    seenFunnels.add(row.funnel_id);
    return {
      funnelId: row.funnel_id,
      funnelPublicId: row.funnel_public_id,
      funnelName: row.funnel_name,
      variantLabel: row.variant_label,
      isControl: isPrimary,
      trafficAllocationBp: row.traffic_allocation_bp,
      themeId: winningThemeId(funnelTheme, variantOverrides),
    };
  });
}

// ---------------------------------------------------------------------------
// Pure classification helpers (unit-testable independent of D1/HTML).
// ---------------------------------------------------------------------------

export function usageForTheme(all: VariantThemeUsage[], themeId: string): VariantThemeUsage[] {
  return all.filter((e) => e.themeId === themeId);
}

// The "best" match for a badge/use-line: the primary ("isControl", §5-M1
// replacement semantics) match wins over any A/B match; ties break on scan
// order (funnel id asc, then primary-before-arm).
export function primaryUsage(matches: VariantThemeUsage[]): VariantThemeUsage | null {
  const live = matches.find((m) => m.isControl);
  return live ?? matches[0] ?? null;
}

export type UsageBadgeKind = "live" | "ab" | "draft";

export function usageBadgeKind(matches: VariantThemeUsage[]): UsageBadgeKind {
  if (matches.some((m) => m.isControl)) return "live";
  if (matches.length > 0) return "ab";
  return "draft";
}

// Appendix A: "LIVE · A", "A/B · B", "DRAFT".
export function usageBadgeText(matches: VariantThemeUsage[]): string {
  const kind = usageBadgeKind(matches);
  if (kind === "draft") return "DRAFT";
  const primary = primaryUsage(matches);
  const label = primary?.variantLabel ?? "";
  return kind === "live" ? `LIVE · ${label}` : `A/B · ${label}`;
}

// CENTER subtitle — Appendix A "remainder": "Assigned to Auto Insurance ·
// Variant A" / "Assigned to Auto Insurance · Variant B · A/B test" /
// "Not assigned to a funnel yet".
export function themeUseLine(matches: VariantThemeUsage[]): string {
  const primary = primaryUsage(matches);
  if (primary === null) return "Not assigned to a funnel yet";
  const base = `Assigned to ${primary.funnelName} · Variant ${primary.variantLabel}`;
  return primary.isControl ? base : `${base} · A/B test`;
}

// All active variants of one funnel (for the RIGHT panel's "A/B test ·
// Theme" box — the funnel's FULL variant set, each resolved to ITS OWN
// theme, not just the ones matching the selected theme; golden §10.5's
// "Both variants share the same questions — only the theme differs").
export function variantsForFunnel(all: VariantThemeUsage[], funnelId: number): VariantThemeUsage[] {
  return all.filter((e) => e.funnelId === funnelId);
}

// "Other funnels using this theme" — every OTHER funnel (excluding the
// primary's own funnel) referencing themeId, deduped to one row per funnel
// (preferring that funnel's own LIVE match, matching the badge priority).
export function otherFunnelsUsing(
  all: VariantThemeUsage[],
  themeId: string,
  excludeFunnelId: number | null,
): VariantThemeUsage[] {
  const matches = usageForTheme(all, themeId).filter((m) => m.funnelId !== excludeFunnelId);
  const byFunnel = new Map<number, VariantThemeUsage>();
  for (const m of matches) {
    const cur = byFunnel.get(m.funnelId);
    if (cur === undefined || (m.isControl && !cur.isControl)) byFunnel.set(m.funnelId, m);
  }
  return [...byFunnel.values()];
}

// ---------------------------------------------------------------------------
// §8.4 live canvas — replaces the swatch-only preview (ground truth #11E:
// "swatches are a labelled NON-INTERACTIVE preview", THIS file). A REAL
// section rendered through the REAL renderer (studio server-preview
// pattern), beside the editor, for the theme currently selected in CENTER.
// Section-picker default rule (§8.4, "same rule as Templates"): the owning
// quote's shared-page first section → else the theme's primary funnel's own
// first section → else the Appendix A-9 fixture. The first render and the
// island's refresh after a save use the same section, frame and theme ID.
// ---------------------------------------------------------------------------

// Appendix A-9 fallback fixture ("Sample section (add sections to preview
// your own).") — a REAL, minimal, already-proven component pair (mirrors the
// shipped test/fixtures/leadgen-rework/image2-two-questions.json shape: one
// answer-producing component + a ContinueButton) so the "through the REAL
// renderer" guardrail holds even with zero real sections reachable (a brand
// new/unassigned theme preset, or a funnel/quote with no sections yet).
const CANVAS_FIXTURE_LABEL = "Sample section (add sections to preview your own).";
const CANVAS_FIXTURE_CONTENT_JSON = JSON.stringify({
  components: [
    {
      type: "TwoButtonYesNo",
      question_id: "q_tm_canvas_sample",
      question_key: "tm_canvas_sample_q",
      internal_field: "tm_canvas_sample",
      answer_type: "boolean",
      props: { label: "Are you currently insured?", yesLabel: "Yes", noLabel: "No" },
    },
    { type: "ContinueButton", question_id: "q_tm_canvas_continue", props: { label: "Continue" } },
  ],
});

// The section-picker's resolved seed: which content to render, and the
// frame_context to compose it inside. sections-handlers.ts's own doc comment
// (previewSectionHandler, §10.6/§12) is explicit: the theme_id preview
// override "applies ONLY inside the composed frame_context branch... it just
// has no visual effect" without one — so a REAL funnel/variant frame_context
// is used when reachable, and the EXISTING §5.3 mode-5 empty-state
// `{default:true}` frame_context (no funnel needed at all) otherwise, NEVER
// the unit-only (no frame_context) path, or the selected theme's button
// style/roles would silently fail to apply — an inert, fake-looking canvas.
interface CanvasSeed {
  section: {
    content_json: string;
    section_public_id?: string;
    headline_text?: string;
    subheadline_text?: string | null;
    continue_mode?: string;
    design_overrides_json?: string | null;
  };
  frameContext: { default: true } | { funnel_public_id: string; variant_public_id?: string; site_id?: string };
  isFixture: boolean;
}

interface CanvasPrimaryVariantRow {
  variant_id: number | null;
  variant_public_id: string | null;
  funnel_public_id: string;
  quote_id: number;
}

// Rework §8.8 (follow-up round, conductor-granted): "Open Site settings"
// needs an unambiguous site to link to. A quote MAY be activated on several
// sites (leadgen_site_quotes) — there is no single canonical "the" site in
// general, so this picks the first ENABLED activation (deterministic
// site_id ASC order) ONLY as a best-effort preview convenience; it never
// invents one when the quote has zero activations (siteId stays undefined,
// frame_context carries no site_id, the chip still always renders — only
// the OPTIONAL link is absent).
async function firstActivatedSiteId(db: D1Database, quoteId: number): Promise<string | undefined> {
  const row = await db
    .prepare(
      `SELECT site_id AS site_id FROM leadgen_site_quotes
        WHERE quote_id = ? AND enabled = 1
        ORDER BY site_id ASC LIMIT 1`,
    )
    .bind(quoteId)
    .first<{ site_id: string }>();
  return row?.site_id;
}

// One row's `content_json` at the lowest `position` for either owner axis
// (§5-M2: quote-owned = the shared page, variant-owned = a funnel's own
// plan) — both tables carry the SAME shape post-M2 (0047 migration).
async function firstSectionContentByOwner(
  db: D1Database,
  ownerColumn: "quote_id" | "variant_id",
  ownerId: number,
): Promise<CanvasSeed["section"] | null> {
  return db
    .prepare(
      `SELECT s.content_json, s.public_id AS section_public_id, s.headline_text,
              s.subheadline_text, s.continue_mode, s.design_overrides_json
         FROM leadgen_funnel_variant_sections vs
         JOIN leadgen_sections s ON s.id = vs.section_id
        WHERE vs.${ownerColumn} = ?
        ORDER BY vs.position ASC
        LIMIT 1`,
    )
    .bind(ownerId)
    .first<CanvasSeed["section"]>();
}

const CANVAS_FIXTURE_FRAME_CONTEXT = { default: true } as const;

// The library canvas uses the theme's primary funnel. The Preview tab uses
// the operator's selected funnel and displays an empty state for a fixture.
async function pickCanvasSeed(db: D1Database, primaryFunnelId: number | null): Promise<CanvasSeed> {
  if (primaryFunnelId !== null) {
    const variant = await db
      .prepare(
        `SELECT v.id AS variant_id, v.public_id AS variant_public_id, f.public_id AS funnel_public_id, f.quote_id AS quote_id
           FROM leadgen_funnels f
           LEFT JOIN leadgen_funnel_variants v ON f.id = v.funnel_id
          WHERE f.id = ?
          ORDER BY (v.status = 'active') DESC, v.variant_label ASC, v.id ASC
          LIMIT 1`,
      )
      .bind(primaryFunnelId)
      .first<CanvasPrimaryVariantRow>();
    if (variant !== null) {
      const siteId = await firstActivatedSiteId(db, variant.quote_id);
      const frameContext: CanvasSeed["frameContext"] = {
        funnel_public_id: variant.funnel_public_id,
        ...(variant.variant_public_id && { variant_public_id: variant.variant_public_id }),
        ...(siteId !== undefined ? { site_id: siteId } : {}),
      };
      const section = await firstSectionContentByOwner(db, "quote_id", variant.quote_id)
        ?? (variant.variant_id === null ? null : await firstSectionContentByOwner(db, "variant_id", variant.variant_id));
      if (section) return { section, frameContext, isFixture: false };
      return { section: { content_json: CANVAS_FIXTURE_CONTENT_JSON }, frameContext, isFixture: true };
    }
  }
  return { section: { content_json: CANVAS_FIXTURE_CONTENT_JSON }, frameContext: CANVAS_FIXTURE_FRAME_CONTEXT, isFixture: true };
}

interface CanvasPreviewBody {
  preview?: { html?: unknown; css?: unknown };
}

const CANVAS_PREVIEW_PATH = "/api/admin/leadgen/sections/preview";
const CANVAS_DOC_HEAD = '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}';
const CANVAS_DOC_BODY = "</style></head><body>";
const CANVAS_DOC_END = "</body></html>";

function canvasRequestBody(seed: CanvasSeed, themeId: string, viewport?: "mobile" | "desktop"): string {
  // The explicit funnel picker can reach a frameless, unthemed funnel.
  // Its preview-only draft opts into the normal themed frame composition.
  const frame = viewport && "funnel_public_id" in seed.frameContext
    ? { ...seed.frameContext, draft_theme: { theme_id: themeId } } : seed.frameContext;
  return JSON.stringify({
    ...seed.section,
    theme_id: themeId,
    frame_context: frame,
    viewport: viewport ?? "desktop",
  });
}

// One in-process POST to the EXISTING, unmodified previewSectionHandler
// (sections-handlers.ts) — the SAME self-request mechanism apiJson (./ui)
// already uses for GET. `theme_id` is the §10.6/§12 preview override: it
// resolves and applies the NAMED ThemeRecord's tokens regardless of whether
// any funnel's OWN theme_json/frame_overrides_json currently references it —
// exactly this page's situation (the CENTER-selected theme may be unassigned,
// or a DIFFERENT theme than the picked section's owning funnel/variant
// naturally resolves to; the explicit override always wins either way) —
// PROVIDED a frame_context rides along (see CanvasSeed's doc comment).
async function fetchCanvasPreview(env: Env, body: string): Promise<{ html: string; css: string } | null> {
  let res: Response;
  try {
    res = await leadgenApi.request(
      CANVAS_PREVIEW_PATH,
      { method: "POST", headers: { "content-type": "application/json", ...LOOK_VERSION }, body },
      env,
    );
  } catch {
    return null;
  }
  if (res.status !== 200) return null;
  let parsed: CanvasPreviewBody;
  try {
    parsed = (await res.json()) as CanvasPreviewBody;
  } catch {
    return null;
  }
  const preview = parsed?.preview;
  if (!preview || typeof preview.html !== "string" || typeof preview.css !== "string") return null;
  return { html: preview.html, css: preview.css };
}

// The canvas mount: a real, isolated iframe rendering the REAL renderer's
// output for the current theme (mirrors themes.ts/funnel.ts's OWN mini-
// preview `srcdoc` technique — the established pattern for a live admin
// preview surface in this codebase). `escapeHtml` safely embeds the nested
// document as the outer attribute value (it escapes both quote characters).
function renderCanvasFrame(preview: { html: string; css: string } | null, isFixture: boolean, requestBody: string, builder = false): string {
  const srcdoc = preview && (CANVAS_DOC_HEAD + preview.css + CANVAS_DOC_BODY + preview.html + CANVAS_DOC_END);
  const fixtureLabel = isFixture
    ? `<div style="font-size:10.5px;color:${TM_COLOR.subtitle};margin-top:6px;text-align:center">${escapeHtml(builder ? "Sample section" : CANVAS_FIXTURE_LABEL)}</div>`
    : "";
  return (
    `<div class="lg-theme-canvas-error" role="status"${preview ? " hidden" : ""} style="padding:16px;font-size:12px;color:${TM_COLOR.footerText};` +
    `background:${TM_COLOR.footerBg};border-radius:10px;text-align:center">Preview unavailable.</div>` +
    `<div${preview ? "" : " hidden"}><iframe class="tm-canvas-frame" title="Live theme preview" sandbox="allow-same-origin"` +
    ` data-tm-preview-body="${escapeHtml(requestBody)}"` +
    ` style="width:100%;min-height:360px;border:0;background:${TM_COLOR.appBg};border-radius:12px"` +
    `${srcdoc ? ` srcdoc="${escapeHtml(srcdoc)}"` : ""}></iframe>` +
    fixtureLabel + "</div>"
  );
}

// ---------------------------------------------------------------------------
// Small render helpers
// ---------------------------------------------------------------------------

function swatchBinding(themeId: string | null, role: ThemeRecordRoleKey = "brand_primary"): string {
  return themeId === null ? "" : ` data-tm-swatch="${role}" data-theme-id="${escapeHtml(themeId)}"`;
}

function swatch(theme: ThemeRecord, role: ThemeRecordRoleKey, withBorder: boolean): string {
  const border = withBorder ? `border:1px solid ${TM_COLOR.swatchBorder};` : "";
  return `<span${swatchBinding(theme.id, role)} style="width:22px;height:22px;border-radius:6px;${border}background:${safeHex(theme.roles[role])}"></span>`;
}

function badgeHtml(matches: VariantThemeUsage[]): string {
  const kind = usageBadgeKind(matches);
  const text = usageBadgeText(matches);
  const bg = kind === "live" ? TM_COLOR.liveBadgeBg : kind === "ab" ? TM_COLOR.abBadgeBg : TM_COLOR.draftBadgeBg;
  const color = kind === "live" ? TM_COLOR.liveBadgeText : kind === "ab" ? TM_COLOR.abBadgeText : TM_COLOR.draftBadgeText;
  return `<span style="font-size:9.5px;font-weight:800;letter-spacing:.4px;color:${color};background:${bg};padding:2px 7px;border-radius:10px">${escapeHtml(text)}</span>`;
}

function buildThemesHref(themeId: string, from: string, context?: URLSearchParams): string {
  const params = new URLSearchParams(context);
  if (themeId) params.set("theme", themeId);
  if (from !== "") params.set("from", from);
  return `/admin/leadgen/themes?${params.toString()}`;
}

type LibraryTab = "this-funnel" | "library" | "preview";

function libraryHref(context: URLSearchParams, tab: LibraryTab, funnel?: string, device?: string): string {
  const params = new URLSearchParams(context);
  params.set("tab", tab);
  if (funnel !== undefined) params.set("funnel", funnel);
  if (device) params.set("device", device);
  return "/admin/leadgen/themes?" + params.toString();
}

function renderLibraryNav(context: URLSearchParams, tab: LibraryTab): string {
  const labels = { "this-funnel": "This funnel", library: "Library", preview: "Preview" } as const;
  return `<nav class="tm-library-nav" aria-label="Saved themes">${(Object.keys(labels) as LibraryTab[]).map(key =>
    `<a href="${escapeHtml(libraryHref(context, key))}"${key === tab ? ' aria-current="page"' : ""}>${labels[key]}</a>`,
  ).join("")}</nav>`;
}

function funnelThemeName(funnel: SavedFunnelTheme, themes: Map<string, ThemeRecord>): string {
  if (funnel.themeId) return themes.get(funnel.themeId)?.name ?? `Custom (kept) · ${funnel.themeId}`;
  return funnel.hasInlineTheme ? "Own theme" : "Base design";
}

function renderLibraryFunnelTab(
  tab: "this-funnel" | "preview", context: URLSearchParams, funnels: SavedFunnelTheme[],
  target: SavedFunnelTheme | undefined, themes: Map<string, ThemeRecord>, canvasHtml: string,
): string {
  const preview = tab === "preview";
  const device = context.get("device") === "desktop" ? "desktop" : "phone";
  const label = (f: SavedFunnelTheme) => escapeHtml(f.quoteName + " · " + f.funnelName);
  const options = funnels.map(f =>
    `<option value="${escapeHtml(f.funnelPublicId)}" data-href="${escapeHtml(libraryHref(context, tab, f.funnelPublicId))}"${target === f ? " selected" : ""}>${label(f)}</option>`,
  ).join("");
  const picker = `<label>${preview ? "Preview this funnel in" : "Funnel"}
    <select class="form-select" data-tm-funnel-picker${funnels.length ? "" : " disabled"}>
      <option value="" disabled${target ? "" : " selected"}>${funnels.length ? "Choose a saved funnel…" : "No saved funnels"}</option>${options}
    </select></label>`;
  if (!preview) {
    return `<section class="tm-library-page">${picker}${target ? `
      <p>Theme · ${escapeHtml(funnelThemeName(target, themes))}</p>
      <button type="button" class="btn btn-secondary" data-tm-save-funnel="${escapeHtml(target.funnelPublicId)}" data-funnel-name="${escapeHtml(target.funnelName)}">Save as a new theme</button>` : ""}</section>`;
  }
  const rows = funnels.map(f =>
    `<li><a href="${escapeHtml(libraryHref(context, tab, f.funnelPublicId))}"${target === f ? ' aria-current="true"' : ""}>${label(f)}</a><span>${escapeHtml(funnelThemeName(f, themes))}</span></li>`,
  ).join("");
  const devices = (["phone", "desktop"] as const).map(d =>
    `<a href="${escapeHtml(libraryHref(context, tab, target?.funnelPublicId, d))}"${device === d ? ' aria-current="true"' : ""}>${d === "phone" ? "Phone" : "Desktop"}</a>`,
  ).join("");
  const previewTheme = themes.get(context.get("theme") ?? "");
  return `<section class="tm-library-page">${previewTheme ? `<h2>Preview with ${escapeHtml(previewTheme.name)}</h2>` : ""}
    <div class="tm-library-funnels">${picker}
    <h3>Saved funnels</h3><ul>${rows}</ul></div>
    <div class="tm-device" role="group" aria-label="Show on"><strong>Show on</strong>${devices}</div>
    <div class="tm-library-scroll"><div data-tm-device="${device}" style="width:${device === "phone" ? 390 : 1280}px">${canvasHtml}</div></div></section>`;
}

function nearestReadableColour(foreground: string, background: string): { hex: string; ratio: number } | null {
  const rgb = parseHexColor(foreground);
  if (!rgb) return null;
  const minimum = Math.min(...rgb);
  const originalChroma = Math.max(...rgb) - minimum;
  const chromas = new Set([originalChroma]);
  if (originalChroma > 0) {
    for (let chroma = 0; chroma <= 255; chroma++) chromas.add(chroma);
  }
  let bestDistance = Infinity;
  let best: { hex: string; ratio: number } | null = null;
  for (const chroma of chromas) {
    // Chroma is the distance between the smallest and largest channel.
    // Scale the channel offsets together to keep the hue, rounding to bytes.
    const offsets = rgb.map(channel => originalChroma ? Math.round((channel - minimum) * chroma / originalChroma) : 0);
    const maxLevel = 255 - chroma;
    const shifts = rgb.map((channel, i) => channel - offsets[i]!);
    const distanceAt = (level: number) => shifts.reduce((sum, shift) => sum + (level - shift) ** 2, 0);
    // The common channel offset nearest the original RGB is their mean.
    const closest = Math.max(0, Math.min(maxLevel, Math.round((shifts[0]! + shifts[1]! + shifts[2]!) / 3)));
    if (distanceAt(closest) >= bestDistance) continue;

    const consider = (level: number): boolean => {
      const hex = "#" + offsets.map(channel => (channel + level).toString(16).padStart(2, "0")).join("");
      const measured = contrastRatioAA(hex, background);
      if (!measured?.passes) return false;
      const distance = distanceAt(level);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { hex, ratio: measured.ratio };
      }
      return true;
    };
    if (consider(closest)) continue;
    // On either side of a failing shade the first passing level is closest.
    // Each channel increases with level, so the publish verdict has at most
    // one such boundary on each side.
    for (const end of [0, maxLevel]) {
      if (end === closest || !consider(end)) continue;
      let failing = closest, passing = end;
      while (Math.abs(passing - failing) > 1) {
        const middle = Math.floor((passing + failing) / 2);
        if (consider(middle)) passing = middle;
        else failing = middle;
      }
    }
  }
  return best;
}

function renderReadability(theme: ThemeRecord, funnelId: string | undefined, { roles, design }: EffectiveTokens): string {
  const backgrounds = {
    ...roles, reassurance_badge: design.reassuranceBadge.background, tooltip: design.color.primaryDark,
    range_label: design.rangeQuestion.filledTrackColor, button_hover: design.primaryButton.hoverBackground,
    header: design.header.backgroundColor,
  };
  type Background = keyof typeof backgrounds;
  const pairs: Array<[FunnelTokenRole, Background]> = [
    // The two publish pairs, plus the page, card, link, field and category
    // colours. A control's optional role is resolved just as it is in preview.
    ["text_primary", "page_background"], ["text_primary", "card_background"],
    ["text_muted", "page_background"], ["text_muted", "card_background"],
    ["button_primary_text", "button_primary_bg"], ["brand_primary", "page_background"],
    ["button_primary_text", "button_hover"], ["accent", "header"],
    ["error", "card_background"], ["error", "page_background"],
    ["accent", "page_background"], ["accent", "card_background"],
    // Range steppers, hovered answer cards and top-bar disclosures
    // (default-funnel/styles.ts). A solid highlight uses primary text on brand.
    ["brand_primary", "card_background"], ["brand_primary", "button_secondary_bg"],
    ["text_primary", "button_secondary_bg"], ["text_muted", "button_secondary_bg"],
    ["text_primary", "brand_primary"], ["text_primary", "surface_wash"], ["text_muted", "surface_wash"],
    // The percent label crosses the progress fill and its unfilled track
    // (styles.ts:4156–4166). Numbered active steps use the same ink on brand.
    ["card_background", "brand_primary"], ["card_background", "border"],
    ["card_background", "tooltip"], ["card_background", "range_label"],
    ["success", "reassurance_badge"],
  ];
  // The footer may choose a different readable ink or surface for this
  // theme. Reuse its actual selections and list each role pair only once.
  function addPair(foreground: FunnelTokenRole, background: FunnelTokenRole) {
    if (foreground !== background && !pairs.some(([fg, bg]) => fg === foreground && bg === background)) {
      pairs.push([foreground, background]);
    }
  }
  const footer = themeFooterPalette(roles);
  addPair(footer.text, footer.background);
  addPair(footer.link, footer.background);

  // Checkout can substitute a readable ink when the operator's chosen pair
  // fails. Show the authored colours before that fallback and offer a fix.
  const checkout = dynThemeCssVars(theme);
  const checkoutColour = (field: string) => FUNNEL_TOKEN_ROLES.find(role =>
    checkout[`--lg-dyn-checkout-${field}`] === `var(--lg-dyn-role-${role})`);
  const badge = checkoutColour("badge"), crossed = checkoutColour("crossed-colour");
  if (badge && crossed) {
    const surfaces: FunnelTokenRole[] = ["card_background"];
    if (checkout["--lg-dyn-checkout-selected"] === "filled") surfaces.push("button_secondary_bg");
    for (const surface of surfaces) {
      addPair("success", surface);
      if (checkout["--lg-dyn-checkout-crossed"] === "strike_colour") addPair(crossed, surface);
    }
    addPair("button_primary_text", badge);
    addPair("button_primary_text", "accent");
  }
  const labels = {
    page_background: "Page", card_background: "Cards", reassurance_badge: "Reassurance badge",
    tooltip: "Tooltip", range_label: "Range label", button_hover: "Button on hover", header: "Header",
  };
  function label(role: Background): string {
    return Object.hasOwn(labels, role) ? labels[role as keyof typeof labels] : funnelTokenRoleLabel(role);
  }
  const linksAvailable = dynThemeGroups().some(group => group.key === "links");
  const storedLink = linksAvailable ? theme.dyn?.links?.colour : undefined;
  const linkRole = isFunnelTokenRole(storedLink) ? storedLink : undefined;
  const linkHex = linkRole ? undefined : themeLinkColour(storedLink);
  const linkTarget = linkHex ? "links" : linkRole ?? "brand_primary";
  const linkColour = linkHex ? compositeHexOver(linkHex, roles.page_background) ?? linkHex : roles[linkRole ?? "brand_primary"];
  const suggestions = new Map<string, ReturnType<typeof nearestReadableColour>>();
  const rows = pairs.map(([fg, bg]) => {
    const isLink = fg === "brand_primary" && bg === "page_background";
    const target = isLink ? linkTarget : fg;
    const colour = isLink ? linkColour : roles[fg], surface = backgrounds[bg];
    const verdict = contrastRatioAA(colour, surface);
    const combination = colour + "/" + surface;
    if (verdict && !verdict.passes && !suggestions.has(combination)) {
      suggestions.set(combination, nearestReadableColour(colour, surface));
    }
    const suggestion = suggestions.get(combination);
    const id = `${fg}-${bg}`;
    const colourLabel = target === "links" ? "Link text" : label(target);
    let ink = colourLabel;
    if (fg === "card_background") ink = bg === "tooltip" || bg === "range_label" ? "Label text (Cards)" : "Progress numbers (Cards)";
    if (isLink && target !== "links") ink = `${target === "brand_primary" ? "Brand" : colourLabel} (as link text)`;
    const ratio = verdict ? `${verdict.ratio} : 1` : "Unavailable";
    const result = verdict ? (verdict.passes ? "Readable" : "Hard to read") : "Cannot measure";
    return `<tr data-tm-read-pair="${id}" data-tm-fg="${target}" data-tm-bg="${bg}" data-fg-colour="${escapeHtml(colour)}" data-bg-colour="${escapeHtml(surface)}" data-ratio="${verdict?.ratio ?? ""}" tabindex="-1">
      <td>${ink}</td><td>${label(bg)}</td><td>${ratio}</td><td data-tm-read-result>${result}</td></tr>
      ${suggestion ? `<tr data-tm-suggestion-for="${id}"><td colspan="4">Suggested ${colourLabel} colour <strong>${suggestion.hex}</strong> (${suggestion.ratio} : 1).
        <div><button type="button" data-tm-use-colour="${suggestion.hex}" data-role="${target}">Use it</button>
        ${isLink && linksAvailable ? `<button type="button" data-tm-use-colour="${suggestion.hex}" data-role="links">Use it for links only</button>` : ""}
        <button type="button" data-tm-ignore-pair="${id}">Ignore for this funnel</button></div></td></tr>` : ""}`;
  }).join("");
  return `<section id="tm-readability" role="region" aria-labelledby="tm-colours-readable-tab" data-theme-id="${escapeHtml(theme.id)}" data-scope="${escapeHtml(funnelId ?? theme.id)}" data-href="${escapeHtml(buildThemesHref(theme.id, ""))}&amp;inspector=1" hidden>
    <label>Text size for estimate <select id="tm-read-size" class="form-select">
      <option value="normal">Normal (4.5 : 1)</option><option value="large">Large (3 : 1)</option>
    </select></label>
    <div id="tm-read-results"><table><caption>Readability check (every text on its background)</caption>
      <thead><tr><th scope="col">Text</th><th scope="col">On</th><th scope="col">Ratio</th><th scope="col">Result</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <label><input type="checkbox" id="tm-warn-readability" checked> Warn me while I pick a colour (same check as the publish check)</label>
    <p>The publish check always uses a ${WCAG_AA_MIN_CONTRAST} : 1 minimum.</p>
    <p id="tm-read-error" role="alert" hidden>The readability check could not be refreshed. <button type="button" id="tm-read-retry">Try again</button></p>
  </section>`;
}

// ---------------------------------------------------------------------------
// TOP BAR (golden :631-636)
// ---------------------------------------------------------------------------

// R5 D6 (register S4-A11): `embed` marks the "← Back to section" link with
// data-tm-embed-close so the ES5 embed-only script (below, gated the same
// way) can intercept the click and postMessage the STUDIO PARENT to close
// the overlay instead of navigating the iframe itself. The href stays a
// real, working fallback (direct-link / no-JS / opened standalone).
//
// P6b: gated additionally on `from !== ""` — the close-intercept only makes
// sense when there IS a specific "from" surface to signal closing back to
// (Section Studio's own usage always pairs embed=1 with a from=<sectionId>).
// ui-quotes.ts's NEW Themes-tab embed (deliverable 3) passes embed=1 with NO
// `from` (there is no "close the overlay" concept in a persistent tab) — for
// that shape the link stays a PLAIN, working navigation instead of an inert
// preventDefault-then-nothing dead click. Zero change to the existing
// Section Studio path (from is never empty there).
// FULL-V2: the new editor's Themes page keeps "New theme" inside the bar on a phone: the bar wraps
// and, below 640px, the title takes its own row under Back and New theme. The classic page keeps its bytes.
const TM_TOPBAR_V2_STYLE = `<style>.tm-topbar-v2{flex-wrap:wrap;row-gap:8px}`
  + `@media (max-width:640px){.tm-topbar-v2 .tm-topbar-title{order:3;flex:1 1 100%;flex-wrap:wrap;row-gap:2px;min-width:0}`
  + `.tm-topbar-v2 .tm-topbar-divider{display:none}}</style>`;
function renderTopBar(from: string, embed: boolean, v2 = false, theme?: ThemeRecord | null): string {
  const backHref = from !== "" ? `/admin/leadgen/sections/${encodeURIComponent(from)}/edit` : "/admin/leadgen/sections";
  const backAttr = embed && from !== "" ? " data-tm-embed-close" : "";
  if (v2) {
    const back = `<a href="${escapeHtml(backHref)}" class="tm-back builder-crumb"${backAttr}>‹ ${from ? "Section" : "Sections"}</a>`;
    const create = `<button type="button" id="tm-new-theme" class="btn${theme ? "" : " btn-primary"} tm-new-theme" data-from="${escapeHtml(from)}">+ New theme</button>`;
    const context = theme ? `<details class="builder-menu builder-context">
      <summary title="Theme actions"><span data-tm-name-label="${escapeHtml(theme.id)}">${escapeHtml(theme.name)}</span> ⋯</summary>
      <div class="builder-pop">${back}${create}</div>
    </details>` : back;
    return `<div class="builder-head tm-topbar-v2">
      <span class="builder-title">Themes</span>${context}<span class="builder-spacer"></span>${theme ? builderDevices("mobile") + hostSave() : create}
    </div><div id="tm-error" class="alert alert-error" role="alert" hidden></div>`;
  }
  return `${v2 ? TM_TOPBAR_V2_STYLE : ""}<div${v2 ? ' class="tm-topbar-v2"' : ""} style="flex:0 0 auto;${v2 ? "min-height:56px;box-sizing:border-box" : "height:56px"};display:flex;align-items:center;gap:14px;padding:${v2 ? "8px" : "0"} 18px;background:${TM_COLOR.topbarBg};border-bottom:1px solid ${TM_COLOR.topbarBorder}">
  <a href="${escapeHtml(backHref)}" class="tm-back"${backAttr} style="display:flex;align-items:center;gap:7px;padding:7px 12px 7px 9px;border:1px solid ${TM_COLOR.lineControl};border-radius:8px;cursor:pointer;color:${TM_COLOR.back};font-weight:600;font-size:13px;text-decoration:none"><svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M14 6l-6 6 6 6" stroke="${TM_COLOR.backIcon}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>Back to section</a>
  <div${v2 ? ' class="tm-topbar-divider"' : ""} style="width:1px;height:24px;background:${TM_COLOR.divider}"></div>
  <div${v2 ? ' class="tm-topbar-title"' : ""} style="display:flex;align-items:baseline;gap:9px"><span style="font-size:17px;font-weight:800;color:${TM_COLOR.title}">Themes</span><span style="font-size:12.5px;color:${TM_COLOR.subtitle}">one look &amp; feel per funnel · A/B-testable in a quote</span></div>
  <button type="button" id="tm-new-theme" class="tm-new-theme" data-from="${escapeHtml(from)}" style="margin-left:auto;display:inline-flex;align-items:center;gap:7px;padding:9px 15px;background:${TM_COLOR.navy};color:#fff;font-weight:700;font-size:13px;border-radius:8px;cursor:pointer;box-shadow:0 1px 2px rgba(27,58,92,.28);border:0"><svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="#fff" stroke-width="2.3" stroke-linecap="round"/></svg>New theme</button>
</div>
<div id="tm-error" role="alert" style="display:none;padding:8px 18px;background:#FBEEEC;color:${TM_COLOR.errText};font-size:12.5px" hidden></div>`;
}

// R5 D6: strict-ES5 embed-only script — posts a close request to the parent
// window (the Section Studio) instead of letting the "Back to section" link
// navigate the IFRAME itself. Scoped to same-origin only (this route is
// same-origin admin-only; no cross-origin embed is ever legitimate).
const TM_EMBED_SCRIPT = `
(function () {
  var backEl = document.querySelector('[data-tm-embed-close]');
  if (backEl) {
    backEl.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ source: 'lg-themes-embed', action: 'close' }, window.location.origin);
      }
    });
  }
}());
`;

// ---------------------------------------------------------------------------
// LEFT — theme list (golden :641-658)
// ---------------------------------------------------------------------------

function renderLeftList(
  themes: ThemeRecord[],
  usage: VariantThemeUsage[],
  selectedId: string | null,
  from: string,
  context: URLSearchParams,
  builder = false,
): string {
  const cards =
    themes.length === 0
      ? `<div style="font-size:12.5px;color:${TM_COLOR.footerText}">No themes yet — use New theme to create one.</div>`
      : themes
          .map((theme) => {
            const matches = usageForTheme(usage, theme.id);
            const active = theme.id === selectedId;
            const cardStyle = active
              ? `border:2px solid ${TM_COLOR.cardActiveBorder};background:${TM_COLOR.cardActiveBg};border-radius:12px;padding:13px;cursor:pointer;box-shadow:0 2px 8px rgba(16,24,40,.08)`
              : `border:1px solid ${TM_COLOR.cardBorder};background:#fff;border-radius:12px;padding:13px;cursor:pointer`;
            return `<a href="${escapeHtml(buildThemesHref(theme.id, from, context))}" style="${cardStyle};text-decoration:none;display:block">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px"><span data-tm-name-label="${escapeHtml(theme.id)}" style="font-size:13.5px;font-weight:700;color:${TM_COLOR.cardName}">${escapeHtml(theme.name)}</span>${badgeHtml(matches)}</div>
          <div style="display:flex;gap:5px">${swatch(theme, "brand_primary", false)}${swatch(theme, "accent", false)}${swatch(theme, "page_bg", true)}${swatch(theme, "text", false)}</div>
        </a>`;
          })
          .join("\n        ");

  if (builder) return `<div class="builder-group">Themes</div><div class="builder-themes">${cards || "No themes"}</div>`;
  return `<div style="flex:0 0 300px;background:#fff;border-right:1px solid ${TM_COLOR.topbarBorder};display:flex;flex-direction:column;min-height:0">
      <div style="padding:16px 16px 8px;font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:${TM_COLOR.eyebrow}">Your themes</div>
      <div style="flex:1 1 auto;overflow-y:auto;padding:4px 14px 16px;display:flex;flex-direction:column;gap:10px">
        ${cards}
      </div>
      <div style="flex:0 0 auto;padding:13px 15px;border-top:1px solid ${TM_COLOR.footerBorder};background:${TM_COLOR.footerBg};font-size:11.5px;color:${TM_COLOR.footerText};line-height:1.5"><b style="color:${TM_COLOR.footerStrong}">A/B testing:</b> assign different themes to two variants of the same funnel to see which converts better.</div>
    </div>`;
}

// ---------------------------------------------------------------------------
// CENTER — editor (golden :661-701, contract §10.4)
// ---------------------------------------------------------------------------

// R2 P8 M2 / S3.11: converged VERBATIM (word-for-word, comma vs "·" only)
// with quotes-tabs/shared.ts's ROLE_META for every role both files describe —
// the rail and this manager must never describe the same role differently
// (test/leadgen-p8-m2-role-usedby.test.ts pins the convergence). brand_primary
// and text also correct two now-fixed false claims — see shared.ts's own
// ROLE_META comment for the full per-role evidence (frozen, unwired copies:
// progress.fillColor / iconCard.selectedBorderColor / header.logoColor for
// brand_primary; headline.color / page.textSecondaryColor for text).
// Exported (S3.11): so test/leadgen-p8-m2-role-usedby.test.ts can pin this
// table's words against the REAL rail (shared.ts's ROLE_META) and the REAL
// generated stylesheet without a second, hand-copied fixture.
export const ROLE_META: ReadonlyArray<{ key: ThemeRecordRoleKey; label: string; sub: string; border: boolean }> = [
  // FIX ROUND F3 (MINOR-4) — "progress fill" restored in lockstep with
  // shared.ts's ROLE_META (same evidence: frames.ts:645 defaults every frame's
  // progress to the brand_primary role and default-funnel/styles.ts:2553-2558
  // paints `.lg-frame-progress--role-brand_primary .lg-progress-fill` from it).
  // FIX ROUND F11 (review-p8-3b MINOR-3, the correction F10 measured but could
  // not land) — "buttons" -> "stepper buttons", in lockstep with
  // quotes-tabs/shared.ts's ROLE_META (I4 of
  // test/leadgen-p8-m2-role-usedby.test.ts requires the two tables to read the
  // SAME words, so they move together). Evidence: an exhaustive sentinel sweep
  // of the REAL resolveTokens+funnelChromeCss pair — of the 15 declarations
  // that move with this role, the only button-shaped one is
  // `.lg-range-stepper-btn`; every button a funnel actually renders follows
  // button_primary_bg. Full measurement in shared.ts's own ROLE_META comment.
  // FIX ROUND F13 (review-p8-3c MINOR-4) — "trust-row icons" and "list check
  // marks" added, in lockstep with shared.ts's ROLE_META: review #3's sweep
  // through the real PUT route found three unconditional painted declarations
  // this row did not name (`.lg-frame-trustrow-icon` and the check glyph of
  // both `--check` frame lists). Full measurement in shared.ts's own comment.
  { key: "brand_primary", label: "Main colour", sub: "stepper buttons · progress fill · focus ring · trust-row icons · list check marks", border: false },
  { key: "accent", label: "Accent", sub: "category label · highlights · recommended (when readable)", border: false },
  { key: "page_bg", label: "Page background", sub: "frame background", border: true },
  // R2 P8-3 FIX ROUND F8 — "input fields" added, in lockstep with
  // shared.ts's ROLE_META (same evidence: color.card is ALSO `.lg-input`'s
  // resting background, default-funnel/styles.ts:1845 — see shared.ts's own
  // ROLE_META comment for the full measurement).
  { key: "card", label: "Card", sub: "question card · answer cards · input fields", border: true },
  { key: "text", label: "Text", sub: "body text · input text", border: false },
  { key: "success", label: "Success", sub: "reassurance · valid states", border: false },
];

// P6b round 2 (deliverable 3 — "presets carry+expose the v2 axes"): the 7
// ADDITIONAL roles theme.ts's ThemeRecord.extra_roles carries, completing the
// 14-role palette a rich preset can now author. Labels/sub-text copied
// VERBATIM from ui-quotes.ts's own 14-role ROLE_META for these same 7 keys
// (the inline funnel-theme editor) so the SAME role reads with the SAME
// human name in both editors. All 7 are OPTIONAL (a preset may set some/all/
// none). An unset picker keeps the neutral swatch. Its exact-hex row stays empty.
// S3.11: surface_wash/text_muted/button_secondary_bg corrected in lockstep
// with shared.ts's ROLE_META (same evidence, same replacement words) — see
// this file's own ROLE_META comment above for the pointer.
export const EXTRA_ROLE_META: ReadonlyArray<{ key: ThemeRecordExtraRoleKey; label: string; sub: string; border: boolean }> = [
  { key: "brand_secondary", label: "Brand secondary", sub: "gradients · secondary emphasis", border: false },
  { key: "surface_wash", label: "Soft fill", sub: "range-slider focus ring", border: false },
  // FIX ROUND F11 — "card/input borders" -> "answer card/input borders", in
  // lockstep with shared.ts's ROLE_META. The bare noun "card" read as the
  // QUESTION card (which this role provably does not paint: driven, it stayed
  // rgb(233,237,243)); the three unconditional component borders that DO move
  // are `.lg-card`, `.lg-btn.lg-btn-answer` and `.lg-input`. Full measurement
  // in shared.ts's own ROLE_META comment.
  // FIX ROUND F13 (review-p8-3c MINOR-5) — "progress steps" / "progress track"
  // added, same lockstep, same reason: the numbered step's 2px border and the
  // percent track's inset ring both move with this role and were unnamed.
  { key: "border", label: "Border", sub: "answer card/input borders · progress steps · progress track", border: true },
  { key: "text_muted", label: "Muted text", sub: "labels · disclosure text", border: false },
  { key: "button_primary_bg", label: "Button", sub: "Continue/CTA background", border: false },
  { key: "button_primary_text", label: "Button text", sub: "Continue/CTA text", border: false },
  { key: "button_secondary_bg", label: "Secondary button", sub: "benefit bar · disclosure bar", border: false },
];

// R2 P8-3 N20 — THEME_RECORD_FONT_NAMES's original 3 (Newsreader/Inter/Roboto
// Mono) are NOT self-hosted (theme.ts's own THEME_RECORD_FONT_STACKS doc
// comment; fonts.generated.ts's LEADGEN_SELF_HOSTED_FONT_FAMILIES is the 8
// that follow, and only the 8 the renderer actually vendors a @font-face
// for) — the SAME "back-compat, not self-hosted" set the funnel-theme rail
// (quotes-tabs/themes.ts THEME_FONT_LABELS) also demotes. They keep their
// EXACT enum values (a preset already storing one renders byte-identically —
// same THEME_RECORD_FONT_STACKS lookup, untouched) but sort after the 8 real
// choices.
// FIX ROUND F2 — the first pass labelled these "(legacy)", which is
// engineering vocabulary printed to a marketer; the product's own
// jargon-scan gate correctly rejected it (owner verbatim: "the rules you
// build are using jargon" / "theme is only design language!!!! colors,
// fonts, sizes"). Replaced with a plain-English OUTCOME label: because none
// of these 3 families is vendored a @font-face (confirmed above), a visitor
// whose device does not already have that exact family installed sees the
// generic stack THEME_RECORD_FONT_STACKS falls to instead (Georgia/
// system-ui/monospace) — the label says what will happen, not why. Same
// wording, same mechanism, on the rail (quotes-tabs/themes.ts
// THEME_FONT_LABELS) — the two were deliberately converged; do not let them
// drift apart again.
// Fresh (self-hosted) choices first, unavailable-labelled last — DISPLAY
// ORDER only; every name THEME_RECORD_FONT_NAMES carries is still present
// and still the exact PATCH value (I1: values never change, only what is
// displayed).
const THEME_RECORD_FONT_SELECT_NAMES: readonly ThemeRecordFontName[] = [
  ...THEME_RECORD_FONT_NAMES.filter((n) => !THEME_RECORD_FONT_LEGACY_NAMES.has(n)),
  ...THEME_RECORD_FONT_NAMES.filter((n) => THEME_RECORD_FONT_LEGACY_NAMES.has(n)),
];
// R2 P8-3 FIX ROUND F13 (BLOCKER-2) — THE SAME WORDS, OFF THE OPTION TEXT.
// F2's parenthetical is what N7 then measured on this very page: these two
// selects PAINT IN THE FAMILY THEY NAME, and in the monospace stack
// "Roboto Mono (shows as default font)" is 294px of text in a 282px box (+12px
// at 1280 AND 375, title=null at load and after document.fonts.ready) — the
// closing paren cut, the chevron over the glyphs, on the manager's own default
// theme. A 24-character suffix on the option text cannot be made to fit a box
// this control does not control, so the suffix comes OFF the option text and
// the SAME WORDS are carried in the two places that are not inside the box:
//   * the <optgroup> heading over the not-served families — the idiomatic HTML
//     place for "everything below this line has this property", written once
//     instead of once per option, and rendered in the dropdown the operator
//     opens (emitted only when one of those families is actually STORED, so a
//     theme on a vendored family never gets an empty heading over its hidden
//     options); and
//   * a caption under the control (fontSelectRow), which is what keeps the
//     closed select honest — today's parenthetical is the only thing that
//     tells an operator who never opens the dropdown, and dropping it without
//     replacement would trade a clipped truth for a hidden one.
// The option's VALUE and the stored record are untouched (I1), and the rail
// (quotes-tabs/themes.ts) still says the same words in its own parenthetical:
// there, all three not-served ids stay hidden permanently because the stored
// id is only assigned client-side after hydration, so an <optgroup> would
// stand over nothing — the closed control is the only place the rail can say
// it, and the rail's 312px box shows it in full (driven, +0px at 1280 and 375
// across all 90 options). Same sentence, two surfaces, each where it fits.
// FIX ROUND F14 (review-p8-3d MINOR-4) — WHY THE TWO PRESENTATIONS STAY
// DIFFERENT, since F3's own note says "do not let them drift apart again" and
// the review is right that an operator now meets two shapes of one sentence.
// The WORDS are identical and pinned as identical (the N20 leg in
// test/leadgen-p8-n-theme-ui.test.ts slices the rail's parenthetical out of one
// real render and this heading plus its caption out of the other, and requires
// the same words). What differs is the REGISTER, and it follows from the place,
// which is itself measured, not chosen: a standalone heading and a caption are
// sentences of their own, so they start with a capital; the rail's is a
// mid-string parenthetical inside an option label, so it does not. Converging
// the presentation would mean one of two things, and both are measured shut:
// putting the suffix back on THIS page's option text is BLOCKER-2 again (294px
// of text in a 282px box, in the family the option names), and moving the rail
// to an <optgroup> would stand a heading over options that are permanently
// hidden there (its stored id is assigned client-side after hydration) — and
// that markup lives in quotes-tabs/themes.ts, not in this file. So: one
// vocabulary, one sentence, two registers, each forced by where the sentence
// has to sit. If the rail ever gains a server-known stored id, converge them.

// FIX ROUND F3 (MINOR-1) — ONE FONT VOCABULARY, FINISHED.
// N20 asks for one vocabulary across this manager and the funnel-theme rail.
// F2 converged 8 of 11 names and the reviewer measured the rest still split:
// this page OFFERED Newsreader/Inter/Roboto Mono, the rail OFFERED Literata/
// Sora/System — six families on one surface and not the other, and none of
// the six is vendored (fonts.generated.ts), so picking one afresh cannot be
// honoured (contract §4 R3 corollary). The three are therefore no longer
// OFFERED — `hidden` keeps them out of the dropdown a human opens — while the
// one that is ALREADY STORED is un-hidden, stays `selected`, keeps its exact
// enum value and renders through the untouched THEME_RECORD_FONT_STACKS
// lookup, byte-identically to today. Same mechanism, same words, in
// quotes-tabs/themes.ts's themeFontOptions(); the offered set on the two
// surfaces is now identical — do not let them drift apart again.
function fontOptionsHtml(selected: ThemeRecordFontName): string {
  const optionFor = (name: ThemeRecordFontName): string => {
    const isSelected = name === selected;
    const notOffered = THEME_RECORD_FONT_LEGACY_NAMES.has(name) && !isSelected ? " hidden" : "";
    return `<option value="${escapeHtml(name)}"${isSelected ? " selected" : ""}${notOffered} style="font-family:${escapeHtml(TM_FONT_PREVIEW_STACK[name])}">${escapeHtml(name)}</option>`;
  };
  const offered = THEME_RECORD_FONT_SELECT_NAMES.filter((n) => !THEME_RECORD_FONT_LEGACY_NAMES.has(n)).map(optionFor).join("");
  const notServed = THEME_RECORD_FONT_SELECT_NAMES.filter((n) => THEME_RECORD_FONT_LEGACY_NAMES.has(n)).map(optionFor).join("");
  return THEME_RECORD_FONT_LEGACY_NAMES.has(selected)
    ? `${offered}<optgroup label="${escapeHtml(FONT_NOT_SERVED_NOTE)}">${notServed}</optgroup>`
    : offered + notServed;
}

function fontSelectRow(id: string, label: string, current: ThemeRecordFontName, themeId: string): string {
  // The caption rides OUTSIDE the select's box (a wrapping div in the grid
  // cell), so unlike the suffix it replaces it cannot be clipped by the
  // control it describes. Re-measured in P8-CLOSE F-A at 1600/1280/375: the
  // cell is 320px (the grid's own track floor) and the caption box is 320px
  // against 117.55px of text at 11.5px — it fits at every width, with or
  // without the §8.4 side-by-side row.
  const note = THEME_RECORD_FONT_LEGACY_NAMES.has(current)
    ? `<div data-tm-font-note="${escapeHtml(id)}" style="font-size:11.5px;color:${TM_COLOR.subtitle};margin-top:5px">${escapeHtml(FONT_NOT_SERVED_NOTE)}</div>`
    : "";
  return `<div><label for="${id}" style="display:block;font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:5px">${escapeHtml(label)}</label>
          <div class="tm-font-select-wrap" style="position:relative;display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border:1px solid ${TM_COLOR.lineControl};border-radius:8px">
            <select id="${id}" data-theme-id="${escapeHtml(themeId)}" ${id === "tm-headline-font" ? 'title="Headline font" ' : ""}style="appearance:none;-webkit-appearance:none;border:0;background:transparent;outline:none;font-family:${TM_FONT_PREVIEW_STACK[current]};font-size:14px;color:${TM_COLOR.fontPreview};width:100%;cursor:pointer">${fontOptionsHtml(current)}</select>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" style="pointer-events:none;flex:0 0 auto"><path d="M6 9l6 6 6-6" stroke="${TM_COLOR.chevron}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </div>${note}
        </div>`;
}

function fontPictures(current: ThemeRecordFontName): string {
  return `<fieldset class="tm-font-pictures"><legend>Heading font</legend><div>${THEME_HEADING_FONT_PICTURES.map(name => {
    const fallback = THEME_RECORD_FONT_LEGACY_NAMES.has(name) ? ` title="Uses the default font when ${escapeHtml(name)} is unavailable."` : "";
    return `<button type="button" data-tm-font-picture="${escapeHtml(name)}" aria-pressed="${name === current}" style="font-family:${escapeHtml(TM_FONT_PREVIEW_STACK[name])}"${fallback}>
      <b aria-hidden="true">Aa</b>${escapeHtml(name)}</button>`;
  }).join("")}</div></fieldset>`;
}

// A single token applies at both widths unless the design supplies a mobile/desktop pair.
const SIZE_SCALE_ROWS: ReadonlyArray<readonly [label: string, phone: string, desktop?: string]> = [
  ["Big heading", "headline.fontSizeMobile", "headline.fontSizeDesktop"],
  ["Heading", "successState.headingFontSize"],
  ["Body", "theme_typography.base_px"],
  ["Small", "subheadline.fontSize"],
  ["Labels in capitals", "categoryLabel.fontSize"],
  ["Range value", "rangeQuestion.valueFontSize"],
  ["Answer title", "iconCard.titleFontSize"],
  ["Input text", "input.fontSize"],
  ["Continue button", "primaryButton.fontSize"],
  ["Validation message", "validation.errorFontSize"],
  ["Success message", "successState.messageFontSize"],
  ["Reassurance badge", "reassuranceBadge.fontSize"],
  ["Secure form badge", "secureFormBadge.fontSize"],
  ["Trust strip", "trustBar.fontSize"],
  ["Logo text", "header.logoFontSize"],
  ["Header secure badge", "headerBar.secureFontSize"],
  ["Header button", "headerBar.ctaFontSize"],
  ["Back button", "backButton.fontSize"],
  ["Disclosure", "disclosure.fontSize"],
  ["Banner name", "banner.nameFontSize"],
  ["Footer", "footerBar.fontSize"],
  ["Footer trust text", "footerBar.trustFontSize"],
];

function themeSizeValues({ design, theme_typography }: EffectiveTokens): Record<string, string> {
  const sizes: Record<string, string> = {};
  for (const [group, tokens] of Object.entries(design)) {
    if (typeof tokens !== "object" || !tokens) continue;
    for (const [key, value] of Object.entries(tokens)) {
      if (!/fontSize/i.test(key) || typeof value !== "string") continue;
      // The design uses the CSS default root of 16px. resolveTokens already
      // applied the body/display ramps, exact headline and minimum input size.
      const match = /^(\d*\.?\d+)(rem|px)$/.exec(value);
      sizes[group + "." + key] = match
        ? Number((Number(match[1]) * (match[2] === "rem" ? 16 : 1)).toFixed(4)) + " px"
        : value;
    }
  }
  const basePx = theme_typography?.base_px;
  // A legacy out-of-range base uses the resolver's normalized 1rem text slot.
  sizes["theme_typography.base_px"] = basePx !== undefined && basePx >= 10 && basePx <= 24
    ? basePx + " px" : sizes["iconCard.titleFontSize"]!;
  return sizes;
}

function renderSizeScale(themeId: string, tokens: EffectiveTokens): string {
  const sizes = themeSizeValues(tokens);
  const cell = (token: string) => `<td data-size-token="${token}">${escapeHtml(sizes[token]!)}</td>`;
  return `<table id="tm-size-scale" data-href="${escapeHtml(buildThemesHref(themeId, ""))}">
    <caption>Size scale (phone · desktop)</caption>
    <thead><tr><th scope="col">Text</th><th scope="col">Phone</th><th scope="col">Desktop</th></tr></thead>
    <tbody>${SIZE_SCALE_ROWS.map(([label, phone, desktop = phone]) =>
      `<tr><th scope="row">${escapeHtml(label)}</th>${cell(phone)}${cell(desktop)}</tr>`).join("")}</tbody>
    </table>
    <p id="tm-size-scale-error" role="alert" hidden>The latest text sizes could not be loaded. <button type="button" id="tm-size-scale-retry">Try again</button></p>`;
}

function themeSubtab(id: string, panelId: string, name: string, selected = false): string {
  return `<button type="button" id="${id}" aria-controls="${panelId}" aria-pressed="${selected}">${name}</button>`;
}

// Gap-fix G row 3 - "Headline size (px)" and "Headline weight" in the Type
// tab. Both are PICKED from theme.ts's closed lists (never typed); the first
// option clears the field so the display ramp / base design decide again. The
// change rides the SAME patchTheme() every Type control uses, as a number.
function headlineTypeSelectRow(
  id: string,
  label: string,
  field: "headline_px" | "headline_weight",
  options: ReadonlyArray<{ value: number; label: string }>,
  current: number | undefined,
  themeId: string,
): string {
  const opts =
    `<option value=""${current === undefined ? " selected" : ""}>Theme default</option>` +
    options
      .map((o) => `<option value="${o.value}"${o.value === current ? " selected" : ""}>${escapeHtml(o.label)}</option>`)
      .join("");
  return `<div><div style="font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:5px">${escapeHtml(label)}</div>
          <div style="position:relative;display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border:1px solid ${TM_COLOR.lineControl};border-radius:8px">
            <select id="${id}" data-tm-headline-field="${field}" data-theme-id="${escapeHtml(themeId)}" style="appearance:none;-webkit-appearance:none;border:0;background:transparent;outline:none;font-size:14px;color:${TM_COLOR.fontPreview};width:100%;cursor:pointer">${opts}</select>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" style="pointer-events:none;flex:0 0 auto"><path d="M6 9l6 6 6-6" stroke="${TM_COLOR.chevron}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </div>
        </div>`;
}
const HEADLINE_PX_OPTS: ReadonlyArray<{ value: number; label: string }> = THEME_HEADLINE_PX_OPTIONS.map((n) => ({
  value: n,
  label: `${n} px`,
}));
const HEADLINE_WEIGHT_OPTS: ReadonlyArray<{ value: number; label: string }> = THEME_HEADLINE_WEIGHTS.map((w) => ({
  value: w,
  label: THEME_HEADLINE_WEIGHT_LABELS[w],
}));

const FIELD_HEIGHT_OPTS: ReadonlyArray<{ value: ThemeRecordFieldHeight; label: string }> = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];
const BUTTON_SIZE_OPTS: ReadonlyArray<{ value: ThemeRecordButtonSize; label: string }> = [
  { value: "s", label: "S" },
  { value: "m", label: "M" },
  { value: "l", label: "L" },
];
const CORNERS_OPTS: ReadonlyArray<{ value: ThemeRecordCorners; label: string }> = [
  { value: "sharp", label: "Sharp" },
  { value: "rounded", label: "Rounded" },
  { value: "pill", label: "Pill" },
];

// P6b round 2 (deliverable 3) — option tables for the 4 new segmented
// controls (typography.display_size + the button_style triple), matching the
// SAME enums/labels ui-quotes.ts's inline theme editor already exposes for
// funnel-level theming (Round-4 P6b round 1), so a preset and an inline theme
// present the SAME vocabulary to the operator.
const DISPLAY_SIZE_OPTS: ReadonlyArray<{ value: ThemeDisplaySizeScale; label: string }> = [
  { value: "m", label: "Base" },
  { value: "l", label: "Large" },
  { value: "xl", label: "X-Large" },
  { value: "xxl", label: "XX-Large" },
];
const BUTTON_FILL_OPTS: ReadonlyArray<{ value: ThemeButtonStyle; label: string }> = [
  { value: "fill", label: "Solid" },
  { value: "outline", label: "Outline" },
  { value: "soft", label: "Soft" },
];
// Rework §8.4 follow-up round (conductor-granted, P3b union at 7a12ee7): the
// THIRD Answer-layout value — theme.ts's THEME_BUTTON_LAYOUTS now carries
// "card" (presets.ts renders title/subtitle tscards for button groups under
// layout==="card"; themes-handlers.ts's write-time validator already accepts
// it, since it re-reads THEME_BUTTON_LAYOUTS itself, no separate change
// needed there). Same segmentedControl mechanism as Grid/List — the pack's
// 8.4-editor-controls region pins this as a plain third segment (its "NEW"
// pill is pack-authoring chrome for the P0 mock, not a persisted value).
const BUTTON_LAYOUT_OPTS: ReadonlyArray<{ value: ThemeButtonLayout; label: string }> = [
  { value: "grid", label: "Grid" },
  { value: "list", label: "List" },
  { value: "card", label: "Card" },
];
const BUTTON_SELECTED_OPTS: ReadonlyArray<{ value: ThemeButtonSelectedStyle; label: string }> = [
  { value: "wash", label: "Wash" },
  { value: "mark", label: "Mark" },
];

// P6b round 2: `topGroup` is the PATCH body's top-level key this control's
// group nests under (theme.ts's ThemeRecord shape: controls.*/typography.*/
// button_style.*) — stamped as `data-top` so THEME_MGR_SCRIPT's wireSegments
// can build the right patch shape generically instead of always assuming
// `controls` (the ONLY top-level group before this round). The 3 EXISTING
// call sites below now pass "controls" explicitly — byte-identical resulting
// PATCH body to before this change (still `{controls:{<group>:<value>}}`).
const SEG_ACTIVE_STYLE = `flex:1;text-align:center;font-size:12px;padding:6px;background:#fff;border-radius:6px;color:${TM_COLOR.segActiveText};font-weight:700;cursor:pointer;box-shadow:0 1px 2px rgba(16,24,40,.1)`;
const SEG_INACTIVE_STYLE = `flex:1;text-align:center;font-size:12px;padding:6px;color:${TM_COLOR.segInactiveText};font-weight:600;cursor:pointer`;

function segmentedControl<T extends string>(
  topGroup: "controls" | "typography" | "button_style",
  group: string,
  options: ReadonlyArray<{ value: T; label: string }>,
  current: T,
  themeId: string,
): string {
  const segs = options
    .map((opt) => {
      const active = opt.value === current;
      const style = active ? SEG_ACTIVE_STYLE : SEG_INACTIVE_STYLE;
      return `<div data-tm-seg data-top="${topGroup}" data-group="${group}" data-value="${escapeHtml(opt.value)}" data-theme-id="${escapeHtml(themeId)}" aria-current="${active}" style="${style}">${escapeHtml(opt.label)}</div>`;
    })
    .join("");
  return `<div style="display:flex;background:${TM_COLOR.segBg};border-radius:8px;padding:2px">${segs}</div>`;
}

// P8-6 Q10 — WHAT THE ADVANCED ROW IS CALLED ON SCREEN.
//
// advancedHexRow used to print escapeHtml(key) as the row's visible label, so
// the operator read "brand_primary", "page_bg", "card", "text",
// "surface_wash", "button_primary_bg" down 14 rows — while the Colors pane
// directly above, on the SAME page, named those same roles "Brand primary",
// "Page background", "Card", "Text", "Soft fill", "Button".
//
// MEASURED coverage before renaming anything (this page's own tables):
//   • ROLE_META has SIX entries for the SEVEN THEME_RECORD_ROLE_KEYS — `error`
//     gets its label from the token role, so this table alone cannot label all 14.
//   • EXTRA_ROLE_META covers all seven THEME_RECORD_EXTRA_ROLE_KEYS.
// So the pane's own tables answer 13 of 14, and they are the RIGHT answer for
// those 13 in the Advanced table.
//
// The 14th, `error`, resolves through the role BRIDGES theme.ts already
// exports (THEME_RECORD_ROLE_TO_TOKEN_ROLE / …EXTRA_ROLE_TO_TOKEN_ROLE) onto
// FUNNEL_TOKEN_ROLE_LABELS — "Error", the name every other surface uses for
// it, and the same source themes-handlers.ts cites for this exact key. Derived
// rather than hand-listed, so a role added to either key array is labelled
// without a second edit here.
//
// A key that matches NOTHING keeps its key (funnelTokenRoleLabel's own `?? v`
// plus the `undefined` branch below) — no invented word, no throw.
//
// The STORED key is untouched: `data-role` still carries it and
// THEME_MGR_SCRIPT still reads data-role, so the PATCH body is byte-identical.
function advancedRoleLabel(topGroup: "roles" | "extra_roles", key: string): string {
  const fromPane =
    topGroup === "roles"
      ? ROLE_META.find((meta) => meta.key === key)
      : EXTRA_ROLE_META.find((meta) => meta.key === key);
  if (fromPane !== undefined) return fromPane.label;
  const tokenRole: FunnelTokenRole | undefined =
    topGroup === "roles"
      ? THEME_RECORD_ROLE_TO_TOKEN_ROLE[key as ThemeRecordRoleKey]
      : THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE[key as ThemeRecordExtraRoleKey];
  return tokenRole === undefined ? key : funnelTokenRoleLabel(tokenRole);
}

// P6b round 2: `topGroup` mirrors segmentedControl's — "roles" for the
// original 7 (existing call site now passes it explicitly, same resulting
// `{roles:{<key>:<hex>}}` PATCH body as before), "extra_roles" for the 7 new
// ones (a SEPARATE optional group, never merged into the required 7-key
// `roles`).
// EXPORTED (P8-6 Q10) for the same reason ROLE_META above is: so
// test/leadgen-p8-r5-copy.test.ts can drive the REAL row renderer instead of
// hand-copying its markup into a fixture. No rendering behaviour rides on the
// export — renderCenterEditor's two call sites are unchanged.
export function advancedHexRow(
  topGroup: "roles" | "extra_roles",
  key: string,
  hex: string,
  themeId: string,
): string {
  const label = escapeHtml(advancedRoleLabel(topGroup, key));
  return `<div data-tm-colour-field><div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0">
    <span style="font-size:12px;color:${TM_COLOR.segInactiveText}">${label}</span><input data-tm-hex data-top="${topGroup}" data-role="${escapeHtml(key)}" data-theme-id="${escapeHtml(themeId)}" aria-label="${label}" value="${escapeHtml(hex)}" spellcheck="false" style="font-family:'Roboto Mono',monospace;font-size:11.5px;color:${TM_COLOR.monoTextStrong};background:${TM_COLOR.monoBg};padding:2px 8px;border-radius:5px;border:1px solid transparent;width:88px;text-align:right" />
  </div></div>`;
}

const themeTabLabels: Record<DynThemeTab["key"], string> = {
  motion: "Motion", popups: "Pop-ups", visuals: "Visuals", checkout: "Checkout",
};

type ThemeTabPanel = Pick<DynThemeTab, "key" | "label"> & { sections: readonly DynThemeTabSection[] };

function renderThemeSettings(theme: ThemeRecord & ThemeRecordDyn, slot: DynThemeTabSection | DynThemeShapesOption): string {
  const values = theme.dyn?.[slot.key] ?? {};
  const title = "title" in slot ? `<h3>${escapeHtml(slot.title)}</h3>` : "";
  return `<form data-tm-dyn="${escapeHtml(slot.key)}" data-theme-id="${escapeHtml(theme.id)}" data-dyn-values="${escapeHtml(JSON.stringify(values))}">${title}
    ${slot.render(theme)}
    <button type="submit" class="btn btn-primary">Save</button>
  </form>`;
}

// R2 P8-3 FIX ROUND F3 (BLOCKER-1) — THE FONT SELECT'S BOX, NOT ITS LABEL.
// Two edits below, both in this function's markup (kept out here in TS so the
// served bytes carry none of it):
//
// 1. data-pin="8.4-editor-controls" — min-width:0 -> a real shrink floor,
//    258px TODAY (F3 set 300; P8-CLOSE lowered it to 258, the §8.4 split's own
//    editor width — see renderCenterEditor's block below for that derivation).
//    FAIL-BEFORE (reviewer, driven at 375): min-width:0 let this column shrink
//    without limit instead of letting its flex line WRAP, so it measured ~118px
//    and squeezed #tm-headline-font to a 14.00px content box (every option
//    overflowed, even "Poppins" at 52px) while #tm-body-font collapsed to w=0
//    and vanished. A real shrink floor makes the row wrap instead of grinding
//    both columns down.
//    CORRECTION, FIX ROUND F10 — this comment used to continue "At 375 the row
//    is ~343px, 666 > 343, so the two columns stack and this one takes the
//    full 343px." THAT SENTENCE WAS FALSE and the product falsified it: the
//    row it describes is inside the CENTRE PANE, and at 375 that pane measured
//    56.0px (clientWidth 56, scrollWidth 348), because .tm-body was a nowrap
//    row with two unshrinkable 300/320 rails. So this column did take a full
//    line — a 300px line starting at x=345, 270px outside a 375 viewport, with
//    its two font selects 6% visible. The stacking that makes the sentence
//    true had to be added one level up (.tm-body's flex-wrap, THEME_MGR_STYLES
//    below).
//    SECOND CORRECTION, P8-CLOSE SLICE F-A (review-p8-program D-3) — the
//    sentence deleted here read "1280 IS UNCHANGED: hypothetical sizes 300 +
//    26 (gap) + 340 (the flex:0 1 340px preview column) = 666 still fit the
//    670px row the reviewer measured (304 + 26 + 340), and this column still
//    grows to that same 304px." IT WAS FALSE TWICE OVER: there was never a
//    670px row (the centre-inner row at 1280 measured 304, and that 304 IS
//    this column AFTER the canvas wrapped out of the line — the sentence added
//    the wrapped width to the widths it wrapped out of), and 666 fits nothing
//    inside 304. Driven now, with the §8.4 anatomy restored at 1280: the
//    centre-inner row is 624px and this column measures 258 (1600: 258 too;
//    375: 285, its own line). Never re-argue a width in prose here: every
//    number above and below is a driven measurement of this page.
//
// 2. data-pin="8.4-typography-grid" — 1fr 1fr -> repeat(auto-fit,minmax(320px,
//    1fr)). FAIL-BEFORE (reviewer, driven at 1280): 1fr 1fr gave each font
//    select a 107.00px content box, so the select truncated its OWN selected
//    value — "Inter (shows as default font)" 181.2px (+74.2), "Roboto Mono (…)"
//    238.2px (+131.2), "Newsreader (…)" 229.3px (+122.3). Same mechanism as the
//    rail's .lg-scalars (quotes-tabs/shared.ts): auto-fit plus a minmax floor,
//    so a column that cannot seat two full-size cells becomes ONE full-width
//    cell instead of halving the box.
//    ARITHMETIC: a cell loses 24 (wrap padding) + 2 (wrap border) + 12
//    (chevron) = 38px to chrome. When F3 wrote this block the option text
//    still carried the "(shows as default font)" suffix, so the widest label
//    was 238.2px and a cell had to clear ~293px; F3's own MINOR-1 edit then
//    moved that suffix OUT of the option text into the caption above, and the
//    widest label an option can show today is a bare family name.
//    RE-MEASURED, P8-CLOSE SLICE F-A (driven at 1600 / 1280 / 375, both font
//    selects, all 18 offered options): the widest is "Playfair Display" at
//    98.49px, and the select's content box is 282.00px at EVERY one of those
//    widths — 18/18 fit with 183.51px of headroom. 282 is constant because
//    `minmax(320px,1fr)` is a FLOOR, not a range this container can squeeze:
//    the grid is ONE 320px track whether its container measures 258 (the
//    §8.4 side-by-side editor column at 1280 and 1600), 285 (375) or wider,
//    and 320 - 38 = 282. The prior sentence here claimed 262.00px at a 300px
//    container and 266.00px at 304 — both FALSE for that reason (they assumed
//    the track shrinks with the container). The same fact has a cost worth
//    knowing: at a 258px container the 320px track BLEEDS 62px past this
//    column's right edge (measured: wrap x603..923 vs column right 861). It
//    is invisible today — the selects sit 719px BELOW the canvas column's
//    bottom edge, so elementFromPoint at the wrap's right edge and at its
//    chevron both hit the wrap itself, never a canvas pixel, at 1280 and 1600
//    — but it is real, and the honest cure (`minmax(min(320px,100%),1fr)`)
//    CANNOT be applied without editing test/leadgen-p8-n-theme-ui.test.ts:
//    its columnCount() only parses `repeat(auto-fit,minmax(<n>px` and THROWS
//    on anything else (leadgen-p8-n-theme-ui.test.ts:690-698).
//    The 220px floor tried first was NOT enough for the THEN-suffixed labels
//    and the spec caught it: at a 454px column it went 2-up with 182.00px
//    boxes and all three stored-family labels overflowed.
//    test/leadgen-p8-n-theme-ui.test.ts recomputes this from THESE inline
//    styles for every option of both selects at every column width from this
//    column's own min-width floor upward, so a revert to 1fr 1fr (or to
//    min-width:0, or a narrower floor) fails there.
function renderCenterEditor(
  theme: ThemeRecord, matches: VariantThemeUsage[], canvasHtml: string,
  tabs: readonly ThemeTabPanel[], shapes: readonly DynThemeShapesOption[],
): string {
  const tokens = resolveTokens(getFunnelDesign(), { theme_id: theme.id }, null, theme);
  const jumpLinks = [
    { key: "colours", label: "Colours" }, { key: "type", label: "Type" }, { key: "shapes", label: "Shapes" },
  ].map(({ key, label }) =>
    `<a href="#tm-panel-${key}" id="tm-tab-${key}" aria-controls="tm-panel-editor" data-tm-tab="${key}">${label}</a>`,
  ).join("");
  const tabButtons = tabs.map(({ key, label }) =>
    `<button type="button" role="tab" id="tm-tab-${key}" aria-controls="tm-panel-${key}" aria-selected="false" tabindex="-1" data-tm-tab="${key}">${escapeHtml(label)}</button>`,
  ).join("");
  function colourRow(key: ThemeRecordRoleKey | ThemeRecordExtraRoleKey, label?: string): string {
    const extra = EXTRA_ROLE_META.find(role => role.key === key);
    const meta = extra ?? ROLE_META.find(role => role.key === key);
    const top = extra ? "extra_roles" : "roles";
    const hex = extra ? theme.extra_roles?.[extra.key] : theme.roles[key as ThemeRecordRoleKey];
    const value = safeHex(hex).replace(SHORT_HEX, EXPANDED_HEX).toLowerCase();
    const name = escapeHtml(label ?? advancedRoleLabel(top, key));
    const defaultNote = hex === undefined ? `<span data-tm-default="${key}">Theme default · </span>` : "";
    return `<div data-tm-colour-field><label style="display:flex;align-items:center;gap:12px;cursor:pointer">
      <input type="color" class="tm-colour" data-tm-colour data-top="${top}" data-role="${key}" data-theme-id="${escapeHtml(theme.id)}" aria-label="${name}" value="${value}" />
      <span><span style="display:block;font-size:13px;font-weight:600;color:${TM_COLOR.roleLabel}">${name}</span><span style="font-size:11px;color:${TM_COLOR.roleSub}">${defaultNote}${escapeHtml(meta?.sub ?? "validation errors")}</span></span>
    </label></div>`;
  }
  const colorRows = [
    colourRow("page_bg", "Page"), colourRow("card", "Cards and pop-ups"), colourRow("text"),
    colourRow("text_muted"), colourRow("brand_primary", "Brand and buttons"), colourRow("success"),
  ].join("");
  const extraColorRows = [
    colourRow("accent"), colourRow("error"), colourRow("brand_secondary"), colourRow("surface_wash"),
    colourRow("border"), colourRow("button_primary_bg"), colourRow("button_primary_text"), colourRow("button_secondary_bg"),
  ].join("");

  const advRows = THEME_RECORD_ROLE_KEYS.map((key) => advancedHexRow("roles", key, theme.roles[key], theme.id)).join(
    "\n          ",
  );
  // Advanced hex rows for the 7 extra_roles — "" (empty input) for an unset
  // one rather than inventing a fake default; typing a hex here PATCHes
  // exactly like an original role's row (mergeThemeBody/validateThemeBody
  // now accept `extra_roles.<key>`, P6b round 2).
  const extraAdvRows = THEME_RECORD_EXTRA_ROLE_KEYS.map((key) =>
    advancedHexRow("extra_roles", key, theme.extra_roles?.[key] ?? "", theme.id),
  ).join("\n          ");

  const buttonStyle = theme.button_style ?? {};

  // §8.4: editor controls (LEFT-of-center) beside the live canvas (RIGHT-of-
  // center) — pack regions 8.4-editor-controls / 8.4-live-canvas, both
  // nested INSIDE the SAME outer CENTER column (rails stay 300/320,
  // unchanged — only this column's OWN internal layout gains a second
  // child). All EXISTING editor content below is UNCHANGED.
  //
  // R2 P6 (measured layout defect, owner clause ③): this row had NO
  // flex-wrap and an UNSHRINKABLE flex:0 0 340px canvas, so on any viewport
  // where the centre column's inner width fell below <editor>+26+340 the
  // flexible editor child absorbed the entire deficit and computed to
  // width 0 — every §10.3/§10.4 control it holds was hidden. Measured on
  // the real page BEFORE that change: editor width 0px @1280, 24px @1366,
  // 98px @1440 — i.e. broken on every ordinary laptop; only ≥~1650 rendered.
  // P6 fixed the collapse by letting the INNER row wrap (canvas under the
  // controls) with the canvas at flex:0 1 340px + min-width:0, so a wrapped
  // canvas fits a narrow column instead of overflowing it while keeping its
  // designed 340px wherever there is room.
  //
  // R2 P8-CLOSE SLICE F-A (review-p8-program D-2) — "BESIDE" NOW HOLDS AT
  // 1280, THE OWNER'S OWN MOCK WIDTH. Every number here is a
  // getBoundingClientRect measured on THIS page (chromium, wrangler dev on
  // 127.0.0.1:8951, a theme open), never arithmetic in prose:
  //
  //   WHY THE PRIOR FIX ONLY EVER CURED ≥1600. The knob it moved was the
  //   inner row's floor (editor min-width 300 -> 258, so 258 + 26 gap + 340
  //   canvas = the 624px centre-inner that a 1600 viewport measures). But the
  //   width that starved the anatomy comes from the OUTER row: .tm-body hands
  //   this column what is left after the two pinned rails, and it sized
  //   itself by a 348px basis. Measured at HEAD 1dbf1783: 1600 -> centre 680
  //   (inner 624), editor x603 y165 w258, canvas x887 y165 w340 = BESIDE;
  //   1280 -> centre 360 (inner 304), editor w304 at y165 but canvas w304 at
  //   y2104, i.e. 1939px BELOW the controls. An operator picking a colour at
  //   1280 saw no live preview at all without a ~2000px scroll.
  //
  //   WHAT 1280 PHYSICALLY HAS. The design pack renders its 1280 mock
  //   (docs/leadgen/rework/design-pack/themes.html, PIN 8.4-themes-tab-
  //   layout) in a 1238px shell — the mock draws NO admin nav — and splits it
  //   300 list | 618 centre (inner 574 = editor 208 + 26 gap + canvas 340) |
  //   320 A/B. On the REAL page the admin nav takes 250px and .admin-content
  //   24px a side, so at a 1280 viewport .tm-body measures 980, not 1238: four
  //   columns here need 300 + 680 + 320 = 1300 of .tm-body (the mock's own
  //   1194 omits this pane's 56px of padding, which the 680 below accounts
  //   for) and only 980 exist. Four columns at 1280
  //   are therefore arithmetically impossible HERE, and the pin that must
  //   survive is the one the pack's own header states — "a live real-section
  //   canvas beside the editor" with "rail widths (300/320) ... kept exactly
  //   as built".
  //
  //   THE KNOB IS THIS COLUMN'S BASIS, because that is what .tm-body's
  //   flex-wrap breaks lines on. 680 is not chosen, it is the sum of the four
  //   declarations below: 258 (the editor's own shrink floor) + 26 (the row
  //   gap) + 340 (the canvas's designed width) + 56 (this pane's 28px-a-side
  //   padding). So this column can never be handed less room than BESIDE
  //   costs: where a line cannot seat 300 + 680 + 320 = 1300, .tm-body wraps
  //   the LAST rail (the A/B panel, DOM order kept) underneath instead of
  //   shaving the centre. test/leadgen-p8-close-fa.test.ts pins that identity
  //   against these four real declarations, so a future edit to any one of
  //   them cannot silently break the sum.
  //
  //   PASS-AFTER, measured at eight widths (fresh load AND theme-opened, same
  //   numbers on both): editor.y == canvas.y and canvas.w == 340 at 1600
  //   (editor 258, rail still beside at y141), 1500 (editor 478), 1440 (418),
  //   1366 (344), 1280 (258, editor x603 y165 / canvas x887 y165, dy=0),
  //   1200 (478) and 1024 (302) — the A/B rail wrapping below at every width
  //   under 1600 (1280: x275 y2243 w320, reachable: .tm-body scrollTop 1470
  //   brings it into the viewport). 1600 is BYTE-IDENTICAL to HEAD. 375 is
  //   untouched: all three columns stacked, editor 285 / canvas 285 at
  //   dy=2003, document.scrollWidth == innerWidth == 375. The two font
  //   selects fit every one of their 18 offered option labels at all eight
  //   widths (N7, widest "Playfair Display" 98.49px in a 282px box).
  //
  //   THE TRADE, STATED: between 1280 and 1599 the A/B panel is no longer
  //   BESIDE the editor. The threshold is .tm-body 1300 = a 1600 viewport,
  //   DRIVEN both ways: at 1494/1500/1550/1574 (.tm-body 1194..1274) the rail
  //   lands at y1778 while list and centre sit at y141 — NOT beside — and only
  //   at 1600 (.tm-body 1300) do all four share the line. An earlier version of
  //   this comment claimed "four columns fit from a 1194px .tm-body, i.e. ~1494
  //   viewport": FALSE, and false for the reason this file keeps re-learning —
  //   it reused the mock's 1194 and dropped this pane's own 56px of padding.
  //   Keeping four columns below 1600 would need the editor at the mock's 208,
  //   under the 258 floor N7 was fixed at, so one uniform anatomy with the
  //   editor never below its own floor was chosen instead. No media query:
  //   the trigger is .tm-body's OWN width,
  //   so the ?embed=1 standalone shell (no admin nav) degrades on the same
  //   rule — it simply reaches the four-column line sooner.
  return `<div data-pin="8.4-center-pane" style="flex:1 1 680px;overflow-y:auto;padding:24px 28px;min-width:0">
    <nav class="tm-jumps" aria-label="Theme shortcuts">${jumpLinks}</nav>
    <div class="tm-tabs" role="tablist" aria-label="Theme settings">${tabButtons}</div>
    <div style="display:flex;flex-wrap:wrap;gap:26px;align-items:flex-start">
    <div style="flex:1 1 240px;min-width:258px" data-pin="8.4-editor-controls">
    <div id="tm-panel-editor" role="tabpanel" aria-labelledby="tm-tab-colours">
      <div style="display:flex;align-items:center;gap:13px;margin-bottom:5px">
        <span${swatchBinding(theme.id)} style="width:40px;height:40px;border-radius:10px;flex:0 0 auto;background:${safeHex(theme.roles.brand_primary)}"></span>
        <!-- R4a E3-NEW-6: the server already supports PATCH {name}
             (themes-handlers.ts mergeThemeBody/validateThemeBody) — this
             was the only missing piece: an input to send it. Reuses the
             SAME patchTheme() ES5 helper every other control here calls. -->
        <input type="text" id="tm-theme-name" class="tm-name-input" data-tm-name data-theme-id="${escapeHtml(theme.id)}" value="${escapeHtml(theme.name)}" maxlength="80" aria-label="Theme name" style="font-size:21px;font-weight:800;color:${TM_COLOR.themeTitle};border:1px solid transparent;border-radius:6px;padding:2px 6px;margin:-2px -6px;background:transparent;min-width:0;flex:1 1 auto" />
      </div>
      <div style="font-size:12.5px;color:${TM_COLOR.themeUse};margin-bottom:24px">${escapeHtml(themeUseLine(matches))}</div>
      <div class="tm-library-buttons">
        <button type="button" class="btn btn-sm btn-outline" data-tm-rename>Rename</button>
        <button type="button" class="btn btn-sm btn-outline" data-tm-copy="${escapeHtml(theme.id)}">Copy</button>
      </div>

      <div id="tm-panel-colours">
      <div data-colour-tabs data-tm-subtabs role="group" aria-label="Colour settings">
        ${themeSubtab("tm-colours-main-tab", "tm-colours-main", "Main", true)}
        ${themeSubtab("tm-colours-readable-tab", "tm-readability", "Readable")}
        ${themeSubtab("tm-colours-links-tab", "tm-colours-links", "Links")}
      </div><div data-colour-main id="tm-colours-main" role="region" aria-labelledby="tm-colours-main-tab">
      <div role="status" aria-live="polite"><button type="button" id="tm-read-warning" aria-controls="tm-readability" hidden></button>
        <button type="button" id="tm-read-quick-fix" hidden>Use it</button></div>
      <div style="font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:${TM_COLOR.sectionEyebrow};margin-bottom:13px">Colors — semantic roles</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px 22px;margin-bottom:11px">
        ${colorRows}
      </div>
      <div style="display:flex;align-items:flex-start;gap:8px;background:${TM_COLOR.noteBg};border-radius:9px;padding:11px 13px;font-size:11.5px;color:${TM_COLOR.noteText};line-height:1.45;margin-bottom:24px"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" style="flex:0 0 auto;margin-top:1px"><path d="M12 3l7 4v5c0 4-3 7-7 9-4-2-7-5-7-9V7z" stroke="${TM_COLOR.noteIcon}" stroke-width="1.7"/></svg>Components reference these roles, never fixed shades — change one here and every question in the funnel reskins.</div>

      <div style="font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:${TM_COLOR.sectionEyebrow};margin-bottom:13px">More colours (8)</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px 22px;margin-bottom:24px">
        ${extraColorRows}
      </div>
      ${colourModeHtml(theme.extra_roles?.button_primary_bg?.toLowerCase() === theme.roles.brand_primary.toLowerCase())}
      </div>
      ${renderReadability(theme, primaryUsage(matches)?.funnelPublicId, tokens)}
      <div id="tm-colours-links" role="region" aria-labelledby="tm-colours-links-tab" hidden>${colourLinksHtml(false)}</div>
      </div>

      <div id="tm-panel-type">
      <div style="font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:${TM_COLOR.sectionEyebrow};margin-bottom:13px">Typography</div>
      <div data-tm-subtabs role="group" aria-label="Typography settings">
        ${themeSubtab("tm-type-fonts-tab", "tm-type-fonts", "Fonts", true)}
        ${themeSubtab("tm-type-sizes-tab", "tm-type-sizes", "Sizes")}
      </div>
      <div id="tm-type-fonts" role="region" aria-labelledby="tm-type-fonts-tab">
      ${fontPictures(theme.typography.headline_font)}
      <div data-pin="8.4-typography-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-bottom:14px">
        ${fontSelectRow("tm-headline-font", "All heading fonts", theme.typography.headline_font, theme.id)}
        ${fontSelectRow("tm-body-font", "Body font", theme.typography.body_font, theme.id)}
      </div>
      ${headlineTypeSelectRow("tm-headline-weight", "Headline weight", "headline_weight", HEADLINE_WEIGHT_OPTS, theme.typography.headline_weight, theme.id)}
      </div>
      <div id="tm-type-sizes" role="region" aria-labelledby="tm-type-sizes-tab" hidden>
      <label for="tm-body-px">Body text size, exact</label>
      <div class="tm-body-size"><input type="number" id="tm-body-px" min="10" max="24" step="any" value="${theme.typography.base_px}" data-theme-id="${escapeHtml(theme.id)}" aria-describedby="tm-body-px-range">
        <span id="tm-body-px-range">px (10–24)</span></div>
      <div id="tm-body-px-error" role="alert" hidden>Enter a size from 10 to 24 px.</div>
      <!-- P6b round 2 (deliverable 3) — the display-only size ramp
           (theme.ts ThemeRecordTypography.display_size), mirroring the
           inline theme editor's SAME "Display size" control (Round-4 P6b
           round 1, ui-quotes.ts). Absent ⇒ "m" (base) ⇒ identity. -->
      <div style="max-width:50%;margin-bottom:24px"><div style="font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:6px">Display size</div>${segmentedControl("typography", "display_size", DISPLAY_SIZE_OPTS, theme.typography.display_size ?? "m", theme.id)}</div>
      <div data-pin="g-headline-type" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:6px">
        ${headlineTypeSelectRow("tm-headline-px", "Headline size (px)", "headline_px", HEADLINE_PX_OPTS, theme.typography.headline_px, theme.id)}
      </div>
      <div style="font-size:11.5px;color:${TM_COLOR.subtitle};line-height:1.45;margin-bottom:24px">An exact headline size replaces the Display size above for question headlines on every screen width.</div>
      ${renderSizeScale(theme.id, tokens)}
      </div>
      </div>

      <div id="tm-panel-shapes">
      <div style="font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:${TM_COLOR.sectionEyebrow};margin-bottom:6px">Buttons &amp; inputs — the shared size language</div>
      <div style="font-size:11.5px;color:${TM_COLOR.subtitle};line-height:1.45;margin-bottom:13px">Every question inherits these. A section can override a single field on its canvas — that field then shows as <b style="color:${TM_COLOR.footerStrong}">Custom</b>.</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:12px">
        <div><div style="font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:6px">Field height</div>${segmentedControl("controls", "field_height", FIELD_HEIGHT_OPTS, theme.controls.field_height, theme.id)}</div>
        <div><div style="font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:6px">Button size</div>${segmentedControl("controls", "button_size", BUTTON_SIZE_OPTS, theme.controls.button_size, theme.id)}</div>
      </div>
      <div style="max-width:50%;margin-bottom:24px"><div style="font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:6px">Corners</div>${segmentedControl("controls", "corners", CORNERS_OPTS, theme.controls.corners, theme.id)}</div>

      <!-- P6b round 2 (deliverable 3) — the button-style triple
           (theme.ts ThemeRecord.button_style.{fill,layout,selected}),
           mirroring the inline editor's SAME 3 controls exactly (same
           enums/labels). All 3 independently optional; absent ⇒ today's
           look (fill/grid/wash). -->
      <div style="font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:${TM_COLOR.sectionEyebrow};margin-bottom:6px">Button style</div>
      <div style="font-size:11.5px;color:${TM_COLOR.subtitle};line-height:1.45;margin-bottom:13px">Three independent looks — mix and match; each defaults to today's look.</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:12px">
        <div><div style="font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:6px">Fill</div>${segmentedControl("button_style", "fill", BUTTON_FILL_OPTS, buttonStyle.fill ?? "fill", theme.id)}</div>
        <div><div style="font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:6px">Answer layout</div>${segmentedControl("button_style", "layout", BUTTON_LAYOUT_OPTS, buttonStyle.layout ?? "grid", theme.id)}</div>
      </div>
      <div style="max-width:50%;margin-bottom:24px"><div style="font-size:12px;font-weight:600;color:${TM_COLOR.fieldLabel};margin-bottom:6px">Selected style</div>${segmentedControl("button_style", "selected", BUTTON_SELECTED_OPTS, buttonStyle.selected ?? "wash", theme.id)}</div>

      ${shapes.map(slot => renderThemeSettings(theme, slot)).join("")}
      </div>

      <div style="height:1px;background:${TM_COLOR.topbarBorder};margin-bottom:16px"></div>
      <button type="button" id="tm-adv-toggle" class="tm-adv-toggle" style="display:flex;align-items:center;gap:9px;padding:12px 14px;border:1px solid ${TM_COLOR.advBorder};border-radius:10px;cursor:pointer;width:100%;background:transparent;text-align:left">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 3l7 4v5c0 4-3 7-7 9-4-2-7-5-7-9V7z" stroke="${TM_COLOR.advIcon}" stroke-width="1.7"/></svg>
        <div style="flex:1"><div style="font-size:12.5px;font-weight:700;color:${TM_COLOR.advTitle}">Advanced — exact hex &amp; tokens</div><div style="font-size:11px;color:${TM_COLOR.advSub}">for developers</div></div>
        <span data-tm-brand-code style="font-family:'Roboto Mono',monospace;font-size:11px;color:${TM_COLOR.monoText};background:${TM_COLOR.monoBg};padding:2px 8px;border-radius:5px">brand ${escapeHtml(theme.roles.brand_primary)}</span>
        <svg id="tm-adv-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M9 6l6 6-6 6" stroke="${TM_COLOR.advChevron}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="rotate(0)" transform-origin="12 12"/></svg>
      </button>
      <div id="tm-adv-body" hidden style="padding:6px 2px 0">
        <div style="font-size:11.5px;color:${TM_COLOR.roleSub};line-height:1.5;margin:6px 0 11px">For developers. Renaming these can unlink Offer mappings.</div>
          ${advRows}
          ${extraAdvRows}
      </div>
      <div style="height:1px;background:${TM_COLOR.topbarBorder};margin:20px 0 16px"></div>
      <button type="button" id="tm-delete-theme" class="tm-delete-theme" data-tm-delete-theme="${escapeHtml(theme.id)}" data-tm-delete-theme-name="${escapeHtml(theme.name)}" style="display:inline-flex;align-items:center;gap:7px;padding:8px 13px;border:1px solid ${TM_COLOR.cardBorder};border-radius:8px;cursor:pointer;background:transparent;color:${TM_COLOR.errText};font-weight:600;font-size:12.5px">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M4 7h16M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m2 0v13a1 1 0 01-1 1H8a1 1 0 01-1-1V7h10z" stroke="${TM_COLOR.errText}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
        Delete theme
      </button>
    </div>
    ${tabs.map(({ key, sections }) =>
      `<div id="tm-panel-${key}" role="tabpanel" aria-labelledby="tm-tab-${key}" hidden>${sections.map(section => renderThemeSettings(theme, section)).join("")}</div>`,
    ).join("")}
    </div>
    <div style="flex:0 1 340px;min-width:0" data-pin="8.4-live-canvas">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <span style="font-size:11px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:${TM_COLOR.sectionEyebrow}">Live preview — this theme</span>
        <span style="font-size:10.5px;color:${TM_COLOR.roleSub};font-weight:600">server-rendered</span>
      </div>
      ${canvasHtml}
    </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// RIGHT — A/B assignment panel (golden :704-717, contract §10.5, READ-ONLY)
// ---------------------------------------------------------------------------

function abBarSegment(pctBp: number, hex: string, themeId: string | null): string {
  const pct = pctBp / 100;
  return `<div${swatchBinding(themeId)} style="width:${pct}%;background:${safeHex(hex)}"></div>`;
}

function renderAbTestBox(primaryFunnelVariants: VariantThemeUsage[], themesById: Map<string, ThemeRecord>): string {
  if (primaryFunnelVariants.length === 0) return "";
  const rows = primaryFunnelVariants
    .map((v) => {
      const theme = v.themeId !== null ? themesById.get(v.themeId) : undefined;
      const themeName = theme?.name ?? "—";
      const brandHex = theme?.roles.brand_primary ?? TM_COLOR.neutralGray;
      const pct = v.trafficAllocationBp / 100;
      return `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:9px"><div style="display:flex;align-items:center;gap:9px">${bigSwatchSmall(brandHex, v.themeId)}<div><div style="font-size:12.5px;font-weight:700;color:${TM_COLOR.variantLabel}">Variant ${escapeHtml(v.variantLabel)}</div><div data-tm-name-label="${escapeHtml(v.themeId)}" style="font-size:10.5px;color:${TM_COLOR.variantSub}">${escapeHtml(themeName)}</div></div></div><span style="font-size:13px;font-weight:800;color:${TM_COLOR.pct}">${pct}%</span></div>`;
    })
    .join("\n        ");
  const bar = primaryFunnelVariants
    .map((v) => abBarSegment(v.trafficAllocationBp, (v.themeId !== null ? themesById.get(v.themeId)?.roles.brand_primary : undefined) ?? TM_COLOR.neutralGray, v.themeId))
    .join("");
  const note =
    primaryFunnelVariants.length > 1
      ? `<div style="font-size:11.5px;color:${TM_COLOR.rightNote};line-height:1.5;margin-bottom:18px">Both variants share the same questions — only the theme differs. Promote the winner to 100% from the quote's <b style="color:${TM_COLOR.rightNoteStrong}">A/B</b> tab.</div>`
      : "";
  return `<div style="border:1px solid ${TM_COLOR.rightBorder};border-radius:12px;padding:15px;margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:700;color:${TM_COLOR.abHeading};margin-bottom:14px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M4 7h7v13H4zM13 4h7v16h-7z" stroke="${TM_COLOR.abIcon}" stroke-width="1.8" stroke-linejoin="round"/></svg>A/B test · Theme</div>
        ${rows}
        <div style="height:8px;border-radius:5px;overflow:hidden;display:flex">${bar}</div>
      </div>
      ${note}`;
}

function bigSwatchSmall(hex: string, themeId: string | null): string {
  return `<span${swatchBinding(themeId)} style="width:26px;height:26px;border-radius:7px;background:${safeHex(hex)}"></span>`;
}

function renderRightPanel(
  selectedThemeId: string,
  usage: VariantThemeUsage[],
  themesById: Map<string, ThemeRecord>,
): string {
  const matches = usageForTheme(usage, selectedThemeId);
  const primary = primaryUsage(matches);
  const primaryFunnelVariants = primary !== null ? variantsForFunnel(usage, primary.funnelId) : [];
  const others = otherFunnelsUsing(usage, selectedThemeId, primary?.funnelId ?? null);

  const inThisQuote =
    primary !== null
      ? `<div style="font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:${TM_COLOR.rightEyebrow};margin-bottom:4px">In this quote</div>
      <div style="font-size:15px;font-weight:800;color:${TM_COLOR.rightFunnel};margin-bottom:16px">${escapeHtml(primary.funnelName)}</div>
      ${renderAbTestBox(primaryFunnelVariants, themesById)}`
      : "";

  const otherRows =
    others.length > 0
      ? others
          .map(
            (o) =>
              `<div style="font-size:12.5px;color:${TM_COLOR.otherText};display:flex;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid #F1F3F7"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M4 7h16v13H4z" stroke="${TM_COLOR.otherIcon}" stroke-width="1.7"/><path d="M4 11h16" stroke="${TM_COLOR.otherIcon}" stroke-width="1.7"/></svg>${escapeHtml(o.funnelName)} · Variant ${escapeHtml(o.variantLabel)}</div>`,
          )
          .join("\n      ")
      : `<div style="font-size:12.5px;color:${TM_COLOR.otherEmpty};padding:9px 0">No others yet.</div>`;

  return `<div style="flex:0 0 320px;background:#fff;border-left:1px solid ${TM_COLOR.topbarBorder};overflow-y:auto;padding:20px 18px">
      ${inThisQuote}
      <div style="font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:${TM_COLOR.rightEyebrow};margin-bottom:9px">Other funnels using this theme</div>
      ${otherRows}
    </div>`;
}

// ---------------------------------------------------------------------------
// Styles (hover/focus states — DC `style-hover` translated to real :hover,
// mirroring ui-section-studio.ts's SECTION_STUDIO_STYLES convention)
// ---------------------------------------------------------------------------

// WHAT WRAPS AT WHICH WIDTH — P8-CLOSE SLICE F-A (review-p8-program D-2).
// .tm-body is the OUTER row (list / centre / A/B rail). Its flex-wrap breaks
// lines on the items' hypothetical sizes: 300 (list) + the centre pane's basis
// + 320 (A/B rail). renderCenterEditor derives that basis as 680 = 258 editor
// floor + 26 gap + 340 canvas + 56 padding, i.e. exactly what the §8.4
// "canvas beside the editor" anatomy costs, so the centre can never be handed
// less room than "beside" needs. Driven on the real page (chromium, wrangler
// dev; a theme open; identical numbers on a fresh load and after opening a
// theme through the list rail):
//   .tm-body 1300 (1600 viewport) -> ONE line, all three columns beside each
//     other; centre 680 -> inner 624 -> editor x603 y165 w258 / canvas x887
//     y165 w340. BYTE-IDENTICAL to HEAD 1dbf1783.
//   .tm-body 980 (1280 viewport) -> 1300 > 980, so the LAST item (the A/B
//     rail) takes its own line at x275 y2243 w320; the list stays beside the
//     centre, which grows to 980 - 300 = 680 -> the SAME 624px inner row and
//     the SAME 258/340 split as 1600. Before this fix the centre was 360
//     (inner 304) and the canvas wrapped to y2104, 1939px BELOW the editor.
//   .tm-body 1200/1140/1066 (1500/1440/1366) -> rail below, centre 900/840/766
//     -> editor 478/418/344, canvas 340, still beside.
//   .tm-body 900/724 (1200/1024) -> the centre no longer fits beside the 300px
//     list either, so it takes a full line and gets more room still (editor
//     478/302, canvas 340, beside).
//   .tm-body 341 (375) -> all three columns stack, exactly as before (editor
//     285, canvas 285 at dy 2003, document.scrollWidth == innerWidth == 375).
// Every wrapped column is reached by .tm-body's own overflow-y:auto (driven at
// 1280: scrollTop 1470 brings the A/B rail into the viewport).
export const THEME_MGR_STYLES = `
${COLOUR_TOOLS_STYLE}
${THEME_FONT_PREVIEW_CSS}
.tm-library-nav,.tm-library-page{background:var(--c-bg);color:var(--c-text)}
.tm-library-nav,.tm-device,.tm-library-buttons{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.tm-library-nav{padding:6px 18px;border-bottom:1px solid var(--c-border)}
.tm-library-nav a,.tm-device a{color:inherit;text-decoration:none;padding:5px 10px}
.tm-library-nav [aria-current],.tm-device [aria-current]{font-weight:700;box-shadow:inset 0 -2px currentColor}
.tm-library-buttons,.tm-device{margin-bottom:14px}
.tm-library-page{padding:18px;overflow:auto;min-height:0;flex:1}
.tm-library-page label{display:block;max-width:34em;font-weight:600}
.tm-library-page select{display:block;width:100%;margin-top:4px}
.tm-library-funnels ul{list-style:none;margin:4px 0 16px;padding:0;max-height:11em;overflow:auto}
.tm-library-funnels li{display:flex;align-items:baseline;gap:14px;padding:4px 0}
.tm-library-funnels [aria-current]{font-weight:700}
.tm-library-scroll{max-width:100%;overflow:auto}
.tm-library-scroll [data-tm-device]{margin:0 auto}
.tm-library-scroll iframe{height:65vh}
[data-tm-subtabs]{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 12px}
[data-tm-subtabs] button{font:inherit;color:inherit;background:transparent;border:0;padding:4px 9px;cursor:pointer}
[data-tm-subtabs] [aria-pressed="true"]{font-weight:700;box-shadow:inset 0 -2px currentColor}
#tm-readability{font-size:13px}
#tm-read-results table,#tm-size-scale{border-collapse:collapse;width:100%;margin-bottom:12px}
#tm-read-results caption,#tm-size-scale caption,.tm-font-pictures legend{font-weight:700;text-align:left;margin-bottom:8px}
#tm-read-results th,#tm-read-results td,#tm-size-scale th,#tm-size-scale td{text-align:left;padding:6px 3px;vertical-align:top;border-bottom:1px solid ${TM_COLOR.divider}}
#tm-size-scale{font-size:13px;font-variant-numeric:tabular-nums}
#tm-read-results [data-tm-suggestion-for] button{margin:4px 4px 0 0}
#tm-read-warning{font:inherit;text-align:left;background:transparent;color:inherit;border:0;padding:0;margin-bottom:12px;text-decoration:underline;cursor:pointer}
.tm-font-pictures{border:0;padding:0;margin:0 0 12px}
.tm-font-pictures div{display:flex;gap:5px;flex-wrap:wrap}
.tm-font-pictures button{border:1px solid ${TM_COLOR.lineControl};border-radius:7px;background:transparent;color:inherit;padding:6px 9px;cursor:pointer}
.tm-font-pictures b{display:block;font-size:18px}
.tm-font-pictures [aria-pressed="true"]{outline:2px solid currentColor;outline-offset:-2px}
.tm-font-note{font-size:11.5px;color:${TM_COLOR.subtitle};margin-top:5px}
.tm-body-size{display:flex;align-items:center;gap:8px;margin:5px 0 16px}
.tm-body-size input{width:6em}
.tm-pair{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;overflow-wrap:anywhere}
.tm-compare:not([open])+.tm-pair>div+div{display:none}
.tm-compare[open]+.tm-pair{grid-template-columns:repeat(2,minmax(0,1fr))}
.tm-pair>div{display:grid;grid-template-rows:auto 1fr;grid-row:span 2;grid-template-rows:subgrid;min-width:0}
.tm-jumps{display:flex;gap:16px;flex-wrap:wrap;margin-bottom:12px}
.tm-jumps a{color:${TM_COLOR.navy};text-decoration:underline;text-underline-offset:3px}
.tm-tabs{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:18px;border-bottom:1px solid ${TM_COLOR.divider}}
.tm-tabs [role="tab"]{border:0;border-bottom:2px solid transparent;background:transparent;color:${TM_COLOR.fieldLabel};padding:7px 9px;cursor:pointer;font:inherit;text-decoration:none}
.tm-tabs [aria-selected="true"]{border-bottom-color:${TM_COLOR.navy};color:${TM_COLOR.navy};font-weight:700}
.tm-jump-highlight{outline:2px solid ${TM_COLOR.navy};outline-offset:2px;scroll-margin-top:min(180px,30vh)}
.tm-back:hover{background:${TM_COLOR.backHover};border-color:${TM_COLOR.backHoverBorder}}
.tm-new-theme:hover{background:${TM_COLOR.navyHover}}
.tm-font-select-wrap:hover{border-color:${TM_COLOR.backHoverBorder}}
.tm-colour{width:40px;height:40px;flex:none;padding:0;border:1px solid ${TM_COLOR.swatchBorder};border-radius:10px;overflow:hidden;background:transparent;cursor:pointer}
.tm-colour::-webkit-color-swatch-wrapper{padding:0}
.tm-colour::-webkit-color-swatch{border:0}
.tm-colour::-moz-color-swatch{border:0}
.tm-colour-tools{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin:4px 0;font-size:12px}
.tm-colour-tools button{font:inherit;color:inherit;cursor:pointer}
.tm-colour-tools [data-tm-pick-screen],.tm-colour-tools [data-tm-pick-logo]{background:transparent;border:0;padding:2px 0;text-align:left;text-decoration:underline}
.tm-logo-palette{flex-basis:100%}
.tm-logo-palette button{width:24px;height:24px;margin:2px;border:1px solid currentColor;border-radius:4px;vertical-align:middle}
.tm-logo-palette input{max-width:100%}
.tm-adv-toggle:hover{background:${TM_COLOR.advHoverBg}}
.tm-adv-toggle:focus-visible{outline:2px solid ${TM_COLOR.navy};outline-offset:2px}
[data-tm-seg]:hover{opacity:.85}
/* R4a E3-NEW-6: the theme-name input reads as plain text until touched. */
.tm-name-input:hover,.tm-name-input:focus{border-color:${TM_COLOR.backHoverBorder};background:#fff}
.tm-name-input:focus-visible{outline:2px solid ${TM_COLOR.navy};outline-offset:1px}
/* P6b: the SAME literal #FBEEEC the #tm-error banner already uses (renderTopBar) -- no new hex. */
.tm-delete-theme:hover{border-color:${TM_COLOR.errText};background:#FBEEEC}
/* Conductor ruling (gate1c-unmasked defect): this shell had NO height bound
   at all (only min-height:0, a flex-shrink enabler, not a ceiling) while its
   3 columns (LEFT list / CENTER editor / RIGHT panel, below) each already
   carry their OWN overflow-y:auto -- inert without a bounded ancestor to
   scroll WITHIN, so the "YOUR THEMES" list (and, structurally, every other
   column) just grew the whole page taller with every accumulated theme
   record instead of scrolling internally. Grounded in the page's own layout
   system (templates/layout.ts): --header-h is 60px (.admin-header, sticky)
   and .admin-content carries a 24px top padding before this shell starts --
   104px consumed above it, plus a matching 24px breathing gap below (the
   same value as the top padding, for visual symmetry) = 108px. overflow:
   hidden (already set below) clips anything that still doesn't fit within
   that bound; the per-column overflow-y:auto is what actually makes the
   list (and the other 2 columns) scroll internally instead.  */
.tm-shell{position:relative;display:flex;flex-direction:column;min-height:0;height:calc(100vh - 108px);border-radius:14px;overflow:hidden;border:1px solid #C4CCD9;background:${TM_COLOR.appBg}}
/* R2 P8-3 FIX ROUND F10 (review-p8-3b MAJOR-1) -- THE THREE COLUMNS MUST BE
   ABLE TO STACK. This row was nowrap with two unshrinkable rails
   (flex:0 0 300px / flex:0 0 320px), so the whole deficit landed on the
   centre column. MEASURED on the real page (chromium, 127.0.0.1:8901) BEFORE
   this change: at 375 .tm-body is 341px wide with scrollWidth 676, the centre
   editor pane computes to 56px, [data-pin="8.4-editor-controls"] sits at
   x=345 w=300 (right edge 645, 270px past the viewport), #tm-headline-font
   and #tm-body-font are 282px with 6% of their width inside the viewport,
   and the right rail (x=373) is entirely off-screen -- while
   document.scrollWidth == innerWidth, so nothing on screen says so.
   flex-wrap lets the line break instead, keyed on the row's OWN width (the
   real constraint: the admin sidebar is present at 1280 and gone at 375, so
   no viewport media query describes it correctly). overflow-y:auto is what
   makes the stacked columns reachable: .tm-shell is overflow:hidden with a
   fixed height, and each column's own overflow-y:auto is inert once the
   columns are lines rather than side-by-side items.
   WHAT WRAPS AT WHICH WIDTH: the paragraph that used to close this comment
   ("1280 IS UNCHANGED ... 300 + 348 + 320 = 968 <= 980 so it stays ONE line")
   was true of the centre pane's OLD 348px basis and is false of its current
   680 — P8-CLOSE slice F-A moved the line-break threshold on purpose. The
   replacement, with the driven per-width numbers, is the TS comment above this
   constant (search "WHAT WRAPS AT WHICH WIDTH") so the served bytes stay lean.
   */
.tm-body{flex:1 1 auto;display:flex;flex-wrap:wrap;overflow-y:auto;min-height:640px}
`;

// ---------------------------------------------------------------------------
// ES5 inline island — strict ES5 (var/function only; no arrow/const/let/
// backtick/async/spread/destructure/optional-chaining). Card selection and
// nav are plain <a href> per the ES5 guardrail's "prefer plain fetch without
// a complex island" steer; this script only wires the controls that must
// PATCH/POST (§10.4) plus the client-only Advanced disclosure toggle.
// ---------------------------------------------------------------------------

// Theme and auction slots use named form controls. Keep unedited stored keys
// when the endpoint replaces the group's JSON object.
export const DYN_SETTINGS_FIELDS_SCRIPT = `
  function readDynSettings(block) {
    var settings = JSON.parse(block.getAttribute('data-dyn-values') || '{}');
    var fields = block.querySelectorAll('input[name], select[name], textarea[name]');
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var name = field.getAttribute('name');
      var type = field.getAttribute('type');
      if (!name || field.disabled || (type === 'radio' && !field.checked)) { continue; }
      if (type === 'checkbox') { settings[name] = field.checked; }
      else if (type === 'number' || type === 'range') { settings[name] = field.value === '' ? null : Number(field.value); }
      else if (field.multiple && field.options) {
        settings[name] = Array.prototype.filter.call(field.options, function (option) { return option.selected; })
          .map(function (option) { return option.value; });
      } else { settings[name] = field.value; }
    }
    return settings;
  }
`;

export const THEME_MGR_SCRIPT = `
(function () {
  'use strict';

  ${THEME_LIBRARY_ACTIONS}

  function showError(msg) {
    var el = document.getElementById('tm-error');
    if (!el) { return; }
    if (msg) { el.textContent = msg; el.hidden = false; el.style.display = 'block'; }
    else { el.textContent = ''; el.hidden = true; el.style.display = 'none'; }
  }

  var canvas = document.querySelectorAll('.tm-canvas-frame')[0];
  var canvasError = document.querySelectorAll('.lg-theme-canvas-error')[0];
  var previewVersion = 0;
  var saveQueue = Promise.resolve();
  var readability;
  var recordColourRoles = ${JSON.stringify({ ...THEME_RECORD_ROLE_TO_TOKEN_ROLE, ...THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE })};
  var pendingTypography, loadingTypography;

  function refreshSizeScale() {
    var snapshot = pendingTypography;
    var table = document.getElementById('tm-size-scale');
    if (!snapshot || !table || loadingTypography === snapshot || document.getElementById('tm-type-sizes').hidden) return;
    var error = document.getElementById('tm-size-scale-error');
    loadingTypography = snapshot;
    error.hidden = true;
    table.setAttribute('aria-busy', 'true');
    fetch(table.getAttribute('data-href') + '&size_scale=' + encodeURIComponent(JSON.stringify(snapshot)), {
      method: 'GET', cache: 'no-store'
    }).then(function (response) {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(function (sizes) {
      if (pendingTypography !== snapshot) return;
      var cells = table.querySelectorAll('[data-size-token]');
      for (var i = 0; i < cells.length; i++) {
        var value = sizes[cells[i].getAttribute('data-size-token')];
        if (typeof value !== 'string') throw new Error();
        cells[i].textContent = value;
      }
      table.hidden = false;
      pendingTypography = null;
    }).catch(function () {
      if (pendingTypography !== snapshot) return;
      table.hidden = true;
      error.hidden = false;
    }).then(function () {
      if (loadingTypography !== snapshot) return;
      loadingTypography = null;
      table.setAttribute('aria-busy', 'false');
    });
  }

  var retrySizes = document.getElementById('tm-size-scale-retry');
  if (retrySizes) retrySizes.addEventListener('click', refreshSizeScale);

  function refreshCanvas(version) {
    fetch('${CANVAS_PREVIEW_PATH}', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Look-Version': '1' },
      body: canvas.getAttribute('data-tm-preview-body')
    }).then(function (res) {
      if (!res.ok) { throw new Error(); }
      return res.json();
    }).then(function (data) {
      if (version !== previewVersion) { return; }
      var preview = data && data.preview;
      if (!preview || typeof preview.css !== 'string' || typeof preview.html !== 'string') { throw new Error(); }
      canvas.setAttribute('srcdoc', '${CANVAS_DOC_HEAD}' + preview.css + '${CANVAS_DOC_BODY}' + preview.html + '${CANVAS_DOC_END}');
      canvas.parentNode.hidden = false;
      canvasError.hidden = true;
    }).catch(function () {
      if (version !== previewVersion) { return; }
      canvasError.textContent = 'Theme saved. The preview could not be refreshed.';
      canvasError.hidden = false;
    });
  }

  function applyLive(reply, patch) {
    previewVersion++;
    if (reply && reply.cache_refresh_warning) { showError(reply.cache_refresh_warning); }
    else if (canvas) { refreshCanvas(previewVersion); }

    var record = reply && reply.item;
    if (!record) { return; }
    var type = patch.typography;
    if (type && (type.base_px !== undefined || type.display_size !== undefined || type.headline_px !== undefined)) {
      pendingTypography = record.typography;
      refreshSizeScale();
    }
    if (readability) { readability.saved(patch); }
    var segs = document.querySelectorAll('[data-tm-seg]');
    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i];
      var top = seg.getAttribute('data-top') || 'controls';
      var group = seg.getAttribute('data-group');
      if (patch[top] && patch[top][group] !== undefined && record[top]) {
        var active = seg.getAttribute('data-value') === record[top][group];
        seg.setAttribute('aria-current', String(active));
        seg.setAttribute('style', active ? '${SEG_ACTIVE_STYLE}' : '${SEG_INACTIVE_STYLE}');
      }
    }
    // Shapes and Motion edit the same selected-answer style.
    if (patch.button_style && patch.button_style.selected) {
      var motion = document.querySelector('[data-l5-button-selected]');
      if (motion) {
        var selected = record.button_style.selected;
        var answer = record.dyn && record.dyn.motion && record.dyn.motion.selected === 'outline' ? 'outline' : 'filled';
        var previous = motion.getAttribute('data-l5-button-selected') === 'mark' ? 'tick' : answer;
        motion.setAttribute('data-l5-button-selected', selected);
        // Preserve a later radio edit while an earlier save is in flight.
        if (!(patch.dyn && patch.dyn.motion) && motion.querySelector('input[name="selected"][value="' + previous + '"]').checked) {
          var radios = motion.querySelectorAll('input[name="selected"]');
          for (var r = 0; r < radios.length; r++) { radios[r].checked = radios[r].value === (selected === 'mark' ? 'tick' : answer); }
        }
      }
    }
  }

  function patchTheme(themeId, body, onSaved, onError) {
    function save() {
      showError('');
      var patch = typeof body === 'function' ? body() : body;
      return fetch('/api/admin/leadgen/themes/' + encodeURIComponent(themeId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      }).then(function (res) {
        return (res.json ? res.json() : Promise.resolve(null)).catch(function () { return null; }).then(function (data) {
          if (!res.ok) { throw new Error((data && data.error) || ('Save failed (HTTP ' + res.status + ')')); }
          applyLive(data, patch);
          if (onSaved && data && data.item) { onSaved(data.item); }
        });
      }).catch(function (err) {
        var message = err && err.message ? err.message : 'Network error';
        showError(message);
        if (onError) { onError(message); }
      });
    }
    // Each PATCH merges into the stored record. A live editor can start the
    // next save as soon as the prior write completes, even during a slow preview.
    if (!canvas) { return save(); }
    saveQueue = saveQueue.then(save);
    return saveQueue;
  }

  // P6b round 2: generalized over data-top (defaulting to 'controls' --
  // byte-identical behavior for the 3 pre-existing segmented controls, which
  // now stamp data-top="controls" explicitly) so the SAME wiring drives the
  // NEW typography.display_size / button_style.fill/layout/selected
  // segments too, each nesting its patch under its OWN top-level key instead
  // of always assuming controls.
  function wireSegments() {
    var segs = document.querySelectorAll('[data-tm-seg]');
    var i;
    for (i = 0; i < segs.length; i++) {
      (function (el) {
        el.addEventListener('click', function () {
          if (el.getAttribute('aria-current') === 'true') { return; }
          var top = el.getAttribute('data-top') || 'controls';
          var group = el.getAttribute('data-group');
          var value = el.getAttribute('data-value');
          var themeId = el.getAttribute('data-theme-id');
          var patch = {};
          patch[top] = {};
          patch[top][group] = value;
          patchTheme(themeId, patch);
        });
      })(segs[i]);
    }
  }

  // Gap-fix G row 3: the two headline pickers send a NUMBER (the stored
  // type), or null for "Theme default" (clears the field).
  function wireHeadlineSelect(id) {
    var el = document.getElementById(id);
    if (!el) { return; }
    el.addEventListener('change', function () {
      var themeId = el.getAttribute('data-theme-id');
      var field = el.getAttribute('data-tm-headline-field');
      var patch = { typography: {} };
      patch.typography[field] = el.value === '' ? null : Number(el.value);
      patchTheme(themeId, patch);
    });
  }

  function wireFontSelect(id, field) {
    var el = document.getElementById(id);
    if (!el) { return; }
    var stacks = ${JSON.stringify(TM_FONT_PREVIEW_STACK)};
    var retiredFonts = ${JSON.stringify([...THEME_RECORD_FONT_LEGACY_NAMES])};
    var pictures = field === 'headline_font' ? document.querySelectorAll('[data-tm-font-picture]') : [];
    var confirmed = el.value, requested = confirmed;
    function paint(font) {
      el.style.fontFamily = stacks[font];
      Array.prototype.forEach.call(pictures, function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-tm-font-picture') === font));
      });
    }
    function updateOptions(font) {
      var isLegacy = retiredFonts.indexOf(font) !== -1;
      var note = document.querySelector('[data-tm-font-note="' + id + '"]');
      var group = el.querySelector('optgroup');
      if (isLegacy && !note) {
        var picture = document.querySelector('[data-tm-font-picture="' + font + '"]');
        note = document.createElement('div');
        note.setAttribute('data-tm-font-note', id);
        note.className = 'tm-font-note';
        note.textContent = picture ? picture.getAttribute('title') : '';
        el.parentNode.parentNode.appendChild(note);
      }
      if (note) note.hidden = !isLegacy;
      if (isLegacy && !group) {
        group = document.createElement('optgroup');
        group.setAttribute('label', note.textContent);
        el.appendChild(group);
      }
      Array.prototype.forEach.call(el.querySelectorAll('option'), function (option) {
        if (retiredFonts.indexOf(option.value) === -1) return;
        option.hidden = option.value !== font;
        if (group && option.parentNode !== group) group.appendChild(option);
      });
      if (group) group.hidden = !isLegacy;
      el.value = font;
    }
    function pick() {
      var font = el.value;
      if (font === requested) return;
      requested = font;
      paint(font);
      var patch = { typography: {} };
      patch.typography[field] = font;
      patchTheme(el.getAttribute('data-theme-id'), patch, function (record) {
        confirmed = record.typography[field];
        if (el.value === confirmed) updateOptions(confirmed);
      }, function () {
        if (el.value !== font) return;
        requested = el.value = confirmed;
        paint(confirmed);
      });
    }
    el.addEventListener('change', pick);
    Array.prototype.forEach.call(pictures, function (button) {
      button.addEventListener('click', function () {
        el.value = button.getAttribute('data-tm-font-picture');
        pick();
      });
    });
  }

  function wireBodySize() {
    var el = document.getElementById('tm-body-px');
    if (!el) return;
    var error = document.getElementById('tm-body-px-error');
    var confirmed = Number(el.value), requested = confirmed;
    el.addEventListener('change', function () {
      var size = Number(el.value);
      var valid = el.value !== '' && isFinite(size) && size >= Number(el.min || 10) && size <= Number(el.max || 24);
      el.setAttribute('aria-invalid', String(!valid));
      error.hidden = valid;
      if (!valid || size === requested) return;
      requested = size;
      patchTheme(el.getAttribute('data-theme-id'), { typography: { base_px: size } }, function (record) {
        confirmed = record.typography.base_px;
        el.setAttribute('value', String(confirmed));
      }, function () {
        if (size === requested) requested = confirmed;
      });
    });
  }

  function colourCode(value) {
    return value.replace(${SHORT_HEX}, '${EXPANDED_HEX}').toLowerCase();
  }

  function wireSubtabs() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-tm-subtabs]'), function (strip) {
      var buttons = strip.querySelectorAll('button');
      Array.prototype.forEach.call(buttons, function (button) {
        button.addEventListener('click', function () {
          Array.prototype.forEach.call(buttons, function (other) {
            var selected = button === other;
            other.setAttribute('aria-pressed', String(selected));
            document.getElementById(other.getAttribute('aria-controls')).hidden = !selected;
          });
          if (readability && button.id === 'tm-colours-readable-tab') readability.opened();
          if (button.id === 'tm-type-sizes-tab') refreshSizeScale();
        });
      });
    });
  }

  function mountReadability(save, isSaving) {
    var panel = document.getElementById('tm-readability');
    if (!panel) return;
    var results = document.getElementById('tm-read-results');
    var size = document.getElementById('tm-read-size');
    size.addEventListener('change', paint);
    var warn = document.getElementById('tm-warn-readability');
    var warning = document.getElementById('tm-read-warning');
    var quickFix = document.getElementById('tm-read-quick-fix');
    var error = document.getElementById('tm-read-error');
    var readableTab = document.getElementById('tm-colours-readable-tab');
    var pref = 'lg-theme.warn-readability';
    var scope = 'lg-theme.ignored.' + panel.getAttribute('data-scope') + '.' + panel.getAttribute('data-theme-id') + '.';
    var memory = {}, version = 0, stale = false, loading = false, fixing = false;
    var pickedRoles = [], mainSuggestion, focusAfterFix;
    function preference(key) {
      if (Object.prototype.hasOwnProperty.call(memory, key)) return memory[key];
      try { return window.localStorage.getItem(key); } catch (err) { return null; }
    }
    function remember(key, value) {
      memory[key] = value;
      try { window.localStorage.setItem(key, value); } catch (err) {}
    }
    function coloursOf(row) {
      return (row.getAttribute('data-fg-colour') + '/' + row.getAttribute('data-bg-colour')).toLowerCase();
    }
    function pairRow(id) { return results.querySelector('[data-tm-read-pair="' + id + '"]'); }
    function paint() {
      var count = 0, first, affected;
      var minimum = size.value === 'large' ? 3 : ${WCAG_AA_MIN_CONTRAST};
      Array.prototype.forEach.call(results.querySelectorAll('[data-tm-read-pair]'), function (row) {
        var ratio = row.getAttribute('data-ratio');
        if (ratio) row.querySelector('[data-tm-read-result]').textContent = Number(ratio) >= minimum ? 'Readable' : 'Hard to read';
      });
      var busy = stale || loading || fixing || isSaving();
      Array.prototype.forEach.call(results.querySelectorAll('[data-tm-suggestion-for]'), function (action) {
        var pair = action.getAttribute('data-tm-suggestion-for'), row = pairRow(pair);
        if (Number(row.getAttribute('data-ratio')) >= minimum) { action.hidden = true; return; }
        action.hidden = preference(scope + pair) === coloursOf(row);
        Array.prototype.forEach.call(action.querySelectorAll('[data-tm-use-colour]'), function (button) { button.disabled = busy; });
        if (action.hidden) {
          row.querySelector('[data-tm-read-result]').textContent = 'Ignored for this funnel';
        } else {
          count++;
          if (!first) first = row;
          if (!affected && (pickedRoles.indexOf(row.getAttribute('data-tm-fg')) !== -1 ||
              pickedRoles.indexOf(row.getAttribute('data-tm-bg')) !== -1)) affected = row;
        }
      });
      var shown = affected || first;
      mainSuggestion = shown && results.querySelector('[data-tm-suggestion-for="' + shown.getAttribute('data-tm-read-pair') + '"]').querySelector('[data-tm-use-colour]');
      quickFix.hidden = !warn.checked || !mainSuggestion || stale;
      quickFix.disabled = quickFix.hidden || busy;
      warning.hidden = !warn.checked || (error.hidden && (!count || stale));
      if (!error.hidden) {
        warning.textContent = 'The readability check could not be refreshed. Try again in Readable.';
      } else if (!warning.hidden) {
        var cells = shown.querySelectorAll('td');
        warning.textContent = cells[0].textContent + ' on ' + cells[1].textContent + ' (' + cells[2].textContent +
          ') is hard to read. Suggested ' + mainSuggestion.getAttribute('data-tm-use-colour') + '. ' +
          (count > 1 ? 'Review all ' + count + ' warnings' : 'Review warning') + ' in Readable.';
      }
    }
    function refresh() {
      var Parser = typeof DOMParser === 'function' ? DOMParser : window.DOMParser;
      var current = ++version;
      stale = true;
      error.hidden = true;
      if (!Parser) { error.hidden = false; paint(); return; }
      loading = true;
      results.setAttribute('aria-busy', 'true');
      paint();
      fetch(panel.getAttribute('data-href'), { method: 'GET', cache: 'no-store' }).then(function (response) {
        if (!response.ok) throw new Error();
        return response.text();
      }).then(function (html) {
        if (version !== current) return;
        var fresh = new Parser().parseFromString(html, 'text/html').getElementById('tm-readability');
        if (!fresh || fresh.getAttribute('data-theme-id') !== panel.getAttribute('data-theme-id') ||
            fresh.getAttribute('data-scope') !== panel.getAttribute('data-scope')) throw new Error();
        var incoming = fresh.querySelector('#tm-read-results');
        if (!incoming) throw new Error();
        // Move just the server-rendered table. The picker, toggle and tab
        // keep their focus and listeners throughout the live apply.
        results.textContent = '';
        while (incoming.firstChild) results.appendChild(incoming.firstChild);
        stale = false;
      }).catch(function () {
        if (version === current) error.hidden = false;
      }).then(function () {
        if (version !== current) return;
        loading = false;
        results.setAttribute('aria-busy', 'false');
        paint();
        if (focusAfterFix && !stale) {
          var active = document.activeElement;
          if (!active || active === document.body || active === focusAfterFix.button) {
            if (focusAfterFix.main && !document.getElementById('tm-colours-main').closest('[hidden]')) {
              (warning.hidden ? document.getElementById('tm-colours-main-tab') : warning).focus();
            } else if (!focusAfterFix.main && !panel.closest('[hidden]')) {
              (pairRow(focusAfterFix.pair) || readableTab).focus();
            }
          }
          focusAfterFix = null;
        }
      });
    }
    warn.checked = preference(pref) !== 'off';
    warn.addEventListener('change', function () {
      remember(pref, warn.checked ? 'on' : 'off');
      if (!warn.checked) {
        version++;
        loading = false;
        results.setAttribute('aria-busy', 'false');
      }
      if (warn.checked && stale) refresh();
      else paint();
    });
    warning.addEventListener('click', function () { readableTab.click(); readableTab.focus(); });
    function useSuggestion(button, trigger) {
      if (!button || stale || loading || fixing || isSaving() || button.disabled) return;
      var role = button.getAttribute('data-role'), colour = button.getAttribute('data-tm-use-colour');
      focusAfterFix = { button: trigger, main: trigger === quickFix,
        pair: button.closest('[data-tm-suggestion-for]').getAttribute('data-tm-suggestion-for') };
      fixing = true;
      paint();
      function failed() { focusAfterFix = null; }
      var saved;
      if (role === 'links') {
        saved = patchTheme(panel.getAttribute('data-theme-id'), { dyn: { links: { colour: colour } } }, null, failed);
      } else {
        var changes = {};
        changes[role] = colour;
        saved = save(changes, trigger, failed);
      }
      saved.then(function () { fixing = false; paint(); });
    }
    quickFix.addEventListener('click', function () {
      if (!quickFix.disabled) useSuggestion(mainSuggestion, quickFix);
    });
    document.getElementById('tm-read-retry').addEventListener('click', refresh);
    results.addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (!button || stale || fixing || isSaving()) return;
      var ignore = button.getAttribute('data-tm-ignore-pair');
      if (ignore) {
        var row = pairRow(ignore);
        remember(scope + ignore, coloursOf(row));
        paint();
        row.focus();
      } else if (button.hasAttribute('data-tm-use-colour')) {
        useSuggestion(button, button);
      }
    });
    paint();
    return {
      paint: paint,
      opened: function () { if (stale && !loading) refresh(); },
      saved: function (patch) {
        if (patch.roles || patch.extra_roles) {
          pickedRoles = Object.keys(patch.roles || {}).concat(Object.keys(patch.extra_roles || {}))
            .map(function (role) { return recordColourRoles[role]; });
        }
        stale = true;
        if (warn.checked || fixing || !panel.closest('[hidden]')) refresh();
        else { version++; loading = false; paint(); }
      }
    };
  }

  ${COLOUR_TOOLS_SCRIPT}
  function wireHexInputs() {
    var inputs = document.querySelectorAll('[data-tm-hex], [data-tm-colour]');
    if (!inputs.length) return;
    var panel = document.getElementById('tm-panel-colours');
    var themeId = inputs[0].getAttribute('data-theme-id');
    var exact = {}, pending = {};
    Array.prototype.forEach.call(inputs, function (el) {
      var role = recordColourRoles[el.getAttribute('data-role')];
      if (el.hasAttribute('data-tm-hex')) exact[role] = el;
      el.addEventListener('change', function () {
        var previous = pending[role] ? pending[role][role] : el.getAttribute('value');
        if (colourCode(el.value) !== colourCode(previous)) tools.edit(role, el.value, el);
      });
    });
    function read(role) {
      return pending[role] ? pending[role][role] : exact[role].getAttribute('value') || undefined;
    }
    function save(changes, origin, onError) {
      var patch = {};
      var edited = Object.keys(changes);
      edited.forEach(function (role) {
        var field = exact[role], top = field.getAttribute('data-top');
        if (!patch[top]) patch[top] = {};
        patch[top][field.getAttribute('data-role')] = changes[role];
        pending[role] = changes;
      });
      if (readability) readability.paint();
      return patchTheme(themeId, patch, function (record) {
        edited.forEach(function (role) {
          var field = exact[role], key = field.getAttribute('data-role');
          var hex = record[field.getAttribute('data-top')][key];
          Array.prototype.forEach.call(inputs, function (peer) {
            if (peer.getAttribute('data-role') !== key) return;
            var display = peer.hasAttribute('data-tm-colour') ? colourCode(hex) : hex;
            // Preserve any newer text the operator is still typing.
            var previous = peer === origin ? changes[role] : peer.getAttribute('value');
            if (colourCode(peer.value) === colourCode(previous)) peer.value = display;
            peer.setAttribute('value', display);
          });
          var defaultNote = document.querySelector('[data-tm-default="' + key + '"]');
          if (defaultNote) defaultNote.hidden = true;
          var swatches = document.querySelectorAll('[data-tm-swatch="' + key + '"]');
          Array.prototype.forEach.call(swatches, function (swatch) {
            if (swatch.getAttribute('data-theme-id') === themeId) swatch.style.backgroundColor = hex;
          });
          if (key === 'brand_primary') document.querySelector('[data-tm-brand-code]').textContent = 'brand ' + hex;
        });
      }, onError).then(function () {
        edited.forEach(function (role) { if (pending[role] === changes) delete pending[role]; });
        tools.refresh();
        if (readability) readability.paint();
      });
    }
    readability = mountReadability(save, function () { return Object.keys(pending).length > 0; });
    var tools = mountColourTools(panel, read, save);
    tools.populate(false, JSON.parse(document.querySelector('[data-colour-base]').textContent));
  }

  function logoColours(image) {
    var sample = document.createElement('canvas');
    var scale = Math.min(1, 64 / Math.max(image.naturalWidth, image.naturalHeight));
    sample.width = Math.max(1, Math.round(image.naturalWidth * scale));
    sample.height = Math.max(1, Math.round(image.naturalHeight * scale));
    var context = sample.getContext('2d');
    context.drawImage(image, 0, 0, sample.width, sample.height);
    var pixels = context.getImageData(0, 0, sample.width, sample.height).data;
    var bins = {};
    var counts = {};
    for (var i = 0; i < pixels.length; i += 4) {
      var alpha = pixels[i + 3];
      if (alpha < 128) { continue; }
      var red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
      var rgb = (red << 16) | (green << 8) | blue;
      // Group nearby shades, but offer an actual pixel colour from each group.
      var key = ((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4);
      var bin = bins[key] || (bins[key] = { weight: 0, colour: rgb });
      bin.weight += alpha;
      counts[rgb] = (counts[rgb] || 0) + alpha;
      if (counts[rgb] > counts[bin.colour]) { bin.colour = rgb; }
    }
    return Object.keys(bins).sort(function (a, b) { return bins[b].weight - bins[a].weight; })
      .slice(0, 6).map(function (key) { return '#' + ('000000' + bins[key].colour.toString(16)).slice(-6); });
  }

  function loadLogoImage(src) {
    return new Promise(function (resolve, reject) {
      var image = new window.Image();
      image.crossOrigin = 'anonymous';
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error()); };
      image.src = src;
    });
  }

  function previewLogoColours() {
    var doc = canvas && canvas.contentDocument;
    var image = doc && (doc.querySelector('img.lg-logo-img') || doc.querySelector('img.lg-frame-footer-logo'));
    if (!image) { return []; }
    if (image.complete && image.naturalWidth) {
      try { return logoColours(image); }
      catch (err) { if (err.name !== 'SecurityError') { throw err; } }
    }
    // An external logo may already permit anonymous CORS. The displayed
    // image was loaded without that mode, so sample a separate image.
    return loadLogoImage(image.currentSrc || image.src).then(logoColours);
  }

  function pickColour(input, hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) { return; }
    var value = hex.toLowerCase();
    if (input.closest('[data-tm-dyn]')) {
      // Preserve a named colour choice when it already displays this colour.
      if (colourCode(input.value) === value) { return; }
      input.hidden = false;
    }
    input.value = value;
    // An unset optional role shows a neutral sample. Explicitly picking that
    // sample uses the empty exact-code field's stored value for comparison.
    if (input.hasAttribute('data-tm-colour') && value === input.getAttribute('value')) {
      var exact = document.querySelector('[data-tm-hex][data-role="' + input.getAttribute('data-role') + '"]');
      if (exact && exact.getAttribute('value') === '') { input = exact; input.value = value; }
    }
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function wireColourSources() {
    var inputs = document.querySelectorAll('[data-tm-colour], [data-tm-hex], [data-tm-dyn] input[type="color"]');
    if (!inputs.length) { return; }
    var palette = document.createElement('div');
    palette.className = 'tm-logo-palette';
    palette.setAttribute('id', 'tm-logo-palette');
    palette.hidden = true;
    palette.innerHTML = '<div role="status"></div><label hidden>Choose a logo image <input type="file" accept="image/*"></label>';
    var output = palette.querySelector('[role="status"]');
    var fileLabel = palette.querySelector('label');
    var file = palette.querySelector('input');
    var target, trigger;
    var request = 0;

    function closePalette() {
      request++;
      if (trigger) { trigger.setAttribute('aria-expanded', 'false'); }
      palette.hidden = true;
      target = trigger = null;
    }
    function chooseSwatch() {
      pickColour(target, this.getAttribute('data-tm-logo-swatch'));
      trigger.focus();
      closePalette();
    }
    function showColours(load) {
      var version = ++request;
      fileLabel.hidden = true;
      output.textContent = 'Reading logo colours…';
      Promise.resolve().then(load).then(function (colours) {
        if (version !== request) { return; }
        output.textContent = colours.length ? '' : 'No logo colours in this preview.';
        fileLabel.hidden = colours.length > 0;
        colours.forEach(function (hex) {
          var button = document.createElement('button');
          button.setAttribute('type', 'button');
          button.setAttribute('data-tm-logo-swatch', hex);
          button.setAttribute('aria-label', 'Use ' + hex);
          button.setAttribute('title', hex);
          button.style.backgroundColor = hex;
          button.addEventListener('click', chooseSwatch);
          output.appendChild(button);
        });
      }).catch(function () {
        if (version !== request) { return; }
        output.textContent = 'Could not read colours from this logo.';
        fileLabel.hidden = false;
      });
    }
    // An unassigned theme or an unreadable external logo can use a local
    // copy. The image stays in the browser and only a chosen colour is saved.
    file.addEventListener('change', function () {
      if (!file.files.length) { return; }
      var src = window.URL.createObjectURL(file.files[0]);
      file.value = '';
      showColours(function () {
        return loadLogoImage(src).then(logoColours).finally(function () { window.URL.revokeObjectURL(src); });
      });
    });
    function wire(input) {
      var tools = document.createElement('div');
      tools.className = 'tm-colour-tools';
      tools.setAttribute('role', 'group');
      tools.setAttribute('aria-label', input.getAttribute('aria-label'));
      tools.innerHTML = '<button type="button" data-tm-pick-screen hidden>Pick from screen</button>' +
        '<button type="button" data-tm-pick-logo aria-controls="tm-logo-palette" aria-expanded="false">Pick from the logo</button>';
      (input.closest('[data-tm-colour-field]') || input.parentNode).appendChild(tools);
      if (!palette.parentNode) { tools.appendChild(palette); }
      var screen = tools.querySelector('[data-tm-pick-screen]');
      if (typeof window.EyeDropper === 'function') {
        screen.hidden = false;
        screen.addEventListener('click', function () {
          new window.EyeDropper().open().then(function (result) { pickColour(input, result.sRGBHex); })
            .catch(function (err) { if (!err || err.name !== 'AbortError') { showError('Could not pick a colour from the screen.'); } });
        });
      }
      var logo = tools.querySelector('[data-tm-pick-logo]');
      logo.addEventListener('click', function () {
        var wasOpen = trigger === logo;
        closePalette();
        if (wasOpen) { return; }
        target = input;
        trigger = logo;
        logo.setAttribute('aria-expanded', 'true');
        tools.appendChild(palette);
        palette.hidden = false;
        showColours(previewLogoColours);
      });
    }
    for (var i = 0; i < inputs.length; i++) { wire(inputs[i]); }
  }

  // R4a E3-NEW-6: theme rename — the SAME patchTheme() every other control
  // here already calls; the server's mergeThemeBody/validateThemeBody
  // (themes-handlers.ts) already accept + validate {name} on its own.
  function wireNameInput() {
    var input = document.getElementById('tm-theme-name');
    if (!input) { return; }
    var requestedName = input.value;
    var rename = document.querySelectorAll('[data-tm-rename]')[0];
    if (rename) rename.addEventListener('click', function () {
      input.focus();
      input.select();
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') input.blur();
    });
    input.addEventListener('change', function () {
      if (input.value === requestedName) return;
      requestedName = input.value;
      var themeId = input.getAttribute('data-theme-id');
      var name = input.value;
      patchTheme(themeId, { name: name }, function (record) {
        input.setAttribute('value', record.name);
        if (requestedName === name) requestedName = record.name;
        if (input.value === name) { input.value = record.name; }
        var labels = document.querySelectorAll('[data-tm-name-label]');
        for (var i = 0; i < labels.length; i++) {
          if (labels[i].getAttribute('data-tm-name-label') === themeId) { labels[i].textContent = record.name; }
        }
        document.getElementById('tm-delete-theme').setAttribute('data-tm-delete-theme-name', record.name);
      }, function () {
        if (requestedName === name) requestedName = input.getAttribute('value');
      });
    });
  }

  function wireAdvancedToggle() {
    var toggle = document.getElementById('tm-adv-toggle');
    var body = document.getElementById('tm-adv-body');
    var chevron = document.getElementById('tm-adv-chevron');
    if (!toggle || !body) { return; }
    toggle.addEventListener('click', function () {
      var wasOpen = !body.hidden;
      body.hidden = wasOpen;
      if (chevron) { chevron.setAttribute('transform', wasOpen ? 'rotate(0)' : 'rotate(90)'); }
    });
  }

  // P6b (deliverable 1): read a query param the plain-string way (no
  // URLSearchParams dependency needed for a single-value read) so a delete
  // redirect can preserve embed and from query params, exactly like
  // wireNewTheme's own redirect already threads from through -- same "plain
  // fetch, no complex island" steer this whole script follows.
  function currentQueryParam(name) {
    var re = new RegExp('[?&]' + name + '=([^&]*)');
    var m = (window.location.search || '').match(re);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function openCreatedTheme(item) {
    if (!item) return;
    var params = ['theme=' + encodeURIComponent(item.id)];
    ['from', 'embed', 'funnel'].forEach(function (key) {
      var value = currentQueryParam(key);
      if (value) params.push(key + '=' + encodeURIComponent(value));
    });
    window.location.href = '/admin/leadgen/themes?' + params.join('&');
  }

  function wireLibraryActions() {
    var picker = document.querySelectorAll('[data-tm-funnel-picker]')[0];
    if (picker) picker.addEventListener('change', function () {
      var option = picker.options[picker.selectedIndex];
      if (option && option.value) window.location.href = option.getAttribute('data-href');
    });
    var device = document.querySelectorAll('[data-tm-device]')[0];
    if (device && window.ResizeObserver) {
      // Keep the iframe's chosen viewport while fitting the whole page in the admin pane.
      var fit = new window.ResizeObserver(function (entries) {
        var available = entries[0].contentRect.width;
        if (available > 0) device.style.zoom = String(Math.min(1, available / parseFloat(device.style.width)));
      });
      fit.observe(device.parentNode);
    }
    var copy = document.querySelectorAll('[data-tm-copy]')[0];
    var own = document.querySelectorAll('[data-tm-save-funnel]')[0];
    function wire(button, action) {
      if (!button) return;
      button.addEventListener('click', function () {
        if (button.disabled) return;
        button.disabled = true;
        showError('');
        saveQueue.then(action).then(openCreatedTheme).catch(function (err) {
          showError(err.message || 'Could not save the new theme.');
        }).then(function () { button.disabled = false; });
      });
    }
    wire(copy, function () {
      return readLibraryTheme(copy.getAttribute('data-tm-copy')).then(function (record) {
        var name = record.name + ' (copy)';
        if (name.length > 80) {
          name = window.prompt('Name the copy (up to 80 characters)', record.name.slice(0, 73) + ' (copy)');
          if (name === null) return null;
        }
        return createLibraryTheme(Object.assign({}, record, { name: name }));
      });
    });
    wire(own, function () {
      return saveFunnelTheme(own.getAttribute('data-tm-save-funnel'), own.getAttribute('data-funnel-name'));
    });
  }

  function wireDeleteTheme() {
    var btn = document.getElementById('tm-delete-theme');
    if (!btn) { return; }
    btn.addEventListener('click', function () {
      var themeId = btn.getAttribute('data-tm-delete-theme');
      var themeName = btn.getAttribute('data-tm-delete-theme-name') || 'this theme';
      if (!window.confirm('Delete "' + themeName + '"? This cannot be undone.')) { return; }
      btn.disabled = true;
      showError('');
      fetch('/api/admin/leadgen/themes/' + encodeURIComponent(themeId), {
        method: 'DELETE',
        headers: { 'Accept': 'application/json' }
      }).then(function (res) {
        if (res.ok) {
          var qs = [];
          var embedVal = currentQueryParam('embed');
          var fromVal = currentQueryParam('from');
          if (embedVal) { qs.push('embed=' + encodeURIComponent(embedVal)); }
          if (fromVal) { qs.push('from=' + encodeURIComponent(fromVal)); }
          window.location.href = '/admin/leadgen/themes' + (qs.length ? '?' + qs.join('&') : '');
          return null;
        }
        return res.json().catch(function () { return null; }).then(function (data) {
          var msg = (data && data.error) ? data.error : ('Delete failed (HTTP ' + res.status + ')');
          throw new Error(msg);
        });
      }).catch(function (err) {
        btn.disabled = false;
        showError(err && err.message ? err.message : 'Network error');
      });
    });
  }

  function wireNewTheme() {
    var btn = document.getElementById('tm-new-theme');
    if (!btn) { return; }
    btn.addEventListener('click', function () {
      var payload = {
        name: 'New theme',
        roles: {
          brand_primary: '#1B3A5C', accent: '#2E6BB0', page_bg: '#FFFFFF',
          card: '#FFFFFF', text: '#1A1F36', success: '#0E7C3A', error: '#B23A2C'
        },
        typography: { headline_font: 'Newsreader', body_font: 'Inter', base_px: 16 },
        controls: { field_height: '${NEW_THEME_CONTROLS.field_height}', button_size: '${NEW_THEME_CONTROLS.button_size}', corners: '${NEW_THEME_CONTROLS.corners}' }
      };
      btn.disabled = true;
      showError('');
      createLibraryTheme(payload).then(openCreatedTheme).catch(function (err) {
        btn.disabled = false;
        showError(err && err.message ? err.message : 'Network error');
      });
    });
  }

  function wireThemeTabs() {
    var tabs = document.querySelectorAll('[data-tm-tab]');
    var highlightedGroup;
    var highlightTimer;
    function jumpToGroup(group) {
      if (highlightedGroup) {
        window.clearTimeout(highlightTimer);
        highlightedGroup.classList.remove('tm-jump-highlight');
      }
      highlightedGroup = group;
      group.classList.add('tm-jump-highlight');
      group.scrollIntoView({ block: 'start' });
      highlightTimer = window.setTimeout(function () {
        group.classList.remove('tm-jump-highlight');
        highlightedGroup = null;
      }, 1000);
    }
    function activate(tab, remember) {
      var activePanel = document.getElementById(tab.getAttribute('aria-controls'));
      for (var i = 0; i < tabs.length; i++) {
        var active = tabs[i] === tab;
        if (!tabs[i].hasAttribute('href')) {
          tabs[i].setAttribute('aria-selected', String(active));
          tabs[i].setAttribute('tabindex', active || (tab.hasAttribute('href') && i === 3) ? '0' : '-1');
        }
        var panel = document.getElementById(tabs[i].getAttribute('aria-controls'));
        panel.hidden = panel !== activePanel;
      }
      activePanel.setAttribute('aria-labelledby', tab.id);
      var href = tab.getAttribute('href');
      if (href) { jumpToGroup(document.getElementById(href.slice(1))); }
      if (remember && window.history && window.history.replaceState) {
        window.history.replaceState(window.history.state, '', '#' + tab.id);
      }
    }
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function (event) {
        if (this.hasAttribute('href') && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) { return; }
        event.preventDefault();
        activate(this, true);
      });
      tabs[i].addEventListener('keydown', function (event) {
        if (event.key === ' ' && this.hasAttribute('href')) {
          event.preventDefault();
          this.click();
          return;
        }
        var index = Array.prototype.indexOf.call(tabs, this);
        if (event.key === 'ArrowRight') { index = (index + 1) % tabs.length; }
        else if (event.key === 'ArrowLeft') { index = (index + tabs.length - 1) % tabs.length; }
        else if (event.key === 'Home') { index = 0; }
        else if (event.key === 'End') { index = tabs.length - 1; }
        else { return; }
        event.preventDefault();
        tabs[index].focus();
        activate(tabs[index], true);
      });
      if (window.location.hash === '#' + tabs[i].id || window.location.hash === tabs[i].getAttribute('href')) {
        activate(tabs[i], false);
      }
    }
  }

  ${DYN_SETTINGS_FIELDS_SCRIPT}
  // The browser may restore edits before this script runs. Compare them with the rendered form.
  function readRenderedDynSettings(form) {
    var settings = JSON.parse(form.getAttribute('data-dyn-values') || '{}');
    var fields = form.querySelectorAll('input[name], select[name], textarea[name]');
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var name = field.getAttribute('name');
      var type = field.getAttribute('type');
      if (!name || field.disabled || (type === 'radio' && !field.hasAttribute('checked'))) { continue; }
      var value = field.getAttribute('value') || '';
      if (type === 'checkbox') { settings[name] = field.hasAttribute('checked'); }
      else if (type === 'number' || type === 'range') { settings[name] = value === '' ? null : Number(value); }
      else if (field.tagName === 'SELECT') {
        var selected = field.querySelectorAll('option[selected]');
        if (field.hasAttribute('multiple')) {
          settings[name] = Array.prototype.map.call(selected, function (option) { return option.value; });
        } else {
          var option = selected[0] || field.querySelector('option');
          settings[name] = option ? option.value : '';
        }
      } else if (field.tagName === 'TEXTAREA') { settings[name] = field.textContent; }
      else if (type === 'hidden') { settings[name] = field.value; }
      else { settings[name] = value; }
    }
    return settings;
  }

  function saveDynSettings(onError) {
    var form = this;
    var group = form.getAttribute('data-tm-dyn');
    var values = readDynSettings(form);
    // Keep the values from this submit, even if the operator edits again during a save.
    form.tmPendingSave = Promise.all([form.tmPendingSave, saveQueue]).then(function () {
      var stored = JSON.parse(form.getAttribute('data-dyn-values') || '{}');
      var changes = {};
      Object.keys(values).forEach(function (name) {
        if (JSON.stringify(values[name]) !== JSON.stringify(form.tmInitialValues[name])) {
          changes[name] = values[name];
        }
      });
      var patch = (form.tmExtraPatch && form.tmExtraPatch(values, changes)) || {};
      // The endpoint replaces each submitted group, including its unrendered fields.
      var next = Object.assign({}, stored, changes);
      if (JSON.stringify(next) !== JSON.stringify(stored)) {
        patch.dyn = {};
        patch.dyn[group] = next;
      }
      if (!Object.keys(patch).length) { return; }
      return patchTheme(form.getAttribute('data-theme-id'), patch, function (record) {
        form.setAttribute('data-dyn-values', JSON.stringify(record.dyn && record.dyn[group] || {}));
        form.tmInitialValues = values;
      }, onError);
    });
    return form.tmPendingSave;
  }
  var forms = document.querySelectorAll('[data-tm-dyn]');
  for (var i = 0; i < forms.length; i++) {
    forms[i].tmInitialValues = readRenderedDynSettings(forms[i]);
    forms[i].tmSaveSettings = saveDynSettings;
    forms[i].addEventListener('submit', function (event) {
      event.preventDefault();
      this.tmSaveSettings();
    });
  }
  wireThemeTabs();
  wireSubtabs();
  wireSegments();
  wireFontSelect('tm-headline-font', 'headline_font');
  wireFontSelect('tm-body-font', 'body_font');
  wireHeadlineSelect('tm-headline-px');
  wireHeadlineSelect('tm-headline-weight');
  wireBodySize();
  wireHexInputs();
  wireColourSources();
  wireNameInput();
  wireAdvancedToggle();
  wireLibraryActions();
  wireNewTheme();
  wireDeleteTheme();
}());
`;

// ---------------------------------------------------------------------------
// Page handler — GET /admin/leadgen/themes
// ---------------------------------------------------------------------------

interface ThemesListBody {
  items: ThemeRecord[];
}

// The theme's Button role (Colours › Button), which falls back to the brand colour like every other button reader.
export function themeButtonColour(theme: Pick<ThemeRecord, "roles" | "extra_roles">): string | null {
  const colour = theme.extra_roles?.button_primary_bg ?? theme.roles?.brand_primary;
  return typeof colour === "string" && /^#[0-9a-f]{3,8}$/i.test(colour) ? colour : null;
}

function pickSelectedTheme(themes: ThemeRecord[], requestedId: string): ThemeRecord | null {
  if (themes.length === 0) return null;
  const requested = themes.find((t) => t.id === requestedId);
  return requested ?? themes[0] ?? null;
}

export async function leadgenThemeManagerPage(c: UiContext): Promise<Response> {
  const env: Env = c.env;
  const from = (c.req.query("from") ?? "").trim();
  const requestedTheme = (c.req.query("theme") ?? "").trim();
  const requestedSizes = c.req.query("size_scale");
  if (requestedSizes !== undefined) {
    const theme = await getThemeRecord(env.CACHE, requestedTheme);
    if (!theme) return c.notFound();
    // KV may still return the previous typography just after a save. Project
    // the complete acknowledged typography, including a cleared headline.
    const { value } = validateThemeBody({
      name: theme.name, roles: theme.roles, controls: theme.controls, typography: parseJsonColumn(requestedSizes),
    });
    if (!value) return c.json({ error: "Invalid theme typography." }, 400);
    const tokens = resolveTokens(getFunnelDesign(), { theme_id: theme.id }, null, { ...theme, typography: value.typography });
    return c.json(themeSizeValues(tokens));
  }
  // R5 D6 (register S4-A11): ?embed=1 marks the request as the Section
  // Studio's in-page overlay (an <iframe> the studio opens instead of
  // navigating away). The standalone route above still works UNCHANGED for
  // deep links (bare /admin/leadgen/themes, no embed param) — this is
  // strictly additive gating, not a replacement of the existing route.
  const embed = c.req.query("embed") === "1";

  const [listRes, usage, funnels] = await Promise.all([
    apiJson<ThemesListBody>(env, "/api/admin/leadgen/themes"),
    scanVariantThemeUsage(env.DB),
    listSavedFunnels(env.DB),
  ]);
  const themes = listRes.ok ? listRes.body.items : [];
  const selected = pickSelectedTheme(themes, requestedTheme);
  const themesById = new Map(themes.map((t) => [t.id, t]));
  const requestedTab = c.req.query("tab");
  const tab: LibraryTab = requestedTab === "this-funnel" || requestedTab === "preview" ? requestedTab : "library";
  const context = new URLSearchParams();
  if (selected) context.set("theme", selected.id);
  if (from) context.set("from", from);
  if (embed) context.set("embed", "1");
  const funnelId = c.req.query("funnel");
  if (funnelId) context.set("funnel", funnelId);
  const desktop = c.req.query("device") === "desktop";
  if (desktop) context.set("device", "desktop");
  const inspectorV2 = useInspectorV2(c);
  const primary = selected && primaryUsage(usageForTheme(usage, selected.id));
  const target = funnelId ? funnels.find(f => f.funnelPublicId === funnelId)
    : funnels.find(f => f.funnelId === primary?.funnelId) ?? (tab === "preview" ? funnels[0] : undefined);
  ensureDynamicRegistered();
  const sections = dynThemeTabSections();
  const tabs = DYN_THEME_GROUP_KEYS.flatMap(key => {
    if (key === "card_look") return [];
    const inTab = sections.filter(section => section.tab === key);
    if (inTab.length === 0) return [];
    const label = dynThemeTabs().find(tab => tab.key === key)?.label ?? themeTabLabels[key];
    return [{ key, label, sections: inTab }];
  });
  const shapes = dynThemeShapesOptions();

  // §8.4 live canvas: resolved ONLY for a selected theme (no theme selected
  // ⇒ nothing to preview, same as the pre-existing empty-state leg below).
  let canvasHtml = selected ? "Choose a saved funnel to preview." : "Save a theme to preview it here.";
  if (selected && (tab === "library" || (tab === "preview" && target))) {
    const seed = await pickCanvasSeed(env.DB, (tab === "preview" ? target : primary)?.funnelId ?? null);
    if (tab === "preview" && seed.isFixture) {
      canvasHtml = "This funnel has no sections to preview.";
    } else {
      const viewport = tab === "preview" ? (desktop ? "desktop" : "mobile") : undefined;
      const requestBody = canvasRequestBody(seed, selected.id, viewport);
      const preview = await fetchCanvasPreview(env, requestBody);
      canvasHtml = renderCanvasFrame(preview, seed.isFixture, requestBody, inspectorV2);
      const other = inspectorV2 && themes.find(item => item.id !== selected.id);
      if (other && preview && tab === "library") {
        const secondBody = canvasRequestBody(seed, other.id, viewport);
        const second = await fetchCanvasPreview(env, secondBody);
        if (second) {
          canvasHtml = `<details class="tm-compare"><summary role="button" class="btn btn-sm btn-outline">Compare themes</summary></details>
            <div class="tm-pair"><div>${escapeHtml(selected.name)}${canvasHtml}</div>
            <div>${escapeHtml(other.name)}${renderCanvasFrame(second, seed.isFixture, secondBody, inspectorV2)}</div></div>`;
        }
      }
    }
  }

  // P8-CLOSE SLICE F-A: the EMPTY-state centre keeps the 348px basis on
  // purpose while renderCenterEditor's carries 680. 680 is derived from what
  // "editor BESIDE canvas" costs (258 + 26 + 340 + 56 padding) and this pane
  // has neither child — one sentence, no §8.4 row — so widening it would only
  // wrap the A/B rail underneath a page that has nothing to preview. Driven
  // at 1280: with no themes the three columns stay beside each other
  // (list 300 / centre 360 / rail 320 across .tm-body's 980).
  const libraryBody = () => {
    // FULL-W2: the look drawings (Part and motion defaults › Buttons, …) paint in the selected theme's Button colour.
    const buttonColour = selected ? themeButtonColour(selected) : null;
    if (inspectorV2) {
      return `<div class="tm-body builder-theme">
        <aside>${renderLeftList(themes, usage, selected?.id ?? null, from, context, true)}
          ${selected ? `<details><summary>Used by</summary>${renderRightPanel(selected.id, usage, themesById)}</details>` : ""}
        </aside>
        <div data-tm-canvas>${selected ? canvasHtml : "No themes"}</div>
        <aside data-pin="8.4-center-pane"${buttonColour ? ` style="--insp-theme-button:${buttonColour}" data-insp-theme-button` : ""}>
          ${selected ? renderScreenHost({ sectionPublicId: null, quoteId: null, live: false, themeId: selected.id }, THEME_SCREEN_ENTRIES, { externalSave: true }) : ""}
        </aside>
      </div>`;
    }
    const centerHtml = selected !== null
      ? renderCenterEditor(selected, usageForTheme(usage, selected.id), canvasHtml, tabs, shapes)
      : `<div data-pin="8.4-center-pane" style="flex:1 1 348px;padding:28px;color:${TM_COLOR.footerText};font-size:13px">Create a theme to get started.</div>`;
    const rightHtml = selected !== null
      ? renderRightPanel(selected.id, usage, themesById)
      : `<div style="flex:0 0 320px;background:#fff;border-left:1px solid ${TM_COLOR.topbarBorder}"></div>`;

    return `<div class="tm-body">
    ${renderLeftList(themes, usage, selected?.id ?? null, from, context)}
    ${centerHtml}
    ${rightHtml}
  </div>`;
  };
  const content = `<div class="tm-shell">
  ${renderTopBar(from, embed, inspectorV2, tab === "library" ? selected : null)}
  ${renderLibraryNav(context, tab)}
  ${tab === "library" ? libraryBody() : renderLibraryFunnelTab(tab, context, funnels, target, themesById, canvasHtml)}
</div>${selected && tab === "library" ? colourBaseData() : ""}`;

  // F13 (MAJOR-2): the clip reveal's include moved UP, out of this page and
  // out of quotes-tabs/themes.ts, into the two leadgen shells below — one
  // include site for every leadgen admin page instead of two hand-picked
  // surfaces (ui.ts's leadgenPageShell / leadgenStandalonePageShell; the why
  // and the driven numbers are in clip-reveal.ts's header). Both shells still
  // interpolate `scripts` at the end of <body>, so this page's own island runs
  // after it exactly as before, and neither shell touches templates/layout.ts.
  const slotScripts = selected && tab === "library" ? [...shapes, ...sections].map(slot => slot.script).filter(Boolean).join("\n;\n") : "";
  const v2Scripts = selected && tab === "library" && inspectorV2
    ? themeScreenClientScript("theme") + "\n;\n" + themePageFunnelsScript(selected.id, usage, target?.funnelPublicId)
      + "\n;\n" + studioRecordsScript() + "\n;\n" + savedThemeProviderScript(selected.id)
      + "\n;\n" + screenHostScript(false) + "\n;\n" + builderDeviceScript + "\n;\n"
    : "";
  const scripts = v2Scripts + THEME_MGR_SCRIPT + (embed ? TM_EMBED_SCRIPT : "") + slotScripts;

  return c.html(
    embed
      ? leadgenStandalonePageShell({ builder: inspectorV2, content, styles: THEME_MGR_STYLES, scripts })
      : leadgenPageShell({
          builder: inspectorV2,
          activePath: "/admin/leadgen/sections",
          userEmail: branding(c).userEmail,
          conversionsUiEnabled: branding(c).conversionsUiEnabled,
          content,
          styles: THEME_MGR_STYLES,
          scripts,
        }),
  );
}
