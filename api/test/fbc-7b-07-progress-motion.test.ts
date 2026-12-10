import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Props = Record<string, unknown>;
const part = (props: Props, id = "progress") => ({ type: "InPageProgress", question_id: id, props });
const brand = "var(--lg-dyn-role-brand_primary)";
const border = "var(--lg-dyn-role-border)";
const screenIds = ["start", "details", "finish"];
const progress = progressArea.project({ sections: {
  segments: screenIds.map(id => ({ label: id, screens: [id] })), hide_unmapped: false, hide_on: [],
} })!;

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

it("accepts each stored motion field independently and projects only the author's choices", () => {
  const choices = [
    {}, ...["on_open", "at_once"].map(fills_current_step => ({ fills_current_step })),
    ...[0.1, 0.6, 2, 5].map(fill_seconds => ({ fill_seconds })),
    ...["still", "pulses_once", "keeps_pulsing"].map(current_step_motion => ({ current_step_motion })),
    { look: "segments", fills_current_step: "on_open", fill_seconds: 0.6, current_step_motion: "pulses_once" },
  ];
  for (const props of choices) {
    const node = part(props);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).props).toStrictEqual(props);
  }
});

it("names the allowed choices or seconds range at the invalid field and omits just that field", () => {
  const cases = [
    { key: "fills_current_step", invalid: ["open", false, null], message: /on open.*at once/i },
    { key: "fill_seconds", invalid: [0.09, 5.01, NaN, Infinity, "0.6", null], message: /0\.1.*5.*seconds/i },
    { key: "current_step_motion", invalid: ["pulse_once", true, 1, null], message: /still.*pulses once.*keeps pulsing/i },
  ];
  for (const { key, invalid, message } of cases) {
    for (const value of invalid) {
      const node = part({ look: "dots", [key]: value });
      expect(validateSectionContent({ components: [node] }).errors).toMatchObject([
        { path: `components[0].props.${key}`, message: expect.stringMatching(message) },
      ]);
      expect(toPublicComponent(node).props).toStrictEqual({ look: "dots" });
    }
  }
});

type Runtime = { c(name: string, ...args: unknown[]): unknown; vars(ref: string): unknown };
async function openPage(settings: Props[], options: { reduced?: boolean; late?: boolean } = {}) {
  const nodes = screenIds.map((_, i) => i === 1 ? settings.map((props, j) => part(props, `meter_${j}`)) : []);
  const sections = screenIds.map((id, i) => ({
    section_index: i, section_public_id: id, components: nodes[i]!.map(node => toPublicComponent(node)),
  }));
  let current = options.late ? 1 : 0;
  const doc = miniDocument("<html><head></head><body>" + nodes.map((row, i) =>
    `<section data-lg-section data-lg-index="${i}"${i === current ? "" : " hidden"}>` +
    row.map(node => renderComponent(node, getFunnelDesign())).join("") + "</section>",
  ).join("") + "</body></html>");
  const screens = doc.querySelectorAll("section");
  for (const host of doc.querySelectorAll("[data-lg-dyn]")) {
    Object.assign(host, { dataset: { lgDyn: host.getAttribute("data-lg-dyn") } });
  }
  const browser = new EventTarget() as EventTarget & { __LG_DYN__: Runtime };
  const media = Object.assign(new EventTarget(), { matches: options.reduced === true });
  const theme = motionThemeCssVars({ speed: "quick" });
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("matchMedia", (query: string) => {
    expect(query).toBe("(prefers-reduced-motion: reduce)");
    return media;
  });
  vi.stubGlobal("getComputedStyle", () => ({ direction: "ltr", getPropertyValue: (key: string) => theme[key] ?? "" }));
  vi.stubGlobal("requestAnimationFrame", (frame: (now: number) => void) => setTimeout(() => frame(performance.now()), 10));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });
  const { showPageSections } = await vi.importActual<{
    showPageSections(root: MiniNode, indices: number[]): void;
  }>("../src/public/leadgen/runtime/render");
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  let value: unknown = 2;
  browser.__LG_DYN__.vars = ref => ref === "answer:step" ? value : undefined;
  const boot = () => browser.__LG_DYN__.c("boot", {
    config: { sections, dyn: { quote: { progress } } }, current: () => current, sectionEl: (i: number) => screens[i],
  });
  if (options.late) boot();
  await vi.importActual("../src/public/leadgen/dynamic/inpage-progress/client/pack");
  if (!options.late) boot();
  return {
    root: (i = 0) => screens[1]!.querySelectorAll("[data-lg-inpage-progress]")[i]!,
    visit(index: number, visible = [index]) { current = index; showPageSections(doc.root, visible); },
    pick(next: unknown) { value = next; browser.dispatchEvent(new Event(EVENT_DYN_VARS)); },
    reduce() { media.matches = true; media.dispatchEvent(new Event("change")); },
  };
}

