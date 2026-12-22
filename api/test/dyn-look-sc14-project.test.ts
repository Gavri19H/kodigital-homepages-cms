import { expect, it } from "vitest";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { bindingFields } from "../src/public/leadgen/look/binding-fields";
import { assertBindingFields, lookIndexes, MAP_ROWS, rowsFor, rowsForKey, rowsForRole, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook, lookSources, oldFieldOf } from "../src/public/leadgen/look/project";
import { LOOK_ROLES, type Looks } from "../src/public/leadgen/look/shape";

const find = (control: string) => MAP_ROWS.find(r => r.control === control)!;
function candidate(row: MapRow, fields: NonNullable<MapRow["binding"]["fields"]>, more: Partial<MapRow> = {}): MapRow {
  const role = fields[0]!.role;
  const binding = { ...row.binding, fields };
  if (binding.kind === "action") Object.assign(binding, { owner: "part", owns: bindingEvidence(row)!.paths });
  return { ...row, binding, role, kind: "look", look_kind: "value", why: "", options: {},
    look: fields.filter(f => f.role === role).map(f => f.key), ...more };
}
const axes = MAP_ROWS.filter(r => bindingEvidence(r)?.paths.includes("layout.nudge_x")).map(r => candidate(r, [
  { path: "layout.nudge_x", role: "slot", key: "place.offset_x" },
  { path: "layout.nudge_y", role: "slot", key: "place.offset_y@desktop" },
], { desktop: true }));
const align = candidate(find("part-headline/style/alignment"), [
  { path: "layout.align", role: "headline", key: "text.align",
    options: { start: { follow_theme: "start" }, center: { follow_theme: "center" }, end: { follow_theme: "end" } } },
  { path: "layout.align", role: "slot", key: "place.align", options: { start: "start", center: "center", end: "end" } },
]);
const desktop = { ...align, desktop: true, companions: {
  "text.align": "right", "slot:place.align@desktop": "start", "slot:box.visible": false, "box.pad.top": 0,
} };
const style = candidate(find("part-headline/style/look"), [
  { path: "props.dyn.text_look.look", role: "headline", key: "box.corners.all", options: { plain: 0, band: 8 } },
  { path: "props.dyn.title_appearance.line", role: "headline", key: "box.border.width", options: { true: 2 } },
]);

function check(row: MapRow, node: unknown, want: Looks) {
  assertBindingFields(row);
  expect(bindingProblems(row), row.control).toEqual([]);
  const src = { rows: [row], old: { part: { node } } };
  for (const role of LOOK_ROLES) {
    const values = want[role] ?? {};
    expect(effectiveLook(role, src), row.control + " " + role).toEqual(values);
    expect(lookSources(role, src)).toEqual(Object.fromEntries(Object.keys(values).map(key =>
      [key, { from: "old", level: "part", control: row.control }])));
  }
}

it("reads unequal axes independently on every inspector nudge action", () => {
  expect(axes.length).toBeGreaterThan(0);
  for (const row of axes) {
    const x = { "place.offset_x@desktop": -12 }, y = { "place.offset_y@desktop": 4 };
    check(row, { layout: { nudge_x: -12, nudge_y: 4 } }, { slot: { ...x, ...y } });
    check(row, { layout: { nudge_x: -12 } }, { slot: x });
    check(row, { layout: { nudge_y: 4 } }, { slot: y });
  }
});

it("uses the stored option at each simultaneous leaf and checks the exact option path value", () => {
  const node = (line: unknown) => ({ props: { dyn: { text_look: { look: "band" }, title_appearance: { line } } } });
  check(style, node(true), { headline: { "box.corners.all": 8, "box.border.width": 2 } });
  for (const wrong of ["true", false, null]) check(style, node(wrong), { headline: { "box.corners.all": 8 } });
});

it("projects every inspector alignment to the conditional headline and the slot from one source", () => {
  expect(bindingFields(align).map(s => s.path)).toEqual(["layout.align"]);
  expect(align.binding.valueMap.map(e => e.stored)).toEqual(["start", "center", "end"]);
  for (const { stored } of align.binding.valueMap) {
    const node = { layout: { align: stored } }, headline = { "text.align": { follow_theme: stored } };
    check(align, node, { headline, slot: { "place.align": String(stored) } });
    expect(oldFieldOf(align, node)).toEqual({ stored, look: headline });
  }
});

