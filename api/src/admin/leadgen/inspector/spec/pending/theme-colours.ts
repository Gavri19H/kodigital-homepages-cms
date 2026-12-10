import type { ControlId } from "../../types";
import { theme } from "./reasons";

// Shared reason rows of theme-colours (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "theme-colours/readable/brand-as-link-text-is-hard-to-read-on-the-page-suggested-ff6": theme,
  "theme-colours/readable/warn-me-while-i-pick-a-colour-same-check-as-the-publish-chec": theme,
};
