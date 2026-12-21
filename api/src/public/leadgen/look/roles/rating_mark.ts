// Look role "rating_mark" (CR-S2-33). S3 owns this file from merge and fills its elements with its map rows.
// See ./_template.ts for a filled role.
import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "rating_mark", label: "Rating mark", owner: "S3", elements: [] };
