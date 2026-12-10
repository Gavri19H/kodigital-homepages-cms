import { CHOICE_SEL, INPUT_SEL, QUESTION_SEL, SECTION_SEL } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import type { answerRefNames } from "../../l1/answer-key";
import { indexQuestions } from "../../l1/client/resolve";
import { ACTION_UNIT, DYN_READY_GLOBAL, EVENT_DYN_VARS, EVENT_UNIT_CHOSEN } from "../../shared/actions";
import { CHOICE_UNITS_KEY, L2_KEYS, type ChoiceUnits, type NumberLook, type Units } from "../shared/types";
import {
  convertNumbersInText, fromStored, roundToStep, startUnit, toExact, UNIT_CHOSEN_PREFIX, UNIT_EXACT_PREFIX, unitLabels, unitName, type Unit,
} from "../shared/units-math";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime & { answerRefNames?: typeof answerRefNames };
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
};
type Component = LgComponentConfig & {
  dyn?: { [L2_KEYS.units]?: Units; [L2_KEYS.numberLook]?: NumberLook; [CHOICE_UNITS_KEY]?: ChoiceUnits };
};
type UnitRequest = { question_key: string; use(label: string | undefined): void };

const NUMBER = "NumberInputQuestion";
const COUNTRY = "ready:country";
const VISITOR_COUNTRY = "ready:visitor_country";
const fields = new WeakMap<Component, { refresh(): void; unit(): Unit }>();
const chosen = new Map<string, string>();
// Number questions that share one unit choice, by internal field.
type Member = { labels: Record<Unit, string>; follow?: string; unit(): Unit; apply(unit: Unit, manual: boolean | null): void };
const members = new Map<string, Member>();
let engine: LgDynEngineApi;

// Every mounted question linked to this one through "follow", in either direction.
function linked(field: string): Member[] {
  const seen = new Set([field]);
  const queue = [field];
  for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
    const next = [members.get(name)?.follow];
    members.forEach((member, other) => { if (member.follow === name) next.push(other); });
    for (const other of next) {
      if (other && !seen.has(other) && members.has(other)) { seen.add(other); queue.push(other); }
    }
  }
  seen.delete(field);
  return [...seen].map(name => members.get(name)!);
}

function sameUnits(a: Record<Unit, string>, b: Record<Unit, string>): boolean {
  return a.a === b.a && a.b === b.b;
}

function themeBig(el: HTMLElement): boolean {
  return getComputedStyle(el).getPropertyValue("--lg-dyn-number-look").trim() === "big";
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K) {
  return document.createElement(tag);
}

function mark(el: HTMLElement, name: string, value = ""): void {
  el.setAttribute("data-l2-" + name, value);
}

