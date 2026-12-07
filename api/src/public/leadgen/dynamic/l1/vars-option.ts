import type { DynIssue, DynOptionGroupDef } from "../registry";
import { parseVarRef, type VarSpan } from "../shared/variables";

const SPAN_KEY = /^[a-z0-9_]{1,32}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readVars(value: unknown, issues: DynIssue[]): { spans: Record<string, VarSpan> } | undefined {
  if (!isRecord(value) || !isRecord(value.spans)) {
    issues.push({ path: "spans", code: "invalid_spans", message: "Variable spans must be an object." });
    return undefined;
  }

  const entries = Object.entries(value.spans);
  if (entries.length === 0) return undefined;
  const spans: Record<string, VarSpan> = Object.create(null);
  for (const [key, span] of entries) {
    const path = `spans.${key}`;
    if (!SPAN_KEY.test(key)) {
      issues.push({ path, code: "invalid_span_key", message: "Use 1 to 32 lowercase letters, digits or underscores for a span key." });
    }
    if (!isRecord(span) || typeof span.var !== "string" || !parseVarRef(span.var)) {
      issues.push({ path: `${path}.var`, code: "invalid_span_var", message: "Choose a variable for this span." });
      continue;
    }
    const { format } = span;
    if (format !== undefined && (typeof format !== "string" || format.length > 32)) {
      issues.push({ path: `${path}.format`, code: "invalid_span_format", message: "Use up to 32 characters for the span format." });
      continue;
    }
    spans[key] = format === undefined ? { var: span.var } : { var: span.var, format };
  }
  return issues.length === 0 ? { spans } : undefined;
}

export const varsOption: DynOptionGroupDef = {
  lane: "l1",
  key: "vars",
  forTypes: "*",
  packs: ["l1"],
  validate(value) {
    const issues: DynIssue[] = [];
    readVars(value, issues);
    return issues;
  },
  project(value) {
    return readVars(value, []);
  },
};
