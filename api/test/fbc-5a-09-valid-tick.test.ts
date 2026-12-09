import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { groupSubfields, validateValue } from "../src/public/leadgen/runtime/validation";
import { computedStyle, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const types = ["EmailInputQuestion", "PhoneInputQuestion", "NameFieldsGroup", "ZIPInputQuestion", "CurrencyInputQuestion", "FreeTextQuestion"] as const;
const enabled = { valid: "tick_appears" };
const tick = "[data-l2-valid-tick]";
const group = () => dynOptionGroups().find(def => def.key === "answer_motion")!;
const render = (node: LeadgenComponentNode) => renderSectionComponents([node], getFunnelDesign());

function question(type: LeadgenComponentNode["type"], motion?: object, props: Record<string, unknown> = {}): LeadgenComponentNode {
  return {
    type, question_id: "question", question_key: "answer_key",
    ...(type !== "NameFieldsGroup" && { internal_field: "answer_field" }),
    props: { ...props, ...(motion && { dyn: { answer_motion: motion } }) },
  };
}

const { hooks, css } = await vi.importActual<{
  css: string;
  hooks: {
    boot(api: {
      answers(): Record<string, unknown>;
      config: { sections: { components: PublicSectionComponent[] }[] };
      sectionEl(index: number): MiniNode | null;
    }): void;
    decorateComponent(comp: PublicSectionComponent, host: MiniNode): void;
    answer(key: string, value: unknown): void;
    screenEnter?(index: number, section: { components: PublicSectionComponent[] }, el: MiniNode): void;
  };
}>("../src/public/leadgen/dynamic/l2/client/choice-look");
const { setFieldError } = await vi.importActual<{
  setFieldError(section: MiniNode, field: string, message: string | null): void;
}>("../src/public/leadgen/runtime/render");

beforeAll(() => registerDynamicLanes([l1, l2]));
afterEach(() => vi.unstubAllGlobals());
afterAll(__resetDynamicRegistryForTests);

it.each(types)("validates, projects and renders both valid-answer choices on %s", type => {
  for (const valid of ["none", "tick_appears"]) {
    const value = { valid };
    const node = question(type, value);
    expect(group().forTypes).toContain(type);
    expect(group().validate(value, node)).toEqual([]);
    expect(group().project(value, node)).toStrictEqual(value);
    const part = projectSectionComponents([node])[0]!;
    expect(part.dyn?.answer_motion).toStrictEqual(value);
    expect(packsFor({ sections: [{ components: [part] }] } as LeadgenPublicConfig).first).toContain("l2-choice");
    const active = valid === "tick_appears";
    expect(group().serverAttrs!(value, node)).toEqual(active ? { "data-l2-valid": valid } : {});
    const html = render(node);
    expect(miniDocument(html).querySelector("[data-question-id]")!.getAttribute("data-l2-valid")).toBe(active ? valid : null);
    expect(html.replace(' data-l2-valid="tick_appears"', "")).toBe(render(question(type)));
  }
});

it.each([
  ["ButtonAnswerGroup", "tick_appears"], ["NumberInputQuestion", "none"], ["EmailInputQuestion", "pop"],
] as const)("refuses %s with valid=%s at that setting and preserves its other motion", (type, valid) => {
  const node = question(type);
  expect(group().validate({ valid }, node)).toEqual([
    { path: "valid", code: "invalid_answer_motion", message: expect.stringMatching(/tick|valid answer/i) },
  ]);
  expect(group().project({ valid }, node)).toBeUndefined();
  expect(group().serverAttrs!({ valid }, node)).toEqual({});
  expect(group().project({ wrong: "shake", valid }, node)).toEqual({ wrong: "shake" });
});

class FieldNode extends MiniNode {
  get parentElement() { return this.parentNode; }
  before(node: MiniNode) {
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this), 0, node);
    node.parentNode = parent;
  }
  after(node: MiniNode) {
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, node);
    node.parentNode = parent;
  }
  append(...nodes: MiniNode[]) { nodes.forEach(node => this.appendChild(node)); }
  dispatchEvent(event: Event) { this.fire(event.type); return true; }
}

