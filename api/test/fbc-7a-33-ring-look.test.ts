import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { KEYS_7A } from "../src/public/leadgen/dynamic/keys/7a";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const looks = ["dot", "ring", "half"] as const;
const centre = { emoji: "⭐", word: "Ready" };
const lineColor = "#159390";
const trackColor = "#e1ded9";

function savedRing(settings?: Record<string, unknown>, percent = 50) {
  return { type: "Visual", props: {
    ...defaultVisualProps("ring"), end: { num: percent }, fill: { mode: "value", seconds: 1, show: "percent" },
    ...(settings && { ring: settings }),
  } };
}

it.each(looks)("accepts and projects the stored %s look", look => {
  const node = savedRing({ look });
  expect(visualDef.validate(node)).toEqual([]);
  expect(visualDef.project(node).props).toStrictEqual(node.props);
});

it("rejects Square at the Look field and preserves the other ring settings", () => {
  const node = savedRing({ ...centre, look: "square" });
  expect(visualDef.validate(node)).toEqual([{
    path: "props.ring.look", code: "invalid_visual_field", message: "Choose Ring, Ring with dot or Half ring.",
  }]);
  expect(visualDef.project(node).props).toStrictEqual(savedRing(centre).props);
});

it("leaves an absent look out of legacy records", () => {
  for (const settings of [undefined, {}, centre, { ring_ends: "square" }]) {
    const node = savedRing(settings);
    expect(visualDef.validate(node)).toEqual([]);
    expect(visualDef.project(node).props).toStrictEqual(node.props);
  }
});

it("registers the Ring loader Look against the Visual's ring settings", () => {
  expect(KEYS_7A.filter(key => key.id === "K7a-75")).toEqual([{
    id: "K7a-75", record: "part-type:Visual", path: "props.ring.look", type: "enum: ring / dot / half",
    owner: "7a", status: "new", drawnStart: "Ring", backs: ["part-ring-loader/style/look"],
  }]);
});

type Hooks = {
  renderComponent(node: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
};

let packs: typeof LG_DYN_PACKS;
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; });

