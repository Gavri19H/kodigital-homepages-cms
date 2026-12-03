import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { applyRuleValueField, defaultFlowDraft } from "../src/admin/conversions/app/flow-draft-helpers";
import {
  addConditionToGroup,
  addGroupToGroup,
  addLookupRow,
  addRule,
  applyOutcomeValueField,
  canAddGroupInside,
  canNest,
  canonicalDateText,
  canRemovePredicate,
  changePredicateOp,
  changeTransformOp,
  CONDITION_CATALOGUE,
  countConditions,
  defaultPredicate,
  defaultTransform,
  formatList,
  groupDepth,
  isDateText,
  isDecimalText,
  isEditableTransform,
  KEYED_HASH_NEEDS_KEY,
  lookupEntries,
  lookupProblems,
  moveItem,
  movePredicateAt,
  moveRule,
  outcomeForStatus,
  outcomeForValueRule,
  outcomeProblems,
  parseList,
  predicateAt,
  predicateDepth,
  predicateProblems,
  readOutcome,
  readRules,
  removeItem,
  removePredicateAt,
  removeRule,
  RULE_LIMITS,
  ruleFieldOptions,
  setValueErrorOutcome,
  TRANSFORM_CATALOGUE,
  transformProblems,
  updateRule,
  validateRules,
  validateTransforms,
  VALUE_RULES,
  wrapInGroup,
  writeOutcome,
} from "../src/admin/conversions/app/flow-rule-helpers";
import { coreUrl, HAS_CONVERSIONS_CORE } from "./helpers/conversions-core-root";

type Item = Record<string, unknown>;

const SOURCE = "0198f0aa-0000-7000-8000-000000000001";

function newDraft(): Item {
  const base = defaultFlowDraft({ timeZone: "UTC", reportingCurrency: "USD" }, SOURCE);
  const fields = (base.mapping as { fields: Item[] }).fields;
  return {
    ...base,
    name: "Rule flow",
    mapping: { fields: [...fields, { canonical_field: "payout_amount", source_field: "payout", fixed_value: null, required: false, transforms: [{ op: "trim" }] }] },
  };
}

/** A condition of this type with every input filled in correctly. */
function filled(op: string): Item {
  const predicate = defaultPredicate(op);
  const kind = CONDITION_CATALOGUE.find((item) => item.op === op);
  if ("field" in predicate) predicate.field = "payout_amount";
  if (kind?.input === "value") predicate.value = kind.format === "number" ? "12.50" : kind.format === "date" ? "2026-11-03" : "approved";
  if (kind?.input === "values") predicate.values = ["approved", "paid"];
  if (kind?.input === "range") Object.assign(predicate, { minimum: "1", maximum: "100.5" });
  if (kind?.input === "group") predicate.predicates = [filled("equals"), filled("number_between")];
  return predicate;
}

/** A step of this type with every setting filled in correctly. */
function filledTransform(op: string): Item {
  const transform = defaultTransform(op);
  if (op === "prefix" || op === "suffix") transform.value = "kd-";
  if (op === "lookup") transform.entries = [{ from: "approved", to: "qualified" }, { from: "", to: "unknown" }];
  if (op === "keyed_hash") transform.key_reference = "example_key";
  return transform;
}

function nested(groups: number): Item {
  let predicate: Item = filled("equals");
  for (let index = 0; index < groups; index += 1) predicate = { op: index % 2 === 0 ? "all" : "any", predicates: [predicate] };
  return predicate;
}

function withRule(draft: Item, patch: Item): Item {
  return updateRule(draft, 0, patch);
}

function ruleDraft(predicate: unknown, extra: Item = {}): Item {
  return withRule(newDraft(), { predicate, ...extra });
}

function transformDraft(transforms: unknown[]): Item {
  const draft = newDraft();
  const fields = (draft.mapping as { fields: Item[] }).fields;
  return { ...draft, mapping: { fields: fields.map((field, index) => (index === 1 ? { ...field, transforms } : field)) } };
}

