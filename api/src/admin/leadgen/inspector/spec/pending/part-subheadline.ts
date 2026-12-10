import type { ControlId } from "../../types";
import { content } from "./reasons";

// Shared reason rows of part-subheadline (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-subheadline/content/values-from-answers/btns-1": "NEEDS: L1-G4-8 / section-aware values widget.",
  "part-subheadline/content/values-from-answers/values-used": "NEEDS: L1-G4-8 / section-aware values widget.",
  "part-subheadline/content/highlight-words/btns-1": "NEEDS: L6a-20 / L1-G4-21.",
  "part-subheadline/content/highlight-words/highlighted": "NEEDS: L6a-20 / L1-G4-21.",
  "part-subheadline/content/hide-on-this-screen-the-text-is-kept": content,
  "part-subheadline/style/size": content,
  "part-subheadline/animation/count-up-time": "NEEDS: L1-G4-21 / count-up field editor.",
};