function draw(settings?: Record<string, unknown>, percent = 50, assets = packs) {
  const node = savedRing(settings, percent);
  const doc = miniDocument(`<html><head></head><body><section data-lg-section-id="results">
    <div data-lg-dyn="Visual" data-lg-dyn-id="loader">${visualDef.renderServer!(node)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  Object.assign(host, { dispatchEvent: () => true });
  doc.documentElement.style["--lg-dyn-visuals-line"] = lineColor;
  doc.documentElement.style["--lg-dyn-visuals-track"] = trackColor;
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let nextFrame!: (ms: number) => void;
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } },
    document: { ...doc, createElementNS: (_namespace: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: false }), performance: { now: () => 0 }, CustomEvent,
    requestAnimationFrame(callback: typeof nextFrame) { nextFrame = callback; return 1; },
    cancelAnimationFrame() {}, setTimeout, clearTimeout,
  });
  for (const name of visualDef.packs) runInContext(assets[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "loader", ...visualDef.project(node) }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "results" }, screen);
  return { root, frame: (t: number) => nextFrame(t * 1000) };
}

// The mini-DOM serialises attributes in innerHTML and stores CSSOM assignments separately.
function appearance(root: MiniNode) {
  return { html: root.innerHTML, styles: [root, ...root.all()].map(el => el.style) };
}

it("keeps the full ring DOM and grid for absent and explicit Ring", () => {
  for (const settings of [undefined, { ring_ends: "square" }, centre, { word: "" }]) {
    const previous = draw(settings, 50, LG_DYN_PACKS);
    const absent = draw(settings);
    const explicit = draw({ ...settings, look: "ring" });
    for (const t of [0, 0.5, 1]) {
      for (const page of [previous, absent, explicit]) page.frame(t);
      expect(appearance(absent.root)).toEqual(appearance(previous.root));
      expect(appearance(explicit.root)).toEqual(appearance(previous.root));
    }
  }
  expect(draw({}).root.style.gridTemplateRows).toBe("1fr auto auto auto 1fr");
});

it("moves one line-coloured dot from the top through the quarter turn to the 50% endpoint", () => {
  const page = draw({ look: "dot" });
  const plain = draw();
  const svg = page.root.querySelector("svg")!;
  const dots = svg.querySelectorAll("[data-lg-ring-dot]");
  expect(dots).toHaveLength(1);
  const dot = dots[0]!;
  const arc = svg.querySelector("circle[stroke-dasharray]")!;
  expect(dot.tagName).toBe("CIRCLE");
  expect(dot.getAttribute("fill")).toBe(lineColor);
  expect(arc.getAttribute("stroke")).toBe(lineColor);
  expect(Number(dot.getAttribute("r")) * 2).toBeGreaterThan(Number(arc.getAttribute("stroke-width")));
  for (const [t, x, y] of [[0, 110, 14], [0.5, 206, 110], [1, 110, 206]] as const) {
    page.frame(t);
    plain.frame(t);
    expect(svg.innerHTML.startsWith(plain.root.querySelector("svg")!.innerHTML)).toBe(true);
    expect(Number(dot.getAttribute("cx"))).toBeCloseTo(x);
    expect(Number(dot.getAttribute("cy"))).toBeCloseTo(y);
  }
});

it.each([50, 100])("fills the cropped upper semicircle to %i percent of its path length", percent => {
  const page = draw({ look: "half" }, percent);
  const svg = page.root.querySelector("svg")!;
  expect(svg.children.map(el => el.tagName)).toEqual(["PATH", "PATH"]);
  const [track, fill] = svg.children as [MiniNode, MiniNode];
  // Left to right, clockwise in SVG coordinates, on a circle with radius 96.
  expect(track.getAttribute("d")!.match(/[MA]|-?\d+(?:\.\d+)?/g)).toEqual([
    "M", "14", "110", "A", "96", "96", "0", "0", "1", "206", "110",
  ]);
  expect(fill.getAttribute("d")).toBe(track.getAttribute("d"));
  expect(track.getAttribute("stroke")).toBe(trackColor);
  expect(fill.getAttribute("stroke")).toBe(lineColor);
  expect(svg.getAttribute("style")).toContain("max-width:100%");
  const height = 110 + Number(track.getAttribute("stroke-width")) / 2;
  expect(svg.getAttribute("viewBox")).toBe(`0 0 220 ${height}`);
  expect(Number(svg.getAttribute("height"))).toBe(height);
  expect(page.root.style.minHeight).toBe("0");
  const length = Math.PI * 96;
  expect(Number(fill.getAttribute("stroke-dasharray"))).toBeCloseTo(length);
  for (const t of [0, 0.5, 1]) {
    page.frame(t);
    expect(length - Number(fill.getAttribute("stroke-dashoffset"))).toBeCloseTo(length * t * percent / 100);
  }
});

it.each(looks)("keeps the centre, stroke width and selected ring ends on the %s look", look => {
  for (const [ring_ends, cap] of [["round", "round"], ["square", "butt"]] as const) {
    const page = draw({ ...centre, look, ring_ends });
    page.frame(1);
    const icon = page.root.querySelector("[data-lg-ring-icon]")!;
    const count = page.root.querySelector("[data-lg-dyn-count]")!;
    const word = page.root.querySelector("[data-lg-ring-word]")!;
    expect([icon.textContent, count.textContent, word.textContent]).toEqual([centre.emoji, "50%", centre.word]);
    expect([icon.style.gridArea, count.style.gridArea, word.style.gridArea]).toEqual(["2 / 1", "3 / 1", "4 / 1"]);
    const svg = page.root.querySelector("svg")!;
    const [track, fill] = svg.children;
    expect(fill!.getAttribute("stroke-linecap")).toBe(cap);
    expect(fill!.getAttribute("stroke-width")).toBe("12");
    expect(track!.getAttribute("stroke-width")).toBe(fill!.getAttribute("stroke-width"));
    expect(svg.getAttribute("style")).toContain(look === "half" ? "grid-area:1 / 1;" : "grid-area:1 / 1 / 6;");
    if (look === "half") expect(track!.getAttribute("stroke-linecap")).toBe(cap);
  }
});
