import type { ControlId } from "../../types";
import { offerScreens } from "./reasons";

// Shared reason rows of scr-offers-list (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "scr-offers-list/content/find-an-offer": offerScreens,
  "scr-offers-list/content/show-today-s-status-and-type-filters-as-chips": offerScreens,
  "scr-offers-list/content/create": offerScreens,
  "scr-offers-list/content/columns": offerScreens,
};
