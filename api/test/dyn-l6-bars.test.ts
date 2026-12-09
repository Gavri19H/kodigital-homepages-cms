import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type ValueRef, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Bars = NonNullable<VisualProps["bars"]>;
interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: unknown): void;
}
const palette = {
  track: "#dce3eb", fill: "#4279c2", good: "#2d814b", mid: "#bd851e",
  bad: "#aa3423", line: "#2860ad", highlight: "#7047b4", labels: "#15223a",
};
const numbered = (value: number) => ({ label: String(value), value: { num: value } });

function mount(items: Bars["items"], options: {
  direction?: Bars["direction"]; shares?: boolean; max?: ValueRef; fill?: Partial<VisualProps["fill"]>;
  values?: Record<string, unknown>; spans?: Record<string, VarSpan>;
} = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="results"><div data-lg-dyn="Visual" data-lg-dyn-id="bars"></div></section></body></html>');
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector("div")!;
  const defaults = defaultVisualProps("bars");
  const props = {
    ...defaults, bars: { items, direction: options.direction ?? "across", shares: options.shares ?? false },
    max: options.max, fill: { ...defaults.fill, show: "percent" as const, ...options.fill },
  };
  host.innerHTML = visualDef.renderServer!({ props });
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, computed(host));
  Object.assign(host, { dispatchEvent: () => true });
  for (const [token, value] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${token}`] = value;

  const values = new Map(Object.entries(options.values ?? {}));
  const vars = vi.fn((ref: string) => values.get(ref));
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let tick: ((ms: number) => void) | undefined;
  const context = createContext({
    window: { __LG_DYN__: { register, vars, emit: vi.fn() } }, document: doc, CustomEvent,
    getComputedStyle: computed, matchMedia: () => ({ matches: false }), performance: { now: () => 0 },
    requestAnimationFrame(callback: (ms: number) => void) { tick = callback; return 1; },
  });
  // Run each served pack as a separate script in the same page.
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  expect(register.mock.calls.map(([lane]) => lane)).toEqual(["l1", "l6"]);
  const hooks = register.mock.calls[1]![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "bars", props, dyn: { vars: { spans: options.spans } } }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "results" }, screen);
  const chart = () => host.querySelector("[data-lg-dyn-bars]")!;
  return {
    host, chart, vars,
    rows: () => chart().children.map(item => {
      const track = item.children.find(child => child.style.backgroundColor === palette.track)!;
      const label = item.children.find(child => child !== track)!;
      const [bar, percent] = track.children;
      return { label, track, bar: bar!, percent: percent?.textContent };
    }),
    frame(ms: number) {
      const callback = tick;
      tick = undefined;
      expect(callback).toBeTypeOf("function");
      callback!(ms);
    },
    answer(key: string, value: unknown) {
      values.set(`answer:${key}`, value);
      hooks.answer(key, value);
    },
  };
}

describe("Bars in the visitor's L6 pack", () => {
  it("draws exact shares of 38, 27 and 18 and rounds the displayed percentages to a total of 100", () => {
    const page = mount([
      { label: "{{v:reason}}", value: { var: "answer:first" } },
      { label: "Time", value: { num: 27 } },
      { label: "Weather", value: { var: "calc:last" } },
    ], {
      shares: true, max: { num: 200 },
      values: { "answer:reason": "<b>Energy</b>", "answer:first": "38", "calc:last": 18 },
      spans: { reason: { var: "answer:reason" } },
    });
    page.frame(1000);
    const rows = page.rows();
    expect(rows.map(row => row.label.textContent)).toEqual(["<b>Energy</b>", "Time", "Weather"]);
    expect(rows[0]!.label.children).toHaveLength(0);
    expect(rows.map(row => row.percent)).toEqual(["46%", "32%", "22%"]);
    expect(rows.reduce((sum, row) => sum + parseInt(row.percent!), 0)).toBe(100);
    [38, 27, 18].forEach((value, i) => expect(parseFloat(rows[i]!.bar.style.width!)).toBeCloseTo(100 * value / 83, 8));
    expect(page.host.querySelector("[data-lg-dyn-count]")!.hidden).toBe(true);
  });

  it.each(["across", "up"] as const)("draws %s with a fill inside every track and cycles the five theme colours", direction => {
    const page = mount([1, 2, 3, 4, 5, 6].map(numbered), { direction, fill: { show: "none" } });
    page.frame(1000);
    const up = direction === "up";
    expect(page.chart().style.flexDirection).toBe(up ? "row" : "column");
    expect(page.chart().style.color).toBe(palette.labels);
    const rows = page.rows();
    expect(rows.map(row => row.bar.style.backgroundColor)).toEqual([ // contract A20, L6a-11
      palette.good, palette.mid, palette.line, palette.highlight, palette.good, palette.mid,
    ]);
    rows.forEach(({ track, bar, label, percent }, i) => {
      expect(track.style.flexDirection).toBe(up ? "column-reverse" : "row");
      expect(bar.parentNode).toBe(track);
      expect(bar.style[up ? "width" : "height"]).toBe("100%");
      expect(parseFloat(bar.style[up ? "height" : "width"]!)).toBeCloseTo(100 * (i + 1) / 6, 8);
      expect(label.style.overflowWrap).toBe("anywhere");
      expect(percent).toBeUndefined();
    });
  });

  it("staggers three equal bars over their overlapping slices of the same clock", () => {
    const page = mount([1, 1, 1].map(numbered));
    const widths = () => page.rows().map(row => parseFloat(row.bar.style.width!));
    expect(widths()).toEqual([0, 0, 0]);
    page.vars.mockClear();
    page.frame(300);
    expect(widths()).toEqual([60, expect.closeTo(10, 8), 0]);
    expect(page.rows().map(row => row.percent)).toEqual(["60%", "10%", "0%"]);
    page.frame(500);
    expect(widths()).toEqual([100, 50, 0]);
    page.frame(1000);
    expect(widths()).toEqual([100, 100, 100]);
    expect(page.vars).not.toHaveBeenCalled();
  });

  it.each([8, 9])("fills one loading bar linearly over %i seconds while its messages change", seconds => {
    const page = mount([{ label: "Loading", value: { num: 0 } }], {
      max: { num: 200 }, fill: { mode: "time", seconds, messages: ["Reading answers", "Finishing"] },
    });
    for (const fraction of [0.25, 0.5, 0.75, 1]) {
      page.frame(seconds * 1000 * fraction);
      const [row] = page.rows();
      expect(row!.bar.style.width).toBe(`${fraction * 100}%`);
      expect(row!.percent).toBe(row!.bar.style.width);
      expect(row!.bar.style.backgroundColor).toBe(palette.fill);
      expect(page.host.querySelector("[data-lg-dyn-message]")!.textContent).toBe(fraction < 0.5 ? "Reading answers" : "Finishing");
    }
  });

  it("skips only unresolved items with empty labels and recomputes the shares when an answer arrives", () => {
    const missing = { var: "answer:missing" };
    const page = mount([
      { label: "{{v:reason}}", value: missing }, { label: "Named", value: missing },
      { label: "", value: { num: 0 } }, { label: "", value: { num: 3 } },
    ], { shares: true, spans: { reason: { var: "answer:reason" } } });
    page.frame(1000);
    expect(page.rows().map(row => [row.label.textContent, row.percent])).toEqual([["Named", "0%"], ["", "0%"], ["", "100%"]]);
    page.answer("reason", "Rest");
    expect(page.rows().map(row => row.label.textContent)).toEqual(["Rest", "Named", "", ""]);
    page.answer("missing", 6);
    expect(page.rows().map(row => row.percent)).toEqual(["40%", "40%", "0%", "20%"]);
  });

  it("allocates equal shares to the visible items when every picked value is zero or missing", () => {
    const page = mount([numbered(0), { label: "Named", value: { var: "answer:missing" } }, numbered(0)], { shares: true });
    page.frame(1000);
    expect(page.rows().map(row => row.percent)).toEqual(["34%", "33%", "33%"]);
    for (const row of page.rows()) expect(parseFloat(row.bar.style.width!)).toBeCloseTo(100 / 3, 8);
  });

  it("uses the greater of the picked maximum and the largest item, and clamps negative lengths to zero", () => {
    const page = mount([-4, 0, 25, 100].map(numbered), { max: { var: "answer:limit" }, values: { "answer:limit": "200" } });
    page.frame(600);
    const tip = page.rows()[2]!;
    expect([tip.bar.style.width, tip.percent]).toEqual(["6.25%", "6%"]);
    page.frame(1000);
    expect(page.rows().map(row => row.bar.style.width)).toEqual(["0%", "0%", "12.5%", "50%"]);
    expect(page.rows().map(row => row.percent)).toEqual(["0%", "0%", "13%", "50%"]);
    page.answer("limit", 0);
    expect(page.rows().map(row => row.bar.style.width)).toEqual(["0%", "0%", "25%", "100%"]);
  });

  it("normalizes finite weights even when their sum exceeds the largest finite number", () => {
    const page = mount([Number.MAX_VALUE, Number.MAX_VALUE].map(numbered), { shares: true });
    page.frame(1000);
    expect(page.rows().map(row => [row.bar.style.width, row.percent])).toEqual([["50%", "50%"], ["50%", "50%"]]);
  });
});
