import { createContext, runInContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, host: MiniNode): void;
}

function draw(props: VisualProps, format: (n: number, id?: string, ref?: string) => string,
  values: Record<string, number> = {}, spans: Record<string, VarSpan> = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="s"><div data-lg-dyn="Visual" data-lg-dyn-id="v"></div></section></body></html>');
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector("div")!;
  host.innerHTML = visualDef.renderServer!({ props });
  const style = { getPropertyValue: () => "" };
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, style);
  Object.assign(host, { dispatchEvent: () => true });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let frame!: (now: number) => void;
  const context = createContext({
    document: doc, CustomEvent, getComputedStyle: () => style, matchMedia: () => ({ matches: false }),
    window: {
      __LG_DYN__: { register, vars: (key: string) => values[key], emit() {}, c: (_name: string, text: string) => text },
      [GLOBAL_TEXT]: { format, fill: (text: string) => text },
    },
    performance: { now: () => 0 }, requestAnimationFrame: (callback: typeof frame) => { frame = callback; return 1; },
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  hooks.renderComponent({ type: "Visual", dyn_id: "v", props, dyn: { vars: { spans } } }, host);
  hooks.screenEnter(0, { section_public_id: "s" }, screen);
  return { host, frame: (now: number) => frame(now) };
}

const percent = new Intl.NumberFormat("fr-FR", { style: "percent" });

it("uses the picked marker and bound formats for the scale pill and its ticks", () => {
  const decimal = new Intl.NumberFormat("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const kg = new Intl.NumberFormat("en", { style: "unit", unit: "kilogram" });
  const format = vi.fn((n: number, id?: string, _ref?: string) => id === "dec1" ? decimal.format(n) : kg.format(n));
  const { host } = draw({
    ...defaultVisualProps("scale"), start: { var: "answer:weight" },
    min: { var: "answer:min" }, max: { var: "answer:max" },
    scale: { you_label: "You", zones: [{ upto: 25, label: "Less" }, { upto: 50, label: "More" }] },
  }, format, { "answer:weight": 30, "answer:min": 15, "answer:max": 40 }, {
    marker: { var: "answer:weight", format: "dec1" },
  });
  expect(host.querySelector("[data-lg-dyn-scale-pill]")!.textContent).toBe("You 30.0");
  expect(host.querySelectorAll("[data-lg-dyn-scale-ticks] span").map(tick => tick.textContent))
    .toEqual(["15 kg", "25.0", "40 kg"]);
  expect(format.mock.calls).toContainEqual([30, "dec1", "answer:weight"]);
  expect(format.mock.calls).toContainEqual([15, "unit_visitor", "answer:min"]);
  expect(format.mock.calls).toContainEqual([40, "unit_visitor", "answer:max"]);
});

it("counts the actual scale range filled by the marker throughout its animation", () => {
  const { host, frame } = draw({
    ...defaultVisualProps("scale"), min: { num: 20 }, max: { num: 100 }, start: { num: 68 },
    fill: { mode: "value", seconds: 1, show: "percent" },
  }, (n, id) => id === "percent" ? percent.format(n) : String(n));
  for (const ms of [500, 1000]) {
    frame(ms);
    const position = parseFloat(host.querySelector("[data-lg-dyn-scale-marker]")!.style.left!) / 100;
    expect(position).toBeCloseTo(ms === 500 ? 0.525 : 0.6);
    expect(host.querySelector("[data-lg-dyn-count]")!.textContent).toBe(percent.format(position));
  }
});

it("applies the shared percent format to each staggered bar's apportioned share", () => {
  const format = vi.fn((n: number, id?: string) => id === "percent" ? percent.format(n) : String(n));
  const { host, frame } = draw({
    ...defaultVisualProps("bars"), fill: { mode: "value", seconds: 1, show: "percent" },
    bars: { direction: "across", shares: true, items: ["A", "B", "C"].map(label => ({ label, value: { num: 1 } })) },
  }, format);
  const tips = () => host.querySelector("[data-lg-dyn-bars]")!.children.map(row => row.children[1]!.children[1]!.textContent);
  format.mockClear();
  frame(1);
  expect(format).not.toHaveBeenCalled();
  frame(500);
  expect(tips()).toEqual([0.34, 0.17, 0].map(n => percent.format(n)));
  frame(1000);
  expect(tips()).toEqual([0.34, 0.33, 0.33].map(n => percent.format(n)));
});
