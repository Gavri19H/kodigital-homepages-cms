// P01-READBACK (B1f; REQUESTS.csv file lines 1584, 2098, 2160, 2239) · a value stored under one of several fields is saved and
// shown again. One case per form: a second setting (`with`), an empty list of fields beside it, an option that writes fewer
// places than its control has. The drawing of each `with` form is dyn-look-p05-generator.test.ts; two stored forms of one
// width are dyn-look-p05-width-custom.test.ts. Expected values are the old page's: Rounded is 8 px and 16 px with a fill, a
// fill without corners of its own draws 16 px (the generator file measures both in Chromium), and a neighbour keeps its value.
import { describe, expect, it } from "vitest";
import { MAP_ROWS, assertBindingFields, type MapRow } from "../src/public/leadgen/look/map/index";
import { mergedLooks, planLookSave } from "../src/public/leadgen/look/save";
import { partLookEdits, partReadBack, partWithoutEchoes, shownField, writePartEdits } from "../src/public/leadgen/look/write-through";
import { makePart } from "./helpers/dyn-look-check7-inputs";

type Obj = Record<string, any>;
const FILL = "props.dyn.field_appearance.box_fill", CORNERS = "design_overrides.corners";
const base = (control: string) => MAP_ROWS.find(r => r.control === control)!;
const scalar = (path: string, stored: readonly string[] = []) => ({ kind: "scalar" as const, owner: "part", path, valueMap: stored.map(s => ({ option: s, stored: s })) });
const cornerRow = { ...base("part-dropdown/style/corners"), kind: "look", role: "input", look_kind: "preset", look: ["box.corners.all"], why: "",
  binding: scalar(CORNERS, ["sharp", "rounded", "pill"]),
  options: { sharp: { "box.corners.all": 0 }, rounded: { "box.corners.all": 8 }, pill: { "box.corners.all": 20 } },
  with: [{ path: FILL, any: { "input:box.corners.all": 16 }, for_options: ["rounded"] }] } as unknown as MapRow;
const fillRow = { ...base("part-dropdown/style/box-fill"), kind: "look", role: "input", look_kind: "value", look: ["box.fill.colour"], options: {}, why: "",
  binding: scalar(FILL),
  with: [{ path: CORNERS, values: { rounded: { "input:box.corners.all": 16 } }, absent: { "input:box.corners.all": 16 } }] } as unknown as MapRow;
const ROWS = [cornerRow, fillRow];

const part = (fill?: string, corners?: string): Obj => {
  const node = { ...makePart("part-dropdown", 1) } as Obj;
  delete node.look;
  node.design_overrides = corners ? { corners } : {};
  node.props = { ...node.props, dyn: fill ? { field_appearance: { box_fill: fill } } : {} };
  return { components: [node] };
};
const nodeOf = (c: unknown) => (c as Obj).components[0] as Obj;
const open = (stored: Obj) => structuredClone(partReadBack(stored, ROWS)) as Obj;
const save = (stored: Obj, sent: Obj) => writePartEdits(partWithoutEchoes(stored, sent, ROWS), partLookEdits(stored, sent, ROWS, true), ROWS);
/** The person opens the part, sets one or both controls (null clears one) and saves. */
const press = (stored: Obj, set: { fill?: string | null; corners?: string | null }) => {
  const sent = open(stored), node = nodeOf(sent);
  if (set.fill === null) delete node.props.dyn.field_appearance;
  else if (set.fill) (node.props.dyn ??= {}).field_appearance = { box_fill: set.fill };
  if (set.corners === null) delete node.design_overrides.corners;
  else if (set.corners) node.design_overrides = { ...node.design_overrides, corners: set.corners };
  return save(stored, sent);
};
const input = (c: Obj) => nodeOf(c).look?.input ?? {};
const shown = (c: Obj) => ({ fill: nodeOf(open(c)).props.dyn?.field_appearance?.box_fill, corners: nodeOf(open(c)).design_overrides?.corners });

