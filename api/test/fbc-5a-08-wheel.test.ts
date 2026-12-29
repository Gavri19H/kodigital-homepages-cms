import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderDropdownQuestion, renderSearchableDropdownQuestion, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const dropdowns = ["DropdownQuestion", "SearchableDropdownQuestion"] as const;
type Dropdown = typeof dropdowns[number];
const wheelLook = { dropdown_look: "scroll_wheel" };
const group = () => dynOptionGroups().find(g => g.key === "choice_look")!;
const design = getFunnelDesign();
const choices = [
  { label: "Alabama", value: "AL", analytics_id: "alabama" },
  { label: "New York", value: "NY", analytics_id: "new_york" },
  { label: "Oregon & coast", value: "OR", analytics_id: "oregon" },
];
function question(type: Dropdown, look?: object): LeadgenComponentNode {
  return { type, question_id: "q_state", question_key: "state", internal_field: "home_state", choices,
    props: { label: "Choose your state", placeholder: "Select a state", ...(look && { dyn: { choice_look: look } }) } };
}
const config = (part: PublicSectionComponent) => ({ sections: [{ components: [part] }] }) as LeadgenPublicConfig;
const { hooks, css } = await vi.importActual<{
  hooks: {
    boot?(api: { answers(): Record<string, string> }): void;
    decorateComponent(part: PublicSectionComponent, host: MiniNode): void;
  };
  css: string;
}>("../src/public/leadgen/dynamic/l2/client/choice-look");
const { lgSearch } = await vi.importActual<{ lgSearch(box: MiniNode): void }>("../src/public/leadgen/runtime/vehicle");
const { applySelectionClasses } = await vi.importActual<{ applySelectionClasses(el: MiniNode, value: string): void }>(
  "../src/public/leadgen/runtime/render",
);

beforeAll(() => registerDynamicLanes([l2]));
afterAll(__resetDynamicRegistryForTests);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it.each(dropdowns)("projects the wheel and stamps the real %s hydration host", type => {
  const node = question(type, wheelLook);
  expect(group().forTypes).toContain(type);
  expect(group().validate(wheelLook, node)).toEqual([]);
  expect(group().project(wheelLook, node)).toEqual(wheelLook);
  expect(group().serverAttrs!(wheelLook, node)).toEqual({ "data-l2-wheel": "" });
  const part = projectSectionComponents([node])[0]!;
  expect(part.dyn?.choice_look).toEqual(wheelLook);
  expect(packsFor(config(part)).first).toContain("l2-choice");
  const html = renderSectionComponents([node], design);
  expect(miniDocument(html).querySelector("[data-component-type]")!.hasAttribute("data-l2-wheel")).toBe(true);
});

it.each([
  ...dropdowns.map(type => ({ type, props: { choice_source: "vehicle", vehicle_asks: "make" }, value: "scroll_wheel" })),
  { type: "ButtonAnswerGroup", props: {}, value: "scroll_wheel" },
  { type: "DropdownQuestion", props: {}, value: "box_with_arrow" },
  { type: "SearchableDropdownQuestion", props: {}, value: "closed_box" },
])("refuses $value for $type with $props and keeps other valid settings", ({ type, props, value }) => {
  const node = { type, props };
  const raw = { label: "hidden", dropdown_look: value };
  expect(group().validate(raw, node)).toEqual([{ path: "dropdown_look", code: "invalid_choice_look", message: expect.stringMatching(/\S/) }]);
  expect(group().project(raw, node)).toEqual({ label: "hidden" });
  expect(group().serverAttrs!(raw, node)).toEqual({ "data-l2-label": "hidden" });
  expect(group().project({ dropdown_look: value }, node)).toBeUndefined();
});

// Give mini-dom the select and geometry APIs used by the real search and wheel.
// Three 44px rows fit in the viewport, with one row of space at either end.
class WheelNode extends MiniNode {
  scrollTop = 0;
  get clientHeight() { return this.getAttribute("role") === "listbox" ? 132 : 44; }
  get offsetHeight() { return this.clientHeight; }
  get offsetTop() { return ((this.parentNode?.children.indexOf(this) ?? 0) + 1) * 44; }
  get options() { return this.querySelectorAll("option"); }
  set length(n: number) { this.options.slice(n).forEach(o => this.removeChild(o)); }
  add(option: MiniNode) { this.appendChild(option); }
  before(el: MiniNode) { this.insertSibling(el, 0); }
  after(el: MiniNode) { this.insertSibling(el, 1); }
  private insertSibling(el: MiniNode, offset: number) {
    const parent = this.parentNode!;
    el.parentNode?.removeChild(el);
    parent.childNodes.splice(parent.childNodes.indexOf(this) + offset, 0, el);
    el.parentNode = parent;
  }
  override remove() { this.parentNode?.removeChild(this); }
  dispatchEvent(event: Event) {
    expect(event.bubbles).toBe(true);
    this.fire(event.type);
    return true;
  }
}

