import { createContext, runInContext } from "node:vm";
import { describe, afterEach, afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import {
  parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent,
} from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { countUpText, parseNumberTokens } from "../src/public/leadgen/dynamic/l3/client/count-up-core";
import type { CountUpOptions } from "../src/public/leadgen/dynamic/l3/options";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const fill = { mode: "value", seconds: 1, show: "number" } as const;
const bars: VisualProps = {
  ...defaultVisualProps("bars"), fill,
  bars: { direction: "across", shares: false, items: [
    { label: "Week 12", value: { num: 1200 } },
    { label: "Score", value: { var: "calc:c1", format: "dec2" } },
    { label: "Goal", value: { num: 80 } },
  ] },
};
const scale: VisualProps = {
  ...defaultVisualProps("scale"), fill, start: { var: "calc:c1", format: "dec2" }, end: { num: 80 },
  scale: { you_label: "Week 12 · You", zones: [{ upto: 50, label: "Zone 1" }, { upto: 100, label: "Zone 2" }] },
};

interface Hooks {
  renderComponent?(component: PublicSectionComponent, host: MiniNode): boolean;
  decorateComponent?(component: PublicSectionComponent, host: MiniNode): void;
  screenEnter?(index: number, section: object, root: MiniNode): void;
}

function mount(props: VisualProps & { dyn?: { vars: { spans: Record<string, VarSpan> } } },
  countUp?: CountUpOptions, reduced = false) {
  const stored = countUp ? { ...props, dyn: { ...props.dyn, count_up: countUp } } : props;
  const content = { components: [{ type: "Visual", question_id: "result", props: stored }] };
  expect(validateSectionContent(content).errors).toEqual([]);
  const nodes = parseSectionComponents(JSON.stringify(content));
  const components = projectSectionComponents(nodes);
  const component = components[0]!;
  expect(component.dyn?.count_up).toEqual(countUp?.speed === "slows_end" ? { on: true } : { on: true, ...countUp });
  const section = { section_public_id: "results", components };
  const packs = packsFor({ sections: [section] } as LeadgenPublicConfig).first;
  expect(packs.includes("l3")).toBe(Boolean(countUp));
  const html = renderSectionComponents(nodes, getFunnelDesign());
  const doc = miniDocument(`<html><body><section data-lg-section-id="results">${html}</section></body></html>`);
  Object.assign(doc.documentElement, { lang: "en-US" });
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector(`[data-lg-dyn-id="${component.dyn_id}"]`)!;
  const dataset: Record<string, string> = {};
  Object.assign(screen, { contains: (el: MiniNode) => screen.all().includes(el) });
  Object.assign(host, { dataset, dispatchEvent: () => true });
  const style = { getPropertyValue: () => "" };
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, style);
  const hooks: Hooks[] = [];
  const frames: ((time: number) => void)[] = [];
  const context = createContext({
    innerWidth: (globalThis as any).innerWidth,
    window: { __LG_DYN__: {
      register: (_lane: string, hook: Hooks) => hooks.push(hook),
      vars: (ref: string) => ref === "calc:c1" ? 40.5 : undefined, emit() {},
    } },
    document: doc, CustomEvent, getComputedStyle: () => style, matchMedia: () => ({ matches: reduced }),
    performance: { now: () => 0 }, setTimeout: () => 1,
    requestAnimationFrame: (callback: (time: number) => void) => frames.push(callback),
  });
  for (const name of ["l6-text", "l6-bars", "l6", "l3"]) {
    if (packs.includes(name)) runInContext(LG_DYN_PACKS[name]!.js, context);
  }
  for (const hook of hooks) {
    hook.renderComponent?.(component, host);
    if (component.dyn) hook.decorateComponent?.(component, host);
  }
  return {
    host, frames, dataset,
    tips: () => host.querySelectorAll("[data-lg-dyn-bar-value]").map(el => el.textContent),
    pill: () => host.querySelector("[data-lg-dyn-scale-pill]")!.textContent,
    counter: () => host.querySelector("[data-lg-dyn-count]")!,
    enter() { for (const hook of hooks) hook.screenEnter?.(0, section, screen); },
    frame(ms: number) {
      expect(frames).toHaveLength(1); // Only the Visual owns an animation frame on this host.
      frames.shift()!(ms);
    },
  };
}

