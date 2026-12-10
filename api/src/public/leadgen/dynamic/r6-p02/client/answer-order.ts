import type { LgChoice, LgComponentConfig } from "../../../runtime/state";
import { ANSWER_BUTTONS } from "../../l2/shared/choice-look-css";
import type { AnswerOrder } from "../../l2/only-this";

const sourceIndex = "data-p02-source-row";
const answerSelector = "button[data-lg-choice]";
type Answer = HTMLButtonElement;
type Component = LgComponentConfig & {
  dyn?: { answer_order?: AnswerOrder; only_this?: { values?: string[] } };
};

function hasTwins(answers: readonly Answer[]): boolean {
  const keys = answers.map(answer => JSON.stringify([answer.getAttribute("data-lg-choice"), answer.getAttribute("data-analytics-id")]));
  return new Set(keys).size !== keys.length;
}

// The deferred visitor packs and inline Play packs run after the server markup,
// before the engine's DOMContentLoaded boot shuffles any buttons. The index
// follows the actual button through moves and through cloned preview screens.
export function rememberAnswerOrder(hostSelector: string): void {
  if (document.readyState === "complete" || document.querySelector('[data-lg-ready="1"]')) return;
  document.querySelectorAll(hostSelector).forEach(host => {
    const answers = Array.from(host.querySelectorAll<Answer>(answerSelector));
    if (hasTwins(answers)) answers.forEach((answer, index) => {
      if (!answer.hasAttribute(sourceIndex)) answer.setAttribute(sourceIndex, String(index));
    });
  });
}

function storedOrder(host: HTMLElement, comp: Component, variant: string, answers: Answer[]): Answer[] {
  const buttons = Array.from(host.querySelectorAll<Answer>(ANSWER_BUTTONS));
  const keepSpecial = comp.dyn?.answer_order?.keep_special_last !== false;
  const last = keepSpecial ? comp.dyn?.only_this?.values || [] : [];
  const pool = buttons.filter(button => !button.hidden && !last.includes(button.getAttribute("data-lg-choice") ?? "")
    && !(keepSpecial && button.hasAttribute("data-lg-other-trigger")));
  try {
    const key = "lg-answer-order:" + variant + ":" + comp.question_id + ":" + pool.length;
    const order: unknown = JSON.parse(window.sessionStorage.getItem(key) || "null");
    if (!Array.isArray(order) || order.length !== pool.length || new Set(order).size !== pool.length ||
      !order.every(i => Number.isInteger(i) && i >= 0 && i < pool.length)) return answers;
    const restored = pool.slice();
    order.forEach((original, current) => { restored[original] = pool[current]!; });
    return restored.filter(button => button.hasAttribute("data-lg-choice")).concat(answers.filter(answer => !pool.includes(answer)));
  } catch { return answers; }
}

function caption(answer: Answer): string {
  const title = answer.querySelector(".lg-card-title,.lg-tscard-title,.lg-vlabel");
  if (title) return title.textContent?.trim() ?? "";
  const direct = Array.from(answer.childNodes).filter(node => node.nodeType === 3).map(node => node.textContent).join("").trim();
  return direct || answer.textContent?.trim() || "";
}

export function sourceAnswers(host: HTMLElement, component: LgComponentConfig, variant: string): Answer[] {
  const comp = component as Component;
  const answers = Array.from(host.querySelectorAll<Answer>(answerSelector));
  if (!hasTwins(answers)) return answers;
  if (answers.every(answer => answer.hasAttribute(sourceIndex))) {
    return answers.sort((a, b) => Number(a.getAttribute(sourceIndex)) - Number(b.getAttribute(sourceIndex)));
  }
  // A late pack may see an already-hydrated screen. The stored L2 permutation
  // preserves even identical captions. When storage is blocked, use the
  // authored captions to distinguish answers sharing both identifiers.
  if (comp.dyn?.answer_order?.order !== "shuffled" || !comp.choices) return answers;
  const remaining = storedOrder(host, comp, variant, answers);
  const ordered: Answer[] = [];
  for (const choice of comp.choices as (LgChoice & { title?: string })[]) {
    const eligible = (button: Answer) => button.getAttribute("data-lg-choice") === String(choice.value)
      && button.getAttribute("data-analytics-id") === choice.analytics_id;
    const labels = [choice.label.trim(), choice.title?.trim()];
    let index = remaining.findIndex(button => eligible(button) && labels.includes(caption(button)));
    if (index < 0) index = remaining.findIndex(eligible);
    if (index >= 0) ordered.push(remaining.splice(index, 1)[0]!);
  }
  return ordered.concat(remaining);
}
