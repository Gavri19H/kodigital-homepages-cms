// Look role "progress_row" (draw-api v1 §5 G1 selectors; S2-R6): the frame's progress region.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "progress_row", label: "Progress row", owner: "S2",
  elements: [{ part: "frame", selector: '.lg-frame-region.lg-frame-progress[data-frame-region="progress"]' }],
  // The frame keeps this class on the row only while it sticks (designs/frame.ts renderProgressRegion, dynamic/l3/client/stick.ts).
  states: { stuck: "&.lg-frame-progress--sticky" },
  // The class says "Keep on top is on"; stick.ts marks the row while it really is held there.
  stuckNow: "[data-lg-stick-now]",
};
