import type { conditionMet } from "../../../runtime/dependencies";
import type { LgSectionConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { ButtonAction } from "../../l4/shared/types";
import { POPUP_ENDED_EVENT, type PopupRule, type PopupsSettings } from "../popups-model";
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
type PopupButton = Section["components"][number] & { dyn?: { button_action?: ButtonAction } };
type PopupConfig = { dyn?: { quote?: { popups?: PopupsSettings } } };
type OpenedRule = { rule: PopupRule; from: number };
type Shown = Record<string, number>;
// Sent by l10/client/paypro.ts: back from PayPro on a freshly loaded page, unpaid.
const UNPAID_BACK = "lg-dyn-unpaid-back";
const visitorMemory = new Map<string, Shown>();
const retention = 90 * 24 * 60 * 60 * 1000;

function handlesOverlap(rule: PopupRule): boolean {
  const choice = rule.if_another_open;
  return choice === "wait_then_open" || choice === "replace" || choice === "open_top";
}

// "leave" listens to both pointer exit and Back. The other two listen to one gesture.
const onPointer = (kind: string) => kind === "leave" || kind === "leave_pointer";
const onBack = (kind: string) => kind === "leave" || kind === "back_press";
const exitRule = (rule: PopupRule) => onPointer(rule.trigger.kind) || onBack(rule.trigger.kind);

// A first-screen Visual can boot before L7. With reduced motion its only report
// is synchronous. Keep those reports until the engine has bound the pop-up sections.
function captureBootPercents(): (() => Event[]) | undefined {
  const raw = typeof document !== "undefined" && document.getElementById?.("lg-config")?.textContent;
  if (!raw || !raw.includes('"part_percent"')) return;
  const root = document.getElementById("lg-funnel-root");
  if (!root || root.getAttribute("data-lg-ready") === "1") return;
  try {
    const config: PopupConfig = JSON.parse(raw);
    if (!config.dyn?.quote?.popups?.rules.some(rule => rule.trigger.kind === "part_percent")) return;
  } catch { return; }
  const reports: Event[] = [];
  const collect = (event: Event) => { reports.push(event); };
  window.addEventListener("part_percent", collect);
  return () => {
    window.removeEventListener("part_percent", collect);
    return reports;
  };
}
let takeBootPercents = captureBootPercents();

export function createTriggers(engine: LgDynEngineApi, { open, isOpen, conditionMet }: PopupApi) {
  const config = engine.config as typeof engine.config & PopupConfig;
  const rules = config.dyn?.quote?.popups?.rules ?? [];
  const polled = rules.filter(({ trigger }) => trigger.kind === "condition" || trigger.kind === "timer_end");
  const polledWhileOpen = polled.filter(handlesOverlap);
  const percentRules = rules.flatMap(rule => {
    const trigger = rule.trigger;
    return trigger.kind === "part_percent" ? [{ rule, trigger }] : [];
  });
  let pendingPercent: Set<typeof percentRules[number]> | undefined;
  let bootPercents = takeBootPercents?.();
  takeBootPercents = undefined;
  const canWait = rules.some(rule => rule.if_another_open === "wait_then_open");
  const waiting = new Set<PopupRule>();
  // A closing dialog (including one underneath a stack) leaves at the end of its animation.
  const popupSections = new Set<number>();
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

  let screen = -1;
  let opening: PopupRule | undefined;
  const unconverted = new Map<string, OpenedRule>();
  let dismissedScreen = -1;
  let blockedExitScreen = -1;
  let closingScreen = -1;
  let thenScreen: string | undefined;

  function onDismissedVisit(freshExit = false): boolean {
    const current = engine.current();
    if (freshExit) return current === blockedExitScreen;
    return current === dismissedScreen || (closingScreen >= 0 && current !== closingScreen) ||
      (thenScreen !== undefined && config.sections[current]?.section_public_id === thenScreen);
  }

  function blocksAfterDecline({ rule, from }: OpenedRule, reason?: string): boolean {
    const setting = rule.exit?.never_right_after;
    if (setting !== undefined) return setting && reason !== "screen" && reason !== "timeout";
    // Older rules keep their exitShown guard (origin/main:src/client/controller.ts:1836) and dismissal navigation.
    return engine.current() !== from || exitRule(rule) || reason === "back" || thenScreen !== undefined;
  }

  function fire(rule: PopupRule, freshExit = false): boolean {
    if (closingScreen >= 0 || onDismissedVisit(freshExit)) return false;
    const wait = rule.if_another_open === "wait_then_open";
    // A synchronous hook inside open() can queue a different rule before open() returns.
    if (waiting.has(rule) || opening === rule || (opening && !wait)) return false;
    const busy = opening !== undefined || isOpen();
    if (busy && !handlesOverlap(rule)) return false;
    // close() drops isOpen before its animation and popup_closed. An answer or timeout
    // during that gap must not replace the exiting dialog and preempt its dismissal.
    if (!busy && unconverted.size) {
      for (const popup of unconverted.values()) {
        if (blocksAfterDecline(popup)) return false;
      }
    }
    // "Only when" is read at the moment the trigger fires; a false check leaves the trigger armed.
    if (!eligible(rule) ||
        (rule.show_when && !conditionMet(rule.show_when as Parameters<typeof conditionMet>[0], engine.answers()))) return false;
    const remember = rule.once === true || rule.trigger.kind === "condition";
    if (remember) {
      syncShown();
      if (rule.once === true && shown[rule.id] !== undefined) return false;
    }
    if (wait && (busy || popupSections.size > 0)) {
      if (screen === engine.current()) waiting.add(rule);
      return false;
    }
    opening = rule;
    try {
      const source = "rule:" + rule.id;
      const opened = rule.if_another_open === "open_top"
        ? open(rule.popup, source, rule.id, true) : open(rule.popup, source, rule.id);
      if (!opened) return false;
      if (rule.once === "screen_visit") shownThisVisit.add(rule.id);
      if (remember) syncShown(rule.id);
      if (polled.includes(rule)) lastMet.set(rule, true);
      return true;
    } finally {
      opening = undefined;
    }
  }

  let polling: { rules: PopupRule[]; interval: number } | undefined;
  const timeouts: number[] = [];

  function stopPolling(): void {
    if (polling) window.clearInterval(polling.interval);
    polling = undefined;
  }

  function updatePolling(): void {
    const candidates = isOpen() || popupSections.size > 0 ? polledWhileOpen : polled;
    if (screen !== engine.current() || onDismissedVisit() || !candidates.some(eligible)) return stopPolling();
    if (polling?.rules === candidates) return;
    stopPolling();
    polling = { rules: candidates, interval: window.setInterval(() => check(candidates), 1000) };
  }

  function triggerMet(trigger: PopupRule["trigger"]): boolean {
    if (trigger.kind === "condition") {
      return conditionMet(trigger.condition as Parameters<typeof conditionMet>[0], engine.answers());
    }
    if (trigger.kind === "timer_end") {
      const seconds = window.__LG_DYN__.vars(trigger.timer);
      return typeof seconds === "number" && Number.isFinite(seconds) && seconds <= 0;
    }
    return true;
  }

  function check(candidates = polled): void {
    if (screen !== engine.current() || onDismissedVisit()) return;
    for (const rule of candidates) {
      if (waiting.has(rule) || !eligible(rule)) continue;
      const trigger = rule.trigger;
      const met = triggerMet(trigger);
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
        if (fire(rule)) break;
      }
    }
    updatePolling();
  }

  function popupShown(event: Event): void {
    const { rule, popup } = (event as CustomEvent<{ rule?: string; popup: string }>).detail;
    let source: PopupRule | undefined;
    if (rule === undefined) {
      // Button opens use the section's first manual rule, as in popup.ts's popupRule().
      const manual = rules.find(item => item.popup === popup && item.trigger.kind === "manual");
      if (manual?.exit?.never_right_after) source = manual;
    } else if (opening?.id === rule) source = opening;
    if (source) unconverted.set(popup, { rule: source, from: engine.current() });
  }

  function partPercent(event: Event): void {
    if (bootPercents) {
      bootPercents.push(event);
      return;
    }
    const pending = pendingPercent;
    const detail = (event as CustomEvent<{ part: string; section: string; percent: number }>).detail;
    if (!pending?.size || screen !== engine.current() || !detail || detail.section !== config.sections[screen]?.section_public_id ||
        !Number.isInteger(detail.percent) || detail.percent > 100) return;
    for (const entry of pending) {
      if (entry.trigger.part !== detail.part || entry.trigger.percent > detail.percent) continue;
      // Consume the crossing before open() can synchronously run other hooks.
      pending.delete(entry);
      fire(entry.rule);
    }
  }

  function visualStarted(event: Event): void {
    const index = engine.current();
    if (bootPercents || index === screen) return;
    const section: Section | undefined = config.sections[index];
    const detail = (event as CustomEvent<{ part: string; section: string }>).detail;
    // L6 announces entry before reporting a percent, even when its screenEnter hook runs first.
    if (section && section.display_mode !== "popup" && section.section_public_id === detail?.section &&
        percentRules.some(({ trigger }) => trigger.part === detail.part)) screenEnter(index, section);
  }

  function closeButton(event: Event): void {
    const { action, section, part } = (event as CustomEvent<{ action: string; section: string; part: string }>).detail;
    thenScreen = undefined;
    const opened = unconverted.get(section);
    if (action !== "popup_close" || !opened || opened.rule.exit?.never_right_after === false) return;
    const popup = config.sections.find(item => item.section_public_id === section);
    const button: PopupButton | undefined = popup?.components.find(item => item.question_id === part);
    // Close then go to can wait for the engine to bind the attempt. Keep its authored
    // destination until that navigation or another tap, including under reduced motion.
    const destination = button?.dyn?.button_action?.then_screen;
    if (destination !== config.sections[engine.current()]?.section_public_id) thenScreen = destination;
  }

  function popupConverted(event: Event): void {
    unconverted.delete((event as CustomEvent<{ popup: string }>).detail.popup);
  }

  function popupEnded(event: Event): void {
    const { popup, reason } = (event as CustomEvent<{ popup: string; reason: string }>).detail;
    const closed = unconverted.get(popup);
    unconverted.delete(popup);
    if (closed && event.type === "popup_closed" && reason !== "replaced") {
      const current = engine.current();
      const setting = closed.rule.exit?.never_right_after;
      if (blocksAfterDecline(closed, reason)) {
        dismissedScreen = current;
        if (setting === true && current === closed.from) blockedExitScreen = current;
        waiting.clear();
        stopPolling();
      }
      // A close may resume a held navigation synchronously after emitting this event.
      // A queued timed dialog closed in place still releases its ordinary waiters.
      if (setting !== false && (dismissedScreen === current || reason === "x" || reason === "backdrop")) {
        closingScreen = current;
        void Promise.resolve().then(() => { closingScreen = -1; });
      }
    }
    if (!waiting.size) return;
    // finishClose can still close a lower dialog, install a replacement, or advance the screen.
    void Promise.resolve().then(() => {
      if (screen < 0 || screen !== engine.current() || popupSections.size || isOpen()) return;
      for (const rule of waiting) {
        waiting.delete(rule);
        if (triggerMet(rule.trigger) && fire(rule, exitRule(rule))) break;
      }
    });
  }
  const observePopups = rules.length > 0 && typeof window.addEventListener === "function";
  if (observePopups) {
    if (percentRules.length) {
      window.addEventListener("visual_started", visualStarted);
      window.addEventListener("part_percent", partPercent);
      if (bootPercents) void Promise.resolve().then(() => {
        const reports = bootPercents;
        bootPercents = undefined;
        reports?.forEach(partPercent);
      });
    }
    window.addEventListener("button_tapped", closeButton);
    // Observe the lifecycle before another moment listener reacts to the same gesture.
    window.addEventListener("popup_shown", popupShown, true);
    window.addEventListener("popup_converted", popupConverted, true);
    window.addEventListener("popup_closed", popupEnded, true);
    if (canWait) window.addEventListener(POPUP_ENDED_EVENT, popupEnded);
  }

  function endScreen(): void {
    if (screen >= 0 && bootPercents?.length) {
      const leaving = config.sections[screen]?.section_public_id;
      bootPercents = bootPercents.filter(event => (event as CustomEvent<{ section: string }>).detail?.section !== leaving);
    }
    if (blockedExitScreen === screen) blockedExitScreen = -1;
    screen = -1;
    pendingPercent?.clear();
    waiting.clear();
    shownThisVisit.clear();
    for (const timeout of timeouts) window.clearTimeout(timeout);
    timeouts.length = 0;
    stopPolling();
  }

  function screenEnter(index: number, section: Section): void {
    if (section.display_mode === "popup") {
      if (!canWait && !polledWhileOpen.length) return stopPolling();
      popupSections.add(index);
      return updatePolling();
    }
    if (index !== engine.current() || index === screen) return;
    dismissedScreen = onDismissedVisit() ? index : -1;
    thenScreen = undefined;
    endScreen();
    screen = index;
    if (dismissedScreen === index) return;
    if (percentRules.length) pendingPercent = new Set(percentRules);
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
    if (index === screen) {
      if (dismissedScreen === index) dismissedScreen = -1;
      endScreen();
    } else if (section.display_mode === "popup") {
      popupSections.delete(index);
      updatePolling();
    }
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

  const fireOn = (listens: (kind: string) => boolean) => {
    if (closingScreen < 0) thenScreen = undefined;
    return rules.some(rule => listens(rule.trigger.kind) && fire(rule, true));
  };
  // That Back happened on PayPro's page, so no gesture arrives here. Only a pop-up that applies a price list answers it.
  const claims = rules.filter(rule => exitRule(rule) && config.sections.some(section => section.section_public_id === rule.popup &&
    section.components.some((part: PopupButton) => {
      const action = part.dyn?.button_action;
      return part.type === "ContinueButton" && action?.do === "price_list" && !!action.list;
    })));
  const unpaidBack = () => { claims.some(rule => fire(rule)); };
  if (claims.length) window.addEventListener(UNPAID_BACK, unpaidBack);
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
      handledBack = closed || closingScreen >= 0 || fireOn(onBack);
      return handledBack || undefined;
    },
    dispose() {
      bootPercents = undefined;
      endScreen();
      if (observePopups) {
        if (percentRules.length) {
          window.removeEventListener("visual_started", visualStarted);
          window.removeEventListener("part_percent", partPercent);
        }
        window.removeEventListener("button_tapped", closeButton);
        window.removeEventListener("popup_shown", popupShown, true);
        window.removeEventListener("popup_converted", popupConverted, true);
        window.removeEventListener("popup_closed", popupEnded, true);
        if (canWait) window.removeEventListener(POPUP_ENDED_EVENT, popupEnded);
      }
      if (claims.length) window.removeEventListener(UNPAID_BACK, unpaidBack);
      guarded = false;
      if (hasBack) window.removeEventListener("popstate", popstate);
      if (desktopLeave) document.removeEventListener("mouseleave", mouseLeave);
    },
  };
}
