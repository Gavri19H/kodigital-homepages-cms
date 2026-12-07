import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualCond, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Cycle = NonNullable<VisualProps["cycle"]>;
const fiveNodes: Cycle["nodes"] = ["Notice", "Choose", "Practise", "Reflect", "Repeat"].map(label => ({ label, lit: { always: true } }));
const palette = { line: "#184c62", track: "#a7bcc4", labels: "#193741", highlight: "#1c7965" };

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: unknown): void;
}

function page(options: { reduced?: boolean; mix?: boolean; values?: Record<string, unknown> } = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="result"></section></body></html>');
  const screen = doc.querySelector("section")!;
  for (const [token, value] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${token}`] = value;
  const values = new Map(Object.entries(options.values ?? {}));
  const vars = vi.fn((ref: string) => values.get(ref));
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  const raf = vi.fn((callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 10));
  const context = createContext({
    window: { __LG_DYN__: { register, vars, emit: vi.fn() } },
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    CSS: options.mix === undefined ? undefined : { supports: () => options.mix },
    getComputedStyle: computed, matchMedia: () => ({ matches: options.reduced ?? false }), performance: { now: Date.now },
    requestAnimationFrame: raf, cancelAnimationFrame: clearTimeout, clearTimeout, setTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  expect(register.mock.calls.map(([lane]) => lane)).toEqual(["l1", "l6"]);
  const hooks = register.mock.calls[1]![1];

  function add(nodes = fiveNodes, reveal: Cycle["reveal"] = "one_by_one", spans?: Record<string, VarSpan>) {
    const props = { ...defaultVisualProps("cycle"), cycle: { nodes, reveal } };
    const host = screen.appendChild(doc.createElement("div"));
    const id = `p${screen.children.length}`;
    host.setAttribute("data-lg-dyn", "Visual");
    host.setAttribute("data-lg-dyn-id", id);
    host.innerHTML = visualDef.renderServer!({ props });
    const root = host.querySelector(".lg-dyn-visual")!;
    Object.assign(root.style, computed(root));
    Object.assign(host, { dispatchEvent: () => true });
    expect(hooks.renderComponent({ type: "Visual", dyn_id: id, props, dyn: { vars: { spans } } }, host)).toBe(true);
    const pills = () => root.querySelectorAll("span");
    const arrows = () => root.querySelectorAll("path[marker-end]");
    return {
      root, pills, arrows, lit: () => pills().filter(el => el.style.borderColor === palette.highlight).map(el => el.textContent),
      expectVisible(count: number) {
        const expected = nodes.map((_, i) => i < count ? "visible" : "hidden");
        expect(pills().map(el => el.style.visibility)).toEqual(expected);
        expect(arrows().map(el => el.style.visibility)).toEqual(expected);
      },
    };
  }
  return {
    add, vars, raf, enter: () => hooks.screenEnter(0, { section_public_id: "result" }, screen),
    answer(key: string, value: unknown) { values.set(`answer:${key}`, value); hooks.answer(key, value); },
  };
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("Cycle in the visitor's chart pack", () => {
  it("places five wrapping HTML labels on the loop and points a dashed quadratic into each one", () => {
    const part = page({ reduced: true }).add();
    const svg = part.root.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 300 300");
    expect(svg.getAttribute("width")).toBe("100%");
    expect(svg.parentNode!.style.position).toBe("relative");
    const points = fiveNodes.map((_, i) => {
      const angle = 2 * Math.PI * i / fiveNodes.length - Math.PI / 2;
      return { x: 150 + 120 * Math.cos(angle), y: 150 + 120 * Math.sin(angle), angle };
    });
    const nearestNode = (x: number, y: number) => {
      const distances = points.map(p => Math.hypot(x - p.x, y - p.y));
      return distances.indexOf(Math.min(...distances));
    };
    expect(part.pills().map(el => el.textContent)).toEqual(fiveNodes.map(node => node.label));
    expect(part.arrows()).toHaveLength(points.length);
    points.forEach(({ x, y, angle }, i) => {
      const pill = part.pills()[i]!;
      expect(pill.style).toMatchObject({ position: "absolute", transform: "translate(-50%, -50%)", overflowWrap: "anywhere" });
      expect(pill.style.left).toMatch(/%$/);
      expect(pill.style.top).toMatch(/%$/);
      expect(3 * parseFloat(pill.style.left!)).toBeCloseTo(x, 8);
      expect(3 * parseFloat(pill.style.top!)).toBeCloseTo(y, 8);
      const arrow = part.arrows()[i]!;
      expect(arrow.getAttribute("stroke-dasharray")).toBe("4 3");
      expect(arrow.getAttribute("stroke")).toBe(palette.line);
      const quadratic = arrow.getAttribute("d")!.match(/^M(\S+) (\S+) Q(\S+) (\S+) (\S+) (\S+)$/);
      expect(quadratic).toHaveLength(7);
      const [, x1, y1, cx, cy, x2, y2] = quadratic!;
      expect(nearestNode(Number(x1), Number(y1))).toBe((i + points.length - 1) % points.length);
      expect(nearestNode(Number(x2), Number(y2))).toBe(i);
      const mid = angle - Math.PI / points.length;
      expect(Number(cx)).toBeCloseTo(150 + 75 * Math.cos(mid), 8);
      expect(Number(cy)).toBeCloseTo(150 + 75 * Math.sin(mid), 8);
    });
  });

  it("uses a separate triangle marker for each part", () => {
    const p = page();
    const parts = [p.add(), p.add()];
    p.enter();
    const ids = parts.map(part => {
      const marker = part.root.querySelector("defs marker")!;
      expect(marker.id).toBeTruthy();
      expect(marker.getAttribute("orient")).toBe("auto");
      const triangle = marker.querySelector("polygon")!;
      expect(triangle.getAttribute("points")!.split(" ")).toHaveLength(3);
      expect(triangle.getAttribute("fill")).toBe(palette.line);
      expect(part.arrows().map(el => el.getAttribute("marker-end"))).toEqual(fiveNodes.map(() => `url(#${marker.id})`));
      return marker.id;
    });
    expect(new Set(ids).size).toBe(parts.length);
  });

  it("reveals two nodes with their incoming arrows at t=0.4 and the third exactly at t=0.5", () => {
    const p = page();
    const part = p.add();
    p.enter();
    part.expectVisible(0);
    vi.advanceTimersByTime(400);
    part.expectVisible(2);
    vi.advanceTimersByTime(100);
    part.expectVisible(3);
    vi.advanceTimersByTime(500);
    part.expectVisible(5);
  });

  it("reveals all nodes and arrows on the first positive frame in all mode", () => {
    const p = page();
    const part = p.add(fiveNodes, "all");
    p.enter();
    part.expectVisible(0);
    vi.advanceTimersByTime(10);
    part.expectVisible(5);
  });

  it("shows the full loop immediately with reduced motion", () => {
    const p = page({ reduced: true });
    const part = p.add();
    part.expectVisible(5);
    p.enter();
    part.expectVisible(5);
    expect(p.raf).not.toHaveBeenCalled();
  });

  it.each([true, false, undefined])("uses theme colours for lit and unlit pills with colour mixing %s", mix => {
    const p = page({ mix, reduced: true, values: { "answer:activity": "walk" } });
    const part = p.add([
      { label: "Walking", lit: { var: "answer:activity", op: "eq", value: "walk" } },
      { label: "Running", lit: { var: "answer:activity", op: "eq", value: "run" } },
      { label: "Rest", lit: { always: true } },
    ]);
    const [lit, unlit] = part.pills();
    expect(lit!.style).toMatchObject({ opacity: "1", borderColor: palette.highlight, color: mix ? palette.labels : palette.highlight });
    expect(lit!.style.border).toContain("solid");
    expect(lit!.style.backgroundColor).toBe(mix ? `color-mix(in srgb, ${palette.highlight} 15%, transparent)` : undefined);
    expect(unlit!.style).toMatchObject({ opacity: "0.6", borderColor: palette.track, color: palette.labels });
  });

  it("lights exactly the conditions matching each set of visitor answers", () => {
    type Answers = { activity: string; habits: (string | number)[] | string | number; score: string | number; confirmed: boolean };
    const rules: { label: string; lit: VisualCond; matches: (a: Answers) => boolean }[] = [
      { label: "Start", lit: { always: true }, matches: () => true },
      { label: "Confirmed", lit: { var: "answer:confirmed", op: "eq", value: "true" }, matches: a => a.confirmed },
      { label: "Other activity", lit: { var: "answer:activity", op: "neq", value: "walk" }, matches: a => a.activity !== "walk" },
      { label: "Score listed", lit: { var: "answer:score", op: "in", value: [10, "2"] }, matches: a => ["10", "2"].includes(String(a.score)) },
      { label: "Selected habit", lit: { var: "answer:habits", op: "has_any", value: ["2", "walk"] },
        matches: ({ habits }) => typeof habits !== "number" && [habits].flat().some(h => String(h) === "2" || h === "walk") },
      { label: "Above", lit: { var: "answer:score", op: "gt", value: "8" }, matches: a => Number(a.score) > 8 },
      { label: "Below", lit: { var: "answer:score", op: "lt", value: 8 }, matches: a => Number(a.score) < 8 },
    ];
    const samples: Answers[] = [
      { activity: "walk", habits: ["ride", 2], score: "10", confirmed: true },
      { activity: "run", habits: "walk", score: 2, confirmed: false },
      { activity: "walk", habits: 2, score: "8", confirmed: false },
      { activity: "ride", habits: ["walking"], score: "unknown", confirmed: true },
      { activity: "ride", habits: "2", score: "02", confirmed: false },
    ];
    const p = page({ reduced: true });
    const part = p.add(rules.map(({ label, lit }) => ({ label, lit })), "all");
    p.enter();
    for (const answers of samples) {
      for (const [key, value] of Object.entries(answers)) p.answer(key, value);
      expect(part.lit()).toEqual(rules.filter(rule => rule.matches(answers)).map(rule => rule.label));
    }
  });

  it("refreshes picked values and literal label text on answer without reading them on animation frames", () => {
    const p = page({ values: { "answer:name": "First step", "calc:count": 4 } });
    const part = p.add([
      { label: "{{v:name}}", lit: { var: "answer:choice", op: "has_any", value: ["walk"] } },
      { label: "Counted", lit: { var: "calc:count", op: "gt", value: 0 } },
      { label: "Finish", lit: { always: true } },
    ], "one_by_one", { name: { var: "answer:name" } });
    p.enter();
    expect(part.lit()).toEqual(["Counted", "Finish"]);
    p.vars.mockClear();
    vi.advanceTimersByTime(400);
    expect(p.vars).not.toHaveBeenCalled();
    p.answer("choice", ["walk"]);
    expect(part.lit()).toEqual(["First step", "Counted", "Finish"]);
    p.answer("name", "<b>Walk</b>");
    expect(part.lit()).toEqual(["<b>Walk</b>", "Counted", "Finish"]);
    expect(part.pills()[0]!.children).toHaveLength(0);
  });
});