describe("condition catalogue and condition changes", () => {
  it("offers exactly the engine's 20 condition types with plain-English labels", () => {
    expect(CONDITION_CATALOGUE.map((kind) => kind.op).sort()).toEqual([
      "all", "always", "any", "contains", "date_after", "date_before", "date_on_or_after", "date_on_or_before",
      "equals", "in", "is_empty", "is_present", "not_equals", "not_in", "number_between", "number_gt", "number_gte",
      "number_lt", "number_lte", "starts_with",
    ]);
    const labels = Object.fromEntries(CONDITION_CATALOGUE.map((kind) => [kind.op, kind.label]));
    expect(labels.in).toBe("Field is one of");
    expect(labels.number_between).toBe("Number is between");
    expect(labels.all).toBe("All of these are true");
    expect(labels.any).toBe("Any of these is true");
    for (const kind of CONDITION_CATALOGUE) expect(kind.label).not.toMatch(/_|predicate|canonical/u);
  });

  it("builds the exact engine shape for every condition type", () => {
    expect(defaultPredicate("always")).toEqual({ op: "always" });
    expect(defaultPredicate("is_empty")).toEqual({ op: "is_empty", field: "" });
    expect(defaultPredicate("date_after")).toEqual({ op: "date_after", field: "", value: "" });
    expect(defaultPredicate("not_in")).toEqual({ op: "not_in", field: "", values: [] });
    expect(defaultPredicate("number_between")).toEqual({ op: "number_between", field: "", minimum: "", maximum: "" });
    expect(defaultPredicate("any")).toEqual({ op: "any", predicates: [{ op: "equals", field: "", value: "" }] });
    for (const kind of CONDITION_CATALOGUE) expect(predicateProblems(filled(kind.op)), kind.op).toEqual([]);
  });

  it("keeps the field, the value and the list when the condition type changes", () => {
    const equals = filled("equals");
    expect(changePredicateOp(equals, "contains")).toEqual({ op: "contains", field: "payout_amount", value: "approved" });
    expect(changePredicateOp(equals, "number_gt")).toEqual({ op: "number_gt", field: "payout_amount", value: "" });
    expect(changePredicateOp(filled("number_gt"), "number_between")).toEqual({ op: "number_between", field: "payout_amount", minimum: "12.50", maximum: "" });
    expect(changePredicateOp(filled("in"), "not_in")).toEqual({ op: "not_in", field: "payout_amount", values: ["approved", "paid"] });
    expect(changePredicateOp(equals, "always")).toEqual({ op: "always" });
    expect(changePredicateOp(equals, "all")).toEqual({ op: "all", predicates: [equals] });
    const group = filled("all");
    expect(changePredicateOp(group, "any")).toEqual({ op: "any", predicates: group.predicates });
    expect(changePredicateOp(group, "is_present")).toEqual({ op: "is_present", field: "payout_amount" });
  });
});

describe("nested groups", () => {
  it("allows groups on levels 1 to 4 only, matching the engine's predicateSchema(depth)", () => {
    expect(RULE_LIMITS.maxGroupLevel).toBe(4);
    expect(canNest([])).toBe(true);
    expect(canNest([0, 0, 0])).toBe(true);
    expect(canNest([0, 0, 0, 0])).toBe(false);
    expect(canAddGroupInside([0, 0])).toBe(true);
    expect(canAddGroupInside([0, 0, 0])).toBe(false);
    expect(groupDepth(nested(4))).toBe(4);
    expect(predicateDepth(nested(4))).toBe(5);
    expect(predicateProblems(nested(4))).toEqual([]);
    expect(predicateProblems(nested(5))).toEqual(["groups can be nested at most 4 deep; put plain conditions here"]);
  });

  it("refuses to add or wrap a group deeper than the limit", () => {
    const deepest = nested(4);
    const innermost = [0, 0, 0];
    expect(addGroupToGroup(deepest, innermost)).toEqual(deepest);
    expect(wrapInGroup(deepest, [0, 0, 0, 0])).toEqual(deepest);
    const withGroup = addGroupToGroup(nested(3), [0, 0]);
    expect(groupDepth(withGroup)).toBe(4);
    expect(predicateProblems(withGroup)).toContain("choose a field");
  });

  it("adds, moves and removes conditions inside a group, keeping at least one", () => {
    let root: Item = wrapInGroup(filled("equals"), []);
    expect(root).toEqual({ op: "all", predicates: [filled("equals"), defaultPredicate("equals")] });
    root = addConditionToGroup(root, [], filled("is_present"));
    expect((root.predicates as Item[]).map((item) => item.op)).toEqual(["equals", "equals", "is_present"]);
    root = movePredicateAt(root, [2], -1);
    expect((root.predicates as Item[]).map((item) => item.op)).toEqual(["equals", "is_present", "equals"]);
    root = addGroupToGroup(root, [], "any");
    expect(predicateAt(root, [3])).toEqual({ op: "any", predicates: [defaultPredicate("equals")] });
    root = addConditionToGroup(root, [3], filled("in"));
    expect(countConditions(root)).toEqual({ conditions: 5, listValues: 2 });
    expect(canRemovePredicate(root, [])).toBe(false);
    root = removePredicateAt(root, [3, 0]);
    expect(predicateAt(root, [3])).toEqual({ op: "any", predicates: [filled("in")] });
    expect(canRemovePredicate(root, [3, 0])).toBe(false);
    expect(removePredicateAt(root, [3, 0])).toEqual(root);
  });
});

