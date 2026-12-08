import type { conditionMet } from "../../../runtime/dependencies";
import type { LgSectionConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { PopupRule, PopupsSettings } from "../popups-model";
import type { isOpen, open } from "./popup";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
export interface L7Runtime extends LgDynRuntime {
  createL7Triggers?: typeof createTriggers;
}
interface PopupApi {
  open: typeof open;
  isOpen: typeof isOpen;
  conditionMet: typeof conditionMet;
}
type Section = LgSectionConfig & { display_mode?: string };
type Shown = Record<string, number>;
const visitorMemory = new Map<string, Shown>();
const retention = 90 * 24 * 60 * 60 * 1000;

export function createTriggers(engine: LgDynEngineApi, { open, isOpen, conditionMet }: PopupApi) {
  const config = engine.config as typeof engine.config & { dyn?: { quote?: { popups?: PopupsSettings } } };
  const rules = config.dyn?.quote?.popups?.rules ?? [];
  const polled = rules.filter(({ trigger }) => trigger.kind === "condition" || trigger.kind === "timer_end");
  const lastMet = new Map<PopupRule, boolean>();
  const storageKey = "lg-dyn-l7:" + config.quote_id;
  const shown: Shown = visitorMemory.get(storageKey) ?? Object.create(null);
  visitorMemory.set(storageKey, shown);

  // Merge other tabs' visits with our copy, which also survives failed reads or writes.
  function syncShown(newId?: string): void {
    const now = Date.now();
    let dirty = newId !== undefined;
    try {
      const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}");
      for (const [id, time] of Object.entries(stored)) {
        if (typeof time === "number" && Number.isFinite(time)) {
          shown[id] = Math.max(time, shown[id] ?? time);
        } else dirty = true;
      }
    } catch { /* Storage can be unavailable or contain an incomplete record. */ }
    for (const id of Object.keys(shown)) {
      if (shown[id]! < now - retention) {
        delete shown[id];
        dirty = true;
      }
    }
    if (newId !== undefined) shown[newId] = now;
    if (dirty) {
      try { window.localStorage.setItem(storageKey, JSON.stringify(shown)); } catch { /* Retain the memory copy. */ }
    }
  }
  if (rules.length) syncShown();

  // Rules already shown during the current visit to the screen ("Once per screen visit").
  const shownThisVisit = new Set<string>();

  function eligible(rule: PopupRule): boolean {
    const section: Section | undefined = config.sections[engine.current()];
    return !!section && section.display_mode !== "popup" &&
      (!rule.where.length || rule.where.includes(section.section_public_id)) &&
      !(rule.once === true && (shown[rule.id] ?? -Infinity) >= Date.now() - retention) &&
      !(rule.once === "screen_visit" && shownThisVisit.has(rule.id));
  }

  let opening = false;
  function fire(rule: PopupRule): boolean {
    // "Only when" is read at the moment the trigger fires; a false check leaves the trigger armed.
    if (opening || isOpen() || !eligible(rule) ||
        (rule.show_when && !conditionMet(rule.show_when as Parameters<typeof conditionMet>[0], engine.answers()))) return false;
    const remember = rule.once === true || rule.trigger.kind === "condition";
    if (remember) {
      syncShown();
      if (rule.once === true && shown[rule.id] !== undefined) return false;
    }
    opening = true;
    try {
      if (!open(rule.popup, "rule:" + rule.id, rule.id)) return false;
      if (rule.once === "screen_visit") shownThisVisit.add(rule.id);
      if (remember) syncShown(rule.id);
      return true;
    } finally {
      opening = false;
    }
  }

  let screen = -1;
  let interval: number | undefined;
  const timeouts: number[] = [];

  function stopPolling(): void {
    if (interval === undefined) return;
    window.clearInterval(interval);
    interval = undefined;
  }

  function updatePolling(): void {
    if (screen !== engine.current() || isOpen() || !polled.some(eligible)) stopPolling();
    else if (interval === undefined) interval = window.setInterval(check, 1000);
  }

  function check(): void {
    if (screen !== engine.current()) return;
    for (const rule of polled) {
      if (!eligible(rule)) continue;
      const trigger = rule.trigger;
      let met: boolean;
      if (trigger.kind === "condition") {
        met = conditionMet(trigger.condition as Parameters<typeof conditionMet>[0], engine.answers());
      } else if (trigger.kind === "timer_end") {
        const seconds = window.__LG_DYN__.vars(trigger.timer);
        met = typeof seconds === "number" && Number.isFinite(seconds) && seconds <= 0;
      } else continue;
      const previous = lastMet.get(rule);
      if (!met) lastMet.set(rule, false);
      else if (previous !== true) {
        // A returning visitor needs a fresh false -> true edge for a repeatable condition.
        if (trigger.kind === "condition" && previous === undefined) {
          syncShown();
          if (shown[rule.id] !== undefined) {
            lastMet.set(rule, true);
            continue;
          }
        }
        if (fire(rule)) {
          lastMet.set(rule, true);
          break;
        }
      }
    }
    updatePolling();
  }

  function endScreen(): void {
    screen = -1;
    shownThisVisit.clear();
    for (const timeout of timeouts) window.clearTimeout(timeout);
    timeouts.length = 0;
    stopPolling();
  }

  function screenEnter(index: number, section: Section): void {
    if (section.display_mode === "popup") return stopPolling();
    if (index !== engine.current() || index === screen) return;
    endScreen();
    screen = index;
    for (const rule of rules) {
      const trigger = rule.trigger;
      if (trigger.kind === "timer_end") lastMet.delete(rule);
      if (trigger.kind === "time_on_screen" && eligible(rule)) {
        timeouts.push(window.setTimeout(() => { if (screen === index) fire(rule); }, trigger.seconds * 1000));
      }
    }
    if (polled.some(eligible)) {
      // Screen hooks run inside the engine's visibility pass, including its initial registry boot.
      void Promise.resolve().then(() => { if (screen === index) check(); });
    }
  }

  function screenLeave(index: number, section: Section): void {
    if (index === screen) endScreen();
    else if (section.display_mode === "popup") updatePolling();
  }

  function answer(key: string, value: unknown): void {
    for (const rule of rules) {
      const trigger = rule.trigger;
      if (trigger.kind !== "after_answer" || (trigger.question !== undefined && trigger.question !== key)) continue;
      if (trigger.value !== undefined &&
          !(Array.isArray(value) ? value : [value]).some(item => String(item) === String(trigger.value))) continue;
      if (fire(rule)) break;
    }
    check();
  }

  // "leave" listens to both; "leave_pointer" to the desktop top-edge exit only; "back_press" to back only.
  const onPointer = (kind: string) => kind === "leave" || kind === "leave_pointer";
  const onBack = (kind: string) => kind === "leave" || kind === "back_press";
  const fireOn = (listens: (kind: string) => boolean) => rules.some(rule => listens(rule.trigger.kind) && fire(rule));
  const hasPointer = rules.some(rule => onPointer(rule.trigger.kind));
  const hasBack = rules.some(rule => onBack(rule.trigger.kind));
  const mouseLeave = (event: MouseEvent) => { if (event.clientY <= 0) fireOn(onPointer); };
  const pushGuard = () => window.history.pushState({ lgDynL7: 1 }, "");
  let guarded = false;
  let handledBack = false;
  function popstate(): void {
    if (!guarded) return;
    if (handledBack) pushGuard();
    else {
      guarded = false;
      window.history.back();
    }
    handledBack = false;
  }

  const desktopLeave = hasPointer && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
  if (desktopLeave) document.addEventListener("mouseleave", mouseLeave);
  if (hasBack) {
    try {
      if (window.history.state?.lgDynL7 !== 1) pushGuard();
      guarded = true;
      // The engine installs its back-hook listener immediately after synchronous boot.
      void Promise.resolve().then(() => { if (guarded) window.addEventListener("popstate", popstate); });
    } catch { /* Frame back and desktop exit still work when history is unavailable. */ }
  }

  return {
    answer, screenEnter, screenLeave,
    back(closed: boolean) {
      // Both frame back and every browser popstate call this hook before our history listener.
      handledBack = closed || fireOn(onBack);
      return handledBack || undefined;
    },
    dispose() {
      endScreen();
      guarded = false;
      if (hasBack) window.removeEventListener("popstate", popstate);
      if (desktopLeave) document.removeEventListener("mouseleave", mouseLeave);
    },
  };
}
