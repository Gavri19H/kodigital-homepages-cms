// Pure helpers for the Flow qualification-rule editor and the transform-step editor.
// No UI code here, so every rule can be unit tested. The shapes follow the engine's
// admin contract (transform, predicate, valueExpression, qualificationRule) exactly.

import { isRecord } from "./product-state";
import { applyRuleValueField, PICK_AGAIN_VALUE, readAsAmount } from "./flow-draft-helpers";

type Item = Record<string, unknown>;
export type Path = ReadonlyArray<number>;

// ---- Limits (from the engine contract and its rule checks) ----

export const RULE_LIMITS = Object.freeze({
  /** Rules in one Flow. */
  maxRules: 100,
  /** Conditions directly inside one group. */
  maxGroupItems: 100,
  /** Conditions (not groups) across all rules of a Flow. */
  maxConditions: 100,
  /** Values in one "is one of" list, and across all lists of a Flow. */
  maxListValues: 500,
  /**
   * The rule's own condition is level 1. A group may sit on levels 1 to 4; a level-5 item must be
   * a plain condition. So groups nest at most 4 deep and conditions sit at most 5 levels deep.
   */
  maxGroupLevel: 4,
  maxConditionLevel: 5,
  /** Steps in one field's transform list. */
  maxTransforms: 16,
  /** Rows in one lookup table. */
  maxLookupRows: 500,
  /** Words in each yes/no word list. */
  maxWords: 64,
  /** Longest text in a list item, lookup cell, rule value or step setting. */
  maxText: 256,
  /** Longest comparison value for a condition. */
  maxCompareText: 2048,
});

/**
 * The service checks the size of a whole Flow when it is saved, and that check refuses long lists
 * well before the limits above (measured: a lookup table of about 150 rows, or an "is one of" list
 * of about 470 values, in an otherwise small Flow). Past these sizes we warn.
 */
export const SAFE_SIZES = Object.freeze({ lookupRows: 100, listValues: 400 });
export const LONG_LIST_WARNING = "Very long lists can be refused when the Flow is saved. Keep it shorter if saving fails.";

const SAFE_CODE = /^[a-z0-9][a-z0-9_.:-]{0,127}$/u;
const DECIMAL_TEXT = /^([+-]?)([0-9]+)(?:\.([0-9]{1,4}))?$/u;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/u;
const DATE_TIME_CANONICAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const DATE_TIME_LOOSE = /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(?:[Zz]|UTC)?$/u;
const MONEY_CAP = 1_000_000_000;

export function isSafeName(value: unknown): value is string {
  return typeof value === "string" && SAFE_CODE.test(value);
}

/** A number the engine reads exactly: digits, an optional minus or plus, up to 4 digits after the dot, at most 14 before. */
export function isDecimalText(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = value.trim().match(DECIMAL_TEXT);
  return match !== null && (match[2] ?? "").replace(/^0+(?=\d)/u, "").length <= 14;
}

function decimalNumber(value: string): number {
  return Number(value.trim());
}

/** A date the engine compares correctly: 2026-11-03, or a full UTC time exactly like 2026-11-03T14:05:00.000Z. */
export function isDateText(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (DATE_ONLY.test(value)) return realDate(value, "T00:00:00.000Z");
  return DATE_TIME_CANONICAL.test(value) && realDate(value, "");
}

function realDate(value: string, suffix: string): boolean {
  const time = Date.parse(value + suffix);
  return Number.isFinite(time) && new Date(time).toISOString() === (suffix === "" ? value : value + suffix);
}

/**
 * Turns a time typed loosely ("2026-11-03 14:05", "2026-11-03T14:05:00Z") into the exact form the
 * engine compares (2026-11-03T14:05:00.000Z). Anything else is returned unchanged.
 */
export function canonicalDateText(value: string): string {
  const text = value.trim();
  if (DATE_ONLY.test(text) || DATE_TIME_CANONICAL.test(text)) return text;
  const match = text.match(DATE_TIME_LOOSE);
  if (match === null) return value;
  const [, year, month, day, hour, minute, second = "00", millis = ""] = match;
  const candidate = `${year}-${month}-${day}T${hour}:${minute}:${second}.${millis.padEnd(3, "0")}Z`;
  return isDateText(candidate) ? candidate : value;
}

// ---- Lists ----

/** One value per line; spaces at either end are removed, empty lines and repeats dropped. */
export function parseList(text: string): string[] {
  return [...new Set(text.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line !== ""))];
}

export function formatList(values: unknown): string {
  return Array.isArray(values) ? values.map((value) => String(value)).join("\n") : "";
}

/** The saved list as text items (anything that is not text is shown as text). */
export function listValues(values: unknown): string[] {
  return Array.isArray(values) ? values.map((value) => (typeof value === "string" ? value : JSON.stringify(value))) : [];
}

function listProblems(values: unknown, what: string, maximum: number): string[] {
  if (!Array.isArray(values) || values.length === 0) return [`add at least one ${what}`];
  const problems: string[] = [];
  if (values.length > maximum) problems.push(`use at most ${maximum} ${what}s (now ${values.length})`);
  if (values.some((value) => typeof value !== "string" || value.trim() === "")) problems.push(`remove the empty ${what}`);
  if (values.some((value) => typeof value === "string" && value.length > RULE_LIMITS.maxText)) {
    problems.push(`each ${what} can be at most ${RULE_LIMITS.maxText} characters`);
  }
  if (new Set(values.map((value) => JSON.stringify(value))).size !== values.length) problems.push(`each ${what} can appear only once`);
  return problems;
}

