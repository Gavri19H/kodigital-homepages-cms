import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-rating (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-rating/content/stars": motion,
  "part-rating/content/avatar-shows": motion,
  "part-rating/content/value": motion,
  "part-rating/content/values-from-answers": motion,
  "part-rating/content/advanced/part-id": motion,
  "part-rating/content/advanced/raw-part-data": motion,
  "part-rating/style/look": motion,
  "part-rating/style/star-colour": motion,
  "part-rating/style/card-around-it": motion,
  "part-rating/style/more-placement/width-in-its-row": motion,
  "part-rating/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-rating/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-rating/animation/how-it-appears": motion,
  "part-rating/animation/starts": motion,
  "part-rating/animation/extra-wait-before-it-starts": motion,
  "part-rating/animation/score-counts-up": motion,
  "part-rating/animation/keeps-drawing-attention": motion,
  "part-rating/action/on-tap": motion,
  "part-rating/action/show-when": motion,
  "part-rating/action/name-in-reports": motion,
};
