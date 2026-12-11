import type { ControlId } from "../../types";
import { editor } from "./reasons";

// Shared reason rows of section-settings (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "section-settings/order-and-timing/parts-in-order-drag-here-or-in-the-outline": editor,
  "section-settings/order-and-timing/parts-appear": editor,
  "section-settings/order-and-timing/gap-between-parts": editor,
  "section-settings/order-and-timing/when-to-move-on": editor,
  "section-settings/order-and-timing/move-on-after": editor,
  "section-settings/order-and-timing/button-fills-while-it-waits-a-tap-skips-the-wait": editor,
  "section-settings/order-and-timing/when-the-visual-finishes": editor,
  "section-settings/order-and-timing/screen-timeline-read-only": editor,
  "section-settings/colours/section-colours": editor,
  "section-settings/colours/answers-per-row-on-this-section": editor,
  "section-settings/colours/gap-between-answers-on-this-section": editor,
  "section-settings/show-when/show-this-section-when": editor,
};
