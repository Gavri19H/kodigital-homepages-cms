import type { ControlId } from "../../types";

// Shared reason rows of part-beforeafter (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-beforeafter/content/values-from-answers/btns-1": "NEEDS: L3-09 actions for the active comparison text and its variable format.",
  "part-beforeafter/content/values-from-answers/values-used": "NEEDS: a values widget for props.dyn.compare.spans. The part values widget edits props.dyn.vars.",
  "part-beforeafter/content/rows-under-the-pictures": "NEEDS: L4-03b / K6a-09 for rows with Label, Left, Right and Shown as.",
};
