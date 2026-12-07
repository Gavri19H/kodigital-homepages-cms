import type { LgPublicConfig } from "../../../runtime/state";
import type { VarScope } from "../../client/hooks";
import { SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import { formatValue } from "../formats";
import { questionsFor } from "./resolve";

export type Spans = Record<string, VarSpan>;

export function formatForRef(
  value: unknown, format: string | undefined, ref: string | undefined, resolver: VarScope, config?: LgPublicConfig,
): string {
  const answer = config && ref?.startsWith("answer:") ? questionsFor(config).find(ref.slice(7)) : undefined;
  if (answer?.secret) return "";
  const units = answer?.component?.dyn?.units;
  const chosen = units && resolver("ready:unit_" + answer.field) === "alt" ? "alt" : "base";
  const currency = resolver("ready:currency");
  const feetAndInches = format === "unit_visitor" && units?.pair === "cm_ftin" && chosen === "alt";
  return formatValue(value, feetAndInches ? "cm_ftin" : format, {
    locale: globalThis.document?.documentElement.lang || globalThis.navigator?.language || "en-US",
    currency: typeof currency === "string" ? currency : undefined,
    choices: answer?.component?.choices,
    unit: units && { ...units, chosen },
  });
}

export function formatRef(ref: string, format: string | undefined, resolver: VarScope, config?: LgPublicConfig): string {
  return formatForRef(resolver(ref), format, ref, resolver, config);
}

// The same reference can occur twice with different formats. Look up each token by its own span key.
function spanAt(spans: Spans, key: string): VarSpan | undefined {
  return Object.prototype.hasOwnProperty.call(spans, key) ? spans[key] : undefined;
}

export function fillText(raw: string, spans: Spans, resolver: VarScope, config?: LgPublicConfig): string {
  return raw.replace(SPAN_TOKEN_RE, (_, key: string) => {
    const span = spanAt(spans, key);
    return span ? formatRef(span.var, span.format, resolver, config) : "";
  });
}

export function renderInto(
  target: Node, raw: string, spans: Spans, resolver: VarScope, config?: LgPublicConfig,
): Node {
  const doc = target.ownerDocument ?? globalThis.document;
  if (!doc) {
    target.textContent = fillText(raw, spans, resolver, config);
    return target;
  }
  if (target.nodeType === Node.TEXT_NODE) {
    const wrapper = doc.createElement("span");
    wrapper.setAttribute("data-lg-vtext", "");
    target.parentNode?.replaceChild(wrapper, target);
    target = wrapper;
  }
  target.textContent = "";
  const tokens = new RegExp(SPAN_TOKEN_RE);
  let offset = 0;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(raw)) !== null) {
    if (offset < match.index) target.appendChild(doc.createTextNode(raw.slice(offset, match.index)));
    const span = spanAt(spans, match[1]!);
    if (span) {
      const el = doc.createElement("span");
      el.setAttribute("data-lg-var", span.var);
      el.textContent = formatRef(span.var, span.format, resolver, config);
      target.appendChild(el);
    }
    offset = tokens.lastIndex;
  }
  if (offset < raw.length) target.appendChild(doc.createTextNode(raw.slice(offset)));
  return target;
}
