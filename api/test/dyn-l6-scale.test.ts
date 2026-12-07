import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const min = 15;
const zones = [
  { upto: 18.5, label: "Low", tone: "highlight" }, { upto: 25, label: "Normal", tone: "good" },
  { upto: 30, label: "Elevated", tone: "mid" }, { upto: 40, label: "High", tone: "bad" },
] satisfies NonNullable<VisualProps["scale"]>["zones"];
const max = zones[zones.length - 1]!.upto;
const bmi = 28.4;
const palette = { highlight: "#7358ad", good: "#268151", mid: "#e1a438", bad: "#ab3941", labels: "#193347" };

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: unknown): void;
}

function mount(value: number | undefined, options: {
  props?: Partial<VisualProps>; values?: Record<string, string | number>; spans?: Record<string, VarSpan>; reduced?: boolean;
} = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="result"><div data-lg-dyn="Visual" data-lg-dyn-id="scale"></div></section></body></html>');
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector("div")!;
  const props: VisualProps = {
    ...defaultVisualProps("scale"), start: { var: "answer:bmi" }, min: { var: "calc:low" }, max: { var: "calc:high" },
    scale: { zones, you_label: "You" }, ...options.props,
  };
  host.innerHTML = visualDef.renderServer!({ props });
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(root.style, computed(root));
  Object.assign(host, { dispatchEvent: () => true });
  for (const [token, color] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${token}`] = color;

  const values = new Map<string, unknown>(Object.entries({ "answer:bmi": value, "calc:low": min, "calc:high": max, ...options.values }));
  const vars = vi.fn((ref: string) => values.get(ref));
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const raf = vi.fn((callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 10));
  const context = createContext({
    window: { __LG_DYN__: { register, vars, emit: vi.fn() } }, document: doc, CustomEvent,
    getComputedStyle: computed, matchMedia: () => ({ matches: options.reduced ?? false }), performance: { now: Date.now },
    requestAnimationFrame: raf, cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  expect(register.mock.calls.map(([lane]) => lane)).toEqual(["l1", "l6"]);
  const hooks = register.mock.calls[1]![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "scale", props, dyn: { vars: { spans: options.spans } } }, host)).toBe(true);
  const part = (name: string) => root.querySelector(`[data-lg-dyn-scale-${name}]`);
  return {
    part, raf, vars, labels: () => root.querySelectorAll("[data-lg-dyn-scale-zone]"),
    ticks: () => part("ticks")!.children, position: () => parseFloat(part("marker")!.style.left!),
    enter: () => hooks.screenEnter(0, { section_public_id: "result" }, screen),
    answer(next: number | undefined) { values.set("answer:bmi", next); hooks.answer("bmi", next); },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Scale with marker in the visitor's chart pack", () => {
  it("places You 28.4 on the BMI scale and centres each theme colour and label in its zone", () => {
    const page = mount(bmi);
    page.enter();
    vi.advanceTimersByTime(1000);
    expect(page.position()).toBeCloseTo(100 * (bmi - min) / (max - min), 10);
    expect(page.part("pill")!.style.left).toBe(page.part("marker")!.style.left);
    expect(page.part("pill")!.textContent).toBe("You 28.4");
    expect(page.part("marker")!.style.border).toBe("2px solid var(--lg-card)");
    const bar = page.part("bar")!;
    expect(bar.style.height).toBe("10px");
    expect(bar.style.borderRadius).toBeTruthy();
    expect(bar.style.backgroundImage).toMatch(/^linear-gradient\(to right,/);
    const stops = [...bar.style.backgroundImage!.matchAll(/(#[\da-f]{6}) ([\d.]+)%/g)];
    const labels = page.labels();
    expect(labels.map(label => label.textContent)).toEqual(zones.map(z => z.label));
    expect(page.part("labels")!.style.textAlign).toBe("center");
    zones.forEach((zone, i) => {
      const lower = zones[i - 1]?.upto ?? min;
      const width = 100 * (zone.upto - lower) / (max - min);
      expect(parseFloat(labels[i]!.style.width!)).toBeCloseTo(width, 10);
      const centre = 100 * (lower - min) / (max - min) + width / 2;
      expect(stops.map(([, color, at]) => [color, Number(at)])).toContainEqual([palette[zone.tone], expect.closeTo(centre, 10)]);
    });
    expect(page.part("chart")!.style.color).toBe(palette.labels);
    expect(labels.map(label => label.style.fontWeight)).toEqual(["400", "400", "700", "400"]);
    expect(labels.map(label => label.style.opacity)).toEqual(["0.55", "0.55", "1", "0.55"]);
    const boundaries = [min, ...zones.map(zone => zone.upto)];
    expect(page.ticks().map(tick => tick.textContent)).toEqual(boundaries.map(String));
    page.ticks().forEach((tick, i) => expect(parseFloat(tick.style.left!)).toBeCloseTo(100 * (boundaries[i]! - min) / (max - min), 10));
  });

  it("eases the dot and pill together from the left edge without rereading the visitor's value", () => {
    const page = mount(bmi);
    page.enter();
    const end = 100 * (bmi - min) / (max - min);
    expect(page.position()).toBe(0);
    page.vars.mockClear();
    vi.advanceTimersByTime(500);
    expect(page.position()).toBeGreaterThan(end / 2);
    expect(page.position()).toBeLessThan(end);
    expect(page.part("pill")!.style.left).toBe(page.part("marker")!.style.left);
    vi.advanceTimersByTime(500);
    expect(page.position()).toBeCloseTo(end, 10);
    expect(page.vars).not.toHaveBeenCalled();
  });

  it.each([
    [-2.04, 0, "Low", "You -2"], [47.68, 100, "High", "You 47.7"], [25, 40, "Normal", "You 25"],
  ] as const)("clamps the position of %s and labels the visitor's actual value", (value, position, label, caption) => {
    const page = mount(value, { reduced: true });
    expect(page.position()).toBe(position);
    expect(page.part("pill")!.textContent).toBe(caption);
    expect(page.labels().filter(el => el.style.fontWeight === "700").map(el => el.textContent)).toEqual([label]);
  });

  it("draws all zones without a marker until the picked value resolves, and clears it if the answer disappears", () => {
    const page = mount(undefined);
    page.enter();
    expect(page.part("marker")).toBeNull();
    expect(page.part("pill")).toBeNull();
    expect(page.labels().map(label => label.textContent)).toEqual(zones.map(zone => zone.label));
    expect(page.labels().every(label => label.style.opacity === "0.55")).toBe(true);
    expect(page.part("bar")!.style.backgroundImage).toContain("linear-gradient");
    page.answer(bmi);
    expect(page.position()).toBeCloseTo(100 * (bmi - min) / (max - min), 10);
    page.answer(undefined);
    expect(page.part("marker")).toBeNull();
    expect(page.part("pill")).toBeNull();
    expect(page.ticks()).toHaveLength(zones.length + 1);
  });

  it("shows the final position even on the first paint when reduced motion is on", () => {
    const page = mount(bmi, { reduced: true });
    const end = 100 * (bmi - min) / (max - min);
    expect(page.position()).toBeCloseTo(end, 10);
    page.enter();
    expect(page.position()).toBeCloseTo(end, 10);
    expect(page.raf).not.toHaveBeenCalled();
  });

  it("mixes unassigned tones evenly by zone index and uses zero and the last limit for unresolved bounds", () => {
    const limits = [5, 20, 30, 45, 50];
    const page = mount(25, { reduced: true, props: {
      min: { var: "answer:missing_min" }, max: { var: "answer:missing_max" },
      scale: { zones: limits.map(upto => ({ upto, label: String(upto) })), you_label: "You" },
    } });
    expect(page.position()).toBe(50);
    expect(page.ticks().map(tick => Number(tick.textContent))).toEqual([0, ...limits]);
    const gradient = page.part("bar")!.style.backgroundImage!;
    const colors = [
      palette.good, `color-mix(in srgb, ${palette.good}, ${palette.mid} 50%)`, palette.mid,
      `color-mix(in srgb, ${palette.mid}, ${palette.bad} 50%)`, palette.bad,
    ];
    for (const color of colors) expect(gradient).toContain(color);
  });

  it("clips zones and ticks to the picked bounds, including a maximum of zero", () => {
    const limits = [-6, -3, 1, 10];
    const page = mount(-2.5, { reduced: true, values: { "calc:low": -5, "calc:high": 0 },
      props: { scale: { zones: limits.map(upto => ({ upto, label: String(upto) })), you_label: "You" } },
    });
    expect(page.position()).toBe(50);
    expect(page.ticks().map(tick => tick.textContent)).toEqual(["-5", "-3", "0"]);
    expect(page.labels().map(el => [el.textContent, el.style.width, el.style.fontWeight])).toEqual([
      ["-3", "40%", "400"], ["1", "60%", "700"],
    ]);
  });

  it("keeps the last authored boundary when the picked range extends past it", () => {
    const page = mount(45, { reduced: true, values: { "calc:high": 50 } });
    expect(page.position()).toBeCloseTo(100 * (45 - min) / (50 - min), 10);
    expect(page.ticks().map(tick => Number(tick.textContent))).toEqual([min, ...zones.map(zone => zone.upto), 50]);
    expect(page.labels().every(label => label.style.opacity === "0.55")).toBe(true);
    expect(page.part("bar")!.style.backgroundImage).toContain("var(--lg-border)");
  });

  it("keeps substituted marker and zone labels as text and rounds only the displayed value", () => {
    const value = 28.36;
    const page = mount(value, { reduced: true,
      props: { scale: { you_label: "{{v:who}}", zones: zones.map(z => ({ ...z, label: "{{v:zone}}" })) } },
      spans: { who: { var: "answer:who" }, zone: { var: "answer:zone" } },
      values: { "answer:who": "<b>You</b>", "answer:zone": "<i>Zone</i>" },
    });
    expect(page.part("pill")!.textContent).toBe("<b>You</b> 28.4");
    expect(page.part("pill")!.children).toHaveLength(0);
    for (const label of page.labels()) {
      expect(label.textContent).toBe("<i>Zone</i>");
      expect(label.children).toHaveLength(0);
    }
    expect(page.position()).toBeCloseTo(100 * (value - min) / (max - min), 10);
  });
});
