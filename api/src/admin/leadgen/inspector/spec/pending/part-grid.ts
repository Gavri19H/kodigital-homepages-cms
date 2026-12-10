import type { ControlId } from "../../types";

// Shared reason rows of part-grid (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-grid/content/show-the-parts-as": "Needs L1-G4-21. Changing modes must clear conflicting display groups while retaining unrelated limits.",
  "part-grid/content/settings-for-the-chosen-way/over-picture-place": "Needs L1-G4-21. Over-picture settings require picture=first.",
  "part-grid/content/settings-for-the-chosen-way/over-picture-backing": "Needs L1-G4-21. Over-picture settings require picture=first.",
  "part-grid/content/settings-for-the-chosen-way/ranked-list-order": "Needs L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-grid/content/settings-for-the-chosen-way/ranked-list-colour-by-position": "Needs L1-G4-21. Colour by position requires ranked=true.",
  "part-grid/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer": "Needs L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-grid/content/settings-for-the-chosen-way/scratch-text-on-the-cover": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-grid/content/settings-for-the-chosen-way/scratch-cover": "Needs L1-G4-21. A picture cover requires an ImageBlock child. A theme-colour cover requires a picked role.",
  "part-grid/content/settings-for-the-chosen-way/scratch-hand-hint-until-the-first-touch": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-grid/content/settings-for-the-chosen-way/scratch-confetti-on-reveal": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-grid/content/settings-for-the-chosen-way/scratch-when-revealed-open": "Needs L1-G4-21. Scratch settings require a saved cover.",
  "part-grid/animation/tiles-appear": "Needs L1-G4-21. All at once must clear any gap_s and remove the limit group if reveal was its only setting.",
  "part-grid/animation/gap-between-them": "Needs L1-G4-21. The gap requires reveal=one_by_one.",
};
