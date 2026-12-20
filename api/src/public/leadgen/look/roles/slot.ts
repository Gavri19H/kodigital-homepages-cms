// Look role "slot" (draw-api v2 §12). All component parts share the placement
// renderer. The Button also uses it, including when deferred below the unit.
import { PART_LOOK_TYPES } from "../../dynamic/r6-m02/looks";
import type { RoleDef } from "../roles";

const parts = new Set([...Object.values(PART_LOOK_TYPES), "part-button"]);

export const role: RoleDef = {
  id: "slot", label: "Part slot", owner: "S2",
  elements: [...parts].map(part => ({ part, selector: ".lg-el" })),
};
