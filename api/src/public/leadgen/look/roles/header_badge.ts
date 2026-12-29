import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "header_badge", label: "Secure badge", owner: "S5",
  elements: [{ part: "frame", selector: ".lg-frame-header-right" }],
};
