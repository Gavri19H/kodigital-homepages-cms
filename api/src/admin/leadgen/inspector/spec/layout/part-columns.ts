import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { columnsAlign, columnsGap, gapChoices, alignChoices, choices, existing, containerBindings } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-columns";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-columns"),
  ...containerBindings("part-columns", "Columns"),
  "part-columns/style/split": {
    kind: "scalar",
    owner: "part",
    path: "props.ratio",
    key: "existing:props.ratio", // content-schema.ts:2012 (LEADGEN_COLUMN_RATIOS)
    forTypes: ["Columns"],
    absentOption: "50 / 50", // renderColumns falls back to 50/50 (presets.ts:5442).
    valueMap: [
      { option: "50 / 50", stored: "50/50" },
      { option: "60 / 40", stored: "60/40" },
      { option: "40 / 60", stored: "40/60" },
      { option: "70 / 30", stored: "70/30" },
    ],
  },
  // content-schema.ts:2013 and presets.ts:5444. Explicit stack and an absent mobile prop draw alike.
  "part-columns/style/on-phones": existing("Columns", "props.mobile", {
    absentOption: "Stack", valueMap: choices({ Stack: "stack", "Keep side by side": "keep" }),
  }),
  // content-schema.ts:2014–2015 accepts the Stack vocabulary. The plain grid stretches its children
  // and uses columns.gap (default-funnel/styles.ts:2793–2797), the medium step in tokens.ts:165–167.
  "part-columns/style/align-parts": {
    kind: "scalar", owner: "part", key: columnsAlign.id, path: columnsAlign.path,
    forTypes: [columnsAlign.record.slice("part-type:".length)], seed: "drawn",
    absentOption: "Stretch", valueMap: alignChoices,
  },
  "part-columns/style/space-between-parts": {
    kind: "scalar", owner: "part", key: columnsGap.id, path: columnsGap.path,
    // The drawn Medium is also the reset option. Seed its registered value only on a new part.
    forTypes: [columnsGap.record.slice("part-type:".length)], seed: { value: columnsGap.drawnStart },
    absentOption: "Medium", valueMap: gapChoices,
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  "part-columns/content/show-the-parts-as":
    "NEEDS: L1-G4-21. Changing modes must clear conflicting display groups while retaining unrelated limits.",
  "part-columns/content/settings-for-the-chosen-way/over-picture-place":
    "NEEDS: L1-G4-21. Over-picture settings require picture=first.",
  "part-columns/content/settings-for-the-chosen-way/over-picture-backing":
    "NEEDS: L1-G4-21. Over-picture settings require picture=first.",
  "part-columns/content/settings-for-the-chosen-way/ranked-list-colour-by-position":
    "NEEDS: L1-G4-21. Colour by position requires ranked=true.",
  "part-columns/content/settings-for-the-chosen-way/ranked-list-order":
    "NEEDS: L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-columns/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer":
    "NEEDS: L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-columns/content/settings-for-the-chosen-way/scratch-text-on-the-cover":
    "NEEDS: L1-G4-21. Scratch settings require a saved cover.",
  "part-columns/content/settings-for-the-chosen-way/scratch-cover":
    "NEEDS: L1-G4-21. A picture cover requires an ImageBlock child. A theme-colour cover requires a picked role.",
  "part-columns/content/settings-for-the-chosen-way/scratch-hand-hint-until-the-first-touch":
    "NEEDS: L1-G4-21. Scratch settings require a saved cover.",
  "part-columns/content/settings-for-the-chosen-way/scratch-confetti-on-reveal":
    "NEEDS: L1-G4-21. Scratch settings require a saved cover.",
  "part-columns/content/settings-for-the-chosen-way/scratch-when-revealed-open":
    "NEEDS: L1-G4-21. Scratch settings require a saved cover.",
  "part-columns/animation/columns-appear":
    "NEEDS: L1-G4-21. Together must clear any gap_s and remove the limit group if reveal was its only setting.",
}, "INLINE");
