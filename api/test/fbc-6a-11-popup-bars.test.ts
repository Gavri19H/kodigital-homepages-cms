import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { renderContinueButton } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { L4_KEYS } from "../src/public/leadgen/dynamic/l4/shared/types";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import type { LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
afterEach(() => { vi.useRealTimers(); });

// The browser snapshots the event path before capture, even when closing moves the section.
function click(target: MiniNode): void {
  const path: MiniNode[] = [];
  for (let node: MiniNode | null = target; node; node = node.parentNode) path.push(node);
  let stopped = false;
  const event: MiniEvent = {
    type: "click", target, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; },
  };
  for (const [phase, nodes] of [["capture:click", [...path].reverse()], ["click", path]] as const) {
    for (const node of nodes) {
      for (const listener of node.listeners.get(phase) ?? []) listener(event);
      if (stopped) return;
    }
  }
}

function openPopup(reduced = false) {
  vi.useFakeTimers();
  const proceed = { type: "ContinueButton" as const, question_id: "proceed", props: { label: "Continue" } };
  const jump = { ...proceed, question_id: "jump", props: { label: "See results",
    dyn: { [L4_KEYS.action]: { do: "go_to", screen: "results" } } } };
  const sections = ["loader", "next", "results", "popup"].map((id, index) => ({
    section_public_id: id, section_index: index, headline: id, continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1",
    components: projectSectionComponents(id === "popup" ? [proceed, jump] : [proceed]),
    ...(id === "popup" && { display_mode: "popup" }),
  }));
  const html = sections.map(({ section_public_id: id }, i) => {
    const parts = id === "popup" ? [proceed, jump] : [proceed];
    const buttons = parts.map(part => renderContinueButton(part, defaultFunnelDesign)).join("");
    return `<section data-lg-section data-lg-section-id="${id}"${i ? " hidden" : ""}>${buttons}</section>`;
  }).join("");
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">${html}</main></body></html>`), {
    createComment: () => new MiniNode("#comment", 8),
  });
  function wire(el: MiniNode) {
    return Object.assign(el, {
      dataset: {}, remove: () => el.parentNode?.removeChild(el),
      replaceChild(child: MiniNode, old: MiniNode) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(el.childNodes.indexOf(old), 1, child);
        child.parentNode = el;
        old.parentNode = null;
      },
      addEventListener(type: string, listener: (event: MiniEvent) => void, capture = false) {
        MiniNode.prototype.addEventListener.call(el, capture ? "capture:" + type : type, listener);
      },
    });
  }
  document.root.all().forEach(wire);
  document.createElement = tag => wire(new MiniNode(tag));
  document.readyState = "loading";
  const sandbox = createContext({
    document, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String },
    window: { setTimeout, clearTimeout, matchMedia: () => ({ matches: reduced }) },
    getComputedStyle: () => ({ getPropertyValue: () => "", animationDuration: "0.2s" }),
  });
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  runtime.emit = vi.fn();
  for (const pack of ["l4", "l7"]) runInContext(LG_DYN_PACKS[pack]!.js, sandbox);
  const screens = document.querySelectorAll("section");
  let current = 0;
  function goTo(index: number) {
    runtime.c("screenLeave", current, sections[current] as LgSectionConfig);
    screens[current]!.hidden = true;
    current = index;
    screens[index]!.hidden = false;
  }
  const next = vi.fn(() => { if (runtime.c("beforeNext", current) !== false) goTo(current + 1); });
  runtime.c("boot", {
    config: { sections }, current: () => current, sectionEl: (i: number) => screens[i], answers: () => ({}), next, goTo,
  } as unknown as LgDynEngineApi);
  document.getElementById("lg-funnel-root")!.addEventListener("click", event => {
    if (event.target.closest("[data-lg-continue]")) next();
  });
  runtime.actions[ACTION_OPEN_POPUP]!({ section: "popup" });
  const popup = screens[3]!;
  expect(popup.closest("[data-lg-dyn-popup-open]")).toBeTruthy();
  return { runtime, next, current: () => current, loader: screens[0]!, popup };
}

it.each([false, true])("a pop-up Continue closes on the loader without calling next (reduced motion %s)", reduced => {
  const { popup, loader, next, current, runtime } = openPopup(reduced);
  expect(runtime.c("beforeNext", 0)).toBe(false); // An outstanding auto-advance is also cancelled by Continue.
  const label = popup.querySelector("[data-lg-continue]")!.querySelector(".lg-btn-label")!;
  click(label);
  if (!reduced) click(label); // A second activation during the exit animation still belongs to the pop-up.
  vi.runAllTimers();
  expect(next).toHaveBeenCalledTimes(0);
  expect(current()).toBe(0);
  expect(popup.hidden).toBe(true);
  // contract B21, L7b-19
  expect(runtime.emit).toHaveBeenCalledWith("popup_converted", { popup: "popup", source: "button" });
  click(loader.querySelector(".lg-btn-label")!);
  expect(next).toHaveBeenCalledTimes(1);
  expect(current()).toBe(1);
});

