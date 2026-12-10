import type { ControlId } from "../../types";
import { motion, spacing } from "./reasons";

// Shared reason rows of part-bars-chart (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-bars-chart/content/show-as-shares-of-100": motion,
  "part-bars-chart/content/value-shown": motion,
  "part-bars-chart/content/number-in-the-headline-follows-the-bars-shown": motion,
  "part-bars-chart/content/values-from-answers": motion,
  "part-bars-chart/content/accessibility/described-for-screen-readers-as": motion,
  "part-bars-chart/content/advanced/part-id": motion,
  "part-bars-chart/content/advanced/raw-part-data": motion,
  "part-bars-chart/style/direction": motion,
  "part-bars-chart/style/value-position": motion,
  "part-bars-chart/style/icon": motion,
  "part-bars-chart/style/tick-when-a-bar-is-full": motion,
  "part-bars-chart/style/more-placement/width-in-its-row": motion,
  "part-bars-chart/style/more-placement/fine-tune-position-up-to-48-px-each-way": motion,
  "part-bars-chart/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-bars-chart/animation/how-it-appears": motion,
  "part-bars-chart/animation/starts": motion,
  "part-bars-chart/animation/extra-wait-before-it-starts": motion,
  "part-bars-chart/animation/speed": motion,
  "part-bars-chart/animation/numbers-count-up-with-the-bars": motion,
  "part-bars-chart/animation/keeps-drawing-attention": motion,
  "part-bars-chart/action/show-when": motion,
  "part-bars-chart/action/name-in-reports": motion,
};
