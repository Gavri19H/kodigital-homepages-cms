// CR-S2-35. Exercise the real section writer with inspector-backed leaves and populated neighbours.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { decideEngine } from "../src/public/leadgen/look/engine";
import { assertBindingFields, MAP_ROWS, type MapBinding, type MapRow } from "../src/public/leadgen/look/map/index";
import { lookSaveRequests, planLookSave, rowKeys, type LookChanges } from "../src/public/leadgen/look/save";

const find = (control: string) => MAP_ROWS.find(r => r.control === control)!;
const writers = (path: string) => MAP_ROWS.filter(r => bindingEvidence(r)?.paths.includes(path));
function candidate(r: MapRow, fields: NonNullable<MapBinding["fields"]>, more: Partial<MapRow> = {}): MapRow {
  const { owner, paths, binding: { kind } } = bindingEvidence(r)!;
  const binding: MapBinding = kind === "scalar" ? r.binding : { kind, owner, path: "", valueMap: [], owns: paths };
  const role = fields[0]!.role;
  const row: MapRow = { ...r, kind: "look", look_kind: "value", role, look: fields.filter(f => f.role === role).map(f => f.key),
    binding: { ...binding, fields }, why: "", ...more };
  assertBindingFields(row);
  expect(bindingProblems(row), r.control).toEqual([]);
  return row;
}
function part(entry: string, fields: object, motion?: object) {
  const { type, defaultProps: props, childTypes } = ADD_PART_TYPES[entry]!;
  return { type, ...(childTypes && { children: childTypes.map(type => ({ type })) }),
    props: motion ? { ...props, dyn: { ...props?.dyn as object, motion } } : props, ...fields };
}
const section = (node: object) => ({ content_json: { components: [node] } });
const input = (rows: MapRow[], node: object) => ({ scope: "part" as const, targetId: "s", rows,
  current: { section: section(node), nodePath: [0] } });
const engine = (s: unknown) => decideEngine({ config: { sections: [s] } as LeadgenPublicConfig });
const control = (row: MapRow, value: unknown, path?: string) => ({ control: { id: row.control, value, path } });
function check(rows: MapRow[], node: object, edit: ReturnType<typeof control> | { role: string; changes: LookChanges },
  paths: string[], looks: object, saved: object) {
  const plan = planLookSave({ ...input(rows, node), ...edit });
  expect(plan.looks).toEqual(looks);
  expect(plan.clear).toEqual(paths.map(path => ({ owner: "part", control: rows[0]!.control, path })));
  const requests = lookSaveRequests(plan);
  expect(requests).toEqual([{ method: "PATCH", url: "/api/admin/leadgen/sections/s", body: section(saved) }]);
  expect(engine((requests[0]!.body as ReturnType<typeof section>).content_json)).toBe(engine(section(node).content_json));
}

it("moves each height or width alone, including the picture aliases", () => {
  const size = { height: "medium", width: "m" };
  for (const [axis, key, kept] of [["height", "size.min_height", { width: "m" }], ["width", "size.max_width", { height: "medium" }]] as const) {
    const path = "design_overrides.size." + axis, rows = writers(path);
    expect(rows.length).toBeGreaterThan(1);
    for (const r of rows) {
      const row = candidate(r, [{ path, key, role: "slot" }]);
      const value = row.binding.valueMap.at(-1)?.stored ?? { custom_px: 384 }, look = { slot: { [key]: value } };
      const edge = row.binding.owns?.includes("props.dyn.picture.edge_to_edge") && { props: { dyn: { picture: { edge_to_edge: true } } } };
      const node = part(r.entry, { design_overrides: { size }, ...edge });
      check([row], node, control(row, value), [path], look, { ...node, design_overrides: { size: kept }, look });
    }
  }
});

it("saves each timeline leaf in look units without consuming its siblings", () => {
  const motion = { enter: "pop", start: "scroll", delay_s: 1.25, loop: "pulse", pulse_s: 2 };
  for (const [leaf, key, value] of [["enter", "motion.in.type", "slide"], ["start", "motion.in.start", "after_prev"],
    ["delay_s", "motion.in.delay_ms", 0], ["loop", "motion.loop.effect", "shine"], ["pulse_s", "motion.loop.duration_ms", 1.001]] as const) {
    const path = "props.dyn.motion." + leaf, rows = writers(path);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      const row = candidate(r, [{ path, key, role: "slot" }], { look_kind: "motion", factor: leaf.endsWith("_s") ? 1000 : undefined });
      const { [leaf]: removed, ...kept } = motion, look = { slot: { [key]: leaf === "pulse_s" ? 1001 : value } };
      check([row], part(r.entry, {}, motion), control(row, value, path), [path], look, part(r.entry, { look }, kept));
    }
  }
});

