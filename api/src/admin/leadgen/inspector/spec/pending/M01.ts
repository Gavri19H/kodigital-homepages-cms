import type { ControlId } from "../../types";

// M01 — Saved looks. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
// M01 binds all 42 Saved looks controls through spec/std/M01.ts (widget r6-m01): no row is left.
export const INLINE: Readonly<Record<ControlId, string>> = {};

export const SHARED: Readonly<Record<ControlId, string>> = {};
