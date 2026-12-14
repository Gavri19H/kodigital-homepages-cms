import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { L2_KEYS, type Units } from "../src/public/leadgen/dynamic/l2/shared/types";
import {
  convertNumbersInText, fromStored, roundToStep, startUnit, toStored, UNIT_COUNTRIES, unitLabels,
} from "../src/public/leadgen/dynamic/l2/shared/units-math";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynOptionGroups, packsFor } from "../src/public/leadgen/dynamic/registry";
import { ACTION_UNIT, DYN_READY_GLOBAL, EVENT_DYN_VARS, EVENT_UNIT_CHOSEN } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const weight = { pair: "kg_lbs", start: "country" } satisfies Units;
const height = { pair: "cm_ftin", start: "b" } satisfies Units;
const length = { pair: "custom", custom: { a: "in", b: "cm", factor: 2.54 }, start: "a" } satisfies Units;
const big = { look: "big" };

describe("stored and displayed numbers", () => {
  it("matches the walk funnel in both directions throughout 30 to 200 kg", () => {
    for (let kg = 30; kg <= 200; kg++) {
      const pounds = Math.round(kg * 2.205);
      expect(fromStored(weight, "b", kg)).toEqual([pounds]);
      expect(toStored(weight, "b", [pounds], 1)).toBe(Math.round(pounds / 2.205));
    }
    for (let pounds = Math.round(30 * 2.205); pounds <= Math.round(200 * 2.205); pounds++) {
      expect(toStored(weight, "b", [pounds], 1)).toBe(Math.round(pounds / 2.205));
    }
  });

  it("matches the walk height formula for every inch from 4 ft through 7 ft 11 in", () => {
    for (let ft = 4; ft <= 7; ft++) {
      for (let inches = 0; inches < 12; inches++) {
        const cm = Math.round(ft * 30.48 + inches * 2.54);
        expect(toStored(height, "b", [ft, inches], 1)).toBe(cm);
        expect(fromStored(height, "b", cm)).toEqual([ft, inches]);
      }
    }
    expect(fromStored(height, "b", 182)).toEqual([6, 0]);
    expect(toStored(height, "b", [5, 12], 1)).toBe(Math.round(6 * 30.48));
  });

  it("round-trips custom pairs within one stored-unit step, including zero", () => {
    const step = 0.01;
    for (const inches of [-2.5, 0, 0.01, 1, 7.125, 28.9]) {
      const cm = fromStored(length, "b", inches);
      expect(cm[0]).toBeCloseTo(inches * 2.54, 12);
      expect(Math.abs(toStored(length, "b", cm, step) - inches)).toBeLessThanOrEqual(step);
      expect(fromStored(length, "a", inches)).toEqual([inches]);
    }
  });

  it("rounds in the stored unit, including decimal steps and grids starting at the question minimum", () => {
    expect(roundToStep(1.005, 0.01)).toBe(1.01);
    expect(roundToStep(0.28, 0.1)).toBe(0.3);
    expect(toStored(weight, "b", [160], 0.5)).toBe(Math.round((160 / 2.205) / 0.5) * 0.5);
    expect(toStored(weight, "a", [12], 5, 1)).toBe(11);
  });

  it("uses the country list only for country starts, including an explicitly empty list", () => {
    expect(UNIT_COUNTRIES.map(({ code, name }) => [code, name])).toEqual([
      ["US", "United States"], ["LR", "Liberia"], ["MM", "Myanmar"], ["GB", "United Kingdom"],
      ["CA", "Canada"], ["AU", "Australia"], ["NZ", "New Zealand"], ["IE", "Ireland"],
    ]);
    for (const country of ["US", "LR", "MM"]) expect(startUnit(weight, country)).toBe("b");
    for (const country of ["DE", "GB", "XX", undefined]) expect(startUnit(weight, country)).toBe("a");
    expect(startUnit({ ...weight, b_countries: ["GB"] }, "gb")).toBe("b");
    expect(startUnit({ ...weight, b_countries: [] }, "US")).toBe("a");
    expect(startUnit({ ...weight, start: "a" }, "US")).toBe("a");
    expect(startUnit(height, "DE")).toBe("b");
  });

  it("converts every numeric limit, retaining punctuation and labeling each displayed value", () => {
    expect(convertNumbersInText("Must be at least 30.", weight, "b")).toBe(`Must be at least ${Math.round(30 * 2.205)} lbs.`);
    expect(convertNumbersInText("Enter at least 1,000 kg.", weight, "b")).toBe(`Enter at least ${Math.round(1000 * 2.205)} lbs.`);
    expect(convertNumbersInText("From 0 to 30 kg.", weight, "b")).toBe(`From 0 lbs to ${Math.round(30 * 2.205)} lbs.`);
    expect(convertNumbersInText("Try 152 or 182.", height, "b")).toBe("Try 5 ft 0 in or 6 ft 0 in.");
    expect(convertNumbersInText("Try 1,2, 5.", length, "b")).toBe("Try 2.54 cm,5.08 cm, 12.7 cm.");
    expect(convertNumbersInText("Try -2--1 in or 1 in-2 in.", length, "b")).toBe("Try -5.08 cm--2.54 cm or 2.54 cm-5.08 cm.");
    expect(convertNumbersInText("From -.5 to 1e2.", length, "b")).toBe("From -1.27 cm to 254 cm.");
    expect(convertNumbersInText("Required.", weight, "b")).toBe("Required.");
    expect(convertNumbersInText("Minimum 30.", weight, "a")).toBe("Minimum 30.");
  });
});

