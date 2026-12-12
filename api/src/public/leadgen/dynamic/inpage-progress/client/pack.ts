import { funnelColourCss, type FunnelColour } from "../../../designs/colour";
import type { LgComponentConfig } from "../../../runtime/state";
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
let screenSegments: ProgressSegment[] = [];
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

function barFill(root: HTMLElement, trackColour: string, currentColour: string, small: boolean): HTMLElement {
  const track = append(root, "div", {
    height: small ? ".25rem" : ".375rem", backgroundColor: trackColour, borderRadius: "1rem", overflow: "hidden", marginBottom: ".375rem",
  });
  track.setAttribute("aria-hidden", "true");
  const fill = append(track, "div", { height: "100%", borderRadius: "inherit", backgroundColor: currentColour });
  fill.setAttribute("data-lg-inpage-fill", "");
  return fill;
}

function stepMarker(item: HTMLElement, look: ProgressLook, small: boolean): HTMLElement | undefined {
  if (look === "bar") return;
  const marker = append(item, "span", { flex: "none", boxSizing: "border-box" });
  marker.setAttribute("data-lg-inpage-marker", "");
  marker.setAttribute("aria-hidden", "true");
  if (look === "segments") {
    Object.assign(marker.style, { width: "100%", height: small ? ".25rem" : ".375rem", borderRadius: "1rem" });
  } else {
    const size = look === "dots" ? (small ? ".5rem" : ".75rem") : small ? "1.25rem" : badgeSize;
    Object.assign(marker.style, {
      width: size, height: size, borderRadius: "50%", display: "grid", placeItems: "center",
      border: `2px solid ${line}`, fontSize: ".75rem", fontWeight: "700", lineHeight: "1",
    });
  }
  return marker;
}

function stepFromValue(ref: unknown, count: number): number {
  const step = typeof ref === "string" ? finiteNumber(runtime.vars(ref)) : undefined;
  return step !== undefined && Number.isInteger(step) && step >= 1 && step <= count ? step - 1 : -1;
}

