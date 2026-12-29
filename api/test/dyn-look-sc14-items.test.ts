import { expect, it } from "vitest";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { assertBindingFields, MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave, type LookChanges } from "../src/public/leadgen/look/save";
import { LOOK_SHAPE, type Looks } from "../src/public/leadgen/look/shape";
import { frameLookEdits, frameReadBack, frameWithoutEchoes, partLookEdits, partReadBack, partWithoutEchoes,
  shownField, writeFrameEdits, writePartEdits } from "../src/public/leadgen/look/write-through";

type Obj = Record<string, unknown>;
const mode = "box.bar_colour_mode", modePath = "props.dyn.chart.bar_colour";
const cases = LOOK_SHAPE.field_forms!.indexed_markup.map(({ role, key, scope, path }) => {
  const original = MAP_ROWS.find(r => r.role === role && bindingEvidence(r)?.paths.includes(path))!;
  const proof = bindingEvidence(original)!, part = scope === "part", picture = key === "size.picture_step";
  const fields = [{ role, key, path }, ...(part ? [{ role, key: mode, path: modePath }] : [])];
  const row: MapRow = { ...original, kind: "look", look_kind: "value", look: fields.map(f => f.key), why: "",
    binding: { kind: "widget", owner: proof.owner, path: "", valueMap: [], owns: proof.paths, fields } };
  const [first, second, edit] = part ? ["accent", "success", "own_0abC12"] as const
    : picture ? ["s", "l", "m"] as const : key === "place.frame_align" ? ["left", "right", "center"] as const : ["ordered", "check", "unordered"] as const;
  const leaf = path.split(".").at(-1)!, value = part ? "#0abC12" : edit;
  const item = (id: string, v?: string): Obj => ({ ...(part ? { label: id, value: { num: 1 } }
    : picture || role === "frame_image" ? { id, alt: id, media_id: id }
    : role === "body_text" ? { id, blocks: [{ type: "paragraph", text: id }] } : { type: "list", items: [id] }), ...(v && { [leaf]: v }) });
  const record = (list: unknown, looks?: Looks, bar_colour = "per_bar"): Obj => part
    ? { type: "Visual", question_id: "q", props: { kind: "bars", bars: { items: list }, dyn: { chart: { bar_colour } } }, ...(looks && { look: looks }) }
    : role === "brand_strip" ? { brand_logos: { enabled: true, layout: "grid", items: list } }
    : role === "body_text" ? { free_text: list } : role === "frame_image" ? { images: list } : { footer: { blocks: list } };
  const look = (items: Obj) => ({ [role]: { [key]: { items } } });
  function save(list: unknown, change: { control: { id: string; value: unknown; row?: number; path?: string } } |
    { role: string; changes: LookChanges }, looks?: Looks, bar?: string, rows = [row]) {
    const node = record(list, looks, bar);
    const current = part ? { section: { content_json: { components: [node] } }, nodePath: [0] } : { frame: node, theme: { looks } };
    return lookSaveRequests(planLookSave({ scope, targetId: "test", rows, current, ...change })).map(r => r.body);
  }
  const select = (index: number, v: unknown) => ({ control: { id: row.control, path, row: index, value: v } });
  return { role, key, path, part, row, first, second, edit, value, item, record, look, save, select };
});

it.each(cases)("writes and inverts only the selected $path", c => {
  const { item, first, second, record, row, path, look } = c;
  assertBindingFields(row);
  expect(bindingProblems(row)).toEqual([]);
  const old = [item("a", first), item("b", second), item("c")], kept = [old[0], item("b"), old[2]];
  const looks = look({ 1: c.value, 2: first }), saved = record(kept, looks);
  const check = (bodies: unknown[]) => expect(bodies).toEqual(c.part ? [{ content_json: { components: [saved] } }]
    : [{ looks }, { frame_config_json: saved }]);
  check(c.save(old, c.select(1, c.edit), look({ 2: first })));
  check(c.save(old, { role: c.role, changes: look({ 1: c.value })[c.role]! }, look({ 2: first })));
  if (!c.part) expect(frameLookEdits(record(old), saved, looks, [row])).toEqual([]);
  expect(shownField(row, saved, looks, { path, row: 1 })).toMatchObject({ path: path.replace("$row", "1"), stored: c.edit });
  const drawn = markupRecord(saved, looks, [row]);
  const verify = (view: unknown) => expect(view).toEqual(record([old[0], item("b", c.edit), item("c", first)], looks));
  verify(drawn);
  expect(markupRecord(record(old, looks), looks, [row])).toEqual(drawn);
  expect(() => c.save(kept, { role: c.role, changes: { [c.key]: c.value } }, looks)).toThrow(/must be set per item/);
  expect(() => verify(record([old[0], item("b", first), item("c", first)], looks))).toThrow();
  expect(saved).toEqual(record(kept, looks));
});

