import type { ControlId } from "../../types";

// Shared reason rows of part-sticky (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-sticky/style/leave-room-so-nothing-is-covered-footer-last-part-phone-edge": "NEEDS: L6a-28 (K6a-31).",
};
