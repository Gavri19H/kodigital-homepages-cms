import type { ControlId } from "../../types";
import { theme } from "./reasons";

// Shared reason rows of part-defaults (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-defaults/shapes/corners": theme,
  "part-defaults/shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px": theme,
  "part-defaults/shapes/borders": theme,
  "part-defaults/short-messages/stays-for": theme,
};
