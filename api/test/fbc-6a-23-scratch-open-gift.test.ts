// L6a-23 (K6a-35, K6a-39): part-scratch › Style › "How it opens" (Scratch / Tap to
// flip / Tap to open) and › Animation › "Gift appears" (Pops / Fades in).
// Real save gate (validateSectionContent), real public config (toPublicComponent),
// real server markup (renderComponent) and the BUILT l3-scratch pack, driven in a
// mini DOM with a canvas stand-in the way test/dyn-g-t5-scratch.test.ts drives it.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Node = LeadgenComponentNode & { props: { dyn?: Fields } & Fields; children?: Node[] };

const text = (id: string, value: string): Node => ({ type: "TextBlock", question_id: id, props: { role: "body", text: value } });
const photo: Node = { type: "ImageBlock", question_id: "photo", props: { logoMediaId: "pictures/gift.jpg" } } as Node;
const stack = (children: Node[], dyn?: Fields): Node =>
  ({ type: "Stack", question_id: "card", children, props: { ...(dyn && { dyn }) } }) as Node;
const errors = (node: Node) => validateSectionContent({ components: [node] }).errors;
const gift = () => [text("gift", "75% discount"), text("code", "CODE75")];

// Not a dyn-*.test.ts file: switch the dynamic lanes on (test/setup-dyn-lanes.ts).
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
});

describe("K6a-35 / K6a-39 save gate and published config", () => {
  it("publishes Tap to flip, Tap to open, Pops and Fades in; Scratch publishes nothing", () => {
    for (const how of ["tap_flip", "tap_open"]) {
      const node = stack(gift(), { scratch: { cover: "success", how_opens: how } });
      expect(errors(node)).toEqual([]);
      expect(toPublicComponent(node).dyn).toEqual({ scratch: { cover: "success", how_opens: how } });
    }
    for (const appears of ["pops", "fades"]) {
      const node = stack(gift(), { scratch: { cover: "success", gift_appears: appears } });
      expect(errors(node)).toEqual([]);
      expect(toPublicComponent(node).dyn).toEqual({ scratch: { cover: "success", gift_appears: appears } });
    }
    const scratch = stack(gift(), { scratch: { cover: "success", how_opens: "scratch" } });
    expect(errors(scratch)).toEqual([]);
    expect(toPublicComponent(scratch).dyn).toEqual({ scratch: { cover: "success" } });
  });

  it("refuses values outside the lists with plain messages", () => {
    const bad = errors(stack(gift(), { scratch: { cover: "success", how_opens: "swipe", gift_appears: "bounces" } }));
    expect(bad.map(e => e.path)).toEqual([
      "components[0].props.dyn.scratch.how_opens", "components[0].props.dyn.scratch.gift_appears",
    ]);
    expect(bad.map(e => e.message)).toEqual([
      "Choose Scratch, Tap to flip or Tap to open for how it opens.",
      "Choose Pops or Fades in for how the gift appears.",
    ]);
    expect(errors(stack(gift(), { scratch: { cover: "success", how_opens: true } })).map(e => e.path))
      .toEqual(["components[0].props.dyn.scratch.how_opens"]);
    expect(toPublicComponent(stack(gift(), { scratch: { cover: "success", how_opens: "swipe" } })).dyn)
      .toEqual({ scratch: { cover: "success" } });
  });
});

