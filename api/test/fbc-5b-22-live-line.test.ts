import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { variablesArea, type L1Calc } from "../src/public/leadgen/dynamic/l1/area";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const calculations: L1Calc[] = [
  { id: "c1", label: "BMI", tree: { op: "div", args: [{ var: "answer:weight" }, {
    op: "pow", args: [{ op: "div", args: [{ var: "answer:height" }, { num: 100 }] }, { num: 2 }],
  }] } },
  { id: "c2", label: "BMI band", tree: { op: "if",
    cond: { groups: [{ field: "dyn:l1:calc_c1", op: "gte", value: 25 }] },
    args: [{ text: "Overweight" }, { text: "Normal" }] } },
  { id: "c3", label: "Weight to lose", unit_from: "answer:goal",
    tree: { op: "sub", args: [{ var: "answer:weight" }, { var: "answer:goal" }] } },
  { id: "c4", label: "Fraction to lose", tree: { op: "div", args: [{ var: "calc:c3" }, { var: "answer:weight" }] } },
  { id: "c5", label: "Age", tree: { op: "sub", args: [{ var: "ready:current_year" }, { var: "answer:birth" }] } },
  { id: "c6", label: "Weeks from today", tree: { op: "div",
    args: [{ op: "days_between", args: [{ var: "ready:today" }, { var: "answer:target" }] }, { num: 7 }] } },
];

type Settings = Record<string, unknown>;
const bmi = {
  shows: "calc:c1", title: "Your BMI is {{v:bmi}}: {{v:band}}", band: "calc:c2",
  spans: { bmi: { var: "calc:c1", format: "dec1" } }, shows_when: "as_soon_as_the_answer_is_valid",
};
const weeks = { line: "That’s {{v:weeks}} weeks from today.", spans: { weeks: { var: "calc:c6" } } };
const next: LeadgenComponentNode = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const back: LeadgenComponentNode = { type: "BackButton", question_id: "back", props: { label: "Back" } };

function question(key: string, under?: Settings, props: Settings = {}): LeadgenComponentNode {
  return {
    type: key === "target" ? "DateQuestion" : "NumberInputQuestion",
    question_id: "q_" + key, question_key: key, internal_field: "saved_" + key,
    props: { ...props, ...(under && { dyn: { ...(props.dyn as Settings), live_line: { live_line_under: under } } }) },
  };
}

function render(pages: LeadgenComponentNode[][], calcs: L1Calc[] = []) {
  const resolved = makeResolved(pages.map((_, i) => ({ public_id: "lgs_screen_" + i, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  pages.forEach((components, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components }), continue_mode: "button",
  }));
  const area = { v: 1, calcs, timers: [], samples: {} };
  expect(variablesArea.validate(area)).toEqual([]);
  const variables = variablesArea.project(area);
  if (variables) resolved.dyn = { quote: { variables } };
  const design = getFunnelDesign();
  return { config: buildPublicConfig(resolved, design), html: renderVariantSectionsHtml(resolved.sections, design, null) };
}

const plain = [[question("weight"), question("target")]];
let classic: ReturnType<typeof render>;
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 9, 12));
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  try { classic = render(plain); } finally { vi.unstubAllGlobals(); }
  registerDynamicLanes([l1, l2]);
  assets = await buildDynamicRuntime(); // Compile this checkout in memory.
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.useRealTimers(); });

