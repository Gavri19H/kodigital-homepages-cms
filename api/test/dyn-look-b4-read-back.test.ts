// S2-B4 (spec-fix1 R-a; CONTRACT §6 rule 2 "Each value is stored once."): the record the editor opens shows a mapped
// control's value from the new key through its row, and a save of that view stores the record exactly as it was.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
// Class: every part- and frame-owner look row of the map files (read at run time) × one stored value of the control
// whose forward reading (project.ts oldFieldOf) is a valid look: stored as the new key only, the view shows the control
// that value; sent back unchanged → nothing to write and the stored record back byte for byte; the field left out →
// a reset (null) only when the save says it was made from the view.
import { describe, expect, it } from "vitest";
import { PART_LOOK_TYPES, lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { validateLook } from "../src/public/leadgen/look/index";
import {
  frameLookEdits, frameReadBack, frameWithoutEchoes, partLookEdits, partReadBack, partWithoutEchoes, shownField,
} from "../src/public/leadgen/look/write-through";

type Obj = Record<string, unknown>;
const SAMPLES: unknown[] = [12, 400, "12px", "own_123456", "brand_primary"];
const setPath = (o: Obj, path: string, v: unknown) => {
  const segs = path.split(".");
  let at = o;
  for (const k of segs.slice(0, -1)) at = (at[k] ??= {}) as Obj;
  at[segs.at(-1)!] = v;
  return o;
};
/** A plain node type the editor opens as the row's entry. */
const typeOf = (entry: string) => Object.keys(PART_LOOK_TYPES).find(t => !/[?:]/.test(t) && lookEntryOf(PART_LOOK_TYPES, { type: t }) === entry);
/** One stored value of the control whose look values are valid at `scope`, as the new keys it means. */
function newKeysOf(row: MapRow, type: string | undefined, scope: "part" | "funnel"): Obj | undefined {
  const path = (type && row.binding.typePaths?.[type]) || row.binding.path;
  for (const v of [...Object.keys(row.options), ...SAMPLES]) {
    const look = oldFieldOf(row, setPath({ type }, path, v))?.look;
    if (look && Object.keys(look).length && !validateLook({ [row.role]: look }, scope).length) return look;
  }
  return undefined;
}

const partRows = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "part" && r.binding.path);
const frameRows = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "frame" && r.binding.path);

describe("S2-B4 read-back: the view shows the new key and a save of it stores the record unchanged", () => {
  it("the class is not empty", () => {
    console.log(`b4_part_rows=${partRows.length} b4_frame_rows=${frameRows.length}`);
    expect(partRows.length + frameRows.length).toBeGreaterThan(0);
  });

  for (const row of partRows) {
    it(`part ${row.control}`, () => {
      const type = typeOf(row.entry);
      expect(type, `a node type for ${row.entry}`).toBeDefined();
      const look = newKeysOf(row, type, "part");
      expect(look, `a valid stored value of ${row.control}`).toBeDefined();
      const content = { components: [{ type, question_id: "q1", props: { text: "x" }, look: { [row.role]: look } }] };
      const stored = JSON.stringify(content);
      const view = partReadBack(content) as typeof content;
      const node = view.components[0]! as Obj;
      expect(shownField(row, content.components[0]! as Obj, content.components[0]!.look), "shown").toBeDefined();
      // The view shows what is stored (the forward reading of the shown field gives the stored new keys).
      for (const [k, v] of Object.entries(oldFieldOf(row, node)?.look ?? {})) expect(v).toEqual((look as Obj)[k]);
      expect(JSON.stringify(content), "the stored record is not changed").toBe(stored);
      // Sent back unchanged: no edit, and the stored record exactly.
      expect(partLookEdits(content, view, MAP_ROWS, true)).toEqual([]);
      expect(JSON.stringify(partWithoutEchoes(content, view))).toBe(stored);
      // The field left out: a reset only from the view.
      const reset = partWithoutEchoes(content, content);
      expect(reset).toBe(content);
      const edits = partLookEdits(content, content, MAP_ROWS, true).filter(e => e.row.control === row.control);
      expect(edits.map(e => e.value)).toEqual([null]);
      expect(partLookEdits(content, content, MAP_ROWS, false)).toEqual([]);
    });
  }

  for (const row of frameRows) {
    it(`frame ${row.control}`, () => {
      const look = newKeysOf(row, undefined, "funnel");
      expect(look, `a valid stored value of ${row.control}`).toBeDefined();
      const looks = { [row.role]: look };
      const frame = { template: "standard", progress: { enabled: true } };
      const stored = JSON.stringify(frame);
      const view = frameReadBack(frame, looks);
      expect(view).not.toBe(frame);
      for (const [k, v] of Object.entries(oldFieldOf(row, view)?.look ?? {})) expect(v).toEqual((looks[row.role] as Obj)[k]);
      expect(frameLookEdits(frame, view, looks)).toEqual([]);
      expect(JSON.stringify(frameWithoutEchoes(frame, structuredClone(view), looks))).toBe(stored);
      expect(JSON.stringify(frame)).toBe(stored);
    });
  }
});
