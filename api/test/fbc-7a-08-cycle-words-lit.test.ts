import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const nodes = [
  { label: "Stress", lit: { never: true } },
  { label: "Poor sleep", lit: { var: "answer:sleep", op: "eq", value: "sometimes" } },
  { label: "Cravings", lit: { var: "answer:sleep", op: "eq", value: "always" } },
  { label: "Weight gain", lit: { always: true } },
];
const matches = ["Poor sleep", "Weight gain"];
const palette = { labels: "#e6eff1", track: "#647378", highlight: "#f6cb56" };
const wash = `color-mix(in srgb, ${palette.highlight} 15%, transparent)`;
type Settings = Record<string, unknown>;

function stored(settings: Settings = {}, seconds = 1) {
  return { kind: "cycle", fill: { mode: "value", seconds, show: "none" }, cycle: { nodes, reveal: "one_by_one", ...settings } };
}

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

function page(settings: Settings = {}, options: { mix?: boolean; reduced?: boolean; seconds?: number; frameMs?: number } = {}) {
  const saved = { props: stored(settings, options.seconds) };
  const doc = miniDocument(`<html><body><section data-lg-section-id="result"><div data-lg-dyn="Visual" data-lg-dyn-id="cycle">${visualDef.renderServer!(saved)}</div></section></body></html>`);
  for (const [token, value] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${token}`] = value;
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(root.style, computed(root));
  Object.assign(host, { dispatchEvent: () => true });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const vars = (ref: string) => ref === "answer:sleep" ? "sometimes" : undefined;
  const raf = vi.fn((cb: (time: number) => void) => setTimeout(() => cb(Date.now()), options.frameMs ?? 10));
  const context = createContext({
    window: { __LG_DYN__: { register, vars, emit: vi.fn() } },
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    CSS: { supports: () => options.mix ?? true },
    getComputedStyle: computed, matchMedia: () => ({ matches: options.reduced ?? false }), performance: { now: Date.now },
    requestAnimationFrame: raf, cancelAnimationFrame: clearTimeout, clearTimeout, setTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "cycle", props: visualDef.project(saved).props }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "result" }, screen);
  const words = root.querySelectorAll("span");
  const visible = () => words.filter(word => word.style.visibility === "visible").map(word => word.textContent);
  const lit = () => words.filter(word => word.style.opacity === "1").map(word => word.textContent);
  return { root, words, visible, lit, raf };
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("Cycle word shapes and lighting", () => {
  it("round-trips every authored shape and lighting choice", () => {
    for (const words_sit of ["pills", "plain_text", "circles"]) {
      for (const lit_words of ["last_one_by_one", "with_rest"]) {
        const props = stored({ words_sit, lit_words });
        expect(validateVisualProps(props)).toEqual([]);
        expect(projectVisualProps(props)).toStrictEqual(props);
      }
    }
  });

  it.each([["words_sit", "square"], ["lit_words", "accent"]] as const)("rejects unsupported %s at its field", (key, unsupported) => {
    for (const value of [unsupported, null, 1]) {
      const props = stored({ [key]: value });
      expect(validateVisualProps(props)).toEqual([{
        path: `props.cycle.${key}`, code: "invalid_visual_field", message: expect.stringMatching(/choose.*(word|light)/i),
      }]);
      expect(projectVisualProps(props)).toStrictEqual(stored());
    }
  });

  it("preserves the legacy projection, pills, arrows and immediate lighting across reveal frames", () => {
    expect(JSON.stringify(projectVisualProps(stored()))).toBe(JSON.stringify(stored()));
    const legacy = page();
    const explicit = page({ words_sit: "pills", lit_words: "with_rest" });
    const chart = legacy.root.children[0]!;
    expect(chart.children.map(el => el.tagName)).toEqual(["SVG", ...nodes.map(() => "SPAN")]);
    expect(legacy.lit()).toEqual(matches);
    for (const word of legacy.words) {
      const lit = matches.includes(word.textContent);
      expect(word.style).toMatchObject({
        width: "max-content", borderRadius: "var(--lg-radius-full)", padding: "var(--lg-space-xs)", border: "1px solid",
        color: palette.labels, borderColor: lit ? palette.highlight : palette.track, opacity: lit ? "1" : "0.6",
      });
      expect(word.style.backgroundColor).toBe(lit ? wash : undefined);
    }
    for (let shown = 0; shown <= nodes.length; shown++) {
      if (shown) vi.advanceTimersByTime(200);
      expect(legacy.visible()).toEqual(nodes.slice(0, shown).map(node => node.label));
      expect(explicit.root.innerHTML).toBe(legacy.root.innerHTML);
      expect(explicit.root.all().map(el => el.style)).toStrictEqual(legacy.root.all().map(el => el.style));
    }
  });

  it.each([true, false])("draws plain words in the label and highlight colours without pill decoration (mix=%s)", mix => {
    const { words } = page({ words_sit: "plain_text" }, { reduced: true, mix });
    for (const word of words) {
      const lit = matches.includes(word.textContent);
      expect(word.style.border || "none").toBe("none");
      expect(word.style.background || "none").toBe("none");
      expect(word.style.backgroundColor || "transparent").toBe("transparent");
      expect(parseFloat(word.style.padding || "0")).toBe(0);
      expect(word.style.color).toBe(lit ? palette.highlight : palette.labels);
      expect(word.style.opacity).toBe(lit ? "1" : "0.6");
    }
  });

  it("wraps full labels in circles bounded by all four edges of a 390 px chart", () => {
    const toPixels = (percent: string | undefined) => {
      expect(percent).toMatch(/%$/);
      return parseFloat(percent!) * 390 / 100;
    };
    for (let count = 3; count <= 8; count++) {
      const labels = ["W".repeat(40), "WWW WWW WWW WWW WWW WWW"];
      const outer = Array.from({ length: count }, (_, i) => ({ label: labels[i] ?? "Poor sleep", lit: { always: true } }));
      const { words } = page({ words_sit: "circles", nodes: outer }, { reduced: true });
      expect(words.map(word => word.textContent)).toEqual(outer.map(node => node.label));
      for (const word of words) {
        const { width, height, left, top } = word.style;
        expect(word.style).toMatchObject({ boxSizing: "border-box", borderRadius: "50%", overflowWrap: "anywhere", whiteSpace: "normal" });
        const diameter = toPixels(width);
        expect(diameter).toBeGreaterThan(0);
        expect(toPixels(height)).toBeCloseTo(diameter);
        for (const centre of [toPixels(left), toPixels(top)]) {
          expect(centre - diameter / 2).toBeGreaterThanOrEqual(-0.001);
          expect(centre + diameter / 2).toBeLessThanOrEqual(390.001);
        }
      }
      // mini-dom has no layout engine. Bound both kinds of wrap using full-em glyphs and the emitted CSS.
      for (const word of words.slice(0, 2)) {
        expect(word.parentNode!.style.containerType).toBe("inline-size");
        const size = /^min\(([\d.]+)em, ([\d.]+)cqi\)$/.exec(word.style.fontSize!);
        expect(size).toBeTruthy();
        const fontPx = Math.min(Number(size![1]) * 16, Number(size![2]) * 390 / 100);
        const inner = toPixels(word.style.width) - 2 * (toPixels(word.style.padding) + parseFloat(word.style.border!));
        const columns = Math.floor(inner / fontPx);
        // In the spaced label, each group has three letters and the separating space takes one column.
        const rows = word.textContent.includes(" ") ? Math.ceil(6 / Math.floor((columns + 1) / 4))
          : Math.ceil(word.textContent.length / columns);
        expect(rows * fontPx * Number(word.style.lineHeight)).toBeLessThanOrEqual(inner);
      }
    }
  });

  it.each([
    { mode: "one by one", settings: { words_sit: "pills" } },
    { mode: "all at once", settings: { words_sit: "plain_text", reveal: "all" } },
    { mode: "a gap longer than the fill", settings: { words_sit: "circles", gap_between_words: 5, lines_appear: "draw_between" } },
  ])("lights matches in loop order after every word has appeared with $mode", ({ settings }) => {
    const cycle = page({ ...settings, lit_words: "last_one_by_one" });
    const stages: string[][] = [];
    let sawEveryWordUnlit = false;
    for (let ms = 0; ms <= 1000; ms += 10) {
      if (ms) vi.advanceTimersByTime(10);
      const lit = cycle.lit();
      if (cycle.visible().length === nodes.length && !lit.length) sawEveryWordUnlit = true;
      if (lit.length) expect(sawEveryWordUnlit).toBe(true);
      if (stages.at(-1)?.length !== lit.length) stages.push(lit);
      for (const word of cycle.words) {
        const on = lit.includes(word.textContent);
        const plain = settings.words_sit === "plain_text";
        expect(word.style.color).toBe(on && plain ? palette.highlight : palette.labels);
        if (!plain) expect(word.style.borderColor).toBe(on ? palette.highlight : palette.track);
        expect(word.style.backgroundColor || "").toBe(on && !plain ? wash : "");
      }
    }
    expect(stages).toEqual([[], matches.slice(0, 1), matches]);
    expect(cycle.lit()).toEqual(matches);
  });

  it("keeps the chosen word gap when both the reveals and highlights fit", () => {
    const cycle = page({ gap_between_words: 0.3, lit_words: "last_one_by_one" });
    for (let shown = 1; shown <= nodes.length; shown++) {
      const visible = nodes.slice(0, shown).map(node => node.label);
      expect(cycle.visible()).toEqual(visible);
      expect(cycle.lit()).toEqual([]);
      if (shown < nodes.length) {
        vi.advanceTimersByTime(290);
        expect(cycle.visible()).toEqual(visible);
        vi.advanceTimersByTime(10);
      }
    }
    vi.advanceTimersByTime(100);
    expect(cycle.lit()).toEqual(matches);
  });

  it("gives all eight matches separate frames even on the shortest fill", () => {
    const outer = Array.from({ length: 8 }, (_, i) => ({ label: `Word ${i + 1}`, lit: { always: true } }));
    for (const spacing of [{}, { gap_between_words: 5 }]) {
      const cycle = page({ nodes: outer, lit_words: "last_one_by_one", ...spacing }, { seconds: 0.2, frameMs: 16 });
      const counts: number[] = [];
      let allVisibleBeforeLighting = false;
      for (let frame = 0; frame <= 13; frame++) {
        if (frame) vi.advanceTimersByTime(16);
        const lit = cycle.lit();
        if (cycle.visible().length === outer.length && !lit.length) allVisibleBeforeLighting = true;
        if (lit.length) expect(allVisibleBeforeLighting).toBe(true);
        if (counts.at(-1) !== lit.length) counts.push(lit.length);
      }
      expect(counts).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    }
  });

  it("shows the final matched and unmatched circles on the first reduced-motion frame", () => {
    const cycle = page({ words_sit: "circles", lit_words: "last_one_by_one", gap_between_words: 5 }, { reduced: true, mix: false });
    expect(cycle.visible()).toEqual(nodes.map(node => node.label));
    expect(cycle.lit()).toEqual(matches);
    for (const word of cycle.words) {
      expect(word.style.borderRadius).toBe("50%");
      expect(word.style.color).toBe(matches.includes(word.textContent) ? palette.highlight : palette.labels);
    }
    expect(cycle.raf).not.toHaveBeenCalled();
  });
});
