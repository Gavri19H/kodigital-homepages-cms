import type { TimerEnd, TimerFace } from "../../r6-p12/types";
import type { LgDynRuntime } from "../../client/hooks";
import { timerDefinitions } from "../../l1/client/timers";
import { PRICE_LIST_START } from "../../l1/timer-start";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";
import { readTimerProps, type TimerLook, type TimerProps } from "../model";
import { renderTimer, renderTimerDigits, timerText } from "../render";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;

type DigitChange = Exclude<TimerProps["digits_change"], "tick" | undefined>;
type LastMinute = Exclude<TimerProps["last_minute"], "nothing" | undefined>;
const changeAttribute = "data-lg-timer-change";
const lastMinuteAttribute = "data-lg-timer-last-minute";
const stylePrefix = "lg-dyn-timer-";
const pulseSelector = `[${lastMinuteAttribute}="pulses"]`;
const brandColour = "color:var(--lg-dyn-role-brand_primary,var(--lg-primary))";
const styles = {
  flip: `
    [data-lg-timer-from]{visibility:hidden}
    [data-lg-timer-change="flip"] > *{grid-area:1 / 1}
    @media (prefers-reduced-motion: no-preference){
      @keyframes lg-dyn-timer-flip-out{from{visibility:visible;transform:rotateX(0)}to{visibility:visible;transform:rotateX(90deg)}}
      @keyframes lg-dyn-timer-flip-in{from{transform:rotateX(-90deg)}to{transform:rotateX(0)}}
      [data-lg-timer-change="flip"]{perspective:8em}
      [data-lg-timer-from]::before{content:attr(data-lg-timer-from)}
      [data-lg-timer-from]{animation:lg-dyn-timer-flip-out 160ms ease-in}
      [data-lg-timer-change="flip"] > [data-lg-timer-digit]{animation:lg-dyn-timer-flip-in 160ms 160ms ease-out backwards}
    }`,
  slide_down: `
    @media (prefers-reduced-motion: no-preference){
      @keyframes lg-dyn-timer-slide-down{from{transform:translateY(-100%)}to{transform:translateY(0)}}
      [data-lg-timer-change="slide_down"]{overflow:hidden}
      [data-lg-timer-change="slide_down"] > [data-lg-timer-digit]{animation:lg-dyn-timer-slide-down 240ms ease-out}
    }`,
  turns_brand_colour: `[${lastMinuteAttribute}="turns_brand_colour"]{${brandColour}}`,
  pulses: `
    @media (prefers-reduced-motion: no-preference){
      ${pulseSelector} > :is([data-lg-timer-digit],[data-lg-timer-slot]){animation:lg-dyn-pulse 1s ease-in-out infinite}
    }
    @media (prefers-reduced-motion: reduce){${pulseSelector}{${brandColour}}}`,
};

function installStyle(effect: DigitChange | LastMinute): void {
  const id = stylePrefix + effect;
  if (document.getElementById(id)) return;
  const style = document.createElement("style");
  style.setAttribute("id", id);
  style.textContent = styles[effect];
  document.head.appendChild(style);
}

type TimerView = {
  face?: TimerFace;
  ref: string;
  total: number;
  look: TimerLook;
  root: HTMLElement;
  digits: HTMLElement;
  change?: DigitChange;
  lastMinute?: LastMinute;
  fill: HTMLElement | null;
  smoothStart?: string;
  // At zero with no stored ending: the catalogue default "Hide the timer". A stored ending is the r6-p12 pack's.
  hideAtZero: boolean;
  barAnimation?: Animation;
  seconds?: number;
};
let definitions: ReturnType<typeof timerDefinitions> = [];
const views = new Map<HTMLElement, TimerView>();
const started = new Set<string>();
let interval: number | undefined;
let reducedMotion: MediaQueryList | undefined;

