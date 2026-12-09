import type { DynIssue, DynOptionGroupDef } from "../registry";
import { parseVarRef } from "../shared/variables";
import { isSpanRound, type ValueSpan } from "./formats";

const SPAN_KEY = /^[a-z0-9_]{1,32}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// A format ID keeps its 32-character limit. Only the list and unit name formats carry the
// operator's own words after the first colon, each bounded like the Studio inputs (20 characters).
const FORMAT_ID_MAX = 32;
const WORD_MAX = 20;
const UNIT_WORDS_MAX = 64;
const UNIT_PAIR = /^[^/=]{1,32}=[^/=]{1,20}$/;

function checkFormat(format: unknown): string | undefined {
  if (typeof format !== "string") return "Use up to 32 characters for the span format.";
  const at = format.indexOf(":");
  const id = at < 0 ? format : format.slice(0, at);
  if (id.length > FORMAT_ID_MAX) return "Use up to 32 characters for the span format.";
  if (at < 0) return undefined;
  const words = format.slice(at + 1);
  if (id === "list" || id === "list_each") {
    return words.length >= 1 && words.length <= WORD_MAX ? undefined : "Use 1 to 20 characters for the joining word.";
  }
  if (id === "unit_label") {
    return words.length <= UNIT_WORDS_MAX && words.split("/").every(pair => UNIT_PAIR.test(pair))
      ? undefined
      : "Write each unit as name=spelling, up to 20 characters per spelling and 64 in all.";
  }
  return "Only the list and unit name formats take your own words after a colon.";
}

function readVars(value: unknown, issues: DynIssue[]): { spans: Record<string, ValueSpan> } | undefined {
  if (!isRecord(value) || !isRecord(value.spans)) {
    issues.push({ path: "spans", code: "invalid_spans", message: "Variable spans must be an object." });
    return undefined;
  }

  const entries = Object.entries(value.spans);
  if (entries.length === 0) return undefined;
  const spans: Record<string, ValueSpan> = Object.create(null);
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
    const formatIssue = format === undefined ? undefined : checkFormat(format);
    if (formatIssue) {
      issues.push({ path: `${path}.format`, code: "invalid_span_format", message: formatIssue });
      continue;
    }
    const projected: ValueSpan = typeof format === "string" ? { var: span.var, format } : { var: span.var };
    if (span.round !== undefined) {
      if (!isSpanRound(span.round)) {
        issues.push({ path: `${path}.round`, code: "invalid_span_round", message: "Choose Whole, 1 decimal or 2 decimals." });
        continue;
      }
      projected.round = span.round;
    }
    if (span.fallback !== undefined) {
      const fallback = typeof span.fallback === "string" ? span.fallback.trim() : "";
      if (!fallback || [...fallback].length > 60 || fallback.includes("{{")) {
        issues.push({ path: `${path}.fallback`, code: "invalid_span_fallback", message: 'Use 1 to 60 characters of plain text without "{{".' });
        continue;
      }
      projected.fallback = fallback;
    }
    spans[key] = projected;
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