function emit(name: string, detail: object): void {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

function decorate(comp: Component, el: HTMLElement): void {
  if (fields.has(comp)) return;
  const choice = comp.dyn?.[CHOICE_UNITS_KEY];
  if (choice && comp.internal_field) return mountChoice(el, choice, comp, comp.internal_field);
  if (comp.type !== NUMBER) return;
  const input = el.closest<HTMLInputElement>(INPUT_SEL) ?? el.querySelector<HTMLInputElement>(INPUT_SEL);
  if (!input) return;
  const big = comp.dyn?.[L2_KEYS.numberLook]?.look === "big" || themeBig(input);
  const units = comp.dyn?.[L2_KEYS.units];
  const field = comp.internal_field;
  if (units && field) mount(comp, input, units, field, big);
  else if (big) mark(input, "look", "big");
}

function installTextLinkStyle(): void {
  const id = "lg-dyn-l2-unit-links";
  if (document.getElementById(id)) return;
  const style = element("style");
  style.id = id;
  style.textContent = `
[data-l2-units=text_links]{display:inline;white-space:nowrap;border-radius:0;background:none}
[data-l2-units=text_links] [data-l2-unit]{padding:.4em 0;background:none;color:inherit;text-decoration:underline}
[data-l2-units=text_links] [aria-pressed=true]{font-weight:700;color:var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary,currentColor)))}
`;
  document.head.append(style);
}

// The kg / lbs switch shared by number and choice questions. show(unit) redraws the
// question; clicked() runs after a visitor's own switch.
function unitSwitch(field: string, units: Units | ChoiceUnits, labels: Record<Unit, string>,
  show: (unit: Unit) => void, clicked?: () => void) {
  const runtime = window.__LG_DYN__;
  const toggle = units.switch_look === "hidden" ? null : element("span");
  const textLinks = units.switch_look === "text_links";
  if (toggle) mark(toggle, "units", textLinks ? "text_links" : "");
  if (textLinks) installTextLinkStyle();
  let current: Unit;
  const buttons = toggle ? (["a", "b"] as const).map(unit => {
    const button = element("button");
    button.type = "button";
    mark(button, "unit", unit);
    button.textContent = labels[unit];
    button.addEventListener("click", () => {
      if (current === unit) return;
      window.removeEventListener(EVENT_DYN_VARS, byCountry);
      select(unit, true);
      clicked?.();
    });
    if (textLinks && unit === "b") toggle.append(" · ");
    toggle.append(button);
    return button;
  }) : [];

  // share: false = the start unit; true = the visitor's choice; null = country data.
  function select(unit: Unit, share: boolean | null = false): void {
    if (unit === current) return;
    current = unit;
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.getAttribute("data-l2-unit") === unit)));
    show(unit);
    if (share !== false) {
      for (const other of linked(field)) if (sameUnits(other.labels, labels)) other.apply(unit, share);
    }
  }
  function byCountry(): void {
    const country = runtime.vars(COUNTRY) || runtime.vars(VISITOR_COUNTRY) ||
      navigator.language.match(/^[a-z]+(?:-[a-z]{4})?-([a-z]{2})\b/i)?.[1];
    select(startUnit(units, country), null);
  }
  // A question mounted later than this one can be followed: match it whenever this one shows.
  function sync(): void {
    const followed = units.follow ? members.get(units.follow) : undefined;
    if (followed && sameUnits(followed.labels, labels)) select(followed.unit());
  }

  const followed = units.follow ? members.get(units.follow) : undefined;
  members.set(field, {
    labels, follow: units.follow, unit: () => current,
    apply(unit, manual) {
      if (manual) window.removeEventListener(EVENT_DYN_VARS, byCountry);
      select(unit);
    },
  });
  return {
    toggle, sync, unit: () => current,
    // The visitor typed in the current unit: late country data no longer changes it.
    keep(): void { window.removeEventListener(EVENT_DYN_VARS, byCountry); },
    start(): void {
      if (followed && sameUnits(followed.labels, labels)) select(followed.unit());
      else if (units.start === "country") {
        window.addEventListener(EVENT_DYN_VARS, byCountry);
        byCountry();
      } else select(units.start);
    },
  };
}

