import type { Binding, CatalogueControl } from "../../types";
import { EVENTS_WIDGET, FINISH_WIDGET } from "../../widgets/r6/m08-ids";

// S0 std() hook for mechanism slice M08 (engine.ts std() merges it). Return a binding for any part entry's control;
// undefined leaves the control to that part's own spec. std() consults hooks only for controls its own forms leave
// unbound. Owned by M08.

// Action › Events it sends: read-only view of the funnel's Event plan cells that fire for this part (l11 part_seen),
// with links to that Event plan, one per funnel (C-9). The Event plan is the one place these are edited.
export const EVENTS_ENTRIES: readonly string[] = [
  "part-bars-chart", "part-cycle", "part-line-chart", "part-plan-stages", "part-scale", "part-scratch", "part-story",
  "part-timer",
];
// Action › When it finishes: one setting per screen, shared with Section settings › When to move on (section
// continue_timing, l4) plus section dyn.finish_then (KR6-M08-01) for what continue timing cannot express.
export const FINISH_ENTRIES: readonly string[] = [
  "part-bars-chart", "part-cycle", "part-highlight", "part-line-chart", "part-loading-steps", "part-plan-stages",
  "part-ring-loader", "part-scale", "part-story",
];
export const FINISH_OWNS = ["continue_timing", "continue_mode", "dyn.finish_then"] as const;

export function bind(entryId: string, control: CatalogueControl): Binding | undefined {
  if (control.id === `${entryId}/action/events-it-sends` && EVENTS_ENTRIES.includes(entryId) && control.t === "list") {
    return { kind: "widget", widget: EVENTS_WIDGET, covers: [control.id], owns: [] };
  }
  if (control.id === `${entryId}/action/when-it-finishes` && FINISH_ENTRIES.includes(entryId) && control.t === "chips") {
    return {
      kind: "widget", widget: FINISH_WIDGET, owner: "section", covers: [control.id], owns: [...FINISH_OWNS],
      config: { options: (control.options ?? []).map(option => option.label) },
    };
  }
  return undefined;
}
