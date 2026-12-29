import { SECTION_SEL } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { ACTION_OPEN_POPUP, EVENT_DYN_VARS } from "../../shared/actions";
import { SPAN_TOKEN_RE } from "../../shared/variables";
import { splitLinked } from "../shared/linked-words";
import { L2_KEYS, type LinkedWords, type SpanMap, type TickBox } from "../shared/types";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type TickBoxSettings = TickBox & { look?: "switch" };
type Component = LgComponentConfig & { dyn?: {
  [L2_KEYS.tickBox]?: TickBoxSettings; [L2_KEYS.linkedWords]?: LinkedWords; vars?: { spans: SpanMap };
} };
type Links = LinkedWords["links"];
type Target = NonNullable<ReturnType<typeof splitLinked>[number]["link"]>;

function makeLink({ url, popup }: Target): HTMLElement {
  const link = document.createElement(url ? "a" : "button");
  link.setAttribute("data-l2-link", popup ?? "");
  if (url) {
    link.setAttribute("href", url);
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener");
  } else {
    link.setAttribute("type", "button");
  }
  link.addEventListener("click", event => {
    // Interactive children of a label have their own native activation.
    event.stopPropagation();
    if (popup) {
      event.preventDefault();
      window.__LG_DYN__.actions[ACTION_OPEN_POPUP]?.({ section: popup, via: "link" });
    }
  });
  return link;
}

function linkBoundary(text: Text): ChildNode {
  const parent = text.parentElement;
  // Move a fully selected variable with its markup, including at either end of a link.
  return parent?.hasAttribute("data-lg-var") && parent.childNodes.length === 1 ? parent : text;
}

