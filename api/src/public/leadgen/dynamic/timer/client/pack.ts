import type { LgDynRuntime } from "../../client/hooks";
import { timerDefinitions } from "../../l1/client/timers";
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
  seconds?: number;
};
let definitions: ReturnType<typeof timerDefinitions> = [];
const views = new Map<HTMLElement, TimerView>();
let interval: number | undefined;

function draw(view: TimerView): void {
  const value = runtime.vars(view.ref);
  // Until the Values pack boots, the quote supplies the starting digits. Only Values advances the clock.
  const seconds = typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value)) : view.seconds ?? view.total;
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
  if (view.fill) view.fill.style.width = (view.total > 0 ? Math.min(1, seconds / view.total) * 100 : 0) + "%";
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

window.addEventListener(EVENT_DYN_VARS, event => {
  const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
  for (const view of views.values()) {
    if (!ids?.length || ids.includes(view.ref)) draw(view);
  }
  syncInterval();
});

runtime.register("timer", {
  boot(api) {
    views.clear();
    syncInterval();
    definitions = timerDefinitions(api.config);
  },
  renderComponent(comp, host) {
    if (comp.type !== "Timer") return false;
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
      };
      views.set(host, view);
      draw(view);
    }
    syncInterval();
    return true;
  },
});
