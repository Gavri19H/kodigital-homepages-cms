import type { RuleBuilderField } from "../../../../admin/leadgen/rule-fields";
import { registerDynQuoteArea, type DynIssue, type DynQuoteAreaDef } from "../registry";

// Quote > Themes > "Use this other theme when": a saved theme preset (picked) and
// rule rows like Flow > "Show this screen only when" (fields picked from the
// quote's list). The page checks the rule once, when it opens: a visitor who
// matches sees the other theme for the whole visit. Off until saved.
export const L1_LOOK_AREA = "look";
export const L1_LOOK_PACK = "l1-look";
// "Returning visitor": this browser opened this quote before (an earlier page load).
export const RETURNING_FIELD = "dyn:l1:returning";
export const MAX_LOOK_CONDITIONS = 20;
const MAX_RULE_VALUES = 50;

type RuleScalar = string | number | boolean;
export type LookCondition = { when: string; op: string; value?: RuleScalar; values?: RuleScalar[]; from?: number; to?: number };
export type LookRule = { match: "all" | "any"; conditions: LookCondition[] };
export type L1Look = { v: 1; theme_id: string; when: LookRule };

const choices = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];
export const RETURNING_RULE_FIELD: RuleBuilderField = {
  internal_field: RETURNING_FIELD, label: "Returning visitor", group: "visitor", choices,
  stored_choices: choices.map(({ value, label }) => ({ label, stored: value })),
  hint: "Yes when this browser opened this quote before",
};

const lookKeys = new Set(["v", "theme_id", "when"]);
const ruleKeys = new Set(["match", "conditions"]);
const conditionKeys = new Set(["when", "op", "value", "values", "from", "to"]);
const OPS = new Set(["eq", "neq", "gt", "lt", "gte", "lte", "range", "in", "not_in"]);
// Preset ids are minted as thm_<slug> (themes-handlers.ts mintThemeId).
const THEME_ID = /^[A-Za-z0-9_-]{1,100}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
const isScalar = (value: unknown): value is RuleScalar =>
  typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const issue = (path: string, code: string, message: string): DynIssue => ({ path, code, message });

function conditionIssues(condition: unknown, path: string, n: number): DynIssue[] {
  if (!isRecord(condition)) return [issue(path, "invalid_look_condition", `Choose a field, a comparison and a value for condition ${n}.`)];
  const issues: DynIssue[] = [];
  for (const key of Object.keys(condition)) {
    if (!conditionKeys.has(key)) issues.push(issue(`${path}.${key}`, "unknown_look_setting", "Remove this unrecognized rule setting."));
  }
  const { when, op } = condition;
  if (typeof when !== "string" || when.trim() === "" || when.length > 200) {
    issues.push(issue(`${path}.when`, "invalid_look_field", `Choose the field condition ${n} checks.`));
  }
  if (typeof op !== "string" || !OPS.has(op)) {
    issues.push(issue(`${path}.op`, "invalid_look_op", `Choose how condition ${n} compares.`));
  } else if (op === "range") {
    if (!isNumber(condition.from) || !isNumber(condition.to)) {
      issues.push(issue(path, "invalid_look_range", `Enter both numbers for "between" in condition ${n}.`));
    }
  } else if (op === "in" || op === "not_in") {
    const values = condition.values;
    if (!Array.isArray(values) || values.length === 0 || values.length > MAX_RULE_VALUES || !values.every(isScalar)) {
      issues.push(issue(`${path}.values`, "invalid_look_values", `Choose 1 to ${MAX_RULE_VALUES} values for condition ${n}.`));
    }
  } else if (op === "eq" || op === "neq") {
    if (!isScalar(condition.value)) issues.push(issue(`${path}.value`, "invalid_look_value", `Choose or enter the value condition ${n} compares with.`));
  } else if (!isNumber(condition.value)) {
    issues.push(issue(`${path}.value`, "invalid_look_number", `Enter a number for condition ${n}.`));
  }
  return issues;
}

export function validateLook(value: unknown): DynIssue[] {
  if (!isRecord(value)) return [issue("", "invalid_look", "Choose the other theme and its conditions, or turn the rule off.")];
  const issues: DynIssue[] = [];
  for (const key of Object.keys(value)) {
    if (!lookKeys.has(key)) issues.push(issue(key, "unknown_look_setting", "Remove this unrecognized setting."));
  }
  if (value.v !== 1) issues.push(issue("v", "invalid_look_version", "Use look settings version 1."));
  if (typeof value.theme_id !== "string" || !THEME_ID.test(value.theme_id)) {
    issues.push(issue("theme_id", "invalid_look_theme", "Choose the other theme."));
  }
  const rule = value.when;
  if (!isRecord(rule)) return [...issues, issue("when", "invalid_look_rule", "Add the conditions for the other theme.")];
  for (const key of Object.keys(rule)) {
    if (!ruleKeys.has(key)) issues.push(issue(`when.${key}`, "unknown_look_setting", "Remove this unrecognized rule setting."));
  }
  if (rule.match !== "all" && rule.match !== "any") {
    issues.push(issue("when.match", "invalid_look_match", "Choose Match ALL or Match ANY of these conditions."));
  }
  const conditions = rule.conditions;
  if (!Array.isArray(conditions) || conditions.length === 0) {
    issues.push(issue("when.conditions", "invalid_look_rule", "Add the conditions for the other theme."));
  } else if (conditions.length > MAX_LOOK_CONDITIONS) {
    issues.push(issue("when.conditions", "too_many_look_conditions", `Use up to ${MAX_LOOK_CONDITIONS} conditions.`));
  } else {
    conditions.forEach((condition, index) => issues.push(...conditionIssues(condition, `when.conditions[${index}]`, index + 1)));
  }
  return issues;
}

// The page receives the picked theme id and only the rule keys its operator reads.
export function projectLook(value: unknown): Omit<L1Look, "v"> | undefined {
  if (validateLook(value).length) return undefined;
  const { theme_id, when } = value as L1Look;
  return {
    theme_id,
    when: {
      match: when.match,
      conditions: when.conditions.map(({ when: field, op, value: one, values, from, to }) => op === "range"
        ? { when: field, op, from, to }
        : op === "in" || op === "not_in" ? { when: field, op, values } : { when: field, op, value: one }),
    },
  };
}

export const lookArea: DynQuoteAreaDef = {
  lane: "l1",
  area: L1_LOOK_AREA,
  packs: [L1_LOOK_PACK],
  validate: validateLook,
  project: projectLook,
};

// The picked theme of a published look (resolved.dyn / config.dyn), if any.
export function lookThemeId(dyn: unknown): string | undefined {
  const quote = isRecord(dyn) ? dyn.quote : undefined;
  const look = isRecord(quote) ? quote[L1_LOOK_AREA] : undefined;
  const id = isRecord(look) ? look.theme_id : undefined;
  return typeof id === "string" && THEME_ID.test(id) ? id : undefined;
}

export function registerL1Look(): void {
  registerDynQuoteArea(lookArea);
}
