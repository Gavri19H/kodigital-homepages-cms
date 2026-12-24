// "No specific date" as a rule field of its own: Yes, No, or not known while the question has not been asked (or is skipped).
// Nothing goes into the date answer, so offers and reports see an empty date, as before.
import type { RuleBuilderField } from "../../../../admin/leadgen/rule-fields-visitor";

export const NO_DATE_PREFIX = "dyn:l1:no_date_";
export const NO_DATE_LABEL = "No specific date";

type Part = { type?: string; internal_field?: string; props?: { dyn?: { date_look?: DateTick } }; children?: Part[] };
type DateTick = { add_no_specific?: boolean; no_date_label?: string };

const choices = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];

/** The answer names of the date questions that offer the tick, with the tick's own words. */
export function noDateQuestions(parts: unknown, found = new Map<string, string>()): Map<string, string> {
  for (const part of Array.isArray(parts) ? parts as (Part | null)[] : []) {
    const tick = part?.type === "DateQuestion" ? part.props?.dyn?.date_look : undefined;
    if (tick?.add_no_specific === true && part!.internal_field && !found.has(part!.internal_field)) {
      found.set(part!.internal_field, tick.no_date_label?.trim() || NO_DATE_LABEL);
    }
    if (part?.children) noDateQuestions(part.children, found);
  }
  return found;
}

/** `questions`: the funnel's question fields, whose words name the date. */
export function noDateRuleFields(screens: readonly { content_json: string | null }[], questions: readonly RuleBuilderField[]): RuleBuilderField[] {
  const found = new Map<string, string>();
  for (const { content_json } of screens) {
    try {
      noDateQuestions(JSON.parse(content_json ?? "null")?.components, found);
    } catch {
      // An unreadable screen offers no question either.
    }
  }
  return [...found].map(([field, words]) => ({
    internal_field: NO_DATE_PREFIX + field,
    label: `${questions.find(question => question.internal_field === field)?.label ?? field}: ${words}`,
    group: "question",
    choices,
    stored_choices: choices.map(({ value, label }) => ({ label, stored: value })),
  }));
}
