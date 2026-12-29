// SC14. Keep the original inventory even after a proposal supplies a missing path or owner.
import { beforeAll, expect, it } from "vitest";
import { bindingCensus, censusKey } from "../scripts/dyn-look/binding-census";
import { keepsOwnSave } from "../scripts/dyn-look/map-gen/generate";
import { bindingEvidence } from "../scripts/dyn-look/binding-evidence";
import { REMOVE_FROM_ROW_ACTION } from "../src/admin/leadgen/inspector/spec/std/M03";
import { MAP_ROWS, type MapBinding, type MapRow } from "../src/public/leadgen/look/map/index";
import { planLookSave } from "../src/public/leadgen/look/save";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";
import { shownField } from "../src/public/leadgen/look/write-through";
import { checkInverse, indexedProbes } from "./helpers/dyn-look-binding-probes";

// As in L1, load the rule after collection so I5's own cases run only in their file.
let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

// The eight SC14-SET blocked controls outside the 722 pathless inspector declarations.
const blocked = [
  "part-choice/style/exact-card-width", "part-choice/style/more-style/width-in-its-row",
  "part-headline/style/alignment", "part-headline/style/more-placement/space-above-and-below-overrides-the-section-gap",
  "theme-frame/background/content-area/side-margin-on-phones", "theme-frame/background/content-area/card-around-the-questions",
  "theme-progress/look/show-the-label-e-g-step-2-of-5", "theme-progress/look/thickness",
];
const census = bindingCensus(blocked);
const all = [...census.controls.values()];
const find = (control: string) => all.find(c => c.control === control)!;
type Fields = NonNullable<MapBinding["fields"]>;
function candidate(control: string, fields: Fields, overrides: Partial<MapRow> = {}): MapRow {
  const c = find(control), { binding: { kind }, owner, paths } = bindingEvidence(c, census.controls)!;
  const binding: MapBinding = kind === "scalar" ? { ...c.declared, kind } : { kind, owner, path: "", owns: paths, valueMap: [] };
  const role = fields[0]!.role;
  return { entry: c.entry, control, kind: "look", look_kind: "value", role, binding: { ...binding, fields },
    look: fields.filter(f => f.role === role).map(f => f.key), options: {}, why: "", desktop: false, owner: "S2", ...overrides };
}
const change = (r: MapRow, binding: Partial<MapBinding>): MapRow => ({ ...r, binding: { ...r.binding, ...binding } });
const accept = (r: MapRow) => expect(i5.strictProblems(r), r.control).toEqual([]);
const reject = (r: MapRow, detail: string, check = "write-through") => expect(i5.strictProblems(r), r.control).toContainEqual({
  control: r.control, check, detail: expect.stringContaining(detail),
});

it("SC14 checks every original and discovered member independently of unresolved mappings", () => {
  expect(census.problems).toEqual([]);
  expect(census.original).toHaveLength(734);
  expect(all.map(c => c.row)).toEqual(MAP_ROWS);
  const unresolved = census.members.filter(c => !c.row!.kind);
  const failures = census.members.flatMap(c => i5.strictProblems(c.row!));
  console.log(`SC14 membership original=${census.original.length} discovered=${census.discovered.length} `
    + `unresolved=${unresolved.length} strict_failures=${failures.length}`);
  expect(failures).toEqual([]);
  const extra = find("part-choice/style/border");
  const { path, valueMap } = extra.declared;
  const byOption = change(extra.row!, { path: "", valueMap: valueMap.map(e => ({ ...e, path: e.path ?? path })) });
  const next = bindingCensus(blocked, MAP_ROWS.map(r => r === extra.row ? byOption : r));
  expect(next.original.map(censusKey)).toEqual(census.original.map(censusKey));
  expect(next.discovered.map(censusKey)).toContain(censusKey(extra));
  expect(next.members.flatMap(c => i5.strictProblems(c.row!))).toEqual([]);
});

