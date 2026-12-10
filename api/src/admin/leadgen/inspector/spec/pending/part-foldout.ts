import type { ControlId } from "../../types";

// Shared reason rows of part-foldout (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-foldout/style/title-size": "NEEDS: a stored fold-out title size.",
  "part-foldout/style/line-colour": "NEEDS: a stored fold-out line colour.",
};
