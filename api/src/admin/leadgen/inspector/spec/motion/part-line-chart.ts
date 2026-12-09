import type { EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-line-chart",
  bindings: {},
  pendingReasons: {
    "part-line-chart/style/line-shape":
      "A valid line Visual may omit props.line (visual-model.ts:405). Writing only line.shape fails validateVisualProps " +
      "(visual-model.ts:270). The conductor register tracks the required complete-line write.",
  },
  typeMap: { "Visual:line": "part-line-chart" },
};
