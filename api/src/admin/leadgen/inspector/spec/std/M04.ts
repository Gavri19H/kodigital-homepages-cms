import type { Binding, CatalogueControl } from "../../types";
import { IDS } from "../../widgets/r6/m04-ids";

// S0 std() hook for mechanism slice M04 (engine.ts std() merges it). Return a binding for any part entry's control;
// undefined leaves the control to that part's own spec. std() consults hooks only for controls its own forms leave
// unbound. Owned by M04.
//
// M04 — "Height" (Auto / Small / Medium / Large / Custom (drag the edge)) on the 50 part entries assigned to this
// slice. One widget (widgets/r6/m04.ts) edits today's stored field design_overrides.size.height
// (components/content-schema.ts:597-599: a preset name, or { custom_px } in [4, 600] on a 4 px grid). It owns the
// whole size object so that clearing the height (Auto) never leaves an empty size behind (an empty size draws the
// theme height on the classic-sized questions, presets.ts sizeStyleEntries).
export const HEIGHT_WIDGET = IDS[0]!;
export const HEIGHT_OWNS = ["design_overrides.size"] as const;

// slices.md "## M04": entry -> the Style group its Height lives in.
const MORE_STYLE = ["part-address", "part-amount", "part-button", "part-car", "part-choice", "part-date", "part-dropdown",
  "part-email", "part-free-text", "part-loading-steps", "part-multi-select", "part-name", "part-number", "part-phone",
  "part-picture-answers", "part-reviews", "part-slider", "part-yes-no", "part-zip"];
const MORE_PLACEMENT = ["part-plan-cards", "part-get-app", "part-checkout",
  "part-addon-offer", "part-bars-chart", "part-beforeafter", "part-card", "part-columns", "part-contact",
  "part-cycle", "part-foldout", "part-grid", "part-group", "part-headline", "part-highlight", "part-iconlist",
  "part-in-page-progress", "part-legal", "part-picture", "part-plan-stages", "part-question-group", "part-rating",
  "part-ring-loader", "part-scale", "part-scratch", "part-slides", "part-sticky", "part-story", "part-subheadline",
  "part-table", "part-text", "part-tick-box", "part-timer", "part-trust"];

export const HEIGHT_CONTROLS: readonly string[] = [
  ...MORE_STYLE.map(entry => `${entry}/style/more-style/height`),
  ...MORE_PLACEMENT.map(entry => `${entry}/style/more-placement/height`),
];
const CONTROLS = new Set(HEIGHT_CONTROLS);

export function bind(entryId: string, control: CatalogueControl): Binding | undefined {
  if (!CONTROLS.has(control.id) || !control.id.startsWith(entryId + "/")) return undefined;
  if (control.t !== "chips" || control.label !== "Height") return undefined;
  return { kind: "widget", widget: HEIGHT_WIDGET, covers: [control.id], owns: [...HEIGHT_OWNS] };
}