describe("a second setting (with), saved and opened again", () => {
  it("a fill alone also rounds the box; the fill is shown again, and saving twice changes nothing", () => {
    const once = press(part(), { fill: "surface_wash" });
    expect(input(once)).toEqual({ "box.fill.colour": "surface_wash", "box.corners.all": 16 });
    expect(shown(once).fill).toBe("surface_wash");
    expect(save(once, open(once))).toEqual(once);
  });

  it("the person's own corners win: stored as an old value, and stored as a look", () => {
    expect(input(press(part(undefined, "pill"), { fill: "surface_wash" }))["box.corners.all"] ?? "pill stays in its old field").not.toBe(16);
    const pill = press(part(), { corners: "pill" });
    expect(input(pill)).toEqual({ "box.corners.all": 20 });
    const both = press(pill, { fill: "surface_wash" });
    expect(input(both)).toEqual({ "box.fill.colour": "surface_wash", "box.corners.all": 20 });
    expect(shown(both)).toEqual({ fill: "surface_wash", corners: "pill" });
  });

  it("Rounded is 16 px beside a fill and 8 px without, whether the fill is an old value or a look", () => {
    expect(input(press(part(), { corners: "rounded" }))["box.corners.all"]).toBe(8);
    expect(input(press(part("surface_wash"), { corners: "rounded" }))["box.corners.all"]).toBe(16);
    const filled = press(press(part(), { corners: "pill" }), { fill: "surface_wash" });
    const rounded = press(filled, { corners: "rounded" });
    expect(input(rounded)["box.corners.all"]).toBe(16);
    expect(shown(rounded)).toEqual({ fill: "surface_wash", corners: "rounded" });
  });

  it("another colour, and back: the corners the person chose stay", () => {
    let c = press(press(part(), { fill: "surface_wash" }), { corners: "pill" });
    for (const fill of ["accent", "surface_wash"]) {
      c = press(c, { fill });
      expect(input(c)).toEqual({ "box.fill.colour": fill, "box.corners.all": 20 });
    }
    c = press(c, { fill: null });
    expect(input(c), "the fill is cleared, the corners are not its own").toEqual({ "box.corners.all": 20 });
  });

  it("an option that takes the second setting's own value ($with)", () => {
    const row = { ...base("part-text/style/box-strength"), kind: "look", role: "body_text", look_kind: "preset", look: ["box.fill.colour"], why: "",
      binding: scalar("props.dyn.text_look.box_strength", ["solid"]), options: { solid: { "box.fill.colour": "$with" } },
      with: [{ path: "props.dyn.text_look.box_colour", any: {} }] } as unknown as MapRow;
    const read = (fill: unknown) => shownField(row, { type: "TextBlock" }, { body_text: { "box.fill.colour": fill } })?.stored;
    expect(read("accent")).toBe("solid");
    expect(read({ colour: "accent", strength: 8 }), "a tint is not Solid").toBeUndefined();
  });

  it("a sum: a direct number shows the total, a step is not guessed", () => {
    const row = (more: Obj) => ({ ...base("part-popup/style/more-placement/pull-up-over-the-part-above"), kind: "look", role: "popup", look: ["place.offset_y"], options: {}, why: "", ...more }) as unknown as MapRow;
    const looks = { popup: { "place.offset_y": -8 } };
    const pull = row({ look_kind: "preset", binding: scalar("a.pull_up", ["sm"]), options: { sm: { "place.offset_y": -8 } },
      with: [{ path: "a.y", any: { "popup:place.offset_y": "$with" }, sum: true }] });
    const nudge = row({ look_kind: "value", binding: scalar("a.y"), with: [{ path: "a.pull_up", values: { sm: { "popup:place.offset_y": -8 } }, sum: true }] });
    expect(shownField(pull, { type: "x" }, looks)).toBeUndefined();
    expect(shownField(nudge, { type: "x" }, looks)?.stored).toBe(-8);
    expect(shownField(pull, { type: "x", a: { y: 4 } }, { popup: { "place.offset_y": -4 } })?.stored, "the nudge is still an old value").toBe("sm");
  });
});

describe("an empty list of fields beside `with` (file line 2239)", () => {
  const WIDTH = "box.border.width", PATH = "button_defaults.border_width_px";
  const row = { ...base("part-defaults/buttons/exact-sizes/border-thickness"), kind: "look", role: "answer_card", look_kind: "value", look: [WIDTH], options: {}, why: "",
    binding: { kind: "scalar", owner: "theme", path: PATH, valueMap: [], fields: [] },
    with: [{ path: ["dyn.shape.border"], absent: { [`answer_card:${WIDTH}`]: "same", [`input:${WIDTH}`]: "same" } }] } as unknown as MapRow;
  const plan = (current: Obj, value: number | null, was?: number) => planLookSave({ scope: "theme", targetId: "t1", current, rows: [row], control: { id: row.control, value, was } });

  it("is accepted, and without `with` refused as before", () => {
    expect(() => assertBindingFields(row)).not.toThrow();
    for (const other of [undefined, []]) expect(() => assertBindingFields({ ...row, with: other })).toThrow(/expected a non-empty array/);
  });

  it("writes every element, is shown again, and is changed and reset as a whole", () => {
    const first = plan({}, 3), looks = mergedLooks({}, first.looks)!;
    expect(looks).toEqual({ answer_card: { [WIDTH]: 3 }, input: { [WIDTH]: 3 } });
    expect(shownField(row, {}, looks)).toMatchObject({ path: PATH, stored: 3 });
    expect(mergedLooks(looks, plan({ looks }, 5, 3).looks)).toEqual({ answer_card: { [WIDTH]: 5 }, input: { [WIDTH]: 5 } });
    expect(mergedLooks(looks, plan({ looks }, null, 3).looks)).toBeUndefined();
  });

  it("leaves an element that has a look of its own, and writes nothing where the second setting is stored", () => {
    const looks = { answer_card: { [WIDTH]: 3 }, input: { [WIDTH]: 9 } };
    expect(mergedLooks(looks, plan({ looks }, 5, 3).looks)).toEqual({ answer_card: { [WIDTH]: 5 }, input: { [WIDTH]: 9 } });
    expect(() => plan({ dyn: { shape: { border: "thin" } } }, 5)).toThrow(/Nothing to save/);
  });
});

describe("an option that writes fewer places than its control (file line 2160)", () => {
  const P = "design_overrides.size.width";
  const row = { ...base("part-email/style/width"), binding: { ...scalar(P, ["l", "full", "wide"]), fields: [
    { path: P, role: "input", key: "size.width", options: { l: "480px", full: "fill", wide: "fill" } },
    { path: P, role: "input", key: "box.corners.all", options: { l: 4, wide: 6 } }] }, look: ["size.width"], role: "input", look_kind: "preset", options: {} } as unknown as MapRow;
  const read = (look: Obj) => shownField(row, { type: "EmailField" }, { input: look }, { path: P })?.stored;
  it("is compared by what it writes; of two that fit, the one that explains more is shown", () => {
    expect(read({ "size.width": "fill" })).toBe("full");
    expect(read({ "size.width": "fill", "box.corners.all": 6 })).toBe("wide");
    expect(read({ "size.width": "480px" }), "Large also writes corners").toBeUndefined();
    expect(read({ "size.width": "12px" })).toBeUndefined();
  });
});
