import type { ControlId } from "../../types";
import { bindsControl } from "../std/M07";
import { questions } from "./reasons";

// M07 — Answer messages + answer motion. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
// FULL-INT: both former rows are bound (M07 hunks H1/H2 applied; the car message table has its vehicle answer picker).
const WAITING: Readonly<Record<ControlId, string>> = {
};

const open = Object.entries(WAITING).filter(([id]) => !bindsControl(id));

export const INLINE: Readonly<Record<ControlId, string>> = Object.fromEntries(open);

export const SHARED: Readonly<Record<ControlId, string>> = Object.fromEntries(open.map(([id]) => [id, questions]));
