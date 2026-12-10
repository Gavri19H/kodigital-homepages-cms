import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-scratch (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-scratch/content/under-the-cover": motion,
  "part-scratch/content/hidden-text": motion,
  "part-scratch/content/cover": motion,
  "part-scratch/content/text-on-the-cover": motion,
  "part-scratch/content/values-from-answers": motion,
  "part-scratch/content/advanced/part-id": motion,
  "part-scratch/content/advanced/raw-part-data": motion,
  "part-scratch/style/cover-colour": motion,
  "part-scratch/style/more-placement/width-in-its-row": motion,
  "part-scratch/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-scratch/style/more-placement/pull-up-over-the-part-above": motion,
  "part-scratch/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-scratch/animation/how-it-appears": motion,
  "part-scratch/animation/starts": motion,
  "part-scratch/animation/extra-wait-before-it-starts": motion,
  "part-scratch/animation/show-a-hand-hint-until-the-first-touch": motion,
  "part-scratch/animation/celebrate-on-reveal": motion,
  "part-scratch/animation/keeps-drawing-attention": motion,
  "part-scratch/action/when-revealed": motion,
  "part-scratch/action/price-list": motion,
  "part-scratch/action/pop-up": motion,
  "part-scratch/action/show-when": motion,
  "part-scratch/action/name-in-reports": motion,
};
