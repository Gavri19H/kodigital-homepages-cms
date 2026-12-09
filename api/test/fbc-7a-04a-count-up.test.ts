import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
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
  expect(component.dyn?.count_up).toEqual(countUp ? { on: true, ...countUp } : undefined);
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

function cms(text: string, progress: number, from = 0): string {
  return countUpText(text, parseNumberTokens(text), from, progress);
}

it("counts each formatted bar tip on its own staggered fill, from the saved start", () => {
  const page = mount(bars, { from: 10, seconds: 3 });
  page.enter();
  const finals = ["1,200", "40.50", "80"];
  for (const [ms, progress] of [[0, [0, 0, 0]], [250, [0.5, 0, 0]], [500, [1, 0.5, 0]], [1000, [1, 1, 1]]] as const) {
    page.frame(ms);
    expect(page.tips()).toEqual(finals.map((text, i) => cms(text, progress[i]!, 10)));
    expect(page.host.querySelector("[data-lg-dyn-bars]")!.children[0]!.children[0]!.textContent).toBe("Week 12");
    expect(page.dataset.lgCountup).toBeUndefined();
  }
});

it.each([
  ["Week 12 · You", "Week 12 · You ", "40.50", ""],
  ["Week 12 · You (40.5000)", "Week 12 · You (", "40.5000", ")"],
  ["Week 12 · You {{v:s1}} today", "Week 12 · You ", "40.5", " today"],
])("counts the marker in '%s' and the visible end caption on the same frame", (label, prefix, number, suffix) => {
  const page = mount({
    ...scale, scale: { ...scale.scale!, you_label: label },
    ...(label.includes("{{v:") ? { dyn: { vars: { spans: { s1: { var: "calc:c1", format: "dec1" } } } } } : {}),
  }, {});
  page.enter();
  for (const t of [0, 0.5, 1]) {
    page.frame(t * 1000);
    expect(page.pill()).toBe(prefix + cms(number, t) + suffix);
    expect(page.counter().style.display).toBe("");
    expect(page.counter().textContent).toBe(cms("80", t));
    expect(page.host.querySelector("[data-lg-dyn-scale-zone]")!.textContent).toBe("Zone 1");
    expect(page.dataset.lgCountup).toBeUndefined();
  }
});

it.each([bars, scale])("counts a separately authored zero end from below zero on $kind", props => {
  const page = mount({ ...props, end: { num: 0 } }, { from: -10 });
  page.enter();
  for (const t of [0.5, 1]) {
    page.frame(t * 1000);
    expect(page.counter().hidden).toBe(false);
    expect(page.counter().textContent).toBe(cms("0", t, -10));
  }
});

it("keeps the existing bar markup, linear caption and fixed marker text without the setting", () => {
  const chart = mount(bars);
  const marker = mount(scale);
  chart.enter();
  marker.enter();
  for (const [ms, tips, caption] of [[500, ["1,200", "20.25", "0"], "40"], [1000, ["1,200", "40.50", "80"], "80"]] as const) {
    chart.frame(ms);
    marker.frame(ms);
    const rows = bars.bars!.items.map((item, i) =>
      `<div><div>${item.label}</div><div><div></div></div><div data-lg-dyn-bar-value="">${tips[i]}</div></div>`);
    expect(chart.host.querySelector("[data-lg-dyn-bars]")!.innerHTML).toBe(rows.join(""));
    expect(marker.pill()).toBe("Week 12 · You 40.50");
    expect(marker.counter().textContent).toBe(caption);
  }
});

it("keeps apportioned bar percentages and the scale's drawn percentage with count-up enabled", () => {
  const percentFill = { ...fill, show: "percent" } as const;
  const chart = mount({ ...bars, fill: percentFill, bars: { ...bars.bars!, shares: true,
    items: ["A", "B", "C"].map(label => ({ label, value: { num: 1 } })),
  } }, {});
  const marker = mount({ ...scale, fill: percentFill }, {});
  chart.enter();
  marker.enter();
  for (const [ms, expected] of [[500, ["34%", "17%", "0%"]], [1000, ["34%", "33%", "33%"]]] as const) {
    chart.frame(ms);
    marker.frame(ms);
    const rows = chart.host.querySelector("[data-lg-dyn-bars]")!.children;
    expect(rows.map(row => row.children[1]!.children[1]!.textContent)).toEqual(expected);
    const position = parseFloat(marker.host.querySelector("[data-lg-dyn-scale-marker]")!.style.left!);
    expect(marker.counter().textContent).toBe(`${Math.round(position)}%`);
  }
});

it.each([bars, scale])("shows final $kind numbers from the first reduced-motion paint", props => {
  const page = mount(props, { from: 10 }, true);
  function check() {
    if (props.kind === "bars") expect(page.tips()).toEqual(["1,200", "40.50", "80"]);
    else {
      expect(page.pill()).toBe("Week 12 · You 40.50");
      expect(page.counter().textContent).toBe("80");
    }
    expect(page.frames).toHaveLength(0);
  }
  check();
  page.enter();
  check();
});
