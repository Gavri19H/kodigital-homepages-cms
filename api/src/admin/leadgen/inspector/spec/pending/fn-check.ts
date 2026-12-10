import type { ControlId } from "../../types";
import { engine } from "./reasons";

// Shared reason rows of fn-check (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-check/blocks/publishing-is-blocked-by": engine,
  "fn-check/blocks/payment-checks": engine,
  "fn-check/warnings/shown-but-publishing-is-allowed": engine,
  "fn-check/warnings/also-warned": engine,
  "fn-check/live-funnels/also-shown-before-publishing-a-live-funnel": engine,
  "fn-check/live-funnels/fix-one-click": engine,
};
