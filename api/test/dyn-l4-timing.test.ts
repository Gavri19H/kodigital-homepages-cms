import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { field } from "../src/public/leadgen/dynamic/l4/continue-timing";
import { parseTiming, TIMER_DEFAULT_SECONDS } from "../src/public/leadgen/dynamic/l4/shared/timing-plan";
import { L4_KEYS, type ContinueTiming } from "../src/public/leadgen/dynamic/l4/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynContinueTimingValidators } from "../src/public/leadgen/dynamic/registry";
import { EVENT_SLIDES_FINISHED, EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode } from "./helpers/mini-dom";

describe("section timing settings", () => {
  it("uses a seven-second default and leaves direct storage to the foundation", () => {
    expect(TIMER_DEFAULT_SECONDS).toBe(7);
    expect(field).toMatchObject({ lane: "l4", key: L4_KEYS.timing, packs: ["l4-timing"] });
    expect(dynContinueTimingValidators().some(validator => validator.lane === "l4")).toBe(false);
  });

  const valid: [string, unknown, ContinueTiming][] = [
    ["an explicit fill", { mode: "timer", seconds: 2, fill: true }, { mode: "timer", seconds: 2, fill: true }],
    ["an omitted fill", { mode: "timer", seconds: 8.8 }, { mode: "timer", seconds: 8.8, fill: true }],
    ["the minimum without a fill", { mode: "timer", seconds: 0.5, fill: false }, { mode: "timer", seconds: 0.5, fill: false }],
    ["the maximum", { mode: "timer", seconds: 120 }, { mode: "timer", seconds: 120, fill: true }],
    ["a visual", { mode: "visual" }, { mode: "visual" }],
    ["slides", { mode: "slides" }, { mode: "slides" }],
  ];
  it.each(valid)("parses, validates and publishes %s", (_name, input, expected) => {
    expect(parseTiming(input)).toEqual(expected);
    expect(field.validate(input)).toEqual([]);
    expect(field.project(input)).toEqual(expected);
  });

  const invalid: [string, unknown, "seconds" | "mode"][] = [
    ["0.4 seconds", { mode: "timer", seconds: 0.4 }, "seconds"],
    ["121 seconds", { mode: "timer", seconds: 121 }, "seconds"],
    ["NaN", { mode: "timer", seconds: NaN }, "seconds"],
    ["infinity", { mode: "timer", seconds: Infinity }, "seconds"],
    ["two decimal places", { mode: "timer", seconds: 0.55 }, "seconds"],
    ["a numeric string", { mode: "timer", seconds: "7" }, "seconds"],
    ["a missing duration", { mode: "timer" }, "seconds"],
    ["a non-boolean fill", { mode: "timer", seconds: 7, fill: 0 }, "mode"],
    ["an explicit undefined fill", { mode: "timer", seconds: 7, fill: undefined }, "mode"],
    ["an extra timer field", { mode: "timer", seconds: 7, delay: 5 }, "mode"],
    ["an extra visual field", { mode: "visual", fill: false }, "mode"],
    ["an extra slides field", { mode: "slides", seconds: 8.8 }, "mode"],
    ["an unknown mode", { mode: "soon" }, "mode"],
    ["a legacy tap setting", { mode: "button" }, "mode"],
    ["a legacy last-answer setting", { mode: "auto_advance" }, "mode"],
    ["a missing mode", { seconds: 0 }, "mode"],
    ["null", null, "mode"],
    ["a string", "timer", "mode"],
    ["an array", [{ mode: "slides" }], "mode"],
  ];
  it.each(invalid)("rejects %s in the parser and the section field", (_name, input, path) => {
    expect(parseTiming(input)).toBeNull();
    expect(field.validate(input)).toContainEqual(expect.objectContaining({ path, message: expect.stringMatching(/\S/) }));
    expect(field.project(input)).toBeUndefined();
  });
});

interface Section {
  section_public_id: string;
  continue_timing?: unknown;
}

interface PackHooks {
  boot(engine: unknown): void;
  screenEnter(index: number, section: Section, el: MiniNode): void;
  screenLeave(index: number, section: Section): void;
  beforeNext?(index: number): boolean | undefined;
}