ensureDynamicRegistered();
const unitGroup = dynOptionGroups().find(group => group.key === L2_KEYS.units)!;
const lookGroup = dynOptionGroups().find(group => group.key === L2_KEYS.numberLook)!;
const question = {
  type: "NumberInputQuestion", question_id: "q_size", question_key: "size", internal_field: "saved_size",
  answer_type: "number", props: { label: "Size", min: 30, max: 300, step: 0.5 },
} satisfies LeadgenComponentNode;

function authored(units: Units, look?: typeof big): LeadgenComponentNode {
  return { ...question, props: { ...question.props, dyn: { units, ...(look && { number_look: look }) } } };
}

describe("number option validation and public projection", () => {
  it.each([
    [weight, "kg", "lbs", "lbs", 2.205],
    [height, "cm", "ft + in", "in", 1 / 2.54],
    [{ ...length, start: "country", b_countries: ["NZ", "IE"] }, "in", "cm", "cm", 2.54],
  ] satisfies Array<[Units, string, string, string, number]>)("publishes %j with its conversion metadata through the section-content path", (units, base, button, alt, factor) => {
    const components = parseSectionComponents(JSON.stringify({ components: [authored(units, big)] }));
    expect(validateSectionContent({ components })).toMatchObject({ ok: true, errors: [] });
    expect(unitLabels(units)).toEqual({ a: base, b: button });
    const [comp] = projectSectionComponents(components);
    expect(comp?.props).toStrictEqual(question.props);
    expect(comp?.client_validation).toEqual({ min: 30, max: 300, step: 0.5 });
    expect(comp?.dyn).toStrictEqual({ units: { ...units, base, alt, factor }, number_look: big });
  });

  it.each([
    ["non-object", null, ""],
    ["array", [], ""],
    ["missing pair", { start: "a" }, "pair"],
    ["unknown pair", { ...weight, pair: "stones" }, "pair"],
    ["missing start", { pair: "kg_lbs" }, "start"],
    ["unknown start", { ...weight, start: "US" }, "start"],
    ["missing custom pair", { pair: "custom", start: "b" }, "custom"],
    ["blank first label", { ...length, custom: { ...length.custom, a: " " } }, "custom.a"],
    ["long second label", { ...length, custom: { ...length.custom, b: "123456789" } }, "custom.b"],
    ["non-list countries", { ...weight, b_countries: "GB" }, "b_countries"],
    ["countries with a fixed start", { ...height, b_countries: [] }, "b_countries"],
    ["unlisted country", { ...weight, b_countries: ["GB", "DE"] }, "b_countries[1]"],
    ["non-string country", { ...weight, b_countries: [1] }, "b_countries[0]"],
  ] as const)("rejects %s and omits the invalid setting from the public DTO", (_case, raw, path) => {
    expect(unitGroup.validate(raw, question)).toMatchObject([{ path }]);
    expect(unitGroup.project(raw, question)).toBeUndefined();
  });

  it.each([0, -1, 1_000_001, Infinity, NaN, "2.54", null])("rejects the custom conversion factor %s", factor => {
    const raw = { ...length, custom: { ...length.custom, factor } };
    expect(unitGroup.validate(raw, question)).toMatchObject([{ path: "custom.factor" }]);
    expect(unitGroup.project(raw, question)).toBeUndefined();
  });

  it("accepts the label and factor boundaries and projects only the public fields", () => {
    const custom = { a: "1", b: "12345678", factor: 1_000_000 };
    const units = { ...length, custom, start: "country", b_countries: [] };
    const raw = { ...units, base: "untrusted", factor: -1, custom: { ...custom, private: true } };
    expect(unitGroup.validate(raw, question)).toEqual([]);
    expect(unitGroup.project(raw, question)).toStrictEqual({ ...units, base: custom.a, alt: custom.b, factor: custom.factor });
  });

  it.each([null, [], {}, { look: "field" }, { look: true }, { ...big, color: "red" }].map(raw => ({ raw })))("rejects look $raw", ({ raw }) => {
    expect(lookGroup.validate(raw, question)).toMatchObject([{ code: "invalid_number_look" }]);
    expect(lookGroup.project(raw, question)).toBeUndefined();
  });

  it("keeps both groups opt-in and limits them to number questions", () => {
    const node = { ...question, type: "FreeTextQuestion", answer_type: "string", props: { dyn: { units: weight, number_look: big } } } as const;
    expect(validateSectionContent({ components: [node] }).errors.map(issue => issue.code))
      .toEqual(["unknown_dynamic_option", "unknown_dynamic_option"]);
    for (const comp of projectSectionComponents([question, node])) expect(comp).not.toHaveProperty("dyn");
  });
});

