import { drawnLabel, type EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-email",
  bindings: {
    "part-email/content/question-label": drawnLabel("props.label"),
  },
  pendingReasons: {},
  typeMap: {},
};
