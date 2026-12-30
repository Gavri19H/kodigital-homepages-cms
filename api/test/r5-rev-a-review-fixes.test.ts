// R5-REV-A: fixes from the release-5 adversarial review, driven on the same stored records as r5-e-tap-order-cycle-rules
// (walk 24 ranked Card, walk 37 cycle) and r5d-unit-link-text-box (walk 15 unit link). Widths are measured in Chromium on
// the real editor page (dynfunnel-evidence R5-REV-A measure.mjs); here the stacking styles, the picker quote, the hidden
// duplicate row, the detached-select change, the chips and the units notice are pinned.
import { readFileSync } from "node:fs";
import { runInNewContext, Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { groups as adminGroups } from "../src/admin/leadgen/dynamic/l2/units";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderTabStrip } from "../src/admin/leadgen/inspector/render";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = { type: string; question_id: string; props: Record<string, any>; children?: Node[] };
const walk24Card = (): Node => JSON.parse(readFileSync(new URL("./fixtures/r5-e-walk-24-ranked-card.json", import.meta.url), "utf8"));
const walk37Cycle = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdyqrbz_bch4", "props": {"kind": "cycle", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "cycle": {"nodes": [{"lit": {"never": true}, "label": "Stress"}, {"lit": {"always": true}, "label": "↑ Cortisol"}, {"lit": {"always": true}, "label": "Poor Sleep"}, {"lit": {"var": "answer:q_q_mxdxjicx_k7om", "op": "has_any", "value": ["night_cravings"]}, "label": "Cravings"}, {"lit": {"var": "answer:q_q_mxdwq1c5_6cvd", "op": "in", "value": ["gain_fast_lose_slow"]}, "label": "Weight Gain"}], "reveal": "all"}, "title": "Your cortisol pattern"}}`);
const stress = "answer:q_q_mxdxjicx_k7om";
const answers = [
  { id: "answer:q_q_mxdwq1c5_6cvd", label: "Weight pattern", valueType: "text", choices: [
    { label: "It keeps going up", value: "gain_fast_lose_slow" }, { label: "Up and down", value: "yo_yo" }] },
  { id: stress, label: "Stress symptoms", valueType: "text", multiChoice: true, choices: [
    { label: "Stubborn belly fat", value: "belly_fat" }, { label: "Night cravings", value: "night_cravings" },
    { label: "Chronic stress", value: "chronic_stress" }, { label: "Constant fatigue", value: "fatigue" },
    { label: "Mood swings", value: "mood_swings" }] },
];
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

// The Sections list opens the inspector with quoteId null; R5-H puts the section's only quote on the editor element.
async function open(entry: string, node: Node, editorQuote: string | null) {
  const inspector = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] });
  const quoteAttr = editorQuote === null ? "" : ` data-lg-quote-id="${editorQuote}"`;
  const document = miniDocument(`<div id="lg-section-editor" data-section-id="111"${quoteAttr}>${inspector}</div>`);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: { select(record: Node): void; collect(record: Node): { changed: boolean; record: Node } } };
  const requests: string[] = [];
  const fetch = (url: string) => {
    requests.push(url);
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ answers }) });
  };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node, fetch });
  window.__LG_INSPECTOR__.select(node);
  await settle();
  return { client: window.__LG_INSPECTOR__, document, requests };
}
function control(root: { querySelectorAll(selector: string): MiniNode[] }, label: string) {
  const found = root.querySelectorAll("input, select").find(el => el.getAttribute("aria-label") === label);
  expect(found, label).toBeDefined();
  return found!;
}
const shown = (select: MiniNode) => select.querySelectorAll("option").find(option => option.value === select.value)?.textContent;

const words = "part-cycle/content/words-in-the-loop-3-to-8";
const order = "part-card/content/settings-for-the-chosen-way/ranked-list-order";
const answer = "part-card/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer";

