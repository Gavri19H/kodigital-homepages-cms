import type { ControlId } from "../../types";

// Shared reason rows of part-divider (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-divider/content/word-in-the-middle-of-the-line": "NEEDS: L6a-17 / K6a-14 in the divider_look validator.",
  "part-divider/style/line": "NEEDS: L6a-17 / K6a-15 in the divider_look validator.",
  "part-divider/style/line-width": "NEEDS: L6a-17 / K6a-16 in the divider_look validator.",
  "part-divider/style/line-colour": "NEEDS: L6a-16 / K6a-17 in the divider_look validator.",
};
