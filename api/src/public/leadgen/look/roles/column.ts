// Look role "column" (draw-api v1 §5 G1 selectors; S2-R6, S0 X17): the frame's section slot — the column the screens
// sit in, right after the progress row — and, where no frame is drawn (the edit canvas opened outside a funnel, a
// funnel without a frame), the card around the questions. A card inside a frame region is left out, so a box value
// is drawn once per place.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "column", label: "Column", owner: "S2",
  elements: [
    { part: "frame", selector: '.lg-frame-region[data-frame-region="section_slot"]' },
    { part: "frame", selector: ".lg-question-card:not(.lg-frame-region .lg-question-card)" },
  ],
};
