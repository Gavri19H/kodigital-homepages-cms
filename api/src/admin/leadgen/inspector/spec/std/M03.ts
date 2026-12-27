import type { Binding, CatalogueControl } from "../../types";

// M03 — "Side by side with the next part" (catalogue 0-shared.js:54, Style › More placement / More style:
// No · Yes (up to 3 in a row) · Keep side by side on phones). Leaf module: type imports only (engine.ts imports it before the
// engine/spec import cycle starts).
//
// Storage is today's placement row (content-schema.ts:726–741): two or three CONTIGUOUS siblings that carry the same
// `layout.row` id render as one `.lg-el-row` and stack on phones unless the row stores layout.mobile = "keep". The
// control is a Studio row action (widgets/r6/m03.ts) that edits this part AND its next sibling through the Studio's
// own row helpers (ui-section-studio.ts joinRowBeside / leaveRow: eligibility, the three-part limit, contiguity and
// the one-member remainder cleanup), so it binds as an action, never as a scalar of one part.
//
// part-button (ContinueButton) is bound under ruling C-13: the section validator accepts `layout.row` (with `width`)
// on it, the Studio row helpers accept it (rowEligible), and a Continue in a row stays in its row when the frame puts
// the Continue below the content (presets.ts continueInRow).

export const SIDE_BY_SIDE_KEEP = "Keep side by side on phones";
export const SIDE_BY_SIDE_ACTION = "r6-m03-side-by-side";
export const SIDE_BY_SIDE_LABEL = "Side by side with the next part";
export const SIDE_BY_SIDE_NO = "No";
export const SIDE_BY_SIDE_YES = "Yes (up to 3 in a row)";

export const SIDE_BY_SIDE_TEXT = {
  // Shared by ordinary parts and Plan cards.
  last: "Add a part below first.",
  full: "Row full. Up to 3 parts.",
  otherRow: "Different rows. Leave one first.",
  // content-schema.ts validatePlacementLayout: frame parts and the Continue button are placed by the funnel.
  excluded: "The next part’s position is set in the Quote Builder, so it cannot sit in a row.",
  excludedSelf: "This part’s position is set in the Quote Builder, so it cannot sit in a row.",
  canvas: "Open this part on the Studio canvas to place it side by side.",
} as const;

// FULL-FH: the two other placement actions every part's Style › More style / More placement draws (catalogue
// 0-shared.js): "Take out of the row" (the question parts' own specs bind it) and "Fine-tune position (up to 48 px each
// way)" (engine.ts std()). widgets/r6/m03.ts registers both handlers on the Studio's placement code.
export const REMOVE_FROM_ROW_ACTION = "remove-from-row";
export const NUDGE_ACTION = "nudge";
/** content-schema.ts PLACEMENT_NUDGE_MIN / MAX, and the Studio's 4 px step (ui-section-studio.ts stepPlacementNudge). */
export const NUDGE_LIMIT_PX = 48;
/** Catalogue caption → [axis, px]. "Reset" clears both axes. */
export const NUDGE_STEPS: Readonly<Record<string, readonly ["x" | "y", number]>> = {
  "← 4 px": ["x", -4], "→ 4 px": ["x", 4], "↑ 4 px": ["y", -4], "↓ 4 px": ["y", 4],
};

export const SIDE_BY_SIDE_ENTRIES: readonly string[] = [
  "part-addon-offer", "part-address", "part-amount", "part-bars-chart", "part-beforeafter", "part-button", "part-car", "part-card",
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
  if (!ENTRIES.has(entryId) || control.t !== "chips") return undefined;
  if (control.label !== SIDE_BY_SIDE_LABEL) return undefined;
  const options = (control.options ?? []).map(option => option.label);
  if (options.length !== 3 || options[0] !== SIDE_BY_SIDE_NO || options[1] !== SIDE_BY_SIDE_YES ||
      options[2] !== SIDE_BY_SIDE_KEEP) return undefined;
  return { kind: "action", action: SIDE_BY_SIDE_ACTION };
}
