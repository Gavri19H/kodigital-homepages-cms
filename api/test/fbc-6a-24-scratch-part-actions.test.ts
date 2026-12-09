// L6a-24 (K6a-42): part-scratch › Action › "When revealed": Turn on the Continue
// button / Apply a price list / Go to a chosen screen, beside today's "Open a pop-up"
// (`popup`). Real save gate, real public config, real server markup, the BUILT
// l3-scratch pack and the BUILT l4-timing pack (today's "When a visual finishes →
// Turn on Continue") together in a mini DOM. The price-list handler is lane 9a's:
// a stand-in records what the card asks for.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ACTION_APPLY_PRICE_LIST, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Node = LeadgenComponentNode & { props: { dyn?: Fields } & Fields; children?: Node[] };

const text = (id: string, value: string): Node => ({ type: "TextBlock", question_id: id, props: { role: "body", text: value } });
const stack = (dyn?: Fields): Node =>
  ({ type: "Stack", question_id: "card", children: [text("gift", "75% discount")], props: { ...(dyn && { dyn }) } }) as Node;
const scratch = (more: Fields) => stack({ scratch: { cover: "success", ...more } });
const errors = (node: Node) => validateSectionContent({ components: [node] }).errors;
const paths = (node: Node) => errors(node).map(e => e.path.replace("components[0].props.dyn.scratch.", ""));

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

describe("K6a-42 save gate and published config", () => {
  it("publishes the picked actions in run order beside today's pop-up", () => {
    const node = scratch({
      popup: "woohoo1",
      on_reveal: [{ do: "go_to", screen: "plan" }, { do: "price_list", list: "discount75" }, { do: "continue" }],
    });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ scratch: {
      cover: "success", popup: "woohoo1",
      on_reveal: [{ do: "continue" }, { do: "price_list", list: "discount75" }, { do: "go_to", screen: "plan" }],
    } });
  });

  it("takes one button action as stored by a single pick", () => {
    const node = scratch({ on_reveal: { do: "price_list", list: "discount75", then_screen: "plan" } });
    expect(errors(node)).toEqual([]);
    expect(toPublicComponent(node).dyn).toEqual({ scratch: {
      cover: "success", on_reveal: [{ do: "price_list", list: "discount75", then_screen: "plan" }],
    } });
    expect(toPublicComponent(scratch({ on_reveal: [] })).dyn).toEqual({ scratch: { cover: "success" } });
  });

  it("refuses a missing price list or screen, other actions, repeats and stray fields", () => {
    expect(paths(scratch({ on_reveal: { do: "price_list" } }))).toEqual(["on_reveal.list"]);
    expect(errors(scratch({ on_reveal: { do: "price_list" } }))[0]!.message).toBe("Choose a price list to apply when it is revealed.");
    expect(paths(scratch({ on_reveal: [{ do: "continue" }, { do: "go_to", screen: "a b" }] }))).toEqual(["on_reveal[1].screen"]);
    expect(errors(scratch({ on_reveal: { do: "go_to" } }))[0]!.message).toBe("Choose a screen to go to when it is revealed.");
    expect(paths(scratch({ on_reveal: { do: "link", links: { other: "/x" } } }))).toEqual(["on_reveal.do"]);
    expect(paths(scratch({ on_reveal: [{ do: "continue" }, { do: "continue" }] }))).toEqual(["on_reveal[1].do"]);
    expect(paths(scratch({ on_reveal: { do: "continue", screen: "plan" } }))).toEqual(["on_reveal.screen"]);
    expect(paths(scratch({ on_reveal: [{ do: "go_to", screen: "plan" }, { do: "price_list", list: "l", then_screen: "x" }] })))
      .toEqual(["on_reveal[1].then_screen"]);
    expect(paths(scratch({ on_reveal: "continue" }))).toEqual(["on_reveal"]);
    // A refused action is never published.
    expect(toPublicComponent(scratch({ on_reveal: [{ do: "continue" }, { do: "price_list" }] })).dyn)
      .toEqual({ scratch: { cover: "success", on_reveal: [{ do: "continue" }] } });
  });
});

type Hooks = {
  boot?(api: unknown): void; decorateComponent?(c: unknown, el: MiniNode): void;
  screenEnter?(i: number, s: object, el: MiniNode): void;
};

