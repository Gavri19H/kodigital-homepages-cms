import { CHOICE_SEL, showRuntimeNotice } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { ACTION_OPEN_POPUP, GLOBAL_TEXT } from "../../shared/actions";
import { fillSpans } from "../../shared/variables";
import { AFTER_ANSWER_TYPED_TYPES, planAfterAnswer } from "../shared/after-answer-plan";
import { L2_KEYS, type AfterAnswer, type SpanText } from "../shared/types";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Component = LgComponentConfig & { dyn?: { [L2_KEYS.afterAnswer]?: AfterAnswer } };
type Question = { key: string; comp: Component; cfg: AfterAnswer; previous?: unknown };

const questions = new Map<HTMLElement, Question>();
const continueTargets = new Map<HTMLElement, string>();
let engine: LgDynEngineApi;
let timer: ReturnType<typeof setTimeout> | undefined;
let pending = false;
let jump: { from: number; to?: number } | undefined;
let toast: HTMLElement | undefined;
const openSheet = ".lg-dyn-popup--sheet[data-lg-dyn-popup-open]";

function clearFeedback(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  pending = false;
  jump = undefined;
  if (toast?.parentNode) {
    toast.parentNode.removeChild(toast);
    toast.textContent = "";
  }
}

function rememberSelection(question: Question): void {
  const { type, internal_field } = question.comp;
  if (type === "MultiChoiceCardGroup" && internal_field) question.previous = engine.answers()[internal_field];
}

function screenIndex(id: string): number {
  return engine.config.sections.findIndex(section => section.section_public_id === id &&
    !("display_mode" in section && section.display_mode === "popup"));
}

function pageHasErrors(): boolean {
  return engine.config.sections.some((section, i) => {
    if ("display_mode" in section && section.display_mode === "popup") return false;
    const el = engine.sectionEl(i);
    return el && !el.hidden && (el.querySelector('[aria-invalid="true"]') ||
      Array.from(el.querySelectorAll<HTMLElement>("[data-lg-error-for]")).some(slot => !slot.hidden));
  });
}

// l4/client/nav.ts:99-109,187-197. Continue validates the page before goTo
// takes the engine's Back path. A deferred attempt keeps its destination.
function requestNext(screen?: string): void {
  const from = engine.current();
  jump = { from, to: screen === undefined ? undefined : screenIndex(screen) };
  // The engine still has to apply the answer's visibility rules and may try its
  // own auto-advance in this event. Both native select events also finish here.
  timer = setTimeout(() => {
    timer = undefined;
    if (!jump || engine.current() !== from) return;
    engine.next();
    if (jump && pageHasErrors()) jump = undefined;
  }, 0);
}

function captureChoice(this: HTMLElement, event: MouseEvent): void {
  if (!(event.target instanceof Element) || !event.target.closest(CHOICE_SEL)) return;
  if (pending) {
    event.preventDefault();
    event.stopPropagation();
  } else {
    // Defaults, restored answers and Only this's preliminary clicks can all
    // change a multi-choice selection before the engine records this tap.
    const question = questions.get(this);
    if (question) rememberSelection(question);
  }
}

function liftInlineMessage(): void {
  if (toast?.getAttribute("data-l2-toast") !== "inline" || toast.closest(openSheet)) return;
  const root = toast.closest("#lg-funnel-root");
  if (root?.querySelector(openSheet)) {
    toast.setAttribute("data-l2-toast", "top");
    root.appendChild(toast);
  }
}

