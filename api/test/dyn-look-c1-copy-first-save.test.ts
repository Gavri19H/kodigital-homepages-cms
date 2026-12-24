// A duplicated part that is changed before its first save is stored as its original would be: a setting put back is gone, a removed list item
// takes its look along, and what nobody touched stays. Every mapped setting of every part, not the bar colours alone.
import { expect, it } from "vitest";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { makePart, parts as prepare } from "./helpers/dyn-look-check7-inputs";

type Obj = Record<string, any>;
ensureDynamicRegistered();
const save = (before: Obj, after: Obj, copies?: Record<string, string>): Obj =>
  writePartEdits(partWithoutEchoes(before, after, undefined, copies), partLookEdits(before, after, undefined, true, copies));
const at = (o: unknown, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], o);
/** Cleared as the Studio clears a field: the leaf, then each group it leaves empty. */
function clear(node: Obj, path: string): void {
  const keys = path.split(".");
  for (let n = keys.length; n > 0; n--) {
    const parent = keys.slice(0, n - 1).reduce<any>((o, k) => o?.[k], node);
    if (!parent || (n < keys.length && Object.keys(parent[keys[n - 1]!] ?? {}).length)) return;
    delete parent[keys[n - 1]!];
  }
}
const part = (entry: string): Obj => { const node = makePart(entry, 1) as Obj; prepare[entry]?.(node as never); return { ...node, question_id: "q_one" }; };
const copyOf = (node: Obj): Obj => ({ ...structuredClone(node), question_id: "q_two" });
const only = (content: Obj, id: string) => ({ ...content.components.find((n: Obj) => n.question_id === id), question_id: "" });

const rows = MAP_ROWS.filter((r): r is MapRow => r.kind === "look" && (r.binding.owner ?? "part") === "part" && !!r.binding.path && !r.binding.path.includes("$row") && !!r.role
  && r.binding.valueMap.length > 0 && Object.hasOwn(ADD_PART_TYPES, r.entry));

it("every mapped setting: put back in a copy before its first save, it is gone, as in the original", () => {
  const wrong: string[] = [];
  let judged = 0;
  for (const row of rows) for (const { option, stored } of row.binding.valueMap) {
    const look = row.options[String(stored)];
    if (stored === undefined || !look || !Object.keys(look).length) continue;
    const before = { components: [{ ...part(row.entry), look: { [row.role]: look } }] }, view = structuredClone(partReadBack(before)) as Obj, shown = view.components[0];
    if (at(shown, row.binding.path) === undefined) continue; // the panel doesn't show this one
    judged++;
    const untouched = save(before, { components: [shown, copyOf(shown)] }, { q_two: "q_one" });
    if (JSON.stringify(only(untouched, "q_two")) !== JSON.stringify(only(before, "q_one"))) wrong.push(`${row.control} [${option}]: an untouched copy is stored differently`);
    const back = structuredClone(shown);
    clear(back, row.binding.path);
    const one = only(save(before, { components: [back] }), "q_one"), two = only(save(before, { components: [shown, copyOf(back)] }, { q_two: "q_one" }), "q_two");
    // Made while the original's own reset was on its way: the original is stored without the look by the time the copy is saved.
    const gone = save(before, { components: [back] }), late = only(save(gone, { components: [gone.components[0], copyOf(back)] }, { q_two: "q_one" }), "q_two");
    if (JSON.stringify(late) !== JSON.stringify(one)) wrong.push(`${row.control} [${option}]: duplicated during the save, the copy keeps ${JSON.stringify(late.look)}`);
    if (JSON.stringify(two) !== JSON.stringify(one)) wrong.push(`${row.control} [${option}]: put back, the copy keeps ${JSON.stringify(two.look)}, the original ${JSON.stringify(one.look)}`);
  }
  console.log(`copied settings judged: ${judged}`);
  expect(judged).toBeGreaterThan(100);
  expect(wrong).toEqual([]);
});

const bars = (): Obj => {
  const node = part("part-bars-chart");
  node.props.bars.items = [1, 2, 3].map(n => ({ label: `Bar ${n}`, value: { num: 10 * n } }));
  const items = node.props.bars.items.map((item: Obj, i: number) => ({ ...item, ...(i !== 1 && { colour: i ? "success" : "error" }) }));
  const opened = { ...node, props: { ...node.props, bars: { ...node.props.bars, items }, dyn: { chart: { bar_colour: "per_bar" } } } };
  // Stored as a look by the product's own save.
  return (writePartEdits({ components: [opened] }, partLookEdits({ components: [node] }, { components: [opened] }, undefined, true)) as Obj).components[0];
};
it.each([["its first bar deleted", (n: Obj) => { n.props.bars.items.splice(0, 1); }], ["its first bar put back to the theme colour", (n: Obj) => { delete n.props.bars.items[0].colour; }]])(
  "a copied chart with %s stores what the original would", (_, change) => {
    const before = { components: [bars()] }, view = structuredClone(partReadBack(before)) as Obj, shown = view.components[0];
    expect(shown.props.bars.items.map((i: Obj) => i.colour)).toEqual(["error", undefined, "success"]);
    const changed = structuredClone(shown);
    change(changed);
    const want = only(save(before, { components: [changed] }), "q_one");
    expect(only(save(before, { components: [shown, copyOf(changed)] }, { q_two: "q_one" }), "q_two")).toEqual(want);
    const drawn = (partReadBack({ components: [want] }) as Obj).components[0].props.bars.items.map((i: Obj) => i.colour);
    expect(drawn[0], "the first bar has the theme colour").toBeUndefined();
  });
