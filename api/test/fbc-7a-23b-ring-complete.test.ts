import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const modes = ["nothing", "tick_replaces_number", "pulse_once"] as const;
const good = "#168053";
const countSelector = "[data-lg-dyn-count]";
const tickSelector = "[data-lg-ring-tick]";
const pulseAttribute = "data-lg-ring-pulse";

function ring(settings?: Record<string, unknown>, target = 100, show: "number" | "percent" | "none" = "percent") {
  return {
    ...defaultVisualProps("ring"), fill: { mode: "value", seconds: 1, show }, end: { num: target },
    ...(settings && { ring: settings }),
  };
}

it.each(modes)("accepts and publishes the stored %s choice", pulse_tick => {
  const props = ring({ pulse_tick });
  expect(validateVisualProps(props)).toEqual([]);
  expect(projectVisualProps(props)).toStrictEqual(props);
});

it("rejects unsupported completion choices at the field and preserves the centre", () => {
  for (const pulse_tick of ["bounce", null, 1]) {
    const props = ring({ word: "Steps", pulse_tick });
    expect(validateVisualProps(props)).toEqual([{
      path: "props.ring.pulse_tick", code: "invalid_visual_field", message: "Choose a supported ring completion effect.",
    }]);
    expect(projectVisualProps(props)).toStrictEqual(ring({ word: "Steps" }));
  }
});

interface Hooks {
  renderComponent(node: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: number): void;
}

let packs: typeof LG_DYN_PACKS;
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; });

