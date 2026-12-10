import type { ControlId } from "../../types";
import { offerParts, spacing } from "./reasons";

// Shared reason rows of part-create-account (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-create-account/content/fields": offerParts,
  "part-create-account/content/shortest-password": offerParts,
  "part-create-account/content/password-hint": offerParts,
  "part-create-account/content/terms-line": offerParts,
  "part-create-account/content/terms-must-be-ticked": offerParts,
  "part-create-account/content/button-text": offerParts,
  "part-create-account/content/messages-6/messages": offerParts,
  "part-create-account/content/advanced/part-id": offerParts,
  "part-create-account/content/advanced/raw-part-data": offerParts,
  "part-create-account/content/advanced/saved-looks": offerParts,
  "part-create-account/style/field-look": offerParts,
  "part-create-account/style/labels": offerParts,
  "part-create-account/style/eye-to-show-the-password": offerParts,
  "part-create-account/style/more-placement/width-in-its-row": offerParts,
  "part-create-account/style/more-placement/height": offerParts,
  "part-create-account/style/more-placement/side-by-side-with-the-next-part": offerParts,
  "part-create-account/style/more-placement/fine-tune-position-up-to-48-px-each-way": offerParts,
  "part-create-account/style/more-placement/pull-up-over-the-part-above": offerParts,
  "part-create-account/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-create-account/style/look-for-the-whole-funnel": offerParts,
  "part-create-account/animation/how-it-appears": offerParts,
  "part-create-account/animation/starts": offerParts,
  "part-create-account/animation/extra-wait-before-it-starts": offerParts,
  "part-create-account/animation/keeps-drawing-attention": offerParts,
  "part-create-account/action/saves-to": offerParts,
  "part-create-account/action/wait-at-most": offerParts,
  "part-create-account/action/after-success": offerParts,
  "part-create-account/action/email-already-has-an-account": offerParts,
  "part-create-account/action/name-in-reports": offerParts,
  "part-create-account/action/show-when": offerParts,
};
