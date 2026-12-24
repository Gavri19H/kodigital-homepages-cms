import { conditionsMatch, type LeadgenRuleConditions } from "../../../../leadgen/auction-rules";
import { ENTRY_KNOWN_ROUTING_FIELDS, TRAFFIC_SHARE_ROUTING_FIELD } from "../../../../leadgen/rule-checkpoint";
import { matchShowWhen } from "../../../../public/leadgen/dynamic/l1/cond";
import { OPENED_WITH_BACK } from "../../../../public/leadgen/dynamic/l12/client/back";
import { ruleFieldEntriesOfContent } from "../../ui-quotes";
import { isRecord, type CheckNode } from "./traps";

// Which answers can a visitor have when a rule is read? Only the choices of a buttons or cards question are known. A typed,
// multiple or list answer and every fact about the visitor is unknown, and what depends on it is neither true nor false.

type Scalar = string | number | boolean;
export type Answers = Readonly<Record<string, Scalar | undefined>>;
export type Question = { section: string; part: string; field: string; values: (Scalar | undefined)[] | null; goTo: Record<string, unknown> | null };
export type RoutingRule = { conditions: LeadgenRuleConditions; match_mode: "any" | "all"; target_funnel_id: number | null };

const KNOWN = new Set(["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "TwoButtonYesNo"]);
const LIMIT = 2000; // sets of answers looked at for one jump; beyond it the check stays silent

/** The values this question can leave behind; `undefined` = left empty; null = unknown. */
export function valuesOf(node: CheckNode & Record<string, unknown>, auto: boolean): Question["values"] {
  const props = node.props ?? {};
  if (!KNOWN.has(node.type) || (isRecord(props.dyn) && props.dyn.tick_box !== undefined)) return null;
  const stored = ruleFieldEntriesOfContent({ components: [{ ...node, children: undefined }] })[0]?.stored_choices;
  if (!stored?.length) return null;
  const checked = isRecord(node.client_validation) && node.client_validation.required === true;
  const filled = auto || node.required === true || checked || props.requiredWhen !== undefined || props.defaultValue !== undefined;
  return [...stored.map(choice => choice.stored), ...(filled ? [] : [undefined])];
}

export function fieldsIn(rule: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(rule)) for (const entry of rule) fieldsIn(entry, into);
  else if (isRecord(rule)) {
    if (typeof rule.when === "string") into.add(rule.when);
    fieldsIn(rule.conditions, into);
  }
  return into;
}

/** A "show when" rule with these answers; undefined = it depends on something unknown. */
export function showsWith(rule: unknown, answers: Answers): boolean | undefined {
  if (isRecord(rule) && Array.isArray(rule.conditions)) {
    const results = rule.conditions.map(entry => showsWith(entry, answers));
    const decides = rule.match === "any";
    return results.includes(decides) ? decides : results.includes(undefined) ? undefined : !decides;
  }
  if (isRecord(rule) && rule.when === OPENED_WITH_BACK) return matchShowWhen(rule, () => "no");
  if (isRecord(rule) && typeof rule.when === "string" && !Object.hasOwn(answers, rule.when)) return undefined;
  return matchShowWhen(rule, field => answers[field]);
}

/** The rule that decides with these answers, null for none; undefined = it depends on something unknown. */
export function routeWith(rules: readonly RoutingRule[], answers: Answers): RoutingRule | null | undefined {
  for (const rule of rules) {
    // A rule names a share of the traffic or a source because such visitors come. An unknown answer is tried both ways.
    const [met, unmet] = [true, false].map(guess => conditionsMatch({ groups: rule.conditions.groups?.map(group => {
      if (Object.hasOwn(answers, group.field)) return group;
      const visitor = ENTRY_KNOWN_ROUTING_FIELDS.has(group.field) || group.field === TRAFFIC_SHARE_ROUTING_FIELD;
      return { ...group, op: "eq" as const, value: visitor || guess };
    }) } as LeadgenRuleConditions, { ...answers, ...Object.fromEntries((rule.conditions.groups ?? [])
      .filter(group => !Object.hasOwn(answers, group.field)).map(group => [group.field, true])) }, rule.match_mode));
    if (met !== unmet) return undefined;
    if (met) return rule;
  }
  return null;
}

/** Every set of answers to these fields, or null when there are too many. A field that isn't known is left out. */
export function answerSets(fields: Iterable<string>, questions: readonly Question[], near: ReadonlySet<string>): Answers[] | null {
  let sets: Answers[] = [{}];
  for (const field of fields) {
    const all = questions.filter(question => question.field === field);
    const here = all.filter(question => near.has(question.section));
    const asking = here.length ? here : all;
    if (!asking.length || asking.some(question => !question.values)) continue;
    // One question that must be answered is enough for an answer.
    const empty = asking.every(question => question.values!.includes(undefined));
    const values = new Set(asking.flatMap(question => question.values!).filter(value => value !== undefined || empty));
    if (sets.length * values.size > LIMIT) return null;
    sets = sets.flatMap(set => [...values].map(value => ({ ...set, [field]: value })));
  }
  return sets;
}

