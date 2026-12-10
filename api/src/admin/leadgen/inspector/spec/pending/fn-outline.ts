import type { ControlId } from "../../types";
import { editor } from "./reasons";

// Shared reason rows of fn-outline (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-outline/part/name-in-the-outline": editor,
  "fn-outline/part/arrange": editor,
  "fn-outline/part/group-as": editor,
  "fn-outline/part/history": editor,
  "fn-outline/part/next-part-goes": editor,
  "fn-outline/part/hidden-on-this-screen-its-text-is-kept": editor,
  "fn-outline/screen/screen-name": editor,
  "fn-outline/screen/screen": editor,
  "fn-outline/section/section-name": editor,
  "fn-outline/section/activity": editor,
  "fn-outline/section/vertical": editor,
  "fn-outline/section/used-in-same-usage-data-as-today-s-used-in-n-quotes": editor,
  "fn-outline/section/save": editor,
  "fn-outline/keys/keyboard": editor,
  "fn-outline/kept-parts/read-only-types": editor,
  "fn-outline/kept-parts/btns-3": editor,
};
