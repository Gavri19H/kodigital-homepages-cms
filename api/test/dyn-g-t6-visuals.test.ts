// T6 walk-fit round: G13 (pause while a pop-up is open, tick when full) and
// G14 (line words at start and end, Week 1..N axis), on the built l6 packs.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
}

// One page with the served Visual packs. Time and animation frames are driven by hand.
function page() {
  const doc = miniDocument('<html><body><section data-lg-section-id="loading"></section><section data-lg-section-id="pop"></section></body></html>');
  const [screen, popupScreen] = doc.querySelectorAll("section");
  const computed = (el: MiniNode) => ({ direction: "ltr", getPropertyValue: (key: string) => el.style[key] ?? "" });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let now = 0;
  const frames = new Map<number, (ms: number) => void>();
  let nextFrame = 0;
  const finished: string[] = [];
  const window = Object.assign(new EventTarget(), { __LG_DYN__: { register, vars: () => undefined, emit: vi.fn() } });
  const context = createContext({
    window, CustomEvent, getComputedStyle: computed, matchMedia: () => ({ matches: false }),
    document: { ...doc, createElementNS: (_ns: string, tag: string) => {
      const el = doc.createElement(tag);
      if (tag === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width: 340 }) });
      if (tag === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 6 });
      return el;
    } },
    performance: { now: () => now },
    requestAnimationFrame(callback: (ms: number) => void) { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame(id: number) { frames.delete(id); },
    setTimeout, clearTimeout,
  });
  // Run each served pack as a separate script in the same page.
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];

  function add(id: string, props: VisualProps, section = screen!) {
    const host = section.appendChild(doc.createElement("div"));
    host.setAttribute("data-lg-dyn", "Visual");
    host.setAttribute("data-lg-dyn-id", id);
    // The server's own first paint for this part.
    for (const child of [...parseHtml(visualDef.renderServer!({ props })).childNodes]) host.appendChild(child);
    Object.assign(host.querySelector(".lg-dyn-visual")!.style, computed(host));
    Object.assign(host, { dispatchEvent: (event: CustomEvent) => {
      if (event.type === EVENT_VISUAL_FINISHED) finished.push(event.detail.part);
      return true;
    } });
    expect(hooks.renderComponent({ type: "Visual", dyn_id: id, props, dyn: { vars: { spans: {} } } }, host)).toBe(true);
    return host;
  }
  return {
    add, finished, popupScreen: popupScreen!,
    enter: (id = "loading", el = screen!) => hooks.screenEnter(0, { section_public_id: id }, el),
    // Run every pending frame at the given time.
    at(ms: number) {
      now = ms;
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach(callback => callback(ms));
    },
    pending: () => frames.size,
    // The moments L7 emits on window when a pop-up opens and closes.
    popup(name: "popup_shown" | "popup_closed", detail: Record<string, unknown>) {
      window.dispatchEvent(new CustomEvent(name, { detail }));
    },
  };
}

function loader(extra: Partial<VisualProps["fill"]> = {}, bars: Partial<NonNullable<VisualProps["bars"]>> = {}): VisualProps {
  const props = defaultVisualProps("bars");
  return {
    ...props,
    fill: { ...props.fill, mode: "time", seconds: 2, show: "percent", ...extra },
    bars: { ...props.bars!, items: [{ label: "Analyzing your answers", value: { num: 100 } }], ...bars },
  };
}

const width = (host: MiniNode) => host.querySelector("[data-lg-dyn-bars]")!.children[0]!.children[1]!.children[0]!.style.width;

describe("G13 Pause while a pop-up is open", () => {
  it("holds the fill and its finish while a pop-up is open over the screen, then continues where it stopped", () => {
    const p = page();
    const host = p.add("bar", loader({ pause_for_popup: true }));
    p.enter();
    p.at(500);
    expect(width(host)).toBe("25%");
    p.popup("popup_shown", { popup: "pop" });
    expect(p.pending()).toBe(0);
    p.at(1500);
    expect(width(host)).toBe("25%");
    p.popup("popup_closed", { popup: "pop", reason: "x" });
    p.at(2000);
    expect(width(host)).toBe("50%");
    p.at(2500);
    expect(p.finished).toEqual([]);
    p.at(3000);
    expect(width(host)).toBe("100%");
    expect(p.finished).toEqual(["bar"]);
  });

  it("keeps running by default, and keeps running a Visual inside the pop-up itself", () => {
    const p = page();
    const plain = p.add("plain", loader());
    const inside = p.add("inside", loader({ pause_for_popup: true }), p.popupScreen);
    p.enter();
    p.enter("pop", p.popupScreen);
    p.at(500);
    p.popup("popup_shown", { popup: "pop" });
    p.at(1000);
    expect(width(plain)).toBe("50%");
    expect(width(inside)).toBe("50%");
    p.at(2000);
    expect(p.finished.sort()).toEqual(["inside", "plain"]);
  });

  it("starts held when its screen shows while a pop-up is still open", () => {
    const p = page();
    const host = p.add("bar", loader({ pause_for_popup: true }));
    p.popup("popup_shown", { popup: "pop" });
    p.enter();
    p.at(1000);
    expect(width(host)).toBe("0%");
    p.popup("popup_closed", { popup: "pop" });
    p.at(2000);
    expect(width(host)).toBe("50%");
  });
});

