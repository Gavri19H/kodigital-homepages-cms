import type { ControlId } from "../../types";
import { editor } from "./reasons";

// Shared reason rows of fn-library (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-library/find/search": editor,
  "fn-library/find/activity": editor,
  "fn-library/find/vertical": editor,
  "fn-library/find/status": editor,
  "fn-library/find/numbers-for": editor,
  "fn-library/find/from-to-custom-dates-utc": editor,
  "fn-library/find/btns-8": editor,
  "fn-library/find/used": editor,
  "fn-library/find/kind": editor,
  "fn-library/row/actions": editor,
  "fn-library/row/usage-business-start-date": editor,
  "fn-library/copy-into-a-funnel/funnel": editor,
  "fn-library/copy-into-a-funnel/put-it": editor,
  "fn-library/copy-into-a-funnel/add-it-as": editor,
  "fn-library/new-section/section-name": editor,
  "fn-library/new-section/activity": editor,
  "fn-library/new-section/btns-3": editor,
  "fn-library/new-section/vertical": editor,
  "fn-library/new-section/btns-5": editor,
};