const axes = () => writers("layout.nudge_x").map(r => candidate(r, [
  { path: "layout.nudge_x", role: "slot", key: "place.offset_x" },
  { path: "layout.nudge_y", role: "slot", key: "place.offset_y@desktop" },
], { desktop: true, companions: { "slot:place.offset_y": 1 } }));
it("edits and resets only the selected desktop axis for every nudge action", () => {
  const rows = axes();
  expect(rows.length).toBeGreaterThan(1);
  for (const row of rows) {
    const node = part(row.entry, { layout: { nudge_x: -8, nudge_y: 5 } });
    for (const { path, key } of row.binding.fields!) {
      const kept = path.endsWith("_x") ? { nudge_y: 5 } : { nudge_x: -8 };
      const k = key.split("@")[0] + "@desktop", look = { slot: { [k]: 0 } };
      check([row], node, control(row, 0, path), [path], look, { ...node, layout: kept, look });
      check([row], node, { role: "slot", changes: look.slot }, [path], look, { ...node, layout: kept, look });
      check([row], { ...node, look }, control(row, null, path), [path], { slot: { [k]: null } }, { ...node, layout: kept });
    }
  }
});

it("limits both writer inputs to the actual entry and resolved type path, including genuine clears", () => {
  const sites = {
    // One function for the frame and the top Save (frameLooksThrough): quotes-handlers calls it and writes nothing itself.
    "admin/leadgen/frame-handlers": "frameLookEdits frameWithoutEchoes writeFrameEdits frameReadBack",
    "admin/leadgen/quotes-handlers": "",
    "admin/leadgen/sections-handlers": "partReadBack partLookEdits partWithoutEchoes writePartEdits",
    // "Different here" works on the unsaved part (0adfe7583): the plan answers with it as the editor is shown a part. Nothing is written there.
    "admin/leadgen/look-panel/plan-route": "saveLooks partReadBack",
    "admin/leadgen/looks-copy/here": "saveLooks",
    "admin/leadgen/looks-copy/save-plan": "",
    "public/leadgen/look/save": "lookSaveRequests planLookSave saveLooks",
    "public/leadgen/look/write-through": "saveLooks writePartEdits writeFrameEdits partLookEdits partReadBack partWithoutEchoes frameLookEdits frameReadBack frameWithoutEchoes",
  };
  for (const [file, names] of Object.entries(sites)) {
    const source = readFileSync(new URL("../src/" + file + ".ts", import.meta.url), "utf8")
      .replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, " ");
    const calls = /\b(saveLooks|planLookSave|lookSaveRequests|(?:part|frame)(?:ReadBack|LookEdits|WithoutEchoes)|write(?:Part|Frame)Edits)\s*\(/g;
    expect(new Set([...source.matchAll(calls)].map(m => m[1])), file).toEqual(new Set(names ? names.split(" ") : []));
  }
  const other = find("part-choice/style/more-style/answer-text-colour"), car = find("part-car/style/more-style/answer-text-colour");
  const row = candidate(car, [{ path: car.binding.path, role: "answer_text", key: "text.colour" }]);
  for (const [type, path] of Object.entries(car.binding.typePaths!)) {
    const props = { choice_source: "vehicle", choice_text: { text_color_role: "brand", text_color_hex: "#abcdef" },
      dyn: { field_appearance: { text_colour: "#abc" } } };
    const changes = { "text.colour": "#112233" }, look = { answer_text: changes };
    for (const edit of [control(row, "#123", path), { role: "answer_text", changes }]) {
      check([row, other], { type, props }, edit, [path, "props.choice_text.text_color_hex"], look,
        { type, props: { ...props, dyn: {}, choice_text: { text_color_role: "brand" } }, look });
    }
    expect(() => planLookSave({ ...input([other], { type, props }), ...control(other, "#123") })).toThrow();
    // The editor can resolve the entry even when only the node's type and colour remain.
    const base = input([row, other], { type, props: { dyn: props.dyn } });
    const current = { ...base.current, entry: row.entry };
    expect(planLookSave({ ...base, current, ...control(row, "#123", path) }).clear.map(c => c.path)).toEqual([path]);
  }
});

