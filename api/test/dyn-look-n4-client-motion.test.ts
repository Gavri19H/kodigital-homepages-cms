import { require as requireTypeScript } from "tsx/cjs/api";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { baseTree } from "./helpers/dyn-look-base";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Hooks = {
  boot(api: object): void;
  decorateComponent(part: object, el: MiniNode): void;
  screenEnter(index: number, section: object, root: MiniNode): void;
  screenLeave(index: number): void;
};
const { motionHooks } = await vi.importActual<{ motionHooks: Hooks }>("../src/public/leadgen/dynamic/l5/client/motion");
const { hooks: choice } = await vi.importActual<{ hooks: Hooks }>("../src/public/leadgen/dynamic/l2/client/choice-look");
const { limitHooks } = await vi.importActual<{ limitHooks: Hooks }>("../src/public/leadgen/dynamic/l3/client/limit");
const state = (el: MiniNode) => el.getAttribute("data-lg-motion");
const loop = (el: MiniNode) => el.getAttribute("data-lg-loop");
const from = "--lg-dyn-motion-from";

beforeEach(() => { vi.useFakeTimers({ now: 0 }); });
afterEach(() => {
  motionHooks.screenLeave(0);
  limitHooks.screenLeave(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Item = {
  look?: LookValues;
  motion?: Record<string, unknown>;
  list?: "answer_list" | "group_box";
  limit?: { reveal: "one_by_one"; gap_s?: number; max?: number };
};

function visit(items: Item[], reduced = false, hooks = motionHooks, ...following: Item[][]) {
  const screens = [items, ...following];
  const sections = screens.map((screen, i) => ({
    section_public_id: "screen" + i,
    components: screen.map(({ list, motion, limit }, index) => ({
      type: list === "answer_list" ? "ButtonAnswerGroup" : list ? "Stack" : "ContinueButton",
      question_id: (i ? "s" + i : "") + "p" + index, props: {}, dyn: motion || limit ? { motion, limit } : undefined,
    })),
  }));
  const html = sections.map(({ components }, i) => `<section data-lg-index="${i}">${components.map(part => {
    const attrs = `data-question-id="${part.question_id}" data-component-type="${part.type}"`;
    if (part.type === "ContinueButton") return `<button class="lg-btn lg-continue" ${attrs}>Go</button>`;
    const answers = part.type === "ButtonAnswerGroup";
    return `<div class="${answers ? "lg-answer-group" : "lg-stack"}" ${attrs}>${[1, 2, 3].map(n =>
      answers ? `<button data-lg-choice="${n}">${n}</button>` : `<div data-component-type="TextBlock">${n}</div>`).join("")}</div>`;
  }).join("")}</section>`).join("");
  const doc = miniDocument(`<html><head></head><body><main id="lg-funnel-root">${html}</main></body></html>`);
  const roots = doc.querySelectorAll("section");
  const root = roots[0]!;
  const hosts = roots.flatMap(r => r.children);
  const components = sections.flatMap(section => section.components);
  const original = root.innerHTML;
  const entries = hosts.map((): number[] => []);
  const theme = motionThemeCssVars({});
  // The pack l5-look hands each --lg-look-play-* value over as --lg-look-motion-* (RQ-P04-31).
  // Mini DOM has no cascade. Read the actual role declarations written for each part.
  const styles = screens.flat().map(({ list, look }) => {
    const css = lookCss(LOOK_SCOPE, { [list ?? "button"]: look ?? {} }, { desktopMin: "640px" });
    return Object.fromEntries(Array.from(css.matchAll(/--lg-look-play-([\w-]+):([^!]+)!important/g), m => ["--lg-look-motion-" + m[1]!, m[2]!]));
  });
  for (const section of roots) Object.assign(section, { contains: (el: MiniNode) => section.all().includes(el) });
  for (const el of hosts.flatMap(host => [host, ...host.all()])) {
    Object.assign(el, { parentElement: el.parentNode, dispatchEvent: (event: Event) => el.fire(event.type) });
    Object.assign(el.style, {
      getPropertyValue: (key: string) => el.style[key] ?? "",
      setProperty: (key: string, value: string) => { el.style[key] = value; },
      removeProperty: (key: string) => { delete el.style[key]; },
    });
  }
  const media = Object.assign(new EventTarget(), { matches: reduced });
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("matchMedia", () => media);
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    display: el.hidden ? "none" : "block",
    getPropertyValue: (key: string) => styles[hosts.indexOf(el)]?.[key] ?? el.style[key] ?? theme[key] ?? "",
  }));
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("MutationObserver", class { observe() {} });
  let current = 0;
  const engine = { current: () => current, config: { sections } };
  hooks.boot(engine);
  limitHooks.boot(engine);
  hosts.forEach((el, i) => {
    el.addEventListener(EVENT_PART_ENTER, () => entries[i]!.push(performance.now()));
    const part = components[i]!;
    if (part.dyn) {
      choice.decorateComponent(part, el);
      limitHooks.decorateComponent(part, el);
      hooks.decorateComponent(part, el);
    }
  });
  function enter(index = 0) {
    current = index;
    roots.forEach((el, i) => { el.hidden = i !== index; });
    limitHooks.screenEnter(index, sections[index]!, roots[index]!);
    hooks.screenEnter(index, sections[index]!, roots[index]!);
  }
  function leave() {
    hooks.screenLeave(current);
    limitHooks.screenLeave(current);
  }
  enter();
  return { hosts, entries, enter, leave, root, roots, doc, original, styles };
}

