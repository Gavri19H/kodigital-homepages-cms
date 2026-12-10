import type { Binding, CatalogueControl } from "../../types";

// S0 std() hook for mechanism slice M02 (engine.ts std() merges it): "Look for the whole funnel" on the 31 part entries
// of slice M02 (slices.md § M02) is the r6-m02 widget (widgets/r6/m02.ts): it reads and sets the funnel's look for the
// part's kind (quote area part_looks, keys KR6-M02-01…31) and clears the part's own look for "Back to the funnel
// default". Leaf module: the entry list is repeated here (no imports at engine load); test/r6-M02-looks.test.ts keeps
// it equal to dynamic/r6-m02/looks.ts M02_LOOK_ENTRIES.
export const M02_ENTRIES: readonly string[] = [
  "part-headline", "part-subheadline", "part-text", "part-highlight", "part-picture", "part-beforeafter", "part-table",
  "part-divider", "part-iconlist", "part-trust", "part-legal", "part-group", "part-columns", "part-grid", "part-slides",
  "part-foldout", "part-sticky", "part-loading-steps", "part-ring-loader", "part-line-chart", "part-bars-chart",
  "part-cycle", "part-scale", "part-rating", "part-reviews", "part-timer", "part-scratch", "part-plan-stages",
  "part-story", "part-addon-offer", "part-get-app",
];

export function bind(entryId: string, control: CatalogueControl): Binding | undefined {
  if (control.id !== `${entryId}/style/look-for-the-whole-funnel` || control.t !== "btns") return undefined;
  if (!M02_ENTRIES.includes(entryId)) return undefined;
  return { kind: "widget", widget: "r6-m02", covers: [control.id], owns: [] };
}
