import type { Binding, CatalogueControl } from "../../types";

// M03 — "Side by side with the next part" (catalogue 0-shared.js:54, Style › More placement / More style:
// chips No · Yes (up to 3 in a row), drawn No). Leaf module: type imports only (engine.ts imports it before the
// engine/spec import cycle starts).
//
// Storage is today's placement row (content-schema.ts:726–741): two or three CONTIGUOUS siblings that carry the same
// `layout.row` id render as one `.lg-el-row` (presets.ts renderPlacedSiblings) and stack on phones (styles.ts). The
// control is a Studio row action (widgets/r6/m03.ts) that edits this part AND its next sibling through the Studio's
// own row helpers (ui-section-studio.ts joinRowBeside / leaveRow: eligibility, the three-part limit, contiguity and
// the one-member remainder cleanup), so it binds as an action, never as a scalar of one part.
//
// part-button is not bound: its only type is ContinueButton, and the section validator refuses any `layout.row` on
// it (content-schema.ts:2504–2511, LEADGEN_PLACEMENT_EXCLUDED_TYPES). Its reason row stays in spec/pending/M03.ts.

export const SIDE_BY_SIDE_ACTION = "r6-m03-side-by-side";
export const SIDE_BY_SIDE_LABEL = "Side by side with the next part";
export const SIDE_BY_SIDE_NO = "No";
export const SIDE_BY_SIDE_YES = "Yes (up to 3 in a row)";

export const SIDE_BY_SIDE_ENTRIES: readonly string[] = [
  "part-addon-offer", "part-address", "part-amount", "part-bars-chart", "part-beforeafter", "part-car", "part-card",
  "part-choice", "part-columns", "part-contact", "part-cycle", "part-date", "part-divider", "part-dropdown",
  "part-email", "part-foldout", "part-free-text", "part-grid", "part-group", "part-headline", "part-highlight",
  "part-iconlist", "part-in-page-progress", "part-legal", "part-line-chart", "part-loading-steps",
  "part-multi-select", "part-name", "part-number", "part-phone", "part-picture", "part-picture-answers",
  "part-plan-stages", "part-question-group", "part-rating", "part-reviews", "part-ring-loader", "part-scale",
  "part-scratch", "part-slider", "part-slides", "part-sticky", "part-story", "part-subheadline", "part-table",
  "part-text", "part-tick-box", "part-timer", "part-trust", "part-yes-no", "part-zip",
];
const ENTRIES: ReadonlySet<string> = new Set(SIDE_BY_SIDE_ENTRIES);

// S0 std() hook for mechanism slice M03 (engine.ts std() merges it). Return a binding for any part entry's control;
// undefined leaves the control to that part's own spec. std() consults hooks only for controls its own forms leave
// unbound.
export function bind(entryId: string, control: CatalogueControl): Binding | undefined {
  if (!ENTRIES.has(entryId) || control.t !== "chips" || control.label !== SIDE_BY_SIDE_LABEL) return undefined;
  const options = (control.options ?? []).map(option => option.label);
  if (options.length !== 2 || options[0] !== SIDE_BY_SIDE_NO || options[1] !== SIDE_BY_SIDE_YES) return undefined;
  return { kind: "action", action: SIDE_BY_SIDE_ACTION };
}
