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
}

// An item's marker is its first part with no part inside it (the step number).
function marker(item: Element): Element {
  return Array.from(item.querySelectorAll("[data-component-type]"))
    .find(part => !part.querySelector("[data-component-type]")) ?? item;
}

// R3 N-12: "Steps" draws a line in a theme colour from each visible item's
// marker down to the next item's marker. Lines follow every size change.
export function drawStepLines(el: HTMLElement, colour = "border"): void {
  for (const line of Array.from(el.children)) if (line.hasAttribute("data-lg-step-line")) el.removeChild(line);
  const box = el.getBoundingClientRect();
  const items = Array.from(el.children).filter(item => item.getClientRects().length > 0);
  for (let i = 0; i + 1 < items.length; i++) {
    const from = marker(items[i]!).getBoundingClientRect();
    const to = marker(items[i + 1]!).getBoundingClientRect();
    const top = from.bottom - box.top;
    const height = to.top - from.bottom;
    if (height <= 0) continue;
    const line = document.createElement("div");
    line.setAttribute("data-lg-step-line", "");
    line.setAttribute("aria-hidden", "true");
    line.style.cssText = "position:absolute;margin:0;width:2px;pointer-events:none;" +
      `left:${from.left + from.width / 2 - box.left - 1}px;top:calc(${top}px + .375rem);height:calc(${height}px - .75rem);` +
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
