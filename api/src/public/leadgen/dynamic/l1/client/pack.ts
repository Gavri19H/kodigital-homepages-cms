import type { LgComponentConfig, LgPublicConfig, LgSectionConfig } from "../../../runtime/state";
import type { LgDynRuntime, VarScope } from "../../client/hooks";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEXT } from "../../shared/actions";
import { fillText, formatForRef, renderInto, type Spans } from "./fill";
import { createResolver, notifyVars, setTimerSource } from "./resolve";
import { createRuleValue } from "./rules";
import { createTimers } from "./timers";

type VarsComponent = LgComponentConfig & { dyn?: { vars?: { spans: Spans } } };
type VarsSection = LgSectionConfig & { dyn?: { vars_section?: { spans: Spans } } };
type TextTemplate = { raw: string; spans: Spans };
declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [GLOBAL_TEXT]?: {
    fill(text: string, spans: Spans): string;
    format(value: unknown, formatId?: string, ref?: string): string;
  };
};
const runtime = window.__LG_DYN__;
const templates = new Map<Node, TextTemplate>();
const componentHosts = ["data-component-type", "data-lg-dyn"];
const sectionHosts = [...componentHosts, "data-question-id", "data-lg-question", "data-lg-node"];
let config: LgPublicConfig | undefined;
let base: VarScope | undefined;
let resolver: ReturnType<typeof createResolver> | undefined;
let timers: ReturnType<typeof createTimers> | undefined;

function visitorStorage(): Storage | undefined {
  try { return window.localStorage; } catch { return undefined; }
}

function remember(target: Node, raw: string | null, spans: Spans): void {
  if (!raw?.includes("{{v:")) return;
  const container = renderInto(target, raw, spans, runtime.vars, config);
  templates.set(container, { raw, spans });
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

function refill(): void {
  templates.forEach(({ raw, spans }, target) => renderInto(target, raw, spans, runtime.vars, config));
}

window.addEventListener?.(EVENT_DYN_VARS, refill, true);
runtime.register("l1", {
  boot(engine) {
    config = engine.config;
    base ??= runtime.vars;
    resolver = createResolver(engine, base);
    runtime.vars = resolver;
    timers = createTimers(engine, Date.now, visitorStorage());
    setTimerSource(timers.value);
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
    const spans = component.dyn?.vars?.spans;
    if (spans) decorateText(el, spans, false, typeof component.props?.text === "string" ? component.props.text : undefined);
  },
  decorateSection(section: VarsSection, el) {
    const spans = section.dyn?.vars_section?.spans;
    if (spans) decorateText(el, spans, true);
  },
  formatText(text, component: VarsComponent) {
    const spans = component?.dyn?.vars?.spans;
    return spans ? fillText(text, spans, runtime.vars, config) : text;
  },
  answer(key) {
    if (typeof window.dispatchEvent === "function") notifyVars(["answer:" + key]);
    else refill();
  },
  ruleValue: createRuleValue({ ended: id => timers?.ended(id) }),
  screenEnter(_index, section) {
    timers?.enter(section);
    resolver?.screenEnter();
    refill();
  },
});
