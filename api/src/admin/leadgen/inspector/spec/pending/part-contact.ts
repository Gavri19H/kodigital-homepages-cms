import type { ControlId } from "../../types";
import { questions, spacing } from "./reasons";

// Shared reason rows of part-contact (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-contact/content/boxes-in-this-group": questions,
  "part-contact/content/group-tools": questions,
  "part-contact/content/advanced/part-id": questions,
  "part-contact/content/advanced/raw-part-data": questions,
  "part-contact/style/look": questions,
  "part-contact/style/space-between-boxes": questions,
  "part-contact/style/direction": questions,
  "part-contact/style/alignment": questions,
  "part-contact/style/more-placement/width-in-its-row": questions,
  "part-contact/style/more-placement/fine-tune-position-up-to-48-px-each-way": questions,
  "part-contact/style/more-placement/pull-up-over-the-part-above": questions,
  "part-contact/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-contact/style/look-for-the-whole-funnel": questions,
  "part-contact/animation/how-it-appears": questions,
  "part-contact/animation/starts": questions,
  "part-contact/animation/extra-wait-before-it-starts": questions,
  "part-contact/animation/boxes-come-in": questions,
  "part-contact/animation/keeps-drawing-attention": questions,
  "part-contact/action/show-this-group-when": questions,
  "part-contact/action/show-when": questions,
  "part-contact/action/name-in-reports": questions,
};
