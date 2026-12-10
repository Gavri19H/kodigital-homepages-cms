import type { ControlId } from "../../types";

// Shared reason rows of part-legal (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-legal/content/pop-up-text-for-partners": "NEEDS: L1-G4-22. The text belongs to the selected text_popup link in K6b-27.",
  "part-legal/content/values-from-answers/btns-1": "NEEDS: L3-09 handlers for + Value and Format of a value at the selected text.",
};
