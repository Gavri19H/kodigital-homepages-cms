import type { ControlId } from "../../types";
import { button } from "./reasons";

// M03 — Side by side with the next part. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  "part-button/style/more-style/side-by-side-with-the-next-part":
    "Section validation rejects layout.row on a ContinueButton. Pairing also edits its neighbour.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-button/style/more-style/side-by-side-with-the-next-part": button,
};
