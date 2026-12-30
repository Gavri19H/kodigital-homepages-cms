// X64 (a). The records are independent of the path declarations. A new path must work against
// the same stored data as the inspector, including when another path on the row already works.
import { describe, expect, it } from "vitest";
import { mapBinding, mapUniverse } from "../scripts/dyn-look/map-list";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook, oldFieldOf } from "../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { partLookEdits, partReadBack, partWithoutEchoes, shownField, writePartEdits } from "../src/public/leadgen/look/write-through";

const node = { type: "QuestionHeadline", question_id: "q1" };
const count = (fields: Record<string, unknown>) => ({ ...node, props: { dyn: { count_up: fields } } });
const inspector = mapUniverse();
const owned = [
  { control: "part-headline/animation/count-up-from", path: "props.dyn.count_up.from", key: "motion.count.from",
    record: count({ from: 0 }), stored: 0, wrong: count({ from: "0" }) },
  { control: "part-headline/animation/several-numbers", path: "props.dyn.count_up.in_turn", key: "motion.count.in_turn",
    record: count({ in_turn: false }), stored: false, wrong: count({ in_turn: "false" }) },
].map(sample => {
  const { kind, ...binding } = mapBinding(inspector.find(r => r.control === sample.control)!.binding);
  if (kind !== "widget") throw new Error(`Expected a widget binding for ${sample.control}`);
  const row: MapRow = { control: sample.control, entry: "part-headline", kind: "look", role: "headline",
    binding: { kind, ...binding }, look_kind: "motion", look: [sample.key], desktop: false, options: {}, why: "", owner: "S2" };
  return { ...sample, row, look: { [sample.key]: sample.stored } };
});
const choices = owned.map(({ key, stored, path }) => ({ option: key, stored, path }));
// Exercise both value rows (no options table) and a preset whose option paths are also listed in owns.
const options = owned.flatMap((sample, i) => {
  const { row } = sample;
  const direct = { ...row, binding: { owner: "part", path: "", valueMap: [choices[i]!] } };
  const preset: MapRow = { ...row, look_kind: "preset", look: owned.map(s => s.key),
    options: Object.fromEntries(owned.map(s => [String(s.stored), s.look])),
    binding: { ...row.binding, owns: owned.map(s => s.path), valueMap: choices } };
  return [{ ...sample, row: direct }, { ...sample, row: preset }];
});
/** The same rows and records in a group of another name: how a headline counts stays in count_up when it is saved (S0-0075). */
const elsewhere = <T>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll("props.dyn.count_up", "props.dyn.sample").replaceAll('"count_up"', '"sample"'));
const inventory = elsewhere([...owned, ...options]);

