import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-timer (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-timer/content/timer-from-funnel-values": motion,
  "part-timer/content/btns-2": motion,
  "part-timer/content/words-before": motion,
  "part-timer/content/show": motion,
  "part-timer/content/words-under-the-digits": motion,
  "part-timer/content/values-from-answers": motion,
  "part-timer/content/advanced/part-id": motion,
  "part-timer/content/advanced/raw-part-data": motion,
  "part-timer/style/digits-look": motion,
  "part-timer/style/size": motion,
  "part-timer/style/separator": motion,
  "part-timer/style/digits-colour": motion,
  "part-timer/style/background": motion,
  "part-timer/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-timer/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-timer/animation/how-it-appears": motion,
  "part-timer/animation/starts": motion,
  "part-timer/animation/extra-wait-before-it-starts": motion,
  "part-timer/animation/digits-change": motion,
  "part-timer/animation/last-minute": motion,
  "part-timer/animation/bar-that-empties": motion,
  "part-timer/animation/keeps-drawing-attention": motion,
  "part-timer/action/at-zero": motion,
  "part-timer/action/message-at-zero": motion,
  "part-timer/action/screen": motion,
  "part-timer/action/also-when-this-timer-runs-or-ends-set-where-they-live": motion,
  "part-timer/action/show-when": motion,
  "part-timer/action/name-in-reports": motion,
};
