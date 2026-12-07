import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Line = NonNullable<VisualProps["line"]>;
interface Hooks {
  renderComponent(comp: {
    type: string;
    dyn_id: string;
    props: VisualProps;
    dyn: { vars: { spans: Record<string, VarSpan> } };
  }, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, el: MiniNode): void;
  answer(key: string, value: unknown): void;
}

function page(reduced = false, { width = 340, textWidth = 0, bubbleHeight = 0, direction = "ltr" } = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="projection"></section></body></html>');
  const screen = doc.querySelector("section")!;
  const later = doc.body!.appendChild(doc.createElement("section"));
  later.setAttribute("data-lg-section-id", "later");
  later.hidden = true;
  const metrics = { width, textWidth, bubbleHeight };
  const observers = new Set<ChartObserver>();
  class ChartObserver {
    targets = new Set<MiniNode>();
    constructor(public notify: () => void) { observers.add(this); }
    observe(target: MiniNode) { this.targets.add(target); }
    disconnect() { observers.delete(this); }
  }
  const values = new Map<string, unknown>([["answer:goal", 65], ["answer:habit", "weight"]]);
  const animate = vi.fn();
  let hooks!: Hooks;
  const register = vi.fn((lane: string, installed: Hooks) => { if (lane === "l6") hooks = installed; });
  const computed = (node: MiniNode) => ({ direction, getPropertyValue: (key: string) => node.style[key] ?? "" });
  doc.documentElement.style["--lg-dyn-visuals-good"] = "#237a52";
  doc.documentElement.style["--lg-dyn-visuals-highlight"] = "primary-dark";
  const browser = Object.assign(new EventTarget(), { __LG_DYN__: { register, vars: (ref: string) => values.get(ref), emit: vi.fn() } });
  const context = createContext({
    window: browser,
    document: {
      ...doc,
      createElement(tag: string) {
        const el = Object.assign(doc.createElement(tag), { animate });
        return Object.defineProperty(el, "offsetHeight", {
          get: () => el.hasAttribute("data-lg-dyn-line-callout") && !el.closest("[hidden]") ? metrics.bubbleHeight : 0,
        });
      },
      createElementNS(_namespace: string, tag: string) {
        const el = doc.createElement(tag);
        Object.defineProperty(el, "isConnected", { get: () => !!el.closest("html") });
        if (tag === "svg") Object.assign(el, {
          getBoundingClientRect: () => ({ width: el.closest("[hidden]") ? 0 : metrics.width }),
        });
        if (tag === "text") Object.assign(el, { getComputedTextLength: () => el.closest("[hidden]") ? 0 : metrics.textWidth });
        return el;
      },
    },
    Date, getComputedStyle: computed, ResizeObserver: ChartObserver,
    matchMedia: (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }),
    performance: { now: Date.now },
    requestAnimationFrame: (cb: (now: number) => void) => setTimeout(() => cb(Date.now()), 10),
    cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, CustomEvent,
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  expect(register.mock.calls.filter(([lane]) => lane === "l6")).toEqual([["l6", hooks]]);

  function add(id: string, line: Partial<Line>, spans: Record<string, VarSpan> = {}, section = screen) {
    const defaults = defaultVisualProps("line");
    const goal = { var: "answer:goal" } as const;
    const props: VisualProps = { ...defaults, start: { num: 80 }, end: goal,
      line: { ...defaults.line!, points: 5, labels: "none", ...line } };
    const host = section.appendChild(doc.createElement("div"));
    host.setAttribute("data-lg-dyn", "Visual");
    host.setAttribute("data-lg-dyn-id", id);
    host.innerHTML = visualDef.renderServer!({ props });
    const root = host.querySelector(".lg-dyn-visual")!;
    Object.assign(root.style, computed(root));
    Object.assign(host, { dispatchEvent: () => true });
    const dyn = { vars: { spans: { g: goal, h: { var: "answer:habit" }, ...spans } } };
    expect(hooks.renderComponent({ type: "Visual", dyn_id: id, props, dyn }, host)).toBe(true);
    return host;
  }
  return {
    add, animate, values, later,
    changed(ref: string) { browser.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: [ref] } })); },
    enter(section = screen) {
      hooks.screenEnter(section === screen ? 0 : 1, { section_public_id: section.getAttribute("data-lg-section-id")! }, section);
    },
    observed(target: MiniNode) { return Array.from(observers).some(observer => observer.targets.has(target)); },
    resize(target: MiniNode, next: Partial<typeof metrics>) {
      Object.assign(metrics, next);
      for (const observer of observers) if (observer.targets.has(target)) observer.notify();
    },
    answer(key: string, value: unknown) {
      values.set(`answer:${key}`, value);
      hooks.answer(key, value);
    },
  };
}

