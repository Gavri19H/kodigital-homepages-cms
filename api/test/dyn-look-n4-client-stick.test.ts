import { require as requireTypeScript } from "tsx/cjs/api";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { baseTree } from "./helpers/dyn-look-base";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const { stickHooks } = await vi.importActual<{
  stickHooks: {
    boot(engine: object): void;
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, root: MiniNode): void;
    screenLeave(index: number): void;
  };
}>("../src/public/leadgen/dynamic/l3/client/stick");

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  stickHooks.screenLeave(0);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Edge = "top" | "bottom";
function page(edge: Edge | Edge[], values: LookValues, reduced = false, triggers = true, hooks = stickHooks) {
  const edges = Array.isArray(edge) ? edge : [edge];
  const sections = edges.map((to, i) => ({
    section_public_id: "screen" + i,
    components: [{ dyn: { stick: triggers ? { to, arrives: "slides", hide: "scrolls_end" } : { to } } }],
  }));
  const doc = miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    ${sections.map((_, i) => `<section data-lg-index="${i}"><div class="lg-stack"><span></span></div></section>`).join("")}
  </main></body></html>`);
  const roots = doc.querySelectorAll("section");
  const pins = doc.querySelectorAll(".lg-stack");
  const pin = pins[0]!;
  const preference = Object.assign(new EventTarget(), { matches: reduced });
  const screen = Object.assign(new EventTarget(), {
    innerHeight: 600, scrollY: 0, matchMedia: (q: string) => q === "(prefers-reduced-motion: reduce)" ? preference : undefined,
  });
  // The pack l5-look hands each --lg-look-play-* value over as --lg-look-motion-* (RQ-P04-31).
  // Mini DOM has no cascade. Expose the real writer's declarations only on the decorated pin.
  const sheet = lookCss(LOOK_SCOPE, { pinned_bar: values }, { desktopMin: "640px" });
  const properties = new Map(Array.from(sheet.matchAll(/--lg-look-play-([\w-]+):([^!]+)!important/g),
    m => ["--lg-look-motion-" + m[1]!, m[2]!] as const));
  for (const el of doc.root.all()) {
    Object.assign(el, {
      parentElement: el.parentNode,
      dataset: {
        get lgStick() { return el.getAttribute("data-lg-stick") ?? ""; },
        set lgStick(value: string) { el.setAttribute("data-lg-stick", value); },
        get lgStickRoom() { return el.getAttribute("data-lg-stick-room"); },
      },
      toggleAttribute(key: string, on: boolean) { if (on) el.setAttribute(key, ""); else el.removeAttribute(key); },
    });
    Object.assign(el.style, {
      getPropertyPriority: () => "",
      setProperty(key: string, value: string) { el.style[key] = value; },
      removeProperty(key: string) { delete el.style[key]; },
    });
  }
  roots.forEach((root, i) => {
    const pin = pins[i]!;
    const box = pin.getBoundingClientRect();
    Object.assign(pin, { offsetHeight: box.height });
    pin.getBoundingClientRect = () => {
      const by = { scale: 0.92, grow: 0.5 }[/-(scale|grow)/.exec(pin.getAttribute("data-lg-stick-motion") ?? "")?.[1] ?? ""] ??
        (pin.getAttribute("data-lg-motion") === "in" ? 0.5 : pin.hasAttribute("data-lg-loop") ? 1.08 : 1);
      return { ...box, height: box.height * by, bottom: box.height * by };
    };
    root.style.paddingTop = root.style.paddingBottom = "4px";
    root.getBoundingClientRect = () => {
      const height = 1000 + parseFloat(root.style["padding-bottom"]!);
      return { left: 0, right: 320, width: 320, height, top: -screen.scrollY, bottom: height - screen.scrollY };
    };
  });
  vi.stubGlobal("window", screen);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    overflow: "clip", overflowX: "clip", overflowY: "clip", paddingTop: "4px", paddingBottom: "4px", bottom: "0px",
    getPropertyValue(key: string) {
      if (key === "--lg-dyn-motion-ms") return "260ms";
      return pins.includes(el) && el.hasAttribute("data-lg-stick") ? properties.get(key) ?? "" : "";
    },
  }));
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  let current = 0;
  hooks.boot({ config: { sections }, current: () => current });
  pins.forEach((el, index) => hooks.decorateComponent(sections[index]!.components[0]!, el));
  const css = () => doc.getElementById("lg-l3-stick")!.textContent;
  const original = css();
  const enter = (index = 0) => {
    current = index;
    roots.forEach((root, i) => { root.hidden = i !== index; });
    hooks.screenEnter(index, sections[index]!, roots[index]!);
    vi.advanceTimersByTime(0);
  };
  enter();
  return {
    pin, pins, doc, root: roots[0]!, screen, css, original, enter, preference,
    scroll(y: number) { screen.scrollY = y; screen.dispatchEvent(new Event("scroll")); },
    motion() {
      const name = pin.getAttribute("data-lg-stick-motion");
      const rules = css().split("\n").filter(line => name && (line.includes(`@keyframes ${name}{`) ||
        line.includes(`[data-lg-stick-motion=${name}]{animation:${name} `))).join("");
      return rules.replace(/var\((--lg-look-motion-[\w-]+),(var\([^)]+\)|[^)]+)\)/g,
        (_, key, fallback) => properties.get(key) ?? fallback);
    },
  };
}

it("matches 84d8e4667 on every no-look screen through arrival, scroll, leave and Back", async () => {
  const base = requireTypeScript(`${await baseTree("84d8e4667")}/api/src/public/leadgen/dynamic/l3/client/stick.ts`, import.meta.url);
  function visit(hooks: typeof stickHooks) {
    const { doc, pins, enter, scroll } = page(["top", "bottom", "top"], {}, false, true, hooks);
    const states: string[] = [];
    const capture = () => states.push(JSON.stringify([doc.root.innerHTML, doc.root.all().map(el => el.style)]));
    for (const [step, index] of [0, 1, 2, 1, 0].entries()) {
      if (step) enter(index);
      const pin = pins[index]!;
      expect(pin.hasAttribute("data-lg-stick-arriving")).toBe(true);
      capture();
      pin.querySelector("span")!.fire("animationend");
      capture();
      scroll(500);
      expect(pin.hasAttribute("data-lg-stick-hidden")).toBe(true);
      capture();
      scroll(0);
      capture();
      hooks.screenLeave(index);
      capture();
    }
    return states;
  }
  expect(visit(stickHooks)).toEqual(visit(base.stickHooks));
});

it.each(["top", "bottom"] as const)("keeps the no-look %s pin and its first bubbling animationend on each visit", edge => {
  const ui = page(edge, {});
  const original = { class: "lg-stack", "data-lg-stick": edge, "data-lg-stick-arrive": "", "data-lg-stick-hide": "" };
  const fixed = { ...original, "data-lg-stick-active": edge, "data-lg-stick-fixed": edge };
  for (const visit of [0, 1]) {
    if (visit) ui.enter();
    expect(Object.fromEntries(ui.pin.attrs)).toEqual({ ...fixed, "data-lg-stick-arriving": edge });
    expect(ui.pin.innerHTML).toBe("<span></span>");
    expect(ui.pin.listeners.has("animationcancel")).toBe(false);
    ui.pin.querySelector("span")!.fire("animationend");
    expect(Object.fromEntries(ui.pin.attrs)).toEqual(fixed);
    ui.scroll(500);
    expect(Object.fromEntries(ui.pin.attrs)).toEqual({ ...fixed, "data-lg-stick-hidden": "" });
    ui.scroll(0);
    expect(Object.fromEntries(ui.pin.attrs)).toEqual(fixed);
    stickHooks.screenLeave(0);
    expect(Object.fromEntries(ui.pin.attrs)).toEqual(original);
    expect(ui.css()).toBe(ui.original);
    expect(vi.getTimerCount()).toBe(0);
  }
});

it("uses the stored arrival once at each fixed edge, including its distance, delay and curve", () => {
  for (const edge of ["top", "bottom"] as const) {
    const ui = page(edge, {
      "motion.in.type": "slide", "motion.in.distance": 37, "motion.in.duration_ms": 415,
      "motion.in.delay_ms": 82, "motion.in.curve": [0.2, 0, 0.3, 1],
    });
    expect(ui.pin.getAttribute("data-lg-stick-arriving")).toBe(edge);
    const rule = ui.motion();
    expect(rule).toContain(edge === "top" ? "translateY(calc(-1 * 37px))" : "translateY(37px)");
    expect(rule).toContain("415ms");
    expect(rule).toContain("82ms");
    expect(rule).toContain("cubic-bezier(0.2,0,0.3,1)");
    expect(rule).toContain("both");
    expect(rule).toContain("415ms cubic-bezier(0.2,0,0.3,1) 82ms both");
    ui.pin.querySelector("span")!.fire("animationend");
    const unrelated = { type: "animationend", animationName: "lg-dyn-enter" };
    ui.pin.fire("animationend", unrelated);
    expect(ui.pin.getAttribute("data-lg-stick-arriving")).toBe(edge);
    const end = { type: "animationend", animationName: ui.pin.getAttribute("data-lg-stick-motion")! };
    ui.pin.fire("animationend", end);
    ui.screen.dispatchEvent(new Event("resize"));
    expect(ui.pin.hasAttribute("data-lg-stick-arriving")).toBe(false);
    expect(ui.pin.hasAttribute("data-lg-stick-motion")).toBe(false);
    stickHooks.screenLeave(0);
    // A part already entering through the shared scheduler has waited for this delay.
    ui.pin.setAttribute("data-lg-motion", "in");
    ui.enter();
    expect(ui.motion()).toContain("415ms cubic-bezier(0.2,0,0.3,1) 0ms both");
    stickHooks.screenLeave(0);
    expect(ui.pin.listeners.get("animationend")).toEqual([]);
    expect(ui.pin.listeners.get("animationcancel")).toEqual([]);
  }
});

it("Grow grows from half, and the page keeps the bar's whole room meanwhile", () => {
  const ui = page("bottom", { "motion.in.type": "grow", "motion.in.duration_ms": 400 });
  expect(ui.motion()).toContain("scale(.5)");
  expect(ui.root.style["padding-bottom"]).toBe("24px");
});

it.each([["its own entrance", "data-lg-motion", "in"], ["a loop", "data-lg-loop", "zoom"]])("the page keeps the bar's room when the window is resized during %s", (_, key, value) => {
  const ui = page("bottom", {}, false, false);
  expect(ui.root.style["padding-bottom"]).toBe("24px");
  ui.pin.setAttribute(key, value);
  ui.screen.dispatchEvent(new Event("resize"));
  expect(ui.root.style["padding-bottom"]).toBe("24px");
});

it("holds the room through the exit, cancels on scroll back and clears pending work on leave", () => {
  const ui = page("bottom", {
    "motion.in.type": "scale", "motion.out.type": "slide", "motion.out.distance": -26,
    "motion.out.duration_ms": 270, "motion.out.delay_ms": 53, "motion.out.curve": "linear",
  });
  expect(ui.motion()).toContain("scale(.92)");
  expect(ui.root.style["padding-bottom"]).toBe("24px");
  expect(ui.root.parentNode!.style["--lg-stick-room"]).toBe("20px");
  ui.scroll(500);
  expect(ui.pin.hasAttribute("data-lg-stick-arriving")).toBe(false);
  expect(ui.motion()).toContain("to{transform:translateY(-26px)");
  expect(ui.motion()).toContain("linear");
  expect(ui.motion()).toContain("270ms linear 53ms both");
  expect(ui.motion()).toContain("pointer-events:none");
  vi.advanceTimersByTime(200);
  ui.scroll(501);
  vi.advanceTimersByTime(122);
  expect(ui.pin.hasAttribute("data-lg-stick-hidden")).toBe(false);
  expect(ui.root.style["padding-bottom"]).toBe("24px");
  vi.advanceTimersByTime(1);
  expect(ui.pin.hasAttribute("data-lg-stick-hidden")).toBe(true);
  expect(ui.root.style["padding-bottom"]).toBe("4px");
  expect(ui.root.parentNode!.style["--lg-stick-room"]).toBeUndefined();
  ui.scroll(0);
  expect(ui.root.style["padding-bottom"]).toBe("24px");
  ui.scroll(500);
  vi.advanceTimersByTime(100);
  ui.scroll(0);
  vi.advanceTimersByTime(400);
  expect(ui.pin.hasAttribute("data-lg-stick-hidden")).toBe(false);
  expect(ui.pin.hasAttribute("data-lg-stick-motion")).toBe(false);
  ui.scroll(500);
  stickHooks.screenLeave(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(ui.pin.hasAttribute("data-lg-stick-motion")).toBe(false);
  expect(ui.root.style["padding-bottom"]).toBe("4px");
  ui.enter();
  expect(ui.pin.hasAttribute("data-lg-stick-hidden")).toBe(false);
  ui.preference.matches = true;
  ui.preference.dispatchEvent(new Event("change"));
  expect(ui.pin.hasAttribute("data-lg-stick-hidden")).toBe(true);
  expect(ui.pin.hasAttribute("data-lg-stick-motion")).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps the original sheet and immediate hide when unset, disabled or reduced, and accepts zero duration", () => {
  const plain = page("bottom", {});
  expect(plain.pin.getAttribute("data-lg-stick-arriving")).toBe("bottom");
  expect(plain.css()).toContain("animation:lg-stick-in-bottom var(--lg-dyn-motion-ms,300ms) var(--lg-dyn-motion-ease,ease-out)");
  expect(plain.css()).toContain("@media (prefers-reduced-motion:reduce){[data-lg-stick-arriving]{animation:none}}");
  expect(plain.css()).toContain("[data-lg-stick-hidden]{visibility:hidden!important;pointer-events:none!important}");
  plain.scroll(500);
  expect(plain.css()).toBe(plain.original);
  expect(plain.pin.hasAttribute("data-lg-stick-hidden")).toBe(true);
  stickHooks.screenLeave(0);
  const untriggered = page("bottom", { "motion.in.type": "fade", "motion.out.type": "slide" }, false, false);
  untriggered.scroll(500);
  expect(untriggered.css()).not.toContain("@keyframes");
  expect(untriggered.pin.hasAttribute("data-lg-stick-hidden")).toBe(false);
  stickHooks.screenLeave(0);
  for (const reduced of [false, true]) {
    const type = reduced ? "slide" : "none";
    const ui = page("bottom", {
      "motion.in.type": type, "motion.in.duration_ms": 410, "motion.out.type": type, "motion.out.delay_ms": 90,
    }, reduced);
    expect(ui.pin.hasAttribute("data-lg-stick-arriving")).toBe(false);
    ui.scroll(500);
    expect(ui.pin.hasAttribute("data-lg-stick-hidden")).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(ui.css()).toBe(plain.original);
    stickHooks.screenLeave(0);
  }
  const zero = page("bottom", { "motion.in.type": "fade", "motion.out.duration_ms": 0, "motion.out.delay_ms": 31 });
  expect(zero.motion()).toContain("from{opacity:0}");
  zero.scroll(500);
  vi.advanceTimersByTime(30);
  expect(zero.pin.hasAttribute("data-lg-stick-hidden")).toBe(false);
  vi.advanceTimersByTime(1);
  expect(zero.pin.hasAttribute("data-lg-stick-hidden")).toBe(true);
  stickHooks.screenLeave(0);
  const partial = page("top", { "motion.in.delay_ms": 25, "motion.out.distance": 17 });
  expect(partial.motion()).toContain("translateY(calc(-1 * 100%))");
  expect(partial.motion()).toContain("var(--lg-dyn-motion-ms,300ms) var(--lg-dyn-motion-ease,ease-out) 25ms both");
  partial.scroll(500);
  expect(partial.motion()).toContain("translateY(calc(-1 * 17px))");
  vi.advanceTimersByTime(259);
  expect(partial.pin.hasAttribute("data-lg-stick-hidden")).toBe(false);
  vi.advanceTimersByTime(1);
  expect(partial.pin.hasAttribute("data-lg-stick-hidden")).toBe(true);
});
