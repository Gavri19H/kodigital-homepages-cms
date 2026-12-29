import type { RuleBuilderField } from "../../../../admin/leadgen/rule-fields";
import type { FieldSpec } from "../../../../leadgen/answers";
import { SITE_LINK_IS_HISTORY } from "../../../../leadgen/site-link";
import type { LeadgenComponentNode } from "../../components/content-schema";
import { dynReadyVariables, type DynReadyVariable } from "../registry";
import type { Units } from "../l2/shared/types";
import { UNIT_CHOSEN_PREFIX, unitName } from "../l2/shared/units-math";
import { parseVarRef, type CalcNode, type VarRef } from "../shared/variables";
import type { answerQuestionsBySection } from "./answer-questions";
import type { L1Settings } from "./area";
import { evaluateTree, isoDateMillis } from "./calc";
import { matchRuleGroups } from "./cond";
import { formatValue } from "./formats";
import { readyDefault } from "./ready";

interface QuoteSection {
  id: number;
  public_id: string;
  section_name: string;
  content_json: string | null;
  headline_text?: string;
  subheadline_text?: string | null;
  dyn_json?: string | null;
  continue_timing_json?: string | null;
}

const questionCatalog = Symbol("L1 question catalog");
type QuestionCatalog = ReturnType<typeof answerQuestionsBySection<QuoteSection>>;
type SectionList = QuoteSection[] & { readonly [questionCatalog]: QuestionCatalog };

async function prepareSections(rows: QuoteSection[]): Promise<SectionList> {
  // Keep the DB rows intact for usage scans. Only the sample reader needs
  // the quote-wide field labels and keys, and a plain preview may have no sections.
  const groups = rows.length ? (await import("./answer-questions")).answerQuestionsBySection(rows) : [];
  return Object.defineProperty(rows, questionCatalog, { value: groups }) as SectionList;
}

function missingTable(error: unknown): boolean {
  return /no such table/i.test(String(error)) || (error instanceof Error && /no such table/i.test(String(error.cause)));
}

export async function quoteSections(db: D1Database, quoteId: number, withUsage = false): Promise<SectionList> {
  const usageColumns = withUsage ? ", s.headline_text, s.subheadline_text, s.dyn_json, s.continue_timing_json" : "";
  try {
    const rows = await db.prepare(`
      SELECT s.id, s.public_id, s.section_name, s.content_json${usageColumns}
      FROM leadgen_funnel_variant_sections p
      JOIN leadgen_sections s ON s.id = p.section_id
      WHERE p.quote_id = ? OR p.variant_id IN (
        SELECT v.id FROM leadgen_funnel_variants v
        JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
      )
      GROUP BY s.id
      ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
    `).bind(quoteId, quoteId).all<QuoteSection>();
    return prepareSections(rows.results);
  } catch (error) {
    if (!withUsage && missingTable(error)) return prepareSections([]);
    throw error;
  }
}

type Sample = L1Settings["samples"][string];
type Variable = Pick<DynReadyVariable, "id" | "label" | "valueType" | "group">;
type SampleChoice = { label: string; value: string; authoredValue?: string };
type SampleVariable = Variable & {
  defaultSample: Sample;
  choices?: SampleChoice[];
  unit?: string;
  multiChoice?: true;
  unitChoice?: true;
};

function sampleChoices(field: RuleBuilderField): SampleChoice[] | undefined {
  return field.choices?.map((choice, index) => {
    const stored = field.stored_choices?.[index]?.stored;
    if (stored === undefined || String(stored) === choice.value) return choice;
    return { label: choice.label, value: String(stored), authoredValue: choice.value };
  });
}