// ---- Condition catalogue ----

export type ConditionInput = "none" | "field" | "value" | "values" | "range" | "group";
export type ValueFormat = "text" | "number" | "date";

export interface ConditionKind {
  readonly op: string;
  readonly label: string;
  readonly input: ConditionInput;
  readonly format: ValueFormat;
  readonly help: string;
}

const NUMBER_HELP = "The field must hold a plain number, such as a field read as an amount in Map fields. "
  + "Write the number with a dot and up to 4 digits after it, for example 12.50.";
const DATE_HELP = "Write a date like 2026-11-03 (it means midnight at the start of that day, UTC) "
  + "or an exact time like 2026-11-03T14:05:00.000Z. Times are compared in UTC.";
const TEXT_HELP = "Compared exactly, including capital letters, after the field's own steps in Map fields.";

export const CONDITION_CATALOGUE: ReadonlyArray<ConditionKind> = Object.freeze([
  { op: "always", label: "Always (every record)", input: "none", format: "text", help: "Matches every record." },
  { op: "is_present", label: "Field has a value", input: "field", format: "text", help: "Matches when the field is not empty." },
  { op: "is_empty", label: "Field is empty", input: "field", format: "text", help: "Matches when the field is missing or empty." },
  { op: "equals", label: "Field is exactly", input: "value", format: "text", help: TEXT_HELP },
  { op: "not_equals", label: "Field is not", input: "value", format: "text", help: TEXT_HELP },
  { op: "contains", label: "Field contains", input: "value", format: "text", help: TEXT_HELP },
  { op: "starts_with", label: "Field starts with", input: "value", format: "text", help: TEXT_HELP },
  { op: "in", label: "Field is one of", input: "values", format: "text", help: `One value per line. ${TEXT_HELP}` },
  { op: "not_in", label: "Field is none of", input: "values", format: "text", help: `One value per line. ${TEXT_HELP}` },
  { op: "number_lt", label: "Number is less than", input: "value", format: "number", help: NUMBER_HELP },
  { op: "number_lte", label: "Number is at most", input: "value", format: "number", help: NUMBER_HELP },
  { op: "number_gt", label: "Number is more than", input: "value", format: "number", help: NUMBER_HELP },
  { op: "number_gte", label: "Number is at least", input: "value", format: "number", help: NUMBER_HELP },
  { op: "number_between", label: "Number is between", input: "range", format: "number", help: `Both ends are included. ${NUMBER_HELP}` },
  { op: "date_before", label: "Date is before", input: "value", format: "date", help: DATE_HELP },
  { op: "date_after", label: "Date is after", input: "value", format: "date", help: DATE_HELP },
  { op: "date_on_or_before", label: "Date is on or before", input: "value", format: "date", help: DATE_HELP },
  { op: "date_on_or_after", label: "Date is on or after", input: "value", format: "date", help: DATE_HELP },
  { op: "all", label: "All of these are true", input: "group", format: "text", help: "Matches when every condition inside is true." },
  { op: "any", label: "Any of these is true", input: "group", format: "text", help: "Matches when at least one condition inside is true." },
]);

export const GROUP_OPS: ReadonlyArray<string> = Object.freeze(["all", "any"]);

export function conditionKind(op: unknown): ConditionKind | undefined {
  return CONDITION_CATALOGUE.find((kind) => kind.op === op);
}

export function isGroup(predicate: unknown): predicate is Item & { op: "all" | "any"; predicates: unknown[] } {
  return isRecord(predicate) && GROUP_OPS.includes(String(predicate.op)) && Array.isArray(predicate.predicates);
}

/** A new condition of this type with empty inputs. A group starts with one empty "Field is exactly". */
export function defaultPredicate(op: string): Item {
  const kind = conditionKind(op);
  switch (kind?.input) {
    case "field": return { op, field: "" };
    case "value": return { op, field: "", value: "" };
    case "values": return { op, field: "", values: [] };
    case "range": return { op, field: "", minimum: "", maximum: "" };
    case "group": return { op, predicates: [defaultPredicate("equals")] };
    default: return { op: "always" };
  }
}

function firstField(predicate: unknown): string {
  if (isGroup(predicate)) {
    for (const child of predicate.predicates) {
      const field = firstField(child);
      if (field !== "") return field;
    }
    return "";
  }
  return isRecord(predicate) && typeof predicate.field === "string" ? predicate.field : "";
}

/**
 * Changes a condition's type and keeps what still fits: the field, the comparison value between
 * value types, the list between "is one of" and "is none of", and the children between the two
 * group types. Turning a condition into a group puts the old condition inside it.
 */
export function changePredicateOp(old: unknown, op: string): Item {
  const kind = conditionKind(op);
  if (kind === undefined) return isRecord(old) ? old : defaultPredicate("always");
  const previous = isRecord(old) ? old : {};
  const previousKind = conditionKind(previous.op);
  if (kind.input === "group") {
    if (isGroup(previous)) return { op, predicates: previous.predicates };
    return { op, predicates: [isRecord(old) && previousKind !== undefined ? old : defaultPredicate("equals")] };
  }
  const next = defaultPredicate(op);
  if ("field" in next) next.field = firstField(previous);
  if (kind.input === "value" && previousKind?.input === "value" && previousKind.format === kind.format
      && typeof previous.value === "string") next.value = previous.value;
  if (kind.input === "values" && Array.isArray(previous.values)) next.values = previous.values;
  if (kind.input === "range" && previousKind?.input === "value" && previousKind.format === "number"
      && typeof previous.value === "string") next.minimum = previous.value;
  return next;
}

