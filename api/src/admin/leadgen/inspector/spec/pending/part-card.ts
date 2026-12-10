import type { ControlId } from "../../types";
import { layout } from "./reasons";

// Shared reason rows of part-card (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-card/content/settings-for-the-chosen-way/ranked-list-order": "Needs L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-card/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer": "Needs L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-card/content/settings-for-the-chosen-way/scratch-text-on-the-cover": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-card/content/settings-for-the-chosen-way/scratch-cover": "Needs L1-G4-21. A picture cover requires an ImageBlock child. A theme-colour cover requires a picked role.",
  "part-card/content/settings-for-the-chosen-way/scratch-hand-hint-until-the-first-touch": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-card/content/settings-for-the-chosen-way/scratch-confetti-on-reveal": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-card/content/settings-for-the-chosen-way/scratch-when-revealed-open": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-card/style/border": layout,
  "part-card/animation/gap-between-them": "Needs L1-G4-21. The gap requires reveal=one_by_one.",
};
