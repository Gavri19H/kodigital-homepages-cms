import type { ControlId } from "../../types";
import { offerParts, spacing } from "./reasons";

// Shared reason rows of part-get-app (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-get-app/content/iphone-link": offerParts,
  "part-get-app/content/android-link": offerParts,
  "part-get-app/content/other-devices-link": offerParts,
  "part-get-app/content/buttons-shown": offerParts,
  "part-get-app/content/app-store-rating": offerParts,
  "part-get-app/content/google-play-rating": offerParts,
  "part-get-app/content/open-the-app-link-text": offerParts,
  "part-get-app/content/advanced/part-id": offerParts,
  "part-get-app/content/advanced/raw-part-data": offerParts,
  "part-get-app/style/badge-look": offerParts,
  "part-get-app/style/arrange": offerParts,
  "part-get-app/style/more-placement/width-in-its-row": offerParts,
  "part-get-app/style/more-placement/height": offerParts,
  "part-get-app/style/more-placement/side-by-side-with-the-next-part": offerParts,
  "part-get-app/style/more-placement/fine-tune-position-up-to-48-px-each-way": offerParts,
  "part-get-app/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-get-app/animation/how-it-appears": offerParts,
  "part-get-app/animation/starts": offerParts,
  "part-get-app/animation/extra-wait-before-it-starts": offerParts,
  "part-get-app/animation/keeps-drawing-attention": offerParts,
  "part-get-app/action/opens": offerParts,
  "part-get-app/action/name-in-reports": offerParts,
  "part-get-app/action/show-when": offerParts,
};
