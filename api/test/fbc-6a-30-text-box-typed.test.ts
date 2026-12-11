// L6a-30 (K6a-05, K6a-06, K6a-07): part-text › Style › "Background" (None / Soft box
// in a theme colour) with its "Shape" (Box / Pill), and › Animation › "Words appear"
// (All at once / Typed out). Real save gate, real public config, real renderer, and
// the real l3 part hooks in a mini DOM with fake frames (as dyn-l3-count-up drives them).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
type Fields = Record<string, unknown>;
const text = (dyn?: Fields): LeadgenComponentNode => ({
  type: "TextBlock", question_id: "intro", props: { role: "body", text: "Your plan is ready today", ...(dyn && { dyn }) },
}) as LeadgenComponentNode;
const errors = (node: LeadgenComponentNode) => validateSectionContent({ components: [node] }).errors
  .map(e => e.path.replace("components[0].props.dyn.", ""));
// C-11 (P06 H4): the soft box takes the enclosing Card colour's tint through --lg-text-box-tint / -base; outside a
// coloured Card those fall back to Brand over the card background (the same computed colour as before).
const tint = "color-mix(in srgb,var(--lg-text-box-tint,var(--lg-dyn-role-brand_primary,transparent)) 8%,var(--lg-text-box-base,var(--lg-dyn-role-card_background,#fff)))";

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
});

describe("K6a-05 / K6a-06 Soft box in a theme colour", () => {
  it("draws the Card colour tint box, Box or Pill, on the server", () => {
    const box = text({ text_look: { background: "soft_box_theme_colour" } });
    expect(errors(box)).toEqual([]);
    expect(toPublicComponent(box).dyn).toEqual({ text_look: { background: "soft_box_theme_colour" } });
    expect(renderComponent(box, design)).toContain(
      `style="background:${tint};border-radius:var(--lg-radius-md);padding:var(--lg-space-sm) var(--lg-space-md)"`);
    const pill = text({ text_look: { background: "soft_box_theme_colour", box_shape: "pill" } });
    expect(errors(pill)).toEqual([]);
    expect(toPublicComponent(pill).dyn).toEqual({ text_look: { background: "soft_box_theme_colour", box_shape: "pill" } });
    expect(renderComponent(pill, design)).toContain("border-radius:var(--lg-radius-full)");
    const shaped = text({ text_look: { background: "soft_box_theme_colour", box_shape: "box" } });
    expect(renderComponent(shaped, design)).toBe(renderComponent(box, design));
  });

  it("None and absent are the renderer's own output; bad values and a shape alone are refused", () => {
    expect(renderComponent(text({ text_look: { background: "none" } }), design)).toBe(renderComponent(text(), design));
    expect(errors(text({ text_look: { background: "none" } }))).toEqual([]);
    expect(errors(text({ text_look: { background: "#fff" } }))).toEqual(["text_look.background"]);
    const alone = validateSectionContent({ components: [text({ text_look: { box_shape: "pill" } })] }).errors;
    expect(alone.map(e => e.message)).toEqual(["Choose Soft box in a theme colour before its shape."]);
    expect(errors(text({ text_look: { background: "soft_box_theme_colour", box_shape: "circle" } }))).toEqual(["text_look.box_shape"]);
    // Headline looks stay off the Text part.
    expect(errors(text({ text_look: { look: "band" } }))).toEqual(["text_look.look"]);
  });
});

describe("K6a-07 Words appear: save gate and pack", () => {
  it("publishes Typed out only and loads the l3 pack for it", () => {
    const typed = text({ text_motion: { words_appear: "typed_out" } });
    expect(errors(typed)).toEqual([]);
    expect(toPublicComponent(typed).dyn).toEqual({ text_motion: { words_appear: "typed_out" } });
    const config = { sections: [{ components: [toPublicComponent(typed)] }] } as unknown as Parameters<typeof packsFor>[0];
    expect(packsFor(config).first).toContain("l3");
    expect(errors(text({ text_motion: { words_appear: "all_once" } }))).toEqual([]);
    expect(toPublicComponent(text({ text_motion: { words_appear: "all_once" } })).dyn).toBeUndefined();
    expect(errors(text({ text_motion: { words_appear: "letters" } }))).toEqual(["text_motion.words_appear"]);
    const headline = { ...text({ text_motion: { words_appear: "typed_out" } }), type: "QuestionHeadline" } as LeadgenComponentNode;
    expect(errors(headline)).toContain("text_motion");
  });
});

type Hooks = {
  decorateComponent?(component: object, el: MiniNode): void;
  screenEnter?(index: number, section: object, root: MiniNode): void;
  screenLeave?(index: number, section: object): void;
};