// Screen 0 holds the card (and, when asked, a Visual still running) and a Continue;
// screen 1 is "plan"; "pop" is a pop-up section.
function page(node: Node, timing: unknown, withVisual = true) {
  const visual = withVisual ? '<div data-lg-dyn="Visual" data-lg-dyn-id="bars"></div>' : "";
  const document = miniDocument(`<html><head></head><body><main>
    <section data-lg-section data-lg-section-id="start" data-lg-index="0">${visual}${renderComponent(node, defaultFunnelDesign)}
      <button data-lg-continue>Continue</button></section>
    <section data-lg-section data-lg-section-id="plan" data-lg-index="1" hidden><button data-lg-continue>Continue</button></section>
  </main></body></html>`);
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  function wire(el: MiniNode) {
    Object.defineProperties(el, { parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null } });
    return Object.assign(el, {
      contains(other: MiniNode | null) {
        for (let at = other; at; at = at.parentNode) if (at === el) return true;
        return false;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 300, bottom: 400, width: 300, height: 400 }),
      getContext: () => (el.tagName === "CANVAS" ? new Proxy({}, { get: (_t, key) => key === "measureText" ? () => ({ width: 1 }) : () => {} }) : null),
      setPointerCapture() {},
      // A bubbling event from a part reaches the window with the part as its target.
      dispatchEvent(event: { type: string; bubbles?: boolean; detail?: unknown }) {
        if (event.bubbles) for (const fn of listeners[event.type] ?? []) fn({ type: event.type, detail: event.detail, target: el });
        return true;
      },
    });
  }
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const getComputedStyle = (el: MiniNode) => ({
    color: "rgb(0, 0, 0)", position: el.style.position || "static", fontSize: "16px", fontFamily: "Inter",
    transitionDuration: "0.4s", getPropertyValue: () => "",
  });
  const calls: unknown[][] = [];
  const openPopup = vi.fn((arg: unknown) => calls.push(["popup", arg]));
  const applyPriceList = vi.fn((arg: unknown) => calls.push(["price_list", arg]));
  const hooks: Hooks[] = [];
  const sections = [
    { section_public_id: "start", continue_timing: timing }, { section_public_id: "plan" },
    { section_public_id: "pop", display_mode: "popup" },
  ];
  let current = 0;
  const goTo = vi.fn((index: number) => { calls.push(["go_to", index]); current = index; });
  const engine = { config: { sections }, answers: () => ({}), goTo, next: vi.fn(), current: () => current, sectionEl: () => null };
  const sandbox = createContext({
    document, getComputedStyle, devicePixelRatio: 1, Math, CustomEvent, CSS: { escape: String },
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: number) => clearTimeout(id),
    addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] ??= []).push(fn),
    __LG_DYN__: {
      register: (_lane: string, h: Hooks) => hooks.push(h),
      actions: { [ACTION_OPEN_POPUP]: openPopup, [ACTION_APPLY_PRICE_LIST]: applyPriceList },
    },
  });
  sandbox.window = sandbox;
  runInContext(LG_DYN_PACKS["l4-timing"]!.js, sandbox);
  runInContext(LG_DYN_PACKS["l3-scratch"]!.js, sandbox);
  for (const h of hooks) h.boot?.(engine);
  const screen = document.querySelector('[data-lg-index="0"]')!;
  const host = screen.querySelector('[data-question-id="card"]')!;
  for (const h of hooks) h.decorateComponent?.(toPublicComponent(node), host);
  for (const h of hooks) h.screenEnter?.(0, sections[0]!, screen);
  const continueButton = screen.querySelector("[data-lg-continue]")!;
  const cover = () => host.querySelector("[data-lg-scratch-cover]")!;
  const reveal = () => cover().fire("keydown", { key: "Enter" });
  return { host, continueButton, reveal, openPopup, applyPriceList, goTo, calls };
}

const unlock = { mode: "visual", after: "unlock" };

describe("K6a-42 on the page (built l3-scratch + l4-timing packs)", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("Turn on Continue releases a Continue held by 'When a visual finishes → Turn on Continue' only after the reveal", () => {
    const ui = page(scratch({ on_reveal: { do: "continue" } }), unlock);
    expect(ui.continueButton.getAttribute("aria-disabled")).toBe("true");
    expect(ui.host.hasAttribute("data-lg-scratch-continue")).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(ui.continueButton.getAttribute("aria-disabled")).toBe("true");
    ui.reveal();
    // The cover fades first.
    expect(ui.continueButton.getAttribute("aria-disabled")).toBe("true");
    vi.advanceTimersByTime(400);
    expect(ui.continueButton.hasAttribute("aria-disabled")).toBe(false);
    expect(ui.continueButton.hasAttribute("data-l2-wait")).toBe(false);
    expect(ui.host.hasAttribute("data-lg-scratch-continue")).toBe(false);
    expect(ui.goTo).not.toHaveBeenCalled();
  });

  it("a card with only today's fields sends no visual-finished: Continue stays held", () => {
    const ui = page(scratch({ popup: "woohoo1" }), unlock);
    expect(ui.host.hasAttribute("data-lg-scratch-continue")).toBe(false);
    ui.reveal();
    vi.advanceTimersByTime(1000);
    expect(ui.continueButton.getAttribute("aria-disabled")).toBe("true");
    expect(ui.calls).toEqual([["popup", { section: "woohoo1", via: "scratch", stack: true }]]);
    expect(ui.applyPriceList).not.toHaveBeenCalled();
    expect(ui.goTo).not.toHaveBeenCalled();
  });

  it("runs Continue, the price list, the pop-up and the screen in that order, once, after the fade", () => {
    const ui = page(scratch({
      popup: "woohoo1", on_reveal: [{ do: "go_to", screen: "plan" }, { do: "price_list", list: "discount75" }, { do: "continue" }],
    }), unlock);
    ui.reveal();
    expect(ui.calls).toEqual([]);
    vi.advanceTimersByTime(400);
    expect(ui.continueButton.hasAttribute("aria-disabled")).toBe(false);
    expect(ui.calls).toEqual([
      ["price_list", { list: "discount75" }],
      ["popup", { section: "woohoo1", via: "scratch", stack: true }],
      ["go_to", 1],
    ]);
    ui.reveal();
    vi.advanceTimersByTime(2000);
    expect(ui.calls).toHaveLength(3);
  });

  it("Apply a price list then go to a screen (one button action); a pop-up section or this screen is never a destination", () => {
    const ui = page(scratch({ on_reveal: { do: "price_list", list: "discount75", then_screen: "plan" } }), null, false);
    ui.reveal();
    vi.advanceTimersByTime(400);
    expect(ui.calls).toEqual([["price_list", { list: "discount75" }], ["go_to", 1]]);
    for (const screen of ["pop", "start", "missing"]) {
      const other = page(scratch({ on_reveal: { do: "go_to", screen } }), null, false);
      other.reveal();
      vi.advanceTimersByTime(400);
      expect(other.goTo).not.toHaveBeenCalled();
    }
  });
});