class ScreenElement extends MiniNode {
  constructor(tag: string, nodeType = 1) {
    super(tag, nodeType);
    Object.assign(this.style, { setProperty: (name: string, value: string) => { this.style[name] = value; } });
  }

  get parentElement() {
    return this.parentNode?.nodeType === 1 ? this.parentNode : null;
  }

  getClientRects() {
    return this.closest("[hidden]") ? [] : [this.getBoundingClientRect()];
  }
}

function mount(first: unknown, second?: unknown, reducedMotion = false) {
  const sections: Section[] = [
    { section_public_id: "A", continue_timing: first },
    { section_public_id: "B", continue_timing: second },
  ];
  const main = new ScreenElement("main");
  const screens = sections.map(section => {
    const el = new ScreenElement("section");
    el.setAttribute("data-lg-section", "");
    el.setAttribute("data-lg-section-id", section.section_public_id);
    main.appendChild(el);
    const button = new ScreenElement("button");
    button.setAttribute("data-lg-continue", "");
    el.appendChild(button);
    return { el, button };
  });
  const stylesheet = { id: "", textContent: "" };
  const document = {
    getElementById: () => null,
    createElement: (tag: string) => tag === "style" ? stylesheet : new ScreenElement(tag),
    head: { append: vi.fn() },
  };
  const register = vi.fn<(lane: string, hooks: PackHooks) => void>();
  const engine = {
    config: { sections },
    current: vi.fn(() => 0),
    next: vi.fn(),
    sectionEl: (index: number) => screens[index]?.el ?? null,
  };
  type HiddenChange = (records: { target: MiniNode; type: "attributes"; attributeName: "hidden" }[]) => void;
  const observers = new Map<MiniNode, HiddenChange>();
  class VisibilityObserver {
    private root?: MiniNode;
    constructor(private notify: HiddenChange) {}
    observe(root: MiniNode, options: { attributes?: boolean; subtree?: boolean; attributeFilter?: string[] }) {
      if (!options.attributes || !options.subtree || (options.attributeFilter && !options.attributeFilter.includes("hidden"))) return;
      this.root = root;
      observers.set(root, this.notify);
    }
    disconnect() {
      if (this.root) observers.delete(this.root);
    }
  }
  function setHidden(element: MiniNode, hidden: boolean) {
    element.hidden = hidden;
    const section = element.closest("[data-lg-section]");
    if (section) queueMicrotask(() => observers.get(section)?.([{ target: element, type: "attributes", attributeName: "hidden" }]));
  }
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: { register }, document, setTimeout, clearTimeout,
    performance, MutationObserver: VisibilityObserver,
    getComputedStyle: (element: MiniNode) => ({ visibility: "visible", ...element.style }),
    matchMedia: (query: string) => ({ matches: reducedMotion && query.includes("prefers-reduced-motion") }),
  });
  const listen = vi.spyOn(window, "addEventListener");
  runInNewContext(LG_DYN_PACKS["l4-timing"]!.js, {
    ...window, window, Node: MiniNode, Element: ScreenElement, HTMLElement: ScreenElement, queueMicrotask,
  });
  const hooks = register.mock.calls[0]![1];
  hooks.boot(engine);

  function enter(index: number) {
    engine.current.mockReturnValue(index);
    const screen = screens[index]!.el;
    hooks.screenEnter(index, sections[index]!, screen);
    screen.hidden = false; // render.toggleHidden calls lgShow before removing hidden.
  }
  function leave(index: number) {
    hooks.screenLeave(index, sections[index]!);
    screens[index]!.el.hidden = true;
  }
  function finish(type: string, origin?: MiniNode, section?: string) {
    const detail = section === undefined ? { part: "part" } : { part: "part", section };
    const event = new CustomEvent(type, { detail, bubbles: true });
    // A browser window receives the original part as the target of a bubbled event.
    if (origin) Object.defineProperty(event, "target", { value: origin });
    window.dispatchEvent(event);
  }
  return { a: screens[0]!, b: screens[1]!, engine, enter, leave, finish, hooks, listen, setHidden, stylesheet };
}

