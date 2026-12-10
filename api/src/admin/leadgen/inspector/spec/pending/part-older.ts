import type { ControlId } from "../../types";
import { content } from "./reasons";

// Shared reason rows of part-older (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-older/content/still-editable-on-four-older-types/text": content,
  "part-older/content/older-types-and-what-each-holds": content,
  "part-older/content/btns-4": content,
  "part-older/action/in-the-outline": content,
};
