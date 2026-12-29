// Adapted from dyn-l6-line.test.ts
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatValue } from "../../src/public/leadgen/dynamic/l1/formats";
import { visualDef } from "../../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type ValueRef, type VisualProps } from "../../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { GLOBAL_TEXT } from "../../src/public/leadgen/dynamic/shared/actions";
import type { VarSpan } from "../../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./mini-dom";

type Line = NonNullable<VisualProps["line"]>;
type AxisTicks = { start_label?: string; goal_label?: string; every_month?: boolean };
interface Hooks {
  renderComponent(comp: { type: string; dyn_id: string; props: VisualProps; dyn: { vars: { spans: Record<string, VarSpan> } } }, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, el: MiniNode): void;
  answer(key: string, value: unknown): void;
}

export function page({
  width = 375, locale = "en", direction = "ltr", spans = {}, format, formatText,
}: {
  width?: number; locale?: string; direction?: "rtl" | "ltr"; spans?: Record<string, VarSpan>;
  format?: (value: unknown, formatId?: string, ref?: string) => string;
  formatText?: (text: string) => string;
} = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="projection"></section></body></html>');
  Object.assign(doc.documentElement, { lang: locale, dir: direction });
  const screen = doc.querySelector("section")!;
  const values = new Map<string, unknown>();
  const vars = vi.fn((ref: string) => values.get(ref));
  let hooks!: Hooks;
  const register = vi.fn((lane: string, h: Hooks) => { if (lane === "l6") hooks = h; });
  const computed = (node: MiniNode) => ({ direction, getPropertyValue: (key: string) => node.style[key] ?? "" });
  const context = createContext({
    window: { __LG_DYN__: { register, vars, emit: vi.fn(), c: (_hook: string, text: string) => formatText?.(text) },
      [GLOBAL_TEXT]: format && { format, fill: formatText } },
    document: { ...doc, createElementNS: (_namespace: string, tag: string) => {
      const el = doc.createElement(tag);
      if (tag === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width }) });
      if (tag === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 8 });
      return el;
    } },
    Date, getComputedStyle: computed, matchMedia: () => ({ matches: false }),
    performance: { now: Date.now }, requestAnimationFrame: (cb: (now: number) => void) => setTimeout(() => cb(Date.now()), 10),
    cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  expect(register.mock.calls.filter(([lane]) => lane === "l6")).toEqual([["l6", hooks]]);

  function add(id: string, line: Partial<Line> = {},
    endpoints: Pick<VisualProps, "start" | "end"> & { axis_ticks?: AxisTicks; fill?: VisualProps["fill"] } = {}, section = screen) {
    const defaults = defaultVisualProps("line");
    const props = { ...defaults, ...endpoints, line: { ...defaults.line!, ...line } };
    const host = section.appendChild(doc.createElement("div"));
    host.setAttribute("data-lg-dyn", "Visual");
    host.setAttribute("data-lg-dyn-id", id);
    host.innerHTML = visualDef.renderServer!({ props });
    const root = host.querySelector(".lg-dyn-visual")!;
    Object.assign(root.style, computed(root));
    Object.assign(host, { dispatchEvent: () => true });
    expect(hooks.renderComponent({ type: "Visual", dyn_id: id, props, dyn: { vars: { spans } } }, host)).toBe(true);
    return host;
  }
  return { doc, hooks, add, values, vars, enter: () => hooks.screenEnter(0, { section_public_id: "projection" }, screen) };
}

export const curve = (host: MiniNode) => host.querySelector("g[data-lg-dyn-plot] path[stroke-dasharray]")!;
export const dots = (host: MiniNode) => host.querySelectorAll("g[data-lg-dyn-plot] circle");
export const texts = (host: MiniNode) => host.querySelectorAll("text").map(el => el.textContent);
