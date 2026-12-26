import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { revealTimes } from "../../l3/client/limit";
import { iconListCss } from "./css";
import type { IconListStyle } from "../../r6-p05/iconlist-styles";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type IconListComponent = LgComponentConfig & { dyn?: { icon_list_style?: IconListStyle; icon_list?: { ticks?: "shown" | "tick_one_one" } } };
const runtime = window.__LG_DYN__;

const sheetId = "lg-dyn-iconlist";
if (!document.getElementById(sheetId)) {
  const sheet = document.createElement("style");
  sheet.setAttribute("id", sheetId);
  sheet.textContent = iconListCss();
  document.head.appendChild(sheet);
}

function staggerTicks(root: HTMLElement, gap?: number): void {
  const id = "lg-dyn-iconlist-ticks";
  if (!document.getElementById(id)) {
    const sheet = document.createElement("style");
    sheet.setAttribute("id", id);
    sheet.setAttribute("media", "(prefers-reduced-motion: no-preference)");
    // Same visibility and theme entry animations as l2/shared/choice-look-css.ts:48–56.
    sheet.textContent = `
@keyframes lg-iconlist-tick-show{from{visibility:hidden}to{visibility:visible}}
[data-l3-icons][data-l3-icon-ticks="tick_one_one"] > .lg-text-li > :first-child:not([data-lg-motion="pending"] *) {
  animation: lg-dyn-enter var(--lg-dyn-motion-ms, 400ms) var(--lg-dyn-motion-ease, ease-out) backwards, lg-iconlist-tick-show 0s backwards;
}`;
    document.head.appendChild(sheet);
  }
  const rows = root.querySelectorAll(".lg-text-li");
  const offsets = revealTimes(rows.length, gap);
  rows.forEach((row, index) => {
    const marker = row.children[0] as SVGElement | HTMLElement;
    marker.style.animationDelay = `${offsets[index]}ms`;
  });
}

// The server draws the rows (presets.ts iconListText); the variable pack fills the values in them.
runtime.register("iconlist", {
  decorateComponent(component: IconListComponent, root) {
    const options = component.dyn?.icon_list;
    if (!options || !root.hasAttribute("data-l3-icons")) return;
    if (options.ticks === "tick_one_one") {
      // Ticks follow the list's own item gap once its items appear one by one.
      const style = component.dyn?.icon_list_style;
      staggerTicks(root, style?.gap_s ?? (style?.items_appear ? 0.3 : undefined));
    }
  },
});