describe("rule validation messages", () => {
  it("names the rule and the problem in plain English", () => {
    let draft = addRule(newDraft());
    draft = updateRule(draft, 1, { predicate: defaultPredicate("equals") });
    expect(validateRules(draft).byRule[1]).toContain("Rule 2: choose a field");
    draft = updateRule(draft, 1, { predicate: { op: "number_between", field: "payout_amount", minimum: "50", maximum: "10" } });
    expect(validateRules(draft).byRule[1]).toEqual(["Rule 2: between needs a lowest number that is not bigger than the highest number"]);
    draft = updateRule(draft, 1, { predicate: { op: "number_gt", field: "payout_amount", value: "1,000" } });
    expect(validateRules(draft).byRule[1]?.[0]).toMatch(/plain number like 12.50/u);
    draft = updateRule(draft, 1, { predicate: { op: "date_after", field: "occurred_at", value: "03/11/2026" } });
    expect(validateRules(draft).byRule[1]?.[0]).toContain("2026-11-03");
    draft = updateRule(draft, 1, { id: "default_invalid", predicate: { op: "always" } });
    expect(validateRules(draft).byRule[1]).toEqual(['Rule 2: the name "default_invalid" is already used by rule 1']);
    draft = updateRule(draft, 1, { id: "Rule Two" });
    expect(validateRules(draft).byRule[1]?.[0]).toMatch(/lowercase letters/u);
  });

  it("limits lists to 500 values each and across all rules", () => {
    const values = Array.from({ length: 501 }, (_, index) => `v${index}`);
    expect(predicateProblems({ op: "in", field: "status", values })).toEqual(["use at most 500 values (now 501)"]);
    expect(predicateProblems({ op: "in", field: "status", values: [] })).toEqual(["add at least one value"]);
    let draft = ruleDraft({ op: "in", field: "status", values: values.slice(0, 300) });
    draft = addRule(draft);
    draft = updateRule(draft, 1, { predicate: { op: "not_in", field: "status", values: values.slice(0, 300) } });
    expect(validateRules(draft).overall).toEqual(['All "is one of" lists together can have at most 500 values (now 600).']);
  });

  it("checks outcomes: amounts, factors and value fields", () => {
    expect(outcomeProblems(outcomeForValueRule("fixed_amount"))).toEqual([]);
    expect(outcomeProblems({ ...outcomeForValueRule("fixed_amount"), value: { kind: "fixed", amount: "12.345678" } })[0]).toMatch(/plain number/u);
    expect(outcomeProblems({ ...outcomeForValueRule("fixed_amount"), value: { kind: "fixed", amount: "1000000000.01" } })).toEqual(["the fixed amount can be at most 1,000,000,000"]);
    expect(outcomeProblems({ ...outcomeForValueRule("bid_half"), value: { kind: "multiply", field: "", factor: "0.5" } })).toEqual(["choose the field with the value"]);
    expect(outcomeProblems({ status: "qualified", effective_value_rule: "bid_half", value: { kind: "field", field: "bid_amount" } })).toEqual(["choose how the value is worked out again"]);
  });

  it("parses lists one per line, trimmed and without repeats", () => {
    expect(parseList(" a \n\nb\na\r\nc d ")).toEqual(["a", "b", "c d"]);
    expect(formatList(["a", "b"])).toBe("a\nb");
    expect(isDecimalText("12.50")).toBe(true);
    expect(isDecimalText("-3")).toBe(true);
    expect(isDecimalText("12.34567")).toBe(false);
    expect(isDecimalText("1,000")).toBe(false);
    expect(isDecimalText("123456789012345")).toBe(false);
    expect(isDateText("2026-11-03")).toBe(true);
    expect(isDateText("2026-02-30")).toBe(false);
    expect(isDateText("2026-11-03T14:05:00Z")).toBe(false);
    expect(canonicalDateText("2026-11-03 14:05")).toBe("2026-11-03T14:05:00.000Z");
    expect(canonicalDateText("2026-11-03T14:05:00Z")).toBe("2026-11-03T14:05:00.000Z");
    expect(canonicalDateText("next week")).toBe("next week");
  });
});