function visit(node: LeadgenComponentNode, width = 390, answers: Record<string, string> = {}, scrollend = true) {
  const render = node.type === "DropdownQuestion" ? renderDropdownQuestion : renderSearchableDropdownQuestion;
  const doc = miniDocument(`<head></head><body><section>${render(node, design)}</section></body>`);
  for (const el of doc.root.all()) Object.setPrototypeOf(el, WheelNode.prototype);
  doc.createElement = tag => {
    const el = new WheelNode(tag);
    if (scrollend) Object.assign(el, { onscrollend: null });
    return el;
  };
  const host = doc.querySelector("[data-lg-question]")!;
  const select = doc.querySelector("select")! as WheelNode;
  for (const option of select.options) {
    option.disabled = option.hasAttribute("disabled");
    option.text = option.textContent;
  }
  const mediaChanges = new Set<() => void>();
  vi.stubGlobal("window", { setTimeout, clearTimeout, matchMedia: (query: string) => ({
    get matches() { return width <= Number(/max-width:\s*(\d+)px/.exec(query)?.[1]); },
    addEventListener: (_name: string, fn: () => void) => mediaChanges.add(fn),
  }) });
  type Mutation = { type: string; target: MiniNode; attributeName: string | null };
  type Observe = { childList?: boolean; subtree?: boolean; attributes?: boolean; attributeFilter?: string[] };
  const observers = new Set<(mutation: Mutation) => void>();
  vi.stubGlobal("MutationObserver", class {
    constructor(private deliver: (records: Mutation[]) => void) {}
    private send?: (mutation: Mutation) => void;
    observe(root: MiniNode, options: Observe) {
      this.send = m => {
        if (root !== m.target && !(options.subtree && root.all().includes(m.target))) return;
        if (m.attributeName ? options.attributes && (!options.attributeFilter || options.attributeFilter.includes(m.attributeName)) : options.childList) {
          this.deliver([m]);
        }
      };
      observers.add(this.send);
    }
    disconnect() { if (this.send) observers.delete(this.send); }
  });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("Element", MiniNode);
  const events: string[] = [];
  doc.addEventListener("change", e => {
    expect(e.target).toBe(select);
    answers.home_state = select.value;
    events.push(select.value);
  });
  doc.addEventListener("input", e => {
    expect(e.target.hasAttribute("data-lg-dropdown-search")).toBe(true);
    lgSearch(e.target);
  });
  const before = doc.body!.innerHTML;
  const [part] = projectSectionComponents([node]);
  const decorate = () => hooks.decorateComponent(part!, host);
  hooks.boot?.({ answers: () => answers });
  decorate();
  const wheel = () => doc.querySelector('[role="listbox"]') as WheelNode | null;
  const rows = () => wheel()!.querySelectorAll('[role="option"]');
  function resize(px: number) { width = px; mediaChanges.forEach(fn => fn()); }
  // mini-dom delivers these after the real engine has mutated the real select.
  function notify(target: MiniNode, attr: string | null) {
    observers.forEach(fn => fn({ type: attr ? "attributes" : "childList", target, attributeName: attr }));
  }
  return { doc, host, select, wheel, rows, events, before, resize, answers, decorate, notify };
}

it.each(dropdowns)("leaves %s byte-identical without the wheel setting", type => {
  const plain = question(type);
  expect(usesDynamic(config(projectSectionComponents([plain])[0]!))).toBe(false);
  expect(packsFor(config(projectSectionComponents([plain])[0]!))).toEqual({ first: [], later: [] });
  const existing = { label: "hidden" };
  expect(group().validate(existing, plain)).toEqual([]);
  expect(JSON.stringify(group().project(existing, plain))).toBe('{"label":"hidden"}');
  expect(JSON.stringify(group().serverAttrs!(existing, plain))).toBe('{"data-l2-label":"hidden"}');
  const view = visit(plain);
  expect(view.doc.body!.innerHTML).toBe(view.before);
  expect(view.doc.head!.innerHTML).toBe("");
  expect(css).not.toMatch(/l2-wheel|scroll-snap/);
  const labelled = visit(question(type, existing));
  expect(labelled.doc.body!.innerHTML.replace(' data-l2-label="hidden"', "")).toBe(labelled.before);
  expect(labelled.doc.head!.innerHTML).toBe("");
});

