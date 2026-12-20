// Look role "header_counter" (CR-S2-33). S5 owns this file from merge and fills its elements with its map rows.
// See ./_template.ts for a filled role.
import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "header_counter", label: "Header counter", owner: "S5", elements: [] };
