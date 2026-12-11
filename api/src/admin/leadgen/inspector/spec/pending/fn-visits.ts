import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-visits (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-visits/progress/remember-progress": funnel,
  "fn-visits/progress/keep-progress-for": funnel,
  "fn-visits/links-to-a-screen/screen": funnel,
  "fn-visits/links-to-a-screen/who-can-open-it": funnel,
  "fn-visits/links-to-a-screen/link-per-active-site": funnel,
  "fn-visits/links-to-a-screen/btns-4": funnel,
  "fn-visits/from-the-link/answers-from-the-link": funnel,
  "fn-visits/from-the-link/keep-ad-details-for-90-days": funnel,
  "fn-visits/from-the-link/extra-click-id-names": funnel,
  "fn-visits/from-the-link/apply-codes-from-the-link-promo-coupon-ref": funnel,
};
