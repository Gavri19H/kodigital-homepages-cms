import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-publish (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-publish/sites/insurissimo-com": funnel,
  "fn-publish/sites/address": funnel,
  "fn-publish/sites/visitors-open": funnel,
  "fn-publish/sites/btns-4": funnel,
  "fn-publish/per-site/analytics-id-for-this-funnel-on-this-site": funnel,
  "fn-publish/per-site/branding-read-from-the-site": funnel,
  "fn-publish/per-site/btns-5": funnel,
  "fn-publish/live-funnel/then": funnel,
  "fn-publish/status/check": funnel,
  "fn-publish/status/funnel-status": funnel,
};
