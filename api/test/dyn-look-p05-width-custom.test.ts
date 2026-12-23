// P05 W02 / P01 B1f · Width "Custom (drag the edge)" on nine field parts (REQUESTS.csv lines 2094, 2105, 2108).
// One look value, size.width, has two stored forms in the old field design_overrides.size.width: a name (s, m, l, full) or
// the exact number a drag stores, { custom_px: 344 }. S0's answer: the map takes the same destination twice only when one
// stored place lies inside the other, and the editor is shown the name when a name fits. So 344 px reads back as 344 and
// Large (480 px) as Large, not as Custom 480.
// The nine map rows land only after B1f, so this file brings them (MAP_ROWS with the width rows' own fields).
import { describe, expect, it } from "vitest";
import { MAP_ROWS, assertBindingFields, type MapRow } from "../src/public/leadgen/look/map/index";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { makePart } from "./helpers/dyn-look-check7-inputs";

type Obj = Record<string, any>;
const WIDTH = "design_overrides.size.width", CUSTOM = `${WIDTH}.custom_px`;
const ENTRIES = ["part-date", "part-email", "part-phone", "part-name", "part-address", "part-zip", "part-free-text", "part-amount", "part-car"];
const NAMED = { s: "300px", m: "384px", l: "480px", full: "fill" };
type Field = { path: string; role: string; key: string; options?: Obj };

const widthRow = (entry: string) => MAP_ROWS.find(r => r.control === `${entry}/style/width`)!;
/** The row with both stored forms. What a name writes beside the width (Date: its margins) stays with the names. */
const twoForms = (entry: string): MapRow => {
  const row = widthRow(entry), keys = [...new Set(Object.values(row.options).flatMap(o => Object.keys(o)))];
  const fields: Field[] = keys.map(key => ({ path: WIDTH, role: row.role, key,
    options: Object.fromEntries(Object.entries(row.options).filter(([, look]) => key in look).map(([name, look]) => [name, (look as Obj)[key]])) }));
  return { ...row, binding: { ...row.binding, owns: [WIDTH, CUSTOM], fields: [...fields, { path: CUSTOM, role: row.role, key: "size.width" }] } } as MapRow;
};
const ROWS = MAP_ROWS.map(r => ENTRIES.some(e => r.control === `${e}/style/width`) ? twoForms(r.entry) : r);

const content = (entry: string, width?: unknown) => {
  const node = makePart(entry, 1) as Obj;
  delete node.look;
  node.design_overrides = width === undefined ? {} : { size: { width } };
  return { components: [node] } as Obj;
};
const widthOf = (c: unknown) => (c as Obj).components[0].design_overrides?.size?.width;
/** The width in the part's look, on the element the row names (the answer list of a Car, the field of every other). */
const lookOf = (c: unknown, entry: string) => (c as Obj).components[0].look?.[widthRow(entry).role]?.["size.width"];
/** What the editor's save stores (sections-handlers.ts writeLooksThrough): `after` is the content it sends, `before` the stored one. */
const save = (before: Obj, after: Obj) => writePartEdits(partWithoutEchoes(before, after, ROWS), partLookEdits(before, after, ROWS, true), ROWS);
/** The person opens the part and picks a width. */
const pick = (stored: Obj, width: unknown) => {
  const open = structuredClone(partReadBack(stored, ROWS)) as Obj, node = open.components[0];
  node.design_overrides = { ...node.design_overrides, size: { ...node.design_overrides?.size, width } };
  return save(stored, open);
};
const shown = (stored: Obj) => widthOf(partReadBack(stored, ROWS));

describe("the map", () => {
  it.each(ENTRIES)("%s: one look value may come from a stored place and from a place inside it", entry => {
    expect(widthRow(entry).options, "the four names of today's row").toMatchObject(Object.fromEntries(Object.entries(NAMED).map(([k, v]) => [k, { "size.width": v }])));
    expect(() => assertBindingFields(twoForms(entry))).not.toThrow();
  });

  it("two places beside each other, or the same place twice, are still refused", () => {
    const row = twoForms("part-email"), last = { role: row.role, key: "size.width" };
    const with_ = (path: string) => ({ ...row, binding: { ...row.binding, owns: [WIDTH, path], fields: [...row.binding.fields!.slice(0, -1), { ...last, path }] } }) as MapRow;
    // "widths" begins with the same letters and does not lie inside "width".
    for (const path of ["layout.width", `${WIDTH}s`, `${WIDTH}s.custom_px`, WIDTH]) expect(() => assertBindingFields(with_(path)), path).toThrow(/duplicate destination/);
  });
});

describe.each(ENTRIES)("%s, width saved and opened again", entry => {
  it("344 px, dragged: the look is 344px and the editor shows 344", () => {
    assertBindingFields(twoForms(entry));
    const stored = pick(content(entry), { custom_px: 344 });
    expect(lookOf(stored, entry), "the look").toBe("344px");
    expect(widthOf(stored)?.custom_px, "stored once: the old number is given up").toBeUndefined();
    expect(shown(stored), "the editor").toEqual({ custom_px: 344 });
  });

  it.each(Object.entries(NAMED))("the name %s: the look is %s and the editor shows the name, not a number", (name, value) => {
    const stored = pick(content(entry), name);
    expect(lookOf(stored, entry), "the look").toBe(value);
    expect(shown(stored), "the editor").toBe(name);
  });

  it("opened and saved with nothing changed: Large stays Large, 344 stays 344", () => {
    for (const width of ["l", { custom_px: 344 }]) {
      const stored = pick(content(entry), width);
      expect(save(stored, structuredClone(partReadBack(stored, ROWS)) as Obj), JSON.stringify(width)).toEqual(stored);
    }
  });

  it("Large to 344 and back to Large", () => {
    const large = pick(content(entry), "l"), dragged = pick(large, { custom_px: 344 });
    expect([lookOf(dragged, entry), shown(dragged)]).toEqual(["344px", { custom_px: 344 }]);
    const back = pick(dragged, "l");
    expect([lookOf(back, entry), shown(back)]).toEqual(["480px", "l"]);
  });
});
