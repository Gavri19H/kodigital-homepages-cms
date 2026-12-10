import type { ControlId } from "../../types";
import { offerParts, spacing } from "./reasons";

// Shared reason rows of part-addon-offer (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-addon-offer/content/offer-from": offerParts,
  "part-addon-offer/content/add-on": offerParts,
  "part-addon-offer/content/visitor-picks": offerParts,
  "part-addon-offer/content/price-lines": offerParts,
  "part-addon-offer/content/button-text": offerParts,
  "part-addon-offer/content/line-under-the-button": offerParts,
  "part-addon-offer/content/skip-text": offerParts,
  "part-addon-offer/content/add-on-messages-10/add-on-messages": offerParts,
  "part-addon-offer/content/advanced/part-id": offerParts,
  "part-addon-offer/content/advanced/raw-part-data": offerParts,
  "part-addon-offer/style/price-lines-look": offerParts,
  "part-addon-offer/style/skip-as": offerParts,
  "part-addon-offer/style/steps-on-top": offerParts,
  "part-addon-offer/style/more-placement/width-in-its-row": offerParts,
  "part-addon-offer/style/more-placement/fine-tune-position-up-to-48-px-each-way": offerParts,
  "part-addon-offer/style/more-placement/pull-up-over-the-part-above": offerParts,
  "part-addon-offer/style/more-placement/space-above-and-below-overrides-the-section-gap": spacing,
  "part-addon-offer/animation/how-it-appears": offerParts,
  "part-addon-offer/animation/starts": offerParts,
  "part-addon-offer/animation/extra-wait-before-it-starts": offerParts,
  "part-addon-offer/animation/keeps-drawing-attention": offerParts,
  "part-addon-offer/action/how-it-charges-from-the-offer": offerParts,
  "part-addon-offer/action/after-buying": offerParts,
  "part-addon-offer/action/after-skipping": offerParts,
  "part-addon-offer/action/name-in-reports": offerParts,
  "part-addon-offer/action/show-when": offerParts,
};