const timer = { mode: "timer", seconds: 2 };
const fillSelector = "[data-l4-fill]";
const completions = [
  ["visual", EVENT_VISUAL_FINISHED, EVENT_SLIDES_FINISHED],
  ["slides", EVENT_SLIDES_FINISHED, EVENT_VISUAL_FINISHED],
] as const;

describe("visitor timing in the built L4 pack", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("adds the fill after reveal and advances once at two seconds", async () => {
    const { a, b, engine, enter, leave, stylesheet } = mount(timer);
    a.el.hidden = true;
    const hidden = new ScreenElement("button");
    hidden.setAttribute("data-lg-continue", "");
    a.el.appendChild(hidden);
    const revealed = new ScreenElement("button");
    revealed.setAttribute("data-lg-continue", "");
    revealed.hidden = true;
    a.el.appendChild(revealed);
    enter(0);
    hidden.hidden = true; // The engine applies Continue visibility after showing the section.
    revealed.hidden = false;
    await vi.advanceTimersByTimeAsync(0);
    const fills = a.button.querySelectorAll(fillSelector);
    expect(fills).toHaveLength(1);
    expect(fills[0]!.getAttribute("aria-hidden")).toBe("true");
    const durationProperty = /width\s+var\((--[\w-]+)\)\s+linear/.exec(stylesheet.textContent);
    expect(durationProperty).not.toBeNull();
    expect(fills[0]!.style[durationProperty![1]!]).toBe("2s");
    expect(hidden.querySelector(fillSelector)).toBeNull();
    expect(revealed.querySelectorAll(fillSelector)).toHaveLength(1);
    expect(b.el.querySelector(fillSelector)).toBeNull();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(engine.next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.next).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(engine.next).toHaveBeenCalledTimes(1);
    leave(0);
    expect(a.button.querySelector(fillSelector)).toBeNull();
    expect(revealed.querySelector(fillSelector)).toBeNull();
  });

  it("removes the fill and cancels the timeout on leave, then starts fresh on return", async () => {
    const { a, enter, leave, engine } = mount(timer);
    a.button.style.position = "sticky";
    a.button.style.overflow = "visible";
    enter(0);
    await vi.advanceTimersByTimeAsync(700);
    expect(a.button.querySelector(fillSelector)).toBeTruthy();
    leave(0);
    expect(a.button.querySelector(fillSelector)).toBeNull();
    expect(a.button.style.position).toBe("sticky");
    expect(a.button.style.overflow).toBe("visible");
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(engine.next).not.toHaveBeenCalled();
    enter(0);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(a.button.querySelectorAll(fillSelector)).toHaveLength(1);
    expect(engine.next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it("allows a visitor's Continue tap to skip the wait, including an asynchronous navigation", async () => {
    const { a, enter, engine, hooks } = mount(timer);
    const continued = vi.fn();
    // The real engine delegates the tap and calls beforeNext after validation.
    a.el.addEventListener("click", event => {
      if (event.target.closest("[data-lg-continue]") && hooks.beforeNext?.(0) !== false) continued();
    });
    enter(0);
    await vi.advanceTimersByTimeAsync(250);
    expect(a.button.click().defaultPrevented).toBe(false);
    expect(continued).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(engine.next).not.toHaveBeenCalled();
  });

  it("fills a newly visible Continue at the elapsed time and keeps the original deadline", async () => {
    const { a, engine, enter, setHidden } = mount(timer);
    a.button.hidden = true;
    enter(0);
    await vi.advanceTimersByTimeAsync(750);
    expect(a.button.querySelector(fillSelector)).toBeNull();
    setHidden(a.button, false);
    await vi.advanceTimersByTimeAsync(0);
    const fills = a.button.querySelectorAll(fillSelector);
    expect(fills).toHaveLength(1);
    expect(fills[0]!.style.transitionDelay).toBe("-750ms, 0ms");
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_249);
    expect(engine.next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it("runs a timer without a fill and ignores a timeout for a different current screen", async () => {
    const { a, enter, engine, leave } = mount({ ...timer, fill: false });
    enter(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(a.button.querySelector(fillSelector)).toBeNull();
    engine.current.mockReturnValue(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(engine.next).not.toHaveBeenCalled();
    leave(0);
    enter(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it("uses the button color and theme fade, and still advances with reduced motion", async () => {
    const { engine, enter, stylesheet } = mount(timer, undefined, true);
    expect(stylesheet.textContent).toMatch(/currentColor/i);
    expect(stylesheet.textContent).toMatch(/var\(--lg-dyn-motion-ms,\s*300ms\)/);
    expect(stylesheet.textContent).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*transition:\s*none/);
    enter(0);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(engine.next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it("leaves an unrecognized published setting to the engine", async () => {
    const { a, enter, engine, finish } = mount({ seconds: 0 });
    enter(0);
    finish(EVENT_VISUAL_FINISHED, a.button, "A");
    finish(EVENT_SLIDES_FINISHED, a.button);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(a.el.querySelector(fillSelector)).toBeNull();
    expect(engine.next).not.toHaveBeenCalled();
  });

  it.each(completions)("uses the explicit section first for %s and consumes only one completion", (mode, event, otherEvent) => {
    const { a, b, enter, engine, finish } = mount({ mode });
    enter(0);
    finish(otherEvent, a.button, "A");
    finish(event, undefined, "B");
    finish(event, a.button, "B");
    expect(engine.next).not.toHaveBeenCalled();
    finish(event, b.button, "A");
    finish(event, undefined, "A");
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it("makes one automatic attempt and lets the visitor retry after another lane releases a hold", () => {
    const { a, enter, engine, finish, hooks } = mount({ mode: "visual" });
    const accepted = vi.fn();
    let held = true;
    function continueFromEngine() {
      const timingResult = hooks.beforeNext?.(0);
      if (!held && timingResult !== false) accepted();
    }
    engine.next.mockImplementation(continueFromEngine);
    a.el.addEventListener("click", continueFromEngine);
    enter(0);
    finish(EVENT_VISUAL_FINISHED, a.button);
    expect(engine.next).toHaveBeenCalledTimes(1);
    expect(accepted).not.toHaveBeenCalled();
    held = false;
    finish(EVENT_VISUAL_FINISHED, a.button);
    a.button.click();
    expect(engine.next).toHaveBeenCalledTimes(1);
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it.each(completions)("locates a part-only %s event inside its screen", (mode, event) => {
    const { a, b, enter, engine, finish } = mount({ mode });
    enter(0);
    const otherText = new ScreenElement("#text", 3);
    b.button.appendChild(otherText);
    finish(event, b.button);
    finish(event, otherText);
    expect(engine.next).not.toHaveBeenCalled();
    const part = new ScreenElement("div");
    a.el.appendChild(part);
    finish(event, part);
    finish(event, part);
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it.each(completions)("falls back to the current screen for a window %s event and stops listening for a departed screen", (mode, event) => {
    const { enter, leave, engine, finish } = mount({ mode });
    enter(0);
    engine.current.mockReturnValue(1);
    finish(event);
    finish(event, undefined, "A");
    expect(engine.next).not.toHaveBeenCalled();
    engine.current.mockReturnValue(0);
    leave(0);
    finish(event);
    expect(engine.next).not.toHaveBeenCalled();
    enter(0);
    finish(event);
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it("keeps the new wait when a backward navigation reports the old screen leaving last", () => {
    const { enter, leave, engine, finish } = mount({ mode: "slides" }, { mode: "visual" });
    enter(1);
    enter(0);
    leave(1);
    finish(EVENT_VISUAL_FINISHED, undefined, "B");
    expect(engine.next).not.toHaveBeenCalled();
    finish(EVENT_SLIDES_FINISHED, undefined, "A");
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it("installs one window listener for each producer across boots and entries", () => {
    const { engine, hooks, enter, leave, listen } = mount({ mode: "visual" }, { mode: "slides" });
    hooks.boot(engine);
    enter(0);
    leave(0);
    enter(1);
    for (const [, type] of completions) {
      expect(listen.mock.calls.filter(([name]) => name === type)).toHaveLength(1);
    }
  });
});
