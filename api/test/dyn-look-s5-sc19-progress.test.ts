import { beforeAll, expect, it } from "vitest";
import { inspectorBindings } from "../scripts/dyn-look/binding-census";
import { rowsFor, rowsForKey } from "../src/public/leadgen/look/map/index";
import { effectiveLook, lookSources, oldFieldOf } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookKeyOffered } from "../src/public/leadgen/look/shape";
import { frameLookEdits, frameReadBack, frameWithoutEchoes, shownField, writeFrameEdits } from "../src/public/leadgen/look/write-through";

// Load the strict checker after collection so its own cases stay in the I5 lane.
let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

const rows = rowsFor("theme-progress");
const fields = [
  { id: "style/style", group: "progress", leaf: "style", role: "progress_row", key: "place.variant",
    values: ["hidden", "bar", "dyn_counter", "dyn_sections", "numbered", "dots", "percent", "icon_on_track"] },
  { id: "look/show-the-label-e-g-step-2-of-5", group: "progress", leaf: "show_label", role: "progress_label",
    key: "place.variant", values: [true, false] },
  { id: "look/position", group: "progress", leaf: "position", role: "progress_row", key: "place.region",
    values: ["top", "under_header", "above_unit", "in_card"] },
  { id: "look/position-on-phones", group: "mobile", leaf: "progress_position", role: "progress_row",
    key: "place.region@phone", values: ["top", "under_header"] },
] as const;
const cases = fields.map(field => {
  const control = "theme-progress/" + field.id;
  return { ...field, control, path: field.group + "." + field.leaf, row: rows.find(r => r.control === control)! };
});
const projected = (value: string | boolean) => typeof value === "boolean" ? (value ? "label" : "no_label") : value;

it("round-trips every typed inspector choice through its loaded preset and rejects a misplaced phone key", () => {
  const bindings = inspectorBindings();
  for (const { control, row, path, group, leaf, role, key, values } of cases) {
    const binding = bindings[control];
    expect(binding).toMatchObject({ kind: "scalar", owner: "frame", path });
    expect(row).toMatchObject({ kind: "look", look_kind: "preset", role, look: [key], desktop: false, why: "", owner: "S5" });
    const valueMap = leaf === "show_label" ? [{ option: "Show", stored: true }, { option: "Hide", stored: false }]
      : binding?.kind === "scalar" ? binding.valueMap : undefined;
    expect(row.binding).toStrictEqual({ kind: "scalar", owner: "frame", path, valueMap });
    expect(row.binding.valueMap.map(v => v.stored)).toStrictEqual(values);
    expect(Object.keys(row.options)).toEqual(values.map(String));
    expect(rowsForKey(role, key)).toEqual([row]);
    expect(lookKeyOffered(role, key)).toBe(true);
    expect(i5.strictProblems(row), control).toEqual([]);
    for (const stored of values) {
      const frame = { [group]: { [leaf]: stored } };
      const look = { [key]: projected(stored) }, looks = { [role]: look };
      expect(oldFieldOf(row, frame)).toStrictEqual({ stored, look });
      expect(effectiveLook(role, { rows, old: { funnel: { frame } } })).toStrictEqual(look);
      expect(shownField(row, {}, looks)).toStrictEqual({ path, stored, look });
      expect(markupRecord({}, looks, rows)).toStrictEqual(frame);
    }
  }
  const phone = cases.find(c => c.group === "mobile")!;
  expect(i5.strictProblems({ ...phone.row, role: "progress_label" })).toContainEqual({
    check: "role", control: phone.control, detail: '"place.region@phone" is not offered on "progress_label"',
  });
});

const original = {
  progress: { style: "dots", show_label: false, position: "in_card", icon: "star" },
  mobile: { progress_position: "under_header", hide_footer: true },
};

it("keeps base and phone positions and both variants independent when one look overrides the frame", () => {
  for (const { role, key, group, leaf, values } of cases) {
    const stored = values[0], funnelTheme = { [role]: { [key]: projected(stored) } };
    const src = { rows, old: { funnel: { frame: original } }, funnelTheme };
    for (const other of cases) {
      const owner = other.key === key && other.role === role ? { from: "funnel" }
        : { from: "old", level: "funnel", control: other.control };
      expect(lookSources(other.role, src)[other.key]).toEqual(owner);
    }
    const expected = { ...original, [group]: { ...original[group], [leaf]: stored } };
    expect(frameReadBack(original, funnelTheme)).toBe(original);
    expect(markupRecord(original, funnelTheme, rows)).toStrictEqual(expected);
  }
  // CR-S2-41/PHONE leaves the extra frame positions outside the inspector's phone choices.
  for (const value of ["above_unit", "in_card"]) {
    expect(markupRecord(original, { progress_row: { "place.region@phone": value } }, rows)).toBe(original);
  }
});

it("clears only the edited frame leaf, restores it on open and drops unchanged echoes", () => {
  const theme = { looks: { brand_strip: { "place.variant": "grid" } } };
  for (const { row, group, leaf, role, key, values } of cases) for (const value of values) {
    const prior = value === values[0] ? values[1] : values[0];
    const before = { ...original, [group]: { ...original[group], [leaf]: prior } };
    const edited = { ...original, [group]: { ...original[group], [leaf]: value } };
    const cleared: Record<string, unknown> = { ...original[group] };
    delete cleared[leaf];
    const frame = { ...original, [group]: cleared };
    const looks = { ...theme.looks, [role]: { [key]: projected(value) } };
    const edits = frameLookEdits(before, edited, theme.looks);
    expect(edits).toEqual([{ row, value }]);
    const saved = writeFrameEdits("f", theme, edited, edits)!;
    expect(saved).toStrictEqual({ frame, theme: { looks } });
    const opened = frameReadBack(saved.frame, saved.theme.looks);
    expect(opened).toStrictEqual({ ...edited, brand_logos: { layout: "grid" } });
    expect(frameLookEdits(saved.frame, opened, looks)).toEqual([]);
    expect(frameWithoutEchoes(saved.frame, opened, looks)).toStrictEqual(frame);
    const changed = { ...opened, mobile: { ...edited.mobile, hide_footer: false } };
    expect(frameWithoutEchoes(saved.frame, changed, looks)).toStrictEqual({
      ...frame, mobile: { ...frame.mobile, hide_footer: false },
    });
  }
});
