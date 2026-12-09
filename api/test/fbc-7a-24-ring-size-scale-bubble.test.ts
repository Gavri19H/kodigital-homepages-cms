import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Settings = Record<string, unknown>;
const diameters = { small: 132, medium: 176, large: 220 };
const strokes = { thin: 8, medium: 12, thick: 16 };

function ring(settings?: Settings) {
  return { ...defaultVisualProps("ring"), fill: { mode: "value", seconds: 1, show: "percent" },
    ...(settings && { ring: settings }) };
}

function scale(settings: Settings = {}, value = 75) {
  const props = defaultVisualProps("scale");
  return { ...props, start: { num: value }, scale: { ...props.scale!, ...settings } };
}

it.each([
  { kind: "ring", key: "size", choices: Object.keys(diameters), label: "ring size" },
  { kind: "ring", key: "thickness", choices: Object.keys(strokes), label: "ring thickness" },
  { kind: "scale", key: "bubble", choices: ["after_marker", "with_marker"], label: "scale bubble timing" },
  { kind: "scale", key: "marker", choices: ["slides", "at_value"], label: "scale marker motion" },
])("round-trips each stored $key choice and rejects other values at its own field", ({ kind, key, choices, label }) => {
  const propsFor = kind === "ring" ? ring : scale;
  for (const choice of choices) {
    const props = propsFor({ [key]: choice });
    expect(validateVisualProps(props)).toEqual([]);
    expect(projectVisualProps(props)).toStrictEqual(props);
  }
  for (const invalid of ["auto", 1, null]) {
    const props = propsFor({ [key]: invalid });
    expect(validateVisualProps(props)).toEqual([{
      path: `props.${kind}.${key}`, code: "invalid_visual_field", message: `Choose a supported ${label}.`,
    }]);
    expect(projectVisualProps(props)).toStrictEqual(propsFor({}));
  }
});

interface Hooks {
  renderComponent(node: Settings, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: number): void;
}

let fresh: typeof LG_DYN_PACKS;
beforeAll(async () => { fresh = (await buildDynamicRuntime()).packs; });

