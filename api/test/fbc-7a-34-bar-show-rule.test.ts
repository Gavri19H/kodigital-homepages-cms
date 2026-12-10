import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { KEYS_7A } from "../src/public/leadgen/dynamic/keys/7a";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { EVENT_DYN_VARS, EVENT_UNIT_CHOSEN } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const ageRule = { when: "age", op: "gte", value: 40 };
const age = {
  type: "NumberRangeQuestion", question_id: "age_slider", question_key: "visitor_age",
  internal_field: "age", answer_type: "number", props: { min: 18, max: 90 },
};
const headline = { type: "QuestionHeadline", question_id: "headline", props: {
  text: "{{v:shown}} things", dyn: { vars: { spans: { shown: { var: "ready:bars_shown_results_q_chart" } } } },
} };
function chart(conditional?: unknown) {
  return { type: "Visual", question_id: "chart", props: {
    kind: "bars", title: "Blockers", fill: { mode: "value", seconds: 1, show: "percent", pause_for_popup: true },
    bars: { direction: "across", shares: true, number_headline_follows: true, items: [
      { label: "Sleep", value: { num: 20 } },
      { label: "Slower metabolism after 40", value: { num: 50 }, ...(conditional === undefined ? {} : { conditional }) },
      { label: "Cravings", value: { num: 30 } },
    ] },
  } };
}
const section = (conditional?: unknown) => ({ components: [age, chart(conditional), headline] });
const project = (record: ReturnType<typeof section>) => projectSectionComponents(parseSectionComponents(JSON.stringify(record)));

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  assets = await buildDynamicRuntime();
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

it("accepts and projects the Age rule in the whole section", () => {
  const record = section(ageRule);
  expect(validateSectionContent(record).errors).toEqual([]);
  expect(project(record)[1]!.props).toStrictEqual(chart(ageRule).props);
});

it("preserves the same comparison and group shapes as part rules", () => {
  const leaves = [
    ...["eq", "neq", "gt", "gte", "lt", "lte"].map(op => ({ when: "age", op, value: 40 })),
    { when: "age", op: "range", from: 40, to: 65 },
    { when: "age", op: "in", values: [40, 41] }, { when: "age", op: "not_in", values: [] },
  ];
  const rule = { conditions: [{ match: "any", conditions: leaves }, { match: "all", conditions: [] }] };
  const record = section(rule);
  expect(validateSectionContent(record).errors).toEqual([]);
  expect(project(record)[1]!.props).toStrictEqual(chart(rule).props);
});

it("reports malformed rules at the second bar's Show when field", () => {
  for (const rule of [
    null, [], { ...ageRule, when: " " }, { ...ageRule, op: "over" },
    { when: "age", op: "range", from: 40, to: "65" }, { when: "age", op: "in", values: "40" },
    { when: "age", op: "not_in" }, { match: "none", conditions: [] },
    { conditions: [{ match: "any", conditions: [ageRule, null] }] },
  ]) {
    const record = section(rule);
    expect(validateSectionContent(record).errors, JSON.stringify(rule)).toMatchObject([
      { path: "components[1].props.bars.items[1].conditional", code: "conditional_invalid" },
    ]);
    expect(project(record)[1]!.props).toMatchObject({ bars: { items: [{ label: "Sleep" }, { label: "Cravings" }] } });
  }
});

const style = { getPropertyValue: () => "" };

function visit(conditional?: unknown, packs = assets.packs) {
  const record = section(conditional);
  const document = miniDocument(`<html lang="en"><head></head><body><section data-lg-section-id="results">
    <h1 data-question-id="headline">{{v:shown}} things</h1>
    <div data-lg-dyn="Visual" data-lg-dyn-id="chart">${visualDef.renderServer!(chart(conditional))}</div>
    </section></body></html>`);
  document.readyState = "loading";
  const screen = document.querySelector("section")!;
  Object.assign(document.querySelector(".lg-dyn-visual")!.style, style);
  for (const el of screen.all()) Object.assign(el, { dataset: { lgDyn: el.getAttribute("data-lg-dyn") } });
  const window = new EventTarget();
  const warn = vi.fn();
  const context = createContext({
    window, document, TextEncoder, Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode,
    CSS: { escape: String }, CustomEvent, dispatchEvent: window.dispatchEvent.bind(window),
    getComputedStyle: () => style, matchMedia: () => ({ matches: true }), performance,
    setTimeout: () => 1, clearTimeout() {}, console: { warn },
  });
  const runtime: LgDynRuntime = runInContext(assets.engine.js + "\nwindow.__LG_DYN__", context);
  for (const name of visualDef.packs) runInContext(packs[name]!.js, context);
  let answers: Record<string, unknown> = { age: 39 };
  const engine = {
    config: { sections: [{ section_public_id: "results", components: project(record) }] },
    answers: () => answers, current: () => 0, sectionEl: () => screen,
  };
  runtime.c("boot", engine as unknown as LgDynEngineApi);
  const bars = () => screen.querySelector("[data-lg-dyn-bars]")!;
  return {
    screen, bars, window, runtime,
    headline: () => screen.querySelector("h1")!.textContent,
    rows() {
      expect(warn.mock.calls).toEqual([]);
      return bars().children.map(row => {
        const [label, track] = row.children;
        const [fill, percent] = track!.children;
        return [label!.textContent, percent!.textContent, parseFloat(fill!.style.width!)];
      });
    },
    answer(value: number | string) {
      answers = { age: value };
      runtime.c("answer", age.question_key, value);
    },
  };
}

