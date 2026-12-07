export type VarKind = "answer" | "ready" | "calc" | "timer";
export type VarRef = string;

const VAR_REF_RE = /^(answer|ready|calc|timer):([A-Za-z0-9_-]+)$/;

export function parseVarRef(ref: unknown): { kind: VarKind; name: string } | null {
  if (typeof ref !== "string") return null;
  const match = VAR_REF_RE.exec(ref);
  return match ? { kind: match[1] as VarKind, name: match[2]! } : null;
}

// Round stores its precision in digits. For if, cond holds the rules-builder
// condition and the two arguments are the then/else values.
const CALC_ARITY = {
  add: 2,
  sub: 2,
  mul: 2,
  div: 2,
  pow: 2,
  round: 1,
  days_between: 2,
  add_days: 2,
  add_weeks: 2,
  count_chosen: 1,
  if: 2,
} as const;

export type CalcOp = keyof typeof CALC_ARITY;
export type CalcNode =
  | { op: CalcOp; args: CalcNode[]; digits?: number; cond?: unknown }
  | { var: VarRef }
  | { num: number }
  | { text: string }
  | { date: string };

const MAX_CALC_DEPTH = 12;
const MAX_CALC_NODES = 64;

export function validateCalc(node: unknown, depth = 0): string[] {
  const issues: string[] = [];
  let nodes = 0;

  function visit(value: unknown, level: number, path: string): void {
    if (++nodes > MAX_CALC_NODES) {
      issues.push(`A calculation can contain at most ${MAX_CALC_NODES} nodes.`);
      return;
    }
    if (level > MAX_CALC_DEPTH) {
      issues.push(`${path} exceeds the maximum calculation depth of ${MAX_CALC_DEPTH}.`);
      return;
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      issues.push(`${path} must be a calculation node.`);
      return;
    }

    const fields = value as Record<string, unknown>;
    const keys = Object.keys(fields);
    if (!keys.includes("op")) {
      const [key] = keys;
      const valid = (key === "var" && parseVarRef(fields.var) !== null)
        || (key === "num" && Number.isFinite(fields.num))
        || ((key === "text" || key === "date") && typeof fields[key] === "string");
      if (keys.length !== 1 || !valid) {
        issues.push(`${path} must contain one variable, number, text, or date value.`);
      }
      return;
    }

    const { op, args } = fields;
    if (typeof op !== "string" || !Object.prototype.hasOwnProperty.call(CALC_ARITY, op)) {
      issues.push(`${path}.op is an unknown calculation operation.`);
      return;
    }
    if (keys.some(key => !["op", "args", "digits", "cond"].includes(key))) {
      issues.push(`${path} contains an unexpected operation field.`);
    }
    if ("digits" in fields && !Number.isInteger(fields.digits)) {
      issues.push(`${path}.digits must be an integer.`);
    }
    const arity = CALC_ARITY[op as CalcOp];
    if (!Array.isArray(args)) {
      issues.push(`${path}.args must be an array.`);
      return;
    }
    if (args.length !== arity) {
      issues.push(`${path}.args must contain ${arity} ${arity === 1 ? "argument" : "arguments"} for ${op}.`);
    }
    for (const [index, arg] of args.entries()) {
      if (nodes > MAX_CALC_NODES) break;
      visit(arg, level + 1, `${path}.args[${index}]`);
    }
  }

  if (!Number.isInteger(depth) || depth < 0) return ["Calculation depth must be a nonnegative integer."];
  visit(node, depth, "calc");
  return issues;
}

export function evaluateCalc(node: CalcNode, scope: (ref: VarRef) => unknown): unknown {
  if ("op" in node) return undefined; // L1 implements the operations.
  if ("var" in node) return scope(node.var);
  if ("num" in node) return node.num;
  if ("text" in node) return node.text;
  return node.date;
}

export type VarSpan = { var: VarRef; format?: string };
export const SPAN_TOKEN_RE = /\{\{v:([a-z0-9_]{1,32})\}\}/g;

export function fillSpans(text: string, spans: Record<string, VarSpan>, scope: (ref: VarRef) => unknown): string {
  return text.replace(SPAN_TOKEN_RE, (_, key: string) => {
    const span = Object.prototype.hasOwnProperty.call(spans, key) ? spans[key] : undefined;
    return span ? String(scope(span.var) ?? "") : "";
  });
}
