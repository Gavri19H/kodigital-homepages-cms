import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { DynamicComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { firstScreenMotionCss, motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { __resetDynamicRegistryForTests, dynSectionFields, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
import { flattenGridChildren } from "../src/public/leadgen/runtime/state";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const oneByOne = { reveal: "one_by_one" };
type Part = DynamicComponentNode & { question_id: string };
const label = (question_id: string, dyn?: Record<string, unknown>): Part => ({
  type: "TextBlock", question_id, props: { text: question_id, ...(dyn && { dyn }) },
});

function quote(parts: Part[]) {
  const resolved = makeResolved(["first", "second"].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.sections[0]!.section.content_json = JSON.stringify({ components: parts });
  return resolved;
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function revealField() {
  const field = dynSectionFields().find(field => field.key === "reveal");
  expect(field).toMatchObject({ lane: "l5", packs: ["l5"] });
  return field!;
}

it("accepts only One after another and projects the gap only when stored", () => {
  const field = revealField();
  for (const stored of [oneByOne, ...[0.1, 0.4, 1.375, 5].map(gap_s => ({ ...oneByOne, gap_s }))]) {
    expect(field.validate(stored)).toEqual([]);
    expect(field.project(stored)).toStrictEqual(stored);
  }
});

it("reports the invalid field and leaves an invalid reveal out of the public config", () => {
  const field = revealField();
  const invalid: Array<[unknown, string, RegExp]> = [
    ...[null, [], "one_by_one", false].map((v): [unknown, string, RegExp] => [v, "", /parts|appear/i]),
    [{}, "reveal", /one after another/i],
    [{ reveal: "all_at_once" }, "reveal", /one after another/i],
    [{ ...oneByOne, extra: true }, "extra", /parts|gap/i],
    ...[0, 0.099, 5.01, NaN, Infinity, "0.4", null].map((gap_s): [unknown, string, RegExp] =>
      [{ ...oneByOne, gap_s }, "gap_s", /0\.1.*5.*seconds/i]),
  ];
  for (const [stored, path, message] of invalid) {
    expect(field.validate(stored)).toMatchObject([{ path, message: expect.stringMatching(message) }]);
    expect(field.project(stored)).toBeUndefined();
  }
});

it("keeps legacy config bytes and pack delivery, and loads l5 at the first section that stores reveal", () => {
  const resolved = quote([label("welcome")]);
  const project = () => buildPublicConfig(resolved, design);
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  const before = JSON.stringify(project());
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  for (const dyn of [null, "{}", '{"reveal":{"reveal":"all_at_once"}}']) {
    resolved.sections[0]!.section.dyn_json = dyn;
    const config = project();
    expect(JSON.stringify(config)).toBe(before);
    expect(usesDynamic(config)).toBe(false);
    expect(packsFor(config)).toEqual({ first: [], later: [] });
  }
  resolved.sections[1]!.section.dyn_json = JSON.stringify({ reveal: oneByOne });
  expect(project().sections[1]!.dyn).toStrictEqual({ reveal: oneByOne });
  expect(packsFor(project()).later).toContain("l5");
  expect(packsFor(project()).first).not.toContain("l5");
  resolved.sections[0]!.section.dyn_json = JSON.stringify({ reveal: oneByOne });
  expect(packsFor(project()).first).toContain("l5");
  expect(packsFor(project()).later).not.toContain("l5");
});

async function openPage(parts: Part[], reveal?: Record<string, unknown>, reduced = false, themeEnter = "slide") {
  const resolved = quote(parts);
  if (reveal) resolved.sections[0]!.section.dyn_json = JSON.stringify({ reveal });
  const config = buildPublicConfig(resolved, design);
  const html = parts.map(part => renderComponent(part, design)).join("");
  const doc = miniDocument(`<html><body><section data-lg-section data-lg-index="0">${html}</section>
    <section data-lg-section data-lg-index="1" hidden></section></body></html>`);
  const screens = doc.querySelectorAll("section");
  for (const el of doc.root.all()) {
    const events = new EventTarget();
    Object.assign(el, {
      dataset: { lgDyn: el.getAttribute("data-lg-dyn") },
      parentElement: el.parentNode,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events),
    });
    Object.assign(el.style, {
      setProperty(key: string, value: string) { el.style[key] = value; },
      removeProperty(key: string) { delete el.style[key]; },
    });
  }
  const entries = parts.map((): number[] => []);
  const hosts = parts.map((part, i) => {
    const el = screens[0]!.querySelector(`[data-question-id="${part.question_id}"],[data-lg-dyn-id="${part.question_id}"]`)!;
    el.addEventListener(EVENT_PART_ENTER, () => entries[i]!.push(Date.now()));
    return el;
  });
  const theme = motionThemeCssVars({ speed: "calm", enter: themeEnter });
  const style = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? theme[key] ?? "" });
  const intersections = new Map<MiniNode, () => void>();
  vi.stubGlobal("IntersectionObserver", class {
    target?: MiniNode;
    constructor(readonly notify: (entries: object[]) => void) {}
    observe(target: MiniNode) {
      this.target = target;
      intersections.set(target, () => this.notify([{ target, intersectionRatio: 1, isIntersecting: true }]));
    }
    disconnect() { if (this.target) intersections.delete(this.target); }
  });
  const browser = {} as { __LG_DYN__: { c(name: "boot", engine: object): void } };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("getComputedStyle", style);
  vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: reduced }));
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });
  const { showPageSections } = await vi.importActual<{ showPageSections(el: MiniNode, indexes: number[]): void }>(
    "../src/public/leadgen/runtime/render",
  );
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  if (packsFor(config).first.includes("l5")) await vi.importActual("../src/public/leadgen/dynamic/l5/client/pack");
  const sections = config.sections.map(section => ({
    ...section, lgGrids: section.components.filter(part => part.children), components: flattenGridChildren(section.components),
  }));
  let current = 0;
  browser.__LG_DYN__.c("boot", { config: { ...config, sections }, current: () => current, sectionEl: (i: number) => screens[i] });
  return {
    hosts, entries, intersections, style, config,
    states: () => hosts.map(el => el.getAttribute("data-lg-motion")),
    visit(index: number) { current = index; showPageSections(doc.root, [index]); },
  };
}

