import { beforeAll, expect, it } from "vitest";
import { bindingCensus } from "../scripts/dyn-look/binding-census";
import { bindingEvidence } from "../scripts/dyn-look/binding-evidence";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { PART_LOOK_TYPES } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { MAP_ROWS, type MapBinding, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { partLookRows, shownField } from "../src/public/leadgen/look/write-through";
import { checkInverse, editorSave } from "./helpers/dyn-look-binding-probes";

let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);
const census = bindingCensus([]);
const all = [...census.controls.values()];
const find = (id: string) => MAP_ROWS.find(r => r.control === id)!;
const writers = (path: string) => all.filter(c => bindingEvidence(c)?.paths.includes(path)).map(c => c.row!);
function copy(row: MapRow, fields: NonNullable<MapBinding["fields"]>, more: Partial<MapRow> = {}): MapRow {
  const { owner, binding: { kind } } = bindingEvidence(row)!;
  const role = fields[0]!.role, owns = [...new Set(fields.map(f => f.path))];
  const binding: MapBinding = kind === "scalar" ? row.binding : { kind, owner, path: "", owns, valueMap: [] };
  return { ...row, binding: { ...binding, fields }, role, kind: "look", look_kind: "value", why: "", options: {},
    look: fields.filter(f => f.role === role).map(f => f.key), ...more };
}
const accept = (row: MapRow) => expect(i5.strictProblems(row), row.control).toEqual([]);
const reject = (row: MapRow, detail: string) => expect(i5.strictProblems(row)).toContainEqual(
  { control: row.control, check: "write-through", detail: expect.stringContaining(detail) });
const title = { type: "QuestionHeadline", question_id: "q" };
const section = (node: object) => ({ components: [node] });

it("SC14 audits inspector storage separately from unresolved mappings and checks option and type paths", () => {
  expect(census.problems).toEqual([]);
  expect(all).toHaveLength(1715); // 1714 and part-bars-chart/animation/all-bars-take
  const inventory: Record<string, number> = {};
  for (const c of all) {
    const proof = bindingEvidence(c);
    const label = !proof ? "unsupported" : proof.paths.some(p => p.includes("$row")) ? "indexed"
      : proof.paths.includes("layout.row") ? "membership" : "nonlist";
    inventory[label] = (inventory[label] ?? 0) + 1;
    if (c.row!.kind === "look") accept(c.row!);
  }
  console.log("SC14 writers", inventory, "unclassified", census.unclassified.length);
  expect(inventory.nonlist).toBeGreaterThanOrEqual(1415);
  accept(copy(find("part-headline/style/look"), [
    { path: "props.dyn.text_look.look", role: "headline", key: "box.corners.all", options: { plain: 0, band: 8 } },
    { path: "props.dyn.title_appearance.line", role: "headline", key: "box.border.width", options: { true: 2 } },
  ]));
  const car = find("part-car/style/more-style/answer-text-colour");
  accept(copy(car, [{ path: car.binding.path, role: "answer_text", key: "text.colour" }]));
  accept(copy(writers("progress.show_label")[0]!, [{ path: "progress.show_label", role: "progress_label", key: "place.variant",
    options: { true: "label", false: "no_label" } }]));
});

const x = "layout.nudge_x", y = "layout.nudge_y";
const axes = writers(x).map(r => copy(r, [{ path: x, role: "slot", key: "place.offset_x" },
  { path: y, role: "slot", key: "place.offset_y@desktop" }], { desktop: true }));
it("SC14 changes one populated axis, reloads and re-saves without a broad clear or an echoed owner", () => {
  expect(axes).toHaveLength(55);
  const entries = new Set(Object.values(PART_LOOK_TYPES));
  console.log("SC14 outside partLookRows", axes.filter(r => !entries.has(r.entry)).map(r => r.entry));
  expect(axes.filter(r => entries.has(r.entry)).length).toBeGreaterThanOrEqual(54);
  for (const row of axes) {
    accept(row);
    if (!entries.has(row.entry)) continue;
    const { type, defaultProps, childTypes } = ADD_PART_TYPES[row.entry]!;
    const node = { type, question_id: "q", props: defaultProps, children: childTypes?.map(type => ({ type })) };
    expect(partLookRows(node, axes)).toEqual([row]);
    const view = (nudge_x: number, nudge_y = 4) => ({ ...node, layout: { nudge_x, nudge_y, align: "center" } });
    const before = section(view(-8)), after = section(view(12)), look = { slot: { "place.offset_x@desktop": 12 } };
    expect(effectiveLook("slot", { rows: [row], old: { part: { node: view(-8) } } }))
      .toEqual({ "place.offset_x@desktop": -8, "place.offset_y@desktop": 4 });
    const saved = section({ ...node, layout: { nudge_y: 4, align: "center" }, look });
    const opened = editorSave(row, before, after, x, 12, saved) as { components: [ReturnType<typeof view>] };
    expect(opened).toEqual(section({ ...view(12), look }));
    opened.components[0].layout.nudge_y = 0;
    const both = { slot: { ...look.slot, "place.offset_y@desktop": 0 } };
    const moved = section({ ...node, layout: { align: "center" }, look: both });
    expect(editorSave(row, saved, opened, y, 0, moved)).toEqual(section({ ...view(12, 0), look: both }));
    const broad = { ...row, binding: { ...row.binding, clears: ["layout.align"] } };
    expect(() => editorSave(broad, before, after, x, 12, saved)).toThrow(/align/);
  }
});