it("matches 84d8e4667 on every no-look screen during entrance, reveal, loop, leave and Back", async () => {
  const base = requireTypeScript(`${await baseTree("84d8e4667")}/api/src/public/leadgen/dynamic/l5/client/motion.ts`, import.meta.url);
  async function navigate(hooks: Hooks) {
    const page = visit([{}, { motion: { enter: "slide", start: "delay", delay_s: 0.123, loop: "pulse", pulse_s: 2 } }], false, hooks, [
      { list: "group_box", limit: { reveal: "one_by_one", max: 2, gap_s: 0.6 }, motion: { enter: "fade" } },
      { motion: { start: "after_prev", enter: "pop", loop: "shine" } },
    ], [
      { list: "answer_list", limit: { reveal: "one_by_one", gap_s: 0.12 } },
      { motion: { enter: "none", loop: "float" } },
    ]);
    const states: string[] = [];
    const capture = () => states.push(JSON.stringify([page.doc.root.innerHTML, page.doc.root.all().map(el => el.style)]));
    for (const [step, index] of [0, 1, 2, 1, 0].entries()) {
      if (step) page.enter(index);
      await Promise.resolve();
      capture();
      for (const ms of [0, 119, 1, 280, 120, 80, 400, 400]) {
        vi.advanceTimersByTime(ms);
        capture();
      }
      expect(page.roots[index]!.querySelector('[data-lg-motion="done"]')).not.toBeNull();
      page.leave();
      capture();
    }
    return states;
  }
  expect(await navigate(motionHooks)).toEqual(await navigate(base.motionHooks));
});

it("plays each saved entrance, then its loop, and releases both when the look goes away", () => {
  const page = visit([
    { look: { "motion.in.type": "fade_up", "motion.loop.effect": "pulse" } },
    { look: { "motion.in.type": "fade_down", "motion.in.distance": 21, "motion.loop.effect": "float" } },
    { look: { "motion.in.type": "pop", "motion.loop.effect": "shine" } },
  ]);
  vi.advanceTimersByTime(399);
  expect(page.hosts.map(el => el.style[from])).toEqual(["translateY(16px)", "translateY(-21px)", "scale(.92)"]);
  expect(page.hosts.map(loop)).toEqual([null, null, null]);
  vi.advanceTimersByTime(1);
  expect(page.hosts.map(loop)).toEqual(["pulse", "float", "shine"]);
  page.leave();
  expect(page.root.innerHTML).toBe(page.original);
  page.styles.fill({});
  page.enter();
  vi.advanceTimersByTime(500);
  expect(page.root.innerHTML).toBe(page.original);
  expect(page.hosts.map(el => el.style[from])).toEqual([undefined, undefined, undefined]);
});

