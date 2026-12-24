// A duplicated part that is changed before its first save is stored as its original would be: a setting put back is gone, a removed list item
// takes its look along, and what nobody touched stays. Every mapped setting of every part, not the bar colours alone.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits, type PartCopies } from "../src/public/leadgen/look/write-through";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { valuesOf } from "./helpers/dyn-look-p05-asold";
import { makePart, parts as prepare } from "./helpers/dyn-look-check7-inputs";

type Obj = Record<string, any>;
ensureDynamicRegistered();
const save = (before: Obj, after: Obj, copies?: PartCopies): Obj =>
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
const copyOf = (node: Obj, id = "q_two"): Obj => ({ ...structuredClone(node), question_id: id });
/** What the Studio sends with a copy: the part it was made from and the look that had then. */
const made = (node: Obj, id = "q_two") => ({ [id]: { from: String(node.question_id), look: node.look } });
/** Keys in one order; an empty group stays: the save check refuses some of them. */
const ordered = (v: unknown): any => Array.isArray(v) ? v.map(ordered) : v && typeof v === "object"
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ordered(x)] as const).sort(([p], [q]) => p < q ? -1 : 1)) : v;
/** Where two records differ, for a red line a person can read. */
const apart = (a: any, b: any, path = ""): string[] => JSON.stringify(a) === JSON.stringify(b) ? [] : a && b && typeof a === "object" && typeof b === "object"
  ? [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => apart(a[k], b[k], path ? `${path}.${k}` : k)) : [`${path}: the copy ${JSON.stringify(a)}, the original ${JSON.stringify(b)}`];
const only = (content: Obj, id: string): Obj => ordered({ ...content.components.find((n: Obj) => n.question_id === id), question_id: "" });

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
    const untouched = save(before, { components: [shown, copyOf(shown)] }, made(shown));
    const bytes = (c: Obj, id: string) => JSON.stringify({ ...c.components.find((n: Obj) => n.question_id === id), question_id: "" });
    if (bytes(untouched, "q_two") !== bytes(before, "q_one")) wrong.push(`${row.control} [${option}]: an untouched copy is stored as ${bytes(untouched, "q_two")}, the original as ${bytes(before, "q_one")}`);
    const back = structuredClone(shown);
    clear(back, row.binding.path);
    const one = only(save(before, { components: [back] }), "q_one"), two = only(save(before, { components: [shown, copyOf(back)] }, made(shown)), "q_two");
    // Made while the original's own reset was on its way: the original is stored without the look by the time the copy is saved.
    const gone = save(before, { components: [back] }), late = only(save(gone, { components: [gone.components[0], copyOf(back)] }, made(shown)), "q_two");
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
    expect(only(save(before, { components: [shown, copyOf(changed)] }, made(shown)), "q_two")).toEqual(want);
    const drawn = (partReadBack({ components: [want] }) as Obj).components[0].props.bars.items.map((i: Obj) => i.colour);
    expect(drawn[0], "the first bar has the theme colour").toBeUndefined();
  });

/** The reader's cases: the part a copy was made from is saved otherwise, or gone, by the time the copy is saved. */
const view = (content: Obj): Obj => structuredClone(partReadBack(content)) as Obj;
const colour = (content: Obj, id: string) => at(view(content).components.find((n: Obj) => n.question_id === id), COLOUR.binding.path);
const COLOUR = rows.find(r => r.control === "part-text/style/alignment") ?? rows.find(r => r.binding.valueMap.length > 2)!;
const [first, second] = COLOUR.binding.valueMap.filter(v => v.stored !== undefined && Object.keys(COLOUR.options[String(v.stored)] ?? {}).length).map(v => v.stored);
const set = (node: Obj, value: unknown): Obj => { const out = structuredClone(node), keys = COLOUR.binding.path.split("."), leaf = keys.pop()!; keys.reduce<any>((o, k) => o[k] ??= {}, out)[leaf] = value; return out; };
const reset = (node: Obj): Obj => { const out = structuredClone(node); clear(out, COLOUR.binding.path); return out; };
const plain = (): Obj => part(COLOUR.entry), one = (content: Obj, id = "q_one"): Obj => view(content).components.find((n: Obj) => n.question_id === id);

