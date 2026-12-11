import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-analytics (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-analytics/views/open": funnel,
  "fn-analytics/views/period": funnel,
  "fn-analytics/views/also": funnel,
};