interface VisitorHooks {
  boot(api: { config: LeadgenPublicConfig; answers(): Record<string, string | number> }): void;
  answer(key: string, value: string): void;
  decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
  screenEnter(i: number, section: { components: PublicSectionComponent[] }, el: MiniNode): void;
  formatText(text: string, comp: PublicSectionComponent): string | undefined;
}

function mountNumbers(nodes: LeadgenComponentNode[], language = "en", theme = "field",
  saved: Record<string, string | number> = {}, { ready = {}, fetch }: { ready?: Record<string, string>; fetch?: typeof globalThis.fetch } = {}) {
  const components = projectSectionComponents(nodes);
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  const html = nodes.map(node => renderComponent(node, getFunnelDesign("default"))).join("");
  const document = miniDocument(`<html><head></head><body><main>${html}</main></body></html>`);
  const section = document.querySelector("main")!;
  const inputs = section.querySelectorAll("[data-lg-input]");
  function withAppend(el: MiniNode) {
    return Object.assign(el, { append(...children: Array<MiniNode | string>) {
      for (const child of children) el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    } });
  }
  withAppend(document.head!);
  document.createElement = tag => {
    const node = withAppend(new MiniNode(tag));
    Object.defineProperty(node, "id", { set(value) { node.setAttribute("id", value); } });
    return node;
  };

  const writes: Array<[string, string, string]> = [];
  for (const input of inputs) {
    Object.assign(input, {
      before(box: MiniNode) {
        const parent = input.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(input), 0, box);
        box.parentNode = parent;
      },
      after(box: MiniNode) {
        const parent = input.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(input) + 1, 0, box);
        box.parentNode = parent;
      },
      dispatchEvent(event: Event) {
        expect(event.bubbles).toBe(true);
        input.fire(event.type);
      },
    });
  }
  for (const type of ["input", "change"]) {
    section.addEventListener(type, ({ target }) => {
      if (!target.hasAttribute("data-lg-input")) return;
      const field = target.getAttribute("data-lg-field")!;
      saved[field] = target.value;
      writes.push([type, field, target.value]);
    });
  }
  const actions: Record<string, (arg: unknown) => void> = {};
  const register = vi.fn<(_lane: string, hooks: VisitorHooks) => void>();
  const vars = (ref: string) => ready[ref];
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: { register, actions, vars }, [DYN_READY_GLOBAL]: undefined as Record<string, string> | undefined,
  });
  const unitsChosen: Array<{ question_key: string; unit: string }> = [];
  const readyChanges: string[][] = [];
  window.addEventListener(EVENT_UNIT_CHOSEN, event => unitsChosen.push((event as CustomEvent).detail));
  window.addEventListener(EVENT_DYN_VARS, event => readyChanges.push((event as CustomEvent).detail.ids));
  const sandbox = {
    window, document, navigator: { language }, Event, CustomEvent, fetch,
    getComputedStyle: () => ({ getPropertyValue: (name: string) => name === "--lg-dyn-number-look" ? theme : "" }),
  };
  const packNames = fetch ? packsFor(config).first.filter(name => name === "l1" || name === "l2-units") : ["l2-units"];
  for (const name of packNames) runInNewContext(LG_DYN_PACKS[name]!.js, sandbox);
  const registered = register.mock.calls;
  expect(registered.map(([key]) => key)).toEqual(packNames);
  for (const [, pack] of registered) pack.boot({ config, answers: () => saved });
  const hooks = registered.find(([key]) => key === "l2-units")![1];
  components.forEach((comp, index) => { if (comp.dyn) hooks.decorateComponent(comp, inputs[index]!); });
  const enter = () => hooks.screenEnter(0, { components }, section);
  enter();
  const button = (unit: "a" | "b") => section.querySelector(`button[data-l2-unit="${unit}"]`)!;
  const proxy = (part = "value") => section.querySelector(`input[data-l2-proxy="${part}"]`)!;
  const setCountry = (code: string, id = "ready:visitor_country") => {
    ready[id] = code;
    window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: [id] } }));
  };
  return { hooks, components, section, inputs, button, proxy, enter, actions, window, unitsChosen, readyChanges, writes, setCountry, packNames };
}