it("waits for scroll, then the exact delay and the previous part, overriding old starts and loops", () => {
  let intersect: (ratio: number) => void;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (entries: object[]) => void) {}
    observe(target: MiniNode) {
      intersect = ratio => this.callback([{ target, isIntersecting: true, intersectionRatio: ratio }]);
    }
    disconnect() {}
  });
  const page = visit([
    { motion: { start: "delay", delay_s: 3, loop: "pulse", pulse_s: 2 }, look: {
      "motion.in.start": "scroll", "motion.in.delay_ms": 27, "motion.in.duration_ms": 92, "motion.loop.effect": "none",
    } },
    { look: { "motion.in.start": "after_prev", "motion.in.delay_ms": 13 } },
    { motion: { start: "scroll", delay_s: 2 }, look: { "motion.in.start": "show" } },
    { look: { "motion.in.start": "delay", "motion.in.delay_ms": 43 } },
  ]);
  expect(page.hosts.map(el => el.getAttribute("data-lg-motion-armed"))).toEqual(["scroll", "", "", ""]);
  intersect!(0.29);
  vi.advanceTimersByTime(100);
  expect(page.entries).toEqual([[], [], [0], [43]]);
  intersect!(0.3);
  vi.advanceTimersByTime(131);
  expect(page.entries[0]).toEqual([127]);
  expect(page.entries[1]).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(page.entries[1]).toEqual([232]);
  expect(loop(page.hosts[0]!)).toBeNull();
  expect(page.hosts[0]!.style.animationDuration).toBeUndefined();
  page.leave();
  expect(page.hosts[2]!.getAttribute("data-lg-motion-armed")).toBe("scroll");
  expect(vi.getTimerCount()).toBe(0);
});

it("staggers visible items with no legacy reveal and waits for the last item before the next part", () => {
  const page = visit([
    { list: "answer_list", look: { "motion.in.stagger_ms": 37, "motion.in.duration_ms": 101 } },
    { look: { "motion.in.start": "after_prev" } },
  ]);
  const list = page.hosts[0]!;
  vi.advanceTimersByTime(0);
  expect(list.children.map(state)).toEqual(["in", "in", "in"]);
  expect(list.children.map(child => child.style.animationDelay)).toEqual(["0ms", "37ms", "74ms"]);
  vi.advanceTimersByTime(174);
  expect(page.entries[1]).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(page.entries[1]).toEqual([175]);
  expect(list.children.map(state)).toEqual([null, null, null]);
  page.leave();
  list.children[1]!.hidden = true;
  page.enter();
  vi.advanceTimersByTime(0);
  expect(list.children.map(state)).toEqual(["in", null, "in"]);
  expect(list.children[2]!.style.animationDelay).toBe("37ms");
  page.leave();
  expect(list.children.map(state)).toEqual([null, null, null]);
  expect(vi.getTimerCount()).toBe(0);
});

it("leaves a nested part's own pending entrance intact when staggering its siblings", () => {
  const page = visit([{ list: "group_box", look: { "motion.in.stagger_ms": 35 } }]);
  page.leave();
  const children = page.hosts[0]!.children;
  const nested = children[1]!;
  motionHooks.decorateComponent({ type: "TextBlock", dyn: { motion: { start: "scroll" } } }, nested);
  const before = Object.fromEntries(nested.attrs);
  page.enter();
  vi.advanceTimersByTime(0);
  expect(children.map(state)).toEqual(["in", "pending", "in"]);
  expect(children[2]!.style.animationDelay).toBe("35ms");
  vi.advanceTimersByTime(435);
  expect(children.map(state)).toEqual([null, "pending", null]);
  page.leave();
  expect(Object.fromEntries(nested.attrs)).toEqual(before);
});

it("keeps the L3 interval during a stored entrance and waits for the last queued row", async () => {
  const limit = Object.freeze({ reveal: "one_by_one" as const, max: 2, gap_s: 0.6 });
  const page = visit([
    { list: "group_box", limit, look: { "motion.in.type": "fade_down", "motion.in.stagger_ms": 47 } },
    { look: { "motion.in.start": "after_prev" } },
  ]);
  await Promise.resolve();
  const group = page.hosts[0]!;
  vi.advanceTimersByTime(47);
  expect(group.style[from]).toBe("translateY(-16px)");
  expect(limit.gap_s).toBe(0.6);
  vi.advanceTimersByTime(552);
  expect(group.children[1]!.getAttribute("data-lg-reveal")).toBe("wait");
  vi.advanceTimersByTime(1);
  expect(group.children[1]!.getAttribute("data-lg-reveal")).toBe("shown");
  vi.advanceTimersByTime(399);
  expect(page.entries[1]).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(page.entries[1]).toEqual([1000]);
  page.leave();
  expect(vi.getTimerCount()).toBe(0);
});

