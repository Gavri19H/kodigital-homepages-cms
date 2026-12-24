// Look role "list_icon": the icon in front of an icon list's line (part-iconlist, TextBlock + props.dyn.icon_list).
// - the tick `svg` and an item's own icon `.lg-l2-media`, direct children of the line (presets.ts iconListText);
// - the tick, dot or number the marker setting draws as the line's ::before (dynamic/r6-p05/iconlist-styles.ts).
// The old Icon size and Icon colour reach exactly these three (dynamic/iconlist/client/css.ts and iconlist-styles.ts), an
// icon's size as a factor of the line's text. css.ts turns them into the tick's width and stroke (tickDrawing).
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "list_icon", label: "List icon", owner: "S3",
  elements: [
    { part: "part-iconlist", selector: ".lg-text-list > .lg-text-li > svg" },
    { part: "part-iconlist", selector: ".lg-text-list > .lg-text-li > .lg-l2-media" },
    { part: "part-iconlist", selector: ".lg-text-list[data-p05-marker] > .lg-text-li", pseudo: "::before" },
  ],
};
