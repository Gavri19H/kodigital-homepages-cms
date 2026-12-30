// CR-S2-41/M. Build legacy records independently of the mapping under test.
import { Script } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { MAP_ROWS, rowsFor, rowsForKey } from "../src/public/leadgen/look/map/index";
import { effectiveLook, oldFieldOf } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { LOOK_ROLES, lookKeyOffered } from "../src/public/leadgen/look/shape";
import { partLookEdits, partLookRows, partReadBack, partWithoutEchoes, shownField, writePartEdits } from "../src/public/leadgen/look/write-through";
import { miniDocument } from "./helpers/mini-dom";

// Use the strict probe after collection so I5 retains its own lane.
let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

const key = "state.picked.marker", role = "answer_card", marker = "props.selected_marker";
const suffix = "/style/picked-answer-looks";
const inventory = MAP_ROWS.filter(r => r.control.endsWith(suffix));
const widgets = [
  { entry: "part-choice", type: "ButtonAnswerGroup" },
  { entry: "part-choice", type: "IconCardAnswerGrid" },
  { entry: "part-picture-answers", type: "ImageCardAnswerGrid" },
  { entry: "part-multi-select", type: "MultiChoiceCardGroup" },
] as const;
const entries = [...new Set(widgets.map(w => w.entry))];
const rowOf = (entry: string) => rowsFor(entry).find(r => r.control === entry + suffix)!;
const outlinePath = (entry: string) => entry === "part-multi-select"
  ? "props.dyn.multi_style.picked_look" : "props.dyn.answer_style.picked";

function fixture({ entry, type }: typeof widgets[number]) {
  const multi = type === "MultiChoiceCardGroup", picture = type === "ImageCardAnswerGrid";
  const style = picture || multi ? { subtitles: false } : { fit: "cover" };
  const props = (outline: boolean) => ({ label: "Choose", dyn: {
    answer_media: { size: "m" },
    ...(multi ? { multi_style: { ...style, ...(outline && { picked_look: "outline" }) } }
      : { answer_style: { ...style, ...(outline && { picked: "outline" }) } }),
  } });
  const node = {
    type, question_id: "q", internal_field: "choice", answer_type: multi ? "array" : "enum", props: props(false),
    choices: ["a", "b"].map(value => ({ value, label: value, analytics_id: value,
      ...(picture && { imageMediaId: "lake.png", image_alt: "Lake" }), ...(type === "IconCardAnswerGrid" && { icon: "shield" }) })),
  } satisfies LeadgenComponentNode;
  const options = [
    { option: "Filled", stored: "wash", path: marker, value: "fill", props: { ...node.props, selected_marker: "wash" } },
    { option: "Outline", stored: "outline", path: outlinePath(entry), value: "outline", props: props(true) },
    { option: "Tick mark", stored: "mark", path: marker, value: "tick", props: { ...node.props, selected_marker: "mark" } },
  ];
  return { node, options, row: rowOf(entry) };
}

it("separates the three M writers from the car and binary contracts and rejects wrong paths and roles", () => {
  expect(inventory.map(r => r.entry).sort()).toEqual([...entries, "part-car", "part-yes-no"].sort());
  expect(LOOK_ROLES.filter(r => lookKeyOffered(r, key))).toEqual([role]);
  for (const row of inventory) {
    const { entry, control, binding } = row;
    const paths = bindingEvidence(row)?.paths;
    if (entry === "part-car" || entry === "part-yes-no") {
      expect(paths).toEqual(entry === "part-car" ? [marker, "props.dyn.field_appearance.marker"]
        : ["props.dyn.binary_look.picked", marker]);
      continue;
    }
    expect(paths).toEqual([marker, outlinePath(entry)]);
    expect(row).toMatchObject({ kind: "look", look_kind: "state", role, look: [key], owner: "S4", desktop: false });
    expect(binding).toMatchObject({ kind: "widget", owner: "part", path: "", owns: paths });
    expect(rowsForKey(role, key).filter(r => r.entry === entry)).toEqual([row]);
    expect(bindingProblems(row)).toEqual([]);
    expect(i5.strictProblems(row)).toEqual([]);
    for (const option of binding.valueMap) {
      const path = option.path === marker ? outlinePath(entry) : marker;
      const valueMap = binding.valueMap.map(e => e === option ? { ...e, path } : e);
      expect(i5.strictProblems({ ...row, binding: { ...binding, valueMap } })).toContainEqual({
        check: "write-through", control, detail: expect.stringContaining(path + " — unsupported option path for " + option.option),
      });
    }
    expect(i5.strictProblems({ ...row, role: "answer_text" })).toContainEqual({
      check: "role", control, detail: `"${key}" is not offered on "answer_text"`,
    });
  }
});

