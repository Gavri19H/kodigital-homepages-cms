import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import type { ChoiceUnits } from "../shared/types";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Part = LgComponentConfig & { dyn?: {
  after_answer?: unknown; choice_units?: ChoiceUnits; vars?: { spans?: unknown };
} };
const scope = "data-lg-exact";

// L2 rebuilds the digits on switch, including changes from a linked field
// or a country lookup. Leave labels already wrapped by field appearance alone.
function labelDigits(row: Element) {
  function wrap() {
    for (const child of Array.from(row.childNodes)) {
      if (child.nodeType !== Node.TEXT_NODE) continue;
      const label = document.createElement("span");
      label.className = "l2-unit-label";
      row.replaceChild(label, child);
      label.append(child);
    }
  }
  wrap();
  new MutationObserver(wrap).observe(row, { childList: true });
}

// L2 inserts each switch immediately after the headline, in reverse
// question order. Count unstyled switches too, so the scopes stay local.
const switches = new Map<Element, HTMLElement[]>();
function choiceSwitch(el: HTMLElement, units: ChoiceUnits) {
  const headline = units.switch_place === "under_headline" && el.closest("[data-lg-section]")?.querySelector(".lg-headline");
  function mark(wrap: Element | null, owner: HTMLElement) {
    const marker = owner.getAttribute(scope);
    if (marker && wrap?.matches("[data-l2-choice-units]")) {
      wrap.querySelector("[data-l2-units]")?.setAttribute(scope, marker);
    }
  }
  if (!headline) {
    queueMicrotask(() => mark(el.previousElementSibling, el));
    return;
  }
  const pending = switches.get(headline);
  if (pending) {
    pending.push(el);
    return;
  }
  const owners = [el];
  switches.set(headline, owners);
  queueMicrotask(() => {
    switches.delete(headline);
    let wrap = headline.nextElementSibling;
    for (const owner of owners.reverse()) {
      mark(wrap, owner);
      wrap = wrap?.nextElementSibling ?? null;
    }
  });
}

// L2 formats each message with a copy of the question and its original
// props. Use that identity even for grids without an answer key. P11 may
// clone the live region before or after this hook's microtask.
const sources = new WeakMap<Part["props"], HTMLElement>();
function styleToast(id: string, marker: string | null) {
  document.querySelectorAll("[data-l2-toast]:not([data-l2-toast-leaving])").forEach(toast => {
    if (toast.hasAttribute("data-r6-toast") && toast.getAttribute("data-r6-toast") !== id) return;
    if (!marker) {
      toast.removeAttribute(scope);
      return;
    }
    toast.setAttribute(scope, marker);
    if (toast.firstChild?.nodeType === Node.TEXT_NODE) {
      const copy = document.createElement("span");
      copy.setAttribute("data-lg-toast-text", "");
      copy.append(toast.firstChild);
      toast.append(copy);
    }
  });
}

window.__LG_DYN__.register("l2-exact", {
  decorateComponent(comp: Part, el) {
    if (comp.dyn?.after_answer) sources.set(comp.props, el);
    const units = comp.dyn?.choice_units;
    if (units && comp.internal_field && units.switch_look !== "hidden") choiceSwitch(el, units);
    if (!el.hasAttribute("data-lg-unit-label")) return;
    // Let all the unit controls mount, regardless of pack registration order.
    queueMicrotask(() => {
      const row = el.nextElementSibling?.querySelector(".l2-digits");
      if (row) labelDigits(row);
    });
  },
  formatText(_text, context: Part): undefined {
    if (!context.dyn?.vars?.spans || context.dyn.after_answer) return;
    const el = sources.get(context.props);
    if (!el) return;
    const marker = el.hasAttribute("data-lg-exact-toast") ? el.getAttribute(scope) : null;
    queueMicrotask(() => styleToast(context.question_id, marker));
  },
});
