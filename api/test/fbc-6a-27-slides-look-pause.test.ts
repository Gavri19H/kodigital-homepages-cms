// L6a-27 (K6a-22 … K6a-25): part-slides › Style › "Space between slides" and "Dot and
// tab colour", › Animation › "Slide change: Slide across" and "Pause while touched"
// (one setting, shared helper for Reviews and Story). Real save gate, real public
// config, the real slides hook in the mini DOM with fake timers (as
// test/dyn-l3-slides.test.ts drives it).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { pausesWhileTouched } from "../src/public/leadgen/dynamic/l3/client/slides-core";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
const container = (show_as: Fields): LeadgenComponentNode => ({
  type: "Stack", question_id: "stages",
  children: [1, 2, 3].map(i => ({ type: "TextBlock", question_id: `stage_${i}`, props: { text: `Stage ${i}` } })),
  props: { dyn: { show_as } },
}) as LeadgenComponentNode;
const errors = (show_as: Fields) => validateSectionContent({ components: [container(show_as)] }).errors
  .map(e => e.path.replace("components[0].props.dyn.show_as.", ""));
const published = (show_as: Fields) => toPublicComponent(container(show_as)).dyn?.show_as;

// Not a dyn-*.test.ts file: switch the dynamic lanes on (test/setup-dyn-lanes.ts).
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => { __resetDynamicRegistryForTests(); });

describe("K6a-22 … K6a-25 save gate and published config", () => {
  it("publishes each new value only when it is not today's", () => {
    const show_as = {
      mode: "slides", space_between_slides: "large", dot_tab_colour: "accent", pause_while_touched: true, transition: "across",
      transition_s: 0.5,
    };
    expect(errors(show_as)).toEqual([]);
    expect(published(show_as)).toEqual(show_as);
    expect(errors({ mode: "slides", pause_while_touched: false })).toEqual([]);
    expect(published({ mode: "slides", pause_while_touched: false })).toEqual({ mode: "slides" });
    for (const space of ["small", "medium"]) expect(published({ mode: "slides", space_between_slides: space })).toEqual({ mode: "slides", space_between_slides: space });
  });

  it("refuses a free colour, unknown values and the new settings outside slides", () => {
    expect(errors({ mode: "slides", dot_tab_colour: "#ff0000" })).toEqual(["dot_tab_colour"]);
    expect(errors({ mode: "slides", space_between_slides: "huge" })).toEqual(["space_between_slides"]);
    expect(errors({ mode: "slides", pause_while_touched: "yes" })).toEqual(["pause_while_touched"]);
    const across = validateSectionContent({ components: [container({ mode: "slides", transition: "sideways" })] }).errors;
    expect(across.map(e => e.message)).toEqual(["Choose Fade, Slide across or Leave upward for the slide change."]);
    expect(errors({ mode: "collapsible", pause_while_touched: true })).toEqual(["pause_while_touched"]);
    expect(published({ mode: "slides", dot_tab_colour: "#ff0000" })).toEqual({ mode: "slides" });
  });

  it("exports the one Pause while touched rule for Reviews and Story", () => {
    expect(pausesWhileTouched({ pause_while_touched: true })).toBe(true);
    expect(pausesWhileTouched({})).toBe(false);
    expect(pausesWhileTouched(undefined)).toBe(false);
  });
});

async function deck(show_as: Fields) {
  const node = container(show_as);
  const document = miniDocument(`<html><head></head><body><section data-lg-section data-lg-index="4">
    <div data-question-id="stages">${[1, 2, 3].map(i => `<p>Stage ${i}</p>`).join("")}</div>
    <button data-lg-continue>Next</button></section></body></html>`);
  function element(el: MiniNode) {
    const dataAttr = (name: string) => "data-" + name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    Object.defineProperties(el, {
      id: { get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id) },
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
    });
    Object.assign(el.style, { setProperty(name: string, value: string) { el.style[name] = value; } });
    return Object.assign(el, {
      insertBefore(child: MiniNode, reference: MiniNode) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(el.childNodes.indexOf(reference), 0, child);
        child.parentNode = el;
        return child;
      },
      contains(other: MiniNode | null) {
        for (let at = other; at; at = at.parentNode) if (at === el) return true;
        return false;
      },
      dataset: new Proxy({}, {
        get: (_, name: string) => el.getAttribute(dataAttr(name)) ?? undefined,
        set: (_, name: string, value: string) => { el.setAttribute(dataAttr(name), value); return true; },
        deleteProperty: (_, name: string) => { el.removeAttribute(dataAttr(name)); return true; },
      }),
      toggleAttribute(name: string, force = !el.hasAttribute(name)) {
        if (force) el.setAttribute(name, "");
        else el.removeAttribute(name);
        return force;
      },
    });
  }
  document.root.all().forEach(element);
  const create = document.createElement;
  document.createElement = tag => element(create(tag));
  const section = document.querySelector("section")!;
  const host = section.querySelector("[data-question-id]")!;
  Object.assign(host, { dispatchEvent: () => true });
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("__LG_DYN__", { emit: vi.fn() });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("getComputedStyle", () => ({ direction: "ltr", getPropertyValue: () => "" }));
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  const { slidesHooks } = await vi.importActual<{ slidesHooks: {
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, el: MiniNode): void;
  } }>("../src/public/leadgen/dynamic/l3/client/slides");
  const component = toPublicComponent(node);
  slidesHooks.decorateComponent(component, host);
  const track = host.querySelector("[data-lg-slide-track]")!;
  const active = () => host.querySelectorAll("[data-lg-slide]").findIndex(slide => slide.hasAttribute("data-lg-slide-active"));
  const look = () => document.getElementById("lg-l3-slides-look")?.textContent ?? null;
  const pointer = (type: string) => host.fire(type, { button: 0, pointerId: 1, clientX: 5, clientY: 5 } as never);
  return {
    host, track, active, look, pointer,
    enter() {
      slidesHooks.screenEnter(4, { section_index: 4, section_public_id: "tour", components: [component] }, section);
      vi.advanceTimersByTime(0);
    },
  };
}