describe("cycle rule editor fits the inspector (MAJOR 1)", () => {
  it("stacks question, comparison and value at the panel's width and wraps the tick boxes", async () => {
    const view = await open("part-cycle", walk37Cycle(), "16");
    const slot = view.document.querySelector(`[data-insp-control="${words}"] [data-insp-widget-slot="list"]`)!;
    const editor = slot.querySelectorAll("[data-insp-answer-rule]")[3]!;
    expect(editor.className || "").toBe(""); // no .studio-pair row (flex row, selects fixed at 160px)
    expect(editor.style).toMatchObject({ display: "flex", flexDirection: "column", alignItems: "stretch", minWidth: "0" });
    expect(editor.parentNode!.style).toMatchObject({ flex: "1 1 100%", minWidth: "0" });
    expect(editor.parentNode!.parentNode!.style.flexWrap).toBe("wrap");
    for (const label of ["Lights up when 4", "Question 4", "Comparison 4"]) {
      expect(control(slot, label).style, label).toMatchObject({ width: "100%", maxWidth: "100%", minWidth: "0" });
    }
    const tick = control(slot, "Night cravings 4");
    expect(tick.parentNode!.parentNode!.style).toMatchObject({ display: "flex", flexWrap: "wrap" });
    expect(slot.querySelectorAll("[data-insp-answer-rule]")[0]!.style.display).toBe("none"); // a Never row keeps it closed
  });
});

