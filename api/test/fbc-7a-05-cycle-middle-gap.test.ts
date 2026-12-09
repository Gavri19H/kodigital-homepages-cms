import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const words = ["Notice", "Choose", "Practise", "Reflect", "Repeat"];
const nodes = words.map(label => ({ label, lit: { always: true } }));
const labelsColor = "#193741";

function stored(fields: Record<string, unknown> = {}, seconds = 1) {
  return { kind: "cycle", fill: { mode: "value", seconds, show: "none" }, cycle: { nodes, reveal: "one_by_one", ...fields } };
}

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

function page(fields: Record<string, unknown> = {}, options: { seconds?: number; reduced?: boolean; name?: string } = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="result"></section></body></html>');
  const screen = doc.querySelector("section")!;
  doc.documentElement.style["--lg-dyn-visuals-labels"] = labelsColor;
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  const raf = vi.fn((callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 10));
  const vars = (ref: string) => ref === "answer:name" ? options.name : undefined;
  const context = createContext({
    window: { __LG_DYN__: { register, vars, emit: vi.fn() } },
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: options.reduced ?? false }), performance: { now: Date.now },
    requestAnimationFrame: raf, cancelAnimationFrame: clearTimeout, clearTimeout, setTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  const host = screen.appendChild(doc.createElement("div"));
  host.setAttribute("data-lg-dyn", "Visual");
  host.setAttribute("data-lg-dyn-id", "cycle");
  const saved = { props: stored(fields, options.seconds) };
  host.innerHTML = visualDef.renderServer!(saved);
  const root = host.querySelector(".lg-dyn-visual")!;
  Object.assign(root.style, computed(root));
  Object.assign(host, { dispatchEvent: () => true });
  const dyn = { vars: { spans: { name: { var: "answer:name" } } } };
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "cycle", props: visualDef.project(saved).props, dyn }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "result" }, screen);
  const chart = root.querySelector("svg")!.parentNode!;

  function label(value: string) {
    const el = chart.children.find(child => child.textContent === value);
    expect(el, `drawn label ${value}`).toBeDefined();
    return el!;
  }

  function expectVisible(count: number) {
    const visibility = words.map((_, i) => i < count ? "visible" : "hidden");
    expect(words.map(word => label(word).style.visibility)).toEqual(visibility);
    expect(chart.querySelectorAll("path[marker-end]").map(arrow => arrow.style.visibility)).toEqual(visibility);
  }

  return { chart, label, expectVisible, raf };
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("Cycle middle word and gap", () => {
  it("preserves an existing cycle's projection, loop markup and reveal thresholds", () => {
    const saved = stored();
    expect(JSON.stringify(projectVisualProps(saved))).toBe(JSON.stringify(saved));
    const legacy = page();
    expect(legacy.chart.children.map(el => [el.tagName, el.textContent]))
      .toEqual([["SVG", ""], ...words.map(word => ["SPAN", word])]);
    legacy.expectVisible(0);
    vi.advanceTimersByTime(400);
    legacy.expectVisible(2);
    vi.advanceTimersByTime(100);
    legacy.expectVisible(3);
    vi.advanceTimersByTime(500);
    legacy.expectVisible(5);
  });

  it("draws exactly the unconfigured loop for an empty or empty-filled middle word", () => {
    const legacy = page().chart;
    for (const word_middle of ["", "{{v:name}}"]) {
      const chart = page({ word_middle }, { name: "" }).chart;
      expect(chart.innerHTML).toBe(legacy.innerHTML);
      expect([chart, ...chart.all()].map(el => el.style)).toEqual([legacy, ...legacy.all()].map(el => el.style));
    }
  });

  it("fills the middle word as plain text in the labels colour and shows it with the first word", () => {
    const cycle = page({ word_middle: "{{v:name}}" }, { name: "<b>You</b>", seconds: 3 });
    const middle = cycle.label("<b>You</b>");
    expect(middle.children).toHaveLength(0);
    expect(middle.style).toMatchObject({
      position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)",
      textAlign: "center", color: labelsColor, visibility: "hidden",
    });
    vi.advanceTimersByTime(490);
    cycle.expectVisible(0);
    expect(middle.style.visibility).toBe("hidden");
    vi.advanceTimersByTime(10);
    cycle.expectVisible(1);
    expect(middle.style.visibility).toBe("visible");
  });

  it("reveals each word and its incoming arrow at half-second intervals on a four-second fill", () => {
    const cycle = page({ word_middle: "You", gap_between_words: 0.5 }, { seconds: 4 });
    cycle.expectVisible(1);
    expect(cycle.label("You").style.visibility).toBe("visible");
    for (let count = 1; count < words.length; count++) {
      vi.advanceTimersByTime(490);
      cycle.expectVisible(count);
      vi.advanceTimersByTime(10);
      cycle.expectVisible(count + 1);
    }
  });

  it("shows every remaining word and arrow on the final frame of a shorter fill", () => {
    const cycle = page({ gap_between_words: 0.5 });
    vi.advanceTimersByTime(990);
    cycle.expectVisible(2);
    vi.advanceTimersByTime(10);
    cycle.expectVisible(5);
  });

  it("shows the middle with all words on the first positive frame in all mode", () => {
    const cycle = page({ reveal: "all", word_middle: "You" });
    cycle.expectVisible(0);
    expect(cycle.label("You").style.visibility).toBe("hidden");
    vi.advanceTimersByTime(10);
    cycle.expectVisible(5);
    expect(cycle.label("You").style.visibility).toBe("visible");
  });

  it("shows the middle and every word immediately with reduced motion", () => {
    const cycle = page({ word_middle: "You", gap_between_words: 5 }, { reduced: true });
    cycle.expectVisible(5);
    expect(cycle.label("You").style.visibility).toBe("visible");
    expect(cycle.raf).not.toHaveBeenCalled();
  });

  it("keeps the middle and outer label boxes disjoint on a 390 px chart", () => {
    const pixels = (percent: string | undefined) => {
      expect(percent).toMatch(/%$/);
      return 390 * parseFloat(percent!) / 100;
    };
    for (let count = 3; count <= 8; count++) {
      const outer = Array.from({ length: count }, () => ({ label: "{{v:name}}", lit: { always: true } }));
      const middleWord = "W".repeat(40);
      const { chart, label } = page({ nodes: outer, word_middle: middleWord }, { name: "M".repeat(100), reduced: true });
      const middle = label(middleWord);
      const pills = chart.children.filter(el => el.textContent === "M".repeat(100));
      expect(pills).toHaveLength(count);
      for (const pill of pills) {
        const dx = Math.abs(pixels(pill.style.left) - pixels(middle.style.left));
        if (dx >= (pixels(middle.style.maxWidth) + pixels(pill.style.maxWidth)) / 2) continue;
        const dy = Math.abs(pixels(pill.style.top) - pixels(middle.style.top));
        expect(dy).toBeGreaterThanOrEqual((pixels(middle.style.maxHeight) + pixels(pill.style.maxHeight)) / 2);
      }
    }
  });

  it("projects the authored word and valid gaps, including both limits", () => {
    for (const gap_between_words of [0.1, 0.4, 0.5, 5]) {
      const saved = stored({ word_middle: "w".repeat(40), gap_between_words });
      expect(validateVisualProps(saved)).toEqual([]);
      expect(projectVisualProps(saved)).toStrictEqual(saved);
    }
  });

  it("rejects an invalid word or gap with a message at the field, and omits the invalid field from projection", () => {
    function rejected(fields: Record<string, unknown>, key: string, message: RegExp) {
      const saved = stored(fields);
      expect(validateVisualProps(saved)).toMatchObject([
        { path: `props.cycle.${key}`, code: "invalid_visual_field", message: expect.stringMatching(message) },
      ]);
      expect(projectVisualProps(saved).cycle).not.toHaveProperty(key);
    }
    for (const word_middle of ["w".repeat(41), 42]) rejected({ word_middle }, "word_middle", /40 characters/);
    for (const gap_between_words of [0.09, 5.01, "0.5", null, Infinity]) {
      rejected({ gap_between_words }, "gap_between_words", /0\.1.*5 seconds/);
    }
    rejected({ reveal: "all", gap_between_words: 0.5 }, "gap_between_words", /one[ -]by[ -]one/i);
  });
});
