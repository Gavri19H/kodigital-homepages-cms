import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-reviews (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-reviews/content/reviews": motion,
  "part-reviews/content/each-review-also-has/fields": motion,
  "part-reviews/content/saved-reviews": motion,
  "part-reviews/content/show-at-most": motion,
  "part-reviews/content/advanced/part-id": motion,
  "part-reviews/content/advanced/raw-part-data": motion,
  "part-reviews/style/more-style/long-text": motion,
  "part-reviews/style/more-style/fine-tune-position-up-to-48-px-each-way": motion,
  "part-reviews/style/more-style/pull-up-over-the-part-above": motion,
  "part-reviews/style/more-style/space-above-and-below-overrides-the-section-gap": spacing,
  "part-reviews/style/corners": motion,
  "part-reviews/animation/how-it-appears": motion,
  "part-reviews/animation/starts": motion,
  "part-reviews/animation/extra-wait-before-it-starts": motion,
  "part-reviews/animation/slides": motion,
  "part-reviews/animation/seconds-per-slide": motion,
  "part-reviews/animation/on-phones-visitors-can-swipe": motion,
  "part-reviews/animation/more-motion/slides-move": motion,
  "part-reviews/animation/more-motion/time-for-one-full-round-continuous-scroll": motion,
  "part-reviews/animation/more-motion/slide-change": motion,
  "part-reviews/animation/more-motion/slide-change-takes": motion,
  "part-reviews/animation/more-motion/next-card-peeks-in": motion,
  "part-reviews/animation/more-motion/wait-before-the-first-slide": motion,
  "part-reviews/animation/more-motion/move-between-cards-with": motion,
  "part-reviews/animation/more-motion/pause-while-touched": motion,
  "part-reviews/animation/keeps-drawing-attention": motion,
  "part-reviews/action/show-when": motion,
  "part-reviews/action/show-a-review-only-when": motion,
};
