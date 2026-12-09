import { drawnLabel, type EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-name",
  bindings: {
    "part-name/content/first-name/label": drawnLabel("props.firstLabel"),
    "part-name/content/last-name/label": drawnLabel("props.lastLabel"),
  },
  pendingReasons: {},
  typeMap: {},
};
