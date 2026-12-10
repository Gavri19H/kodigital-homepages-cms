import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-in-page-progress (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-in-page-progress/content/steps": motion,
  "part-in-page-progress/content/current-step": motion,
  "part-in-page-progress/content/step": motion,
  "part-in-page-progress/content/text-under-each-step-steps-down-the-page/step-text": motion,
  "part-in-page-progress/content/advanced/part-id": motion,
  "part-in-page-progress/content/advanced/raw-part-data": motion,
  "part-in-page-progress/style/look": motion,
  "part-in-page-progress/style/labels": motion,
  "part-in-page-progress/style/done-steps": motion,
  "part-in-page-progress/style/line-between-the-steps": motion,
  "part-in-page-progress/style/current-step": motion,
  "part-in-page-progress/style/size": motion,
  "part-in-page-progress/style/more-placement/width-in-its-row": motion,
  "part-in-page-progress/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-in-page-progress/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-in-page-progress/style/look-for-the-whole-funnel": motion,
  "part-in-page-progress/animation/how-it-appears": motion,
  "part-in-page-progress/animation/starts": motion,
  "part-in-page-progress/animation/extra-wait-before-it-starts": motion,
  "part-in-page-progress/animation/fills-to-the-current-step": motion,
  "part-in-page-progress/animation/takes": motion,
  "part-in-page-progress/animation/current-step": motion,
  "part-in-page-progress/animation/steps-down-the-page-appear": motion,
  "part-in-page-progress/animation/gap-between-steps": motion,
  "part-in-page-progress/animation/keeps-drawing-attention": motion,
  "part-in-page-progress/action/show-when": motion,
  "part-in-page-progress/action/name-in-reports": motion,
};