function drawBar(view: TimerView, seconds: number, hasValue: boolean, restart: boolean): void {
  const fill = view.fill;
  if (!fill) return;
  const moving = hasValue && seconds > 0 && view.smoothStart !== undefined && typeof fill.animate === "function"
    && (seconds < view.total || started.has(view.smoothStart));
  if (!restart && seconds === view.seconds && moving === Boolean(view.barAnimation)) return;
  view.barAnimation?.cancel();
  const width = (left: number) => (view.total > 0 ? Math.min(1, left / view.total) * 100 : 0) + "%";
  fill.style.width = width(seconds);
  // Values reports whole seconds. Interpolate only to its next tick, including the last second.
  view.barAnimation = moving ? fill.animate([{ width: fill.style.width }, { width: width(seconds - 1) }],
    { duration: 1000, easing: "linear", fill: "forwards" }) : undefined;
}

function drawChangingDigits(view: TimerView, clock: string, change: DigitChange, animate: boolean): void {
  const previous = view.digits.textContent ?? "";
  if (view.seconds === undefined || previous.replace(/\d/g, "0") !== clock.replace(/\d/g, "0")) {
    // The slot holds its place (and its pulse) while the numeral inside it turns or slides.
    view.digits.innerHTML = Array.from(clock, digit => !/\d/.test(digit) ? `<span>${digit}</span>`
      : `<span data-lg-timer-slot style="display:grid">${renderTimerDigits(view.look, digit)}</span>`).join("");
  }
  Array.from(view.digits.children).forEach((slot, index) => {
    const face = slot.children[0];
    if (!face) return; // Separator.
    const digit = clock.charAt(index);
    // Seconds and minutes keep their positions when the hours column appears or disappears.
    const before = previous.charAt(index + previous.length - clock.length);
    if (animate && before && before !== digit) {
      const next = face.cloneNode(false) as HTMLElement;
      next.textContent = digit;
      slot.textContent = "";
      slot.appendChild(next);
      if (change === "flip") {
        // The outgoing card paints the old numeral without adding it to the readable clock text.
        face.textContent = "";
        face.removeAttribute("data-lg-timer-digit");
        face.setAttribute("data-lg-timer-from", before);
        slot.appendChild(face);
      }
      slot.setAttribute(changeAttribute, change);
    } else {
      if (slot.hasAttribute(changeAttribute)) {
        slot.removeAttribute(changeAttribute);
        const outgoing = slot.children[1];
        if (outgoing) slot.removeChild(outgoing);
      }
      if (face.textContent !== digit) face.textContent = digit;
    }
  });
}

function draw(view: TimerView, restart = false): void {
  const value = runtime.vars(view.ref);
  // Until the Values pack boots, the quote supplies the starting digits. Only Values advances the clock.
  const hasValue = typeof value === "number" && Number.isFinite(value);
  const seconds = hasValue ? Math.max(0, Math.floor(value)) : view.seconds ?? view.total;
  drawBar(view, seconds, hasValue, restart);
  if (view.hideAtZero) {
    const ended = hasValue && seconds === 0 && runtime.c("ruleValue", "dyn:l1:timer_" + view.ref.slice(6) + "_ended") === true;
    // The root carries an inline display, so the hidden attribute alone would leave it painted.
    if (view.root.hidden !== ended) { view.root.hidden = ended; view.root.style.display = ended ? "none" : "grid"; }
  }
  if (seconds === view.seconds) return;
  const clock = timerText(seconds, view.face);
  if (view.lastMinute) {
    const active = seconds > 0 && seconds <= 60;
    if (active !== view.digits.hasAttribute(lastMinuteAttribute)) {
      if (active) view.digits.setAttribute(lastMinuteAttribute, view.lastMinute);
      else view.digits.removeAttribute(lastMinuteAttribute);
    }
  }
  if (view.change) {
    reducedMotion ??= window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const animate = view.seconds !== undefined && seconds > 0 && reducedMotion?.matches === false;
    drawChangingDigits(view, clock, view.change, animate);
  } else if (view.digits.children.length !== clock.length) {
    view.digits.innerHTML = renderTimerDigits(view.look, clock);
  } else {
    Array.from(view.digits.children).forEach((cell, index) => {
      const digit = clock.charAt(index);
      if (cell.textContent !== digit) cell.textContent = digit;
    });
  }
  view.root.setAttribute("aria-label", clock);
  if (view.seconds === undefined) {
    view.root.removeAttribute("aria-hidden");
    view.root.querySelector<HTMLElement>("[data-lg-timer-face]")!.hidden = false;
  }
  view.seconds = seconds;
}

