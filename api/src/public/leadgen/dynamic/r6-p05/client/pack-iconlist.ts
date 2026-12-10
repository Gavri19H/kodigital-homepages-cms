import type { LgDynRuntime } from "../../client/hooks";
import { iconlistPositionsCss, iconlistStyleCss } from "../iconlist-styles";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
// The server draws the cap, centring and reveal attributes (r6-p05/iconlist.ts
// serverAttrs). This pack supplies their rules and starts a reveal when its screen shows.
if (!document.getElementById("lg-p05-icon-list-style")) {
  const sheet = document.createElement("style");
  sheet.id = "lg-p05-icon-list-style";
  sheet.textContent = iconlistStyleCss + iconlistPositionsCss;
  document.head.appendChild(sheet);
}

window.__LG_DYN__.register("r6-p05-iconlist", {
  screenEnter(_index, _section, root) {
    root.querySelectorAll("[data-p05-item-reveal]").forEach(list => list.setAttribute("data-p05-reveal-active", ""));
  },
  screenLeave(index) {
    document.querySelectorAll(`[data-lg-index="${index}"] [data-p05-reveal-active]`).forEach(list => list.removeAttribute("data-p05-reveal-active"));
  },
});
