import { ownColourHex, ownColourInk, type FunnelColour } from "../../../designs/colour";
import { mediaUrl } from "../../../../view-models/media-url";
import { contrastRatioAA, FUNNEL_TOKEN_ROLES, type FunnelTokenRole } from "../../../designs/theme";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import type { CompareOptions } from "../content-types";
import { overlayCss, shade } from "../compare-overlay";
import type { ScopedVars } from "../../l1/client/fill";
import { EVENT_DYN_VARS, GLOBAL_TEXT } from "../../shared/actions";
import { fillSpans, type VarSpan } from "../../shared/variables";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  [GLOBAL_TEXT]?: { fill(text: string, spans: Record<string, VarSpan>): string };
};

type CompareComponent = LgComponentConfig & { dyn?: { compare?: CompareOptions } };

export function clampPos(x: number): number {
  return Number.isNaN(x) ? 50 : Math.max(5, Math.min(95, x));
}

export function posFromPointer(clientX: number, rect: { left: number; width: number }): number {
  return rect.width > 0 ? clampPos((clientX - rect.left) / rect.width * 100) : 50;
}

const compareStyle = `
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

const sideBySideStyle = `
[data-lg-compare="side_by_side"]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px;direction:ltr;cursor:auto;touch-action:auto;user-select:auto}
[data-lg-compare-pane]{position:relative;overflow:hidden;min-width:0;min-height:0;border-radius:inherit}
[data-lg-compare-pane]>img{display:block;width:100%;height:100%;object-fit:cover}
[data-lg-compare-pane] [data-lg-compare-label],[data-lg-compare-pane] [data-lg-compare-chips]{max-width:calc(100% - 2 * var(--lg-space-md,1rem))}
[data-lg-compare-pane] [data-lg-compare-chips]>span{max-width:100%;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere}`;

function installStyle(id: string, css: string): void {
  if (document.getElementById(id)) return;
  const style = document.createElement("style");
  style.setAttribute("id", id);
  style.textContent = css;
  document.head.appendChild(style);
}

const labelSources = new WeakMap<HTMLElement, { text: string; spans: Record<string, VarSpan>; levels?: boolean }>();

function fillLine(line: HTMLElement): void {
  const source = labelSources.get(line);
  if (!source) return;
  const vars = window.__LG_DYN__.vars as ScopedVars;
  const formatter = Object.values(source.spans).some(span => !!span.format) && window[GLOBAL_TEXT];
  let text: string;
  if (formatter) {
    const previous = vars.at;
    vars.at = line;
    try { text = formatter.fill(source.text, source.spans); }
    finally { vars.at = previous; }
  } else text = fillSpans(source.text, source.spans, vars);
  if (source.levels) {
    const level = text.trim();
    line.hidden = !/^[0-5]$/.test(level);
    if (line.hidden) {
      line.removeAttribute("aria-label");
      return;
    }
    const label = level + " out of 5";
    if (line.getAttribute("aria-label") === label) return;
    line.setAttribute("aria-label", label);
    Array.from(line.children).forEach((bar, index) => bar.setAttribute("data-filled", String(index < Number(level))));
    return;
  }
  if (line.textContent !== text) line.textContent = text;
  line.hidden = !text;
}

function addLabel(box: HTMLElement, side: "left" | "right", options: CompareOptions): void {
  const caption = options[`${side}_caption`];
  const value = options[`${side}_label`];
  if (!caption && !value) return;
  const group = document.createElement("div");
  group.setAttribute("data-lg-compare-label", side);
  // Older comparisons used the caption as the small line. Explicit type settings use the editor's label-first order.
  const custom = options.label_size_px || options.caption_size_px || options.label_weight || options.caption_weight;
  for (const [tag, text] of [["small", custom ? value : caption], ["strong", custom ? caption : value]] as const) {
    if (!text) continue;
    const line = document.createElement(tag);
    labelSources.set(line, { text, spans: options.spans ?? {} });
    fillLine(line);
    group.appendChild(line);
  }
  box.appendChild(group);
}

// R5 N-12: a row of chips at the bottom of one side, in the picked order.
function addChips(box: HTMLElement, side: "left" | "right" | "bottom", options: CompareOptions): void {
  const chips = side === "bottom" ? [...options.left_chips ?? [], ...options.right_chips ?? []] : options[`${side}_chips`];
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

function addOverlays(box: HTMLElement, options: CompareOptions, sides: readonly ("left" | "right")[]): void {
  if (options.gradient) {
    const shadeLayer = document.createElement("div");
    shadeLayer.setAttribute("data-lg-compare-shade", "");
    box.appendChild(shadeLayer);
  }
  const bottom = options.chip_position === "bottom" && sides.length === 2;
  for (const side of sides) {
    addLabel(box, side, options);
    if (!bottom) addChips(box, side, options);
  }
  if (bottom) addChips(box, "bottom", options);
}

function addRows(host: HTMLElement, rows: NonNullable<CompareOptions["rows_under_pictures"]>, spans: Record<string, VarSpan>): void {
  installStyle("lg-l3-compare-rows", `