function visit(props: Record<string, unknown>, reduced = false, assets = packs) {
  const node = { props };
  const doc = miniDocument(`<html><head></head><body><section data-lg-section-id="results">
    <div data-lg-dyn="Visual" data-lg-dyn-id="loader">${visualDef.renderServer!(node)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  Object.assign(host, { dispatchEvent: () => true });
  doc.documentElement.style["--lg-dyn-visuals-good"] = good;
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let now = 0, frameId = 0, goal = 100;
  let nextFrame!: (ms: number) => void;
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => goal, emit() {} } },
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: reduced }), performance: { now: () => now },
    requestAnimationFrame(callback: typeof nextFrame) { nextFrame = callback; return ++frameId; },
    cancelAnimationFrame() {}, setTimeout, clearTimeout, CustomEvent,
  });
  for (const name of visualDef.packs) runInContext(assets[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "loader", ...visualDef.project(node) }, host)).toBe(true);
  const enter = () => hooks.screenEnter(0, { section_public_id: "results" }, screen);
  enter();
  return {
    root, doc, enter,
    advance(ms: number) { now += ms; nextFrame(now); },
    answer(value: number) { goal = value; hooks.answer("goal", value); },
  };
}

function appearance(page: ReturnType<typeof visit>) {
  return { html: page.doc.root.innerHTML, styles: page.doc.root.all().map(node => ({ ...node.style })) };
}

it("keeps stored Visuals without the field identical through projection and drawing", () => {
  const stored = [
    ...(["line", "bars", "scale", "cycle"] as const).map(defaultVisualProps),
    ...[undefined, {}, { word: "" }, { emoji: "⭐", word: "Steps" }, { picture: "icons/step.png" },
      { ring_ends: "square" }, { look: "half" }, { look: "dot" }].map(settings => ring(settings)),
  ];
  for (const props of stored) {
    expect(projectVisualProps(props)).toStrictEqual(props);
    const base = visit(props, false, LG_DYN_PACKS);
    const current = visit(props);
    for (const ms of [0, 500, 500]) {
      base.advance(ms);
      current.advance(ms);
      expect(appearance(current)).toEqual(appearance(base));
    }
    expect(current.doc.querySelector(tickSelector)).toBeNull();
    expect(current.root.hasAttribute(pulseAttribute)).toBe(false);
  }
});

it("keeps the plain grid for a completion choice alone, and Nothing keeps the full number", () => {
  const base = visit(ring());
  base.advance(1000);
  for (const pulse_tick of modes) {
    const page = visit(ring({ pulse_tick }));
    expect(page.root.style.gridTemplateRows).toBeUndefined();
    expect(page.root.querySelector(countSelector)!.style.gridArea).toBe("1 / 1");
    expect(page.root.querySelector("svg")!.getAttribute("style")).toBe(base.root.querySelector("svg")!.getAttribute("style"));
    if (pulse_tick === "nothing") {
      page.advance(1000);
      expect(appearance(page)).toEqual(appearance(base));
    }
  }
});

it("replaces the number in its grid cell only when the painted ring is full", () => {
  const settings = { pulse_tick: "tick_replaces_number", emoji: "⭐", word: "Steps" };
  const page = visit({ ...ring(settings, 100, "number"), end: { var: "answer:goal" } });
  const count = page.root.querySelector(countSelector)!;
  page.advance(999);
  expect(count.hidden).toBe(false);
  expect(page.root.querySelector(tickSelector)?.hidden ?? true).toBe(true);
  page.advance(1);
  const tick = page.root.querySelector(tickSelector);
  expect(tick?.textContent).toBe("✓");
  expect(tick?.hidden).toBe(false);
  expect(count.hidden).toBe(true);
  expect(tick?.getAttribute("aria-hidden")).toBe("true");
  expect(tick?.style.color).toBe(good);
  expect(tick?.style.gridArea).toBe(count.style.gridArea);
  expect([page.root.querySelector("[data-lg-ring-icon]")!.style.gridArea, count.style.gridArea,
    page.root.querySelector("[data-lg-ring-word]")!.style.gridArea]).toEqual(["2 / 1", "3 / 1", "4 / 1"]);
  page.answer(60);
  expect(page.root.querySelector(tickSelector)?.hidden ?? true).toBe(true);
  expect(count.hidden).toBe(false);
  expect(count.textContent).toBe("60");
});

it("can show the completion tick without a counter, including with reduced motion", () => {
  const page = visit(ring({ pulse_tick: "tick_replaces_number" }, 100, "none"), true);
  expect(page.root.querySelector(countSelector)).toBeNull();
  expect(page.root.querySelector(tickSelector)?.textContent).toBe("✓");
  expect(page.root.querySelector(tickSelector)?.hidden).toBe(false);
});

it("plays one theme pulse on timed completion and rearms it on the next visit", () => {
  const props = { ...ring({ pulse_tick: "pulse_once" }, 35), fill: { mode: "time", seconds: 1, show: "percent" } };
  const page = visit(props);
  page.advance(999);
  expect(page.root.hasAttribute(pulseAttribute)).toBe(false);
  page.advance(1);
  expect(page.root.hasAttribute(pulseAttribute)).toBe(true);
  const css = page.doc.querySelectorAll("style").map(style => style.textContent).join("");
  expect(css).toContain("@keyframes lg-dyn-pulse{50%{transform:scale(1.04)}}");
  expect(css).toContain("animation:lg-dyn-pulse 1.6s ease-in-out 1");
  const full = appearance(page);
  page.answer(100);
  expect(appearance(page)).toEqual(full);
  page.enter();
  expect(page.root.hasAttribute(pulseAttribute)).toBe(false);
  page.advance(1000);
  expect(appearance(page)).toEqual(full);
});

it("skips the pulse for reduced motion and both effects for a nearly full value target", () => {
  const reduced = visit(ring({ pulse_tick: "pulse_once" }), true);
  expect(reduced.root.querySelector(countSelector)!.textContent).toBe("100%");
  expect(reduced.root.hasAttribute(pulseAttribute)).toBe(false);
  for (const pulse_tick of modes) {
    const page = visit(ring({ pulse_tick }, 99.9));
    page.advance(1000);
    const count = page.root.querySelector(countSelector)!;
    expect(count.textContent).toBe("100%");
    expect(count.hidden).toBe(false);
    expect(page.root.querySelector(tickSelector)?.hidden ?? true).toBe(true);
    expect(page.root.hasAttribute(pulseAttribute)).toBe(false);
  }
});