// ---- Condition tree (a path is the list of positions from the rule's own condition) ----

/** The level of the item at this path: the rule's own condition is level 1. */
export function predicateLevel(path: Path): number {
  return path.length + 1;
}

/** True when a group may sit at this path (levels 1 to 4). */
export function canNest(path: Path): boolean {
  return predicateLevel(path) <= RULE_LIMITS.maxGroupLevel;
}

/** True when a new group may be added inside the group at this path. */
export function canAddGroupInside(groupPath: Path): boolean {
  return canNest([...groupPath, 0]);
}

/** The deepest level used in this condition tree (1 for a single condition). */
export function predicateDepth(predicate: unknown, level = 1): number {
  if (!isGroup(predicate) || predicate.predicates.length === 0) return level;
  return Math.max(...predicate.predicates.map((child) => predicateDepth(child, level + 1)));
}

/** The deepest level a group sits on in this tree (0 when there is no group). */
export function groupDepth(predicate: unknown, level = 1): number {
  if (!isGroup(predicate)) return 0;
  return Math.max(level, ...predicate.predicates.map((child) => groupDepth(child, level + 1)));
}

export function predicateAt(root: unknown, path: Path): unknown {
  let current: unknown = root;
  for (const index of path) {
    if (!isGroup(current)) return undefined;
    current = current.predicates[index];
  }
  return current;
}

export function replacePredicateAt(root: unknown, path: Path, next: Item): Item {
  if (path.length === 0) return next;
  if (!isGroup(root)) return isRecord(root) ? root : next;
  const [head, ...rest] = path;
  return {
    ...root,
    predicates: root.predicates.map((child, index) => (index === head ? replacePredicateAt(child, rest, next) : child)),
  };
}

function updateGroupAt(root: unknown, groupPath: Path, change: (children: unknown[]) => unknown[]): Item {
  const group = predicateAt(root, groupPath);
  if (!isGroup(group)) return isRecord(root) ? root : defaultPredicate("always");
  return replacePredicateAt(root, groupPath, { ...group, predicates: change(group.predicates) });
}

/** Adds a condition at the end of the group at this path (refused when the group is full). */
export function addConditionToGroup(root: unknown, groupPath: Path, predicate: Item = defaultPredicate("equals")): Item {
  return updateGroupAt(root, groupPath, (children) => (children.length >= RULE_LIMITS.maxGroupItems ? children : [...children, predicate]));
}

/** Adds an "All of these are true" group inside the group at this path, when the depth limit allows it. */
export function addGroupToGroup(root: unknown, groupPath: Path, op: "all" | "any" = "all"): Item {
  if (!canAddGroupInside(groupPath)) return isRecord(root) ? root : defaultPredicate("always");
  return addConditionToGroup(root, groupPath, defaultPredicate(op));
}

/**
 * Removes the item at this path. A group keeps at least one item, and the rule's own condition
 * cannot be removed (change its type instead).
 */
export function removePredicateAt(root: unknown, path: Path): Item {
  if (path.length === 0) return isRecord(root) ? root : defaultPredicate("always");
  const index = path[path.length - 1] ?? -1;
  return updateGroupAt(root, path.slice(0, -1), (children) => (children.length <= 1 ? children : children.filter((_, item) => item !== index)));
}

export function canRemovePredicate(root: unknown, path: Path): boolean {
  if (path.length === 0) return false;
  const parent = predicateAt(root, path.slice(0, -1));
  return isGroup(parent) && parent.predicates.length > 1;
}

/** Moves the item at this path one place up (-1) or down (+1) inside its group. */
export function movePredicateAt(root: unknown, path: Path, delta: -1 | 1): Item {
  if (path.length === 0) return isRecord(root) ? root : defaultPredicate("always");
  const index = path[path.length - 1] ?? -1;
  return updateGroupAt(root, path.slice(0, -1), (children) => moveItem(children, index, delta));
}

/**
 * Puts the condition at this path inside a new group together with a new empty condition, so the
 * user can say "this and also that". Refused when a group is not allowed at this level.
 */
export function wrapInGroup(root: unknown, path: Path, op: "all" | "any" = "all"): Item {
  const current = predicateAt(root, path);
  if (!canNest(path) || !isRecord(current)) return isRecord(root) ? root : defaultPredicate("always");
  return replacePredicateAt(root, path, { op, predicates: [current, defaultPredicate("equals")] });
}

/** Conditions (not groups) and list values in one condition tree. */
export function countConditions(predicate: unknown): { conditions: number; listValues: number } {
  if (isGroup(predicate)) {
    return predicate.predicates.reduce<{ conditions: number; listValues: number }>((total, child) => {
      const counted = countConditions(child);
      return { conditions: total.conditions + counted.conditions, listValues: total.listValues + counted.listValues };
    }, { conditions: 0, listValues: 0 });
  }
  const values = isRecord(predicate) && Array.isArray(predicate.values) ? predicate.values.length : 0;
  return { conditions: 1, listValues: values };
}

// ---- Generic list moves ----

export function moveItem<T>(items: ReadonlyArray<T>, index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return [...items];
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved as T);
  return next;
}

export function removeItem<T>(items: ReadonlyArray<T>, index: number): T[] {
  return items.filter((_, item) => item !== index);
}

// ---- Outcomes and values ----