type Decorate = (part: PublicSectionComponent, host: MiniNode) => void;
function visit(node: LeadgenComponentNode, answers: Record<string, unknown> = {}, neighbors: LeadgenComponentNode[] = [], beforeTick?: Decorate) {
  const nodes = [node, ...neighbors];
  const sections = nodes.map(n => `<section data-lg-section>${render(n)}<button data-lg-continue>Continue</button></section>`);
  const doc = miniDocument(`<head><style id="lg-dyn-l2-choice">${css}</style></head><body>${sections.join("")}</body>`);
  for (const el of doc.root.all()) Object.setPrototypeOf(el, FieldNode.prototype);
  doc.createElement = tag => new FieldNode(tag);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("__LG_DYN__", true);
  const hosts = doc.querySelectorAll("[data-question-id]");
  const parts = nodes.map(n => projectSectionComponents([n])[0]!);
  // The client must also work on a host that has not received serverAttrs.
  hosts.forEach(host => host.removeAttribute("data-l2-valid"));
  hooks.boot({
    answers: () => answers,
    config: { sections: parts.map(part => ({ components: [part] })) },
    sectionEl: index => doc.querySelectorAll("section")[index] ?? null,
  });
  const before = doc.body!.innerHTML;
  parts.forEach((part, index) => {
    const host = hosts[index]!;
    beforeTick?.(part, host);
    hooks.decorateComponent(part, host);
  });
  const inputs = doc.querySelectorAll("input[data-lg-input]");
  const part = parts[0]!;
  function edit(index: number, field: string, value: string, recorded = value) {
    inputs[index]!.value = value;
    answers[field] = recorded;
    hooks.answer(part.question_key || field, recorded);
  }
  return { doc, part, host: hosts[0]!, before, inputs, edit, ticks: () => doc.querySelectorAll(tick) };
}

const samples = [
  { type: "EmailInputQuestion", props: {}, good: "ada@example.org", bad: "a@b" },
  { type: "PhoneInputQuestion", props: { pattern: "^\\d{10}$" }, good: "(415) 555-1234", recorded: "4155551234", bad: "1111111111" },
  { type: "ZIPInputQuestion", props: {}, good: "02139", bad: "2139" },
  { type: "CurrencyInputQuestion", props: { min: 5, step: 5 }, good: "10", bad: "11" },
  { type: "FreeTextQuestion", props: { minLength: 3 }, good: "yes", bad: "no" },
] as const;
it.each(samples)("tracks the current $type answer through valid, invalid and empty edits", sample => {
  const node = question(sample.type, enabled, sample.props);
  if (sample.type === "ZIPInputQuestion") delete node.question_key;
  const { doc, part, host, inputs, edit, ticks } = visit(node);
  expect(host.getAttribute("data-l2-valid")).toBe("tick_appears");
  expect(ticks()).toHaveLength(1);
  const mark = ticks()[0]!;
  expect(mark.getAttribute("aria-hidden")).toBe("true");
  expect(mark.parentNode!.querySelector("input")).toBe(inputs[0]);
  expect(mark.hidden).toBe(true);
  const error = doc.querySelector("[data-lg-error-for]")!;
  const next = doc.querySelector("[data-lg-continue]")!;
  const untouched = vi.fn();
  for (const event of ["input", "change", "click"]) doc.body!.addEventListener(event, untouched);
  for (const [value, valid] of [[sample.good, true], [sample.bad, false], [sample.good, true], ["", false]] as const) {
    const recorded = value === sample.good && "recorded" in sample ? sample.recorded : value;
    expect(validateValue(part, recorded, true).length === 0).toBe(valid);
    edit(0, part.internal_field!, value, recorded);
    expect(mark.hidden).toBe(!valid);
    expect(inputs[0]!.value).toBe(value);
    expect(error.textContent).toBe("");
    expect(error.hidden).toBe(true);
    expect(next.hidden || next.disabled).toBe(false);
  }
  expect(untouched).not.toHaveBeenCalled();
  hooks.decorateComponent(part, host);
  expect(ticks()).toHaveLength(1);
});

