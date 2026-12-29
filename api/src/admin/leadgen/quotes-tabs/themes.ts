// LeadGen admin UI — Quotes editor, THEMES tab module (LEADGEN-REWORK-03 §12
// P3a mechanical split of ui-quotes.ts). The theme editor panel (09 §9.3
// harmony steps + button/answer style axes) + the theme presets list.
//
// R2 P2 S2b (contract A.1 #11-E + A.3 rejection) — THREE-PANE REBUILD.
// A.3 verbatim: "themes tab layout (left section chooser by activity/
// vertical, sticky center canvas, right design elements, no duplicate
// canvases)". This replaces the single-column layout the P0/P1 packs left
// here (a stacked mini-preview strip ABOVE a full embedded standalone-page
// iframe — the "duplicate canvases" the owner rejected) with:
//   LEFT   renderSectionChooserPane   — the section library, filterable by
//          activity/vertical pills (idiom copied from quotes-tabs/funnel.ts's
//          renderBoardLibrary/renderLibraryCard — SAME reused CSS classes,
//          `.lg-lib-*`/`.lg-filter-pill`/`.lg-chip-activity`, all defined
//          globally in shared.ts, already loaded on this page). Picking a
//          card is PREVIEW-ONLY (client-side selection only — no write).
//   CENTER renderThemeCanvasPane     — ONE sticky (`position:sticky`) canvas
//          iframe rendering the CHOSEN real section through the REAL
//          renderer (POST /sections/preview, the same endpoint
//          ui-theme-manager.ts's server-side §8.4 canvas already calls).
//   RIGHT  renderThemeRailPane       — the EXISTING color/typography/button/
//          card controls (renderThemeEditorPanel, UNCHANGED except the old
//          mini-preview strip removed) + the preset-apply row, reorganized
//          into a scrolling rail (renderThemePresetsPanel's OLD embedded
//          `?embed=1` iframe removed — that route (ui-theme-manager.ts) is
//          untouched and still serves Section Studio's own overlay; this tab
//          just no longer double-embeds it as a second canvas).
//
// THEMES_TAB_SCRIPT is this tab's OWN self-contained ES5 island (mirrors the
// ui-theme-manager.ts THEME_MGR_SCRIPT pattern this file's sibling already
// uses) — it does not depend on quotes-tabs/funnel.ts's private closure state
// (that file's own working-theme object is not reachable from here; this
// island's OWN draft is `railDraftTheme`, deliberately named apart from it),
// so it:
//   - reads funnel/variant public ids off the EXISTING #lg-quote-editor root
//     data attributes (the same ones funnel.ts's own script reads),
//   - fetches the section library client-side (GET /api/admin/leadgen/
//     sections?status=active) — no new endpoint,
//   - on a rail control edit, applies it directly (GET the funnel's current
//     theme_json, RESOLVE a `theme_id` pointer into the preset's own inline
//     values, merge the changed field on top, PUT the merged whole) then
//     refreshes the canvas. R2 P2 FIX-FIRST (MINOR-1) switched this from R7's
//     other sanctioned branch to this one: R7 offered "resolve the preset
//     into inline values, OR drop theme_id when overriding", and the drop
//     branch silently discarded the applied preset's palette/typography/
//     buttons on the operator's very first control edit. The residual this
//     comment used to leave OPEN — quotes-tabs/funnel.ts's "one-Save" button
//     building its OWN PUT and dropping the preset — is CLOSED: that path now
//     runs the IDENTICAL resolve algorithm (funnel.ts normalizedThemePut, via
//     the shared ./theme-preset-resolve snippet both islands interpolate).
//     R2 P2 FIX-FIRST-2 extended that shared algorithm again: a preset's FONT
//     families now resolve too, and a preset that cannot be read ABORTS the
//     edit (fail-closed) instead of silently PUTting an empty look.
//   - the funnel.ts-owned controls keep their EXACT existing data attributes
//     (data-theme-key / data-role-pick / data-role-pick-for / the override-
//     switch radios) so funnel.ts's OWN delegated listeners keep working
//     completely unchanged (both scripts observe the same DOM events
//     independently; neither stops propagation).
//
// P4 S4.2 audit (retained, now resolved): ground truth #11E's "swatch-only
// preview" gap and the §8.4 live-canvas build are both superseded here — the
// canvas this file now owns directly is a REAL section through the REAL
// renderer, chosen from the REAL section library, not a swatch strip.

import { activityName } from "../activity-name";
import { embedFn } from "../embed-fn";
import { COLOUR_NAMES } from "../colour-names";
import { REFUSAL_SNIPPET } from "./refusal";
import { escapeHtml } from "../../templates/layout";
import {
  FUNNEL_TOKEN_ROLE_LABELS,
  THEME_BUTTON_LAYOUTS,
  THEME_BUTTON_MIN_HEIGHTS,
  THEME_PX_RANGES,
  THEME_BUTTON_SELECTED_STYLES,
  THEME_BUTTON_STYLES,
  THEME_DISPLAY_SIZE_SCALES,
  THEME_FIELD_MIN_HEIGHTS,
  THEME_FONT_IDS,
  THEME_FONT_STACKS,
  THEME_RADIUS_SCALES,
  THEME_RADIUS_STEPS,
  THEME_SHADOW_SCALES,
  THEME_SHADOW_STEPS,
  THEME_RECORD_CORNERS_TO_RADIUS_SCALE,
  THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE,
  THEME_RECORD_FONT_NAMES,
  THEME_RECORD_FONT_STACKS,
  THEME_RECORD_ROLE_TO_TOKEN_ROLE,
  THEME_SIZE_FACTORS,
  THEME_SIZE_SCALES,
  THEME_SPACING_SCALES,
} from "../../../public/leadgen/designs/theme";
import type { ThemePxKey } from "../../../public/leadgen/designs/theme";
import {
  ROLE_META,
  enumOptions,
  renderRoleStrip,
  frameControl,
  renderOverrideSwitch,
  renderSiteSelect,
} from "./shared";
import type { PreviewSiteOption } from "./shared";
// P8-2 B4 — the canvas copy for a site logo whose file cannot be loaded. The
// SAME exported constant quotes-tabs/templates.ts's canvas already renders
// (its own R2 P7 D1 fix), imported rather than re-typed so both canvases say
// one sentence. Source-text constant only; no runtime coupling between the
// two islands (each is its own IIFE).
import { LOGO_UNREACHABLE_CANVAS_TEXT } from "./templates";
// R2 P2 tail (item 2): the preset-resolve algorithm (PRESET_ROLE_BRIDGE /
// PRESET_EXTRA_ROLE_BRIDGE / hasAnyKey / inlineThemeFromPreset) now lives in
// this shared snippet so quotes-tabs/funnel.ts's one-Save theme path can
// reuse it byte-identically instead of a hand-copied duplicate — see that
// module's header for why this is a source-text export, not a runtime import.
import { CHANGED_ELSEWHERE, SAVE_FETCH, SAVE_TIMEOUT } from "../save-fetch";
import { themePresetResolveSnippet, themeTurnSnippet } from "./theme-preset-resolve";
// F13 (MAJOR-2): this panel no longer includes the clip reveal itself. It
// ships inside the quote-editor page, which — like every other leadgen admin
// page — is built by ui.ts's leadgenPageShell, and THAT is now the single
// include site (clip-reveal.ts's header carries the why and the numbers). The
// panel's LAST <script> is therefore THEMES_TAB_SCRIPT again, which is what
// every vm harness slicing this fragment with lastIndexOf("<script>") expects.


// --- theme editor (09 §9.3) ---------------------------------------------------

// DEV-60 (d), 09 §9.3 — the curated harmony steps per role-edit control:
// base value + wash / darker / lighter steps DERIVED from the base design's
// value (island mix math paints the chips; labels only, never hex text).
// "Base" writes the ROLE-VALUE alias; derived steps are custom values and
// flow through the Advanced custom-color path (same storage + warning
// semantics), never a silent bypass.
const HARMONY_STEPS: ReadonlyArray<{ step: string; label: string }> = [
  { step: "base", label: "Base" },
  { step: "wash", label: "Soft wash" },
  { step: "darker", label: "Darker" },
  { step: "lighter", label: "Lighter" },
];


function renderHarmonyRow(role: string): string {
  const buttons = HARMONY_STEPS.map(
    (s) =>
      `<button type="button" class="lg-harmony-step" data-harmony-role="${escapeHtml(role)}" data-harmony-step="${escapeHtml(s.step)}"><span class="lg-harmony-chip" data-harmony-chip aria-hidden="true"></span>${escapeHtml(s.label)}</button>`,
  ).join("");
  return `<div class="lg-harmony-row" data-harmony-row="${escapeHtml(role)}">${buttons}</div>`;
}


// P6b (deliverable 2) — proper-case labels for the FULL THEME_FONT_IDS
// vocabulary. P6a widened THEME_FONT_IDS from the 3 back-compat ids
// (literata/sora/system) to 11 (+8 curated self-hosted families, theme.ts
// THEME_FONT_STACKS doc comment) — enumOptions() already falls back to a
// de-underscored raw id when no label is given (e.g. "space grotesk"), so
// this map exists purely to give every option a polished human label,
// extending the pre-existing 3-id inline label the two font selects used.
//
// R2 P8-3 N20 — literata/sora/system are NOT self-hosted (theme.ts's own doc
// comment: "NONE of them is self-hosted"; fonts.generated.ts's
// LEADGEN_SELF_HOSTED_FONT_FAMILIES is the 8 that follow, and only the 8 the
// renderer actually serves via a vendored @font-face) — they render through a
// generic fallback stack, so picking one AFRESH does not reliably paint as
// chosen. They keep their EXACT enum values (a funnel already storing one
// renders byte-identically — the same THEME_FONT_STACKS lookup, untouched).
// FIX ROUND F2 — the first pass labelled these "(legacy)", engineering
// vocabulary printed to a marketer; jargon-scan.mjs's own gate correctly
// rejected the identical wording in the sibling Themes manager (owner
// verbatim: "the rules you build are using jargon" / "theme is only design
// language!!!! colors, fonts, sizes"). This scanner does not even cover this
// file, so the gate never caught this rail copy — fixed anyway, in lockstep.
// Replaced with a plain-English OUTCOME label describing what actually
// happens (confirmed above: no vendored @font-face, so an operator's device
// not already carrying that exact family paints the generic fallback stack
// instead), sorted after the 8 real choices (THEME_FONT_SELECT_IDS below),
// so the rail's fresh-choice vocabulary is the SAME words, in the SAME
// order, the Themes manager offers (ui-theme-manager.ts
// THEME_RECORD_FONT_NAMES's own last 8 entries / fontDisplayLabel) —
// deliberately converged; do not let them drift apart again.
const THEME_FONT_LABELS: Readonly<Record<string, string>> = {
  literata: "Literata (shows as default font)",
  sora: "Sora (shows as default font)",
  system: "System (shows as default font)",
  poppins: "Poppins",
  space_grotesk: "Space Grotesk",
  fraunces: "Fraunces",
  playfair: "Playfair Display",
  manrope: "Manrope",
  dm_sans: "DM Sans",
  work_sans: "Work Sans",
  lexend: "Lexend",
  roboto: "Roboto",
};
const THEME_FONT_LEGACY_IDS: ReadonlySet<string> = new Set(["literata", "sora", "system"]);
// Fresh (self-hosted) choices first, unavailable-labelled last — DISPLAY
// ORDER only; every value THEME_FONT_IDS carries is still present, so a
// stored id round-trips byte-identically (I1: values never change, only
// what is displayed).
const THEME_FONT_SELECT_IDS: readonly string[] = [
  ...THEME_FONT_IDS.filter((id) => !THEME_FONT_LEGACY_IDS.has(id)),
  ...THEME_FONT_IDS.filter((id) => THEME_FONT_LEGACY_IDS.has(id)),
];

// R2 P8-3 FIX ROUND F3 (MINOR-1) — ONE FONT VOCABULARY, FINISHED.
//
// Register N20 asks for one vocabulary across the funnel-theme rail and the
// standalone Themes manager. F2 converged 8 of 11 names; the reviewer measured
// the remaining split: the rail still OFFERED Literata/Sora/System and the
// manager still OFFERED Newsreader/Inter/Roboto Mono — six families that exist
// on one surface and not the other, and (fonts.generated.ts's
// LEADGEN_SELF_HOSTED_FONT_FAMILIES) none of the six is vendored, so picking
// one AFRESH cannot be honoured. Contract §4 R3 corollary: "A control that
// cannot be honoured must not be offered."
//
// So the six are no longer OFFERED on either surface — the offered vocabulary
// on both is now exactly the 8 vendored families, same words, same order —
// while a family ALREADY STORED stays fully selectable and renders exactly as
// today. The mechanism is the same on both files: the option element is still
// emitted with its EXACT enum value and its EXACT label, carrying `hidden`, so
// it is absent from the dropdown a human opens but is still a real option the
// select can hold. On this rail the stored value is not known at SSR time
// (quotes-tabs/funnel.ts:2598 assigns `.value` from the loaded theme after
// hydration), so the three stay hidden permanently and the closed select still
// paints the selected option's own label; ui-theme-manager.ts knows its
// selection server-side and un-hides exactly the one that is stored.
// NOT a data change: THEME_FONT_IDS, the stored ids and THEME_FONT_STACKS are
// untouched, so a funnel storing `literata` resolves the identical
// `'Literata',Georgia,serif` stack it resolved before (pinned in
// test/leadgen-p8-n-theme-ui.test.ts through the REAL resolveTokens +
// funnelChromeCss pair).
function themeFontOptions(): string {
  return THEME_FONT_SELECT_IDS.map((id) => {
    const label = THEME_FONT_LABELS[id] ?? id.replace(/_/g, " ");
    const notOffered = THEME_FONT_LEGACY_IDS.has(id) ? " hidden" : "";
    return `<option value="${escapeHtml(id)}"${notOffered}>${escapeHtml(label)}</option>`;
  }).join("");
}


// R2 F-3 — the two SIZE rails.
//
// "Button height" used to hard-code its vocabulary as ["m","l"]; it now reads
// the EXPORTED enum, which was widened to the full shared s/m/l ladder so a
// preset's Button size = Small has an inline home to be carried into when the
// operator's first rail edit forks theme_json. A hand-typed list here could
// silently fall behind that enum again — that drift is the whole defect class.
// "Field height" is NEW: the field box had no inline axis at all, which is
// exactly why a preset's Field height was discarded at the fork (measured:
// painted 60px -> 44px after editing one colour). Labels live out here so the
// emitted panel markup carries no comment/whitespace noise on the wire.
const BUTTON_HEIGHT_LABELS: Readonly<Record<string, string>> = { s: "Small", m: "Medium", l: "Large" };
const FIELD_HEIGHT_LABELS: Readonly<Record<string, string>> = { small: "Small", medium: "Medium", large: "Large" };

// R2 P8-3 N1 — THEME_RADIUS_STEPS/THEME_SHADOW_STEPS (the button/card corner +
// card shadow rails) rendered their raw enum members (sm|md|lg|xl|full /
// none|sm|md|lg|xl) as the visible option text — an engineering token where a
// design word belongs (owner: "theme is only design language!!!! colors,
// fonts, sizes"). Same mechanism as every other themeSelect call above
// (a label map), never a new one. "full" is theme.ts's own documented
// "semantic fully round" step; the shadow ladder mirrors the radius wording
// (Small/Medium/Large/Extra large) since it is the SAME sm/md/lg/xl shape
// plus "none".
const THEME_RADIUS_STEP_LABELS: Readonly<Record<string, string>> = { sm: "Small", md: "Medium", lg: "Large", xl: "Extra large", full: "Fully round" };
const THEME_SHADOW_STEP_LABELS: Readonly<Record<string, string>> = { none: "None", sm: "Small", md: "Medium", lg: "Large", xl: "Extra large" };