describe("X64 binding paths", () => {
  it("keeps the ordinary home, type override and C6 fallback in order", () => {
    const border = MAP_ROWS.find(r => r.control === "part-choice/style/border")!;
    const row = { ...border, binding: { ...border.binding, typePaths: { ButtonAnswerGroup: "props.border" } } };
    const props = { dyn: { choice_look: { no_border: true } } };
    const base = { props, design_overrides: { border_color: "brand" } };
    for (const [record, path, stored] of [
      [base, "design_overrides.border_color", "brand"],
      [{ ...base, type: "ButtonAnswerGroup", props: { ...props, border: "accent" } }, "props.border", "accent"],
      [{ props }, "props.dyn.choice_look.no_border", true],
    ] as const) {
      const look = row.options[String(stored)]!;
      expect(oldFieldOf(row, record)).toEqual({ stored, look });
      expect(shownField(row, "type" in record ? { type: record.type } : {}, { [row.role]: look })).toEqual({ path, stored, look });
    }
  });

  it("reads each widget's stored leaf and respects new keys and the funnel's dyn boundary", () => {
    for (const { row, path, record, stored, look } of owned) {
      expect(row.binding.owns).toEqual([path]);
      expect(oldFieldOf(row, record)).toEqual({ stored, look });
      const src = { rows: [row], old: { part: { node: record } } };
      expect(effectiveLook(row.role, src)).toEqual(look);
      const newer = { [row.look[0]!]: stored === false ? true : 5 };
      expect(effectiveLook(row.role, { ...src, node: { headline: newer } })).toEqual(newer);
    }
    const row = { ...owned[0]!.row, binding: { owner: "theme", path: "", valueMap: [],
      owns: ["typography.headline_px", "dyn.shape.radius_px"] }, look: ["text.size"], look_kind: "value" } as const;
    const theme = { typography: { headline_px: 30 }, dyn: { shape: { radius_px: 24 } } };
    expect(effectiveLook("headline", { rows: [row], old: { funnel: { theme } } })).toEqual({ "text.size": 24 });
    expect(effectiveLook("headline", { rows: [row], old: { theme: { theme } } })).toEqual({ "text.size": 30 });
    const save = (r: MapRow, value = 26) => planLookSave({ scope: "funnel", targetId: "f", rows: [r], current: { theme },
      control: { id: r.control, value } });
    expect(save(row).clear.map(c => c.path)).toEqual(["dyn.shape.radius_px"]);
    expect(() => save({ ...row, binding: { ...row.binding, owns: ["typography.headline_px"] } })).toThrow(/kept on the theme/);
    const ordinary = { ...row, binding: { ...row.binding, path: "typography.headline_px", owns: ["dyn.shape.radius_px"] } };
    expect(effectiveLook("headline", { rows: [ordinary], old: { funnel: { theme } } })).toEqual({});
    expect(() => save(ordinary)).toThrow(/kept on the theme/);
    const byOption = { ...row, binding: { owner: "theme", path: "", valueMap: [
      { option: "Large", stored: 30, path: "typography.headline_px" }, { option: "Medium", stored: 24, path: "dyn.shape.radius_px" },
    ] } };
    expect(effectiveLook("headline", { rows: [byOption], old: { funnel: { theme } } })).toEqual({ "text.size": 24 });
    expect(save(byOption, 24).clear.map(c => c.path)).toEqual(["dyn.shape.radius_px"]);
    expect(() => save(byOption, 30)).toThrow(/kept on the theme/);
  });

  it("matches the exact option value at its own path, including zero and false", () => {
    for (const { row, record, stored, wrong, look } of options) {
      expect(oldFieldOf(row, record)).toEqual({ stored, look });
      expect(oldFieldOf(row, wrong)).toBeUndefined();
      expect(shownField(row, wrong, { headline: look })).toBeUndefined();
      expect(oldFieldOf(row, count({ from: false, in_turn: 0 }))).toBeUndefined();
      expect(oldFieldOf(row, node)).toBeUndefined();
      expect(effectiveLook(row.role, { rows: [row], old: { part: { node: record } } })).toEqual(look);
    }
  });

  it("inverts each stored look to its exact path and value and drops echoes without changing the record", () => {
    for (const { row, path, stored, record, look } of inventory) {
      const looks = { headline: look };
      const before = { components: [{ ...node, look: looks }] };
      expect(shownField(row, record, looks)).toBeUndefined();
      expect(shownField(row, node, {})).toBeUndefined();
      expect(shownField(row, node, looks)).toEqual({ path, stored, look });
      const view = partReadBack(before, [row]) as typeof before;
      expect(view).toEqual({ components: [{ ...record, look: looks }] });
      expect(oldFieldOf(row, view.components[0])).toEqual({ stored, look });
      expect(partLookEdits(before, view, [row], true)).toEqual([]);
      expect(partWithoutEchoes(before, view, [row])).toEqual(before);
      expect(before).toEqual({ components: [{ ...node, look: looks }] });
    }
  });

  it("writes changes once, clears only present leaves and resets a removed view field", () => {
    for (const { row, path, record, stored, look } of inventory) {
      const after = { components: [record] };
      const edits = partLookEdits({ components: [node] }, after, [row]);
      expect(edits).toEqual([{ row, value: stored, nodePath: [0] }]);
      const saved = { components: [{ ...node, props: { dyn: {} }, look: { headline: look } }] };
      // The old field holds the value, so it stays there: release 1 refuses some of these in the look.
      expect(writePartEdits(after, edits, [row])).toEqual(after);
      const reset = partLookEdits(saved, saved, [row], true);
      expect(reset).toEqual([{ row, value: null, nodePath: [0] }]);
      expect(writePartEdits(saved, reset, [row])).toEqual({ components: [{ ...node, props: { dyn: {} } }] });
      const plan = planLookSave({ scope: "part", targetId: "s", rows: [row], control: { id: row.control, value: null },
        current: { section: { content_json: after }, nodePath: [0] } });
      expect(plan.clear.map(c => c.path)).toEqual([path]);
      expect(lookSaveRequests(plan)[0]!.body).toEqual({ content_json: { components: [{ ...node, props: { dyn: {} } }] } });
    }
    const preset = elsewhere(options.find(s => s.row.look_kind === "preset")!.row);
    const row = { ...preset, binding: { ...preset.binding, clears: { [choices[0]!.option]: ["props.dyn.sample.seconds"] } } };
    const content = { components: [elsewhere(count({ from: 0, in_turn: false, seconds: 2 }))] };
    const plan = planLookSave({ scope: "part", targetId: "s", rows: [row], control: { id: row.control, value: null },
      current: { section: { content_json: content }, nodePath: [0] } });
    expect(plan.clear.map(c => c.path)).toEqual([...elsewhere(owned).map(s => s.path), "props.dyn.sample.seconds"]);
    expect(lookSaveRequests(plan)[0]!.body).toEqual({ content_json: { components: [{ ...node, props: { dyn: {} } }] } });
  });

  it("a working path cannot hide a planted unstored path in the round-trip check", () => {
    const missing = "props.dyn.count_up.unstored";
    for (const { row, record, stored, path, look } of owned) {
      const withPaths = (owns: string[]) => ({ ...row, binding: { ...row.binding, owns } });
      // Isolate each declaration against the unchanged inspector record. Never seed the path being checked.
      const failures = (paths: string[]) => paths.filter(p => {
        const one = withPaths([p]);
        const field = oldFieldOf(one, record);
        const shown = field && shownField(one, node, { headline: field.look });
        return field?.stored !== stored || shown?.path !== p || shown.stored !== stored;
      });
      expect(failures([path])).toEqual([]);
      for (const paths of [[missing, path], [path, missing]]) {
        expect(oldFieldOf(withPaths(paths), record)).toEqual({ stored, look });
        expect(shownField(withPaths(paths), node, { headline: look })).toBeUndefined();
        expect(failures(paths)).toEqual([missing]);
      }
    }
  });
});