export const OUTCOME_STATUSES: ReadonlyArray<{ readonly value: string; readonly label: string }> = Object.freeze([
  { value: "qualified", label: "Qualified (counts as a conversion)" },
  { value: "waiting", label: "Waiting (check again when more data arrives)" },
  { value: "ignored", label: "Ignored (not a conversion)" },
  { value: "invalid", label: "Invalid (something is wrong with the record)" },
]);

export type ValueKind = "field" | "fixed" | "multiply";

/** Each value rule goes with one kind of value; the engine refuses any other pairing. */
export const VALUE_RULES: ReadonlyArray<{ readonly value: string; readonly label: string; readonly kind: ValueKind }> = Object.freeze([
  { value: "actual_payout", label: "Actual payout (from a field)", kind: "field" },
  { value: "bid_full", label: "Full bid (from a field)", kind: "field" },
  { value: "bid_half", label: "Part of the bid (a field times a number)", kind: "multiply" },
  { value: "fixed_amount", label: "Fixed amount", kind: "fixed" },
]);

export const FIXED_AMOUNT_HELP = "Write the amount with a dot and up to 4 digits after it, for example 25 or 12.50. Up to 1,000,000,000.";
export const FACTOR_HELP = "For example 0.5 for half. If the result needs more than 4 digits after the dot, the value can't be read.";
export const VALUE_ERROR_HELP = "The value can't be read when the field is missing or is not a plain number, "
  + "when it is above 1,000,000,000, or when multiplying gives more than 4 digits after the dot. "
  + "When this is off, such a record is marked Invalid.";

export function valueKindForRule(rule: unknown): ValueKind {
  return VALUE_RULES.find((item) => item.value === rule)?.kind ?? "field";
}

function outcomeValueField(outcome: unknown): string {
  return isRecord(outcome) && isRecord(outcome.value) && typeof outcome.value.field === "string" ? outcome.value.field : "";
}

/** A non-qualified outcome (no value). */
export function plainOutcome(status: string): Item {
  return { status, effective_value_rule: status, value: null };
}

/** The outcome for this value rule, keeping the field and the number already typed where they still fit. */
export function outcomeForValueRule(rule: string, previous?: unknown): Item {
  const kind = valueKindForRule(rule);
  const previousValue = isRecord(previous) && isRecord(previous.value) ? previous.value : {};
  const field = outcomeValueField(previous) || (rule === "actual_payout" ? "payout_amount" : "bid_amount");
  if (kind === "fixed") {
    return { status: "qualified", effective_value_rule: rule, value: { kind: "fixed", amount: typeof previousValue.amount === "string" ? previousValue.amount : "0.0000" } };
  }
  if (kind === "multiply") {
    return { status: "qualified", effective_value_rule: rule, value: { kind: "multiply", field, factor: typeof previousValue.factor === "string" ? previousValue.factor : "0.5" } };
  }
  return { status: "qualified", effective_value_rule: rule, value: { kind: "field", field } };
}

/** The outcome for this status; a qualified outcome starts as "Actual payout" (or keeps its value rule). */
export function outcomeForStatus(status: string, previous?: unknown): Item {
  if (status !== "qualified") return plainOutcome(status);
  const previousRule = isRecord(previous) && previous.status === "qualified" ? String(previous.effective_value_rule) : "actual_payout";
  return outcomeForValueRule(VALUE_RULES.some((item) => item.value === previousRule) ? previousRule : "actual_payout", previous);
}

/** Changes the typed amount or factor of a qualified outcome. */
export function setOutcomeNumber(outcome: Item, key: "amount" | "factor", text: string): Item {
  const value = isRecord(outcome.value) ? outcome.value : {};
  return { ...outcome, value: { ...value, [key]: text } };
}

export type OutcomeTarget = { readonly kind: "rule"; readonly index: number }
  | { readonly kind: "fallback"; readonly index: number }
  | { readonly kind: "default" };

export function readRules(draft: Item): { ordered: Item[]; default_outcome: Item } {
  const rules = isRecord(draft.rules) ? draft.rules : {};
  return {
    ordered: Array.isArray(rules.ordered) ? rules.ordered.map((rule) => (isRecord(rule) ? rule : {})) : [],
    default_outcome: isRecord(rules.default_outcome) ? rules.default_outcome : plainOutcome("invalid"),
  };
}

function withRules(draft: Item, ordered: Item[], defaultOutcome?: Item): Item {
  const rules = isRecord(draft.rules) ? draft.rules : {};
  return { ...draft, rules: { ...rules, ordered, default_outcome: defaultOutcome ?? readRules(draft).default_outcome } };
}

export function readOutcome(draft: Item, target: OutcomeTarget): Item | null {
  const rules = readRules(draft);
  if (target.kind === "default") return rules.default_outcome;
  const rule = rules.ordered[target.index];
  const outcome = target.kind === "rule" ? rule?.outcome : rule?.on_value_error;
  return isRecord(outcome) ? outcome : null;
}

export function writeOutcome(draft: Item, target: OutcomeTarget, outcome: Item | null): Item {
  const rules = readRules(draft);
  if (target.kind === "default") return outcome === null ? draft : withRules(draft, rules.ordered, outcome);
  const key = target.kind === "rule" ? "outcome" : "on_value_error";
  if (target.kind === "rule" && outcome === null) return draft;
  return withRules(draft, rules.ordered.map((rule, index) => (index === target.index ? { ...rule, [key]: outcome } : rule)));
}

