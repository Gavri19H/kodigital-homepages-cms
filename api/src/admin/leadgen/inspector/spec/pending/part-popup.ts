import type { ControlId } from "../../types";
import { bottomAppearance, motion, spacing } from "./reasons";

// Shared reason rows of part-popup (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-popup/content/question": motion,
  "part-popup/content/answers": motion,
  "part-popup/content/save-the-answer-as": motion,
  "part-popup/content/other-parts-in-the-pop-up": motion,
  "part-popup/content/values-from-answers": motion,
  "part-popup/content/advanced/part-id": motion,
  "part-popup/content/advanced/raw-part-data": motion,
  "part-popup/content/advanced/saved-looks": motion,
  "part-popup/style/buttons-in-the-pop-up": motion,
  "part-popup/style/button-look": motion,
  "part-popup/style/shape": motion,
  "part-popup/style/panel-colour": motion,
  "part-popup/style/close-button": motion,
  "part-popup/style/more-placement/width-in-its-row": motion,
  "part-popup/style/more-placement/height": motion,
  "part-popup/style/more-placement/side-by-side-with-the-next-part": motion,
  "part-popup/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-popup/style/more-placement/pull-up-over-the-part-above": motion,
  "part-popup/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-popup/style/look-for-the-whole-funnel": motion,
  "part-popup/animation/how-it-appears": bottomAppearance,
  "part-popup/animation/takes": motion,
  "part-popup/animation/how-it-leaves": motion,
  "part-popup/animation/page-behind": motion,
  "part-popup/action/opens-when": motion,
  "part-popup/action/how-often": motion,
  "part-popup/action/pauses-while-open": motion,
  "part-popup/action/after-an-answer": motion,
  "part-popup/action/if-another-pop-up-is-open": motion,
  "part-popup/action/show-when": motion,
  "part-popup/action/events-it-sends": motion,
  "part-popup/action/name-in-reports": motion,
};
