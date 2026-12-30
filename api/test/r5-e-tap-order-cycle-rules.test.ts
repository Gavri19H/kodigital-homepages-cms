// R5-E: two catalogue controls the new editor (?inspector=2) left disabled, driven on the walk funnel's stored records.
// Ranked list · order + multi-choice answer (walk 24): the Card q_mxdyq10t_h8xn copied verbatim from
// dynfunnel-evidence/B/R4/B2-3/raw-24-card0-before.json (equal to r5-b-walk-24-card.json at 1436b0e2).
// Cycle "Lights up when" answer rules (walk 37): section 111 of F/prod-snapshot-3 leadgen_sections.json (as in wc-4-parts-motion).
// The answer catalogue mirrors GET dyn/l1/variables for the walk's questions (sections 91 "Walk 07 stress_symptoms" and
// 77 "Walk 20 weight_pattern" of the same snapshot).
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec as layout } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { spec as motion } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = { type: string; question_id: string; props: Record<string, any>; children?: Node[] };
const walk24Card = (): Node => JSON.parse(readFileSync(new URL("./fixtures/r5-e-walk-24-ranked-card.json", import.meta.url), "utf8"));
const walk21Cycle = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdx71i5_87sr", "props": {"kind": "cycle", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "cycle": {"nodes": [{"lit": {"never": true}, "label": "Stress"}, {"lit": {"always": true}, "label": "↑ Cortisol"}, {"lit": {"always": true}, "label": "Poor Sleep"}, {"lit": {"never": true}, "label": "Cravings"}, {"lit": {"never": true}, "label": "Weight Gain"}], "reveal": "one_by_one"}}}`);
const walk37Cycle = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdyqrbz_bch4", "props": {"kind": "cycle", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "cycle": {"nodes": [{"lit": {"never": true}, "label": "Stress"}, {"lit": {"always": true}, "label": "↑ Cortisol"}, {"lit": {"always": true}, "label": "Poor Sleep"}, {"lit": {"var": "answer:q_q_mxdxjicx_k7om", "op": "has_any", "value": ["night_cravings"]}, "label": "Cravings"}, {"lit": {"var": "answer:q_q_mxdwq1c5_6cvd", "op": "in", "value": ["gain_fast_lose_slow"]}, "label": "Weight Gain"}], "reveal": "all"}, "title": "Your cortisol pattern"}}`);

const stress = "answer:q_q_mxdxjicx_k7om";
const pattern = "answer:q_q_mxdwq1c5_6cvd";
const answers = [
  { id: "answer:q_q_age", label: "Age", valueType: "number" },
  { id: pattern, label: "Weight pattern", valueType: "text", choices: [
    { label: "It keeps going up", value: "gain_fast_lose_slow" }, { label: "Up and down", value: "yo_yo" },
    { label: "About the same", value: "stable" }] },
  { id: stress, label: "Stress symptoms", valueType: "text", multiChoice: true, choices: [
    { label: "Stubborn belly fat", value: "belly_fat" }, { label: "Night cravings", value: "night_cravings" },
    { label: "Chronic stress", value: "chronic_stress" }, { label: "Constant fatigue", value: "fatigue" },
    { label: "Mood swings", value: "mood_swings" }] },
];

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node as never] }).errors).toEqual([]);
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function open(entry: string, node: Node, quoteId: number | null = 16) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId, sectionPublicId: null }, { entries: [entry] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    select(record: Node): void;
    collect(record: Node): { changed: boolean; record: Node };
    changes(): { path: string }[];
  } };
  const requests: string[] = [];
  const fetch = (url: string) => {
    requests.push(url);
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ answers }) });
  };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node, fetch });
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  await settle();
  return { client, document, requests };
}
function control(root: { querySelectorAll(selector: string): MiniNode[] }, label: string) {
  const found = root.querySelectorAll("input, select").find(el => el.getAttribute("aria-label") === label);
  expect(found, label).toBeDefined();
  return found!;
}
const shown = (select: MiniNode) => select.querySelectorAll("option").find(option => option.value === select.value)?.textContent;
function choose(select: MiniNode, text: string) {
  const option = select.querySelectorAll("option").find(item => item.textContent === text);
  expect(option, text).toBeDefined();
  select.value = option!.value;
  select.fire("change");
}
function tick(box: MiniNode, on: boolean) {
  box.checked = on;
  box.fire("change");
}

