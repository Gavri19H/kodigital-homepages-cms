import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-loading-steps (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-loading-steps/content/steps-one-per-line-an-emoji-at-the-start-becomes-the-icon": motion,
  "part-loading-steps/content/words-under-the-steps/changing-messages-while-it-fills-up-to-8": motion,
  "part-loading-steps/content/words-under-the-steps/values-from-answers": motion,
  "part-loading-steps/content/accessibility/described-for-screen-readers-as": motion,
  "part-loading-steps/content/advanced/part-id": motion,
  "part-loading-steps/content/advanced/raw-part-data": motion,
  "part-loading-steps/style/look": motion,
  "part-loading-steps/style/bar-thickness": motion,
  "part-loading-steps/style/while-filling-when-done": motion,
  "part-loading-steps/style/bar-colour": motion,
  "part-loading-steps/style/more-style/steps-not-started-yet": motion,
  "part-loading-steps/style/more-style/bar-ends": motion,
  "part-loading-steps/style/more-style/label-size": motion,
  "part-loading-steps/style/more-style/alignment": motion,
  "part-loading-steps/style/more-style/fine-tune-position-up-to-48-px-each-way": motion,
  "part-loading-steps/style/more-style/pull-up-over-the-part-above": motion,
  "part-loading-steps/style/more-style/space-above-and-below-overrides-the-section-gap": spacing,
  "part-loading-steps/animation/how-it-appears": motion,
  "part-loading-steps/animation/starts": motion,
  "part-loading-steps/animation/extra-wait-before-it-starts": motion,
  "part-loading-steps/animation/bars-fill": motion,
  "part-loading-steps/animation/each-bar-takes": motion,
  "part-loading-steps/animation/speed": motion,
  "part-loading-steps/animation/different-time-per-step": motion,
  "part-loading-steps/animation/the-counts": motion,
  "part-loading-steps/animation/tick-appears": motion,
  "part-loading-steps/animation/keeps-drawing-attention": motion,
  "part-loading-steps/action/pause-and-ask": motion,
  "part-loading-steps/action/while-a-pop-up-is-open": motion,
  "part-loading-steps/action/show-when": motion,
  "part-loading-steps/action/events-it-sends": motion,
};
