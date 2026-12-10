import type { ControlId } from "../../types";
import { bottomAppearance, motion, spacing } from "./reasons";

// Shared reason rows of part-answer-toast (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-answer-toast/content/after-an-answer-to": motion,
  "part-answer-toast/content/message-for-each-answer": motion,
  "part-answer-toast/content/values-from-answers": motion,
  "part-answer-toast/content/advanced/part-id": motion,
  "part-answer-toast/content/advanced/raw-part-data": motion,
  "part-answer-toast/content/advanced/saved-looks": motion,
  "part-answer-toast/style/look": motion,
  "part-answer-toast/style/corners": motion,
  "part-answer-toast/style/position": motion,
  "part-answer-toast/style/icon": motion,
  "part-answer-toast/style/more-placement/width-in-its-row": motion,
  "part-answer-toast/style/more-placement/height": motion,
  "part-answer-toast/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-answer-toast/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-answer-toast/style/more-placement/pull-up-over-the-part-above": motion,
  "part-answer-toast/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-answer-toast/style/look-for-the-whole-funnel": motion,
  "part-answer-toast/animation/how-it-appears": bottomAppearance,
  "part-answer-toast/animation/stays-for": motion,
  "part-answer-toast/animation/how-it-leaves": motion,
  "part-answer-toast/action/then": motion,
  "part-answer-toast/action/move-on-after": motion,
  "part-answer-toast/action/pop-up-when-open-a-pop-up": motion,
  "part-answer-toast/action/only-after-these-answers": motion,
  "part-answer-toast/action/events-it-sends": motion,
  "part-answer-toast/action/show-when": motion,
  "part-answer-toast/action/name-in-reports": motion,
};
