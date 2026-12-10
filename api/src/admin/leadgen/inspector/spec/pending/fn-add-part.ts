import type { ControlId } from "../../types";
import { editor } from "./reasons";

// Shared reason rows of fn-add-part (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-add-part/search/search-parts": editor,
  "fn-add-part/search/found": editor,
  "fn-add-part/search/groups-open": editor,
  "fn-add-part/recent/recent-parts-this-editor": editor,
  "fn-add-part/from-the-library/search-sections": editor,
  "fn-add-part/from-the-library/vertical": editor,
  "fn-add-part/from-the-library/sections": editor,
  "fn-add-part/from-the-library/pop-up-sections-their-own-group": editor,
  "fn-add-part/from-the-library/add-it-as": editor,
  "fn-add-part/where-it-goes/new-part-lands": editor,
  "fn-add-part/where-it-goes/starters-that-add-several-parts": editor,
};
