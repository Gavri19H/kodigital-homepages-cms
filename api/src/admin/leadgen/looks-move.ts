// Owner: S9 (draw-api v1 §10 CR-S9-1, lane "looks-move"); a stub that registers nothing until S9 replaces it.
// S9-m4: the compare and move routes of "Move to the new engine" (looks-move/route.ts); S9-m1: the older-engine notice
// at the top of the look panel (looks-move/panel.ts).
import { registerLookPanelMount } from "./look-panel/panel";
import { registerDynAdminRoute } from "../../public/leadgen/dynamic/registry";
import { looksMovePanelMount } from "./looks-move/panel";
import { looksMoveRoutes } from "./looks-move/route";

// The panel's mount list has no reset and refuses a key twice, while the route registry is reset in tests and
// registered again: the mount is added once per process.
let mounted = false;

export function register(): void {
  for (const route of looksMoveRoutes) registerDynAdminRoute(route);
  if (!mounted) { registerLookPanelMount(looksMovePanelMount); mounted = true; }
}
