import type { LgPublicConfig } from "../../../runtime/state";
import type { VarScope } from "../../client/hooks";
import { SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import { formatValue, ownValue } from "../formats";
import { questionsFor } from "./resolve";
import { quoteVariables } from "./timers";

export type Spans = Record<string, VarSpan>;
// While a text is filled, the resolver carries the element being filled. Item-scoped
// ready values (a ranked list's position and count, l3/client/limit.ts) read it.
export type ScopedVars = VarScope & { at?: Element | 0 };

export function formatForRef(
  value: unknown, format: string | undefined, ref: string | undefined, resolver: VarScope, config?: LgPublicConfig,
): string {
  // Plain && checks keep this pack small: es2019 output spells out every ?. and ??.
  const answer = config && ref && ref.startsWith("answer:") ? questionsFor(config).find(ref.slice(7)) : undefined;
  if (answer && answer.secret) return "";
  const component = answer && answer.component;
  let choices = component && component.choices;
  // List formats name each chosen item as "As words" does.
  if (component && (!format || format === "words" || format.startsWith("list"))) {
    const props = component.props || {};
    if (component.type === "TwoButtonYesNo") {
      const yes = value === true || value === "true";
      if (yes || value === false || value === "false") {
        const label = props[yes ? "yesLabel" : "noLabel"];
        return typeof label === "string" ? label : yes ? "Yes" : "No";
      }
    }
    // Vehicle lists live in the rendered question instead of the public config.
    if (props.choice_source === "vehicle" && value != null && value !== "") {
      const group = document.querySelector(`[data-lg-question="${CSS.escape(component.question_id)}"]`);
      const id = CSS.escape(String(value));
      const picked = group && group.querySelector(`[data-lg-choice="${id}"],option[value="${id}"]`);
      if (picked && picked.textContent) return picked.textContent.trim();
    }
    const other = props.other as { enabled?: boolean; choices?: typeof choices } | undefined;
    if (other && other.enabled === true && Array.isArray(other.choices)) choices = [...(choices || []), ...other.choices];
  }
  // A calculation takes its unit from the question the operator picked for it.
  // The map holds only calc: references, so it never matches an answer or a missing reference.
  const unitFrom = config && quoteVariables(config).unit_from;
  const from = unitFrom && unitFrom[ref!];
  const source = from ? questionsFor(config!).find(from.slice(7)) : answer;
  const owner = source && source.component;
  const units = owner && owner.dyn && owner.dyn.units;
  const chosen = units && resolver("ready:unit_" + source!.field) === "alt" ? "alt" : "base";
  const currency = resolver("ready:currency");
  const feetAndInches = format === "unit_visitor" && chosen === "alt" && units!.pair === "cm_ftin";
  const doc = globalThis.document;
  const nav = globalThis.navigator;
  return formatValue(value, feetAndInches ? "cm_ftin" : format, {
    locale: doc && doc.documentElement.lang || nav && nav.language || "en-US",
    currency: typeof currency === "string" ? currency : undefined,
    choices,
    unit: units ? { ...units, chosen } : undefined,
  });
}

export function formatRef(ref: string, format: string | undefined, resolver: VarScope, config?: LgPublicConfig): string {
  return formatForRef(resolver(ref), format, ref, resolver, config);
}


export function fillText(raw: string, spans: Spans, resolver: VarScope, config?: LgPublicConfig): string {
  return raw.replace(SPAN_TOKEN_RE, (_, key: string) => {
    // The same reference can occur twice with different formats. Look up each token by its own span key.
    const span = ownValue(spans, key);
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
  (resolver as ScopedVars).at = target as Element;
  const tokens = new RegExp(SPAN_TOKEN_RE);
  let offset = 0;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(raw)) !== null) {
    if (offset < match.index) target.appendChild(doc.createTextNode(raw.slice(offset, match.index)));
    const span = ownValue(spans, match[1]!);
    if (span) {
      const el = doc.createElement("span");
      el.setAttribute("data-lg-var", span.var);
      el.textContent = formatRef(span.var, span.format, resolver, config);
      target.appendChild(el);
    }
    offset = tokens.lastIndex;
  }
  if (offset < raw.length) target.appendChild(doc.createTextNode(raw.slice(offset)));
  (resolver as ScopedVars).at = 0;
  return target;
}
