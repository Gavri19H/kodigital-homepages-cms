import { isConditionGroup, type LgConditionGroup } from "../../../runtime/dependencies";
import { applyComponentVisibility } from "../../../runtime/render";
import type { LgComponentConfig, LgConditional, LgPublicConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime, LgDynSection } from "../../client/hooks";
import { matchShowWhen } from "../cond";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
// Calculation and timer values change without an answer: a date picked, a timer tick.
const VALUE_RULE = /^dyn:l1:(calc|timer)_/;
const checked = new WeakMap<object, string>();
type PopupRules = { lgPopupOpened?: boolean; lgPopupConditions?: Map<string, LgConditional | undefined> };

// Other packs also load l1 for formatting. Only saved variable settings opt
// the funnel into answer-driven visibility.
export function usesVariableSettings(config: LgPublicConfig & { dyn?: { quote?: { variables?: unknown } } }): boolean {
  function partUsesVars(part: LgComponentConfig & { dyn?: { vars?: unknown } }): boolean {
    return Boolean(part.dyn?.vars || part.children?.some(partUsesVars));
  }
  return Boolean(config.dyn?.quote?.variables) || config.sections.some((section: LgDynSection & { dyn?: { vars_section?: unknown } }) =>
    section.dyn?.vars_section || section.components.some(partUsesVars) || section.lgGrids?.some(partUsesVars));
}

export function changedAnswerKey(event: Event): string | undefined {
  const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
  const id = ids?.length === 1 ? ids[0] : undefined;
  if (typeof id === "string" && id.startsWith("answer:")) return id.slice(7);
}

function fieldsOf(condition: LgConditional | LgConditionGroup): string[] {
  if (isConditionGroup(condition)) return condition.conditions.flatMap(fieldsOf);
  return [typeof condition?.when === "string" ? condition.when : ""];
}

// The Studio stores a comparison number typed for a calculation or timer as text ("5.5"),
// which the page's comparison never matches. Read such a number as the number it is.
// "is", "is not", "one of" and "not one of" too (W2-H: Walk 12 "calc_c17 is 1" stayed hidden
// at 1): a calculation reads every numeric-looking value as a number (l1/calc.ts normalizeLeaf).
const numericText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && isFinite(+value);
export function numberBounds(node: unknown): void {
  if (node && typeof node === "object") {
    const rule = node as { when?: unknown; op?: unknown; value?: unknown; values?: unknown };
    if (typeof rule.when === "string" && VALUE_RULE.test(rule.when)) {
      if (/^([gl]te?|n?eq)$/.test(rule.op as string) && numericText(rule.value)) rule.value = +rule.value;
      if (/^(not_)?in$/.test(rule.op as string) && Array.isArray(rule.values)) {
        rule.values = rule.values.map(value => numericText(value) ? +value : value);
      }
    }
    Object.values(node).forEach(numberBounds);
  }
}

// Clock events concern calculated/timer rules. Answer edits also concern rules
// on picked references and internal fields, including in mixed all/any groups.
export function reapplyValueRules(engine: LgDynEngineApi, index: number, reason?: "answer" | "force"): void {
  const section: LgDynSection | undefined = engine.config.sections[index];
  const host = engine.sectionEl(index);
  if (!section || !host) return;
  // The engine flattens children into components and saves grid parents in lgGrids.
  const components = section.lgGrids ? [...section.components, ...section.lgGrids]
    : section.components.flatMap(component => [component, ...(component.children ?? [])]);
  let answers: Record<string, unknown> | undefined;
  const valueOf = (field: string) => {
    if (field.startsWith("dyn:")) return window.__LG_DYN__.c("ruleValue", field);
    if (field.startsWith("answer:")) return window.__LG_DYN__.vars(field);
    return (answers ??= engine.answers())[field];
  };
  // L7 wraps every pop-up part in its step-walk gate, which is always closed. In an opened pop-up
  // each part answers to its own stored rule (walk P1: the goal headline stayed hidden).
  const popup = (section as PopupRules).lgPopupOpened ? (section as PopupRules).lgPopupConditions : undefined;
  const visibility = [];
  for (const component of components) {
    const { question_id } = component;
    const conditional = popup?.has(question_id) ? popup.get(question_id) : component.conditional;
    if (!conditional) continue;
    const fields = fieldsOf(conditional);
    if (fields.some(field => !field || field.startsWith("__"))) continue;
    if (!fields.some(field => VALUE_RULE.test(field) || (reason === "answer" && !field.startsWith("dyn:")))) continue;
    const values = Object.fromEntries(fields.map(field => [field, valueOf(field)]));
    const signature = JSON.stringify(values);
    if (reason !== "force" && checked.get(component) === signature) continue;
    checked.set(component, signature);
    visibility.push({ question_id, visible: matchShowWhen(conditional, field => values[field]) });
  }
  applyComponentVisibility(host, visibility);
}