it.each([true, false])("requires every configured name subfield, with a question key = %s", keyed => {
  const node = question("NameFieldsGroup", enabled, { fields: ["given", "family"] });
  if (!keyed) delete node.question_key;
  const answers: Record<string, string> = {};
  const { part, ticks, edit } = visit(node, answers);
  expect(ticks()).toHaveLength(2);
  const fields = groupSubfields(part)!;
  for (const [index, value] of [[0, "Ada"], [1, "Lovelace"], [0, " "], [0, "Ada"], [1, ""]] as const) {
    edit(index, fields[index]!, value);
    const valid = fields.every(field => validateValue(part, answers[field], true).length === 0);
    expect(ticks().map(mark => mark.hidden)).toEqual([!valid, !valid]);
  }
});

it("keeps two visible boxes with the same question key independent", () => {
  const first = question("EmailInputQuestion", enabled);
  const second = { ...question("EmailInputQuestion", enabled), question_id: "other", internal_field: "other_email" };
  const { ticks, edit } = visit(first, {}, [second]);
  edit(0, first.internal_field!, "ada@example.org");
  expect(ticks().map(mark => mark.hidden)).toEqual([false, true]);
  edit(1, second.internal_field, "a@b");
  expect(ticks().map(mark => mark.hidden)).toEqual([false, true]);
  edit(1, second.internal_field, "lin@example.org");
  edit(0, first.internal_field!, "");
  expect(ticks().map(mark => mark.hidden)).toEqual([true, false]);
});

it("keeps an invalid displayed email clear when another visible question writes the same field", () => {
  const first = question("EmailInputQuestion", enabled);
  const second = { ...first, question_id: "second_email" };
  const { ticks, edit } = visit(first, {}, [second]);
  edit(0, first.internal_field!, "a@b");
  edit(1, second.internal_field!, "ada@example.org");
  expect(ticks().map(mark => mark.hidden)).toEqual([true, false]);
});

it.each([true, false])("positions the tick in the formatted amount box with the formatter first = %s", async formatFirst => {
  const { hooks: formatter } = await vi.importActual<{ hooks: { decorateComponent: Decorate } }>(
    "../src/public/leadgen/dynamic/l1/client/inputs",
  );
  const node = question("CurrencyInputQuestion", enabled, { min: 1000 });
  node.props!.dyn = { answer_motion: enabled, input_look: { format: "thousands" } };
  vi.stubGlobal("navigator", { language: "en-US" });
  const { part, host, doc, inputs, edit, ticks } = visit(node, {}, [], formatFirst ? formatter.decorateComponent : undefined);
  if (!formatFirst) formatter.decorateComponent(part, host);
  const original = inputs[0]!;
  const visible = host.querySelectorAll("input").find(input => input !== original)!;
  Object.assign(visible, { selectionStart: 0, setSelectionRange() {} });
  original.addEventListener("input", () => edit(0, part.internal_field!, original.value));
  const mark = ticks()[0]!;
  expect(mark.parentNode).toBe(visible.parentNode);
  for (const [typed, formatted, valid] of [["1000", "1,000", true], ["100", "100", false], ["", "", false]] as const) {
    visible.value = typed;
    visible.fire("input");
    expect(visible.value).toBe(formatted);
    expect(original.value).toBe(typed);
    expect(mark.hidden).toBe(!valid);
  }
  expect(doc.querySelector(".lg-currency-prefix")!.textContent).toBe("$");
});

it("checks the displayed prefilled phone with its recorded digits and leaves an empty box clear", () => {
  const node = question("PhoneInputQuestion", enabled, { pattern: "^\\d{10}$" });
  const saved = { answer_field: "4155551234" };
  const prefilled = visit(node, saved, [], (_part, host) => { host.value = "(415) 555-1234"; });
  expect(prefilled.ticks()[0]!.hidden).toBe(false);
  expect(visit(node, saved).ticks()[0]!.hidden).toBe(true);
});

