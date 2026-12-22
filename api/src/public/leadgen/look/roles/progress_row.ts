// Look role "progress_row" (draw-api v1 §5 G1 selectors; S2-R6): the frame's progress region.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "progress_row", label: "Progress row", owner: "S2",
  elements: [
    { part: "frame", selector: '.lg-frame-region.lg-frame-progress[data-frame-region="progress"]' },
    { part: "frame", selector: '.lg-frame-region.lg-frame-progress[data-frame-region="progress"] [data-lg-dyn-progress] > :has(> [data-lg-dyn-seg])', only: ["place.gap"] },
  ],
};
