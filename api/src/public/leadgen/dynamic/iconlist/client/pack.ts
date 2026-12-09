import { FUNNEL_TOKEN_ROLES } from "../../../designs/theme";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { mediaHtml, type PublicMediaItem } from "../../l2/shared/media-markup";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type IconListComponent = LgComponentConfig & { dyn?: { icon_list?: { items?: { icon?: PublicMediaItem }[] } } };

const list = "[data-l3-icons]";
const mediaBox = `${list} > .lg-text-li > .lg-l2-media`;
const sheetId = "lg-dyn-iconlist";
if (!document.getElementById(sheetId)) {
  const sheet = document.createElement("style");
  sheet.setAttribute("id", sheetId);
  const colours = FUNNEL_TOKEN_ROLES.map(role =>
    `${list}[data-l3-icon-colour=${role}]{--lg-list-icon-colour:var(--lg-dyn-role-${role},var(--lg-role-${role},currentColor))}`,
  ).join("");
  sheet.textContent = colours + `
${list}[data-l3-icon-size=small]{--lg-list-icon-size:.75em}
${list}[data-l3-icon-size=medium]{--lg-list-icon-size:1em}
${list}[data-l3-icon-size=large]{--lg-list-icon-size:1.5em}
${list}[data-l3-icon-colour] > .lg-text-li > svg{stroke:var(--lg-list-icon-colour)}
${list}[data-l3-icon-size] > .lg-text-li > svg{width:var(--lg-list-icon-size);height:var(--lg-list-icon-size)}
${mediaBox}{display:inline-flex;align-self:center;align-items:center;justify-content:center;flex:none;line-height:1;
  font-size:var(--lg-list-icon-size,1em);width:1em;height:1em;
  color:var(--lg-list-icon-colour,var(--lg-dyn-role-success,var(--lg-role-success,currentColor)))}
${mediaBox} > svg,${mediaBox} > img{display:block;width:100%;height:100%;object-fit:contain}`;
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
