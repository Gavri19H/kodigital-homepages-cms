import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
const { config: legacy } = JSON.parse(readFileSync(fixture, "utf8")) as { config: LeadgenPublicConfig };
const stepper = { number_look: { look: "stepper" } };
const big = { number_look: { look: "big" } };
function number(props: Record<string, unknown> = {}): LeadgenComponentNode {
  return { type: "NumberInputQuestion", question_id: "q_weight", question_key: "weight", internal_field: "weight_kg",
    props: { label: "Weight", min: 30, max: 250, step: 0.1, dyn: stepper, ...props } };
}
const slider: LeadgenComponentNode = {
  type: "NumberRangeQuestion", question_id: "q_range", internal_field: "range",
  props: { slider_type: "stepper", min: -5, max: 250, step: 0.1, default: 82 },
};
const render = (parts: LeadgenComponentNode[]) => renderSectionComponents(parts, defaultFunnelDesign);
function configFor(parts: LeadgenComponentNode[]): LeadgenPublicConfig {
  return { ...legacy, sections: [{ ...legacy.sections[0]!, components: projectSectionComponents(parts) }] };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
let classicNumber: string, classicSlider: string;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  classicNumber = render([number({ dyn: undefined })]);
  classicSlider = render([slider]);
  registerDynamicLanes([l1, l2]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

async function visit(...parts: LeadgenComponentNode[]) {
  const config = configFor(parts);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' +
    '<section data-lg-section data-lg-index="0">' + render(parts) + '</section></main><script id="lg-config" type="application/json">' +
    JSON.stringify(config) + '</script></body></html>');
  document.readyState = "loading";
  function insert(parent: MiniNode, child: MiniNode, before: MiniNode | null) {
    child.parentNode?.removeChild(child);
    parent.childNodes.splice(before ? parent.childNodes.indexOf(before) : parent.childNodes.length, 0, child);
    child.parentNode = parent;
    return child;
  }
  function wire(el: MiniNode) {
    const sibling = () => el.parentNode?.children[el.parentNode.children.indexOf(el) + 1] ?? null;
    return Object.defineProperties(Object.assign(el, {
      dataset: {}, ownerDocument: document, type: el.getAttribute("type"),
      contains: (node: MiniNode) => el === node || el.all().includes(node),
      insertBefore: (node: MiniNode, before: MiniNode | null) => insert(el, node, before),
      before: (node: MiniNode) => insert(el.parentNode!, node, el),
      after: (node: MiniNode) => insert(el.parentNode!, node, sibling()),
      append(...nodes: (MiniNode | string)[]) {
        for (const node of nodes) el.appendChild(typeof node === "string" ? document.createTextNode(node) : node);
      },
      dispatchEvent: (event: Event) => !el.fire(event.type).defaultPrevented,
    }), {
      id: { get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id) },
      nextElementSibling: { get: sibling }, parentElement: { get: () => el.parentNode },
    });
  }
  document.root.all().forEach(wire);
  document.createElement = tag => wire(new MiniNode(tag));
  const window = Object.assign(new EventTarget(), {
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined,
    __LG_DYN_READY__: undefined as Record<string, unknown> | undefined,
  });
  const warn = vi.fn();
  const context = createContext({
    window, document, location: new URL("https://preview.invalid/"), crypto, navigator: { language: "en" },
    Event, CustomEvent, URLSearchParams, queueMicrotask, CSS: { escape: String }, Node: { TEXT_NODE: 3 },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    getComputedStyle: () => ({ getPropertyValue: () => "" }), addEventListener: window.addEventListener.bind(window),
    setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { warn },
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, context);
  for (const name of packsFor(config).first) runInContext(assets.packs[name]!.js, context);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls).toEqual([]);
  const input = document.querySelector("input[data-lg-input]")!;
  function button(direction: string) {
    const control = document.querySelector(`[data-lg-step="${direction}"]`);
    expect(control, direction + " button on the rendered question").toBeTruthy();
    return control!;
  }
  return { document, input, button, answers: () => window.__LG_ENGINE__!.getAnswers(), ready: () => window.__LG_DYN_READY__ };
}

