// WC-4 (walk-critical, parts-motion): drives the real inspector on the walk funnel's own stored records.
// Records are copied verbatim from the production snapshot F/prod-snapshot-3 leadgen_sections.json (quote 16 "Walk challenge"):
// section 87 "Walk 21 interstitial_reframe", 111 "Walk 37 results", 116 "Walk 26 starting_point".
import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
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
  const window = {} as { __LG_INSPECTOR__: {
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
