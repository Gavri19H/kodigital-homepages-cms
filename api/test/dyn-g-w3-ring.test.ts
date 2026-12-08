// W3 item 2: the ring Visual can show an emoji or a picture in the centre
// above the number and a small word under it (live screen 03: walker emoji,
// counting number, "STEPS"; vendor/aaron-v3/components/steps/GoalsIntroStep.tsx:52-58).
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const walker = "\u{1F6B6}";
const photo = "2026/12/08/walker.png";

function ring(centre?: Record<string, unknown>): VisualProps {
  return {
    ...defaultVisualProps("ring"), end: { num: 7500 }, max: { num: 7500 },
    fill: { mode: "value", seconds: 1, show: "number" },
    ...(centre && { ring: centre }),
  } as VisualProps;
}

describe("ring centre settings", () => {
  it("saves and publishes an emoji or a picture and a word", () => {
    for (const centre of [{ emoji: walker, word: "STEPS" }, { picture: photo, word: "{{v:w}}" }, { word: "STEPS" }]) {
      expect(validateVisualProps(ring(centre)), JSON.stringify(centre)).toEqual([]);
      expect(projectVisualProps(ring(centre)).ring).toEqual(centre);
    }
  });

  it("keeps a ring without centre settings unchanged", () => {
    expect(defaultVisualProps("ring")).not.toHaveProperty("ring");
    expect(projectVisualProps(ring())).not.toHaveProperty("ring");
  });

  it("refuses both an emoji and a picture, a long word and a typed web address", () => {
    const paths = (centre: Record<string, unknown>) => validateVisualProps(ring(centre)).map(issue => issue.path);
    expect(paths({ emoji: walker, picture: photo })).toEqual(["props.ring"]);
    expect(paths({ word: "x".repeat(25) })).toEqual(["props.ring.word"]);
    expect(paths({ emoji: "x".repeat(17) })).toEqual(["props.ring.emoji"]);
    expect(paths({ picture: "https://example.com/a.png" })).toEqual(["props.ring.picture"]);
    expect(paths({ shape: "star" })).toEqual(["props.ring.shape"]);
  });
});

// --- the built visitor packs --------------------------------------------------

type Hooks = {
  boot(engine: { config: { sections: unknown[] } }): void;
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, el: MiniNode): void;
};

function draw(props: VisualProps) {
  const doc = miniDocument(`<html><body><section data-lg-section-id="s1"><div data-lg-dyn="Visual" data-lg-dyn-id="p1">${
    visualDef.renderServer!({ props })}</div></section></body></html>`);
  let hooks!: Hooks;
  const register = (lane: string, installed: Hooks) => { if (lane === "l6") hooks = installed; };
  const computed = (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style?.[key] ?? "" });
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => undefined, emit: () => {} }, addEventListener: () => {} },
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: true }), performance: { now: () => 0 },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, setTimeout, clearTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  hooks.boot({ config: { sections: [] } });
  const screen = doc.querySelector("section")!;
  const host = doc.querySelector("[data-lg-dyn]")!;
  Object.assign(host, { dispatchEvent: () => true });
  const visual = host.querySelector(".lg-dyn-visual")!;
  Object.assign(visual.style, computed(visual));
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "p1", props }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "s1" }, screen);
  vi.runAllTimers();
  return host.querySelector(".lg-dyn-visual")!;
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("the visitor's ring", () => {
  it("draws the emoji above the counting number and the word under it", () => {
    const root = draw(ring({ emoji: walker, word: "STEPS" }));
    const icon = root.querySelector("[data-lg-ring-icon]")!;
    const word = root.querySelector("[data-lg-ring-word]")!;
    const count = root.querySelector("[data-lg-dyn-count]")!;
    expect(icon.textContent).toBe(walker);
    expect(word.textContent).toBe("STEPS");
    expect(count.textContent).toBe("7,500");
    expect([icon.style.gridArea, count.style.gridArea, word.style.gridArea]).toEqual(["2 / 1", "3 / 1", "4 / 1"]);
    expect(root.style.gridTemplateRows).toBe("1fr auto auto auto 1fr");
    expect(root.querySelector("svg")!.getAttribute("style")).toBe("grid-area:1 / 1 / 6;max-width:100%;height:auto");
    // Theme colours only: the word takes the theme's muted text role.
    expect(word.style.color).toBe("var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,currentColor))");
    expect(icon.getAttribute("aria-hidden")).toBe("true");
  });

  it("draws a picked picture from the media library in the centre", () => {
    const root = draw(ring({ picture: photo }));
    const img = root.querySelector("img[data-lg-ring-icon]")!;
    expect(img.getAttribute("src")).toBe("/media/" + photo);
    expect(img.getAttribute("alt")).toBe("");
    expect(root.querySelector("[data-lg-ring-word]")).toBeNull();
  });

  it("leaves a ring without centre settings as it was", () => {
    const root = draw(ring());
    expect(root.querySelector("[data-lg-ring-icon]")).toBeNull();
    expect(root.querySelector("[data-lg-ring-word]")).toBeNull();
    expect(root.style.gridTemplateRows ?? "").toBe("");
    expect(root.querySelector("[data-lg-dyn-count]")!.style.gridArea).toBe("1 / 1");
    expect(root.querySelector("svg")!.getAttribute("style")).toBe("grid-area:1 / 1;max-width:100%;height:auto");
  });
});
