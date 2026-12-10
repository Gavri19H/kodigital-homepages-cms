import type { ControlId } from "../../types";
import { content } from "./reasons";

// Shared reason rows of part-text (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-text/content/values-from-answers/btns-1": "NEEDS: L3-09 for the catalogue's picker and format buttons.",
  "part-text/content/icon-before-the-text-reassurance-secure-badge": content,
  "part-text/style/box-shape": "NEEDS: L6a-30 / K6a-06. The text_look validator must accept box_shape.",
};