function renderThemeEditorPanel(isControl: boolean): string {
  const paletteRows = ROLE_META.map(
    (r) => `<div class="lg-theme-role-row" data-theme-role="${escapeHtml(r.role)}">
    <span class="lg-theme-swatch" data-role-swatch aria-hidden="true"></span>
    <span class="lg-grow"><strong>${escapeHtml(r.label)}</strong><br /><span class="lg-used-by">Used by: ${escapeHtml(r.used_by)}</span></span>
    <span class="lg-inherit-tag" data-role-source>Base design</span>
    <details class="lg-theme-edit"><summary class="form-help">Edit</summary>
      <p class="form-help">Suggested from this design&#8217;s base value:</p>
      ${renderHarmonyRow(r.role)}
      <p class="form-help">Or pick a color from this design&#8217;s palette:</p>
      ${renderRoleStrip(`palette.${r.role}`)}
      <button type="button" class="btn btn-sm btn-outline" data-role-reset="${escapeHtml(r.role)}">Reset to inherited</button>
    </details>
  </div>`,
  ).join("");

  // R2 P8-3 N7 — no select may show a truncated version of its own value.
  //
  // FIX ROUND F3 (BLOCKER-1): the F2 pass treated the STRING as the only lever
  // ("Inherit from base design" -> "Inherit from base") and left the container
  // alone, so the very next labels this file wrote overflowed the same 125px
  // box (measured +66.43px for "Literata (shows as default font)", +10.82px
  // for "Bigger + check badge"). The cause was always the box, and the box is
  // now fixed where it lives: quotes-tabs/shared.ts's `.lg-scalars` is an
  // auto-fit/minmax grid that collapses to one full-width column rather than
  // halving every select (see that rule's own arithmetic comment — worst-case
  // content 228.00px in this rail against a longest emitted label of
  // 191.43px measured / 214.3px by the conservative model). This function is
  // unchanged except for the option source; the shortened blank text is KEPT
  // (it is good copy on its own merits, it is pinned by three other suites,
  // and re-lengthening it would be a second, unrelated change).
  const themeSelect = (label: string, key: string, values: readonly string[], labels?: Readonly<Record<string, string>>): string =>
    themeSelectRaw(label, key, enumOptions(values, labels));
  const themeSelectRaw = (label: string, key: string, optionsHtml: string): string =>
    `<div class="form-group"><label class="form-label">${escapeHtml(label)}</label><select class="form-select" data-theme-key="${escapeHtml(key)}"><option value="">Inherit from base</option>${optionsHtml}</select></div>`;
  // OWNER 2026-08-23 — the px axes ("Margins (in px) / Padding (in px) /
  // Borders (Size & Radius) / Component's Height"). A number input, not a
  // select: he asked for px, and a step-enum is exactly what he was working
  // around. min/max come from THEME_PX_RANGES so the input, the save validator
  // and the renderer share ONE range; `step="1"` and the validator's
  // whole-number rule agree, so the spinner can never produce a rejected value.
  // Blank = inherit, the same resting state every select in this rail has.
  const themePx = (label: string, key: string, rangeKey: ThemePxKey, help?: string): string => {
    const { min, max } = THEME_PX_RANGES[rangeKey];
    return `<div class="form-group"><label class="form-label">${escapeHtml(label)}</label><input class="form-input" type="number" inputmode="numeric" step="1" min="${min}" max="${max}" placeholder="Inherit from base" data-theme-key="${escapeHtml(key)}" aria-label="${escapeHtml(label)} in pixels" />${help === undefined ? "" : `<p class="form-help">${escapeHtml(help)}</p>`}</div>`;
  };

  // R2 P2 S2b: the OLD `lg-theme-minipreview`/`lg-theme-minipreview-frame`
  // mini-preview strip (a `data-mini-preview-mode="frame"` request, which
  // ALWAYS server-renders the slot placeholder regardless of whether a real
  // section exists) is REMOVED from this panel — the tab's ONE real canvas
  // now lives in the CENTER pane (renderThemeCanvasPane), fed by THIS tab's
  // own script, never this placeholder-prone mechanism.
  // P8-1 F1 (B3/R6-1 round 2, owner "D. Theme picker per funnel name"): the
  // scope line NAMES the funnel this panel is editing, and carries the picker
  // that changes it. Both are filled by THEMES_TAB_SCRIPT from the board's own
  // #lg-board-data funnel rows (the same list the board columns render) — this
  // function's signature is fixed by its ui-quotes.ts call site, so no server
  // data can reach it here, and no new endpoint is introduced.
  // P8-4 F-3 (ADJ-P8-16, contract §6 M9): the trailing sentence used to read
  // "slide" and was pinned as intentional Quote-Builder-only vocabulary by
  // test/leadgen-glossary-lint.test.ts's C6 calibration. That exemption is
  // REVOKED — the product has no slides on any surface — so the sentence now
  // says "section"; the glossary-lint calibration's `toContain` on the old
  // wording is now stale (reported, not owned by this file).
  return `<div class="lg-panel-card" id="lg-theme-editor">
  <h3>Funnel theme</h3>
  <div class="lg-scope-head">Editing: <strong id="lg-theme-target-name" data-lg-target-funnel-name>this funnel</strong> · Funnel theme · affects every section and every component default of this funnel<select class="form-select form-select-sm" id="lg-theme-target-select" data-lg-target-funnel aria-label="Funnel this theme edits" style="margin-left:8px;max-width:200px;vertical-align:middle"></select></div>
  ${renderOverrideSwitch("theme", isControl)}
  <h3>Colors</h3>
  <div id="lg-theme-palette">${paletteRows}</div>
  <h3>Typography</h3>
  <p class="form-help">Display sets headlines, big numbers and the display size below. Body sets paragraphs, labels and inputs — the two never share a size or a font by accident.</p>
  <div class="lg-scalars">
    ${themeSelectRaw("Display font (headlines)", "typography.display", themeFontOptions())}
    ${themeSelectRaw("Body font (paragraphs)", "typography.body", themeFontOptions())}
    ${themeSelect("Body text size", "typography.size", THEME_SIZE_SCALES, { s: "Small", m: "Medium", l: "Large" })}
    ${themeSelect("Display size", "typography.display_size", THEME_DISPLAY_SIZE_SCALES, { m: "Base", l: "Large", xl: "X-Large", xxl: "XX-Large" })}
  </div>
  <h3>Scales</h3>
  <div class="lg-scalars">
    ${themeSelect("Spacing", "scales.spacing", THEME_SPACING_SCALES, { compact: "Compact", regular: "Regular", roomy: "Roomy" })}
    ${themeSelect("Corners", "scales.radius", THEME_RADIUS_SCALES, { sharp: "Sharp", soft: "Soft", round: "Round" })}
    ${themeSelect("Shadows", "scales.shadow", THEME_SHADOW_SCALES, { none: "None", low: "Low", mid: "Mid", high: "High" })}
  </div>
  <h3>Buttons</h3>
  ${frameControl("Button background", renderRoleStrip("theme:button_defaults.background_role"))}
  ${frameControl("Button text", renderRoleStrip("theme:button_defaults.text_role"))}
  <div class="lg-scalars">
    ${themeSelect("Button corners", "button_defaults.radius", THEME_RADIUS_STEPS, THEME_RADIUS_STEP_LABELS)}
    ${themeSelect("Button height", "button_defaults.min_height", THEME_BUTTON_MIN_HEIGHTS, BUTTON_HEIGHT_LABELS)}
    ${themeSelect("Button casing", "button_defaults.casing", ["none", "upper"], { none: "As written", upper: "UPPERCASE" })}
  </div>
  <h4>Size &amp; spacing in pixels</h4>
  <p class="form-help">Exact sizes for the answer buttons and the input fields &#8212; they share one look, so a number here moves both. Leave a box empty to keep the base design's value. A number typed here wins over the pickers above.</p>
  <div class="lg-scalars">
    ${themePx("Height", "button_defaults.min_height_px", "min_height_px")}
    ${themePx("Padding", "button_defaults.padding_px", "padding_px")}
    ${themePx("Space between", "button_defaults.gap_px", "gap_px", "The gap between one answer and the next.")}
    ${themePx("Border thickness", "button_defaults.border_width_px", "border_width_px")}
    ${themePx("Corner radius", "button_defaults.radius_px", "radius_px")}
  </div>
  <h3>Fields</h3>
  <div class="lg-scalars">
    ${themeSelect("Field height", "field_defaults.min_height", THEME_FIELD_MIN_HEIGHTS, FIELD_HEIGHT_LABELS)}
  </div>
  <p class="form-help">Field height, padding, borders and corners in pixels are set together with the buttons, under Buttons above.</p>
  <h4>Button style</h4>
  <p class="form-help">Three independent looks (Images 38&#8211;40) &#8212; mix and match; each defaults to today's look.</p>
  <div class="lg-scalars">
    ${themeSelect("Fill", "button_defaults.fill", THEME_BUTTON_STYLES, { fill: "Solid (default)", outline: "Outline", soft: "Soft pill + shadow" })}
    ${themeSelect("Answer layout", "button_defaults.layout", THEME_BUTTON_LAYOUTS, { grid: "Grid (default)", list: "Single-column list", card: "Full-width cards" })}
    ${themeSelect("Selected style", "button_defaults.selected", THEME_BUTTON_SELECTED_STYLES, { wash: "Soft wash (default)", mark: "Bigger + check badge" })}
  </div>
  <h3>Cards</h3>
  ${frameControl("Card background", renderRoleStrip("theme:card_defaults.background_role"))}
  ${frameControl("Card border", renderRoleStrip("theme:card_defaults.border_role"))}
  <div class="lg-scalars">
    ${themeSelect("Card corners", "card_defaults.radius", THEME_RADIUS_STEPS, THEME_RADIUS_STEP_LABELS)}
    ${themeSelect("Card shadow", "card_defaults.shadow", THEME_SHADOW_STEPS, THEME_SHADOW_STEP_LABELS)}
  </div>
  <h4>Size &amp; spacing in pixels</h4>
  <p class="form-help">Exact sizes for the question card that holds every component. Leave a box empty to keep the base design's value. A number typed here wins over the pickers above.</p>
  <div class="lg-scalars">
    ${themePx("Padding", "card_defaults.padding_px", "padding_px", "The space inside the card, around its components.")}
    ${themePx("Margin", "card_defaults.margin_px", "margin_px", "The space above and below the card.")}
    ${themePx("Border thickness", "card_defaults.border_width_px", "border_width_px")}
    ${themePx("Corner radius", "card_defaults.radius_px", "radius_px")}
  </div>
  <details class="lg-advanced" id="lg-theme-advanced">
    <summary>Advanced token administration</summary>
    <p class="form-help">Custom colors skip the design system &#8212; check contrast.</p>
    <div class="lg-list-row">
      <select class="form-select" id="lg-theme-hex-role">${ROLE_META.map((r) => `<option value="${escapeHtml(r.role)}">${escapeHtml(r.label)}</option>`).join("")}</select>
      <input class="form-input" id="lg-theme-hex-value" placeholder="Custom color value" />
      <button type="button" class="btn btn-sm btn-secondary" id="lg-theme-hex-apply">Apply</button>
    </div>
  </details>
</div>`;
}


// ---------------------------------------------------------------------------
// P6b (deliverables 3+4) — PRESETS: the KV `lg-funnel-themes` catalog
// (themes-handlers.ts CRUD). Full list/create/edit/delete lives on the
// standalone Themes-manager page (ui-theme-manager.ts, GET /admin/leadgen/
// themes) — R2 P2 S2b (A.3 "no duplicate canvases") stops re-embedding that
// WHOLE page (with its own §8.4 live canvas) inside THIS tab as a second
// canvas; a plain link replaces the old `?embed=1` iframe. This panel keeps
// ONLY what the standalone page cannot do on its own: a picker to APPLY a
// saved preset to THIS funnel/variant (unchanged — funnel.ts's
// wireThemePresets still drives these exact element ids), and the theme A/B
// one-click fork.
// ---------------------------------------------------------------------------

// R2 P8-3 N11 (contract §4 R3 corollary: "a control that cannot be honoured
// must not be offered") — with zero saved presets there is nothing to apply
// or A/B, so both actions render disabled and the help text says so plainly,
// the same "disabled control + a note naming why" idiom quotes-tabs/funnel.ts
// already uses for the theme override switch when it is off-target. Every
// state below is CONFIRMED by THEMES_TAB_SCRIPT's refreshPresetAvailability
// (a plain read of the picker funnel.ts already fills from the existing
// catalog GET — never a second request, never assumed) — no new save-blocker,
// validator or gate: this only makes the existing buttons' presentation agree
// with what a click on them can do.
// FIX ROUND F3 (MAJOR-2): `disabled` alone was invisible — the reviewer
// measured colour/background/border/opacity/filter/text-decoration identical
// between the two states and `cursor:pointer` in BOTH. shared.ts now paints
// the disabled state (`.lg-preset-apply-row .btn:disabled`) and the island
// marks the help line `.lg-preset-help-blocked`, so the reason is on screen
// rather than only in a `title`.
// The SSR `data-lg-preset-ssr` marker below is how the island tells "the
// page's own catalog read has not landed yet" from "it landed and there are
// none" without issuing a read of its own (MINOR-9).
function renderThemePresetsPanel(): string {
  return `<div class="lg-panel-card" id="lg-theme-presets">
  <h3>Theme presets</h3>
  <p class="form-help" id="lg-theme-preset-help">Checking for saved presets&#8230;</p>
  <div class="lg-preset-apply-row">
    <select class="form-select" id="lg-theme-preset-select" aria-label="Theme preset"><option value="" data-lg-preset-ssr="1">Loading presets&#8230;</option></select>
    <button type="button" class="btn btn-sm btn-secondary" id="lg-theme-preset-apply" disabled title="Checking for saved presets&#8230;">Apply to this funnel</button>
    <button type="button" class="btn btn-sm btn-outline" id="lg-theme-ab-this" disabled title="Checking for saved presets&#8230;">A/B this theme</button>
  </div>
  <button type="button" class="btn btn-sm btn-outline" id="lg-theme-save-new">Save as a new theme</button>
  <a class="btn btn-sm btn-outline" href="/admin/leadgen/themes" target="_blank" rel="noopener" id="lg-theme-manage-link">Manage all presets &#8594;</a>
</div>`;
}


// ---------------------------------------------------------------------------
// R2 P2 S2b — LEFT: the section chooser. Idiom copied from quotes-tabs/
// funnel.ts's renderBoardLibrary/renderLibraryCard (read-only reference for
// this slice): the SAME globally-defined `.lg-lib-*`/`.lg-filter-pill`/
// `.lg-chip-activity` CSS classes (shared.ts, already loaded on every quote-
// editor page load), reused verbatim rather than re-invented, so this pane
// looks and feels exactly like the funnel board's own library rail. Content
// is populated entirely client-side (THEMES_TAB_SCRIPT below) — no server
// data threaded through this function, since renderThemesTabPanel's own
// signature (called from ui-quotes.ts, outside this slice) cannot change.
// Picking a card only sets the CENTER canvas's preview target — it is a
// pure client-side selection, never a write to the chosen section.
// ---------------------------------------------------------------------------

function renderSectionChooserPane(): string {
  return `<div class="lg-board-left" data-pin="r2-theme-chooser" style="flex:0 0 280px;width:280px;">
    <div class="lg-lib-head">
      <div class="lg-lib-title">Section library</div>
      <div class="lg-lib-search"><span class="lg-lib-search-ico" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="2"/><path d="M20 20l-3.2-3.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span><input type="search" id="lg-theme-chooser-search" placeholder="Search sections" aria-label="Search sections" /></div>
      <div class="lg-lib-filters" id="lg-theme-chooser-filters" data-lg-theme-filters></div>
    </div>
    <div class="lg-lib-list" id="lg-theme-chooser-list" data-lg-theme-list>
      <p class="lg-col-help" style="padding:8px 4px">Loading sections&#8230;</p>
    </div>
  </div>`;
}


// ---------------------------------------------------------------------------
// R2 P2 S2b — CENTER: the ONE sticky canvas. A.3 verbatim: "sticky center
// canvas".
//
// P8-2 B4 — the PREVIEW-SITE picker. Owner (SRC-11A, Image18): "I chose a site
// - why I don't see its logo????". Before this the Themes tab had NO site
// control of any kind and no listener on the page-level one (#lg-site-select,
// ui-quotes.ts), so the canvas resolved NO SiteBranding: MEASURED against the
// real route on the r2fix fixture site, the composed body went 5,634 -> 6,164
// bytes once frame_context.site_id was supplied, and the footer went from
// ZERO links to Contact / Privacy policy / Terms of use plus the site-settings
// link the Templates canvas already paints. The select is the SHARED
// renderSiteSelect helper (quotes-tabs/shared.ts — the same markup, the same
// `data-site-select` hook and the same `data-badge` the top-bar and Templates
// pickers carry), so choosing a site on ANY tab moves every canvas: the island
// below listens on the document for that hook, and quotes-tabs/templates.ts's
// own listener mirrors this one back into the Templates canvas.
//
// `position:sticky` (inline — this tab introduces no new admin
// stylesheet dependency; matches ui-theme-manager.ts's own all-inline-style
// convention) with a top offset clearing the admin shell's fixed 60px header
// + 24px content padding (ui-theme-manager.ts's own documented 84px figure),
// so it stays in view while the (taller) right rail scrolls past it.
// ---------------------------------------------------------------------------

