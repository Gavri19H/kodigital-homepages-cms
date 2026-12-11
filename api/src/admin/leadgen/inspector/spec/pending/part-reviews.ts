import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-reviews (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-reviews/content/saved-reviews": motion,
  "part-reviews/content/advanced/part-id": motion,
  "part-reviews/content/advanced/raw-part-data": motion,
  "part-reviews/style/more-style/fine-tune-position-up-to-48-px-each-way": motion,
  "part-reviews/style/more-style/space-above-and-below-overrides-the-section-gap": spacing,
  "part-reviews/animation/how-it-appears": motion,
  "part-reviews/animation/starts": motion,
  "part-reviews/animation/extra-wait-before-it-starts": motion,
  "part-reviews/animation/keeps-drawing-attention": motion,
  "part-reviews/action/show-when": motion,
};