function visit(props: Settings, reduced = false, packs = fresh) {
  const node = { props };
  const doc = miniDocument(`<html><head></head><body><section data-lg-section-id="result">
    <div data-lg-dyn="Visual" data-lg-dyn-id="part">${visualDef.renderServer!(node)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  Object.assign(host, { dispatchEvent: () => true });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const animate = vi.fn<(frames: { opacity: number; transform: string }[], options: { duration: number }) => void>();
  let now = 0, id = 0;
  let nextFrame: ((ms: number) => void) | undefined;
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => undefined, emit() {} } },
    document: { ...doc, createElement: (tag: string) => Object.assign(doc.createElement(tag), { animate }),
      createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: reduced }), performance: { now: () => now },
    requestAnimationFrame(cb: (ms: number) => void) { nextFrame = cb; return ++id; },
    cancelAnimationFrame() { nextFrame = undefined; }, setTimeout: () => 1, clearTimeout() {}, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(packs[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "part", ...visualDef.project(node) }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "result" }, screen);
  return {
    root, animate, pill: () => root.querySelector("[data-lg-dyn-scale-pill]")!,
    dot: () => root.querySelector("[data-lg-dyn-scale-marker]")!,
    at(ms: number) {
      now = ms;
      const frame = nextFrame;
      nextFrame = undefined;
      frame?.(ms);
    },
    redraw: () => hooks.answer("other", 1),
    appearance: () => ({ html: doc.root.innerHTML, styles: doc.root.all().map(el => ({ ...el.style })) }),
  };
}

it("preserves the projection and the complete drawing of stored Visuals without the new fields", () => {
  const stored = [
    ...(["line", "bars", "cycle", "scale"] as const).map(defaultVisualProps),
    { ...scale({ you_label: "Score 75" }), grid_lines_behind: "dashed" },
    { ...scale(), start: { var: "answer:missing" } },
    ...[undefined, {}, { emoji: "⭐", word: "Steps" }, { word: "" }, { picture: "icons/walk.png" },
      { ring_ends: "square" }, { look: "half" }, { look: "dot" }, { pulse_tick: "pulse_once" },
      { pulse_tick: "tick_replaces_number" }].map(ring),
  ];
  for (const props of stored) {
    expect(projectVisualProps(props)).toStrictEqual(props);
    const base = visit(props, false, LG_DYN_PACKS);
    const current = visit(props);
    for (const ms of [0, 500, 1000]) {
      base.at(ms);
      current.at(ms);
      expect(current.appearance()).toEqual(base.appearance());
    }
  }
});

it.each(Object.entries(diameters))("draws a %s ring at each thickness without enabling centre rows", (size, width) => {
  for (const [thickness, stroke] of Object.entries(strokes)) {
    const { root } = visit(ring({ size, thickness }));
    const svg = root.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 220 220");
    expect([svg.getAttribute("width"), svg.getAttribute("height")]).toEqual([String(width), String(width)]);
    expect(svg.children.map(circle => circle.getAttribute("stroke-width"))).toEqual([String(stroke), String(stroke)]);
    expect(root.style.gridTemplateRows).toBeUndefined();
    expect(root.querySelector("[data-lg-dyn-count]")!.style.gridArea).toBe("1 / 1");
  }
});

it("keeps Large with Medium thickness identical to the original ring", () => {
  const original = visit(ring(), false, LG_DYN_PACKS);
  const chosen = visit(ring({ size: "large", thickness: "medium" }));
  for (const ms of [0, 500, 1000]) {
    original.at(ms);
    chosen.at(ms);
    expect(chosen.appearance()).toEqual(original.appearance());
  }
});

it("sizes the half-ring viewport and end dot with their strokes and keeps existing centre and completion settings", () => {
  const settings = { size: "small", thickness: "thick", ring_ends: "square", emoji: "⭐", pulse_tick: "tick_replaces_number" };
  const page = visit(ring({ ...settings, look: "half" }));
  const svg = page.root.querySelector("svg")!;
  expect(svg.getAttribute("viewBox")).toBe("0 0 220 118");
  expect(Number(svg.getAttribute("height"))).toBeCloseTo(118 * 132 / 220);
  expect(svg.children.map(path => [path.getAttribute("stroke-width"), path.getAttribute("stroke-linecap")]))
    .toEqual([["16", "butt"], ["16", "butt"]]);
  page.at(1000);
  expect(page.root.querySelector("[data-lg-ring-icon]")!.textContent).toBe("⭐");
  expect(page.root.querySelector("[data-lg-ring-tick]")!.hidden).toBe(false);
  const dotted = visit(ring({ look: "dot", thickness: "thick" }));
  expect(dotted.root.querySelector("[data-lg-ring-dot]")!.getAttribute("r")).toBe("10");
});

it("keeps the original eased motion and visible pill for With the marker", () => {
  const original = visit(scale(), false, LG_DYN_PACKS);
  const chosen = visit(scale({ bubble: "with_marker", marker: "slides" }));
  for (const [ms, left] of [[0, "0%"], [500, "65.625%"], [1000, "75%"]] as const) {
    original.at(ms);
    chosen.at(ms);
    expect(chosen.appearance()).toEqual(original.appearance());
    expect([chosen.dot().style.left, chosen.pill().style.left]).toEqual([left, left]);
    expect(chosen.pill().style.visibility).not.toBe("hidden");
  }
  expect(chosen.animate).not.toHaveBeenCalled();
});

it("reserves the bubble's space while sliding and pops it once at the destination", () => {
  const page = visit(scale({ bubble: "after_marker" }));
  for (const ms of [0, 500, 999]) {
    page.at(ms);
    expect(page.pill().style.visibility).toBe("hidden");
    expect(parseFloat(page.dot().style.left!)).toBeLessThan(75);
    expect(page.animate).not.toHaveBeenCalled();
  }
  page.at(1000);
  expect(page.pill().style.visibility).not.toBe("hidden");
  expect(page.pill().textContent).toBe("You 75");
  expect([page.dot().style.left, page.pill().style.left]).toEqual(["75%", "75%"]);
  expect(page.animate).toHaveBeenCalledTimes(1);
  const [frames, { duration }] = page.animate.mock.calls[0]!;
  expect(frames[0]).toMatchObject({ opacity: 0, transform: expect.stringContaining("scale(") });
  expect(frames.at(-1)).toMatchObject({ opacity: 1, transform: page.pill().style.transform });
  expect(duration).toBeGreaterThan(0);
  expect(duration).toBeLessThanOrEqual(300);
  page.redraw();
  expect(page.pill().style.visibility).not.toBe("hidden");
  expect(page.animate).toHaveBeenCalledTimes(1);
});

it.each(["with_marker", "after_marker"])("places both dot and pill at the value from the first frame with %s", bubble => {
  const page = visit(scale({ marker: "at_value", bubble }));
  for (const ms of [0, 250, 1000]) {
    page.at(ms);
    expect([page.dot().style.left, page.pill().style.left, page.pill().style.transform])
      .toEqual(["75%", "75%", "translateX(-75%)"]);
    expect(page.pill().style.visibility).not.toBe("hidden");
  }
});

it("shows an already settled marker immediately at the low end and skips motion for reduced-motion visitors", () => {
  for (const [value, reduced] of [[0, false], [75, true]] as const) {
    const page = visit(scale({ marker: "slides", bubble: "after_marker" }, value), reduced);
    expect(page.dot().style.left).toBe(`${value}%`);
    expect(page.pill().style.left).toBe(page.dot().style.left);
    expect(page.pill().style.visibility).not.toBe("hidden");
    expect(page.pill().textContent).toBe(`You ${value}`);
    if (reduced) expect(page.animate).not.toHaveBeenCalled();
  }
});