it("preserves the pop-up button's authored Go to a screen destination", () => {
  const { popup, current, next } = openPopup();
  const jump = popup.querySelector('[data-question-id="jump"]')!;
  expect(jump.hasAttribute("data-lg-continue")).toBe(false);
  click(jump.querySelector(".lg-btn-label")!);
  expect(next).toHaveBeenCalledTimes(1);
  expect(current()).toBe(2);
  expect(popup.hidden).toBe(true);
});

function drawBars(values: number[], options: {
  max?: number; picked?: string; direction?: "up" | "across"; theme?: Record<string, string>;
} = {}) {
  const props: VisualProps = {
    ...defaultVisualProps("bars"), max: options.max === undefined ? undefined : { num: options.max },
    bars: { direction: options.direction ?? "across", shares: false,
      items: values.map((num, i) => ({ label: "Group " + (i + 1), value: { num } })) },
  };
  const document = miniDocument('<html><body><section data-lg-section-id="results"><div data-lg-dyn="Visual" data-lg-dyn-id="chart"></div></section></body></html>');
  const screen = document.querySelector("section")!;
  const host = screen.children[0]!;
  host.innerHTML = visualDef.renderServer!({ props, design_overrides: { featureColor: options.picked } });
  const visual = host.querySelector(".lg-dyn-visual")!;
  const pickedLine = /--lg-dyn-visual-line:([^;]+)/.exec(visual.getAttribute("style") ?? "")?.[1];
  Object.assign(visual.style, { getPropertyValue: (key: string) => key === "--lg-dyn-visual-line" ? pickedLine ?? "" : "" });
  Object.assign(host, { dispatchEvent: () => true });
  interface Hooks {
    renderComponent(comp: object, el: MiniNode): boolean;
    screenEnter(index: number, section: object, el: MiniNode): void;
  }
  const register = vi.fn<(name: string, hooks: Hooks) => void>();
  const sandbox = createContext({
    document, window: { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } }, CustomEvent,
    getComputedStyle: () => ({ getPropertyValue: (key: string) => options.theme?.[key] ?? "" }),
    matchMedia: () => ({ matches: true }), performance: { now: () => 0 }, setTimeout,
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "chart", props }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "results" }, screen);
  return host.querySelector("[data-lg-dyn-bars]")!.children.map(row => {
    const track = row.children.find(child => child.style.backgroundColor)!;
    return { bar: track.children[0]!, label: row.children.find(child => child !== track)! };
  });
}

it.each([[undefined, "50%"], [200, "25%"], [80, "62.5%"]] as const)(
  "shows a single value of 50 against maximum %s", (max, width) => {
    const { bar } = drawBars([50], { max })[0]!;
    expect.soft(bar.style.width).toBe(width);
    expect(bar.style.backgroundColor).toBe("var(--lg-primary)");
  },
);

it("honors an explicitly picked error colour on a single value bar", () => {
  expect(drawBars([50], { picked: "error" })[0]!.bar.style.backgroundColor).toBe("var(--lg-dyn-role-error)");
});

it("uses the theme's line ink when the automatic fill resolves to the wash", () => {
  const theme = { "--lg-dyn-visuals-fill": "#383A4B", "--lg-dyn-ink-wash": "#383A4B", "--lg-dyn-visuals-line": "#FFFFFF" };
  expect(drawBars([50], { theme })[0]!.bar.style.backgroundColor).toBe("#FFFFFF");
});

it("keeps an explicitly chosen theme fill and lets the part override it", () => {
  const theme = { "--lg-dyn-visuals-fill": "error" };
  expect(drawBars([50], { theme })[0]!.bar.style.backgroundColor).toBe("var(--lg-error)");
  expect(drawBars([50], { theme, picked: "accent" })[0]!.bar.style.backgroundColor).toBe("var(--lg-dyn-role-accent)");
  const namedWash = { "--lg-dyn-visuals-fill": "primary-wash", "--lg-dyn-ink-wash": "#383A4B" };
  expect(drawBars([50], { theme: namedWash })[0]!.bar.style.backgroundColor).toBe("var(--lg-primary-wash)");
});

it.each(["across", "up"] as const)("keeps position-based %s bars clear of the error tone and separates their labels", direction => {
  const rows = drawBars([25, 50, 90], { direction });
  expect(rows).toHaveLength(3);
  expect.soft(rows.map(({ bar }) => bar.style.backgroundColor)).not.toContain("var(--lg-error)");
  for (const { label } of rows) {
    expect(label.style[direction === "up" ? "marginBlockStart" : "marginBlockEnd"]).toBe("var(--lg-space-xs)");
  }
});
