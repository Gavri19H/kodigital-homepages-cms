import type { formatValue } from "../../l1/formats";
import { SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import type { FieldSource } from "./model";

type L1FormatContext = Parameters<typeof formatValue>[2];
export type PickFormatContext = L1FormatContext & {
  unit?: NonNullable<L1FormatContext["unit"]> & { pair?: string };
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
