import type { LgSectionConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { CalcNode } from "../../shared/variables";
import { finiteNumber, isoDateMillis } from "../calc";
import { PRICE_LIST_START, type TimerDefinition } from "../timer-start";
import { notifyVars } from "./resolve";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  __LG_ENGINE__?: { getState(): { page_view_id: string } };
};

export const EVENT_TIMER_END = "lg-dyn-timer-end";
const STORAGE_PREFIX = "lgd:t:";
const DAY_MS = 86_400_000;

type TimerRun = { exp: number; v: number; screenHandled?: true };
type Timer = TimerDefinition & { run?: TimerRun; announced: boolean; hideStyle?: HTMLStyleElement };
type QuoteVariables = {
  timers?: TimerDefinition[]; unit_from?: Record<string, string>; calcs?: { id: string; tree: CalcNode }[];
};
type QuoteConfig = LgDynEngineApi["config"] & { dyn?: { quote?: { variables?: QuoteVariables } } };

// The public projection of the quote's Variables area.
export function quoteVariables(config: QuoteConfig): QuoteVariables {
  return config.dyn?.quote?.variables ?? {};
}

export function timerDefinitions(config: QuoteConfig): TimerDefinition[] {
  return quoteVariables(config).timers ?? [];
}

export function timerStorage(now: () => number, configuredKeys: string[] = []) {
  // A page without timer definitions still expires old timer envelopes.
  // The getter itself can throw in private browsing.
  function withStorage<T>(operation: (store: Storage) => T): T | undefined {
    try {
      const storage = window.localStorage;
      if (storage) return operation(storage);
    } catch {
      // Private browsing and quota failures still allow a page-local timer.
    }
  }

  function readRun(key: string): TimerRun | undefined {
    const raw = withStorage(store => store.getItem(key));
    if (raw == null) return;
    try {
      const entry = JSON.parse(raw);
      if (Number.isFinite(entry?.exp) && entry.exp > now() && Number.isFinite(entry.v)) return entry;
    } catch {
      // Unreadable envelopes are removed along with expired ones.
    }
    withStorage(store => store.removeItem(key));
  }

  // Snapshot keys before deleting anything: storage can reorder its keys on removal.
  const storedKeys = new Set<string>();
  const count = withStorage(store => store.length) ?? 0;
  for (let i = 0; i < count; i++) {
    const key = withStorage(store => store.key(i));
    if (key?.startsWith(STORAGE_PREFIX)) storedKeys.add(key);
  }
  for (const key of configuredKeys) storedKeys.delete(key);
  for (const key of storedKeys) readRun(key);
  return { readRun, withStorage };
}

function deadline(timer: TimerDefinition, start: number): number {
  if (!timer.counts_to) return start + timer.seconds * 1000;
  const value = window.__LG_DYN__.vars(timer.counts_to.value);
  if (timer.counts_to.kind === "date") {
    if (isoDateMillis(value) === undefined) return start;
    // An ISO date alone is UTC. The time with no offset means midnight in the visitor's zone.
    return Math.max(start, Date.parse(value + "T00:00:00"));
  }
  const end = start + (finiteNumber(value) ?? 0) * 1000;
  return Number.isFinite(end) ? Math.max(start, end) : start;
}

