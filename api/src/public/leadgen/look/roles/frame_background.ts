// CR-S5-7: renderBackgroundRegion draws a separate layer over the page root.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "frame_background", label: "Page background", owner: "S5",
  elements: [{ part: "frame", selector: ".lg-frame-background" }],
};
