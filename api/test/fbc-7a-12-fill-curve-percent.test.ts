import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { EVENT_DYN_VARS, EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const section = { section_public_id: "results" };
const part = "loader";
const timed = { mode: "time", seconds: 1, show: "percent" };
const through = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
type Percent = { part: string; section: string; percent: number };
interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, current: typeof section, host: MiniNode): void;
  screenLeave(index: number, current: typeof section): void;
  answer(key: string, value: unknown): void;
}

function ring(fill: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  return { ...defaultVisualProps("ring"), fill: { ...timed, ...fill }, ...props };
}

// Feed the stored record through the real projection, server markup and pack entry points.
function visit(props: unknown, { reduced = false, frameMs = 10 } = {}) {
  const saved = { props };
  const doc = miniDocument(`<html><body><section data-lg-section-id="results">
    <div data-lg-dyn="Visual" data-lg-dyn-id="loader">${visualDef.renderServer!(saved)}</div>
    </section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({
    getPropertyValue: (key: string) => el.style[key] ?? "",
    backgroundColor: el.style.backgroundColor ?? "",
  });
  Object.assign(root.style, computed(root));
  const finished = vi.fn();
  Object.assign(host, { dispatchEvent(event: CustomEvent) {
    if (event.type === EVENT_VISUAL_FINISHED) finished(event.detail);
    return true;
  } });
  const values: Record<string, number> = {};
  const emit = vi.fn();
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const window = Object.assign(new EventTarget(), { __LG_DYN__: { register, emit, vars: (ref: string) => values[ref] } });
  const events: Percent[] = [];
  window.addEventListener("part_percent", event => events.push((event as CustomEvent<Percent>).detail));
  const context = createContext({
    window, dispatchEvent: window.dispatchEvent.bind(window), CustomEvent,
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: reduced }), performance: { now: Date.now },
    requestAnimationFrame: (cb: (now: number) => void) => setTimeout(() => cb(Date.now()), frameMs),
    cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: part, ...visualDef.project(saved) }, host)).toBe(true);
  return {
    root, window, events, finished, emit, values,
    percents: () => events.map(e => e.percent),
    enter: () => hooks.screenEnter(0, section, screen),
    leave: () => hooks.screenLeave(0, section),
    answer: () => hooks.answer("picked", values["answer:picked"]),
    popup: (open: boolean) => window.dispatchEvent(new CustomEvent(open ? "popup_shown" : "lg-dyn-popup-ended", {
      detail: { popup: "ask" },
    })),
    refresh: () => window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:target"] } })),
  };
}

const arc = (root: MiniNode) => root.querySelector("circle[stroke-dasharray]")!;
function painted(root: MiniNode): number {
  const circle = arc(root);
  return 1 - Number(circle.getAttribute("stroke-dashoffset")) / Number(circle.getAttribute("stroke-dasharray"));
}

beforeEach(() => { vi.useFakeTimers({ now: 0 }); });
afterEach(() => { vi.useRealTimers(); });

describe("the stored Visual settings", () => {
  it("projects each authored choice and preserves the original bytes when both fields are absent", () => {
    const centre = { emoji: "⭐", word: "Ready" };
    const original = ring({}, { ring: centre });
    expect(JSON.stringify(projectVisualProps(original))).toBe(JSON.stringify(original));
    for (const curve of ["steady", "slows_end", "stops_starts_like_real"]) {
      for (const ring_ends of ["round", "square"]) {
        const stored = ring({ curve }, { ring: { ...centre, ring_ends } });
        expect(validateVisualProps(stored)).toEqual([]);
        expect(projectVisualProps(stored)).toStrictEqual(stored);
      }
    }
  });

  it.each(["ease_out", null, 1])("rejects unsupported choices (%j) at their own paths", value => {
    const stored = ring({ curve: value }, { ring: { word: "Ready", ring_ends: value } });
    expect(validateVisualProps(stored)).toEqual(["props.fill.curve", "props.ring.ring_ends"].map(path => ({
      path, code: "invalid_visual_field", message: expect.stringMatching(/^Choose a supported .+\.$/),
    })));
    expect(projectVisualProps(stored)).toStrictEqual(ring({}, { ring: { word: "Ready" } }));
  });
});

describe("the drawn fill", () => {
  it("keeps the plain ring and even fill for omitted settings and explicit Steady and Round", () => {
    const old = visit(ring());
    const explicit = visit(ring({ curve: "steady" }, { ring: { ring_ends: "round" } }));
    old.enter();
    explicit.enter();
    for (const ms of [0, 250, 500, 750, 1000]) {
      vi.advanceTimersByTime(ms === 0 ? 0 : 250);
      expect(painted(old.root)).toBeCloseTo(ms / 1000, 12);
      expect(arc(old.root).getAttribute("stroke-linecap")).toBe("round");
      expect(old.root.querySelector("svg")!.getAttribute("style")).toBe("grid-area:1 / 1;max-width:100%;height:auto");
      expect(explicit.root.innerHTML).toBe(old.root.innerHTML);
      expect(explicit.root.style.gridTemplateRows).toBe(old.root.style.gridTemplateRows);
      expect(explicit.root.querySelector("[data-lg-dyn-count]")!.style.gridArea).toBe("1 / 1");
    }
  });

  it("changes only the stroke cap when Square accompanies a centre, and keeps old empty-centre layout", () => {
    const centre = { emoji: "⭐", word: "Ready" };
    const old = visit(ring({}, { ring: centre }));
    const square = visit(ring({}, { ring: { ...centre, ring_ends: "square" } }));
    expect(arc(square.root).getAttribute("stroke-linecap")).toBe("butt");
    expect(square.root.innerHTML).toBe(old.root.innerHTML.replace('stroke-linecap="round"', 'stroke-linecap="butt"'));
    expect(square.root.style.gridTemplateRows).toBe(old.root.style.gridTemplateRows);
    expect(visit(ring({}, { ring: {} })).root.style.gridTemplateRows).toBe("1fr auto auto auto 1fr");
  });

  it("slows toward the end and reaches the end exactly on the authored deadline", () => {
    const p = visit(ring({ curve: "slows_end" }));
    p.enter();
    const gains: number[] = [];
    let last = 0;
    for (let quarter = 1; quarter <= 4; quarter++) {
      vi.advanceTimersByTime(250);
      const now = painted(p.root);
      gains.push(now - last);
      last = now;
      if (quarter < 4) {
        expect(now).toBeGreaterThan(quarter / 4);
        expect(now).toBeLessThan(1);
        expect(p.finished).not.toHaveBeenCalled();
      }
    }
    expect(gains).toEqual([...gains].sort((a, b) => b - a));
    expect(gains[3]).toBeGreaterThan(0);
    expect(last).toBe(1);
    expect(p.finished).toHaveBeenCalledOnce();
  });

  it("paints the same forward bursts and at least two distinct stops on a ring and a bars loader", () => {
    const fill = { ...timed, curve: "stops_starts_like_real" };
    const r = visit(ring(fill));
    const b = visit({ ...defaultVisualProps("bars"), fill });
    const barWidth = () => b.root.querySelector("[data-lg-dyn-bars]")!.children[0]!.children[1]!.children[0]!.style.width!;
    function run() {
      r.enter();
      b.enter();
      const samples = [painted(r.root)];
      for (let frame = 1; frame <= 100; frame++) {
        vi.advanceTimersByTime(10);
        const n = painted(r.root);
        expect(n).toBeGreaterThanOrEqual(samples[frame - 1]!);
        expect(Number.parseFloat(barWidth()) / 100).toBeCloseTo(n, 12);
        if (frame < 100) expect(n).toBeLessThan(1);
        samples.push(n);
      }
      return samples;
    }
    const first = run();
    expect(first.at(-1)).toBe(1);
    // Count only interior plateaus spanning at least two frame intervals.
    const stops = first.filter((v, i) => v > 0 && v < 1 && v !== first[i - 1] && v === first[i + 2]);
    expect(stops.length).toBeGreaterThanOrEqual(2);
    expect(first).toEqual(run());
    expect(r.finished).toHaveBeenCalledTimes(2);
    expect(b.finished).toHaveBeenCalledTimes(2);
  });
});

describe("part_percent on window", () => {
  it("delivers every whole painted percent with part and section, including exact decimal thresholds", () => {
    const p = visit(ring({ mode: "value", show: "none" }, { end: { num: 58 } }), { frameMs: 250 });
    expect(p.events).toEqual([]);
    p.enter();
    for (const end of [14, 29, 43, 58]) {
      vi.advanceTimersByTime(250);
      expect(p.events).toEqual(through(end).map(percent => ({ part, section: "results", percent })));
    }
    p.refresh();
    p.answer();
    expect(p.percents()).toEqual(through(58));
    expect(p.emit.mock.calls.map(([name]) => name)).toEqual(["visual_started"]);
  });

  it.each(["bars", "cycle", "line"] as const)("uses the curved fraction when the %s drawer returns none", kind => {
    const fill = { ...timed, curve: "slows_end" };
    const target = visit({ ...defaultVisualProps(kind), fill });
    const reference = visit(ring(fill));
    target.enter();
    reference.enter();
    vi.advanceTimersByTime(500);
    const n = painted(reference.root) * 100;
    expect(n).toBeGreaterThan(50);
    expect(target.percents()).toEqual(through(Math.floor(n + 1e-10)));
    vi.advanceTimersByTime(500);
    expect(target.percents()).toEqual(through(100));
  });

  it("announces the scale marker's actual position after its own easing", () => {
    const fill = { ...timed, curve: "slows_end" };
    const scale = visit({ ...defaultVisualProps("scale"), fill });
    const reference = visit(ring(fill));
    scale.enter();
    reference.enter();
    vi.advanceTimersByTime(500);
    const marker = scale.root.querySelector("[data-lg-dyn-scale-marker]")!;
    const position = Number.parseFloat(marker.style.left!);
    expect(position).toBeCloseTo(50 * (1 - (1 - painted(reference.root)) ** 3), 10);
    expect(scale.percents()).toEqual(through(Math.floor(position)));
    vi.advanceTimersByTime(500);
    expect(scale.percents()).toEqual(through(50));
  });

  it.each([40, 99])("holds the current frame when a listener opens a pop-up at %i, then finishes once", threshold => {
    const p = visit(ring({ pause_for_popup: true, curve: "slows_end" }), { frameMs: 250 });
    let openedAt = 0;
    p.window.addEventListener("part_percent", event => {
      if ((event as CustomEvent<Percent>).detail.percent === threshold) {
        openedAt = Date.now();
        p.popup(true);
      }
    });
    p.enter();
    vi.advanceTimersByTime(1000);
    expect(p.percents()).toEqual(through(threshold));
    const held = painted(p.root);
    p.answer();
    p.refresh();
    vi.advanceTimersByTime(1000);
    expect(painted(p.root)).toBe(held);
    expect(p.percents()).toEqual(through(threshold));
    expect(p.finished).not.toHaveBeenCalled();
    p.popup(false);
    const remaining = 1000 - openedAt;
    if (remaining > 0) {
      vi.advanceTimersByTime(remaining - 1);
      expect(p.finished).not.toHaveBeenCalled();
    }
    vi.advanceTimersByTime(remaining > 0 ? 1 : 0);
    expect(p.percents()).toEqual(through(100));
    expect(p.finished).toHaveBeenCalledExactlyOnceWith({ part, section: "results" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops the current batch on leave and starts the next visit at zero", () => {
    const p = visit(ring(), { frameMs: 250 });
    const leave = (event: Event) => {
      if ((event as CustomEvent<Percent>).detail.percent === 12) p.leave();
    };
    p.window.addEventListener("part_percent", leave);
    p.enter();
    vi.advanceTimersByTime(1500);
    expect(p.percents()).toEqual(through(12));
    expect(p.finished).not.toHaveBeenCalled();
    p.window.removeEventListener("part_percent", leave);
    p.enter();
    expect(painted(p.root)).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(p.percents()).toEqual([...through(12), ...through(100)]);
    expect(p.finished).toHaveBeenCalledOnce();
  });

  it("counts new paint on a variable refresh and answer, keeping the held answer's finish deadline", () => {
    const p = visit(ring({ mode: "value", pause_for_popup: true }, { end: { var: "ready:target" } }), { frameMs: 250 });
    p.values["ready:target"] = 40;
    p.enter();
    vi.advanceTimersByTime(250);
    expect(p.percents()).toEqual(through(10));
    p.values["ready:target"] = 80;
    p.refresh();
    expect(p.percents()).toEqual(through(20));
    p.window.addEventListener("part_percent", event => {
      if ((event as CustomEvent<Percent>).detail.percent === 40) p.popup(true);
    });
    p.answer();
    expect(painted(p.root)).toBeCloseTo(0.8);
    expect(p.percents()).toEqual(through(40));
    vi.advanceTimersByTime(1000);
    expect(p.finished).not.toHaveBeenCalled();
    p.popup(false);
    vi.advanceTimersByTime(749);
    expect(p.percents()).toEqual(through(80));
    expect(p.finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(p.finished).toHaveBeenCalledOnce();
  });

  it("announces only 100 on a reduced-motion visit, including when a pop-up already holds the screen", () => {
    const p = visit({ ...defaultVisualProps("scale"), fill: { ...timed, pause_for_popup: true } }, { reduced: true });
    expect(p.events).toEqual([]);
    p.popup(true);
    p.enter();
    vi.advanceTimersByTime(0);
    expect(p.events).toEqual([]);
    expect(p.finished).not.toHaveBeenCalled();
    p.popup(false);
    vi.advanceTimersByTime(0);
    p.answer();
    p.refresh();
    expect(p.percents()).toEqual([100]);
    p.leave();
    p.enter();
    vi.advanceTimersByTime(0);
    expect(p.percents()).toEqual([100, 100]);
    expect(p.finished).toHaveBeenCalledTimes(2);
  });
});
