// Look role "header_logo": the logo in the header, picture or text (designs/frame.ts renderHeaderRegion).
// Its values are written back into the frame's settings, so the sheet has no element to draw.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "header_logo", label: "Header logo", owner: "S5",
  elements: [],
};
