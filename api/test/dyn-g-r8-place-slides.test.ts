// Round-3 review R8 minors on the server markup:
// MINOR-1 step lines never run through text when the step marker is a
// full-width text part; MINOR-4 a corner container keeps a safe inset from the
// text of a full-width heading above it (a picture or visual keeps the overlap);
// MINOR-2 Fade / Leave upward slides do not overlap at screen open without a
// start wait (built l3-containers pack).
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Node = LeadgenComponentNode & { props: { dyn?: Fields } & Fields; children?: Node[] };
const text = (id: string, value: string, role = "body"): Node => ({ type: "TextBlock", question_id: id, props: { role, text: value } });
const stack = (id: string, children: Node[], dyn?: Fields): Node =>
  ({ type: "Stack", question_id: id, children, props: { ...(dyn && { dyn }) } }) as Node;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Box = { left: number; top: number; width: number; height: number };
const rect = (b: Box) => ({ ...b, right: b.left + b.width, bottom: b.top + b.height });

// Boxes by part ID; `glyphs` are what a text part draws (its text range).
function domFor(html: string, boxes: Record<string, Box>, glyphs: Record<string, Box> = {}) {
  const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  function element(el: MiniNode) {
    const siblings = () => el.parentNode?.childNodes.filter(node => node.nodeType === 1) ?? [];
    Object.defineProperties(el, {
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
      previousElementSibling: { get: () => siblings()[siblings().indexOf(el) - 1] ?? null },
    });
    const box = boxes[el.getAttribute("data-question-id") ?? ""];
    return Object.assign(el, {
      insertBefore(child: MiniNode, reference: MiniNode) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(el.childNodes.indexOf(reference), 0, child);
        child.parentNode = el;
        return child;
      },
      getClientRects: () => (box ? [box] : []),
      getBoundingClientRect: () => rect(box ?? { left: 0, top: 0, width: 0, height: 0 }),
    });
  }
  document.root.all().forEach(element);
  const create = document.createElement;
  document.createElement = tag => element(create(tag));
  Object.assign(document, {
    createRange: () => {
      let node: MiniNode | undefined;
      return {
        selectNodeContents(target: MiniNode) { node = target; },
        getBoundingClientRect: () => rect(glyphs[node?.getAttribute("data-question-id") ?? ""] ?? { left: 0, top: 0, width: 0, height: 0 }),
      };
    },
  });
  vi.stubGlobal("document", document);
  return document;
}

async function placeHooks() {
  return (await vi.importActual<{ placeHooks: { decorateComponent(c: object, el: MiniNode): void } }>(
    "../src/public/leadgen/dynamic/l3/client/place")).placeHooks;
}

const cssText = (el: MiniNode) => (el.style as unknown as { cssText: string }).cssText;
const px = (line: MiniNode, key: string) => Number(cssText(line).match(new RegExp(key + ":calc\\((\\d+)px"))![1]);

describe("R8 MINOR-1 step lines with a full-width text number", () => {
  // Each item: the number "n" on its own full-width line, then the step text
  // under it, full width; the number's glyph is 10 px wide at the left.
  const boxes: Record<string, Box> = { how: { left: 0, top: 100, width: 300, height: 300 } };
  const glyphs: Record<string, Box> = {};
  for (const n of [1, 2, 3]) {
    const top = 100 * n;
    boxes[`step_${n}`] = { left: 0, top, width: 300, height: 50 };
    boxes[`num_${n}`] = { left: 0, top, width: 300, height: 20 };
    boxes[`say_${n}`] = { left: 0, top: top + 30, width: 300, height: 20 };
    glyphs[`num_${n}`] = { left: 0, top, width: 10, height: 20 };
    glyphs[`say_${n}`] = { left: 0, top: top + 30, width: 180, height: 20 };
  }
  const node = stack("how", [1, 2, 3].map(n => stack(`step_${n}`, [text(`num_${n}`, String(n)), text(`say_${n}`, `Step ${n} text`)])),
    { steps: { colour: "accent" } });

  it("draws each line under the number's glyph, from below the step text to the next number", async () => {
    const document = domFor(renderComponent(node, defaultFunnelDesign), boxes, glyphs);
    let draw: (() => void) | undefined;
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { draw = cb; } observe() {} });
    vi.stubGlobal("window", { getComputedStyle: () => ({ position: "relative" }) });
    const el = document.querySelector('[data-question-id="how"]')!;
    (await placeHooks()).decorateComponent(toPublicComponent(node), el);
    draw!();
    const lines = el.children.filter(child => child.hasAttribute("data-lg-step-line"));
    // x = 5 (glyph centre); from the step text's bottom (150 / 250) to the next number's top (200 / 300).
    expect(lines.map(cssText)).toEqual([
      "position:absolute;margin:0;width:2px;pointer-events:none;left:4px;top:calc(50px + .375rem);height:calc(50px - .75rem);background:var(--lg-dyn-role-accent)",
      "position:absolute;margin:0;width:2px;pointer-events:none;left:4px;top:calc(150px + .375rem);height:calc(50px - .75rem);background:var(--lg-dyn-role-accent)",
    ]);
    // No line crosses a step text box.
    for (const line of lines) {
      const top = 100 + px(line, "top");
      const height = px(line, "height");
      for (const n of [1, 2, 3]) {
        const say = rect(boxes[`say_${n}`]!);
        expect(top >= say.bottom || top + height <= say.top).toBe(true);
      }
    }
  });
});

