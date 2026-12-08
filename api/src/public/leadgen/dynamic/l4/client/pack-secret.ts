import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { L4_KEYS } from "../shared/types";
import { onTyping } from "./on-typing";
import { secretText } from "./secret-text";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type ButtonComponent = LgComponentConfig & { dyn?: { [L4_KEYS.secret]?: string } };

// Theme tokens only. The row follows its Copy button's visibility.
const css = ".lg-l4-secret{display:flex;align-items:center;justify-content:space-between;gap:var(--lg-space-sm);letter-spacing:.1em}"
  + ".lg-l4-secret:has(+[hidden]),.lg-l4-secret[hidden]{display:none}"
  + ".lg-l4-eye{display:grid;place-items:center;background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer}"
  + ".lg-l4-eye[aria-pressed=false] .lg-l4-slash{display:none}";
const eyeSvg = '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">'
  + '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="lg-l4-slash" d="m3 3 18 18"/></svg>';
const rows: (() => void)[] = [];

// Dots (8 to 14, like the live password row) and an eye that shows or hides the
// value. The value is read from page memory on each paint and never stored.
function maskedValue(el: HTMLElement, ref: string): () => void {
  const row = document.createElement("span");
  row.className = "lg-l4-secret";
  const text = row.appendChild(document.createElement("span"));
  const eye = row.appendChild(document.createElement("button"));
  eye.type = "button";
  eye.className = "lg-l4-eye";
  eye.innerHTML = eyeSvg;
  let shown = false;
  const paint = () => {
    const value = secretText(ref);
    row.hidden = value === "";
    text.textContent = shown ? value : "\u2022".repeat(Math.min(14, Math.max(8, Array.from(value).length)));
    eye.setAttribute("aria-pressed", String(shown));
    eye.setAttribute("aria-label", shown ? "Hide" : "Show");
  };
  eye.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    shown = !shown;
    paint();
  });
  el.parentNode?.insertBefore(row, el);
  paint();
  return paint;
}

const repaint = () => rows.forEach(paint => paint());

window.__LG_DYN__.register("l4-secret", {
  boot() {
    rows.length = 0;
    if (document.getElementById("lg-dyn-l4-secret")) return;
    const style = document.head.appendChild(document.createElement("style"));
    style.setAttribute("id", "lg-dyn-l4-secret");
    style.textContent = css;
  },
  decorateComponent(comp: ButtonComponent, el) {
    const ref = comp.dyn?.[L4_KEYS.secret];
    if (typeof ref !== "string") return;
    rows.push(maskedValue(el, ref));
    // Typing the hidden answer on this same screen updates the dots at once.
    onTyping(repaint);
  },
  screenEnter: repaint,
  answer: repaint,
});
