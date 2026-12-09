import { fieldsOf } from "../../../../leadgen/answers";
import { flattenComponents, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { collectAnswerKeyClaims, foreignAnswerKeysIn } from "../../../../public/leadgen/components/presets";
import { matchShowWhen } from "../../../../public/leadgen/dynamic/l1/cond";
import type { L12ScreenCondition, L12ScreenRule, L12Settings } from "../../../../public/leadgen/dynamic/l12/area";
import { OPENED_WITH_BACK } from "../../../../public/leadgen/dynamic/l12/client/back";
import { isRecord, numberedPages, walkContent, type CheckFinding, type CheckModel, type CheckRule, type CheckScreen } from "./traps";

function scalar(value: unknown): boolean {
  return typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);
}

function readableCondition(condition: unknown): condition is L12ScreenCondition {
  if (!isRecord(condition) || typeof condition.when !== "string" || !condition.when.trim()) return false;
  switch (condition.op) {
    case "eq": case "neq": return scalar(condition.value);
    case "in": case "not_in": return Array.isArray(condition.values) && condition.values.every(scalar);
    case "range": return Number.isFinite(condition.from) && Number.isFinite(condition.to);
    case "lt": case "gt": case "lte": case "gte": return Number.isFinite(condition.value);
    default: return false;
  }
}

function screenRules(model: CheckModel): Map<string, L12ScreenRule> {
  const rules = new Map<string, L12ScreenRule>();
  const flow = model?.areas?.flow as L12Settings | null | undefined;
  if (!Array.isArray(flow?.screens)) return rules;
  for (const entry of flow.screens) {
    const rule = entry?.show_when;
    if (typeof entry?.section === "string" && (rule?.match === "all" || rule?.match === "any") &&
        Array.isArray(rule.conditions) && rule.conditions.length && rule.conditions.every(readableCondition)) {
      rules.set(entry.section, rule);
    }
  }
  return rules;
}

function backRequired(condition: L12ScreenCondition): boolean {
  if (condition.when !== OPENED_WITH_BACK) return false;
  return (condition.op === "eq" && condition.value === "yes") ||
    (condition.op === "in" && !!condition.values?.length && condition.values.every(value => value === "yes"));
}

export const backOnlyScreens: CheckRule = model => {
  const rules = screenRules(model);
  const findings: CheckFinding[] = [];
  for (const { page, number } of numberedPages(model)) {
    for (const { section } of page) {
      const rule = rules.get(section);
      if (!rule) continue;
      rules.delete(section); // One Flow setting, including when the section appears in several versions.
      // l12/client/back.ts:6 and admin/dynamic/l12/flow-tab.ts:467.
      if (rule.match === "all" ? rule.conditions.some(backRequired) : rule.conditions.every(backRequired)) {
        findings.push({ rule: "back_only", level: "block", message: `Screen ${number} can only go back`,
          section, tab: "action", key: `back_only.${section}` });
      }
    }
  }
  return findings;
};

function conflictingEqualities(rule: L12ScreenRule): boolean {
  if (rule.match !== "all") return false;
  const equals = new Map<string, L12ScreenCondition["value"]>();
  for (const condition of rule.conditions) {
    if (condition.op !== "eq") continue;
    // l1/cond.ts:9-19: true and "true" compare equal, but 1 and "1" differ.
    if (equals.has(condition.when) && !matchShowWhen(condition, field => equals.get(field))) return true;
    equals.set(condition.when, condition.value);
  }
  return false;
}

// Use the same answer producers as Flow's questionRuleFields. A validation message
// can reference a field, while an address or name question can produce several.
function answersOn(screen: CheckScreen): Map<string, string | undefined> | null {
  if (!walkContent(screen.nodes, () => {})) return null;
  const nodes = screen.nodes as readonly LeadgenComponentNode[];
  const claims = collectAnswerKeyClaims(nodes);
  const fields = new Map<string, string | undefined>();
  for (const node of flattenComponents(nodes)) {
    for (const { field } of fieldsOf(node, foreignAnswerKeysIn(claims, node))) {
      if (field && !fields.has(field)) fields.set(field, node.question_id);
    }
  }
  return fields;
}

export const hiddenScreens: CheckRule = model => {
  const rules = screenRules(model);
  if (!rules.size) return [];
  const asked = new Map<string, Map<string, string | undefined> | null>();
  const allFields = new Set<string>();
  const shared = new Set<string>();
  const givenByRoute = new Map([["shared", shared]]);
  const targets = new Map<string, { rule: L12ScreenRule; number: number; known: Set<string> }>();
  let complete = true;
  // flow-routes.ts:61-77,104-125,156-165. A prior answer in ANY version suffices.
  // Read today's placements so reordering or editing sections after saving Flow is covered.
  for (const { route, page, number } of numberedPages(model)) {
    const given = givenByRoute.get(route) ?? new Set(shared);
    givenByRoute.set(route, given);
    for (const screen of page) {
      const section = screen.section;
      const rule = rules.get(section);
      if (rule) {
        const target = targets.get(section) ?? { rule, number, known: new Set<string>() };
        for (const { when } of rule.conditions) if (given.has(when)) target.known.add(when);
        targets.set(section, target);
      }
      if (!asked.has(section)) asked.set(section, answersOn(screen));
      const fields = asked.get(section);
      if (!fields) complete = false;
      else for (const field of fields.keys()) {
        allFields.add(field);
        given.add(field);
      }
    }
  }

  const findings: CheckFinding[] = [];
  for (const [section, { rule, number, known }] of targets) {
    const own = asked.get(section);
    const impossible = (c: L12ScreenCondition): boolean =>
      (c.op === "in" && c.values?.length === 0) ||
      (c.op === "range" && c.from! > c.to!) ||
      own?.has(c.when) === true || (complete && allFields.has(c.when) && !known.has(c.when));
    if (conflictingEqualities(rule) ||
        (rule.match === "all" ? rule.conditions.some(impossible) : rule.conditions.every(impossible))) {
      const ownCondition = rule.conditions.find(c => own?.has(c.when));
      const qid = ownCondition && own?.get(ownCondition.when);
      findings.push({ rule: "hidden_screen", level: "block", message: `Screen ${number} is hidden from every visitor`,
        section, ...(qid && { qid }), tab: "action", key: `hidden_screen.${section}` });
    }
  }
  return findings;
};

export const RULES = [backOnlyScreens, hiddenScreens];
