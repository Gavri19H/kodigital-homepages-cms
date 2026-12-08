// Round 3 follow-up R5: Slides "Wait before the first slide" (live screen 36,
// scout/funnel ... JourneyStoryStep.tsx:50 / B2-plan screen 36: slide 1 appears
// at 400 ms, then 1.6 s per slide). Save gate, Studio, and the built
// l3-containers pack on the markup the server renders.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;

function story(show_as: Fields, count = 3): LeadgenComponentNode {
  return {
    type: "Stack", question_id: "story",
    children: Array.from({ length: count }, (_, i) => ({ type: "TextBlock", question_id: `line_${i + 1}`, props: { text: `Line ${i + 1}` } })),
    props: { dyn: { show_as: structuredClone(show_as) } },
  } as unknown as LeadgenComponentNode;
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
});

const errorsFor = (show_as: Fields) => validateSectionContent({ components: [story(show_as)] }).errors;

describe("Slides start delay: save gate", () => {
  it("publishes a picked wait before the first slide", () => {
    const show_as = { mode: "slides", start_s: 0.4, autoplay_s: 1.6 };
    expect(errorsFor(show_as)).toEqual([]);
    expect(toPublicComponent(story(show_as)).dyn?.show_as).toStrictEqual({ mode: "slides", autoplay_s: 1.6, start_s: 0.4 });
  });

  it("rejects a wait not on the list, with Continuous scroll, with a peeking slide, or on a collapsible", () => {
    const path = expect.objectContaining({ path: expect.stringMatching(/show_as\.start_s$/) });
    expect(errorsFor({ mode: "slides", start_s: 0.45 })).toContainEqual(path);
    expect(errorsFor({ mode: "slides", scroll_s: 36, start_s: 0.4 })).toContainEqual(path);
    expect(errorsFor({ mode: "slides", peek: true, start_s: 0.4 })).toContainEqual(path);
    expect(errorsFor({ mode: "collapsible", start_s: 0.4 })).toContainEqual(path);
  });
});

type Handlers = { populate(node: LeadgenComponentNode, root: MiniNode): void; collect(node: LeadgenComponentNode, root: MiniNode): void };

describe("Slides start delay: Studio", () => {
  it("offers a picked wait and saves only a picked one", () => {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(/^[\x00-\x7f]*$/.test(group.script + group.html())).toBe(true);
    const document = miniDocument(`<section>${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: Handlers | undefined;
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_key: string, h: Handlers) { handlers = h; } } } });
    const node = story({ mode: "slides" });
    handlers!.populate(node, root);
    const wait = root.querySelector("#lg-l3-start_s")!;
    expect(wait.tagName).toBe("SELECT");
    expect(root.querySelector('label[for="lg-l3-start_s"]')!.textContent).toBe("Wait before the first slide (seconds)");
    const options = wait.querySelectorAll("option").map(o => o.getAttribute("value"));
    expect(options[0]).toBe("");
    expect(options).toContain("0.4");
    wait.value = "0.4";
    handlers!.collect(node, root);
    const dyn = (node.props as { dyn: { show_as: Fields } }).dyn;
    expect(dyn.show_as).toEqual({ mode: "slides", start_s: 0.4 });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    handlers!.populate(node, root);
    expect(wait.value).toBe("0.4");
    wait.value = "";
    handlers!.collect(node, root);
    expect(dyn.show_as).toEqual({ mode: "slides" });
  });
});

// --- visitor (built l3-containers pack) ------------------------------------------

function visitor(show_as: Fields) {
  const node = story(show_as);
  const markup = renderSectionComponents([node], getFunnelDesign());
  const document = miniDocument(`<html><head></head><body><section data-lg-section>${markup}</section></body></html>`);
  const dataAttr = (name: string) => "data-" + name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  function element(el: MiniNode) {
    Object.defineProperties(el, {
      id: { get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id) },
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
    });
    return Object.assign(el, {
      insertBefore(child: MiniNode, reference: MiniNode) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(el.childNodes.indexOf(reference), 0, child);
        child.parentNode = el;
        return child;
      },
      dataset: new Proxy({}, {
        get: (_, name: string) => el.getAttribute(dataAttr(name)) ?? undefined,
        set: (_, name: string, value: string) => { el.setAttribute(dataAttr(name), value); return true; },
      }),
      toggleAttribute(name: string, force = !el.hasAttribute(name)) {
        if (force) el.setAttribute(name, "");
        else el.removeAttribute(name);
        return force;
      },
      dispatchEvent: () => true,
    });
  }
  document.root.all().forEach(element);
  const create = document.createElement;
  document.createElement = tag => element(create(tag));
  const section = document.querySelector("section")!;
  const deck = section.querySelector('[data-question-id="story"]')!;
  const hooks: { decorateComponent?(c: unknown, el: MiniNode): void; screenEnter?(i: number, s: object, el: MiniNode): void }[] = [];
  const sandbox = createContext({
    document, CustomEvent,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: number) => clearTimeout(id),
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
    MutationObserver: class { observe() {} disconnect() {} },
    __LG_DYN__: { register: (_lane: string, h: (typeof hooks)[number]) => hooks.push(h), emit: () => {} },
  });
  sandbox.window = sandbox;
  runInContext(LG_DYN_PACKS["l3-containers"]!.js, sandbox);
  const component = toPublicComponent(node);
  for (const h of hooks) h.decorateComponent?.(component, deck);
  const slides = () => deck.querySelectorAll("[data-lg-slide]");
  const active = () => slides().findIndex(slide => slide.hasAttribute("data-lg-slide-active"));
  return {
    deck, slides, active,
    enter: () => { for (const h of hooks) h.screenEnter?.(4, {}, section); },
  };
}

describe("Slides start delay: visitor", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("shows no slide for the picked wait, then the first slide, then each slide for its time (live 36: 0.4 s, 2.0 s, 3.6 s)", () => {
    const ui = visitor({ mode: "slides", start_s: 0.4, autoplay_s: 1.6, transition: "up" });
    ui.enter();
    vi.advanceTimersByTime(0);
    expect(ui.active()).toBe(-1);
    // While waiting every slide waits below, hidden from the visitor.
    expect(ui.slides().map(slide => [slide.getAttribute("aria-hidden"), slide.hasAttribute("data-lg-slide-next")]))
      .toEqual([["true", true], ["true", true], ["true", true]]);
    vi.advanceTimersByTime(399);
    expect(ui.active()).toBe(-1);
    vi.advanceTimersByTime(1);
    expect(ui.active()).toBe(0);
    expect(ui.slides()[0]!.hasAttribute("data-lg-slide-next")).toBe(false);
    vi.advanceTimersByTime(1599);
    expect(ui.active()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ui.active()).toBe(1);
    vi.advanceTimersByTime(1600);
    expect(ui.active()).toBe(2);
  });

  it("ends the wait when the visitor picks a slide", () => {
    const ui = visitor({ mode: "slides", start_s: 2 });
    ui.enter();
    vi.advanceTimersByTime(0);
    expect(ui.active()).toBe(-1);
    ui.deck.querySelectorAll("[data-lg-slide-dot]")[0]!.click();
    expect(ui.active()).toBe(0);
  });

  it("shows the first slide at once without a wait", () => {
    const ui = visitor({ mode: "slides", autoplay_s: 1.6 });
    ui.enter();
    vi.advanceTimersByTime(0);
    expect(ui.active()).toBe(0);
    expect(ui.slides().map(slide => slide.hasAttribute("data-lg-slide-next"))).toEqual([false, true, true]);
  });
});
