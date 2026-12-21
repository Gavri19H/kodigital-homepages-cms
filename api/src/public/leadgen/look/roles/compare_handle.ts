// Look role "compare_handle" (CR-S2-33). S5 owns this file from merge and fills its elements with its map rows.
// See ./_template.ts for a filled role.
import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "compare_handle", label: "Compare handle", owner: "S5", elements: [] };
