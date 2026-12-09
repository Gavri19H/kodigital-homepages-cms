import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

const slides = [
  { text: "Coast", picture: "story/coast.png", time: 3 },
  { text: "Ridge", picture: "story/ridge.png", time: 1.2 },
  { text: "Finish", time: 2 },
];
const picture = { type: "ImageBlock", question_id: "picture", props: {
  source: "media", logoMediaId: "story/coast.png", alt: "Coast",
  dyn: { motion: { picture_motion: "slow_zoom" } },
} };

function publish(settings: Record<string, unknown>, withPicture = false) {
  const story = { type: "Story", question_id: "journey", props: { slides, ...settings } };
  const components = withPicture ? [story, picture] : [story];
  const nodes = parseSectionComponents(JSON.stringify({ components }));
  return {
    errors: validateSectionContent({ components }).errors,
    parts: projectSectionComponents(nodes),
    html: renderSectionComponents(nodes, getFunnelDesign()),
  };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

it("validates and projects only the stored choices, including Still, neither action and either order", () => {
  for (const settings of [
    {}, { photo_motion: "still" }, { photo_motion: "slow_zoom" }, { visitor_can: [] },
    { visitor_can: ["tap_skip"] }, { visitor_can: ["swipe"] }, { visitor_can: ["swipe", "tap_skip"] },
    { photo_motion: "slow_zoom", visitor_can: ["tap_skip", "swipe"] },
  ]) {
    const { errors, parts } = publish(settings);
    expect(errors).toEqual([]);
    expect(parts[0]!.props).toEqual({ slides, ...settings });
    expect(parts[0]!.dyn).toEqual({ show_as: { mode: "slides", times: [3, 1.2, 2] } });
  }
});

it.each([
  ["photo_motion", [null, false, 1, {}, [], "none", "zoom"], /Still.*Slow zoom/i],
  ["visitor_can", [null, false, 1, {}, "swipe", [null], ["tap_skip", false], ["pause_while_touched"],
    ["swipe", "swipe"], ["tap_skip", "swipe", "tap_skip"]], /Tap to skip ahead.*Swipe/i],
] as const)("rejects invalid %s values with the choice names and omits the whole invalid field", (key, values, message) => {
  for (const value of values) {
    const { errors, parts } = publish({ [key]: value });
    expect(errors).toContainEqual(expect.objectContaining({ path: `components[0].props.${key}`,
      message: expect.stringMatching(message) }));
    expect(parts[0]!.props).toEqual({ slides });
  }
});

// Supply browser DOM primitives only. The registry, slides, navigation, bars and timers are production code.
function visitorDocument(html: string) {
  const doc = miniDocument(`<html><head></head><body><section data-lg-section>${html}</section></body></html>`);
  type Watch = { node: MiniNode; options: { attributeFilter?: string[]; subtree?: boolean }; notify: () => void };
  const observers = new Set<Watch>();
  vi.stubGlobal("MutationObserver", class {
    constructor(private notify: () => void) {}
    observe(node: MiniNode, options: Watch["options"]) { observers.add({ node, options, notify: this.notify }); }
    disconnect() { for (const watch of observers) if (watch.notify === this.notify) observers.delete(watch); }
  });
  type Listener = (event: MiniEvent) => void;
  const captures = new WeakMap<MiniNode, Map<string, Listener[]>>();
  function equip(node: MiniNode) {
    const name = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    Object.defineProperties(node, {
      id: { get: () => node.getAttribute("id"), set: value => node.setAttribute("id", value) },
      parentElement: { get: () => node.parentNode?.nodeType === 1 ? node.parentNode : null },
      nextElementSibling: { get: () => {
        const siblings = node.parentNode?.children ?? [];
        return siblings[siblings.indexOf(node) + 1] ?? null;
      } },
      dataset: { value: new Proxy({}, {
        get: (_, key: string) => node.getAttribute(name(key)) ?? undefined,
        set: (_, key: string, value: string) => { node.setAttribute(name(key), value); return true; },
      }) },
    });
    const bubble = node.fire.bind(node);
    const listen = node.addEventListener.bind(node);
    const listeners = new Map<string, Listener[]>();
    captures.set(node, listeners);
    return Object.assign(node, {
      addEventListener(type: string, fn: Listener, capture = false) {
        if (capture) listeners.set(type, [...(listeners.get(type) ?? []), fn]);
        else listen(type, fn);
      },
      fire(type: string, extra: Partial<MiniEvent> = {}) {
        let stopped = false;
        const event = { type, target: node, defaultPrevented: false, ...extra,
          preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; } };
        const path: MiniNode[] = [];
        for (let n: MiniNode | null = node; n; n = n.parentNode) path.unshift(n);
        for (const ancestor of path) {
          for (const fn of captures.get(ancestor)?.get(type) ?? []) fn.call(ancestor, event);
          if (stopped) return event;
        }
        return bubble(type, { ...extra, defaultPrevented: event.defaultPrevented });
      },
      dispatchEvent(event: { type: string; pointerId?: number; detail?: unknown }) {
        const data = { type: event.type, pointerId: event.pointerId, detail: event.detail };
        return !node.fire(event.type, data).defaultPrevented;
      },
      insertBefore(child: MiniNode, ref: MiniNode | null) {
        node.appendChild(child);
        if (ref) {
          node.childNodes.pop();
          node.childNodes.splice(node.childNodes.indexOf(ref), 0, child);
        }
        return child;
      },
      toggleAttribute(attr: string, on: boolean) {
        if (node.hasAttribute(attr) === on) return on;
        if (on) node.setAttribute(attr, "");
        else node.removeAttribute(attr);
        for (const { node: root, options, notify } of observers) {
          if (options.attributeFilter && !options.attributeFilter.includes(attr)) continue;
          if (root === node || (options.subtree && root.all().includes(node))) void Promise.resolve().then(notify);
        }
        return on;
      },
    });
  }
  doc.root.all().forEach(equip);
  doc.createElement = tag => equip(new MiniNode(tag));
  return doc;
}