function mount(comp: Component, input: HTMLInputElement, units: Units, field: string, big: boolean): void {
  const key = comp.question_key ?? field;
  const labels = unitLabels(units);
  const runtime = window.__LG_DYN__;
  runtime.actions[ACTION_UNIT] = arg => {
    const { question_key, use } = arg as UnitRequest;
    use(chosen.get(question_key));
  };

  const notify = (type: string) => input.dispatchEvent(new Event(type, { bubbles: true }));
  const control = unitSwitch(field, units, labels, show, () => notify("change"));
  const { toggle } = control;
  const box = element("span");
  const row = element("span");
  box.className = "l2-number";
  if (big) mark(box, "look", "big");
  row.className = "l2-digits";
  if (toggle) box.append(toggle);
  box.append(row);
  input.after(box);
  input.style.display = "none";
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");

  let proxies: HTMLInputElement[] = [];
  let lastEdit: { unit: Unit; stored: string; values: string[] } | undefined;
  function refresh(): void {
    const stored = input.value;
    if (stored !== lastEdit?.stored) lastEdit = undefined;
    const current = control.unit();
    const parts = lastEdit?.unit === current ? lastEdit.values
      : stored.trim() && Number.isFinite(Number(stored)) ? fromStored(units, current, Number(stored)) : [];
    proxies.forEach((proxy, i) => { proxy.value = String(parts[i] ?? ""); });
  }
  function restore(): void {
    if (!input.value) input.value = String(engine.answers()[field] ?? comp.default_answer?.value ?? "");
    refresh();
  }

  let exactIds: string[] | undefined;
  let precision: number | undefined;
  row.addEventListener("input", () => {
    control.keep();
    const values = proxies.map(proxy => proxy.value);
    const unit = control.unit();
    const exact = toExact(units, unit, values.map(Number));
    const stored = roundToStep(exact, Number(comp.props.step ?? 1), Number(comp.props.min ?? 0));
    input.value = values.some(Boolean) && Number.isFinite(stored) ? String(stored) : "";
    const edit = { unit, stored: input.value, values };
    lastEdit = edit;

    // Resolve every alias for this recorded field, including aliases from other sections.
    const refNames = runtime.answerRefNames;
    if (!exactIds && refNames) {
      const names = new Set([field]);
      const questions = indexQuestions(engine.config, component => {
        const aliases = refNames(component);
        for (const alias of aliases) names.add(alias);
        return aliases;
      });
      exactIds = [];
      for (const name of names) {
        const binding = questions.find(name);
        if (binding.field === field && !binding.secret) exactIds.push(UNIT_EXACT_PREFIX + name);
      }
      const expire = () => {
        if (precision === undefined) return;
        precision = undefined;
        emit(EVENT_DYN_VARS, { ids: exactIds });
      };
      // Plain controls can write the same rounded value. Unit controls publish their own precision.
      if (exactIds.length) engine.config.sections.forEach((section, i) => {
        const peers = engine.sectionEl?.(i)?.querySelectorAll<HTMLElement>(INPUT_SEL + "," + CHOICE_SEL);
        peers?.forEach(peer => {
          if (peer === input || peer.closest("[data-lg-field]")?.getAttribute("data-lg-field") !== field) return;
          const id = peer.closest(QUESTION_SEL)?.getAttribute("data-lg-question");
          const owner = section.components.find(part => part.question_id === id) as Component | undefined;
          if (owner?.dyn?.[L2_KEYS.units]) return;
          if (peer.hasAttribute("data-lg-input")) {
            peer.addEventListener("input", expire);
            peer.addEventListener("change", expire);
          } else if (peer.localName !== "option") peer.addEventListener("click", expire);
        });
      });
    }
    precision = input.value && Number.isFinite(exact) ? exact : undefined;
    function readExact(): number | undefined {
      // An independent write to the engine or the hidden input expires this edit's calculation value.
      if (edit !== lastEdit || input.value !== edit.stored || String(engine.answers()[field]) !== edit.stored) {
        precision = undefined;
      }
      return precision;
    }
    const ready = window[DYN_READY_GLOBAL] ??= {};
    for (const id of exactIds ?? []) {
      if (!input.value || !Number.isFinite(exact)) delete ready[id];
      else Object.defineProperty(ready, id, { enumerable: true, configurable: true, get: readExact });
    }
    notify("input");
    if (exactIds?.length) emit(EVENT_DYN_VARS, { ids: exactIds });
  });

  function show(unit: Unit): void {
    const label = labels[unit];
    const split = units.pair === "cm_ftin" && unit === "b";
    row.textContent = "";
    proxies = (split ? ["ft", "in"] : [label]).map(part => {
      const proxy = element("input");
      proxy.type = "number";
      proxy.step = "any";
      proxy.inputMode = "decimal";
      mark(proxy, "proxy", split ? part : "value");
      proxy.className = "lg-input";
      proxy.placeholder = input.placeholder;
      proxy.setAttribute("aria-label", `${input.getAttribute("aria-label") ?? key} (${part})`);
      // Commit the stored unit without reformatting the visitor's entry.
      proxy.addEventListener("blur", () => notify("change"));
      row.append(proxy, part);
      return proxy;
    });
    refresh();
    chosen.set(key, label);
    const id = "ready:unit_" + field;
    const named = UNIT_CHOSEN_PREFIX + field;
    const ready = window[DYN_READY_GLOBAL] ??= {};
    ready[id] = unit === "a" ? "base" : "alt";
    ready[named] = unitName(units, unit);
    emit(EVENT_UNIT_CHOSEN, { question_key: key, unit: label });
    emit(EVENT_DYN_VARS, { ids: [id, named] });
  }

  fields.set(comp, { refresh: restore, unit: control.unit });
  control.start();
  restore();
}

