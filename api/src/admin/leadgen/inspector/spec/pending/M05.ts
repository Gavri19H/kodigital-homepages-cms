import type { ControlId } from "../../types";
import { motion, offerParts } from "./reasons";

// M05 — Custom width, pull-up, width in its row. Reason rows of this mechanism's pending controls, moved by S0 from the part specs
// (INLINE: was the spec's pendingReasons) and from spec/pending.ts (SHARED: was PENDING_CONTROLS). The part
// specs and pending.ts merge them back per entry. Binding a control deletes its row in BOTH maps, same commit.
export const INLINE: Readonly<Record<ControlId, string>> = {
  // Pull-up on these six: the r6-m05 lane makes l3's pull_up group accept them (dynamic/r6-m05/index.ts) and
  // spec/std/M05.ts binds them, but engine.ts std() binds the containers-only standard form first and the part specs
  // drop it. Needs engine.ts hunk H1 (B/R6/full-editor-plan/run/M05/integrator-hunks.md); H5 then deletes five rows.
  // Timer (both rows) also needs the Timer spec to keep existing: placement keys and a Timer conformance sample
  // with a timer_id (L1-G4-11).
  "part-rating/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: engine.ts hunk H1. std() binds the containers-only standard pull-up form before the M05 hook.",
  "part-timer/style/more-placement/width-in-its-row":
    "NEEDS: L1-G4-11. The Timer conformance sample needs a picked timer_id. Its registered library tile supplies empty props.",
  "part-timer/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: L1-G4-11 and engine.ts H1. The Timer spec drops existing: keys because the Timer conformance sample has no timer_id.",
  "part-in-page-progress/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: engine.ts hunk H1. std() binds the containers-only standard pull-up form before the M05 hook.",
  "part-plan-stages/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: engine.ts hunk H1. std() binds the containers-only standard pull-up form before the M05 hook.",
  "part-story/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: engine.ts hunk H1. std() binds the containers-only standard pull-up form before the M05 hook.",
  "part-get-app/style/more-placement/pull-up-over-the-part-above":
    "NEEDS: engine.ts hunk H1. std() binds the containers-only standard pull-up form before the M05 hook.",
};

export const SHARED: Readonly<Record<ControlId, string>> = {
  "part-rating/style/more-placement/pull-up-over-the-part-above": motion,
  "part-timer/style/more-placement/width-in-its-row": motion,
  "part-timer/style/more-placement/pull-up-over-the-part-above": motion,
  "part-in-page-progress/style/more-placement/pull-up-over-the-part-above": motion,
  "part-plan-stages/style/more-placement/pull-up-over-the-part-above": motion,
  "part-story/style/more-placement/pull-up-over-the-part-above": motion,
  "part-get-app/style/more-placement/pull-up-over-the-part-above": offerParts,
};
