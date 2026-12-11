import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import type { ScopedVars } from "../../l1/client/fill";
import { mediaHtml, type PublicMediaItem } from "../../l2/shared/media-markup";
import { revealTimes } from "../../l3/client/limit";
import { EVENT_DYN_VARS, GLOBAL_TEXT } from "../../shared/actions";
import { iconListCss } from "./css";
import type { IconListStyle } from "../../r6-p05/iconlist-styles";

declare const window: Window & { __LG_DYN__: LgDynRuntime; [GLOBAL_TEXT]?: unknown };
type Item = { title: string; line?: string; icon?: PublicMediaItem };
type IconListComponent = LgComponentConfig & { dyn?: { icon_list_style?: IconListStyle; icon_list?: { items?: Item[]; ticks?: "shown" | "tick_one_one" } } };
const runtime = window.__LG_DYN__;
const drawn = new WeakSet<HTMLElement>();
const valueUpdates = new Set<() => void>();

const sheetId = "lg-dyn-iconlist";
if (!document.getElementById(sheetId)) {
  const sheet = document.createElement("style");
  sheet.setAttribute("id", sheetId);
  sheet.textContent = iconListCss();
  document.head.appendChild(sheet);
}

function refreshValues(): void {
  valueUpdates.forEach(update => update());
}

function appendText(parent: HTMLElement, tag: "strong" | "span", raw: string, component: IconListComponent): void {
  const field = document.createElement(tag);
  parent.appendChild(field);
  field.textContent = raw;
  // If L1 boots later, its ordinary text decorator binds these nodes (l1/client/pack.ts:161).
  // If it already visited the list, use the same formatText hook for newly drawn fields.
  if (!raw.includes("{{") || !window[GLOBAL_TEXT]) return;
  const update = () => {
    const vars = runtime.vars as ScopedVars;
    const previous = vars.at;
    vars.at = field;
    try {
      const text = runtime.c("formatText", raw, component) ?? raw;
      if (field.textContent !== text) field.textContent = text;
    } finally {
      vars.at = previous;
    }
  };
  if (!valueUpdates.size) window.addEventListener(EVENT_DYN_VARS, refreshValues);
  valueUpdates.add(update);
  update();
}

function drawItems(component: IconListComponent, root: HTMLElement, items: Item[]): void {
  const template = root.querySelector<HTMLElement>(".lg-text-li");
  const tick = template?.children[0];
  if (!template || !tick || drawn.has(root)) return;
  // iconListText (presets.ts:5012) supplies the row spacing and the theme's fallback SVG.
  root.textContent = "";
  for (const item of items) {
    const row = template.cloneNode(false) as HTMLElement;
    const media = item.icon && mediaHtml(item.icon, "s");
    if (media) row.innerHTML = media;
    else row.appendChild(tick.cloneNode(true));
    const copy = document.createElement("span");
    copy.style.overflowWrap = "anywhere";
    row.appendChild(copy);
    root.appendChild(row);
    appendText(copy, "strong", item.title, component);
    if (item.line) {
      copy.appendChild(document.createElement("br"));
      appendText(copy, "span", item.line, component);
    }
  }
  drawn.add(root);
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

runtime.register("iconlist", {
  decorateComponent(component: IconListComponent, root) {
    const options = component.dyn?.icon_list;
    if (!options || !root.hasAttribute("data-l3-icons")) return;
    if (options.items?.length) drawItems(component, root, options.items);
    if (options.ticks === "tick_one_one") {
      // Ticks follow the list's own item gap once its items appear one by one.
      const style = component.dyn?.icon_list_style;
      staggerTicks(root, style?.gap_s ?? (style?.items_appear ? 0.3 : undefined));
    }
  },
  screenEnter: refreshValues,
});
