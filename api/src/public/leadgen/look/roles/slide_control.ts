import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "slide_control", label: "Slide control", owner: "S5", elements: [
  { part: "part-slides", selector: "[data-lg-slide-nav]" },
] };
