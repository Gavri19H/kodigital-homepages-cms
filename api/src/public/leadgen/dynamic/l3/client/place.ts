import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";

type PlaceComponent = LgComponentConfig & {
  dyn?: { corner?: { at?: string }; steps?: { colour?: string } };
};

// R3 N-11: the container sits on the picked corner of the part above it. Both
// go into one positioned frame where the part above was; the container is
// laid over that part's corner, as the live "Goal reached" badge on the ring.
export function placeOnCorner(el: HTMLElement, at: string): void {
  const slot = el.parentElement?.classList.contains("lg-el") ? el.parentElement : el;
  const above = slot.previousElementSibling as HTMLElement | null;
  const [edge, side] = at.split("_") as [string, string];
  if (!above || !side || slot.hasAttribute("data-lg-corner")) return;
  const frame = document.createElement("div");
  frame.setAttribute("data-lg-corner-frame", "");
  frame.style.position = "relative";
  above.parentNode!.insertBefore(frame, above);
  frame.appendChild(above);
  frame.appendChild(slot);
  slot.setAttribute("data-lg-corner", at);
  Object.assign(slot.style, { position: "absolute", [edge]: "0", [side]: "0", zIndex: "1", margin: "0" });
  // R8 MINOR-4: over a picture or a visual it overlaps the corner, as live.
  // Text above keeps a safe inset as wide as the container, so the container
  // never covers the end of a full-width heading.
  if (above.querySelector(MEDIA) || !above.textContent?.trim()) return;
  const pad = side === "left" ? "paddingLeft" : "paddingRight";
  const base = window.getComputedStyle(above)[pad] || "0px";
  const inset = () => { above.style[pad] = `calc(${base} + ${slot.getBoundingClientRect().width}px)`; };
  if (typeof ResizeObserver === "function") new ResizeObserver(inset).observe(slot);
  else inset();
}

const MEDIA = "img,svg,video,canvas,picture";

// What a part draws: its picture, else its text, else its box.
function drawn(part: Element): DOMRect {
  const media = part.querySelector(MEDIA);
  if (media) return media.getBoundingClientRect();
  const range = document.createRange?.();
  if (range) {
    range.selectNodeContents(part);
    const box = range.getBoundingClientRect();
    if (box.width > 0) return box;
  }
  return part.getBoundingClientRect();
}

// An item's parts with no part inside them; the first is its marker (the step number).
function leaves(item: Element): Element[] {
  const parts = Array.from(item.querySelectorAll("[data-component-type]")).filter(part => !part.querySelector("[data-component-type]"));
  return parts.length ? parts : [item];
}

// R3 N-12: "Steps" draws a line in a theme colour from each visible item's
// marker down to the next item's marker. Lines follow every size change.
export function drawStepLines(el: HTMLElement, colour = "border"): void {
  for (const line of Array.from(el.children)) if (line.hasAttribute("data-lg-step-line")) el.removeChild(line);
  const box = el.getBoundingClientRect();
  const items = Array.from(el.children).filter(item => item.getClientRects().length > 0);
  for (let i = 0; i + 1 < items.length; i++) {
    const parts = leaves(items[i]!);
    const from = drawn(parts[0]!);
    const to = drawn(leaves(items[i + 1]!)[0]!);
    const x = from.left + from.width / 2;
    // R8 MINOR-1: the line starts below every part of the item at its x (the
    // text under a full-width number), so it never runs through text.
    let bottom = from.bottom;
    for (const part of parts.slice(1)) {
      if (!part.getClientRects().length) continue;
      const at = part.getBoundingClientRect();
      if (at.left <= x && at.right >= x && at.bottom > bottom) bottom = at.bottom;
    }
    const top = bottom - box.top;
    const height = to.top - bottom;
    if (height <= 0) continue;
    const line = document.createElement("div");
    line.setAttribute("data-lg-step-line", "");
    line.setAttribute("aria-hidden", "true");
    line.style.cssText = "position:absolute;margin:0;width:2px;pointer-events:none;" +
      `left:${x - box.left - 1}px;top:calc(${top}px + .375rem);height:calc(${height}px - .75rem);` +
      `background:var(--lg-dyn-role-${colour})`;
    el.appendChild(line);
  }
}

export const placeHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: PlaceComponent, el) {
    const dyn = comp.dyn;
    if (dyn?.corner?.at) placeOnCorner(el, dyn.corner.at);
    const steps = dyn?.steps;
    if (!steps || el.hasAttribute("data-lg-steps")) return;
    el.setAttribute("data-lg-steps", "");
    if (window.getComputedStyle(el).position === "static") el.style.position = "relative";
    const draw = () => drawStepLines(el, steps.colour);
    if (typeof ResizeObserver === "function") new ResizeObserver(draw).observe(el);
    else draw();
  },
};