function renderThemeCanvasPane(sites: PreviewSiteOption[]): string {
  // P8-2 F-8: the basis is the pane's own min-width, because a wrapping flex
  // row breaks its lines on BASIS, not on the shrunk width. At 320 the three
  // panes' bases are 280 + 320 + 340 + 2*18 = 976 <= the 982px content box at
  // 1280, so they stay on one row and grow back to the same 280/326/340 they
  // measured before; a 420 basis totalled 1076 and threw the rail onto a
  // second row at the acceptance width.
  return `<div class="lg-theme-canvas-pane" id="lg-theme-canvas-pane" data-pin="r2-sticky-canvas" style="flex:1 1 320px;min-width:320px;position:sticky;top:84px;">
    <div class="lg-panel-card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px">
        <h3 style="margin:0">Live preview</h3>
        <span class="form-help" id="lg-theme-canvas-section-name" style="margin:0"></span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <label class="form-help" for="lg-theme-site-select" style="margin:0;white-space:nowrap">Preview site</label>
        <span style="flex:1 1 auto;min-width:0">${renderSiteSelect("lg-theme-site-select", sites)}</span>
      </div>
      <iframe id="lg-theme-canvas-frame" class="lg-theme-canvas-frame" title="Theme live preview" sandbox="allow-same-origin" style="width:100%;min-height:440px;border:1px solid var(--c-border);border-radius:10px;background:#EDF0F4;display:block"></iframe>
      <p class="form-help" id="lg-theme-canvas-status" role="status" aria-live="polite"></p>
    </div>
  </div>`;
}


// ---------------------------------------------------------------------------
// R2 P2 S2b — RIGHT: the existing controls, reorganized as a rail. Content
// is UNCHANGED (renderThemeEditorPanel minus the old mini-preview strip +
// renderThemePresetsPanel minus the old embedded iframe) — only the
// surrounding container is new. `id="lg-theme-rail"` is THEMES_TAB_SCRIPT's
// OWN delegation root for its (additive, non-conflicting) live-apply
// listener; it does not replace funnel.ts's existing delegated listeners
// bound higher up the tree (#lg-quote-editor), which keep running unchanged.
// `id="lg-themes-panel-mount"` is the PRE-EXISTING Round-4 P5b "clean mount
// point" id (kept byte-stable on purpose — test-ui/__p6b-theme-mgr.spec.ts,
// __p5b-quotes-ia.spec.ts and leadgen-round4-quotes-acceptance.gesture.spec.ts
// all locate `#lg-themes-panel-mount #lg-theme-editor`; no reason to move it).
// ---------------------------------------------------------------------------

function renderThemeRailPane(isControl: boolean): string {
  // P8-2 F-8: `0 1` (not `0 0`) so the rail gives ground before the row wraps.
  // At 1280 nothing changes — the three panes measure 280+326+340+2*18 = 982,
  // exactly the content width — but a few pixels less no longer throws a pane
  // off the row.
  return `<div class="lg-theme-rail" id="lg-theme-rail" data-pin="r2-theme-rail" style="flex:0 1 340px;min-width:280px;max-width:380px">
    <div id="lg-themes-panel-mount">${renderThemeEditorPanel(isControl)}</div>
    ${renderThemePresetsPanel()}
  </div>`;
}


// ---------------------------------------------------------------------------
// R2 P2 S2b — this tab's OWN ES5 island (mirrors ui-theme-manager.ts's
// THEME_MGR_SCRIPT pattern). Strict ES5 (var/function only — no arrow/const/
// let/backtick/async/spread/destructure/optional-chaining), same discipline
// the quote-editor's renderedPages() ES5 scan already enforces.
// ---------------------------------------------------------------------------

// Both entry points read the saved funnel at click time. Its GET projection
// already runs resolveTokens on the funnel's base design (frame-handlers.ts).
const libraryFonts = Object.fromEntries(THEME_FONT_IDS.map(id => [
  id, THEME_RECORD_FONT_NAMES.find(name => THEME_RECORD_FONT_STACKS[name] === THEME_FONT_STACKS[id]),
]));
const libraryCorners = Object.fromEntries(Object.entries(THEME_RECORD_CORNERS_TO_RADIUS_SCALE).map(([key, value]) => [value, key]));

export const THEME_LIBRARY_ACTIONS = `
  function libraryRequest(path, init) {
    return fetch(path, init).then(function (response) {
      return response.json().then(function (data) {
        if (!response.ok) {
          var fields = data.fields || {};
          var detail = Object.keys(fields).map(function (key) { return fields[key]; }).join(' ');
          var refused = new Error(detail || data.error || 'Could not read or save the theme.');
          refused.refused = response.status < 500; // the server said no; any other failure leaves open what it did
          throw refused;
        }
        return data;
      });
    });
  }
  function readLibraryTheme(id) {
    return libraryRequest('/api/admin/leadgen/themes/' + encodeURIComponent(id), { method: 'GET' }).then(function (data) {
      if (!data.item || data.item.id !== id) throw new Error('Could not read the saved theme.');
      return data.item;
    });
  }
  function createLibraryTheme(body) {
    return libraryRequest('/api/admin/leadgen/themes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (data) {
      if (!data.item || !data.item.id) throw new Error('Could not read the newly saved theme.');
      return data.item;
    });
  }
  function libraryDraft(inline, tokens, notes) {
    var remaining = JSON.parse(JSON.stringify(inline));
    var roleNames = ${JSON.stringify(FUNNEL_TOKEN_ROLE_LABELS)};
    function take(group, key) {
      if (!remaining[group]) return;
      var value = remaining[group][key];
      delete remaining[group][key];
      return value;
    }
    function colours(bridge) {
      var out = {};
      Object.keys(bridge).forEach(function (key) {
        var role = bridge[key];
        var hex = tokens[role];
        if (typeof hex !== 'string') throw new Error('Could not read the colour for ' + role + '.');
        if (hex.length === 5 || hex.length === 9) {
          var alphaLength = hex.length === 5 ? 1 : 2;
          var rgb = hex.slice(0, -alphaLength);
          if (!/^f+$/i.test(hex.slice(-alphaLength))) {
            notes.push(roleNames[role] + ' (' + hex + ') will use the opaque colour ' + rgb);
          }
          hex = rgb;
        }
        out[key] = hex;
        take('palette', role);
      });
      return out;
    }
    var fonts = ${JSON.stringify(libraryFonts)};
    function font(key, fallback) {
      var id = take('typography', key);
      if (id && fonts[id]) return fonts[id];
      var label = key === 'display' ? 'Display font' : 'Body font';
      notes.push(label + ' (' + (id || 'inherited') + ') will use ' + fallback);
      return fallback;
    }
    var sizes = ${JSON.stringify(THEME_SIZE_FACTORS)};
    var corners = ${JSON.stringify(libraryCorners)};
    var record = {
      roles: colours(${JSON.stringify(THEME_RECORD_ROLE_TO_TOKEN_ROLE)}),
      extra_roles: colours(${JSON.stringify(THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE)}),
      typography: {
        headline_font: font('display', 'Newsreader'), body_font: font('body', 'Inter'),
        base_px: 16 * sizes[take('typography', 'size') || 'm']
      },
      controls: {
        field_height: take('field_defaults', 'min_height') || 'medium',
        button_size: take('button_defaults', 'min_height') || 'm',
        corners: corners[take('scales', 'radius') || 'soft']
      }
    };
    var displaySize = take('typography', 'display_size');
    if (displaySize) record.typography.display_size = displaySize;
    var spacing = take('scales', 'spacing');
    if (spacing) {
      record.spacing = spacing;
      if (spacing !== 'regular') notes.push('Spacing (' + spacing + ') is stored. Saved themes display base spacing.');
    }
    ['fill', 'layout', 'selected'].forEach(function (key) {
      var style = take('button_defaults', key);
      if (style) {
        if (!record.button_style) record.button_style = {};
        record.button_style[key] = style;
      }
    });
    var labels = {
      version: 'Inline theme format version', 'scales.shadow': 'Shadows',
      'button_defaults.background_role': 'Button background', 'button_defaults.text_role': 'Button text',
      'button_defaults.radius': 'Button corners', 'button_defaults.casing': 'Button casing',
      'button_defaults.min_height_px': 'Button height', 'button_defaults.padding_px': 'Button padding',
      'button_defaults.gap_px': 'Space between buttons', 'button_defaults.border_width_px': 'Button border thickness',
      'button_defaults.radius_px': 'Button corner radius', 'card_defaults.background_role': 'Card background',
      'card_defaults.border_role': 'Card border', 'card_defaults.radius': 'Card corners', 'card_defaults.shadow': 'Card shadow',
      'card_defaults.margin_px': 'Card margin', 'card_defaults.padding_px': 'Card padding',
      'card_defaults.border_width_px': 'Card border thickness', 'card_defaults.radius_px': 'Card corner radius'
    };
    function describeRemaining(value, path) {
      if (value && typeof value === 'object') {
        Object.keys(value).forEach(function (key) { describeRemaining(value[key], path ? path + '.' + key : key); });
      } else {
        var display = roleNames[value] || String(value);
        if (/_px$/.test(path)) display += ' px';
        notes.push((labels[path] || path) + ' (' + display + ') stays on the funnel only');
      }
    }
    describeRemaining(remaining, '');
    return record;
  }
  function saveFunnelTheme(funnelId, funnelName) {
    var notes = [];
    return libraryRequest('/api/admin/leadgen/funnels/' + encodeURIComponent(funnelId) + '/theme', { method: 'GET' }).then(function (data) {
      if (!data || data.theme === undefined) throw new Error('Could not read the funnel theme.');
      var errors = (data.problems || []).filter(function (p) { return p.severity === 'error'; });
      if (errors.length) throw new Error(errors.map(function (p) { return p.path + ': ' + p.message; }).join(' '));
      var next = data.as_new_theme || {};
      (next.left || []).forEach(function (note) { notes.push(note); });
      if (next.record) return next.record;
      if (data.theme && data.theme.theme_id) return readLibraryTheme(data.theme.theme_id);
      if (!data.effective_tokens) throw new Error('Could not read the funnel colours.');
      var draft = libraryDraft(data.theme || {}, data.effective_tokens, notes);
      if (next.looks) draft.looks = next.looks;
      return draft;
    }).then(function (body) {
      var name = window.prompt('Name the new theme', funnelName || body.name || 'New theme');
      if (name === null) return null;
      if (notes.length && !window.confirm('Save this theme with the following differences?\\n\\n' + notes.join('\\n'))) return null;
      return createLibraryTheme(Object.assign({}, body, { name: name }));
    });
  }
`;

// `v2`: the full editor. ?inspector=1 keeps its script to the byte.
const themesTabScript = (v2: boolean) => `
(function () {
  'use strict';
  // R2 P2 FIX-FIRST (MINOR-1) / P2 tail (item 2 extraction): PRESET_ROLE_
  // BRIDGE, PRESET_EXTRA_ROLE_BRIDGE, hasAnyKey, inlineThemeFromPreset now
  // come from the shared theme-preset-resolve snippet (see that module's
  // header) so quotes-tabs/funnel.ts's one-Save theme path can reuse this
  // EXACT algorithm — never a hand-copied duplicate.
  ${themePresetResolveSnippet(v2)}
  ${v2 ? THEME_LIBRARY_ACTIONS.replace("'button_defaults.text_role': 'Button text'", "'button_defaults.text_role': 'Button text colour'") + themeTurnSnippet() + SAVE_FETCH : THEME_LIBRARY_ACTIONS}
  var root = document.querySelector('[data-lg-themes-tab]');
  if (!root) { return; }
  // Same element funnel.ts's own island reads (id="lg-quote-editor") — found
  // via a CSS-id selector rather than the other DOM lookup method, so
  // neither this line NOR this comment's own wording repeats that OTHER
  // method-name-plus-id combination as one literal run of characters — an
  // unrelated seam-test harness locates the MAIN combined editor script by
  // scanning every served script's raw text for exactly that one substring.
  var editorRoot = document.querySelector('#lg-quote-editor');
  // P8-1 F1 (contract R6-1, round 2): funnelPublicId/variantPublicId below are
  // the EDITOR-DEFAULT funnel (whichever variant this page was opened on) --
  // frozen once, same as before, and still what this panel edits when nothing
  // else is chosen. WHICH funnel is chosen now lives in the page URL's hash
  // (tab=<name>&funnel=<public id>), written by a board Theme/Template chip
  // click (quotes-tabs/funnel.ts) or by this panel's own funnel picker.
  // Round 1 used a transient data-carried-funnel-public-id attribute that the
  // plain-tab-click listener wiped, so Themes -> Activation -> Themes silently
  // retargeted the editor's funnel and the owner's edit landed on the wrong
  // one; a hash param survives tab navigation, a reload and repeated chip
  // clicks. Every target read below happens AT THE ACTION (never cached).
  var funnelPublicId = editorRoot ? (editorRoot.getAttribute('data-funnel-public-id') || '') : '';
  var variantPublicId = editorRoot ? (editorRoot.getAttribute('data-variant-public-id') || '') : '';
  // Self-sufficient copies (this island is its own closure; see the file
  // header) of the two hash helpers quotes-tabs/funnel.ts also carries.
  // window.location is read defensively so the ES5 island-probe harnesses,
  // which stub window with timers only, keep booting this script unchanged.
  function lgHashParam(name) {
    var loc = (typeof window === 'undefined' || !window) ? null : window.location;
    var h = (loc && loc.hash) ? String(loc.hash) : '';
    var m = h.match(new RegExp('[#&]' + name + '=([^&]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function lgSetHashParam(name, value) {
    var loc = (typeof window === 'undefined' || !window) ? null : window.location;
    if (!loc) { return; }
    var tab = name === 'tab' ? value : lgHashParam('tab');
    var funnel = name === 'funnel' ? value : lgHashParam('funnel');
    var parts = [];
    if (tab) { parts.push('tab=' + encodeURIComponent(tab)); }
    if (funnel) { parts.push('funnel=' + encodeURIComponent(funnel)); }
    var hash = parts.length > 0 ? '#' + parts.join('&') : '';
    var hist = window.history;
    if (hist && hist.replaceState) { hist.replaceState(null, '', (loc.pathname || '') + (loc.search || '') + hash); return; }
    loc.hash = hash;
  }
  // The board's own funnel rows (public_id / name / active_variant_public_id)
  // -- the SAME list the board columns render, already on this page as the
  // #lg-board-data blob (quotes-tabs/funnel.ts's boardDataBlob, emitted before
  // this panel). No new endpoint, no second source of funnel truth.
  function boardFunnels() {
    var el = document.getElementById('lg-board-data');
    var raw = el ? (el.textContent || el.innerText || '') : '';
    if (!raw) { return []; }
    var parsed = null;
    try { parsed = JSON.parse(raw); } catch (e) { return []; }
    return (parsed && parsed.funnels) ? parsed.funnels : [];
  }
  function boardFunnelBy(pub) {
    var fs = boardFunnels();
    var i;
    for (i = 0; i < fs.length; i++) { if (fs[i].public_id === pub) { return fs[i]; } }
    return null;
  }
  function targetFunnelPublicId() {
    // A chosen funnel the board no longer has (a stale bookmark, a deleted
    // column) resolves back to the editor default rather than editing blind.
    var picked = lgHashParam('funnel');
    if (picked !== '' && boardFunnelBy(picked) !== null) { return picked; }
    return funnelPublicId;
  }
  function targetVariantPublicId() {
    var picked = targetFunnelPublicId();
    if (picked === funnelPublicId) { return variantPublicId; }
    var f = boardFunnelBy(picked);
    return (f && f.active_variant_public_id) ? f.active_variant_public_id : variantPublicId;
  }
  function targetFunnelName() {
    var f = boardFunnelBy(targetFunnelPublicId());
    return (f && f.name) ? String(f.name) : '';
  }
  var isControl = root.getAttribute('data-is-control') === 'true';

  function byId(id) { return document.getElementById(id); }
  function clearChildren(el) { while (el.firstChild) { el.removeChild(el.firstChild); } }
  // ONE status line, TWO kinds of message sharing it:
  //   transient — the canvas's own progress text (Loading preview…), replaced
  //               and cleared freely by every refresh.
  //   notice    — an operator-facing REFUSAL (a rejected save, a preset that
  //               could not be read). R2 P2 FIX-FIRST-2 (FIX 3): a refusal
  //               used to be written straight into the same slot the rollback
  //               refresh was ALREADY re-rendering into, so the server's
  //               message was wiped by that refresh's own setStatus('') a
  //               moment later — the operator saw a flash, then nothing. A
  //               notice now OUTRANKS the transient text and survives until
  //               the next edit is queued.
  var statusTransient = '';
  var statusNotice = '';
${v2 ? "" : `  function paintStatus() {
    var el = byId('lg-theme-canvas-status');
    if (el) { el.textContent = statusNotice !== '' ? statusNotice : statusTransient; }
  }
