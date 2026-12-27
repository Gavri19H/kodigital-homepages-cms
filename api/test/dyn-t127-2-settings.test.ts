// T127 rows 1 and 2 for the groups of Settings: the fresh group ends in sight, and each setting of the version before stands once.
import { rowOneGroups, rowTwo } from "./helpers/dyn-t127-rows";
rowOneGroups();
rowTwo("Background and Back button", ["Layout Background", "Layout Back button", "Settings Page frame / Background"]);
rowTwo("Header and logo", ["Layout Logo", "Settings Header and logo / Header", "Settings Header and logo / Extras"]);
rowTwo("Progress", ["Layout Progress", "Settings Progress / Style", "Settings Progress / Look"]);
