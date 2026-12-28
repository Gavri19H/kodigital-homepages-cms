// Look role "slot" (draw-api v2 §12). All component parts share the placement
// renderer. The Button also uses it, including when deferred below the unit.
import { PART_LOOK_TYPES } from "../../dynamic/r6-m02/looks";
import type { RoleDef } from "../roles";

const parts = new Set([...Object.values(PART_LOOK_TYPES), "part-button"]);

export const role: RoleDef = {
  id: "slot", label: "Place on page", owner: "S2",
  elements: [
    ...Array.from(parts, part => ({ part, selector: ".lg-el" })),
    // Only height reaches the hydration root inside the placement wrapper (r6-m04/height.ts).
    { part: "part-slider", selector: ".lg-range", only: ["size.height"] },
    { part: "part-story", selector: '[data-lg-dyn="Story"]', only: ["size.height"] },
  ],
};
