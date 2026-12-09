import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const shapes = ["ring", "corners", "two_lines"] as const;
const sizes = ["small", "medium", "large"] as const;
const nodes = ["Stress", "Cortisol", "Poor sleep", "Cravings", "Weight gain"].map((label, i) => ({
  label, lit: i % 2 === 0 ? { always: true } : { never: true },
}));
type Settings = Record<string, unknown>;

function stored(settings: Settings = {}) {
  return { kind: "cycle", fill: { mode: "value", seconds: 1, show: "none" }, cycle: { nodes, reveal: "one_by_one", ...settings } };
}

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

function page(settings: Settings = {}, reduced = true) {
  const saved = { props: stored(settings) };
  const doc = miniDocument(`<html><body><section data-lg-section-id="result"><div data-lg-dyn="Visual" data-lg-dyn-id="cycle">${visualDef.renderServer!(saved)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(root.style, computed(root));
  Object.assign(host, { dispatchEvent: () => true });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } },
    document: {
      ...doc,
      createElementNS(_ns: string, tag: string) {
        const el = doc.createElement(tag);
        Object.defineProperty(el.style, "setProperty", { value: (key: string, value: string) => { el.style[key] = value; } });
        return el;
      },
    },
    getComputedStyle: computed, matchMedia: () => ({ matches: reduced }), performance: { now: Date.now },
    requestAnimationFrame: (cb: (time: number) => void) => setTimeout(() => cb(Date.now()), 10),
    cancelAnimationFrame: clearTimeout, clearTimeout, setTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "cycle", props: visualDef.project(saved).props }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "result" }, screen);
  const svg = root.querySelector("svg")!;
  return { root, svg, words: root.querySelectorAll("span"), arrows: svg.querySelectorAll("path") };
}

const percent = (value: string | undefined) => {
  expect(value).toMatch(/%$/);
  return parseFloat(value!) / 100;
};
const centre = (word: MiniNode) => ({ x: percent(word.style.left), y: percent(word.style.top) });

function pathPoints(arrow: MiniNode) {
  const coords = arrow.getAttribute("d")!.replace(/[MLQ]/g, " ").trim().split(/\s+/).map(Number);
  return Array.from({ length: coords.length / 2 }, (_, i) => ({ x: coords[2 * i]!, y: coords[2 * i + 1]! }));
}

function expectClosedLoop({ svg, arrows, words }: ReturnType<typeof page>, straight: boolean) {
  const [left, top, width, height] = svg.getAttribute("viewBox")!.split(" ").map(Number);
  const points = words.map(centre).map(p => ({ x: left! + p.x * width!, y: top! + p.y * height! }));
  expect(arrows).toHaveLength(words.length);
  const marker = svg.querySelector("marker")!;
  for (const [i, arrow] of arrows.entries()) {
    const from = points[(i + points.length - 1) % points.length]!;
    const to = points[i]!;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    const path = pathPoints(arrow);
    const start = path[0]!;
    const end = path.at(-1)!;
    expect(arrow.getAttribute("marker-end")).toBe(`url(#${marker.id})`);
    for (const [p, node] of [[start, from], [end, to]] as const) {
      const inset = Math.hypot(p.x - node.x, p.y - node.y);
      expect(inset).toBeGreaterThan(0);
      expect(inset).toBeLessThan(length / 2);
    }
    if (straight) {
      for (const p of path) expect((p.x - from.x) * dy - (p.y - from.y) * dx).toBeCloseTo(0, 7);
      const along = (p: typeof from) => ((p.x - from.x) * dx + (p.y - from.y) * dy) / (length * length);
      expect(along(start)).toBeGreaterThan(0);
      expect(along(end)).toBeGreaterThan(along(start));
      expect(along(end)).toBeLessThan(1);
    }
  }
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("Cycle shape and size", () => {
  it("round-trips the three picture choices and sizes independently, retaining absent fields", () => {
    for (const shape of [undefined, ...shapes]) {
      for (const size of [undefined, ...sizes]) {
        const props = stored({ ...(shape && { shape }), ...(size && { size }) });
        expect(validateVisualProps(props)).toEqual([]);
        expect(projectVisualProps(props)).toStrictEqual(props);
      }
    }
  });

  it.each([["shape", "square"], ["size", "huge"]] as const)("rejects an invalid %s at the authored path", (field, unsupported) => {
    for (const value of [unsupported, 2, null, ""]) {
      const props = stored({ [field]: value });
      expect(validateVisualProps(props)).toEqual([{
        path: `props.cycle.${field}`, code: "invalid_visual_field", message: expect.stringMatching(new RegExp(`choose.*${field}`, "i")),
      }]);
      expect(projectVisualProps(props)).toStrictEqual(stored());
    }
  });

  it("draws the legacy 300-unit ring for absent settings, Ring and Medium", () => {
    expect(JSON.stringify(projectVisualProps(stored()))).toBe(JSON.stringify(stored()));
    const legacy = page();
    expect(legacy.svg.getAttribute("viewBox")).toBe("0 0 300 300");
    expect(legacy.svg.getAttribute("width")).toBe("100%");
    expect(legacy.svg.parentNode!.style).toEqual({ position: "relative" });
    expectClosedLoop(legacy, false);
    legacy.words.forEach((word, i) => {
      const angle = i * 2 * Math.PI / nodes.length - Math.PI / 2;
      const p = centre(word);
      expect(p.x).toBeCloseTo(0.5 + 0.4 * Math.cos(angle), 12);
      expect(p.y).toBeCloseTo(0.5 + 0.4 * Math.sin(angle), 12);
      expect(word.style.fontSize).toBe("0.875em");
      const [, control, end] = pathPoints(legacy.arrows[i]!);
      expect(control!.x).toBeCloseTo(150 + 75 * Math.cos(angle - Math.PI / nodes.length), 10);
      expect(control!.y).toBeCloseTo(150 + 75 * Math.sin(angle - Math.PI / nodes.length), 10);
      expect(Math.hypot(end!.x - 300 * p.x, end!.y - 300 * p.y)).toBeCloseTo(32, 10);
    });
    for (const fields of [{ shape: "ring" }, { size: "medium" }, { shape: "ring", size: "medium" }]) {
      const drawn = page(fields);
      expect(drawn.root.innerHTML).toBe(legacy.root.innerHTML);
      expect(drawn.root.all().map(el => el.style)).toStrictEqual(legacy.root.all().map(el => el.style));
    }
  });

  it("joins successive corners of a regular polygon with inset straight arrows", () => {
    for (let count = 3; count <= 8; count++) {
      const outer = Array.from({ length: count }, (_, i) => nodes[i % nodes.length]!);
      const part = page({ shape: "corners", nodes: outer });
      expect(part.words.map(word => word.textContent)).toEqual(outer.map(node => node.label));
      const radius = 0.5 - centre(part.words[0]!).y;
      expect(radius).toBeGreaterThan(0);
      part.words.map(centre).forEach((p, i) => {
        const angle = 2 * Math.PI * i / count - Math.PI / 2;
        expect(p.x).toBeCloseTo(0.5 + radius * Math.cos(angle), 10);
        expect(p.y).toBeCloseTo(0.5 + radius * Math.sin(angle), 10);
      });
      expectClosedLoop(part, true);
    }
  });

  it("crosses the top row, returns along the bottom row and connects both ends for odd and even counts", () => {
    for (let count = 3; count <= 8; count++) {
      const outer = Array.from({ length: count }, (_, i) => nodes[i % nodes.length]!);
      const part = page({ shape: "two_lines", nodes: outer });
      expect(part.words.map(word => word.textContent)).toEqual(outer.map(node => node.label));
      const points = part.words.map(centre);
      const split = Math.ceil(count / 2);
      const top = points.slice(0, split);
      const bottom = points.slice(split);
      expect(top[0]!.y).toBeLessThan(bottom[0]!.y);
      for (const row of [top, bottom]) {
        expect(new Set(row.map(p => p.y)).size).toBe(1);
        for (let i = 1; i < row.length; i++) {
          if (row === top) expect(row[i]!.x).toBeGreaterThan(row[i - 1]!.x);
          else expect(row[i]!.x).toBeLessThan(row[i - 1]!.x);
        }
      }
      if (bottom.length > 1) {
        expect(bottom[0]!.x).toBeCloseTo(top.at(-1)!.x, 10);
        expect(bottom.at(-1)!.x).toBeCloseTo(top[0]!.x, 10);
      }
      expectClosedLoop(part, true);
    }
  });

  it.each(shapes)("scales the %s drawing, its arrows and its word text together", shape => {
    function measure(size: string, words_sit: string) {
      const part = page({ shape, size, words_sit, nodes: nodes.map(node => ({ ...node, label: "A" })), word_middle: "B" });
      const chart = part.svg.parentNode!;
      const [middle, ...words] = part.words;
      const points = words.map(centre);
      const font = (word: MiniNode) => {
        const em = Number(/([\d.]+)em/.exec(word.style.fontSize!)![1]);
        const limit = /([\d.]+)cqi/.exec(word.style.fontSize!);
        return Math.min(em * 16 * parseFloat(chart.style.fontSize ?? "1"), limit ? Number(limit[1]) * 3.9 : Infinity);
      };
      const width = Number(part.svg.getAttribute("viewBox")!.split(" ")[2]);
      return { span: Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x)),
        stroke: Number(part.arrows[0]!.getAttribute("stroke-width")) / width, word: font(words[0]!), middle: font(middle!) };
    }
    for (const look of ["pills", "plain_text", "circles"]) {
      const small = measure("small", look);
      const medium = measure("medium", look);
      const large = measure("large", look);
      for (const key of ["span", "stroke", "word", "middle"] as const) {
        expect(small[key]).toBeLessThan(medium[key]);
        expect(large[key]).toBeGreaterThan(medium[key]);
        expect(small[key] / medium[key]).toBeCloseTo(small.span / medium.span, 8);
        expect(large[key] / medium[key]).toBeCloseTo(large.span / medium.span, 8);
      }
    }
  });

  it.each(shapes)("keeps eight %s word boxes inside 390 px and clear of their neighbours", shape => {
    const outer = Array.from({ length: 8 }, (_, i) => ({ ...nodes[0]!, label: i % 2 ? "W".repeat(40) : "Very long words with spaces for wrapping" }));
    for (const size of ["small", "large"]) {
      for (const words_sit of ["pills", "plain_text", "circles"]) {
        const part = page({ shape, size, words_sit, nodes: outer, word_middle: "You" });
        const [middle, ...words] = part.words;
        expect(words.map(word => word.textContent)).toEqual(outer.map(node => node.label));
        // mini-dom has no font layout. Use the largest boxes allowed by the emitted CSS.
        const boxes = words.map(word => {
          const p = centre(word);
          const w = word.style.width?.endsWith("%") ? word.style.width : word.style.maxWidth;
          const h = word.style.height?.endsWith("%") ? word.style.height : word.style.maxHeight;
          const box = { x: p.x * 390, y: p.y * 390, w: percent(w) * 390, h: percent(h) * 390 };
          expect(word.style.overflowWrap).toBe("anywhere");
          expect(box.w).toBeGreaterThan(0);
          expect(box.h).toBeGreaterThan(0);
          expect(box.x - box.w / 2).toBeGreaterThanOrEqual(-0.00001);
          expect(box.y - box.h / 2).toBeGreaterThanOrEqual(-0.00001);
          expect(box.x + box.w / 2).toBeLessThanOrEqual(390.00001);
          expect(box.y + box.h / 2).toBeLessThanOrEqual(390.00001);
          return box;
        });
        const middleWidth = percent(middle!.style.maxWidth) * 390;
        const middleHeight = percent(middle!.style.maxHeight) * 390;
        const [origin, , side] = part.svg.getAttribute("viewBox")!.split(" ").map(Number);
        for (const [i, a] of boxes.entries()) {
          expect(Math.abs(a.x - 195) > (a.w + middleWidth) / 2 || Math.abs(a.y - 195) > (a.h + middleHeight) / 2).toBe(true);
          const tip = pathPoints(part.arrows[i]!).at(-1)!;
          const dx = (tip.x - origin!) * 390 / side! - a.x;
          const dy = (tip.y - origin!) * 390 / side! - a.y;
          if (words_sit === "circles") expect(Math.hypot(dx, dy) - a.w / 2).toBeCloseTo(2 * 390 / side!, 7);
          else if (shape === "ring") expect(Math.hypot(dx, dy)).toBeCloseTo(32 * 390 / side!, 7);
          else expect(Math.max(Math.abs(dx) / (a.w / 2), Math.abs(dy) / (a.h / 2))).toBeCloseTo(1, 7);
          for (const b of boxes.slice(i + 1)) {
            if (words_sit === "circles") expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan((a.w + b.w) / 2);
            else expect(Math.abs(a.x - b.x) > (a.w + b.w) / 2 || Math.abs(a.y - b.y) > (a.h + b.h) / 2).toBe(true);
          }
        }
        expectClosedLoop({ ...part, words }, shape !== "ring");
      }
    }
  });

  it.each(shapes)("draws, reveals, lights and glows in loop order on %s", shape => {
    const fields = { shape, size: "small", gap_between_words: 0.1, lines_appear: "draw_between", line_style: "solid",
      words_sit: "circles", lit_words: "last_one_by_one", repeat: "glow_keeps_travelling_round" };
    const part = page(fields, false);
    const full = page(fields);
    const incoming = part.arrows[1]!;
    expect(part.words[0]!.style.visibility).toBe("visible");
    expect(incoming.style.visibility).toBe("hidden");
    vi.advanceTimersByTime(50);
    expect(incoming.style.visibility).toBe("visible");
    expect(incoming.getAttribute("d")).not.toBe(full.arrows[1]!.getAttribute("d"));
    expect(incoming.getAttribute("stroke-dasharray")).toBeNull();
    expect(part.words[1]!.style.visibility).toBe("hidden");
    vi.advanceTimersByTime(350);
    expect(part.words.every(word => word.style.visibility === "visible" && word.style.opacity === "0.6")).toBe(true);
    expect(part.arrows[0]!.style.visibility).toBe("hidden");
    vi.advanceTimersByTime(600);
    expect(part.arrows.map(line => line.getAttribute("d"))).toEqual(full.arrows.map(line => line.getAttribute("d")));
    expect(part.words.map(word => word.style.opacity)).toEqual(["1", "0.6", "1", "0.6", "1"]);
    expect(part.arrows.map(line => line.style.animationDelay)).toEqual(["0ms", "600ms", "1200ms", "1800ms", "2400ms"]);
  });
});
