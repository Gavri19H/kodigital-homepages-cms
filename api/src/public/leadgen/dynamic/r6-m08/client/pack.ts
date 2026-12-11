import type { LgComponentConfig, LgSectionConfig } from "../../../runtime/state";
import { flattenGridChildren } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { ACTION_OPEN_POPUP, EVENT_SLIDES_FINISHED, EVENT_VISUAL_FINISHED } from "../../shared/actions";
import { FINISH_KEY, projectFinish, type FinishPlan } from "../model";

// Full-editor slice M08: runs a screen's section dyn.finish_then when its part finishes. Loaded only on screens that
// store it. Visual, LoadingSteps and Scratch already announce lg:visual-finished, Story/Slides decks lg:slides-finished;
// a Highlight (BigNumber) finishes when its count-up has run once it is on screen, Plan stages when the last stage shows.
declare const window: Window & { __LG_DYN__?: LgDynRuntime };
type Part = LgComponentConfig & { dyn_id?: string; dyn?: { count_up?: { seconds?: unknown } | true } };
type Section = LgSectionConfig & { dyn?: Record<string, unknown> };
interface Active { plan: FinishPlan; el: HTMLElement; held: HTMLElement[]; done: boolean; stop: (() => void)[] }

const WAIT = "data-l2-wait";
const TOKEN = "finish";
let engine: LgDynEngineApi | undefined;
const active = new Map<number, Active>();

function hold(buttons: HTMLElement[], on: boolean): void {
  // The same wait tokens as l4/client/timing.ts: the theme greys a Continue while any token remains.
  for (const button of buttons) {
    const tokens = new Set(button.getAttribute(WAIT)?.match(/\S+/g));
    if (on) tokens.add(TOKEN);
    else tokens.delete(TOKEN);
    if (tokens.size) {
      button.setAttribute(WAIT, [...tokens].join(" "));
      button.setAttribute("aria-disabled", "true");
    } else {
      button.removeAttribute(WAIT);
      button.removeAttribute("aria-disabled");
    }
  }
}

function finish(index: number, entry: Active): void {
  if (entry.done || active.get(index) !== entry) return;
  entry.done = true;
  entry.el.setAttribute("data-lg-finish-done", entry.plan.then);
  const { plan } = entry;
  if (plan.then === "unlock") {
    hold(entry.held, false);
    entry.held = [];
  } else if (plan.then === "next") {
    engine?.next();
  } else if (plan.then === "screen") {
    engine?.next(plan.screen);
  } else if (plan.then === "popup") {
    window.__LG_DYN__?.actions[ACTION_OPEN_POPUP]?.({ section: plan.popup, via: "finish", stack: true });
  }
}

function whenVisible(host: Element, run: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    run();
    return () => {};
  }
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      observer.disconnect();
      run();
    }
  }, { threshold: 0.3 });
  observer.observe(host);
  return () => observer.disconnect();
}

function watch(index: number, entry: Active, part: Part, host: HTMLElement): void {
  const id = part.dyn_id ?? part.question_id;
  const done = () => finish(index, entry);
  const onEvent = (event: Event) => {
    const detail = (event as CustomEvent<{ part?: unknown }>).detail;
    const target = event.target as Element | null;
    if (detail?.part === id || (target && host.contains(target))) done();
  };
  if (part.type === "BigNumber") {
    const count = part.dyn?.count_up;
    const raw = count && typeof count === "object" ? Number(count.seconds) : NaN;
    const ms = count ? (Number.isFinite(raw) && raw > 0 ? raw : 1.5) * 1000 : 0;
    let timer: number | undefined;
    entry.stop.push(whenVisible(host, () => { timer = window.setTimeout(done, ms); }));
    entry.stop.push(() => window.clearTimeout(timer));
    return;
  }
  if (part.type === "PlanStages") {
    const tabs = () => host.querySelectorAll('[role="tab"]');
    const check = () => {
      const all = tabs();
      if (all.length && all[all.length - 1]!.getAttribute("aria-selected") === "true") done();
    };
    const observer = new MutationObserver(check);
    observer.observe(host, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    entry.stop.push(() => observer.disconnect());
    check();
    return;
  }
  const name = part.type === "Story" ? EVENT_SLIDES_FINISHED : EVENT_VISUAL_FINISHED;
  window.addEventListener(name, onEvent);
  entry.stop.push(() => window.removeEventListener(name, onEvent));
}

function leave(index: number): void {
  const entry = active.get(index);
  if (!entry) return;
  active.delete(index);
  entry.stop.forEach(stop => stop());
  hold(entry.held, false);
}

window.__LG_DYN__?.register("r6-m08", {
  boot(api) {
    engine = api;
  },
  screenEnter(index, section: Section, el) {
    leave(index);
    const plan = projectFinish(section.dyn?.[FINISH_KEY]);
    if (!plan) return;
    const part = (flattenGridChildren(section.components) as Part[]).find(node => node.question_id === plan.part);
    if (!part) return;
    const id = part.dyn_id ?? part.question_id;
    const host = el.querySelector<HTMLElement>(`[data-lg-dyn-id="${CSS.escape(id)}"]`)
      ?? el.querySelector<HTMLElement>(`[data-question-id="${CSS.escape(part.question_id)}"]`);
    if (!host) return;
    const entry: Active = { plan, el, held: [], done: false, stop: [] };
    active.set(index, entry);
    if (plan.then === "unlock") {
      entry.held = Array.from(el.querySelectorAll<HTMLElement>("[data-lg-continue]"));
      hold(entry.held, true);
    }
    watch(index, entry, part, host);
  },
  screenLeave(index) {
    leave(index);
  },
  beforeNext(index) {
    const entry = active.get(index);
    if (entry && entry.plan.then === "unlock" && !entry.done) return false;
  },
});
