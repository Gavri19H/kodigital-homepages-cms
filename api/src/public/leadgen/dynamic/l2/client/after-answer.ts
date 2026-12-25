import { isAnswered } from "../../../runtime/dependencies";
import { CHOICE_SEL, showRuntimeNotice } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import { groupSubfields, validateSection, validateValue } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { ACTION_OPEN_POPUP, GLOBAL_TEXT } from "../../shared/actions";
import { fillSpans } from "../../shared/variables";
import { acceptsValidMessage, AFTER_ANSWER_TYPED_TYPES, planAfterAnswer } from "../shared/after-answer-plan";
import { L2_KEYS, type AfterAnswer, type SpanText, type TickBox } from "../shared/types";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Component = LgComponentConfig & { dyn?: { [L2_KEYS.afterAnswer]?: AfterAnswer; [L2_KEYS.tickBox]?: TickBox } };
type Question = { key: string; comp: Component; cfg: AfterAnswer; previous?: unknown };
type AnswerPart = { comp: Component; el: HTMLElement; fields: string[] };
type ValidMessage = { comp: Component; el: HTMLElement; message: SpanText; parts: AnswerPart[]; valid: boolean };

const questions = new Map<HTMLElement, Question>();
const continueTargets = new Map<HTMLElement, string>();
const validMessages = new Map<HTMLElement, ValidMessage>();
let engine: LgDynEngineApi;
let timer: ReturnType<typeof setTimeout> | undefined;
let pending = false;
let jump: { from: number; to?: number } | undefined;
let toast: HTMLElement | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let validToast: ValidMessage | undefined;
let toastLeave = "";
const leavingToasts = new Set<() => void>();
const openSheet = ".lg-dyn-popup--sheet[data-lg-dyn-popup-open]";

function leaveToast(node: HTMLElement): void {
  node.setAttribute("data-l2-toast-leaving", "");
  // l5/looks.ts applies the theme's motion time to this state. CSSOM returns seconds.
  const duration = parseFloat(getComputedStyle(node).animationDuration) * 1000;
  function finish() {
    clearTimeout(fallback);
    node.removeEventListener("animationend", ended);
    leavingToasts.delete(finish);
    node.parentNode?.removeChild(node);
    node.removeAttribute("data-l2-toast-leaving");
    node.textContent = "";
    toast ??= node;
  }
  function ended(event: AnimationEvent) {
    if (event.target === node && event.animationName === "lg-dyn-toast-leave") finish();
  }
  // A replacement can appear immediately. Only this outgoing node owns its deadline.
  toast = undefined;
  const fallback = setTimeout(finish, duration);
  node.addEventListener("animationend", ended);
  leavingToasts.add(finish);
}

function clearToast(animate = false): void {
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  toastTimer = undefined;
  validToast = undefined;
  if (toast?.parentNode) {
    if (animate && (toastLeave === "fade_out" || toastLeave === "drop_down")
        && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      leaveToast(toast);
      return;
    }
    toast.parentNode.removeChild(toast);
    toast.textContent = "";
  }
}

function clearFeedback(keepValidToast = false): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  pending = false;
  jump = undefined;
  if (!keepValidToast) {
    for (const finish of leavingToasts) finish();
  }
  if (!keepValidToast || (!validToast && toastLeave !== "stays")) clearToast(keepValidToast);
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

// Match one leading emoji, including flag pairs, keycaps, skin tones and joined pictographs.
const leadingEmoji = /^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}|[\u{E0020}-\u{E007F}])*)/u;
const iconAttr = "data-l2-toast-icon";

function drawToastMessage(node: HTMLElement, message: string, icon: AfterAnswer["icon"]): void {
  if (icon) {
    if (!document.getElementById("lg-dyn-l2-toast-icon")) {
      const style = document.createElement("style");
      style.id = "lg-dyn-l2-toast-icon";
      style.textContent = `
[data-l2-toast-icon=none]::before {display:none}
[data-l2-toast-icon]:not([data-l2-toast-icon=tick])::before {content:attr(data-l2-toast-icon) / "";background:none;color:inherit}`;
      document.head.append(style);
    }
    let marker: string = icon;
    if (icon === "message") {
      const trimmed = message.trimStart();
      const emoji = leadingEmoji.exec(trimmed)?.[0];
      marker = emoji ?? "none";
      if (emoji) message = trimmed.slice(emoji.length).trimStart();
    }
    node.setAttribute(iconAttr, marker);
  } else if (node.hasAttribute(iconAttr)) {
    node.removeAttribute(iconAttr);
  }
  node.textContent = message;
}

function showToast(comp: Component, group: HTMLElement, { text, spans = {} }: SpanText, autoHide: boolean): void {
  clearToast(true);
  const runtime = window.__LG_DYN__;
  const context = { ...comp, dyn: { vars: { spans } } };
  const formatted = runtime.c("formatText", text, context);
  const root = group.closest<HTMLElement>("#lg-funnel-root, [data-funnel-design]") ?? group;
  const style = getComputedStyle(root);
  const place = style.getPropertyValue("--lg-dyn-toast-place").trim();
  toastLeave = style.getPropertyValue("--lg-dyn-toast-leave").trim();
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
  const message = typeof formatted === "string" && (GLOBAL_TEXT in window || formatted !== text)
    ? formatted : fillSpans(text, spans, ref => runtime.vars(ref));
  drawToastMessage(toast, message, comp.dyn?.[L2_KEYS.afterAnswer]?.icon);
  if (autoHide && toastLeave !== "stays") {
    // Stays for (theme dyn.answer_messages.seconds, P15 KR6-P15-07): whole seconds 2–10, else the 3 s default.
    const seconds = Number(style.getPropertyValue("--lg-dyn-answer-message-seconds").trim());
    const delay = seconds >= 2 && seconds <= 10 ? seconds * 1000 : 3000;
    toastTimer = setTimeout(toastLeave ? () => clearToast(true) : clearToast, delay);
  }
}

