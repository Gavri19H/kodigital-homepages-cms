import type { ControlId } from "../../types";
import { offerParts } from "./reasons";

// Shared reason rows of part-create-account (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-create-account/content/messages-6/messages": offerParts,
  "part-create-account/action/saves-to": offerParts,
  "part-create-account/action/wait-at-most": offerParts,
  "part-create-account/action/email-already-has-an-account": offerParts,
};