function release(host: HTMLElement, view: TimerView): void {
  views.delete(host);
  view.barAnimation?.cancel();
  if (view.lastMinute) view.digits.removeAttribute(lastMinuteAttribute);
  if (view.change && view.seconds !== undefined) view.digits.innerHTML = renderTimerDigits(view.look, timerText(view.seconds, view.face));
  for (const effect of [view.change, view.lastMinute]) {
    if (!effect || Array.from(views.values()).some(other => other.change === effect || other.lastMinute === effect)) continue;
    const style = document.getElementById(stylePrefix + effect);
    if (style) document.head.removeChild(style);
  }
}

function syncInterval(): void {
  const ticking = Array.from(views.values()).some(view => view.seconds !== 0);
  if (ticking && interval === undefined) {
    interval = setInterval(() => {
      for (const view of views.values()) if (view.seconds !== 0) draw(view);
      syncInterval();
    }, 1000);
  } else if (!ticking && interval !== undefined) {
    clearInterval(interval);
    interval = undefined;
  }
}

// At full width, a timer waiting for its start and a timer in its first second have the same value.
function startBars(start: string): void {
  if (!definitions.some(timer => timer.start === start)) return;
  started.add(start);
  for (const view of views.values()) if (view.smoothStart === start) draw(view, start === PRICE_LIST_START);
}

// Values restarts price-list timers on this tap (l1/client/pack-calc.ts:102–108).
window.addEventListener("button_tapped", event => {
  if ((event as CustomEvent<{ action?: string }>).detail?.action === "price_list") startBars(PRICE_LIST_START);
});

window.addEventListener(EVENT_DYN_VARS, event => {
  const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
  for (const view of views.values()) {
    if (!ids?.length || ids.includes(view.ref)) draw(view);
  }
  syncInterval();
});

runtime.register("timer", {
  boot(api) {
    for (const [host, view] of views) release(host, view);
    started.clear();
    syncInterval();
    definitions = timerDefinitions(api.config);
  },
  renderComponent(comp, host) {
    if (comp.type !== "Timer") return false;
    const previous = views.get(host);
    if (previous) release(host, previous);
    markRuleHost(comp, host);
    const props = readTimerProps(comp.props);
    const dyn = (comp as typeof comp & { dyn?: { timer_face?: TimerFace; timer_end?: TimerEnd } }).dyn;
    const face = dyn?.timer_face;
    const timer = definitions.find(def => def.id === props.timer_id);
    if (!timer || !Number.isFinite(timer.seconds) || timer.seconds < 0) {
      host.innerHTML = renderTimer(comp, undefined, face);
    } else {
      const look = props.digits_look ?? "plain";
      const change = props.digits_change === "tick" ? undefined : props.digits_change;
      const lastMinute = props.last_minute === "nothing" ? undefined : props.last_minute;
      if (change) installStyle(change);
      if (lastMinute) installStyle(lastMinute);
      const selector = `[data-lg-timer="${look}"]`;
      let root = host.querySelector<HTMLElement>(selector);
      if (!root) {
        host.innerHTML = renderTimer(comp, definitions, face);
        root = host.querySelector<HTMLElement>(selector)!;
      }
      const view: TimerView = {
        face, ref: "timer:" + timer.id, total: timer.seconds, look, root, change, lastMinute, hideAtZero: !dyn?.timer_end?.action,
        digits: root.querySelector<HTMLElement>("[data-lg-timer-digits]")!,
        fill: root.querySelector<HTMLElement>("[data-lg-timer-fill]"),
        smoothStart: look === "bar_empties" && props.bar_that_empties !== "second" ? timer.start : undefined,
      };
      views.set(host, view);
      draw(view);
    }
    syncInterval();
    return true;
  },
  screenEnter(_index, section) {
    if (!started.has(section.section_public_id)) startBars(section.section_public_id);
  },
});
