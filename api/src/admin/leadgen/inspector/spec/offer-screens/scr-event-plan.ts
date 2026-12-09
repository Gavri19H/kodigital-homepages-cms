import type { WidgetBinding } from "../../types";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-event-plan";
const id = (tab: string, label: string) => controlId(entry, tab, label);

function block(config: { selector: string; field?: "plan"; container?: string }, first: string, ...others: string[]): Record<string, WidgetBinding> {
  return { [first]: {
    kind: "widget", widget: "offers-legacy", owner: "quote-area:connectors", covers: [first, ...others],
    owns: config.field ? [config.field] : [], config,
  } };
}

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
    selector: "dialog[data-l11-cell]", field: "plan", key: "K9b-02", path: "plan[].cells[].rules.popups", absentOption: "Any pop-up",
  },
};

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...block({ selector: '[aria-labelledby="l11-grid-show"]' }, id("Grid", "Show")),
    ...block({ selector: "[data-l11-grid]", container: ".table-wrapper", field: "plan" },
      id("Grid", "Pop-up moments"), id("Grid", "Whole row or column")),
    [id("Grid", "Screen names in reports (same field as Screen settings › Name in reports)")]: {
      kind: "readonly", source: "computed", owner: "quote-area:flow", describe: "report_name",
    },
    [id("Grid", "Question names used as fields (same field as each question’s Analytics label)")]: {
      kind: "readonly", source: "computed", describe: "question_key",
    },
    [id("Cell", "Event name")]: cellEditor,
    ...block({ selector: "[data-l11-open-copy]" }, id("Copy", "Copy from a saved funnel")),
    ...block({ selector: "dialog[data-l11-copy]", field: "plan" }, id("Copy", "Every cell that will be copied"), id("Copy", "")),
  },
  pendingReasons: {},
};
