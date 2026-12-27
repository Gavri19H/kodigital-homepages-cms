// T127 rows 1 and 2 for the elements of Layout: each setting of the version before stands once, here or in Settings.
import { rowOne, rowTwo } from "./helpers/dyn-t127-rows";
rowOne(["Background", "Logo", "Phone / URL", "Disclosure", "Free text", "Brand logos", "Images", "Back button", "Progress", "Footer", "Redirect"]);
rowTwo("Buttons and free text", ["Layout Phone / URL", "Layout Free text", "Settings Page frame / Buttons"]);
rowTwo("Disclosure", ["Layout Disclosure", "Settings Page frame / Disclosure"]);
rowTwo("Logos and images", ["Layout Brand logos", "Layout Images", "Settings Page frame / Logos"]);
rowTwo("Footer", ["Layout Footer", "Settings Page frame / Footer"]);
rowTwo("Redirect", ["Layout Redirect", "Settings Page frame / Redirect"]);
