// Look role "review_byline" (CR-S2-33). S4 owns this file from merge and fills its elements with its map rows.
// See ./_template.ts for a filled role.
import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "review_byline", label: "Review byline", owner: "S4", elements: [] };
