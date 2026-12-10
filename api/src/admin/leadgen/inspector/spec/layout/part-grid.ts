import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { gapChoices, choices, existing, containerBindings } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-grid";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-grid"),
  ...containerBindings("part-grid", "GridContainer"),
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
  // content-schema.ts:2005–2007 accepts integer counts. presets.ts:5419–5421 supplies the breakpoints' defaults.
  "part-grid/style/columns-on-tablets": existing("GridContainer", "props.columnsTablet", {
    absentOption: "2", valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4 }),
  }),
  "part-grid/style/columns-on-desktop": existing("GridContainer", "props.columnsDesktop", {
    absentOption: "3", valueMap: choices({ "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // content-schema.ts:2008 and presets.ts:5291–5299,5422.
  "part-grid/style/space-between-tiles": existing("GridContainer", "props.gap", {
    absentOption: "Medium", valueMap: gapChoices,
  }),
  // content-schema.ts:2009 and presets.ts:5415.
  "part-grid/style/tile-sizes": existing("GridContainer", "props.sizing", {
    absentOption: "All the same", valueMap: choices({ "All the same": "equal", "Fit their content": "auto" }),
  }),
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  "part-grid/content/show-the-parts-as":
    "NEEDS: L1-G4-21. Changing modes must clear conflicting display groups while retaining unrelated limits.",
  "part-grid/content/settings-for-the-chosen-way/over-picture-place":
    "NEEDS: L1-G4-21. Over-picture settings require picture=first.",
  "part-grid/content/settings-for-the-chosen-way/over-picture-backing":
    "NEEDS: L1-G4-21. Over-picture settings require picture=first.",
  "part-grid/content/settings-for-the-chosen-way/ranked-list-colour-by-position":
    "NEEDS: L1-G4-21. Colour by position requires ranked=true.",
  "part-grid/content/settings-for-the-chosen-way/ranked-list-order":
    "NEEDS: L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-grid/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer":
    "NEEDS: L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-grid/content/settings-for-the-chosen-way/scratch-text-on-the-cover":
    "NEEDS: L1-G4-21. Scratch settings require a saved cover.",
  "part-grid/content/settings-for-the-chosen-way/scratch-cover":
    "NEEDS: L1-G4-21. A picture cover requires an ImageBlock child. A theme-colour cover requires a picked role.",
  "part-grid/content/settings-for-the-chosen-way/scratch-hand-hint-until-the-first-touch":
    "NEEDS: L1-G4-21. Scratch settings require a saved cover.",
  "part-grid/content/settings-for-the-chosen-way/scratch-confetti-on-reveal":
    "NEEDS: L1-G4-21. Scratch settings require a saved cover.",
  "part-grid/content/settings-for-the-chosen-way/scratch-when-revealed-open":
    "NEEDS: L1-G4-21. Scratch settings require a saved cover.",
  "part-grid/animation/tiles-appear":
    "NEEDS: L1-G4-21. All at once must clear any gap_s and remove the limit group if reveal was its only setting.",
  "part-grid/animation/gap-between-them":
    "NEEDS: L1-G4-21. The gap requires reveal=one_by_one.",
}, "INLINE");
