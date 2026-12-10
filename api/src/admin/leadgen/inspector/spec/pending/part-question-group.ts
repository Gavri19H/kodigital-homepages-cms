import type { ControlId } from "../../types";
import { questions, spacing } from "./reasons";

// Shared reason rows of part-question-group (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-question-group/content/questions-in-this-group": questions,
  "part-question-group/content/per-question": questions,
  "part-question-group/content/show-how-many-when": questions,
  "part-question-group/content/advanced/part-id": questions,
  "part-question-group/content/advanced/raw-part-data": questions,
  "part-question-group/style/look": questions,
  "part-question-group/style/space-between-questions": questions,
  "part-question-group/style/line-between-questions": questions,
  "part-question-group/style/more-placement/width-in-its-row": questions,
  "part-question-group/style/more-placement/fine-tune-position-up-to-48-px-each-way": questions,
  "part-question-group/style/more-placement/pull-up-over-the-part-above": questions,
  "part-question-group/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-question-group/style/look-for-the-whole-funnel": questions,
  "part-question-group/animation/how-it-appears": questions,
  "part-question-group/animation/starts": questions,
  "part-question-group/animation/extra-wait-before-it-starts": questions,
  "part-question-group/animation/when-a-hidden-question-appears": questions,
  "part-question-group/animation/keeps-drawing-attention": questions,
  "part-question-group/action/save-the-answer-as": questions,
  "part-question-group/action/name-in-reports": questions,
  "part-question-group/action/must-be-answered": questions,
  "part-question-group/action/must-be-answered-only-when": questions,
  "part-question-group/action/if-it-is-not-answered-say": questions,
  "part-question-group/action/show-when": questions,
  "part-question-group/action/where-the-answer-goes": questions,
  "part-question-group/action/after-the-answer": questions,
};