// Keep the unfilled track visible as the brand colour advances from its inline start.
function paintTrack(track: HTMLElement, fraction: number, direction: string, unfilled: string, filled: string): void {
  track.style.backgroundColor = fraction >= 1 ? filled : unfilled;
  if (fraction > 0 && fraction < 1) {
    const stop = `${fraction * 100}%`;
    track.style.backgroundImage = `linear-gradient(to ${direction}, ${filled} ${stop}, transparent ${stop})`;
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

type Options = { steps?: { colour?: FunnelColour }; limit?: { reveal?: string; gap_s?: number } };
function drawSteps(root: HTMLElement, look: ProgressLook, props: InPageProgressProps, items: ProgressSegment[],
  options: Options, currentColour: string): ProgressView {
  const trackColour = options.steps?.colour ? funnelColourCss(options.steps.colour) : line;
  const small = props.size === "small";
  const reveal = look === "down_page" && options.limit?.reveal === "one_by_one";
  let reveals: Animation[] = [];
  const fromValue = props?.current_step_from === "value";
  if (fromValue) window.addEventListener(EVENT_DYN_VARS, refresh);
  const vertical = look === "down_page";
  const solid = look === "filled_circles";
  const above = props.labels === "above" && !vertical && look !== "bar";
  const numbered = look === "numbered" || solid || vertical;
  const doneSteps = props.done_steps ?? "tick";
  const fill = look === "bar" ? barFill(root, trackColour, currentColour, small) : undefined;
  const list = append(root, "ol", {
    display: "flex", flexDirection: vertical ? "column" : "row", listStyle: "none",
    gap: vertical ? ".5rem" : look === "segments" ? ".375rem" : "0",
    padding: "0", margin: "0", color: text, fontSize: small ? ".75rem" : ".8125rem", lineHeight: "1.25",
  });
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", "Progress");
  if (solid) Object.assign(list.style, {
    backgroundColor: "var(--lg-dyn-role-surface_wash)", fontSize: ".625rem", paddingBlock: ".5625rem",
  });

  const cells = items.map((segment, index) => {
    const item = append(list, "li", {
      position: "relative", flex: vertical ? "none" : "1 1 0", minWidth: "0", display: "flex",
      flexDirection: vertical ? "row" : above ? "column-reverse" : "column", alignItems: "center", gap: vertical ? ".625rem" : ".375rem",
      textAlign: vertical ? "start" : "center",
    });
    const marker = stepMarker(item, look, small);
    const stepText = vertical ? props.step_texts?.[index] : undefined;
    const labelColumn = stepText ? append(item, "span", { display: "grid", minWidth: "0", overflowWrap: "anywhere" }) : item;
    const label = append(labelColumn, "span", { overflowWrap: "anywhere", minWidth: "0" });
    label.setAttribute("data-lg-inpage-label", "");
    label.textContent = segment.label;
    if (props.labels === "hidden") {
      label.hidden = true;
      item.setAttribute("aria-label", segment.label);
    }
    if (stepText) {
      const description = append(labelColumn, "span", { color: "var(--lg-dyn-role-text_muted)", fontSize: ".75rem" });
      description.setAttribute("data-lg-inpage-text", "");
      description.textContent = stepText;
    }
    let connector: HTMLElement | undefined;
    if (vertical && options.steps?.colour && index < items.length - 1) {
      connector = append(item, "span", {
        position: "absolute", top: small ? "1.25rem" : badgeSize, insetInlineStart: small ? ".625rem" : ".8125rem",
        height: small ? "calc(100% - .75rem)" : "calc(100% - 1.125rem)", width: "2px", backgroundColor: trackColour,
      });
      connector.setAttribute("aria-hidden", "true");
    } else if (!vertical && numbered && index < items.length - 1) {
      const offset = small ? "calc(.625rem - 1px)" : "calc(.8125rem - 1px)";
      connector = append(item, "span", {
        position: "absolute", [above ? "bottom" : "top"]: offset, insetInlineStart: small ? "calc(50% + .625rem)" : "calc(50% + .8125rem)",
        width: `calc(100% - ${small ? "1.25rem" : badgeSize})`, height: "2px", backgroundColor: trackColour,
      });
      if (solid) Object.assign(connector.style, { insetInlineStart: "72%", width: "56%" });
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
      if (connector) paintTrack(connector, active * fraction - index, direction, trackColour,
        solid ? currentColour : options.steps?.colour ? trackColour : brand);
      if (!marker) return;
      const amount = Math.max(0, Math.min(1, filled - index));
      if (look === "segments") {
        paintTrack(marker, amount, direction, trackColour, index === active ? currentColour : brand);
        return;
      }
      const markerColour = solid || index === active ? currentColour : brand;
      const ink = amount === 0 ? line : amount === 1 ? markerColour : `color-mix(in srgb, ${markerColour} ${amount * 100}%, ${line})`;
      if (numbered) {
        const done = index < active && amount === 1;
        marker.style.borderColor = ink;
        if (solid) {
          marker.style.backgroundColor = ink;
          marker.style.color = amount ? "var(--lg-dyn-role-button_primary_text)" : "var(--lg-dyn-role-text_muted)";
        } else if (done && doneSteps === "filled") {
          marker.style.backgroundColor = brand;
          marker.style.color = "var(--lg-dyn-role-button_primary_text)";
        } else {
          marker.style.backgroundColor = amount ? `color-mix(in srgb, ${markerColour} ${amount * 15}%, transparent)` : "transparent";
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
      if (entering && reveal && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        reveals.forEach(animation => animation.cancel());
        reveals = cells.flatMap(({ item }, index) => index && item.animate ? [item.animate(
          [{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: index * (options.limit?.gap_s ?? 0.2) * 1000, fill: "backwards" },
        )] : []);
      }
      const current = fromValue ? stepFromValue(props.current_step_value, items.length)
        : props.current_step_from === "fixed" ? Math.min(items.length, props.current ?? 1) - 1
        : screenStep === null ? null : items === screenSegments || props.step_names?.length
          ? items.findIndex(item => item.screens.includes(engine.config.sections[engine.current()]!.section_public_id)) : screenStep;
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
        if (solid) label.style.color = here ? text : "var(--lg-dyn-role-text_muted)";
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
      reveals.forEach(animation => animation.cancel());
      reveals = [];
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

function renderPart(comp: LgComponentConfig, host: HTMLElement): boolean {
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
  const authored = comp as typeof comp & { dyn?: Options; progress_colour?: string; progress_gap_s?: number };
  const settings: InPageProgressProps = comp.props ?? {};
  const hasSettings = look === "filled_circles" || settings.current_step_from !== undefined || settings.current !== undefined || settings.labels !== undefined ||
    settings.size !== undefined || authored.progress_colour || authored.dyn?.steps || authored.dyn?.limit;
  // A short list on the part can label a fixed step independently of the funnel's progress map.
  const items = settings.step_names?.length ? settings.step_names.map((label, index) => ({
    label, screens: (segments.length ? segments : screenSegments)[index]?.screens ?? [],
  })) : segments.length || !hasSettings ? segments : screenSegments;
  if (!items.length) {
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
  const options = authored.dyn ?? {};
  const view = drawSteps(root, look, settings, items, authored.progress_gap_s === undefined ? options :
    { ...options, limit: { ...options.limit, gap_s: authored.progress_gap_s } }, authored.progress_colour ?? brand);
  views.set(host, view);
  view.draw(currentStep());
  return true;
}

function receivePlayMap(event: MessageEvent): void {
  if (event.source !== window.parent.parent || event.data?.type !== "lg-p12-play-progress") return;
  const map: unknown = event.data.segments;
  if (!Array.isArray(map) || !map.length || map.length > 8 || !map.every(s => s && typeof s.label === "string" &&
    Array.isArray(s.screens) && s.screens.every((id: unknown) => typeof id === "string"))) return;
  segments = map;
  engine.config.sections.forEach((section, index) => {
    const el = engine.sectionEl(index);
    if (!el) return;
    for (const comp of section.components) {
      if (comp.type !== "InPageProgress") continue;
      const id = (comp as typeof comp & { dyn_id?: string }).dyn_id || comp.question_id;
      const host = el.querySelector<HTMLElement>('[data-lg-dyn-id="' + CSS.escape(id) + '"]');
      if (host) renderPart(comp, host);
    }
  });
  const active = engine.sectionEl(engine.current());
  if (active) drawViews(active);
}

runtime.register("inpage-progress", {
  boot(api) {
    if (engine) window.removeEventListener(EVENT_DYN_VARS, refresh);
    for (const view of views.values()) view.leave();
    engine = api;
    if (api.config.quote_id === "lgq_preview" && document.getElementById("lg-funnel-root")?.getAttribute("data-lg-preview") === "1") {
      window.addEventListener("message", receivePlayMap);
    }
    views.clear();
    const config: typeof api.config & { dyn?: { quote?: { progress?: ProgressSettings } } } = api.config;
    screenSegments = api.config.sections.filter(s => !("display_mode" in s && s.display_mode === "popup")).slice(0, 8)
      .map(s => ({ label: s.headline || s.section_public_id, screens: [s.section_public_id] }));
    segments = config.dyn?.quote?.progress?.sections?.segments ?? [];
    if (segments.some(segment => segment.spans)) window.addEventListener(EVENT_DYN_VARS, refresh);
  },
  renderComponent: renderPart,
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
