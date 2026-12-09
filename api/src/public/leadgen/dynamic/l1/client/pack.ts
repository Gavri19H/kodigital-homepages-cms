import type { LgComponentConfig, LgPublicConfig, LgSectionConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime, VarScope } from "../../client/hooks";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEXT } from "../../shared/actions";
import { SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import { answerRefNames } from "../answer-key";
import { ownValue } from "../formats";
import { fillText, formatForRef, formatRef, renderInto, type ScopedVars, type Spans } from "./fill";
import { createResolver, notifyVars, questionsFor } from "./resolve";
import { changedAnswerKey, reapplyValueRules, usesVariableSettings } from "./rules";
import { timerDefinitions, timerStorage } from "./timers";

type VarsComponent = LgComponentConfig & { dyn?: { vars?: { spans: Spans } } };
type VarsSection = LgSectionConfig & { dyn?: { vars_section?: { spans: Spans } } };
type TextTemplate = { raw: string; spans: Spans; tokens: VarSpan[] };
declare const window: Window & {
  __LG_DYN__: LgDynRuntime & { answerRefNames: typeof answerRefNames };
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [GLOBAL_TEXT]?: {
    fill(text: string, spans: Spans): string;
    format(value: unknown, formatId?: string, ref?: string): string;
  };
};
const runtime = window.__LG_DYN__;
// Connector emitters use the same names without bundling a second SHA-1.
runtime.answerRefNames = answerRefNames;
const templates = new Map<Node, TextTemplate>();
const componentHosts = ["data-component-type", "data-lg-dyn"];
const sectionHosts = [...componentHosts, "data-question-id", "data-lg-question", "data-lg-node"];
let config: LgPublicConfig | undefined;
let engine: LgDynEngineApi | undefined;
let base: VarScope | undefined;
let resolver: ReturnType<typeof createResolver> | undefined;
let hasTimers = false;
let hasVariables = false;

function remember(target: Node, raw: string | null, spans: Spans): void {
  if (!raw?.includes("{{v:")) return;
  const container = renderInto(target, raw, spans, runtime.vars, config);
  const tokens: VarSpan[] = [];
  const pattern = new RegExp(SPAN_TOKEN_RE);
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw))) {
    const span = ownValue(spans, match[1]!);
    if (span) tokens.push(span);
  }
  templates.set(container, { raw, spans, tokens });
}

function decorateText(el: Element, spans: Spans, inSection: boolean, raw?: string): void {
  if (templates.has(el)) return;
  if (!inSection && el.children.length === 0) {
    remember(el, raw ?? el.textContent, spans);
    return;
  }
  const boundaries = inSection ? sectionHosts : componentHosts;
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      remember(child, child.textContent, spans);
    } else if (child instanceof Element && !boundaries.some(attr => child.hasAttribute(attr))) {
      decorateText(child, spans, inSection);
    }
  }
}

// The span map a part or section saved under its own key.
function spansOf(holder: { dyn?: object } | undefined, key: "vars" | "vars_section"): Spans | undefined {
  const group = holder && holder.dyn && (holder.dyn as Record<string, { spans?: Spans } | undefined>)[key];
  return group && group.spans;
}

function refill(): void {
  templates.forEach(({ raw, spans }, target) => renderInto(target, raw, spans, runtime.vars, config));
}

function refreshAnswer(key: string): void {
  if (!engine || !config || !hasVariables) return;
  if (engine.current) reapplyValueRules(engine, engine.current(), "answer");
  const questions = questionsFor(config);
  const changed = questions.find(key);
  const vars: ScopedVars = runtime.vars;
  templates.forEach(({ raw, spans, tokens }, target) => {
    let elements: NodeListOf<Element> | undefined;
    for (const [index, span] of tokens.entries()) {
      const ref = span.var;
      if (ref.startsWith("answer:")) {
        const source = questions.find(ref.slice(7));
        // A keyless question reports its field. A multi-field question can
        // report one key for several inputs, including its picked first field.
        if (source.field !== key && source.field !== changed.field &&
          !(source.component && source.component === changed.component)) continue;
      } else if (ref !== "ready:questions_answered" && !ref.startsWith("calc:")) continue;
      elements ??= (target as Element).querySelectorAll?.("[data-lg-var]");
      const el = elements?.[index];
      if (!el) {
        renderInto(target, raw, spans, vars, config);
        break;
      }
      vars.at = target as Element;
      const text = formatRef(ref, span.format, vars, config);
      vars.at = 0;
      if (el.textContent !== text) el.textContent = text;
    }
  });
}

window.addEventListener?.(EVENT_DYN_VARS, event => {
  const key = changedAnswerKey(event);
  if (key !== undefined) refreshAnswer(key);
  else refill();
}, true);
runtime.register("l1", {
  boot(api) {
    engine = api;
    config = api.config;
    hasVariables = usesVariableSettings(config);
    base ??= runtime.vars;
    resolver = createResolver(api, base);
    runtime.vars = resolver;
    hasTimers = timerDefinitions(config).length > 0;
    if (!hasTimers) timerStorage(Date.now);
    window[DYN_READY_GLOBAL] ??= {};
    window[GLOBAL_TEXT] = {
      fill: (text, spans) => fillText(text, spans, runtime.vars, config),
      format: (value, formatId, ref) => formatForRef(value, formatId, ref, runtime.vars, config),
    };
    refill();
    // The registry decorates every section immediately after this hook returns.
    void Promise.resolve().then(() => notifyVars([]));
  },
  decorateComponent(component: VarsComponent, el) {
    const spans = spansOf(component, "vars");
    const text = component.props && component.props.text;
    if (spans) decorateText(el, spans, false, typeof text === "string" ? text : undefined);
  },
  decorateSection(section: VarsSection, el) {
    const spans = spansOf(section, "vars_section");
    if (!spans) return;
    decorateText(el, spans, true);
    // Bound titles render the section column. An unbound title owns props.text
    // and is filled by decorateComponent with its own span map.
    for (const part of section.components) {
      if ((part.type === "QuestionHeadline" || part.type === "Subheadline") && typeof part.props?.text !== "string") {
        const title = el.querySelector(`[data-question-id="${CSS.escape(part.question_id)}"]`);
        if (title) decorateText(title, spans, false);
      }
    }
  },
  formatText(text, component: VarsComponent) {
    const spans = spansOf(component, "vars");
    return spans ? fillText(text, spans, runtime.vars, config) : text;
  },
  answer(key) {
    if (typeof window.dispatchEvent === "function") notifyVars(["answer:" + key]);
    else refreshAnswer(key);
  },
  ruleValue(field) {
    if (!hasTimers && /^dyn:l1:timer_.+_ended$/.test(field)) return false;
  },
  screenEnter() {
    resolver?.screenEnter();
    refill();
  },
});
