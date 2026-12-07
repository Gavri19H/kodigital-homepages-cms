import { createContext, runInContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const day = "answer:date";
const track = "answer:track";
const weight = "answer:weight";
const code = "answer:code";
const sample = "{{v:track}} · {{v:day}}";
const expected = "On track · Mar 1";
const spans: Record<string, VarSpan> = {
  track: { var: track }, day: { var: day }, as_id: { var: track, format: "as_is" },
  full: { var: day, format: "date_long" }, year: { var: day, format: "year" },
  weight: { var: weight, format: "dec2" },
  timer: { var: "timer:offer" }, seconds: { var: "timer:offer", format: "as_is" },
};
const line = defaultVisualProps("line");
const scale = defaultVisualProps("scale");
const ring = defaultVisualProps("ring");
const bars = defaultVisualProps("bars");
const cycle = defaultVisualProps("cycle");

interface Runtime {
  c(name: string, ...args: unknown[]): unknown;
}

// Mount the projected part and the same packs a visitor receives. The
// registry dispatches L1 and L6's real boot, render, answer and screen hooks.
async function visit(props: VisualProps, { reduced = true, withFormatter = true, late = false, otherChoices = false, variableSpans = spans } = {}) {
  vi.resetModules();
  const doc = miniDocument('<html><body><section data-lg-section-id="results"><div data-lg-dyn="Visual" data-lg-dyn-id="chart"></div></section></body></html>');
  const screen = doc.querySelector("section")! as MiniNode & { lgShow(shown: boolean): void };
  const host = screen.querySelector("div")!;
  const part = { type: "Visual", question_id: "chart", props: { ...props, dyn: { vars: { spans: variableSpans } } } };
  host.innerHTML = visualDef.renderServer!(part);
  const root = host.querySelector(".lg-dyn-visual")!;
  const firstLabel = root.getAttribute("aria-label");
  Object.assign(root.style, { getPropertyValue: () => "" });
  Object.assign(host, { dataset: { lgDyn: "Visual" }, dispatchEvent: () => true });
  Object.assign(doc.documentElement, { lang: "en-US" });
  const ready: Record<string, unknown> = { "ready:unit_weight": "alt" };
  const answers: Record<string, unknown> = { track: "older_yes", date: "2027-03-01", weight: 80, code: "01" };
  const page = Object.assign(new EventTarget(), { __LG_DYN__: undefined as Runtime | undefined, [DYN_READY_GLOBAL]: ready });
  vi.stubGlobal("window", page);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("dispatchEvent", page.dispatchEvent.bind(page));
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = page.__LG_DYN__!;
  let frame: ((now: number) => void) | undefined;
  const context = createContext({
    window: page, document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    Node: { TEXT_NODE: 3 }, Element: MiniNode, CustomEvent, Date,
    matchMedia: () => ({ matches: reduced }), performance: { now: () => 0 },
    getComputedStyle: () => ({ getPropertyValue: () => "", direction: "ltr" }),
    requestAnimationFrame: (draw: (now: number) => void) => { frame = draw; return 1; },
    cancelAnimationFrame() {}, setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  });
  function loadPacks() {
    for (const name of visualDef.packs) {
      if (withFormatter || name !== "l1") runInContext(LG_DYN_PACKS[name]!.js, context);
    }
  }
  if (!late) loadPacks();
  function question(name: string, type: string, fields = {}) {
    return { type, question_id: name, question_key: name, internal_field: name, props: {}, ...fields };
  }
  const section = { section_public_id: "results", components: [
    question("date", "DateQuestion"),
    question("track", "ChipsQuestion", { props: otherChoices ? {
      other: { enabled: true, choices: [
        { value: "park_v", label: "Park loop" }, { value: 7, label: "Seven walks" }, { value: true, label: "Selected" },
      ] },
    } : {}, choices: [
      { value: "older_yes", label: "On track" }, { value: "phase_two", label: "On your way" },
    ] }),
    question("weight", "NumberQuestion", { dyn: { units: { pair: "kg_lbs", base: "kg", alt: "lbs", factor: 2.205 } } }),
    question("code", "ChipsQuestion", { choices: [
      { value: 1, label: "One" }, { value: "01", label: "First choice" },
    ] }),
    toPublicComponent(part),
  ] };
  runtime.c("boot", {
    config: { sections: [section], quote_id: "fixture", dyn: { quote: { variables: {
      timers: [{ id: "offer", start: section.section_public_id, seconds: 125 }],
    } } } }, answers: () => answers,
    current: () => 0, sectionEl: () => screen,
  });
  if (late) loadPacks();
  return {
    root, host, firstLabel,
    frame(now: number) { frame!(now); },
    answer(key: string, value: unknown) { answers[key] = value; runtime.c("answer", key, value); },
    reenter(key: string, value: unknown) {
      screen.lgShow(false);
      screen.hidden = true;
      answers[key] = value;
      screen.lgShow(true);
      screen.hidden = false;
    },
    unit(choice: string) {
      ready["ready:unit_weight"] = choice;
      page.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:unit_weight"] } }));
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

it("formats an Other choice by its displayed label without changing an explicit As is occurrence", async () => {
  const p = await visit({ ...line, line: { ...line.line!,
    zone: { after: "end", label: "Keep {{v:track}} ({{v:as_id}})" },
  } }, { otherChoices: true });
  p.answer("track", "park_v");
  expect(p.root.querySelector("[data-lg-dyn-line-zone] text")!.textContent).toBe("Keep Park loop (park_v)");
});

it.each([
  { value: "7", label: "Seven walks" }, { value: 7, label: "Seven walks" },
  { value: "true", label: "Selected" }, { value: true, label: "Selected" },
])("formats Other answer $value in both its text span and ring centre", async ({ value, label }) => {
  const p = await visit({ ...ring, end: { var: track, format: "words" },
    fill: { ...ring.fill, show: "number", messages: ["{{v:track}}"] } }, { otherChoices: true });
  p.answer("track", value);
  expect(p.root.querySelector("[data-lg-dyn-count]")!.textContent).toBe(label);
  expect(p.host.querySelector("[data-lg-dyn-message]")!.textContent).toBe(label);
});

it.each([
  [line, 'g[data-lg-dyn-plot]'], [bars, '[data-lg-dyn-bars]'], [scale, '[data-lg-dyn-scale-chart]'],
  [cycle, 'path[marker-end]'], [ring, 'circle[stroke-dasharray]'],
] as const)("draws the $0.kind when the engine boots before the chart packs arrive", async (props, selector) => {
  const p = await visit(props, { late: true });
  expect(p.root.querySelector(selector)).not.toBeNull();
});

it.each([line, bars, scale, ring, cycle])("fills the $kind accessible title on each visit", async props => {
  const p = await visit({ ...props, title: sample });
  expect(p.firstLabel).toBe(props.kind);
  expect(p.root.getAttribute("aria-label")).toBe(expected);
  p.reenter("date", "2027-04-02");
  expect(p.root.getAttribute("aria-label")).toBe("On track · Apr 2");
});

it.each([line, bars, scale, ring, cycle])("keeps each selected format in the $kind rotating message", async props => {
  const p = await visit({ ...props, fill: { ...props.fill, messages: ["Starting", "{{v:track}} / {{v:as_id}} / {{v:full}}"] } });
  const message = () => p.host.querySelector("[data-lg-dyn-message]")!.textContent;
  expect(message()).toBe("On track / older_yes / March 1, 2027");
  p.answer("track", "phase_two");
  expect(message()).toBe("On your way / phase_two / March 1, 2027");
});

it("uses the shared formatter for projected choices and dates even if the L1 pack has yet to install its hooks", async () => {
  const p = await visit({ ...ring, title: sample, end: { var: code, format: "words" }, fill: { ...ring.fill, show: "number" } },
    { withFormatter: false });
  expect(p.root.getAttribute("aria-label")).toBe(expected);
  expect(p.root.querySelector("[data-lg-dyn-count]")!.textContent).toBe("First choice");
});

it("fills a line zone's label with the visitor's word and date defaults", async () => {
  const p = await visit({ ...line, line: { ...line.line!, zone: { after: "end", label: sample } } });
  expect(p.root.querySelector("[data-lg-dyn-line-zone] text")!.textContent).toBe(expected);
});

it("fills a line callout with independently formatted uses of its date", async () => {
  const p = await visit({ ...line, line: { ...line.line!, callout: { point: "end", text: "{{v:day}} in {{v:year}}" } } });
  expect(p.root.querySelector("[data-lg-dyn-line-callout]")!.textContent).toBe("Mar 1 in 2027");
});

it("keeps an automatic endpoint in visitor units when its callout formats the same answer as a decimal", async () => {
  const p = await visit({ ...line, end: { var: weight }, line: { ...line.line!, callout: { point: "end", text: "{{v:weight}}" } } });
  const endpoint = () => p.root.querySelectorAll("text").at(-1)!.textContent;
  const callout = () => p.root.querySelector("[data-lg-dyn-line-callout]")!.textContent;
  expect(endpoint()).toBe("176 lbs");
  expect(callout()).toBe("80.00");
  p.unit("base");
  expect(endpoint()).toBe("80 kg");
  expect(callout()).toBe("80.00");
});

it("preserves a legacy standalone span format for a value pick without its own format", async () => {
  const p = await visit({ ...ring, end: { var: weight }, fill: { ...ring.fill, show: "number" } });
  expect(p.root.querySelector("[data-lg-dyn-count]")!.textContent).toBe("80.00");
});

it("displays 125 timer seconds as 02:05 by default and preserves an explicit As is occurrence", async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 7), toFake: ["Date"] });
  try {
    const p = await visit({ ...ring, fill: { ...ring.fill, messages: ["{{v:timer}} ({{v:seconds}} seconds)"] } });
    expect(p.host.querySelector("[data-lg-dyn-message]")!.textContent).toBe("02:05 (125 seconds)");
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["start_label", 0], ["goal_label", 1],
] as const)("fills the custom %s date axis tick", async (field, index) => {
  const p = await visit({ ...line, line: { ...line.line!, from_date: { num: Date.UTC(2027, 0, 1) }, to_date: { var: day } },
    axis_ticks: { every_month: false, start_label: "Start", goal_label: "Goal", [field]: sample } });
  expect(p.root.querySelectorAll('text[y="191"]')[index]!.textContent).toBe(expected);
});

it.each([
  { tick: "start", index: 0, expected: "Monday" },
  { tick: "interior", index: 1, expected: "Apr" },
  { tick: "goal", index: 2, expected: "May 1, 2027" },
])("formats the automatic $tick date tick when endpoint formats differ", async ({ index, expected }) => {
  const p = await visit({ ...line, line: {
    ...line.line!, from_date: { var: day, format: "weekday" }, to_date: { var: "answer:later", format: "date_long" },
  } });
  p.answer("later", "2027-05-01");
  const ticks = p.root.querySelectorAll('text[y="191"]');
  expect(ticks).toHaveLength(3);
  expect(ticks[index]!.textContent).toBe(expected);
});

it.each([
  { point: "first", index: 0, expected: "80.0" },
  { point: "interior", index: 1, expected: "80.0" },
  { point: "last", index: 2, expected: "80" },
])("formats the $point line point with its selected display format", async ({ index, expected }) => {
  const p = await visit({ ...line, start: { var: weight, format: "dec1" }, end: { var: weight, format: "as_is" },
    line: { ...line.line!, points: 3, labels: "every" } });
  const labels = p.root.querySelectorAll("text");
  expect(labels).toHaveLength(3);
  expect(labels[index]!.textContent).toBe(expected);
});

it("resolves a numeric-looking choice ID as its selected words at a line endpoint", async () => {
  const p = await visit({ ...line, start: { num: 0 }, end: { var: code, format: "words" } });
  const last = () => p.root.querySelectorAll("text").at(-1)!.textContent;
  expect(last()).toBe("First choice");
  p.answer("code", 1);
  expect(last()).toBe("One");
});

it("uses the visitor's current unit for a ring's shared counting number", async () => {
  const p = await visit({ ...ring, end: { var: weight, format: "unit_visitor" }, fill: { ...ring.fill, show: "number" } });
  const count = () => p.root.querySelector("[data-lg-dyn-count]")!.textContent;
  expect(count()).toBe("176 lbs");
  p.unit("base");
  expect(count()).toBe("80 kg");
});

it.each(["date", "iso_value"])("shows Mar 1 for the direct Automatic %s operand", async key => {
  const p = await visit({ ...ring, end: { var: "answer:" + key }, fill: { ...ring.fill, show: "number" } }, { variableSpans: {} });
  p.answer(key, "2027-03-01");
  expect(p.root.querySelector("[data-lg-dyn-count]")!.textContent).toBe("Mar 1");
});

it.each([undefined, "date_md_short"])("keeps a cleared date distinct from a real zero epoch with format %s", async format => {
  const p = await visit({ ...ring, end: format ? { var: day, format } : { var: day }, fill: { ...ring.fill, show: "number" } },
    { variableSpans: {} });
  const count = () => p.root.querySelector("[data-lg-dyn-count]")!.textContent;
  expect(count()).toBe("Mar 1");
  p.answer("date", undefined);
  expect(count()).toBe("");
  p.answer("date", 0);
  expect(count()).toBe("Jan 1");
});

it("formats a direct Automatic timer value in minutes and seconds", async () => {
  const p = await visit({ ...line, end: { var: "timer:offer" } }, { variableSpans: {} });
  expect(p.root.querySelectorAll("text").at(-1)!.textContent).toBe("02:05");
});

it("shows a nonnumeric choice at the line endpoint using the existing missing-value geometry", async () => {
  const p = await visit({ ...line, end: { var: track, format: "words" } });
  p.answer("track", undefined);
  const curve = () => p.root.querySelector("[data-lg-dyn-plot] path[stroke-dasharray]")!.getAttribute("d");
  const unresolved = curve();
  p.answer("track", "phase_two");
  expect(p.root.querySelectorAll("text").at(-1)!.textContent).toBe("On your way");
  expect(curve()).toBe(unresolved);
});

it("shows a nonnumeric choice inside a ring without adding any numeric fill", async () => {
  const p = await visit({ ...ring, end: { var: track, format: "words" }, fill: { ...ring.fill, show: "number" } });
  p.answer("track", "phase_two");
  const arc = p.root.querySelector("circle[stroke-dasharray]")!;
  expect(p.root.querySelector("[data-lg-dyn-count]")!.textContent).toBe("On your way");
  expect(arc.getAttribute("stroke-dashoffset")).toBe(arc.getAttribute("stroke-dasharray"));
});

it("shows a nonnumeric choice on its own bar without assigning it a numeric share", async () => {
  const p = await visit({ ...bars, fill: { ...bars.fill, show: "number" },
    bars: { ...bars.bars!, shares: true, items: [{ label: "", value: { var: track, format: "words" } }] } });
  p.answer("track", "phase_two");
  const row = p.root.querySelector("[data-lg-dyn-bars]")!.children[0]!;
  expect(row.querySelector("[data-lg-dyn-bar-value]")!.textContent).toBe("On your way");
  expect(row.children[1]!.children[0]!.style.width).toBe("0%");
  p.answer("track", undefined);
  expect(p.root.querySelector("[data-lg-dyn-bars]")!.children).toHaveLength(0);
});

it("leaves a scale marker absent for a nonnumeric choice", async () => {
  const p = await visit({ ...scale, start: { var: track, format: "words" } });
  p.answer("track", "phase_two");
  expect(p.root.querySelector("[data-lg-dyn-scale-marker]")).toBeNull();
  expect(p.root.querySelector("[data-lg-dyn-scale-pill]")).toBeNull();
});

it("shows the actual fill percentage independently of the ring operands' selected formats", async () => {
  const p = await visit({ ...ring, end: { var: weight, format: "unit_visitor" }, max: { num: 200 },
    fill: { ...ring.fill, show: "percent" } });
  expect(p.root.querySelector("[data-lg-dyn-count]")!.textContent).toBe("40%");
});

it("shows a picked choice's words in a bar item label", async () => {
  const p = await visit({ ...bars, bars: { ...bars.bars!, items: [{ label: sample, value: { num: 5 } }] } });
  expect(p.root.querySelector("[data-lg-dyn-bars]")!.children[0]!.children[0]!.textContent).toBe(expected);
});

it("counts each bar's value in its selected format as its tip advances", async () => {
  const p = await visit({ ...bars, fill: { ...bars.fill, seconds: 1, show: "number" }, bars: { ...bars.bars!, items: [
    { label: "Weight", value: { var: weight, format: "unit_visitor" } },
    { label: "Decimal", value: { var: weight, format: "dec1" } },
  ] } }, { reduced: false });
  const tips = () => p.root.querySelectorAll("[data-lg-dyn-bar-value]").map(tip => tip.textContent);
  p.frame(500);
  expect(tips()).toEqual(["132 lbs", "20.0"]);
  p.frame(1000);
  expect(tips()).toEqual(["176 lbs", "80.0"]);
  expect(p.root.querySelector("[data-lg-dyn-count]")!.hidden).toBe(true);
});

it.each(["across", "up"] as const)("reserves wrapping space for formatted bar values drawn %s", async direction => {
  const p = await visit({ ...bars, fill: { ...bars.fill, show: "number" }, bars: { ...bars.bars!, direction,
    items: [{ label: "Goal", value: { var: day, format: "date_long" } }] } });
  const tip = p.root.querySelector("[data-lg-dyn-bar-value]")!;
  expect(tip.textContent).toBe("March 1, 2027");
  expect(tip.style).toMatchObject({ maxWidth: "100%", overflowWrap: "anywhere" });
  expect(tip.parentNode).toBe(p.root.querySelector("[data-lg-dyn-bars]")!.children[0]);
});

it("retains the separate number counter from an existing bar chart with an authored end", async () => {
  const p = await visit({ ...bars, end: { var: weight, format: "dec2" }, fill: { ...bars.fill, show: "number" } });
  const count = p.root.querySelector("[data-lg-dyn-count]")!;
  expect(count.hidden).toBe(false);
  expect(count.textContent).toBe("80.00");
  expect(p.root.querySelector("[data-lg-dyn-bar-value]")!.textContent).toBe("50");
});

it("apportions bar-tip percentages independently of the formats selected for their source values", async () => {
  const p = await visit({ ...bars, fill: { ...bars.fill, show: "percent" }, bars: { ...bars.bars!, shares: true,
    items: ["A", "B", "C"].map(label => ({ label, value: { var: weight, format: "unit_visitor" } })) } });
  expect(p.root.querySelector("[data-lg-dyn-bars]")!.children.map(row => row.children[1]!.children[1]!.textContent))
    .toEqual(["34%", "33%", "33%"]);
});

it("fills the scale's You label separately from the formatted marker number", async () => {
  const p = await visit({ ...scale, start: { var: weight, format: "unit_visitor" }, scale: { ...scale.scale!, you_label: "{{v:track}}" } });
  expect(p.root.querySelector("[data-lg-dyn-scale-pill]")!.textContent).toBe("On track 176 lbs");
});

it("shows the scale marker's own selected value format", async () => {
  const p = await visit({ ...scale, start: { var: weight, format: "dec1" } });
  expect(p.root.querySelector("[data-lg-dyn-scale-pill]")!.textContent).toBe("You 80.0");
});

it("counts the scale's selected marker when it has no separate end", async () => {
  const p = await visit({ ...scale, start: { var: weight, format: "dec1" }, fill: { ...scale.fill, show: "number" } });
  expect(p.root.querySelector("[data-lg-dyn-count]")!.textContent).toBe("80.0");
});

it.each([
  { tick: "minimum", index: 0, expected: "20.00" },
  { tick: "interior", index: 1, expected: "50.0" },
  { tick: "maximum", index: 2, expected: "176 lbs" },
])("formats the $tick scale tick independently of the other boundaries", async ({ index, expected }) => {
  const p = await visit({ ...scale, start: { var: weight, format: "dec1" }, min: { var: "answer:floor", format: "dec2" },
    max: { var: weight, format: "unit_visitor" } });
  p.answer("floor", 20);
  const ticks = p.root.querySelectorAll("[data-lg-dyn-scale-ticks] span");
  expect(ticks).toHaveLength(3);
  expect(ticks[index]!.textContent).toBe(expected);
});

it("fills the authored label in a scale zone", async () => {
  const p = await visit({ ...scale, scale: { ...scale.scale!, zones: [{ upto: 50, label: sample }, { upto: 100, label: "High" }] } });
  expect(p.root.querySelector("[data-lg-dyn-scale-zone]")!.textContent).toBe(expected);
});

it("fills a cycle node with the picked choice label and date", async () => {
  const p = await visit({ ...cycle, cycle: { ...cycle.cycle!,
    nodes: cycle.cycle!.nodes.map((node, index) => index === 0 ? { ...node, label: sample } : node) } });
  expect(p.root.querySelector("span")!.textContent).toBe(expected);
});
