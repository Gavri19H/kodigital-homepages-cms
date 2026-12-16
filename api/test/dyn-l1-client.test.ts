import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import { flattenComponents } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { sampleScope } from "../src/public/leadgen/dynamic/l1/samples";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import type { CalcNode, VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { walk } from "./fixtures/prod-config-fixture/r7-render.json";
import { createDb, env } from "./helpers/x06-a2-sqlite";

type Spans = Record<string, VarSpan>;
type Part = PublicSectionComponent;
type Page = { html: string; components?: Part[]; spans?: Spans };
type Calculation = { id: string; tree: CalcNode };
type VisitorWindow = EventTarget & {
  __LG_ASSIGNMENT__?: { variant_label: string };
  [DYN_READY_GLOBAL]: Record<string, unknown>;
  [GLOBAL_TEXT]: {
    fill(text: string, spans: Spans): string;
    format(value: unknown, format: string, ref?: string): string;
  };
};

function question(key: string, field: string, options: Partial<Part> = {}): Part {
  return { type: "TextInput", question_id: "q_" + key, question_key: key, internal_field: field, props: {}, ...options };
}

function textPart(id: string, spans: Spans): Part {
  return { type: "TextBlock", question_id: id, props: {}, dyn: { vars: { spans } } };
}

async function openQuote(
  pages: Page[], answers: Record<string, unknown> = {}, calcs: Calculation[] = [], ready?: Record<string, unknown>,
  latePack?: string, unit_from?: Record<string, string>,
) {
  const html = pages.map((page, i) => `<section${i ? " hidden" : ""}>${page.html}</section>`).join("");
  const document = Object.assign(miniDocument(`<html lang="fr-FR"><head></head><body>${html}</body></html>`), {
    referrer: "https://example.test/start",
  });
  // The real number and units packs install their own style sheets.
  const create = document.createElement;
  document.createElement = tag => tag === "style" ? Object.defineProperty(create(tag), "id", { writable: true }) : create(tag);
  Object.assign(document.head!, { append: (el: MiniNode) => document.head!.appendChild(el) });
  Object.assign(document.documentElement, { lang: "fr-FR" });
  for (const el of document.root.all()) {
    Object.assign(el, {
      dataset: {},
      replaceChild(next: MiniNode, previous: MiniNode) {
        const index = el.childNodes.indexOf(previous);
        if (index < 0) throw new Error("Expected a child of the template's parent");
        el.removeChild(previous);
        el.childNodes.splice(index, 0, next);
        next.parentNode = el;
        return previous;
      },
    });
  }
  const window = new EventTarget() as VisitorWindow;
  if (ready) window[DYN_READY_GLOBAL] = ready;
  const events: string[][] = [];
  window.addEventListener(EVENT_DYN_VARS, event => events.push((event as CustomEvent).detail.ids));
  const fetch = vi.fn<() => Promise<Response>>();
  const warn = vi.fn();
  onTestFinished(() => { expect(warn).not.toHaveBeenCalled(); });
  const navigator = { language: "en-GB", userAgent: "Mozilla/5.0 (iPad; CPU OS 17 like Mac OS X) Mobile" };
  const sandbox = createContext({
    window, document, navigator, fetch, Date, URL, CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode,
    queueMicrotask, getComputedStyle: () => ({ getPropertyValue: () => "" }),
    CSS: { escape: String }, Node: { TEXT_NODE: 3 }, console: { warn },
    location: { href: "https://example.test/quote?lg_test=fixture&keep=one&lg_screen=2&keep=two&lg_test=again#end" },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  const sections = pages.map((page, i) => ({
    section_public_id: "screen_" + i, section_index: i, headline: "", continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
    components: page.components ?? [], ...(page.spans && { dyn: { vars_section: { spans: page.spans } } }),
  }));
  const id = "00000000000000000000000001";
  const config: LeadgenPublicConfig = {
    quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
    funnel_name: "Test", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "control",
    traffic_allocation_bp: 10000, assignment_reason: "single_control", sections,
    ...(calcs.length > 0 && { dyn: { quote: { variables: { calcs, ...(unit_from && { unit_from }) } } } }),
  };
  ensureDynamicRegistered();
  const { first, later } = packsFor(config);
  const packs = [...first, ...later];
  const load = (name: string) => runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  for (const name of packs) if (name !== latePack) load(name);
  const hosts = document.querySelectorAll("section");
  let current = 0;
  runtime.c("boot", { config, answers: () => answers, current: () => current, sectionEl: (i: number) => hosts[i] });
  await Promise.resolve();
  if (latePack && packs.includes(latePack)) load(latePack);
  return {
    runtime, window, document, fetch, events, navigator,
    l1Packs: packs.filter(name => name === "l1" || name.startsWith("l1-")),
    enter(index: number) {
      current = index;
      runtime.c("screenEnter", index, sections[index], hosts[index]);
    },
    changed(...ids: string[]) { window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } })); },
  };
}

