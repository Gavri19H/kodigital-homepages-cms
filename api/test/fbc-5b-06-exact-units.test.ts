import { webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { buildSync } from "esbuild";
import { expect, it, vi } from "vitest";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import type { Units } from "../src/public/leadgen/dynamic/l2/shared/types";
import { packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import type { CalcNode } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

function bundle(contents: string): string {
  return buildSync({
    stdin: { resolveDir: fileURLToPath(new URL("../src/public/leadgen", import.meta.url)), contents },
    bundle: true, format: "iife", globalName: "fixture", write: false,
    define: { __LG_DYN__: "true" }, target: "es2019",
  }).outputFiles[0]!.text;
}

const engine = bundle(`
  import "./dynamic/client/registry";
  export { bootLeadgenRuntime } from "./runtime/engine";
`);
const sourcePacks: Record<string, string> = {
  l1: bundle('import "./dynamic/l1/client/pack"'),
  "l1-calc": bundle('import "./dynamic/l1/client/pack-calc"'),
  "l2-units": bundle('import "./dynamic/l2/client/pack-units"'),
};

function number(key: string, field: string, step: number, units?: Units): LeadgenComponentNode {
  return {
    type: "NumberInputQuestion", question_id: "q_" + key, question_key: key, internal_field: field,
    props: { label: key, min: 0, step, ...(units && { dyn: { units } }) },
  };
}

function bmi(weight: string): CalcNode {
  return { op: "div", args: [{ var: weight }, { op: "pow", args: [
    { op: "div", args: [{ var: "answer:height" }, { num: 100 }] }, { num: 2 },
  ] }] };
}

function bmiText(questionId: string): LeadgenComponentNode {
  return {
    type: "TextBlock", question_id: questionId, props: { role: "body", text: "BMI {{v:bmi}}",
      dyn: { vars: { spans: { bmi: { var: "calc:bmi", format: "dec1", fallback: "pending" } } } } },
  };
}

async function visit({ step = 1, units = true, sharedField = false } = {}) {
  registerDynamicLanes([l1, l2]);
  const nodes: LeadgenComponentNode[] = [
    number("weight", "weight_kg", step, units ? { pair: "kg_lbs", start: "b" } : undefined),
    { type: "ValidationError", question_id: "weight_error", internal_field: "weight_kg", props: { text: "Enter your weight" } },
    number("height", "height_cm", step, units ? { pair: "cm_ftin", start: "a" } : undefined),
    bmiText("bmi"),
  ];
  const pages = [nodes];
  if (sharedField) {
    nodes.push({ type: "ContinueButton", question_id: "next", props: { label: "Continue" } });
    pages.push([number("review_weight", "weight_kg", step), bmiText("review_bmi")]);
  }
  const sections: LeadgenPublicConfig["sections"] = pages.map((components, index) => {
    expect(validateSectionContent({ components }).errors).toEqual([]);
    return {
      section_public_id: `measurements_${index}`, section_index: index, headline: "", continue_mode: "button",
      address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
      components: projectSectionComponents(components),
    };
  });
  const id = "00000000000000000000000001";
  const config: LeadgenPublicConfig = {
    quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
    funnel_name: "BMI", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "control",
    traffic_allocation_bp: 10000, assignment_reason: "single_control", sections,
    dyn: { quote: { variables: { calcs: [
      { id: "bmi", tree: bmi("answer:weight") },
      { id: "bmi_field", tree: bmi("answer:weight_kg") },
      { id: "bmi_id", tree: bmi("answer:q_q_weight") },
      ...(sharedField ? [{ id: "bmi_review", tree: bmi("answer:review_weight") }] : []),
    ] } } },
  };
  const html = pages.map((components, index) =>
    `<section data-lg-section data-lg-index="${index}" data-lg-section-id="${sections[index]!.section_public_id}" ${index ? "hidden" : ""}>
      ${renderSectionComponents(components, defaultFunnelDesign)}
    </section>`).join("");
  const document = Object.assign(miniDocument(`<html lang="en"><head></head><body>
    <main id="lg-funnel-root" data-lg-preview="1">${html}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script>
  </body></html>`), { readyState: "loading", cookie: "", referrer: "" });

  // Fill the DOM gaps the real registry, renderer and delegated input listener use.
  function withBrowserMethods(node: MiniNode) {
    return Object.defineProperties(Object.assign(node, {
      ownerDocument: document,
      dataset: {},
      append(...children: Array<MiniNode | string>) {
        for (const child of children) node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
      },
      after(next: MiniNode) {
        const parent = node.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(node) + 1, 0, next);
        next.parentNode = parent;
      },
      replaceChild(next: MiniNode, previous: MiniNode) {
        node.childNodes.splice(node.childNodes.indexOf(previous), 1, next);
        previous.parentNode = null;
        next.parentNode = node;
      },
      dispatchEvent(event: Event) { node.fire(event.type); return true; },
    }), {
      id: { set(value: string) { node.setAttribute("id", value); }, get() { return node.getAttribute("id") ?? ""; } },
      type: { set(value: string) { node.setAttribute("type", value); }, get() { return node.getAttribute("type") ?? ""; } },
      parentElement: { get() { return node.parentNode; } },
    });
  }
  for (const node of document.root.all()) withBrowserMethods(node);
  document.createElement = tag => withBrowserMethods(new MiniNode(tag));
  Object.assign(document.documentElement, { lang: "en" });
  const window = new EventTarget() as EventTarget & {
    __LG_DYN__: { vars(ref: string): unknown };
    __LG_ENGINE__: { getAnswers(): Record<string, unknown> };
  };
  const warn = vi.fn();
  const fetch = vi.fn(() => { throw new Error("Unexpected fetch"); });
  const sandbox = createContext({
    window, document, navigator: { language: "en" }, location: new URL("https://example.test/"),
    Event, CustomEvent, TextEncoder, URL, crypto: webcrypto, queueMicrotask, fetch,
    addEventListener: window.addEventListener.bind(window),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    console: { warn }, CSS: { escape: String }, Node: { TEXT_NODE: 3 },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    setTimeout: () => 1, clearTimeout: () => undefined,
  });
  const boot = runInContext(engine + "\nfixture.bootLeadgenRuntime", sandbox) as () => Promise<void>;
  const { first, later } = packsFor(config);
  const packs = [...first, ...later];
  for (const name of packs) runInContext(sourcePacks[name]!, sandbox);
  await boot();
  expect(warn.mock.calls).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");

  const control = (key: string) => document.querySelector(`[data-question-id="q_${key}"]`)!.parentNode!;
  const input = (key: string) => document.querySelector(`[data-question-id="q_${key}"]`)!;
  const proxy = (key: string, part = "value") => control(key).querySelector(`[data-l2-proxy="${part}"]`)!;
  const show = (key: string, unit: "a" | "b") => control(key).querySelector(`[data-l2-unit="${unit}"]`)!.click();
  function type(key: string, value: string, part = "value") {
    const target = proxy(key, part) ?? input(key);
    target.value = value;
    target.fire("input");
  }
  return {
    input, proxy, show, type, packs,
    next: () => document.querySelector("[data-lg-continue]")!.click(),
    screen: (index: number) => document.querySelector(`[data-lg-index="${index}"]`)!,
    answers: () => window.__LG_ENGINE__.getAnswers(),
    answer: (key: string) => window.__LG_DYN__.vars("answer:" + key),
    value: (id = "bmi") => window.__LG_DYN__.vars("calc:" + id),
    text: (id = "bmi") => document.querySelector(`[data-question-id="${id}"]`)!.textContent,
  };
}

it("shows BMI 34.5 for 220 lbs at 170 cm while recording the rounded 100 kg answer", async () => {
  const visitor = await visit();
  visitor.type("height", "170");
  visitor.type("weight", "220");
  expect(visitor.proxy("weight").value).toBe("220");
  expect(visitor.input("weight").getAttribute("aria-hidden")).toBe("true");
  expect(visitor.input("weight").value).toBe("100");
  expect(visitor.answers()).toEqual({ height_cm: "170", weight_kg: "100" });
  expect(visitor.answer("weight")).toBe("100");
  expect(visitor.text()).toBe("BMI 34.5");
  for (const id of ["bmi", "bmi_field", "bmi_id"]) {
    expect(visitor.value(id), id).toBeCloseTo((220 / 2.205) / (1.7 ** 2), 10);
  }
  visitor.type("weight", "220.4");
  expect(visitor.answers().weight_kg).toBe("100");
  expect(visitor.text()).toBe("BMI 34.6");
});

it("uses the last typed value across a unit round trip and replaces it on a later base edit", async () => {
  const visitor = await visit();
  visitor.type("height", "170");
  visitor.type("weight", "220");
  visitor.proxy("weight").fire("blur");
  visitor.show("weight", "a");
  expect(visitor.proxy("weight").value).toBe("100");
  expect.soft(visitor.text()).toBe("BMI 34.5");
  visitor.show("weight", "b");
  expect(visitor.proxy("weight").value).toBe("220");
  expect.soft(visitor.text()).toBe("BMI 34.5");
  visitor.show("weight", "a");
  visitor.type("weight", "100.4");
  expect(visitor.answers().weight_kg).toBe("100");
  expect.soft(visitor.text()).toBe("BMI 34.7");
  visitor.type("weight", "");
  expect(visitor.input("weight").value).toBe("");
  expect(visitor.answers().weight_kg).toBe("");
  expect(visitor.value()).toBeUndefined();
  expect(visitor.text()).toBe("BMI pending");
});

it("uses exact pounds and split feet and inches with a half-unit answer step", async () => {
  const visitor = await visit({ step: 0.5 });
  visitor.type("height", "170");
  visitor.type("weight", "221");
  expect(visitor.answers().weight_kg).toBe("100");
  expect.soft(visitor.text()).toBe("BMI 34.7");
  visitor.show("height", "b");
  visitor.type("height", "5", "ft");
  visitor.type("height", "7", "in");
  expect(visitor.answers()).toEqual({ height_cm: "170", weight_kg: "100" });
  expect.soft(visitor.value()).toBeCloseTo((221 / 2.205) / (((5 * 30.48 + 7 * 2.54) / 100) ** 2), 10);
  expect(visitor.text()).toBe("BMI 34.6");
});

it("uses the ordinary recorded number when a question has no unit switch", async () => {
  const visitor = await visit({ units: false });
  expect(visitor.packs).not.toContain("l2-units");
  visitor.type("height", "170");
  visitor.type("weight", "100.4");
  expect(visitor.answers()).toEqual({ height_cm: "170", weight_kg: "100.4" });
  expect(visitor.text()).toBe("BMI 34.7");
});

it("uses a later plain number edit for all calculations that share its recorded field", async () => {
  const visitor = await visit({ sharedField: true });
  visitor.type("height", "170");
  visitor.type("weight", "220");
  expect(visitor.text()).toBe("BMI 34.5");
  expect(visitor.answers().weight_kg).toBe("100");

  visitor.next();
  expect(visitor.screen(1).hidden).toBe(false);
  expect(visitor.text("review_bmi")).toBe("BMI 34.5");
  expect(visitor.input("review_weight").getAttribute("aria-hidden")).toBeNull();
  visitor.type("review_weight", "100");

  expect(visitor.answer("review_weight")).toBe("100");
  expect.soft(visitor.text("review_bmi")).toBe("BMI 34.6");
  for (const id of ["bmi_review", "bmi", "bmi_field"]) {
    expect.soft(visitor.value(id), id).toBeCloseTo(100 / (1.7 ** 2), 10);
  }
});