describe("Ranked list · order and multi-choice answer (walk screen 24)", () => {
  const entry = "part-card";
  const order = entry + "/content/settings-for-the-chosen-way/ranked-list-order";
  const answer = entry + "/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer";
  async function ui(node: Node) {
    const opened = await open(entry, node);
    const slot = opened.document.querySelector(`[data-insp-control="${order}"] [data-insp-widget-slot="list"]`)!;
    expect(slot, "tap-order slot").toBeTruthy();
    const pressed = () => slot.querySelectorAll('[data-insp-tap-choice][aria-pressed="true"]').map(el => el.textContent);
    const chip = (label: string) => slot.querySelectorAll("[data-insp-tap-choice]").find(el => el.textContent === label)!.click();
    return { ...opened, slot, pressed, chip, field: (label: string) => control(slot, label) };
  }

  it.each(["part-card", "part-group"])("%s binds both controls instead of leaving them disabled", id => {
    for (const suffix of ["ranked-list-order", "ranked-list-multi-choice-answer"]) {
      const controlId = id + "/content/settings-for-the-chosen-way/" + suffix;
      expect(layout.pending, controlId).not.toContain(controlId);
      expect(layout.pendingReasons?.[controlId], controlId).toBeUndefined();
    }
    const binding = layout.bindings[id + "/content/settings-for-the-chosen-way/ranked-list-order"];
    expect(binding).toMatchObject({ kind: "widget", widget: "list", owns: ["props.dyn.limit.tap_order", "props.dyn.limit.tap_rows"] });
  });

  it("opens on the stored order by name and writes nothing untouched", async () => {
    const node = walk24Card();
    valid(node);
    const bytes = JSON.stringify(node);
    const view = await ui(node);
    expect(view.requests).toEqual(["/api/admin/leadgen/dyn/l1/variables?quote_id=16"]);
    expect(view.pressed()).toEqual(["By the tap order of an answer"]);
    expect(shown(view.field("Ranked list · multi-choice answer"))).toBe("Stress symptoms");
    // Weight pattern is not a multi-choice answer; Age has no options.
    expect(view.field("Ranked list · multi-choice answer").querySelectorAll("option").map(el => el.textContent))
      .toEqual(["Choose an earlier answer", "Stress symptoms"]);
    expect(shown(view.field("Item 1"))).toBe("Always shown");
    expect(shown(view.field("Item 4"))).toBe('Only when "Stubborn belly fat" is tapped');
    expect(shown(view.field("Item 5"))).toBe('Only when "Night cravings" is tapped');
    expect(shown(view.field("Item 8"))).toBe('Only when "Mood swings" is tapped');
    expect(view.client.changes()).toEqual([]);
    expect(view.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
    expect(answer in layout.bindings).toBe(false);
  });

  it("re-picking the same answer and links writes nothing", async () => {
    const node = walk24Card();
    const bytes = JSON.stringify(node);
    const view = await ui(node);
    view.chip("As built");
    view.chip("By the tap order of an answer");
    const item = view.field("Item 4");
    choose(item, 'Only when "Chronic stress" is tapped');
    choose(item, 'Only when "Stubborn belly fat" is tapped');
    choose(view.field("Item 9"), 'Only when "Constant fatigue" is tapped');
    choose(view.field("Item 9"), "Always shown");
    expect(view.client.collect(node).changed).toBe(false);
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("links one more item to an option, writing only tap_rows", async () => {
    const node = walk24Card();
    const view = await ui(node);
    choose(view.field("Item 9"), 'Only when "Night cravings" is tapped');
    const result = view.client.collect(node);
    const expected = walk24Card();
    expected.props.dyn.limit.tap_rows.q_mxdyquik_pdn = "night_cravings";
    expect(result).toEqual({ changed: true, record: expected });
    expect(view.client.changes().map(change => change.path)).toEqual(["props.dyn.limit.tap_rows"]);
    valid(result.record);
  });

  it("As built removes the tap order and its rows together", async () => {
    const node = walk24Card();
    const view = await ui(node);
    view.chip("As built");
    expect(view.slot.querySelectorAll("select")).toHaveLength(0);
    const result = view.client.collect(node);
    const expected = walk24Card();
    delete expected.props.dyn.limit.tap_order;
    delete expected.props.dyn.limit.tap_rows;
    expect(result).toEqual({ changed: true, record: expected });
    expect(view.client.changes().map(change => change.path).sort()).toEqual(["props.dyn.limit.tap_order", "props.dyn.limit.tap_rows"]);
    valid(result.record);
  });

  it("starts a tap order on a Ranked list: nothing until an answer is picked, then tap_order, then its rows", async () => {
    const node = walk24Card();
    delete node.props.dyn.limit.tap_order;
    delete node.props.dyn.limit.tap_rows;
    valid(node);
    const view = await ui(node);
    expect(view.pressed()).toEqual(["As built"]);
    expect(view.requests).toEqual([]);
    view.chip("By the tap order of an answer");
    await settle();
    expect(view.client.collect(node).changed).toBe(false);
    choose(view.field("Ranked list · multi-choice answer"), "Stress symptoms");
    let result = view.client.collect(node);
    const expected = structuredClone(node);
    expected.props.dyn.limit.tap_order = stress;
    expect(result).toEqual({ changed: true, record: expected });
    choose(view.field("Item 2"), 'Only when "Mood swings" is tapped');
    result = view.client.collect(node);
    expected.props.dyn.limit.tap_rows = { q_mxdyq6ji_cczz: "mood_swings" };
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });
});

describe("Cycle: Lights up when answer rules (walk screen 37)", () => {
  const entry = "part-cycle";
  const words = entry + "/content/words-in-the-loop-3-to-8";
  async function ui(node: Node, quoteId: number | null = 16) {
    const opened = await open(entry, node, quoteId);
    const slot = opened.document.querySelector(`[data-insp-control="${words}"] [data-insp-widget-slot="list"]`)!;
    return { ...opened, slot, field: (label: string) => control(slot, label) };
  }

  it("is bound to the word rows", () => {
    expect(motion.bindings[words]).toBeDefined();
  });

  it("shows each stored rule by name and writes nothing untouched", async () => {
    const node = walk37Cycle();
    valid(node);
    const bytes = JSON.stringify(node);
    const view = await ui(node);
    expect(shown(view.field("Lights up when 1"))).toBe("Never");
    expect(shown(view.field("Lights up when 2"))).toBe("Always");
    expect(shown(view.field("Lights up when 4"))).toBe("{Stress symptoms} includes any of Night cravings");
    expect(shown(view.field("Lights up when 5"))).toBe("{Weight pattern} is one of It keeps going up");
    expect(shown(view.field("Question 4"))).toBe("Stress symptoms");
    expect(shown(view.field("Comparison 4"))).toBe("includes any of");
    expect(view.field("Night cravings 4").checked).toBe(true);
    expect(view.field("Stubborn belly fat 4").checked).toBe(false);
    expect(view.client.changes()).toEqual([]);
    expect(view.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("Walk 21 (Always / Never only) opens with no request and no writes", async () => {
    const node = walk21Cycle();
    const view = await ui(node);
    expect(view.requests).toEqual([]);
    expect(shown(view.field("Lights up when 2"))).toBe("Always");
    expect(view.client.collect(node)).toEqual({ changed: false, record: node });
  });

  it("without a funnel it still shows the stored rule rather than Custom (kept)", async () => {
    const view = await ui(walk37Cycle(), null);
    expect(view.requests).toEqual([]);
    expect(shown(view.field("Lights up when 4"))).toBe("{" + stress + "} includes any of night_cravings");
  });

  it("adds an answer to a rule, writing only props.cycle.nodes", async () => {
    const node = walk37Cycle();
    const view = await ui(node);
    tick(view.field("Stubborn belly fat 4"), true);
    expect(shown(view.field("Lights up when 4"))).toBe("{Stress symptoms} includes any of Night cravings, Stubborn belly fat");
    const result = view.client.collect(node);
    const expected = walk37Cycle();
    (expected.props.cycle.nodes as { lit: unknown }[])[3]!.lit = { var: stress, op: "has_any", value: ["night_cravings", "belly_fat"] };
    expect(result).toEqual({ changed: true, record: expected });
    expect(view.client.changes().map(change => change.path)).toEqual(["props.cycle.nodes"]);
    valid(result.record);
  });

  it("re-picking the saved rule writes nothing", async () => {
    const node = walk37Cycle();
    const bytes = JSON.stringify(node);
    const view = await ui(node);
    tick(view.field("Stubborn belly fat 4"), true);
    tick(view.field("Stubborn belly fat 4"), false);
    choose(view.field("Comparison 5"), "is");
    choose(view.field("Comparison 5"), "is one of");
    choose(view.field("Lights up when 1"), "Always");
    choose(view.field("Lights up when 1"), "Never");
    expect(view.client.collect(node).changed).toBe(false);
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("builds a new rule from the funnel's questions: question, comparison, answer", async () => {
    const node = walk37Cycle();
    const view = await ui(node);
    choose(view.field("Lights up when 1"), "An answer rule");
    await settle();
    expect(view.client.collect(node).changed).toBe(false);
    choose(view.field("Question 1"), "Weight pattern");
    choose(view.field("Comparison 1"), "is");
    choose(view.field("Answer 1"), "Up and down");
    expect(shown(view.field("Lights up when 1"))).toBe("{Weight pattern} is Up and down");
    let result = view.client.collect(node);
    const expected = walk37Cycle();
    const nodes = expected.props.cycle.nodes as { lit: unknown }[];
    nodes[0]!.lit = { var: pattern, op: "eq", value: "yo_yo" };
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
    choose(view.field("Question 1"), "Age");
    choose(view.field("Comparison 1"), "more than");
    const value = view.field("Value 1");
    value.value = "49.5";
    value.fire("input");
    result = view.client.collect(node);
    nodes[0]!.lit = { var: "answer:q_q_age", op: "gt", value: 49.5 };
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });
});