async function visit(pages: LeadgenComponentNode[][], calcs = calculations, lateCalc = false) {
  const { html, config } = render(pages, calcs);
  const document = miniDocument('<html lang="en"><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + html +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config).replace(/</g, "\\u003c") + "</script></body></html>");
  document.readyState = "loading";
  // Browser tree operations used by the real engine, date controls and unit switch.
  function wire(el: MiniNode) {
    function insert(child: MiniNode, before: MiniNode | null) {
      child.parentNode?.removeChild(child);
      el.childNodes.splice(before ? el.childNodes.indexOf(before) : el.childNodes.length, 0, child);
      child.parentNode = el;
      return child;
    }
    return Object.defineProperties(Object.assign(el, {
      ownerDocument: document, dataset: {}, insertBefore: insert,
      contains: (child: MiniNode) => child === el || el.all().includes(child),
      append(...children: Array<MiniNode | string>) {
        for (const child of children) el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
      },
      after(child: MiniNode) {
        const parent = el.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, child);
        child.parentNode = parent;
      },
      replaceChild(child: MiniNode, old: MiniNode) { insert(child, old); return el.removeChild(old); },
      dispatchEvent(event: Event) { return !el.fire(event.type).defaultPrevented; },
    }), {
      id: { get: () => el.getAttribute("id") ?? "", set: (v: string) => el.setAttribute("id", v) },
      type: { get: () => el.getAttribute("type") ?? "", set: (v: string) => el.setAttribute("type", v) },
      parentElement: { get: () => el.parentNode },
      nextElementSibling: { get: () => el.parentNode?.children[el.parentNode.children.indexOf(el) + 1] ?? null },
      previousElementSibling: { get: () => el.parentNode?.children[el.parentNode.children.indexOf(el) - 1] ?? null },
    });
  }
  document.root.all().forEach(wire);
  document.createElement = tag => wire(new MiniNode(tag));
  type Engine = { getAnswers(): Record<string, unknown>; getState(): { section_index: number } };
  const window = Object.assign(new EventTarget(), { __LG_ENGINE__: undefined as Engine | undefined });
  const warn = vi.fn();
  const context = createContext({
    window, document, Date, location: new URL("https://example.test/"), navigator: { language: "en" },
    crypto, URLSearchParams, URL, Event, CustomEvent, CSS: { escape: String }, Node: { TEXT_NODE: 3 },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, getComputedStyle: () => ({ getPropertyValue: () => "" }),
    addEventListener: window.addEventListener.bind(window), setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { warn },
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, context);
  const { first, later } = packsFor(config);
  const loadCalc = () => runInContext(assets.packs["l1-calc"]!.js, context);
  for (const pack of [...first, ...later]) {
    if (!lateCalc || pack !== "l1-calc") runInContext(assets.packs[pack]!.js, context);
  }
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  expect(warn).not.toHaveBeenCalled();

  const find = (selector: string) => document.querySelector(selector)!;
  const input = (key: string) => find(`[data-lg-question="q_${key}"]`);
  function type(key: string, value: string) {
    const control = input(key);
    const target = control.parentNode!.querySelector('[data-l2-proxy="value"]') ?? control;
    target.value = value;
    target.fire("input");
  }
  function line(key: string) {
    const box = input(key).closest(".lg-field-boxed") ?? input(key).parentNode!;
    return box.querySelector("[data-l1-live-line]");
  }
  function feedback(key: string) {
    const el = line(key);
    return el && !el.closest("[hidden]") ? el.textContent : null;
  }
  return { find, input, type, line, feedback, loadCalc, engine: window.__LG_ENGINE__!, warn };
}

it("validates picked calculations, text chips and timing on their supported parts", () => {
  const group = dynOptionGroups().find(def => def.key === "live_line");
  expect(group?.forTypes).toEqual(["NumberInputQuestion", "DateQuestion"]);
  for (const [key, under] of [["weight", bmi], ["target", weeks]] as const) {
    const part = question(key, under);
    expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
    const { config } = render([[part]], calculations);
    expect(config.sections[0]!.components[0]!.dyn?.live_line).toMatchObject({ live_line_under: under });
    // contract L5b-INT4-1 (pack split), L5b-INT4-1: the live line draws in l1-stepper.
    expect(packsFor(config).first).toEqual(expect.arrayContaining(["l1", "l1-calc", "l1-stepper"]));
  }
  expect(group!.valuePacks!({ live_line_under: weeks })).toContain("l1-calc");
  expect(group!.valuePacks!({ live_line_under: { line: "{{v:a}}", spans: { a: { var: "answer:goal" } } } })).not.toContain("l1-calc");
  const invalid = [
    { ...bmi, band: "BMI band" }, { ...bmi, band: "answer:weight" }, { ...bmi, shows: "weight / height" },
    { ...bmi, shows_when: "on_blur" }, { ...bmi, title: "Your BMI is {{v:missing}}" },
    { ...weeks, spans: { weeks: { var: "weeks from today" } } },
    { ...weeks, spans: { weeks: { var: "calc:c6", round: "tenths" } } },
  ];
  for (const under of invalid) {
    expect(group!.validate({ live_line_under: under }, question("weight"))).not.toEqual([]);
    expect(group!.project({ live_line_under: under }, question("weight"))).toBeUndefined();
  }
});

it("matches classic Number and Date markup and configuration when the line and Values are absent", () => {
  for (const pages of [plain, [[question("weight", undefined, { dyn: { live_line: {} } }), question("target")]]]) {
    const result = render(pages);
    expect(result).toEqual(classic);
    expect(usesDynamic(result.config)).toBe(false);
    expect(packsFor(result.config)).toEqual({ first: [], later: [] });
  }
  const withValues = packsFor(render(plain, calculations).config);
  expect(withValues).toEqual({ first: ["l1", "l1-calc"], later: [] });
});

it("omits saved live lines on a funnel without Values, including grid children, and preserves independent settings", () => {
  const grid = (part: LeadgenComponentNode): LeadgenComponentNode => ({
    type: "QuestionGrid", question_id: "questions", children: [part, question("height")],
  });
  const saved = render([[question("weight", bmi), grid(question("target", weeks))]]);
  const original = render([[question("weight"), grid(question("target"))]]);
  expect(saved.html).toBe(original.html);
  expect(saved.config).toEqual(original.config);
  expect(usesDynamic(saved.config)).toBe(false);
  expect(packsFor(saved.config)).toEqual({ first: [], later: [] });

  const independent = { dyn: { input_look: { text_box: "centre" } } };
  const styled = render([[question("weight", bmi, independent)]]);
  expect(styled).toEqual(render([[question("weight", undefined, independent)]]));
  expect(packsFor(styled.config).first).toEqual(["l1-inputs"]);
});

it("updates BMI and the conditional band on the first screen and clears invalid or empty answers", async () => {
  const page = await visit([[question("height"), question("weight", bmi, { min: 30, max: 250 }), next], [back]]);
  page.type("weight", "80");
  expect(page.feedback("weight")).toBeNull(); // Height is still missing.
  page.type("height", "170");
  expect(page.feedback("weight")).toBe("Your BMI is 27.7: Overweight");
  for (const [value, message] of [["7", null], ["70", "Your BMI is 24.2: Normal"],
    ["71", "Your BMI is 24.6: Normal"], ["72.5", "Your BMI is 25.1: Overweight"], ["270", null],
    ["80", "Your BMI is 27.7: Overweight"], ["", null]] as const) {
    page.type("weight", value);
    expect(page.feedback("weight")).toBe(message);
    expect(page.engine.getState().section_index).toBe(0);
    expect(page.engine.getAnswers().saved_weight).toBe(value);
  }
  expect(page.warn).not.toHaveBeenCalled();
});

it("fills the title and line from Values and follows the selected unit in both directions", async () => {
  const goal = question("goal", {
    title: "Your target", line: "That’s {{v:loss}} to lose ({{v:percent}})",
    spans: { loss: { var: "calc:c3", format: "unit_visitor", round: "whole" }, percent: { var: "calc:c4", format: "percent" } },
  }, { min: 1, step: 1, dyn: { units: { pair: "kg_lbs", start: "a" } } });
  const page = await visit([[question("weight"), goal]]);
  page.type("weight", "80");
  page.type("goal", "65");
  const line = page.line("goal")!;
  expect(line?.children.map(el => el.textContent)).toEqual(["Your target", "That’s 15 kg to lose (19%)"]);
  page.find('[data-l2-unit="b"]').click();
  expect(line.textContent).toContain("That’s 33 lbs to lose (19%)");
  page.type("goal", "140");
  expect(line.textContent).toContain("That’s 36 lbs to lose (21%)");
  const roundedGoal = page.engine.getAnswers().saved_goal;
  page.type("goal", "139.7");
  expect(page.engine.getAnswers().saved_goal).toBe(roundedGoal);
  expect(line.textContent).toContain("That’s 37 lbs to lose (21%)");
  page.type("goal", "140");
  page.find('[data-l2-unit="a"]').click();
  expect(line.textContent).toContain("That’s 17 kg to lose (21%)");
  page.type("goal", "80");
  expect(line.textContent).toContain("That’s 0 kg to lose (0%)");
  page.type("goal", "");
  expect(page.feedback("goal")).toBeNull();
  expect(page.warn).not.toHaveBeenCalled();
});

it("shows age and weeks from today on the last screen, follows date validity and restores the line on return", async () => {
  const age = question("birth", { line: "Age: {{v:age}}", spans: { age: { var: "calc:c5" } } });
  const target = question("target", weeks, { min: "2026-12-09", max: "2027-06-30" });
  const page = await visit([[age, next], [target, back]]);
  page.type("birth", "1982");
  expect(page.feedback("birth")).toBe("Age: 44");
  page.find("[data-lg-continue]").click();
  expect(page.engine.getState().section_index).toBe(1);
  for (const [value, message] of [["2026-12-08", null], ["2026-12-30", "That’s 3 weeks from today."],
    ["2027-01-06", "That’s 4 weeks from today."], ["2027-07-01", null], ["", null],
    ["2026-12-09", "That’s 0 weeks from today."]] as const) {
    page.type("target", value);
    expect(page.feedback("target")).toBe(message);
    expect(page.engine.getState().section_index).toBe(1);
  }
  page.find("[data-lg-back]").click();
  expect(page.feedback("birth")).toBe("Age: 44");
  page.find("[data-lg-continue]").click();
  expect(page.feedback("target")).toBe("That’s 0 weeks from today.");
  expect(page.warn).not.toHaveBeenCalled();
});

it("hides a bare Date part’s feedback with the part and reveals its retained answer", async () => {
  const target = { ...question("target", weeks), conditional: { when: "saved_show", op: "eq", value: "1" } as const };
  const error: LeadgenComponentNode = { type: "ValidationError", question_id: "date_error", internal_field: "saved_target" };
  const page = await visit([[question("show"), target, error]]);
  page.type("show", "1");
  page.type("target", "2027-01-13");
  expect(page.feedback("target")).toBe("That’s 5 weeks from today.");
  page.type("show", "0");
  expect(page.input("target").hidden).toBe(true);
  expect(page.feedback("target")).toBeNull();
  expect(page.engine.getAnswers().saved_target).toBe("2027-01-13");
  page.type("show", "1");
  expect(page.feedback("target")).toBe("That’s 5 weeks from today.");
});

it("fills an already typed answer when the calculation pack arrives", async () => {
  const page = await visit([[question("target", weeks)]], calculations, true);
  page.type("target", "2026-12-23");
  expect(page.feedback("target")).toBeNull();
  page.loadCalc();
  expect(page.feedback("target")).toBe("That’s 2 weeks from today.");
  expect(page.warn).not.toHaveBeenCalled();
});

it("preserves After Continue without revealing the line early or holding navigation", async () => {
  const after = question("weight", { ...bmi, shows_when: "after_continue" });
  expect(validateSectionContent({ components: [after] }).errors).toEqual([]);
  const page = await visit([[question("height"), after, next], [back]]);
  page.type("height", "170");
  page.type("weight", "80");
  expect(page.feedback("weight")).toBeNull();
  page.find("[data-lg-continue]").click();
  expect(page.engine.getState().section_index).toBe(1);
});
