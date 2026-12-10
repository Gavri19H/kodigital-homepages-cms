import type { ControlId } from "../../types";
import { theme } from "./reasons";

// Shared reason rows of theme-frame (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "theme-frame/footer/selected-block-logo/link": theme,
  "theme-frame/footer/social-links-block-uses": theme,
};