it.each([true, false])("records one native bubbling change after scrolling settles (scrollend %s)", scrollend => {
  vi.useFakeTimers();
  const view = visit(question("DropdownQuestion", wheelLook), 390, {}, scrollend);
  view.decorate();
  expect(view.host.hasAttribute("data-l2-wheel")).toBe(true);
  expect(view.doc.querySelectorAll('[role="listbox"]')).toHaveLength(1);
  const wheel = view.wheel()!;
  expect(wheel.getAttribute("tabindex")).toBe("0");
  expect(view.select.getAttribute("tabindex")).toBe("-1");
  expect(view.select.getAttribute("aria-hidden")).toBe("true");
  expect(wheel.getAttribute("aria-label")).toBe("Choose your state");
  expect(view.rows().map(el => el.textContent)).toEqual(choices.map(c => c.label));
  expect(wheel.querySelector("[data-lg-choice],[data-lg-input]")).toBeNull();
  expect(view.doc.querySelectorAll("[data-lg-input]")).toEqual([view.select]);
  expect(view.doc.head!.textContent).toMatch(/scroll-snap-type:\s*y mandatory/);
  expect(view.doc.head!.textContent).toMatch(/scroll-snap-align:\s*center/);
  expect(view.select.value).toBe("");
  expect(view.rows().map(el => el.getAttribute("aria-selected"))).toEqual(["false", "false", "false"]);
  const finger = { target: wheel, touches: [{}] };
  if (!scrollend) wheel.fire("touchstart", finger);
  wheel.scrollTop = 44;
  wheel.fire("scroll");
  vi.advanceTimersByTime(300);
  expect(view.events).toEqual([]);
  wheel.scrollTop = 88;
  wheel.fire("scroll");
  expect(view.events).toEqual([]);
  if (scrollend) wheel.fire("scrollend");
  else { finger.touches.length = 0; wheel.fire("touchend", finger); }
  vi.runAllTimers();
  expect(view.select.value).toBe("OR");
  expect(view.events).toEqual(["OR"]);
  expect(view.rows().map(el => el.getAttribute("aria-selected"))).toEqual(["false", "false", "true"]);
  expect(view.doc.getElementById(wheel.getAttribute("aria-activedescendant")!)).toBe(view.rows()[2]);
  view.rows()[2]!.click();
  wheel.fire("scrollend");
  expect(view.events).toEqual(["OR"]);
});

it("centres a restored answer without recording it and keeps keyboard and tapped picks in sync", () => {
  const view = visit(question("DropdownQuestion", wheelLook), 390, { home_state: "NY" });
  const wheel = view.wheel()!;
  expect(wheel.scrollTop).toBe(44);
  expect(view.select.value).toBe("NY");
  expect(view.rows()[1]!.getAttribute("aria-selected")).toBe("true");
  expect(view.events).toEqual([]);
  expect(wheel.fire("keydown", { key: "ArrowDown" }).defaultPrevented).toBe(true);
  expect(view.select.value).toBe("OR");
  expect(wheel.scrollTop).toBe(88);
  wheel.fire("keydown", { key: "ArrowUp" });
  view.rows()[0]!.click();
  expect(view.events).toEqual(["OR", "NY", "AL"]);
  view.answers.home_state = "OR";
  applySelectionClasses(view.host, "OR");
  view.notify(view.select.options[3]!, "aria-checked");
  expect(wheel.scrollTop).toBe(88);
  expect(view.select.value).toBe("OR");
  expect(view.events).toHaveLength(3);
  applySelectionClasses(view.host, "OR");
  view.rows()[1]!.click();
  view.notify(view.select.options[3]!, "aria-checked");
  expect(view.select.value).toBe("NY");
  expect(wheel.scrollTop).toBe(44);
  expect(view.events).toHaveLength(4);
  view.select.setAttribute("aria-invalid", "true");
  view.notify(view.select, "aria-invalid");
  expect(wheel.getAttribute("aria-invalid")).toBe("true");
});

it("mirrors the options kept by the real searchable dropdown filter, including its current pick", () => {
  const view = visit(question("SearchableDropdownQuestion", wheelLook));
  expect(view.host.hasAttribute("data-l2-wheel")).toBe(true);
  const search = view.doc.querySelector("[data-lg-dropdown-search]")!;
  function filter(query: string) { search.value = query; search.fire("input"); view.notify(view.select, null); }
  filter("missing");
  expect(view.rows()).toEqual([]);
  filter("OREGON");
  expect(view.rows().map(row => row.textContent)).toEqual(["Oregon & coast"]);
  expect(view.select.value).toBe("");
  expect(view.events).toEqual([]);
  view.rows()[0]!.click();
  filter("new");
  expect(view.rows().map(row => row.textContent)).toEqual(["New York", "Oregon & coast"]);
  expect(view.wheel()!.scrollTop).toBe(44);
  filter("");
  expect(view.wheel()!.scrollTop).toBe(88);
  expect(view.events).toEqual(["OR"]);
});

it.each(dropdowns)("keeps the native %s at 1280px and through a round trip across the breakpoint", type => {
  const view = visit(question(type, wheelLook), 1280);
  expect(view.wheel()).toBeNull();
  expect(view.doc.body!.innerHTML.replace(' data-l2-wheel=""', "")).toBe(view.before);
  view.select.value = "NY";
  view.select.fire("change");
  view.resize(480);
  expect(view.wheel()!.scrollTop).toBe(44);
  view.rows()[2]!.click();
  view.resize(481);
  expect(view.wheel()).toBeNull();
  expect(view.doc.querySelector("[data-lg-input]")).toBe(view.select);
  expect(view.select.hasAttribute("aria-hidden")).toBe(false);
  expect(view.select.hasAttribute("tabindex")).toBe(false);
  expect(view.select.value).toBe("OR");
  view.resize(390);
  expect(view.wheel()!.scrollTop).toBe(88);
  expect(view.events).toEqual(["NY", "OR"]);
});