[data-lg-compare-rows]{display:grid;gap:var(--lg-space-sm,.5rem);margin:var(--lg-space-sm,.5rem) 0 0;padding:0;list-style:none}
[data-lg-compare-rows]>li{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.25em .75em;direction:ltr;overflow-wrap:anywhere}
[data-lg-compare-rows]>li>strong{grid-column:1/-1}
[data-lg-compare-value=left]{grid-column:1;text-align:left}
[data-lg-compare-value=right]{grid-column:2;text-align:right;justify-self:end}
[data-lg-compare-value][role=img]:not([hidden]){display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:.15em;width:min(100%,5em);align-self:center}
[data-lg-compare-value]>i{height:.4em;border-radius:var(--lg-radius-full,1em);background:var(--lg-dyn-role-border)}
[data-lg-compare-value]>[data-filled=true]{background:var(--lg-dyn-role-brand_primary)}`);
  const list = document.createElement("ul");
  list.setAttribute("data-lg-compare-rows", "");
  for (const row of rows) {
    const item = document.createElement("li");
    const label = document.createElement("strong");
    label.setAttribute("dir", "auto");
    label.textContent = row.label;
    item.appendChild(label);
    for (const side of ["left", "right"] as const) {
      const cell = document.createElement("span");
      cell.setAttribute("dir", "auto");
      cell.setAttribute("data-lg-compare-value", side);
      const levels = row.shown_as === "level_bars";
      if (levels) {
        cell.setAttribute("role", "img");
        for (let n = 0; n < 5; n++) cell.appendChild(document.createElement("i"));
      }
      labelSources.set(cell, { text: String(row[side]), spans, levels });
      fillLine(cell);
      item.appendChild(cell);
    }
    list.appendChild(item);
  }
  host.appendChild(list);
}

function knobInk(role: FunnelColour): string {
  const custom = ownColourInk(role);
  if (custom) return custom;
  const theme = getComputedStyle(document.documentElement);
  const ink = "--lg-dyn-ink-on-" + role;
  if (theme.getPropertyValue(ink).trim()) return `var(${ink})`;
  // Light funnels without a saved theme expose their roles without precomputed inks.
  const colour = (name: FunnelColour) => theme.getPropertyValue("--lg-dyn-role-" + name).trim();
  const background = colour(role);
  let best: FunnelTokenRole = "text_primary";
  let bestRatio = 0;
  for (const candidate of FUNNEL_TOKEN_ROLES) {
    const ratio = contrastRatioAA(colour(candidate), background)?.ratio ?? 0;
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
  }
  return `var(--lg-dyn-role-${best})`;
}

function addHandleHint(box: HTMLElement, handle: HTMLElement, hint: "slides_once_show_moves" | "wiggles_until_first_touch", start: number): void {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  // Both keyframes use the authored split at 0% and 100%. CSS starts them when the screen becomes visible.
  installStyle("lg-l3-compare-hint", `
