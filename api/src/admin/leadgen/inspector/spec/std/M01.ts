import type { Binding, CatalogueControl } from "../../types";

// S0 std() hook for mechanism slice M01 (engine.ts std() merges it). Return a binding for any part entry's control;
// undefined leaves the control to that part's own spec. std() consults hooks only for controls its own forms leave
// unbound. Owned by M01. Leaf module: type imports only (it is evaluated before the engine/spec import cycle).
//
// M01 — Saved looks (catalogue 0-shared.js:43, STD.advanced: {t:'btns', label:'Saved looks',
// items:['Apply a saved look','Save this look']}; 50-funnel.js:751 "style presets → Saved looks").
// Today's store is the Studio's named style presets: KV `lg-component-presets`, GET/POST
// /api/admin/leadgen/component-presets (sections-handlers.ts:3671–3822). A look holds the part type, the curated
// design_overrides and the layout props (both scalar only, server-validated); applying merges exactly those keys onto
// a part of the same type (ui-section-studio.ts applyPreset). The r6-m01 widget runs both actions.

export const WIDGET_ID = "r6-m01";

/** The 42 part entries whose Saved looks control this slice binds (coverage-5a324205.json, slice M01). */
export const ENTRIES: readonly string[] = [
  "part-addon-offer", "part-address", "part-amount", "part-bars-chart", "part-beforeafter", "part-button", "part-card",
  "part-columns", "part-contact", "part-cycle", "part-date", "part-divider", "part-foldout", "part-get-app", "part-grid",
  "part-group", "part-headline", "part-highlight", "part-iconlist", "part-in-page-progress", "part-legal",
  "part-line-chart", "part-loading-steps", "part-number", "part-picture", "part-plan-stages", "part-question-group",
  "part-rating", "part-reviews", "part-ring-loader", "part-scale", "part-scratch", "part-slider", "part-slides",
  "part-sticky", "part-story", "part-subheadline", "part-table", "part-text", "part-timer", "part-trust", "part-zip",
];

/** FULL-FH: the other part entries with the same catalogue Saved looks row. Their own specs bound it as an action with
 *  no handler ("Not available yet" in the editor); the same M01 look store and widget serve them (a look is keyed by
 *  the part's own type; the preset handler accepts every catalogue and dyn part type, sections-handlers.ts:3857). */
export const MORE_ENTRIES: readonly string[] = [
  "part-car", "part-checkout", "part-choice", "part-dropdown", "part-email", "part-free-text", "part-multi-select",
  "part-name", "part-phone", "part-picture-answers", "part-plan-cards", "part-tick-box", "part-yes-no",
];

/** A look's design_overrides keys: content-schema.ts CURATED_DESIGN_OVERRIDE_KEYS (the server's preset whitelist).
 *  Copied here to keep this module a leaf; test/r6-m01-saved-looks.test.ts pins it to the schema's list. */
export const LOOK_OVERRIDE_KEYS: readonly string[] = [
  "iconColor", "columns", "featureColor", "rangeColor", "buttonBackground", "buttonText", "gridGap", "mobileBehavior",
  "size", "corners", "border_color",
];

/** A look's props keys: sections-handlers.ts PRESET_LAYOUT_PROP_KEYS (pinned by the same test). */
export const LOOK_PROP_KEYS: readonly string[] = [
  "direction", "gap", "align", "columnsDesktop", "columnsTablet", "columnsMobile", "sizing", "ratio", "mobile", "width",
  "background", "shadow", "radius", "padding", "size", "gradient", "layout", "image_fit",
];

/** Each of these style controls has one value. The two Title fields are alternative ways to set its size.
 *  Only these leaves travel, never the rest of the group (highlighted words, button sub-line, etc.). */
export const PART_LOOK_FIELDS = [
  { type: "QuestionHeadline", group: "title_appearance", keys: ["size", "size_px"] },
  { type: "ContinueButton", group: "button_look", keys: ["look"] },
] as const;

/** The exact stored paths Apply may write: one leaf per look key, nothing else on the part. */
export const LOOK_PATHS: readonly string[] = [
  ...LOOK_OVERRIDE_KEYS.map(key => "design_overrides." + key),
  ...LOOK_PROP_KEYS.map(key => "props." + key),
  ...PART_LOOK_FIELDS.flatMap(field => field.keys.map(key => "props.dyn." + field.group + "." + key)),
];

const SUFFIX = "/content/advanced/saved-looks";

export function bind(entryId: string, control: CatalogueControl): Binding | undefined {
  if (control.id !== entryId + SUFFIX || control.t !== "btns" || control.label !== "Saved looks") return undefined;
  if (!ENTRIES.includes(entryId) && !MORE_ENTRIES.includes(entryId)) return undefined;
  return { kind: "widget", widget: WIDGET_ID, covers: [control.id], owns: LOOK_PATHS };
}
