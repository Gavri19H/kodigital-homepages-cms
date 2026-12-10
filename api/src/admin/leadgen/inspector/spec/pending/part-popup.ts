import type { ControlId } from "../../types";
import { motion } from "./reasons";

// Shared reason rows of part-popup (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-popup/animation/takes": motion,
  "part-popup/animation/page-behind": motion,
};