function type(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
}

it("accepts Stepper on Number, keeps Big number on Number and Amount, and loads inputs only for Stepper", () => {
  const amount: LeadgenComponentNode = { ...number(), type: "CurrencyInputQuestion" };
  expect(validateSectionContent({ components: [number()] }).errors).toEqual([]);
  expect(projectSectionComponents([number()])[0]!.dyn).toEqual(stepper);
  // contract L5b-INT4-1 (pack split), L5b-INT4-1: the stepper draws in l1-stepper.
  expect(packsFor(configFor([number()])).first).toContain("l1-stepper");
  expect(validateSectionContent({ components: [amount] }).errors).toContainEqual(expect.objectContaining({
    path: "components[0].props.dyn.number_look.look", code: "invalid_number_look", message: expect.stringMatching(/Big number.*Stepper/),
  }));
  expect(projectSectionComponents([amount])[0]!.dyn).toBeUndefined();
  for (const part of [number({ dyn: big }), { ...number({ dyn: big }), type: amount.type }]) {
    expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
    expect(projectSectionComponents([part])[0]!.dyn).toEqual(big);
    expect(packsFor(configFor([part])).first).toEqual(["l2-units"]);
  }
});

it("keeps an unconfigured Number's markup and classic engine selection", () => {
  const parts = [number({ dyn: undefined })];
  expect(render(parts)).toBe(classicNumber);
  expect(render([number({ dyn: big })])).toBe(classicNumber);
  expect(usesDynamic(configFor(parts))).toBe(false);
  expect(packsFor(configFor(parts))).toEqual({ first: [], later: [] });
});

it("flanks the editable text input with the slider's accessible buttons and mirrors its authored limits", async () => {
  const { input, button, document, answers } = await visit(number());
  const row = document.querySelector(".lg-range-stepper-row");
  const dec = button("dec"), inc = button("inc");
  expect(row?.children).toEqual([dec, input, inc]);
  expect(document.querySelectorAll("[data-lg-question]")).toEqual([row]);
  expect(document.querySelector('[data-question-id="q_weight"]')).toBe(row);
  for (const [el, direction, label] of [[dec, "dec", "Decrease"], [inc, "inc", "Increase"]] as const) {
    expect(el.className).toBe("lg-range-stepper-btn lg-range-stepper-" + direction);
    expect([el.tagName, el.getAttribute("type"), el.getAttribute("aria-label")]).toEqual(["BUTTON", "button", label]);
  }
  expect([dec.textContent, inc.textContent]).toEqual(["−", "＋"]);
  expect(input.getAttribute("type")).toBe("text");
  expect(["min", "max", "step"].map(attr => input.getAttribute(attr))).toEqual(["30", "250", "0.1"]);
  expect(answers()).toEqual({});
  type(input, "123.4");
  expect(answers()).toEqual({ weight_kg: "123.4" });
});

it.each([[0, "inc"], [0, "dec"], [-5, "inc"], [-5, "dec"]] as const)(
  "starts an empty box at %i on its first %s tap", async (min, direction) => {
    const { input, button, answers } = await visit(number({ min, step: 1 }));
    expect(input.value).toBe("");
    expect(button(direction).disabled).toBe(false);
    button(direction).click();
    expect([input.value, answers().weight_kg]).toEqual([String(min), String(min)]);
    expect(button("dec").getAttribute("aria-disabled")).toBe("true");
  },
);