async function visit(settings: Record<string, unknown>, options: { deckFirst?: boolean; reduced?: boolean; picture?: boolean } = {}) {
  const { html, parts } = publish(settings, options.picture);
  const doc = visitorDocument(html);
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector('[data-lg-dyn="Story"]')!;
  const events = new EventTarget();
  const moves: unknown[] = [];
  events.addEventListener("slide_changed", event => moves.push((event as CustomEvent).detail));
  vi.useFakeTimers();
  const browser = {
    setTimeout, clearTimeout, addEventListener: events.addEventListener.bind(events),
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
    matchMedia: (q: string) => ({ matches: !!options.reduced && q === "(prefers-reduced-motion: reduce)" }),
  };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("dispatchEvent", events.dispatchEvent.bind(events));
  vi.stubGlobal("PointerEvent", class extends Event {
    constructor(type: string, init: object) { super(type); Object.assign(this, init); }
  });
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = (browser as typeof browser & { __LG_DYN__: {
    c(name: string, ...args: unknown[]): unknown; register(lane: string, hooks: object): void;
  } }).__LG_DYN__;
  const { slidesHooks } = await vi.importActual<{ slidesHooks: object }>("../src/public/leadgen/dynamic/l3/client/slides");
  if (options.deckFirst) runtime.register("l3", slidesHooks);
  await vi.importActual("../src/public/leadgen/dynamic/story/client/pack");
  if (!options.deckFirst) runtime.register("l3", slidesHooks);
  const section = { section_public_id: "screen", components: parts };
  runtime.c("boot", { config: { sections: [section] }, current: () => 0, answers: () => ({}), sectionEl: () => screen });
  await vi.advanceTimersByTimeAsync(0);
  const deck = host.querySelectorAll("[data-lg-slide]");
  expect(deck).toHaveLength(slides.length);
  return { doc, host, parts, moves, runtime, deck, active: () => deck.indexOf(host.querySelector("[data-lg-slide-active]")!) };
}

function pointer(target: MiniNode, type: string, x: number, y = 20, extra: Record<string, unknown> = {}) {
  const data = { type, button: 0, pointerId: 1, pointerType: "touch", isPrimary: true,
    clientX: x, clientY: y, timeStamp: Date.now(), ...extra };
  target.fire(type, data);
}

async function gesture(target: MiniNode, dx = 0, dy = 0) {
  pointer(target, "pointerdown", 80);
  pointer(target, "pointerup", 80 + dx, 20 + dy);
  const click = { type: "click", detail: 1 };
  target.fire("click", click);
  await Promise.resolve();
}

it.each([
  { choices: [], tapped: 0, swiped: 0 }, { choices: ["swipe"], tapped: 0, swiped: 1 },
  { choices: ["tap_skip"], tapped: 1, swiped: 1 }, { choices: ["tap_skip", "swipe"], tapped: 1, swiped: 2 },
])("honours visitor_can $choices independently for a tap and a swipe with its trailing click", async ({ choices, tapped, swiped }) => {
  const { active, deck, host, moves } = await visit({ visitor_can: choices, story_bars: true });
  await gesture(deck[0]!.querySelector("img")!);
  expect(active()).toBe(tapped);
  await gesture(deck[tapped]!.querySelector("[data-lg-story-text]")!, -70);
  expect(active()).toBe(swiped);
  expect(host.querySelectorAll("[data-lg-story-bar]").map(bar => bar.getAttribute("data-lg-story-bar")))
    .toEqual(slides.map((_, i) => i === swiped ? "current" : i < swiped ? "full" : "empty"));
  expect(moves).toEqual(Array.from({ length: swiped }, (_, i) => ({ part: "journey", index: i + 1 })));
});

