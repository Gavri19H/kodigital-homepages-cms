import type { LgSectionConfig } from "../../../runtime/state";
import type { LgDynEngineApi } from "../../client/hooks";
import type { CalcNode } from "../../shared/variables";
import { notifyVars } from "./resolve";

export const EVENT_TIMER_END = "lg-dyn-timer-end";
const STORAGE_PREFIX = "lgd:t:";
const DAY_MS = 86_400_000;

type TimerDefinition = { id: string; start: string; seconds: number };
type Timer = TimerDefinition & { started: number | undefined; announced: boolean };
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

  function readStart(key: string): number | undefined {
    const raw = withStorage(store => store.getItem(key));
    if (raw == null) return;
    try {
      const entry = JSON.parse(raw);
      if (Number.isFinite(entry?.exp) && entry.exp > now() && Number.isFinite(entry.v)) return entry.v;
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
  for (const key of storedKeys) readStart(key);
  return { readStart, withStorage };
}

export function createTimers(engine: LgDynEngineApi, now: () => number) {
  const prefix = STORAGE_PREFIX + engine.config.quote_id + ":";
  const timers = new Map<string, Timer>();
  let interval: number | undefined;
  const definitions = timerDefinitions(engine.config);
  const { readStart, withStorage } = timerStorage(now, definitions.map(timer => prefix + timer.id));
  for (const definition of definitions) {
    const key = prefix + definition.id;
    timers.set(key, { ...definition, started: readStart(key), announced: false });
  }

  function remaining(timer: Timer): number {
    if (timer.started === undefined) return timer.seconds;
    return Math.max(0, Math.ceil((timer.started + timer.seconds * 1000 - now()) / 1000));
  }

  function update(reason: "boot" | "enter" | "tick"): void {
    const changed: string[] = [];
    const finished: string[] = [];
    let running = false;
    for (const timer of timers.values()) {
      if (timer.started === undefined) continue;
      const active = remaining(timer) > 0;
      if (!active && timer.announced) continue;
      const ref = "timer:" + timer.id;
      if (reason === "tick" || (!active && reason === "enter")) changed.push(ref);
      if (active) {
        running = true;
      } else {
        timer.announced = true;
        finished.push(ref);
      }
    }
    if (running && interval === undefined) {
      interval = setInterval(() => update("tick"), 1000);
    } else if (!running && interval !== undefined) {
      clearInterval(interval);
      interval = undefined;
    }
    if (changed.length) notifyVars(changed);
    if (finished.length) {
      const announce = () => {
        for (const id of finished) window.dispatchEvent(new CustomEvent(EVENT_TIMER_END, { detail: { id } }));
      };
      // Other packs can subscribe during boot and read the restored value in their listener.
      if (reason === "boot") void Promise.resolve().then(announce);
      else announce();
    }
  }

  function begin(key: string, timer: Timer): void {
    const start = now();
    timer.started = start;
    timer.announced = false;
    withStorage(store => store.setItem(key, JSON.stringify({ exp: start + timer.seconds * 1000 + DAY_MS, v: start })));
  }

  update("boot");
  return {
    enter(section: LgSectionConfig): void {
      for (const [key, timer] of timers) {
        if (timer.start !== section.section_public_id || timer.started !== undefined) continue;
        // Another tab may have started this timer since this page was opened.
        timer.started = readStart(key);
        if (timer.started === undefined) begin(key, timer);
      }
      update("enter");
    },
    // A price-list button was tapped: its timers start again from their full length.
    restart(): void {
      // PRICE_LIST_START (../timer-start.ts), written out so the l1 pack keeps its exact bytes.
      for (const [key, timer] of timers) if (timer.start === "@price_list") begin(key, timer);
      update("tick");
    },
    value(id: string): number | undefined {
      const timer = timers.get(prefix + id);
      return timer && remaining(timer);
    },
    ended(id: string): boolean {
      const timer = timers.get(prefix + id);
      return timer?.started !== undefined && remaining(timer) === 0;
    },
  };
}
