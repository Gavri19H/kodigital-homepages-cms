import type { RoleDef } from "../roles";

// renderImageElement emits a separate region for each placed image.
export const role: RoleDef = {
  id: "frame_image", label: "Frame image", owner: "S5",
  elements: [{ part: "frame", selector: ".lg-frame-region.lg-frame-image" }],
};
