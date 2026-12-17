// Look role "column" (draw-api v1 §5 G1 selectors; S2-R6): the frame's section column and the card around the
// questions. The card is also the column element of the editor canvas, which draws the section without the frame.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "column", label: "Column", owner: "S2",
  elements: [
    { part: "frame", selector: '.lg-frame-region[data-frame-region="section_slot"] > main.lg-content' },
    { part: "frame", selector: ".lg-question-card" },
  ],
};
