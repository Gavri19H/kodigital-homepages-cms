import type { ControlId } from "../../types";
import { engine } from "./reasons";

// Shared reason rows of existing-funnels (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "existing-funnels/when-it-opens/show-where-each-setting-comes-from-theme-template-or-the-par": engine,
  "existing-funnels/protected/locked-on-live-sections": engine,
  "existing-funnels/protected/btns-2": engine,
  "existing-funnels/protected/asks-first": engine,
  "existing-funnels/when-you-save/changes-waiting-to-save": engine,
};
