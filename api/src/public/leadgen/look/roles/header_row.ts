// Look role "header_row" (draw-api v1 §5). Stub: S5 fills its elements after G1. Example of a filled role: ./_template.ts.
import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "header_row", label: "Header row", owner: "S5", elements: [{ part: "frame", selector: ".lg-frame-region.lg-frame-header" }] };
