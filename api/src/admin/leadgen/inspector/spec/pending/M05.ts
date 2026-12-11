import type { ControlId } from "../../types";

// M05 — Custom width, pull-up, width in its row. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  // FULL-INT: every row is bound (engine.ts H1; the Timer conformance sample carries a timer_id, P12 hunk 2a).
};

export const SHARED: Readonly<Record<ControlId, string>> = {
};