it("redraws the rows, their shares and the headline when Age crosses 40 in either direction", async () => {
  const page = visit(ageRule);
  const two = [["Sleep", "40%", expect.closeTo(40, 8)], ["Cravings", "60%", expect.closeTo(60, 8)]];
  const three = [["Sleep", "20%", 20], ["Slower metabolism after 40", "50%", 50], ["Cravings", "30%", 30]];
  await Promise.resolve();
  expect(page.rows()).toEqual(two);
  expect(page.headline()).toBe("2 things");
  page.answer(40);
  await Promise.resolve();
  expect(page.rows()).toEqual(three);
  expect(page.headline()).toBe("3 things");
  page.answer(39);
  await Promise.resolve();
  expect(page.rows()).toEqual(two);
  expect(page.headline()).toBe("2 things");
});

it("rechecks grouped dynamic rules on the existing variable-change event", () => {
  const field = "dyn:l1:calc_score";
  const page = visit({ match: "any", conditions: [ageRule, { conditions: [{ when: field, op: "eq", value: true }] }] });
  let score = false;
  page.runtime.register("test-score", { ruleValue: id => id === field ? score : undefined });
  expect(page.rows()).toHaveLength(2);
  for (const next of [true, false]) {
    score = next;
    page.window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["calc:score"] } }));
    expect(page.rows()).toHaveLength(next ? 3 : 2);
  }
});

it("updates conditional rows when an answer changes while the fill is paused for a pop-up", () => {
  const page = visit(ageRule);
  page.window.dispatchEvent(new CustomEvent("popup_shown", { detail: { popup: "details" } }));
  page.answer(40);
  expect(page.rows()).toHaveLength(3);
  page.window.dispatchEvent(new CustomEvent("popup_closed", { detail: { popup: "details" } }));
  expect(page.rows()).toHaveLength(3);
});

it("applies the part rule's typed equality when a unit change delivers the same number as text", () => {
  const page = visit({ when: "age", op: "eq", value: 39 });
  expect(page.rows()).toHaveLength(3);
  page.window.dispatchEvent(new CustomEvent(EVENT_UNIT_CHOSEN, { detail: { question_key: age.question_key } }));
  page.answer("39");
  expect(page.rows()).toHaveLength(2);
});

it("preserves the unruled DOM and styles from the existing visitor packs", async () => {
  const current = visit();
  const previous = visit(undefined, LG_DYN_PACKS);
  await Promise.resolve();
  expect(current.rows()).toEqual([["Sleep", "20%", 20], ["Slower metabolism after 40", "50%", 50], ["Cravings", "30%", 30]]);
  expect(current.headline()).toBe("3 things");
  expect(current.bars().innerHTML).toBe(
    "<div><div>Sleep</div><div><div></div><div>20%</div></div></div>" +
    "<div><div>Slower metabolism after 40</div><div><div></div><div>50%</div></div></div>" +
    "<div><div>Cravings</div><div><div></div><div>30%</div></div></div>",
  );
  expect(current.screen.innerHTML).toBe(previous.screen.innerHTML);
  expect(current.screen.all().map(el => el.style)).toEqual(previous.screen.all().map(el => el.style));
});

it("registers the per-bar rule at its catalogue key and stored path", () => {
  expect(KEYS_7A.find(key => key.id === "K7a-76")).toStrictEqual({
    id: "K7a-76", record: "part-type:Visual", path: "props.bars.items[].conditional",
    type: "part rule (P/dynamic/shared/part-rule.ts)", owner: "7a", status: "new",
    backs: ["part-bars-chart/content/bars-1-to-8"],
  });
});
