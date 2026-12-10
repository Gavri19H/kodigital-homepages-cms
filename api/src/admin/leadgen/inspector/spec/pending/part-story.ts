import type { ControlId } from "../../types";
import { motion } from "./reasons";

// Shared reason rows of part-story (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-story/content/slides": motion,
  "part-story/style/shows-progress-with": motion,
  "part-story/style/text-size": motion,
  "part-story/animation/each-slide-stays": motion,
  "part-story/animation/slide-change": motion,
  "part-story/animation/slide-change-takes": motion,
  "part-story/animation/wait-before-the-first-slide": motion,
  "part-story/animation/at-the-last-slide": motion,
  "part-story/action/visitor-can": motion,
};
