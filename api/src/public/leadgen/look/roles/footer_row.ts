import type { RoleDef } from "../roles";

// Both footer renderers use the same band. The indexed reader selects individual blocks.
export const role: RoleDef = {
  id: "footer_row", label: "Footer row", owner: "S5",
  elements: [{ part: "frame", selector: ".lg-frame-region.lg-frame-footer" }],
};
