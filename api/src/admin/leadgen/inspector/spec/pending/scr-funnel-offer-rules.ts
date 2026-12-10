import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-funnel-offer-rules (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-funnel-offer-rules/rules/quote": offerScreens,
  "scr-funnel-offer-rules/rules/funnel": offerScreens,
  "scr-funnel-offer-rules/rules/version": offerScreens,
  "scr-funnel-offer-rules/rules/rules": offerScreens,
};