const width = (root: MiniNode) => parseFloat(root.querySelector("[data-lg-inpage-fill]")!.style.width!);
const markers = (root: MiniNode) => root.querySelectorAll("[data-lg-inpage-marker]");
const currentLabel = (root: MiniNode) => root.querySelector('[aria-current="step"]')!.querySelector("[data-lg-inpage-label]")!;
const pulses = (root: MiniNode) => root.all().filter(node => node.style.animation?.includes("lg-dyn-pulse"));
const bar = { look: "bar", fills_current_step: "on_open" };

it("draws the same static part with motion absent, explicitly still, or only Takes stored", async () => {
  const page = await openPage([{}, { fills_current_step: "at_once", current_step_motion: "still" }, { fill_seconds: 0.6 }]);
  page.visit(1);
  const original = page.root();
  expect(markers(original).map(node => node.textContent)).toEqual(["✓", "2", "3"]);
  expect(pulses(original)).toHaveLength(0);
  expect(original.all().every(node => !node.style.backgroundImage && !node.style.animation)).toBe(true);
  for (const root of [page.root(1), page.root(2)]) {
    expect(root.innerHTML).toBe(original.innerHTML);
    expect(root.all().map(node => node.style)).toEqual(original.all().map(node => node.style));
  }
  expect(vi.getTimerCount()).toBe(0);
});

it.each([0.6, 2])("fills the bar to step two over %s seconds, then pulses the current label once", async seconds => {
  const page = await openPage([{ ...bar, fill_seconds: seconds, current_step_motion: "pulses_once" }]);
  const root = page.root();
  expect(vi.getTimerCount()).toBe(0);
  page.visit(1);
  expect(currentLabel(root).textContent).toBe("details");
  expect(width(root)).toBe(0);
  vi.advanceTimersByTime(seconds * 500);
  expect(width(root)).toBeCloseTo(100 / 3);
  vi.advanceTimersByTime(seconds * 500 - 10);
  expect(pulses(root)).toHaveLength(0);
  vi.advanceTimersByTime(10);
  expect(width(root)).toBeCloseTo(200 / 3);
  expect(pulses(root)).toEqual([currentLabel(root)]);
  expect(currentLabel(root).style.animation).not.toContain("infinite");
  expect(currentLabel(root).style.color).toBe(brand);
});

it("uses the theme speed on a late-loaded part and keeps its neighbour's Takes local", async () => {
  const page = await openPage([bar, { ...bar, fill_seconds: 2 }], { late: true });
  expect([width(page.root()), width(page.root(1))]).toEqual([0, 0]);
  vi.advanceTimersByTime(240);
  expect(width(page.root())).toBeLessThan(200 / 3);
  vi.advanceTimersByTime(10);
  expect(width(page.root())).toBeCloseTo(200 / 3);
  expect(width(page.root(1))).toBeCloseTo(25 / 3);
  expect(pulses(page.root())).toHaveLength(0);
});

it("fills the numbered connectors and checks in order, and replays from zero on return", async () => {
  const page = await openPage([{ fills_current_step: "on_open", fill_seconds: 0.6, current_step_motion: "keeps_pulsing" }]);
  const root = page.root();
  const marks = markers(root);
  const connectors = root.querySelectorAll("li").flatMap(item => item.children.filter(child => child.style.height === "2px"));
  page.visit(1);
  expect(marks.map(mark => mark.textContent)).toEqual(["1", "2", "3"]);
  expect(connectors.map(node => node.style.backgroundColor)).toEqual([border, border]);
  vi.advanceTimersByTime(300);
  expect(marks[0]!.textContent).toBe("✓");
  expect(connectors[0]!.style.backgroundImage).toContain(brand);
  expect(connectors[0]!.style.backgroundImage).toContain("50%");
  expect(connectors[1]!.style.backgroundColor).toBe(border);
  expect(pulses(root)).toHaveLength(0);
  page.visit(2);
  vi.advanceTimersByTime(600);
  expect(pulses(root)).toHaveLength(0);
  page.visit(1);
  expect(connectors[0]!.style.backgroundColor).toBe(border);
  expect(marks[0]!.textContent).toBe("1");
  vi.advanceTimersByTime(600);
  expect(connectors.map(node => node.style.backgroundColor)).toEqual([brand, border]);
  expect(marks.map(mark => mark.textContent)).toEqual(["✓", "2", "3"]);
  expect(pulses(root)).toEqual([marks[1]]);
  expect(marks[1]!.style.animation).toContain("infinite");
  page.visit(0);
  expect(pulses(root)).toHaveLength(0);
});

