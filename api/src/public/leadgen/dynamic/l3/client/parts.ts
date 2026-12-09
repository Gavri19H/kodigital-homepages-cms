import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { countUpHooks } from "./count-up";
import { mediaHooks } from "./media";

export { countUpIsOn } from "./count-up";

// "Shorten long text with More / Less". Characters: the first N characters,
// then "... more" inside the text; "less" follows the full text. Lines: the
// text is clamped to N lines and a More / Less button follows it, shown only
// when the text is longer. Each screen visit starts shortened.
type Clamp = { max: number; unit?: "characters"; more?: string; less?: string };
type ClampComponent = LgComponentConfig & { dyn?: { clamp?: Clamp } };
const clamps = new Map<HTMLElement, { clamp: Clamp; visit?: { index: number; leave(): void } }>();
const LINES = ["display", "-webkit-box", "-webkit-box-orient", "vertical", "overflow", "hidden"];

function enterClamp(el: HTMLElement, { max, unit, more = "more", less = "less" }: Clamp): () => void {
  const button = document.createElement("button");
  button.type = "button";
  button.style.cssText = "background:none;border:0;padding:0;font:inherit;font-weight:600;color:inherit;cursor:pointer";
  let open = false;
  let gone = false;
  let draw: () => void;
  let undo = () => {};
  if (unit === "characters") {
    const texts: { node: Text; original: string }[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) texts.push({ node: node as Text, original: (node as Text).data });
    if (texts.reduce((sum, text) => sum + text.original.length, 0) <= max) return undo;
    const tail = document.createElement("span");
    tail.setAttribute("data-lg-clamp", "");
    const gap = document.createTextNode("");
    tail.appendChild(gap);
    tail.appendChild(button);
    el.appendChild(tail);
    draw = () => {
      let room = open ? Infinity : max;
      for (const text of texts) {
        text.node.data = text.original.slice(0, Math.max(0, room));
        room -= text.original.length;
      }
      gap.data = open ? " " : "... ";
    };
    undo = () => {
      tail.remove();
      for (const text of texts) text.node.data = text.original;
    };
  } else {
    const lines = LINES.concat("-webkit-line-clamp", String(max));
    const style = (on: boolean) => {
      for (let i = 0; i < lines.length; i += 2) {
        if (on) el.style.setProperty(lines[i]!, lines[i + 1]!);
        else el.style.removeProperty(lines[i]!);
      }
    };
    button.setAttribute("data-lg-clamp", "");
    draw = () => style(!open);
    style(true);
    undo = () => {
      button.remove();
      style(false);
    };
    // Measure once the screen is laid out; a text that fits keeps no clamp.
    requestAnimationFrame(() => {
      if (gone) return;
      if (el.scrollHeight > el.clientHeight) el.after(button);
      else undo();
    });
  }
  const show = () => {
    button.textContent = open ? less : more;
    button.setAttribute("aria-expanded", String(open));
    draw();
  };
  button.addEventListener("click", () => {
    open = !open;
    show();
  });
  show();
  return () => {
    gone = true;
    undo();
  };
}

export const clampHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: ClampComponent, el) {
    const clamp = comp.dyn?.clamp;
    if (clamp && clamp.max > 0) clamps.set(el, { clamp });
  },
  screenEnter(index, _section, root) {
    for (const [el, entry] of clamps) {
      if (!entry.visit && root.contains(el)) entry.visit = { index, leave: enterClamp(el, entry.clamp) };
    }
  },
  screenLeave(index) {
    for (const entry of clamps.values()) {
      if (entry.visit?.index === index) {
        entry.visit.leave();
        delete entry.visit;
      }
    }
  },
};

const dividerHooks: Partial<LgDynHooks> = {
  decorateComponent(component, el) {
    if (component.type !== "Spacer" || !el.classList.contains("lg-divider-colour")) return;
    if (document.getElementById("lg-l3-divider-colour")) return;
    const sheet = document.createElement("style");
    sheet.setAttribute("id", "lg-l3-divider-colour");
    // The line's width and stroke come from renderSpacer's inline border-top.
    sheet.textContent = ".lg-spacer-line.lg-divider-colour > span{border-top-color:var(--lg-divider-line-colour)!important}";
    document.head.appendChild(sheet);
  },
};

// Compare loads in its own pack (pack-compare.ts, l3-compare).
export const partHooks: Partial<LgDynHooks>[] = [countUpHooks, mediaHooks, clampHooks, dividerHooks];
