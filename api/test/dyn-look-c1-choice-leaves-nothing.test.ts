// C1 · A choice that writes fewer values than the one before it leaves none of that one's behind, and takes no value that was set by hand.
import { expect, it } from "vitest";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

type Obj = Record<string, any>;
const nodeOf = (entry: string): Obj => { const [key] = Object.entries(PART_ENTRIES).find(([k, v]) => v === entry && !k.includes("?")) ?? Object.entries(PART_ENTRIES).find(([, v]) => v === entry)!;
  const [type, terms] = key.split("?"), node: Obj = { type, question_id: "q" };
  for (const term of terms?.split("&") ?? []) if (!term.startsWith("!")) { const [path, value] = term.split("="); put(node, path!, value === undefined ? {} : value === "false" ? false : value === "true" ? true : value); }
  return node; };
function put(node: Obj, path: string, value: unknown) { const segs = path.split("."), leaf = segs.pop()!; segs.reduce((o: Obj, k) => o[k] ??= {}, node)[leaf] = value; }
/** The setting's own field set to a choice, saved by the Studio over what is stored. */
function pick(node: Obj, row: MapRow, stored: unknown): Obj {
  const before = { components: [node] }, view = structuredClone(partReadBack(before)) as { components: Obj[] };
  put(view.components[0]!, row.binding.path!, stored);
  return (writePartEdits(partWithoutEchoes(before, view), partLookEdits(before, view, undefined, true)) as { components: Obj[] }).components[0]!;
}
const ROWS = MAP_ROWS.filter(r => r.kind === "look" && r.look_kind === "preset" && r.binding.owner === "part" && r.binding.kind === "scalar" && r.binding.path && !r.binding.fields
  && new Set(Object.values(r.options).map(o => Object.keys(o).sort().join())).size > 1);

it("there are such settings", () => expect(ROWS.map(r => r.control)).toEqual(expect.arrayContaining(["part-plan-cards/style/columns-on-desktop", "part-card/style/background"])));
it.each(ROWS.map(r => [r.control, r] as const))("%s: every choice after every other stores what it stores on an untouched part", (_control, row) => {
  const values = row.binding.valueMap.map(v => v.stored).filter(v => Object.keys(row.options[typeof v === "string" ? v : JSON.stringify(v)] ?? {}).length);
  for (const a of values) for (const b of values) if (a !== b) {
    const alone = pick(nodeOf(row.entry), row, b).look?.[row.role], after = pick(pick(nodeOf(row.entry), row, a), row, b).look?.[row.role];
    expect(after, `${a}, then ${b}`).toEqual(alone);
  }
});
it("a border colour set by hand stays when the card's background changes", () => {
  const row = MAP_ROWS.find(r => r.control === "part-card/style/background")!, [name, option] = Object.entries(row.options).find(([, o]) => "box.border.colour" in o)!;
  const node = { ...nodeOf("part-card"), look: { [row.role]: { ...option, "box.border.colour": "#123456" } } }, other = row.binding.valueMap.map(v => v.stored).find(v => v !== name && row.options[String(v)])!;
  expect(pick(node, row, other).look[row.role]["box.border.colour"]).toBe("#123456");
});
