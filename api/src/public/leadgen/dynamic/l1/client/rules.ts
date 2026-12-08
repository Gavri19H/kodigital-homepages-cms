import { isConditionGroup, type LgConditionGroup } from "../../../runtime/dependencies";
import { applyComponentVisibility } from "../../../runtime/render";
import type { LgConditional } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime, LgDynSection } from "../../client/hooks";
import { matchShowWhen } from "../cond";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
// Calculation and timer values change without an answer: a date picked, a timer tick.
const VALUE_RULE = /^dyn:l1:(calc|timer)_/;
const checked = new WeakMap<object, string>();

function fieldsOf(condition: LgConditional | LgConditionGroup): string[] {
  if (isConditionGroup(condition)) return condition.conditions.flatMap(fieldsOf);
  return [typeof condition?.when === "string" ? condition.when : ""];
}

// The Studio stores a comparison number typed for a calculation or timer as text ("5.5"),
// which the page's comparison never matches. Read such a number as the number it is.
export function numberBounds(node: unknown): void {
  if (node && typeof node === "object") {
    const rule = node as { when?: unknown; op?: unknown; value?: unknown };
    if (typeof rule.when === "string" && VALUE_RULE.test(rule.when) && /^[gl]te?$/.test(rule.op as string)
      && typeof rule.value === "string" && rule.value.trim() && isFinite(+rule.value)) rule.value = +rule.value;
    Object.values(node).forEach(numberBounds);
  }
}

// Re-check the screen's show rules that read a calculation or a timer. Unless forced,
// a rule is checked again only when one of those values changed since its last check.
export function reapplyValueRules(engine: LgDynEngineApi, index: number, force?: boolean): void {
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
  const visibility = [];
  for (const { question_id, conditional } of components) {
    if (!conditional) continue;
    const fields = fieldsOf(conditional);
    if (fields.some(field => !field || field.startsWith("__"))) continue;
    const read = fields.filter(field => VALUE_RULE.test(field));
    if (!read.length) continue;
    const values = JSON.stringify(read.map(valueOf));
    if (!force && checked.get(conditional) === values) continue;
    checked.set(conditional, values);
    visibility.push({ question_id, visible: matchShowWhen(conditional, valueOf) });
  }
  applyComponentVisibility(host, visibility);
}
