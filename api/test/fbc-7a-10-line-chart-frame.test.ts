import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Settings = Record<string, unknown>;
const fill = { mode: "value", seconds: 1, show: "none" };
const callout = { point: 1, text: "Halfway" };
const zones = [18.5, 25, 30, 40].map((upto, i) => ({ label: ["Low", "Normal", "Elevated", "High"][i]!, upto }));

function line(frame: Settings = {}, settings: Settings = {}) {
  return { kind: "line", fill, start: { num: 80 }, end: { num: 60 },
    line: { shape: "straight", points: 3, labels: "every", area: true, gradient: false, callout, ...settings }, ...frame };
}

function scale(settings: Settings = {}) {
  return { kind: "scale", fill, start: { num: 28.4 }, min: { num: 15 }, max: { num: 40 },
    scale: { zones, you_label: "You" }, ...settings };
}

interface Hooks {
  renderComponent(component: Settings, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

function mount(props: Settings, reduced = false) {
  const saved = { props };
  const doc = miniDocument(`<html><body><section data-lg-section-id="result"><div data-lg-dyn="Visual" data-lg-dyn-id="chart">${visualDef.renderServer!(saved)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  doc.documentElement.style["--lg-dyn-visuals-track"] = "primary-wash";
  doc.documentElement.style["--lg-dyn-visuals-labels"] = "primary-dark";
  const computed = (el: MiniNode) => ({ direction: "ltr", getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  Object.assign(host, { dispatchEvent: () => true });
  const animate = vi.fn<(frames: { opacity: number; transform: string }[], options: { duration: number; easing: string }) => void>();
  function element(tag: string) {
    const el = Object.assign(doc.createElement(tag), { animate });
    if (tag === "div") Object.assign(el, { offsetHeight: 48 });
    if (tag === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width: 390 }) });
    if (tag === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 8 });
    return el;
  }
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const values: Record<string, string> = { "answer:who": "<em>Sam</em>", "answer:empty": "" };
  const browser = Object.assign(new EventTarget(), { __LG_DYN__: { register, vars: (ref: string) => values[ref], emit: vi.fn() } });
  const context = createContext({
    window: browser, document: { ...doc, createElement: element, createElementNS: (_ns: string, tag: string) => element(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: reduced }), performance: { now: Date.now },
    requestAnimationFrame: (cb: (time: number) => void) => setTimeout(() => cb(Date.now()), 10),
    cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  const spans = { who: { var: "answer:who" }, empty: { var: "answer:empty" } };
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "chart", ...visualDef.project(saved), dyn: { vars: { spans } } }, host)).toBe(true);
  return {
    root, animate, enter: () => hooks.screenEnter(0, { section_public_id: "result" }, screen),
    refresh: () => browser.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:today"] } })),
  };
}

const marks = (root: MiniNode) => root.querySelectorAll("[data-lg-dyn-plot] circle");
const captions = (root: MiniNode) => root.querySelectorAll("text");
const bubble = (root: MiniNode) => root.querySelector("[data-lg-dyn-line-callout]")!;
const plotSvg = (root: MiniNode) => root.querySelector("svg[viewBox]")!;
function numberAttr(node: MiniNode, name: string) {
  expect(node.hasAttribute(name)).toBe(true);
  return Number(node.getAttribute(name));
}
function drawn(root: MiniNode) {
  return { html: root.innerHTML, styles: [root, ...root.all()].map(el => el.style) };
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("line chart frame and scale grid settings", () => {
  it("projects each supported value beside the original callout object", () => {
    const cases = [
      ...["short", "medium", "tall"].map(height => line({ height })),
      ...["none", "light", "dashed"].map(grid_lines => line({ grid_lines })),
      ...["none", "dashed"].map(grid_lines_behind => scale({ grid_lines_behind })),
      ...["", "For {{v:who}}"].map(note_under_chart => line({ note_under_chart })),
      ...["after_line", "with_line"].map(callout_timing => line({}, { callout_timing })),
      ...["with_line", "at_end"].map(points_appear => line({}, { points_appear })),
    ];
    for (const props of cases) {
      expect(validateVisualProps(props)).toEqual([]);
      expect(projectVisualProps(props)).toStrictEqual(props);
    }
  });

  const invalidFields = [
    ["height", (v: unknown) => line({ height: v }), /height/i],
    ["grid_lines", (v: unknown) => line({ grid_lines: v }), /grid/i],
    ["grid_lines_behind", (v: unknown) => scale({ grid_lines_behind: v }), /grid/i],
    ["note_under_chart", (v: unknown) => line({ note_under_chart: v }), /text/i],
    ["line.callout_timing", (v: unknown) => line({}, { callout_timing: v }), /callout/i],
    ["line.points_appear", (v: unknown) => line({}, { points_appear: v }), /point/i],
  ] as const;
  it.each(invalidFields)("rejects an unsupported %s at its stored path", (key, example, message) => {
    for (const v of key === "note_under_chart" ? [null, 7, {}] : ["unsupported", null, 7]) {
      expect(validateVisualProps(example(v))).toEqual([{ path: `props.${key}`, code: "invalid_visual_field", message: expect.stringMatching(message) }]);
      expect(projectVisualProps(example(v))).toStrictEqual(key === "grid_lines_behind" ? scale() : line());
    }
  });

  it("keeps frame settings on their own chart kinds", () => {
    for (const [props, key] of [
      [line({ grid_lines_behind: "dashed" }), "grid_lines_behind"],
      [scale({ height: "tall" }), "height"], [scale({ grid_lines: "light" }), "grid_lines"],
      [scale({ note_under_chart: "Only for a line" }), "note_under_chart"],
    ] as const) {
      expect(validateVisualProps(props)).toMatchObject([{ path: `props.${key}`, code: "unknown_visual_field" }]);
      expect(projectVisualProps(props)).not.toHaveProperty(key);
    }
  });

  it("retains legacy projection, drawing and timing when fields are absent or their neutral choices are drawn", () => {
    for (const props of [line(), scale()]) expect(JSON.stringify(projectVisualProps(props))).toBe(JSON.stringify(props));
    const legacy = mount(line());
    const explicit = mount(line({ height: "medium", grid_lines: "none", note_under_chart: "" }, { callout_timing: "after_line", points_appear: "with_line" }));
    const oldScale = mount(scale());
    const plainScale = mount(scale({ grid_lines_behind: "none" }));
    for (const visual of [legacy, explicit, oldScale, plainScale]) visual.enter();
    const root = legacy.root;
    expect(plotSvg(root).getAttribute("viewBox")).toBe("0 0 340 200");
    expect(marks(root).map(dot => [numberAttr(dot, "cx"), numberAttr(dot, "cy")])).toEqual([[16, 26], [170, 88], [324, 150]]);
    expect(captions(root).map(el => el.textContent)).toEqual(["80", "70", "60"]);
    expect(oldScale.root.querySelector("[data-lg-dyn-scale-chart]")!.children.map(el => [...el.attrs.keys()][0]))
      .toEqual(["data-lg-dyn-scale-pill", "data-lg-dyn-scale-bar", "data-lg-dyn-scale-ticks", "data-lg-dyn-scale-labels"]);
    for (const advance of [0, 500, 500]) {
      vi.advanceTimersByTime(advance);
      expect(drawn(explicit.root)).toEqual(drawn(root));
      expect(drawn(plainScale.root)).toEqual(drawn(oldScale.root));
    }
  });

  it.each(["short", "tall"])("changes the %s plot span and keeps the labels, zone and callout within the drawing", height => {
    const frame = { axis_ticks: { weeks: true }, note_under_chart: "Forecast" };
    const settings = { zone: { after: "end", label: "Maintain" }, callout: { point: "end", text: "Goal" } };
    const medium = mount(line(frame, settings));
    const { root } = mount(line({ ...frame, height }, settings));
    const h = numberAttr(plotSvg(root), "height");
    const range = (el: MiniNode) => numberAttr(marks(el)[2]!, "cy") - numberAttr(marks(el)[0]!, "cy");
    const sign = height === "tall" ? 1 : -1;
    expect(sign * (h - numberAttr(plotSvg(medium.root), "height"))).toBeGreaterThan(0);
    expect(sign * (range(root) - range(medium.root))).toBeGreaterThan(0);
    expect(plotSvg(root).getAttribute("viewBox")).toBe(`0 0 340 ${h}`);
    const words = root.querySelectorAll("svg").find(el => el.getAttribute("font-size") === "0.8em")!;
    expect(numberAttr(words, "height")).toBe(h);
    for (const label of words.children) {
      expect(numberAttr(label, "y")).toBeGreaterThan(10);
      expect(numberAttr(label, "y") + 3).toBeLessThan(h);
    }
    const goalY = numberAttr(marks(root)[2]!, "cy");
    const band = root.querySelector("[data-lg-dyn-line-zone] rect")!;
    expect(numberAttr(band, "y")).toBe(goalY);
    expect(numberAttr(words.children[2]!, "y") - 14).toBeGreaterThan(goalY + numberAttr(band, "height"));
    expect(parseFloat(bubble(root).style.top!) * h / 100).toBeCloseTo(goalY);
    expect(parseFloat(bubble(root).parentNode!.style.marginTop!) + goalY).toBeGreaterThanOrEqual(48 + 9);
  });

  it.each(["light", "dashed"])("draws %s horizontal guides behind the area and stroke using the track colour", grid_lines => {
    const { root } = mount(line({ grid_lines }));
    const plot = root.querySelector("[data-lg-dyn-plot]")!;
    const guides = plot.querySelectorAll("line");
    expect(guides.length).toBeGreaterThan(1);
    const ys = guides.map(el => numberAttr(el, "y1"));
    expect(new Set(ys).size).toBe(ys.length);
    for (const guide of guides) {
      expect(numberAttr(guide, "y1")).toBe(numberAttr(guide, "y2"));
      expect([numberAttr(guide, "x1"), numberAttr(guide, "x2")]).toEqual([16, 324]);
      expect(guide.getAttribute("stroke")).toBe("var(--lg-primary-wash)");
      expect(numberAttr(guide, "stroke-width")).toBe(1);
      expect(guide.hasAttribute("stroke-dasharray")).toBe(grid_lines === "dashed");
      expect(plot.all().indexOf(guide)).toBeLessThan(plot.all().indexOf(plot.querySelector("path")!));
    }
  });

  it("places a filled note below the chart as smaller text in the labels colour and omits empty results", () => {
    const { root } = mount(line({ note_under_chart: "Illustration for {{v:who}}" }));
    const note = root.querySelector("[data-lg-dyn-line-note]")!;
    expect(note.textContent).toBe("Illustration for <em>Sam</em>");
    expect(note.children).toEqual([]);
    expect(note.style.color).toBe("var(--lg-primary-dark)");
    expect(note.style.fontSize).toMatch(/em$/);
    expect(parseFloat(note.style.fontSize!)).toBeLessThan(0.8);
    expect(root.children.indexOf(note)).toBeGreaterThan(root.children.indexOf(bubble(root).parentNode!));
    for (const value of ["", "   ", "{{v:empty}}"]) {
      expect(mount(line({ note_under_chart: value })).root.querySelector("[data-lg-dyn-line-note]")).toBeNull();
    }
  });

  it.each([
    ["with_line", "at_end"], ["after_line", "at_end"],
    ["with_line", "with_line"], ["after_line", "with_line"],
  ])("runs callout %s and points %s independently, with one entrance per element", (callout_timing, points_appear) => {
    const page = mount(line({}, { callout_timing, points_appear }));
    page.enter();
    const { root, animate } = page;
    const atEnd = points_appear === "at_end";
    const atPoint = callout_timing === "with_line";
    const values = captions(root);
    function expectMarks(visibility: string[]) {
      for (const nodes of [marks(root), values]) expect(nodes.map(el => el.getAttribute("visibility"))).toEqual(visibility);
    }
    vi.advanceTimersByTime(490);
    expect(bubble(root).style.visibility).toBe("hidden");
    vi.advanceTimersByTime(10);
    expectMarks(atEnd ? ["hidden", "hidden", "hidden"] : ["visible", "visible", "hidden"]);
    expect(bubble(root).style.visibility).toBe(atPoint ? "visible" : "hidden");
    expect(animate).toHaveBeenCalledTimes(atPoint ? 1 : 0);
    vi.advanceTimersByTime(490);
    if (atEnd) expectMarks(["hidden", "hidden", "hidden"]);
    vi.advanceTimersByTime(10);
    expectMarks(["visible", "visible", "visible"]);
    expect(bubble(root).style.visibility).toBe("visible");
    const popped = atEnd ? [bubble(root), ...marks(root), ...values] : [bubble(root)];
    expect(animate).toHaveBeenCalledTimes(popped.length);
    for (const el of popped) expect(animate.mock.contexts).toContain(el);
    for (const [frames, options] of animate.mock.calls) {
      expect(frames.map(f => f.opacity)).toEqual([0, 1]);
      expect(frames[0]!.transform).toContain("translateY(6px)");
      expect(options).toEqual({ duration: 250, easing: "ease-out" });
    }
    page.refresh();
    expect(animate).toHaveBeenCalledTimes(popped.length);
  });

  it("reveals a last-point callout when the shortened line reaches its zone while end-timed points wait", () => {
    const page = mount(line({}, { zone: { after: "end", label: "Maintain" }, callout: { point: "end", text: "Goal" },
      callout_timing: "with_line", points_appear: "at_end" }));
    page.enter();
    vi.advanceTimersByTime(840);
    expect(bubble(page.root).style.visibility).toBe("hidden");
    vi.advanceTimersByTime(10);
    expect(bubble(page.root).style.visibility).toBe("visible");
    expect(marks(page.root).every(dot => dot.getAttribute("visibility") === "hidden")).toBe(true);
    vi.advanceTimersByTime(150);
    expect(marks(page.root).every(dot => dot.getAttribute("visibility") === "visible")).toBe(true);
  });

  it("shows the completed drawing immediately without pops under reduced motion", () => {
    const page = mount(line({}, { callout_timing: "with_line", points_appear: "at_end" }), true);
    function expectFinished() {
      expect(page.root.querySelector("path[stroke-dasharray]")!.getAttribute("stroke-dashoffset")).toBe("0");
      expect(bubble(page.root).style.visibility).toBe("visible");
      expect([...marks(page.root), ...captions(page.root)].every(el => el.getAttribute("visibility") === "visible")).toBe(true);
      expect(page.animate).not.toHaveBeenCalled();
    }
    expectFinished();
    page.enter();
    expectFinished();
  });

  it.each([
    { min: 15, max: 40, edges: [15, 18.5, 25, 30, 40] },
    { min: 20, max: 28, edges: [20, 25, 28] },
    { min: 15, max: 50, edges: [15, 18.5, 25, 30, 40] },
  ])("puts dashed guides behind the track at the visible zone edges from $min to $max", ({ min, max, edges }) => {
    const bounds = { min: { num: min }, max: { num: max } };
    const { root } = mount(scale({ ...bounds, grid_lines_behind: "dashed" }));
    const bar = root.querySelector("[data-lg-dyn-scale-bar]")!;
    const grid = root.querySelector("[data-lg-dyn-scale-grid]")!;
    expect(grid.parentNode).toBe(bar.parentNode);
    expect(grid.style.position).toBe("absolute");
    expect(parseFloat(grid.style.inset!)).toBeLessThan(0);
    const guides = root.all().filter(el => el.style.borderLeft?.includes("dashed"));
    expect(guides).toHaveLength(edges.length);
    guides.forEach((guide, i) => {
      expect(guide.style.position).toBe("absolute");
      expect(parseFloat(guide.style.left!)).toBeCloseTo(100 * (edges[i]! - min) / (max - min));
      expect([guide.style.top, guide.style.bottom]).toEqual(["0", "0"]);
      expect(guide.style.borderLeft).toContain("var(--lg-primary-wash)");
      expect(root.all().indexOf(guide)).toBeLessThan(root.all().indexOf(bar));
      expect(guide.closest('[aria-hidden="true"]')).not.toBeNull();
    });
    const plain = mount(scale(bounds)).root;
    expect(bar.style).toEqual(plain.querySelector("[data-lg-dyn-scale-bar]")!.style);
    expect(root.textContent).toBe(plain.textContent);
  });
});