describe("G13 Tick when full", () => {
  it("shows a tick in place of the bar's percent once that bar has filled, and none by default", () => {
    const p = page();
    const items = ["Analyzing your answers", "Selecting exercises"].map(label => ({ label, value: { num: 100 } }));
    const host = p.add("bars", loader({}, { items, tick: true }));
    const plain = p.add("plain", loader({}, { items }));
    p.enter();
    p.at(1400); // t = 0.7: the first bar is full, the second is not.
    const rows = host.querySelector("[data-lg-dyn-bars]")!.children;
    const tick = (row: MiniNode) => row.querySelector("[data-lg-dyn-bar-tick]")!;
    const percent = (row: MiniNode) => row.children[1]!.children[1]!;
    expect(tick(rows[0]!).hidden).toBe(false);
    expect(tick(rows[0]!).textContent).toBe("✓");
    expect(tick(rows[0]!).style.color).toBe("var(--lg-success)");
    expect(percent(rows[0]!).hidden).toBe(true);
    expect(tick(rows[1]!).hidden).toBe(true);
    expect(percent(rows[1]!).hidden).toBe(false);
    expect(rows[0]!.children[0]!.textContent).toBe("Analyzing your answers✓");
    expect(plain.querySelector("[data-lg-dyn-bar-tick]")).toBeNull();
    p.at(2000);
    expect(rows.map(row => tick(row).hidden)).toEqual([false, false]);
  });
});

describe("G14 Line words and week axis", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 8, 12), toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  function line(settings: Partial<NonNullable<VisualProps["line"]>>, axis?: VisualProps["axis_ticks"]): VisualProps {
    const props = defaultVisualProps("line");
    return { ...props, start: { num: 90 }, end: { num: 82 }, line: { ...props.line!, ...settings }, ...(axis && { axis_ticks: axis }) };
  }
  const texts = (host: MiniNode) => host.querySelectorAll("text").map(el => el.textContent);

  it("writes the two words at the first and last point and Week 1..N under the points, with no numbers", () => {
    const p = page();
    const host = p.add("chart", line({ labels: "words", start_word: "Now", end_word: "After 4 weeks" }, { weeks: true }));
    p.enter();
    p.at(1000);
    expect(texts(host)).toEqual(["Now", "After 4 weeks", "Week 1", "Week 2", "Week 3", "Week 4"]);
    const ticks = host.querySelectorAll("text").slice(2);
    expect(new Set(ticks.map(el => el.getAttribute("y")))).toEqual(new Set(["191"]));
  });

  it("keeps the numbers and no axis by default", () => {
    const p = page();
    const host = p.add("chart", line({}));
    p.enter();
    p.at(1000);
    expect(texts(host)).toEqual(["90", "82"]);
  });

  it("accepts and projects the new settings only when set", () => {
    const props = line({ labels: "words", start_word: "Now", end_word: "After 4 weeks" }, { weeks: true });
    const fill = { ...props.fill, pause_for_popup: true };
    const base = defaultVisualProps("bars");
    const bars = { ...base, fill, bars: { ...base.bars!, tick: true } };
    expect(validateVisualProps({ ...props, fill })).toEqual([]);
    expect(validateVisualProps(bars)).toEqual([]);
    expect(projectVisualProps({ ...props, fill })).toEqual({ ...props, fill });
    expect(projectVisualProps(bars)).toEqual(bars);
    expect(projectVisualProps(base)).toStrictEqual(base);
    expect(Object.keys(projectVisualProps(defaultVisualProps("line")).fill)).toEqual(["mode", "seconds", "show"]);
    expect(validateVisualProps({ ...props, line: { ...props.line!, labels: "tags" } })).toMatchObject([{ path: "props.line.labels" }]);
    expect(validateVisualProps({ ...props, line: { ...props.line!, start_word: "x".repeat(41) } })).toMatchObject([{ path: "props.line.start_word" }]);
    expect(validateVisualProps({ ...props, axis_ticks: { weeks: "yes" } })).toMatchObject([{ path: "props.axis_ticks.weeks" }]);
    expect(validateVisualProps({ ...bars, fill: { ...fill, pause_for_popup: 1 } })).toMatchObject([{ path: "props.fill.pause_for_popup" }]);
    expect(validateVisualProps({ ...bars, bars: { ...bars.bars, tick: "on" } })).toMatchObject([{ path: "props.bars.tick" }]);
  });
});
