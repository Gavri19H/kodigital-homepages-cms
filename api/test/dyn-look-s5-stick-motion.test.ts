import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const { stickHooks } = await vi.importActual<{
  stickHooks: {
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

function page(edge: "top" | "bottom", values: LookValues, reduced = false, triggers = true) {
  const doc = miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <section><div class="lg-stack"><span></span></div></section>
  </main></body></html>`);
  const root = doc.querySelector("section")!;
  const pin = doc.querySelector(".lg-stack")!;
  const box = pin.getBoundingClientRect();
  Object.assign(pin, { offsetHeight: box.height });
  pin.getBoundingClientRect = () => pin.getAttribute("data-lg-stick-motion")?.includes("-scale")
    ? { ...box, height: box.height * 0.92, bottom: box.height * 0.92 } : box;
  const preference = Object.assign(new EventTarget(), { matches: reduced });
  const screen = Object.assign(new EventTarget(), {
    innerHeight: 600, scrollY: 0, matchMedia: (q: string) => q === "(prefers-reduced-motion: reduce)" ? preference : undefined,
  });
  // Mini DOM has no cascade. Expose the real writer's declarations only on the decorated pin.
  const sheet = lookCss(LOOK_SCOPE, { pinned_bar: values }, { desktopMin: "640px" });
  const properties = new Map(Array.from(sheet.matchAll(/(--lg-look-motion-[\w-]+):([^!]+)!important/g),
    m => [m[1]!, m[2]!] as const));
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
  root.style.paddingTop = root.style.paddingBottom = "4px";
  root.getBoundingClientRect = () => {
    const height = 1000 + parseFloat(root.style["padding-bottom"]!);
    return { left: 0, right: 320, width: 320, height, top: -screen.scrollY, bottom: height - screen.scrollY };
  };
  vi.stubGlobal("window", screen);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    overflow: "clip", overflowX: "clip", overflowY: "clip", paddingTop: "4px", paddingBottom: "4px", bottom: "0px",
    getPropertyValue(key: string) {
      if (key === "--lg-dyn-motion-ms") return "260ms";
      return el === pin && el.hasAttribute("data-lg-stick") ? properties.get(key) ?? "" : "";
    },
  }));
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  const stick = triggers ? { to: edge, arrives: "slides", hide: "scrolls_end" } : { to: edge };
  stickHooks.decorateComponent({ dyn: { stick } }, pin);
  const css = () => doc.getElementById("lg-l3-stick")!.textContent;
  const original = css();
  const enter = () => {
    stickHooks.screenEnter(0, {}, root);
    vi.advanceTimersByTime(0);
  };
  enter();
  return {
    pin, root, screen, css, original, enter, preference,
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
