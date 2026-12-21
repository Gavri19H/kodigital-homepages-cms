// Look role "rating_avatar" (CR-S2-33). S3 owns this file from merge and fills its elements with its map rows.
// See ./_template.ts for a filled role.
import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "rating_avatar", label: "Rating avatar", owner: "S3", elements: [] };
