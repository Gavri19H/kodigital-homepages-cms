import { expect, it } from "vitest";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { assertBindingFields, MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { validateLook, type Looks } from "../src/public/leadgen/look/shape";
import { frameLookEdits, frameReadBack, frameWithoutEchoes, partLookEdits, partLookRows, partReadBack,
  partWithoutEchoes, shownField } from "../src/public/leadgen/look/write-through";

function candidate(control: string, fields: NonNullable<MapRow["binding"]["fields"]>, extra: Partial<MapRow> = {}) {
  const original = MAP_ROWS.find(r => r.control === control)!, proof = bindingEvidence(original)!;
  const binding = { ...original.binding, kind: proof.binding.kind, owner: proof.owner, fields };
  if (!binding.path) binding.owns = proof.paths;
  const role = fields[0]!.role;
  const row: MapRow = { ...original, binding, kind: "look", role, look_kind: "value", options: {}, why: "",
    look: fields.filter(f => f.role === role).map(f => f.key), ...extra };
  expect(bindingProblems(row), control).toEqual([]);
  assertBindingFields(row);
  return row;
}

const title = { type: "QuestionHeadline", question_id: "q" };
function check(rows: MapRow[], look: Looks, fields: object, initial = {}) {
  expect(validateLook(look, "part")).toEqual([]);
  const node = { ...title, ...initial, look }, before = { components: [node] };
  const view = { components: [{ ...node, ...fields }] };
  expect(partLookRows(node, rows)).toEqual(rows);
  const opened = partReadBack(before, rows) as typeof view;
  expect(opened).toEqual(view);
  for (const role of Object.keys(look))
    expect(effectiveLook(role, { rows, old: { part: { node: opened.components[0] } } })).toEqual(look[role]);
  expect(partLookEdits(before, opened, rows, true)).toEqual([]);
  expect(partWithoutEchoes(before, opened, rows)).toEqual(before);
  expect(markupRecord(node, look, rows)).toBe(node);
  return before;
}

const dimensions = () => [
  candidate("part-headline/style/more-placement/height", [{ path: "design_overrides.size.height", role: "headline", key: "size.min_height" }]),
  candidate("part-headline/style/width", [{ path: "design_overrides.size.width", role: "headline", key: "size.max_width" }]),
];

it("restores exact custom objects without sharing them with storage or accepting off-grid pixels", () => {
  const rows = dimensions(), height = { custom_px: 44 }, width = { custom_px: 600 };
  const look = { headline: { "size.min_height": height, "size.max_width": width } };
  const fields = { design_overrides: { size: { height, width } } };
  const before = check(rows, look, fields);
  const view = partReadBack(before, rows) as { components: [typeof fields] };
  view.components[0].design_overrides.size.height.custom_px = 48;
  expect(height.custom_px).toBe(44);
  expect(shownField(rows[0]!, title, { headline: { "size.min_height": { custom_px: 51 } } })).toBeUndefined();
});

it("distinguishes each named dimension from its equal-pixel custom value", () => {
  for (const height of ["medium", { custom_px: 52 }]) for (const width of ["m", { custom_px: 384 }]) {
    check(dimensions(), { headline: { "size.min_height": height, "size.max_width": width } },
      { design_overrides: { size: { height, width } } });
  }
});

it("reads unequal offsets independently and selects exactly the changed or reset axis", () => {
  const row = candidate("part-headline/style/more-placement/fine-tune-position-up-to-48-px-each-way", [
    { path: "layout.nudge_x", role: "slot", key: "place.offset_x" },
    { path: "layout.nudge_y", role: "slot", key: "place.offset_y" },
  ], { desktop: true });
  const look = { slot: { "place.offset_x@desktop": -8, "place.offset_y@desktop": 0 } };
  const layout = { nudge_x: -8, nudge_y: 0 };
  for (const initial of [{}, { layout: {} }, { layout: { nudge_x: -8 } }]) check([row], look, { layout }, initial);
  const before = { components: [{ ...title, look, layout: {} }] };
  for (const selector of [undefined, { path: "layout.other" }, { path: "layout.nudge_y", row: 0 }])
    expect(shownField(row, title, look, selector)).toBeUndefined();
  for (const value of [13, null]) {
    const change = value === null ? {} : { nudge_y: value };
    const after = { components: [{ ...title, look, layout: { nudge_x: -8, ...change } }] };
    expect(partLookEdits(before, after, [row], true)).toEqual([{ row, nodePath: [0], selector: { path: "layout.nudge_y" }, value }]);
    expect(partWithoutEchoes(before, after, [row])).toEqual({ components: [{ ...title, look, layout: change }] });
    const bare = { components: [{ ...title, look }] };
    expect(partWithoutEchoes(bare, after, [row])).toEqual(value === null ? bare : { components: [{ ...title, look, layout: change }] });
  }
});

it("requires the full variable and constant destinations, independent of object property order", () => {
  const path = "layout.align", shadow = { x: 0, y: 1, blur: 4, spread: 0, colour: "border" };
  const row = candidate("part-headline/style/alignment", [
    { path, role: "headline", key: "text.align", options: { start: { follow_theme: "start" }, end: { follow_theme: "end" } } },
    { path, role: "slot", key: "place.align" },
  ], { companions: { "slot:state.picked.shadow": shadow, "slot:box.visible": false } });
  for (const align of ["start", "end"]) {
    const headline = { "text.align": { follow_theme: align } };
    const slot = { "place.align": align, "box.visible": false, "state.picked.shadow": Object.fromEntries(Object.entries(shadow).reverse()) };
    check([row], { headline, slot }, { layout: { align } });
    for (const key of Object.keys(slot)) {
      const partial = { headline, slot: Object.fromEntries(Object.entries(slot).filter(([k]) => k !== key)) };
      expect(shownField(row, title, partial)).toBeUndefined();
    }
    expect(shownField(row, title, { headline, slot: { ...slot, "place.align": "center" } })).toBeUndefined();
  }
});

it("drops unchanged echoes at option paths, exact factor inverses and type-specific leaves", () => {
  const style = candidate("part-headline/style/look", [
    { path: "props.dyn.text_look.look", role: "headline", key: "box.corners.all", options: { band: 8 } },
    { path: "props.dyn.title_appearance.line", role: "headline", key: "box.border.width", options: { true: 2 } },
  ]);
  // A wait is played from the look itself. (The count values are handed back to the part's own field: dyn-look-c1-count-up.test.ts.)
  const time = candidate("part-headline/animation/extra-wait-before-it-starts", [
    { path: "props.dyn.motion.delay_s", role: "headline", key: "motion.in.delay_ms" }], { look_kind: "motion", factor: 1000 });
  check([style, time], { headline: { "box.corners.all": 8, "box.border.width": 2, "motion.in.delay_ms": 1001 } },
    { props: { dyn: { text_look: { look: "band" }, title_appearance: { line: true }, motion: { delay_s: 1.001 } } } });
  const colour = candidate("part-car/style/more-style/answer-text-colour",
    [{ path: "props.choice_text.text_color_role", role: "answer_text", key: "text.colour" }]);
  for (const type of Object.keys(colour.binding.typePaths!)) {
    const props = { choice_source: "vehicle", choice_text: { text_color_role: "brand" } };
    check([colour], { answer_text: { "text.colour": "#aabbcc" } },
      { props: { ...props, dyn: { field_appearance: { text_colour: "own_aabbcc" } } } }, { type, props });
  }
});

it("recovers false on frame copies and only overrides markup sources for rendering", () => {
  const path = "progress.show_label";
  const row = candidate("theme-progress/look/show-the-label-e-g-step-2-of-5",
    [{ path, role: "progress_label", key: "place.variant", options: { true: "label", false: "no_label" } }]);
  const looks = { progress_label: { "place.variant": "no_label" } };
  expect(validateLook(looks, "funnel")).toEqual([]);
  const view = frameReadBack({}, looks, [row]), changed = { progress: { show_label: true } };
  expect(view).toEqual({ progress: { show_label: false } });
  expect(effectiveLook(row.role, { rows: [row], old: { funnel: { frame: view } } })).toEqual(looks.progress_label);
  expect(frameLookEdits({}, view, looks, [row])).toEqual([]);
  expect(frameWithoutEchoes({}, view, looks, [row])).toEqual({});
  expect(frameLookEdits({}, changed, looks, [row])).toEqual([{ row, value: true, selector: { path } }]);
  expect(frameReadBack(changed, looks, [row])).toBe(changed);
  expect(markupRecord(changed, looks, [row])).toEqual(view);
  expect(changed.progress.show_label).toBe(true);
  const widget = candidate("part-multi-select/style/look", [
    { path: "design_overrides.columns", role: "slot", key: "place.columns" },
    { path: "props.dyn.choice_look.look", role: "answer_card", key: "place.variant", options: { pills: "pills" } },
  ]);
  const mixed = { slot: { "place.columns": 3 }, answer_card: { "place.variant": "pills" } };
  expect(validateLook(mixed, "part")).toEqual([]);
  const node = { type: "MultiChoiceCardGroup", design_overrides: { columns: 2 } };
  const rendered = markupRecord(node, mixed, [widget]);
  expect(rendered).toEqual({ ...node, props: { dyn: { choice_look: { look: "pills" } } } });
  expect(markupRecord(rendered, mixed, [widget])).toBe(rendered);
});