`}  function setStatus(text) {
    statusTransient = text || '';
    paintStatus();
  }
${v2 ? `  // A refusal is said once, in the row at the Save.
  function setNotice(text) {
    var row = byId('lg-quote-error');
    if (text) { setStatus(''); showPageError(text); }
    else if (row && statusNotice !== '' && row.textContent === statusNotice) { row.hidden = true; }
    statusNotice = text || '';
  }
  function paintStatus() {
    var el = byId('lg-theme-canvas-status');
    if (el) { el.textContent = statusTransient; }
  }
` : `  function setNotice(text) {
    statusNotice = text || '';
    paintStatus();
  }
`}
  // --- P8-1 F1: WHICH funnel this panel edits, said out loud ----------------
  // The scope line names the target funnel and the picker beside it changes
  // the target, so an operator who arrived from the top bar (no chip) is never
  // stranded on a funnel they can neither see nor change. Both are painted
  // from boardFunnels() above.
  function paintTargetHeader() {
    var name = targetFunnelName();
    var nameEl = byId('lg-theme-target-name');
    var manageLink = byId('lg-theme-manage-link');
    if (manageLink && targetFunnelPublicId()) {
      manageLink.href = '/admin/leadgen/themes?funnel=' + encodeURIComponent(targetFunnelPublicId());
    }
    if (nameEl) { nameEl.textContent = name !== '' ? name : 'this funnel';${v2 ? " nameEl.title = name;" : ""} }
    var sel = byId('lg-theme-target-select');
    if (!sel) { return; }
    var fs = boardFunnels();
    if (fs.length === 0) { return; }
    var want = targetFunnelPublicId();
    clearChildren(sel);
    var i;
    for (i = 0; i < fs.length; i++) {
      var opt = document.createElement('option');
      opt.value = fs[i].public_id;
      opt.textContent = fs[i].name;
      if (fs[i].public_id === want) { opt.selected = true; }
      sel.appendChild(opt);
    }
    sel.value = want;${v2 ? `
    var menu = root.querySelector('[data-funnel-menu]');
    if (!menu) { return; }
    clearChildren(menu);
    fs.forEach(function (funnel) {
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'lg-pick-act';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(funnel.public_id === want));
      item.textContent = funnel.name;
      item.addEventListener('click', function () {
        if (sel.value === funnel.public_id) { return; }
        sel.value = funnel.public_id;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      });
      menu.appendChild(item);
    });` : ""}
  }
  // --- P8-1 F6: the rail's CONTROLS follow the target too --------------------
  // FAIL-BEFORE (driven 2026-08-03): a Theme-chip click on P8-Charlie repainted
  // the header ("Editing: P8-Charlie") and the canvas, while all 16
  // [data-theme-key] selects beside them still read "Inherit from base design"
  // — Charlie stores typography.display_size = "xl". The operator read one
  // funnel's values under another funnel's name; F5 fixed exactly this class
  // for the Templates panel's layout controls and named this file's rail as
  // the surviving instance.
  // F6 closed it for the SELECTS ONLY — a REDUCED MODEL of its own fix, found
  // by review #2's drive: with P8-Charlie targeted the canvas painted Charlie's
  // --lg-primary #0E7C3A while the Brand-primary swatch beside it painted
  // rgb(171,18,52) (Funnel A's brand-primary), across all 14 role rows, every
  // role-pick swatch and every harmony chip, at 1280 and 375. P8-1 G1 hands the
  // colour table over too (announceTargetFunnelTheme below) so the WHOLE rail
  // reads one funnel.
  // The controls are quotes-tabs/funnel.ts's to paint (its own delegated
  // populateAllControls owns every inspector control on this page), so this
  // island does what quotes-tabs/templates.ts does for the frame: it fetches
  // the newly targeted funnel's stored theme ONCE and hands the SAME body over
  // as an event detail — one GET, two consumers, no second request.
  // P8-1 G1 (review #2, F-1): the announcement carries the SAME response's
  // effective_tokens as well. F6 handed over the stored theme only, so the consumer's
  // 16 selects followed the target while the 14 role rows beside them — whose
  // swatches, harmony chips and role picks all resolve through the role→value
  // table — kept painting the EDITOR funnel's colours under the target
  // funnel's name. GET /funnels/:id/theme already returns both halves
  // ({theme, effective_tokens}: frame-handlers.ts themeProjection), so this is
  // still ONE GET feeding two consumers, not a second mechanism.
  function announceTargetFunnelTheme(pub, theme, tokens${v2 ? ", own" : ""}) {
    try {
      var evt = document.createEvent('CustomEvent');
      evt.initCustomEvent('lg:target-funnel-theme', true, false, { funnel_public_id: pub, theme: theme, effective_tokens: tokens${v2 ? ", own: own" : ""} });
      document.dispatchEvent(evt);
    } catch (e) { /* engines without createEvent: the rail's own writes still resolve the target from the hash */ }
  }
  // P8-1 H1 (m-2): the page's OWN error banner — ui-quotes.ts's
  // #lg-quote-error, which sits above the tab strip (so it is on screen from
  // every tab) and is the element quotes-tabs/funnel.ts's showMsg already
  // writes. One existing element, no new mechanism, nothing blocked.
  function showPageError(text) {
    var el = byId('lg-quote-error');
    if (!el) { return; }
    el.textContent = text;
    el.hidden = false;
    // P8-1 J1 (review #4, MINOR F-7): this banner sits ABOVE the tab strip, so
    // an operator scrolled down to the rail never saw the refusal it exists to
    // deliver — MEASURED at 375 with the rail on screen: top -186px,
    // inViewport false. Bring it into view; feature-detected, so a page (or an
    // island-probe harness) whose element has no scroller is unaffected.
    // block:'center' rather than the default top-align — MEASURED at 375: a
    // top-aligned banner lands under the sticky admin header, which covered its
    // first line. An engine that ignores the options object still top-aligns.
    if (typeof el.scrollIntoView === 'function') {
      try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* engines that refuse: the banner is still shown */ }
    }
  }
  // P8-1 J1 (review #4, MAJOR F-3): WHOSE values the controls are showing. The
  // rail boots on the editor funnel's SSR theme and is re-pointed only by a
  // SUCCESSFUL read below, so this is exactly the funnel whose numbers are on
  // screen — which is what the failure banner has to say out loud when it is
  // not the funnel the header names.
  var themeShownFunnel = funnelPublicId;
  function syncThemeToTargetFunnel() {
    // Named targetFunnel for the same reason quotes-tabs/templates.ts's
    // syncFrameToTargetFunnel is: f is this island's BOARD-ROW name.
    var targetFunnel = targetFunnelPublicId();
    if (targetFunnel === '') { return; }
    fetch('/api/admin/leadgen/funnels/' + encodeURIComponent(targetFunnel) + '/theme', {
      credentials: 'same-origin', headers: { 'Accept': 'application/json' }
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, body: j }; });
    }).then(function (res) {
      // P8-1 H1 (m-2): this said "leaves the controls as they are" and did the
      // opposite. A failed GET still resolved, so (body.theme || {}) announced
      // an EMPTY theme AND an EMPTY colour table for the target funnel: driven
      // against an injected 500, all 14 swatches went rgba(0, 0, 0, 0) and
      // every select went blank, with no message anywhere on the page. A
      // response that is not a readable theme now announces NOTHING — the
      // controls really do keep their previous values — and says why.
      // P8-1 K1 (F-1 residual): theme === null is NOT unreadable, the SAME
      // fact themeReadIsReadable below already applies to the write side.
      // frame-handlers.ts themeProjection returns {theme: null} for a funnel
      // that simply has no stored theme yet (a readable, empty answer), never
      // for a failed read. Excluding it here painted a false "Could not load
      // the theme" banner on EVERY themeless funnel switch and, worse, left
      // quotes-tabs/funnel.ts's targetThemeState/unreadableThemeFunnel
      // pointing at the PREVIOUS funnel's colour table (its failed branch
      // never updates targetThemeState), so the rail also kept painting the
      // OLD funnel's swatches under the NEW funnel's name.
      var readable = res.ok && res.body && typeof res.body === 'object' && res.body.theme !== undefined;
      if (!readable) {
        announceUnreadableTheme(targetFunnel);
        showPageError(themeReadFailureText(res.body, targetFunnel));
        return;
      }
      themeShownFunnel = targetFunnel;
      announceTargetFunnelTheme(targetFunnel, res.body.theme || {}, res.body.effective_tokens || {}${v2 ? ", res.body.own" : ""});
    }).catch(function () {
      announceUnreadableTheme(targetFunnel);
      showPageError(themeReadFailureText(null, targetFunnel));
    });
  }
  // The FAILURE half of the seam above — the same event, saying "there is no
  // table for this funnel". quotes-tabs/funnel.ts owns the controls, so it is
  // the one that can hold their current values; without being told, its
  // "blank until the table arrives" rule blanks them forever.
  function announceUnreadableTheme(pub) {
    try {
      var evt = document.createEvent('CustomEvent');
      evt.initCustomEvent('lg:target-funnel-theme', true, false, { funnel_public_id: pub, failed: true });
      document.dispatchEvent(evt);
    } catch (e) { /* engines without createEvent: the banner below is still shown */ }
  }
  function funnelNameOf(pub, fallback) {
    var f = boardFunnelBy(pub);
    return (f && f.name) ? String(f.name) : fallback;
  }
  function themeReadWhy(body) {
    return (body && typeof body.error === 'string' && body.error !== '') ? body.error : 'the theme could not be read';
  }
  // P8-1 J1 (review #4, MAJOR F-3) — SAY WHOSE VALUES ARE ON SCREEN.
  // FAIL-BEFORE (driven, review #4, j3-m2-failedget-1280.png): header
  // "Editing: P8-Charlie", Brand primary painting rgb(171, 18, 52) — Funnel
  // A's own brand primary — and the canvas 30px away painting Charlie's own
  // green, under a banner that said only "the controls still show the previous
  // values". It never said the values belong to a DIFFERENT funnel, nor that
  // an edit made now lands on the one in the header. Holding the previous
  // values is only honest when the disclosure names them (quotes-tabs/
  // funnel.ts's own comment on unreadableThemeFunnel demands exactly that:
  // never "a funnel's name over another funnel's numbers").
${v2 ? `  function themeReadFailureText() { return 'Could not load this theme. Reload the page before changing it.'; }
` : `  function themeReadFailureText(body, pub) {
    var name = funnelNameOf(pub, 'that funnel');
    var why = themeReadWhy(body);
    var head = 'Could not load the theme for ' + name + ' \\u2014 ' + why + '. ';
    if (themeShownFunnel === pub || themeShownFunnel === '') {
      return head + 'The controls below still show the previous values for ' + name +
        ', which may be out of date. Any edit you make now is saved to ' + name + '.';
    }
    return head + 'The controls below still show the previous values \\u2014 they are ' +
      funnelNameOf(themeShownFunnel, 'another funnel') + '\\u2019s, NOT ' + name +
      '\\u2019s. Any edit you make now is saved to ' + name + '.';
  }
`}  function onTargetFunnelChanged() {
    // The rail's in-flight draft belonged to the PREVIOUS funnel — drop it, so
    // the canvas re-reads the newly targeted funnel's own stored theme.
    railDraftTheme = null;
    setNotice('');
    paintTargetHeader();
    syncThemeToTargetFunnel();
    refreshCanvas();
  }
  function announceTargetFunnel(pub) {
    var delivered = false;
    try {
      var evt = document.createEvent('CustomEvent');
      evt.initCustomEvent('lg:target-funnel-change', true, false, { funnel_public_id: pub });
      document.dispatchEvent(evt);
      delivered = true;
    } catch (e) { delivered = false; }
    // The dispatch above re-enters this island through its own listener below;
    // when the engine has no CustomEvent, react directly instead.
    if (!delivered) { onTargetFunnelChanged(); }
  }
  var targetSelectEl = byId('lg-theme-target-select');
  if (targetSelectEl) {
    targetSelectEl.addEventListener('change', function (ev) {
      var el = (ev && ev.target) ? ev.target : targetSelectEl;
      // The rail's own delegated change listener and this one are wired to
      // different elements, but an island probe can hand both the same event:
      // only THIS panel's picker (its own marker attribute) switches funnels.
      if (!el.getAttribute || el.getAttribute('data-lg-target-funnel') === null) { return; }
      var next = el.value || '';
      if (next === '') { return; }${v2 ? `
      if (window.__lgUnsaved && window.__lgUnsaved()) {
        el.value = targetFunnelPublicId();
        window.__lgLeaveFor(next);
        return;
      }` : ""}
      lgSetHashParam('funnel', next);
      announceTargetFunnel(next);
    });
  }
  // A chip click on the board (quotes-tabs/funnel.ts) or the Templates panel's
  // own picker announces the same event — this panel follows either way.
  document.addEventListener('lg:target-funnel-change', function () { onTargetFunnelChanged(); });

  // --- section library (client-fetched — GET /api/admin/leadgen/sections) ---
  var allSections = [];
  var activityFilter = '';
  var verticalFilter = '';
  var searchTerm = '';
  var chosenSection = null;

  function matchesFilters(s) {
    var name = String(s.section_name || '').toLowerCase();
    var act = String(s.activity || '').toLowerCase();
    var vert = String(s.vertical || '').toLowerCase();
    if (activityFilter !== '' && act !== activityFilter) { return false; }
    if (verticalFilter !== '' && vert !== verticalFilter) { return false; }
    if (searchTerm !== '' && name.indexOf(searchTerm) === -1) { return false; }
    return true;
  }

  function addPill(mount, kind, value, label, active) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = active ? 'lg-filter-pill active' : 'lg-filter-pill';
    btn.setAttribute('data-lg-theme-filter-kind', kind);
    btn.setAttribute('data-lg-theme-filter-value', value.toLowerCase());
    btn.textContent = label;
${v2 ? "    btn.setAttribute('aria-pressed', String(active));\n" : ""}    btn.addEventListener('click', function () {
      if (kind === 'activity') { activityFilter = (activityFilter === value.toLowerCase()) ? '' : value.toLowerCase(); }
      else { verticalFilter = (verticalFilter === value.toLowerCase()) ? '' : value.toLowerCase(); }
      renderFilters();
      renderCards();${v2 ? `
      focusFilter(kind);` : ""}
    });
    mount.appendChild(btn);
  }
${v2 ? `
  var activityCaption = ${embedFn(activityName)};
  // The filters are drawn anew on every choice: the hand stays on the one it chose.
  function focusFilter(kind) {
    var group = root.querySelector('[data-filter-group="' + kind + '"]');
    var at = group && group.querySelector('select');
    if (at) { at.focus(); }
  }
  // What the person named itself is a list; it presses the same buttons.
  function filterGroup(mount, kind, label, values, chosen) {
    var group = document.createElement('div'), bar = document.createElement('div'), name = document.createElement('span');
    group.className = 'lg-set';
    group.setAttribute('data-filter-group', kind);
    name.className = 'form-label';
    name.textContent = label;
    bar.className = 'lg-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', label);
    addPill(bar, kind, '', 'All', chosen === '');
    values.forEach(function (value) { addPill(bar, kind, value, kind === 'activity' ? activityCaption(value) : value, chosen === value.toLowerCase()); });
    group.appendChild(name);
    group.appendChild(bar);
    var list = document.createElement('select');
    list.className = 'form-select';
    list.setAttribute('aria-label', label);
    Array.prototype.forEach.call(bar.children, function (button, i) {
      var option = document.createElement('option');
      option.value = String(i);
      option.textContent = i === 0 ? 'All ' + (kind === 'activity' ? 'activities' : 'verticals') : button.textContent;
      option.selected = button.getAttribute('aria-pressed') === 'true';
      list.appendChild(option);
    });
    // After the event: pressing draws the list anew, and the page still asks where the change came from.
    list.addEventListener('change', function () { window.setTimeout(function () { bar.children[Number(list.value)].click(); }, 0); });
    bar.hidden = true;
    group.appendChild(list);
    mount.appendChild(group);
  }
