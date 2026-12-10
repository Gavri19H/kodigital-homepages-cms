import type { ControlId } from "../../types";
import { questions, spacing } from "./reasons";

// Shared reason rows of part-tick-box (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-tick-box/content/text-next-to-the-box": questions,
  "part-tick-box/content/linked-words": questions,
  "part-tick-box/content/advanced/part-id": questions,
  "part-tick-box/content/advanced/raw-part-data": questions,
  "part-tick-box/content/advanced/saved-looks": questions,
  "part-tick-box/style/look": questions,
  "part-tick-box/style/box-size": questions,
  "part-tick-box/style/text-size": questions,
  "part-tick-box/style/card-around-it": questions,
  "part-tick-box/style/ticked-colour": questions,
  "part-tick-box/style/linked-words-colour": questions,
  "part-tick-box/style/alignment": questions,
  "part-tick-box/style/more-placement/width-in-its-row": questions,
  "part-tick-box/style/more-placement/fine-tune-position-up-to-48-px-each-way": questions,
  "part-tick-box/style/more-placement/pull-up-over-the-part-above": questions,
  "part-tick-box/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-tick-box/style/look-for-the-whole-funnel": questions,
  "part-tick-box/animation/how-it-appears": questions,
  "part-tick-box/animation/starts": questions,
  "part-tick-box/animation/extra-wait-before-it-starts": questions,
  "part-tick-box/animation/when-ticked": questions,
  "part-tick-box/animation/when-the-answer-is-wrong": questions,
  "part-tick-box/animation/keeps-drawing-attention": questions,
  "part-tick-box/action/save-the-answer-as": questions,
  "part-tick-box/action/name-in-reports": questions,
  "part-tick-box/action/must-be-answered": questions,
  "part-tick-box/action/must-be-answered-only-when": questions,
  "part-tick-box/action/show-when": questions,
  "part-tick-box/action/where-the-answer-goes": questions,
  "part-tick-box/action/after-the-answer": questions,
  "part-tick-box/action/must-be-ticked-to-continue": questions,
  "part-tick-box/action/message-when-not-ticked": questions,
};