@media (prefers-reduced-motion:no-preference){
[data-lg-compare-hint]>[data-lg-compare-handle],[data-lg-compare-hint]>img+img{animation-duration:1.3s;animation-timing-function:ease-in-out}
[data-lg-compare-hint]>[data-lg-compare-handle]{animation-name:lg-compare-handle-hint}
[data-lg-compare-hint]>img+img{animation-name:lg-compare-clip-hint}
[data-lg-compare-hint=wiggles_until_first_touch]>[data-lg-compare-handle],[data-lg-compare-hint=wiggles_until_first_touch]>img+img{animation-iteration-count:infinite}
@keyframes lg-compare-handle-hint{50%{left:var(--lg-compare-hint-position)}}
@keyframes lg-compare-clip-hint{50%{clip-path:inset(0 0 0 var(--lg-compare-hint-position))}}
}`);
  const once = hint === "slides_once_show_moves";
  const distance = once ? 14 : 4;
  box.style.setProperty("--lg-compare-hint-position", (start + (start > 50 ? -distance : distance)) + "%");
  box.setAttribute("data-lg-compare-hint", hint);
  function stop(): void {
    box.removeAttribute("data-lg-compare-hint");
    box.style.removeProperty("--lg-compare-hint-position");
    handle.removeEventListener("animationend", ended);
    handle.removeEventListener("keydown", stop);
    box.removeEventListener("pointerdown", stop);
  }
  function ended(event: AnimationEvent): void {
    if (event.animationName === "lg-compare-handle-hint") stop();
  }
  if (once) handle.addEventListener("animationend", ended);
  handle.addEventListener("keydown", stop);
  box.addEventListener("pointerdown", stop);
}

function addHandle(box: HTMLElement, right: HTMLImageElement, options: CompareOptions): void {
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
  if (options.handle_colour) {
    const fill = ownColourHex(options.handle_colour) ?? `var(--lg-dyn-role-${options.handle_colour})`;
    handle.style.backgroundColor = knob.style.backgroundColor = fill;
    knob.style.color = knobInk(options.handle_colour);
  }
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
  const start = clampPos(options.start ?? 50);
  place(start);
  if (options.handle_hint && options.handle_hint !== "none") addHandleHint(box, handle, options.handle_hint, start);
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

function refreshComparisonText(): void {
  document.querySelectorAll<HTMLElement>("[data-lg-compare-label] *,[data-lg-compare-chips] *,[data-lg-compare-value]").forEach(fillLine);
}

export const compareHooks: Partial<LgDynHooks> = {
  boot() { window.addEventListener?.(EVENT_DYN_VARS, refreshComparisonText); },
  decorateComponent(comp: CompareComponent, el) {
    const options = comp.dyn?.compare;
    if (!options) return;
    const left = el.querySelector<HTMLImageElement>("img.lg-image-block-img");
    const path = mediaUrl(options.right);
    if (!left || left.parentNode !== el || !path) return;
    installStyle("lg-l3-compare", compareStyle + overlayCss);
    const box = document.createElement("div");
    const sideBySide = options.look === "side_by_side";
    box.setAttribute("data-lg-compare", sideBySide ? "side_by_side" : "");
    const right = document.createElement("img");
    right.className = left.className;
    right.style.objectFit = left.style.objectFit;
    right.style.objectPosition = left.style.objectPosition;
    if (options.height_px) {
      box.style.width = "100%";
      box.style.height = options.height_px + "px";
      left.style.width = left.style.height = "100%";
      left.style.objectFit = right.style.objectFit = "cover";
    } else if (options.shape) {
      const ratio = { square: "1 / 1", "4_3": "4 / 3", tall_3_4: "3 / 4" }[options.shape];
      box.style.aspectRatio = ratio;
      if (!sideBySide) {
        // The in-flow picture still sizes the slider to its responsive width.
        left.style.aspectRatio = ratio;
        left.style.width = "100%";
        left.style.height = "auto";
      }
      left.style.objectFit = right.style.objectFit = "cover";
    }
    right.setAttribute("alt", "");
    right.setAttribute("loading", left.getAttribute("loading") ?? "lazy");
    const prefix = /^(?:(?:https?:)?\/\/[^/?#]+)?(\/cdn-cgi\/image\/[^/?#]+)\//i.exec(left.getAttribute("src") ?? "")?.[1] ?? "";
    right.setAttribute("src", prefix + path);
    if (sideBySide) {
      installStyle("lg-l3-compare-pair", sideBySideStyle);
      for (const [side, img] of [["left", left], ["right", right]] as const) {
        const pane = document.createElement("div");
        pane.setAttribute("data-lg-compare-pane", side);
        pane.setAttribute("dir", "auto");
        img.setAttribute("draggable", "false");
        pane.appendChild(img);
        addOverlays(pane, options, [side]);
        box.appendChild(pane);
      }
    } else {
      box.appendChild(left);
      box.appendChild(right);
      addOverlays(box, options, ["left", "right"]);
      addHandle(box, right, options);
    }
    el.appendChild(box);
    if (options.rows_under_pictures?.length) addRows(el, options.rows_under_pictures, options.spans ?? {});
  },
  answer: refreshComparisonText,
};
