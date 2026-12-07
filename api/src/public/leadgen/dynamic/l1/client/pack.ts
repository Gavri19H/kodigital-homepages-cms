import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { fillSpans, type VarSpan } from "../../shared/variables";

type Spans = Record<string, VarSpan>;
type VarsComponent = LgComponentConfig & { dyn?: { vars?: { spans: Spans } } };
type TextTemplate = { raw: string; spans: Spans };

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
const templates = new Map<Node, TextTemplate>();

function answerValue(ref: string): unknown {
  return ref.startsWith("answer:") ? runtime.vars(ref) : undefined;
}

function fill(target: Node, { raw, spans }: TextTemplate): void {
  const text = fillSpans(raw, spans, answerValue);
  if (target.textContent !== text) target.textContent = text;
}

function remember(target: Node, raw: string | null, spans: Spans): void {
  if (!raw?.includes("{{v:")) return;
  const template = { raw, spans };
  templates.set(target, template);
  fill(target, template);
}

function decorateText(el: Element, spans: Spans, raw?: string): void {
  if (el.children.length === 0) {
    remember(el, raw ?? el.textContent, spans);
    return;
  }
  // Badges and controls keep their markup. Nested components own their spans.
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      remember(child, child.textContent, spans);
    } else if (child instanceof Element && !child.hasAttribute("data-component-type") && !child.hasAttribute("data-lg-dyn")) {
      decorateText(child, spans);
    }
  }
}

function refill(): void {
  templates.forEach((template, target) => fill(target, template));
}

runtime.register("l1", {
  boot() {
    templates.clear();
  },
  decorateComponent(component: VarsComponent, el) {
    const spans = component.dyn?.vars?.spans;
    if (spans) decorateText(el, spans, typeof component.props?.text === "string" ? component.props.text : undefined);
  },
  formatText(text, component: VarsComponent) {
    const spans = component?.dyn?.vars?.spans;
    return spans ? fillSpans(text, spans, answerValue) : text;
  },
  answer: refill,
  screenEnter: refill,
});
