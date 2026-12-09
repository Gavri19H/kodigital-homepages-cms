import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { finiteNumber } from "../../l1/calc";
import type { VisualFormatters } from "../../l6/client/pack-text";
import type { ProgressSegment, ProgressSettings } from "../../l6/progress-types";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";
import { displayLook, type ProgressLook } from "../model";
import { renderProgressPlaceholder } from "../render";

declare const window: Window & { __LG_DYN__: LgDynRuntime & { l6Text: VisualFormatters } };
const runtime = window.__LG_DYN__;

const line = "var(--lg-dyn-role-border)";
const brand = "var(--lg-dyn-role-brand_primary)";
const text = "var(--lg-dyn-role-text_primary)";
const badgeSize = "1.625rem";

let engine: LgDynEngineApi;
let segments: ProgressSegment[] = [];
type Draw = (current: number | null) => void;
const views = new Map<HTMLElement, Draw>();

function append<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement, tag: K, styles: Partial<CSSStyleDeclaration>,
): HTMLElementTagNameMap[K] {
  const child = document.createElement(tag);
  Object.assign(child.style, styles);
  return parent.appendChild(child);
}

function barFill(root: HTMLElement): HTMLElement {
  const track = append(root, "div", {
    height: ".375rem", backgroundColor: line, borderRadius: "1rem", overflow: "hidden", marginBottom: ".375rem",
  });
  track.setAttribute("aria-hidden", "true");
  const fill = append(track, "div", { height: "100%", borderRadius: "inherit", backgroundColor: brand });
  fill.setAttribute("data-lg-inpage-fill", "");
  return fill;
}

function stepMarker(item: HTMLElement, look: ProgressLook): HTMLElement | undefined {
  if (look === "bar") return;
  const marker = append(item, "span", { flex: "none", boxSizing: "border-box" });
  marker.setAttribute("data-lg-inpage-marker", "");
  marker.setAttribute("aria-hidden", "true");
  if (look === "segments") {
    Object.assign(marker.style, { width: "100%", height: ".375rem", borderRadius: "1rem" });
  } else {
    const size = look === "dots" ? ".75rem" : badgeSize;
    Object.assign(marker.style, {
      width: size, height: size, borderRadius: "50%", display: "grid", placeItems: "center",
      border: `2px solid ${line}`, fontSize: ".75rem", fontWeight: "700", lineHeight: "1",
    });
  }
  return marker;
}

function stepFromValue(ref: unknown): number {
  const step = typeof ref === "string" ? finiteNumber(runtime.vars(ref)) : undefined;
  return step !== undefined && Number.isInteger(step) && step >= 1 && step <= segments.length ? step - 1 : -1;
}

function drawSteps(root: HTMLElement, look: ProgressLook, props: Record<string, unknown>): Draw {
  const fromValue = props?.current_step_from === "value";
  if (fromValue) window.addEventListener(EVENT_DYN_VARS, refresh);
  const vertical = look === "down_page";
  const numbered = look === "numbered" || vertical;
  const fill = look === "bar" ? barFill(root) : undefined;
  const list = append(root, "ol", {
    display: "flex", flexDirection: vertical ? "column" : "row", listStyle: "none",
    gap: vertical ? ".5rem" : look === "segments" ? ".375rem" : "0",
    padding: "0", margin: "0", color: text, fontSize: ".8125rem", lineHeight: "1.25",
  });
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", "Progress");

  const cells = segments.map((segment, index) => {
    const item = append(list, "li", {
      position: "relative", flex: vertical ? "none" : "1 1 0", minWidth: "0", display: "flex",
      flexDirection: vertical ? "row" : "column", alignItems: "center", gap: vertical ? ".625rem" : ".375rem",
      textAlign: vertical ? "start" : "center",
    });
    const marker = stepMarker(item, look);
    const label = append(item, "span", { overflowWrap: "anywhere", minWidth: "0" });
    label.setAttribute("data-lg-inpage-label", "");
    label.textContent = segment.label;
    let connector: HTMLElement | undefined;
    if (look === "numbered" && index < segments.length - 1) {
      connector = append(item, "span", {
        position: "absolute", top: "calc(.8125rem - 1px)", insetInlineStart: "calc(50% + .8125rem)",
        width: `calc(100% - ${badgeSize})`, height: "2px", backgroundColor: line,
      });
      connector.setAttribute("aria-hidden", "true");
    }
    return { segment, item, marker, label, connector };
  });

  let previous: number | null | undefined;
  return screenStep => {
    const current = fromValue && screenStep !== null ? stepFromValue(props.current_step_value) : screenStep;
    const changed = previous !== current;
    previous = current;
    root.hidden = current === null;
    const active = current ?? -1;
    if (changed && fill) fill.style.width = `${(active + 1) / cells.length * 100}%`;
    cells.forEach(({ segment, item, marker, label, connector }, index) => {
      if (segment.spans) {
        const name = runtime.l6Text.fill(segment.label, segment.spans, runtime, engine.config);
        if (label.textContent !== name) label.textContent = name;
      }
      if (!changed) return;
      const done = index < active;
      const here = index === active;
      if (here) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
      label.style.fontWeight = here ? "700" : "400";
      if (connector) connector.style.backgroundColor = done ? brand : line;
      if (marker) {
        const ink = done || here ? brand : line;
        if (numbered) {
          marker.style.borderColor = ink;
          marker.style.backgroundColor = done || here ? `color-mix(in srgb, ${brand} 15%, transparent)` : "transparent";
          marker.textContent = done ? "✓" : String(index + 1);
        } else {
          marker.style.backgroundColor = ink;
          if (look === "dots") marker.style.borderColor = ink;
        }
      }
    });
    if (changed && fromValue && vertical) revealCurrentRow(root);
  };
}