it("1: the original gets its value in a save, the copy made during that save keeps it", () => {
  const before = { components: [plain()] }, edited = set(one(before), first), copy = copyOf(edited), saved = save(before, { components: [edited] });
  expect(colour(save(saved, { components: [one(saved), copy] }, made(edited)), "q_two")).toBe(first);
});
it("2: the original keeps another look, the copy's value put back is gone", () => {
  const other = rows.find(r => r.entry === COLOUR.entry && r.control !== COLOUR.control && r.role === COLOUR.role && r.binding.valueMap.some(v => Object.keys(r.options[String(v.stored)] ?? {}).length)
    && !r.look.some(k => COLOUR.look.includes(k)))!, value = other.binding.valueMap.find(v => Object.keys(other.options[String(v.stored)] ?? {}).length)!.stored;
  const both = set(plain(), first); other.binding.path.split(".").reduce<any>((o, k, i, l) => i === l.length - 1 ? (o[k] = value) : (o[k] ??= {}), both);
  const stored = save({ components: [plain()] }, { components: [both] }), shown = one(stored), back = reset(shown), copy = copyOf(back), saved = save(stored, { components: [back] });
  expect(at(one(saved), other.binding.path), "the original keeps the other").toBe(value);
  const end = save(saved, { components: [one(saved), copy] }, made(shown));
  expect(colour(end, "q_two")).toBeUndefined();
  expect(at(one(end, "q_two"), other.binding.path)).toBe(value);
});
it("3a: a copy of a stored copy, put back", () => {
  const a = plain(), b = { ...save({ components: [copyOf(a)] }, { components: [set(copyOf(a), first)] }).components[0] }, stored = { components: [a, b] }, shown = one(stored, "q_two");
  expect(colour(save(stored, { components: [a, shown, copyOf(reset(shown), "q_three")] }, made(shown, "q_three")), "q_three")).toBeUndefined();
});
it("3b: a value set in the stored copy and copied on before it is saved", () => {
  const a = save({ components: [plain()] }, { components: [set(plain(), first)] }).components[0], b = copyOf(plain()), stored = { components: [a, b] }, edited = set(b, first);
  const end = save(stored, { components: [one(stored), edited, copyOf(edited, "q_three")] }, made(edited, "q_three"));
  expect([colour(end, "q_two"), colour(end, "q_three")]).toEqual([first, first]);
});
it("3c: the original is deleted before the copy is saved", () => {
  const stored = save({ components: [plain()] }, { components: [set(plain(), first)] }), shown = one(stored);
  expect(colour(save({ components: [] }, { components: [copyOf(reset(shown))] }, made(shown)), "q_two")).toBeUndefined();
  expect(colour(save({ components: [] }, { components: [copyOf(set(shown, second))] }, made(shown)), "q_two")).toBe(second);
});
it("3d: the copy has more bars than the part it was made from has now", () => {
  const stored = bars(), shown = one({ components: [stored] }), fewer = structuredClone(shown), changed = structuredClone(shown);
  fewer.props.bars.items.splice(1); changed.props.bars.items.splice(2, 1);
  const saved = save({ components: [stored] }, { components: [fewer] }), copy = save(saved, { components: [one(saved), copyOf(changed)] }, made(shown)).components[1];
  expect(copy.look.chart_drawing["box.bar_colour"].items).toEqual({ 0: "error" });
});

it("neighbours: one setting put back in the copy leaves every other stored setting of the part as it is", () => {
  const wrong: string[] = [];
  let judged = 0;
  for (const entry of new Set(rows.map(r => r.entry))) {
    // Every setting of the part that can stand beside the others, stored at once as the product's save stores it.
    let content: Obj = { components: [part(entry)] };
    for (const row of rows.filter(r => r.entry === entry)) {
      const value = row.binding.valueMap.find(v => Object.keys(row.options[String(v.stored)] ?? {}).length)?.stored, node = structuredClone(one(content)), keys = row.binding.path.split("."), leaf = keys.pop()!;
      if (value === undefined) continue;
      keys.reduce<any>((o, k) => o[k] ??= {}, node)[leaf] = value;
      content = save(content, { components: [node] });
    }
    const shown = one(content);
    for (const row of rows.filter(r => r.entry === entry)) {
      if (at(shown, row.binding.path) === undefined) continue;
      judged++;
      const back = structuredClone(shown);
      clear(back, row.binding.path);
      const original = only(save(content, { components: [back] }), "q_one"), copy = only(save(content, { components: [shown, copyOf(back)] }, made(shown)), "q_two");
      if (JSON.stringify(copy) !== JSON.stringify(original)) wrong.push(`${row.control}: ${apart(copy, original).join("; ")}`);
    }
  }
  console.log(`settings put back beside their neighbours: ${judged}`);
  expect(judged).toBeGreaterThan(100);
  expect(wrong).toEqual([]);
});