it("SC14 keeps every unresolved catalogue id in G2 and catches a visual control refiled with a reason", () => {
  const { rows, shapeKeys } = i5.loadLook();
  const parity = i5.checkParity(all, rows, shapeKeys, "G2");
  const own = census.unclassified.filter(c => keepsOwnSave(c.row as unknown as Parameters<typeof keepsOwnSave>[0]));
  const unresolved = census.unclassified.filter(c => !own.includes(c)).map(c => "not mapped (G2): " + c.control);
  console.log(`SC14 census listed=${parity.listed} mapped=${parity.mapped} G2_unresolved=${unresolved.length}`);
  // 1,720: Width on desktop (S0 row 3153), the icon list's gap (3147) and three of Loading steps are controls of their own.
  expect(parity.listed).toBe(1720);
  expect(parity.mapped + own.length + unresolved.length).toBe(parity.listed);
  expect(parity.problems.slice().sort()).toEqual(unresolved.sort());
  const list = find("theme-frame/footer/selected-block-list/list-style").row!;
  for (const visual of [list, change(list, { fields: undefined })]) for (const kind of ["behaviour", "content"] as const)
    reject({ ...visual, kind, role: "", look_kind: "", look: [], options: {}, why: "planted" }, "visual", "kind");
});

const mode = { path: "props.dyn.chart.bar_colour", role: "chart_drawing", key: "box.bar_colour_mode" };
const items = [
  { control: "theme-frame/footer/selected-block-list/list-style", path: "footer.blocks.$row.list_style", role: "footer_row", key: "text.list_style" },
  { control: "part-bars-chart/style/colour", path: "props.bars.items.$row.colour", role: "chart_drawing", key: "box.bar_colour" },
  { control: "theme-frame/logos/logos-drag-to-reorder", path: "brand_logos.items.$row.size", role: "brand_strip", key: "size.picture_step" },
  { control: "theme-frame/logos/images/alignment", path: "images.$row.align", role: "frame_image", key: "place.frame_align" },
  { control: "theme-frame/logos/images/images-around-the-page", path: "images.$row.size", role: "frame_image", key: "size.picture_step" },
  { control: "theme-frame/buttons/free-text/alignment", path: "free_text.$row.align", role: "body_text", key: "place.frame_align" },
].map(({ control, ...field }) => ({ field, row: candidate(control, field.role === mode.role ? [field, mode] : [field]) }));

it("SC14 proves every approved array and the independent bar mode, rejecting unsupported paths and destinations", () => {
  expect(items.map(({ field }) => ({ ...field, scope: field.role === mode.role ? "part" : "funnel" })))
    .toEqual(LOOK_SHAPE.field_forms!.indexed_markup);
  for (const { field, row } of items) {
    accept(row);
    const extra = field.path + ".child";
    reject(change(row, { owns: [...row.binding.owns!, extra] }), extra);
    reject(change(row, { path: field.path }), "widget with a primary path");
    reject(change(row, { fields: [{ ...field, key: "box.pad.top" }, ...row.binding.fields!.slice(1)] }), field.path);
    reject(change(row, { fields: undefined }), field.path);
  }
  const { field, row } = items[0]!;
  const options = { unordered: "unordered", ordered: "ordered", check: "check" };
  accept(change(row, { fields: [{ ...field, options }] }));
  accept({ ...row, companions: { "header_row:box.visible": false } });
  reject(change(row, { fields: [{ ...field, options: { ...options, check: "unordered" } }] }), field.path);
  const bars = items[1]!;
  reject(change(bars.row, { owns: [bars.field.path], fields: [bars.field] }), mode.key);
});

it("SC14 detects the wrong selected item and a broad clear even when the requested look is correct", () => {
  for (const { field, row } of items) {
    const [probe] = indexedProbes(row, field.path);
    const { input, control, verify } = probe!;
    const plan = planLookSave({ ...input, control });
    verify(plan);
    const wrong = planLookSave({ ...input, control: { ...control, row: 1 } });
    expect(() => verify({ ...plan, looks: wrong.looks })).toThrow(/items/);
    const broad = { ...plan, clear: [...plan.clear, ...wrong.clear] };
    expect(() => verify(broad)).toThrow(/expected only/);
  }
});

it("SC14 proves every inspector join and take-out action on the whole sibling run", () => {
  const members = census.members.filter(c => bindingEvidence(c)?.paths.includes("layout.row"));
  expect(members).toHaveLength(66);
  for (const c of members) {
    const remove = c.binding?.kind === "action" && c.binding.action === REMOVE_FROM_ROW_ACTION;
    const key = "place.row";
    const row: MapRow = { ...c.row!, kind: "look", role: "slot", look: [key], why: "",
      look_kind: remove ? "preset" : "value", options: remove ? { own: { [key]: "own" } } : {},
      binding: { kind: "action", owner: "part", path: "", owns: ["layout.row", "layout.mobile"], valueMap: [] } };
    accept(row);
    reject(change(row, { owns: ["layout.row"] }), "layout.mobile");
  }
});

