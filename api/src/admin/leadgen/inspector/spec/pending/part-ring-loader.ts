import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-ring-loader (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-ring-loader/content/fills": motion,
  "part-ring-loader/content/value-it-fills-to-when-to-a-value": motion,
  "part-ring-loader/content/in-the-middle": motion,
  "part-ring-loader/content/word-under-the-number": motion,
  "part-ring-loader/content/changing-messages-under-it-up-to-8": motion,
  "part-ring-loader/content/values-from-answers": motion,
  "part-ring-loader/content/accessibility/described-for-screen-readers-as": motion,
  "part-ring-loader/content/advanced/part-id": motion,
  "part-ring-loader/content/advanced/raw-part-data": motion,
  "part-ring-loader/style/look": motion,
  "part-ring-loader/style/ring-ends": motion,
  "part-ring-loader/style/fill-colour": motion,
  "part-ring-loader/style/more-placement/width-in-its-row": motion,
  "part-ring-loader/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-ring-loader/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-ring-loader/animation/how-it-appears": motion,
  "part-ring-loader/animation/starts": motion,
  "part-ring-loader/animation/extra-wait-before-it-starts": motion,
  "part-ring-loader/animation/takes": motion,
  "part-ring-loader/animation/speed": motion,
  "part-ring-loader/animation/keeps-drawing-attention": motion,
  "part-ring-loader/action/pause-and-ask": motion,
  "part-ring-loader/action/pause-while-any-pop-up-is-open": motion,
  "part-ring-loader/action/show-when": motion,
  "part-ring-loader/action/events-it-sends": motion,
  "part-ring-loader/action/name-in-reports": motion,
};