function valueTypeOf(node: LeadgenComponentNode, answer: FieldSpec, field: RuleBuilderField): Variable["valueType"] {
  if (node.type === "DateQuestion") return "date";
  switch (answer.answerType) {
    case "number": return "number";
    case "currency": return "money";
    case "boolean": return "bool";
    case "enum":
      if (field.stored_choices?.every(choice => typeof choice.stored === "number")) return "number";
      if (field.stored_choices?.every(choice => typeof choice.stored === "boolean")) return "bool";
  }
  return "text";
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function numberUnit(props: LeadgenComponentNode["props"]): string | undefined {
  const units = record(record(props?.dyn)?.units);
  if (units?.pair === "kg_lbs") return "kg";
  if (units?.pair === "cm_ftin") return "cm";
  const base = units?.base ?? record(units?.custom)?.a ?? props?.unit;
  return typeof base === "string" && base.trim() ? base.trim() : undefined;
}

// Units the visitor can switch, read from the stored option before projection.
function switchUnits(node: LeadgenComponentNode): Units | undefined {
  const units = record(record(node.props?.dyn)?.units);
  if (node.type !== "NumberInputQuestion" || !units) return undefined;
  if (units.pair === "kg_lbs" || units.pair === "cm_ftin") return { pair: units.pair, start: "a" };
  const custom = record(units.custom);
  if (units.pair !== "custom" || typeof custom?.a !== "string" || typeof custom.b !== "string") return undefined;
  return { pair: "custom", start: "a", custom: { a: custom.a, b: custom.b, factor: 1 } };
}

function numericSample(value: unknown): number | undefined {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function answerDefault(
  node: LeadgenComponentNode, answer: FieldSpec, field: RuleBuilderField, valueType: Variable["valueType"], today: string,
): Sample {
  const choice = field.stored_choices?.[0];
  if (choice) return choice.stored;
  const authored = answer.defaultValue;
  const placeholder = node.props?.placeholder;
  if (valueType === "number" || valueType === "money") {
    const min = numericSample(node.props?.min);
    const max = numericSample(node.props?.max);
    const value = numericSample(authored) ?? numericSample(placeholder) ?? min ?? 1;
    return Math.max(min ?? -Infinity, Math.min(max ?? Infinity, value));
  }
  if (valueType === "date") return typeof authored === "string" && isoDateMillis(authored) !== undefined ? authored : today;
  if (valueType === "bool") return authored === true;
  if (typeof authored === "string" && authored.trim()) return authored;
  if (node.type === "EmailInputQuestion") return "name@example.com";
  // The hint in the box is mostly an instruction ("Type here"), so the question's own label stands first.
  const label = node.props?.label;
  if (typeof label === "string" && label.trim()) return `[${label.trim()}]`;
  return typeof placeholder === "string" && placeholder.trim() ? placeholder : "Example answer";
}

export function questionSamples(sections: SectionList, samples: L1Settings["samples"], today: string) {
  const groups = sections[questionCatalog];
  const fields = groups.flatMap(section => section.ruleFields);
  const answers: SampleVariable[] = [];
  const answersByRef = new Map<string, { variable: SampleVariable; questionId?: string; units?: unknown }>();
  const values = new Map<VarRef, Sample>(Object.entries(samples));
  const ruleValues = new Map<string, Sample>();
  const answerRefsByField = new Map<string, Set<string>>();
  const hiddenFields = new Set<string>();
  const unitChoices: SampleVariable[] = [];
  const lastNames: { after: SampleVariable; field: string; questionId?: string; sample: Sample }[] = [];
  for (const section of groups) {
    const { questions } = section;
    for (const { node, fields: recorded, key, alias: idName } of questions) {
      const dyn = record(node.props?.dyn);
      for (const [index, { spec, rule: field }] of recorded.entries()) {
        if (dyn && ("hidden_typing" in dyn || dyn.secret === true)) hiddenFields.add(spec.field);
        if (!field) continue;
        const valueType = valueTypeOf(node, spec, field);
        const defaultSample = answerDefault(node, spec, field, valueType, today);
        const alias = `answer:${spec.field}`;
        const id = index === 0 && key ? `answer:${key}` : undefined;
        const idAlias = index === 0 && idName ? `answer:${idName}` : undefined;
        const fallback = (idAlias && samples[idAlias]) ?? (alias !== id ? samples[alias] : undefined) ?? defaultSample;
        const raw = (id ? samples[id] : undefined) ?? fallback;
        const choiceIndex = field.choices?.findIndex(choice => choice.value === String(raw)) ?? -1;
        const sample = field.stored_choices?.[choiceIndex]?.stored ?? raw;
        if (id) {
          const ownLabel = node.props?.label;
          // R7-032: a Name part keeps two answers. Its own reference is the first name; the last name gets a row below.
          const names = node.type === "NameFieldsGroup" && !node.internal_field && recorded.length === 2;
          const label = names ? "First name" : spec.field === node.internal_field ? field.label
            : (typeof ownLabel === "string" && ownLabel.trim()) || section.section_name;
          const multiple = spec.answerType === "array" || node.type === "MultiChoiceCardGroup" || node.props?.multiple === true;
          const units = switchUnits(node);
          const variable: SampleVariable = {
            id, label, group: "Answers", valueType, choices: sampleChoices(field),
            unit: valueType === "number" ? numberUnit(node.props) : undefined,
            multiChoice: multiple ? true : undefined, defaultSample: fallback,
            unitChoice: units ? true : undefined,
          };
          const unitRef = UNIT_CHOSEN_PREFIX + spec.field;
          if (units && !answersByRef.has(id) && !unitChoices.some(choice => choice.id === unitRef)) {
            const names = [unitName(units, "a"), unitName(units, "b")];
            unitChoices.push({
              id: unitRef, label: `${label} \u00b7 unit chosen`, group: "Ready-made", valueType: "text",
              choices: names.map(name => ({ label: name, value: name })), defaultSample: names[0]!,
            });
          }
          // A single picker row, even when two names resolve to this question.
          if (!answersByRef.has(id)) answers.push(variable);
          const last = names && record(dyn?.field_appearance)?.boxes !== "first" ? recorded[1]!.spec.field : undefined;
          if (last) {
            lastNames.push({ after: variable, field: last, questionId: node.question_id, sample: samples[`answer:${last}`] ?? "Example answer" });
          }
          const refs = answerRefsByField.get(spec.field) ?? new Set<string>();
          for (const ref of [id, idAlias]) {
            if (!ref) continue;
            refs.add(ref);
            if (!answersByRef.has(ref)) {
              answersByRef.set(ref, { variable, questionId: node.question_id, units: dyn?.units });
              values.set(ref, sample);
            }
          }
          answerRefsByField.set(spec.field, refs);
        }
        if (!ruleValues.has(spec.field)) ruleValues.set(spec.field, sample);
      }
    }
  }
  // After all questions: one with this name of its own goes first, as on the page (client/resolve.ts indexQuestions).
  for (const { after, field, questionId, sample } of lastNames) {
    const id = `answer:${field}`;
    if (answersByRef.has(id) || !answers.includes(after)) continue;
    const variable: SampleVariable = { id, label: "Last name", group: "Answers", valueType: "text", defaultSample: sample };
    answers.splice(answers.indexOf(after) + 1, 0, variable);
    answersByRef.set(id, { variable, questionId });
    answerRefsByField.set(field, (answerRefsByField.get(field) ?? new Set<string>()).add(id));
    values.set(id, sample);
  }
  const hiddenRefs = new Set<string>();
  for (const field of hiddenFields) {
    if (!answersByRef.has(`answer:${field}`)) hiddenRefs.add(`answer:${field}`);
    for (const ref of answerRefsByField.get(field) ?? []) hiddenRefs.add(ref);
  }
  for (const [field, refs] of answerRefsByField) {
    if (!answersByRef.has(`answer:${field}`) && [...refs].some(ref => hiddenRefs.has(ref))) hiddenRefs.add(`answer:${field}`);
  }
  for (const [field, value] of ruleValues) {
    const alias = `answer:${field}`;
    if (!answersByRef.has(alias)) values.set(alias, value);
  }
  for (const ref of hiddenRefs) {
    values.delete(ref);
    ruleValues.delete(ref.slice("answer:".length));
  }
  return { fields, answers, answersByRef, values, ruleValues, answerRefsByField, hiddenRefs, unitChoices };
}

async function pagePath(db: D1Database, quoteId: number): Promise<string> {
  try {
    const row = await db.prepare(`SELECT sq.slug FROM leadgen_site_quotes sq WHERE sq.quote_id = ? AND ${SITE_LINK_IS_HISTORY}
      ORDER BY sq.enabled DESC, sq.id LIMIT 1`)
      .bind(quoteId).first<{ slug: string | null }>();
    return row?.slug ? "/lg/" + encodeURIComponent(row.slug) : "/lg";
  } catch (error) {
    if (missingTable(error)) return "/lg";
    throw error;
  }
}

function sampleExample(variable: SampleVariable, value: Sample): string {
  const text = String(value);
  const choice = variable.choices?.find(choice => choice.value === text || choice.authoredValue === text);
  if (choice) return choice.label;
  if (variable.valueType === "date") return formatValue(value, "date_md_short", { locale: "en-US" }) || "Invalid date";
  if (text === "") return "Empty text";
  return variable.unit ? text + " " + variable.unit : text;
}

export async function readVariableSamples(db: D1Database, quoteId: number, settings: L1Settings, now: number,
  answersOverride?: Record<string, unknown>) {
  const [sections, path] = await Promise.all([quoteSections(db, quoteId), pagePath(db, quoteId)]);
  const today = new Date(now).toISOString().slice(0, 10);
  const { fields, answers, answersByRef, values, ruleValues, hiddenRefs, answerRefsByField, unitChoices } =
    questionSamples(sections, settings.samples, today);
  // Test tools use internal fields, including multi-select arrays. Resolve their
  // aliases for calculations without storing them as the quote's scalar samples.
  const overrides = new Map<string, unknown>();
  if (answersOverride) {
    for (const [field, refs] of answerRefsByField) {
      if (!Object.hasOwn(answersOverride, field) || hiddenRefs.has("answer:" + field)) continue;
      const value = answersOverride[field];
      overrides.set("answer:" + field, value);
      for (const ref of refs) overrides.set(ref, value);
    }
  }
  const ready: SampleVariable[] = dynReadyVariables().map(variable => {
    const { id, label, group, valueType } = variable;
    const defaultSample = readyDefault(variable, today, path);
    values.set(id, settings.samples[id] ?? defaultSample);
    return { id, label, group, valueType, defaultSample };
  });
  for (const variable of unitChoices) {
    values.set(variable.id, settings.samples[variable.id] ?? variable.defaultSample);
    ready.push(variable);
  }
  values.set("ready:today", today);
  values.set("ready:current_year", Number(today.slice(0, 4)));
  const trees = new Map(settings.calcs.map(calc => [calc.id, calc.tree]));
  const results = new Map<string, unknown>();
  const seconds = new Map(settings.timers.map(timer => [timer.id, timer.seconds]));
  for (const timer of settings.timers) ruleValues.set(`dyn:l1:timer_${timer.id}_ended`, timer.seconds === 0);
  const calcRulePrefix = "dyn:l1:calc_";
  function condValue(field: string): unknown {
    if (field.startsWith(calcRulePrefix)) return resolve(`calc:${field.slice(calcRulePrefix.length)}`);
    if (field.startsWith("answer:")) return resolve(field);
    if (overrides.has("answer:" + field)) return overrides.get("answer:" + field);
    return ruleValues.has(field) ? ruleValues.get(field) : values.get(`answer:${field}`);
  }
  function resolve(ref: VarRef): unknown {
    const parsed = parseVarRef(ref);
    if (!parsed || hiddenRefs.has(ref)) return undefined;
    switch (parsed.kind) {
      case "answer": return overrides.get(ref) ?? values.get(ref) ?? ruleValues.get(parsed.name);
      case "ready": return values.get(ref);
      case "timer": return seconds.get(parsed.name);
      case "calc": {
        const tree = trees.get(parsed.name);
        if (!tree || results.has(parsed.name)) return results.get(parsed.name);
        results.set(parsed.name, undefined);
        const value = evaluateTree(tree, resolve, { now, condValue });
        results.set(parsed.name, value);
        return value;
      }
    }
  }
  // Keep the result's type alongside its raw value. Text can also look like an ISO date.
  const types = new Map<string, Variable["valueType"]>([["ready:today", "date"]]);
  for (const item of ready) types.set(item.id, item.valueType);
  for (const [ref, { variable }] of answersByRef) types.set(ref, variable.valueType);
  for (const [field, refs] of answerRefsByField) {
    const alias = `answer:${field}`;
    const first = refs.values().next().value;
    if (!types.has(alias) && first) types.set(alias, types.get(first)!);
  }
  function refType(ref: string): Variable["valueType"] {
    const known = types.get(ref);
    if (known) return known;
    const tree = ref.startsWith("calc:") ? trees.get(ref.slice(5)) : undefined;
    if (!tree) return "number";
    types.set(ref, "number");
    const type = treeType(tree);
    types.set(ref, type);
    return type;
  }
  function treeType(tree: CalcNode): Variable["valueType"] {
    if ("var" in tree) return refType(tree.var);
    if ("date" in tree) return "date";
    if ("text" in tree) return "text";
    if ("op" in tree) {
      if (tree.op === "add_days" || tree.op === "add_weeks") return "date";
      if (tree.op === "if") {
        const [yes, no] = tree.args.map(treeType);
        if (yes === no) return yes!;
        if (yes !== "date" && no !== "date" && (yes === "text" || no === "text")) return "text";
        return matchRuleGroups(tree.cond, condValue) ? yes! : no!;
      }
    }
    return "number";
  }
  function calculation(id: string) {
    const ref = `calc:${id}`;
    const value = resolve(ref) ?? null;
    const valueType = refType(ref);
    const format = valueType === "date" ? "date_md_short" : undefined;
    const text = formatValue(value, format, { locale: "en-US" }) || "No value for these samples";
    return { value, valueType, text };
  }
  function withExample(variable: SampleVariable) {
    if (hiddenRefs.has(variable.id)) {
      const { id, label, group, valueType } = variable;
      return { id, label, group, valueType, readOnly: true, example: "Hidden answer" };
    }
    const sample = settings.samples[variable.id];
    return { ...variable, sample, example: sampleExample(variable, values.get(variable.id) ?? variable.defaultSample) };
  }
  const samples = Object.fromEntries(Object.entries(settings.samples).filter(([ref]) => !hiddenRefs.has(ref)));
  return { sections, fields, hiddenRefs, samples, answers: answers.map(withExample), answersByRef, ready: ready.map(withExample), resolve, calculation };
}

export async function sampleScope(db: D1Database, quoteId: number, settings: L1Settings, now: number) {
  return (await readVariableSamples(db, quoteId, settings, now)).resolve;
}