describe("R5-E pickers opened from the Sections list (MAJOR 2)", () => {
  it("cycle rules read the section's only quote and name the stored rules", async () => {
    const node = walk37Cycle();
    const bytes = JSON.stringify(node);
    const view = await open("part-cycle", node, "16");
    const slot = view.document.querySelector(`[data-insp-control="${words}"] [data-insp-widget-slot="list"]`)!;
    expect(view.requests).toEqual(["/api/admin/leadgen/dyn/l1/variables?quote_id=16"]);
    expect(shown(control(slot, "Lights up when 4"))).toBe("{Stress symptoms} includes any of Night cravings");
    expect(shown(control(slot, "Question 4"))).toBe("Stress symptoms");
    expect(slot.querySelectorAll("[data-insp-no-questions]")).toHaveLength(0);
    expect(view.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("tap order reads the section's only quote and names the answer and its options", async () => {
    const node = walk24Card();
    const bytes = JSON.stringify(node);
    const view = await open("part-card", node, "16");
    const slot = view.document.querySelector(`[data-insp-control="${order}"] [data-insp-widget-slot="list"]`)!;
    expect(view.requests).toEqual(["/api/admin/leadgen/dyn/l1/variables?quote_id=16"]);
    expect(shown(control(slot, "Ranked list · multi-choice answer"))).toBe("Stress symptoms");
    expect(shown(control(slot, "Item 4"))).toBe('Only when "Stubborn belly fat" is tapped');
    expect(view.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("with no quote anywhere, the stored rule and tap order show by their raw ref with a plain hint and no request", async () => {
    const cycle = await open("part-cycle", walk37Cycle(), null);
    const rules = cycle.document.querySelector(`[data-insp-control="${words}"] [data-insp-widget-slot="list"]`)!;
    expect(cycle.requests).toEqual([]);
    expect(shown(control(rules, "Lights up when 4"))).toBe("{" + stress + "} includes any of night_cravings");
    const hints = rules.querySelectorAll("[data-insp-no-questions]");
    expect(hints).toHaveLength(2);
    expect(hints[0]!.textContent).toContain("its questions cannot be listed");
    const ranked = await open("part-card", walk24Card(), null);
    const tap = ranked.document.querySelector(`[data-insp-control="${order}"] [data-insp-widget-slot="list"]`)!;
    expect(ranked.requests).toEqual([]);
    expect(shown(control(tap, "Ranked list · multi-choice answer"))).toBe(stress);
    expect(tap.querySelectorAll("[data-insp-no-questions]")).toHaveLength(1);
  });
});

describe("tap order: one answer picker and clear chips (MAJOR 4, MINOR 8)", () => {
  it("hides the covered catalogue row and draws the chips with the catalogue chip style", async () => {
    const view = await open("part-card", walk24Card(), "16");
    const covered = view.document.querySelector(`[data-insp-control="${answer}"]`)!;
    expect(covered.getAttribute("data-insp-covered-by")).toBe(order);
    expect(covered.hidden).toBe(true);
    const selects = view.document.querySelectorAll("select").filter(el => el.getAttribute("aria-label") === "Ranked list · multi-choice answer"
      || el.closest(`[data-insp-control="${answer}"]`));
    expect(selects.filter(el => !el.closest("[hidden]"))).toHaveLength(1);
    const chips = view.document.querySelector(`[data-insp-control="${order}"] [data-insp-widget-slot="list"]`)!.querySelectorAll("[role=\"group\"]").find(el => el.getAttribute("aria-label") === "Ranked list · order")!;
    expect(chips.className).toBe("lg-insp-chips");
    expect(chips.querySelectorAll('[aria-pressed="true"]').map(el => el.textContent)).toEqual(["By the tap order of an answer"]);
  });
});

describe("rule select change after a redraw (MINOR 1)", () => {
  it("the display script ignores a change from a select the rule editor already detached", () => {
    const entry = CATALOGUE.find(item => item.kind === "part")!;
    const html = renderTabStrip(entry, true);
    const script = html.slice(html.indexOf("<script data-insp-display>") + 26, html.indexOf("</script>"));
    const document = miniDocument('<div data-insp-root><div data-insp-entry><select class="form-select"></select></div></div>');
    const studio = { on() {}, selected: () => null, state: () => ({ content: { components: [] } }) };
    runInNewContext(script, { window: { __LG_INSPECTOR__: { studio } }, document });
    const root = document.querySelector("[data-insp-root]")! as unknown as { listeners: Map<string, ((ev: unknown) => void)[]> };
    const detached = document.createElement("select");
    const change = root.listeners.get("change")!;
    expect(change).toHaveLength(1);
    expect(() => change[0]!.call(root, { type: "change", target: detached })).not.toThrow();
  });
});

describe("unit link: a failed questions request says so (MINOR 7)", () => {
  const numberControl = "part-number/content/units/units";
  const unitsWidget = inspectorWidgets().find(def => def.id === "units")!;
  function page(quote: string) {
    vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ NumberInputQuestion: "part-number" }]);
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
      lane: "3", entries: ["part-number"], pending: [],
      bindings: { [numberControl]: { kind: "widget", widget: "units", covers: [numberControl], owns: unitsWidget.owns } },
    }]);
    vi.spyOn(slots, "dynInspectorGroups").mockReturnValue(adminGroups);
    try {
      const inspector = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: "lgs_walk15" });
      return { html: `<div id="lg-section-editor" data-section-public-id="lgs_walk15" data-lg-quote-id="${quote}"><main id="lg-studio-inspector">` +
        // X5: the full editor's page draws its groups and island script with v2 = true (renderSectionStudio).
        `<div data-insp-legacy hidden>${studioDynInspectorPanels(true).content}</div>${inspector}</main></div>`,
      script: `${studioDynClient(true)!.script}\n${inspectorClientScript()}` };
    } finally {
      vi.restoreAllMocks();
    }
  }
  const walk15 = () => ({ type: "NumberInputQuestion", question_id: "q_mxdwpvrh_6db9", internal_field: "goalWeightKg",
    answer_type: "number", required: true, props: { label: "Goal weight", min: 30, max: 300,
      dyn: { units: { pair: "kg_lbs", start: "a", follow: "currentWeightKg" } } } });

  it("shows a plain reason and keeps the saved link", async () => {
    const fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) }));
    const { html, script } = page("16");
    const document = miniDocument(html);
    const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: { select(node: unknown): void; collect(node: unknown): { changed: boolean } } };
    runInNewContext(script, { document, window, fetch });
    const node = walk15();
    window.__LG_INSPECTOR__.select(node);
    const slot = document.querySelector(`[data-insp-control="${numberControl}"] [data-insp-widget-slot="units"]`)!;
    await vi.waitFor(() => expect(slot.querySelector('[data-l2="units-follow-error"]')?.textContent)
      .toBe("Could not load the questions of this funnel, so some may be missing here. The saved link is kept. Reload the page to try again."));
    expect(fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/variables?quote_id=16");
    expect(slot.querySelector('[data-l2="units-follow"]')!.value).toBe("currentWeightKg");
    expect(window.__LG_INSPECTOR__.collect(node).changed).toBe(false);
  });
});