const alignment = find("part-headline/style/alignment"), path = "layout.align";
const headline = { path, role: "headline", key: "text.align",
  options: { start: { follow_theme: "start" }, center: { follow_theme: "center" }, end: { follow_theme: "end" } } };
const slot = { path, role: "slot", key: "place.align" };
const align = copy(alignment, [headline, slot], { companions: { "slot:box.visible": false } });
it("SC14 requires both conditional alignment destinations for every inspector choice and edits either directly", () => {
  accept(align);
  expect(align.binding.valueMap.map(e => e.stored)).toEqual(["start", "center", "end"]);
  for (const { stored } of align.binding.valueMap) {
    const current = { section: { content_json: section({ ...title, layout: { align: stored } }) }, nodePath: [0] };
    for (const [role, key, value] of [["headline", "text.align", "right"], ["slot", "place.align", "stretch"]] as const) {
      const plan = planLookSave({ scope: "part", rows: [align], current, targetId: "i5", role, changes: { [key]: value } });
      const look = { headline: { "text.align": { follow_theme: stored } }, slot: { "place.align": stored, "box.visible": false } };
      Object.assign(look[role], { [key]: value });
      expect(lookSaveRequests(plan)[0]!.body).toEqual({ content_json: section({ ...title, layout: {}, look }) });
      expect(shownField(align, title, plan.looks)).toBeUndefined();
    }
  }
  reject(copy(alignment, [headline]), "slot:place.align");
  reject(copy(alignment, [headline, { ...slot, options: { start: "start", center: "center" } }]), "option end");
  reject(copy(alignment, [headline, { ...slot, options: { start: "end", center: "center", end: "start" } }]), "slot:place.align");
});

it("SC14 preserves named and equal-pixel custom dimensions and exposes an incorrect object inverse", () => {
  for (const [axis, key] of [["height", "size.min_height"], ["width", "size.max_width"]] as const) {
    const path = "design_overrides.size." + axis, rows = writers(path);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) accept(copy(row, [{ path, role: "slot", key }]));
  }
  const path = "design_overrides.size.width", stored = { custom_px: 384 }, key = "size.max_width";
  const row = copy(find("part-headline/style/width"), [{ path, role: "headline", key, options: { m: stored } }]);
  const look = { [key]: stored }, wrong = shownField(row, title, { headline: look });
  expect(wrong?.stored).toBe("m");
  expect(() => checkInverse(wrong, path, stored, look)).toThrow(/custom_px/);
  reject(row, path);
});

it("SC14 converts every timeline leaf including covered seconds and rejects a reversible unit error", () => {
  const rows = Object.entries({ enter: "in.type", start: "in.start", delay_s: "in.delay_ms", loop: "loop.effect",
    pulse_s: "loop.duration_ms" }).flatMap(([leaf, k]) => {
    const path = "props.dyn.motion." + leaf;
    return writers(path).map(r => copy(r, [{ path, role: "slot", key: "motion." + k }],
      { look_kind: "motion", factor: leaf.endsWith("_s") ? 1000 : undefined }));
  });
  expect(rows).toHaveLength(220);
  rows.forEach(accept);
  const delay = rows.find(r => r.entry === "part-headline" && r.factor)!;
  expect(bindingEvidence(delay)!.source).not.toBe(delay.control);
  reject({ ...delay, factor: 1 }, "delay_s");
});

it("SC14 refuses unknown owners, descendants, hidden paths and unsupported lists beside a good field", () => {
  const row = axes[0]!, b = row.binding, extra = y + ".other";
  for (const owner of ["frame", "unknown"]) reject({ ...row, binding: { ...b, owner } }, owner);
  reject({ ...row, binding: { ...b, owns: [x, y, extra] } }, extra);
  reject({ ...row, binding: { ...b, fields: [b.fields![0]!, { ...b.fields![1]!, path: extra }] } }, extra);
  const list = "images.$row.align";
  reject(copy(writers(list)[0]!, [{ path: list, role: "header_row", key: "text.align" }]), list);
});