it.each([false, true])("uses the deck's next dwell and stops at the last slide (deck loaded first: %s)", async deckFirst => {
  const { active, deck, host, moves, parts, runtime } = await visit({ visitor_can: ["tap_skip"], dyn: {} }, { deckFirst });
  runtime.c("renderComponent", parts[0], host);
  await vi.advanceTimersByTimeAsync(800);
  await gesture(deck[0]!);
  expect(active()).toBe(1);
  await vi.advanceTimersByTimeAsync(1199);
  expect(active()).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(active()).toBe(2);
  await gesture(deck[2]!);
  expect(active()).toBe(2);
  expect(moves).toEqual([{ part: "journey", index: 1 }]);
  host.querySelector("[data-lg-slide-dot]")!.click();
  expect(active()).toBe(0);
  await vi.advanceTimersByTimeAsync(2950);
  pointer(deck[0]!, "pointerdown", 40);
  await vi.advanceTimersByTimeAsync(60);
  pointer(deck[0]!, "pointerup", 40);
  expect(active()).toBe(1);
  expect(moves).toEqual([{ part: "journey", index: 1 }, { part: "journey", index: 0 }]);
});

it("does not turn a vertical drag, cancelled touch, secondary input, or long press into a tap", async () => {
  const { active, deck, moves } = await visit({ visitor_can: ["tap_skip"] });
  const target = deck[0]!.querySelector("img")!;
  await gesture(target, 0, 90);
  pointer(target, "pointerdown", 20);
  pointer(target, "pointercancel", 20);
  pointer(target, "pointerup", 20);
  pointer(target, "pointerdown", 20, 20, { isPrimary: false });
  pointer(target, "pointerup", 20, 20, { isPrimary: false });
  pointer(target, "pointerdown", 20, 20, { button: 2 });
  pointer(target, "pointerup", 20, 20, { button: 2 });
  pointer(target, "pointerdown", 20);
  await vi.advanceTimersByTimeAsync(750);
  pointer(target, "pointerup", 20);
  expect(active()).toBe(0);
  expect(moves).toEqual([]);
  await gesture(target, 2, 1);
  expect(active()).toBe(1);
});

it("preserves legacy Story markup, slide-body taps, dot navigation, swipes and autoplay when the keys are absent", async () => {
  const legacy = await visit({});
  await gesture(legacy.deck[0]!);
  expect(legacy.active()).toBe(0);
  await gesture(legacy.deck[0]!, -70);
  expect(legacy.active()).toBe(1);
  await gesture(legacy.deck[1]!, 70);
  expect(legacy.active()).toBe(0);
  await vi.advanceTimersByTimeAsync(3000);
  expect(legacy.active()).toBe(1);
  legacy.host.querySelectorAll("[data-lg-slide-dot]")[2]!.click();
  expect(legacy.active()).toBe(2);
  const still = await visit({ photo_motion: "still" });
  expect(publish({}).html).toBe(publish({ photo_motion: "still" }).html);
  expect(still.doc.head!.innerHTML).toBe(legacy.doc.head!.innerHTML);
  expect(still.doc.head!.textContent).not.toContain("lg-dyn-picture-zoom");
  expect(still.host.querySelector("[data-lg-story-zoom]")).toBeNull();
});

it.each([false, true])("applies Picture's exact keyframes and motion preference to the active photo only (reduced: %s)", async reduced => {
  const { doc, deck, host, parts } = await visit({ photo_motion: "slow_zoom" }, { reduced, picture: true });
  const { motionHooks } = await vi.importActual<{ motionHooks: { decorateComponent(part: object, el: MiniNode): void } }>(
    "../src/public/leadgen/dynamic/l5/client/motion");
  motionHooks.decorateComponent(parts[1]!, doc.querySelector('[data-component-type="ImageBlock"]')!);
  const pictureCss = doc.getElementById("lg-dyn-picture-zoom")!.textContent;
  const storyCss = doc.head!.querySelectorAll("style").filter(style => style.id !== "lg-dyn-picture-zoom")
    .map(style => style.textContent).join("\n");
  const frames = pictureCss.match(/@keyframes lg-dyn-picture-zoom\{[^\n]+/)![0];
  const animation = pictureCss.match(/animation:lg-dyn-picture-zoom [^}]+/)![0];
  const noPreference = storyCss.match(/@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/)?.[1];
  expect(storyCss).toContain(frames);
  expect(noPreference).toMatch(/\[data-lg-slide-active\][^{}]*>\s*img:not\(\[data-lg-story-logo\]\)\s*\{animation:lg-dyn-picture-zoom/);
  expect(noPreference).toContain(animation);
  expect(storyCss.split("animation:lg-dyn-picture-zoom")).toHaveLength(2);
  expect(host.querySelector("[data-lg-slide-track]")!.hasAttribute("data-lg-motion-reduced")).toBe(reduced);
  const shown = () => host.querySelector("[data-lg-story-zoom][data-lg-slide-active]");
  expect(shown()).toBe(deck[0]);
  await vi.advanceTimersByTimeAsync(3000);
  expect(shown()).toBe(deck[1]);
  await vi.advanceTimersByTimeAsync(1200);
  expect(shown()).toBeNull();
  host.querySelector("[data-lg-slide-dot]")!.click();
  expect(shown()).toBe(deck[0]);
});
