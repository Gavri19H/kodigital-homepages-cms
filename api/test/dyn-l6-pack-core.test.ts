import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { EVENT_DYN_VARS, EVENT_UNIT_CHOSEN, EVENT_VISUAL_FINISHED, GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";

type Section = { section_public_id: string };
interface Hooks {
  boot(engine: { config: { sections: Section[] } }): void;
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: Section, el: MiniNode): void;
  screenLeave(index: number, section: Section): void;
  answer(key: string, value: unknown): void;
}

function ring(props: Partial<VisualProps> = {}): VisualProps {
  return { ...defaultVisualProps("ring"), ...props };
}
const timed: VisualProps["fill"] = { mode: "time", seconds: 15, show: "percent" };
const numbered: VisualProps["fill"] = { mode: "value", seconds: 0.8, show: "number" };
const count = (host: MiniNode) => host.querySelector("[data-lg-dyn-count]")!.textContent;
const message = (host: MiniNode) => host.querySelector("[data-lg-dyn-message]")!;
const arc = (host: MiniNode) => host.querySelector("circle[stroke-dasharray]")!;
function fraction(host: MiniNode) {
  const circle = arc(host);
  return 1 - Number(circle.getAttribute("stroke-dashoffset")) / Number(circle.getAttribute("stroke-dasharray"));
}

interface TextServices {
  c?(hook: "formatText", raw: string, comp: { dyn?: { vars?: { spans?: Record<string, VarSpan> } } }): string;
  format?(value: number | string, format?: string, ref?: string): string;
}

