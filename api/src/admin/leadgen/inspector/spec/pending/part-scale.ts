import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-scale (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-scale/content/title": motion,
  "part-scale/content/show-the-title-on-the-page": motion,
  "part-scale/content/value": motion,
  "part-scale/content/lowest": motion,
  "part-scale/content/highest": motion,
  "part-scale/content/reference-mark": motion,
  "part-scale/content/values-from-answers": motion,
  "part-scale/content/accessibility/described-for-screen-readers-as": motion,
  "part-scale/content/advanced/part-id": motion,
  "part-scale/content/advanced/raw-part-data": motion,
  "part-scale/style/more-placement/width-in-its-row": motion,
  "part-scale/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-scale/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-scale/animation/how-it-appears": motion,
  "part-scale/animation/starts": motion,
  "part-scale/animation/extra-wait-before-it-starts": motion,
  "part-scale/animation/takes": motion,
  "part-scale/animation/speed": motion,
  "part-scale/animation/number-counts-up-with-the-marker": motion,
  "part-scale/animation/keeps-drawing-attention": motion,
  "part-scale/action/show-when": motion,
  "part-scale/action/name-in-reports": motion,
};
