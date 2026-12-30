import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeAll(() => ensureDynamicRegistered());
afterAll(() => vi.unstubAllGlobals());

type Part = { type: string; question_id: string; props: Record<string, unknown>; children?: Part[] };
// Exact saved nodes from prod-snapshot-3, sections 98, 82, 88, 87, 116 and 88, respectively.
const stored: Record<string, Part> = {
  "ring-loader": {"type":"Visual","question_id":"q_mxdxp21s_5nda","props":{"kind":"ring","fill":{"mode":"time","seconds":0.8,"show":"number"},"end":{"num":7500},"max":{"num":7500},"ring":{"emoji":"🚶‍♀️","word":"STEPS"}}},
  "line-chart": {"type":"Visual","question_id":"q_mxdwyujh_aoe9","props":{"kind":"line","fill":{"mode":"time","seconds":2,"show":"none"},"end":{"var":"answer:q_q_mxdwpvrh_6db9"},"line":{"shape":"ease_out","points":4,"labels":"ends","area":false,"gradient":false,"from_date":{"var":"ready:today"},"to_date":{"var":"calc:c8"},"zone":{"after":"end","label":"Maintain weight"},"callout":{"point":"end","text":"Goal"}},"axis_ticks":{"start_label":"NOW"},"title":"Weight projection line chart","start":{"var":"answer:q_q_mxdwpvs3_d4dk"}}},
  "bars-chart": {"type":"Visual","question_id":"q_mxdxbxtn_48sk","props":{"kind":"bars","fill":{"mode":"time","seconds":9,"show":"percent","messages":["Analyzing your profile...","Building your walking zones...","Personalizing your milestones...","Finalizing your plan..."]},"bars":{"direction":"across","items":[{"value":{"num":100},"label":"Building your plan"}],"shares":false},"title":"Building your plan"}},
  "cycle": {"type":"Visual","question_id":"q_mxdx71i5_87sr","props":{"kind":"cycle","fill":{"mode":"value","seconds":1,"show":"none"},"cycle":{"nodes":[{"lit":{"never":true},"label":"Stress"},{"lit":{"always":true},"label":"↑ Cortisol"},{"lit":{"always":true},"label":"Poor Sleep"},{"lit":{"never":true},"label":"Cravings"},{"lit":{"never":true},"label":"Weight Gain"}],"reveal":"one_by_one"}}},
  "scale": {"type":"Visual","question_id":"q_mxdz85tv_gi96","props":{"kind":"scale","fill":{"mode":"value","seconds":1,"show":"none"},"start":{"var":"calc:c1"},"scale":{"zones":[{"upto":18.5,"tone":"mid","label":"UNDERWEIGHT"},{"upto":25,"tone":"good","label":"NORMAL"},{"upto":30,"tone":"mid","label":"OVERWEIGHT"},{"upto":40,"tone":"bad","label":"HIGH"}],"you_label":"You — {{v:s1}}"},"min":{"num":15},"max":{"num":40},"dyn":{"vars":{"spans":{"s1":{"var":"calc:c1"}}}}}},
  "rating": {"type":"Rating","question_id":"q_mxegrnkl_6por","props":{"stars":5,"colour":"success","show":"stars_avatar","avatar":{"letter":"S"}}},
};

function studioFunction(name: string) {
  const at = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  if (at < 0) throw new Error("Missing Studio operation " + name);
  return SECTION_STUDIO_SCRIPT.slice(at, SECTION_STUDIO_SCRIPT.indexOf("\n  }", at) + 4);
}

function open(entry: string, node: Part) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-" + entry] }));
  const tree = [node];
  let changes = 0;
  const scene = {
    document, window: { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
      select(record: Part): void; collect(record: Part): {record: Part; changed: boolean}; studio?: object;
    } }, Event,
    state: { content: { components: tree } }, selectedQuestionId: node.question_id,
    isContainerType: (type: string) => type === "CardPanel",
    MAX_DEPTH: 5, subtreeMaxContainerDepth: () => 1, nodeRowId: () => null, clearNodeRow() {},
    newQuestionId: () => "q_p10_card", afterModelChange: () => { changes++; },
    selectedNode: () => node, selectComponent: () => {}, findRef(qid: string) {
      const parent = tree.find(part => part.children?.some(child => child.question_id === qid));
      const list = parent?.children ?? tree;
      const index = list.findIndex(part => part.question_id === qid);
      return index < 0 ? null : { list, index, parent, node: list[index], depth: parent ? 2 : 1 };
    },
  };
  new Script([studioFunction("wrapSelection"), studioFunction("ungroupSelection"), inspectorClientScript()].join("\n")).runInNewContext(scene);
  const client = scene.window.__LG_INSPECTOR__;
  client.studio = { selected: () => node, select() {}, state: () => scene.state };
  client.select(node);
  const field = (suffix: string) => document.querySelector('[data-insp-control="part-' + entry + '/' + suffix + '"]')!;
  return { tree, client, field, changes: () => changes };
}

it.each(["ring-loader", "line-chart", "bars-chart", "cycle", "scale"])("%s edits only the pull-up group and draws its negative margin", entry => {
  const node = structuredClone(stored[entry]!);
  const set = (step: string) => ({ ...node, props: { ...node.props, dyn: { ...node.props.dyn as object, pull_up: { step } } } });
  const initial = set("sm");
  const ui = open(entry, initial);
  const field = ui.field("style/more-placement/pull-up-over-the-part-above");
  expect(field.querySelector('[data-insp-option="Small"]')?.getAttribute("aria-pressed")).toBe("true");
  expect(ui.client.collect(initial)).toEqual({ changed: false, record: initial });
  field.querySelector('[data-insp-option="Large"]')!.click();
  const result = ui.client.collect(initial);
  expect(result).toEqual({ changed: true, record: set("lg") });
  expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
  const group = dynOptionGroups().find(def => def.key === "pull_up")!;
  expect(group.serverAttrs!({ step: "lg" }, result.record).style).toContain("var(--lg-space-lg)");
  expect(validateSectionContent({ components: [set("bad")] }).errors.length).toBeGreaterThan(0);
});

it.each(["line-chart", "bars-chart", "scale", "rating"])("%s wraps and unwraps the same saved part through the Studio card operations", entry => {
  const node = structuredClone(stored[entry]!);
  const before = JSON.stringify(node);
  const ui = open(entry, node);
  const field = ui.field("style/card-around-it");
  expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
  expect(ui.changes()).toBe(0);
  const chip = entry === "bars-chart" || entry === "scale";
  const pick = (label: string) => field.querySelectorAll("button").find(b => b.textContent === label)!.click();
  pick(chip ? "Card" : "Put it in a card");
  expect(ui.tree).toEqual([{ type: "CardPanel", question_id: "q_p10_card", children: [node] }]);
  ui.client.select(node);
  pick(chip ? "None" : "Take it out of the card");
  expect(ui.tree).toEqual([node]);
  expect(JSON.stringify(node)).toBe(before);
  expect(ui.changes()).toBe(2);
});
