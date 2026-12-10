import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-test-links (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-test-links/content/treat-every-visit-as-a-test": offerScreens,
  "scr-test-links/content/mark-as-a-test-visit": offerScreens,
  "scr-test-links/content/force-a-product-offer": offerScreens,
  "scr-test-links/content/start-fresh-clear-saved-progress-answers-and-timers": offerScreens,
  "scr-test-links/content/btns-6": offerScreens,
  "scr-test-links/content/test-link": offerScreens,
};
