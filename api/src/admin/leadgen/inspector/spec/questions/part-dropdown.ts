import { vehicleSource, type EntrySpecPart } from "./shared";

export const dropdownAnswers = "part-dropdown/content/answers";
const rangeGroup = "part-dropdown/content/fill-answers-from-a-number-range";

export const part: EntrySpecPart = {
  entry: "part-dropdown",
  bindings: {
    [dropdownAnswers]: {
      kind: "widget", widget: "answers-table", owns: ["choices"], config: { use: "range" },
      covers: [dropdownAnswers, ...["from", "to", "step", "order"].map(name => `${rangeGroup}/${name}`)],
    },
    "part-dropdown/content/answers-come-from": vehicleSource("part-dropdown"),
  },
  pendingReasons: {},
  typeMap: { SearchableDropdownQuestion: "part-dropdown" },
};
