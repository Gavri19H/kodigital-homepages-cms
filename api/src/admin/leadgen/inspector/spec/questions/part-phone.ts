import { drawnLabel, type EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-phone",
  bindings: {
    "part-phone/content/question-label": drawnLabel("props.label"),
  },
  pendingReasons: {},
  typeMap: {},
};