const alignment = () => candidate(find("part-headline/style/alignment"), [
  { path: "layout.align", role: "headline", key: "text.align",
    options: { start: { follow_theme: "start" }, center: { follow_theme: "center" }, end: { follow_theme: "end" } } },
  { path: "layout.align", role: "slot", key: "place.align" },
], { companions: { "slot:box.visible": false, "text.align": "left" } });
it("writes one source to both roles and carries every other effective value when either role changes", () => {
  const row = alignment(), node = { type: "QuestionHeadline", layout: { align: "start", nudge_x: 2 } };
  const saved = { type: node.type, layout: { nudge_x: 2 } };
  const looks = (v: string) => ({ headline: { "text.align": { follow_theme: v } }, slot: { "place.align": v, "box.visible": false } });
  expect(rowKeys(row, "slot")).toEqual(["place.align", "box.visible"]);
  check([row], node, control(row, "end"), ["layout.align"], looks("end"), { ...saved, look: looks("end") });
  for (const [role, key, value] of [["headline", "text.align", "right"], ["slot", "place.align", "end"]] as const) {
    const changes = { [key]: value }, look = { ...looks("start"), [role]: { ...looks("start")[role], ...changes } };
    check([row], node, { role, changes }, ["layout.align"], look, { ...saved, look });
  }
  const slot = { "place.align": "center", "box.visible": true };
  check([row], { ...node, look: { slot } }, { role: "headline", changes: { "text.align": null } },
    ["layout.align"], { headline: { "text.align": null } }, { ...saved, look: { slot } });
  const line = "props.dyn.title_appearance.line", text_look = { look: "band" };
  const style = candidate(find("part-headline/style/look"), [
    { path: "props.dyn.text_look.look", role: "headline", key: "box.corners.all", options: { band: 8, plain: 0 } },
    { path: line, role: "slot", key: "box.border.width", options: { true: 2 } },
  ]);
  const before = { ...node, props: { dyn: { text_look, title_appearance: { line: true } } } };
  const look = { slot: { "box.border.width": 2 } };
  check([style], before, control(style, true, line), [line], look, { ...node, props: { dyn: { text_look } }, look });
  expect(() => planLookSave({ ...input([style], before), ...control(style, "true", line) })).toThrow(/Nothing to save/);
});

it("refuses ambiguous, unproved, indexed, empty, undrawn and wrong-owner edits", () => {
  const row = axes()[0]!, node = part(row.entry, { layout: { nudge_x: 4, nudge_y: -7 } });
  for (const selector of [{}, { path: "layout" }, { path: "layout.nudge_z" }, { path: "layout.nudge_y", row: 0 }]) {
    expect(() => planLookSave({ ...input([row], node), control: { id: row.control, value: 6, ...selector } })).toThrow();
  }
  const align = alignment(), base = input([align], { type: "QuestionHeadline", layout: { align: "end" } });
  expect(() => planLookSave({ ...base, ...control(align, "missing") })).toThrow(/Nothing to save/);
  for (const owner of ["", "frame", "quote-area:test"]) expect(() => planLookSave({ ...base,
    rows: [{ ...align, binding: { ...align.binding, owner } }], ...control(align, "center") })).toThrow(/kept on/);
  expect(() => planLookSave({ ...base, rows: [{ ...align, companions: { "progress_label:place.variant": "label" } }],
    ...control(align, "center") })).toThrow(/does not draw/);
  const path = "images.$row.align", image = find("theme-frame/logos/images/alignment");
  const list: MapRow = { ...image, role: "header_row", kind: "look", look_kind: "value", look: ["text.align"],
    binding: { owner: "frame", path: "", owns: [path], valueMap: [], fields: [{ path, role: "header_row", key: "text.align" }] } };
  const funnel = { scope: "funnel" as const, targetId: "f", rows: [list], current: { frame: { images: [{ align: "left" }, { align: "right" }] } } };
  expect(() => planLookSave({ ...funnel, ...control(list, "center") })).toThrow(/Indexed/);
  expect(() => planLookSave({ ...funnel, role: list.role, changes: { "text.align": "center" } })).toThrow(/Indexed/);
});
