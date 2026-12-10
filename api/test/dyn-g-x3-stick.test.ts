import { afterEach, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

// X3 P5 (drive B4 problem 5): S37 opened with Back starts with a bound
// subheadline that is empty (no box). "Bottom, after the first part scrolls
// away" must wait for the first part the visitor can see, not that empty one.
const { stickHooks } = await vi.importActual<{
  stickHooks: {
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, el: MiniNode): void;
    screenLeave(index: number, section: object): void;
  };
}>("../src/public/leadgen/dynamic/l3/client/stick");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function visitor() {
  const nodes: LeadgenComponentNode[] = [
    { type: "TextBlock", question_id: "empty_first", props: { role: "helper", text: "" } },
    { type: "CardPanel", question_id: "results", children: [
      { type: "TextBlock", question_id: "results_text", props: { role: "body", text: "Your results" } },
    ] },
    { type: "ContinueButton", question_id: "next", props: { label: "See My Plan Options", dyn: { stick: { to: "bottom_after_first" } } } },
  ];
  const config = { section_index: 0, components: projectSectionComponents(nodes) };
  const markup = renderSectionComponents(nodes, getFunnelDesign());
  const doc = miniDocument(`<html><head></head><body><section data-lg-section hidden>${markup}</section></body></html>`);
  const section = doc.querySelector("[data-lg-section]")!;
  const empty = section.querySelector('[data-question-id="empty_first"]')!;
  const card = section.querySelector('[data-question-id="results"]')!;
  const button = section.querySelector('[data-question-id="next"]')!;
  const screen = Object.assign(new EventTarget(), { innerWidth: 390, innerHeight: 800, scrollY: 0 });
  const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  const styleKey = (key: string) => key.startsWith("--") ? key : key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  for (const el of doc.root.all()) {
    Object.defineProperty(el, "parentElement", { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null });
    Object.assign(el, {
      dataset: new Proxy({}, {
        get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
      }),
      toggleAttribute(key: string, force: boolean) {
        if (force) el.setAttribute(key, ""); else el.removeAttribute(key);
        return force;
      },
    });
    Object.assign(el.style, {
      getPropertyPriority: () => "",
      setProperty(key: string, value: string) { el.style[styleKey(key)] = value; },
      removeProperty(key: string) { delete el.style[styleKey(key)]; },
    });
    el.getBoundingClientRect = () => {
      if (section.hidden) return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
      // The empty first part has no box. The card scrolls with the page.
      if (el === empty) return { top: 0, left: 16, right: 374, bottom: 0, width: 358, height: 0 };
      if (el === card) return { top: 40 - screen.scrollY, left: 16, right: 374, bottom: 640 - screen.scrollY, width: 358, height: 600 };
      const height = el === button ? 52 : el === section ? 1600 : 32;
      return { top: 0, left: 16, right: 374, bottom: height, width: 358, height };
    };
  }
  doc.createElement = (create => (tag: string) => {
    const el = create(tag);
    Object.assign(el.style, { setProperty() {}, removeProperty() {}, getPropertyPriority: () => "" });
    return el;
  })(doc.createElement.bind(doc));
  vi.stubGlobal("window", screen);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    overflow: "visible", overflowX: "visible", overflowY: "visible",
    backgroundColor: el === button ? "rgb(27, 58, 92)" : "rgba(0, 0, 0, 0)", backgroundImage: "none",
    paddingTop: "0px", paddingBottom: "0px", ...el.style,
  }));
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  for (const component of config.components) {
    stickHooks.decorateComponent(component, section.querySelector(`[data-question-id="${component.question_id}"]`)!);
  }
  return {
    button, section,
    enter() {
      stickHooks.screenEnter(0, config, section);
      section.hidden = false;
      vi.runAllTimers();
    },
    scroll(y: number) {
      screen.scrollY = y;
      screen.dispatchEvent(new Event("scroll"));
      vi.runAllTimers();
    },
    leave() { stickHooks.screenLeave(0, config); section.hidden = true; },
  };
}

it("shows the waiting bottom button once the first part with a box has scrolled away, skipping an empty first part", () => {
  const ui = visitor();
  try {
    ui.enter();
    expect(ui.button.hasAttribute("data-lg-stick-wait")).toBe(true);
    ui.scroll(600);
    expect(ui.button.hasAttribute("data-lg-stick-wait")).toBe(true);
    ui.scroll(700);
    expect(ui.button.hasAttribute("data-lg-stick-wait")).toBe(false);
    expect(ui.button.getAttribute("data-lg-stick-fixed")).toBe("bottom");
    ui.scroll(0);
    expect(ui.button.hasAttribute("data-lg-stick-wait")).toBe(true);
  } finally {
    ui.leave();
  }
});
