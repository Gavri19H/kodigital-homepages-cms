// L6a-28 (K6a-31 … K6a-33): part-sticky › Style › "Leave room so nothing is covered",
// › Animation › "Arrives" (Already there / Slides in) and › Action › "Hide when"
// (Never / The visitor scrolls to the end), in the REUSED l3 `stick` group. Real save
// gate, real public config, real server markup and the real stickHooks in the mini
// DOM (as test/dyn-l3-stick.test.ts drives them).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
const button = (stick: Fields): LeadgenComponentNode =>
  ({ type: "ContinueButton", question_id: "next", props: { label: "Get my plan", dyn: { stick } } }) as LeadgenComponentNode;
const errors = (stick: Fields) => validateSectionContent({ components: [button(stick)] }).errors
  .map(e => e.path.replace("components[0].props.dyn.stick.", ""));

// Not a dyn-*.test.ts file: switch the dynamic lanes on (test/setup-dyn-lanes.ts).
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.useRealTimers();
});

describe("K6a-31 … K6a-33 save gate and published config", () => {
  it("publishes only values other than today's", () => {
    const stick = { to: "bottom", leave_room: false, arrives: "slides", hide: "scrolls_end" };
    expect(errors(stick)).toEqual([]);
    expect(toPublicComponent(button(stick)).dyn).toEqual({ stick });
    const today = { to: "bottom", leave_room: true, arrives: "already_there", hide: "never" };
    expect(errors(today)).toEqual([]);
    expect(toPublicComponent(button(today)).dyn).toEqual({ stick: { to: "bottom" } });
  });

  it("refuses unknown values with plain messages and keeps the edge rule", () => {
    const found = validateSectionContent({ components: [button({ to: "bottom", leave_room: "yes", arrives: "drops", hide: "always" })] }).errors;
    expect(found.map(e => e.message)).toEqual([
      "Choose on or off for 'Leave room so nothing is covered'.",
      "Choose Already there or Slides in for how it arrives.",
      "Choose Never or The visitor scrolls to the end for when it hides.",
    ]);
    expect(errors({ to: "middle", arrives: "slides" })).toEqual(["to"]);
  });
});

const { stickHooks } = await vi.importActual<{
  stickHooks: {
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, root: MiniNode): void;
    screenLeave(index: number, section: object): void;
  };
}>("../src/public/leadgen/dynamic/l3/client/stick");

// A screen of 1532 px plus its bottom padding in an 812 px phone; the bottom button is 52 px tall.
function visitor(stick: Fields) {
  const nodes = [button(stick)];
  const config = { section_index: 0, components: projectSectionComponents(nodes) };
  const doc = miniDocument(`<html><head></head><body><main id="lg-funnel-root"><section data-lg-section hidden>${
    renderSectionComponents(nodes, getFunnelDesign())}</section><footer>Footer</footer></main></body></html>`);
  const page = doc.querySelector("#lg-funnel-root")!;
  const section = doc.querySelector("[data-lg-section]")!;
  const part = section.querySelector('[data-question-id="next"]')!;
  const screen = Object.assign(new EventTarget(), { innerWidth: 375, innerHeight: 812, scrollY: 0 });
  const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  const styleKey = (key: string) => key.startsWith("--") ? key : key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  function element(el: MiniNode) {
    Object.defineProperties(el, {
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
      id: { get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id) },
    });
    Object.assign(el, {
      dataset: new Proxy({}, {
        get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
      }),
      toggleAttribute(key: string, force: boolean) {
        if (force) el.setAttribute(key, "");
        else el.removeAttribute(key);
        return force;
      },
      remove() { el.parentNode?.removeChild(el); },
    });
    Object.assign(el.style, {
      getPropertyPriority: () => "",
      setProperty(key: string, value: string) { el.style[styleKey(key)] = value; },
      removeProperty(key: string) { delete el.style[styleKey(key)]; },
    });
    el.getBoundingClientRect = () => {
      if (section.hidden) return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
      // The section box grows and shrinks with the room added at its bottom.
      const height = 1532 + parseFloat(section.style.paddingBottom || "0");
      if (el === section) return { top: -screen.scrollY, left: 16, right: 359, bottom: height - screen.scrollY, width: 343, height };
      return { top: 0, left: 16, right: 359, bottom: 52, width: 343, height: 52 };
    };
    return el;
  }
  doc.root.all().forEach(element);
  const create = doc.createElement;
  doc.createElement = tag => element(create(tag));
  section.style.paddingBottom = "8px";
  vi.stubGlobal("window", screen);
  vi.stubGlobal("document", doc);
  const computedStyle = (el: MiniNode) => ({
    overflow: "visible", overflowX: "visible", overflowY: "visible", backgroundColor: "rgb(27, 58, 92)", backgroundImage: "none",
    paddingTop: "0px", paddingBottom: el === part ? "14px" : "0px", bottom: "8px", ...el.style,
  });
  vi.stubGlobal("getComputedStyle", computedStyle);
  Object.assign(screen, { getComputedStyle: computedStyle, matchMedia: () => ({ matches: false }) });
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  const scrolls = { added: 0, removed: 0 };
  const add = screen.addEventListener.bind(screen);
  const remove = screen.removeEventListener.bind(screen);
  Object.assign(screen, {
    addEventListener(type: string, fn: EventListener, options?: unknown) { if (type === "scroll") scrolls.added++; add(type, fn, options as never); },
    removeEventListener(type: string, fn: EventListener) { if (type === "scroll") scrolls.removed++; remove(type, fn); },
  });
  stickHooks.decorateComponent(config.components[0]!, part);
  return {
    doc, page, section, part, screen, scrolls,
    css: () => doc.querySelector("style#lg-l3-stick")!.textContent,
    enter() {
      stickHooks.screenEnter(0, config, section);
      section.hidden = false;
      vi.runAllTimers();
    },
    leave() {
      stickHooks.screenLeave(0, config);
      section.hidden = true;
    },
    scroll(y: number) {
      screen.scrollY = y;
      screen.dispatchEvent(new Event("scroll"));
      vi.runAllTimers();
    },
  };
}