export function createTimers(engine: LgDynEngineApi & { onRecheck?(cb: () => void): void }, now: () => number) {
  const prefix = STORAGE_PREFIX + engine.config.quote_id + ":";
  const timers = new Map<string, Timer>();
  let interval: number | undefined;
  let intervalMs: number | undefined;
  const definitions = timerDefinitions(engine.config);
  const { readRun, withStorage } = timerStorage(now, definitions.map(timer => prefix + timer.id));
  for (const definition of definitions) {
    const key = prefix + definition.id;
    timers.set(key, { ...definition, run: readRun(key), announced: false });
  }

  function millisecondsLeft(timer: Timer, run: TimerRun): number {
    // Timer envelopes expire one day after the deadline. This preserves the sampled
    // duration across reloads, including runs started before a timer's settings changed.
    const end = timer.counts_to ? run.exp - DAY_MS : run.v + timer.seconds * 1000;
    return end - now();
  }

  function remaining(timer: Timer): number {
    if (timer.run) return Math.max(0, Math.ceil(millisecondsLeft(timer, timer.run) / 1000));
    if (!timer.counts_to) return timer.seconds;
    const start = now();
    // Pop-ups and price lists treat zero as the end signal, even while a timer is waiting to start.
    return Math.ceil((deadline(timer, start) - start) / 1000) || timer.seconds;
  }

  function goToScreen(timer: Timer, run: TimerRun): void {
    if (timer.run !== run || run.screenHandled) return;
    const index = engine.config.sections.findIndex(section => section.section_public_id === timer.at_zero_screen);
    if (index < 0) return;
    // The first paint precedes attempt binding. Boot can still restore a different screen
    // and a different set of visible sections until the engine binds the page view.
    if (window.__LG_ENGINE__?.getState().page_view_id === "") {
      const afterBinding = () => goToScreen(timer, run);
      if (engine.onRecheck) engine.onRecheck(afterBinding);
      else setTimeout(afterBinding, 100);
      return;
    }
    const key = prefix + timer.id;
    const stored = readRun(key);
    if (stored && (stored.screenHandled || stored.v !== run.v || stored.exp !== run.exp)) return;
    run.screenHandled = true;
    withStorage(store => store.setItem(key, JSON.stringify(run)));
    // The engine checks its current visible indexes, including the resolved page plan.
    engine.goTo(index);
  }

  function update(reason: "boot" | "enter" | "tick"): void {
    const changed: string[] = [];
    const finished: { timer: Timer; run: TimerRun }[] = [];
    let nextMs: number | undefined;
    for (const timer of timers.values()) {
      if (!timer.run) continue;
      const left = millisecondsLeft(timer, timer.run);
      const active = left > 0;
      if (!active && timer.announced) continue;
      const ref = "timer:" + timer.id;
      if (reason === "tick" || (reason === "enter" && (!active || timer.counts_to))) changed.push(ref);
      if (active) {
        // A local midnight or a picked duration can land between ticks of the shared clock.
        const delay = timer.counts_to || timer.at_zero ? Math.ceil(left) : 1000;
        nextMs = Math.min(nextMs ?? 1000, delay);
      } else {
        timer.announced = true;
        finished.push({ timer, run: timer.run });
        if (timer.at_zero === "hide_parts") {
          // A refill replaces the spans. This also matches spans created when a pop-up opens later.
          const style = document.createElement("style");
          style.textContent = `[data-lg-var="timer:${CSS.escape(timer.id)}"]{display:none!important}`;
          timer.hideStyle = document.head.appendChild(style);
        }
      }
    }
    if (nextMs !== intervalMs) {
      if (interval !== undefined) clearInterval(interval);
      interval = nextMs === undefined ? undefined : setInterval(() => update("tick"), nextMs);
      intervalMs = nextMs;
    }
    if (changed.length) notifyVars(changed);
    if (finished.length) {
      const announce = () => {
        for (const { timer, run } of finished) {
          window.dispatchEvent(new CustomEvent(EVENT_TIMER_END, { detail: { id: "timer:" + timer.id } }));
          if (timer.at_zero === "go_screen" && timer.announced && !run.screenHandled) {
            // screenEnter can run inside a visibility pass. Finish that pass before navigating.
            void Promise.resolve().then(() => goToScreen(timer, run));
          }
        }
      };
      // Other packs can subscribe during boot and read the restored value in their listener.
      if (reason === "boot") void Promise.resolve().then(announce);
      else announce();
    }
  }

  function begin(key: string, timer: Timer): void {
    const start = now();
    const run = { exp: deadline(timer, start) + DAY_MS, v: start };
    timer.run = run;
    timer.announced = false;
    if (timer.hideStyle) {
      document.head.removeChild(timer.hideStyle);
      timer.hideStyle = undefined;
    }
    withStorage(store => store.setItem(key, JSON.stringify(run)));
  }

  update("boot");
  return {
    enter(section: LgSectionConfig): void {
      for (const [key, timer] of timers) {
        if (timer.start !== section.section_public_id || timer.run) continue;
        // Another tab may have started this timer since this page was opened.
        timer.run = readRun(key);
        if (!timer.run) begin(key, timer);
      }
      update("enter");
    },
    // A price-list button was tapped: its timers start again from their full length.
    restart(): void {
      for (const [key, timer] of timers) if (timer.start === PRICE_LIST_START) begin(key, timer);
      update("tick");
    },
    // A Timer part may repeat its own clock after expiry. Other clocks keep their deadlines.
    restartEnded(id: string): boolean {
      const key = prefix + id;
      const timer = timers.get(key);
      const start = now();
      if (!timer?.run || !timer.announced || remaining(timer) !== 0 || deadline(timer, start) <= start) return false;
      begin(key, timer);
      update("tick");
      return true;
    },
    value(id: string): number | undefined {
      const timer = timers.get(prefix + id);
      return timer && remaining(timer);
    },
    ended(id: string): boolean {
      const timer = timers.get(prefix + id);
      return timer?.run !== undefined && remaining(timer) === 0;
    },
  };
}
