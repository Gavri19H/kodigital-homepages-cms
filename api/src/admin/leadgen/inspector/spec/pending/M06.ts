import type { ControlId } from "../../types";

// M06 — After-answer destinations. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
// M06 binds all 35 rows through spec/std/M06.ts (r6-m06 picker widget), so none is pending.
export const INLINE: Readonly<Record<ControlId, string>> = {};

export const SHARED: Readonly<Record<ControlId, string>> = {};