// Walk-fit 005: switching units relabels the choices while preserving their stored values.
const TITLE = ".lg-tscard-title,.lg-card-title,.lg-vlabel";
function mountChoice(el: HTMLElement, units: ChoiceUnits, comp: Component, field: string): void {
  const texts = Array.from(el.querySelectorAll<HTMLElement>(CHOICE_SEL)).flatMap(button => {
    const alt = units.labels[button.getAttribute("data-lg-choice")!];
    // Cards keep their text in a title box; a plain answer ends with its text.
    const node: Node | null | undefined = button.querySelector(TITLE)
      ?? Array.from(button.childNodes).reverse().find(child => child.nodeType === 3 && child.textContent!.trim());
    return alt !== undefined && node ? [{ node, alt, own: node.textContent! }] : [];
  });
  const control = unitSwitch(field, units, unitLabels(units), unit => {
    for (const { node, alt, own } of texts) node.textContent = unit === "b" ? alt : own;
  });
  // Later words for the answer (As words, lists, texts inserting it) read the question's
  // choice labels. A tap stores the labels of the unit on at that moment; it runs before
  // the engine's own click handler, which reads only the values.
  const own = comp.choices;
  const alt = own?.map(choice => {
    const label = units.labels[String(choice.value)];
    return label === undefined ? choice : { ...choice, label };
  });
  el.querySelectorAll(CHOICE_SEL).forEach(button => button.addEventListener("click", () => {
    comp.choices = control.unit() === "b" ? alt : own;
  }));
  if (control.toggle) {
    const wrap = element("div");
    mark(wrap, "choice-units");
    wrap.append(control.toggle);
    const headline = units.switch_place === "under_headline" ? el.closest(SECTION_SEL)?.querySelector(".lg-headline") : null;
    if (headline) headline.after(wrap);
    else el.before(wrap);
  }
  fields.set(comp, { refresh: control.sync, unit: control.unit });
  control.start();
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) { engine = api; },
  decorateComponent: decorate,
  screenEnter(_index, section, el) {
    for (const comp of section.components) fields.get(comp)?.refresh();
    // The registry decorates components with dynamic options individually.
    // A theme can also select the big look for a plain number on this screen.
    if (section.components.some(comp => comp.type === NUMBER) && themeBig(el)) {
      el.querySelectorAll<HTMLElement>('input[data-component-type="NumberInputQuestion"]:not([aria-hidden])')
        .forEach(input => mark(input, "look", "big"));
    }
  },
  formatText(text, comp: Component) {
    const units = comp?.dyn?.[L2_KEYS.units];
    if (units && fields.get(comp)?.unit() === "b") {
      const converted = convertNumbersInText(text, units, "b");
      if (converted !== text) return converted;
    }
  },
};

export const css = `
[data-l2-choice-units]{display:flex;justify-content:center;margin-bottom:var(--lg-space-md,1em)}
.l2-number{display:block;font-size:calc(var(--lg-dyn-number-size,var(--lg-space-xxl))/3);color:var(--lg-dyn-role-text_primary,inherit)}
[hidden]+.l2-number{display:none}
.l2-digits{display:flex;flex-wrap:wrap;align-items:baseline;gap:.3em;margin-block-start:.5em;min-width:0}
.l2-digits input{flex:1 1 0;min-width:0}
.l2-digits input:only-of-type{flex-basis:100%}
.lg-input[data-l2-look=big],[data-l2-look=big] .lg-input{font-size:var(--lg-dyn-number-size,var(--lg-space-xxl));font-weight:var(--lg-dyn-number-weight,inherit);text-align:center}
[data-l2-units]{display:inline-flex;border-radius:var(--lg-radius-full);background:var(--lg-dyn-ink-wash,var(--lg-dyn-role-surface_wash,var(--lg-primary-wash)))}
[data-l2-unit]{border:0;border-radius:inherit;background:none;color:var(--lg-dyn-ink-on-wash,inherit);font:inherit;padding:.4em .9em;cursor:pointer}
[data-l2-unit][aria-pressed=true]{background:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)));color:var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card))))}
`;
