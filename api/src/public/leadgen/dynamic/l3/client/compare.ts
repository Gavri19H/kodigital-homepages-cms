import { mediaUrl } from "../../../../view-models/media-url";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { fillSpans, type VarSpan } from "../../shared/variables";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

type CompareOptions = {
  right: string;
  start?: number;
  left_caption?: string;
  left_label?: string;
  right_caption?: string;
  right_label?: string;
  left_chips?: string[];
  right_chips?: string[];
  gradient?: true;
  spans?: Record<string, VarSpan>;
};
type CompareComponent = LgComponentConfig & { dyn?: { compare?: CompareOptions } };

export function clampPos(x: number): number {
  return Number.isNaN(x) ? 50 : Math.max(5, Math.min(95, x));
}

export function posFromPointer(clientX: number, rect: { left: number; width: number }): number {
  return rect.width > 0 ? clampPos((clientX - rect.left) / rect.width * 100) : 50;
}

// R5 N-12: the dark of the theme's text colour behind the captions and chips
// (live screen 29: 45 % at the top and bottom, clear in the middle).
const shade = "color-mix(in srgb,var(--lg-dyn-role-text_primary,#000) 45%,transparent)";

function installStyle(): void {
  if (document.getElementById("lg-l3-compare")) return;
  const style = document.createElement("style");
  style.setAttribute("id", "lg-l3-compare");
  style.textContent = `
[data-lg-compare]{position:relative;display:inline-block;max-width:100%;vertical-align:top;overflow:hidden;border-radius:inherit;touch-action:pan-y;user-select:none;cursor:ew-resize}
[data-lg-compare]>img{display:block;max-width:100%;pointer-events:none;object-fit:cover}
[data-lg-compare]>img+img{position:absolute;inset:0;width:100%;height:100%}
[data-lg-compare-label]{position:absolute;top:var(--lg-space-md,1rem);max-width:44%;display:flex;flex-direction:column;gap:.15em;pointer-events:none;overflow-wrap:anywhere;color:var(--lg-dyn-role-button_primary_text,#fff);text-shadow:0 1px 5px var(--lg-dyn-role-text_primary,#0009)}
[data-lg-compare-label=left]{left:var(--lg-space-md,1rem);text-align:left}
[data-lg-compare-label=right]{right:var(--lg-space-md,1rem);text-align:right}
[data-lg-compare-label]>small{font-size:inherit;letter-spacing:.06em}
[data-lg-compare-label]>strong{font-size:inherit;line-height:1.1}
[data-lg-compare-handle]{position:absolute;top:0;bottom:0;width:3px;transform:translateX(-50%);background:var(--lg-dyn-role-card_background,var(--lg-card,#fff))}
[data-lg-compare-handle]>span{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);display:grid;place-items:center;width:2.75rem;height:2.75rem;border-radius:var(--lg-radius-full,50%);background:var(--lg-dyn-role-card_background,var(--lg-card,#fff));color:var(--lg-dyn-role-text_primary,inherit);box-shadow:var(--lg-shadow-sm,none);font-size:1.25rem;font-weight:700;line-height:1;direction:ltr;white-space:nowrap}
[data-lg-compare-handle]:focus-visible{outline:0}
[data-lg-compare-handle]:focus-visible>span{outline:2px solid currentColor;outline-offset:2px}
[data-lg-compare-shade]{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,${shade},transparent 35%,transparent 65%,${shade})}
[data-lg-compare-chips]{position:absolute;bottom:var(--lg-space-md,1rem);max-width:46%;display:flex;flex-wrap:wrap;gap:.5rem;pointer-events:none}
[data-lg-compare-chips=left]{left:var(--lg-space-md,1rem)}
[data-lg-compare-chips=right]{right:var(--lg-space-md,1rem);justify-content:flex-end}
[data-lg-compare-chips]>span{padding:.375rem .75rem;border-radius:var(--lg-radius-md,.625rem);background:color-mix(in srgb,var(--lg-dyn-role-text_primary,#000) 30%,transparent);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);color:var(--lg-dyn-role-button_primary_text,#fff);font-size:.6875em;font-weight:600;white-space:nowrap}`;
  document.head.appendChild(style);
}

const labelSources = new WeakMap<HTMLElement, { text: string; spans: Record<string, VarSpan> }>();

function fillLine(line: HTMLElement): void {
  const source = labelSources.get(line);
  if (!source) return;
  const text = fillSpans(source.text, source.spans, window.__LG_DYN__.vars);
  if (line.textContent !== text) line.textContent = text;
  line.hidden = !text;
}

