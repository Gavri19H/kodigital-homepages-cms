import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { finiteNumber } from "../../l1/calc";
import type { VisualFormatters } from "../../l6/client/pack-text";
import type { ProgressSegment, ProgressSettings } from "../../l6/progress-types";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";
import { displayLook, type InPageProgressProps, type ProgressLook } from "../model";
import { renderProgressPlaceholder } from "../render";

declare const window: Window & { __LG_DYN__: LgDynRuntime & { l6Text: VisualFormatters } };
const runtime = window.__LG_DYN__;

const line = "var(--lg-dyn-role-border)";
const brand = "var(--lg-dyn-role-brand_primary)";
const text = "var(--lg-dyn-role-text_primary)";
const badgeSize = "1.625rem";

let engine: LgDynEngineApi;
let segments: ProgressSegment[] = [];
type ProgressView = {
  section: Element | null;
  draw(current: number | null, entering?: boolean): void;
  leave(): void;
};
const views = new Map<HTMLElement, ProgressView>();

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

// Keep the unfilled track visible as the brand colour advances from its inline start.
function paintTrack(track: HTMLElement, fraction: number, direction: string): void {
  track.style.backgroundColor = fraction >= 1 ? brand : line;
  if (fraction > 0 && fraction < 1) {
    const stop = `${fraction * 100}%`;
    track.style.backgroundImage = `linear-gradient(to ${direction}, ${brand} ${stop}, transparent ${stop})`;
  } else if (track.style.backgroundImage) {
    track.style.backgroundImage = "";
  }
}

function playMotion(
  root: HTMLElement, props: InPageProgressProps, fillOnEntry: boolean,
  cell: { marker?: HTMLElement; label: HTMLElement }, paint: (fraction: number, direction?: string) => void,
): (() => void) | undefined {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  if (reduced.matches) {
    paint(1);
    return;
  }
  const target = cell.marker ?? cell.label;
  let frame: number | undefined;

  function stop(): void {
    reduced.removeEventListener("change", stop);
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      frame = undefined;
      paint(1);
    }
    if (target.style.animation) {
      target.style.animation = "";
      if (!cell.marker) target.style.color = "";
      target.removeEventListener("animationend", stop);
    }
  }

  function pulse(): void {
    const mode = props.current_step_motion;
    if (mode !== "pulses_once" && mode !== "keeps_pulsing") return;
    if (!cell.marker) target.style.color = brand;
    const timing = mode === "keeps_pulsing" ? "1.6s ease-in-out infinite" : "var(--lg-dyn-motion-ms) ease-in-out 1";
    target.style.animation = `lg-dyn-pulse ${timing}`;
    if (mode === "pulses_once") target.addEventListener("animationend", stop, { once: true });
  }

  reduced.addEventListener("change", stop);
  if (fillOnEntry) {
    const style = getComputedStyle(root);
    const themeMs = parseFloat(style.getPropertyValue("--lg-dyn-motion-ms"));
    const duration = props.fill_seconds !== undefined ? props.fill_seconds * 1000 : (themeMs >= 0 ? themeMs : 400);
    const direction = style.direction === "rtl" ? "left" : "right";
    const start = performance.now();
    function tick(now: number): void {
      const fraction = duration > 0 ? Math.max(0, Math.min(1, (now - start) / duration)) : 1;
      paint(fraction, direction);
      if (fraction < 1) frame = requestAnimationFrame(tick);
      else {
        frame = undefined;
        pulse();
      }
    }
    tick(start);
  } else {
    paint(1);
    pulse();
  }
  return stop;
}