// Frame progress (l6/client/progress.ts:110,133-136) excludes pop-ups and
// follows the engine's current screen even when several sections enter together.
function currentStep(): number | null {
  const screen = engine.config.sections[engine.current()];
  if (!screen || ("display_mode" in screen && screen.display_mode === "popup")) return null;
  return segments.findIndex(segment => segment.screens.includes(screen.section_public_id));
}

function refresh(): void {
  if (!views.size) return;
  const current = currentStep();
  for (const draw of views.values()) draw(current);
}

function revealCurrentRow(root: HTMLElement): void {
  if (!root.clientHeight || root.scrollHeight <= root.clientHeight) return;
  const row = root.querySelector<HTMLElement>('[aria-current="step"]');
  if (!row) return;
  const viewport = root.getBoundingClientRect();
  const step = row.getBoundingClientRect();
  if (step.top < viewport.top) root.scrollTop += step.top - viewport.top;
  else if (step.bottom > viewport.bottom) root.scrollTop += Math.min(step.top - viewport.top, step.bottom - viewport.bottom);
}

runtime.register("inpage-progress", {
  boot(api) {
    if (engine) window.removeEventListener(EVENT_DYN_VARS, refresh);
    engine = api;
    views.clear();
    const config: typeof api.config & { dyn?: { quote?: { progress?: ProgressSettings } } } = api.config;
    segments = config.dyn?.quote?.progress?.sections?.segments ?? [];
    if (segments.some(segment => segment.spans)) window.addEventListener(EVENT_DYN_VARS, refresh);
  },
  renderComponent(comp, host) {
    if (comp.type !== "InPageProgress") return false;
    const look = displayLook(comp.props);
    const selector = `[data-lg-inpage-progress="${look}"]`;
    let root = host.querySelector<HTMLElement>(selector);
    if (!root) {
      host.innerHTML = renderProgressPlaceholder(look);
      root = host.querySelector<HTMLElement>(selector)!;
    }
    root.textContent = "";
    if (!segments.length) {
      host.hidden = true;
      root.hidden = true;
      root.setAttribute("aria-hidden", "true");
      views.delete(host);
      return true;
    }
    // A replay with a map can reclaim a host previously hidden for lack of one.
    if (root.hidden && root.hasAttribute("aria-hidden")) host.hidden = false;
    root.removeAttribute("aria-hidden");
    markRuleHost(comp, host);
    const draw = drawSteps(root, look, comp.props);
    views.set(host, draw);
    draw(currentStep());
    return true;
  },
  screenEnter(_index, _section, el) {
    refresh();
    const vertical = el.querySelectorAll<HTMLElement>('[data-lg-inpage-progress="down_page"]');
    // The engine sends screenEnter just before revealing the section (runtime/render.ts:39).
    if (vertical.length) queueMicrotask(() => vertical.forEach(revealCurrentRow));
  },
});
