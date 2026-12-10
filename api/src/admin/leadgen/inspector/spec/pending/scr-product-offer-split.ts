import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-product-offer-split (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-product-offer-split/offers-and-shares/product-offer": offerScreens,
  "scr-product-offer-split/offers-and-shares/add": offerScreens,
  "scr-product-offer-split/offers-and-shares/product-offers": offerScreens,
  "scr-product-offer-split/offers-and-shares/share-buttons": offerScreens,
  "scr-product-offer-split/offers-and-shares/make-shares-equal": offerScreens,
  "scr-product-offer-split/offers-and-shares/back": offerScreens,
  "scr-product-offer-split/rules/rules": offerScreens,
  "scr-product-offer-split/rules/rule-offer": offerScreens,
  "scr-product-offer-split/rules/rule": offerScreens,
  "scr-product-offer-split/rules/visitors-who-match": offerScreens,
  "scr-product-offer-split/rules/rule-buttons": offerScreens,
  "scr-product-offer-split/try-a-visitor/country": offerScreens,
  "scr-product-offer-split/try-a-visitor/state-or-region": offerScreens,
  "scr-product-offer-split/try-a-visitor/visitor-key": offerScreens,
  "scr-product-offer-split/try-a-visitor/try": offerScreens,
  "scr-product-offer-split/try-a-visitor/result": offerScreens,
  "scr-product-offer-split/try-a-visitor/why-this-offer-step-by-step": offerScreens,
  "scr-product-offer-split/used-by/checkouts-using-this-split": offerScreens,
};