function through(c: typeof cases[number], order: number[], change?: (items: Obj[]) => void) {
  const { record, item, look, row } = c, rows = [row], looks = look({ 0: c.first, 2: c.value });
  const before = record([item("a"), item("b"), item("c")], looks), wrap = (node: Obj) => ({ components: [node] });
  const opened = c.part ? (partReadBack(wrap(before), rows) as { components: [Obj] }).components[0] : frameReadBack(before, looks, rows);
  const list = (node: Obj) => c.path.split(".$row.")[0]!.split(".").reduce((p, k) => p[k] as Obj, node) as unknown as Obj[];
  const items = order.map(i => list(opened)[i] ?? item("new"));
  change?.(items);
  const after = record(items, looks);
  const edits = c.part ? partLookEdits(wrap(before), wrap(after), rows, true) : frameLookEdits(before, after, looks, rows);
  const part = c.part && writePartEdits(partWithoutEchoes(wrap(before), wrap(after), rows), edits, rows);
  const frame = !c.part && writeFrameEdits("test", { looks }, frameWithoutEchoes(before, after, looks, rows), edits, rows);
  const saved = part ? (part.components as Obj[])[0]! : frame ? frame.frame : frameWithoutEchoes(before, after, looks, rows);
  const next = (part ? saved.look : frame ? frame.theme.looks : looks) as Looks | undefined;
  expect(list(saved).some(m => Object.hasOwn(m, c.path.split(".").at(-1)!))).toBe(false);
  expect(list(markupRecord(saved, next, rows))).toEqual(items);
  return { edits, next, saved };
}

it("drops echoes, changes selection and resets one item or the last one", () => {
  for (const c of cases) {
    expect(through(c, [0, 1, 2]).edits).toEqual([]);
    const changed = through(c, [0, 1, 2], a => { a[1] = c.item("b", c.second); });
    expect(changed.edits.map(e => e.selector)).toEqual([{ path: c.path, row: 1 }]);
    expect(changed.next).toEqual(c.look({ 0: c.first, 1: c.second, 2: c.value }));
    expect(through(c, [0, 1, 2], a => { a[0] = c.item("a"); }).next).toEqual(c.look({ 2: c.value }));
    const reset = c.save([c.item("a")], c.select(0, null), c.look({ 0: c.first }));
    expect(reset).toEqual(c.part ? [{ content_json: { components: [c.record([c.item("a")])] } }] : [{ looks: { [c.role]: { [c.key]: null } } }]);
  }
});

it("tracks the edited order across reorder, insertion, removal and empty lists", () => {
  for (const c of cases) for (const order of [[2, 0, 1], [3, 0, 1, 2], [1, 2], [0, 1], []]) {
    const items = Object.fromEntries(order.flatMap((i, n) => i === 0 || i === 2 ? [[n, i ? c.value : c.first]] : []));
    expect(through(c, order).next).toEqual(Object.keys(items).length ? c.look(items) : undefined);
  }
});

it("rejects missing or invalid selections, forbidden values, scalar broadcasts and unapproved destinations", () => {
  for (const c of cases) {
    const list = [c.item("a")], select = c.select(0, c.edit);
    for (const i of [-1, -0, 0.5, 1, Number.MAX_SAFE_INTEGER + 1, "0" as unknown as number])
      expect(() => c.save(list, c.select(i, c.edit))).toThrow();
    for (const bad of [[null], { 0: list[0] }, [], ...(c.role === "footer_row" ? [[{ type: "heading" }]] : [])])
      expect(() => c.save(bad, select)).toThrow();
    for (const v of [c.value, { items: { "01": c.value } }, { items: { 1: c.value } }, { items: { 0: "invalid" } }])
      expect(() => c.save(list, { role: c.role, changes: { [c.key]: v } })).toThrow();
    const bad = { ...c.row, binding: { ...c.row.binding, fields: [{ path: c.path, role: c.role, key: "box.pad.top" }] } };
    expect(() => c.save(list, c.select(0, 5), undefined, undefined, [bad])).toThrow();
  }
});

it("uses the resulting bar mode and refuses alpha and untyped inspector colours", () => {
  const c = cases.find(c => c.part)!, list = [c.item("a")];
  const direct = (value: string, bar: string | null) => ({ role: c.role, changes: { [mode]: bar, [c.key]: { items: { 0: value } } } });
  for (const bar of ["one", "position", null, "blend"]) expect(() => c.save(list, direct(c.value, bar))).toThrow();
  expect(() => c.save(list, c.select(0, c.edit), undefined, "one")).toThrow();
  expect(() => c.save(list, c.select(0, c.value))).toThrow();
  expect(() => c.save(list, direct("#12345678", "per_bar"))).toThrow();
  const look = { [c.role]: { [mode]: "one" } }, rows = [c.row];
  const before = { components: [{ ...c.record(list, look), props: { kind: "bars", bars: { items: list }, dyn: {} } }] };
  const after = { components: [c.record([c.item("a", c.edit)], look)] };
  const disabled = { components: [c.record([c.item("a", c.edit)], look, "one")] };
  // A direct save (above) still refuses it. A section save keeps the colour beside the mode (S0, REQUESTS 4119 (4)): nothing is lost.
  const kept = writePartEdits(partWithoutEchoes(before, disabled, rows), partLookEdits(before, disabled, rows, true), rows) as { components: Obj[] };
  expect(kept.components[0]!.look).toEqual({ [c.role]: direct(c.value, "one").changes });
  const result = writePartEdits(partWithoutEchoes(before, after, rows), partLookEdits(before, after, rows, true), rows);
  expect(result).toEqual({ components: [{ ...before.components[0], look: { [c.role]: direct(c.value, "per_bar").changes } }] });
  expect(c.save(list, direct(c.value, "per_bar"), undefined, "one")[0]).toMatchObject({
    content_json: { components: [{ look: { [c.role]: direct(c.value, "per_bar").changes }, props: { dyn: {} } }] } });
});
