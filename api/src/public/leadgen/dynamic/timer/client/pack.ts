import type { LgDynRuntime } from "../../client/hooks";
import { timerDefinitions } from "../../l1/client/timers";
import { PRICE_LIST_START } from "../../l1/timer-start";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";
import { readTimerProps, type TimerLook } from "../model";
import { renderTimer, renderTimerDigits, timerText } from "../render";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;

type TimerView = {
  ref: string;
  total: number;
  look: TimerLook;
  root: HTMLElement;
  digits: HTMLElement;
  fill: HTMLElement | null;
  smoothStart?: string;
  barAnimation?: Animation;
  seconds?: number;
};
let definitions: ReturnType<typeof timerDefinitions> = [];
const views = new Map<HTMLElement, TimerView>();
const started = new Set<string>();
let interval: number | undefined;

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

function draw(view: TimerView, restart = false): void {
  const value = runtime.vars(view.ref);
  // Until the Values pack boots, the quote supplies the starting digits. Only Values advances the clock.
  const hasValue = typeof value === "number" && Number.isFinite(value);
  const seconds = hasValue ? Math.max(0, Math.floor(value)) : view.seconds ?? view.total;
  drawBar(view, seconds, hasValue, restart);
  if (seconds === view.seconds) return;
  const clock = timerText(seconds);
  if (view.digits.children.length !== clock.length) {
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
    for (const view of views.values()) view.barAnimation?.cancel();
    views.clear();
    started.clear();
    syncInterval();
    definitions = timerDefinitions(api.config);
  },
  renderComponent(comp, host) {
    if (comp.type !== "Timer") return false;
    views.get(host)?.barAnimation?.cancel();
    markRuleHost(comp, host);
    const props = readTimerProps(comp.props);
    const timer = definitions.find(def => def.id === props.timer_id);
    if (!timer || !Number.isFinite(timer.seconds) || timer.seconds < 0) {
      host.innerHTML = renderTimer(comp);
      views.delete(host);
    } else {
      const look = props.digits_look ?? "plain";
      const selector = `[data-lg-timer="${look}"]`;
      let root = host.querySelector<HTMLElement>(selector);
      if (!root) {
        host.innerHTML = renderTimer(comp, definitions);
        root = host.querySelector<HTMLElement>(selector)!;
      }
      const view: TimerView = {
        ref: "timer:" + timer.id, total: timer.seconds, look, root,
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
