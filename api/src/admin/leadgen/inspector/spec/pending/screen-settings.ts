import type { ControlId } from "../../types";
import { editor } from "./reasons";

// Shared reason rows of screen-settings (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "screen-settings/look/header": editor,
  "screen-settings/look/logo": editor,
  "screen-settings/look/counter": editor,
  "screen-settings/look/progress": editor,
  "screen-settings/look/count-this-screen-in-the-progress-same-as-this-screen-being-": editor,
  "screen-settings/look/background": editor,
  "screen-settings/look/keep-on-top-while-scrolling-this-screen-overrides-the-funnel": editor,
  "screen-settings/look/show-as": editor,
  "screen-settings/flow/show-this-screen-only-when": editor,
  "screen-settings/flow/back": editor,
  "screen-settings/flow/chosen-screen": editor,
  "screen-settings/flow/name-in-reports": editor,
  "screen-settings/flow/address-name": editor,
  "screen-settings/flow/the-quiz-ends-after-this-screen": editor,
};
