import type { LgComponentConfig, LgPublicConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { isoDateMillis } from "../../l1/calc";
import { fillText, formatForRef } from "../../l1/client/fill";
import { questionsFor } from "../../l1/client/resolve";
import { GLOBAL_TEXT } from "../../shared/actions";
import { SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import { withOtherChoices } from "./other-choices";

type Spans = Record<string, VarSpan>;
export type TextComponent = LgComponentConfig & { dyn?: { vars?: { spans?: Spans } } };

function question(ref: string, config?: LgPublicConfig) {
  if (config && ref.startsWith("answer:")) return questionsFor(withOtherChoices(config) ?? config).find(ref.slice(7)).component;
}

function automaticFormat(ref: string, source: ReturnType<typeof question>, value: unknown, fallback: string): string {
  if (value != null && ref.startsWith("timer:")) return "mmss";
  if (source?.choices?.length) return "words";
  if (source?.type === "DateQuestion" || isoDateMillis(value) !== undefined) return "date_md_short";
  return source?.dyn?.units ? "unit_visitor" : fallback;
}

function fill(raw: string, spans: Spans, runtime: LgDynRuntime, config?: LgPublicConfig, component?: TextComponent): string {
  let selected = spans;
  raw.replace(SPAN_TOKEN_RE, (token, key: string) => {
    const span = Object.prototype.hasOwnProperty.call(spans, key) ? spans[key] : undefined;
    if (!span || span.format !== undefined) return token;
    const format = automaticFormat(span.var, question(span.var, config), runtime.vars(span.var), "words");
    if (selected === spans) selected = { ...spans };
    selected[key] = { ...span, format };
    return token;
  });
  const wordConfig = withOtherChoices(config);
  if (wordConfig) return fillText(raw, selected, runtime.vars, wordConfig);
  if (component) {
    const source = selected === spans ? component : { ...component, dyn: { ...component.dyn, vars: { spans: selected } } };
    const result = runtime.c?.("formatText", raw, source);
    if (result !== undefined && (result !== raw || !raw.includes("{{v:"))) return result;
  }
  return window[GLOBAL_TEXT]?.fill?.(raw, selected) ?? fillText(raw, selected, runtime.vars, config);
}

function format(input: unknown, id: string, ref: string | undefined, runtime: LgDynRuntime,
  config: LgPublicConfig | undefined, useFallback: boolean): string | undefined {
  const wordConfig = id === "words" ? withOtherChoices(config) : undefined;
  if (wordConfig) return formatForRef(input, id, ref, runtime.vars, wordConfig);
  return window[GLOBAL_TEXT]?.format?.(input, id, ref)
    ?? (useFallback ? formatForRef(input, id, ref, runtime.vars, config) : undefined);
}

const formatters = { question, automaticFormat, fill, format };
export type VisualFormatters = typeof formatters;
declare const window: Window & {
  __LG_DYN__: LgDynRuntime & { l6Text: VisualFormatters };
  [GLOBAL_TEXT]?: {
    fill(text: string, spans: Spans): string;
    format(value: unknown, format?: string, ref?: string): string;
  };
};
// Both frame progress and Visuals load this pack before registering their hooks.
window.__LG_DYN__.l6Text = formatters;