it("round-trips each option through the inspector, writes switches once and removes the choice on Funnel default", () => {
  const script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
  for (const widget of widgets) {
    const { node, options, row } = fixture(widget);
    const html = renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [widget.entry] });
    const document = miniDocument(html);
    let opened: LeadgenComponentNode;
    const api = script.runInNewContext({ document, window: { addEventListener() {} }, selectedNode: () => opened });
    expect(row.binding.valueMap).toEqual(options.map(({ option, path, stored }) => ({ option, path, stored })));
    for (const initial of options) {
      const { path, stored, value } = initial;
      const look = { [key]: value }, looks = { [role]: look };
      const legacy = { ...node, props: initial.props };
      expect(oldFieldOf(row, legacy)).toEqual({ stored, look });
      expect(effectiveLook(role, { rows: [row], old: { part: { node: legacy } } })).toEqual(look);
      expect(shownField(row, node, looks)).toEqual({ path, stored, look });
      const saved = { components: [{ ...node, look: looks }] };
      const view = partReadBack(saved) as typeof saved;
      expect(view).toStrictEqual({ components: [{ ...legacy, look: looks }] });
      expect(partWithoutEchoes(saved, view)).toStrictEqual(saved);
      for (const next of [...options, { option: "Funnel default", stored: null, props: node.props, value: null }]) {
        // Each transition starts from the same saved selection, with no preceding unsaved click.
        opened = structuredClone(view.components[0]!);
        api.select(opened);
        const field = document.querySelector(`[data-insp-control="${row.control}"]`)!;
        expect(field.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe(initial.option);
        field.querySelector(`[data-insp-option="${next.option}"]`)!.click();
        const draft = { components: [api.collect(opened).record] };
        expect(draft).toEqual({ components: [{ ...opened, props: next.props }] });
        const edits = partLookEdits(saved, draft, MAP_ROWS, true);
        expect(edits).toEqual(next === initial ? [] : [{ row, value: next.stored, nodePath: [0] }]);
        expect(writePartEdits(partWithoutEchoes(saved, draft), edits)).toStrictEqual({
          components: [next.value ? { ...node, look: { [role]: { [key]: next.value } } } : node],
        });
      }
    }
  }
});

it("clears competing old leaves on save and renders only the resolved marker without changing the source", () => {
  const draw = (node: LeadgenComponentNode, looks?: LeadgenComponentNode["look"]) =>
    studioCanvasDocument({ components: [node] }, getFunnelDesign(null), undefined, { engine: { marker: true, framePacks: 0 }, looks });
  for (const widget of widgets) {
    const { node, row, options } = fixture(widget);
    const rows = partLookRows(node);
    const both = { ...node, props: { ...options[1]!.props, selected_marker: "mark" } };
    for (const next of [...options, null]) {
      const plan = planLookSave({ scope: "part", targetId: "section", rows, control: { id: row.control, value: next?.stored ?? null },
        current: { section: { content_json: { components: [both] } }, nodePath: [0] } });
      expect(plan.clear.map(c => c.path).sort()).toEqual([marker, outlinePath(widget.entry)].sort());
      const look = next && { [role]: { [key]: next.value } };
      const bodies = lookSaveRequests(plan).map(r => r.body);
      expect(bodies).toStrictEqual([{ content_json: { components: [look ? { ...node, look } : node] } }]);
      const result = (bodies[0] as { content_json: { components: LeadgenComponentNode[] } }).content_json.components[0]!;
      if (!next || !look) {
        expect(oldFieldOf(row, result)).toBeUndefined();
        expect(draw(result, { [role]: { [key]: "tick" } })).toMatch(/class="lg-(?:check-badge|card-check)"/);
        continue;
      }
      const expected = { ...node, props: next.props };
      for (const old of options) {
        const source = { ...node, props: old.props }, before = structuredClone(source);
        expect(markupRecord(source, look, rows)).toStrictEqual(expected);
        expect(source).toStrictEqual(before);
      }
      const html = draw(result);
      expect(html === draw(expected), widget.type + " " + next.option).toBe(true);
      expect(html.match(/class="lg-(?:check-badge|card-check)"/g) ?? []).toHaveLength(next.value === "tick" ? 2 : 0);
      expect(/<[^>]+ (?:data-multi-outline|data-r6-answer-picked=)/.test(html)).toBe(next.value === "outline");
    }
  }
});
