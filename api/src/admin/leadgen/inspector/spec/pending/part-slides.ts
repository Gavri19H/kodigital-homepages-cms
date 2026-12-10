import type { ControlId } from "../../types";

// Shared reason rows of part-slides (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-slides/style/space-between-slides": "NEEDS: L6a-27 (K6a-22).",
  "part-slides/style/dot-and-tab-colour": "NEEDS: L6a-27 (K6a-23).",
  "part-slides/animation/slides-move": "NEEDS: L1-G4-21. Changing to continuous scroll must clear incompatible stepped settings.",
  "part-slides/animation/time-for-one-full-round-continuous-scroll": "NEEDS: a SCROLL_TIMES picker for continuous slides. A free number can invalidate the mode.",
  "part-slides/animation/time-on-each-slide-optional": "NEEDS: L1-G4-22. The list widget edits text. Slide times require picked numbers.",
  "part-slides/animation/pause-while-touched": "NEEDS: L6a-27 (K6a-24).",
  "part-slides/action/when-the-slides-finish": "NEEDS: a stored completion action for this slide deck.",
  "part-slides/animation/slide-change-takes": "NEEDS: a conformance sample with a picked slide change (transition_s requires transition).",
};
