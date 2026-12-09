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
  months_between: 2,
  add_months: 2,
  day_of: 1,
  month_of: 1,
  year_of: 1,
  mod: 2,
  trunc: 1,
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

// Issue texts by code. Only validateCalc reads them, so visitor packs that
// only need a yes/no answer from calcIsValid do not carry the texts.
const CALC_ISSUES: ReadonlyArray<(path: string, op?: string) => string> = [
  () => `A calculation can contain at most ${MAX_CALC_NODES} nodes.`,
  path => `${path} exceeds the maximum calculation depth of ${MAX_CALC_DEPTH}.`,
  path => `${path} must be a calculation node.`,
  path => `${path} must contain one variable, number, text, or date value.`,
  path => `${path}.op is an unknown calculation operation.`,
  path => `${path} contains an unexpected operation field.`,
  path => `${path}.digits must be an integer.`,
  path => `${path}.args must be an array.`,
  (path, op) => {
    const arity = CALC_ARITY[op as CalcOp];
    return `${path}.args must contain ${arity} ${arity === 1 ? "argument" : "arguments"} for ${op}.`;
  },
];

function walkCalc(node: unknown, depth: number, issue: (code: number, path: string, op?: string) => void): void {
  let nodes = 0;

  function visit(value: unknown, level: number, path: string): void {
    if (++nodes > MAX_CALC_NODES) return issue(0, path);
    if (level > MAX_CALC_DEPTH) return issue(1, path);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return issue(2, path);

    const fields = value as Record<string, unknown>;
    const keys = Object.keys(fields);
    if (!keys.includes("op")) {
      const [key] = keys;
      const valid = (key === "var" && parseVarRef(fields.var) !== null)
        || (key === "num" && Number.isFinite(fields.num))
        || ((key === "text" || key === "date") && typeof fields[key] === "string");
      if (keys.length !== 1 || !valid) issue(3, path);
      return;
    }

    const { op, args } = fields;
    if (typeof op !== "string" || !Object.prototype.hasOwnProperty.call(CALC_ARITY, op)) return issue(4, path);
    if (keys.some(key => !["op", "args", "digits", "cond"].includes(key))) issue(5, path);
    if ("digits" in fields && !Number.isInteger(fields.digits)) issue(6, path);
    if (!Array.isArray(args)) return issue(7, path);
    if (args.length !== CALC_ARITY[op as CalcOp]) issue(8, path, op);
    for (const [index, arg] of args.entries()) {
      if (nodes > MAX_CALC_NODES) break;
      visit(arg, level + 1, `${path}.args[${index}]`);
    }
  }

  visit(node, depth, "calc");
}

export function validateCalc(node: unknown, depth = 0): string[] {
  if (!Number.isInteger(depth) || depth < 0) return ["Calculation depth must be a nonnegative integer."];
  const issues: string[] = [];
  walkCalc(node, depth, (code, path, op) => { issues.push(CALC_ISSUES[code]!(path, op)); });
  return issues;
}

// True when validateCalc would report no issues for a tree at depth 0.
export function calcIsValid(node: unknown): boolean {
  let valid = true;
  walkCalc(node, 0, () => { valid = false; });
  return valid;
}

export function evaluateCalc(node: CalcNode, scope: (ref: VarRef) => unknown): unknown {
  if ("op" in node) return undefined; // L1 implements the operations.
  if ("var" in node) return scope(node.var);
  if ("num" in node) return node.num;
  if ("text" in node) return node.text;
  return node.date;
}

export type VarSpan = { var: VarRef; format?: string; fallback?: string };
export const SPAN_TOKEN_RE = /\{\{v:([a-z0-9_]{1,32})\}\}/g;

export function fillSpans(text: string, spans: Record<string, VarSpan>, scope: (ref: VarRef) => unknown): string {
  return text.replace(SPAN_TOKEN_RE, (_, key: string) => {
    const span = Object.prototype.hasOwnProperty.call(spans, key) ? spans[key] : undefined;
    if (!span) return "";
    const value = scope(span.var);
    // Empty answer objects are unanswered in runtime/dependencies.ts:183.
    if (span.fallback && value !== null && typeof value === "object" &&
        !Array.isArray(value) && Object.keys(value).length === 0) return span.fallback;
    const words = String(value ?? "");
    return span.fallback && !words.trim() ? span.fallback : words;
  });
}
