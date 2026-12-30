// WC-4 (walk-critical, parts-motion): drives the real inspector on the walk funnel's own stored records.
// Records are copied verbatim from the production snapshot F/prod-snapshot-3 leadgen_sections.json (quote 16 "Walk challenge"):
// section 87 "Walk 21 interstitial_reframe", 111 "Walk 37 results", 116 "Walk 26 starting_point".
import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = { type: string; question_id: string; props: Record<string, unknown> & { cycle?: Record<string, unknown>; scale?: Record<string, unknown> } };

const walk21Cycle = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdx71i5_87sr", "props": {"kind": "cycle", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "cycle": {"nodes": [{"lit": {"never": true}, "label": "Stress"}, {"lit": {"always": true}, "label": "↑ Cortisol"}, {"lit": {"always": true}, "label": "Poor Sleep"}, {"lit": {"never": true}, "label": "Cravings"}, {"lit": {"never": true}, "label": "Weight Gain"}], "reveal": "one_by_one"}}}`);
const walk37Cycle = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdyqrbz_bch4", "props": {"kind": "cycle", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "cycle": {"nodes": [{"lit": {"never": true}, "label": "Stress"}, {"lit": {"always": true}, "label": "↑ Cortisol"}, {"lit": {"always": true}, "label": "Poor Sleep"}, {"lit": {"var": "answer:q_q_mxdxjicx_k7om", "op": "has_any", "value": ["night_cravings"]}, "label": "Cravings"}, {"lit": {"var": "answer:q_q_mxdwq1c5_6cvd", "op": "in", "value": ["gain_fast_lose_slow"]}, "label": "Weight Gain"}], "reveal": "all"}, "title": "Your cortisol pattern"}}`);
const walk26Scale = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdz85tv_gi96", "props": {"kind": "scale", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "start": {"var": "calc:c1"}, "scale": {"zones": [{"upto": 18.5, "tone": "mid", "label": "UNDERWEIGHT"}, {"upto": 25, "tone": "good", "label": "NORMAL"}, {"upto": 30, "tone": "mid", "label": "OVERWEIGHT"}, {"upto": 40, "tone": "bad", "label": "HIGH"}], "you_label": "You — {{v:s1}}"}, "min": {"num": 15}, "max": {"num": 40}, "dyn": {"vars": {"spans": {"s1": {"var": "calc:c1"}}}}}}`);

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

function open(entry: string, node: Node) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    select(record: Node): void;
    collect(record: Node): { changed: boolean; record: Node };
    changes(): { path: string }[];
  } };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node });
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  const field = (suffix: string) => document.querySelector(`[data-insp-control="${entry}/${suffix}"]`)!;
  function pick(suffix: string, label: string) {
    const button = field(suffix).querySelectorAll("[data-insp-option]").find(option => option.getAttribute("data-insp-option") === label);
    expect(button, label).toBeDefined();
    button!.click();
  }
  function pressed(suffix: string) {
    return field(suffix).querySelectorAll('[data-insp-option][aria-pressed="true"]').map(option => option.getAttribute("data-insp-option"));
  }
  return { client, field, pick, pressed };
}

describe("Cycle: Words appear (walk screens 21 and 37)", () => {
  const entry = "part-cycle";
  const control = entry + "/animation/words-appear";

  it("is bound, not pending", () => {
    expect(spec.bindings[control]).toBeDefined();
    expect(spec.pending).not.toContain(control);
  });

  it.each([["Walk 21", walk21Cycle, "One by one"], ["Walk 37", walk37Cycle, "All at once"]] as const)(
    "%s opens on its stored choice and saves nothing untouched", (_name, record, shown) => {
      const node = record();
      valid(node);
      const bytes = JSON.stringify(node);
      const ui = open(entry, node);
      expect(ui.pressed("animation/words-appear")).toEqual([shown]);
      expect(ui.client.changes()).toEqual([]);
      expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
      expect(JSON.stringify(node)).toBe(bytes);
    });

  it("Walk 37: picking One by one writes only props.cycle.reveal", () => {
    const node = walk37Cycle();
    const ui = open(entry, node);
    ui.pick("animation/words-appear", "One by one");
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.cycle.reveal"]);
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    expected.props.cycle!.reveal = "one_by_one";
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });

  it("Walk 21: an authored gap is removed when switching to All at once, and the gap control hides", () => {
    const node = walk21Cycle();
    node.props.cycle!.gap_between_words = 0.5;
    valid(node);
    const ui = open(entry, node);
    expect(ui.field("animation/gap-between-words").hidden).toBe(false);
    ui.pick("animation/words-appear", "All at once");
    expect(ui.field("animation/gap-between-words").hidden).toBe(true);
    expect(ui.client.changes().map(change => change.path).sort()).toEqual(["props.cycle.gap_between_words", "props.cycle.reveal"]);
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    delete expected.props.cycle!.gap_between_words;
    expected.props.cycle!.reveal = "all";
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });
});

