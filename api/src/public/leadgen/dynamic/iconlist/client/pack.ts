import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { mediaHtml, type PublicMediaItem } from "../../l2/shared/media-markup";
import { iconListCss } from "./css";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type IconListComponent = LgComponentConfig & { dyn?: { icon_list?: { items?: { icon?: PublicMediaItem }[] } } };

const sheetId = "lg-dyn-iconlist";
if (!document.getElementById(sheetId)) {
  const sheet = document.createElement("style");
  sheet.setAttribute("id", sheetId);
  sheet.textContent = iconListCss();
  document.head.appendChild(sheet);
}

window.__LG_DYN__.register("iconlist", {
  decorateComponent(component: IconListComponent, root) {
    const items = component.dyn?.icon_list?.items;
    if (!items || !root.hasAttribute("data-l3-icons")) return;
    root.querySelectorAll(".lg-text-li").forEach((row, index) => {
      const icon = items[index]?.icon;
      const tick = row.children[0];
      if (!icon || tick?.tagName.toLowerCase() !== "svg") return;
      // mediaHtml escapes text and URLs. Only a server-selected catalogue entry supplies SVG.
      const html = mediaHtml(icon, "s");
      if (html) tick.outerHTML = html;
    });
  },
});