function drawSteps(root: HTMLElement, look: ProgressLook, props: InPageProgressProps = {}): ProgressView {
  const fromValue = props?.current_step_from === "value";
  if (fromValue) window.addEventListener(EVENT_DYN_VARS, refresh);
  const vertical = look === "down_page";
  const numbered = look === "numbered" || vertical;
  const doneSteps = props.done_steps ?? "tick";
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
    const stepText = vertical ? props.step_texts?.[index] : undefined;
    const labelColumn = stepText ? append(item, "span", { display: "grid", minWidth: "0", overflowWrap: "anywhere" }) : item;
    const label = append(labelColumn, "span", { overflowWrap: "anywhere", minWidth: "0" });
    label.setAttribute("data-lg-inpage-label", "");
    label.textContent = segment.label;
    if (stepText) {
      const description = append(labelColumn, "span", { color: "var(--lg-dyn-role-text_muted)", fontSize: ".75rem" });
      description.setAttribute("data-lg-inpage-text", "");
      description.textContent = stepText;
    }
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

  function paint(active: number, fraction: number, direction = "right"): void {
    const filled = (active + 1) * fraction;
    if (fill) {
      fill.style.width = `${filled / cells.length * 100}%`;
      return;
    }
    cells.forEach(({ marker, connector }, index) => {
      if (connector) paintTrack(connector, active * fraction - index, direction);
      if (!marker) return;
      const amount = Math.max(0, Math.min(1, filled - index));
      if (look === "segments") {
        paintTrack(marker, amount, direction);
        return;
      }
      const ink = amount === 0 ? line : amount === 1 ? brand : `color-mix(in srgb, ${brand} ${amount * 100}%, ${line})`;
      if (numbered) {
        const done = index < active && amount === 1;
        marker.style.borderColor = ink;
        if (done && doneSteps === "filled") {
          marker.style.backgroundColor = brand;
          marker.style.color = "var(--lg-dyn-role-button_primary_text)";
        } else {
          marker.style.backgroundColor = amount ? `color-mix(in srgb, ${brand} ${amount * 15}%, transparent)` : "transparent";
          if (doneSteps === "filled" && marker.style.color) marker.style.color = "";
        }
        const badge = done && doneSteps === "tick" ? "✓" : String(index + 1);
        if (marker.textContent !== badge) marker.textContent = badge;
      } else {
        marker.style.backgroundColor = ink;
        marker.style.borderColor = ink;
      }
    });
  }

  const onOpen = props.fills_current_step === "on_open";
  const pulses = props.current_step_motion === "pulses_once" || props.current_step_motion === "keeps_pulsing";
  let previous: number | null | undefined;
  let visible = false;
  let stopMotion: (() => void) | undefined;
  return {
    section: root.closest("[data-lg-section]"),
    draw(screenStep, entering = false) {
      if (entering) visible = true;
      const current = fromValue && screenStep !== null ? stepFromValue(props.current_step_value) : screenStep;
      const changed = previous !== current;
      previous = current;
      root.hidden = current === null;
      const active = current ?? -1;
      cells.forEach(({ segment, item, label }, index) => {
        if (segment.spans) {
          const name = runtime.l6Text.fill(segment.label, segment.spans, runtime, engine.config);
          if (label.textContent !== name) label.textContent = name;
        }
        if (!changed) return;
        const here = index === active;
        if (here) item.setAttribute("aria-current", "step");
        else item.removeAttribute("aria-current");
        label.style.fontWeight = here ? "700" : "400";
      });
      if (!changed && !(entering && (onOpen || pulses))) return;
      stopMotion?.();
      stopMotion = undefined;
      const cell = cells[active];
      if (visible && cell && ((entering && onOpen) || pulses)) {
        stopMotion = playMotion(root, props, entering && onOpen, cell, (fraction, direction) => paint(active, fraction, direction));
      } else {
        paint(active, 1);
      }
      if (changed && fromValue && vertical) revealCurrentRow(root);
    },
    leave() {
      visible = false;
      stopMotion?.();
      stopMotion = undefined;
    },
  };
}

// Frame progress (l6/client/progress.ts:110,133-136) excludes pop-ups and
// follows the engine's current screen even when several sections enter together.
function currentStep(): number | null {
  const screen = engine.config.sections[engine.current()];
  if (!screen || ("display_mode" in screen && screen.display_mode === "popup")) return null;
  return segments.findIndex(segment => segment.screens.includes(screen.section_public_id));
}

function drawViews(entering?: HTMLElement): void {
  if (!views.size) return;
  const current = currentStep();
  for (const view of views.values()) view.draw(current, view.section === entering);
}

function refresh(): void {
  drawViews();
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
    for (const view of views.values()) view.leave();
    engine = api;
    views.clear();
    const config: typeof api.config & { dyn?: { quote?: { progress?: ProgressSettings } } } = api.config;
    segments = config.dyn?.quote?.progress?.sections?.segments ?? [];
    if (segments.some(segment => segment.spans)) window.addEventListener(EVENT_DYN_VARS, refresh);
  },
  renderComponent(comp, host) {
    if (comp.type !== "InPageProgress") return false;
    views.get(host)?.leave();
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
    const view = drawSteps(root, look, comp.props);
    views.set(host, view);
    view.draw(currentStep());
    return true;
  },
  screenEnter(_index, _section, el) {
    drawViews(el);
    const vertical = el.querySelectorAll<HTMLElement>('[data-lg-inpage-progress="down_page"]');
    // The engine sends screenEnter just before revealing the section (runtime/render.ts:39).
    if (vertical.length) queueMicrotask(() => vertical.forEach(revealCurrentRow));
  },
  screenLeave(index) {
    const section = engine.sectionEl(index);
    for (const view of views.values()) {
      if (view.section === section) view.leave();
    }
  },
});
