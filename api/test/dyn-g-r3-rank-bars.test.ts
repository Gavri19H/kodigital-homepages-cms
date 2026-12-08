// Round 3 N-2 (a): a Visual bar inside a ranked list item takes its width from a
// picked value built from the item's position and the shown count (directly or
// through a calculation), and "Colour by position" reaches a single bar.
// N-2 (b): a multi-choice answer keeps the visitor's tap order.
// Producer and consumer are the built visitor packs (engine, l1, l1-calc,
// l3-layout, l6) on the markup the server renders for the section.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { variablesArea, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import type { CalcNode, CalcOp } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const num = (value: number): CalcNode => ({ num: value });
const ref = (name: string): CalcNode => ({ var: name });
const op = (name: CalcOp, ...args: CalcNode[]): CalcNode => ({ op: name, args });

// "Share" = round((N - position + 1) / N x 100): the first shown row has the largest share.
const settings: L1Settings = {
  v: 1, timers: [], samples: {},
  calcs: [{
    id: "c1", label: "Share by position",
    tree: { ...op("round", op("mul", op("div",
      op("add", op("sub", ref("ready:rank_count"), ref("ready:rank_position")), num(1)),
      ref("ready:rank_count")), num(100))), digits: 0 },
  }],
};

type Value = { var: string } | { num: number };
const bar = (i: number, value: Value, max: Value): LeadgenComponentNode => ({
  type: "Visual", question_id: "bar" + i,
  props: {
    kind: "bars", fill: { mode: "value", seconds: 1, show: "percent" }, max,
    bars: { direction: "across", shares: false, items: [{ label: "", value }] },
  },
} as unknown as LeadgenComponentNode);
const row = (i: number, value: Value, max: Value): LeadgenComponentNode => ({
  type: "Stack", question_id: "row" + i, props: {},
  children: [{ type: "TextBlock", question_id: "label" + i, props: { text: "Row " + i } }, bar(i, value, max)],
});

const palette: Record<string, string> = {
  track: "#dce3eb", fill: "#4279c2", good: "#2d814b", mid: "#bd851e",
  bad: "#aa3423", line: "#2860ad", highlight: "#7047b4", labels: "#15223a",
};

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

function styleOf(el: MiniNode): Record<string, unknown> {
  const style = el.style as Record<string, unknown>;
  if (!style.setProperty) {
    Object.defineProperties(style, {
      setProperty: { value: (key: string, value: string) => { style[key] = value; } },
      removeProperty: { value: (key: string) => { delete style[key]; } },
      getPropertyValue: { value: (key: string) => (style[key] as string | undefined) ?? "" },
    });
  }
  return style;
}

