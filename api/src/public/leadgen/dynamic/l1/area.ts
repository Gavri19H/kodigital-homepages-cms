import type { RuleBuilderField } from "../../../../admin/leadgen/rule-fields";
import { registerDynQuoteArea, type DynIssue, type DynQuoteAreaDef } from "../registry";
import { parseVarRef, validateCalc, type CalcNode } from "../shared/variables";
import type { TimerDefinition } from "./timer-start";

export const L1_AREA = "variables";

// unit_from names the picked question whose visitor unit formats this calculation.
export type L1Calc = { id: string; label: string; tree: CalcNode; unit_from?: string };
export type L1Timer = TimerDefinition & { label: string };
export type L1Settings = {
  v: 1;
  calcs: L1Calc[];
  timers: L1Timer[];
  samples: Record<string, string | number | boolean>;
};

const CALC_RULE_PREFIX = "dyn:l1:calc_";
const lists = {
  calcs: { name: "calculation", title: "Calculations", prefix: "c", id: /^c[0-9]{1,4}$/, limit: 100 },
  timers: { name: "timer", title: "Timers", prefix: "t", id: /^t[0-9]{1,4}$/, limit: 20 },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

type Report = (path: string, code: string, message: string) => void;

function checkRows(
  key: keyof typeof lists,
  value: unknown,
  report: Report,
  check: (row: Record<string, unknown>, path: string) => void,
): void {
  const { name, title, prefix, id, limit } = lists[key];
  if (!Array.isArray(value)) {
    report(key, "invalid_list", `${title} must be a list.`);
    return;
  }
  if (value.length > limit) {
    report(key, "too_many_variables", `Use at most ${limit} ${title.toLowerCase()}.`);
    return;
  }
  const seen = new Set<string>();
  for (const [index, row] of value.entries()) {
    const path = `${key}[${index}]`;
    if (!isRecord(row)) {
      report(path, "invalid_variable", `Each ${name} must be an object.`);
      continue;
    }
    if (typeof row.id !== "string" || !id.test(row.id)) {
      report(`${path}.id`, "invalid_id", `A ${name} ID must be ${prefix} followed by 1 to 4 digits.`);
    } else if (seen.has(row.id)) {
      report(`${path}.id`, "duplicate_id", `Each ${name} must have a unique ID.`);
    } else {
      seen.add(row.id);
    }
    const label = typeof row.label === "string" ? row.label.trim() : "";
    if (label.length === 0 || label.length > 60) {
      report(`${path}.label`, "invalid_label", "Use a label with 1 to 60 characters after trimming spaces.");
    }
    check(row, path);
  }
}

function collectCalcDependencies(tree: CalcNode, ids: Set<string>): void {
  if ("var" in tree) {
    const ref = parseVarRef(tree.var);
    if (ref?.kind === "calc") ids.add(ref.name);
  }
  if (!("op" in tree)) return;
  // A condition can select a calculation through the rule builder as well.
  if (tree.op === "if" && isRecord(tree.cond) && Array.isArray(tree.cond.groups)) {
    for (const entry of tree.cond.groups) {
      if (isRecord(entry) && typeof entry.field === "string" && entry.field.startsWith(CALC_RULE_PREFIX)) {
        ids.add(entry.field.slice(CALC_RULE_PREFIX.length));
      }
    }
  }
  for (const arg of tree.args) collectCalcDependencies(arg, ids);
}

type Dependencies = Map<string, { path: string; ids: Set<string> }>;

function cyclePath(dependencies: Dependencies): string | undefined {
  const active = new Set<string>();
  const checked = new Set<string>();
  function visit(id: string): string | undefined {
    const calc = dependencies.get(id);
    if (!calc || checked.has(id)) return;
    if (active.has(id)) return calc.path;
    active.add(id);
    for (const dependency of calc.ids) {
      const path = visit(dependency);
      if (path !== undefined) return path;
    }
    active.delete(id);
    checked.add(id);
  }
  for (const id of dependencies.keys()) {
    const path = visit(id);
    if (path !== undefined) return path;
  }
}

function validSettings(value: unknown, issues: DynIssue[]): value is L1Settings {
  const report: Report = (path, code, message) => issues.push({ path, code, message });
  if (!isRecord(value)) {
    report(L1_AREA, "invalid_settings", "Variables settings must be an object.");
    return false;
  }
  if (value.v !== 1) report("v", "invalid_version", "Variables settings must use version 1.");

  const dependencies: Dependencies = new Map();
  checkRows("calcs", value.calcs, report, (row, path) => {
    const errors = validateCalc(row.tree);
    const treePath = `${path}.tree`;
    for (const message of errors) report(treePath, "invalid_tree", message);
    if (row.unit_from !== undefined && parseVarRef(row.unit_from)?.kind !== "answer") {
      report(`${path}.unit_from`, "invalid_unit_from", "Choose a question for the unit of this calculation.");
    }
    if (errors.length === 0 && typeof row.id === "string") {
      const ids = new Set<string>();
      collectCalcDependencies(row.tree as CalcNode, ids);
      dependencies.set(row.id, { path: treePath, ids });
    }
  });
  const cycle = cyclePath(dependencies);
  if (cycle !== undefined) {
    report(cycle, "calculation_cycle", "A calculation cannot depend on itself, directly or through a cycle.");
  }

  checkRows("timers", value.timers, report, (row, path) => {
    if (typeof row.start !== "string" || !row.start.trim() || row.start.length > 64) {
      report(`${path}.start`, "invalid_start", "Choose a starting screen with an ID of 1 to 64 characters.");
    }
    if (typeof row.seconds !== "number" || !Number.isInteger(row.seconds) || row.seconds < 1 || row.seconds > 604800) {
      report(`${path}.seconds`, "invalid_seconds", "Timer duration must be a whole number from 1 to 604800 seconds.");
    }
    const target = row.counts_to;
    if (target !== undefined) {
      if (!isRecord(target) || (target.kind !== "date" && target.kind !== "value")) {
        report(`${path}.counts_to`, "invalid_counts_to", "Choose a date or a value to count down to.");
      } else {
        const ref = parseVarRef(target.value);
        if (!ref || ref.kind === "timer") {
          report(`${path}.counts_to.value`, "invalid_variable_ref", "Pick an answer, calculation or ready value for this timer.");
        }
      }
    }
    if (row.at_zero !== undefined && row.at_zero !== "hide_parts" && row.at_zero !== "go_screen") {
      report(`${path}.at_zero`, "invalid_at_zero", "Choose what happens when the timer ends.");
    }
    if (row.at_zero === "go_screen") {
      if (typeof row.at_zero_screen !== "string" || !row.at_zero_screen.trim()) {
        report(`${path}.at_zero_screen`, "invalid_at_zero_screen", "Choose the screen to go to when the timer ends.");
      }
    } else if (row.at_zero_screen !== undefined) {
      report(`${path}.at_zero_screen`, "unexpected_at_zero_screen", "A destination is only used with Go to a screen.");
    }
  });

  if (!isRecord(value.samples)) {
    report("samples", "invalid_samples", "Sample answers must be an object.");
  } else {
    const entries = Object.entries(value.samples);
    if (entries.length > 300) {
      report("samples", "too_many_samples", "Use at most 300 sample answers.");
    } else {
      for (const [ref, sample] of entries) {
        const path = `samples.${ref}`;
        if (!parseVarRef(ref)) report(path, "invalid_variable_ref", "Choose a valid variable for this sample.");
        if (typeof sample !== "boolean" && !Number.isFinite(sample) && !(typeof sample === "string" && sample.length <= 200)) {
          report(path, "invalid_sample", "A sample must be text of up to 200 characters, a finite number or a boolean.");
        }
      }
    }
  }
  return issues.length === 0;
}

export const variablesArea: DynQuoteAreaDef = {
  lane: "l1",
  area: L1_AREA,
  // This area supplies the trees for both inserted values and rule-only calculations.
  packs: ["l1", "l1-calc"],
  validate(value) {
    const issues: DynIssue[] = [];
    validSettings(value, issues);
    return issues;
  },
  project(value) {
    if (!validSettings(value, []) || (!value.calcs.length && !value.timers.length)) return undefined;
    // Visitor formatting finds a calculation's unit question by the calculation's reference.
    const unitFrom = value.calcs.filter(calc => calc.unit_from !== undefined)
      .map(({ id, unit_from }) => [`calc:${id}`, unit_from]);
    return {
      ...(value.calcs.length ? { calcs: value.calcs.map(({ id, tree }) => ({ id, tree })) } : {}),
      ...(value.timers.length ? { timers: value.timers.map(({ id, start, seconds, counts_to, at_zero, at_zero_screen }) => ({
        id, start, seconds,
        ...(counts_to && { counts_to: { kind: counts_to.kind, value: counts_to.value } }),
        ...(at_zero && { at_zero }),
        ...(at_zero === "go_screen" && { at_zero_screen }),
      })) } : {}),
      ...(unitFrom.length ? { unit_from: Object.fromEntries(unitFrom) } : {}),
    };
  },
};

export function registerL1Area(): void {
  registerDynQuoteArea(variablesArea);
}

export function l1RuleFields(settings: L1Settings): RuleBuilderField[] {
  const fields = settings.calcs.map<RuleBuilderField>(({ id, label }) => ({
    internal_field: CALC_RULE_PREFIX + id,
    label: `${label} (calculation)`,
    group: "question",
    // Calculation results are numbers (numeric text is read as a number); a date result
    // keeps its text because the Studio keeps any value that is not a number as typed.
    value_type: "number",
  }));
  for (const { id, label } of settings.timers) {
    fields.push({
      internal_field: `dyn:l1:timer_${id}_ended`,
      label: `${label} has ended`,
      group: "question",
      choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
      stored_choices: [{ label: "Yes", stored: true }, { label: "No", stored: false }],
    });
  }
  return fields;
}

export class L1ReadFailed extends Error {}

/** For the editor and for copying a funnel: the stored row in ONE read, its bytes and what they hold (null = it can't be
 *  understood). Only a missing row or table means "nothing stored"; an empty list in place of a failed read would be saved,
 *  or copied, over everything stored. The visitor's page has the forgiving reader below. */
export async function readStoredL1(db: D1Database, quoteId: number): Promise<{ json: string | null; settings: L1Settings | null }> {
  let row: { json: string } | null;
  try {
    row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, L1_AREA).first<{ json: string }>();
  } catch (error) {
    if (!/no such table: (?:main\.)?leadgen_dyn_quote_settings\b/i.test(String(error))) throw new L1ReadFailed(String(error));
    row = null; // a database from before this table
  }
  if (!row) return { json: null, settings: { v: 1, calcs: [], timers: [], samples: {} } };
  let settings: unknown = null;
  try { settings = JSON.parse(row.json); } catch { /* it can't be understood */ }
  return { json: row.json, settings: validSettings(settings, []) ? settings : null };
}

export async function readL1Settings(db: D1Database, quoteId: number): Promise<L1Settings> {
  try {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, L1_AREA).first<{ json: string }>();
    if (row) {
      const settings: unknown = JSON.parse(row.json);
      if (validSettings(settings, [])) return settings;
    }
  } catch {
    // A quote can predate the settings table or contain unreadable settings.
  }
  return { v: 1, calcs: [], timers: [], samples: {} };
}
