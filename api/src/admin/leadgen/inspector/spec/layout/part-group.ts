import { layoutScratchBindings } from "../../../../../public/leadgen/dynamic/r6-p08/scratch-editor";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { groupBackground, gapChoices, alignChoices, choices, existing, containerBindings } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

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
  // content-schema.ts:1998 and presets.ts:5281–5289. Absent and explicit m draw the same gap.
  "part-group/style/space-between-parts": existing("Stack", "props.gap", {
    absentOption: "Medium", valueMap: gapChoices,
  }),
  // content-schema.ts:1999 and presets.ts:5389–5391
  "part-group/style/align-parts": existing("Stack", "props.align", {
    absentOption: "Stretch", valueMap: alignChoices,
  }),
  "part-group/style/background": {
    kind: "scalar", owner: "part", key: groupBackground.id, path: groupBackground.path,
    forTypes: [groupBackground.record.slice("part-type:".length)], absentOption: "None",
    valueMap: choices({ Card: "card", "Soft wash": "wash" }),
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