/**
 * Picks the field a qualified outcome reads its value from. The field is read as an amount from
 * now on (the decimal step is added in Map fields). For a rule's own outcome this is exactly
 * applyRuleValueField, the existing "Actual payout" behaviour.
 */
export function applyOutcomeValueField(draft: Item, target: OutcomeTarget, field: string): Item {
  if (field === PICK_AGAIN_VALUE) return draft;
  if (target.kind === "rule") return applyRuleValueField(draft, target.index, field);
  const outcome = readOutcome(draft, target);
  if (outcome === null) return draft;
  const value = isRecord(outcome.value) ? outcome.value : { kind: "field" };
  return readAsAmount(writeOutcome(draft, target, { ...outcome, value: { ...value, field } }), field);
}

// ---- "If the value can't be read" ----

export function hasValueErrorOutcome(rule: Item): boolean {
  return isRecord(rule.on_value_error);
}

/** Only a qualified outcome reads a value, so only then can the value fail to be read. */
export function valueErrorApplies(rule: Item): boolean {
  return isRecord(rule.outcome) && rule.outcome.status === "qualified";
}

/** Turns the fallback on (starts as "Waiting") or off (null, the engine then marks the record Invalid). */
export function setValueErrorOutcome(rule: Item, enabled: boolean): Item {
  if (!enabled) return { ...rule, on_value_error: null };
  return { ...rule, on_value_error: isRecord(rule.on_value_error) ? rule.on_value_error : plainOutcome("waiting") };
}

// ---- Rules ----

export function newRuleId(ordered: ReadonlyArray<Item>): string {
  const taken = new Set(ordered.map((rule) => rule.id));
  let number = ordered.length + 1;
  while (taken.has(`rule_${number}`)) number += 1;
  return `rule_${number}`;
}

export function addRule(draft: Item): Item {
  const { ordered } = readRules(draft);
  if (ordered.length >= RULE_LIMITS.maxRules) return draft;
  return withRules(draft, [...ordered, { id: newRuleId(ordered), predicate: { op: "always" }, outcome: plainOutcome("invalid"), on_value_error: null }]);
}

/** Removes a rule; the last rule stays (a Flow needs at least one). */
export function removeRule(draft: Item, index: number): Item {
  const { ordered } = readRules(draft);
  return ordered.length <= 1 ? draft : withRules(draft, removeItem(ordered, index));
}

export function moveRule(draft: Item, index: number, delta: -1 | 1): Item {
  return withRules(draft, moveItem(readRules(draft).ordered, index, delta));
}

export function updateRule(draft: Item, index: number, patch: Item): Item {
  return withRules(draft, readRules(draft).ordered.map((rule, item) => (item === index ? { ...rule, ...patch } : rule)));
}

export function setDefaultOutcome(draft: Item, outcome: Item): Item {
  return withRules(draft, readRules(draft).ordered, outcome);
}

/** Field names offered for conditions and values: mapped fields (main and patch inputs) and the conversion time. */
export function ruleFieldOptions(draft: Item): string[] {
  const names: string[] = [];
  const add = (mapping: unknown) => {
    if (!isRecord(mapping) || !Array.isArray(mapping.fields)) return;
    for (const field of mapping.fields) {
      if (isRecord(field) && isSafeName(field.canonical_field)) names.push(field.canonical_field);
    }
  };
  add(draft.mapping);
  if (Array.isArray(draft.patch_inputs)) {
    for (const patch of draft.patch_inputs) {
      if (isRecord(patch) && isRecord(patch.adapter_config)) add(patch.adapter_config.mapping);
    }
  }
  names.push("occurred_at");
  return [...new Set(names)];
}

// ---- Validation (plain-English problems) ----

function fieldProblems(field: unknown): string[] {
  if (typeof field !== "string" || field === "") return ["choose a field"];
  return isSafeName(field) ? [] : [`the field name "${field}" can use only lowercase letters, numbers and _ . : -`];
}

function numberProblems(value: unknown, what: string): string[] {
  if (typeof value !== "string" || value.trim() === "") return [`write ${what}`];
  return isDecimalText(value) ? [] : [`${what} must be a plain number like 12.50 (a dot, up to 4 digits after it)`];
}

/** Problems with one condition (and, for a group, everything inside it). Level 1 is the rule's own condition. */
export function predicateProblems(predicate: unknown, level = 1): string[] {
  if (!isRecord(predicate)) return ["a condition is missing"];
  const kind = conditionKind(predicate.op);
  if (kind === undefined) return [`a condition has a type this screen does not know ("${String(predicate.op)}")`];
  if (level > RULE_LIMITS.maxConditionLevel) return [`conditions can sit at most ${RULE_LIMITS.maxConditionLevel} levels deep`];
  if (kind.input === "group") {
    if (level > RULE_LIMITS.maxGroupLevel) return [`groups can be nested at most ${RULE_LIMITS.maxGroupLevel} deep; put plain conditions here`];
    const children = Array.isArray(predicate.predicates) ? predicate.predicates : [];
    const problems: string[] = [];
    if (children.length === 0) problems.push(`"${kind.label}" needs at least one condition inside`);
    if (children.length > RULE_LIMITS.maxGroupItems) problems.push(`a group can hold at most ${RULE_LIMITS.maxGroupItems} conditions`);
    for (const child of children) problems.push(...predicateProblems(child, level + 1));
    return [...new Set(problems)];
  }
  if (kind.input === "none") return [];
  const problems = fieldProblems(predicate.field);
  if (kind.input === "value") {
    const value = predicate.value;
    if (kind.format === "number") problems.push(...numberProblems(value, "the number"));
    else if (kind.format === "date") {
      if (typeof value !== "string" || value === "") problems.push("write the date");
      else if (!isDateText(value)) problems.push("write the date like 2026-11-03 or 2026-11-03T14:05:00.000Z");
    } else if (typeof value !== "string") problems.push("write the value to compare with");
    else if (value.length > RULE_LIMITS.maxCompareText) problems.push(`the value can be at most ${RULE_LIMITS.maxCompareText} characters`);
  } else if (kind.input === "values") {
    problems.push(...listProblems(predicate.values, "value", RULE_LIMITS.maxListValues));
  } else if (kind.input === "range") {
    problems.push(...numberProblems(predicate.minimum, "the lowest number"), ...numberProblems(predicate.maximum, "the highest number"));
    if (isDecimalText(predicate.minimum) && isDecimalText(predicate.maximum)
        && decimalNumber(predicate.minimum) > decimalNumber(predicate.maximum)) {
      problems.push("between needs a lowest number that is not bigger than the highest number");
    }
  }
  return problems;
}