describe("R8 MINOR-4 corner container over a full-width heading", () => {
  it("keeps an inset as wide as the container on its side of the heading", async () => {
    const badge = stack("badge", [text("pill", "GOAL REACHED")], { corner: { at: "top_right" } });
    const goal = stack("goal", [text("head", "RING 10,000 STEPS today", "heading"), badge]);
    const document = domFor(renderComponent(goal, defaultFunnelDesign), {
      head: { left: 29, top: 375, width: 332, height: 56 }, badge: { left: 242, top: 375, width: 119, height: 50 },
    });
    const observed: (() => void)[] = [];
    vi.stubGlobal("ResizeObserver", class { constructor(private cb: () => void) {} observe() { observed.push(this.cb); } });
    vi.stubGlobal("window", { getComputedStyle: () => ({ position: "static", paddingRight: "4px" }) });
    const el = document.querySelector('[data-question-id="badge"]')!;
    (await placeHooks()).decorateComponent(toPublicComponent(badge), el);
    expect(el.getAttribute("data-lg-corner")).toBe("top_right");
    const head = document.querySelector('[data-question-id="head"]')!;
    const slot = document.querySelector("[data-lg-corner]")!;
    expect(observed).toHaveLength(1);
    observed[0]!();
    // The heading's text wraps before the badge; its own padding is kept.
    const frameChild = slot.parentNode!.children[0]!;
    expect(frameChild === head || frameChild.querySelector('[data-question-id="head"]') === head).toBe(true);
    expect(frameChild.style.paddingRight).toBe("calc(4px + 119px)");
    expect(frameChild.style.paddingLeft).toBeUndefined();
  });

  it("keeps the overlap on a picture's corner", async () => {
    const badge = stack("badge", [text("pill", "GOAL REACHED")], { corner: { at: "top_left" } });
    const goal = stack("goal", [stack("ring", []), badge]);
    const document = domFor(renderComponent(goal, defaultFunnelDesign), { badge: { left: 0, top: 0, width: 119, height: 50 } });
    const ring = document.querySelector('[data-question-id="ring"]')!;
    ring.appendChild(document.createElement("svg"));
    vi.stubGlobal("window", { getComputedStyle: () => ({ position: "static" }) });
    const el = document.querySelector('[data-question-id="badge"]')!;
    (await placeHooks()).decorateComponent(toPublicComponent(badge), el);
    expect(el.getAttribute("data-lg-corner")).toBe("top_left");
    const frameChild = document.querySelector("[data-lg-corner-frame]")!.children[0]!;
    expect(frameChild.style.paddingLeft).toBeUndefined();
    expect(frameChild.style.paddingRight).toBeUndefined();
  });
});

// --- MINOR-2: slides (built l3-containers pack) ------------------------------------

function deckFor(show_as: Fields) {
  const node = {
    type: "Stack", question_id: "deck", props: { dyn: { show_as } },
    children: [1, 2, 3].map(n => ({ type: "TextBlock", question_id: `slide_${n}`, props: { text: `Slide ${n}` } })),
  } as unknown as LeadgenComponentNode;
  const markup = renderSectionComponents([node], getFunnelDesign());
  const document = miniDocument(`<html><head></head><body><section data-lg-section>${markup}</section></body></html>`);
  const dataAttr = (name: string) => "data-" + name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  // Every slide place change, with whether the deck held its slides still then.
  const changes: { slide: string; hidden: string; still: boolean }[] = [];
  let track: MiniNode | undefined;
  function element(el: MiniNode) {
    Object.defineProperties(el, {
      id: { get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id) },
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
    });
    const set = el.setAttribute.bind(el);
    return Object.assign(el, {
      setAttribute(name: string, value: string) {
        if (name === "data-lg-slide-track") track = el;
        if (name === "aria-hidden" && el.hasAttribute("data-lg-slide") && el.getAttribute("aria-hidden") !== value) {
          changes.push({ slide: el.getAttribute("data-question-id")!, hidden: value, still: !!track?.hasAttribute("data-lg-slide-still") });
        }
        set(name, value);
      },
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
  const deck = section.querySelector('[data-question-id="deck"]')!;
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
  for (const h of hooks) h.decorateComponent?.(toPublicComponent(node), deck);
  const css = () => document.querySelectorAll("style").map(style => style.textContent).join("\n");
  return { changes, track: () => track!, css, enter: () => { for (const h of hooks) h.screenEnter?.(0, {}, section); } };
}

describe("R8 MINOR-2 Fade / Leave upward at screen open", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  for (const transition of ["fade", "up"]) {
    it(`${transition}: the other slides leave at once at open; only a later change moves`, () => {
      const ui = deckFor({ mode: "slides", transition, transition_s: 0.5, autoplay_s: 2 });
      ui.enter();
      vi.advanceTimersByTime(0);
      // Rule: a deck holding still has no change motion.
      expect(ui.css()).toMatch(/\[data-lg-slide-still\]>\[data-lg-slide\]\{transition:none\}/);
      expect(ui.track().getAttribute("data-lg-slide-change")).toBe(transition);
      const atOpen = ui.changes.splice(0);
      expect(atOpen.filter(change => change.hidden === "true").map(change => [change.slide, change.still]))
        .toEqual([["slide_2", true], ["slide_3", true]]);
      expect(ui.track().hasAttribute("data-lg-slide-still")).toBe(false);
      // The timed change to slide 2 uses the picked motion.
      vi.advanceTimersByTime(2000);
      expect(ui.changes.map(change => [change.slide, change.hidden, change.still]))
        .toEqual([["slide_1", "true", false], ["slide_2", "false", false]]);
    });
  }
});
