import type { ControlId } from "../../types";
import { bindsControl } from "../std/M07";
import { questions } from "./reasons";

// M07 — Answer messages + answer motion. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
// The two rows left wait on files outside this slice (B/R6/full-editor-plan/run/M07/integrator-hunks.md). Contact's row
// binds itself (and drops here) as soon as the answer_motion validator accepts Stack; the car row needs its hunk plus
// a vehicle answer picker in widgets/r6/m07.ts.
const WAITING: Readonly<Record<ControlId, string>> = {
  "part-contact/animation/when-the-answer-is-wrong":
    "NEEDS: Stack in the l2 answer_motion validator (dynamic/l2/choice-look.ts ANSWER_MOTION_TYPES) so the Contact group stores K5a-10 wrong.",
  "part-car/action/message-after-an-answer/message-per-answer":
    "NEEDS: vehicle answer IDs for the per-answer message editor and validator. They currently read typed choices (dynamic/l2/after-answer.ts answerValues), and the message table needs a make / year / model answer picker.",
};

const open = Object.entries(WAITING).filter(([id]) => !bindsControl(id));

export const INLINE: Readonly<Record<ControlId, string>> = Object.fromEntries(open);

export const SHARED: Readonly<Record<ControlId, string>> = Object.fromEntries(open.map(([id]) => [id, questions]));
