import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { countUpHooks, typedHooks } from "./count-up";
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

function installDividerStyle(id: string, css: string): void {
  if (document.getElementById(id)) return;
  const sheet = document.createElement("style");
  sheet.setAttribute("id", id);
  sheet.textContent = css;
  document.head.appendChild(sheet);
}

const dividerColourStyle = ".lg-spacer-line.lg-divider-colour > span{border-top-color:var(--lg-divider-line-colour)!important}";
const dividerLookStyle = `
.lg-spacer-line[data-lg-divider-width="short_centred"] > span{width:50%!important;margin-inline:auto}
.lg-spacer-line .lg-divider-stroke{border-top-color:var(--lg-divider-line-colour,var(--lg-dyn-role-border))!important}
.lg-spacer-line[data-lg-divider-line="thin"] .lg-divider-stroke{border-top-width:1px!important;border-top-style:solid!important}
.lg-spacer-line[data-lg-divider-line="thick"] .lg-divider-stroke{border-top-width:3px!important;border-top-style:solid!important}
.lg-spacer-line[data-lg-divider-line="dashed"] .lg-divider-stroke{border-top-width:1px!important;border-top-style:dashed!important}
.lg-spacer-line[data-lg-divider-word]{min-height:min-content}
.lg-spacer-line > .lg-divider-row{display:flex;align-items:center;gap:min(.5em,3%);border-top:0!important}
.lg-divider-row > .lg-divider-stroke{flex:1 1 0;min-width:0}
.lg-divider-row > .lg-divider-word{max-width:70%;overflow-wrap:anywhere;text-align:center;color:var(--lg-dyn-role-text_muted)}
`;

const dividerHooks: Partial<LgDynHooks> = {
  decorateComponent(component, el) {
    if (component.type !== "Spacer" || !el.classList.contains("lg-spacer-line")) return;
    const word = el.getAttribute("data-lg-divider-word");
    if (!word && !el.hasAttribute("data-lg-divider-line") && !el.hasAttribute("data-lg-divider-width")) {
      if (el.classList.contains("lg-divider-colour")) installDividerStyle("lg-l3-divider-colour", dividerColourStyle);
      return;
    }
    const track = el.querySelector("span");
    if (!track || track.classList.contains("lg-divider-row")) return;
    installDividerStyle("lg-l3-divider-look", dividerLookStyle);
    if (!word) {
      track.classList.add("lg-divider-stroke");
      return;
    }
    // Keep the preset span as the draw-animation target and its themed border on both strokes.
    const stroke = track.cloneNode(false) as HTMLElement;
    stroke.className = "lg-divider-stroke";
    const label = document.createElement("span");
    label.className = "lg-divider-word";
    label.textContent = word;
    track.classList.add("lg-divider-row");
    track.appendChild(stroke);
    track.appendChild(label);
    track.appendChild(stroke.cloneNode(false));
    el.removeAttribute("aria-hidden");
  },
};

// Compare loads in its own pack (pack-compare.ts, l3-compare).
// L6a-30: typedHooks (Words appear: Typed out) acts only on Text parts that store it.
export const partHooks: Partial<LgDynHooks>[] = [countUpHooks, mediaHooks, clampHooks, dividerHooks, typedHooks];
