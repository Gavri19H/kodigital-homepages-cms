import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const nodes = ["Notice", "Choose", "Practise", "Repeat"].map(label => ({ label, lit: { always: true } }));
type Settings = Record<string, unknown>;

function stored(fields: Settings = {}, seconds = 1) {
  return { kind: "cycle", fill: { mode: "value", seconds, show: "none" }, cycle: { nodes, reveal: "one_by_one", ...fields } };
}

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

function page(fields: Settings = {}, options: { seconds?: number; reduced?: boolean } = {}) {
  const saved = { props: stored(fields, options.seconds) };
  const doc = miniDocument(`<html><body><section data-lg-section-id="result"><div data-lg-dyn="Visual" data-lg-dyn-id="cycle">${visualDef.renderServer!(saved)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(root.style, computed(root));
  Object.assign(host, { dispatchEvent: () => true });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const raf = vi.fn((cb: (time: number) => void) => setTimeout(() => cb(Date.now()), 10));
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } },
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: options.reduced ?? false }), performance: { now: Date.now },
    requestAnimationFrame: raf, cancelAnimationFrame: clearTimeout, clearTimeout, setTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "cycle", props: visualDef.project(saved).props }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "result" }, screen);
  return { root, words: root.querySelectorAll("span"), lines: root.querySelectorAll("svg path"), raf };
}

function geometry(line: MiniNode) {
  const quadratic = /^M(\S+) (\S+) Q(\S+) (\S+) (\S+) (\S+)$/.exec(line.getAttribute("d")!);
  expect(quadratic).toHaveLength(7);
  return quadratic!.slice(1).map(Number) as [number, number, number, number, number, number];
}

function expectHalfDrawn(line: MiniNode, full: MiniNode) {
  const [sx, sy, cx, cy, ex, ey] = geometry(full);
  const [x, y, controlX, controlY, tipX, tipY] = geometry(line);
  expect(line.style.visibility).toBe("visible");
  expect([x, y]).toEqual([sx, sy]);
  expect(controlX).toBeCloseTo((sx + cx) / 2, 8);
  expect(controlY).toBeCloseTo((sy + cy) / 2, 8);
  expect(tipX).toBeCloseTo((sx + 2 * cx + ex) / 4, 8);
  expect(tipY).toBeCloseTo((sy + 2 * cy + ey) / 4, 8);
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("Cycle line settings", () => {
  it("round-trips each authored choice through the Visual reader", () => {
    for (const line_style of ["solid", "dashed"]) {
      for (const arrows of [true, false]) {
        for (const lines_appear of ["draw_between", "with_words"]) {
          const props = stored({ line_style, arrows, lines_appear });
          expect(validateVisualProps(props)).toEqual([]);
          expect(projectVisualProps(props)).toEqual(props);
        }
      }
    }
  });

  it.each([
    ["line_style", "dotted", /choose.*line style/i],
    ["arrows", "false", /arrows.*on or off/i],
    ["lines_appear", "dashed", /choose.*line animation/i],
  ] as const)("rejects an invalid %s at its own path", (key, unsupported, message) => {
    for (const value of [unsupported, null, 1]) {
      const props = stored({ [key]: value });
      expect(validateVisualProps(props)).toEqual([{
        path: `props.cycle.${key}`, code: "invalid_visual_field", message: expect.stringMatching(message),
      }]);
      expect(projectVisualProps(props)).toEqual(stored());
    }
  });

  it("preserves the unconfigured projection and the dashed arrows that appear with their words", () => {
    expect(JSON.stringify(projectVisualProps(stored()))).toBe(JSON.stringify(stored()));
    const legacy = page();
    const explicit = page({ line_style: "dashed", arrows: true, lines_appear: "with_words" });
    const marker = legacy.root.querySelector("defs marker")!;
    expect(legacy.lines).toHaveLength(nodes.length);
    for (const line of legacy.lines) {
      expect(line.getAttribute("stroke-dasharray")).toBe("4 3");
      expect(line.getAttribute("marker-end")).toBe(`url(#${marker.id})`);
    }
    for (let shown = 0; shown <= nodes.length; shown++) {
      if (shown) vi.advanceTimersByTime(200);
      const visible = nodes.map((_, i) => i < shown ? "visible" : "hidden");
      expect(legacy.words.map(el => el.style.visibility)).toEqual(visible);
      expect(legacy.lines.map(el => el.style.visibility)).toEqual(visible);
      expect(explicit.root.innerHTML).toBe(legacy.root.innerHTML);
      expect(explicit.root.all().map(el => el.style)).toEqual(legacy.root.all().map(el => el.style));
    }
  });

  it.each([
    ["solid", true, null], ["solid", false, null], ["dashed", true, "4 3"], ["dashed", false, "4 3"],
  ] as const)("draws %s lines with arrows set to %s", (line_style, arrows, dash) => {
    const cycle = page({ line_style, arrows }, { reduced: true });
    const markers = cycle.root.querySelectorAll("marker");
    expect(markers).toHaveLength(arrows ? 1 : 0);
    expect(cycle.lines).toHaveLength(nodes.length);
    for (const line of cycle.lines) {
      expect(line.getAttribute("stroke-dasharray")).toBe(dash);
      expect(line.getAttribute("marker-end")).toBe(arrows ? `url(#${markers[0]!.id})` : null);
    }
  });

  it.each(["solid", "dashed"])("draws each %s curve from its source word up to the next word", line_style => {
    const cycle = page({ line_style, lines_appear: "draw_between" });
    const full = page({}, { reduced: true }).lines;
    vi.advanceTimersByTime(200);
    for (const target of [1, 2, 3, 0]) {
      const source = (target + nodes.length - 1) % nodes.length;
      const line = cycle.lines[target]!;
      expect(cycle.words[source]!.style.visibility).toBe("visible");
      expect(line.style.visibility).toBe("hidden");
      vi.advanceTimersByTime(100);
      expectHalfDrawn(line, full[target]!);
      expect(line.getAttribute("stroke-dasharray")).toBe(line_style === "solid" ? null : "4 3");
      if (target !== 0) expect(cycle.words[target]!.style.visibility).toBe("hidden");
      vi.advanceTimersByTime(100);
      expect(cycle.words[target]!.style.visibility).toBe("visible");
      expect(line.getAttribute("d")).toBe(full[target]!.getAttribute("d"));
    }
    expect(cycle.lines.map(el => el.style.visibility)).toEqual(nodes.map(() => "visible"));
    expect(cycle.lines.map(geometry)).toEqual(full.map(geometry));
  });

  it("uses the authored gap and finishes every edge when the fill cuts the last gap short", () => {
    const cycle = page({ gap_between_words: 0.4, lines_appear: "draw_between", arrows: false });
    const full = page({}, { reduced: true }).lines;
    expect(cycle.words[0]!.style.visibility).toBe("visible");
    vi.advanceTimersByTime(200);
    expectHalfDrawn(cycle.lines[1]!, full[1]!);
    vi.advanceTimersByTime(700);
    expectHalfDrawn(cycle.lines[3]!, full[3]!);
    expect(cycle.lines[0]!.style.visibility).toBe("hidden");
    vi.advanceTimersByTime(100);
    expect(cycle.lines.map(geometry)).toEqual(full.map(geometry));
    expect(cycle.lines.every(line => line.style.visibility === "visible" && !line.hasAttribute("marker-end"))).toBe(true);
  });

  it("times a partial line in seconds when the fill lasts longer than the word sequence", () => {
    const cycle = page({ gap_between_words: 0.4, lines_appear: "draw_between" }, { seconds: 2 });
    const full = page({}, { reduced: true }).lines;
    vi.advanceTimersByTime(1000);
    expect(cycle.words.map(word => word.style.visibility)).toEqual(["visible", "visible", "visible", "hidden"]);
    expectHalfDrawn(cycle.lines[3]!, full[3]!);
    vi.advanceTimersByTime(200);
    expect(cycle.lines[3]!.getAttribute("d")).toBe(full[3]!.getAttribute("d"));
    expect(cycle.words[3]!.style.visibility).toBe("visible");
    expect(cycle.lines[0]!.style.visibility).toBe("hidden");
    vi.advanceTimersByTime(800);
    expect(cycle.lines.map(geometry)).toEqual(full.map(geometry));
    expect(cycle.lines.every(line => line.style.visibility === "visible")).toBe(true);
  });

  it("finishes the lines with the words when all reveal together or motion is reduced", () => {
    const reduced = page({ lines_appear: "draw_between" }, { reduced: true });
    const all = page({ lines_appear: "draw_between", reveal: "all" });
    expect(reduced.raf).not.toHaveBeenCalled();
    expect([...reduced.words, ...reduced.lines].every(el => el.style.visibility === "visible")).toBe(true);
    expect([...all.words, ...all.lines].every(el => el.style.visibility === "hidden")).toBe(true);
    vi.advanceTimersByTime(10);
    expect([...all.words, ...all.lines].every(el => el.style.visibility === "visible")).toBe(true);
    expect(all.lines.map(geometry)).toEqual(reduced.lines.map(geometry));
  });
});
