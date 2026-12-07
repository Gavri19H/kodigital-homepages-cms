import { isConditionGroup, type LgConditionGroup } from "../../../runtime/dependencies";
import { applyComponentVisibility } from "../../../runtime/render";
import type { LgConditional } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime, LgDynSection, VarScope } from "../../client/hooks";
import { matchShowWhen } from "../cond";
import { CALC_RULE_PREFIX } from "./resolve";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const TIMER_RULE_PREFIX = "dyn:l1:timer_";
const ENDED = "_ended";

// Each pack supplies the variable source it owns. A calc: lookup in the base
// resolver already calls ruleValue, so only the calculation pack evaluates it.
export function createRuleValue(sources: { resolve?: VarScope; ended?: (id: string) => boolean | undefined }) {
  return function ruleValue(field: string): unknown {
    if (field.startsWith(CALC_RULE_PREFIX)) return sources.resolve?.("calc:" + field.slice(CALC_RULE_PREFIX.length));
    if (field.startsWith(TIMER_RULE_PREFIX) && field.endsWith(ENDED)) {
      const id = field.slice(TIMER_RULE_PREFIX.length, -ENDED.length);
      if (id) return sources.ended?.(id);
    }
  };
}

function fieldsOf(condition: LgConditional | LgConditionGroup): string[] {
  if (isConditionGroup(condition)) return condition.conditions.flatMap(fieldsOf);
  return [typeof condition?.when === "string" ? condition.when : ""];
}

export function reapplyTimerRules(engine: LgDynEngineApi, index: number): void {
  const section: LgDynSection | undefined = engine.config.sections[index];
  const host = engine.sectionEl(index);
  if (!section || !host) return;
  // The engine flattens children into components and saves grid parents in lgGrids.
  const components = section.lgGrids ? [...section.components, ...section.lgGrids]
    : section.components.flatMap(component => [component, ...(component.children ?? [])]);
  let answers: Record<string, unknown> | undefined;
  const valueOf = (field: string) => field.startsWith("dyn:")
    ? window.__LG_DYN__.c("ruleValue", field) : (answers ??= engine.answers())[field];
  const visibility = [];
  for (const { question_id, conditional } of components) {
    if (!conditional) continue;
    const fields = fieldsOf(conditional);
    if (fields.some(field => !field || field.startsWith("__"))) continue;
    if (!fields.some(field => field.startsWith(TIMER_RULE_PREFIX))) continue;
    visibility.push({ question_id, visible: matchShowWhen(conditional, valueOf) });
  }
  applyComponentVisibility(host, visibility);
}
