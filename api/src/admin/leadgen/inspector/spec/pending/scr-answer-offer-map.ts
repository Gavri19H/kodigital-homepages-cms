import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-answer-offer-map (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-answer-offer-map/mapping/offers-on-this-section": offerScreens,
  "scr-answer-offer-map/mapping/value-per-answer-allstate": offerScreens,
  "scr-answer-offer-map/mapping/when-the-answer-is-empty-send": offerScreens,
  "scr-answer-offer-map/mapping/btns-10": offerScreens,
  "scr-answer-offer-map/preview/what-allstate-receives": offerScreens,
  "scr-answer-offer-map/preview/show-mapping-on-the-page-while-editing": offerScreens,
};