it("SC14 checks primary, alternate, type and simultaneous leaves against the original writer", () => {
  const path = "props.dyn.text_look.look", line = "props.dyn.title_appearance.line";
  const style = candidate("part-headline/style/look", [
    { path, role: "headline", key: "box.corners.all", options: { plain: 0, band: 8 } },
    { path: line, role: "slot", key: "box.border.width", options: { true: 2 } },
  ]);
  accept(style);
  reject({ ...style, entry: "part-subheadline" }, "no supported inspector writer");
  reject(change(style, { owner: "frame" }), "inspector owner");
  reject(change(style, { path: path + ".extra" }), path + ".extra");
  reject(change(style, { valueMap: style.binding.valueMap.map(e => e.path ? { ...e, path } : e) }), "option path");
  reject(change(style, { valueMap: style.binding.valueMap.slice(1) }), "missing inspector option");
  reject(change(style, { owns: [line + ".extra"] }), line + ".extra");
  const car = find("part-car/style/more-style/answer-text-colour");
  const colour = candidate(car.control, [{ path: car.declared.path, role: "answer_text", key: "text.colour" }]);
  accept(colour);
  reject(change(colour, { typePaths: { ...colour.binding.typePaths, DropdownQuestion: "props.other" } }), "props.other");
  reject(change(colour, { typePaths: {} }), "typePaths");
  const axes = candidate("part-headline/style/more-placement/fine-tune-position-up-to-48-px-each-way", [
    { path: "layout.nudge_x", role: "slot", key: "place.offset_x" }, { path: "layout.nudge_y", role: "slot", key: "place.offset_y" },
  ]);
  accept(axes);
  const [x, y] = axes.binding.fields!;
  reject(change(axes, { fields: [{ ...x!, path: y!.path }, { ...y!, path: x!.path }] }), "layout.nudge_x");
  reject(change(axes, { clears: ["layout"] }), "clears");
  for (const [control, leaf, key] of [["layout", "layout", "place.variant"], ["alignment", "align", "place.frame_align"],
    ["where", "slot", "place.brand_slot"]] as const) {
    accept(candidate("theme-frame/logos/" + control, [{ path: "brand_logos." + leaf, role: "brand_strip", key }]));
  }
});

it("SC14 requires both role destinations for every alignment option and refuses partial companions", () => {
  const path = "layout.align", slot = { path, role: "slot", key: "place.align" };
  const title = { path, role: "headline", key: "text.align",
    options: { start: { follow_theme: "start" }, center: { follow_theme: "center" }, end: { follow_theme: "end" } } };
  const row = candidate("part-headline/style/alignment", [title, slot], { companions: { "slot:box.visible": false } });
  accept(row);
  reject(change(row, { fields: [title] }), "slot:place.align");
  reject(change(row, { fields: [title, { ...slot, options: { start: "start", center: "center" } }] }), "option end");
  reject(change(row, { fields: [title, { ...slot, role: "progress_label", key: "text.weight" }] }), "not offered", "role");
});

it("SC14 rejects a reversible wrong factor, lossy seconds and an inverse confusing named and custom pixels", () => {
  const path = "props.dyn.motion.delay_s"; // not the count-up time, which stays in its own field when it is saved (S0-0075)
  const time = candidate("part-headline/animation/extra-wait-before-it-starts", [{ path, role: "headline", key: "motion.in.delay_ms" }],
    { look_kind: "motion", factor: 1000 });
  accept(time);
  reject({ ...time, factor: 1 }, path);
  reject(change(time, { valueMap: [{ option: "Fraction", stored: 1.2345 }] }), "1.2345");
  const field = { path: "design_overrides.size.width", role: "headline", key: "size.max_width" };
  const width = candidate("part-headline/style/width", [field]);
  accept(width);
  accept(candidate("part-headline/style/more-placement/height", [{ path: "design_overrides.size.height", role: "slot", key: "size.min_height" }]));
  const stored = { custom_px: 384 }, look = { [field.key]: stored };
  const wrong = change(width, { fields: [{ ...field, options: { m: stored } }] });
  const inverse = shownField(wrong, {}, { headline: look });
  expect(inverse?.stored).toBe("m");
  expect(() => checkInverse(inverse, field.path, stored, look)).toThrow(/custom_px/);
  reject(wrong, field.path);
});
