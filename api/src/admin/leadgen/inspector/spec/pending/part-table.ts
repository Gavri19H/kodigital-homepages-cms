import type { ControlId } from "../../types";

// Shared reason rows of part-table (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-table/content/values-from-answers": "NEEDS: L1-G4-22 / K6b-15. The values picker must edit the selected cell's spans. The part values widget owns props.dyn.vars.",
  "part-table/style/last-column": "NEEDS: a theme-role picker for the K6b-41 choice Bold, in a theme colour.",
};