describe("the built number controls", () => {
  it("mirrors a plain number on restore, input, stepper changes and clear without a unit switch", () => {
    const node = { ...question, props: { ...question.props, dyn: { live_value: true } } };
    const { section, inputs, writes, hooks, packNames } = mountNumbers([node], "en", "field", { saved_size: 42 }, { fetch: vi.fn() });
    expect(packNames).toEqual(["l2-units"]);
    const display = section.querySelector("[data-l2-live-value]")!;
    expect(display.getAttribute("aria-hidden")).toBe("true");
    expect(display.textContent).toBe("42");
    expect(section.querySelector("[data-l2-proxy]")).toBeNull();
    expect(writes).toEqual([]);
    const input = inputs[0]!;
    input.value = "43.50";
    input.fire("input");
    expect(display.textContent).toBe("43.50");
    input.value = "44";
    hooks.answer("size", "44");
    expect(display.textContent).toBe("44");
    input.value = "";
    input.fire("input");
    expect(display.textContent).toBe("0");
    expect(writes).toEqual([["input", "saved_size", "43.50"], ["input", "saved_size", ""]]);
  });

  it("WF 35 mirrors the displayed unit and exact input without writing a zero answer", () => {
    const node = authored({ ...height, start: "a", height_input: "inches", switch_order: "ba" });
    const { section, inputs, button, proxy, writes, enter } = mountNumbers([
      { ...node, props: { ...node.props, step: 1, dyn: { ...node.props!.dyn as object, live_value: true } } },
    ]);
    const read = () => section.querySelector("[data-l2-live-value]")?.textContent;
    expect(read()).toBe("0 cm");
    expect(inputs[0]!.value).toBe("");
    expect(writes).toEqual([]);
    proxy().value = "178";
    proxy().fire("input");
    expect(read()).toBe("178 cm");
    button("b").click();
    expect(read()).toBe("70 in");
    proxy().value = "70.5";
    proxy().fire("input");
    expect(inputs[0]!.value).toBe("179");
    expect(read()).toBe("70.5 in");
    enter();
    expect(read()).toBe("70.5 in");
    expect(section.querySelectorAll("[data-l2-live-value]")).toHaveLength(1);
    proxy().value = "";
    proxy().fire("input");
    expect(read()).toBe("0 in");
    expect(inputs[0]!.value).toBe("");
    expect(writes).toEqual([["input", "saved_size", "178"], ["change", "saved_size", "178"],
      ["input", "saved_size", "179"], ["input", "saved_size", ""]]);
  });

  it("restores both parts of feet and inches and leaves neighbouring numbers alone", () => {
    const node = authored(height);
    const { section, proxy, writes } = mountNumbers([
      { ...node, props: { ...node.props, dyn: { units: height, live_value: true } } },
      { ...question, internal_field: "other", question_id: "other", question_key: "other" },
    ], "en", "field", { saved_size: 171 });
    const display = section.querySelectorAll("[data-l2-live-value]");
    expect(display).toHaveLength(1);
    expect(display[0]!.textContent).toBe("5 ft 7 in");
    expect(writes).toEqual([]);
    proxy("in").value = "10";
    proxy("in").fire("input");
    expect(display[0]!.textContent).toBe("5 ft 10 in");
  });

  it.each([
    ["de-DE", "US", "kg", "lbs"],
    ["en-US", "DE", "lbs", "kg"],
  ])("loads the country provider on a units-only quote in %s and follows the visitor in %s", async (language, country, pending, expected) => {
    const fetch = vi.fn(async () => Response.json({ country }));
    const { section, packNames } = mountNumbers([authored(weight)], language, "field", {}, { fetch });
    expect(packNames).toEqual(["l1", "l2-units"]);
    const selected = () => section.querySelector('button[aria-pressed="true"]')?.textContent;
    expect(selected()).toBe(pending);
    await vi.waitFor(() => expect(selected()).toBe(expected));
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/lg/dyn/l1/visitor", expect.any(Object));
  });

  it.each([["a", "en-US", "kg"], ["b", "de-DE", "lbs"]] as const)(
    "keeps fixed start %s without requesting a visitor country", async (start, language, expected) => {
      const fetch = vi.fn<typeof globalThis.fetch>();
      const { section } = mountNumbers([authored({ ...weight, start })], language, "field", {}, { fetch });
      await Promise.resolve();
      expect(section.querySelector('button[aria-pressed="true"]')?.textContent).toBe(expected);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([["151", "68"], ["200", "91"], ["151.00", "68"]])(
    "keeps %s lbs through blur, screen re-entry and a round trip while storing %s kg", (typed, kg) => {
      const node = authored({ ...weight, start: "b" });
      const { proxy, button, enter, writes } = mountNumbers([{ ...node, props: { ...node.props, step: 1 } }]);
      proxy().value = typed;
      proxy().fire("input");
      proxy().fire("blur");
      expect(proxy().value).toBe(typed);
      expect(writes).toEqual([["input", "saved_size", kg], ["change", "saved_size", kg]]);
      enter();
      expect(proxy().value).toBe(typed);
      button("a").click();
      expect(proxy().value).toBe(kg);
      button("b").click();
      expect(proxy().value).toBe(typed);
      button("a").click();
      proxy().value = "80";
      proxy().fire("input");
      button("b").click();
      expect(proxy().value).toBe("176");
    },
  );

  it.each([
    ["de-DE", { "ready:country": "US", "ready:visitor_country": "DE" }, "b"],
    ["en-US", { "ready:country": "DE" }, "a"],
    ["de-DE", { "ready:visitor_country": "US" }, "b"],
    ["en-US", {}, "b"],
    ["de-DE", {}, "a"],
  ] satisfies Array<[string, Record<string, string>, "a" | "b"]>)(
    "starts from the ready country, falling back to %s when absent (%j)", (language, ready, unit) => {
      const page = mountNumbers([authored(weight)], language, "field", {}, { ready });
      expect(page.button(unit).getAttribute("aria-pressed")).toBe("true");
    },
  );

  it("keeps the unit the visitor typed in when country data arrives later", () => {
    const { button, proxy, setCountry } = mountNumbers([authored(weight)], "en-US");
    proxy().value = "151";
    proxy().fire("input");
    setCountry("DE", "ready:country");
    expect(button("b").getAttribute("aria-pressed")).toBe("true");
    expect(proxy().value).toBe("151");
  });

  it("sends stored values during typing and on blur or switch without copying the engine marker", () => {
    const { section, inputs: [input], proxy, button, writes, hooks, components } = mountNumbers([authored({ ...weight, start: "b" })]);
    expect(section.querySelectorAll("[data-lg-input]")).toEqual([input]);
    expect(input!.getAttribute("type")).toBe("text");
    expect(input!.getAttribute("aria-hidden")).toBe("true");
    expect(input!.style.display).toBe("none");
    expect(input).toHaveProperty("tabIndex", -1);
    expect(proxy()).toHaveProperty("inputMode", "decimal");
    expect(button("b").getAttribute("aria-pressed")).toBe("true");
    const comp = components[0]!;
    const expected = Math.round((160 / 2.205) / 0.5) * 0.5;
    proxy().value = "160";
    proxy().fire("input");
    proxy().fire("blur");
    expect(hooks.formatText("Minimum 30.", comp)).toBe(`Minimum ${Math.round(30 * 2.205)} lbs.`);
    expect(hooks.formatText("Enter a number.", comp)).toBeUndefined();
    button("a").click();
    expect(writes).toEqual(["input", "change", "change"].map(type => [type, "saved_size", String(expected)]));
    expect(proxy().value).toBe(String(expected));
    expect(hooks.formatText("Minimum 30.", comp)).toBeUndefined();
    for (const text of ["0", ""]) {
      proxy().value = text;
      proxy().fire("input");
      expect(input!.value).toBe(text);
    }
  });

  it("reads a restored height and preserves its stored precision through display-only changes", () => {
    const { proxy, inputs: [input], writes, button, enter } = mountNumbers([authored(height)], "en", "field", { saved_size: 171 });
    expect([proxy("ft").value, proxy("in").value]).toEqual(["5", "7"]);
    expect(writes).toEqual([]);
    proxy("in").fire("blur");
    button("a").click();
    expect(proxy().value).toBe("171");
    input!.value = "182";
    enter();
    expect(proxy().value).toBe("182");
    button("b").click();
    expect([proxy("ft").value, proxy("in").value]).toEqual(["6", "0"]);
    proxy("ft").value = "5";
    proxy("ft").fire("input");
    proxy("in").value = "7";
    proxy("in").fire("input");
    expect(input!.value).toBe(String(Math.round((5 * 30.48 + 7 * 2.54) / 0.5) * 0.5));
  });

  it("publishes by question key and internal field, follows late country data, and honors a manual choice", () => {
    const second = { ...authored(length), question_id: "q_length", question_key: "length", internal_field: "saved_length" };
    const { button, setCountry, unitsChosen, readyChanges, window, actions, writes } = mountNumbers([authored(weight), second], "en-Latn-US");
    const unit = (question_key: string) => {
      const use = vi.fn();
      actions[ACTION_UNIT]!({ question_key, use });
      return use.mock.calls[0]![0];
    };
    expect(window[DYN_READY_GLOBAL]).toEqual({
      "ready:unit_saved_size": "alt", "ready:unitlabel_saved_size": "lbs",
      "ready:unit_saved_length": "base", "ready:unitlabel_saved_length": "in",
    });
    expect([unit("size"), unit("length")]).toEqual(["lbs", "in"]);
    expect(readyChanges).toEqual([
      ["ready:unit_saved_size", "ready:unitlabel_saved_size"], ["ready:unit_saved_length", "ready:unitlabel_saved_length"],
    ]);
    button("b").click();
    setCountry("DE");
    expect(unit("size")).toBe("kg");
    expect(window[DYN_READY_GLOBAL]?.["ready:unit_saved_size"]).toBe("base");
    expect(window[DYN_READY_GLOBAL]?.["ready:unitlabel_saved_size"]).toBe("kg");
    expect(button("a").getAttribute("aria-pressed")).toBe("true");
    expect(writes).toEqual([]);
    button("b").click();
    setCountry("GB");
    expect(unit("size")).toBe("lbs");
    expect(unit("length")).toBe("in");
    expect(window[DYN_READY_GLOBAL]?.["ready:unit_saved_size"]).toBe("alt");
    expect(unitsChosen).toEqual([
      { question_key: "size", unit: "lbs" }, { question_key: "length", unit: "in" },
      { question_key: "size", unit: "kg" }, { question_key: "size", unit: "lbs" },
    ]);
    expect(readyChanges.filter(ids => ids[0] === "ready:unit_saved_size")).toHaveLength(3);
  });

  it("applies the theme or question big look, including a look without units", () => {
    const override = mountNumbers([authored(weight, big)], "de", "field");
    expect(override.button("a").getAttribute("aria-pressed")).toBe("true");
    expect(override.proxy().closest('[data-l2-look="big"]')).toBeTruthy();
    const themed = mountNumbers([authored(weight)], "en", "big");
    expect(themed.proxy().closest('[data-l2-look="big"]')).toBeTruthy();
    const lookOnly = mountNumbers([{ ...question, props: { dyn: { number_look: big } } }]);
    expect(lookOnly.inputs[0]!.getAttribute("data-l2-look")).toBe("big");
    expect(lookOnly.section.querySelector("[data-l2-proxy]")).toBeNull();
    const standard = mountNumbers([question]);
    expect(standard.section.querySelector("[data-l2-look]")).toBeNull();
  });
});
