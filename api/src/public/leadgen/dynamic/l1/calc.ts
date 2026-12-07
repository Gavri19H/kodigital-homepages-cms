import { validateCalc, type CalcNode, type VarRef } from "../shared/variables";
import { matchRuleGroups } from "./cond";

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

function dateOperation(op: "days_between" | "add_days" | "add_weeks", left: unknown, right: unknown): unknown {
  const start = isoDateMillis(left);
  if (start === undefined) return undefined;
  if (op === "days_between") {
    const end = isoDateMillis(right);
    return end === undefined ? undefined : (end - start) / DAY_MS;
  }
  if (typeof right !== "number") return undefined;
  const days = op === "add_weeks" ? right * 7 : right;
  const result = new Date(start + days * DAY_MS);
  const year = result.getUTCFullYear();
  return year >= 0 && year <= 9999 ? result.toISOString().slice(0, 10) : undefined;
}

function countChosen(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (typeof value === "string") return value.trim() === "" ? 0 : 1;
  return typeof value === "number" || typeof value === "boolean" ? 1 : 0;
}

export function evaluateTree(
  node: CalcNode,
  scope: (ref: VarRef) => unknown,
  opts: { now: number; condValue?: (field: string) => unknown },
): unknown {
  if (validateCalc(node).length > 0) return undefined;

  function evaluate(current: CalcNode): unknown {
    if ("num" in current) return current.num;
    if ("date" in current) return isoDateMillis(current.date) === undefined ? undefined : current.date;
    if ("var" in current) return normalizeLeaf(scope(current.var));
    if ("text" in current) return normalizeLeaf(current.text);

    const { op, args } = current;
    // validateCalc has checked the arity of every node, including both branches.
    if (op === "if") {
      const valueOf = opts.condValue ?? ((field: string) => scope(field.startsWith("answer:") ? field : `answer:${field}`));
      return evaluate(args[matchRuleGroups(current.cond, valueOf) ? 0 : 1]!);
    }
    const left = evaluate(args[0]!);
    if (op === "count_chosen") return countChosen(left);
    if (op === "round") {
      const digits = current.digits ?? 0;
      return typeof left === "number" && digits >= 0 && digits <= 6 ? roundNumber(left, digits) : undefined;
    }
    const right = evaluate(args[1]!);
    if (op === "days_between" || op === "add_days" || op === "add_weeks") return dateOperation(op, left, right);
    if (typeof left !== "number" || typeof right !== "number") return undefined;
    switch (op) {
      case "add": return finiteNumber(left + right);
      case "sub": return finiteNumber(left - right);
      case "mul": return finiteNumber(left * right);
      case "div": return right === 0 ? undefined : finiteNumber(left / right);
      case "pow": return finiteNumber(left ** right);
    }
  }

  return evaluate(node);
}
