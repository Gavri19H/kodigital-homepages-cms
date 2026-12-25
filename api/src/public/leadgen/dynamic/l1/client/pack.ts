import { ANSWER_RULE_PREFIX, hasVisitRule, READY_RULE_PREFIX } from "../rule-refs";
import type { LgComponentConfig, LgPublicConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime, LgDynSection, VarScope } from "../../client/hooks";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEXT } from "../../shared/actions";
import { answerRefNames } from "../answer-key";
import { fillText, formatForRef, textValue, parseTextFragments, renderTextParts, type ScopedVars, type Spans, type TextParts, type TextValue } from "./fill";
import { createResolver, notifyVars, questionsFor, readAnswerField } from "./resolve";
import { changedAnswerKey, reapplyValueRules, usesVariableSettings } from "./rules";
import { timerDefinitions, timerStorage } from "./timers";

type VarsComponent = LgComponentConfig & { dyn_id?: string; dyn?: { vars?: { spans: Spans } } };
type VarsSection = LgDynSection & { dyn?: { vars_section?: { spans: Spans } } };
type TextTemplate = { parts: TextParts; tokens: TextValue[] };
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
const inlineText = /^(A|B|CODE|DEL|EM|I|INS|MARK|S|SMALL|SPAN|STRONG|SUB|SUP|U)$/;
const noSpans: Spans = {};
let config: LgPublicConfig | undefined;
let engine: LgDynEngineApi | undefined;
let base: VarScope | undefined;
let resolver: ReturnType<typeof createResolver> | undefined;
let hasTimers = false;
let hasVariables = false;
let hasVisitRules = false;
let clock: ReturnType<typeof setInterval> | undefined;

// Show rules on ready-made values follow a value that arrives or changes after the screen opened.
function reapplyVisitRules(): void {
  if (hasVisitRules && engine?.current) reapplyValueRules(engine, engine.current());
}

function decorateText(el: Element, spans: Spans, inSection: boolean, raw?: string): void {
  const rootText = !inSection && !el.children.length ? raw ?? el.textContent : el.textContent;
  if (templates.has(el) || !rootText?.includes("{{")) return;
  const boundaries = inSection ? sectionHosts : componentHosts;
  const targets: Node[] = [];
  const fragments: string[] = [];
  function collect(target: Node, text: string | null) {
    if (!text) return;
    targets.push(target);
    fragments.push(text);
  }
  function flush() {
    parseTextFragments(fragments, spans).forEach((parts, index) => {
      if (!parts) return;
      const container = renderTextParts(targets[index]!, parts, runtime.vars, config);
      const tokens = parts.filter((part): part is TextValue => typeof part !== "string");
      if (tokens.length) templates.set(container, { parts, tokens });
    });
    targets.length = fragments.length = 0;
  }
  function visit(element: Element) {
    if (!inSection && !element.children.length) {
      collect(element, element === el ? rootText : element.textContent);
      return;
    }
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) collect(child, child.textContent);
      else if (child instanceof Element) {
        if (boundaries.some(attr => child.hasAttribute(attr)) || templates.has(child)) {
          flush();
          continue;
        }
        const inline = inlineText.test(child.tagName);
        if (!inline) flush();
        visit(child);
        if (!inline) flush();
      }
    }
  }
  visit(el);
  flush();
}

// The span map a part or section saved under its own key.
function spansOf(holder: { dyn?: object } | undefined, key: "vars" | "vars_section"): Spans | undefined {
  const group = holder && holder.dyn && (holder.dyn as Record<string, { spans?: Spans } | undefined>)[key];
  return group && group.spans;
}

// Labels and helpers can sit outside the hydrated question. These are the
// same caption owners as the question visibility rule in runtime/render.ts.
function decorateCaptions(host: Element, spans: Spans): void {
  const box = host.closest(".lg-field-boxed");
  if (box) decorateText(box, spans, false);
  const field = box ?? host;
  let label = field.previousElementSibling;
  if (label?.hasAttribute("data-l2-choice-units")) label = label.previousElementSibling;
  if (label?.classList.contains("lg-label")) decorateText(label, spans, false);
  let helper = field.nextElementSibling;
  if (helper?.getAttribute("data-l2-toast") === "inline") helper = helper.nextElementSibling;
  while (helper?.classList.contains("lg-field-help")) {
    decorateText(helper, spans, false);
    helper = helper.nextElementSibling;
  }
}

function refill(): void {
  templates.forEach(({ parts }, target) => renderTextParts(target, parts, runtime.vars, config));
}