describe("rules, outcomes and the value-error fallback", () => {
  it("adds, moves and removes rules, keeping at least one", () => {
    let draft = addRule(addRule(newDraft()));
    expect(readRules(draft).ordered.map((rule) => rule.id)).toEqual(["default_invalid", "rule_2", "rule_3"]);
    draft = moveRule(draft, 2, -1);
    expect(readRules(draft).ordered.map((rule) => rule.id)).toEqual(["default_invalid", "rule_3", "rule_2"]);
    draft = removeRule(removeRule(draft, 0), 0);
    expect(readRules(draft).ordered.map((rule) => rule.id)).toEqual(["rule_2"]);
    expect(removeRule(draft, 0)).toEqual(draft);
    expect(readRules(addRule(draft)).ordered[1]?.id).toBe("rule_3");
  });

  it("pairs every value rule with the one value kind the engine accepts", () => {
    expect(VALUE_RULES.map((rule) => [rule.value, rule.kind])).toEqual([
      ["actual_payout", "field"], ["bid_full", "field"], ["bid_half", "multiply"], ["fixed_amount", "fixed"],
    ]);
    const half = outcomeForValueRule("bid_half", outcomeForStatus("qualified"));
    expect(half).toEqual({ status: "qualified", effective_value_rule: "bid_half", value: { kind: "multiply", field: "payout_amount", factor: "0.5" } });
    expect(outcomeForValueRule("bid_full", half)).toEqual({ status: "qualified", effective_value_rule: "bid_full", value: { kind: "field", field: "payout_amount" } });
    expect(outcomeForStatus("ignored", half)).toEqual({ status: "ignored", effective_value_rule: "ignored", value: null });
  });

  it("round-trips the 'If the value can't be read' outcome (off is null)", () => {
    const qualified = withRule(newDraft(), { outcome: outcomeForStatus("qualified") });
    const rule = readRules(qualified).ordered[0] as Item;
    expect(rule.on_value_error).toBeNull();
    let draft = updateRule(qualified, 0, setValueErrorOutcome(rule, true));
    expect(readOutcome(draft, { kind: "fallback", index: 0 })).toEqual({ status: "waiting", effective_value_rule: "waiting", value: null });
    draft = writeOutcome(draft, { kind: "fallback", index: 0 }, outcomeForValueRule("bid_full"));
    draft = applyOutcomeValueField(draft, { kind: "fallback", index: 0 }, "payout_amount");
    expect(readOutcome(draft, { kind: "fallback", index: 0 })).toEqual({ status: "qualified", effective_value_rule: "bid_full", value: { kind: "field", field: "payout_amount" } });
    const payout = (draft.mapping as { fields: Item[] }).fields.find((field) => field.canonical_field === "payout_amount");
    expect(payout?.transforms).toEqual([{ op: "trim" }, { op: "decimal" }]);
    expect(validateRules(draft).all).toEqual([]);
    const off = updateRule(draft, 0, setValueErrorOutcome(readRules(draft).ordered[0] as Item, false));
    expect(readRules(off).ordered[0]?.on_value_error).toBeNull();
  });

  it("uses applyRuleValueField unchanged for a rule's own value field", () => {
    const draft = withRule(newDraft(), { outcome: outcomeForStatus("qualified") });
    expect(applyOutcomeValueField(draft, { kind: "rule", index: 0 }, "payout_amount")).toEqual(applyRuleValueField(draft, 0, "payout_amount"));
    expect(applyOutcomeValueField(draft, { kind: "default" }, "?pick-again")).toBe(draft);
  });

  it("offers mapped fields, patch fields and the conversion time", () => {
    const draft = { ...newDraft(), patch_inputs: [{ adapter_config: { mapping: { fields: [{ canonical_field: "refund_amount" }] } } }] };
    expect(ruleFieldOptions(draft)).toEqual(["source_record_id", "payout_amount", "refund_amount", "occurred_at"]);
  });
});

