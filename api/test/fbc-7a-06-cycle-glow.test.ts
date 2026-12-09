import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const glow = "glow_keeps_travelling_round";
const words = ["Notice", "Choose", "Practise", "Reflect", "Repeat"];
const nodes = words.map((label, i) => ({ label, lit: i % 2 === 0 ? { always: true } : { never: true } }));

function stored(fields: Record<string, unknown> = {}) {
  return { kind: "cycle", fill: { mode: "value", seconds: 1, show: "none" }, cycle: { nodes, reveal: "one_by_one", ...fields } };
}

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  screenLeave(index: number, section: { section_public_id: string }): void;
}

function page(fields: Record<string, unknown> = {}, reduced = false) {
  const saved = { props: stored(fields) };
  const doc = miniDocument(`<html><body><section data-lg-section-id="result"><div data-lg-dyn="Visual" data-lg-dyn-id="cycle">${visualDef.renderServer!(saved)}</div></section></body></html>`);
  doc.documentElement.style["--lg-dyn-visuals-highlight"] = "success";
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(root.style, computed(root));
  Object.assign(host, { dispatchEvent: () => true });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } },
    document: {
      ...doc,
      createElementNS(_ns: string, tag: string) {
        const el = doc.createElement(tag);
        Object.defineProperty(el.style, "setProperty", { value: (key: string, value: string) => { el.style[key] = value; } });
        return el;
      },
    },
    getComputedStyle: computed, matchMedia: () => ({ matches: reduced }), performance: { now: Date.now },
    requestAnimationFrame: (cb: (time: number) => void) => setTimeout(() => cb(Date.now()), 10),
    cancelAnimationFrame: clearTimeout, clearTimeout, setTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "cycle", props: visualDef.project(saved).props }, host)).toBe(true);
  const section = { section_public_id: "result" };
  const enter = () => hooks.screenEnter(0, section, screen);
  enter();
  return { root, enter, leave: () => hooks.screenLeave(0, section) };
}

// mini-dom keeps CSSOM writes separately from serialized attributes.
function drawing(root: MiniNode) {
  return { markup: root.innerHTML, styles: root.all().map(el => ({ ...el.style })) };
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("Cycle Repeat", () => {
  it("validates both choices and projects only the travelling glow", () => {
    for (const repeat of ["once", glow]) expect(validateVisualProps(stored({ repeat }))).toEqual([]);
    for (const fields of [{}, { repeat: "once" }]) {
      expect(JSON.stringify(projectVisualProps(stored(fields)))).toBe(JSON.stringify(stored()));
    }
    expect(projectVisualProps(stored({ repeat: glow }))).toEqual(stored({ repeat: glow }));
  });

  it("rejects unsupported choices at props.cycle.repeat", () => {
    for (const repeat of ["glow", "", false, null, {}]) {
      expect(validateVisualProps(stored({ repeat }))).toEqual([{
        path: "props.cycle.repeat", code: "invalid_visual_field", message: expect.stringMatching(/choose.*repeat/i),
      }]);
      expect(projectVisualProps(stored({ repeat }))).toEqual(stored());
    }
  });

  it("draws the original loop for Once and for a cycle saved without Repeat", () => {
    const legacy = page().root;
    const once = page({ repeat: "once" }).root;
    for (const elapsed of [0, 500, 500]) {
      vi.advanceTimersByTime(elapsed);
      expect(drawing(once)).toEqual(drawing(legacy));
      expect(legacy.querySelectorAll("span").map(el => el.textContent)).toEqual(words);
      expect(legacy.querySelectorAll("style")).toHaveLength(0);
      const arrows = legacy.querySelectorAll("path[marker-end]");
      expect(arrows).toHaveLength(words.length);
      expect(arrows.every(arrow => !arrow.style.animationName)).toBe(true);
    }
  });

  it.each(["all", "one_by_one"])("starts the endless glow in loop order on the final frame with %s reveal", reveal => {
    const root = page({ repeat: glow, reveal }).root;
    const once = page({ repeat: "once", reveal }).root;
    vi.advanceTimersByTime(990);
    const pills = root.querySelectorAll("span");
    expect(pills.every(pill => pill.style.visibility === "visible")).toBe(true);
    expect(drawing(root)).toEqual(drawing(once));

    vi.advanceTimersByTime(10);
    expect(pills.map(pill => [pill.textContent, pill.style])).toEqual(once.querySelectorAll("span").map(pill => [pill.textContent, pill.style]));
    const arrows = root.querySelectorAll("path[marker-end]");
    expect(arrows.map(arrow => [...arrow.attrs])).toEqual(once.querySelectorAll("path[marker-end]").map(arrow => [...arrow.attrs]));
    const { animationName, animationDuration } = arrows[0]!.style;
    expect(animationName).toBeTruthy();
    expect(animationDuration).toMatch(/^\d+ms$/);
    const stepMs = parseFloat(animationDuration!) / arrows.length;
    expect(stepMs).toBeGreaterThan(0);
    arrows.forEach((arrow, i) => expect(arrow.style).toMatchObject({
      animationName, animationDuration, animationDelay: `${i * stepMs}ms`, animationIterationCount: "infinite",
    }));

    const svg = root.querySelector("svg")!;
    expect(svg.style["--lg-dyn-cycle-glow"]).toBe("var(--lg-success)");
    expect(svg.style["--lg-dyn-cycle-glow"]).toBe(pills[0]!.style.borderColor);
    expect(svg.style["--lg-dyn-cycle-line"]).toBe(arrows[0]!.getAttribute("stroke"));
    const css = svg.querySelector("style")!.textContent;
    expect(css).toContain(`@keyframes ${animationName}`);
    expect(css).toMatch(/prefers-reduced-motion:\s*no-preference/);
    expect(css).toMatch(/10%\s*\{[^}]*stroke:\s*var\(--lg-dyn-cycle-glow\)[^}]*drop-shadow\([^}]*var\(--lg-dyn-cycle-glow\)/);
    expect(css).toMatch(/20%,\s*100%\s*\{[^}]*stroke:\s*var\(--lg-dyn-cycle-line\)[^}]*filter:\s*none/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows the completed Once drawing immediately under reduced motion", () => {
    const root = page({ repeat: glow }, true).root;
    const once = page({ repeat: "once" }, true).root;
    expect(root.querySelectorAll("span").map(el => el.style.visibility)).toEqual(words.map(() => "visible"));
    expect(drawing(root)).toEqual(drawing(once));
    vi.advanceTimersByTime(5000);
    expect(drawing(root)).toEqual(drawing(once));
    expect(root.querySelector("style")).toBeNull();
  });

  it("waits for the new reveal when the visitor returns to a completed cycle", () => {
    const { root, leave, enter } = page({ repeat: glow });
    vi.advanceTimersByTime(1000);
    const first = root.querySelector("style");
    expect(first).not.toBeNull();
    leave();
    enter();
    vi.advanceTimersByTime(990);
    expect(root.querySelector("style")).toBeNull();
    vi.advanceTimersByTime(10);
    expect(root.querySelectorAll("style")).toHaveLength(1);
    expect(root.querySelector("style")).not.toBe(first);
  });
});
