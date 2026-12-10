import type { ControlId } from "../../types";

// Shared reason rows of part-columns (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-columns/content/show-the-parts-as": "Needs L1-G4-21. Changing modes must clear conflicting display groups while retaining unrelated limits.",
  "part-columns/content/settings-for-the-chosen-way/over-picture-place": "Needs L1-G4-21. Over-picture settings require picture=first.",
  "part-columns/content/settings-for-the-chosen-way/over-picture-backing": "Needs L1-G4-21. Over-picture settings require picture=first.",
  "part-columns/content/settings-for-the-chosen-way/ranked-list-order": "Needs L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-columns/content/settings-for-the-chosen-way/ranked-list-colour-by-position": "Needs L1-G4-21. Colour by position requires ranked=true.",
  "part-columns/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer": "Needs L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-columns/content/settings-for-the-chosen-way/scratch-text-on-the-cover": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-columns/content/settings-for-the-chosen-way/scratch-cover": "Needs L1-G4-21. A picture cover requires an ImageBlock child. A theme-colour cover requires a picked role.",
  "part-columns/content/settings-for-the-chosen-way/scratch-hand-hint-until-the-first-touch": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-columns/content/settings-for-the-chosen-way/scratch-confetti-on-reveal": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-columns/content/settings-for-the-chosen-way/scratch-when-revealed-open": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-columns/animation/columns-appear": "Needs L1-G4-21. Together must clear any gap_s and remove the limit group if reveal was its only setting.",
};