// Real server markup in a small DOM; the canvas records its drawing calls.
function card(node: Node, reducedMotion = false) {
  const box = { width: 300, height: 400 };
  const document = miniDocument(`<html><head></head><body><section>${renderComponent(node, defaultFunnelDesign)}</section></body></html>`);
  const ops: unknown[][] = [];
  const ctx: Fields = {};
  for (const name of ["setTransform", "fillRect", "drawImage", "fillText", "beginPath", "moveTo", "lineTo", "stroke"]) {
    ctx[name] = (...args: unknown[]) => ops.push([name, ...args]);
  }
  ctx.measureText = (value: string) => ({ width: value.length * 10 });
  const drawn = new Proxy(ctx, {
    set(target, key: string, value) { ops.push(["set:" + key, value]); target[key] = value; return true; },
  });
  function wire(el: MiniNode) {
    Object.defineProperties(el, { parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null } });
    return Object.assign(el, {
      contains(other: MiniNode | null) {
        for (let at = other; at; at = at.parentNode) if (at === el) return true;
        return false;
      },
      getBoundingClientRect: () => ({ left: 10, top: 20, right: 10 + box.width, bottom: 20 + box.height, ...box }),
      getContext: () => (el.tagName === "CANVAS" ? drawn : null),
      setPointerCapture() {},
    });
  }
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const getComputedStyle = (el: MiniNode) => ({
    color: "rgb(62, 176, 115)", position: el.style.position || "static", fontSize: "16px", fontFamily: "Inter",
    transitionDuration: "0.4s", getPropertyValue: () => "",
  });
  const openPopup = vi.fn();
  const hooks: { decorateComponent?(c: unknown, el: MiniNode): void }[] = [];
  const sandbox = createContext({
    document, getComputedStyle, devicePixelRatio: 1, Math,
    matchMedia: (query: string) => ({ matches: reducedMotion && query === "(prefers-reduced-motion: reduce)" }),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    __LG_DYN__: { register: (_lane: string, h: (typeof hooks)[number]) => hooks.push(h), actions: { [ACTION_OPEN_POPUP]: openPopup } },
  });
  sandbox.window = sandbox;
  runInContext(LG_DYN_PACKS["l3-scratch"]!.js, sandbox);
  const host = document.querySelector('[data-question-id="card"]')!;
  for (const h of hooks) h.decorateComponent?.(toPublicComponent(node), host);
  const cover = () => host.querySelector("[data-lg-scratch-cover]")!;
  const revealed = () => cover().hasAttribute("data-lg-scratch-revealed");
  const tap = () => {
    cover().fire("pointerdown", { clientX: 160, clientY: 220, pointerId: 1 } as never);
    cover().fire("pointerup");
    cover().fire("click");
  };
  const parts = () => ["gift", "code"].map(id => host.querySelector(`[data-question-id="${id}"]`)!);
  const css = () => document.querySelectorAll("style").map(style => style.textContent).join("");
  return { host, ops, cover, revealed, tap, parts, css, openPopup, document };
}