function at(ms: number) { vi.advanceTimersByTime(ms - Date.now()); }

it.each([undefined, 1])("starts Show and plain parts after the previous entry and gap (stored gap %s)", async gap_s => {
  const page = await openPage([label("one"), label("two", { motion: { start: "show" } }), label("three")],
    gap_s === undefined ? oneByOne : { ...oneByOne, gap_s });
  expect(page.config.sections[0]!.components[1]!.dyn).toBeUndefined();
  const interval = 600 + (gap_s ?? 0.4) * 1000;
  for (let i = 0; i < 3; i++) {
    const start = interval * i;
    if (i > 0) at(start - 1);
    expect(page.states()[i]).toBe("pending");
    at(start);
    expect(page.states()[i]).toBe("in");
    expect(page.style(page.hosts[i]!).getPropertyValue("--lg-dyn-motion-from")).toBe("translateX(24px)");
    at(start + 600);
    expect(page.states()[i]).toBe("done");
  }
  expect(page.entries).toEqual([[0], [interval], [2 * interval]]);
});

it("anchors a follower to a scrolled part's count-up and keeps explicit Delay and After previous starts", async () => {
  const page = await openPage([
    label("scroll", { motion: { start: "scroll" }, count_up: { seconds: 2 } }),
    { type: "Timer", question_id: "clock", props: { timer_id: "t1" } },
    label("delayed", { motion: { enter: "none", start: "delay", delay_s: 0.2 } }),
    label("chained", { motion: { start: "after_prev", delay_s: 0.1 } }),
  ], oneByOne);
  const firstScreenCss = firstScreenMotionCss(page.config.sections[0]!.components);
  expect(firstScreenCss).toContain('[data-question-id="delayed"][data-lg-motion="pending"]{opacity:1;animation:none}');
  expect(page.hosts[2]!.style.opacity).toBe("0");
  at(200);
  expect(page.hosts[2]!.style.opacity).not.toBe("0");
  at(3000);
  expect(page.entries).toEqual([[], [], [200], [300]]);
  page.intersections.get(page.hosts[0]!)!();
  at(5399);
  expect(page.states()[1]).toBe("pending");
  at(5400);
  expect(page.entries).toEqual([[3000], [5400], [200], [300]]);
});

it("keeps the full gap after a late entrance and cancels the old sequence on leave", async () => {
  const timer = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (fn: () => void, delay = 0) => timer(fn, Math.max(delay, 300 - Date.now())));
  const page = await openPage([label("one"), label("two"), label("three")], oneByOne);
  at(1299);
  expect(page.entries).toEqual([[300], [], []]);
  at(1300);
  expect(page.entries).toEqual([[300], [1300], []]);
  page.visit(1);
  at(2500);
  expect(page.entries[2]).toEqual([]);
  page.visit(0);
  at(4500);
  expect(page.entries).toEqual([[300, 2500], [1300, 3500], [4500]]);
});

it("shows the whole sequence together for reduced motion, including a scroll-start part", async () => {
  const page = await openPage([label("one"), label("two", { motion: { start: "scroll" } }), label("three")], oneByOne, true);
  at(0);
  expect(page.states()).not.toContain("pending");
  expect(page.intersections.size).toBe(0);
  at(5000);
  expect(page.entries).toEqual([[0], [0], [0]]);
});

it("uses just the gap when the theme has no entrance, including fractional gaps", async () => {
  const page = await openPage([label("one"), label("two", { motion: { start: "show" } }), label("three")],
    { ...oneByOne, gap_s: 0.125 }, false, "none");
  at(249);
  expect(page.entries).toEqual([[0], [125], []]);
  at(250);
  expect(page.states()).toEqual(["done", "done", "done"]);
});

it("reveals a question group in its authored position after the engine flattens its questions", async () => {
  const group = { type: "QuestionGrid", question_id: "group", children: [
    { type: "TwoButtonYesNo", question_id: "walk", internal_field: "walk", answer_type: "boolean", props: { label: "Walk today?" } },
  ] };
  const page = await openPage([group, label("next")], oneByOne);
  at(0);
  expect(page.states()).toEqual(["in", "pending"]);
  at(3000);
  expect(page.states()).toEqual(["done", "done"]);
  expect(page.entries[0]).toEqual([0]);
});

it("leaves plain parts visible and keeps an authored delay in an all-at-once section", async () => {
  const page = await openPage([label("one"), label("two", { motion: { start: "delay", delay_s: 1 } }), label("three")]);
  expect(page.states()).toEqual([null, "pending", null]);
  at(1000);
  expect(page.entries).toEqual([[], [1000], []]);
});
