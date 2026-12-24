// Look role "header_badge": the secure badge below the logo (designs/frame.ts renderHeaderRegion).
// Its values are written back into the frame's settings, so the sheet has no element to draw.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "header_badge", label: "Secure badge", owner: "S5",
  elements: [],
};
