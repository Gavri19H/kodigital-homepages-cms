import type { ControlId } from "../../types";

// Shared reason rows of part-group (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-group/content/settings-for-the-chosen-way/ranked-list-order": "Needs L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
  "part-group/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer": "Needs L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.",
};