describe("K6a-35 How it opens (built l3-scratch pack)", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("Tap to open reveals on the first tap and opens the pop-up once, after the fade", () => {
    const ui = card(stack(gift(), { scratch: { cover: "success", popup: "woohoo1", confetti: true, how_opens: "tap_open" } }));
    expect(ui.cover().getAttribute("role")).toBe("button");
    expect(ui.cover().getAttribute("aria-label")).toBe("Tap to reveal");
    ui.tap();
    expect(ui.revealed()).toBe(true);
    expect(ui.cover().style.opacity).toBe("0");
    // No scratch drawing.
    expect(ui.ops).not.toContainEqual(["set:globalCompositeOperation", "destination-out"]);
    expect(ui.document.body!.querySelector("[data-lg-confetti]")).not.toBeNull();
    expect(ui.openPopup).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(ui.openPopup).toHaveBeenCalledTimes(1);
    expect(ui.openPopup).toHaveBeenCalledWith({ section: "woohoo1", via: "scratch", stack: true });
    ui.tap();
    vi.advanceTimersByTime(2000);
    expect(ui.openPopup).toHaveBeenCalledTimes(1);
  });

  it("Tap to flip turns the card over on the first tap, then runs the reveal", () => {
    const ui = card(stack(gift(), { scratch: { cover: "success", popup: "woohoo1", how_opens: "tap_flip" } }));
    ui.tap();
    expect(ui.host.style.transform).toContain("rotateY(90deg)");
    expect(ui.host.style.transition).toContain("var(--lg-dyn-motion-ms,400ms)");
    expect(ui.ops).not.toContainEqual(["set:globalCompositeOperation", "destination-out"]);
    // A second tap while turning does nothing more.
    ui.tap();
    vi.advanceTimersByTime(400);
    // Half way the cover (front) is gone and the parts (back) turn into view.
    expect(ui.revealed()).toBe(true);
    expect(ui.cover().style.visibility).toBe("hidden");
    expect(ui.host.style.transform).toContain("rotateY(0deg)");
    vi.advanceTimersByTime(400);
    expect(ui.host.style.transform ?? "").toBe("");
    expect(ui.openPopup).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(ui.openPopup).toHaveBeenCalledTimes(1);
  });

  it("Enter opens a tap card too; the hand hint shows a tap, not a swipe", () => {
    const ui = card(stack(gift(), { scratch: { cover: "success", hint: true, how_opens: "tap_open", text: "Tap for your gift" } }));
    expect(ui.cover().getAttribute("aria-label")).toBe("Tap for your gift");
    expect(ui.host.querySelector("[data-lg-scratch-hint]")!.getAttribute("data-lg-scratch-hint")).toBe("tap");
    expect(ui.css()).toContain("[data-lg-scratch-hint=tap]{animation:lg-scratch-tap");
    expect(ui.css()).toContain("{[data-lg-scratch-hint=tap]{animation:none}}");
    ui.cover().fire("keydown", { key: "Enter" });
    expect(ui.revealed()).toBe(true);
    expect(ui.host.querySelector("[data-lg-scratch-hint]")).toBeNull();
  });

  it("absent and Scratch still need half scratched: a tap does not reveal", () => {
    for (const scratch of [{ cover: "success" }, { cover: "success", how_opens: "scratch" }]) {
      const ui = card(stack(gift(), { scratch: { ...scratch, popup: "woohoo1", hint: true } }));
      expect(ui.cover().getAttribute("aria-label")).toBe("Scratch to reveal");
      expect(ui.cover().style.cssText).toContain("touch-action:none");
      ui.tap();
      expect(ui.ops).toContainEqual(["set:globalCompositeOperation", "destination-out"]);
      expect(ui.revealed()).toBe(false);
      vi.advanceTimersByTime(2000);
      expect(ui.openPopup).not.toHaveBeenCalled();
      expect(ui.css()).not.toContain("lg-scratch-tap");
      ui.cover().fire("keydown", { key: "Enter" });
      expect(ui.revealed()).toBe(true);
      expect(ui.host.style.transform).toBeUndefined();
      for (const part of ui.parts()) expect(part.style.animation).toBeUndefined();
    }
  });

  it("reduced motion: Tap to flip swaps at once without turning, and the reveal still runs", () => {
    const ui = card(stack(gift(), { scratch: { cover: "success", popup: "woohoo1", how_opens: "tap_flip" } }), true);
    ui.tap();
    expect(ui.revealed()).toBe(true);
    expect(ui.cover().style.visibility).toBe("hidden");
    expect(ui.host.style.transform).toBeUndefined();
    vi.advanceTimersByTime(400);
    expect(ui.openPopup).toHaveBeenCalledTimes(1);
  });
});

describe("K6a-39 Gift appears (built l3-scratch pack)", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("Pops and Fades in animate the revealed parts once, timed with the cover leaving", () => {
    for (const [appears, name] of [["pops", "lg-scratch-pop"], ["fades", "lg-scratch-fade"]]) {
      const ui = card(stack([photo, ...gift()], { scratch: { cover: "success", how_opens: "tap_open", gift_appears: appears } }));
      for (const part of ui.parts()) expect(part.style.animation).toBeUndefined();
      ui.tap();
      for (const part of ui.parts()) expect(part.style.animation).toBe(`${name} var(--lg-dyn-motion-ms,400ms) ease-out both`);
      expect(ui.css()).toContain(`@keyframes ${name}{`);
      // Only the container's own parts, not the container.
      expect(ui.host.style.animation).toBeUndefined();
    }
  });

  it("works with scratching too and is skipped with reduced motion", () => {
    const scratched = card(stack(gift(), { scratch: { cover: "success", gift_appears: "pops" } }));
    scratched.cover().fire("keydown", { key: " " });
    expect(scratched.parts()[0]!.style.animation).toContain("lg-scratch-pop");
    const reduced = card(stack(gift(), { scratch: { cover: "success", gift_appears: "pops" } }), true);
    reduced.cover().fire("keydown", { key: "Enter" });
    expect(reduced.revealed()).toBe(true);
    for (const part of reduced.parts()) expect(part.style.animation).toBeUndefined();
  });
});