async function visitor(words: Fields | undefined, reduce = false) {
  const { partHooks } = await vi.importActual<{ partHooks: Hooks[] }>("../src/public/leadgen/dynamic/l3/client/parts");
  const doc = miniDocument(`<html><body>${renderComponent(text(words && { text_motion: words }), design)}</body></html>`);
  const el = Object.assign(doc.querySelector("p")!, { dataset: {} as Record<string, string> });
  // Text nodes and the few node methods the browser code uses.
  const wire = (node: MiniNode) => {
    if (node.nodeType === 3 && !Object.hasOwn(node, "data")) {
      Object.defineProperty(node, "data", { get: () => node.text, set: (value: string) => { node.text = value; } });
    }
    Object.defineProperty(node, "nextSibling", { configurable: true, get: () => {
      const siblings = node.parentNode?.childNodes ?? [];
      return siblings[siblings.indexOf(node) + 1] ?? null;
    } });
    return Object.assign(node, {
      insertBefore(child: MiniNode, reference: MiniNode | null) {
        child.parentNode?.removeChild(child);
        const at = reference ? node.childNodes.indexOf(reference) : node.childNodes.length;
        node.childNodes.splice(at, 0, child);
        child.parentNode = node;
        return child;
      },
    });
  };
  const all = (root: MiniNode): MiniNode[] => [root, ...root.childNodes.flatMap(all)];
  all(el).forEach(wire);
  const create = doc.createElement;
  doc.createElement = tag => wire(create(tag));
  vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  vi.stubGlobal("document", { ...doc, createElement: doc.createElement, createTreeWalker(root: MiniNode) {
    const nodes = all(root).filter(node => node.nodeType === 3).values();
    return { nextNode: () => nodes.next().value ?? null };
  } });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query === "(prefers-reduced-motion: reduce)" }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  let now = 0;
  let id = 0;
  const frames = new Map<number, (time: number) => void>();
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("requestAnimationFrame", (draw: (time: number) => void) => { frames.set(++id, draw); return id; });
  vi.stubGlobal("cancelAnimationFrame", (key: number) => frames.delete(key));
  for (const hooks of partHooks) hooks.decorateComponent?.(toPublicComponent(text(words && { text_motion: words })), el);
  // The screen is the page body holding the part.
  const screen = Object.assign(doc.querySelector("body")!, {
    contains(part: MiniNode) {
      for (let at: MiniNode | null = part; at; at = at.parentNode) if (at === screen) return true;
      return false;
    },
  });
  const shown = () => el.childNodes.filter(node => node.nodeType === 3).map(node => node.text).join("");
  return {
    el, frames, shown,
    // The full text stays in the page (the rest is drawn invisibly) for screen readers.
    full: () => el.textContent,
    rest: () => el.querySelector("[data-lg-typed-rest]"),
    enter: () => { for (const hooks of partHooks) hooks.screenEnter?.(0, {}, screen); },
    leave: () => { for (const hooks of partHooks) hooks.screenLeave?.(0, {}); },
    motionStart: () => el.fire(EVENT_PART_ENTER),
    frame(time: number) {
      now = time;
      for (const [key, draw] of [...frames]) if (frames.delete(key)) draw(time);
    },
  };
}

describe("K6a-07 Typed out on the page (real l3 part hooks)", () => {
  it("types the words one by one, keeps the full text in the page and ends with the exact original", async () => {
    const ui = await visitor({ words_appear: "typed_out" });
    ui.enter();
    ui.frame(0);
    expect(ui.shown()).toBe("Your");
    expect(ui.full()).toBe("Your plan is ready today");
    expect(ui.rest()!.style.opacity).toBe("0");
    ui.frame(180);
    expect(ui.shown()).toBe("Your plan is");
    expect(ui.full()).toBe("Your plan is ready today");
    ui.frame(360);
    expect(ui.shown()).toBe("Your plan is ready today");
    expect(ui.rest()).toBeNull();
    expect(ui.el.dataset.lgTyped).toBe("done");
    expect(ui.frames.size).toBe(0);
  });

  it("waits for the part's appear motion, restores the full text on leave and types again next visit", async () => {
    const ui = await visitor({ words_appear: "typed_out" });
    ui.el.dataset.lgMotion = "pending";
    ui.enter();
    ui.frame(0);
    expect(ui.shown()).toBe("Your plan is ready today");
    delete ui.el.dataset.lgMotion;
    ui.motionStart();
    expect(ui.shown()).toBe("Your");
    ui.frame(100);
    expect(ui.shown()).toBe("Your plan");
    ui.leave();
    expect(ui.shown()).toBe("Your plan is ready today");
    expect(ui.rest()).toBeNull();
    expect(ui.frames.size).toBe(0);
    ui.enter();
    ui.frame(1000);
    expect(ui.shown()).toBe("Your");
    ui.leave();
  });

  it("shows all words at once with reduced motion and without the setting", async () => {
    for (const [words, reduce] of [[{ words_appear: "typed_out" }, true], [undefined, false]] as const) {
      const ui = await visitor(words, reduce);
      ui.enter();
      ui.frame(0);
      expect(ui.shown()).toBe("Your plan is ready today");
      expect(ui.rest()).toBeNull();
      expect(ui.el.dataset.lgTyped).toBe(words ? "done" : undefined);
      ui.leave();
    }
  });
});