it("shows the tick when the real amount formatter restores a value on screen entry", async () => {
  const { hooks: formatter } = await vi.importActual<{ hooks: {
    boot(api: { answers(): Record<string, string> }): void;
    decorateComponent: Decorate;
    screenEnter(index: number, section: { components: PublicSectionComponent[] }): void;
  } }>("../src/public/leadgen/dynamic/l1/client/inputs");
  const node = question("CurrencyInputQuestion", enabled);
  node.props!.dyn = { answer_motion: enabled, input_look: { format: "thousands" } };
  const saved: Record<string, string> = {};
  vi.stubGlobal("navigator", { language: "en-US" });
  formatter.boot({ answers: () => saved });
  const { doc, host, part, ticks } = visit(node, saved);
  formatter.decorateComponent(part, host);
  expect(ticks()[0]!.hidden).toBe(true);
  saved[part.internal_field!] = "12345";
  const section = { components: [part] };
  hooks.screenEnter?.(0, section, doc.querySelector("section")!);
  formatter.screenEnter(0, section);
  await Promise.resolve();
  expect(host.querySelectorAll("input").map(input => input.value)).toEqual(["12345", "12,345"]);
  expect(ticks()[0]!.hidden).toBe(false);
});

const privateActions = {};
async function privateDecorator(): Promise<Decorate> {
  vi.stubGlobal("window", { __LG_DYN__: { actions: privateActions } });
  const { hooks: secret } = await vi.importActual<{ hooks: { decorateComponent: Decorate } }>(
    "../src/public/leadgen/dynamic/l2/client/secret",
  );
  return (part, host) => {
    Object.assign(host.style, { removeProperty(name: string) { delete host.style[name]; } });
    secret.decorateComponent(part, host);
  };
}

it.each([true, false])("paints hidden typing locally with the private decorator first = %s", async privateFirst => {
  const decorateSecret = await privateDecorator();
  const node = question("FreeTextQuestion");
  node.props!.dyn = { answer_motion: enabled, hidden_typing: { min_length: 3, show_hide: true }, secret: true };
  const answers = {};
  const { doc, part, host, ticks } = visit(node, answers, [], privateFirst ? decorateSecret : undefined);
  if (!privateFirst) decorateSecret(part, host);
  const input = doc.querySelector("input[type=password]")!;
  const reveal = doc.querySelector("button[data-l2-reveal]")!;
  expect(input.parentNode!.children[input.parentNode!.children.indexOf(input) + 1]).toBe(reveal);
  const publicEdit = vi.fn();
  doc.body!.addEventListener("input", publicEdit);
  expect(ticks()).toHaveLength(1);
  for (const [value, valid] of [["ab", false], ["abcd", true], ["", false]] as const) {
    input.value = value;
    input.fire("input");
    await Promise.resolve();
    expect(ticks()[0]!.hidden).toBe(!valid);
    expect(input.value).toBe(value);
  }
  expect(input.hasAttribute("data-lg-input")).toBe(false);
  expect(publicEdit).not.toHaveBeenCalled();
  expect(answers).toEqual({});
});

it("rechecks a private confirmation when its matching box changes", async () => {
  const decorateSecret = await privateDecorator();
  const original = { ...question("FreeTextQuestion"), question_id: "original", question_key: "private_source", internal_field: "source" };
  original.props!.dyn = { hidden_typing: {}, secret: true };
  const confirm = question("FreeTextQuestion");
  confirm.props!.dyn = { answer_motion: enabled, hidden_typing: { must_match: original.question_key }, secret: true };
  const answers = {};
  const { doc, ticks } = visit(confirm, answers, [original], decorateSecret);
  const [repeat, source] = doc.querySelectorAll("input[type=password]");
  const mark = ticks()[0]!;
  for (const [input, value, valid] of [[source!, "abc", false], [repeat!, "ab", false],
    [repeat!, "abc", true], [source!, "abcd", false]] as const) {
    input.value = value;
    input.fire("input");
    await Promise.resolve();
    expect(mark.hidden).toBe(!valid);
  }
  expect(answers).toEqual({});
});

it("keeps an errored field's tick out of view until the engine clears the error after the answer hook", () => {
  const { doc, host, part, edit, ticks } = visit(question("CurrencyInputQuestion", enabled, { min: 1 }));
  const section = doc.querySelector("section")!;
  const field = part.internal_field!;
  const display = () => {
    const tree = parseDom(doc.body!.innerHTML);
    const mark = tree.find(el => el.attrs.has("data-l2-valid-tick"))!;
    return computedStyle(rulesFor(doc.head!.textContent.slice(css.length), "desktop"), mark, tree).get("display")?.value;
  };
  edit(0, field, "10");
  expect(ticks()).toHaveLength(1);
  setFieldError(section, field, "Check this amount");
  expect(host.classList.contains("lg-error")).toBe(true);
  edit(0, field, "15");
  expect(ticks()[0]!.hidden || display() === "none").toBe(true);
  expect(section.querySelector("[data-lg-error-for]")!.textContent).toBe("Check this amount");
  setFieldError(section, field, null);
  expect(ticks()[0]!.hidden).toBe(false);
  expect(display()).not.toBe("none");
});