it("steps twice from 82 by 0.1 without storing a floating-point tail", async () => {
  const { input, button, answers } = await visit(number());
  type(input, "82");
  for (const expected of ["82.1", "82.2"]) {
    button("inc").click();
    expect([input.value, answers().weight_kg]).toEqual([expected, expected]);
  }
  button("dec").click();
  expect(answers().weight_kg).toBe("82.1");
  const fine = await visit(number({ min: 0, step: 2.5e-7 }));
  type(fine.input, "3e-7");
  for (const expected of ["5.5e-7", "8e-7"]) {
    fine.button("inc").click();
    expect(fine.answers().weight_kg).toBe(expected);
  }
});

it("clamps crossed bounds and updates disabled and aria-disabled after taps and typing", async () => {
  const { input, button, answers } = await visit(number());
  const dec = button("dec"), inc = button("inc");
  function bounds(down: boolean, up: boolean) {
    expect([dec.disabled, dec.getAttribute("aria-disabled"), inc.disabled, inc.getAttribute("aria-disabled")])
      .toEqual([down, String(down), up, String(up)]);
  }
  type(input, "249.99");
  inc.click();
  expect(answers().weight_kg).toBe("250");
  bounds(false, true);
  inc.click();
  expect(input.value).toBe("250");
  type(input, "30.01");
  bounds(false, false);
  dec.click();
  expect(answers().weight_kg).toBe("30");
  bounds(true, false);
  type(input, "");
  bounds(false, false);
});

it("uses a step of one when omitted and restarts non-numeric entries at the lowest value", async () => {
  const { input, button, answers } = await visit(number({ min: -5, step: undefined }));
  for (const value of ["oops", "Infinity", "  "]) {
    type(input, value);
    button("inc").click();
    expect(answers().weight_kg).toBe("-5");
  }
  button("inc").click();
  expect(answers().weight_kg).toBe("-4");
});

it("keeps the kg/lbs switch typeable and steps the stored kg using its original limits", async () => {
  // A separately authored input look loads l1-inputs before the unit editor.
  for (const other of [{}, { input_look: { text_box: "centre" } }]) {
    const { document, input, button, answers, ready } = await visit(number({
      step: 1, dyn: { ...other, ...stepper, units: { pair: "kg_lbs", start: "a" } },
    }));
    const proxy = () => document.querySelector("[data-l2-proxy]")!;
    const unit = (side: string) => document.querySelector(`[data-l2-unit="${side}"]`)!.click();
    expect(proxy().closest(".lg-range-stepper-row")).toBe(input.closest(".lg-range-stepper-row"));
    type(proxy(), "249");
    unit("b");
    expect(proxy().value).toBe("549");
    expect(["min", "max", "step"].map(attr => input.getAttribute(attr))).toEqual(["30", "250", "1"]);
    button("inc").click();
    expect([answers().weight_kg, input.value, proxy().value]).toEqual(["250", "250", "551"]);
    expect(button("inc").disabled).toBe(true);
    type(proxy(), "220.4");
    expect([answers().weight_kg, proxy().value]).toEqual(["100", "220.4"]);
    expect(ready()?.["ready:exact_weight_kg"]).toBeCloseTo(220.4 / 2.205);
    button("dec").click();
    expect([answers().weight_kg, proxy().value]).toEqual(["99", "218"]);
    button("inc").click();
    unit("a");
    expect([input.value, proxy().value]).toEqual(["100", "100"]);
    unit("b");
    expect(proxy().value).toBe("221");
    expect(ready()?.["ready:exact_weight_kg"]).toBeUndefined();
  }
});

it("preserves the slider's classic markup and arithmetic when the Number stepper runs on the same page", async () => {
  expect(render([slider])).toBe(classicSlider);
  for (const parts of [[slider], [slider, number()]]) {
    const { input, button, answers } = await visit(...parts);
    expect(input.getAttribute("type")).toBe("range");
    for (const expected of ["82.1", "82.19999999999999"]) {
      button("inc").click();
      expect([input.value, answers().range]).toEqual([expected, expected]);
    }
    expect(answers().weight_kg).toBeUndefined();
  }
});
