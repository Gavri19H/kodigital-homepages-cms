import type { formatValue } from "../../l1/formats";
import { SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import type { FieldSource } from "./model";

type L1FormatContext = Parameters<typeof formatValue>[2];
export type PickFormatContext = L1FormatContext & {
  unit?: NonNullable<L1FormatContext["unit"]> & { pair?: string; exact?: number };
};

const singleSpan = new RegExp("^" + SPAN_TOKEN_RE.source + "$");

export function pickTemplate(
  source: Extract<FieldSource, { template: string }>, read: (span: VarSpan) => unknown,
): unknown {
  function pick(key: string): unknown {
    if (Object.prototype.hasOwnProperty.call(source.spans, key)) return read(source.spans[key]!);
  }
  // A lone pick retains its type. In text, each token uses its own format,
  // even when another token picks the same variable.
  const slot = singleSpan.exec(source.template)?.[1];
  return slot === undefined
    ? source.template.replace(SPAN_TOKEN_RE, (_, key: string) => String(pick(key) ?? ""))
    : pick(slot);
}

// One typed name split as the live funnel does: words are separated by any run of spaces.
export function splitName(value: unknown, part: "first_word" | "after_first_word"): string {
  const words = String(value ?? "").trim().split(/\s+/);
  return part === "first_word" ? words[0]! : words.slice(1).join(" ");
}

// A span format the event plan owns: the picked number in the unit the visitor chose for its question.
export const UNIT_VALUE_FORMAT = "unit_value";

export function visitorUnitValue(value: unknown, unit: PickFormatContext["unit"]): number | undefined {
  const n = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const exact = typeof unit?.exact === "number" && Number.isFinite(unit.exact) ? unit.exact : n;
  return unit?.chosen === "alt" ? Math.round(exact * unit.factor * 10) / 10 : exact;
}
