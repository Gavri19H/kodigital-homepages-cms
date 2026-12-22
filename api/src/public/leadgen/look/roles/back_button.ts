// CR-S5-7: renderBackRegion wraps the frame control at every position. HeaderBar also uses .lg-back.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "back_button", label: "Back button", owner: "S5",
  elements: [{ part: "frame", selector: ".lg-frame-back .lg-back" }],
};
