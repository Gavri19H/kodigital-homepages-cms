import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import type { VarSpan } from "../../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./mini-dom";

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

export function mount(value: number | undefined, options: {
  props?: Partial<VisualProps>; values?: Record<string, string | number>; spans?: Record<string, VarSpan>; reduced?: boolean; width?: number;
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
    window: { innerWidth: options.width, __LG_DYN__: { register, vars, emit: vi.fn() } }, document: doc, CustomEvent,
    getComputedStyle: computed, matchMedia: () => ({ matches: options.reduced ?? false }), performance: { now: Date.now },
    requestAnimationFrame: raf, cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  expect(register.mock.calls.map(([lane]) => lane)).toEqual(["l1", "l6"]);
  const hooks = register.mock.calls[1]![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "scale", props, dyn: { vars: { spans: options.spans } } }, host)).toBe(true);
  const part = (name: string) => root.querySelector(`[data-lg-dyn-scale-${name}]`);
  return { root,
    part, raf, vars, labels: () => root.querySelectorAll("[data-lg-dyn-scale-zone]"),
    ticks: () => part("ticks")!.children, position: () => parseFloat(part("marker")!.style.left!),
    enter: () => hooks.screenEnter(0, { section_public_id: "result" }, screen),
    answer(next: number | undefined) { values.set("answer:bmi", next); hooks.answer("bmi", next); },
  };
}

