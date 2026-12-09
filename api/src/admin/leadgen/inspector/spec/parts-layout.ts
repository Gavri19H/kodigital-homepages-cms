import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";

const entries = [
  "part-divider",
  "part-card",
  "part-group",
  "part-columns",
  "part-grid",
  "part-slides",
  "part-foldout",
  "part-sticky",
] as const;

const bindings: Record<ControlId, Binding> = {
  "part-columns/style/split": {
    kind: "scalar",
    owner: "part",
    path: "props.ratio",
    key: "existing:props.ratio", // content-schema.ts:2006 (LEADGEN_COLUMN_RATIOS)
    forTypes: ["Columns"],
    absentOption: "50 / 50", // renderColumns falls back to 50/50 (presets.ts:5442).
    valueMap: [
      { option: "50 / 50", stored: "50/50" },
      { option: "60 / 40", stored: "60/40" },
      { option: "40 / 60", stored: "40/60" },
      { option: "70 / 30", stored: "70/30" },
    ],
  },
};
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
};

export const typeMap: Readonly<Record<string, string>> = {
  CardPanel: "part-card",
  Columns: "part-columns",
};
