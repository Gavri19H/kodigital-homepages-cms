import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynSection } from "../../client/hooks";
import { EVENT_PART_ENTER } from "../../shared/actions";
import { scheduleParts, type SchedulePart } from "./schedule";

type Part = LgComponentConfig & {
  dyn_id?: string;
  dyn?: {
    motion?: {
      enter?: SchedulePart["enter"];
      start?: SchedulePart["start"];
      delay_s?: number;
      loop?: "pulse" | "shine" | "float";
    };
    count_up?: { seconds?: number };
    limit?: { reveal?: "one_by_one"; gap_s?: number; max?: number };
  };
};
type InitialPage = { anchor?: number; firstSection?: number; active: boolean };

// Part Fade changes only opacity. Follow theme inherits the theme's transform.
const enterFrom = {
  fade: "none", slide: "translateX(24px)", pop: "scale(.92)", none: "none",
};
const stateAttribute = "data-lg-motion";
const screenAttribute = "data-lg-screen-in";
const loopAttribute = "data-lg-loop";
const fromProperty = "--lg-dyn-motion-from";
const opacityProperty = "--lg-dyn-motion-from-opacity";
const threshold = 0.3;

let hosts = new WeakMap<Part, HTMLElement>();
const visits = new Map<number, () => void>();
let currentPage: (() => number) | undefined;
let initialPage: InitialPage | undefined;

function sectionParts(section: LgDynSection): Part[] {
  return [...section.components, ...(section.lgGrids ?? [])];
}

function passesLimit(child: Element): boolean {
  if (child.hasAttribute("hidden")) return false;
  // L3's previous cap can still mask computed display until its next frame.
  if (child.hasAttribute("data-lg-dyn-over")) return (child as HTMLElement).style.display !== "none";
  return getComputedStyle(child).display !== "none";
}

function timing(part: Part, index: number, enterMs: number): SchedulePart {
  const motion = part.dyn?.motion;
  const input: SchedulePart = {
    id: part.dyn_id ?? part.question_id ?? `p${index}`,
    enter: motion ? motion.enter ?? "theme" : "none",
    start: motion?.start ?? "show",
    delay: motion?.delay_s ?? 0,
  };
  const countUp = part.dyn?.count_up;
  if (countUp) input.countUp = countUp.seconds ?? 1.5;
  const limit = part.dyn?.limit;
  const el = hosts.get(part);
  if (limit?.reveal === "one_by_one" && el) {
    const visible = Array.from(el.children).filter(passesLimit).length;
    const count = Math.min(visible, limit.max ?? visible);
    const enter = input.enter === "none" ? 0 : enterMs / 1000;
    input.reveal = count > 0 ? (count - 1) * (limit.gap_s ?? 0.4) + enter : 0;
  }
  return input;
}

function leave(index: number): void {
  visits.get(index)?.();
  visits.delete(index);
}

function applyRootEnter(el: HTMLElement): () => void {
  // An explicit effect on an enclosing part overrides these inherited properties.
  const theme = getComputedStyle(document.documentElement);
  el.style.setProperty(fromProperty, theme.getPropertyValue(fromProperty));
  el.style.setProperty(opacityProperty, theme.getPropertyValue(opacityProperty));
  return () => {
    el.style.removeProperty(fromProperty);
    el.style.removeProperty(opacityProperty);
  };
}