describe("transform steps", () => {
  it("offers exactly the engine's 16 step types with their settings", () => {
    expect(TRANSFORM_CATALOGUE.map((kind) => kind.op).sort()).toEqual([
      "boolean", "currency", "decimal", "integer", "join", "keyed_hash", "lookup", "lower", "prefix", "split",
      "substring", "suffix", "timestamp", "trim", "unicode_nfc", "upper",
    ]);
    expect(defaultTransform("substring")).toEqual({ op: "substring", start: 0, length: 10 });
    expect(defaultTransform("split")).toEqual({ op: "split", separator: ",", max_parts: 10 });
    expect(defaultTransform("timestamp")).toEqual({ op: "timestamp", format: "auto", timezone: "UTC" });
    expect(defaultTransform("lookup")).toEqual({ op: "lookup", entries: [{ from: "", to: "" }] });
    for (const kind of TRANSFORM_CATALOGUE) {
      expect(transformProblems(filledTransform(kind.op)), kind.op).toEqual([]);
    }
    // The engine has a hashing-key store now: the step can be picked, and says it needs the key set up.
    const keyed = TRANSFORM_CATALOGUE.find((kind) => kind.op === "keyed_hash");
    expect(keyed?.available).toBe(true);
    expect(keyed?.help).toBe(KEYED_HASH_NEEDS_KEY);
    expect(KEYED_HASH_NEEDS_KEY).toMatch(/secret hashing key/);
    expect(transformProblems({ op: "keyed_hash", key_reference: "" })).toHaveLength(1);
    expect(transformProblems({ op: "keyed_hash", key_reference: "Email V1" })).toHaveLength(1);
  });

  it("keeps settings that mean the same when the step type changes", () => {
    expect(changeTransformOp({ op: "prefix", value: "kd-" }, "suffix")).toEqual({ op: "suffix", value: "kd-" });
    expect(changeTransformOp({ op: "split", separator: "|", max_parts: 4 }, "join")).toEqual({ op: "join", separator: "|" });
    expect(changeTransformOp({ op: "join", separator: "" }, "split")).toEqual({ op: "split", separator: ",", max_parts: 10 });
    expect(changeTransformOp({ op: "trim" }, "upper")).toEqual({ op: "upper" });
  });

  it("checks settings, order and the 16-step limit", () => {
    expect(transformProblems({ op: "timestamp", format: "dd/MM/yyyy HH:mm", timezone: "Europe/London" })).toEqual(["an exact date format works only with the UTC time zone"]);
    expect(transformProblems({ op: "timestamp", format: "iso_8601", timezone: "UTC" })).toEqual([]);
    expect(transformProblems({ op: "split", separator: "", max_parts: 200 })).toEqual(["write the separator, for example a comma", "the maximum number of parts must be a whole number from 1 to 100"]);
    expect(transformProblems({ op: "boolean", true_values: ["yes"], false_values: ["yes"] })).toEqual(["a word can't be both yes and no"]);
    expect(lookupProblems([{ from: "a", to: "1" }, { from: "a", to: "2" }])).toEqual(['"a" appears more than once in the "From" column']);
    expect(lookupEntries(addLookupRow({ op: "lookup", entries: [{ from: "a", to: "1" }] }).entries)).toHaveLength(2);
    expect(validateTransforms([{ op: "trim" }, { op: "join", separator: "," }])).toEqual(['Step 2: "Join a list" must come right after a "Split into a list" step']);
    expect(validateTransforms([filledTransform("split"), filledTransform("join")])).toEqual([]);
    expect(validateTransforms(Array.from({ length: 17 }, () => ({ op: "trim" })))[0]).toBe("Use at most 16 steps (now 17).");
  });

  it("shows and keeps a step it can't read, never dropping or rewriting it", () => {
    const unknown = { op: "reverse_words", locale: "en" };
    const extraKey = { op: "trim", note: "kept" };
    expect(isEditableTransform(unknown)).toBe(false);
    expect(isEditableTransform(extraKey)).toBe(false);
    expect(isEditableTransform("trim")).toBe(false);
    const list = [{ op: "trim" }, unknown, extraKey];
    expect(validateTransforms(list)).toEqual([
      "Step 2: this step can't be read by this screen; it is kept as it is. Remove it if it is not needed",
      "Step 3: this step can't be read by this screen; it is kept as it is. Remove it if it is not needed",
    ]);
    const moved = moveItem(list, 1, -1);
    expect(moved[0]).toBe(unknown);
    expect(removeItem(moved, 1)).toEqual([unknown, extraKey]);
    const editor = readFileSync(new URL("../src/admin/conversions/app/flow-transform-editor.tsx", import.meta.url), "utf8");
    expect(editor).toContain("props.onChange(steps.map((step, item) => (item === index ? next : step)))");
  });
});

