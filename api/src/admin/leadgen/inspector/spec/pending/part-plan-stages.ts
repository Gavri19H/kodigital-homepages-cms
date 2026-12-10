import type { ControlId } from "../../types";
import { motion } from "./reasons";

// Shared reason rows of part-plan-stages (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-plan-stages/content/stages": motion,
  "part-plan-stages/style/picture-shape": motion,
  "part-plan-stages/style/card": motion,
  "part-plan-stages/animation/stage-change": motion,
  "part-plan-stages/animation/stage-change-takes": motion,
  "part-plan-stages/animation/auto-play": motion,
  "part-plan-stages/animation/next-stage-peeks-in": motion,
  "part-plan-stages/action/continue-goes-through-the-stages-first": motion,
  "part-plan-stages/action/button-on-the-last-stage": motion,
  "part-plan-stages/action/tapping-a-tab-jumps-to-that-stage": motion,
};
