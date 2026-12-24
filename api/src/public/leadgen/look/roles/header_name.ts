// Look role "header_name": the brand name beside the logo (designs/frame.ts renderHeaderBrandName).
// Its values are written back into the frame's settings, so the sheet has no element to draw.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "header_name", label: "Brand name", owner: "S5",
  elements: [],
};