describe("rule editor source", () => {
  const source = readFileSync(new URL("../src/admin/conversions/app/flow-rule-editor.tsx", import.meta.url), "utf8");
  it("keeps the Actual payout value field behaviour and the drop-in props", () => {
    expect(source).toContain("export function QualificationEditor(props: { draft: Item; setDraft: (draft: Item) => void })");
    expect(source).toContain("onChange={(event) => props.setDraft(applyRuleValueField(props.draft, index, event.currentTarget.value))}");
    expect(source).toContain("{selected === PICK_AGAIN_VALUE && <option value={PICK_AGAIN_VALUE} disabled>{PICK_AGAIN_LABEL}</option>}");
    expect(source).toContain("<small>{VALUE_AMOUNT_NOTE}</small>");
    expect(source).not.toMatch(/[A-Za-z.]<small>/u);
  });
});

// ---- Against the engine (skipped without a Core checkout; cost of the skip: the shapes above are
// not checked against Core's real request parser, draft save and rule evaluator) ----

interface SchemaResult { readonly accepted: Record<string, boolean>; readonly evaluations: Record<string, unknown> }

function runSchemaAndEvaluator(bodies: Record<string, Item>): SchemaResult {
  const payload = Buffer.from(JSON.stringify({
    bodies,
    request: coreUrl("apps/core/src/request.mjs").href,
    rules: coreUrl("packages/event-core/rules.mjs").href,
  })).toString("base64url");
  const script = `
    const input = JSON.parse(Buffer.from(process.argv.at(-1), "base64url").toString("utf8"));
    const { parseRouteBody } = await import(input.request);
    const { evaluateRules } = await import(input.rules);
    const route = { body: "json", body_contract: { id: "flows-create-request", version: 1 } };
    const accepted = {};
    for (const [name, body] of Object.entries(input.bodies)) {
      try {
        await parseRouteBody(new Request("https://core.invalid/api/admin/conversions/v1/flows", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
        }), route);
        accepted[name] = true;
      } catch (error) {
        if (error?.code !== "VALIDATION_FAILED") throw error;
        accepted[name] = false;
      }
    }
    const qualified = (field) => ({ status: "qualified", effective_value_rule: "actual_payout", value: { kind: "field", field } });
    const waiting = { status: "waiting", effective_value_rule: "waiting", value: null };
    const invalid = { status: "invalid", effective_value_rule: "invalid", value: null };
    const run = (predicate, values, outcome = qualified("payout_amount"), onValueError = null) => {
      const present = new Set(Object.entries(values).filter(([, value]) => value !== null && value !== "").map(([key]) => key));
      return evaluateRules({ rules: [{ id: "r", predicate, outcome, on_value_error: onValueError }], default_outcome: invalid },
        { values, present, issues: new Set() });
    };
    const between = { op: "number_between", field: "payout_amount", minimum: "1", maximum: "100.5" };
    const evaluations = {
      betweenTop: run(between, { payout_amount: "100.5000" }).rule_id,
      betweenAbove: run(between, { payout_amount: "100.5001" }).rule_id,
      badNumberNeverMatches: run({ op: "number_gt", field: "payout_amount", value: "1,000" }, { payout_amount: "5000.0000" }).rule_id,
      dateOnlyBefore: run({ op: "date_before", field: "occurred_at", value: "2026-11-03" }, { occurred_at: "2026-11-02T23:59:59.999Z", payout_amount: "1.0000" }).rule_id,
      dateOnlyBeforeSameDay: run({ op: "date_before", field: "occurred_at", value: "2026-11-03" }, { occurred_at: "2026-11-03T00:00:00.000Z", payout_amount: "1.0000" }).rule_id,
      dateOnlyOnOrAfterSameDay: run({ op: "date_on_or_after", field: "occurred_at", value: "2026-11-03" }, { occurred_at: "2026-11-03T10:00:00.000Z", payout_amount: "1.0000" }).rule_id,
      missingValueNoFallback: run({ op: "always" }, {}).status,
      missingValueFallback: run({ op: "always" }, {}, qualified("payout_amount"), waiting).status,
      multiplyTooPrecise: run({ op: "always" }, { bid_amount: "12.3457" }, { status: "qualified", effective_value_rule: "bid_half", value: { kind: "multiply", field: "bid_amount", factor: "0.5" } }, waiting).status,
      multiplyExact: run({ op: "always" }, { bid_amount: "12.3456" }, { status: "qualified", effective_value_rule: "bid_half", value: { kind: "multiply", field: "bid_amount", factor: "0.5" } }, waiting).effective_value,
      overCap: run({ op: "always" }, { payout_amount: "1000000000.0001" }, qualified("payout_amount"), waiting).status,
    };
    process.stdout.write(JSON.stringify({ accepted, evaluations }));
  `;
  return JSON.parse(execFileSync(process.execPath, ["--no-warnings", "--input-type=module", "--eval", script, payload], {
    encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
  })) as SchemaResult;
}

