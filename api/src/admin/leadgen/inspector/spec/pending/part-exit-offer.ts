import type { ControlId } from "../../types";
import { bottomAppearance, offerParts, spacing } from "./reasons";

// Shared reason rows of part-exit-offer (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-exit-offer/content/advanced/saved-looks": offerParts,
  "part-exit-offer/style/shape": offerParts,
  "part-exit-offer/style/panel-colour": offerParts,
  "part-exit-offer/style/more-placement/width-in-its-row": offerParts,
  "part-exit-offer/style/more-placement/height": offerParts,
  "part-exit-offer/style/more-placement/side-by-side-with-the-next-part": offerParts,
  "part-exit-offer/style/more-placement/pull-up-over-the-part-above": offerParts,
  "part-exit-offer/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-exit-offer/action/opens-when": offerParts,
  "part-exit-offer/action/on-screens": offerParts,
  "part-exit-offer/action/how-often": offerParts,
  "part-exit-offer/action/never-right-after-another-pop-up-was-declined": offerParts,
  "part-exit-offer/action/only-when": offerParts,
  "part-exit-offer/action/show-when": offerParts,
};
