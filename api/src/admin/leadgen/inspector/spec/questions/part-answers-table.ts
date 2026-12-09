import type { EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-answers-table",
  bindings: {
    "part-answers-table/style/show-saved-values-on-the-preview-editor-only": {
      kind: "widget", widget: "saved-values", covers: ["part-answers-table/style/show-saved-values-on-the-preview-editor-only"], owns: [],
    },
  },
  pendingReasons: {},
  typeMap: {},
};
