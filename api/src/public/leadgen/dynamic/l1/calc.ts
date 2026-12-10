import { calcIsValid, type CalcNode, type VarRef } from "../shared/variables";
import { UNIT_EXACT_PREFIX } from "../l2/shared/units-math";
import { matchRuleGroups } from "./cond";

declare const __LG_DYN__: boolean;

const DAY_MS = 86_400_000;

function normalizeLeaf(value: unknown): unknown {
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isNaN(n)) return value;
    value = n;
  }
  return typeof value === "number" && !Number.isFinite(value) ? undefined : value;
}

export function finiteNumber(value: unknown): number | undefined {
  const normalized = normalizeLeaf(value);
  return typeof normalized === "number" ? normalized : undefined;
}

export function roundNumber(value: number, digits: number): number | undefined {
  const scale = 10 ** digits;
  return finiteNumber(Math.round(value * scale) / scale);
}

export function isoDateMillis(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const ms = Date.parse(value); // Date-only ISO strings denote UTC midnight.
  // Date.parse can roll a nonexistent date forward into the next month.
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : undefined;
}

// Year, month (1-12) and day of a date, read from its validated ISO text.
function dateParts(value: unknown): number[] | undefined {
  return isoDateMillis(value) === undefined ? undefined : (value as string).split("-").map(Number);
}

type DateOp = "days_between" | "months_between" | "add_days" | "add_weeks" | "add_months";
const DATE_OPS: ReadonlyArray<string> = ["days_between", "months_between", "add_days", "add_weeks", "add_months"];

function dateOperation(op: DateOp, left: unknown, right: unknown): unknown {
  const start = isoDateMillis(left);
  if (start === undefined) return undefined;
  if (op === "days_between") {
    const end = isoDateMillis(right);
    return end === undefined ? undefined : (end - start) / DAY_MS;
  }
  if (op === "months_between") {
    // Whole calendar months, plus the day-of-month difference in thirtieths.
    const from = dateParts(left)!;
    const to = dateParts(right);
    return to && (to[0]! - from[0]!) * 12 + to[1]! - from[1]! + (to[2]! - from[2]!) / 30;
  }
  if (typeof right !== "number") return undefined;
  let ms = start + (op === "add_weeks" ? right * 7 : right) * DAY_MS;
  if (op === "add_months") {
    // Keep the day of month, or use the last day of a shorter month.
    const [, month, day] = dateParts(left)!;
    ms = new Date(start).setUTCMonth(month! - 1 + Math.trunc(right), 1);
    ms += (Math.min(day!, 32 - new Date(ms + 31 * DAY_MS).getUTCDate()) - 1) * DAY_MS;
  }
  const result = new Date(ms);
  const year = result.getUTCFullYear();
  return year >= 0 && year <= 9999 ? result.toISOString().slice(0, 10) : undefined;
}

function countChosen(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (typeof value === "string") return value.trim() === "" ? 0 : 1;
  return typeof value === "number" || typeof value === "boolean" ? 1 : 0;
}

function mappedAnswers<T>(value: unknown, table: Record<string, T>): T[] {
  const matches: T[] = [];
  for (const item of Array.isArray(value) ? value : [value]) {
    const selected = typeof item === "boolean" || Number.isFinite(item) || (typeof item === "string" && item.trim() !== "");
    if (!selected) continue;
    const key = String(item);
    if (Object.prototype.hasOwnProperty.call(table, key)) matches.push(table[key]!);
  }
  return matches;
}

export function evaluateTree(
  node: CalcNode,
  scope: (ref: VarRef) => unknown,
  opts: { now: number; condValue?: (field: string) => unknown },
): unknown {
  if (!calcIsValid(node)) return undefined;

  function readVariable(ref: VarRef): unknown {
    if (typeof __LG_DYN__ !== "undefined" && __LG_DYN__ && ref.startsWith("answer:")) {
      // Observe even a missing exact value so the visitor's next edit invalidates a cached calculation.
      const exact = scope(UNIT_EXACT_PREFIX + ref.slice(7));
      if (typeof exact === "number" && Number.isFinite(exact)) return exact;
    }
    return scope(ref);
  }

  function evaluate(current: CalcNode): unknown {
    if ("num" in current) return current.num;
    if ("date" in current) return isoDateMillis(current.date) === undefined ? undefined : current.date;
    if ("var" in current) return normalizeLeaf(readVariable(current.var));
    if ("text" in current) return normalizeLeaf(current.text);

    // Match stored choices before arithmetic normalization ("01" and "1" can be different answers).
    if (current.op === "answer_words" && current.lookup) {
      const words = mappedAnswers(readVariable(current.args[0]!.var), current.lookup.words).filter(word => word !== "");
      const last = words.pop();
      if (last === undefined) return current.lookup.when_empty;
      // The default "A, B and C" list spelling in l1/formats.ts.
      return words.length ? words.join(", ") + " and " + last : last;
    }
    if (current.op === "points_total" && current.lookup) {
      let total = 0;
      for (const { var: ref } of current.args) {
        for (const points of mappedAnswers(readVariable(ref), current.lookup.points[ref]!)) total += points;
      }
      return finiteNumber(total);
    }

    const { op, args } = current;
    // calcIsValid has checked the arity of every node, including both branches.
    if (op === "if") {
      const valueOf = opts.condValue ?? ((field: string) => scope(field.startsWith("answer:") ? field : `answer:${field}`));
      return evaluate(args[matchRuleGroups(current.cond, valueOf) ? 0 : 1]!);
    }
    const left = evaluate(args[0]!);
    if (op === "count_chosen") return countChosen(left);
    const part = ["year_of", "month_of", "day_of"].indexOf(op);
    if (part >= 0) return dateParts(left)?.[part];
    if (op === "trunc") return typeof left === "number" ? Math.trunc(left) : undefined;
    if (op === "round") {
      const digits = current.digits ?? 0;
      return typeof left === "number" && digits >= 0 && digits <= 6 ? roundNumber(left, digits) : undefined;
    }
    const right = evaluate(args[1]!);
    if (DATE_OPS.includes(op)) return dateOperation(op as DateOp, left, right);
    if (typeof left !== "number" || typeof right !== "number") return undefined;
    switch (op) {
      case "add": return finiteNumber(left + right);
      case "sub": return finiteNumber(left - right);
      case "mul": return finiteNumber(left * right);
      case "div": return right === 0 ? undefined : finiteNumber(left / right);
      case "pow": return finiteNumber(left ** right);
      case "mod": return right === 0 ? undefined : finiteNumber(left % right);
    }
  }

  return evaluate(node);
}
