import { SECTION_SEL } from "../../../runtime/render";
import { flattenGridChildren, type LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { answerRefNames } from "../../l1/answer-key";
import {
  ACTION_SECRET, checkSecret, DEFAULT_MISMATCH_TEXT, defaultShortText, PENDING_SECRET_ATTR, resolveSecretRef, UNAVAILABLE_SECRET,
} from "../shared/secret-rules";
import { L2_KEYS, type HiddenTyping } from "../shared/types";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Component = LgComponentConfig & { dyn?: { [L2_KEYS.hidden]?: HiddenTyping; secret?: true } };
type SecretQuestion = {
  key?: string;
  names: string[];
  config: HiddenTyping;
  section: HTMLElement | null;
  slot?: HTMLElement | null;
  reveal?: HTMLButtonElement;
  value?: string;
};

const questions = new Map<HTMLInputElement, SecretQuestion>();
const byKey = new Map<string, SecretQuestion | undefined>();
const byId = new Map<string, SecretQuestion | undefined>();
const byField = new Map<string, SecretQuestion>();
const actions = window.__LG_DYN__.actions;
if (actions) actions[ACTION_SECRET] = arg => {
  const { ref, use } = arg as { ref: string; use(value: string | undefined): void };
  use(resolveSecretRef(ref, byKey, byField, byId)?.value);
};

function matchValue(question: SecretQuestion): string | undefined {
  const key = question.config.must_match;
  if (!key) return;
  // A question without its own key is named by its question id.
  const latest = byKey.get(key) ?? byId.get(key);
  if (!latest) return;
  if (latest.section === question.section) return latest.value ?? "";
  let visible: SecretQuestion | undefined;
  for (const [input, sibling] of questions) {
    if (!sibling.names.includes(key)) continue;
    if (sibling.section === question.section) return sibling.value ?? "";
    if (!input.closest("[hidden]") && (visible?.value === undefined || sibling === latest)) visible = sibling;
  }
  return visible ? visible.value ?? "" : latest.value;
}

function setError(input: HTMLInputElement, { slot }: SecretQuestion, message: string): void {
  if (slot) {
    if (slot.textContent !== message) slot.textContent = message;
    slot.hidden = !message;
  }
  if (message) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

const WAIT = "data-l2-wait";
function waitForSecret(button: HTMLElement, hold: boolean): void {
  const tokens = new Set(button.getAttribute(WAIT)?.match(/\S+/g));
  if (tokens.has("secret") === hold) return;
  if (hold) tokens.add("secret");
  else tokens.delete("secret");
  if (tokens.size) {
    button.setAttribute(WAIT, [...tokens].join(" "));
    button.setAttribute("aria-disabled", "true");
  } else {
    button.removeAttribute(WAIT);
    button.removeAttribute("aria-disabled");
  }
}

function refresh(report = false): boolean {
  if (!questions.size) return false;
  let blocked = false;
  for (const [input, question] of questions) {
    const { config } = question;
    const minLength = config.min_length ?? 1;
    const error = input.closest("[hidden]") ? null : checkSecret({
      value: question.value ?? "", minLength, matchValue: matchValue(question),
    });
    if (error) blocked = true;
    if (report || input.hasAttribute("aria-invalid")) {
      let message = "";
      if (error === "short") message = config.short_text || defaultShortText(minLength);
      if (error === "mismatch") message = config.mismatch_text || DEFAULT_MISMATCH_TEXT;
      setError(input, question, message);
    }
  }
  // A page can show several sections together, with its Continue in the last one.
  document.querySelectorAll<HTMLElement>(SECTION_SEL + " [data-lg-continue]").forEach(button =>
    waitForSecret(button, blocked && !button.closest("[hidden]")));
  return blocked;
}

let scheduled = false;
function afterVisibilityChange(): void {
  if (!questions.size || scheduled) return;
  scheduled = true;
  // The engine notifies packs before applying section, question and button visibility.
  void Promise.resolve().then(() => {
    scheduled = false;
    refresh();
  });
}

function setRevealed(input: HTMLInputElement, button: HTMLButtonElement | undefined, revealed: boolean): void {
  input.setAttribute("type", revealed ? "text" : "password");
  button?.setAttribute("aria-label", revealed ? "Hide password" : "Show password");
}

function addReveal(input: HTMLInputElement): HTMLButtonElement {
  const wrap = document.createElement("span");
  wrap.className = "l2-secret";
  if (input.style.width) {
    wrap.style.width = input.style.width;
    wrap.style.marginLeft = input.style.marginLeft;
    wrap.style.marginRight = input.style.marginRight;
    input.style.width = "100%";
  }
  const button = document.createElement("button");
  button.setAttribute("type", "button");
  button.setAttribute("data-l2-reveal", "");
  button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="l2-slash" d="m3 3 18 18"/></svg>';
  button.addEventListener("click", () => setRevealed(input, button, input.getAttribute("type") === "password"));
  input.after(wrap);
  wrap.append(input, button);
  return button;
}

export const hooks: Partial<LgDynHooks> = {
  boot({ config }) {
    // Reserve public names too: a private field may have the same spelling.
    for (const section of config.sections) {
      for (const part of flattenGridChildren(section.components)) {
        for (const name of answerRefNames(part)) {
          const map = name === part.question_key ? byKey : byId;
          if (!map.has(name)) map.set(name, undefined);
        }
      }
    }
  },
  decorateComponent(comp: Component, el) {
    const config: HiddenTyping | undefined = comp.dyn?.[L2_KEYS.hidden] ?? (comp.dyn?.secret === true ? {} : undefined);
    if (!config || comp.type !== "FreeTextQuestion") return;
    const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>("input");
    if (!input || questions.has(input)) return;
    input.removeAttribute("data-lg-input");
    if (el !== input) el.removeAttribute("data-lg-input");
    input.setAttribute("type", "password");
    input.setAttribute("autocomplete", "new-password");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("spellcheck", "false");
    const { question_key: key, internal_field: field } = comp;
    const names = answerRefNames(comp);
    const section = input.closest<HTMLElement>(SECTION_SEL);
    const question: SecretQuestion = {
      config, key, names, section,
      slot: field ? section?.querySelector<HTMLElement>(`[data-lg-error-for="${CSS.escape(field)}"]`) : null,
    };
    questions.set(input, question);
    // Aliases are unique within a section. Another variant can reuse them.
    const index = (entered: boolean) => {
      for (const name of names) {
        const map = name === key ? byKey : byId;
        if (entered || !map.get(name)) map.set(name, question);
      }
      if (field && (entered || !byField.has(field))) byField.set(field, question);
    };
    index(false);
    const capture = (event: Event) => {
      const value = input.value;
      event.stopPropagation();
      // A blur committing unchanged text does not supersede a newer edit.
      if (event.type === "input" || value !== (question.value ?? "")) {
        question.value = value;
        index(true);
      }
      refresh();
    };
    input.addEventListener("input", capture);
    input.addEventListener("change", capture);
    if (config.show_hide) {
      question.reveal = addReveal(input);
      setRevealed(input, question.reveal, false);
    }
    refresh();
    for (const host of [el, input]) {
      if (host.hasAttribute(PENDING_SECRET_ATTR)) {
        if (host.getAttribute(PENDING_SECRET_ATTR) === UNAVAILABLE_SECRET) host.removeAttribute("inert");
        host.style.removeProperty("visibility");
        host.removeAttribute(PENDING_SECRET_ATTR);
      }
    }
  },
  screenEnter: afterVisibilityChange,
  answer: afterVisibilityChange,
  screenLeave(index) {
    for (const [input, question] of questions) {
      if (question.section?.getAttribute("data-lg-index") !== String(index)) continue;
      setRevealed(input, question.reveal, false);
      setError(input, question, "");
    }
    afterVisibilityChange();
  },
  beforeNext() {
    if (refresh(true)) return false;
  },
};

export const css = `
.l2-secret{display:block;position:relative}
.l2-secret>.lg-input{padding-inline-end:2.75rem}
[data-l2-reveal]{position:absolute;inset-block:0;inset-inline-end:0;width:2.75rem;padding:0;display:grid;place-items:center;background:none;border:0;color:var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,inherit));cursor:pointer}
input[hidden]+[data-l2-reveal],input[type=password]+[data-l2-reveal] .l2-slash{display:none}
`;