` : ""}
  function renderFilters() {
    var mount = byId('lg-theme-chooser-filters');
    if (!mount) { return; }
    clearChildren(mount);
    var activities = [];
    var verticals = [];
    var seenA = {};
    var seenV = {};
    var i;
    for (i = 0; i < allSections.length; i++) {
      var a = String(allSections[i].activity || '');
      var v = String(allSections[i].vertical || '');
      if (a !== '' && !seenA[a.toLowerCase()]) { seenA[a.toLowerCase()] = true; activities.push(a); }
      if (v !== '' && !seenV[v.toLowerCase()]) { seenV[v.toLowerCase()] = true; verticals.push(v); }
    }
${v2 ? `    filterGroup(mount, 'activity', 'Activity', activities, activityFilter);
    filterGroup(mount, 'vertical', 'Vertical', verticals, verticalFilter);
    return;
` : ""}    addPill(mount, 'activity', '', 'All activities', activityFilter === '');
    for (i = 0; i < activities.length; i++) { addPill(mount, 'activity', activities[i], activities[i], activityFilter === activities[i].toLowerCase()); }
    addPill(mount, 'vertical', '', 'All verticals', verticalFilter === '');
    for (i = 0; i < verticals.length; i++) { addPill(mount, 'vertical', verticals[i], verticals[i], verticalFilter === verticals[i].toLowerCase()); }
  }

  function markChosenCard() {
    var cards = root.querySelectorAll('[data-lg-theme-card]');
    var i;
    for (i = 0; i < cards.length; i++) {
      var match = chosenSection !== null && cards[i].getAttribute('data-section-public-id') === chosenSection.public_id;
      cards[i].className = match ? 'lg-lib-card in-current' : 'lg-lib-card';
${v2 ? "      cards[i].setAttribute('aria-pressed', String(match));\n" : ""}    }
  }

  function selectSection(s) {
    chosenSection = s;
    var nameEl = byId('lg-theme-canvas-section-name');
    if (nameEl) { nameEl.textContent = s ? s.section_name : ''; }
    markChosenCard();
    refreshCanvas();
  }

  function renderCards() {
    var mount = byId('lg-theme-chooser-list');
    if (!mount) { return; }
    clearChildren(mount);
    var filtered = [];
    var i;
    for (i = 0; i < allSections.length; i++) { if (matchesFilters(allSections[i])) { filtered.push(allSections[i]); } }
    if (filtered.length === 0) {
      var p = document.createElement('p');
      p.className = 'lg-col-help';
      p.style.padding = '8px 4px';
      p.textContent = allSections.length === 0 ? 'No sections yet \\u2014 build one in the Section Builder.' : 'No sections match this filter.';
      mount.appendChild(p);
      return;
    }
    for (i = 0; i < filtered.length; i++) {
      (function (s) {
        var card = document.createElement('div');
        card.className = (chosenSection !== null && chosenSection.public_id === s.public_id) ? 'lg-lib-card in-current' : 'lg-lib-card';
        card.setAttribute('data-lg-theme-card', '1');
        card.setAttribute('data-section-public-id', s.public_id);
        card.setAttribute('data-activity-key', String(s.activity || '').toLowerCase());
        card.setAttribute('data-vertical-key', String(s.vertical || '').toLowerCase());
        card.setAttribute('role', 'button');
${v2 ? "        card.setAttribute('aria-pressed', String(chosenSection !== null && chosenSection.public_id === s.public_id));\n" : ""}        card.setAttribute('tabindex', '0');
        card.setAttribute('aria-label', 'Preview section ' + s.section_name);
        var top = document.createElement('div');
        top.className = 'lg-lc-top';
        var nm = document.createElement('span');
        nm.className = 'lg-lc-name';
        nm.textContent = s.section_name;
        nm.title = s.section_name;
        top.appendChild(nm);
        var meta = document.createElement('div');
        meta.className = 'lg-lc-meta';
        var chip = document.createElement('span');
        chip.className = 'lg-chip-activity';
        chip.textContent = ${v2 ? "activityCaption(s.activity || '')" : "(s.activity || '')"} + ' \\u00b7 ' + (s.vertical || '');
        meta.appendChild(chip);
        card.appendChild(top);
        card.appendChild(meta);
        card.addEventListener('click', function () { selectSection(s); });
        card.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selectSection(s); }
        });
        mount.appendChild(card);
      })(filtered[i]);
    }
  }

  // Every page of the list: the API caps page_size at 100 and answers a larger
  // ask with 25 rows, so the old ?page_size=200 showed only the 25 most
  // recently edited sections.
  function fetchAllItems(base) {
    var sep = base.indexOf('?') >= 0 ? '&' : '?';
    var all = [];
    function page(n) {
      return fetch(base + sep + 'page_size=100&page=' + n, {
        credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function (r) { return r.json(); }).then(function (body) {
        all = all.concat((body && body.items) || []);
        if (body && body.paging && body.paging.has_next === true && n < 50) { return page(n + 1); }
        return { items: all };
      });
    }
    return page(1);
  }
  function loadSections() {
    fetchAllItems('/api/admin/leadgen/sections?status=active').then(function (body) {
      allSections = (body && body.items) || [];
      renderFilters();
      renderCards();
      if (chosenSection === null && allSections.length > 0) { selectSection(allSections[0]); }
      else if (allSections.length === 0) { setStatus('No sections yet \\u2014 build one in the Section Builder.'); }
    }).catch(function () { setStatus('Could not load the section library.'); });
  }

  var searchInput = byId('lg-theme-chooser-search');
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      searchTerm = (searchInput.value || '').trim().toLowerCase();
      renderCards();
    });
  }

  // --- CENTER canvas refresh (POST /api/admin/leadgen/sections/preview) ------
  // R2 P2 FIX-FIRST (MAJOR-1 leg 2): the WORKING theme this rail has edited
  // but whose write may still be in flight (or may have been rejected). The
  // canvas posts it EXPLICITLY as frame_context.draft_theme — the Templates
  // canvas's own idiom (quotes-tabs/templates.ts posts draft_frame_config/
  // draft_theme, which is exactly why that canvas was immune to the
  // stored-column gap this leg closes) — so a rail edit renders without
  // depending on the save round-trip. null (nothing edited yet this session)
  // sends no key at all: the server resolves the STORED theme, unchanged.
  var railDraftTheme = null;
  // hasAnyKey now comes from the shared theme-preset-resolve snippet above.
  var canvasSeq = 0;

  // --- P8-2 B4: the PREVIEW SITE this canvas renders under -------------------
  // FAIL-BEFORE (measured on the real route, r2fix fixture site): this island
  // never sent a site at all, so resolveSiteBranding was never called and the
  // canvas painted no site logo and an EMPTY footer while the Templates canvas
  // beside it painted Contact / Privacy policy / Terms of use for the very
  // same funnel. The site is read from the page's site selects AT EVERY
  // RENDER (never cached at boot), so this canvas and the Templates one can
  // never disagree about which site is on screen.
  //
  // The default is the SAME rule quotes-tabs/templates.ts (populateSiteSelect)
  // and quotes-tabs/funnel.ts (initSiteSelectDefault) already apply: an
  // explicit choice already made on ANOTHER tab's picker wins, else the first
  // option whose SSR-rendered data-badge is "Active". Without agreeing on that
  // rule the two canvases would boot on different sites and "matching
  // Templates for the same site and moment" could not hold.
  function siteSelectList() {
    // Feature-detected: the ES5 island-probe harnesses stub document with
    // querySelector/getElementById only, and a missing picker must never stop
    // the canvas from rendering.
    if (!document.querySelectorAll) { return []; }
    var found = document.querySelectorAll('[data-site-select]');
    var out = [];
    var i;
    for (i = 0; i < found.length; i++) { out.push(found[i]); }
    return out;
  }
  function mySiteSelect() { return byId('lg-theme-site-select'); }
  function currentSiteId() {
    var mine = mySiteSelect();
    if (mine && mine.value) { return mine.value; }
    var all = siteSelectList();
    var i;
    for (i = 0; i < all.length; i++) { if (all[i].value) { return all[i].value; } }
    return '';
  }
  function initSiteDefault() {
    var mine = mySiteSelect();
    var all = siteSelectList();
    var chosen = '';
    var i;
    for (i = 0; i < all.length; i++) {
      if (all[i] !== mine && all[i].value) { chosen = all[i].value; break; }
    }
    if (chosen === '' && mine && mine.querySelector) {
      var active = mine.querySelector('option[data-badge="Active"]');
      if (active) { chosen = active.value || ''; }
    }
    if (chosen === '') { return; }
    for (i = 0; i < all.length; i++) { all[i].value = chosen; }
  }
  // ONE delegated listener for EVERY site picker on the page (this tab's own,
  // the Templates canvas's, and the top bar's #lg-site-select — the control
  // the owner is pointing at in Image18): whichever one the operator uses, the
  // others follow and this canvas re-renders. quotes-tabs/templates.ts holds
  // the mirror half for its own canvas, so one choice moves both.
  document.addEventListener('change', function (ev) {
    var el = (ev && ev.target) ? ev.target : null;
    if (!el || !el.getAttribute || el.getAttribute('data-site-select') === null) { return; }
    var picked = el.value || '';
    var all = siteSelectList();
    var i;
    for (i = 0; i < all.length; i++) { if (all[i] !== el) { all[i].value = picked; } }
    refreshCanvas();
  });

  // --- P8-2 B4: the BROKEN-LOGO watcher, brought to parity ------------------
  // Owner (SRC-11A, Image18): "I chose a site - why I don't see its logo????"
  // — the red box in that image is a ~143x18 sliver of alt text where the logo
  // belongs. quotes-tabs/templates.ts already answers that on ITS canvas
  // (watchCanvasLogo, R2 P7 D1); this canvas had NO watcher at all, so a site
  // whose stored logo file is gone showed the same unexplained sliver here.
  // Same mechanism, same copy (LOGO_UNREACHABLE_CANVAS_TEXT, imported): the
  // srcdoc iframe has scripting OFF, so nothing inside the document can react
  // to the load failure — the ADMIN page can, because sandbox="allow-same-
  // origin" keeps contentDocument reachable.
  var LOGO_UNREACHABLE_TEXT = ${JSON.stringify(LOGO_UNREACHABLE_CANVAS_TEXT)};
  function replaceBrokenLogo(img) {
    if (!img || img.getAttribute('data-logo-broken') === '1') { return; }
    img.setAttribute('data-logo-broken', '1');
    var doc = img.ownerDocument;
    var chip = doc.createElement('span');
    chip.className = 'lg-frame-logo-fallback';
    chip.setAttribute('data-logo-unreachable', '1');
    chip.setAttribute('style', 'display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#5A6470;background:#F6F8FB;border:1px dashed #E1E6EE;border-radius:20px;padding:7px 14px');
    chip.appendChild(doc.createTextNode(LOGO_UNREACHABLE_TEXT));
    if (img.parentNode) { img.parentNode.replaceChild(chip, img); }
  }
  function armLogoErrorHandler(img) {
    if (img.getAttribute('data-logo-armed') === '1') { return; }
    img.setAttribute('data-logo-armed', '1');
    img.onerror = function () { replaceBrokenLogo(img); };
  }
  function checkCanvasLogos(idoc) {
    if (!idoc || !idoc.querySelectorAll) { return; }
    var imgs = idoc.querySelectorAll('img.lg-logo-img');
    var i;
    for (i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      // complete && naturalWidth === 0 is the browser's own "this load failed"
      // state; a still-loading image is re-checked by the img's error handler.
      if (img.complete && img.naturalWidth === 0) { replaceBrokenLogo(img); }
      else if (!img.complete) { armLogoErrorHandler(img); }
    }
  }
  function watchCanvasLogo(frame) {
    var run = function () {
      var idoc = null;
      try { idoc = frame.contentDocument; } catch (e) { idoc = null; }
      checkCanvasLogos(idoc);
    };
    frame.onload = run;
    // srcdoc can already be parsed when a re-render reuses the same document;
    // one deferred pass covers that race without polling.
    if (window.setTimeout) { window.setTimeout(run, 250); }
  }

${v2 ? `  // The phone is 390 wide inside at every size of the screen; it is only drawn smaller.
  function fitPhone() {
    var frame = byId('lg-theme-canvas-frame'), stage = frame && frame.parentNode;
    if (!stage || !stage.clientWidth) { return; }
    var high = stage.clientHeight, scale = Math.min(1, stage.clientWidth / 408, high < 400 ? 0.6 : high / 758);
    frame.style.zoom = String(scale);
    frame.style.height = Math.min(844, Math.floor(high / scale) - 18) + 'px';
  }
  if (typeof ResizeObserver === 'function' && byId('lg-theme-canvas-frame')) { new ResizeObserver(fitPhone).observe(byId('lg-theme-canvas-frame').parentNode); }
` : ""}  function refreshCanvas() {
    var frame = byId('lg-theme-canvas-frame');
    if (!frame || chosenSection === null) { return; }
    canvasSeq += 1;
    var seq = canvasSeq;
    // P8 B3 (R6-1): the carried (chip-clicked) funnel when present, the
    // editor-default otherwise -- read fresh on every refresh, never cached.
    var targetFunnel = targetFunnelPublicId();
    var frameCtx = targetFunnel !== ''
      ? { funnel_public_id: targetFunnel, variant_public_id: targetVariantPublicId() }
      : { default: true };
    if (targetFunnel !== '' && railDraftTheme !== null && hasAnyKey(railDraftTheme)) {
      frameCtx.draft_theme = railDraftTheme;
    }
    // P8-2 B4: the chosen site rides the SAME frame_context the funnel does —
    // only on the funnel-pinned branch, since the empty-state branch
    // ({default:true}) resolves no funnel to brand.
    var pickedSite = currentSiteId();
    if (targetFunnel !== '' && pickedSite !== '') { frameCtx.site_id = pickedSite; }
    // The whole saved section, as a visitor gets it: its bound title and subtitle and its own look too.
    var body = {
      content_json: chosenSection.content_json,
      section_public_id: chosenSection.public_id,
      headline_text: chosenSection.headline_text,
      subheadline_text: chosenSection.subheadline_text,
      continue_mode: chosenSection.continue_mode,
      design_overrides_json: chosenSection.design_overrides_json,
      dyn: chosenSection.dyn,
      viewport: ${v2 ? "'mobile',\n      match_live: true,\n      as_visitor: true" : "'desktop'"},
      frame_context: frameCtx
    };
    setStatus('Loading preview\\u2026');
    fetch('/api/admin/leadgen/sections/preview', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); }).then(function (res) {
      if (seq !== canvasSeq) { return; }
      if (!res.ok || !res.body || !res.body.preview) { setStatus('Preview unavailable.'); return; }
      var p = res.body.preview;
      frame.setAttribute('srcdoc', '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}' + (p.css || '') + '</style></head><body>' + (p.html || '') + '</body></html>');
      watchCanvasLogo(frame);
      setStatus('');
    }).catch(function () {
      if (seq !== canvasSeq) { return; }
      setStatus('Preview failed: network error.');
    });
  }

  // --- RIGHT rail: live-apply a control edit, then refresh the canvas --------
  // R2 register R7 normalization: "resolve the preset into inline values, or
  // drop theme_id when overriding" — this RESOLVES the preset (see
  // inlineThemeFromPreset below) the moment ANY inline control is edited
  // through this rail, so the funnel's theme_json never carries theme_id
  // alongside inline fields (the combination validateTheme rejects) AND the
  // preset's own values survive the edit.
  function setPath(obj, path, value) {
    var parts = path.split('.');
    var cur = obj;
    var i;
    for (i = 0; i < parts.length - 1; i++) {
      var existing = cur[parts[i]];
      var isPlainObject = existing !== null && typeof existing === 'object' && Object.prototype.toString.call(existing) !== '[object Array]';
      if (!isPlainObject) { cur[parts[i]] = {}; }
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  // A queued edit whose value is null means DELETE the key — the funnel-tab
  // island's own writeThemeValue semantics ("absent inherits from the base
  // design", 09 §9.2), which is what "Reset to inherited" queues through the
  // seam below. Never setPath(null): an explicit null is not a theme value.
  function deletePath(obj, path) {
    var parts = path.split('.');
    var cur = obj;
    var i;
    for (i = 0; i < parts.length - 1; i++) {
      var next = cur[parts[i]];
      if (next === null || typeof next !== 'object') { return; }
      cur = next;
    }
    if (cur !== null && typeof cur === 'object') { delete cur[parts[parts.length - 1]]; }
  }

  // R2 P2 FIX-FIRST-2 (FIX 3): the rejection branch reads the PARSED body.
  // Both fetch wrappers in this island resolve {ok: r.ok, body: <parsed JSON>},
  // so body.error is the server's own message — but "Validation failed"
  // alone told the operator nothing about WHICH setting was refused. This
  // lifts the per-problem/per-field text out too, exactly as the quote
  // editor's own saveFailureText (quotes-tabs/funnel.ts) already does for the
  // one-Save chain, so the operator sees the server's actual reason.
${v2 ? "  " + REFUSAL_SNIPPET + "\n" : ""}  function saveRejectionText(body) {
${v2 ? "    return refusalText(body) || NOT_SAVED;\n  }\n" : `    var msg = (body && typeof body.error === 'string' && body.error !== '') ? body.error : 'Could not apply the change.';
    var parts = [];
    var i;
    var k;
    if (body && body.problems && body.problems.length) {
      for (i = 0; i < body.problems.length; i++) {
        if (body.problems[i] && body.problems[i].message) { parts.push(body.problems[i].message); }
      }
    }
    if (body && body.fields) {
      for (k in body.fields) {
        if (Object.prototype.hasOwnProperty.call(body.fields, k) && body.fields[k]) { parts.push(String(body.fields[k])); }
      }
    }
    return parts.length > 0 ? (msg + ' \\u2014 ' + parts.join(' ')) : msg;
  }
