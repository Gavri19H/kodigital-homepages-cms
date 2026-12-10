import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-cycle (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-cycle/content/word-in-the-middle": motion,
  "part-cycle/content/accessibility/described-for-screen-readers-as": motion,
  "part-cycle/content/advanced/part-id": motion,
  "part-cycle/content/advanced/raw-part-data": motion,
  "part-cycle/style/shape": motion,
  "part-cycle/style/lines": motion,
  "part-cycle/style/arrows": motion,
  "part-cycle/style/words-sit-in": motion,
  "part-cycle/style/lit-words": motion,
  "part-cycle/style/size": motion,
  "part-cycle/style/more-placement/width-in-its-row": motion,
  "part-cycle/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-cycle/style/more-placement/pull-up-over-the-part-above": motion,
  "part-cycle/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-cycle/animation/how-it-appears": motion,
  "part-cycle/animation/starts": motion,
  "part-cycle/animation/extra-wait-before-it-starts": motion,
  "part-cycle/animation/gap-between-words": motion,
  "part-cycle/animation/lines": motion,
  "part-cycle/animation/lit-words": motion,
  "part-cycle/animation/repeat": motion,
  "part-cycle/animation/keeps-drawing-attention": motion,
  "part-cycle/action/show-when": motion,
  "part-cycle/action/name-in-reports": motion,
};
