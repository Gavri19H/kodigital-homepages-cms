// CR-S2-35. The inspector proves the leaves independently of the mapping declaration.
import { expect, it } from "vitest";
import { bindingCensus } from "../scripts/dyn-look/binding-census";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { assertBindingFields, MAP_ROWS, type MapBinding, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { LOOK_ROLES, LOOK_SHAPE, lookValidator, parseLookKey, validateLook, type LookScope } from "../src/public/leadgen/look/shape";
import shape from "../src/public/leadgen/look/shape.v2.json";

// The eight SC14-SET blocked ids outside the 722 pathless declarations.
const census = bindingCensus([
  "part-choice/style/exact-card-width", "part-choice/style/more-style/width-in-its-row",
  "part-headline/style/alignment", "part-headline/style/more-placement/space-above-and-below-overrides-the-section-gap",
  "theme-frame/background/content-area/side-margin-on-phones", "theme-frame/background/content-area/card-around-the-questions",
  "theme-progress/look/show-the-label-e-g-step-2-of-5", "theme-progress/look/thickness",
]);
const find = (id: string) => MAP_ROWS.find(r => r.control === id)!;
const align = find("part-headline/style/alignment");
const text = { path: "layout.align", role: "headline", key: "text.align",
  options: { start: { follow_theme: "start" }, center: { follow_theme: "center" }, end: { follow_theme: "end" } } };
const slot = { path: text.path, role: "slot", key: "place.align", options: { start: "start", center: "center", end: "end" } };
const row: MapRow = { ...align, kind: "look", look_kind: "value", role: "headline", look: [text.key],
  binding: { ...align.binding, fields: [text, slot] }, why: "" };
const check = (fields: unknown, binding: Partial<MapBinding> = {}) =>
  assertBindingFields({ ...row, binding: { ...row.binding, ...binding, fields } as MapBinding });
const issues = (role: string, key: string, v: unknown, scope: LookScope = "part") =>
  validateLook({ [role]: { [key]: v } }, scope);

it("keeps all 11 row fields, the SC14 inventory and legacy X64 conversions", () => {
  expect(Object.keys(shape.mapping_row).filter(k => !k.endsWith("?") && k !== "binding_paths_v2")).toHaveLength(11);
  expect(Object.keys(shape.mapping_row.binding["fields?"][0]!)).toEqual(["path", "role", "key", "options?"]);
  expect(census.problems).toEqual([]);
  expect(census.original).toHaveLength(734);
  // 1,720: Width on desktop (S0 row 3153), the icon list's gap (3147) and three of Loading steps are controls of their own.
  expect(census.controls.size).toBe(1720);
  for (const c of census.controls.values()) {
    const mapped = c.row!;
    assertBindingFields(mapped);
    if (mapped.binding.fields) expect(bindingProblems(mapped), c.control).toEqual([]);
    const fields = [...(mapped.binding.fields ?? []), { ...slot, path: "undeclared.leaf" }];
    expect(() => assertBindingFields({ ...mapped, binding: { ...mapped.binding, fields } }), c.control).toThrow(/binding.fields/);
  }
  const timed: MapRow = { ...find("part-headline/animation/count-up-time"), kind: "look", role: "headline",
    look_kind: "motion", look: ["motion.count.duration_ms"], factor: 1000, companions: { "slot:motion.count.from": 0 } };
  const src = { rows: [timed], old: { part: { node: { props: { dyn: { count_up: { seconds: 1.25 } } } } } } };
  expect(effectiveLook("headline", src)).toEqual({ "motion.count.duration_ms": 1250 });
  expect(effectiveLook("slot", src)).toEqual({ "motion.count.from": 0 });
});

it("accepts independent proved leaves and option paths without extending a group prefix", () => {
  const axes = ["layout.nudge_x", "layout.nudge_y"];
  const offsets = axes.map((path, i) => ({ path, role: "slot", key: i ? "place.offset_y" : "place.offset_x" }));
  const actions = census.members.filter(c => bindingEvidence(c)?.paths.includes(axes[0]!));
  expect(actions.length).toBeGreaterThan(0);
  for (const c of actions) {
    const candidate: MapRow = { ...row, control: c.control, entry: c.entry, role: "slot", look: offsets.map(f => f.key),
      binding: { kind: "action", owner: "part", path: "", owns: axes, valueMap: [], fields: offsets } };
    expect(bindingProblems(candidate)).toEqual([]);
    assertBindingFields(candidate);
    expect(() => check([...offsets, { ...text, path: "layout.nudge_x.child" }], candidate.binding)).toThrow(/undeclared/);
  }
  const look = find("part-headline/style/look");
  const line = { path: "props.dyn.title_appearance.line", role: "headline", key: "box.border.width", options: { true: 2 } };
  expect(bindingProblems(look)).toEqual([]);
  check([line], look.binding);
  expect(() => check([{ ...line, path: look.binding.path }], look.binding)).toThrow(/option/);
  const height = find("part-headline/style/more-placement/height");
  const leaf = { path: "design_overrides.size.height", role: "headline", key: "size.min_height" };
  const binding: MapBinding = { ...height.binding, owns: [leaf.path], fields: [leaf] };
  expect(bindingProblems({ ...height, binding })).toEqual([]);
  check([leaf], binding);
  expect(() => check([leaf], { ...binding, owns: ["design_overrides.size"] })).toThrow(/undeclared/);
  expect(bindingProblems({ ...height, binding: { ...binding, owns: [leaf.path, "design_overrides.size.hidden"] } })).toHaveLength(1);
});

it("lets each stored alignment select both a conditional headline and a variable slot value", () => {
  expect(bindingProblems(row)).toEqual([]);
  assertBindingFields(row);
  expect(row.binding.valueMap.map(e => e.stored)).toEqual(Object.keys(text.options));
  for (const [source, value] of Object.entries(text.options)) {
    expect(issues("headline", text.key, value)).toEqual([]);
    expect(issues("slot", slot.key, source)).toEqual([]);
  }
  for (const value of ["left", "center", "right", "justify"]) expect(issues("headline", text.key, value)).toEqual([]);
  for (const role of LOOK_ROLES) if (role !== "headline") expect(issues(role, text.key, text.options.start)).toHaveLength(1);
  for (const scope of ["theme", "funnel"] as const) expect(issues("headline", text.key, text.options.start, scope)).toHaveLength(1);
  for (const bad of ["justify", "stretch", "left", false, {}, "var(--align)"]) {
    expect(issues("headline", text.key, { follow_theme: bad })).toHaveLength(1);
  }
});

it("rejects duplicate, conflicting or unsupported fields even beside a valid destination", () => {
  expect(() => check([text, text])).toThrow(/duplicate/);
  expect(() => assertBindingFields({ ...row, desktop: true, binding: { ...row.binding,
    fields: [text, { ...text, key: "text.align@desktop", options: { start: "left" } }] } })).toThrow(/duplicate/);
  expect(() => check([text, { ...text, path: "layout.width" }], { owns: ["layout.width"] })).toThrow(/duplicate/);
  for (const fields of [null, {}, [], [null], [text, { ...slot, extra: true }], [text, { ...slot, path: "" }],
    [text, { ...slot, path: "layout.width" }], [text, { ...slot, options: [] }], [text, { ...slot, options: {} }],
    [text, { ...slot, options: { start: "start", end: "bogus" } }], [text, { ...slot, role: "unknown" }],
    [text, { ...slot, key: "dyn" }], [text, { ...slot, key: "place.align.0" }],
    [text, { path: text.path, role: "progress_label", key: "text.weight" }]]) {
    expect(() => check(fields)).toThrow(/binding.fields/);
  }
  for (const owner of ["", "quote-area:popups", "frame", "theme"]) expect(() => check([text], { owner })).toThrow();
  expect(() => check([text], { kind: "widget", owns: [text.path] })).toThrow(/widget/);
  expect(() => assertBindingFields({ ...row, kind: "content" })).toThrow(/writable/);
});

it("distinguishes named dimensions from exact grid pixels without widening ordinary CSS or object values", () => {
  expect(Object.keys(shape.field_forms.part).sort()).toEqual(["headline:text.align", "size.max_width", "size.min_height"]);
  for (const [key, names, min, same] of [
    ["size.min_height", ["small", "medium", "large"], 4, 52],
    ["size.max_width", ["s", "m", "l", "full"], 200, 384],
  ] as const) {
    for (const v of [...names, { custom_px: min }, { custom_px: same }, { custom_px: 600 }]) {
      expect(issues("headline", key, v)).toEqual([]);
      for (const scope of ["theme", "funnel"] as const) expect(issues("headline", key, v, scope)).toHaveLength(1);
    }
    for (const bad of [min - 4, min + 2, min + 0.01, 604, "400", true, NaN, Infinity]) {
      expect(issues("headline", key, { custom_px: bad })).toHaveLength(1);
    }
    for (const bad of [{ custom_px: same, extra: true }, {}, "10vh", "calc(100%)", min === 4 ? "s" : "small"]) {
      expect(issues("headline", key, bad)).toHaveLength(1);
    }
    expect(issues("headline", key, same, "theme")).toEqual([]);
  }
  for (const key of ["size.width", "size.height", "text.align"]) expect(issues("headline", key, { custom_px: 400 })).toHaveLength(1);
});

it("requires explicit markup approval and validates each sparse item at its role, key and scope", () => {
  const paths = census.members.flatMap(c => bindingEvidence(c)?.paths.filter(p => p.includes("$row")) ?? []);
  expect(paths.sort()).toEqual(["brand_logos.items.$row.size", "footer.blocks.$row.list_style", "free_text.$row.align",
    "images.$row.align", "images.$row.size", "props.bars.items.$row.colour"]);
  // The six writers do not themselves authorize new chart or frame values. Exercise an isolated approval.
  const role = "answer_card", key = "place.variant", path = "choices.$row.style";
  const value = { items: { 0: "cards", 7: "pills" } };
  expect(issues(role, key, value)).toHaveLength(1);
  for (const source of paths) expect(() => check([{ role, key, path: source }], { owns: [source] })).toThrow(/item path/);
  const validator = lookValidator({ ...LOOK_SHAPE, field_forms: { ...LOOK_SHAPE.field_forms!,
    indexed_markup: [{ role, key, path, scope: "part" }, { role, key: "text.align", path, scope: "part" }] } });
  expect(validator.indexed(role, key, "part", path)).toBe(true);
  expect(validator.indexed(role, key, "part", path + ".extra")).toBe(false);
  const validate = (v: unknown, scope: LookScope = "part") => validator.validate({ [role]: { [key]: v } }, scope);
  expect(validate(value)).toEqual([]);
  expect(validate({ items: { 0: "cards", 1: "hidden", 3: null } }).map(i => i.path))
    .toEqual(["answer_card.place.variant.items.1", "answer_card.place.variant.items.3"]);
  for (const index of ["", "00", "01", "-0", "-1", "1.5", "1e1", " 1", "9007199254740992", "__proto__"]) {
    expect(validate({ items: { [index]: "cards" } })).toHaveLength(1);
  }
  for (const bad of [{ ...value, extra: 1 }, { items: {} }, { items: ["cards"] }, { items: { 0: value } }]) expect(validate(bad)).toHaveLength(1);
  for (const scope of ["theme", "funnel"] as const) expect(validate(value, scope)).toHaveLength(1);
  expect(validator.validate({ progress_label: { [key]: { items: { 0: "label" } } } }, "part")).toHaveLength(1);
  expect(validator.validate({ [role]: { "text.align": { items: { 0: "left" } } } }, "part")).toHaveLength(1);
  expect(parseLookKey("place.variant.0")).toBeNull();
});
