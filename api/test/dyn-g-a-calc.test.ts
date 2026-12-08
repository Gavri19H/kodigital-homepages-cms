import { createContext, runInContext } from "node:vm";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import type { LeadgenPublicConfig, PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { variablesArea, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import { L1_READY_VARIABLES, readyDefault } from "../src/public/leadgen/dynamic/l1/ready";
import { l1VariableSource } from "../src/public/leadgen/dynamic/l1/source";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL, GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import { validateCalc, type CalcNode, type CalcOp } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const now = Date.UTC(2026, 11, 8, 12);
const num = (value: number): CalcNode => ({ num: value });
const ref = (name: string): CalcNode => ({ var: name });
const date = (value: string): CalcNode => ({ date: value });
const op = (name: CalcOp, ...args: CalcNode[]): CalcNode => ({ op: name, args });
const run = (tree: CalcNode, values: Record<string, unknown> = {}) => evaluateTree(tree, key => values[key], { now });

// The live walk funnel's people count: 14000 + floor((day * 173 + monthIndex * 371) % 5000).
const peopleCount = op("add", num(14000), op("trunc", op("mod",
  op("add", op("mul", op("day_of", ref("ready:today")), num(173)),
    op("mul", op("sub", op("month_of", ref("ready:today")), num(1)), num(371))),
  num(5000))));

afterEach(__resetDynamicRegistryForTests);

describe("row 6: calendar, remainder and whole-part calculations", () => {
  it("accepts the seven new operations with their argument counts and still rejects unknown ones", () => {
    for (const tree of [
      op("months_between", date("2026-12-08"), date("2027-03-20")), op("add_months", date("2026-12-08"), num(2)),
      op("day_of", date("2026-12-08")), op("month_of", date("2026-12-08")), op("year_of", date("2026-12-08")),
      op("mod", num(7), num(2)), op("trunc", num(7.5)),
    ]) expect(validateCalc(tree), JSON.stringify(tree)).toEqual([]);
    expect(validateCalc(op("trunc", num(1), num(2)))).toEqual(["calc.args must contain 1 argument for trunc."]);
    expect(validateCalc(op("mod", num(1)))).toEqual(["calc.args must contain 2 arguments for mod."]);
    expect(validateCalc({ op: "ceil", args: [num(1)] })).toEqual(["calc.op is an unknown calculation operation."]);
  });

  it("counts calendar months the way the live funnel does, with the day difference in thirtieths", () => {
    // Live controller.ts:240-242 monthsBetween, on the same calendar parts.
    const live = (start: string, end: string) => {
      const [a, b] = [start, end].map(value => new Date(value + "T00:00:00"));
      return (b!.getFullYear() - a!.getFullYear()) * 12 + b!.getMonth() - a!.getMonth() + (b!.getDate() - a!.getDate()) / 30;
    };
    for (const [start, end] of [["2026-12-08", "2027-03-20"], ["2026-12-31", "2027-02-01"], ["2027-05-10", "2027-05-01"]]) {
      expect(run(op("months_between", ref("ready:today"), date(end!)), { "ready:today": start })).toBe(live(start!, end!));
    }
    expect(run(op("months_between", date("2026-12-08"), num(3)))).toBeUndefined();
  });

  it.each([
    ["2027-01-31", 1, "2027-02-28"], ["2028-01-31", 1, "2028-02-29"], ["2027-11-30", 3, "2028-02-29"],
    ["2027-03-15", -2, "2027-01-15"], ["2027-03-15", 1.9, "2027-04-15"], ["2026-12-08", 12, "2027-12-08"],
  ] as const)("adds months to %s (+%s) and keeps or clamps the day of month", (start, months, expected) => {
    expect(run(op("add_months", date(start), num(months)))).toBe(expected);
  });

  it("reads the day, month number and year of a date and refuses non-dates", () => {
    const parts = ["day_of", "month_of", "year_of"] as const;
    expect(parts.map(name => run(op(name, ref("answer:target")), { "answer:target": "2027-03-09" }))).toEqual([9, 3, 2027]);
    for (const bad of ["2027-02-30", "soon", 20270309, undefined]) {
      expect(parts.map(name => run(op(name, ref("answer:target")), { "answer:target": bad }))).toEqual([undefined, undefined, undefined]);
    }
  });

  it("takes remainders and whole parts of numbers", () => {
    expect([run(op("mod", num(425), num(60))), run(op("mod", num(-7), num(3))), run(op("mod", num(7), num(0)))])
      .toEqual([5, -1, undefined]);
    expect([run(op("trunc", num(7.9))), run(op("trunc", num(-7.9))), run(op("trunc", { text: "x" }))]).toEqual([7, -7, undefined]);
  });

  it("builds the live people count and the zero-padded countdown boxes", () => {
    expect(run(peopleCount, { "ready:today": "2026-12-08" })).toBe(14000 + Math.floor((8 * 173 + 11 * 371) % 5000));
    const minutes = op("trunc", op("div", ref("timer:t1"), num(60)));
    const seconds = op("mod", ref("timer:t1"), num(60));
    const left = { "timer:t1": 425 };
    expect([formatValue(run(minutes, left), "two_digits", { locale: "en-US" }),
      formatValue(run(seconds, left), "two_digits", { locale: "en-US" })]).toEqual(["07", "05"]);
  });

  it("formats two digits with a leading zero and rounds to a whole number first", () => {
    expect([0, 7, 7.4, 12, 125, -3].map(value => formatValue(value, "two_digits", { locale: "en-US" })))
      .toEqual(["00", "07", "07", "12", "125", "-3"]);
    expect(formatValue("x", "two_digits", { locale: "en-US" })).toBe("");
  });
});

describe("row 7: a calculation's unit follows a picked question", () => {
  const base: L1Settings = { v: 1, calcs: [], timers: [], samples: {} };
  const lose = { id: "c1", label: "Weight to lose", tree: op("sub", ref("answer:weight"), ref("answer:goal")) };

  it("validates the picked question and projects it only for calculations that have one", () => {
    expect(variablesArea.validate({ ...base, calcs: [{ ...lose, unit_from: "answer:weight" }] })).toEqual([]);
    for (const unit_from of ["ready:device", "weight", 7, null]) {
      expect(variablesArea.validate({ ...base, calcs: [{ ...lose, unit_from }] })).toEqual([{
        path: "calcs[0].unit_from", code: "invalid_unit_from", message: "Choose a question for the unit of this calculation.",
      }]);
    }
    expect(variablesArea.project({ ...base, calcs: [lose] })).toStrictEqual({ calcs: [{ id: "c1", tree: lose.tree }] });
    expect(variablesArea.project({ ...base, calcs: [{ ...lose, unit_from: "answer:weight" }, { ...lose, id: "c2" }] }))
      .toStrictEqual({ calcs: [{ id: "c1", tree: lose.tree }, { id: "c2", tree: lose.tree }], unit_from: { "calc:c1": "answer:weight" } });
  });
});

describe("row 27 and the unit part of row 21: ready values", () => {
  it("offers a mobile-or-desktop device value with a picked sample", () => {
    const device = L1_READY_VARIABLES.find(variable => variable.id === "ready:device_type");
    expect(device).toEqual({ lane: "l1", group: "Ready-made", id: "ready:device_type", label: "Device (mobile or desktop)", valueType: "text" });
    expect(readyDefault(device!, "2026-12-08", "/lg")).toBe("mobile");
  });

  it("lists each switchable unit question's chosen unit in the shared picker", async () => {
    const sqlite = createDb("0084");
    onTestFinished(() => sqlite.close());
    const db = env(sqlite).DB;
    await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (17, ?, 'Quote', 'quote_funnel', '[]')")
      .bind(mintPublicId("quote")).run();
    const number = (key: string, field: string, units: unknown) =>
      ({ type: "NumberInputQuestion", question_key: key, internal_field: field, props: { label: key, dyn: { units } } });
    const content_json = JSON.stringify({ components: [
      number("weight", "currentWeightKg", { pair: "kg_lbs", start: "a" }),
      number("height", "heightCm", { pair: "cm_ftin", start: "country" }),
      number("plain", "plainCount", undefined),
    ] });
    await db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (8, ?, 'Body', 'quote_funnel', 'life', 'Question', ?)`).bind(mintPublicId("section"), content_json).run();
    await db.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, variant_id, position) VALUES (8, 17, NULL, 0)").run();
    const listed = await l1VariableSource.list({ db, quoteId: 17 });
    expect(listed.filter(item => item.id.startsWith("ready:unitlabel_"))).toEqual([
      { id: "ready:unitlabel_currentWeightKg", label: "weight · unit chosen", group: "Ready-made", valueType: "text", example: "kg" },
      { id: "ready:unitlabel_heightCm", label: "height · unit chosen", group: "Ready-made", valueType: "text", example: "cm" },
    ]);
  });
});

describe("the built visitor packs", () => {
  const weight: PublicSectionComponent = {
    type: "NumberInputQuestion", question_id: "q_weight", question_key: "weight", internal_field: "currentWeightKg", props: {},
    dyn: { units: { pair: "kg_lbs", base: "kg", alt: "lbs", factor: 2.205 } },
  } as PublicSectionComponent;

  function openQuote(settings: L1Settings, userAgent: string, ready: Record<string, unknown>, answers: Record<string, unknown>) {
    const document = miniDocument('<html lang="en-US"><body><section></section></body></html>');
    const window = Object.assign(new EventTarget(), { [DYN_READY_GLOBAL]: ready }) as unknown as EventTarget & {
      [GLOBAL_TEXT]: { format(value: unknown, format: string, ref?: string): string };
    };
    const sandbox = createContext({
      window, document, navigator: { language: "en-US", userAgent }, fetch: () => new Promise(() => {}), Date, URL,
      CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode, queueMicrotask, CSS: { escape: String },
      Node: { TEXT_NODE: 3 }, console, location: { href: "https://example.test/quote" },
    });
    const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
    const id = "00000000000000000000000001";
    const sections = [{
      section_public_id: "screen_0", section_index: 0, headline: "", continue_mode: "button",
      address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0", components: [weight],
    }];
    // The producer side is the real Variables area projection.
    const variables = variablesArea.project(settings);
    const config = {
      quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
      funnel_name: "Test", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "",
      ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "control",
      traffic_allocation_bp: 10000, assignment_reason: "single_control", sections, dyn: { quote: { variables } },
    } as unknown as LeadgenPublicConfig;
    // The Variables area names both packs (dyn-l1-area.test.ts checks variablesArea.packs).
    for (const name of variablesArea.packs) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
    const host = document.querySelector("section");
    runtime.c("boot", { config, answers: () => answers, current: () => 0, sectionEl: () => host });
    return { runtime, window };
  }

  const settings: L1Settings = {
    v: 1, timers: [], samples: {},
    calcs: [
      { id: "c1", label: "Weight to lose", tree: op("sub", ref("answer:weight"), num(65)), unit_from: "answer:weight" },
      { id: "c2", label: "Same without a unit", tree: op("sub", ref("answer:weight"), num(65)) },
      { id: "c3", label: "People like you", tree: peopleCount },
    ],
  };
  const iPad = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
  const androidTablet = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";

  it("shows a calculation in the unit the visitor chose on its picked question", () => {
    const answers = { currentWeightKg: 80 };
    const lbs = openQuote(settings, iPad, { "ready:unit_currentWeightKg": "alt" }, answers);
    const format = (refName: string) => lbs.window[GLOBAL_TEXT].format(lbs.runtime.vars(refName), "unit_visitor", refName);
    expect([format("calc:c1"), format("calc:c2"), format("answer:weight")]).toEqual(["33 lbs", "15", "176 lbs"]);
    const kg = openQuote(settings, iPad, { "ready:unit_currentWeightKg": "base" }, answers);
    expect(kg.window[GLOBAL_TEXT].format(kg.runtime.vars("calc:c1"), "unit_visitor", "calc:c1")).toBe("15 kg");
  });

  it("reports the device as mobile or desktop by the live /Mobi/ rule and evaluates the new operations", () => {
    expect(openQuote(settings, iPad, {}, {}).runtime.vars("ready:device")).toBe("tablet");
    expect(openQuote(settings, iPad, {}, {}).runtime.vars("ready:device_type")).toBe("mobile");
    expect(openQuote(settings, androidTablet, {}, {}).runtime.vars("ready:device_type")).toBe("desktop");
    const { runtime } = openQuote(settings, iPad, {}, {});
    const today = String(runtime.vars("ready:today"));
    const [, month, day] = today.split("-").map(Number);
    expect(runtime.vars("calc:c3")).toBe(14000 + Math.floor((day! * 173 + (month! - 1) * 371) % 5000));
  });
});