function showToast(comp: Component, group: HTMLElement, { text, spans = {} }: SpanText): void {
  const runtime = window.__LG_DYN__;
  const context = { ...comp, dyn: { vars: { spans } } };
  const formatted = runtime.c("formatText", text, context);
  const root = group.closest<HTMLElement>("#lg-funnel-root, [data-funnel-design]") ?? group;
  const place = getComputedStyle(root).getPropertyValue("--lg-dyn-toast-place").trim();
  if (!toast) {
    toast = document.createElement("div");
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
  }
  if (place === "inline") {
    toast.setAttribute("data-l2-toast", "inline");
    toast.style.maxWidth = "";
    group.after(toast);
    liftInlineMessage();
  } else {
    toast.setAttribute("data-l2-toast", place === "top" ? "top" : "bottom");
    const column = group.closest(".lg-content") ?? group;
    toast.style.maxWidth = `min(${column.getBoundingClientRect().width}px, calc(100% - 2rem))`;
    root.appendChild(toast);
  }
  // A resolved answer label can itself contain token-shaped text.
  toast.textContent = typeof formatted === "string" && (GLOBAL_TEXT in window || formatted !== text)
    ? formatted : fillSpans(text, spans, ref => runtime.vars(ref));
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) {
    clearFeedback();
    questions.clear();
    continueTargets.clear();
    engine = api;
  },
  decorateComponent(comp: Component, el) {
    const cfg = comp.dyn?.[L2_KEYS.afterAnswer];
    if (!cfg?.then) return;
    if (cfg.then === "go_to" && (comp.type === "MultiChoiceCardGroup" || AFTER_ANSWER_TYPED_TYPES.includes(comp.type))) {
      // A restored answer and a group of fields can Continue without an
      // answer event for this component (QuestionGrid has no answer key).
      const target = cfg.go_to?.["*"];
      if (target) continueTargets.set(el, target);
      return;
    }
    const key = comp.question_key || comp.internal_field;
    if (!key) return;
    const question = { key, comp, cfg };
    rememberSelection(question);
    questions.set(el, question);
    el.addEventListener("click", captureChoice, true);
  },
  answer(key, value) {
    if (pending) return;
    clearFeedback();
    for (const [el, question] of questions) {
      if (question.key !== key || el.closest("[hidden]")) continue;
      const plan = planAfterAnswer(question.cfg, question.previous, value);
      question.previous = value;
      if (question.cfg.then === "go_to") {
        requestNext(plan.goTo);
        return;
      }
      if (plan.message) showToast(question.comp, el, plan.message);
      if (plan.popup) window.__LG_DYN__.actions[ACTION_OPEN_POPUP]?.({ section: plan.popup, via: "answer" });
      if (plan.moveAfterMs !== undefined) {
        const index = engine.current();
        pending = true;
        timer = setTimeout(() => {
          clearFeedback();
          if (engine.current() === index) engine.next();
        }, plan.moveAfterMs);
      } else if (plan.message) {
        timer = setTimeout(clearFeedback, 3000);
      }
      return;
    }
  },
  beforeNext(index) {
    if (pending || (jump && timer !== undefined)) return false;
    const requested = jump;
    jump = undefined;
    let to = requested?.to;
    if (requested) {
      if (requested.from !== index) return;
    } else {
      for (const [el, target] of continueTargets) {
        if (!el.closest("[hidden]")) {
          to = screenIndex(target);
          break;
        }
      }
    }
    if (to === undefined) return;
    if (to >= 0 && to !== index && engine.sectionEl(to)?.hidden) engine.goTo(to);
    if (engine.current() === index) {
      const el = engine.sectionEl(index);
      if (el) showRuntimeNotice(el, "That screen is unavailable.");
    }
    return false;
  },
  // Opening a pop-up enters its section, even when L2 showed the message first.
  screenEnter: liftInlineMessage,
  screenLeave(index) {
    // As in l4/client/nav.ts:203-208, a sibling disappearing on this page
    // does not cancel the question's navigation.
    if (!jump || jump.from === index) clearFeedback();
  },
  back() {
    if (jump) clearFeedback();
  },
};

export const css = `
[data-l2-toast] {
  display:flex;align-items:center;gap:.625rem;box-sizing:border-box;width:fit-content;max-width:100%;
  padding:.75rem 1rem;overflow-wrap:anywhere;pointer-events:none;
  --lg-l2-toast-fill:var(--lg-dyn-toast-bg,var(--lg-dyn-role-surface_wash,var(--lg-primary-wash)));
  background:var(--lg-l2-toast-fill);
  color:var(--lg-dyn-toast-fg,var(--lg-dyn-role-text_primary,inherit));
  border:var(--lg-dyn-toast-border,1px solid var(--lg-dyn-role-border,var(--lg-border)));
  border-radius:var(--lg-dyn-toast-radius,var(--lg-radius-md));box-shadow:var(--lg-dyn-toast-shadow,var(--lg-shadow-sm))
}
[data-l2-toast]::before {
  content:"\u2713" / "";display:grid;place-items:center;flex:none;width:1.5em;height:1.5em;border-radius:var(--lg-radius-full);
  background:var(--lg-dyn-role-brand_primary,var(--lg-primary));color:var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card)))
}
[data-l2-toast=inline] {margin:.5rem auto 0}
[data-l2-toast=top],[data-l2-toast=bottom] {
  position:fixed;z-index:101;inset-inline:1rem;margin-inline:auto;
  background-color:Canvas;
  background-image:linear-gradient(var(--lg-l2-toast-fill),var(--lg-l2-toast-fill)),
    linear-gradient(var(--lg-dyn-role-card_background,var(--lg-card,Canvas)),var(--lg-dyn-role-card_background,var(--lg-card,Canvas))),
    linear-gradient(var(--lg-dyn-role-page_background,Canvas),var(--lg-dyn-role-page_background,Canvas))
}
[data-l2-toast=bottom] {bottom:max(1rem,env(safe-area-inset-bottom))}
[data-l2-toast=top],
#lg-funnel-root:has(> ${openSheet}) > [data-l2-toast=bottom] {
  top:max(1rem,env(safe-area-inset-top));bottom:auto
}
@media (prefers-reduced-motion:no-preference) {
  [data-l2-toast] {animation:lg-l2-toast-in var(--lg-dyn-motion-ms,var(--lg-transition-step)) ease-out}
  @keyframes lg-l2-toast-in {from {transform:translateY(.5rem);opacity:var(--lg-dyn-motion-from-opacity,inherit)}}
}
`;