it("keeps absent or invalid inputs empty, refuses unsupported paths and resolves part type overrides", () => {
  for (const value of [null, undefined, "stretch", "Centre"]) check(desktop, { layout: { align: value } }, {});
  check(axes[0]!, { layout: { nudge_x: 49, nudge_y: 0 } }, { slot: { "place.offset_y@desktop": 0 } });
  const bad = candidate(align, [{ path: "layout.other", role: "slot", key: "place.align" }]);
  expect(() => assertBindingFields(bad)).toThrow(/undeclared/);
  expect(effectiveLook("slot", { rows: [bad], old: { part: { node: { layout: { other: "end" } } } } })).toEqual({});
  const car = find("part-car/style/more-style/answer-text-colour");
  const row = candidate(car, [{ path: car.binding.path, role: "answer_text", key: "text.colour" }]);
  for (const type of Object.keys(car.binding.typePaths!)) check(row, { type, props: {
    choice_text: { text_color_role: "brand" }, dyn: { field_appearance: { text_colour: "#abc" } },
  } }, { answer_text: { "text.colour": "#aabbcc" } });
});

it("keeps both primaries ahead of qualified constants, falsy values and exact conversion", () => {
  check(desktop, { layout: { align: "center" } }, {
    headline: { "text.align@desktop": { follow_theme: "center" }, "box.pad.top@desktop": 0 },
    slot: { "place.align@desktop": "center", "box.visible@desktop": false },
  });
  const timed = candidate(find("part-headline/animation/count-up-time"), [
    { path: "props.dyn.count_up.seconds", role: "headline", key: "motion.count.duration_ms" },
  ], { look_kind: "motion", factor: 1000 });
  for (const seconds of [1.001, 1.2345]) check(timed, { props: { dyn: { count_up: { seconds } } } },
    seconds === 1.001 ? { headline: { "motion.count.duration_ms": 1001 } } : {});
  const flag = candidate(find("part-headline/animation/several-numbers"), [
    { path: "props.dyn.count_up.in_turn", role: "headline", key: "motion.count.in_turn" },
  ], { look_kind: "motion" });
  check(flag, { props: { dyn: { count_up: { in_turn: false } } } }, { headline: { "motion.count.in_turn": false } });
});

// Derive membership from raw declarations, independently of the expansion and both grouping callbacks.
function inventory(rows: readonly MapRow[]) {
  const byRole = new Map<string, MapRow[]>(), byKey = new Map<string, MapRow[]>();
  for (const r of rows) if (r.kind === "look" && r.role) {
    const add = (role: string, key: string) => {
      const name = role + " " + key + (r.desktop && !key.endsWith("@desktop") ? "@desktop" : "");
      if (!byRole.get(role)?.includes(r)) byRole.set(role, [...byRole.get(role) ?? [], r]);
      if (!byKey.get(name)?.includes(r)) byKey.set(name, [...byKey.get(name) ?? [], r]);
    };
    if (r.binding.fields) for (const f of r.binding.fields) add(f.role, f.key);
    else for (const key of [...r.look, ...Object.values(r.options).flatMap(Object.keys)]) add(r.role, key);
    for (const name of Object.keys(r.companions ?? {})) {
      const [role, key] = name.split(":");
      add(key ? role! : r.role, key ?? name);
    }
  }
  return { byRole, byKey };
}

it("matches all installed indexes and catches a missing qualified destination in the same grouping code", () => {
  const installed = inventory(MAP_ROWS);
  for (const entry of new Set(MAP_ROWS.map(r => r.entry))) expect(rowsFor(entry)).toEqual(MAP_ROWS.filter(r => r.entry === entry));
  for (const role of LOOK_ROLES) expect(rowsForRole(role)).toEqual(installed.byRole.get(role) ?? []);
  for (const [name, rows] of installed.byKey) expect(rowsForKey(...name.split(" ") as [string, string])).toEqual(rows);
  expect(lookIndexes(MAP_ROWS)).toEqual(installed);
  const rows = [...axes, align, style, { ...align, desktop: true }, desktop];
  const actual = lookIndexes(rows), expected = inventory(rows);
  expect(actual).toEqual(expected);
  const missing = new Map(actual.byKey);
  missing.delete("slot place.align@desktop");
  expect([...expected.byKey.keys()].filter(key => !missing.has(key))).toEqual(["slot place.align@desktop"]);
});
