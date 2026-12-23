// P05 W02 · The Free text box (U181 Box fill, U182 Box corner radius): the two controls are looks of the input, as they are on
// Email. Until families/p05-fields.json names them the rows have no kind, so a save keeps the old field and no look is stored.
// Read here from the product's own map, through the save of sections-handlers.ts writeLooksThrough. That the box is drawn as
// its old field drew it is the row's own proof (dyn-look-p05-asold.test.ts).
import { describe, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { makePart } from "./helpers/dyn-look-check7-inputs";

type Obj = Record<string, any>;
const content = (): Obj => {
  const node = makePart("part-free-text", 1) as Obj;
  delete node.look;
  node.props = { ...node.props, dyn: { ...node.props?.dyn, field_appearance: {} } };
  return { components: [node] };
};
const box = (c: unknown) => (c as Obj).components[0].props.dyn?.field_appearance ?? {};
const input = (c: unknown) => (c as Obj).components[0].look?.input ?? {};
const save = (before: Obj, after: Obj) => writePartEdits(partWithoutEchoes(before, after), partLookEdits(before, after, MAP_ROWS, true));
/** The person opens the part, sets the control (null: puts it back to its default) and saves. */
const set = (stored: Obj, field: string, value: unknown) => {
  const open = structuredClone(partReadBack(stored)) as Obj, dyn = (open.components[0].props.dyn ??= {}), old = (dyn.field_appearance ??= {});
  if (value === null) delete old[field]; else old[field] = value;
  return save(stored, open);
};

describe.each([
  ["part-free-text/style/box-fill", "box_fill", "box.fill.colour", [["accent", "accent"], ["own_12ab34", "#12ab34"]]],
  ["part-free-text/style/box-corner-radius", "box_radius", "box.corners.all", [[0, 0], [18, 18]]],
] as [string, string, string, [unknown, unknown][]][])("%s", (control, field, key, values) => {
  it("is a look of the input", () => {
    const row = MAP_ROWS.find(r => r.control === control)!;
    expect({ kind: row.kind, look_kind: row.look_kind, role: row.role, look: row.look }).toEqual({ kind: "look", look_kind: "value", role: "input", look: [key] });
  });

  it.each(values)("%s is written to the look and read back from it", (value, look) => {
    const stored = set(content(), field, value);
    expect(input(stored), "the look").toEqual({ [key]: look });
    expect(box(stored)[field], "stored once: the old field is given up").toBeUndefined();
    expect(box(partReadBack(stored))[field], "the editor").toBe(value);
    expect(save(stored, structuredClone(partReadBack(stored)) as Obj), "saved again with nothing changed").toEqual(stored);
    expect(input(set(stored, field, null)), "put back to the theme").toEqual({});
  });
});
