import type { WidgetBinding } from "../../types";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-event-plan";
const id = (tab: string, label: string) => controlId(entry, tab, label);
const grid = "NEEDS: L9b-39 offers-legacy registration for the event grid";
const copy = "NEEDS: L9b-39 offers-legacy registration for the saved-funnel picker and explicit matches";

// Keep the whole dialog. openCell clones its body on each selection (dynamic/l11/plan-script.ts:694).
// Its existing writeCell finds both the moment and the cell key before replacing a cell (:225–237).
export const cellEditor: WidgetBinding = {
  kind: "widget", widget: "offers-legacy", owner: "quote-area:connectors", owns: ["plan"],
  covers: [
    "Event name", "Send as", "Browser pixel only (no server copy)", "Fields", "Skip the event if empty",
    "First purchase only", "Plan purchases only", "Only new accounts", "Only when the browser pixel fired",
    "How often", "Only on these screens", "Only for these pop-ups", "Parts", "Existing accounts",
    "Action (app account cells)", "",
  ].map(label => id("Cell", label)),
  config: {
    selector: "dialog[data-l11-cell]", key: "K9b-02", path: "plan[].cells[].rules.popups", absentOption: "Any pop-up",
  },
};

const cellButtons = id("Cell", "");
export const part: EntrySpecPart = {
  entry,
  bindings: {
    // The row or column selects the affected cells (dynamic/l11/plan-script.ts:100).
    [id("Grid", "Whole row or column")]: { kind: "action", action: "l11-grid-toggle" },
    [id("Grid", "Screen names in reports (same field as Screen settings › Name in reports)")]: {
      kind: "readonly", source: "computed", owner: "quote-area:flow", describe: "report_name",
    },
    [id("Grid", "Question names used as fields (same field as each question’s Analytics label)")]: {
      kind: "readonly", source: "computed", describe: "question_key",
    },
    // Within each dialog the button caption distinguishes apply, remove and cancel.
    [cellButtons]: { kind: "action", action: "l11-cell" },
    [id("Copy", "")]: { kind: "action", action: "l11-copy" },
  },
  pendingReasons: {
    ...Object.fromEntries(cellEditor.covers.filter(control => control !== cellButtons).map(control => [
      control, "NEEDS: L9b-39 offers-legacy registration and collection from the selected cell editor",
    ])),
    [id("Grid", "Show")]: grid,
    [id("Grid", "Pop-up moments")]: grid + " (existing plan rows with popup_* moments)",
    [id("Cell", "Only for these pop-ups")]:
      "NEEDS: K9b-02 cell picker binding for plan[].cells[].rules.popups through offers-legacy (Any pop-up is absent)",
    [id("Copy", "Copy from a saved funnel")]: copy,
    [id("Copy", "Every cell that will be copied")]: copy,
  },
};