/** Problems with one outcome (a rule's, its "If the value can't be read" fallback, or the default). */
export function outcomeProblems(outcome: unknown): string[] {
  if (!isRecord(outcome)) return ["choose an outcome"];
  const status = outcome.status;
  if (!OUTCOME_STATUSES.some((item) => item.value === status)) return ["choose an outcome"];
  if (status !== "qualified") {
    return outcome.effective_value_rule === status && outcome.value === null ? [] : ["this outcome must not have a value"];
  }
  const rule = VALUE_RULES.find((item) => item.value === outcome.effective_value_rule);
  if (rule === undefined) return ["choose how the value is worked out"];
  const value = isRecord(outcome.value) ? outcome.value : null;
  if (value === null || value.kind !== rule.kind) return ["choose how the value is worked out again"];
  if (rule.kind === "fixed") {
    const problems = numberProblems(value.amount, "the fixed amount");
    if (problems.length === 0 && decimalNumber(String(value.amount)) < 0) problems.push("the fixed amount can't be below zero");
    if (problems.length === 0 && decimalNumber(String(value.amount)) > MONEY_CAP) problems.push("the fixed amount can be at most 1,000,000,000");
    return problems;
  }
  const problems = fieldProblems(value.field).map((problem) => (problem === "choose a field" ? "choose the field with the value" : problem));
  if (rule.kind === "multiply") {
    const factor = numberProblems(value.factor, "the number to multiply by");
    if (factor.length === 0 && decimalNumber(String(value.factor)) < 0) factor.push("the number to multiply by can't be below zero");
    problems.push(...factor);
  }
  return problems;
}

export interface RuleProblems {
  /** Per rule, each message starts with "Rule N: ". */
  readonly byRule: string[][];
  /** Problems with the outcome used when no rule matches. */
  readonly defaultOutcome: string[];
  /** Problems with the rule list as a whole (counts, totals). */
  readonly overall: string[];
  /** Everything above, in order. */
  readonly all: string[];
}

export function validateRules(draft: Item): RuleProblems {
  const { ordered, default_outcome: defaultOutcome } = readRules(draft);
  const ids = new Map<string, number>();
  let conditions = 0;
  let values = 0;
  const byRule = ordered.map((rule, index) => {
    const problems: string[] = [];
    const id = rule.id;
    if (typeof id !== "string" || id === "") problems.push("give the rule a name");
    else if (!isSafeName(id)) problems.push("the rule name can use only lowercase letters, numbers and _ . : - (start with a letter or number)");
    else if (ids.has(id)) problems.push(`the name "${id}" is already used by rule ${(ids.get(id) ?? 0) + 1}`);
    if (typeof id === "string" && !ids.has(id)) ids.set(id, index);
    problems.push(...predicateProblems(rule.predicate));
    problems.push(...outcomeProblems(rule.outcome));
    if (rule.on_value_error !== null && rule.on_value_error !== undefined) {
      problems.push(...outcomeProblems(rule.on_value_error).map((problem) => `if the value can't be read: ${problem}`));
    }
    const counted = countConditions(rule.predicate);
    conditions += counted.conditions;
    values += counted.listValues;
    return [...new Set(problems)].map((problem) => `Rule ${index + 1}: ${problem}`);
  });
  const overall: string[] = [];
  if (ordered.length === 0) overall.push("Add at least one rule.");
  if (ordered.length > RULE_LIMITS.maxRules) overall.push(`Use at most ${RULE_LIMITS.maxRules} rules (now ${ordered.length}).`);
  if (conditions > RULE_LIMITS.maxConditions) overall.push(`All rules together can have at most ${RULE_LIMITS.maxConditions} conditions (now ${conditions}).`);
  if (values > RULE_LIMITS.maxListValues) overall.push(`All "is one of" lists together can have at most ${RULE_LIMITS.maxListValues} values (now ${values}).`);
  const defaultProblems = outcomeProblems(defaultOutcome).map((problem) => `When no rule matches: ${problem}`);
  return { byRule, defaultOutcome: defaultProblems, overall, all: [...byRule.flat(), ...defaultProblems, ...overall] };
}

// ---- Transform catalogue ----

export type TransformParams = "none" | "text" | "substring" | "split" | "join" | "timestamp" | "boolean" | "lookup" | "keyed_hash";

export interface TransformKind {
  readonly op: string;
  readonly label: string;
  readonly params: TransformParams;
  readonly help: string;
  /** False when the engine cannot run this step yet; a saved step is still shown and kept. */
  readonly available: boolean;
}

