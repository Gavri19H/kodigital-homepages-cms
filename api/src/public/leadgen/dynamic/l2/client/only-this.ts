import { CHOICE_SEL } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";
import { ANSWER_ORDER_KEY, planOnlyThisClicks, type AnswerOrder } from "../only-this";
import { ANSWER_BUTTONS, ANSWER_INDEX } from "../shared/choice-look-css";
import { L2_KEYS, type OnlyThis } from "../shared/types";

type OnlyThisComponent = LgComponentConfig & { dyn?: { [L2_KEYS.onlyThis]?: OnlyThis; [ANSWER_ORDER_KEY]?: AnswerOrder } };
let engine: LgDynEngineApi;
const decorated = new WeakSet<HTMLElement>();
const shuffled = new WeakSet<HTMLElement>();
const volatileOrders = new Map<string, number[]>();

function visitOrder(questionId: string, count: number): number[] {
  // The engine reserves the "lg:" prefix for attempt snapshots (runtime/state.ts).
  const key = `lg-answer-order:${engine.config.funnel_variant_id}:${questionId}:${count}`;
  const cached = volatileOrders.get(key);
  if (cached?.length === count) return cached;
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    if (Array.isArray(saved) && saved.length === count && new Set(saved).size === count &&
        saved.every(index => Number.isInteger(index) && index >= 0 && index < count)) return saved;
  } catch { /* Blocked storage or an unreadable order. */ }

  const order = Array.from({ length: count }, (_, index) => index);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  try {
    window.sessionStorage.setItem(key, JSON.stringify(order));
  } catch {
    volatileOrders.set(key, order);
  }
  return order;
}

function shuffleAnswers(el: HTMLElement, questionId: string, keepLast: boolean, only: readonly string[]): void {
  const buttons = Array.from(el.querySelectorAll<HTMLElement>(ANSWER_BUTTONS));
  const pool: HTMLElement[] = [];
  const last: HTMLElement[] = [];
  const hidden: HTMLElement[] = [];
  const other = buttons.find(button => button.hasAttribute("data-lg-other-trigger"));
  for (const button of buttons) {
    if (button.hidden) hidden.push(button);
    else if (button !== other) {
      const value = button.getAttribute("data-lg-choice");
      if (keepLast && value !== null && only.includes(value)) last.push(button);
      else pool.push(button);
    }
  }
  // On each fill the renderer's source order is the value buttons, then Other.
  if (other && !other.hidden) (keepLast ? last : pool).push(other);
  const mixed = pool.length > 1 ? visitOrder(questionId, pool.length).map(index => pool[index]!) : pool;
  const ordered = mixed.concat(last, hidden);
  if (ordered.every((button, i) => button === buttons[i])) return;

  // The renderer centers a partial row by slot. The stagger can also have
  // indexed these slots already if l2-choice loaded on an earlier screen.
  const properties = ["--lg-gc-start", "--lg-gc-end", ANSWER_INDEX];
  const slots = buttons.map(button => properties.map(name => button.style.getPropertyValue(name)));
  ordered.forEach((button, i) => {
    properties.forEach((name, j) => button.style.setProperty(name, slots[i]![j]!));
  });
  // presets.ts renders the Other select and optional make search beside its
  // trigger. Move that unit together, ahead of the trailing error/fallback.
  const otherFields = Array.from(el.querySelectorAll<HTMLElement>("[data-lg-other-panel],[data-lg-dropdown-search]"));
  el.prepend(...ordered.flatMap(button => button.hasAttribute("data-lg-other-trigger") ? [button, ...otherFields] : [button]));
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) { engine = api; },
  decorateComponent(comp: OnlyThisComponent, el) {
    const only = comp.dyn?.[L2_KEYS.onlyThis];
    const order = comp.dyn?.[ANSWER_ORDER_KEY];
    if (order?.order === "shuffled" && !shuffled.has(el)) {
      const applyOrder = () => shuffleAnswers(el, comp.question_id, order.keep_special_last !== false, only?.values ?? []);
      applyOrder();
      // vehicleFill (runtime/vehicle.ts:116–125) writes years into the slots
      // in DOM order on each fill. Reapply the same visit permutation afterwards.
      if (el.hasAttribute("data-lg-vcards")) {
        new MutationObserver(applyOrder).observe(el, { subtree: true, attributes: true, attributeFilter: ["data-lg-choice"] });
      }
      shuffled.add(el);
    }
    const field = comp.internal_field;
    if (!only || !field || decorated.has(el)) return;
    decorated.add(el);
    let clearing = false;
    el.addEventListener("click", event => {
      if (clearing || !(event.target instanceof Element)) return;
      const tapped = event.target.closest(CHOICE_SEL);
      if (!tapped || !el.contains(tapped)) return;
      const selected = engine.answers()[field];
      if (!Array.isArray(selected)) return;

      const pending = new Set(planOnlyThisClicks(selected.map(String), tapped.getAttribute("data-lg-choice")!, only.values));
      if (!pending.size) return;
      clearing = true;
      try {
        el.querySelectorAll<HTMLElement>(CHOICE_SEL).forEach(button => {
          if (pending.delete(button.getAttribute("data-lg-choice")!)) button.click();
        });
      } finally {
        clearing = false;
      }
    }, true);
  },
};
export const css = "";
