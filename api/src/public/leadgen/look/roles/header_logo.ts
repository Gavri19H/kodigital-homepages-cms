import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "header_logo", label: "Header logo", owner: "S5",
  elements: [{ part: "frame", selector: "[data-frame-region=\"logo\"]" }],
};
