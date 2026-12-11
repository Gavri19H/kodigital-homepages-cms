import type { ControlId } from "../../types";
import { questions, spacing } from "./reasons";

// Shared reason rows of part-phone (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-phone/content/question-label": questions,
  "part-phone/content/placeholder": questions,
  "part-phone/content/help-line-under-the-box": questions,
  "part-phone/content/personal-data-store-it-scrambled-hashed": questions,
  "part-phone/content/advanced/part-id": questions,
  "part-phone/content/advanced/raw-part-data": questions,
  "part-phone/content/advanced/saved-looks": questions,
  "part-phone/style/box-height": questions,
  "part-phone/style/corners": questions,
  "part-phone/style/border": questions,
  "part-phone/style/text-in-the-box": questions,
  "part-phone/style/question-label-on-the-page": questions,
  "part-phone/style/more-style/alignment": questions,
  "part-phone/style/more-style/fine-tune-position-up-to-48-px-each-way": questions,
  "part-phone/style/more-style/when-it-sits-in-a-row-with-other-parts": questions,
  "part-phone/style/more-style/width-in-its-row": questions,
  "part-phone/style/more-style/pull-up-over-the-part-above": questions,
  "part-phone/style/more-style/space-above-and-below-overrides-the-section-gap": spacing,
  "part-phone/style/look-for-the-whole-funnel": questions,
  "part-phone/animation/how-it-appears": questions,
  "part-phone/animation/starts": questions,
  "part-phone/animation/extra-wait-before-it-starts": questions,
  "part-phone/animation/keeps-drawing-attention": questions,
  "part-phone/action/save-the-answer-as": questions,
  "part-phone/action/name-in-reports": questions,
  "part-phone/action/must-be-answered": questions,
  "part-phone/action/must-be-answered-only-when": questions,
  "part-phone/action/if-it-is-not-answered-say": questions,
  "part-phone/action/show-when": questions,
  "part-phone/action/where-the-answer-goes": questions,
  "part-phone/action/after-the-answer": questions,
};
