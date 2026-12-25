// A part's "Show when" can read every value a text can show: rule fields "dyn:l1:ready_<name>"
// (ready-made values) and "dyn:l1:answer_<internal field>" (an answer from an earlier screen).
export const READY_RULE_PREFIX = "dyn:l1:ready_";
export const ANSWER_RULE_PREFIX = "dyn:l1:answer_";
export const VISIT_RULE = /^dyn:l1:(ready|answer)_/;

export function hasVisitRule(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  const { when } = value as { when?: unknown };
  return (typeof when === "string" && VISIT_RULE.test(when)) || Object.values(value).some(hasVisitRule);
}