function engineBodies(): { bodies: Record<string, Item>; uiOk: Record<string, boolean> } {
  const bodies: Record<string, Item> = {};
  const uiOk: Record<string, boolean> = {};
  const add = (name: string, draft: Item) => {
    bodies[name] = draft;
    uiOk[name] = validateRules(draft).all.length === 0
      && validateTransforms(((draft.mapping as { fields: Item[] }).fields[1]?.transforms as unknown[]) ?? []).length === 0;
  };
  for (const kind of CONDITION_CATALOGUE) {
    add(`filled:${kind.op}`, ruleDraft(filled(kind.op)));
    add(`empty:${kind.op}`, ruleDraft(defaultPredicate(kind.op)));
  }
  add("groups:4", ruleDraft(nested(4)));
  add("groups:5", ruleDraft(nested(5)));
  for (const kind of TRANSFORM_CATALOGUE) {
    add(`transform:${kind.op}`, transformDraft([filledTransform(kind.op)]));
    add(`transform-default:${kind.op}`, transformDraft([defaultTransform(kind.op)]));
  }
  add("transform:all16", transformDraft(TRANSFORM_CATALOGUE.map((kind) => filledTransform(kind.op))));
  const qualified = withRule(newDraft(), { outcome: outcomeForStatus("qualified") });
  for (const rule of VALUE_RULES) {
    let draft = withRule(qualified, { outcome: outcomeForValueRule(rule.value, outcomeForStatus("qualified")) });
    draft = updateRule(draft, 0, setValueErrorOutcome(readRules(draft).ordered[0] as Item, true));
    draft = writeOutcome(draft, { kind: "fallback", index: 0 }, outcomeForValueRule("fixed_amount"));
    add(`value:${rule.value}`, draft);
  }
  add("fallback:off", qualified);
  return { bodies, uiOk };
}

