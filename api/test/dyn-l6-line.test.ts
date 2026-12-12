import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type ValueRef, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Line = NonNullable<VisualProps["line"]>;
type AxisTicks = { start_label?: string; goal_label?: string; every_month?: boolean };
interface Hooks {
  renderComponent(comp: { type: string; dyn_id: string; props: VisualProps; dyn: { vars: { spans: Record<string, VarSpan> } } }, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, el: MiniNode): void;
  answer(key: string, value: unknown): void;
}

function page({
  width = 375, locale = "en", direction = "ltr", spans = {}, format, formatText,
}: {
  width?: number; locale?: string; direction?: "rtl" | "ltr"; spans?: Record<string, VarSpan>;
  format?: (value: unknown, formatId?: string, ref?: string) => string;
  formatText?: (text: string) => string;
} = {}) {
  const doc = miniDocument('<html><body><section data-lg-section-id="projection"></section></body></html>');
  Object.assign(doc.documentElement, { lang: locale, dir: direction });
  const screen = doc.querySelector("section")!;
  const values = new Map<string, unknown>();
  const vars = vi.fn((ref: string) => values.get(ref));
  let hooks!: Hooks;
  const register = vi.fn((lane: string, h: Hooks) => { if (lane === "l6") hooks = h; });
  const computed = (node: MiniNode) => ({ direction, getPropertyValue: (key: string) => node.style[key] ?? "" });
  const context = createContext({
    window: { __LG_DYN__: { register, vars, emit: vi.fn(), c: (_hook: string, text: string) => formatText?.(text) },
      [GLOBAL_TEXT]: format && { format, fill: formatText } },
    document: { ...doc, createElementNS: (_namespace: string, tag: string) => {
      const el = doc.createElement(tag);
      if (tag === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width }) });
      if (tag === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 8 });
      return el;
    } },
    Date, getComputedStyle: computed, matchMedia: () => ({ matches: false }),
    performance: { now: Date.now }, requestAnimationFrame: (cb: (now: number) => void) => setTimeout(() => cb(Date.now()), 10),
    cancelAnimationFrame: clearTimeout, setTimeout, clearTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  expect(register.mock.calls.filter(([lane]) => lane === "l6")).toEqual([["l6", hooks]]);

  function add(id: string, line: Partial<Line> = {},
    endpoints: Pick<VisualProps, "start" | "end"> & { axis_ticks?: AxisTicks } = {}, section = screen) {
    const defaults = defaultVisualProps("line");
    const props = { ...defaults, ...endpoints, line: { ...defaults.line!, ...line } };
    const host = section.appendChild(doc.createElement("div"));
    host.setAttribute("data-lg-dyn", "Visual");
    host.setAttribute("data-lg-dyn-id", id);
    host.innerHTML = visualDef.renderServer!({ props });
    const root = host.querySelector(".lg-dyn-visual")!;
    Object.assign(root.style, computed(root));
    Object.assign(host, { dispatchEvent: () => true });
    expect(hooks.renderComponent({ type: "Visual", dyn_id: id, props, dyn: { vars: { spans } } }, host)).toBe(true);
    return host;
  }
  return { doc, hooks, add, values, vars, enter: () => hooks.screenEnter(0, { section_public_id: "projection" }, screen) };
}

const curve = (host: MiniNode) => host.querySelector("g[data-lg-dyn-plot] path[stroke-dasharray]")!;
const dots = (host: MiniNode) => host.querySelectorAll("g[data-lg-dyn-plot] circle");
const texts = (host: MiniNode) => host.querySelectorAll("text").map(el => el.textContent);
function attr(el: MiniNode, name: string): number {
  const value = el.getAttribute(name);
  expect(value).not.toBeNull();
  return Number(value);
}
const month = (year: number, m: number) => new Date(year, m, 1).toLocaleString(undefined, { month: "short" });
const url = (node: MiniNode) => `url(#${node.id})`;

