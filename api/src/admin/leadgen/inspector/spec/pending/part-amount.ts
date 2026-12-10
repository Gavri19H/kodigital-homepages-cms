import type { ControlId } from "../../types";
import { questions, spacing } from "./reasons";

// Shared reason rows of part-amount (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-amount/content/question-label": questions,
  "part-amount/content/placeholder": questions,
  "part-amount/content/help-line-under-the-box": questions,
  "part-amount/content/if-the-answer-is-wrong-say": questions,
  "part-amount/content/show-thousands-separators-while-typing": questions,
  "part-amount/content/advanced/part-id": questions,
  "part-amount/content/advanced/raw-part-data": questions,
  "part-amount/style/box-height": questions,
  "part-amount/style/corners": questions,
  "part-amount/style/border": questions,
  "part-amount/style/text-in-the-box": questions,
  "part-amount/style/question-label-on-the-page": questions,
  "part-amount/style/more-style/alignment": questions,
  "part-amount/style/more-style/fine-tune-position-up-to-48-px-each-way": questions,
  "part-amount/style/more-style/when-it-sits-in-a-row-with-other-parts": questions,
  "part-amount/style/more-style/width-in-its-row": questions,
  "part-amount/style/more-style/pull-up-over-the-part-above": questions,
  "part-amount/style/more-style/space-above-and-below-overrides-the-section-gap": spacing,
  "part-amount/style/look-for-the-whole-funnel": questions,
  "part-amount/animation/how-it-appears": questions,
  "part-amount/animation/starts": questions,
  "part-amount/animation/extra-wait-before-it-starts": questions,
  "part-amount/animation/keeps-drawing-attention": questions,
  "part-amount/action/save-the-answer-as": questions,
  "part-amount/action/name-in-reports": questions,
  "part-amount/action/must-be-answered": questions,
  "part-amount/action/must-be-answered-only-when": questions,
  "part-amount/action/if-it-is-not-answered-say": questions,
  "part-amount/action/show-when": questions,
  "part-amount/action/where-the-answer-goes": questions,
  "part-amount/action/after-the-answer": questions,
};