it("does not delay, stagger or loop a reduced-motion entrance", () => {
  const page = visit([{ list: "answer_list", look: {
    "motion.in.start": "scroll", "motion.in.delay_ms": 45, "motion.in.stagger_ms": 102, "motion.loop.effect": "float",
  } }], true);
  vi.advanceTimersByTime(0);
  expect(page.entries).toEqual([[0]]);
  expect(page.hosts.map(state)).toEqual(["done"]);
  expect(page.hosts.map(loop)).toEqual([null]);
  expect(page.hosts[0]!.children.map(state)).toEqual([null, null, null]);
});

it("keeps plain DOM and legacy slide timing, attributes and classes without stored looks on both visits", () => {
  const page = visit([{}, { motion: { enter: "slide", start: "delay", delay_s: 0.123, loop: "pulse" } }]);
  const plain = page.hosts[0]!, legacy = page.hosts[1]!;
  for (const begin of [0, 520]) {
    if (begin) page.enter();
    vi.advanceTimersByTime(119);
    expect(state(legacy)).toBe("pending");
    vi.advanceTimersByTime(1);
    expect(state(legacy)).toBe("in");
    expect(legacy.style[from]).toBe("translateX(24px)");
    vi.advanceTimersByTime(400);
    expect(Object.fromEntries(plain.attrs)).toEqual({
      class: "lg-btn lg-continue", "data-question-id": "p0", "data-component-type": "ContinueButton",
    });
    expect(plain.innerHTML).toBe("Go");
    expect(Object.fromEntries(legacy.attrs)).toEqual({
      class: "lg-btn lg-continue", "data-question-id": "p1", "data-component-type": "ContinueButton",
      "data-lg-motion": "done", "data-lg-motion-armed": "", "data-lg-loop": "pulse",
    });
    page.leave();
    expect(loop(legacy)).toBeNull();
  }
  expect(page.entries).toEqual([[], [120, 640]]);
});

it("plays a saved 60% Pop with a 15% overshoot and then a glow", () => {
  const page = visit([{ look: { "motion.in.type": "pop", "motion.in.scale_from": 0.6, "motion.in.bounce": 0.15,
    "motion.in.duration_ms": 300, "motion.loop.effect": "glow" } }]);
  const button = page.hosts[0]!;
  vi.advanceTimersByTime(10);
  expect(button.style[from]).toBe("scale(0.6)");
  expect(button.style["--lg-pop-peak"]).toBe("scale(1.15)");
  vi.advanceTimersByTime(300);
  expect(loop(button)).toBe("glow");
  page.leave();
  expect(button.style["--lg-pop-peak"]).toBeUndefined();
});

it("plays one 200ms pulse on each of three answers in turn", () => {
  const page = visit([{ list: "answer_list", look: { "motion.in.type": "none", "motion.loop.effect": "pulse",
    "motion.loop.duration_ms": 200, "motion.loop.repeat": "once", "motion.loop.in_turn": true } }]);
  const rows = page.hosts[0]!.children;
  for (const i of [0, 1, 2, 3]) {
    vi.advanceTimersByTime(i ? 200 : 1);
    expect(rows.map(loop)).toEqual(rows.map((_, j) => j === i ? "pulse" : null));
  }
});

it("starts the saved fade on a value change and stays visible before it", () => {
  const page = visit([{ look: { "motion.in.type": "fade", "motion.in.start": "change" } }]);
  vi.advanceTimersByTime(500);
  expect(page.entries[0]).toEqual([]);
  const el = page.hosts[0]!;
  expect(state(el)).not.toBe("pending");
  el.fire("change");
  vi.advanceTimersByTime(1);
  expect(page.entries[0]).toHaveLength(1);
});

it("after the entrance a saved exit pops to 125% and ends at 40%", () => {
  const page = visit([{ look: { "motion.in.type": "fade", "motion.in.duration_ms": 200,
    "motion.out.type": "pop", "motion.out.start": "after", "motion.out.scale_from": 0.4, "motion.out.bounce": 0.25 } }]);
  const animate = vi.fn(() => ({ cancel() {} }));
  Object.assign(page.hosts[0]!, { animate });
  vi.advanceTimersByTime(199);
  expect(animate).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(animate).toHaveBeenCalledWith([
    { opacity: 1, transform: "none" }, { transform: "scale(1.25)" }, { opacity: 0, transform: "scale(0.4)" },
  ], expect.objectContaining({ fill: "both" }));
});
