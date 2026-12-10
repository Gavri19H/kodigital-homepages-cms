import type { ControlId } from "../../types";
import { motion } from "./reasons";

// Shared reason rows of part-line-chart (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-line-chart/content/along-the-bottom": motion,
  "part-line-chart/content/labels-along-the-bottom/label-every-month": motion,
  "part-line-chart/style/start-colour": motion,
  "part-line-chart/style/end-colour": motion,
  "part-line-chart/style/card-around-it": motion,
  "part-line-chart/style/more-placement/pull-up-over-the-part-above": motion,
  "part-line-chart/animation/line-draws": motion,
  "part-line-chart/action/redraws-at-once-when-an-answer-on-this-screen-changes": motion,
};