function addLabel(box: HTMLElement, side: "left" | "right", options: CompareOptions): void {
  const caption = options[`${side}_caption`];
  const value = options[`${side}_label`];
  if (!caption && !value) return;
  const group = document.createElement("div");
  group.setAttribute("data-lg-compare-label", side);
  for (const [tag, text] of [["small", caption], ["strong", value]] as const) {
    if (!text) continue;
    const line = document.createElement(tag);
    labelSources.set(line, { text, spans: options.spans ?? {} });
    fillLine(line);
    group.appendChild(line);
  }
  box.appendChild(group);
}

// R5 N-12: a row of chips at the bottom of one side, in the picked order.
function addChips(box: HTMLElement, side: "left" | "right", options: CompareOptions): void {
  const chips = options[`${side}_chips`];
  if (!chips?.length) return;
  const row = document.createElement("div");
  row.setAttribute("data-lg-compare-chips", side);
  for (const text of chips) {
    const chip = document.createElement("span");
    labelSources.set(chip, { text, spans: options.spans ?? {} });
    fillLine(chip);
    row.appendChild(chip);
  }
  box.appendChild(row);
}

function addHandle(box: HTMLElement, right: HTMLImageElement, start: number): void {
  const handle = document.createElement("div");
  handle.setAttribute("data-lg-compare-handle", "");
  handle.setAttribute("role", "slider");
  handle.setAttribute("tabindex", "0");
  handle.setAttribute("aria-valuemin", "0");
  handle.setAttribute("aria-valuemax", "100");
  handle.setAttribute("aria-label", "Compare pictures");
  const knob = document.createElement("span");
  knob.setAttribute("aria-hidden", "true");
  knob.textContent = "\u2039 \u203a";
  handle.appendChild(knob);
  box.appendChild(handle);

  let position: number;
  function place(next: number): void {
    position = next;
    const percent = next + "%";
    right.style.clipPath = "inset(0 0 0 " + percent + ")";
    handle.style.left = percent;
    handle.setAttribute("aria-valuenow", String(Math.round(next)));
  }
  place(clampPos(start));
  handle.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    place(clampPos(position + (event.key === "ArrowLeft" ? -5 : 5)));
  });

  let pointer: number | undefined;
  const move = (event: PointerEvent) => place(posFromPointer(event.clientX, box.getBoundingClientRect()));
  box.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.isPrimary === false || pointer !== undefined) return;
    // A comparison inside a slide owns this drag. Vertical scrolling remains native.
    event.stopPropagation();
    pointer = event.pointerId;
    box.setPointerCapture?.(pointer);
    handle.focus({ preventScroll: true });
    move(event);
  });
  box.addEventListener("pointermove", event => {
    if (pointer === event.pointerId) move(event);
  });
  function end(event: PointerEvent): void {
    if (pointer === event.pointerId) pointer = undefined;
  }
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);
  box.addEventListener("lostpointercapture", end);
}

export const compareHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: CompareComponent, el) {
    const options = comp.dyn?.compare;
    if (!options) return;
    const left = el.querySelector<HTMLImageElement>("img.lg-image-block-img");
    const path = mediaUrl(options.right);
    if (!left || left.parentNode !== el || !path) return;
    installStyle();
    const box = document.createElement("div");
    box.setAttribute("data-lg-compare", "");
    const right = document.createElement("img");
    right.className = left.className;
    right.style.objectFit = left.style.objectFit;
    right.style.objectPosition = left.style.objectPosition;
    right.setAttribute("alt", "");
    right.setAttribute("loading", left.getAttribute("loading") ?? "lazy");
    const prefix = /^(?:(?:https?:)?\/\/[^/?#]+)?(\/cdn-cgi\/image\/[^/?#]+)\//i.exec(left.getAttribute("src") ?? "")?.[1] ?? "";
    right.setAttribute("src", prefix + path);
    box.appendChild(left);
    box.appendChild(right);
    if (options.gradient) {
      const shadeLayer = document.createElement("div");
      shadeLayer.setAttribute("data-lg-compare-shade", "");
      box.appendChild(shadeLayer);
    }
    addLabel(box, "left", options);
    addChips(box, "left", options);
    addLabel(box, "right", options);
    addChips(box, "right", options);
    addHandle(box, right, options.start ?? 50);
    el.appendChild(box);
  },
  answer() {
    document.querySelectorAll<HTMLElement>("[data-lg-compare-label] *,[data-lg-compare-chips] *").forEach(fillLine);
  },
};