function refreshAnswer(key: string): void {
  if (!engine || !config || !hasVariables) return;
  if (engine.current) reapplyValueRules(engine, engine.current(), "answer");
  const questions = questionsFor(config);
  const changed = questions.find(key);
  const vars: ScopedVars = runtime.vars;
  templates.forEach(({ parts, tokens }, target) => {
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
        renderTextParts(target, parts, vars, config);
        break;
      }
      vars.at = target as Element;
      const text = textValue(span, vars, config);
      vars.at = 0;
      if (el.textContent !== text) el.textContent = text;
    }
  });
}

window.addEventListener?.(EVENT_DYN_VARS, event => {
  const key = changedAnswerKey(event);
  if (key !== undefined) refreshAnswer(key);
  else refill();
  if (key === undefined) reapplyVisitRules();
}, true);
runtime.register("l1", {
  boot(api) {
    engine = api;
    config = api.config;
    hasVariables = usesVariableSettings(config);
    base ??= runtime.vars;
    resolver = createResolver(api, base);
    runtime.vars = resolver;
    hasVisitRules = hasVisitRule(config.sections);
    if (clock !== undefined) clearInterval(clock);
    if (JSON.stringify(config.sections).includes(`"${READY_RULE_PREFIX}seconds_`)) clock = setInterval(reapplyVisitRules, 1000);
    hasTimers = timerDefinitions(config).length > 0;
    if (!hasTimers) timerStorage(Date.now);
    window[DYN_READY_GLOBAL] ??= {};
    window[GLOBAL_TEXT] = {
      fill: (text, spans) => fillText(text, spans, runtime.vars, config, hasVariables),
      format: (value, formatId, ref) => formatForRef(value, formatId, ref, runtime.vars, config),
    };
    refill();
    // The registry decorates every section immediately after this hook returns.
    void Promise.resolve().then(() => notifyVars([]));
  },
  decorateComponent(component: VarsComponent, el) {
    const spans = spansOf(component, "vars");
    const text = spans && component.props?.text;
    if (spans || hasVariables) decorateText(el, spans ?? noSpans, false, typeof text === "string" ? text : undefined);
  },
  decorateSection(section: VarsSection, el) {
    const spans = spansOf(section, "vars_section");
    if ((!hasVariables && !spans) || !el.textContent?.includes("{{")) return;
    // The existing section span map owns free text outside component boundaries,
    // including reachable captions beside a hydrated input.
    if (spans) decorateText(el, spans, true);
    // The registry only decorates parts carrying dyn. Plain parts still own
    // their text, while bound titles take their spans from the section.
    const byQuestion = new Map<string, VarsComponent>();
    const byDynamicId = new Map<string, VarsComponent>();
    for (const part of [...section.components, ...(section.lgGrids ?? [])] as VarsComponent[]) {
      if (part.dyn_id) byDynamicId.set(part.dyn_id, part);
      else byQuestion.set(part.question_id, part);
    }
    for (const host of Array.from(el.querySelectorAll("[data-question-id],[data-lg-dyn-id]"))) {
      const dynId = host.getAttribute("data-lg-dyn-id");
      const part = dynId ? byDynamicId.get(dynId) : byQuestion.get(host.getAttribute("data-question-id")!);
      if (!part) continue;
      if (host.hasAttribute("data-lg-question")) decorateCaptions(host, spansOf(part, "vars") ?? noSpans);
      const bound = (part.type === "QuestionHeadline" || part.type === "Subheadline") && typeof part.props?.text !== "string";
      if (bound && spans) decorateText(host, spans, false);
      else if (!part.dyn) decorateText(host, noSpans, false);
    }
    if (!spans) decorateText(el, noSpans, true);
  },
  formatText(text, component: VarsComponent) {
    const spans = spansOf(component, "vars");
    return spans || hasVariables ? fillText(text, spans ?? noSpans, runtime.vars, config, hasVariables) : text;
  },
  answer(key) {
    if (typeof window.dispatchEvent === "function") notifyVars(["answer:" + key]);
    else refreshAnswer(key);
  },
  ruleValue(field) {
    if (field.startsWith(READY_RULE_PREFIX)) return resolver?.("ready:" + field.slice(READY_RULE_PREFIX.length));
    if (field.startsWith(ANSWER_RULE_PREFIX)) return engine && readAnswerField(engine, field.slice(ANSWER_RULE_PREFIX.length));
    if (!hasTimers && /^dyn:l1:timer_.+_ended$/.test(field)) return false;
  },
  screenEnter() {
    resolver?.screenEnter();
    refill();
    reapplyVisitRules();
  },
});
