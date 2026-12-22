// The frame's two progress bars and the fill appended to a timed Continue by dynamic/l4/client/timing.ts.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "progress_fill", label: "Progress fill", owner: "S2",
  elements: [
    { part: "frame", selector: ".lg-progress-fill", within: "progress_row" },
    { part: "frame", selector: "[data-lg-progress-fill]", within: "progress_row" },
    { part: "part-button", selector: "[data-l4-fill]", within: "button" },
  ],
};