function openList(visible: boolean[], value: Value, max: Value, limit: Record<string, unknown> = {}) {
  const list: LeadgenComponentNode = {
    type: "Stack", question_id: "list", props: { dyn: { limit: { ranked: true, max: 3, ...limit } } },
    children: visible.map((_, i) => row(i, value, max)),
  };
  expect(validateSectionContent({ components: [list] }).errors).toEqual([]);
  const markup = renderSectionComponents([list], getFunnelDesign());
  const document = miniDocument(`<html lang="en-US"><head></head><body><section>${markup}</section></body></html>`);
  const host = document.querySelector("section")!;
  const items = visible.map((_, i) => host.querySelector(`[data-question-id="row${i}"]`)!);
  items.forEach((item, i) => { item.hidden = !visible[i]; });
  for (const el of document.root.all()) {
    Object.defineProperty(el, "dataset", { get: () => ({ lgDyn: el.getAttribute("data-lg-dyn") ?? undefined }) });
    styleOf(el);
    if (!(el as unknown as { dispatchEvent?: unknown }).dispatchEvent) Object.assign(el, { dispatchEvent: () => true });
  }
  for (const [token, colour] of Object.entries(palette)) styleOf(document.documentElement)[`--lg-dyn-visuals-${token}`] = colour;
  Object.assign(host, { contains: (el: MiniNode) => el === host || host.all().includes(el) });
  // Custom properties inherit: the computed value is the nearest inline one.
  const computed = (el: MiniNode) => ({
    display: el.hidden ? "none" : "block",
    direction: "ltr",
    getPropertyValue(key: string) {
      for (let at: MiniNode | null = el; at && at.nodeType === 1; at = at.parentNode) {
        const own = (at.style as Record<string, unknown>)[key];
        if (typeof own === "string" && own) return own;
      }
      return "";
    },
  });
  const frames: ((now: number) => void)[] = [];
  const window = Object.assign(new EventTarget(), { [DYN_READY_GLOBAL]: {} });
  const sandbox = createContext({
    window, document, navigator: { language: "en-US", userAgent: "Mobile" }, fetch: () => new Promise(() => {}), Date, URL,
    CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode, queueMicrotask, CSS: { escape: String },
    Node: { TEXT_NODE: 3 }, console, location: { href: "https://example.test/quote" }, setTimeout, clearTimeout,
    requestAnimationFrame: (draw: (now: number) => void) => frames.push(draw), cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }), performance: { now: () => 0 }, Intl,
    getComputedStyle: computed, dispatchEvent: (event: Event) => window.dispatchEvent(event),
    MutationObserver: class { observe() {} takeRecords() { return []; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  const id = "00000000000000000000000001";
  const section = {
    section_public_id: "blockers", section_index: 0, headline: "", continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
    components: projectSectionComponents([list]),
  };
  const config = {
    quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
    funnel_name: "Test", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "control",
    traffic_allocation_bp: 10000, assignment_reason: "single_control", sections: [section],
    dyn: { quote: { variables: variablesArea.project(settings) } },
  } as unknown as LeadgenPublicConfig;
  const packs = packsFor(config);
  const names = [...new Set([...packs.first, ...packs.later])];
  expect(names).toEqual(expect.arrayContaining(["l1", "l1-calc", "l3-layout", "l6-bars", "l6"]));
  for (const name of names) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  runtime.c("boot", { config, answers: () => ({}), current: () => 0, sectionEl: () => host });
  function finish() {
    // Draw the queued layout frames and every bar animation to its end.
    for (let round = 0; round < 5 && frames.length; round++) for (const draw of frames.splice(0)) draw(10_000);
  }
  const bars = () => items.map(item => {
    const fill = item.querySelector("[data-lg-dyn-bars]")?.children[0]?.children[1]?.children[0];
    return { width: fill?.style.width, colour: fill?.style.backgroundColor };
  });
  return { runtime, items, finish, bars };
}

describe("a Visual bar inside a ranked list item", () => {
  it("takes its width from a calculation of the item's position and the shown count", () => {
    const ui = openList([true, false, true, true, true], { var: "calc:c1" }, { num: 100 });
    ui.finish();
    expect(ui.items.map(item => item.getAttribute("data-lg-rank"))).toEqual(["1", null, "2", "3", null]);
    // Shares 100 / 67 / 33 of the three shown rows.
    expect(ui.bars().map(bar => bar.width)).toEqual(["100%", undefined, "67%", "33%", undefined]);

    // A show-when change re-ranks the list; the bars follow their new positions.
    ui.items[0]!.hidden = true;
    ui.runtime.c("answer", "route", "trail");
    ui.finish();
    expect(ui.items.map(item => item.getAttribute("data-lg-rank"))).toEqual([null, null, "1", "2", "3"]);
    expect(ui.bars().slice(2).map(bar => bar.width)).toEqual(["100%", "67%", "33%"]);
  });

  it("takes its width from the picked position over the picked count", () => {
    const ui = openList([true, true, true, true], { var: "ready:rank_position" }, { var: "ready:rank_count" });
    ui.finish();
    // Position 1, 2, 3 of 3 shown items; the fourth is over the cap.
    expect(ui.bars().map(bar => bar.width)).toEqual([
      (1 / 3 * 100) + "%", (2 / 3 * 100) + "%", "100%", undefined,
    ]);
  });

  it("takes the position colour when the list colours by position, the theme fill otherwise", () => {
    const coloured = openList([true, true, true], { num: 50 }, { num: 100 }, { colour_by_position: true });
    coloured.finish();
    expect(coloured.bars().map(bar => bar.colour)).toEqual(["#aa3423", "#bd851e", "#7047b4"]);

    const plain = openList([true, true, true], { num: 50 }, { num: 100 });
    plain.finish();
    expect(plain.bars().map(bar => bar.colour)).toEqual(["#4279c2", "#4279c2", "#4279c2"]);
  });
});
