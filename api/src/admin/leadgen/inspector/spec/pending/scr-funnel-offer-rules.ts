import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-funnel-offer-rules (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-funnel-offer-rules/rules/quote": offerScreens,
  "scr-funnel-offer-rules/rules/funnel": offerScreens,
  "scr-funnel-offer-rules/rules/version": offerScreens,
  "scr-funnel-offer-rules/rules/this-version-uses-split-set-in-funnel-settings-read-only-her": offerScreens,
  "scr-funnel-offer-rules/rules/rules": offerScreens,
  "scr-funnel-offer-rules/rules/also-opens-from-the-funnel-same-rules": offerScreens,
  "scr-funnel-offer-rules/rule/rule-name": offerScreens,
  "scr-funnel-offer-rules/rule/type": offerScreens,
  "scr-funnel-offer-rules/rule/order": offerScreens,
  "scr-funnel-offer-rules/rule/status": offerScreens,
  "scr-funnel-offer-rules/rule/match": offerScreens,
  "scr-funnel-offer-rules/rule/conditions": offerScreens,
  "scr-funnel-offer-rules/rule/when-to-redirect": offerScreens,
  "scr-funnel-offer-rules/rule/show-the-offer-for": offerScreens,
  "scr-funnel-offer-rules/rule/what-the-visitor-sees": offerScreens,
  "scr-funnel-offer-rules/rule/redirect-to-offer": offerScreens,
  "scr-funnel-offer-rules/rule/redirect": offerScreens,
  "scr-funnel-offer-rules/rule/advanced-a-link-of-your-own-straight-away-only/redirect-link": offerScreens,
  "scr-funnel-offer-rules/rule/advanced-a-link-of-your-own-straight-away-only/this-link-is-on-the-approved-list": offerScreens,
  "scr-funnel-offer-rules/rule/in-plain-words": offerScreens,
  "scr-funnel-offer-rules/rule/rule-window-buttons": offerScreens,
  "scr-funnel-offer-rules/rule/how-a-condition-is-built/question-or-visitor-fact": offerScreens,
  "scr-funnel-offer-rules/rule/how-a-condition-is-built/custom-field-name": offerScreens,
  "scr-funnel-offer-rules/rule/how-a-condition-is-built/condition": offerScreens,
  "scr-funnel-offer-rules/rule/how-a-condition-is-built/value": offerScreens,
  "scr-funnel-offer-rules/rule/how-a-condition-is-built/value-type-typed-values": offerScreens,
  "scr-funnel-offer-rules/rule/how-a-condition-is-built/from-to-for-between": offerScreens,
  "scr-funnel-offer-rules/rule/how-a-condition-is-built/values-for-in-list": offerScreens,
  "scr-funnel-offer-rules/rule/how-a-condition-is-built/condition-buttons": offerScreens,
};