it.each([false, true])("honours the name error keyed to the group, with the slot outside = %s", outside => {
  const observers = new Map<MiniNode, () => void>();
  vi.stubGlobal("MutationObserver", class {
    constructor(readonly changed: () => void) {}
    observe(node: MiniNode) { observers.set(node, this.changed); }
  });
  const { doc, edit, ticks, part } = visit({ ...question("NameFieldsGroup", enabled), required: true }, {}, [], (_part, host) => {
    const slot = host.querySelector("[data-lg-error-for]")!;
    if (outside) host.closest("section")!.appendChild(slot);
  });
  const section = doc.querySelector("section")!;
  const slot = section.querySelector("[data-lg-error-for]")!;
  function report(message: string | null) {
    setFieldError(section, part.question_id, message);
    // Deliver the mutation to the observer registered for this particular slot.
    observers.get(slot)?.();
  }
  report("Enter both names");
  edit(0, "first", "Ada");
  edit(1, "last", "Lovelace");
  expect(slot.hidden).toBe(false);
  expect(slot.textContent).toBe("Enter both names");
  expect(ticks().map(mark => mark.hidden)).toEqual([true, true]);
  report(null);
  expect(ticks().map(mark => mark.hidden)).toEqual([false, false]);
});

it("keeps the amount error below the input when its caption sits outside the field box", () => {
  const { doc, host, part } = visit(question("CurrencyInputQuestion", enabled, { label: "Budget" }));
  setFieldError(doc.querySelector("section")!, part.internal_field!, "Check this amount");
  expect(host.querySelector(".lg-label")).toBeNull();
  const tree = parseDom(doc.body!.innerHTML);
  const box = tree.find(el => el.attrs.has("data-l2-valid-box"))!;
  const error = tree.find(el => el.attrs.has("data-lg-error-for"))!;
  const rules = rulesFor(doc.head!.textContent.slice(css.length), "desktop");
  const areas = computedStyle(rules, box, tree).get("grid-template-areas")?.value;
  // An unused caption row is the first cell available to CSS Grid's auto-placement.
  if (areas?.startsWith('"caption"')) {
    expect(Number(computedStyle(rules, error, tree).get("grid-row")?.value)).toBeGreaterThan(2);
  }
});

it("uses the brand colour and adds motion only under the no-preference media query", () => {
  const { doc } = visit(question("EmailInputQuestion", enabled));
  const style = doc.head!.textContent.slice(css.length);
  expect(style).toContain("--lg-dyn-role-brand_primary");
  const [base, animated] = style.split(/@media\s*\(prefers-reduced-motion:\s*no-preference\)/);
  expect(base).not.toMatch(/(?:animation|transition)\s*:/);
  expect(animated).toMatch(/(?:animation|transition):[^}]*var\(--lg-dyn-motion-ms,\s*var\(--lg-transition-step/);
});

it("leaves the legacy projection, markup and sheet intact with no tick selected", () => {
  for (const motion of [undefined, { wrong: "none" }, { valid: "none" }]) {
    const node = question("EmailInputQuestion", motion);
    const { doc, part, before, edit, ticks } = visit(node);
    if (motion) {
      expect(group().validate(motion, node)).toEqual([]);
      expect(JSON.stringify(group().project(motion, node))).toBe(JSON.stringify(motion));
      expect(group().serverAttrs!(motion, node)).toEqual({});
    } else {
      const config = { sections: [{ components: [part] }] } as LeadgenPublicConfig;
      expect(usesDynamic(config)).toBe(false);
      expect(packsFor(config).first).not.toContain("l2-choice");
    }
    edit(0, part.internal_field!, "ada@example.org");
    expect(doc.body!.innerHTML).toBe(before);
    expect(doc.head!.textContent).toBe(css);
    expect(ticks()).toHaveLength(0);
  }
});
