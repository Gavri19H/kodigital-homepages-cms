import { INPUT_SEL } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { ACTION_UNIT, DYN_READY_GLOBAL, EVENT_DYN_VARS, EVENT_UNIT_CHOSEN } from "../../shared/actions";
import { L2_KEYS, type NumberLook, type Units } from "../shared/types";
import {
  convertNumbersInText, fromStored, startUnit, toStored, UNIT_CHOSEN_PREFIX, unitLabels, unitName, type Unit,
} from "../shared/units-math";

declare const window: Window & { __LG_DYN__: LgDynRuntime; [DYN_READY_GLOBAL]?: Record<string, unknown> };
type Component = LgComponentConfig & { dyn?: { [L2_KEYS.units]?: Units; [L2_KEYS.numberLook]?: NumberLook } };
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
  if (comp.type !== NUMBER || fields.has(comp)) return;
  const input = el.closest<HTMLInputElement>(INPUT_SEL) ?? el.querySelector<HTMLInputElement>(INPUT_SEL);
  if (!input) return;
  const big = comp.dyn?.[L2_KEYS.numberLook]?.look === "big" || themeBig(input);
  const units = comp.dyn?.[L2_KEYS.units];
  const field = comp.internal_field;
  if (units && field) mount(comp, input, units, field, big);
  else if (big) mark(input, "look", "big");
}

function mount(comp: Component, input: HTMLInputElement, units: Units, field: string, big: boolean): void {
  const key = comp.question_key ?? field;
  const labels = unitLabels(units);
  const runtime = window.__LG_DYN__;
  runtime.actions[ACTION_UNIT] = arg => {
    const { question_key, use } = arg as UnitRequest;
    use(chosen.get(question_key));
  };

  const box = element("span");
  const toggle = element("span");
  const row = element("span");
  box.className = "l2-number";
  if (big) mark(box, "look", "big");
  mark(toggle, "units");
  row.className = "l2-digits";
  box.append(toggle, row);
  input.after(box);
  input.style.display = "none";
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");

  let current: Unit;
  let proxies: HTMLInputElement[] = [];
  let lastEdit: { unit: Unit; stored: string; values: string[] } | undefined;
  const notify = (type: string) => input.dispatchEvent(new Event(type, { bubbles: true }));
  function refresh(): void {
    const stored = input.value;
    if (stored !== lastEdit?.stored) lastEdit = undefined;
    const parts = lastEdit?.unit === current ? lastEdit.values
      : stored.trim() && Number.isFinite(Number(stored)) ? fromStored(units, current, Number(stored)) : [];
    proxies.forEach((proxy, i) => { proxy.value = String(parts[i] ?? ""); });
  }
  function restore(): void {
    if (!input.value) input.value = String(engine.answers()[field] ?? comp.default_answer?.value ?? "");
    refresh();
  }
  row.addEventListener("input", () => {
    window.removeEventListener(EVENT_DYN_VARS, byCountry);
    const values = proxies.map(proxy => proxy.value);
    const stored = toStored(units, current, values.map(Number), Number(comp.props.step ?? 1), Number(comp.props.min ?? 0));
    input.value = values.some(Boolean) && Number.isFinite(stored) ? String(stored) : "";
    lastEdit = { unit: current, stored: input.value, values };
    notify("input");
  });
  const buttons = (["a", "b"] as const).map(unit => {
    const button = element("button");
    button.type = "button";
    mark(button, "unit", unit);
    button.textContent = labels[unit];
    button.addEventListener("click", () => {
      if (current === unit) return;
      window.removeEventListener(EVENT_DYN_VARS, byCountry);
      select(unit, true);
      notify("change");
    });
    toggle.append(button);
    return button;
  });

  // share: false = the start unit; true = the visitor's choice; null = country data.
  function select(unit: Unit, share: boolean | null = false): void {
    if (unit === current) return;
    current = unit;
    const label = labels[unit];
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.getAttribute("data-l2-unit") === unit)));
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
    if (share !== false) {
      for (const other of linked(field)) if (sameUnits(other.labels, labels)) other.apply(unit, share);
    }
  }
  function byCountry(): void {
    const country = runtime.vars(COUNTRY) || runtime.vars(VISITOR_COUNTRY) ||
      navigator.language.match(/^[a-z]+(?:-[a-z]{4})?-([a-z]{2})\b/i)?.[1];
    select(startUnit(units, country), null);
  }

  fields.set(comp, { refresh: restore, unit: () => current });
  const followed = units.follow ? members.get(units.follow) : undefined;
  members.set(field, {
    labels, follow: units.follow, unit: () => current,
    apply(unit, manual) {
      if (manual) window.removeEventListener(EVENT_DYN_VARS, byCountry);
      select(unit);
    },
  });
  if (followed && sameUnits(followed.labels, labels)) select(followed.unit());
  else if (units.start === "country") {
    window.addEventListener(EVENT_DYN_VARS, byCountry);
    byCountry();
  } else select(units.start);
  restore();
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
.l2-number{display:grid;justify-items:center;gap:.5em;font-size:calc(var(--lg-dyn-number-size,var(--lg-space-xxl))/3);color:var(--lg-dyn-role-text_primary,inherit)}
[hidden]+.l2-number{display:none}
.l2-digits{display:flex;align-items:baseline;justify-content:center;gap:.3em;max-width:100%;min-width:0}
.l2-digits input{min-width:0;max-width:8ch}
.lg-input[data-l2-look=big],[data-l2-look=big] .lg-input{font-size:var(--lg-dyn-number-size,var(--lg-space-xxl));font-weight:var(--lg-dyn-number-weight,inherit);text-align:center}
[data-l2-units]{display:inline-flex;border-radius:var(--lg-radius-full);background:var(--lg-dyn-role-surface_wash,var(--lg-primary-wash))}
[data-l2-unit]{border:0;border-radius:inherit;background:none;color:inherit;font:inherit;padding:.4em .9em;cursor:pointer}
[data-l2-unit][aria-pressed=true]{background:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)));color:var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card)))}
`;