export const KEYED_HASH_NEEDS_KEY = "Turns the value into a code that can't be read back. It needs the service's secret hashing key, which an engineer sets up once; until then, previews and runs of this Flow stop with an error. The key name is short, like email.v1.";
const KEY_REFERENCE = /^[a-z0-9][a-z0-9_.:-]{0,127}$/;

export const TRANSFORM_CATALOGUE: ReadonlyArray<TransformKind> = Object.freeze([
  { op: "trim", label: "Remove spaces at the start and end", params: "none", help: "", available: true },
  { op: "unicode_nfc", label: "Tidy special characters (accents)", params: "none", help: "Makes letters with accents look the same however they were typed.", available: true },
  { op: "lower", label: "Make lowercase", params: "none", help: "", available: true },
  { op: "upper", label: "Make uppercase", params: "none", help: "", available: true },
  { op: "decimal", label: "Read as an amount", params: "none", help: "Reads amounts like 12.50, 12,50 and $12.50. An amount in another currency than the Flow's can't be read.", available: true },
  { op: "integer", label: "Read as a whole number", params: "none", help: "For example 42 or -7. Anything else can't be read.", available: true },
  { op: "currency", label: "Read as a currency code", params: "none", help: "A 3-letter code such as USD. Small letters are made capital.", available: true },
  { op: "prefix", label: "Add text at the start", params: "text", help: "", available: true },
  { op: "suffix", label: "Add text at the end", params: "text", help: "", available: true },
  { op: "substring", label: "Keep part of the text", params: "substring", help: "Counting starts at 0 for the first character.", available: true },
  { op: "split", label: "Split into a list", params: "split", help: "If the text has more parts than the maximum, the value can't be read. Put \"Join a list into text\" right after it.", available: true },
  { op: "join", label: "Join a list into text", params: "join", help: "Must come right after \"Split into a list\".", available: true },
  { op: "timestamp", label: "Read as a date and time", params: "timestamp", help: "The result is a UTC time like 2026-11-03T14:05:00.000Z.", available: true },
  { op: "boolean", label: "Read as yes or no", params: "boolean", help: "Words are compared exactly (capital letters count), after spaces at either end are removed. Any other word can't be read.", available: true },
  { op: "lookup", label: "Replace using a table", params: "lookup", help: "A value that is not in the table can't be read.", available: true },
  { op: "keyed_hash", label: "Hide the value with a secret key", params: "keyed_hash", help: KEYED_HASH_NEEDS_KEY, available: true },
]);

export const TIMESTAMP_FORMATS: ReadonlyArray<{ readonly value: string; readonly label: string; readonly anyZone: boolean }> = Object.freeze([
  { value: "auto", label: "Most formats (recommended): 2026-11-03T14:05:00Z, 2026-11-03 14:05:00, Unix time", anyZone: true },
  { value: "iso8601", label: "Exactly 2026-11-03T14:05:00Z (UTC only)", anyZone: false },
  { value: "yyyy-MM-dd HH:mm:ss", label: "Exactly 2026-11-03 14:05:00 (UTC only)", anyZone: false },
  { value: "dd/MM/yyyy HH:mm", label: "Exactly 03/11/2026 14:05 (UTC only)", anyZone: false },
]);

/** The engine reads the older spelling iso_8601 the same as iso8601. */
function timestampFormat(format: unknown): (typeof TIMESTAMP_FORMATS)[number] | undefined {
  return TIMESTAMP_FORMATS.find((item) => item.value === (format === "iso_8601" ? "iso8601" : format));
}

export function transformKind(op: unknown): TransformKind | undefined {
  return TRANSFORM_CATALOGUE.find((kind) => kind.op === op);
}

export function defaultTransform(op: string): Item {
  switch (transformKind(op)?.params) {
    case "text": return { op, value: "" };
    case "substring": return { op, start: 0, length: 10 };
    case "split": return { op, separator: ",", max_parts: 10 };
    case "join": return { op, separator: "," };
    case "timestamp": return { op, format: "auto", timezone: "UTC" };
    case "boolean": return { op, true_values: ["true", "yes", "1"], false_values: ["false", "no", "0"] };
    case "lookup": return { op, entries: [{ from: "", to: "" }] };
    case "keyed_hash": return { op, key_reference: "" };
    case "none": return { op };
    default: return { op: "trim" };
  }
}

/** Changes a step's type, keeping settings that mean the same (text between start/end, separator between split/join). */
export function changeTransformOp(old: unknown, op: string): Item {
  const next = defaultTransform(op);
  if (!isRecord(old)) return next;
  const before = transformKind(old.op)?.params;
  const after = transformKind(op)?.params;
  if (before === "text" && after === "text" && typeof old.value === "string") next.value = old.value;
  if ((before === "split" || before === "join") && (after === "split" || after === "join") && typeof old.separator === "string"
      && (after === "join" || old.separator !== "")) next.separator = old.separator;
  return next;
}

const TRANSFORM_KEYS: Readonly<Record<TransformParams, ReadonlyArray<string>>> = Object.freeze({
  none: ["op"],
  text: ["op", "value"],
  substring: ["op", "start", "length"],
  split: ["op", "separator", "max_parts"],
  join: ["op", "separator"],
  timestamp: ["op", "format", "timezone"],
  boolean: ["op", "true_values", "false_values"],
  lookup: ["op", "entries"],
  keyed_hash: ["op", "key_reference"],
});