function enterScreen(sectionIndex: number, section: LgDynSection, root: HTMLElement): void {
  // A page can show multiple sections at the same engine anchor.
  const anchor = currentPage?.() ?? sectionIndex;
  initialPage ??= { anchor, firstSection: sectionIndex, active: true };
  if (initialPage.anchor !== undefined && anchor !== initialPage.anchor) initialPage.active = false;
  const enteredAt = performance.now();
  leave(sectionIndex);

  const style = getComputedStyle(document.documentElement);
  const duration = parseFloat(style.getPropertyValue("--lg-dyn-motion-ms"));
  const enterMs = duration >= 0 ? duration : 400;
  const parts = sectionParts(section);
  let active = true;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const cleanup: (() => void)[] = [];
  const afterDone: Array<(() => void) | undefined> = [];

  function later(ms: number, callback: () => void): void {
    if (!active) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (active) callback();
    }, ms);
    timers.add(timer);
  }

  visits.set(sectionIndex, () => {
    active = false;
    for (const timer of timers) clearTimeout(timer);
    for (const release of cleanup) release();
    root.removeAttribute(screenAttribute);
    for (const part of parts) {
      if (!part.dyn?.motion) continue;
      const host = hosts.get(part);
      host?.removeAttribute(loopAttribute);
      host?.setAttribute(stateAttribute, "pending");
    }
  });

  if (!initialPage.active) {
    const screenMs = parseFloat(style.getPropertyValue("--lg-dyn-motion-screen-ms"));
    root.setAttribute(screenAttribute, "");
    later((screenMs >= 0 ? screenMs : enterMs) + 50, () => root.removeAttribute(screenAttribute));
  }

  // The theme alone can load this pack for screen changes.
  if (!parts.some(part => part.dyn?.motion)) return;

  function schedule(): void {
    if (!active) return;
    const inputs = parts.map((part, index) => timing(part, index, enterMs));
    scheduleParts(inputs, enterMs).forEach((row, index) => {
      const part = parts[index]!;
      const motion = part.dyn?.motion;
      const el = hosts.get(part);
      if (!motion || !el) return;
      const input = inputs[index]!;
      const predecessor = parts[index - 1];
      const previous = input.start === "after_prev" && predecessor?.dyn?.motion ? hosts.get(predecessor) : undefined;

      const finish = () => {
        el.setAttribute(stateAttribute, "done");
        if (motion.loop) el.setAttribute(loopAttribute, motion.loop);
        afterDone[index]?.();
      };
      const start = () => {
        if (input.enter === "theme" && el.parentElement?.closest("[data-lg-motion-armed]")) {
          cleanup.push(applyRootEnter(el));
        }
        el.setAttribute(stateAttribute, "in");
        if (input.enter !== "none") later(enterMs, finish);
        el.dispatchEvent(new CustomEvent(EVENT_PART_ENTER));
        if (input.enter === "none" && active) finish();
      };
      const scheduleEntry = (delayMs: number) => {
        later(delayMs, () => {
          // At a shared boundary the start timer may run before the previous
          // enter effect's completion timer, especially after a busy browser turn.
          if (previous && previous.getAttribute(stateAttribute) !== "done") afterDone[index - 1] = start;
          else start();
        });
      };

      if (row.start !== null) {
        scheduleEntry(Math.max(0, Math.round(enteredAt + row.start * 1000 - performance.now())));
      } else if (row.after !== undefined) {
        if (!previous) return;
        // Anchor the predecessor at its actual enter event. The scheduler includes
        // its count-up and reveal when calculating the dependent part's start.
        const relative = scheduleParts([{ ...inputs[index - 1]!, start: "show", delay: 0 }, input], enterMs);
        const onEnter = () => {
          previous.removeEventListener(EVENT_PART_ENTER, onEnter);
          scheduleEntry(Math.round(relative[1]!.start! * 1000));
        };
        previous.addEventListener(EVENT_PART_ENTER, onEnter);
        cleanup.push(() => previous.removeEventListener(EVENT_PART_ENTER, onEnter));
      } else {
        let waiting = true;
        const observer = new IntersectionObserver(entries => {
          if (!active || !waiting || !entries.some(entry =>
            entry.target === el && entry.isIntersecting && entry.intersectionRatio >= threshold,
          )) return;
          waiting = false;
          observer.disconnect();
          scheduleEntry(input.delay * 1000);
        }, { threshold });
        observer.observe(el);
        cleanup.push(() => observer.disconnect());
      }
    });
  }

  // The engine applies conditional visibility immediately after the screenEnter hook.
  if (parts.some(part => part.dyn?.limit?.reveal === "one_by_one")) queueMicrotask(schedule);
  else schedule();
}

export const motionHooks: Partial<LgDynHooks> = {
  boot(engine) {
    for (const index of visits.keys()) leave(index);
    hosts = new WeakMap();
    currentPage = engine.current.bind(engine);
    // The engine can replace the SSR section with a restored or normalized
    // page in the same turn. Capture the first page after that visibility pass.
    const opening: InitialPage = { active: true };
    initialPage = opening;
    queueMicrotask(() => {
      if (initialPage !== opening) return;
      const first = visits.keys().next();
      initialPage = first.done ? undefined : { anchor: engine.current(), firstSection: first.value, active: true };
    });
  },
  decorateComponent(part: Part, el) {
    hosts.set(part, el);
    const motion = part.dyn?.motion;
    if (!motion) return;
    el.setAttribute(stateAttribute, "pending");
    el.setAttribute("data-lg-motion-armed", "");
    if (motion.enter && motion.enter !== "theme") {
      el.style.setProperty(fromProperty, enterFrom[motion.enter]);
      el.style.setProperty(opacityProperty, motion.enter === "none" ? "1" : "0");
    }
  },
  screenEnter: enterScreen,
  screenLeave(index) {
    if (initialPage?.firstSection === index) initialPage.active = false;
    leave(index);
  },
};