`}
  function overrideIsOn() {
    // Queried by the radio GROUP name (renderOverrideSwitch's own
    // name="lg-ov-<group>") — never by concatenating the words "data",
    // "override" and "group" into one attribute-selector literal here, since
    // an unrelated control-arm SSR scan elsewhere in the quote editor greps
    // the whole page for that exact substring appearing anywhere at all.
    var el = document.querySelector('input[name="lg-ov-theme"]:checked');
    return !!(el && el.value === 'override');
  }

  // inlineThemeFromPreset now comes from the shared theme-preset-resolve
  // snippet above (RESOLVEs an applied preset into inline values so the rail
  // edit below merges on top of the preset's own values, not a bare
  // theme_id).

  // P8-1 J1 (review #4, BLOCKER F-1) — THE READ-BEFORE-MERGE FAILS CLOSED.
  // FAIL-BEFORE (driven twice by review #4): the GET below had NO r.ok check
  // at all — a 500 answered a JSON {error} body, 'getBody.theme' read
  // undefined, the merge base collapsed to {} and the very next PUT REPLACED
  // the funnel's whole stored theme with the single edit just made. Measured
  // on P8-Charlie (j10-wipe-log.txt, no target switch, one Shadows -> High
  // select): a stored theme carrying palette.brand_primary, palette.accent and
  // typography.display_size became exactly {"scales":{"shadow":
  // "high"}}; and again with a target switch (j3-m2-log.txt) it became
  // {"palette":{"brand_secondary":"error"}} after ONE colour click. The PRESET
  // sub-case three lines into the chain already aborts for precisely this
  // reason (presetInlineOrAbort, whose comment describes the same wipe); this
  // is that same shape for the funnel-theme read itself, so an unreadable GET
  // writes NOTHING and the operator is told.
  // theme === null is NOT unreadable: frame-handlers.ts themeProjection
  // returns {theme: null} for a funnel that simply has no stored theme yet,
  // and that funnel's FIRST edit must still save.
  function themeReadIsReadable(res) {
    return !!(res && res.ok && res.body && typeof res.body === 'object' && res.body.theme !== undefined);
  }
  function themeWriteAbortError(body, pub) {
    var name = funnelNameOf(pub, 'that funnel');
    var msg = ${v2 ? "'Could not read the theme, nothing was stored. Press Save again.'" : `'Could not read the current theme for ' + name + ' \\u2014 ' + themeReadWhy(body) +
      '. Your change was NOT saved and ' + name + '\\u2019s stored theme is unchanged.'`};
    var e = new Error(msg);
    e.lgOperatorMessage = msg;
    return e;
  }

  // Read the preset once so the warning and the inline copy use the same record.
  function presetRecordOrAbort(themeId) {
    return ${v2 ? "saveFetch" : "fetch"}('/api/admin/leadgen/themes/' + encodeURIComponent(themeId), {
      credentials: 'same-origin', headers: { 'Accept': 'application/json' }
    }).then(function (rp) {
      if (!rp.ok) { throw presetLoadError(); }
      return rp.json().then(function (pb) {
        if (!pb || !pb.item) { throw presetLoadError(); }
        return pb.item;
      }, function () { throw presetLoadError(); });
    }, function (${v2 ? "err" : ""}) { ${v2 ? `if (err && err.message === '${SAVE_TIMEOUT}') throw err; ` : ""}throw presetLoadError(); });
  }
  var themeCopyDialog = null;
  var themeCopyAnswer = null;
  function closeThemeCopy(ok) {
    var answer = themeCopyAnswer;
    themeCopyAnswer = null;
    if (themeCopyDialog) { themeCopyDialog.overlay.className = 'lg-board-guard lg-hidden'; }
    if (answer) { answer(ok); }
  }
  function buildThemeCopyDialog() {
    var overlay = document.createElement('div');
    overlay.className = 'lg-board-guard lg-hidden';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-describedby', 'lg-theme-copy-text');
    overlay.setAttribute('data-theme-copy-confirm', '');
    var panel = document.createElement('div');
    panel.className = 'lg-board-guard-panel';
    var body = document.createElement('div');
    body.className = 'lg-board-guard-body';
    body.setAttribute('id', 'lg-theme-copy-text');
    body.style.color = 'var(--c-text)';
    var foot = document.createElement('div');
    foot.className = 'lg-board-guard-foot';
    var cancel = document.createElement('button');
    cancel.setAttribute('type', 'button');
    cancel.className = 'btn btn-outline';
    cancel.setAttribute('data-theme-copy-cancel', '');
    cancel.textContent = 'Cancel';
    var go = document.createElement('button');
    go.setAttribute('type', 'button');
    go.className = 'btn btn-primary';
    go.setAttribute('data-theme-copy-continue', '');
    go.textContent = 'Continue';
    cancel.addEventListener('click', function () { closeThemeCopy(false); });
    go.addEventListener('click', function () { closeThemeCopy(true); });
    overlay.addEventListener('keydown', function (ev) {
      if (ev && (ev.key === 'Escape' || ev.keyCode === 27)) { closeThemeCopy(false); }
    });
    foot.appendChild(cancel);
    foot.appendChild(go);
    panel.appendChild(body);
    panel.appendChild(foot);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    return { overlay: overlay, body: body, cancel: cancel };
  }
  // Resolves true (Continue) or false (Cancel / Escape).
  function askThemeCopy(drops) {
    return new Promise(function (resolve) {
      if (!themeCopyDialog) { themeCopyDialog = buildThemeCopyDialog(); }
${v2 ? `      // At most twelve words: as many names as fit, short ones first; all of them in the title.
      var shown = drops.slice().sort(function (a, b) { return a.split(' ').length - b.split(' ').length; });
      function question() {
        var last = shown.length < drops.length ? drops.length - shown.length + ' more' : shown[shown.length - 1];
        var first = shown.length < drops.length ? shown : shown.slice(0, -1);
        return 'Create a copy of this theme without ' + (first.length ? first.join(', ') + ' and ' : '') + last + '?';
      }
      while (shown.length > 1 && question().split(' ').length > 12) { shown.pop(); }
      themeCopyDialog.body.textContent = question();
      themeCopyDialog.body.setAttribute('title', shown.length < drops.length ? 'Without ' + drops.join(', ') : '');
` : `      var names = drops.length === 1 ? drops[0] : drops.slice(0, -1).join(', ') + ' and ' + drops[drops.length - 1];
      themeCopyDialog.body.textContent = 'Create a copy of this theme for this funnel without ' + names + '?';
`}      themeCopyAnswer = resolve;
      themeCopyDialog.overlay.className = 'lg-board-guard';
      themeCopyDialog.cancel.focus();
    });
  }
  function themeCopyCancelled() {
    var e = new Error('cancelled');
    e.lgThemeCopyCancelled = true;
    return e;
  }
  // True from the moment the question is asked until that save has finished:
  // a flush in that window waits (re-queued) instead of asking a second time
  // or racing the copy's PUT.
  var themeCopyBusy = false;

  var applyTimer = null;
  var pendingEdits = {};
${v2 ? `  var editNo = 0, themeEdits = Object.create(null);
  function editsFor(pub) {
    return themeEdits[pub] || (themeEdits[pub] = { latest: {}, confirmed: {}, unanswered: {} });
  }
  // The page Save and the timer share the same edit numbers and the same last unanswered PUT per size.
  function noteThemePress(pub) {
    var batch = editsFor(pub), pressed = editNo, generations = Object.assign({}, batch.latest);
    var sizes = ['button_defaults.min_height', 'button_defaults.radius', 'card_defaults.radius'];
    var before = {};
    function pair(theme, path) {
      var keys = path.split('.'), group = theme[keys[0]] || {};
      return JSON.stringify([group[keys[1]], group[keys[1] + '_px']]);
    }
    // Only pending() settles a size. A matching step or an empty pixel field
    // on its own says nothing about whether the whole pick was stored.
    function byValue(values) {
      var other = Object.assign({}, values);
      sizes.forEach(function (path) {
        delete other[path];
        delete other[path + '_px'];
      });
      return other;
    }
    function pending(reply, edits) {
      // With a preset reference the funnel's sizes are returned alongside the reference.
      var theme = reply.own || reply.theme || {};
      var left = Object.assign({}, edits);
      sizes.forEach(function (path) {
        var last = batch.unanswered[path], now = before[path] = pair(theme, path);
        var px = path + '_px', keys = [path, px];
        // Going back to Exact before the step landed leaves the stored fallback step alone.
        if (generations[px] > generations[path] && typeof left[px] === 'number') delete left[path];
        // Only an unchanged reading can need a resend. Otherwise both keys are settled,
        // including for a timer still waiting behind this read. Later picks have higher numbers.
        if (last && (now === last.sent || now !== last.before)) {
          confirm(keys, last.through);
        }
        // A queued press must not send an older pick while its replacement is still pending.
        var replaced = batch.latest[path] > pressed || batch.latest[px] > pressed || (last && last.through > pressed);
        keys.forEach(function (key) {
          if (replaced || generations[key] <= batch.confirmed[key]) delete left[key];
        });
      });
      return left;
    }
    function lost(merged, edits) {
      sizes.forEach(function (path) {
        if (path in edits || path + '_px' in edits) {
          batch.unanswered[path] = { before: before[path], sent: pair(merged, path), through: pressed };
        }
      });
    }
    function confirm(paths, through) {
      if (through === undefined) through = pressed;
      paths.forEach(function (path) {
        // A page Save can reach the theme after a newer automatic write or its confirming read.
        var size = path.replace(/_px$/, ''), last = batch.unanswered[size];
        // Exact sends only pixels, but also retires the step it replaced through this press.
        var keys = sizes.indexOf(size) === -1 ? [path] : [size, size + '_px'];
        keys.forEach(function (key) {
          batch.confirmed[key] = Math.max(batch.confirmed[key] || 0, through);
        });
        if (last && last.through <= through) delete batch.unanswered[size];
      });
    }
    return { generations: generations, pending: pending, byValue: byValue, lost: lost, confirm: confirm };
  }