/** True when this screen can edit the step: a known type with exactly the expected settings. */
export function isEditableTransform(transform: unknown): transform is Item {
  if (!isRecord(transform)) return false;
  const kind = transformKind(transform.op);
  if (kind === undefined) return false;
  const keys = Object.keys(transform).sort();
  const expected = [...TRANSFORM_KEYS[kind.params]].sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

function wholeNumberProblems(value: unknown, what: string, minimum: number, maximum: number): string[] {
  return Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum
    ? [] : [`${what} must be a whole number from ${minimum} to ${maximum}`];
}

/** Problems with one step (no "Step N:" prefix). */
export function transformProblems(transform: unknown): string[] {
  if (!isEditableTransform(transform)) return ["this step can't be read by this screen; it is kept as it is. Remove it if it is not needed"];
  const kind = transformKind(transform.op) as TransformKind;
  switch (kind.params) {
    case "text":
      return typeof transform.value === "string" && transform.value.length <= RULE_LIMITS.maxText
        ? [] : [`the text can be at most ${RULE_LIMITS.maxText} characters`];
    case "substring":
      return [
        ...wholeNumberProblems(transform.start, "the start position", 0, 16384),
        ...wholeNumberProblems(transform.length, "the number of characters", 0, 4096),
      ];
    case "split": {
      const problems = wholeNumberProblems(transform.max_parts, "the maximum number of parts", 1, 100);
      const separator = transform.separator;
      if (typeof separator !== "string" || separator === "") problems.unshift("write the separator, for example a comma");
      else if (separator.length > 64) problems.unshift("the separator can be at most 64 characters");
      return problems;
    }
    case "join":
      return typeof transform.separator === "string" && transform.separator.length <= 64 ? [] : ["the separator can be at most 64 characters"];
    case "timestamp": {
      const format = timestampFormat(transform.format);
      if (format === undefined) return ["choose a date format"];
      if (typeof transform.timezone !== "string" || transform.timezone === "") return ["choose a time zone"];
      if (!format.anyZone && transform.timezone !== "UTC") return ["an exact date format works only with the UTC time zone"];
      return [];
    }
    case "boolean":
      return [
        ...listProblems(transform.true_values, "yes word", RULE_LIMITS.maxWords),
        ...listProblems(transform.false_values, "no word", RULE_LIMITS.maxWords),
        ...(Array.isArray(transform.true_values) && Array.isArray(transform.false_values)
          && transform.true_values.some((word) => (transform.false_values as unknown[]).includes(word))
          ? ["a word can't be both yes and no"] : []),
      ];
    case "lookup":
      return lookupProblems(transform.entries);
    case "keyed_hash":
      return typeof transform.key_reference === "string" && KEY_REFERENCE.test(transform.key_reference)
        ? [] : ["key name: small letters, numbers and . _ : - only (for example email.v1)"];
    default:
      return [];
  }
}

/** Problems with a whole list of steps, each starting with "Step N: ". */
export function validateTransforms(transforms: ReadonlyArray<unknown>): string[] {
  const problems: string[] = [];
  if (transforms.length > RULE_LIMITS.maxTransforms) problems.push(`Use at most ${RULE_LIMITS.maxTransforms} steps (now ${transforms.length}).`);
  transforms.forEach((transform, index) => {
    for (const problem of transformProblems(transform)) problems.push(`Step ${index + 1}: ${problem}`);
    const previous = transforms[index - 1];
    // Only "Split into a list" gives a list; any other step turns it back into text.
    if (isRecord(transform) && transform.op === "join" && !(isRecord(previous) && previous.op === "split")) {
      problems.push(`Step ${index + 1}: "Join a list" must come right after a "Split into a list" step`);
    }
  });
  return problems;
}

// ---- Lookup tables ----

export function lookupEntries(entries: unknown): Array<{ from: string; to: string }> {
  if (!Array.isArray(entries)) return [];
  return entries.map((entry) => ({
    from: isRecord(entry) && typeof entry.from === "string" ? entry.from : "",
    to: isRecord(entry) && typeof entry.to === "string" ? entry.to : "",
  }));
}

export function lookupProblems(entries: unknown): string[] {
  const rows = lookupEntries(entries);
  if (rows.length === 0) return ["add at least one row to the table"];
  const problems: string[] = [];
  if (rows.length > RULE_LIMITS.maxLookupRows) problems.push(`the table can have at most ${RULE_LIMITS.maxLookupRows} rows (now ${rows.length})`);
  if (rows.some((row) => row.from.length > RULE_LIMITS.maxText || row.to.length > RULE_LIMITS.maxText)) {
    problems.push(`each cell can be at most ${RULE_LIMITS.maxText} characters`);
  }
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.from)) {
      problems.push(row.from === "" ? "only one row can have an empty \"From\"" : `"${row.from}" appears more than once in the "From" column`);
      break;
    }
    seen.add(row.from);
  }
  return problems;
}

export function addLookupRow(transform: Item): Item {
  const rows = lookupEntries(transform.entries);
  return rows.length >= RULE_LIMITS.maxLookupRows ? transform : { ...transform, entries: [...rows, { from: "", to: "" }] };
}

export function updateLookupRow(transform: Item, index: number, patch: Partial<{ from: string; to: string }>): Item {
  return { ...transform, entries: lookupEntries(transform.entries).map((row, item) => (item === index ? { ...row, ...patch } : row)) };
}

export function removeLookupRow(transform: Item, index: number): Item {
  return { ...transform, entries: removeItem(lookupEntries(transform.entries), index) };
}