describe("Scale: \"You\" label (walk screen 26)", () => {
  const entry = "part-scale";
  const control = entry + "/content/you-label";

  it("is bound, not pending", () => {
    expect(spec.bindings[control]).toBeDefined();
    expect(spec.pending).not.toContain(control);
  });

  it("opens the stored label, saves nothing untouched, and edits only props.scale.you_label", () => {
    const node = walk26Scale();
    valid(node);
    const bytes = JSON.stringify(node);
    const ui = open(entry, node);
    const input = ui.field("content/you-label").querySelector("[data-insp-input]")!;
    expect(input.value).toBe("You — {{v:s1}}");
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    input.value = "Your BMI {{v:s1}}";
    input.fire("input");
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.scale.you_label"]);
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    expected.props.scale!.you_label = "Your BMI {{v:s1}}";
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("stores a whole valid scale on an older Visual without one", () => {
    const node: Node = { type: "Visual", question_id: "sparse-scale", props: { kind: "scale", fill: defaultVisualProps("scale").fill } };
    valid(node);
    const ui = open(entry, node);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    const input = ui.field("content/you-label").querySelector("[data-insp-input]")!;
    input.value = "You are here";
    input.fire("input");
    const result = ui.client.collect(node);
    expect(result.changed).toBe(true);
    expect(result.record.props.scale).toEqual({ ...defaultVisualProps("scale").scale, you_label: "You are here" });
    valid(result.record);
  });
});

// Section 88 "Walk 33 review_loading" and 92 "Walk 27 plan_stages" (quote 16), verbatim.
const walk33Bars = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdxbxtn_48sk", "props": {"kind": "bars", "fill": {"mode": "time", "seconds": 9, "show": "percent", "messages": ["Analyzing your profile...", "Building your walking zones...", "Personalizing your milestones...", "Finalizing your plan..."]}, "bars": {"direction": "across", "items": [{"value": {"num": 100}, "label": "Building your plan"}], "shares": false}, "title": "Building your plan"}}`);
const walk27Bars = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdxj7gw_dbq6", "props": {"kind": "bars", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "bars": {"direction": "across", "items": [{"value": {"num": 25}, "label": ""}], "shares": false}}}`);

function listUi(entry: string, suffix: string, node: Node) {
  const ui = open(entry, node);
  const slot = ui.field(suffix).querySelector('[data-insp-widget-slot="list"]')!;
  expect(slot, "list slot").toBeTruthy();
  const rows = () => slot.querySelectorAll("li");
  const click = (label: string) => {
    const button = slot.querySelectorAll("button").find(el => el.getAttribute("aria-label") === label || el.textContent === label);
    expect(button, label).toBeDefined();
    button!.click();
  };
  const input = (label: string) => slot.querySelectorAll("input, select").find(el => el.getAttribute("aria-label") === label)!;
  const shown = (select: ReturnType<typeof input>) =>
    select.querySelectorAll("option").find(option => option.value === select.value)?.textContent;
  return { ...ui, slot, rows, click, input, shown };
}

describe("Bars chart: Bars (1 to 8) (walk screens 27 and 33)", () => {
  const entry = "part-bars-chart";
  const suffix = "content/bars-1-to-8";

  it("is bound to the bar rows, not pending", () => {
    expect(spec.bindings[entry + "/" + suffix]).toBeDefined();
    expect(spec.pending).not.toContain(entry + "/" + suffix);
  });

  it.each([["Walk 33", walk33Bars], ["Walk 27", walk27Bars]] as const)("%s shows its bar and saves nothing untouched", (_name, record) => {
    const node = record();
    valid(node);
    const bytes = JSON.stringify(node);
    const ui = listUi(entry, suffix, node);
    expect(ui.rows()).toHaveLength(1);
    const bar = (node.props.bars as { items: { label: string; value: { num: number } }[] }).items[0]!;
    expect(ui.input("Label 1").value).toBe(bar.label);
    expect(ui.input("Value 1").value).toBe(String(bar.value.num));
    expect(ui.shown(ui.input("Show when 1"))).toBe("Always");
    expect(ui.client.changes()).toEqual([]);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("Walk 33: edits the bar's value and label, writing only props.bars.items", () => {
    const node = walk33Bars();
    const ui = listUi(entry, suffix, node);
    const value = ui.input("Value 1");
    value.value = "90";
    value.fire("input");
    const label = ui.input("Label 1");
    label.value = "Building your walking plan";
    label.fire("input");
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    (expected.props.bars as { items: unknown[] }).items = [{ value: { num: 90 }, label: "Building your walking plan" }];
    expect(result).toEqual({ changed: true, record: expected });
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.bars.items"]);
    valid(result.record);
  });

  it("Walk 27: adds a valid second bar, keeps the minimum of one, and stores an icon only when typed", () => {
    const node = walk27Bars();
    const ui = listUi(entry, suffix, node);
    expect(ui.slot.querySelectorAll("button").find(el => el.getAttribute("aria-label") === "Remove item 1")!.disabled).toBe(true);
    ui.click("+ Add bar");
    const label = ui.input("Label 2");
    label.value = "Week 4";
    label.fire("input");
    const value = ui.input("Value 2");
    value.value = "50";
    value.fire("input");
    const icon = ui.input("Icon 2");
    icon.value = "🚶";
    icon.fire("input");
    const result = ui.client.collect(node);
    expect((result.record.props.bars as { items: unknown[] }).items).toEqual([
      { value: { num: 25 }, label: "" }, { label: "Week 4", value: { num: 50 }, icon: "🚶" },
    ]);
    valid(result.record);
  });
});

describe("Cycle: Words in the loop (3 to 8) (walk screens 21 and 37)", () => {
  const entry = "part-cycle";
  const suffix = "content/words-in-the-loop-3-to-8";

  it("is bound to the word rows, not pending", () => {
    expect(spec.bindings[entry + "/" + suffix]).toBeDefined();
    expect(spec.pending).not.toContain(entry + "/" + suffix);
  });

  it.each([["Walk 21", walk21Cycle], ["Walk 37", walk37Cycle]] as const)("%s shows its words and saves nothing untouched", (_name, record) => {
    const node = record();
    const bytes = JSON.stringify(node);
    const ui = listUi(entry, suffix, node);
    expect(ui.rows()).toHaveLength(5);
    expect(ui.rows().map((_row, index) => ui.input("Word " + (index + 1)).value))
      .toEqual(["Stress", "↑ Cortisol", "Poor Sleep", "Cravings", "Weight Gain"]);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("Walk 21: switches a word from Never to Always, writing only props.cycle.nodes", () => {
    const node = walk21Cycle();
    const ui = listUi(entry, suffix, node);
    const lit = ui.input("Lights up when 1");
    expect(ui.shown(lit)).toBe("Never");
    lit.value = lit.querySelectorAll("option").find(option => option.textContent === "Always")!.value;
    lit.fire("change");
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    (expected.props.cycle!.nodes as { lit: unknown }[])[0]!.lit = { always: true };
    expect(result).toEqual({ changed: true, record: expected });
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.cycle.nodes"]);
    valid(result.record);
  });

  it("Walk 37: keeps an answer rule (shown as the rule, R5-E) while its word is renamed", () => {
    const node = walk37Cycle();
    const ui = listUi(entry, suffix, node);
    expect(ui.shown(ui.input("Lights up when 4"))).toBe("{answer:q_q_mxdxjicx_k7om} includes any of night_cravings");
    const word = ui.input("Word 4");
    word.value = "Night cravings";
    word.fire("input");
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    (expected.props.cycle!.nodes as { label: string }[])[3]!.label = "Night cravings";
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });

  it("adds a word that starts Always lit and keeps the minimum of three", () => {
    const node = walk21Cycle();
    const ui = listUi(entry, suffix, node);
    ui.click("+ Add word");
    const word = ui.input("Word 6");
    word.value = "Low energy";
    word.fire("input");
    const result = ui.client.collect(node);
    expect((result.record.props.cycle!.nodes as unknown[])[5]).toEqual({ label: "Low energy", lit: { always: true } });
    valid(result.record);
    ui.click("Remove item 1");
    ui.click("Remove item 1");
    ui.click("Remove item 1");
    expect(ui.rows()).toHaveLength(3);
    expect(ui.slot.querySelectorAll("button").find(el => el.getAttribute("aria-label") === "Remove item 1")!.disabled).toBe(true);
  });
});

describe("Scale: Zones (2 to 6) (walk screen 26)", () => {
  const entry = "part-scale";
  const suffix = "content/zones-2-to-6";
  type Zones = { zones: Record<string, unknown>[]; zone_messages?: unknown[] };

  it("is bound to the zone rows, not pending", () => {
    expect(spec.bindings[entry + "/" + suffix]).toBeDefined();
    expect(spec.pending).not.toContain(entry + "/" + suffix);
  });

  it("shows the four stored zones in order, without move buttons, and saves nothing untouched", () => {
    const node = walk26Scale();
    const bytes = JSON.stringify(node);
    const ui = listUi(entry, suffix, node);
    expect(ui.rows()).toHaveLength(4);
    expect([1, 2, 3, 4].map(n => [ui.input("Up to " + n).value, ui.input("Label " + n).value, ui.shown(ui.input("Colour " + n))]))
      .toEqual([["18.5", "UNDERWEIGHT", "Middle"], ["25", "NORMAL", "Good"], ["30", "OVERWEIGHT", "Middle"], ["40", "HIGH", "Bad"]]);
    expect(ui.slot.querySelectorAll("button").map(el => el.textContent)).not.toContain("↑");
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("edits a zone's colour and limit, writing only props.scale.zones", () => {
    const node = walk26Scale();
    const ui = listUi(entry, suffix, node);
    const colour = ui.input("Colour 1");
    colour.value = colour.querySelectorAll("option").find(option => option.textContent === "Bad")!.value;
    colour.fire("change");
    const upto = ui.input("Up to 4");
    upto.value = "45";
    upto.fire("input");
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    const scale = expected.props.scale as unknown as Zones;
    scale.zones[0]!.tone = "bad";
    scale.zones[3]!.upto = 45;
    expect(result).toEqual({ changed: true, record: expected });
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.scale.zones"]);
    valid(result.record);
  });

  it("adds a fifth zone with its limit, label and colour", () => {
    const node = walk26Scale();
    const ui = listUi(entry, suffix, node);
    ui.click("+ Add zone");
    const upto = ui.input("Up to 5");
    upto.value = "50";
    upto.fire("input");
    const label = ui.input("Label 5");
    label.value = "VERY HIGH";
    label.fire("input");
    const colour = ui.input("Colour 5");
    colour.value = colour.querySelectorAll("option").find(option => option.textContent === "Bad")!.value;
    colour.fire("change");
    const result = ui.client.collect(node);
    expect((result.record.props.scale as unknown as Zones).zones[4]).toEqual({ label: "VERY HIGH", upto: 50, tone: "bad" });
    valid(result.record);
  });

  it("keeps zones a visitor message points at, and those before them", () => {
    const node = walk26Scale();
    (node.props.scale as unknown as Zones).zone_messages = [{ zone: 2, message: "Above the healthy range." }];
    valid(node);
    const ui = listUi(entry, suffix, node);
    const remove = (n: number) => ui.slot.querySelectorAll("button").find(el => el.getAttribute("aria-label") === "Remove item " + n)!;
    expect([1, 2, 3, 4].map(n => remove(n).disabled)).toEqual([true, true, true, false]);
    remove(4).click();
    const result = ui.client.collect(node);
    expect((result.record.props.scale as unknown as Zones).zones).toHaveLength(3);
    valid(result.record);
  });
});

describe("an older Visual without its kind's settings object", () => {
  function sparse(kind: "bars" | "cycle" | "scale"): Node {
    return { type: "Visual", question_id: "sparse-" + kind, props: { kind, fill: defaultVisualProps(kind).fill } };
  }

  it("saves nothing untouched, then stores a whole valid settings object around the first edit", () => {
    const bars = sparse("bars");
    valid(bars);
    const barsUi = listUi("part-bars-chart", "content/bars-1-to-8", bars);
    expect(barsUi.client.collect(bars)).toEqual({ changed: false, record: bars });
    barsUi.click("+ Add bar");
    const label = barsUi.input("Label 1");
    label.value = "Week 1";
    label.fire("input");
    const barsSaved = barsUi.client.collect(bars).record;
    expect(barsSaved.props.bars).toEqual({ ...defaultVisualProps("bars").bars, items: [{ label: "Week 1", value: { num: 0 } }] });
    valid(barsSaved);

    const cycle = sparse("cycle");
    valid(cycle);
    const cycleUi = open("part-cycle", cycle);
    expect(cycleUi.client.collect(cycle)).toEqual({ changed: false, record: cycle });
    cycleUi.pick("animation/words-appear", "All at once");
    const cycleSaved = cycleUi.client.collect(cycle).record;
    expect(cycleSaved.props.cycle).toEqual({ ...defaultVisualProps("cycle").cycle, reveal: "all" });
    valid(cycleSaved);

    const scale = sparse("scale");
    const scaleUi = listUi("part-scale", "content/zones-2-to-6", scale);
    expect(scaleUi.client.collect(scale)).toEqual({ changed: false, record: scale });
    scaleUi.click("+ Add zone");
    scaleUi.click("+ Add zone");
    [["Up to 1", "25"], ["Label 1", "Normal"], ["Up to 2", "30"], ["Label 2", "Over"]].forEach(([name, text]) => {
      const input = scaleUi.input(name!);
      input.value = text!;
      input.fire("input");
    });
    const scaleSaved = scaleUi.client.collect(scale).record;
    expect(scaleSaved.props.scale).toEqual({ ...defaultVisualProps("scale").scale,
      zones: [{ label: "Normal", upto: 25 }, { label: "Over", upto: 30 }] });
    valid(scaleSaved);
  });
});

// Section 82 "Walk 38 paywall" and 107 "Walk 18 weight_projection" (quote 16), verbatim.
const walk38Line = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdwyujh_aoe9", "props": {"kind": "line", "fill": {"mode": "time", "seconds": 2, "show": "none"}, "end": {"var": "answer:q_q_mxdwpvrh_6db9"}, "line": {"shape": "ease_out", "points": 4, "labels": "ends", "area": false, "gradient": false, "from_date": {"var": "ready:today"}, "to_date": {"var": "calc:c8"}, "zone": {"after": "end", "label": "Maintain weight"}, "callout": {"point": "end", "text": "Goal"}}, "axis_ticks": {"start_label": "NOW"}, "title": "Weight projection line chart", "start": {"var": "answer:q_q_mxdwpvs3_d4dk"}}}`);
const walk18Line = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdy87iq_9bt6", "props": {"kind": "line", "fill": {"mode": "time", "seconds": 2, "show": "number"}, "start": {"var": "answer:q_q_mxdwpvs3_d4dk", "format": "unit_visitor"}, "end": {"var": "answer:q_q_mxdwpvrh_6db9", "format": "unit_visitor"}, "line": {"shape": "ease_out", "points": 4, "labels": "ends", "area": true, "gradient": false, "from_date": {"var": "ready:today"}, "to_date": {"var": "calc:c8"}, "zone": {"after": "end", "label": ""}}}}`);

describe("Line chart: callout and zone (walk screens 18 and 38)", () => {
  const entry = "part-line-chart";
  type Line = { line: Record<string, unknown> };
  const ids = ["callout-on-a-point", "callout-text", "zone-after-a-point", "zone-label"].map(id => entry + "/content/" + id);

  it("binds all four controls", () => {
    for (const id of ids) {
      expect(spec.bindings[id], id).toBeDefined();
      expect(spec.pending).not.toContain(id);
    }
  });

  it.each([["Walk 38", walk38Line], ["Walk 18", walk18Line]] as const)("%s shows its annotations and saves nothing untouched", (name, record) => {
    const node = record();
    valid(node);
    const bytes = JSON.stringify(node);
    const ui = open(entry, node);
    const walk38 = name === "Walk 38";
    expect(ui.pressed("content/callout-on-a-point")).toEqual([walk38 ? "Last point" : "Off"]);
    expect(ui.field("content/callout-text").hidden).toBe(false);
    if (walk38) expect(ui.field("content/callout-text").querySelector("[data-insp-input]")!.value).toBe("Goal");
    expect(ui.pressed("content/zone-after-a-point")).toEqual(["After the last point"]);
    expect(ui.field("content/zone-label").querySelector("[data-insp-input]")!.value).toBe(walk38 ? "Maintain weight" : "");
    expect(ui.client.changes()).toEqual([]);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("Walk 18: turns the callout on at the last point and types its text into a whole valid callout", () => {
    const node = walk18Line();
    const ui = open(entry, node);
    ui.pick("content/callout-on-a-point", "Last point");
    const text = ui.field("content/callout-text").querySelector("[data-insp-input]")!;
    text.value = "Goal";
    text.fire("input");
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    (expected.props as unknown as Line).line.callout = { point: "end", text: "Goal" };
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });

  it("Walk 18: typing callout text while it is Off stores a whole callout at the last point", () => {
    const node = walk18Line();
    const ui = open(entry, node);
    const text = ui.field("content/callout-text").querySelector("[data-insp-input]")!;
    text.value = "Goal";
    text.fire("input");
    expect(ui.client.changes().map(change => change.path).sort()).toEqual(["props.line.callout", "props.line.callout.text"]);
    const result = ui.client.collect(node);
    expect((result.record.props as unknown as Line).line.callout).toEqual({ point: "end", text: "Goal" });
    valid(result.record);
  });

  it("Walk 38: Off deletes the whole zone; Point number… anchors the callout at the first point", () => {
    const node = walk38Line();
    const ui = open(entry, node);
    ui.pick("content/zone-after-a-point", "Off");
    ui.pick("content/callout-on-a-point", "Point number…");
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    const line = (expected.props as unknown as Line).line;
    delete line.zone;
    line.callout = { point: 0, text: "Goal" };
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });
});

// Section 82 "Walk 38 paywall" (quote 16), a Rating there, verbatim. The store badge rows are the gap list's O-7b need.
const walk38Rating = (): Node => JSON.parse(String.raw`{"type": "Rating", "question_id": "q_mxehg1qn_6904", "props": {"stars": 5, "colour": "accent", "show": "stars"}}`);

describe("Rating: Store badges (walk screen 38)", () => {
  const entry = "part-rating";
  const suffix = "content/store-badges";

  it("is bound to the badge rows, not pending", () => {
    expect(spec.bindings[entry + "/" + suffix]).toBeDefined();
    expect(spec.pending).not.toContain(entry + "/" + suffix);
  });

  it("saves nothing untouched, then stores two valid badges with their scores", () => {
    const node = walk38Rating();
    valid(node);
    const bytes = JSON.stringify(node);
    const ui = listUi(entry, suffix, node);
    expect(ui.rows()).toHaveLength(0);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    ui.click("+ Add badge");
    ui.click("+ Add badge");
    expect(ui.slot.querySelectorAll("button").find(el => el.textContent === "+ Add badge")!.disabled).toBe(true);
    const second = ui.input("Store 2");
    second.value = second.querySelectorAll("option").find(option => option.textContent === "Google Play")!.value;
    second.fire("change");
    [["Score 1", "4.8"], ["Score 2", "4.9"]].forEach(([name, text]) => {
      const input = ui.input(name!);
      input.value = text!;
      input.fire("input");
    });
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.store_badges"]);
    const result = ui.client.collect(node);
    expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props,
      store_badges: [{ store: "app_store", score: "4.8" }, { store: "google_play", score: "4.9" }] } } });
    valid(result.record);
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("shows stored badges and keeps the last one", () => {
    const node = walk38Rating();
    node.props.show = "store_badges";
    node.props.store_badges = [{ store: "google_play", score: "4.9" }];
    valid(node);
    const ui = listUi(entry, suffix, node);
    expect(ui.shown(ui.input("Store 1"))).toBe("Google Play");
    expect(ui.input("Score 1").value).toBe("4.9");
    expect(ui.slot.querySelectorAll("button").find(el => el.getAttribute("aria-label") === "Remove item 1")!.disabled).toBe(true);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
  });
});

// Section 126 "WF 12 plan_ready" (quote 17 walk-fit), verbatim.
const wf12Line = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxeqtyyu_l9mo", "props": {"kind": "line", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "start": {"var": "answer:q_q_mxer85rd_4bek"}, "end": {"var": "answer:q_q_mxer8fbm_7lru"}, "line": {"shape": "ease_out", "points": 4, "labels": "words", "area": true, "gradient": true, "start_word": "Now", "end_word": "After 4 weeks"}, "axis_ticks": {"weeks": true, "week_word": "Week"}}}`);

describe("Line chart: Runs across and To date (walk 18 and 38, walk-fit 12)", () => {
  const entry = "part-line-chart";
  type Line = { line: Record<string, unknown>; axis_ticks?: Record<string, unknown> };

  it("binds both controls", () => {
    for (const id of ["runs-across", "to-date"].map(suffix => entry + "/content/" + suffix)) {
      expect(spec.bindings[id], id).toBeDefined();
      expect(spec.pending).not.toContain(id);
    }
  });

  it.each([["Walk 18", walk18Line, "From today to a date"], ["Walk 38", walk38Line, "From today to a date"],
    ["Walk-fit 12", wf12Line, "A number of weeks"]] as const)("%s shows %s and saves nothing untouched", (_name, record, shown) => {
    const node = record();
    valid(node);
    const bytes = JSON.stringify(node);
    const ui = open(entry, node);
    expect(ui.pressed("content/runs-across")).toEqual([shown]);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("Walk-fit 12: From today to a date stores ready:today and drops the weeks axis", () => {
    const node = wf12Line();
    const ui = open(entry, node);
    expect(ui.field("content/to-date").querySelector('[data-insp-widget-slot="value-ref"]')).toBeTruthy();
    ui.pick("content/runs-across", "From today to a date");
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    const props = expected.props as unknown as Line;
    props.line.from_date = { var: "ready:today" };
    delete props.axis_ticks!.weeks;
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });

  it("Walk 18: A number of weeks turns the weeks axis on and removes both dates", () => {
    const node = walk18Line();
    const ui = open(entry, node);
    ui.pick("content/runs-across", "A number of weeks");
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    const props = expected.props as unknown as Line;
    delete props.line.from_date;
    delete props.line.to_date;
    props.axis_ticks = { weeks: true };
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });
});

describe("Line chart fields on a Visual without a line (WC-4m)", () => {
  const entry = "part-line-chart";
  // Section 103 "Walk P1 paywall exit offer" shape without its line: a valid older line Visual.
  const lineless = (): Node => {
    const node = walk38Line();
    delete (node.props as { line?: unknown }).line;
    return node;
  };

  it("To date saves nothing untouched, then stores its value inside a complete valid line", () => {
    const node = lineless();
    valid(node);
    const bytes = JSON.stringify(node);
    const ui = open(entry, node);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    const number = ui.field("content/to-date").querySelector('input[type="number"]')!;
    number.value = "12";
    number.fire("input");
    const result = ui.client.collect(node);
    expect(result.changed).toBe(true);
    expect((result.record.props as { line?: unknown }).line).toEqual({ ...defaultVisualProps("line").line, to_date: { num: 12 } });
    expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("every scalar line field stores a complete valid line around its first value", () => {
    const cases = [
      ["content/points-on-the-line", 6], ["content/labels-on-the-points", "Every point"], ["style/line-shape", "Straight"],
      ["style/fill-under-the-line", true], ["style/colour-changes-from-start-to-end", true],
      ["content/runs-across", "From today to a date"], ["content/callout-on-a-point", "Last point"],
      ["content/zone-after-a-point", "After the last point"], ["content/callout-text", "Goal"], ["content/zone-label", "Maintain"],
    ] as const;
    for (const [suffix, input] of cases) {
      const node = lineless();
      const id = entry + "/" + suffix;
      const state = load(node, { live: true });
      touch(state, id);
      const result = collect(state, spec.bindings, () => input, () => { throw new Error("no widget"); });
      expect(result.changed, id).toBe(true);
      expect(validateSectionContent({ components: [result.record] }).errors, id).toEqual([]);
    }
  });
});
