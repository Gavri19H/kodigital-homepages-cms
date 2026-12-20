// Look role "slot" (draw-api v2 §12): the part's placement wrapper (.lg-el). Stub: S2 adds its element in the slice
// that draws place.row / size.basis / place.offset_*. Example of a filled role: ./_template.ts.
import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "slot", label: "Part slot", owner: "S2", elements: [] };