function applyLinks(el: HTMLElement, links: Links): void {
  if (!links.length) return;
  type Run = { text: Text; start: number; end: number };
  const nodes: Run[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let content = "";
  for (let child = walker.nextNode(); child; child = walker.nextNode()) {
    const text = child as Text;
    if (!text.data || text.parentElement?.closest('[aria-hidden="true"]')) continue;
    const start = content.length;
    content += text.data;
    nodes.push({ text, start, end: content.length });
  }
  const stale = new Set(Array.from(el.querySelectorAll<HTMLElement>("[data-l2-link]")));
  const pending: { matched: Run[]; start: number; end: number; link: Target }[] = [];
  let start = 0;
  for (const part of splitLinked(content, links)) {
    const end = start + part.text.length;
    if (part.link) {
      const matched = nodes.filter(node => node.start < end && start < node.end);
      const first = matched[0];
      const last = matched[matched.length - 1];
      if (first && last) {
        const old = first.text.parentElement?.closest<HTMLElement>("[data-l2-link]");
        if (old && old.contains(last.text) && old.textContent === part.text &&
            old.getAttribute("href") === (part.link.url ?? null) &&
            old.getAttribute("data-l2-link") === (part.link.popup ?? "")) {
          stale.delete(old);
        } else {
          pending.push({ matched, start, end, link: part.link });
        }
      }
    }
    start = end;
  }
  // A variable can move a word or even change its destination while the
  // surrounding text stays the same. Only unwrap links that no longer match.
  for (const old of stale) old.replaceWith(...Array.from(old.childNodes));
  // Later insertions leave earlier text offsets intact.
  for (const match of pending.reverse()) {
    if (match.matched.some(node => node.text.parentElement?.closest("a,button"))) continue;
    const first = match.matched[0]!;
    const last = match.matched[match.matched.length - 1]!;
    const startOffset = match.start - first.start;
    const endOffset = match.end - last.start;
    // Split the end first so both offsets still refer to the original text.
    if (endOffset < last.text.data.length) last.text.splitText(endOffset);
    const head = startOffset ? first.text.splitText(startOffset) : first.text;
    const tail = first === last ? head : last.text;
    const range = document.createRange();
    range.setStartBefore(linkBoundary(head));
    range.setEndAfter(linkBoundary(tail));
    const link = makeLink(match.link);
    link.appendChild(range.extractContents());
    range.insertNode(link);
  }
}

type Question = { input: HTMLInputElement; field: string; config: TickBoxSettings; slot?: HTMLElement | null };
const questions = new Map<HTMLElement, Question>();
const textUpdates = new Map<HTMLElement, () => void>();
let engine: LgDynEngineApi;

function rememberText(el: HTMLElement, comp: Component, links: Links = [], raw?: string): void {
  const variableLabel = raw?.includes("{{v:");
  if (!variableLabel && !links.length) return;
  const variableWords = links.some(link => link.words.includes("{{v:"));
  const format = (text: string) => {
    const rendered = comp.dyn?.vars?.spans && window.__LG_DYN__.c("formatText", text, comp);
    return rendered ?? text.replace(SPAN_TOKEN_RE, "");
  };
  textUpdates.set(el, () => {
    if (variableLabel && raw !== undefined) {
      const value = format(raw);
      if (el.textContent !== value) el.textContent = value;
    }
    applyLinks(el, variableWords ? links.map(link =>
      link.words.includes("{{v:") ? { ...link, words: format(link.words) } : link) : links);
  });
}

function refreshTicks(report = false): boolean {
  if (!questions.size) return false;
  const answers = engine.answers();
  let blocked = false;
  for (const { input, field, config, slot } of questions.values()) {
    const value = answers[field];
    input.checked = value === undefined ? config.initial === true : value === true || value === "true";
    if (config.look === "switch") input.setAttribute("aria-checked", String(input.checked));
    const hold = config.must_tick && !input.checked && !input.closest("[hidden]");
    if (hold) blocked = true;
    if ((hold && report) || input.hasAttribute("aria-invalid")) {
      if (hold) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
      if (slot) {
        const message = hold ? config.must_tick_text || "Please tick the box to continue." : "";
        if (slot.textContent !== message) slot.textContent = message;
        slot.hidden = !hold;
      }
    }
  }
  // Continue can belong to a different visible section on the same page.
  document.querySelectorAll<HTMLElement>(SECTION_SEL + " [data-lg-continue]").forEach(button => {
    const wait = "data-l2-wait";
    const tokens = new Set(button.getAttribute(wait)?.match(/\S+/g));
    const hold = blocked && !button.closest("[hidden]");
    if (tokens.has("tick") === hold) return;
    if (hold) tokens.add("tick");
    else tokens.delete("tick");
    if (tokens.size) {
      button.setAttribute(wait, [...tokens].join(" "));
      button.setAttribute("aria-disabled", "true");
    } else {
      button.removeAttribute(wait);
      button.removeAttribute("aria-disabled");
    }
  });
  return blocked;
}

let watchingContinue = false;
function watchContinue(): void {
  if (watchingContinue) return;
  watchingContinue = true;
  const attempts = new WeakMap<Event, { button: Element; screen: number }>();
  document.addEventListener("click", event => {
    const button = event.target instanceof Element && event.target.closest("[data-lg-continue]");
    if (button && button.closest(SECTION_SEL) && !button.closest("[hidden]")) {
      attempts.set(event, { button, screen: engine.current() });
    }
  }, true);
  // Native validation clears the page's error slots and can return before
  // beforeNext. Report our field after the root click handler in that case.
  document.addEventListener("click", event => {
    const attempt = attempts.get(event);
    if (attempt && attempt.screen === engine.current() && !attempt.button.closest("[hidden]")) {
      refreshTicks(true);
    }
  });
}

let scheduled = false;
function afterRender(): void {
  if (scheduled || (!questions.size && !textUpdates.size)) return;
  scheduled = true;
  // Other packs may replace variable text and the engine still has to apply visibility.
  void Promise.resolve().then(() => {
    scheduled = false;
    textUpdates.forEach(update => update());
    refreshTicks();
  });
}
window.addEventListener?.(EVENT_DYN_VARS, afterRender);

function applySwitchLook(label: HTMLLabelElement, input: HTMLInputElement): void {
  label.setAttribute("data-l2-switch", "");
  input.setAttribute("role", "switch");
  input.setAttribute("aria-checked", String(input.checked));
  if (document.getElementById("lg-dyn-l2-switch")) return;
  const style = document.createElement("style");
  style.id = "lg-dyn-l2-switch";
  style.textContent = `
[data-l2-switch]{align-items:center}
[data-l2-switch] [data-l2-tick]{
  -webkit-appearance:none;appearance:none;display:inline-flex;align-items:center;box-sizing:border-box;
  inline-size:2.5em;block-size:1.5em;padding:.125em;border:.125em solid currentColor;border-radius:1em;background:transparent;cursor:pointer
}
[data-l2-switch] [data-l2-tick]::before{content:"";inline-size:1em;block-size:1em;border-radius:50%;background:currentColor}
[data-l2-switch] [data-l2-tick]:checked{background:var(--lg-dyn-role-brand_primary,var(--lg-primary))}
[data-l2-switch] [data-l2-tick]:checked::before{
  margin-inline-start:1em;background:var(--lg-dyn-ink-on-brand_primary,var(--lg-dyn-role-button_primary_text,var(--lg-card)))
}
[data-l2-switch] [data-l2-tick]:focus-visible{outline:2px solid currentColor;outline-offset:2px}
@media (prefers-reduced-motion:no-preference){
  [data-l2-switch] [data-l2-tick]::before{transition:margin-inline-start .15s ease}
}`;
  document.head.append(style);
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) { engine = api; },
  decorateComponent(comp: Component, el) {
    const links = comp.dyn?.[L2_KEYS.linkedWords]?.links;
    if (comp.type === "TextBlock" && links) {
      rememberText(el, comp, links);
      return;
    }
    const config = comp.dyn?.[L2_KEYS.tickBox];
    const field = comp.internal_field;
    if (comp.type !== "TwoButtonYesNo" || !config || !field || questions.has(el)) return;
    const yes = el.querySelector<HTMLButtonElement>('button[data-lg-choice="true"]');
    const no = el.querySelector<HTMLButtonElement>('button[data-lg-choice="false"]');
    if (!yes || !no) return;

    const label = document.createElement("label");
    label.className = "l2-tick-label";
    const input = document.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-l2-tick", "");
    if (config.look === "switch") applySwitchLook(label, input);
    const caption = document.createElement("span");
    const raw = typeof comp.props.yesLabel === "string" ? comp.props.yesLabel : "Yes";
    caption.textContent = raw;
    rememberText(caption, comp, links, raw);
    label.append(input, caption);
    // A height picked for the part: the row gets it, its box and words in the middle.
    if (el.hasAttribute("data-lg-height-shown") && yes.style.minHeight) {
      Object.assign(label.style, {
        minHeight: yes.style.minHeight, boxSizing: "border-box",
        display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", alignContent: "center",
      });
    }
    yes.before(label);
    yes.style.display = no.style.display = "none";
    el.removeAttribute("role");
    const slot = el.closest(SECTION_SEL)?.querySelector<HTMLElement>(`[data-lg-error-for="${CSS.escape(field)}"]`);
    slot?.classList.add("l2-tick-error");
    questions.set(el, { input, field, config, slot });
    if (config.must_tick) watchContinue();
    input.addEventListener("change", () => {
      (input.checked ? yes : no).click();
      // A pending move can consume the click before it records an answer.
      refreshTicks();
    });
    afterRender();
  },
  answer: afterRender,
  takenBack: afterRender,
  screenEnter: afterRender,
  screenLeave: afterRender,
  beforeNext() {
    if (refreshTicks(true)) return false;
  },
};

export const css = `
.l2-tick-label,.l2-tick-error{--lg-gc-start:1;--lg-gc-end:-1}
.l2-tick-label{display:flex;align-items:baseline;gap:.5em;cursor:pointer}
[data-l2-tick]{font:inherit;inline-size:1em;block-size:1em;flex:none;margin:0;color:inherit;accent-color:currentColor}
[data-l2-link]{font:inherit;color:var(--lg-dyn-role-brand_primary,var(--lg-primary));background:none;border:0;padding:0;text-decoration:underline;cursor:pointer}
`;