const zoneSelector = "[data-lg-dyn-line-zone]";
const calloutSelector = "[data-lg-dyn-line-callout]";
const maintain = { after: "end", label: "Maintain {{v:h}}" } as const;
const goal = { point: "end", text: "Goal {{v:g}} kg" } as const;
const dots = (host: MiniNode) => host.querySelectorAll("g[data-lg-dyn-plot] circle");
const curve = (host: MiniNode) => host.querySelector("g[data-lg-dyn-plot] path[stroke-dasharray]")!;

function attr(el: MiniNode, name: string) {
  const value = el.getAttribute(name);
  expect(value).not.toBeNull();
  return Number(value);
}

function expectBubbleAt(host: MiniNode, dot: MiniNode) {
  const bubble = host.querySelector(calloutSelector)!;
  const [, , width, height] = host.querySelector("svg[viewBox]")!.getAttribute("viewBox")!.split(" ").map(Number);
  const x = 100 * attr(dot, "cx") / width!;
  expect(bubble.style.left).toMatch(/%$/);
  expect(bubble.style.top).toMatch(/%$/);
  expect(parseFloat(bubble.style.left!)).toBeCloseTo(Math.min(92, Math.max(8, x)));
  expect(parseFloat(bubble.style.top!)).toBeCloseTo(100 * attr(dot, "cy") / height!);
  return bubble;
}

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("VI-06 Line zone and callout", () => {
  it("leaves room for Maintain weight after the Goal 65 kg point and fills both labels from picked answers", () => {
    const p = page(false, { textWidth: 100 });
    const plain = p.add("plain", {});
    const host = p.add("goal", { zone: maintain, callout: goal });
    p.enter();
    vi.advanceTimersByTime(1000);

    const left = attr(dots(plain)[0]!, "cx");
    const right = attr(dots(plain).at(-1)!, "cx");
    const endpoint = dots(host).at(-1)!;
    const x = attr(endpoint, "cx");
    const y = attr(endpoint, "cy");
    expect(x).toBeCloseTo(left + 0.58 * (right - left));
    const end = curve(host).getAttribute("d")!.split(" ").slice(-2).map(Number);
    expect(end).toEqual([x, y]);

    const zone = host.querySelector(zoneSelector)!;
    const band = zone.querySelector("rect")!;
    expect(attr(band, "x")).toBe(x);
    expect(attr(band, "x") + attr(band, "width")).toBeCloseTo(right);
    expect(attr(band, "y")).toBe(y);
    expect(attr(band, "height")).toBeCloseTo(0.2 * (168 - 16));
    expect(attr(band, "fill-opacity")).toBe(0.09);
    expect(band.getAttribute("fill")).toBe("#237a52");

    const edge = zone.querySelector("line")!;
    expect(["x1", "y1", "x2", "y2"].map(key => attr(edge, key))).toEqual([x, y, right, y]);
    expect(attr(edge, "stroke-width")).toBe(2.5);
    expect(edge.getAttribute("stroke")).toBe("#237a52");

    const label = zone.querySelector("text")!;
    const labelBox = label.closest("svg")!;
    expect(label.textContent).toBe("Maintain weight");
    expect(label.getAttribute("text-anchor")).toBe("end");
    expect(label.getAttribute("font-weight")).toBe("700");
    expect(label.getAttribute("fill")).toBe("#237a52");
    expect(label.getAttribute("textLength")).toBeNull();
    expect(attr(labelBox, "x") + attr(labelBox, "width")).toBeCloseTo(right);
    expect(attr(label, "x")).toBeGreaterThan(0);
    expect(attr(label, "x")).toBeLessThan(attr(band, "width"));

    const bubble = expectBubbleAt(host, endpoint);
    expect(bubble.tagName).toBe("DIV");
    expect(bubble.closest("svg")).toBeNull();
    expect(host.style.position).toBe("relative");
    expect(bubble.textContent).toBe("Goal 65 kg");
    expect(bubble.style.backgroundColor).toBe("var(--lg-primary-dark)");
    expect(bubble.style.color).toBe("var(--lg-dyn-role-button_primary_text)");
    expect(bubble.style.borderRadius).toBe("12px");
    const arrow = bubble.querySelector('[aria-hidden="true"]')!;
    expect(arrow.style.top).toBe("100%");
    expect(arrow.style.borderTop).toMatch(/solid var\(--lg-primary-dark\)$/);

    p.values.set("answer:habit", "<em>weight</em>");
    p.answer("goal", "<b>65</b>");
    expect(host.querySelector("text")!.textContent).toBe("Maintain <em>weight</em>");
    expect(host.querySelector(calloutSelector)!.textContent).toBe("Goal <b>65</b> kg");
    expect(host.querySelector("em, b")).toBeNull();
    expect(host.querySelectorAll(zoneSelector)).toHaveLength(1);
    expect(host.querySelectorAll(calloutSelector)).toHaveLength(1);
  });

  it("finishes the curve at 85%, fades in the zone, and reveals the bubble at 100%", () => {
    const p = page();
    const host = p.add("animated", { zone: maintain, callout: goal });
    p.enter();
    const zone = host.querySelector(zoneSelector)!;
    const bubble = host.querySelector(calloutSelector)!;
    const path = curve(host);
    vi.advanceTimersByTime(840);
    expect(attr(zone, "opacity")).toBe(0);
    expect(zone.getAttribute("visibility")).toBe("hidden");
    expect(attr(path, "stroke-dashoffset")).toBeGreaterThan(0);
    expect(bubble.style.visibility).toBe("hidden");
    vi.advanceTimersByTime(10);
    expect(attr(zone, "opacity")).toBe(0);
    expect(attr(path, "stroke-dashoffset")).toBe(0);
    vi.advanceTimersByTime(50);
    expect(attr(zone, "opacity")).toBeCloseTo(1 / 3);
    expect(zone.getAttribute("visibility")).toBe("visible");
    vi.advanceTimersByTime(90);
    expect(attr(zone, "opacity")).toBeLessThan(1);
    expect(attr(path, "stroke-dashoffset")).toBe(0);
    expect(bubble.style.visibility).toBe("hidden");
    expect(p.animate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10);
    expect(attr(zone, "opacity")).toBe(1);
    expect(attr(path, "stroke-dashoffset")).toBe(0);
    expect(bubble.style.visibility).toBe("visible");
    expect(p.animate).toHaveBeenCalledTimes(1);
    const [keyframes, options] = p.animate.mock.calls[0]!;
    expect(keyframes).toEqual([expect.objectContaining({ opacity: 0 }), expect.objectContaining({ opacity: 1 })]);
    expect(keyframes[0].transform).toMatch(/translateY\([1-9]\d*px\)$/);
    expect(keyframes[1].transform).toBe(bubble.style.transform);
    expect(options.duration).toBeGreaterThan(0);
    expect(options.duration).toBeLessThan(1000);
    vi.advanceTimersByTime(1000);
    expect(p.animate).toHaveBeenCalledTimes(1);
  });

  it("updates a settled callout when its picked date changes without replaying its entrance", () => {
    const p = page();
    const ref = "ready:target_month";
    p.values.set(ref, "March");
    const host = p.add("updated-goal", { callout: { point: "end", text: "Goal in {{v:when}}" } }, { when: { var: ref } });
    p.enter();
    vi.advanceTimersByTime(1000);
    expect(host.querySelector(calloutSelector)!.textContent).toBe("Goal in March");
    expect(p.animate).toHaveBeenCalledTimes(1);
    p.values.set(ref, "April");
    p.changed(ref);
    expect(host.querySelector(calloutSelector)!.textContent).toBe("Goal in April");
    expect(host.querySelector(calloutSelector)!.style.visibility).toBe("visible");
    expect(p.animate).toHaveBeenCalledTimes(1);
  });

  it("shows a zone at point zero and a separate bubble at an interior point immediately with reduced motion", () => {
    const p = page(true);
    const bandHost = p.add("band-only", { zone: { after: 0, label: "Maintain weight" } });
    const bubbleHost = p.add("bubble-only", { callout: { point: 2, text: "Halfway" } });
    p.enter();

    const band = bandHost.querySelector(`${zoneSelector} rect`)!;
    expect(attr(band, "x")).toBe(attr(dots(bandHost)[0]!, "cx"));
    expect(attr(band, "y")).toBe(attr(dots(bandHost)[0]!, "cy"));
    expect(attr(band, "x") + attr(band, "width")).toBeCloseTo(attr(dots(bandHost).at(-1)!, "cx"));
    expect(attr(bandHost.querySelector(zoneSelector)!, "opacity")).toBe(1);
    expect(bandHost.querySelector(calloutSelector)).toBeNull();
    expect(bubbleHost.querySelector(zoneSelector)).toBeNull();
    const bubble = expectBubbleAt(bubbleHost, dots(bubbleHost)[2]!);
    expect(bubble.textContent).toBe("Halfway");
    expect(bubble.style.visibility).toBe("visible");
    expect(attr(curve(bubbleHost), "stroke-dashoffset")).toBe(0);
    expect(p.animate).not.toHaveBeenCalled();
  });

  it("fits the full label in a narrow zone after the penultimate point of twelve", () => {
    const naturalWidth = 100;
    const p = page(true, { textWidth: naturalWidth });
    const host = p.add("narrow", { points: 12, zone: { after: 10, label: "Maintain {{v:h}}" } });
    p.enter();
    const zone = host.querySelector(zoneSelector)!;
    const band = zone.querySelector("rect")!;
    const label = zone.querySelector("text")!;
    expect(attr(band, "x")).toBe(attr(dots(host)[10]!, "cx"));
    expect(attr(band, "width")).toBeLessThan(naturalWidth);
    expect(label.textContent).toBe("Maintain weight");
    expect(label.getAttribute("lengthAdjust")).toBe("spacingAndGlyphs");
    const fittedWidth = attr(label, "textLength");
    expect(fittedWidth).toBeGreaterThan(0);
    expect(fittedWidth).toBeLessThanOrEqual(attr(label, "x"));
  });

  it.each(["ltr", "rtl"])("refits the zone, callout, point values and dates after a hidden screen is shown and resized in %s", async direction => {
    const p = page(true, { width: 375, textWidth: 380, bubbleHeight: 100, direction });
    const host = p.add("later-line", { zone: { after: "end", label: "Keep maintaining your weight" },
      callout: { point: 0, text: "Your starting weight" }, labels: "ends",
      from_date: { num: Date.UTC(2026, 11, 1) }, to_date: { num: Date.UTC(2027, 2, 1) } }, {}, p.later);
    p.enter();
    const oldWords = host.querySelector('text[y="191"]')!.closest("svg")!;
    expect(p.observed(oldWords)).toBe(true);
    p.enter(p.later); // The engine calls screenEnter before removing the hidden attribute.
    const band = host.querySelector(zoneSelector)!;
    const label = band.querySelector("text")!;
    const bubble = host.querySelector(calloutSelector)!;
    const words = host.querySelector('text[y="191"]')!.closest("svg")!;
    expect(p.later.hidden).toBe(true);
    expect(label.getAttribute("textLength")).toBeNull();
    expect(p.observed(oldWords)).toBe(false);

    p.later.hidden = false;
    await Promise.resolve();
    const available = attr(band.querySelector("rect")!, "width") - 12;
    expect(label.textContent).toBe("Keep maintaining your weight");
    expect(label.getAttribute("text-anchor")).toBe(direction === "rtl" ? "start" : "end");
    expect(attr(label, "textLength")).toBeCloseTo(available);
    const y = attr(dots(host)[0]!, "cy");
    expect(parseFloat(bubble.parentNode!.style.marginTop!) + y).toBeGreaterThanOrEqual(109);
    expect(words.querySelectorAll("text").map(el => el.textContent)).toEqual(["80", "65", "Dec", "Jan", "Feb", "Mar"]);
    const visibleDates = () => words.querySelectorAll('text[y="191"]').filter(el => el.getAttribute("visibility") !== "hidden")
      .map(el => el.textContent);
    expect(visibleDates()).toEqual(["Dec", "Mar"]);
    for (const el of words.querySelectorAll("text")) expect(attr(el, "textLength")).toBeCloseTo(375 * 308 / 340);

    p.resize(words, { width: 800, textWidth: 100, bubbleHeight: 36 });
    expect(visibleDates()).toEqual(["Dec", "Jan", "Feb", "Mar"]);
    for (const el of [label, ...words.querySelectorAll("text")]) expect(el.getAttribute("textLength")).toBeNull();
    expect(parseFloat(bubble.parentNode!.style.marginTop!) + y).toBe(46);

    p.resize(words, { width: 320, textWidth: 390, bubbleHeight: 124 });
    expect(visibleDates()).toEqual(["Dec", "Mar"]);
    expect(attr(label, "textLength")).toBeCloseTo(available);
    for (const el of words.querySelectorAll("text")) expect(attr(el, "textLength")).toBeCloseTo(320 * 308 / 340);
    expect(parseFloat(bubble.parentNode!.style.marginTop!) + y).toBeGreaterThanOrEqual(133);
  });

  it.each([375, 1280])("keeps the goal value clear of the zone label and date rows with a last-point callout at %i px", width => {
    const p = page(true, { width });
    const host = p.add("goal-rows", { zone: maintain, callout: goal, labels: "ends",
      from_date: { num: Date.UTC(2026, 11, 31) }, to_date: { num: Date.UTC(2027, 2, 1) } });
    p.enter();
    const band = host.querySelector(`${zoneSelector} rect`)!;
    expect(host.querySelector(`${zoneSelector} text`)!.textContent).toBe("Maintain weight");
    expect(host.querySelector(calloutSelector)!.textContent).toBe("Goal 65 kg");
    const caption = (text: string) => host.querySelectorAll("text").find(el => el.textContent === text)!;
    expect(caption("80").getAttribute("visibility")).toBe("visible");
    const value = caption("65");
    expect(value.getAttribute("visibility")).toBe("visible");
    const valueY = attr(value, "y");
    expect(valueY - 14).toBeGreaterThan(attr(band, "y") + attr(band, "height"));
    const axisY = attr(caption("Mar"), "y");
    // The higher of the two available axis rows shifts up by 1.2 em.
    expect(axisY - 1.2 * 14 - 14).toBeGreaterThan(valueY + 3);
    expect(axisY + 3).toBeLessThan(attr(host.querySelector("svg[viewBox]")!, "height"));
  });

  it("preserves the full multiline callout and reserves space above a high point", () => {
    const bubbleHeight = 124;
    const p = page(true, { bubbleHeight });
    const detail = "Walk at a comfortable pace\nStart with ten minutes\nTake breaks as needed\nBuild up gradually";
    p.values.set("answer:habit", detail);
    const host = p.add("high-point", { callout: { point: 0, text: "Walking goal\n{{v:h}}" } });
    p.enter();

    const point = dots(host)[0]!;
    const bubble = expectBubbleAt(host, point);
    const text = bubble.querySelector("span")!;
    expect(text.textContent).toBe(`Walking goal\n${detail}`);
    expect(text.style.whiteSpace).toBe("pre-wrap");
    expect(text.style.overflowWrap).toBe("anywhere");
    expect(text.style.webkitLineClamp).toBeUndefined();
    expect(text.style.maxHeight).toBeUndefined();

    const arrow = bubble.querySelector('[aria-hidden="true"]')!;
    const headroom = parseFloat(bubble.parentNode!.style.marginTop!);
    expect(headroom + attr(point, "cy")).toBeGreaterThanOrEqual(bubbleHeight + parseFloat(arrow.style.borderTop!));
  });

  it.each([[99, 92], [1, 8]])("clamps the bubble anchor at %i percent to %i percent", async (x, expected) => {
    // The built-in plot stays padded, so pass a point beyond each permitted anchor to the drawing helper.
    const { drawLineExtras } = await vi.importActual<{
      drawLineExtras(ctx: {
        host: MiniNode;
        props: VisualProps;
        reduced: boolean;
        text(raw: string): string;
        color(token: string): string;
        svg(tag: string, attributes: Record<string, string | number>): MiniNode;
      }, points: Array<{ x: number; y: number }>, plot: {
        group: MiniNode; frame: MiniNode; width: number; height: number; right: number; zoneHeight: number;
      }): { frame(t: number): void };
    }>("../src/public/leadgen/dynamic/l6/client/line-extras");
    const doc = miniDocument("<html><body><div></div></body></html>");
    vi.stubGlobal("document", doc);
    const host = doc.querySelector("div")!;
    const drawing = host.appendChild(doc.createElement("div"));
    const group = drawing.appendChild(doc.createElement("svg")).appendChild(doc.createElement("g"));
    const props = defaultVisualProps("line");
    props.line!.callout = { point: 0, text: "Near the edge" };
    const drawingExtras = drawLineExtras({
      host, props, reduced: true, text: raw => raw, color: () => "var(--lg-accent)",
      svg(tag, attributes) {
        const el = doc.createElement(tag);
        for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
        return el;
      },
    }, [{ x, y: 75 }], { group, frame: drawing, width: 100, height: 100, right: 100, zoneHeight: 20 });
    drawingExtras.frame(1);
    const bubble = host.querySelector(calloutSelector)!;
    expect(bubble.style.left).toBe(`${expected}%`);
    expect(bubble.style.top).toBe("75%");
    // The frame and bubble use matching horizontal fractions, and the bubble's border box is capped.
    expect(bubble.style.transform).toContain(`-${expected}%`);
    expect(bubble.style.maxWidth).toMatch(/92%/);
    expect(bubble.style.boxSizing).toBe("border-box");
    expect(bubble.querySelector("span")!.style.overflowWrap).toBe("anywhere");
    expect(bubble.style.visibility).toBe("visible");
  });
});
