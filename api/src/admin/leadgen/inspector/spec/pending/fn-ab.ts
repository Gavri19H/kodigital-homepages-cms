import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-ab (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-ab/split/share-per-version": funnel,
  "fn-ab/split/btns-3": funnel,
  "fn-ab/test/btns-1": funnel,
  "fn-ab/test/status": funnel,
  "fn-ab/test/test": funnel,
  "fn-ab/test/version-b-uses-theme": funnel,
  "fn-ab/test/version-b-uses-page-frame": funnel,
  "fn-ab/who-gets-what/sample-visit-id": funnel,
  "fn-ab/who-gets-what/btns-2": funnel,
  "fn-ab/who-gets-what/result": funnel,
  "fn-ab/names/version-names-in-reports": funnel,
};
