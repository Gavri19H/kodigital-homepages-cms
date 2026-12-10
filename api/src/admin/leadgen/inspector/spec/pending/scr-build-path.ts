import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-build-path (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-build-path/steps/the-order": offerScreens,
  "scr-build-path/checklist/build-checklist-in-the-funnel-editor-s-top-bar-reads-the-pub": offerScreens,
  "scr-build-path/checklist/checklist-buttons": offerScreens,
};