` : ""}  // P8-1 F1: the funnel that was on screen when the operator made the queued
  // edit. Switching the picker inside the 350ms debounce must not redirect an
  // already-made edit onto the newly picked funnel.
  var pendingFunnel = '';
  function flushThemeEdits() {
    applyTimer = null;
    // G-G3: while a copy question (or that save) is open, queued edits stay
    // queued, for the same funnel, and are tried again shortly.
    if (themeCopyBusy${v2 ? " && pendingFunnel === targetFunnelPublicId()" : ""}) { applyTimer = window.setTimeout(flushThemeEdits, 350); return; }
    var edits = pendingEdits;
    pendingEdits = {};
${v2 ? "    var taken = editNo;\n" : ""}    // P8-1 F1 (B3/R6-1): read+write THAT funnel -- the persisted target when
    // one is chosen, the editor-default otherwise. FAIL-BEFORE: this used the
    // frozen funnelPublicId unconditionally, so a Theme-chip click on a
    // DIFFERENT funnel column still GET+PUT the editor-selected funnel.
    var targetFunnel = pendingFunnel !== '' ? pendingFunnel : targetFunnelPublicId();
    pendingFunnel = '';
    if (targetFunnel === '') { return; }
    var ownsThemeCopy = false;
    function releaseThemeCopy() {
      if (ownsThemeCopy) { ownsThemeCopy = false; themeCopyBusy = false; }
    }
    var base = '/api/admin/leadgen/funnels/' + encodeURIComponent(targetFunnel) + '/theme';
    var previousDraft = railDraftTheme;
    ${v2 ? `var batch = editsFor(targetFunnel), lastEdit = batch.latest;
    var press = noteThemePress(targetFunnel);
    themeTurn(function () { var stored = '', tries = 0, asked = '';
    // Save can finish after the timer fires. Check each path when this batch gets its turn.
    Object.keys(edits).forEach(function (path) {
      if (press.generations[path] <= batch.confirmed[path]) delete edits[path];
    });
    if (!hasAnyKey(edits)) {
      if (editNo === taken) setStatus('');
      return Promise.resolve();
    }
    ` : ""}setStatus('Applying\\u2026');
    ${v2 ? `// Stored by another window since the reading: read again, and only these edits go on top.
    function write() { var pending, recovered; return saveFetch` : "fetch"}(base, { credentials: 'same-origin', headers: { 'Accept': 'application/json'${v2 ? ", 'X-Look-Version': '1'" : ""} } })
      .then(function (r) {
${v2 ? "        stored = r.headers.get('ETag') || '';\n" : ""}        return r.json().then(function (j) { return { ok: r.ok, body: j }; }, function () { return { ok: false, body: null }; });
      })
      .then(function (getRes) {
        // P8-1 J1 (F-1): fail CLOSED — see themeReadIsReadable above.
        if (!themeReadIsReadable(getRes)) { throw themeWriteAbortError(getRes.body, targetFunnel); }
        var current = getRes.body.theme || {};
${v2 ? `        pending = press.pending(getRes.body, edits);
        if (!hasAnyKey(pending)) {
          if (targetFunnel === targetFunnelPublicId()) { railDraftTheme = null; refreshCanvas(); }
          recovered = getRes;
          return;
        }
` : ""}        if (typeof current.theme_id === 'string' && current.theme_id !== '') {
          // FAIL-CLOSED (R2 P2 FIX-FIRST-2): an unreadable preset ABORTS here
          // — no PUT, stored theme untouched (see the shared snippet).
          return presetRecordOrAbort(current.theme_id).then(function (rec) {
            var drops = presetCopyDrops(rec);
            if (drops.length === 0${v2 ? " || asked === drops.join()" : ""}) { return ${v2 ? "ownOverPreset(rec, getRes.body.own, inlineThemeFromPreset)" : "rec"}; }
            ${v2 ? "asked = drops.join();\n            " : ""}ownsThemeCopy = true;
            themeCopyBusy = true;
            return askThemeCopy(drops).then(function (ok) {
              if (!ok) { throw themeCopyCancelled(); }
              return ${v2 ? "ownOverPreset(rec, getRes.body.own, inlineThemeFromPreset)" : "rec"};
            });
          })${v2 ? "" : ".then(inlineThemeFromPreset)"};
        }
        var inline = {};
        var k;
        for (k in current) {
          if (Object.prototype.hasOwnProperty.call(current, k) && k !== 'theme_id') { inline[k] = current[k]; }
        }
        return inline;
      })
      .then(function (baseTheme) {${v2 ? `
        if (recovered) return recovered;
        var edits = pending;` : ""}
        var merged = baseTheme || {};
        var k;
        for (k in edits) {
          if (Object.prototype.hasOwnProperty.call(edits, k)) {
            if (edits[k] === null) { deletePath(merged, k); }
            else { setPath(merged, k, edits[k]); }
          }
        }
        // Leg 2: render the DRAFT now — the canvas no longer waits on (nor
        // depends on) the write landing. P8-1 F1: unless the operator has
        // since switched funnels, in which case the canvas is already showing
        // the OTHER funnel and this draft is not its theme.
        if (targetFunnel === targetFunnelPublicId()) {
          railDraftTheme = merged;
          refreshCanvas();
        }
        return ${v2 ? "saveFetch" : "fetch"}(base, {
          method: 'PUT', credentials: 'same-origin',
          headers: ${v2 ? "Object.assign({ 'content-type': 'application/json', 'Accept': 'application/json', 'X-Look-Version': '1' }, stored ? { 'If-Match': stored } : {})" : "{ 'content-type': 'application/json', 'Accept': 'application/json' }"},
          body: JSON.stringify({ theme_json: merged })
        }).then(function (r2) { ${v2 ? `
          if (r2.status === 412 && ++tries < 5) return write();
          if (r2.status >= 500) press.lost(merged, edits);
          return r2.json().then(function (body) {
            return { ok: r2.ok, body: body, stale: r2.status === 412, unsure: r2.status >= 500 };
          }, function (error) {
            if (r2.ok) press.lost(merged, edits);
            throw error;
          });
        }, function (error) { press.lost(merged, edits); throw error; }` : "return r2.json().then(function (j2) { return { ok: r2.ok, body: j2 }; }); }"});
      })${v2 ? "; }\n      return write()" : ""}
      .then(function (res) {
        releaseThemeCopy();
        if (!res.ok) {
          // A rejected save must not leave the canvas showing a value the
          // funnel does not have — roll the draft back and re-render (same
          // still-on-that-funnel condition as the draft render above).
          if (targetFunnel === targetFunnelPublicId()) {
            railDraftTheme = previousDraft;
            refreshCanvas();
          }
          setNotice(${v2 ? `res.stale ? '${CHANGED_ELSEWHERE}' : res.unsure ? 'Save not confirmed. Try again.' : ` : ""}saveRejectionText(res.body));
          return;
        }
        ${v2 ? "press.confirm(Object.keys(edits)); if (editNo === taken) { setStatus(''); }" : "setStatus('');"}
        // P8-1 F6 — ONE operator edit, ONE write. quotes-tabs/funnel.ts also
        // records every [data-theme-key]/palette edit (its own delegated
        // listeners cover this rail) and its one-Save chain re-sent them: a
        // single Display-size change was MEASURED issuing two
        // PUT /funnels/<target>/theme. Telling that island which paths just
        // LANDED lets it retire them; a rejected save takes the branch above
        // and announces nothing, so Save stays the retry.
        var landed = [];
        var pk;
        for (pk in edits) { if (Object.prototype.hasOwnProperty.call(edits, pk)${v2 ? " && lastEdit[pk] <= taken" : ""}) { landed.push(pk); } }
        try {
          var doneEvt = document.createEvent('CustomEvent');
          doneEvt.initCustomEvent('lg:theme-autosaved', true, false, { funnel_public_id: targetFunnel, paths: landed${v2 ? ", theme: res.body.theme || {}, own: res.body.own, effective_tokens: res.body.effective_tokens" : ""} });
          document.dispatchEvent(doneEvt);
        } catch (e) { /* engines without createEvent: the chain simply re-sends the same value */ }
      })
      .catch(function (err) {
        releaseThemeCopy();
        // G-G3: the operator chose Cancel - nothing was sent, nothing to say.
        if (err && err.lgThemeCopyCancelled) { setStatus('');${v2 ? `
          if (document.dispatchEvent && typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('lg:theme-cancelled', { detail: { funnel_public_id: targetFunnel,
            paths: Object.keys(edits).filter(function (path) { return lastEdit[path] <= taken; }) } }));
         ` : ""} return; }
        // A fail-closed read (presetInlineOrAbort, or the funnel-theme read
        // itself since P8-1 J1) rejects BEFORE any PUT — the funnel's theme is
        // untouched, so say exactly that instead of the generic network line.
        var msg = ${v2 ? `!(err && err.lgOperatorMessage) ? 'Save not confirmed. Try again.' : ` : ""}(err && err.lgOperatorMessage) ? err.lgOperatorMessage : 'Network error applying the change.';
        setNotice(msg);
        // P8-1 J1 (F-1/F-7): a REFUSED edit is page-level news. The rail's
        // status line lives at the top of the canvas column, which was
        // measured off-screen while the operator worked the rail below it, so
        // the refusal also goes to the page's own banner (the SAME element
        // showPageError already owns — no new surface).
${v2 ? "" : "        showPageError(msg);"}
      })${v2 ? "; })" : ""};
  }

  function queueThemeEdit(path, value) {
    // A non-control variant with its OWN override switch turned ON writes to
    // the VARIANT's frame_overrides_json, not the funnel's theme_json — left
    // to the existing override-save flow untouched (narrower scope, R2 note).
    // P8-1 F6: that arm belongs to the EDITOR's funnel. While this panel is
    // pointed at a DIFFERENT funnel the arm is not part of it, so standing
    // down here would drop the edit on the floor (the editor arm's override
    // flow cannot write another funnel) — the target funnel's own theme is
    // the only correct destination, and that is this autosave's.
    if (!isControl && overrideIsOn() && targetFunnelPublicId() === funnelPublicId) { return; }
    // A fresh edit clears the previous refusal notice — the operator is
    // trying again, and a stale message must not outrank the new attempt.
    setNotice('');
${v2 ? `    // After a quick Save the picker can move on before the old timer fires. Keep the batches separate.
    var pub = targetFunnelPublicId();
    if (pendingFunnel && pendingFunnel !== pub) { window.clearTimeout(applyTimer); flushThemeEdits(); }
    editsFor(pub).latest[path] = ++editNo;
` : ""}    pendingEdits[path] = value;
    // P8-1 F1: pin the funnel AT QUEUE TIME (see pendingFunnel above).
    if (pendingFunnel === '') { pendingFunnel = targetFunnelPublicId(); }
    if (applyTimer) { window.clearTimeout(applyTimer); }
    applyTimer = window.setTimeout(flushThemeEdits, 350);
  }

  var railEl = byId('lg-theme-rail');
  if (railEl) {
${v2 ? `    railEl.noteThemePress = noteThemePress;
` : ""}    railEl.addEventListener('change', function (ev) {
      var el = ev.target;
      if (!el || !el.getAttribute) { return; }
      var key = el.getAttribute('data-theme-key');
      if (key === null) { return; }
${v2 ? `      // Exact opens the number field without editing either stored key.
      if (el.parentElement.hasAttribute('data-theme-size')) {
        var pick = el.parentElement.querySelector('select'), px = el.parentElement.querySelector('input');
        if (el === pick) {
          px.hidden = pick.value !== 'exact';
          if (!px.hidden) { ev.stopPropagation(); px.focus(); return; }
          // A step clears even pixels saved elsewhere since this box was loaded.
          px.value = '';
          px.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
` : ""}      // OWNER 2026-08-23 — the px axes are NUMBER inputs, and two things about
      // them differ from every select in this rail:
      //   1. the stored value is a NUMBER. Sending el.value would send the
      //      string "72", which validateTheme refuses by design (it refuses
      //      "16px" for the same reason) — so the operator's very first entry
      //      would have failed to save.
      //   2. an EMPTY box means "inherit from base", and the only way to say
      //      that is to remove the key: null is this flow's own unset signal
      //      (flushThemeEdits deletePath). The selects keep their existing
      //      behaviour untouched — a blank select still queues nothing.
      if (el.type === 'number') {
        if (el.value === '') { queueThemeEdit(key, null); return; }
        var n = Number(el.value);
        // Not a number, or not whole: leave the stored theme alone rather than
        // queue a value the save would reject. The input's own min/max/step
        // already keep the spinner inside the range.
        if (!isFinite(n) || Math.floor(n) !== n) { ${v2 ? "setNotice('Write a whole number.'); " : ""}return; }
        queueThemeEdit(key, n);
        return;
      }
      ${v2 ? "queueThemeEdit(key, el.value === '' ? null : el.value);" : "if (el.value !== '') { queueThemeEdit(key, el.value); }"}
    });
  }

  // R2 P2 FIX-FIRST-2 (MAJOR-1 residue) — THE CONVERGENT PALETTE SEAM.
  //
  // FAIL-BEFORE: this island listened for its own data-role-pick clicks
  // only, so exactly ONE of the rail's palette affordances moved this canvas.
  // The other three — the harmony steps (Base/Soft wash/Darker/Lighter), the
  // Advanced token administration hex Apply, and Reset to inherited — are
  // owned by quotes-tabs/funnel.ts (harmony mix math, the hex format gate, the
  // role-alias rule, the §4.5 override-vs-funnel split all live there and feed
  // ITS canvas). Their edits reached the TEMPLATES canvas and left this one
  // byte-identical until a Save plus a section re-pick.
  //
  // Rather than re-implement that math in a second island (two copies of the
  // same rules, guaranteed to drift), funnel.ts's ONE palette write path now
  // ANNOUNCES its resolved (role, value) as a bubbling lg:palette-draft-change
  // document event, and this island consumes it through the SAME
  // single draft path a select edit already takes (queueThemeEdit ->
  // flushThemeEdits -> railDraftTheme -> refreshCanvas). One producer, one
  // consumer, one draft path: the role-pick branch that used to live here is
  // GONE because the seam already carries those very clicks — never two
  // triggers for one write. value === null (Reset to inherited) deletes the
  // key, mirroring writeThemeValue's own inherit semantics.
${v2 ? `  document.addEventListener('lg:theme-refusal-gone', function () { setNotice(''); });
  document.addEventListener('lg:theme-stored', function (ev) {
    // A saved theme with settings of its own over it can't be drawn as a draft: the one shown stays.
    if (!ev.detail.draft || !ev.detail.draft.theme_id) { railDraftTheme = ev.detail.draft; }
    refreshCanvas();
  });
` : ""}  document.addEventListener('lg:palette-draft-change', function (ev) {
    var detail = (ev && ev.detail) || null;
    if (detail === null || typeof detail.role !== 'string' || detail.role === '') { return; }
    var value = (detail.value === null || detail.value === undefined) ? null : detail.value;
    queueThemeEdit('palette.' + detail.role, value);
  });

  // --- N11: the preset actions are honest (contract §4 R3 corollary) --------
  // Disabled + "Checking…" is the SSR default (renderThemePresetsPanel) so a
  // slow or failed read never shows a false "ready" — this function is the
  // ONLY thing that ever enables the two buttons, and only once it has
  // CONFIRMED at least one preset exists via the SAME read-only list GET
  // funnel.ts's own loadThemePresetOptions already calls (no new endpoint).
  var PRESET_ZERO_HELP = ${v2 ? "'No presets saved yet.'" : `'No presets saved yet \\u2014 save one from the Themes manager, then it can be applied here.'`};
  var PRESET_READY_HELP = ${v2 ? "''" : `'Save the current look as a reusable preset from the Themes manager, then apply or delete any preset there. Presets are shared across every funnel.'`};
  var PRESET_FAILED_HELP = ${v2 ? "'Could not load the presets. Reload the page.'" : `'Could not check for saved presets \\u2014 reload the page to try again.'`};
  var PRESET_ZERO_TITLE = 'No presets saved yet \\u2014 create one from the Themes manager first.';
${v2 ? "" : "  var PRESET_AB_READY_TITLE = 'Fork this variant with the picked preset as its theme, then set the traffic split';\n"}  var PRESET_TICK_MS = 400;
  var PRESET_SLOW_MS = 4000;
  var PRESET_UNKNOWN_LIMIT = 25;
  var presetShown = '';
  var presetUnknownTicks = 0;

  // FIX ROUND F3 (MINOR-9) — DO NOT ISSUE A SECOND CATALOG READ.
  // FAIL-BEFORE (reviewer, driven): 4x GET /api/admin/leadgen/themes on one
  // Themes-tab load; the 4th was this island's own, added by F2 on top of the
  // three quotes-tabs/funnel.ts's loadThemePresetOptions already issues (its
  // eager boot call, the activate('themes') hook and the presets-frame load
  // handler). The catalog is already on the page: funnel.ts writes it into
  // #lg-theme-preset-select, and that select is the EXACT list "Apply to this
  // funnel" can act on — so deriving availability from it is not merely
  // cheaper, it is more correct than a second GET (a fresh GET is how the
  // buttons came to read "ready" while the picker beside them was empty).
  //
  // The SSR placeholder carries data-lg-preset-ssr (renderThemePresetsPanel,
  // this file) so "funnel.ts has not repopulated yet" is distinguishable from
  // "repopulated, and there are none" WITHOUT pinning any of funnel.ts's
  // strings here — clearChildren() destroys the marker the moment the real
  // list lands. Unknown stays disabled (fail closed).
  function presetSelectState() {
    var sel = byId('lg-theme-preset-select');
    if (!sel || !sel.options) { return 'unknown'; }
    if (sel.options.length > 1) { return 'ready'; }
    if (sel.options.length === 1 && sel.options[0] && sel.options[0].getAttribute && sel.options[0].getAttribute('data-lg-preset-ssr') === '1') { return 'unknown'; }
    if (sel.options.length === 0) { return 'unknown'; }
    return 'zero';
  }
  function applyPresetState(state) {
    var applyBtn = byId('lg-theme-preset-apply');
    var abBtn = byId('lg-theme-ab-this');
    var helpEl = byId('lg-theme-preset-help');
    var hasPresets = state === 'ready';
    var title = state === 'failed' ? PRESET_FAILED_HELP : PRESET_ZERO_TITLE;
    if (applyBtn) { applyBtn.disabled = !hasPresets; applyBtn.title = hasPresets ? '' : title; }
    if (abBtn) { abBtn.disabled = !hasPresets; abBtn.title = hasPresets ? ${v2 ? "''" : "PRESET_AB_READY_TITLE"} : title; }
    if (helpEl) {
      helpEl.textContent = hasPresets ? PRESET_READY_HELP : (state === 'failed' ? PRESET_FAILED_HELP : PRESET_ZERO_HELP);
      // MAJOR-2: the reason is ON SCREEN, not only in a tooltip — and only
      // once the blocked state is CONFIRMED, so an ordinary load never
      // flashes a warning while funnel.ts's read is still in flight.
      helpEl.className = ${v2 ? "'form-help'" : "hasPresets ? 'form-help' : 'form-help lg-preset-help-blocked'"};
    }
  }
  // FIX ROUND F10 (review-p8-3b MINOR-2 + MINOR-5) — WATCH THE PICKER, DO NOT
  // POLL IT FOREVER, AND NEVER LATCH A FAILURE.
  // FAIL-BEFORE (reviewer, source-confirmed): (a) after
  // PRESET_UNKNOWN_LIMIT * PRESET_TICK_MS = 10s of 'unknown' this function
  // called applyPresetState('failed') and RETURNED WITHOUT RESCHEDULING, so a
  // catalog that resolved at 10.1s (slow link, cold worker) left both buttons
  // dead and the help reading "Could not check…" beside a picker full of
  // presets, for the life of the page; (b) in every other state it
  // rescheduled itself every 400ms forever, with no stop condition.
  // Both come from the same root: a timer was standing in for an event that
  // the DOM already publishes. funnel.ts's loadThemePresetOptions repopulates
  // the picker with clearChildren() + appendChild(), i.e. childList
  // mutations on the exact element this island reads — so observing it is
  // both cheaper and strictly more correct than any tick. The fast tick
  // survives ONLY as the boot race window (and as the fallback for an engine
  // with no MutationObserver, where a slow retry replaces the terminal
  // return). No new gate: this changes when the same three states are
  // recomputed, never what they permit.
  var presetWatchAttached = false;
  function watchPresetSelect() {
    if (presetWatchAttached) { return true; }
    if (typeof MutationObserver !== 'function') { return false; }
    var sel = byId('lg-theme-preset-select');
    if (!sel) { return false; }
    new MutationObserver(function () { refreshPresetAvailability(); }).observe(sel, { childList: true });
    presetWatchAttached = true;
    return true;
  }
  function refreshPresetAvailability() {
    var watching = watchPresetSelect();
    var state = presetSelectState();
    if (state === 'unknown') {
      presetUnknownTicks = presetUnknownTicks + 1;
      if (presetUnknownTicks >= PRESET_UNKNOWN_LIMIT) {
        // Fail closed on the DISPLAY, same as everywhere else in this island:
        // unconfirmed never reads as ready. The buttons stay disabled (their
        // SSR default); the copy tells the operator WHY rather than leaving
        // "Checking…" showing forever. RECOVERABLE: the observer (or the slow
        // retry) re-runs this the moment the picker is repopulated, so a late
        // catalog flips the buttons on instead of being masked by the
        // fallback.
        if (presetShown !== 'failed') {
          applyPresetState('failed');
          presetShown = 'failed';
        }
        if (!watching && window.setTimeout) { window.setTimeout(refreshPresetAvailability, PRESET_SLOW_MS); }
        return;
      }
    } else if (state !== presetShown) {
      applyPresetState(state);
      presetShown = state;
    }
    // A DOM read, never a request: funnel.ts repopulates the picker when the
    // operator re-enters this tab (a preset created in the standalone manager
    // arrives that way), so the two buttons keep agreeing with the picker for
    // the life of the page at zero network cost.
    if (state === 'unknown') {
      if (window.setTimeout) { window.setTimeout(refreshPresetAvailability, PRESET_TICK_MS); }
      return;
    }
    // Settled. With the observer attached there is now NO timer at all; only
    // an engine without MutationObserver keeps a slow one.
    if (!watching && window.setTimeout) { window.setTimeout(refreshPresetAvailability, PRESET_SLOW_MS); }
  }

  // P8-1 F1: name the funnel before anything else paints, so the panel is
  // never on screen without saying which funnel it edits.
  var saveNew = byId('lg-theme-save-new');
  if (saveNew) saveNew.addEventListener('click', function () {
    var funnelId = targetFunnelPublicId();
    if (!funnelId || saveNew.disabled) return;
    saveNew.disabled = true;
    saveFunnelTheme(funnelId, targetFunnelName()).then(function (item) {
      if (!item) return;
      var select = byId('lg-theme-preset-select');
      if (select) {
        var placeholder = select.querySelector('option[value=""]');
        if (placeholder) {
          placeholder.textContent = 'Choose a preset…';
          placeholder.removeAttribute('data-lg-preset-ssr');
        }
        var option = document.createElement('option');
        option.value = item.id;
        option.textContent = item.name;
        select.appendChild(option);
        select.value = item.id;
        refreshPresetAvailability();
      }
      ${v2 ? "setStatus" : "setNotice"}('Saved “' + item.name + '” to the theme library.');
    }).catch(function (err) { showPageError(err.message); }).then(function () { saveNew.disabled = false; });
  });
  paintTargetHeader();
  // P8-1 F6: a page that BOOTS on a persisted target (a reload while editing
  // another funnel's theme) must not leave the rail showing the editor
  // funnel's SSR values under the target's name — same condition
  // quotes-tabs/templates.ts's own init uses for the frame.
  if (targetFunnelPublicId() !== funnelPublicId) { syncThemeToTargetFunnel(); }
  // P8-2 B4: agree with the other tabs' pickers on which site is showing
  // BEFORE the first canvas render, so the very first paint already carries
  // the site's branding instead of waiting for the operator to touch a select.
  initSiteDefault();
  loadSections();
  refreshPresetAvailability();
}());
`;


// T121 — the funnel editor's own rail (?inspector=1 keeps renderThemeEditorPanel). Same ids, keys and actions; the eleven
// settings the funnels really use stand open, every other one once in a closed group.
const COMMON_COLOURS = ["brand_secondary", "accent", "success", "page_background", "card_background", "border", "text_primary"];

function renderThemeSettings(isControl: boolean): string {
  const list = (label: string, key: string, options: string): string =>
    `<label class="lg-set"><span class="form-label">${escapeHtml(label)}</span><select class="form-select" data-theme-key="${escapeHtml(key)}"><option value="">Inherit from base</option>${options}</select></label>`;
  const pixelInput = (label: string, key: string, rangeKey: ThemePxKey, hidden = false): string => {
    const { min, max } = THEME_PX_RANGES[rangeKey];
    return `<input${hidden ? " hidden" : ""} class="form-input" type="number" inputmode="numeric" step="1" min="${min}" max="${max}" placeholder="Base" data-theme-key="${escapeHtml(key)}" aria-label="${escapeHtml(label)} in pixels" />`;
  };
  const size = (label: string, key: string, rangeKey: ThemePxKey): string =>
    `<label class="lg-set lg-set-px"><span class="form-label">${escapeHtml(label)}</span>${pixelInput(label, key, rangeKey)}</label>`;
  const stepped = (label: string, key: string, options: string, range: ThemePxKey): string =>
    `<div class="lg-set"><label class="form-label" for="theme-${key}">${escapeHtml(label)}</label>
      <div data-theme-size style="display:flex;align-items:center;gap:4px;min-width:0">
        <select id="theme-${key}" class="form-select" style="min-width:0" data-theme-key="${key}"><option value="">Inherit from base</option>${options}<option value="exact">Exact…</option></select>
        ${pixelInput(label, key + "_px", range, true)}
      </div></div>`;
  const role = (label: string, key: string): string =>
    `<div class="lg-set"><span class="form-label">${escapeHtml(label)}</span>${renderRoleStrip(key)}</div>`;
  const colour = (r: (typeof ROLE_META)[number]): string => `<div class="lg-set" data-theme-role="${escapeHtml(r.role)}">
    <span class="form-label" id="lg-colour-${escapeHtml(r.role)}">${escapeHtml(COLOUR_NAMES[r.role]!)}</span>
    <details class="lg-pick lg-theme-edit"><summary class="lg-pick-box" aria-haspopup="dialog" aria-labelledby="lg-colour-${escapeHtml(r.role)} lg-colour-says-${escapeHtml(r.role)}" title="Used by: ${escapeHtml(r.used_by)}" aria-description="Used by: ${escapeHtml(r.used_by)}"><span class="lg-pick-dot" data-role-swatch aria-hidden="true"></span><span class="lg-pick-says" id="lg-colour-says-${escapeHtml(r.role)}" data-role-source>Base design</span></summary>
      <div class="lg-pick-menu" role="dialog" aria-label="${escapeHtml(COLOUR_NAMES[r.role]!)}">
        ${renderRoleStrip(`palette.${r.role}`)}
        ${renderHarmonyRow(r.role)}
        <button type="button" data-role-reset="${escapeHtml(r.role)}">Reset to inherited</button>
      </div>
    </details>
  </div>`;
  const fold = (name: string, body: string, id = ""): string =>
    `<details class="lg-fold"${id}><summary>${name}</summary><div>${body}</div></details>`;
  const pixels = `<p class="form-help">In pixels. Empty keeps the base.</p>`;
  const common = ROLE_META.filter((r) => COMMON_COLOURS.includes(r.role));
  return `<div class="lg-panel-card" id="lg-theme-editor">
  <div class="lg-set"><span class="form-label" id="lg-funnel-label">Funnel</span>
    <details class="lg-pick"><summary class="lg-pick-box" aria-haspopup="menu" aria-labelledby="lg-funnel-label lg-theme-target-name"><span class="lg-pick-name" id="lg-theme-target-name" data-lg-target-funnel-name>this funnel</span></summary><div class="lg-pick-menu" role="menu" aria-label="Funnel" data-funnel-menu></div></details>
    <select id="lg-theme-target-select" data-lg-target-funnel aria-label="Funnel this theme edits" hidden></select>
  </div>
  ${renderOverrideSwitch("theme", isControl)
    .replace(" Same as funnel (default)", "Same as funnel").replace(" Override for this variant", "Override")}
  <div id="lg-theme-palette">${common.map(colour).join("")}</div>
  ${list("Display font", "typography.display", themeFontOptions())}
  ${list("Body font", "typography.body", themeFontOptions())}
  ${list("Body text size", "typography.size", enumOptions(THEME_SIZE_SCALES, { s: "Small", m: "Medium", l: "Large" }))}
  ${list("Fill", "button_defaults.fill", enumOptions(THEME_BUTTON_STYLES, { fill: "Solid (default)", outline: "Outline", soft: "Soft pill + shadow" }))}
  <div class="lg-folds">
  ${fold("More colours", ROLE_META.filter((r) => !COMMON_COLOURS.includes(r.role)).map(colour).join(""))}
  ${fold("Typography", list("Display size", "typography.display_size", enumOptions(THEME_DISPLAY_SIZE_SCALES, { m: "Base", l: "Large", xl: "X-Large", xxl: "XX-Large" })))}
  ${fold("Scales", list("Spacing", "scales.spacing", enumOptions(THEME_SPACING_SCALES, { compact: "Compact", regular: "Regular", roomy: "Roomy" }))
    + list("Corners", "scales.radius", enumOptions(THEME_RADIUS_SCALES, { sharp: "Sharp", soft: "Soft", round: "Round" }))
    + list("Shadows", "scales.shadow", enumOptions(THEME_SHADOW_SCALES, { none: "None", low: "Low", mid: "Mid", high: "High" })))}
  ${fold("Buttons", role("Button background", "theme:button_defaults.background_role") + role("Text colour", "theme:button_defaults.text_role")
    + stepped("Button corners", "button_defaults.radius", enumOptions(THEME_RADIUS_STEPS, THEME_RADIUS_STEP_LABELS), "radius_px")
    + stepped("Button height", "button_defaults.min_height", enumOptions(THEME_BUTTON_MIN_HEIGHTS, BUTTON_HEIGHT_LABELS), "min_height_px")
    + list("Button casing", "button_defaults.casing", enumOptions(["none", "upper"], { none: "As written", upper: "UPPERCASE" }))
    + pixels + size("Padding", "button_defaults.padding_px", "padding_px")
    + size("Space between", "button_defaults.gap_px", "gap_px") + size("Border thickness", "button_defaults.border_width_px", "border_width_px"))}
  ${fold("Fields", list("Field height", "field_defaults.min_height", enumOptions(THEME_FIELD_MIN_HEIGHTS, FIELD_HEIGHT_LABELS)))}
  ${fold("Button style", list("Answer layout", "button_defaults.layout", enumOptions(THEME_BUTTON_LAYOUTS, { grid: "Grid (default)", list: "Single-column list", card: "Full-width cards" }))
    + list("Selected style", "button_defaults.selected", enumOptions(THEME_BUTTON_SELECTED_STYLES, { wash: "Soft wash (default)", mark: "Bigger + check badge" })))}
  ${fold("Cards", role("Card background", "theme:card_defaults.background_role") + role("Card border", "theme:card_defaults.border_role")
    + stepped("Card corners", "card_defaults.radius", enumOptions(THEME_RADIUS_STEPS, THEME_RADIUS_STEP_LABELS), "radius_px")
    + list("Card shadow", "card_defaults.shadow", enumOptions(THEME_SHADOW_STEPS, THEME_SHADOW_STEP_LABELS))
    + pixels + size("Padding", "card_defaults.padding_px", "padding_px") + size("Margin", "card_defaults.margin_px", "margin_px")
    + size("Border thickness", "card_defaults.border_width_px", "border_width_px"))}
  ${fold("Theme presets", `<label class="lg-set"><span class="form-label">Preset</span><select class="form-select" id="lg-theme-preset-select"><option value="" data-lg-preset-ssr="1">Loading presets&#8230;</option></select></label>
    <p class="form-help" id="lg-theme-preset-help"></p>
    <div class="lg-acts"><button type="button" class="btn" id="lg-theme-preset-apply" disabled>Apply</button><button type="button" class="btn" id="lg-theme-ab-this" disabled>Test</button><button type="button" class="btn" id="lg-theme-save-new">Save as new</button></div>
    <a class="lg-link" href="/admin/leadgen/themes" target="_blank" rel="noopener" id="lg-theme-manage-link">Manage all presets &#8250;</a>`, ' id="lg-theme-presets"')}
  </div>
  <div id="lg-theme-advanced" hidden>
    <select id="lg-theme-hex-role" aria-label="Colour" hidden>${ROLE_META.map((r) => `<option value="${escapeHtml(r.role)}">${escapeHtml(COLOUR_NAMES[r.role]!)}</option>`).join("")}</select>
    <div class="lg-acts"><input class="form-input" id="lg-theme-hex-value" placeholder="#1a2b3c" aria-label="Exact colour" /><button type="button" class="btn" id="lg-theme-hex-apply">Apply</button></div>
    <p class="form-help" id="lg-theme-hex-hint">Check the contrast.</p>
  </div>
</div>`;
}

function renderThemesScreen(isControl: boolean, sites: PreviewSiteOption[]): string {
  return `<div class="lg-qpanel" data-panel="themes">
  <div class="lg-themes" data-lg-themes-tab data-is-control="${isControl ? "true" : "false"}" data-pin="8.4-themes-tab-layout">
    <div class="lg-board-left" data-pin="r2-theme-chooser">
      <input type="search" class="form-input" id="lg-theme-chooser-search" placeholder="Search sections" aria-label="Search sections" />
      <div id="lg-theme-chooser-filters" data-lg-theme-filters></div>
      <div class="lg-lib-list" id="lg-theme-chooser-list" data-lg-theme-list><p class="form-help">Loading sections&#8230;</p></div>
    </div>
    <div class="lg-theme-canvas-pane" id="lg-theme-canvas-pane" data-pin="r2-sticky-canvas">
      <div><span></span><span>${renderSiteSelect("lg-theme-site-select", sites)}</span></div>
      <div class="lg-phone-name" id="lg-theme-canvas-section-name"></div>
      <div class="lg-phone-stage"><iframe id="lg-theme-canvas-frame" class="lg-theme-canvas-frame" title="Theme live preview" sandbox="allow-same-origin"></iframe></div>
      <p class="lg-phone-says" id="lg-theme-canvas-status" role="status" aria-live="polite"></p>
    </div>
    <div class="lg-theme-rail" id="lg-theme-rail" data-pin="r2-theme-rail"><div id="lg-themes-panel-mount">${renderThemeSettings(isControl)}</div></div>
  </div>
  <script>${themesTabScript(true)}</script>
</div>`;
}

export function renderThemesTabPanel(
  isControl: boolean,
  // P8-2 B4: the activation sites the canvas may preview under, threaded from
  // ui-quotes.ts's OWN previewSiteOptions(activation) result — the SAME array
  // the top-bar picker renders, never a second source of site truth. Defaults
  // to none so the panel still renders (CMS fallback branding only) for a
  // caller with no activation data.
  sites: PreviewSiteOption[] = [],
  v2 = false,
): string {
  // Round-4 P5b deliverable 1: a CLEAN mount point — the tab button + this
  // wrapper div stay byte-stable; R2 P2 S2b replaces ONLY the inner three
  // panes (was: a single stacked column with a placeholder mini-preview
  // strip + an embedded standalone-page iframe — the "duplicate canvases"
  // A.3 rejected). `data-is-control` feeds THEMES_TAB_SCRIPT (above) so its
  // live-apply path knows whether this variant is primary (funnel-scoped
  // writes) or a non-control arm (which may have its own override switch).
  //
  // P8-2 F-8: `flex-wrap:wrap`. The three panes are UNCHANGED and still sit on
  // one row wherever they fit (measured at 1280: one row, 280 + 326 + 340 in a
  // 982px box). Below that the row used to overflow silently — the pane
  // measured scrollWidth 976 against clientWidth 343 at 375, `body` clips
  // overflow-x, so documentElement reported no overflow while B4's required
  // "Preview site" picker sat at x 403..621, off the 375px screen and with no
  // scrollable ancestor to bring it back. Wrapping stacks the panes instead of
  // clipping them, so every control stays reachable at 375.
  if (v2) return renderThemesScreen(isControl, sites);
  return `<div class="lg-qpanel" data-panel="themes">
  <div class="lg-theme-3pane" data-lg-themes-tab data-is-control="${isControl ? "true" : "false"}" data-pin="8.4-themes-tab-layout" style="display:flex;flex-wrap:wrap;align-items:flex-start;gap:18px">
    ${renderSectionChooserPane()}
    ${renderThemeCanvasPane(sites)}
    ${renderThemeRailPane(isControl)}
  </div>
  <script>${themesTabScript(v2)}</script>
</div>`;
}