const weight = question("weight", "weight_kg", {
  dyn: { units: { pair: "kg_lbs", base: "kg", alt: "lbs", factor: 2.205 } },
});
const height = question("height", "height_cm", {
  dyn: { units: { pair: "cm_ftin", base: "cm", alt: "in", factor: 1 / 2.54 } },
});

describe("the built visitor variable pack", () => {
  const rows: { section_name: string; content_json: string }[] =
    JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
  function parts(screen: number) {
    const raw = rows.find(row => row.section_name.startsWith("Walk " + screen + " "))!;
    return flattenComponents(JSON.parse(raw.content_json).components);
  }
  it.each([
    [18, "in {{v:s2}} months", "🎯 15 kg in 3 months"],
    [18, "per month", "That's about 6 kg per month — a healthy, sustainable pace."],
    [24, "Yo-yo weight cycle", "📉 Yo-yo weight cycle 11%"],
    [26, "to lose", "15 kg to lose"],
    [29, "-{{v:s1}}", "-15 kg"],
  ] as const)("Walk %i keeps %s together on first draw and after answer changes", async (screen, contains, expected) => {
    ensureDynamicRegistered();
    const node = parts(screen).find(p => String(p.props?.text).includes(contains))!;
    const input = toPublicComponent(parts(14).find(p => p.type === "NumberInputQuestion")!);
    const html = `<p data-component-type="TextBlock" data-question-id="${node.question_id}">${node.props!.text}</p>`;
    const answers = { currentWeightKg: 80 };
    const { runtime, document } = await openQuote([{ html, components: [input, toPublicComponent(node)] }],
      answers, [
        { id: "c3", tree: { op: "sub", args: [{ var: walk.unit_from["calc:c3"] }, { num: 65 }] } },
        { id: "c38", tree: { num: 3 } }, { id: "c39", tree: { num: 6 } },
        { id: "c40", tree: { op: "sub", args: [{ var: walk.unit_from["calc:c3"] }, { num: 69 }] } },
      ], undefined, undefined, walk.unit_from);
    const p = document.querySelector("p")!;
    function check(label: string) {
      expect(p.textContent).toBe(label);
      if (screen === 24) expect(p.querySelector("[data-lg-var]")!.textContent).toBe(label.split(" ").at(-1));
      else expect(p.childNodes.map(child => child.textContent)).toEqual([label]);
    }
    check(expected);
    answers.currentWeightKg++;
    runtime.c("answer", "currentWeightKg", answers.currentWeightKg);
    check(expected.replace("15 kg", "16 kg").replace("11%", "12%"));
  });

  it("keeps percent signs local to each occurrence, including values already formatted as percentages", async () => {
    const spans = { value: { var: "answer:weight", format: "whole" }, fraction: { var: "calc:c1", format: "percent" } } as const;
    const answers = { weight_kg: 11 };
    const { runtime, document } = await openQuote([{
      html: '<p data-question-id="label">{{v:value}}% / {{v:value}} / {{v:fraction}}%</p>',
      components: [weight, textPart("label", spans)],
    }], answers, [{ id: "c1", tree: { num: 0.27 } }]);
    const values = () => document.querySelectorAll("[data-lg-var]").map(el => el.textContent);
    expect(values()).toEqual(["11%", "11", "27%"]);
    expect(document.querySelector("p")!.textContent).toBe("11% / 11 / 27%");
    answers.weight_kg = 18;
    runtime.c("answer", "weight_kg", answers.weight_kg);
    expect(values()).toEqual(["18%", "18", "27%"]);
  });

  it.each([
    ["q_ma1_8b", "answer:q_q_ma1_8b"],
    ["m6grid::homeowner", "answer:q_m6grid__homeowner_39aa48"],
  ])("renders a picked keyless answer for %s and reevaluates its rule after an edit", async (questionId, ref) => {
    const stored = "field_ma1_8b";
    const input = { type: "NumberInputQuestion", question_id: questionId, internal_field: stored, props: {} };
    const spans = { s1: { var: ref, format: "dec1" }, s2: { var: "answer:goal" } };
    const answers = { [stored]: 85, target: 70 };
    const { runtime, document } = await openQuote([{
      html: '<p data-question-id="result">{{v:s1}} / {{v:s2}}</p>',
      components: [{ type: "QuestionGrid", question_id: "grid", props: {}, children: [input, question("goal", "target")] },
        textPart("result", spans)],
    }], answers, [{ id: "c1", tree: { op: "if", cond: { groups: [{ field: ref, op: "gt", value: 70 }] },
      args: [{ op: "sub", args: [{ var: ref }, { var: "answer:goal" }] }, { num: 0 }] } }]);
    expect(document.querySelector("p")!.textContent).toBe("85.0 / 70");
    expect(runtime.c("ruleValue", "dyn:l1:calc_c1")).toBe(15);
    answers[stored] = 0;
    runtime.c("answer", stored, 0);
    expect(document.querySelector("p")!.textContent).toBe("0.0 / 70");
    expect(runtime.vars("calc:c1")).toBe(0);
  });

  it("reads the first recorded field of each keyless multi-field question, as the picker does", async () => {
    const components = [
      { type: "NumberRangeQuestion", question_id: "range", internal_field: "budget", props: { slider_type: "from_to" } },
      { type: "NameFieldsGroup", question_id: "name", props: { fields: ["given", "family"] } },
      { type: "AddressAutocompleteQuestion", question_id: "addr", internal_field: "home",
        props: { fields: [{ field: "zip" }], maps: { fills: { zip: "postal" } } } },
    ];
    const spans = { low: { var: "answer:q_range" }, name: { var: "answer:q_name" }, zip: { var: "answer:q_addr" } };
    const { document } = await openQuote([{
      html: '<p data-question-id="result">{{v:low}} / {{v:name}} / {{v:zip}}</p>', components: [...components, textPart("result", spans)],
    }], { budget_min: 0, budget_max: 100, given: "Ada", family: "Stone", postal: "01234" });
    expect(document.querySelector("p")!.textContent).toBe("0 / Ada / 01234");
  });

  it("fills a restored part and its screen headline with separate span maps and formatted text nodes", async () => {
    const spans: Spans = {
      mass: { var: "answer:weight", format: "kg_lbs" }, decimal: { var: "answer:weight", format: "dec1" },
      shared: { var: "answer:activity", format: "words" }, date: { var: "answer:day", format: "date_md_long" },
      secret: { var: "answer:password" }, private: { var: "answer:secret_field" }, note: { var: "answer:note" },
    };
    const raw = "{{v:mass}} | {{v:decimal}} | {{v:shared}} | {{v:date}} | {{v:secret}}{{v:private}}{{v:constructor}}{{v:note}}";
    const grid = {
      type: "QuestionGrid", question_id: "grid", props: {},
      children: [weight, question("password", "pass_field", { dyn: { hidden_typing: {} } })],
    };
    const output = textPart("result", spans);
    const pages = [
      { html: "", components: [grid, question("private", "secret_field", { dyn: { secret: true } }),
        question("activity", "activity_code", { type: "ButtonAnswerGroup",
          choices: [{ value: "walk", label: "Walking", analytics_id: "walk" }] })] },
      { html: `<h2>For {{v:shared}} <em>today</em></h2>
        <div data-question-id="result"><i>!</i><p>${raw}</p></div>
        <div data-lg-question="q">{{v:shared}}</div><div data-lg-node="n">{{v:shared}}</div>
        <div data-component-type="TextBlock">{{v:shared}}</div>`,
        spans: { shared: { var: "answer:note" } }, components: [output] },
    ];
    const kg = 71.64;
    const answers = { weight_kg: kg, activity_code: ["walk"], day: "2027-03-01", note: "<b>x</b>",
      pass_field: "hidden fixture", secret_field: "private fixture" };
    const { runtime, document, window, events, l1Packs } = await openQuote(pages, answers);
    expect(l1Packs).toEqual(["l1"]);
    const date = new Intl.DateTimeFormat("fr-FR", { month: "long", day: "numeric", timeZone: "UTC" }).format(Date.UTC(2027, 2, 1));
    const expected = [Math.round(kg * 2.205) + " lbs", kg.toFixed(1), "Walking", date, answers.note].join(" | ");
    const body = document.querySelector("p")!;
    expect(body.textContent).toBe(expected);
    expect(body.querySelectorAll("span[data-lg-var]").map(el => [el.getAttribute("data-lg-var"), el.textContent])).toEqual([
      ["answer:weight", Math.round(kg * 2.205) + " lbs"], ["answer:weight", kg.toFixed(1)], ["answer:activity", "Walking"],
      ["answer:day", date], ["answer:password", ""], ["answer:secret_field", ""], ["answer:note", answers.note],
    ]);
    expect(runtime.vars("answer:weight")).toBe(kg);
    expect(runtime.vars("answer:weight_kg")).toBe(kg);
    for (const ref of ["answer:password", "answer:pass_field", "answer:private", "answer:secret_field"]) {
      expect(runtime.vars(ref)).toBeUndefined();
      expect(window[GLOBAL_TEXT].format("supplied fixture", "as_is", ref)).toBe("");
    }
    expect(runtime.c("formatText", raw, output)).toBe(expected);
    expect(window[GLOBAL_TEXT].fill(raw, spans)).toBe(expected);
    expect(document.querySelector("b")).toBeNull();
    expect(document.querySelector("h2")!.textContent).toBe("For <b>x</b> today");
    const wrapper = document.querySelector("h2 [data-lg-vtext]")!;
    expect(wrapper.querySelector('span[data-lg-var="answer:note"]')!.textContent).toBe(answers.note);
    for (const host of document.querySelectorAll("[data-lg-question],[data-lg-node],[data-component-type]")) {
      expect(host.textContent).toBe("{{v:shared}}");
    }
    expect(events).toEqual([[]]);
    answers.note = "{{v:date}}";
    runtime.c("answer", "note", answers.note);
    expect(events).toEqual([[], ["answer:note"]]);
    expect(document.querySelector("h2 [data-lg-vtext]")).toBe(wrapper);
    expect(wrapper.textContent).toBe("For {{v:date}} ");
    expect(document.querySelector("em")!.textContent).toBe("today");
  });

  it("refills purchase state, currency and visitor units when another lane writes the ready store", async () => {
    const spans = {
      w: { var: "answer:weight", format: "unit_visitor" }, h: { var: "answer:height_cm", format: "unit_visitor" },
      buy: { var: "ready:has_purchased", format: "yesno" }, price: { var: "ready:price", format: "money" },
    };
    const kg = 71.6, cm = 170, amount = 12.34;
    const ready = { "ready:currency": "EUR", "ready:price": amount, "ready:has_purchased": false };
    const { document, window, changed } = await openQuote([{
      html: '<p data-question-id="units">{{v:w}} / {{v:h}} / {{v:buy}} / {{v:price}}</p>',
      components: [weight, height, textPart("units", spans)],
    }], { weight_kg: kg, height_cm: cm }, [], ready);
    const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(amount);
    const body = document.querySelector("p")!;
    expect(window[DYN_READY_GLOBAL]).toBe(ready);
    expect(body.textContent).toBe(`${Math.round(kg)} kg / ${cm} cm / No / ${money}`);
    Object.assign(window[DYN_READY_GLOBAL], {
      "ready:unit_weight_kg": "alt", "ready:unit_height_cm": "alt", "ready:has_purchased": true,
    });
    changed("ready:unit_weight_kg", "ready:unit_height_cm", "ready:has_purchased");
    const inches = Math.round(cm / 2.54);
    const feet = `${Math.floor(inches / 12)} ft ${inches % 12} in`;
    expect(body.textContent).toBe(`${Math.round(kg * 2.205)} lbs / ${feet} / Yes / ${money}`);
    expect(window[GLOBAL_TEXT].format(cm, "unit_visitor", "answer:height")).toBe(feet);
    expect(window[GLOBAL_TEXT].format(0.155, "percent")).toBe("16%");
  });

  it.each(["before", "after"])("updates BMI and rule conditions with the calculation pack loaded %s boot", async timing => {
    const metres: CalcNode = { op: "div", args: [{ var: "answer:height_cm" }, { num: 100 }] };
    const calcs: Calculation[] = [
      { id: "c1", tree: { op: "div", args: [{ var: "answer:weight" }, { op: "pow", args: [metres, { num: 2 }] }] } },
      { id: "c2", tree: { op: "if", args: [{ text: "yes" }, { text: "no" }], cond: { groups: [
        { field: "dyn:l1:calc_c1", op: "gt", value: 25 }, { field: "weight_kg", op: "gt", value: 75 },
        { field: "dyn:other:enabled", op: "eq", value: "true" },
      ] } } },
      { id: "c3", tree: { var: "calc:c3" } },
      { id: "c4", tree: { op: "if", cond: { groups: [{ field: "dyn:l1:calc_chain1", op: "eq", value: 4 }] },
        args: [{ text: "yes" }, { text: "no" }] } },
      ...Array.from({ length: 14 }, (_, i) => ({
        id: "chain" + i, tree: i === 13 ? { num: 4 } : { var: "calc:chain" + (i + 1) },
      })),
    ];
    const answers = { weight_kg: 80, height_cm: 170, other_mass: 5 };
    const { runtime, document, l1Packs } = await openQuote([{
      html: '<p data-question-id="result">BMI {{v:b}}</p>',
      components: [weight, height, question("weight_kg", "other_mass"), textPart("result", { b: { var: "calc:c1", format: "dec1" } })],
    }], answers, calcs, undefined, timing === "after" ? "l1-calc" : undefined);
    runtime.register("other", { ruleValue: (field: string) => field === "dyn:other:enabled" ? true : undefined });
    const bmi = () => answers.weight_kg / (answers.height_cm / 100) ** 2;
    const result = () => document.querySelector('span[data-lg-var="calc:c1"]')!.textContent;
    expect(l1Packs).toEqual(["l1", "l1-calc"]);
    expect(result()).toBe(bmi().toFixed(1));
    expect(runtime.c("ruleValue", "dyn:l1:calc_c1")).toBe(bmi());
    expect(runtime.vars("answer:weight_kg")).toBe(answers.other_mass);
    expect(runtime.vars("calc:c2")).toBe("yes");
    answers.weight_kg = 65;
    runtime.c("answer", "weight", answers.weight_kg);
    expect(result()).toBe(bmi().toFixed(1));
    expect(runtime.vars("calc:c2")).toBe("no");
    expect(runtime.vars("calc:c3")).toBeUndefined();
    expect(runtime.vars("calc:chain0")).toBe(4);
    expect(runtime.vars("calc:c4")).toBe("yes");
    expect(runtime.vars("calc:chain1")).toBe(4);
    expect(runtime.vars("timer:t1")).toBeUndefined();
  });

  it("evaluates a shared diamond once per value set through operands and conditions", async () => {
    const literal = vi.fn(() => 1);
    const calcs: Calculation[] = [
      { id: "c1", tree: { op: "add", args: [{ var: "answer:score" }, { get num() { return literal(); } }] } },
      { id: "c2", tree: { var: "calc:c1" } },
      { id: "c3", tree: { op: "if", cond: { groups: [{ field: "dyn:l1:calc_c1", op: "gt", value: 0 }] },
        args: [{ var: "calc:c1" }, { num: 0 }] } },
      { id: "c4", tree: { op: "add", args: [{ var: "calc:c2" }, { var: "calc:c3" }] } },
    ];
    for (let id = 5; id <= 10; id++) {
      const child = { var: "calc:c" + (id - 1) };
      calcs.push({ id: "c" + id, tree: { op: "add", args: [child, child] } });
    }
    const answers = { score: 2 };
    const { runtime } = await openQuote([{ html: "" }], answers, calcs);
    expect(runtime.vars("calc:c1")).toBe(3);
    const oneEvaluation = literal.mock.calls.length;
    expect(oneEvaluation).toBeGreaterThan(0);
    expect(runtime.vars("calc:c10")).toBe(3 * 128);
    expect(literal).toHaveBeenCalledTimes(oneEvaluation);
    answers.score = 0;
    expect(runtime.vars("calc:c10")).toBe(128);
    expect(literal).toHaveBeenCalledTimes(2 * oneEvaluation);
    expect(runtime.c("ruleValue", "dyn:l1:calc_c4")).toBe(2);
    expect(literal).toHaveBeenCalledTimes(2 * oneEvaluation);
  });

  it("matches the admin example through all 50 saved calculations", async () => {
    const calcs = Array.from({ length: 50 }, (_, i) => ({
      id: "c" + (i + 1), label: "Step " + (i + 1),
      tree: i === 0 ? { var: "answer:stature" } : {
        op: "add" as const, args: [{ var: "calc:c" + i }, { num: 1 }],
      },
    }));
    const sqlite = createDb("0000");
    onTestFinished(() => sqlite.close());
    const scope = await sampleScope(env(sqlite).DB, 17, {
      v: 1, calcs, timers: [], samples: { "answer:stature": 181 },
    }, Date.now());
    const { runtime } = await openQuote([{ html: "" }], { stature: 181 }, calcs);
    expect(scope("calc:c50")).toBe(230);
    expect(runtime.vars("calc:c50")).toBe(scope("calc:c50"));
  });

  it("rechecks missing values, in-place multi-select changes and elapsed seconds on the next read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => { vi.useRealTimers(); });
    vi.setSystemTime(10_000);
    const choices = ["walk"];
    const ready: Record<string, unknown> = {};
    const { runtime } = await openQuote([{ html: "" }], { choices }, [
      { id: "c1", tree: { op: "count_chosen", args: [{ var: "answer:choices" }] } },
      { id: "c2", tree: { op: "add", args: [{ var: "calc:c1" }, { var: "ready:seconds_in_quote" }] } },
      { id: "c3", tree: { op: "add", args: [{ var: "calc:c2" }, { var: "ready:price" }] } },
    ], ready);
    expect(runtime.vars("calc:c3")).toBeUndefined();
    ready["ready:price"] = 0;
    expect(runtime.vars("calc:c3")).toBe(1);
    choices.push("run");
    vi.setSystemTime(13_000);
    expect(runtime.vars("calc:c3")).toBe(5);
  });

  it("loads rule-only calculations and excludes hidden answers from both leaves and conditions", async () => {
    const password = question("password", "account_password", { dyn: { hidden_typing: {} } });
    const calcs: Calculation[] = [
      { id: "c1", tree: { var: "answer:password" } },
      { id: "c2", tree: { op: "if", args: [{ num: 1 }, { num: 0 }], cond: { groups: [
        { field: "account_password", op: "eq", value: "test fixture" },
      ] } } },
    ];
    const { l1Packs, runtime } = await openQuote([{ html: "", components: [password] }], { account_password: "test fixture" }, calcs);
    expect(l1Packs).toEqual(["l1", "l1-calc"]);
    expect(runtime.c("ruleValue", "dyn:l1:calc_c1")).toBeUndefined();
    expect(runtime.vars("calc:c2")).toBe(0);
  });

  it("requests country, region, region name and city together on first use and refills all four when the response arrives", async () => {
    const { runtime, document, window, fetch, events, l1Packs } = await openQuote([{
      html: '<h2>{{v:language}}</h2><p id="geo" data-question-id="geo">{{v:c}} / {{v:r}} / {{v:n}} / {{v:t}}</p>',
      spans: { language: { var: "ready:language" } },
    }]);
    expect(l1Packs).toEqual(["l1"]);
    expect(runtime.vars("ready:language")).toBe("en-GB");
    expect(fetch).not.toHaveBeenCalled();
    let deliver!: (response: Response) => void;
    fetch.mockImplementation(() => new Promise(resolve => { deliver = resolve; }));
    const geo = document.getElementById("geo")!;
    runtime.c("decorateComponent", textPart("geo", {
      c: { var: "ready:visitor_country" }, r: { var: "ready:visitor_region" },
      n: { var: "ready:visitor_region_name" }, t: { var: "ready:visitor_city" },
    }), geo);
    expect(runtime.vars("ready:visitor_country")).toBeUndefined();
    expect(runtime.vars("ready:visitor_region")).toBeUndefined();
    expect(runtime.vars("ready:visitor_region_name")).toBeUndefined();
    expect(runtime.vars("ready:visitor_city")).toBeUndefined();
    expect(geo.textContent).toBe(" /  /  / ");
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/lg/dyn/l1/visitor", { cache: "no-store", credentials: "same-origin" });
    const arrived = new Promise<void>(resolve => window.addEventListener(EVENT_DYN_VARS, () => resolve(), { once: true }));
    deliver(Response.json({ country: "CA", region: "ON", region_name: "Ontario", city: "Toronto" }));
    await arrived;
    expect(events).toEqual([[], ["ready:visitor_country", "ready:visitor_region", "ready:visitor_region_name", "ready:visitor_city"]]);
    expect(geo.textContent).toBe("CA / ON / Ontario / Toronto");
    expect(runtime.vars("ready:visitor_region")).toBe("ON");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "city", chip: "t", id: "ready:visitor_city", text: "Toronto" },
    { name: "region name", chip: "n", id: "ready:visitor_region_name", text: "Ontario" },
  ])("makes one visitor request when a paragraph shows only the $name", async ({ chip, id, text }) => {
    const { runtime, document, window, fetch, l1Packs } = await openQuote([{
      html: `<h2>{{v:language}}</h2><p id="geo" data-question-id="geo">{{v:${chip}}}</p>`,
      spans: { language: { var: "ready:language" } },
    }]);
    expect(l1Packs).toEqual(["l1"]);
    expect(fetch).not.toHaveBeenCalled();
    let deliver!: (response: Response) => void;
    fetch.mockImplementation(() => new Promise(resolve => { deliver = resolve; }));
    const geo = document.getElementById("geo")!;
    runtime.c("decorateComponent", textPart("geo", { [chip]: { var: id } }), geo);
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/lg/dyn/l1/visitor", { cache: "no-store", credentials: "same-origin" });
    const arrived = new Promise<void>(resolve => window.addEventListener(EVENT_DYN_VARS, () => resolve(), { once: true }));
    deliver(Response.json({ country: "CA", region: "ON", region_name: "Ontario", city: "Toronto" }));
    await arrived;
    expect(geo.textContent).toBe(text);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the fallback when the city is unknown", async () => {
    const { runtime, document, window, fetch, l1Packs } = await openQuote([{
      html: '<h2>{{v:language}}</h2><p id="geo" data-question-id="geo">{{v:t}}</p>',
      spans: { language: { var: "ready:language" } },
    }]);
    expect(l1Packs).toEqual(["l1"]);
    expect(fetch).not.toHaveBeenCalled();
    let deliver!: (response: Response) => void;
    fetch.mockImplementation(() => new Promise(resolve => { deliver = resolve; }));
    const geo = document.getElementById("geo")!;
    runtime.c("decorateComponent", textPart("geo", { t: { var: "ready:visitor_city", fallback: "your area" } }), geo);
    expect(geo.textContent).toBe("your area");
    const arrived = new Promise<void>(resolve => window.addEventListener(EVENT_DYN_VARS, () => resolve(), { once: true }));
    deliver(Response.json({ country: "US", region: "FL", region_name: "Florida", city: null }));
    await arrived;
    expect(geo.textContent).toBe("your area");
  });

  it("reads visitor-local dates, page and device details, answered fields and whole elapsed seconds", async () => {
    vi.useFakeTimers();
    onTestFinished(() => { vi.useRealTimers(); });
    const boot = new Date(2027, 0, 1, 0, 0, 2).getTime();
    vi.setSystemTime(boot);
    const { runtime, window, navigator, enter } = await openQuote([
      { html: "", components: [question("password", "secret", { dyn: { hidden_typing: {} } })] },
      { html: '<h2>{{v:n}}</h2>', spans: { n: { var: "ready:screen_number" } } },
    ], { secret: "hidden fixture", blank: " ", empty: [], absent: null, zero: 0, flag: false, selected: ["walk"] });
    const read = (name: string) => runtime.vars("ready:" + name);
    expect(read("today")).toBe("2027-01-01");
    expect(read("current_year")).toBe(2027);
    expect(read("device")).toBe("tablet");
    expect(read("os")).toBe("ios");
    expect(read("user_agent")).toBe(navigator.userAgent);
    expect(read("referrer")).toBe("https://example.test/start");
    expect(read("page_url")).toBe("https://example.test/quote?keep=one&keep=two#end");
    expect(read("ab_variant")).toBe("control");
    window.__LG_ASSIGNMENT__ = { variant_label: "assigned" };
    expect(read("ab_variant")).toBe("assigned");
    expect(read("questions_answered")).toBe(3);
    vi.setSystemTime(boot + 4999);
    expect(read("seconds_on_screen")).toBe(4);
    enter(1);
    vi.setSystemTime(boot + 6000);
    expect(read("seconds_on_screen")).toBe(1);
    expect(read("seconds_in_quote")).toBe(6);
    expect(read("screen_id")).toBe("screen_1");
    expect(read("screen_number")).toBe(2);
    window[DYN_READY_GLOBAL]["ready:chosen_plan"] = "monthly";
    expect(read("chosen_plan")).toBe("monthly");
  });
});