describe("K6a-22 … K6a-25 on the page (real slides hook)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  });

  it("a deck without the new settings sets no variable, attribute or stylesheet", async () => {
    const ui = await deck({ mode: "slides", autoplay_s: 2, peek: true });
    expect(ui.host.style["--lg-slide-colour"]).toBeUndefined();
    expect(ui.host.hasAttribute("data-lg-slide-colour")).toBe(false);
    expect(ui.track.hasAttribute("data-lg-slide-gap")).toBe(false);
    expect(ui.track.style["--lg-slide-gap"]).toBeUndefined();
    expect(ui.look()).toBeNull();
  });

  it("Space between slides and Dot and tab colour set their variables only when stored", async () => {
    const ui = await deck({ mode: "slides", peek: true, space_between_slides: "medium", dot_tab_colour: "accent" });
    expect(ui.track.getAttribute("data-lg-slide-gap")).toBe("");
    expect(ui.track.style["--lg-slide-gap"]).toBe("var(--lg-space-md)");
    expect(ui.host.getAttribute("data-lg-slide-colour")).toBe("");
    expect(ui.host.style["--lg-slide-colour"]).toBe("var(--lg-dyn-role-accent)");
    expect(ui.host.style["--lg-slide-colour-ink"]).toBe("var(--lg-dyn-ink-on-accent,var(--lg-dyn-role-button_primary_text, #fff))");
    const css = ui.look()!;
    expect(css).toContain("[data-lg-slide-track=peek][data-lg-slide-gap]{gap:var(--lg-slide-gap)}");
    expect(css).toContain("[data-lg-slide-colour]>[data-lg-slide-nav] [data-lg-slide-dot][aria-current=true]::after{background:var(--lg-slide-colour)}");
    expect(css).toContain("[data-lg-slide-colour]>[data-lg-slide-nav=tabs] [aria-selected=true]{background:var(--lg-slide-colour);color:var(--lg-slide-colour-ink)}");
    expect(css).toContain("[data-lg-slide-colour]>[data-lg-slide-nav=arrows] button{color:var(--lg-slide-colour)}");
  });

  it("Slide across moves the slides sideways with the change time and the gap", async () => {
    const ui = await deck({ mode: "slides", transition: "across", transition_s: 0.5, space_between_slides: "small" });
    expect(ui.track.getAttribute("data-lg-slide-change")).toBe("across");
    expect(ui.track.getAttribute("style")).toBe("--lg-slide-change-ms:500ms");
    const css = ui.look()!;
    expect(css).toContain('[data-lg-slide-change="across"]>[data-lg-slide]{transform:translateX(calc(-100% - var(--lg-slide-gap,0px)))}');
    expect(css).toContain('[data-lg-slide-change="across"]>[data-lg-slide-next]{transform:translateX(calc(100% + var(--lg-slide-gap,0px)))}');
    expect(css).toContain('[data-lg-slide-change="across"][data-lg-slide-rtl]>[data-lg-slide]{transform:translateX(calc(100% + var(--lg-slide-gap,0px)))}');
  });

  it("Pause while touched: a pointer held on the deck stops auto-play; release restarts the slide's time", async () => {
    const ui = await deck({ mode: "slides", autoplay_s: 2, pause_while_touched: true });
    ui.enter();
    expect(ui.active()).toBe(0);
    vi.advanceTimersByTime(1500);
    ui.pointer("pointerdown");
    vi.advanceTimersByTime(5000);
    expect(ui.active()).toBe(0);
    ui.pointer("pointerup");
    vi.advanceTimersByTime(1999);
    expect(ui.active()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ui.active()).toBe(1);
    // Keyboard focus inside the deck holds it too.
    // The test page knows no :focus-visible; a real browser says yes for keyboard focus.
    ui.host.matches = selector => selector === ":focus-visible";
    ui.host.fire("focusin");
    vi.advanceTimersByTime(5000);
    expect(ui.active()).toBe(1);
    ui.host.fire("focusout", { relatedTarget: null } as never);
    vi.advanceTimersByTime(2000);
    expect(ui.active()).toBe(2);
  });

  it("without the setting a held pointer does not pause (today)", async () => {
    const ui = await deck({ mode: "slides", autoplay_s: 2 });
    ui.enter();
    ui.pointer("pointerdown");
    vi.advanceTimersByTime(2000);
    expect(ui.active()).toBe(1);
    ui.host.fire("focusin");
    vi.advanceTimersByTime(2000);
    expect(ui.active()).toBe(2);
  });
});
