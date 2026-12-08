// Gap-fix row 11: a Container "Ranked list" gives each SHOWN item its position (1..N)
// and N as picked variables for text inside that item, also through a calculation.
// Producer and consumer are the built visitor packs (engine, l1, l1-calc, l3-layout).
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { variablesArea, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { readyDefault } from "../src/public/leadgen/dynamic/l1/ready";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynReadyVariables, packsFor } from "../src/public/leadgen/dynamic/registry";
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

const spans = { p: { var: "ready:rank_position" }, n: { var: "ready:rank_count" }, s: { var: "calc:c1" } };
const row = (i: number): LeadgenComponentNode => ({
  type: "TextBlock", question_id: "row" + i, props: { text: `Row ${i}: {{v:p}} of {{v:n}} ({{v:s}}%)`, dyn: { vars: { spans } } },
});

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

describe("Ranked list item variables in the picker", () => {
  it("offers position and count as picked number variables with examples", () => {
    const listed = dynReadyVariables().filter(variable => variable.group === "Ranked list");
    expect(listed.map(({ id, label, valueType, lane }) => ({ id, label, valueType, lane }))).toEqual([
      { id: "ready:rank_position", label: "Position in ranked list", valueType: "number", lane: "l3" },
      { id: "ready:rank_count", label: "Items shown in ranked list", valueType: "number", lane: "l3" },
    ]);
    expect(listed.map(variable => readyDefault(variable, "2026-12-08", "/"))).toEqual([1, 5]);
  });

  it("names the two variables under the Ranked list choice in the Studio", () => {
    const html = dynInspectorGroups().filter(group => group.lane === "l3").map(group => group.html()).join("");
    expect(html).toMatch(/data-ranked-settings[^]*Position in ranked list and Items shown in ranked list/);
  });

  it("saves a calculation and a text that use them", () => {
    expect(variablesArea.validate(settings)).toEqual([]);
    const list: LeadgenComponentNode = {
      type: "Stack", question_id: "list", props: { dyn: { limit: { ranked: true } } }, children: [row(0)],
    };
    expect(validateSectionContent({ components: [list] }).errors).toEqual([]);
  });
});

describe("the built visitor packs", () => {
  function openList(visible: boolean[]) {
    const list: LeadgenComponentNode = {
      type: "Stack", question_id: "list", props: { dyn: { limit: { ranked: true, max: 3 } } },
      children: visible.map((_, i) => row(i)),
    };
    const markup = renderSectionComponents([list], getFunnelDesign());
    const document = miniDocument(`<html lang="en-US"><head></head><body><section>${markup}</section></body></html>`);
    const host = document.querySelector("section")!;
    const listEl = host.querySelector('[data-question-id="list"]')!;
    const items = visible.map((_, i) => host.querySelector(`[data-question-id="row${i}"]`)!);
    items.forEach((item, i) => { item.hidden = !visible[i]; });
    // The engine registry reads host.dataset.lgDyn; the mini DOM has no dataset.
    for (const el of document.root.all()) {
      Object.defineProperty(el, "dataset", { get: () => ({ lgDyn: el.getAttribute("data-lg-dyn") ?? undefined }) });
    }
    Object.assign(host, { contains: (el: MiniNode) => el === host || host.all().includes(el) });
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
    // A layout with a public option projects itself, then its children flat (config-dto.ts:795-832).
    const components = projectSectionComponents([list]);
    const section = {
      section_public_id: "blockers", section_index: 0, headline: "", continue_mode: "button",
      address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
      components,
    };
    const config = {
      quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
      funnel_name: "Test", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "",
      ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "control",
      traffic_allocation_bp: 10000, assignment_reason: "single_control", sections: [section],
      dyn: { quote: { variables: variablesArea.project(settings) } },
    } as unknown as LeadgenPublicConfig;
    const packs = packsFor(config);
    const names = [...packs.first, ...packs.later];
    expect(names).toEqual(expect.arrayContaining(["l1", "l1-calc", "l3-layout"]));
    for (const name of ["l1", "l1-calc", "l3-layout"]) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
    runtime.c("boot", { config, answers: () => ({}), current: () => 0, sectionEl: () => host });
    function frame() {
      for (const draw of frames.splice(0)) draw();
    }
    return { runtime, window, items, listEl, frame, texts: () => items.map(item => item.textContent.trim()) };
  }

  it("fills each shown item with its own position, the shown count and a calculation of both", () => {
    const ui = openList([true, false, true, true, true]);
    ui.frame();
    expect(ui.items.map(item => item.getAttribute("data-lg-rank"))).toEqual(["1", null, "2", "3", null]);
    const texts = ui.texts();
    expect([texts[0], texts[2], texts[3]]).toEqual(["Row 0: 1 of 3 (100%)", "Row 2: 2 of 3 (67%)", "Row 3: 3 of 3 (33%)"]);
    // A hidden or capped item has no position.
    expect(texts[1]).toBe("Row 1:  of  (%)");
    expect(texts[4]).toBe("Row 4:  of  (%)");

    // A show-when change re-ranks the list and the texts follow.
    ui.items[0]!.hidden = true;
    ui.runtime.c("answer", "route", "trail");
    ui.frame();
    expect(ui.items.map(item => item.getAttribute("data-lg-rank"))).toEqual([null, null, "1", "2", "3"]);
    expect(ui.texts().slice(2)).toEqual(["Row 2: 1 of 3 (100%)", "Row 3: 2 of 3 (67%)", "Row 4: 3 of 3 (33%)"]);
    expect(ui.texts()[0]).toBe("Row 0:  of  (%)");
  });

  it("keeps the values empty outside a ranked item and out of page-wide snapshots", () => {
    const ui = openList([true, true]);
    ui.frame();
    expect(ui.runtime.vars("ready:rank_position")).toBeUndefined();
    expect(ui.runtime.vars("calc:c1")).toBeUndefined();
    expect(Object.keys({ ...ui.window[DYN_READY_GLOBAL] })).toEqual([]);
    expect(ui.texts()).toEqual(["Row 0: 1 of 2 (100%)", "Row 1: 2 of 2 (50%)"]);
  });
});