it.each(["dots", "segments", "down_page"])("fills only the markers through the current step in the %s look", async look => {
  const page = await openPage([{ look, fills_current_step: "on_open", fill_seconds: 2, current_step_motion: "pulses_once" }]);
  page.visit(1);
  const root = page.root();
  const marks = markers(root);
  const ink = () => marks.map(mark => look === "down_page" ? mark.style.borderColor : mark.style.backgroundColor);
  expect(ink()).toEqual([border, border, border]);
  vi.advanceTimersByTime(1000);
  expect(ink()).toEqual([brand, border, border]);
  vi.advanceTimersByTime(1000);
  expect(ink()).toEqual([brand, brand, border]);
  expect(pulses(root)).toEqual([marks[1]]);
});

it("draws At once immediately and applies each current-step choice independently", async () => {
  const page = await openPage(["still", "pulses_once", "keeps_pulsing"].map(current_step_motion => ({
    look: "bar", fills_current_step: "at_once", fill_seconds: 5, current_step_motion,
  })));
  page.visit(1);
  for (const i of [0, 1, 2]) expect(width(page.root(i))).toBeCloseTo(200 / 3);
  expect(pulses(page.root())).toHaveLength(0);
  expect(pulses(page.root(1))).toEqual([currentLabel(page.root(1))]);
  expect(currentLabel(page.root(1)).style.animation).not.toContain("infinite");
  expect(pulses(page.root(2))).toEqual([currentLabel(page.root(2))]);
  expect(currentLabel(page.root(2)).style.animation).toContain("infinite");
});

it("keeps an open fill running across unrelated entries and unchanged values, and follows a new picked step", async () => {
  const page = await openPage([{ ...bar, fill_seconds: 2, current_step_motion: "keeps_pulsing",
    current_step_from: "value", current_step_value: "answer:step" }]);
  const root = page.root();
  page.visit(1);
  vi.advanceTimersByTime(500);
  page.visit(1, [1, 2]);
  page.pick(2);
  vi.advanceTimersByTime(500);
  expect(width(root)).toBeCloseTo(100 / 3);
  page.pick(3);
  expect(currentLabel(root).textContent).toBe("finish");
  expect(width(root)).toBe(100);
  expect(pulses(root)).toEqual([currentLabel(root)]);
  page.pick(99);
  vi.advanceTimersByTime(2000);
  expect(width(root)).toBe(0);
  expect(pulses(root)).toHaveLength(0);
  expect(root.querySelector("[aria-current]")).toBeNull();
});

it("draws the destination immediately with reduced motion on entry", async () => {
  const page = await openPage([{ ...bar, fill_seconds: 2, current_step_motion: "keeps_pulsing" }], { reduced: true });
  page.visit(1);
  expect(width(page.root())).toBeCloseTo(200 / 3);
  expect(pulses(page.root())).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

it("finishes an in-flight fill and stops an existing pulse when reduced motion is enabled", async () => {
  const page = await openPage([{ ...bar, fill_seconds: 2, current_step_motion: "pulses_once" },
    { current_step_motion: "keeps_pulsing" }]);
  page.visit(1);
  vi.advanceTimersByTime(1000);
  expect(width(page.root())).toBeCloseTo(100 / 3);
  expect(pulses(page.root(1))).toHaveLength(1);
  page.reduce();
  expect(width(page.root())).toBeCloseTo(200 / 3);
  vi.advanceTimersByTime(2000);
  expect(pulses(page.root())).toHaveLength(0);
  expect(pulses(page.root(1))).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});
