// W3 item 3 (B2 screen 24): "Items shown in ranked list" also works OUTSIDE the
// list on the same screen (the big count number above the list), and in
// calculations read without a text (show-when), while that screen is shown.
// Producer and consumer are the built visitor packs (engine, l1, l1-calc, l3-layout).
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { variablesArea, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// "Blockers left" = count - 1: a calculation of the count, read with no text (show-when).
const settings: L1Settings = {
  v: 1, timers: [], samples: {},
  calcs: [{ id: "c1", label: "Blockers left", tree: { op: "sub", args: [{ var: "ready:rank_count" }, { num: 1 }] } }],
};
const spans = { n: { var: "ready:rank_count" }, p: { var: "ready:rank_position" } };
const text = (id: string, copy: string): LeadgenComponentNode => ({
  type: "TextBlock", question_id: id, props: { text: copy, dyn: { vars: { spans } } },
});

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

function open(visible: boolean[], ranked = true) {
  const list: LeadgenComponentNode = {
    type: "Stack", question_id: "list", props: { dyn: { limit: ranked ? { ranked: true } : { max: 9 } } },
    children: visible.map((_, i) => text("row" + i, `Blocker {{v:p}}`)),
  };
  const above = text("count", "{{v:n}} blockers found");
  const markup = renderSectionComponents([above, list], getFunnelDesign());
  const document = miniDocument(`<html lang="en-US"><head></head><body><section>${markup}</section><section id="other">` +
    `<p data-component-type="TextBlock" data-question-id="elsewhere">x</p></section></body></html>`);
  const host = document.querySelector("section")!;
  const items = visible.map((_, i) => host.querySelector(`[data-question-id="row${i}"]`)!);
  items.forEach((item, i) => { item.hidden = !visible[i]; });
  for (const el of document.root.all()) {
    Object.defineProperty(el, "dataset", { get: () => ({ lgDyn: el.getAttribute("data-lg-dyn") ?? undefined }) });
  }
  for (const el of document.querySelectorAll("section")) {
    Object.assign(el, { contains: (node: MiniNode) => node === el || el.all().includes(node) });
  }
  const frames: (() => void)[] = [];
  const window = Object.assign(new EventTarget(), { [DYN_READY_GLOBAL]: {} });
  const sandbox = createContext({
    window, document, navigator: { language: "en-US", userAgent: "Mobile" }, fetch: () => new Promise(() => {}), Date, URL,
    CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode, queueMicrotask, CSS: { escape: String },
    Node: { TEXT_NODE: 3 }, console, location: { href: "https://example.test/quote" }, setTimeout, clearTimeout,
    requestAnimationFrame: (draw: () => void) => frames.push(draw), cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (el: MiniNode) => ({ display: el.hidden ? "none" : "block", getPropertyValue: () => "" }),
    MutationObserver: class { observe() {} takeRecords() { return []; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  const id = "00000000000000000000000001";
  const section = {
    section_public_id: "blockers", section_index: 0, headline: "", continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
    components: projectSectionComponents([above, list]),
  };
  const config = {
    quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
    funnel_name: "Test", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "control",
    traffic_allocation_bp: 10000, assignment_reason: "single_control", sections: [section],
    dyn: { quote: { variables: variablesArea.project(settings) } },
  } as unknown as LeadgenPublicConfig;
  for (const name of ["l1", "l1-calc", "l3-layout"]) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  runtime.c("boot", { config, answers: () => ({}), current: () => 0, sectionEl: () => host });
  const frame = () => { for (const draw of frames.splice(0)) draw(); };
  const count = host.querySelector('[data-question-id="count"]')!;
  return { runtime, window, items, frame, host, count, sectionEl: host };
}

describe("Items shown in ranked list, outside the list on the same screen", () => {
  it("fills the big count above the list and follows a re-rank", () => {
    const ui = open([true, false, true, true]);
    ui.frame();
    expect(ui.count.textContent.trim()).toBe("3 blockers found");
    expect(ui.items.map(item => item.textContent.trim())).toEqual(["Blocker 1", "Blocker", "Blocker 2", "Blocker 3"]);
    ui.items[0]!.hidden = true;
    ui.runtime.c("answer", "route", "trail");
    ui.frame();
    expect(ui.count.textContent.trim()).toBe("2 blockers found");
  });

  it("gives a calculation of the count its value while the screen is shown, and none after it is left", () => {
    const ui = open([true, true, true]);
    ui.frame();
    expect(ui.runtime.vars("ready:rank_count")).toBe(3);
    expect(ui.runtime.vars("calc:c1")).toBe(2);
    // The position stays an item-only value.
    expect(ui.runtime.vars("ready:rank_position")).toBeUndefined();
    ui.runtime.c("screenLeave", 0, { section_public_id: "blockers" });
    expect(ui.runtime.vars("ready:rank_count")).toBeUndefined();
    expect(Object.keys({ ...ui.window[DYN_READY_GLOBAL] })).toEqual([]);
  });

  it("stays empty on a screen without a ranked list", () => {
    const ui = open([true, true], false);
    ui.frame();
    expect(ui.count.textContent.trim()).toBe("blockers found");
    expect(ui.runtime.vars("ready:rank_count")).toBeUndefined();
  });
});
