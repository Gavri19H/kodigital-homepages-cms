import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-lead-offers-split (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-lead-offers-split/content/lead-offers": offerScreens,
  "scr-lead-offers-split/content/traffic-splits": offerScreens,
  "scr-lead-offers-split/content/answer-values-the-split-reads": offerScreens,
  "scr-lead-offers-split/content/rules": offerScreens,
  "scr-lead-offers-split/content/funnel-version-uses": offerScreens,
  "scr-lead-offers-split/content/btns-7": offerScreens,
};
