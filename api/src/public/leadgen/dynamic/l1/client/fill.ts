import { isAnswered } from "../../../runtime/dependencies";
import type { LgPublicConfig } from "../../../runtime/state";
import type { VarScope } from "../../client/hooks";
import { SPAN_TOKEN_RE } from "../../shared/variables";
import { findUnknownCodes } from "../codes";
import { formatLetters, formatValue, isLettersFormat, ownValue, type ValueSpan } from "../formats";
import { UNIT_EXACT_PREFIX } from "../../l2/shared/units-math";
import { questionsFor } from "./resolve";
import { usesVariableSettings } from "./rules";
import { quoteVariables } from "./timers";

export type { ValueSpan } from "../formats";
export type Spans = Record<string, ValueSpan>;
// While a text is filled, the resolver carries the element being filled. Item-scoped
// ready values (a ranked list's position and count, l3/client/limit.ts) read it.
export type ScopedVars = VarScope & { at?: Element | 0 };

export function formatForRef(
  value: unknown, format: string | undefined, ref: string | undefined, resolver: VarScope, config?: LgPublicConfig,
  fallback?: string, round?: ValueSpan["round"],
): string {
  // Plain && checks keep this pack small: es2019 output spells out every ?. and ??.
  const answer = config && ref && ref.startsWith("answer:") ? questionsFor(config).find(ref.slice(7)) : undefined;
  const doc = globalThis.document;
  const nav = globalThis.navigator;
  const locale = doc && doc.documentElement.lang || nav && nav.language || "en-US";
  // Letters act on the displayed label (or this chip's fallback), including labels supplied by the question.
  const letters = isLettersFormat(format) ? format : undefined;
  const valueFormat = letters ? undefined : format;
  const display = (text: string) => {
    const words = text || fallback || "";
    return letters ? formatLetters(words, letters, locale) : words;
  };
  // An empty answer can itself format as a word (for example "No").
  if ((answer && answer.secret) || (fallback && !isAnswered(value))) return display("");
  const component = answer && answer.component;
  let choices = component && component.choices;
  // List formats name each chosen item as "As words" does.
  if (component && (!valueFormat || valueFormat === "words" || valueFormat.startsWith("list"))) {
    const props = component.props || {};
    if (component.type === "TwoButtonYesNo") {
      const yes = value === true || value === "true";
      if (yes || value === false || value === "false") {
        const label = props[yes ? "yesLabel" : "noLabel"];
        return display(typeof label === "string" ? label : yes ? "Yes" : "No");
      }
    }
    // Vehicle lists live in the rendered question instead of the public config.
    if (props.choice_source === "vehicle" && value != null && value !== "") {
      const group = document.querySelector(`[data-lg-question="${CSS.escape(component.question_id)}"]`);
      const id = CSS.escape(String(value));
      const picked = group && group.querySelector(`[data-lg-choice="${id}"],option[value="${id}"]`);
      if (picked && picked.textContent) return display(picked.textContent.trim());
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
  // A one-screen Studio preview can refer to an earlier question that is
  // outside its navigation and validation tree. Prefer the live question.
  const preview = config as (LgPublicConfig & { preview_units?: Record<string, {
    base: string; alt: string; factor: number; pair: string;
  }> }) | undefined;
  const units = owner && owner.dyn && owner.dyn.units ||
    (source && ref && preview && preview.preview_units ? preview.preview_units[ref] : undefined);
  const chosen = units && resolver("ready:unit_" + source!.field) === "alt" ? "alt" : "base";
  const currency = resolver("ready:currency");
  const feetAndInches = valueFormat === "unit_visitor" && chosen === "alt" && units!.pair === "cm_ftin";
  // Only the original answer owns the unrounded edit. A calculation may
  // borrow its units, but must keep its own result.
  const exact = units && answer && (valueFormat === "unit_visitor" || valueFormat === units.pair)
    ? resolver(UNIT_EXACT_PREFIX + answer.field) : undefined;
  return display(formatValue(typeof exact === "number" && Number.isFinite(exact) ? exact : value, feetAndInches ? "cm_ftin" : valueFormat, {
    locale,
    round,
    currency: typeof currency === "string" ? currency : undefined,
    choices,
    unit: units ? { ...units, chosen } : undefined,
  }));
}

export function formatRef(
  ref: string, format: string | undefined, resolver: VarScope, config?: LgPublicConfig, fallback?: string,
  round?: ValueSpan["round"],
): string {
  return formatForRef(resolver(ref), format, ref, resolver, config, fallback, round);
}


export type TextValue = ValueSpan & { literalPercent?: true };
export type TextParts = Array<string | TextValue>;
type CodeRange = { start: number; end: number; span?: ValueSpan };

function codeRanges(raw: string, spans: Spans, checkUnknown: boolean): CodeRange[] {
  const ranges: CodeRange[] = [];
  const findings = checkUnknown ? findUnknownCodes(raw, key => Boolean(ownValue(spans, key))) : [];
  const valueToken = new RegExp(SPAN_TOKEN_RE.source, "y");
  let offset = 0;
  let missingCloses = 0;
  let literalDepth = 0;
  // A single close can have its mate displaced into later prose in saved text.
  // Keep braces belonging to literal pairs or to another value.
  function readText(end: number): void {
    for (let i = offset; i < end; i++) {
      if (raw[i] === "{") {
        valueToken.lastIndex = i;
        const match = valueToken.exec(raw);
        if (match) {
          ranges.push({ start: i, end: valueToken.lastIndex, span: ownValue(spans, match[1]!) });
          i = valueToken.lastIndex - 1;
        } else literalDepth++;
      } else if (raw[i] === "}") {
        if (literalDepth) literalDepth--;
        else if (missingCloses) {
          ranges.push({ start: i, end: i + 1 });
          missingCloses--;
        }
      }
    }
  }
  for (const { index, token } of findings) {
    // Nested findings end at the same first close. Omit the whole reported
    // range once, including any value-shaped text inside it.
    if (index < offset) continue;
    readText(index);
    offset = index + token.length;
    ranges.push({ start: index, end: offset });
    for (let i = index; i < offset; i++) {
      if (raw[i] === "{") missingCloses++;
      else if (raw[i] === "}") missingCloses--;
    }
  }
  readText(raw.length);
  return ranges;
}

// A highlight can split one authored value code across several text nodes.
// Keep each ordinary character in its original node and render a picked span
// where its opening delimiter was. Unaffected nodes need no DOM write.
export function parseTextFragments(fragments: string[], spans: Spans, checkUnknown = true): Array<TextParts | undefined> {
  const raw = fragments.join("");
  if (!raw.includes("{{")) return [];
  const ranges = codeRanges(raw, spans, checkUnknown);
  let start = 0;
  let index = 0;
  return fragments.map(fragment => {
    const end = start + fragment.length;
    let cursor = start;
    start = end;
    if (!ranges[index] || ranges[index]!.start >= end || !fragment) return;
    const parts: TextParts = [];
    while (index < ranges.length && ranges[index]!.start < end) {
      const range = ranges[index]!;
      if (cursor < range.start) parts.push(raw.slice(cursor, range.start));
      const span = cursor <= range.start && range.span;
      cursor = range.end;
      if (span) {
        // A literal suffix belongs to this occurrence only. Keep it inside
        // the number's flex item, without scaling an already whole percent.
        if (cursor < end && raw[cursor] === "%" && /^(whole|dec1|dec2|percent)$/.test(span.format || "")) {
          parts.push({ ...span, literalPercent: true });
          cursor++;
        } else parts.push(span);
      }
      if (cursor > end) break;
      index++;
    }
    if (cursor < end) parts.push(raw.slice(cursor, end));
    return parts;
  });
}

export function textValue(part: TextValue, resolver: VarScope, config?: LgPublicConfig): string {
  const text = formatRef(part.var, part.format, resolver, config, part.fallback, part.round);
  return part.literalPercent && text && !text.endsWith("%") ? text + "%" : text;
}

function asText(parts: TextParts, resolver: VarScope, config?: LgPublicConfig): string {
  return parts.map(part => typeof part === "string" ? part : textValue(part, resolver, config)).join("");
}

function parseText(raw: string, spans: Spans, config?: LgPublicConfig, checkUnknown?: boolean) {
  if (raw.includes("{{")) {
    // Other packs use this formatter even when the funnel has no variable settings.
    return parseTextFragments([raw], spans, checkUnknown ?? (!config || usesVariableSettings(config)))[0];
  }
}

export function fillText(raw: string, spans: Spans, resolver: VarScope, config?: LgPublicConfig, checkUnknown?: boolean): string {
  const parts = parseText(raw, spans, config, checkUnknown);
  return parts ? asText(parts, resolver, config) : raw;
}

export function renderInto(
  target: Node, raw: string, spans: Spans, resolver: VarScope, config?: LgPublicConfig,
): Node {
  return renderTextParts(target, parseText(raw, spans, config) ?? (raw ? [raw] : []), resolver, config);
}

export function renderTextParts(
  target: Node, parts: TextParts, resolver: VarScope, config?: LgPublicConfig,
): Node {
  const doc = target.ownerDocument ?? globalThis.document;
  if (!doc) {
    target.textContent = asText(parts, resolver, config);
    return target;
  }
  if (target.nodeType === Node.TEXT_NODE) {
    const wrapper = doc.createElement("span");
    wrapper.setAttribute("data-lg-vtext", "");
    target.parentNode?.replaceChild(wrapper, target);
    target = wrapper;
  }
  (resolver as ScopedVars).at = target as Element;
  // Keep plain unit phrases together, including their sign and surrounding
  // words. Rich text, standalone counters and ranked values keep their spans.
  if (parts.length > 1 && (target as Element).getAttribute?.("data-component-type") === "TextBlock" &&
    parts.some(p => typeof p !== "string" && p.format === "unit_visitor") &&
    parts.every(p => typeof p === "string" || p.format === "unit_visitor" || p.format === "whole")) {
    target.textContent = asText(parts, resolver, config);
    (resolver as ScopedVars).at = 0;
    return target;
  }
  target.textContent = "";
  for (const part of parts) {
    if (typeof part === "string") target.appendChild(doc.createTextNode(part));
    else {
      const el = doc.createElement("span");
      el.setAttribute("data-lg-var", part.var);
      el.textContent = textValue(part, resolver, config);
      target.appendChild(el);
    }
  }
  (resolver as ScopedVars).at = 0;
  return target;
}