import { type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import type { LimitOptions, ShowAsOptions } from "../src/public/leadgen/dynamic/l3/options";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
function container(limit?: LimitOptions) {
  return {
    type: "Stack" as const, question_id: "tips",
    props: { gap: "m", dyn: { stick: { to: "top" }, ...(limit && { limit }) } },
  };
}
type VisitorHooks = {
  decorateComponent(comp: object, el: MiniNode): void;
  screenEnter(index: number, section: object, root: MiniNode): void;
  screenLeave(index: number, section: object): void;
  answer(key: string, value: unknown): void;
};

// Import the browser implementation without pulling DOM types into the worker project.
const { limitHooks, overIndexes, revealTimes } = await vi.importActual<{
  limitHooks: VisitorHooks;
  overIndexes(passing: boolean[], max?: number): number[];
  revealTimes(count: number, gap_s?: number): number[];
}>("../src/public/leadgen/dynamic/l3/client/limit");
const { applyComponentVisibility } = await vi.importActual<{
  applyComponentVisibility(el: MiniNode, changes: { question_id: string; visible: boolean }[]): void;
}>("../src/public/leadgen/runtime/render");
const { slidesHooks } = await vi.importActual<{
  slidesHooks: Pick<VisitorHooks, "decorateComponent">;
}>("../src/public/leadgen/dynamic/l3/client/slides");
const { collapsibleHooks } = await vi.importActual<{
  collapsibleHooks: Pick<VisitorHooks, "decorateComponent">;
}>("../src/public/leadgen/dynamic/l3/client/collapsible");
type Change = { type: "attributes"; target: MiniNode; attributeName: "hidden" };

function tip(i: number): LeadgenComponentNode {
  return {
    type: "TextBlock", question_id: `tip_${i}`, props: { text: `Tip ${i}` },
    conditional: { when: "route", op: "eq", value: "trail" },
  };
}

function routeChoice(): LeadgenComponentNode {
  return {
    type: "DropdownQuestion", question_id: "route_choice", internal_field: "route_choice",
    props: { label: "Which route?", helper: "Choose a route." },
    choices: [
      { label: "Trail", value: "trail", analytics_id: "trail" },
      { label: "Road", value: "road", analytics_id: "road" },
    ],
  };
}

// The slides decorator uses reflected DOM attributes when it builds its track and controls.
function slideElement(el: MiniNode) {
  Object.defineProperty(el, "id", {
    get: () => el.getAttribute("id") ?? "", set: (id: string) => el.setAttribute("id", id),
  });
  return Object.assign(el, {
    dataset: new Proxy({}, {
      set(_, key: string, value: string) {
        el.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
        return true;
      },
    }),
    toggleAttribute(key: string, present: boolean) {
      if (present) el.setAttribute(key, "");
      else el.removeAttribute(key);
    },
    insertBefore(child: MiniNode, reference: MiniNode) {
      if (child.parentNode) child.parentNode.removeChild(child);
      el.childNodes.splice(el.childNodes.indexOf(reference), 0, child);
      child.parentNode = el;
    },
  });
}

// Advance one browser frame and deliver visibility mutations independently so
// the answer hook and the observer each have to work without the other.
function visitor(limit: LimitOptions, childrenOrCount: LeadgenComponentNode[] | number, options: {
  prefersReduced?: boolean; themeReduce?: string; showAs?: ShowAsOptions; deferDecoration?: boolean;
} = {}) {
  vi.useFakeTimers({ now: 0 });
  const { prefersReduced = false, themeReduce = "", showAs } = options;
  const children = typeof childrenOrCount === "number"
    ? Array.from({ length: childrenOrCount }, (_, i) => tip(i)) : childrenOrCount;
  const node = { ...container(limit), children };
  if (showAs) Object.assign(node.props.dyn, { show_as: showAs });
  const markup = renderSectionComponents([node], getFunnelDesign());
  const doc = miniDocument(`<html><head></head><body><section>${markup}</section></body></html>`);
  const section = doc.querySelector("section")!;
  const list = section.querySelector('[data-question-id="tips"]')!;
  const items = children.map(child => list.querySelector(`[data-question-id="${child.question_id}"]`)!);
  if (showAs?.mode === "slides") {
    doc.root.all().forEach(slideElement);
    const createElement = doc.createElement;
    doc.createElement = tag => slideElement(createElement(tag));
  }
  Object.assign(section, { contains: (el: MiniNode) => el === section || section.all().includes(el) });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" && prefersReduced }));
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => ({
    display: el.hidden || el.hasAttribute("data-lg-dyn-over") || el.hasAttribute("data-lg-limit-empty")
      ? "none" : el.style.display ?? "block",
    getPropertyValue: (key: string) => key === "--lg-dyn-motion-reduce" ? themeReduce : "",
  }));
  const frames = new Map<number, (now: number) => void>();
  let nextFrame = 0;
  vi.stubGlobal("requestAnimationFrame", (draw: (now: number) => void) => { frames.set(++nextFrame, draw); return nextFrame; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const observers = new Map<MiniNode, (changes: Change[]) => void>();
  vi.stubGlobal("MutationObserver", class {
    private root?: MiniNode;
    constructor(private callback: (changes: Change[]) => void) {}
    observe(target: MiniNode, options: object) {
      expect(options).toMatchObject({ attributes: true, subtree: true, attributeFilter: ["hidden"] });
      this.root = target;
      observers.set(target, this.callback);
    }
    disconnect() { if (this.root) observers.delete(this.root); }
  });
  const history = items.map(item => {
    const transitions: string[] = [];
    const set = item.setAttribute.bind(item);
    item.setAttribute = (key, value) => {
      if (key === "data-lg-reveal" && item.getAttribute(key) !== value) transitions.push(value);
      set(key, value);
    };
    return transitions;
  });
  const comp = toPublicComponent(node);
  const config = { section_index: 3, section_public_id: "journey", components: [comp] };
  function decorate() {
    if (showAs?.mode === "slides") slidesHooks.decorateComponent(comp, list);
    if (showAs?.mode === "collapsible") {
      Object.assign(doc, { createElementNS: (_ns: string, tag: string) => doc.createElement(tag) });
      collapsibleHooks.decorateComponent(comp, list);
    }
    limitHooks.decorateComponent(comp, list);
  }
  if (!options.deferDecoration) decorate();
  return {
    doc, list, items, history, decorate,
    enter: () => limitHooks.screenEnter(config.section_index, config, section),
    leave: (index = config.section_index) => limitHooks.screenLeave(index, config),
    answer: () => limitHooks.answer("route", "trail"),
    frame() {
      for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(performance.now());
      vi.advanceTimersByTime(0);
    },
    visibility(passing: boolean[]) {
      applyComponentVisibility(section, passing.map((visible, i) => ({ question_id: children[i]!.question_id, visible })));
    },
    notify(...targets: MiniNode[]) {
      for (const [observed, dispatch] of observers) {
        const changed = targets.filter(el => observed === el || observed.all().includes(el));
        if (changed.length) dispatch(changed.map(target => ({ target, type: "attributes", attributeName: "hidden" })));
      }
    },
    reveals: () => items.map(item => item.getAttribute("data-lg-reveal")),
    over: () => items.flatMap((item, i) => item.hasAttribute("data-lg-dyn-over") ? [i] : []),
  };
}
// The visitor pack driver from fbc-7a-04a-count-up and the L3 reveal
// driver from dyn-l3-limit. Both advance a clock, independent of layout.
describe("piece 4", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  for (const width of [390, 1280]) it(`T467.1-23 P10:R8-164 reveal intervals and L3 count-up easing ${width}`, () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    vi.stubGlobal("innerWidth", width);
    const wrong: string[] = [];
    const check = (name: string, actual: unknown, expected: unknown) => {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) wrong.push(name + " saw " + JSON.stringify(actual) + " expected " + JSON.stringify(expected));
    };
    for (const speed of ["steady", "slows_end"] as const) {
      const chart = mount(bars, { speed });
      const marker = mount(scale, { speed });
      chart.enter();
      marker.enter();
      for (const ms of [0, 125, 250, 375, 500, 625, 750, 875, 1000]) {
        chart.frame(ms);
        marker.frame(ms);
        const sample = (text: string, progress: number) => {
          const t = Math.max(0, Math.min(1, progress));
          const token = parseNumberTokens(text)[0]!;
          const eased = speed === "steady" ? t : 1 - (1 - t) ** 2;
          const actual = countUpText(text, [token], 0, t, speed);
          expect.soft(Number(actual.replace(/,/g, "")), "L3 " + speed + " at " + ms).toBeCloseTo(token.value * eased, text.includes(".") ? 1 : -1);
          return actual;
        };
        check(speed + " bars at " + ms, chart.tips(), ["1,200", "40.50", "80"].map((v, i) => sample(v, (ms - i * 250) / 500)));
        check(speed + " marker at " + ms, marker.pill(), "Week 12 · You " + sample("40.50", ms / 1000));
        check(speed + " end caption at " + ms, marker.counter().textContent, sample("80", ms / 1000));
      }
    }
    for (const gap_s of [0.125, 0.6]) {
      const list = visitor({ reveal: "one_by_one", gap_s }, 4);
      list.enter();
      list.frame();
      const times = revealTimes(4, gap_s);
      for (const [index, time] of times.entries()) {
        const states = (shown: number) => times.map((_, i) => i < shown ? "shown" : "wait");
        expect(time).toBe(index * (gap_s * 1000));
        if (index) {
          vi.advanceTimersByTime(time - Date.now() - 1);
          expect.soft(list.reveals(), "before " + time + " ms").toEqual(states(index));
          vi.advanceTimersByTime(1);
        }
        expect.soft(list.reveals(), "at " + time + " ms").toEqual(states(index + 1));
      }
      list.leave();
      vi.useRealTimers();
    }
    if (wrong.length) throw new Error(wrong.slice(0, 3).join(" | "));
  });
});
