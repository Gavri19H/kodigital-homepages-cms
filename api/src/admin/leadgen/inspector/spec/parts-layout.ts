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
  "part-group/style/direction": {
    kind: "scalar",
    owner: "part",
    path: "props.direction",
    key: "existing:props.direction", // content-schema.ts:1997
    forTypes: ["Stack"],
    absentOption: "Top to bottom", // renderStack defaults to vertical (presets.ts:5388).
    valueMap: [
      { option: "Top to bottom", stored: "vertical" },
      { option: "Side by side", stored: "horizontal" },
    ],
  },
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
  "part-grid/style/columns-on-phones": {
    kind: "scalar",
    owner: "part",
    path: "props.columnsMobile",
    key: "existing:props.columnsMobile", // content-schema.ts:2007, renderer default at presets.ts:5421
    forTypes: ["GridContainer"],
    absentOption: "1",
    valueMap: [
      { option: "1", stored: 1 },
      { option: "2", stored: 2 },
      { option: "3", stored: 3 },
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
  Stack: "part-group",
  Columns: "part-columns",
  GridContainer: "part-grid",
};