describe("K6a-31 … K6a-33 on the page (real stickHooks)", () => {
  it("absent fields keep today's attributes, padding, page room and listeners", () => {
    const ui = visitor({ to: "bottom" });
    ui.enter();
    expect(ui.part.getAttribute("data-lg-stick-fixed")).toBe("bottom");
    expect(ui.section.style.paddingBottom).toBe("68px");
    expect(ui.section.getAttribute("data-lg-stick-room")).toBe("60");
    for (const name of ["data-lg-stick-overlay", "data-lg-stick-arrive", "data-lg-stick-arriving", "data-lg-stick-hide", "data-lg-stick-hidden"]) {
      expect(ui.part.hasAttribute(name), name).toBe(false);
    }
    expect(ui.scrolls.added).toBe(0);
    ui.scroll(900);
    expect(ui.part.hasAttribute("data-lg-stick-hidden")).toBe(false);
    ui.leave();
  });

  it("Leave room off: the stuck part overlays the content, no padding and no page room", () => {
    const ui = visitor({ to: "bottom", leave_room: false });
    ui.enter();
    expect(ui.part.getAttribute("data-lg-stick-fixed")).toBe("bottom");
    expect(ui.part.hasAttribute("data-lg-stick-overlay")).toBe(true);
    expect(ui.section.style.paddingBottom).toBe("8px");
    expect(ui.section.hasAttribute("data-lg-stick-room")).toBe(false);
    ui.leave();
  });

  it("Slides in: the entry motion is set once per screen visit", () => {
    const ui = visitor({ to: "bottom", arrives: "slides" });
    ui.enter();
    expect(ui.part.getAttribute("data-lg-stick-arriving")).toBe("bottom");
    expect(ui.css()).toContain("[data-lg-stick-arriving=bottom]{animation:lg-stick-in-bottom var(--lg-dyn-motion-ms,300ms)");
    expect(ui.css()).toContain("@media (prefers-reduced-motion:reduce){[data-lg-stick-arriving]{animation:none}}");
    ui.part.fire("animationend");
    expect(ui.part.hasAttribute("data-lg-stick-arriving")).toBe(false);
    // A later layout pass in the same visit does not replay it.
    ui.screen.dispatchEvent(new Event("resize"));
    vi.runAllTimers();
    expect(ui.part.hasAttribute("data-lg-stick-arriving")).toBe(false);
    ui.leave();
    ui.enter();
    expect(ui.part.getAttribute("data-lg-stick-arriving")).toBe("bottom");
    ui.leave();
    expect(ui.part.hasAttribute("data-lg-stick-arriving")).toBe(false);
  });

  it("Hide when scrolled to the end: hides at the end, releases its room, comes back on scroll up", () => {
    const ui = visitor({ to: "bottom", hide: "scrolls_end" });
    ui.enter();
    expect(ui.scrolls.added).toBeGreaterThan(0);
    expect(ui.part.hasAttribute("data-lg-stick-hidden")).toBe(false);
    expect(ui.section.style.paddingBottom).toBe("68px");
    // Content ends at 1600 - 60 px of room: in view from scroll 728.
    ui.scroll(700);
    expect(ui.part.hasAttribute("data-lg-stick-hidden")).toBe(false);
    ui.scroll(760);
    expect(ui.part.hasAttribute("data-lg-stick-hidden")).toBe(true);
    expect(ui.section.style.paddingBottom).toBe("8px");
    expect(ui.section.hasAttribute("data-lg-stick-room")).toBe(false);
    expect(ui.css()).toContain("[data-lg-stick-hidden]{visibility:hidden!important;pointer-events:none!important}");
    ui.scroll(400);
    expect(ui.part.hasAttribute("data-lg-stick-hidden")).toBe(false);
    expect(ui.section.style.paddingBottom).toBe("68px");
    ui.leave();
    expect(ui.scrolls.removed).toBeGreaterThan(0);
    expect(ui.part.hasAttribute("data-lg-stick-hidden")).toBe(false);
    ui.scroll(900);
    expect(ui.part.hasAttribute("data-lg-stick-hidden")).toBe(false);
  });
});