/** Every setting of the map a part stores, with its choices, free numbers, texts and colours: what each choice writes, as the editor saved it. */
const CAPTURED = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-oldside.json", import.meta.url), "utf8"));
type Way = { path: string; value: unknown }[];
const waysOf = (row: MapRow): Way[] => {
  const values = valuesOf(row, CAPTURED);
  return typeof values === "string" ? [] : values.map(v => v.writes).filter(w => w.length > 0 && w.every(x => x.owner === "part" && !x.path.includes("$row")) && w.some(x => x.value !== null));
};
const groupOf = (path: string) => path.split(".").slice(0, -1).join(".");
function write(node: Obj, way: Way): Obj {
  const out = structuredClone(node);
  for (const { path, value } of way) if (value === null) clear(out, path); else { const keys = path.split("."), leaf = keys.pop()!; keys.reduce<any>((o, k) => o[k] ??= {}, out)[leaf] = structuredClone(value); }
  return out;
}
/** Only the leaf goes, its group stays though empty: some panels leave it so. */
const leafOnly = (node: Obj, path: string): Obj => { const out = structuredClone(node), keys = path.split("."), leaf = keys.pop()!, home = keys.reduce<any>((o, k) => o?.[k], out); if (home) delete home[leaf]; return out; };

it("every setting beside every other of its group, one in its old field, one as a look: the same change ends in the copy as in the original, byte for byte", () => {
  const all = MAP_ROWS.filter(r => (r.binding.owner ?? "part") === "part" && Object.hasOwn(ADD_PART_TYPES, r.entry)).map(row => ({ row, ways: waysOf(row) })).filter(x => x.ways.length);
  const wrong: string[] = [], old = new Set<string>(), groups = new Set<string>(), kinds = new Set<string>();
  let pairs = 0, changes = 0;
  const bytes = (content: Obj, id: string) => JSON.stringify({ ...content.components.find((n: Obj) => n.question_id === id), question_id: "" });
  for (const a of all) for (const b of all) {
    if (a.row.entry !== b.row.entry || a.row.control === b.row.control || b.row.kind !== "look") continue;
    const [wa, wb] = [a.ways[0]!, b.ways.find(w => !w.some(x => a.ways[0]!.some(y => y.path === x.path)))];
    if (!wb || !wa.some(x => wb.some(y => groupOf(x.path) === groupOf(y.path)))) continue;
    // Once as Studio adds the part, once with nothing else in the group: then a cleared setting leaves it empty.
    for (const lean of [false, true]) {
    const bare = part(a.row.entry);
    if (lean) for (const { path } of wa) { const keys = groupOf(path).split("."), leaf = keys.pop()!, home = keys.reduce<any>((o, k) => o?.[k], bare); if (keys.length > 1 && home?.[leaf]) home[leaf] = {}; }
    const field = write(bare, wa), stored = save({ components: [field] }, { components: [write(field, wb)] });
    if (!stored.components[0].look) continue; // B isn't stored as a look on this part
    pairs++; old.add(a.row.control); wa.forEach(x => groups.add(groupOf(x.path))); kinds.add(typeof wa.find(x => x.value !== null)!.value);
    const shown = one(stored), all = [...wa, ...wb].filter(x => x.value !== null).map(x => x.path);
    const to: [string, Obj][] = [["untouched", shown], ...all.flatMap((path): [string, Obj][] => { const gone = structuredClone(shown); clear(gone, path); return [[`${path} cleared`, gone], [`${path} cleared, its group left`, leafOnly(shown, path)]]; }),
      ...[a, b].flatMap(({ ways }): [string, Obj][] => ways[1] ? [[`another value for ${ways[1].map(x => x.path).join()}`, write(shown, ways[1])]] : [])];
    for (const [change, node] of to) {
      changes++;
      const original = bytes(save(stored, { components: [node] }), "q_one"), copy = bytes(save(stored, { components: [shown, copyOf(node)] }, made(shown)), "q_two");
      if (copy !== original) wrong.push(`${a.row.control} beside ${b.row.control}${lean ? " alone" : ""}, ${change}: ${apart(JSON.parse(copy), JSON.parse(original)).join("; ") || "another order"}`);
    }
    }
  }
  console.log(`pairs ${pairs}, changes ${changes}, settings in their old field ${old.size}, groups ${groups.size}: ${[...groups].join(", ")}; values ${[...kinds].join(", ")}`);
  expect(groups).toContain("props.dyn.choice_look");
  expect(groups, "the group that makes a text an icon list").toContain("props.dyn.icon_list");
  expect([...kinds].sort()).toEqual(expect.arrayContaining(["number", "string"]));
  expect(wrong).toEqual([]);
}, 120_000);