function answerPart(comp: Component, el: HTMLElement): AnswerPart {
  // handleInputEvent records address fields and slider handles under their rendered
  // data-lg-field, and name slots under their configured fields (engine.ts:1778–1802).
  const nested = Array.from(el.querySelectorAll("[data-lg-field]"), node => node.getAttribute("data-lg-field")!);
  const fields = nested.length ? [...new Set(nested)] : comp.internal_field ? [comp.internal_field] : groupSubfields(comp) ?? [];
  return { comp, el, fields };
}

function answerIsValid({ comp, fields }: AnswerPart, answers: Record<string, unknown>): boolean {
  const addressRows = comp.type === "AddressAutocompleteQuestion" && Array.isArray(comp.props.fields);
  if (addressRows || (comp.type === "NumberRangeQuestion" && fields.length > 1)) {
    // Continue checks mapped address rows and both ends of a range together (validation.ts:475–537).
    return fields.some(field => isAnswered(answers[field])) &&
      validateSection([comp], answers, [{ question_id: comp.question_id, visible: true, required_now: true }]).length === 0;
  }
  return fields.length > 0 && fields.every(field => {
    const value = answers[field];
    // The tick box records the Yes/No button value (client/tick-box.ts:131,257).
    if (comp.dyn?.[L2_KEYS.tickBox] && value !== true && value !== "true") return false;
    return validateValue(comp, value, true).length === 0;
  });
}

function gridIsValid(parts: AnswerPart[], answers: Record<string, unknown>): boolean {
  const visible = parts.filter(part => !part.el.closest("[hidden]"));
  return visible.length > 0 && visible.every(part => answerIsValid(part, answers));
}

function partsAreValid(comp: Component, parts: AnswerPart[]): boolean {
  const answers = engine.answers();
  return comp.children ? gridIsValid(parts, answers) : answerIsValid(parts[0]!, answers);
}

function trackValidMessage(comp: Component, el: HTMLElement, message: SpanText): void {
  const parts = comp.children ? comp.children.flatMap(child => {
    const host = el.querySelector<HTMLElement>(`[data-lg-question="${CSS.escape(child.question_id)}"]`);
    return host ? [answerPart(child, host)] : [];
  }) : [answerPart(comp, el)];
  validMessages.set(el, { comp, el, message, parts, valid: partsAreValid(comp, parts) });
}

function updateValidMessage(binding: ValidMessage, valid: boolean): void {
  if (binding.valid === valid) return;
  binding.valid = valid;
  if (valid) {
    // A choice showing its own message keeps it until its move runs.
    if (pending && toast?.parentNode && !validToast) return;
    showToast(binding.comp, binding.el, binding.message, true);
    validToast = binding;
  } else if (validToast === binding) {
    clearToast();
  }
}

function checkValidMessages(key: string, value: unknown): void {
  for (const binding of validMessages.values()) {
    if (binding.el.closest("[hidden]")) continue;
    if (binding.comp.type === "QuestionGrid") {
      // Children record their own keys (engine.ts:1513,1863). The engine applies their
      // visibility just after the answer hook. Read the final rows and their stored values.
      void Promise.resolve().then(() => {
        if (validMessages.get(binding.el) === binding && !binding.el.closest("[hidden]")) {
          updateValidMessage(binding, gridIsValid(binding.parts, engine.answers()));
        }
      });
    } else {
      const part = binding.parts[0]!;
      if (part.comp.question_key ? part.comp.question_key !== key : !part.fields.includes(key)) continue;
      const answers = part.fields.length === 1 ? { [part.fields[0]!]: value } : engine.answers();
      updateValidMessage(binding, answerIsValid(part, answers));
    }
  }
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) {
    clearFeedback();
    questions.clear();
    continueTargets.clear();
    validMessages.clear();
    engine = api;
  },
  decorateComponent(comp: Component, el) {
    const cfg = comp.dyn?.[L2_KEYS.afterAnswer];
    if (cfg?.message_valid && acceptsValidMessage(comp.type, comp.dyn?.[L2_KEYS.tickBox])) {
      trackValidMessage(comp, el, cfg.message_valid);
    }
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
    if (!pending) clearFeedback(true);
    if (validMessages.size) checkValidMessages(key, value);
    if (pending) return;
    for (const [el, question] of questions) {
      if (question.key !== key || el.closest("[hidden]")) continue;
      const plan = planAfterAnswer(question.cfg, question.previous, value);
      question.previous = value;
      if (question.cfg.then === "go_to") {
        requestNext(plan.goTo);
        return;
      }
      if (plan.message) showToast(question.comp, el, plan.message, plan.moveAfterMs === undefined);
      if (plan.popup) window.__LG_DYN__.actions[ACTION_OPEN_POPUP]?.({ section: plan.popup, via: "answer" });
      if (plan.moveAfterMs !== undefined) {
        const index = engine.current();
        pending = true;
        timer = setTimeout(() => {
          clearFeedback();
          if (engine.current() === index) engine.next();
        }, plan.moveAfterMs);
      }
      return;
    }
  },
  takenBack(keys) {
    clearFeedback();
    const answers = engine.answers();
    for (const question of questions.values()) {
      if (keys.includes(question.key)) question.previous = answers[question.comp.internal_field ?? ""];
    }
    for (const binding of validMessages.values()) binding.valid = partsAreValid(binding.comp, binding.parts);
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