describe.skipIf(!HAS_CONVERSIONS_CORE)("bodies built by these helpers, through Core's real request parser and rule evaluator", () => {
  const { bodies, uiOk } = engineBodies();
  // Vitest still runs a skipped describe's body while collecting, so only call Core when it is present.
  const engine: SchemaResult = HAS_CONVERSIONS_CORE ? runSchemaAndEvaluator(bodies) : { accepted: {}, evaluations: {} };

  it("Core accepts every filled condition type, all 16 steps, every value rule and the fallback", () => {
    for (const name of Object.keys(bodies)) {
      if (name.startsWith("filled:") || name.startsWith("transform:") || name.startsWith("value:") || name === "fallback:off" || name === "groups:4") {
        expect(engine.accepted[name], name).toBe(true);
      }
    }
  });

  it("anything these helpers call fine, Core accepts (never the other way round)", () => {
    for (const name of Object.keys(bodies)) {
      if (uiOk[name]) expect(engine.accepted[name], name).toBe(true);
    }
    expect(uiOk["groups:5"]).toBe(false);
    expect(engine.accepted["groups:5"]).toBe(false);
    expect(uiOk["empty:equals"]).toBe(false);
    expect(engine.accepted["empty:equals"]).toBe(false);
  });

  it("matches the engine's meaning behind the help texts", () => {
    expect(engine.evaluations).toEqual({
      betweenTop: "r",
      betweenAbove: "default",
      badNumberNeverMatches: "default",
      dateOnlyBefore: "r",
      dateOnlyBeforeSameDay: "default",
      dateOnlyOnOrAfterSameDay: "r",
      missingValueNoFallback: "invalid",
      missingValueFallback: "waiting",
      multiplyTooPrecise: "waiting",
      multiplyExact: "6.1728",
      overCap: "waiting",
    });
  });
});

/**
 * Node with node:sqlite setAuthorizer, needed by Core's in-memory D1 (set CONVERSIONS_CORE_NODE).
 * Skipped without it; cost of the skip: drafts are not run through Core's draft save, which also
 * checks the value-rule pairing and the rule totals.
 */
function coreNode(): string | null {
  const override = process.env.CONVERSIONS_CORE_NODE;
  if (override !== undefined && override !== "") return override;
  try {
    return execFileSync(process.execPath, ["--no-warnings", "-e",
      "process.stdout.write(typeof require('node:sqlite').DatabaseSync.prototype.setAuthorizer)"], { encoding: "utf8" }) === "function"
      ? process.execPath
      : null;
  } catch {
    return null;
  }
}
const CORE_NODE = HAS_CONVERSIONS_CORE ? coreNode() : null;

describe.skipIf(CORE_NODE === null)("drafts built by these helpers, through Core's real draft save", () => {
  const { bodies, uiOk } = engineBodies();
  const drafts = Object.fromEntries(Object.entries(bodies).filter(([name]) => uiOk[name]));
  const engine = CORE_NODE === null ? null : JSON.parse(execFileSync(CORE_NODE, ["--no-warnings", "--input-type=module", "--eval", `
    const input = JSON.parse(process.argv.at(-1));
    const { fetch } = await import(input.index);
    const fx = await import(input.fixtures);
    const { migratedD1 } = await import(input.d1);
    const env = fx.coreEnv(migratedD1());
    let n = 0;
    const call = async (path, method, body) => {
      const headers = fx.adminHeaders(fx.actorEnvelope(), { idempotency: 'cms-rule-' + (n += 1) });
      headers.set('content-type', 'application/json');
      const response = await fetch(new Request('https://core.invalid/api/admin/conversions/v1' + path, {
        method, headers, body: JSON.stringify(body),
      }), env);
      return { status: response.status, body: await response.json() };
    };
    const source = await call('/connections', 'POST', {
      name: 'Example Partner', direction: 'source', adapter_type: 'generic_api', config_schema_version: 1,
      config: fx.genericApiAdminConfig(), account_id: fx.CORE_ACCOUNT, currency: 'USD',
    });
    const out = { source: source.status, create: {} };
    let index = 0;
    for (const [name, draft] of Object.entries(input.drafts)) {
      index += 1;
      const body = { ...draft, name: 'Flow ' + index, primary_connection_id: source.body.result.connection_id, identity_namespace: 'flow-rule-' + index };
      const created = await call('/flows', 'POST', body);
      out.create[name] = created.status === 201 ? 201 : created;
    }
    process.stdout.write(JSON.stringify(out));
  `, JSON.stringify({
    index: coreUrl("apps/core/src/index.mjs").href,
    fixtures: coreUrl("packages/testing/lib/core-fixtures.mjs").href,
    d1: coreUrl("packages/testing/lib/d1-sqlite.mjs").href,
    drafts,
  })], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }));

  it("Core saves every draft these helpers call fine", () => {
    expect(engine.source).toBe(201);
    expect(Object.keys(drafts).length).toBeGreaterThan(40);
    for (const name of Object.keys(drafts)) expect(engine.create[name], name).toBe(201);
  });
});
