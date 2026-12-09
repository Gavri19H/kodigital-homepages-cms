import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Settings = Record<string, unknown>;
type Direction = "ltr" | "rtl";
const chartWidth = 390;
const calloutSize = { width: 216, height: 42 };
const sideValue = "Weight <kg>";
const longWord = "Your projected weight after completing the programme";

function chart(line: Settings = {}, props: Settings = {}) {
  return {
    kind: "line", fill: { mode: "value", seconds: 1, show: "none" }, start: { num: 80 }, end: { num: 65 },
    line: { shape: "straight", points: 4, labels: "every", area: false, gradient: false, ...line }, ...props,
  };
}

interface Hooks {
  renderComponent(component: Settings, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

function mount(props = chart(), direction: Direction = "ltr") {
  const node = { props };
  const doc = miniDocument(`<html><body><section data-lg-section-id="forecast"><div data-lg-dyn="Visual" data-lg-dyn-id="weight">${visualDef.renderServer!(node)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  Object.assign(doc.documentElement.style, {
    "--lg-dyn-visuals-track": "border", "--lg-dyn-visuals-labels": "primary-dark",
    "--lg-dyn-visuals-line": "success", "--lg-dyn-visuals-highlight": "accent",
  });
  const computed = (el: MiniNode) => ({ direction, getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  Object.assign(host, { dispatchEvent: () => true });
  const metrics = { width: chartWidth, glyphWidth: 8 };
  const observed: Array<() => void> = [];
  class Observer {
    constructor(private refit: () => void) {}
    observe() { if (!observed.includes(this.refit)) observed.push(this.refit); }
    disconnect() {
      const index = observed.indexOf(this.refit);
      if (index >= 0) observed.splice(index, 1);
    }
  }
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const values: Record<string, string> = { "answer:unit": sideValue, "answer:start": longWord, "answer:empty": "" };
  const spans = { unit: { var: "answer:unit" }, start: { var: "answer:start" }, empty: { var: "answer:empty" } };
  const context = createContext({
    window: { __LG_DYN__: { register, vars: (ref: string) => values[ref], emit: vi.fn() } },
    document: {
      ...doc,
      createElement(tag: string) {
        return Object.assign(doc.createElement(tag), { offsetWidth: calloutSize.width, offsetHeight: calloutSize.height });
      },
      createElementNS(_ns: string, tag: string) {
        const el = doc.createElement(tag);
        Object.defineProperty(el, "isConnected", { get: () => !!el.closest("html") });
        if (tag === "svg") Object.assign(el, {
          getBoundingClientRect: () => ({ width: metrics.width - (el.parentNode?.style.marginInlineStart === "1em" ? 16 : 0) }),
        });
        if (tag === "text") Object.assign(el, {
          getComputedTextLength: () => el.textContent.length * metrics.glyphWidth,
          getBBox: () => ({ y: Number(el.getAttribute("y")) - 11, height: 14 }),
        });
        return el;
      },
    },
    getComputedStyle: computed, ResizeObserver: Observer, matchMedia: () => ({ matches: false }),
    performance: { now: Date.now }, requestAnimationFrame: (cb: (now: number) => void) => setTimeout(() => cb(Date.now()), 10),
    cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, CustomEvent,
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "weight", ...visualDef.project(node), dyn: { vars: { spans } } }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "forecast" }, screen);
  return { root, metrics, refit: () => observed.forEach(fit => fit()) };
}

const dots = (root: MiniNode) => root.querySelectorAll("[data-lg-dyn-plot] circle");
const bubbles = (root: MiniNode) => root.querySelectorAll("[data-lg-dyn-line-point-bubble]");
const curve = (root: MiniNode) => root.querySelector("path[stroke-dasharray]")!;
const side = (root: MiniNode) => root.querySelector("[data-lg-dyn-line-side-label]");
const drawn = (root: MiniNode) => ({ html: root.innerHTML, styles: [root, ...root.all()].map(el => el.style) });
function attr(el: MiniNode, key: string) {
  expect(el.hasAttribute(key), key).toBe(true);
  return Number(el.getAttribute(key));
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("the line chart's point and side labels", () => {
  it("round-trips the four optional catalogue settings", () => {
    for (const settings of [
      { point_labels: "bubble", point_markers: "ring", middle_points: "grey", side_label: "{{v:unit}}" },
      { point_labels: "plain_text", point_markers: "dot", middle_points: "line_colour", side_label: "" },
      { point_markers: "none" },
    ]) {
      expect(validateVisualProps(chart(settings))).toEqual([]);
      expect(projectVisualProps(chart(settings))).toStrictEqual(chart(settings));
    }
  });

  it.each([
    ["point_labels", /label/i], ["point_markers", /marker/i], ["middle_points", /middle/i], ["side_label", /text/i],
  ] as const)("rejects invalid %s at its own path and excludes it from the projection", (key, message) => {
    for (const value of key === "side_label" ? [false, 4, {}] : [null, "unsupported", 4]) {
      const props = chart({ [key]: value });
      expect(validateVisualProps(props)).toEqual([{ path: `props.line.${key}`, code: "invalid_visual_field", message: expect.stringMatching(message) }]);
      expect(projectVisualProps(props)).toStrictEqual(chart());
    }
  });

  it("keeps the original projection, SVG text, filled dots and timing for absent and explicit default styles", () => {
    const props = chart();
    expect(JSON.stringify(projectVisualProps(props))).toBe(JSON.stringify(props));
    const { root } = mount(props);
    const neutral = mount(chart({ point_labels: "plain_text", point_markers: "dot", middle_points: "line_colour", side_label: "" }));
    expect(root.children.map(el => el.tagName)).toEqual(["SVG", "SVG"]);
    expect(root.querySelector("svg")!.getAttribute("viewBox")).toBe("0 0 340 200");
    expect(root.children[1]!.children.map(el => [el.tagName, el.textContent])).toEqual([
      ["TEXT", "80"], ["TEXT", "75"], ["TEXT", "70"], ["TEXT", "65"],
    ]);
    expect(dots(root).map(el => [attr(el, "r"), el.getAttribute("fill"), el.getAttribute("stroke")]))
      .toEqual(Array(4).fill([3.5, "var(--lg-success)", null]));
    for (const ms of [0, 500, 500]) {
      vi.advanceTimersByTime(ms);
      expect(drawn(neutral.root)).toEqual(drawn(root));
    }
  });

  it.each([
    ["every", ["80", "75", "70", "65"]], ["ends", ["80", "65"]], ["words", [longWord, "Goal"]], ["none", []],
  ] as const)("bubbles only the eligible point labels when Labels on the points is %s", (labels, expected) => {
    const settings = { labels, start_word: "{{v:start}}", end_word: "Goal", point_labels: "bubble" };
    const { root } = mount(chart(settings, { axis_ticks: { weeks: true } }));
    vi.advanceTimersByTime(1000);
    expect(bubbles(root).map(el => el.querySelector("text")!.textContent)).toEqual(expected);
    expect(root.querySelectorAll("text").filter(el => !el.closest("[data-lg-dyn-line-point-bubble]")).map(el => el.textContent))
      .toEqual(["Week 1", "Week 2", "Week 3", "Week 4"]);
    for (const bubble of bubbles(root)) {
      expect(bubble.getAttribute("visibility")).toBe("visible");
      expect(bubble.querySelector("rect")).not.toBeNull();
      expect(bubble.querySelector("path")).not.toBeNull();
    }
  });

  it.each(["ltr", "rtl"] as const)("fits the same long text inside its bubble at 390 px and after resize in %s", direction => {
    const settings = { labels: "words", start_word: "{{v:start}}", end_word: "{{v:start}}" };
    const plain = mount(chart(settings), direction);
    const withBubbles = mount(chart({ ...settings, point_labels: "bubble" }), direction);
    for (const width of [chartWidth, 310]) {
      for (const page of [plain, withBubbles]) { page.metrics.width = width; page.refit(); }
      expect(bubbles(withBubbles.root)).toHaveLength(2);
      bubbles(withBubbles.root).forEach((bubble, i) => {
        const label = bubble.querySelector("text")!;
        const original = plain.root.querySelectorAll("text")[i]!;
        for (const key of ["x", "dx", "text-anchor", "textLength", "lengthAdjust"]) {
          expect(label.getAttribute(key), key).toBe(original.getAttribute(key));
        }
        expect(label.textContent).toBe(longWord);
        const rect = bubble.querySelector("rect")!;
        expect(attr(rect, "width")).toBeGreaterThan(attr(label, "textLength"));
        expect(attr(rect, "x")).toBeGreaterThanOrEqual(0);
        expect(attr(rect, "x") + attr(rect, "width")).toBeLessThanOrEqual(width);
        expect(attr(rect, "y")).toBeGreaterThanOrEqual(0);
        expect(attr(rect, "y") + attr(rect, "height")).toBeLessThanOrEqual(200);
      });
    }
  });

  it("keeps the point bubbles and their arrows clear of a callout wide enough to reach neighbouring points", () => {
    const settings = { point_labels: "bubble", callout: { point: 1, text: "You're making steady progress" } };
    const { root } = mount(chart(settings, { end: { num: 80 } }));
    vi.advanceTimersByTime(1000);
    const callout = root.querySelector("[data-lg-dyn-line-callout]")!;
    const left = (chartWidth - calloutSize.width) * parseFloat(callout.style.left!) / 100;
    const right = left + calloutSize.width;
    const bottom = parseFloat(callout.style.top!) * attr(root.querySelector("svg[viewBox]")!, "height") / 100;
    const top = bottom - 9 - calloutSize.height;
    expect(bubbles(root)).toHaveLength(4);
    bubbles(root).forEach((bubble, index) => {
      const rect = bubble.querySelector("rect")!;
      expect(rect.getAttribute("fill")).toBe(callout.style.backgroundColor);
      expect(attr(rect, "rx")).toBe(parseFloat(callout.style.borderRadius!));
      expect(bubble.getAttribute("fill")).toBe(callout.style.color);
      const x = attr(rect, "x"), y = attr(rect, "y");
      const pointY = attr(dots(root)[index]!, "cy");
      expect(y > pointY || y + attr(rect, "height") < pointY).toBe(true);
      expect(x + attr(rect, "width") < left || x > right || y + attr(rect, "height") < top || y > bottom).toBe(true);
      const arrow = bubble.querySelector("path")!.getAttribute("d")!.match(/-?[\d.]+/g)!.map(Number);
      for (let i = 0; i < arrow.length; i += 2) {
        expect(arrow[i]! < left || arrow[i]! > right || arrow[i + 1]! < top || arrow[i + 1]! > bottom).toBe(true);
      }
    });
  });

  it.each(["dot", "ring"] as const)("colours both interior %s markers and bubble edges from the muted token", point_markers => {
    const { root } = mount(chart({ point_markers, point_labels: "bubble", middle_points: "grey", gradient: true }));
    const stroke = curve(root).getAttribute("stroke");
    expect(stroke).toMatch(/^url\(#/);
    const gradient = root.querySelector("linearGradient")!;
    for (const [key, dot] of [["x1", dots(root)[0]!], ["x2", dots(root)[3]!]] as const) {
      expect(gradient.getAttribute(key)).toMatch(/%$/);
      expect(parseFloat(gradient.getAttribute(key)!) * 340 / 100).toBeCloseTo(attr(dot, "cx"));
    }
    const paints = [stroke, "var(--lg-border)", "var(--lg-border)", stroke];
    expect(dots(root).map(dot => dot.getAttribute(point_markers === "ring" ? "stroke" : "fill"))).toEqual(paints);
    expect(bubbles(root).map(el => el.querySelector("rect")!.getAttribute("stroke"))).toEqual(paints);
    const two = mount(chart({ points: 2, point_markers, point_labels: "bubble", middle_points: "grey" }));
    expect(bubbles(two.root).map(el => el.querySelector("rect")!.getAttribute("stroke"))).toEqual(Array(2).fill("var(--lg-success)"));
    if (point_markers === "ring") {
      for (const ring of dots(root)) {
        expect(ring.getAttribute("fill")).toBe("var(--lg-dyn-role-card_background,var(--lg-card))");
        expect(attr(ring, "stroke-width")).toBeGreaterThan(0);
      }
    }
  });

  it.each(["with_line", "at_end"])("draws no marker elements and reveals whole bubbles %s", points_appear => {
    const { root } = mount(chart({ point_markers: "none", point_labels: "bubble", points_appear }));
    expect(dots(root)).toHaveLength(0);
    vi.advanceTimersByTime(500);
    expect(bubbles(root).map(b => b.getAttribute("visibility"))).toEqual(points_appear === "at_end"
      ? Array(4).fill("hidden") : ["visible", "visible", "hidden", "hidden"]);
    vi.advanceTimersByTime(500);
    expect(bubbles(root).map(b => b.getAttribute("visibility"))).toEqual(Array(4).fill("visible"));
    expect(curve(root).getAttribute("stroke-dashoffset")).toBe("0");
  });

  it.each(["ltr", "rtl"] as const)("places the resolved vertical side label at the start in %s with one line of space", direction => {
    const { root } = mount(chart({ side_label: "{{v:unit}}" }), direction);
    const word = side(root)!;
    expect(word).not.toBeNull();
    expect(word.textContent).toBe(sideValue);
    expect(word.children).toHaveLength(0);
    expect(word.getAttribute("writing-mode")).toMatch(/^vertical/);
    expect(word.closest("svg")!.getAttribute("fill")).toBe("var(--lg-primary-dark)");
    const rtl = direction === "rtl";
    expect(parseFloat(word.getAttribute("x")!)).toBe(rtl ? 100 : 0);
    expect(Math.sign(parseFloat(word.getAttribute("dx")!))).toBe(rtl ? 1 : -1);
    const plot = root.querySelector("svg[viewBox]")!;
    expect(plot.parentNode!.style.marginInlineStart).toBe("1em");
    expect(plot.getAttribute("width")).toBe("100%");
    expect(plot.getAttribute("viewBox")).toBe("0 0 340 200");
    const original = mount(chart(), direction).root;
    function paintedPlotWidth(host: MiniNode) {
      const markers = dots(host);
      const span = attr(markers.at(-1)!, "cx") - attr(markers[0]!, "cx");
      return span * host.querySelector("svg[viewBox]")!.getBoundingClientRect().width / 340;
    }
    const lineHeight = 16 * 0.8 * Number(word.style.lineHeight);
    expect(paintedPlotWidth(original) - paintedPlotWidth(root)).toBeLessThanOrEqual(lineHeight);
  });

  it("omits empty side labels, including a value that resolves to empty", () => {
    for (const side_label of ["", "  ", "{{v:empty}}"]) {
      expect(drawn(mount(chart({ side_label })).root)).toEqual(drawn(mount(chart()).root));
    }
  });
});