function page(reduced = false, text: TextServices = {}) {
  const doc = miniDocument("<html><body></body></html>");
  const now = () => Date.now();
  const raf = vi.fn((callback: (time: number) => void) => setTimeout(() => callback(now()), 10));
  const values = new Map<string, unknown>();
  const emit = vi.fn();
  const finished = vi.fn();
  const vars = vi.fn((ref: string) => values.get(ref));
  let hooks!: Hooks;
  const register = vi.fn((lane: string, installed: Hooks) => { if (lane === "l6") hooks = installed; });
  const computed = (node: MiniNode) => ({
    getPropertyValue: (key: string) => node.style[key] ?? "",
  });
  const createElementNS = vi.fn((_namespace: string, tag: string) => doc.createElement(tag));
  const matchMedia = vi.fn((query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }));
  const events = new EventTarget();
  function changed(...ids: string[]) {
    events.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));
  }
  const context = createContext({
    window: {
      __LG_DYN__: { register, vars, emit, c: text.c }, [GLOBAL_TEXT]: text.format && { format: text.format },
      addEventListener: events.addEventListener.bind(events),
    },
    document: { ...doc, createElementNS },
    getComputedStyle: computed, matchMedia, performance: { now }, requestAnimationFrame: raf,
    cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  expect(register.mock.calls.filter(([lane]) => lane === "l6")).toEqual([["l6", hooks]]);
  hooks.boot({ config: { sections: [] } });

  const screens = new Map<string, MiniNode>();
  function screen(id: string) {
    let el = screens.get(id);
    if (!el) {
      el = doc.createElement("section");
      el.setAttribute("data-lg-section-id", id);
      doc.body!.appendChild(el);
      screens.set(id, el);
      el.addEventListener(EVENT_VISUAL_FINISHED, event => {
        const { target, bubbles, detail } = event as MiniEvent & CustomEvent;
        finished({ on: id, from: target.getAttribute("data-lg-dyn-id"), bubbles, detail });
      });
    }
    return el;
  }
  function add(part: string, props: VisualProps, options: {
    section?: string; featureColor?: unknown; spans?: Record<string, VarSpan>;
  } = {}) {
    const host = doc.createElement("div");
    host.setAttribute("data-lg-dyn", "Visual");
    host.setAttribute("data-lg-dyn-id", part);
    screen(options.section ?? "screen").appendChild(host);
    host.innerHTML = visualDef.renderServer!({ props, design_overrides: { featureColor: options.featureColor } });
    const root = host.querySelector(".lg-dyn-visual")!;
    for (const declaration of root.getAttribute("style")!.split(";")) {
      const [key, value] = declaration.split(":");
      root.style[key!] = value!;
    }
    Object.assign(root.style, computed(root));
    Object.assign(host, {
      dispatchEvent(event: CustomEvent) {
        const init = { target: host, detail: event.detail, bubbles: event.bubbles };
        return !host.fire(event.type, init).defaultPrevented;
      },
    });
    expect(hooks.renderComponent({
      type: "Visual", dyn_id: part, props, dyn: { vars: { spans: options.spans } },
    }, host)).toBe(true);
    return host;
  }
  return {
    doc, hooks, add, values, emit, finished, vars, raf, createElementNS, changed,
    chooseUnit(key: string, unit: string) {
      events.dispatchEvent(new CustomEvent(EVENT_UNIT_CHOSEN, { detail: { question_key: key, unit } }));
    },
    enter(id = "screen") { hooks.screenEnter(0, { section_public_id: id }, screen(id)); },
    leave(id = "screen") { hooks.screenLeave(0, { section_public_id: id }); },
    answer(key: string, value: unknown) {
      values.set(`answer:${key}`, value);
      changed(`answer:${key}`); // L1's notification during the engine's answer hook.
      hooks.answer(key, value);
    },
  };
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe("the visitor's L6 pack", () => {
  it("counts the portion of the track drawn by a value ring at each frame", () => {
    const format = vi.fn((n: string | number) => `${Math.round(Number(n) * 100)}%`);
    const p = page(false, { format });
    p.values.set("answer:steps", 60);
    p.values.set("calc:target", 100);
    const host = p.add("value", ring({
      end: { var: "answer:steps" }, max: { var: "calc:target" },
      fill: { mode: "value", seconds: 1, show: "percent" },
    }));
    p.enter();
    for (const expected of [0.3, 0.6]) {
      vi.advanceTimersByTime(500);
      expect(fraction(host)).toBeCloseTo(expected);
      expect.soft(count(host)).toBe(`${Math.round(expected * 100)}%`);
      expect.soft(format).toHaveBeenCalledWith(expected, "percent", undefined);
    }
    p.answer("steps", 250);
    expect(fraction(host)).toBe(1);
    expect(count(host)).toBe("100%");
    p.answer("steps", -2);
    expect(fraction(host)).toBe(0);
    expect(count(host)).toBe("0%");
  });

  it("draws and counts zero when a positive value has a zero target", () => {
    const p = page(true);
    const host = p.add("zero-target", ring({
      end: { num: 60 }, max: { num: 0 }, fill: { mode: "value", seconds: 1, show: "percent" },
    }));
    p.enter();
    expect.soft(fraction(host)).toBe(0);
    expect(count(host)).toBe("0%");
  });

  it.each(["cycle", "line"] as const)("counts completed drawing time for a %s without a numeric target", kind => {
    const p = page();
    const props = defaultVisualProps(kind);
    if (kind === "line") props.end = { num: 0 };
    const host = p.add("drawing", { ...props, fill: { mode: "value", seconds: 0.6, show: "percent" } });
    p.enter();
    vi.advanceTimersByTime(100);
    expect.soft(count(host)).toBe("16%");
    vi.advanceTimersByTime(500);
    expect(count(host)).toBe("100%");
  });

  it("counts a line value against its authored target when one is present", () => {
    const p = page();
    const host = p.add("capped-line", {
      ...defaultVisualProps("line"), end: { num: 60 }, max: { num: 120 },
      fill: { mode: "value", seconds: 1, show: "percent" },
    });
    p.enter();
    vi.advanceTimersByTime(500);
    expect(count(host)).toBe("25%");
    vi.advanceTimersByTime(500);
    expect(count(host)).toBe("50%");
  });

  it("refreshes the displayed unit at the current frame and finishes once on the original deadline", () => {
    let pounds = false;
    const format = vi.fn((value: number | string) => pounds ? `${Math.round(Number(value) * 2.205)} lbs` : `${value} kg`);
    const p = page(false, { format });
    const key = "current_weight";
    p.values.set(`answer:${key}`, 80);
    const input = Object.assign(new EventTarget(), { value: "80" });
    input.addEventListener("change", () => p.answer(key, input.value));
    function switchUnit(unit: "lbs" | "kg") {
      pounds = unit === "lbs";
      p.chooseUnit(key, unit);
      p.changed("ready:unit_weight");
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const host = p.add("weight", ring({ end: { var: `answer:${key}` }, fill: numbered }));
    p.enter();
    vi.advanceTimersByTime(200);
    expect.soft(count(host)).toBe("20 kg");
    expect(fraction(host)).toBeCloseTo(0.2);
    const frames = p.raf.mock.calls.length;
    switchUnit("lbs");
    expect.soft(count(host)).toBe("44 lbs");
    expect(fraction(host)).toBeCloseTo(0.2);
    expect(p.raf).toHaveBeenCalledTimes(frames);
    vi.advanceTimersByTime(200);
    expect.soft(count(host)).toBe("88 lbs");
    expect(fraction(host)).toBeCloseTo(0.4);
    expect(p.finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect.soft(count(host)).toBe("176 lbs");
    expect(fraction(host)).toBeCloseTo(0.8);
    expect(p.finished).toHaveBeenCalledTimes(1);
    p.changed();
    vi.advanceTimersByTime(800);
    expect(p.finished).toHaveBeenCalledTimes(1);
    expect(p.emit).toHaveBeenCalledTimes(1);

    p.leave();
    p.enter();
    vi.advanceTimersByTime(200);
    input.value = "60";
    switchUnit("kg");
    expect(count(host)).toBe("60 kg");
    expect(fraction(host)).toBeCloseTo(0.6);
    vi.advanceTimersByTime(599);
    expect(p.finished).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(p.finished).toHaveBeenCalledTimes(2);
  });

  it("expires an automatic unit choice before a later answer notification", async () => {
    const p = page();
    p.values.set("answer:weight", "80");
    const host = p.add("weight", ring({ end: { var: "answer:weight" }, fill: numbered }));
    p.enter();
    vi.advanceTimersByTime(200);
    p.chooseUnit("weight", "kg");
    p.changed("ready:unit_weight");
    expect(fraction(host)).toBeCloseTo(0.2);
    await Promise.resolve();
    p.answer("weight", "80");
    expect(fraction(host)).toBeCloseTo(0.8);
  });

  it("formats the counting number in the picked answer's visitor unit throughout the animation", () => {
    const format = vi.fn((value: number | string) => `${value} kg`);
    const p = page(false, { format });
    p.values.set("answer:weight", 80);
    const host = p.add("weight", ring({ end: { var: "answer:weight" }, fill: numbered }));
    p.enter();
    for (const expected of [40, 80]) {
      vi.advanceTimersByTime(400);
      expect.soft(count(host)).toBe(`${expected} kg`);
      expect.soft(format).toHaveBeenCalledWith(expected, "unit_visitor", "answer:weight");
    }
  });

  it("passes fractional frames to the selected number format even for an integer target", () => {
    const format = vi.fn((value: number | string) => Number(value).toFixed(2));
    const p = page(false, { format });
    p.values.set("answer:value", 3);
    const host = p.add("number", ring({ end: { var: "answer:value" }, fill: numbered }), {
      spans: { n: { var: "answer:value", format: "dec2" } },
    });
    p.enter();
    vi.advanceTimersByTime(400);
    expect.soft(count(host)).toBe("1.50");
    expect.soft(format).toHaveBeenCalledWith(1.5, "dec2", "answer:value");
    vi.advanceTimersByTime(400);
    expect(count(host)).toBe("3.00");
  });

  it("uses the text hook with each template's span formats for ring messages and cycle labels", () => {
    const raw = "Goal on {{v:d}}";
    const spans = { d: { var: "answer:date", format: "date_md_long" } };
    const c = vi.fn<NonNullable<TextServices["c"]>>((_hook, text) => text === raw ? "Goal on March 1" : text);
    const p = page(true, { c });
    p.values.set("answer:date", "2027-03-01");
    const host = p.add("ring", ring({ title: raw, fill: { ...numbered, messages: [raw] } }), { spans });
    const props = defaultVisualProps("cycle");
    props.cycle!.nodes[0]!.label = raw;
    const cycle = p.add("cycle", props, { spans });
    p.enter();
    expect.soft(message(host).textContent).toBe("Goal on March 1");
    expect.soft(host.querySelector(".lg-dyn-visual")!.getAttribute("aria-label")).toBe("Goal on March 1");
    expect.soft(cycle.querySelector("span")!.textContent).toBe("Goal on March 1");
    for (const part of ["ring", "cycle"]) {
      expect(c).toHaveBeenCalledWith("formatText", raw, expect.objectContaining({ dyn_id: part, dyn: { vars: { spans } } }));
    }
  });

  it("draws the timed ring, centers one count and shows each message for its share of 15 seconds", () => {
    const p = page();
    const messages = ["Reading answers", "Building your plan", "Finishing up"];
    const host = p.add("loading", ring({ title: "  Your plan  ", fill: { ...timed, messages } }));
    expect(host.querySelector("svg")!.getAttribute("viewBox")).toBe("0 0 220 220");
    expect(p.createElementNS.mock.calls.map(([namespace]) => namespace)).toEqual(Array(3).fill("http://www.w3.org/2000/svg"));
    expect(host.querySelectorAll("circle")).toHaveLength(2);
    expect(arc(host).getAttribute("stroke-linecap")).toBe("round");
    expect(arc(host).getAttribute("transform")).toBe("rotate(-90 110 110)");
    expect(fraction(host)).toBeCloseTo(0);
    expect(count(host)).toBe("0%");
    expect(p.emit).not.toHaveBeenCalled();
    p.enter();
    expect(p.emit).toHaveBeenCalledExactlyOnceWith("visual_started", {
      part: "loading", kind: "ring", section: "screen", visual_name: "Your plan",
    });
    expect(message(host).getAttribute("aria-live")).toBe("polite");
    expect(host.querySelectorAll("[data-lg-dyn-count]")).toHaveLength(1);
    expect(host.querySelector("[data-lg-dyn-count]")!.style.gridArea).toBe("1 / 1");
    for (const [index, text] of messages.entries()) {
      vi.advanceTimersByTime(index === 0 ? 2500 : 5000);
      expect(message(host).textContent).toBe(text);
      const progress = Date.now() / 15000;
      expect(count(host)).toBe(`${Math.floor(progress * 100)}%`);
      expect(fraction(host)).toBeCloseTo(progress);
      expect(p.finished).not.toHaveBeenCalled();
    }
    vi.advanceTimersByTime(2500);
    expect(count(host)).toBe("100%");
    expect(fraction(host)).toBe(1);
    expect(p.finished).toHaveBeenCalledExactlyOnceWith({
      on: "screen", from: "loading", bubbles: true, detail: { part: "loading", section: "screen" },
    });
    vi.advanceTimersByTime(15000);
    expect(p.finished).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels on leave and starts a fresh fill on every visit, including after a completed visit", () => {
    const p = page();
    const host = p.add("loading", ring({ title: "  ", fill: timed }));
    p.enter();
    vi.advanceTimersByTime(3000);
    expect(count(host)).toBe("20%");
    p.leave();
    vi.advanceTimersByTime(15000);
    expect(p.finished).not.toHaveBeenCalled();
    expect(count(host)).toBe("20%");
    for (const visit of [1, 2]) {
      p.enter();
      expect(count(host)).toBe("0%");
      vi.advanceTimersByTime(15000);
      expect(p.finished).toHaveBeenCalledTimes(visit);
      p.leave();
    }
    expect(p.emit).toHaveBeenCalledTimes(3);
    expect(p.emit).toHaveBeenLastCalledWith("visual_started", {
      part: "loading", kind: "ring", section: "screen", visual_name: "ring",
    });
  });

  it("counts to the picked 7,500 steps and fills three quarters of the track in 0.8 seconds", () => {
    const p = page();
    p.values.set("answer:steps", "7500");
    p.values.set("calc:limit", 10000);
    const host = p.add("steps", ring({ end: { var: "answer:steps" }, max: { var: "calc:limit" }, fill: numbered }));
    p.enter();
    p.vars.mockClear();
    vi.advanceTimersByTime(400);
    expect(count(host)).toBe((3750).toLocaleString());
    expect(fraction(host)).toBeCloseTo(0.375);
    vi.advanceTimersByTime(400);
    expect(count(host)).toBe((7500).toLocaleString());
    expect(fraction(host)).toBeCloseTo(0.75);
    expect(p.vars).not.toHaveBeenCalled();
    expect(p.finished).toHaveBeenCalledTimes(1);
  });

  it("refreshes an answered value and literal message text without restarting or advancing the screen early", () => {
    const p = page();
    const props = ring({ end: { var: "answer:steps" }, max: { num: 10 },
      fill: { ...numbered, messages: ["Starting", "Goal: {{v:label}}"] } });
    const options = { spans: { label: { var: "answer:label" } } };
    const host = p.add("p0", props, options);
    const hidden = p.add("p0", props, { ...options, section: "later" });
    p.enter();
    vi.advanceTimersByTime(200);
    p.answer("steps", 7.5);
    p.answer("label", "<b>x</b>");
    expect(count(host)).toBe((7.5).toLocaleString());
    expect(fraction(host)).toBeCloseTo(0.75);
    expect(message(host).textContent).toBe("Goal: <b>x</b>");
    expect(message(host).innerHTML).toBe("Goal: &lt;b&gt;x&lt;/b&gt;");
    expect(count(hidden)).toBe("0");
    expect(fraction(hidden)).toBe(0);
    const frames = p.raf.mock.calls.length;
    vi.advanceTimersByTime(599);
    expect(p.raf).toHaveBeenCalledTimes(frames);
    expect(fraction(host)).toBeCloseTo(0.75);
    expect(p.finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    p.answer("steps", 0);
    expect(count(host)).toBe("0");
    expect(fraction(host)).toBe(0);
    expect(p.finished).toHaveBeenCalledTimes(1);
    p.leave();
    p.answer("steps", 5);
    p.enter("later");
    vi.advanceTimersByTime(800);
    expect(count(hidden)).toBe("5");
    expect(fraction(hidden)).toBeCloseTo(0.5);
    expect(count(host)).toBe("0");
    expect(p.finished).toHaveBeenLastCalledWith({
      on: "later", from: "p0", bubbles: true, detail: { part: "p0", section: "later" },
    });
  });

  it("finishes reduced motion on the next tick, and can leave before that tick", () => {
    const p = page(true);
    const host = p.add("reduced", ring({ fill: { ...timed, messages: ["First", "Last"] } }));
    p.enter();
    expect([count(host), message(host).textContent, fraction(host)]).toEqual(["100%", "Last", 1]);
    expect(p.finished).not.toHaveBeenCalled();
    p.leave();
    vi.advanceTimersByTime(0);
    expect(p.finished).not.toHaveBeenCalled();
    p.enter();
    vi.advanceTimersByTime(0);
    expect(p.finished).toHaveBeenCalledTimes(1);
    p.answer("steps", 10);
    vi.advanceTimersByTime(15000);
    expect(p.finished).toHaveBeenCalledTimes(1);
    expect(p.raf).not.toHaveBeenCalled();
  });

  it("lets a finish listener leave its screen and cancel a sibling's pending completion", () => {
    const p = page();
    const props = ring({ fill: { ...timed, seconds: 1 } });
    p.add("first", props);
    p.add("second", ring({ fill: { ...timed, seconds: 2 } }));
    p.add("second", props, { section: "also-visible" });
    p.doc.querySelector('[data-lg-section-id="screen"]')!.addEventListener(EVENT_VISUAL_FINISHED, () => p.leave());
    p.enter();
    p.enter("also-visible");
    vi.advanceTimersByTime(100);
    p.answer("steps", 30);
    vi.advanceTimersByTime(2000);
    expect(p.finished.mock.calls.map(([event]) => event.detail)).toEqual([
      { part: "first", section: "screen" }, { part: "second", section: "also-visible" },
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops starting sibling Visuals if the first started moment leaves the screen", () => {
    const p = page();
    p.add("first", ring({ fill: timed }));
    p.add("second", ring({ fill: timed }));
    p.emit.mockImplementationOnce(() => p.leave());
    p.enter();
    vi.advanceTimersByTime(15000);
    expect(p.emit).toHaveBeenCalledTimes(1);
    expect(p.finished).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["2026-12-07", undefined, Date.UTC(2026, 11, 7), 1],
    ["not a number", 100, 0, 0],
    [undefined, undefined, 0, 0],
    [0, 0, 0, 0],
    [-4, 10, -4, 0],
    [20, 10, 20, 1],
  ] as const)("resolves %s with maximum %s to a finite count and clamped arc", (raw, max, end, expected) => {
    const p = page(true);
    p.values.set("ready:goal", raw);
    const host = p.add("value", ring({ end: { var: "ready:goal" }, max: max === undefined ? undefined : { num: max }, fill: numbered }));
    p.enter();
    expect(count(host)).toBe(end.toLocaleString());
    expect(fraction(host)).toBe(expected);
  });

  it("handles an unknown kind without drawing or emitting a visit and declines other component types", () => {
    const p = page();
    const host = p.add("future", { ...ring(), kind: "future" } as unknown as VisualProps);
    expect(p.hooks.renderComponent({ type: "TextBlock", props: {} }, host)).toBe(false);
    p.enter();
    expect(host.querySelector("svg, [data-lg-dyn-count], [data-lg-dyn-message]")).toBeNull();
    expect(p.emit).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Visual design colours", () => {
  it.each([
    ["accent", "--lg-dyn-visual-line:var(--lg-dyn-role-accent);"],
    ["#123456", "--lg-dyn-visual-line:#123456;"],
    ["#abc", "--lg-dyn-visual-line:#abc;"],
    ["#112233aa", "--lg-dyn-visual-line:#112233aa;"],
    ["accent;display:none", ""], ["#123456;display:none", ""], [null, ""], [undefined, ""],
  ])("writes only a theme role or hex to the first paint for %s", (featureColor, prefix) => {
    const overrides = featureColor === undefined ? {} : { design_overrides: { featureColor } };
    expect(visualDef.renderServer!({ props: ring(), ...overrides })).toBe(
      `<div class="lg-dyn-visual lg-dyn-visual--ring" role="img" aria-label="ring" style="${prefix}min-height:220px"></div>`,
    );
  });

  it.each(["accent", "#30844a"])("paints the inherited line from theme %s beside the role and hex overrides", theme => {
    const p = page();
    p.doc.documentElement.style["--lg-dyn-visuals-line"] = theme;
    p.doc.documentElement.style["--lg-dyn-visuals-track"] = "primary-wash";
    const props = ring({ fill: numbered });
    const inherited = p.add("inherited", props);
    const role = p.add("role", props, { featureColor: "accent" });
    const hex = p.add("hex", props, { featureColor: "#123456" });
    // Changing the inline declaration after mounting cannot change the captured override.
    role.querySelector(".lg-dyn-visual")!.style["--lg-dyn-visual-line"] = "#aabbcc";
    p.enter();
    expect(arc(inherited).getAttribute("stroke")).toBe(theme === "accent" ? "var(--lg-accent)" : theme);
    expect(arc(role).getAttribute("stroke")).toBe("var(--lg-dyn-role-accent)");
    expect(arc(hex).getAttribute("stroke")).toBe("#123456");
    for (const host of [inherited, role, hex]) {
      expect(host.querySelector("circle")!.getAttribute("stroke")).toBe("var(--lg-primary-wash)");
      expect(host.querySelector("[data-lg-dyn-count]")!.style.color).toBe("currentColor");
    }
  });

  it("uses the L6 default line and track when the document has no Visuals theme declarations", () => {
    const p = page();
    const host = p.add("defaults", ring());
    expect(arc(host).getAttribute("stroke")).toBe("var(--lg-primary)");
    expect(host.querySelector("circle")!.getAttribute("stroke")).toBe("var(--lg-border)");
  });
});