function expectSeparateAxisLabels(ticks: MiniNode[], width: number) {
  const visible = ticks.filter(tick => tick.getAttribute("visibility") !== "hidden");
  const boxes = visible.map(tick => {
    const anchor = tick.getAttribute("text-anchor");
    const length = Number(tick.getAttribute("textLength") ?? tick.textContent.length * 8);
    const x = parseFloat(tick.getAttribute("x")!) * width / 100 + Number(tick.getAttribute("dx") ?? 0);
    const left = x - (anchor === "end" ? length : anchor === "middle" ? length / 2 : 0);
    const dy = tick.getAttribute("dy") ?? "0";
    const baseline = attr(tick, "y") + parseFloat(dy) * (dy.endsWith("em") ? 14 : 1);
    return { left, right: left + length, top: baseline - 11, bottom: baseline + 3, text: tick.textContent };
  });
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
        `${a.text} overlaps ${b.text} in the ${width}px chart`).toBe(true);
    }
  });
  return visible.map(tick => tick.textContent);
}

beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 31, 17, 30) }));
afterEach(() => vi.useRealTimers());

describe("the Line in the visitor's L6 pack", () => {
  it("draws the cubic through the picked 80 to 65 weights and labels just the ends", () => {
    const p = page();
    p.values.set("answer:weight", 80);
    p.values.set("answer:goal", "65");
    const host = p.add("weight", { points: 5 }, { start: { var: "answer:weight" }, end: { var: "answer:goal" } });
    p.enter();
    vi.advanceTimersByTime(1000);
    const chart = host.querySelector("svg[viewBox]")!;
    expect([chart.getAttribute("viewBox"), chart.getAttribute("width"), chart.getAttribute("preserveAspectRatio")])
      .toEqual(["0 0 340 200", "100%", "none"]);
    const markers = dots(host);
    expect(markers.map(el => attr(el, "cx"))).toEqual([16, 93, 170, 247, 324]);
    const ys = markers.map(el => attr(el, "cy"));
    const [startY, endY] = [ys[0]!, ys[4]!];
    expect(endY).toBeGreaterThan(startY);
    ys.forEach((y, i) => expect(y).toBeCloseTo(startY + (endY - startY) * (1 - (1 - i / 4) ** 3)));
    const d = curve(host).getAttribute("d")!;
    expect(d).toMatch(/^M[^C]+C/);
    const coords = d.match(/-?[\d.]+/g)!.map(Number);
    expect(coords).toEqual([16, startY, expect.closeTo(16 + 308 / 3), endY, expect.closeTo(324 - 308 / 3), endY, 324, endY]);
    expect(texts(host)).toEqual(["80", "65"]);
    const labels = host.querySelectorAll("text");
    expect(labels.map(el => el.getAttribute("visibility"))).toEqual(["visible", "visible"]);
    expect(chart.querySelector("text")).toBeNull();
    expect(labels[0]!.closest("svg")!.hasAttribute("viewBox")).toBe(false);

    p.values.set("answer:goal", 0);
    p.hooks.answer("goal", 0);
    expect(texts(host)).toEqual(["80", "0"]);
  });

  it("uses the shared visitor-unit formatter for the picked weights and the points between them", () => {
    const units = new Map([[80, "80 kg"], [72.5, "73 kg"], [65, "65 kg"]]);
    const format = vi.fn((value: unknown, id?: string) => id === "unit_visitor" ? units.get(Number(value))! : String(value));
    const p = page({ format });
    const start = { var: "answer:current_weight" };
    const end = { var: "answer:target_weight" };
    p.values.set(start.var, 80);
    p.values.set(end.var, 65);
    const host = p.add("projection", { labels: "every", points: 3, shape: "straight" }, { start, end });
    expect(texts(host)).toEqual(["80 kg", "73 kg", "65 kg"]);
    expect(format).toHaveBeenCalledWith(80, "unit_visitor", start.var);
    expect(format).toHaveBeenCalledWith(72.5, "unit_visitor", start.var);
    expect(format).toHaveBeenCalledWith(65, "unit_visitor", end.var);
  });

  it("preserves the endpoint's selected decimal precision when its drawing would round to one decimal", () => {
    const start = { var: "answer:current" };
    const goal = { var: "calc:projection" };
    const format = vi.fn((value: unknown, id?: string) => id === "dec2" ? Number(value).toFixed(2) : String(value));
    const p = page({ format, spans: { target: { ...goal, format: "dec2" } } });
    p.values.set(start.var, 60);
    p.values.set(goal.var, 30.038);
    const host = p.add("precision", {}, { start, end: goal });
    expect(texts(host)).toEqual(["60", "30.04"]);
    expect(format).toHaveBeenCalledWith(30.038, "dec2", goal.var);
  });

  it.each(["start", "end"])("keeps both endpoint units when only the %s weight is picked", picked => {
    const ref = "answer:body_weight";
    const format = vi.fn((value: unknown, id?: string, origin?: string) => id === "unit_visitor" && origin === ref ? value + " kg" : String(value));
    const p = page({ format });
    const start = picked === "start" ? { var: ref } : { num: 80 };
    const end = picked === "end" ? { var: ref } : { num: 65 };
    p.values.set(ref, picked === "start" ? 80 : 65);
    const host = p.add("one-picked-weight", {}, { start, end });
    expect(texts(host)).toEqual(["80 kg", "65 kg"]);
    expect(format).toHaveBeenCalledWith(80, "unit_visitor", ref);
    expect(format).toHaveBeenCalledWith(65, "unit_visitor", ref);
  });

  it("spaces straight samples linearly, including through zero, and rounds each label to one decimal", () => {
    const p = page();
    const host = p.add("straight", { shape: "straight", labels: "every", points: 5 }, { start: { num: -10.24 }, end: { num: 10.24 } });
    const ys = dots(host).map(el => attr(el, "cy"));
    expect(ys[4]).toBeLessThan(ys[0]!);
    ys.forEach((y, i) => expect(y).toBeCloseTo(ys[0]! + (ys[4]! - ys[0]!) * i / 4));
    expect(curve(host).getAttribute("d")).toMatch(/^M[^L]+L/);
    expect(texts(host)).toEqual(["-10.2", "-5.1", "0", "5.1", "10.2"]);
    expect(host.querySelector("linearGradient, clipPath")).toBeNull();
    expect(curve(host).getAttribute("stroke")).toBe("var(--lg-primary)");
  });

  it("exports the plot coordinates and unrounded values used to position later annotations", async () => {
    const { linePoints } = await vi.importActual<{
      linePoints(ctx: { props: VisualProps; value(ref?: ValueRef): number | undefined }): Array<{ x: number; y: number; value: number }>;
    }>("../src/public/leadgen/dynamic/l6/client/line");
    const defaults = defaultVisualProps("line");
    const line = { ...defaults.line!, points: 3, labels: "every" as const };
    const endpoints = { start: { num: 80 }, end: { num: 65 } };
    const host = page().add("samples", line, endpoints);
    const points = linePoints({
      props: { ...defaults, ...endpoints, line },
      value: ref => ref && "num" in ref ? ref.num : undefined,
    });
    expect(points.map(p => [p.x, p.y])).toEqual(dots(host).map(dot => [attr(dot, "cx"), attr(dot, "cy")]));
    expect(points.map(p => p.value)).toEqual([80, 66.875, 65]);
    expect(texts(host)).toEqual(["80", "66.9", "65"]);
  });

  it("draws one flat segment followed by a riser for each of the three steps from 90 to 78", () => {
    const host = page().add("steps", { shape: "steps", labels: "every", points: 4 }, { start: { num: 90 }, end: { num: 78 } });
    const markers = dots(host);
    const d = curve(host).getAttribute("d")!;
    const stairs = [...d.matchAll(/H([\d.]+) V([\d.]+)/g)];
    expect(stairs).toHaveLength(3);
    stairs.forEach((step, i) => {
      expect(Number(step[1])).toBeCloseTo(16 + 308 * (i + 1) / 3);
      expect(Number(step[2])).toBe(attr(markers[i + 1]!, "cy"));
    });
    expect(texts(host)).toEqual(["90", "86", "82", "78"]);
  });

  it("ticks all four months from today to the target across New Year and a short February", () => {
    const p = page();
    p.values.set("ready:today", "2026-12-31");
    p.values.set("calc:target", "2027-03-31");
    const host = p.add("months", { labels: "none", from_date: { var: "ready:today" }, to_date: { var: "calc:target" } });
    expect(texts(host)).toEqual(["Now", month(2027, 0), month(2027, 1), month(2027, 2)]);
    const ticks = host.querySelectorAll("text");
    const daysSinceStart = [0, 1, 32, 90]; // Dec 31, Jan 1, Feb 1, Mar 31.
    ticks.forEach((tick, i) => {
      expect(parseFloat(tick.getAttribute("x")!) * 340 / 100).toBeCloseTo(16 + 308 * daysSinceStart[i]! / 90);
    });
  });

  it.each(["ltr", "rtl"] as const)("separates the Dec 31 and Jan 1 captions at their true dates and natural size at 375 px in %s", direction => {
    const width = 375;
    const p = page({ width, direction });
    const host = p.add("new-year", { labels: "none", from_date: { num: Date.UTC(2026, 11, 31) },
      to_date: { num: Date.UTC(2027, 2, 31) } });
    const ticks = host.querySelectorAll("text");
    expect(ticks.map(el => el.textContent)).toEqual(["Now", "Jan", "Feb", "Mar"]);
    const dayOffsets = [0, 1, 32, 90];
    const fontSize = 14;
    const boxes = ticks.map((tick, i) => {
      const x = parseFloat(tick.getAttribute("x")!) * width / 100;
      expect(x).toBeCloseTo((16 + 308 * dayOffsets[i]! / 90) * width / 340);
      const naturalWidth = tick.textContent.length * 8;
      expect(Number(tick.getAttribute("textLength") ?? naturalWidth)).toBeCloseTo(naturalWidth);
      const anchor = tick.getAttribute("text-anchor");
      const leftShare = anchor === "middle" ? 0.5 : Number(anchor === (direction === "ltr" ? "end" : "start"));
      const left = x + Number(tick.getAttribute("dx") ?? 0) - naturalWidth * leftShare;
      const right = left + naturalWidth;
      const dy = tick.getAttribute("dy") ?? "0";
      const baseline = attr(tick, "y") + parseFloat(dy) * (dy.endsWith("em") ? fontSize : 1);
      const top = baseline - 11;
      const bottom = baseline + 3;
      expect(left).toBeGreaterThanOrEqual(width * 16 / 340 - 0.001);
      expect(right).toBeLessThanOrEqual(width * 324 / 340 + 0.001);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThanOrEqual(200);
      return { left, right, top, bottom };
    });
    boxes.forEach((box, i) => {
      for (const next of boxes.slice(i + 1)) {
        const disjoint = box.right <= next.left || next.right <= box.left || box.bottom <= next.top || next.bottom <= box.top;
        expect(disjoint).toBe(true);
      }
    });
  });

  it.each([
    // The narrow widths match the cards in the mobile and desktop review screenshots.
    { viewport: 375, width: 317, months: ["Feb"] }, { viewport: 1280, width: 326, months: ["Feb"] },
    { viewport: 375, width: 375, months: ["Feb"] }, { viewport: 1280, width: 1280, months: ["Jan", "Feb"] },
  ])("keeps the walk chart's start and March 1 goal clear at $viewport px with a $width px chart", ({ width, months }) => {
    vi.setSystemTime(new Date(2026, 11, 7, 12));
    const p = page({ width });
    const start = "Now 92 kg";
    const goal = "RV1GOAL Goal 70 kg";
    p.values.set("ready:today", "2026-12-07");
    const host = p.add("walk", {
      from_date: { var: "ready:today" }, to_date: { num: Date.UTC(2027, 2, 1) },
      labels: "every", zone: { after: "end", label: "Maintain" }, callout: { point: "end", text: "Your goal" },
    }, { start: { num: 92 }, end: { num: 70 }, axis_ticks: { start_label: start, goal_label: goal, every_month: true } });
    const axisY = host.querySelectorAll("text").find(tick => tick.textContent === start)!.getAttribute("y");
    const visible = expectSeparateAxisLabels(host.querySelectorAll(`text[y="${axisY}"]`), width);
    expect(visible).toEqual([start, ...months, goal]);
  });

  it("places only the chosen NOW and MAR ticks at the start and goal dots before the maintenance zone", () => {
    const goal = { var: "ready:goal_date" };
    const formatText = vi.fn((raw: string) => raw === "{{v:month}}" ? "MAR" : raw);
    const p = page({ spans: { month: { ...goal, format: "month" } }, formatText });
    p.values.set(goal.var, "2027-03-01");
    const startDate = { num: Date.UTC(2026, 11, 1) };
    const line: Partial<Line> = { labels: "none", from_date: startDate, to_date: goal, zone: { after: "end", label: "Maintain" } };
    const host = p.add("paywall", line, { axis_ticks: { start_label: "NOW", goal_label: "{{v:month}}", every_month: false } });
    const ticks = host.querySelectorAll('text[y="191"]');
    const markers = dots(host);
    expect(ticks.map(el => el.textContent)).toEqual(["NOW", "MAR"]);
    const positions = ticks.map(el => parseFloat(el.getAttribute("x")!) * 340 / 100);
    expect(positions[0]).toBeCloseTo(attr(markers[0]!, "cx"));
    expect(positions[1]).toBeCloseTo(attr(markers.at(-1)!, "cx"));
    const band = host.querySelector("[data-lg-dyn-line-zone] rect")!;
    expect(positions[1]).toBeCloseTo(attr(band, "x"));
    expect(attr(band, "width")).toBeGreaterThan(0);

    const onlyGoal = p.add("goal-only", line, { axis_ticks: { goal_label: "Goal", every_month: false } });
    expect(onlyGoal.querySelectorAll('text[y="191"]').map(el => el.textContent)).toEqual(["Dec", "Goal"]);
  });

  it("keeps the automatic goal date when only Start has a custom caption and monthly ticks are off", () => {
    const host = page().add("start-only", { labels: "none", from_date: { num: Date.UTC(2026, 11, 1) },
      to_date: { num: Date.UTC(2027, 2, 1) } }, { axis_ticks: { start_label: "Today", every_month: false } });
    expect(texts(host)).toEqual(["Today", "Mar"]);
  });

  it.each(["from_date", "to_date", "both"] as const)("uses the chosen %s date format on intermediate month ticks", endpoint => {
    const p = page({ format: (value, id) => formatValue(value, id, { locale: "en-US" }) });
    const start = { var: "ready:today", format: endpoint !== "to_date" ? "date_md_short" : undefined };
    const end = { var: "calc:goal", format: endpoint !== "from_date" ? "date_md_short" : undefined };
    p.values.set(start.var, "2026-12-31");
    p.values.set(end.var, "2027-03-09");
    const host = p.add("month-dates", { labels: "none", from_date: start, to_date: end });
    expect(texts(host)).toEqual([
      endpoint !== "to_date" ? "Dec 31" : "Now", "Jan 1", "Feb 1", endpoint !== "from_date" ? "Mar 9" : "Mar",
    ]);
  });

  it.each([true, undefined])("combines chosen captions with month ticks in the funnel language (every_month %s)", everyMonth => {
    const p = page({ locale: "fr-FR" });
    const from = Date.UTC(2026, 11, 21);
    const to = Date.UTC(2027, 2, 11);
    const host = p.add("calendar", { labels: "none", from_date: { num: from }, to_date: { num: to },
      zone: { after: "end", label: "Maintien" } },
    { axis_ticks: { ...(everyMonth ? { every_month: true } : {}), start_label: "Départ", goal_label: "Arrivée" } });
    const ticks = host.querySelectorAll('text[y="191"]');
    const mid = [Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1)];
    const formatter = new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" });
    expect(ticks.map(el => el.textContent)).toEqual(["Départ", ...mid.map(stamp => formatter.format(stamp)), "Arrivée"]);
    const markers = dots(host);
    const first = attr(markers[0]!, "cx");
    const last = attr(markers.at(-1)!, "cx");
    [from, ...mid, to].forEach((stamp, i) => {
      expect(parseFloat(ticks[i]!.getAttribute("x")!) * 340 / 100).toBeCloseTo(first + (last - first) * (stamp - from) / (to - from));
    });
  });

  it("passes an endpoint's ISO calendar day to its selected shared date format", () => {
    const to = { var: "calc:goal_day" };
    const format = vi.fn((value: unknown, id?: string) => id === "date_md_long" ? "March 1" : String(value));
    const p = page({ format, spans: { date: { ...to, format: "date_md_long" } } });
    p.values.set(to.var, "2027-03-01");
    const host = p.add("dated-goal", { labels: "none", from_date: { num: Date.UTC(2026, 11, 1) }, to_date: to },
      { axis_ticks: { every_month: false } });
    expect(texts(host)).toEqual(["Dec", "March 1"]);
    expect(format).toHaveBeenCalledWith("2027-03-01", "date_md_long", to.var);
  });

  it.each(["ltr", "rtl"] as const)("keeps the full chosen labels inside a 375 px plot in %s", direction => {
    const width = 375;
    const p = page({ width, direction });
    const start = "NOW – your projected change";
    const goal = "MAR – your goal date and the start of maintenance";
    const host = p.add("narrow", { labels: "none", from_date: { num: Date.UTC(2026, 11, 1) },
      to_date: { num: Date.UTC(2027, 2, 1) } }, { axis_ticks: { start_label: start, goal_label: goal, every_month: false } });
    const ticks = host.querySelectorAll('text[y="191"]');
    expect(ticks.map(el => el.textContent)).toEqual([start, goal]);
    for (const tick of ticks) {
      const x = parseFloat(tick.getAttribute("x")!) * width / 100;
      const anchor = tick.getAttribute("text-anchor");
      const textWidth = Number(tick.getAttribute("textLength") ?? tick.textContent.length * 8);
      expect(textWidth).toBeGreaterThan(0);
      const extendsLeft = anchor === "middle" ? 0.5 : Number(anchor === (direction === "ltr" ? "end" : "start"));
      const left = x - extendsLeft * textWidth;
      expect(left).toBeGreaterThanOrEqual(width * 16 / 340 - 0.001);
      expect(left + textWidth).toBeLessThanOrEqual(width * 324 / 340 + 0.001);
    }
  });

  it("keeps both same-month endpoints and reserves Now for the visitor's actual calendar day", () => {
    const p = page();
    const to_date = { num: Date.UTC(2026, 11, 31) };
    const sameMonth = p.add("yesterday", { labels: "none", from_date: { num: Date.UTC(2026, 11, 30) }, to_date });
    expect(texts(sameMonth)).toEqual([month(2026, 11), month(2026, 11)]);
    const laterToday = p.add("later", { labels: "none", from_date: { num: new Date(2026, 11, 31, 21).getTime() }, to_date });
    expect(texts(laterToday)).toEqual(["Now", month(2026, 11)]);
    const backwards = p.add("backwards", { labels: "none", from_date: { num: Date.UTC(2027, 2, 1) }, to_date });
    expect(texts(backwards)).toEqual([month(2027, 2), month(2027, 1), month(2027, 0), month(2026, 11)]);
  });

  it("A39 draws Walk P1's stored endpoint captions even without a date range", () => {
    const rows = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
    const popup = JSON.parse(rows.find((row: { id: number }) => row.id === 103).content_json);
    const props: VisualProps = popup.components.find((part: { type: string }) => part.type === "Visual").props;
    const p = page();
    p.values.set("answer:q_q_mxdwpvs3_d4dk", 80);
    p.values.set("answer:q_q_mxdwpvrh_6db9", 65);
    const host = p.add("exit", props.line, { start: props.start, end: props.end, axis_ticks: props.axis_ticks });
    expect(texts(host)).toEqual(["80", "65", "Today", "Your target date"]);
  });

  it("omits the axis when either date is unavailable and accepts epoch zero", () => {
    const p = page();
    const atEpoch = { num: 0 };
    for (const dates of [
      { from_date: atEpoch }, { to_date: atEpoch }, { from_date: { var: "answer:missing" } as const, to_date: atEpoch },
      { from_date: atEpoch, to_date: { num: 1e20 } },
    ]) expect(texts(p.add("no-axis", { labels: "none", ...dates }))).toEqual([]);
    expect(texts(p.add("epoch", { labels: "none", from_date: atEpoch, to_date: atEpoch })))
      .toEqual([month(1970, 0), month(1970, 0)]);
  });

  it("keeps both endpoint months on long date ranges where successive months fall in the same plot pixel", () => {
    const host = page().add("long-range", {
      labels: "none", from_date: { num: Date.UTC(1826, 1, 1) }, to_date: { num: Date.UTC(2226, 10, 30) },
    });
    const ticks = texts(host);
    expect(ticks.length).toBeLessThanOrEqual(309);
    expect([ticks[0], ticks.at(-1)]).toEqual([month(1826, 1), month(2226, 10)]);
    const visible = expectSeparateAxisLabels(host.querySelectorAll("text"), 375);
    expect([visible[0], visible.at(-1)]).toEqual([ticks[0], ticks.at(-1)]);
    expect(visible.length).toBeGreaterThan(2);
  });

  it("uses the theme's horizontal stroke and vertical area gradient even when both values are equal", () => {
    const p = page();
    Object.assign(p.doc.documentElement.style, {
      "--lg-dyn-visuals-bad": "#bf3232", "--lg-dyn-visuals-good": "#33aa55",
      "--lg-dyn-visuals-fill": "#ccaabb", "--lg-dyn-visuals-labels": "#121212",
    });
    const host = p.add("flat", { gradient: true, area: true, labels: "every" }, { start: { num: 5 }, end: { num: 5 } });
    const [stroke, fill] = host.querySelectorAll("linearGradient") as [MiniNode, MiniNode];
    expect(stroke.id.startsWith("flat")).toBe(true);
    expect(stroke.getAttribute("gradientUnits")).toBe("userSpaceOnUse");
    expect(["x1", "x2", "y1", "y2"].map(key => attr(stroke, key))).toEqual([16, 324, 0, 0]);
    expect(stroke.querySelectorAll("stop").map(el => el.getAttribute("stop-color"))).toEqual(["#bf3232", "#33aa55"]);
    expect(curve(host).getAttribute("stroke")).toBe(url(stroke));
    expect(new Set(dots(host).map(el => el.getAttribute("cy"))).size).toBe(1);
    expect(dots(host).every(el => el.getAttribute("fill") === url(stroke))).toBe(true);
    expect(["x1", "x2", "y1", "y2"].map(key => attr(fill, key))).toEqual([0, 0, 0, 1]);
    expect(fill.querySelectorAll("stop").map(el => [el.getAttribute("stop-color"), attr(el, "stop-opacity")]))
      .toEqual([["#ccaabb", 0.35], ["#ccaabb", 0.02]]);
    const area = host.querySelector("path[clip-path]")!;
    expect(area.getAttribute("fill")).toBe(url(fill));
    expect(area.getAttribute("clip-path")).toBe(url(host.querySelector("clipPath")!));
    const d = area.getAttribute("d")!;
    expect(d.startsWith(curve(host).getAttribute("d")!)).toBe(true);
    expect(Number(d.match(/ V([\d.]+) H16 Z$/)![1])).toBeGreaterThan(attr(dots(host)[0]!, "cy"));
    expect(host.querySelector("text")!.closest("svg")!.getAttribute("fill")).toBe("#121212");
  });

  it("reveals the stroke by length, the area by width, and only the points reached at each frame", () => {
    const p = page();
    const host = p.add("animated", { points: 5, labels: "every", area: true });
    p.enter();
    p.vars.mockClear();
    const path = curve(host);
    const clip = host.querySelector("clipPath rect")!;
    const length = attr(path, "pathLength");
    expect(length).toBeGreaterThan(0);
    expect(attr(path, "stroke-dasharray")).toBe(length);
    let elapsed = 0;
    for (const t of [0, 0.25, 0.5, 1]) {
      vi.advanceTimersByTime(1000 * t - elapsed);
      elapsed = 1000 * t;
      expect(attr(path, "stroke-dashoffset")).toBe(length * (1 - t));
      expect(attr(clip, "width")).toBe(340 * t);
      const expected = dots(host).map(el => attr(el, "cx") <= 340 * t ? "visible" : "hidden");
      expect(dots(host).map(el => el.getAttribute("visibility"))).toEqual(expected);
      expect(host.querySelectorAll("text").map(el => el.getAttribute("visibility"))).toEqual(expected);
    }
    expect(p.vars).not.toHaveBeenCalled();
  });

  it("keeps gradient and clip references local to each chart, including repeated part IDs on other screens", () => {
    const p = page();
    const paints = { gradient: true, area: true };
    const later = p.doc.body!.appendChild(p.doc.createElement("section"));
    later.setAttribute("data-lg-section-id", "later");
    const hosts = [p.add("p0", paints), p.add("goal:weight(1)", paints), p.add("p0", paints, {}, later)];
    p.enter();
    const ids = p.doc.querySelectorAll("[id]").map(el => el.id);
    expect(ids).toHaveLength(9);
    expect(new Set(ids).size).toBe(ids.length);
    for (const host of hosts) {
      const local = host.querySelectorAll("[id]");
      expect(local.every(el => el.id.startsWith(host.getAttribute("data-lg-dyn-id")!))).toBe(true);
      const area = host.querySelector("path[clip-path]")!;
      const references = [curve(host).getAttribute("stroke"), area.getAttribute("fill"), area.getAttribute("clip-path")];
      expect(references.map(ref => decodeURIComponent(ref!.match(/^url\(#([^()']+)\)$/)![1]!)))
        .toEqual(local.map(el => el.id));
    }
  });
});
