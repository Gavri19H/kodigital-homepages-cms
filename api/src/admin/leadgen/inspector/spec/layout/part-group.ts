import { layoutScratchBindings } from "../../../../../public/leadgen/dynamic/r6-p08/scratch-editor";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { groupBackground, gapChoices, alignChoices, choices, existing, containerBindings } from "./shared";
import { mechanismRows } from "../pending/mechanisms";
import { cardColourBinding } from "./part-card";

export const entry = "part-group";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-group"),
  ...layoutScratchBindings(entry, "Stack", containerBindings(entry, "Stack")),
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
  "part-group/style/on-phones": {
    ...existing("Stack", "props.mobile", {
      absentOption: "Stack", valueMap: choices({ Stack: "stack", "Keep side by side": "keep" }),
    }),
    showIf: { control: "part-group/style/direction", equals: ["Side by side"] },
  },
  // content-schema.ts:1998 and presets.ts:5281–5289. Absent and explicit m draw the same gap.
  "part-group/style/space-between-parts": {
    ...existing("Stack", "props.gap", { absentOption: "Medium", valueMap: gapChoices }),
    clears: ["props.gap_px"],
  },
  "part-group/style/first-column": {
    kind: "scalar", owner: "part", forTypes: ["Stack"], path: "props.first_column_px", key: "existing:props.first_column_px",
    absentOption: "", number: { min: 1, max: 1200, step: 1 },
    showIf: { control: "part-group/style/direction", equals: ["Side by side"] },
  },
  "part-group/style/exact-gap": {
    kind: "scalar", owner: "part", forTypes: ["Stack"], path: "props.gap_px", key: "KR7-Y2-02",
    absentOption: "", number: { min: 0, max: 160, step: 1 },
  },
  // content-schema.ts:1999 and presets.ts:5389–5391
  "part-group/style/align-parts": existing("Stack", "props.align", {
    absentOption: "Stretch", valueMap: alignChoices,
  }),
  "part-group/style/background": {
    kind: "scalar", owner: "part", key: groupBackground.id, path: groupBackground.path,
    forTypes: [groupBackground.record.slice("part-type:".length)], absentOption: "None",
    valueMap: choices({ Card: "card", "Soft wash": "wash" }),
  },
  "part-group/style/card-colour": cardColourBinding(entry),
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
