import type { ControlId } from "../../types";
import { motion } from "./reasons";

// Shared reason rows of part-answer-toast (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-answer-toast/content/after-an-answer-to": motion,
  "part-answer-toast/content/message-for-each-answer": motion,
  "part-answer-toast/content/advanced/part-id": motion,
  "part-answer-toast/style/icon": motion,
  "part-answer-toast/action/then": motion,
  "part-answer-toast/action/move-on-after": motion,
  "part-answer-toast/action/pop-up-when-open-a-pop-up": motion,
  "part-answer-toast/action/only-after-these-answers": motion,
};
