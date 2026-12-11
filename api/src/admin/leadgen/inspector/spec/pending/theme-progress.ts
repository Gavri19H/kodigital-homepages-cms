import type { ControlId } from "../../types";
import { theme } from "./reasons";

// Shared reason rows of theme-progress (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "theme-progress/style/style": theme,
  "theme-progress/style/marker-icon-on-track": theme,
  "theme-progress/style/marker-image": theme,
  "theme-progress/style/fills-by": theme,
  "theme-progress/style/hide-on-screens-that-are-in-no-step": theme,
  "theme-progress/style/count-the-current-screen-as-done": theme,
  "theme-progress/look/colour": theme,
  "theme-progress/look/track-same-colour-as-chart-colours-track": theme,
  "theme-progress/look/show-the-label-e-g-step-2-of-5": theme,
  "theme-progress/look/alignment": theme,
  "theme-progress/look/position": theme,
  "theme-progress/look/position-on-phones": theme,
  "theme-progress/look/thickness": theme,
  "theme-progress/look/width": theme,
  "theme-progress/look/stays-on-top-while-scrolling": theme,
};
