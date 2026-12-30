// W2-I 2 (walk-fit 40 BMI summary, I2 40): the source scale card shows "Body Mass Index (BMI)" above the track
// and "Normal - 25.1" on its right. Storage (K7a-34 props.scale.show_title_page, K7a-35 props.scale.reference_mark)
// and the visitor drawing (dynamic/l6/client/scale.ts) existed; the editor rows "Show the title on the page" and
// "Reference mark" were "Not available yet". Drives the real inspector on the walk Scale record
// (F/prod-snapshot-3, section 116 "Walk 26 starting_point").
import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = { type: string; question_id: string; props: Record<string, unknown> & { scale?: Record<string, unknown> } };
const walk26Scale = (): Node => JSON.parse(String.raw`{"type": "Visual", "question_id": "q_mxdz85tv_gi96", "props": {"kind": "scale", "fill": {"mode": "value", "seconds": 1, "show": "none"}, "start": {"var": "calc:c1"}, "scale": {"zones": [{"upto": 18.5, "tone": "mid", "label": "UNDERWEIGHT"}, {"upto": 25, "tone": "good", "label": "NORMAL"}, {"upto": 30, "tone": "mid", "label": "OVERWEIGHT"}, {"upto": 40, "tone": "bad", "label": "HIGH"}], "you_label": "You — {{v:s1}}"}, "min": {"num": 15}, "max": {"num": 40}, "dyn": {"vars": {"spans": {"s1": {"var": "calc:c1"}}}}}}`);
const entry = "part-scale";

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

function open(node: Node) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    select(record: Node): void; collect(record: Node): { changed: boolean; record: Node }; changes(): { path: string }[];
  } };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node });
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  const input = (suffix: string) => document.querySelector(`[data-insp-control="${entry}/${suffix}"] [data-insp-input]`)!;
  return { client, input };
}

describe("W2-I 2: Scale title on the page and reference mark", () => {
  for (const suffix of ["content/show-the-title-on-the-page", "content/reference-mark"]) {
    it(`${suffix} is bound, not pending`, () => {
      expect(spec.bindings[`${entry}/${suffix}`]).toBeDefined();
      expect(spec.pending).not.toContain(`${entry}/${suffix}`);
    });
  }

  it("opens the walk Scale and saves nothing untouched", () => {
    const node = walk26Scale();
    const bytes = JSON.stringify(node);
    const ui = open(node);
    expect(ui.input("content/show-the-title-on-the-page").checked).toBe(false);
    expect(ui.input("content/reference-mark").value).toBe("");
    expect(ui.client.changes()).toEqual([]);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("shows the title and the reference mark, writing only those two scale settings", () => {
    const node = walk26Scale();
    node.props.title = "Body Mass Index (BMI)";
    const ui = open(node);
    const toggle = ui.input("content/show-the-title-on-the-page");
    toggle.checked = true;
    toggle.fire("change");
    const mark = ui.input("content/reference-mark");
    mark.value = "Normal - 25.1";
    mark.fire("input");
    expect(ui.client.changes().map(change => change.path).sort()).toEqual(["props.scale.reference_mark", "props.scale.show_title_page"]);
    const result = ui.client.collect(node);
    const expected = structuredClone(node);
    Object.assign(expected.props.scale!, { show_title_page: true, reference_mark: "Normal - 25.1" });
    expect(result).toEqual({ changed: true, record: expected });
    valid(result.record);
  });

  it("stores a whole valid scale on an older Visual without one", () => {
    const node: Node = { type: "Visual", question_id: "sparse-scale", props: { kind: "scale", fill: defaultVisualProps("scale").fill } };
    valid(node);
    const ui = open(node);
    const mark = ui.input("content/reference-mark");
    mark.value = "Normal - 25.1";
    mark.fire("input");
    const result = ui.client.collect(node);
    expect(result.record.props.scale).toEqual({ ...defaultVisualProps("scale").scale, reference_mark: "Normal - 25.1" });
    valid(result.record);
  });
});
