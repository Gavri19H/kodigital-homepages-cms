import type { ControlId } from "../../types";

// M08 — Finish actions + Event-plan / routing links. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
// All 17 part controls are bound through spec/std/M08.ts; no rows remain.
export const INLINE: Readonly<Record<ControlId, string>> = {};

export const SHARED: Readonly<Record<ControlId, string>> = {};
