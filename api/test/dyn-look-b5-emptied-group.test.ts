// B5, card 007 (REQUESTS rows 2999, 3000, 3003): a setting group whose own values are cleared, while the editor also showed
// values of the part's look in it, must not stay behind empty: the part check refuses an empty group and Save is blocked.
// Expected values, from: S0, row 2999 (2): "only groups under props.dyn that the read-back filled, never the frame"; "every
// group the read-back fills (from the map, not by hand)"; "An emptied group that a person never touched stays as stored".
// P01, row 3003: never a group that came in empty from the save; the frame and every other path as before, one case each.
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { validateLook } from "../src/public/leadgen/look/index";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { oldFieldOf, rowFor } from "../src/public/leadgen/look/project";
import { groupsOfKind, PART_ENTRIES } from "../src/public/leadgen/look/save";
import { frameReadBack, frameWithoutEchoes, partReadBack, partWithoutEchoes, shownField } from "../src/public/leadgen/look/write-through";

type Obj = Record<string, unknown>;
const SAMPLES: unknown[] = [12, 400, "12px", "own_123456", "brand_primary"];
const setPath = (o: Obj, path: string, v: unknown) => {
  const segs = path.split(".");
  let at = o;
  for (const [i, k] of segs.slice(0, -1).entries()) {
    at = (at[k] ??= /^\d+$/.test(segs[i + 1]!) ? [] : {}) as Obj;
  }
  at[segs.at(-1)!] = v;
  return o;
};
function nodeOf(entry: string) {
  for (const [key, mapped] of Object.entries(PART_ENTRIES)) {
    if (mapped !== entry) continue;
    const [base, path] = key.split("?");
    const [type, kind] = base!.split(":");
    const node: { type: string; props?: Obj } = { type: type! };
    if (kind) node.props = { kind };
    for (const clause of path?.split("&") ?? []) {
      if (clause.startsWith("!")) continue;
      const [field, value] = clause.split("=");
      setPath(node, field!, value === "false" ? false : value === "true" ? true : value ?? (/^props\.dyn\.\w+$/.test(field!) ? {} : true));
    }
    if (lookEntryOf(PART_ENTRIES, node) === entry) return node;
  }
  throw new Error(`No matching node for ${entry}`);
}
function oneValuePreset(row: MapRow): boolean {
  if (row.look_kind !== "preset") return false;
  const options = Object.values(row.options);
  return options.length > 0 && options.every(look => isDeepStrictEqual(look, options[0]));
}
/** One stored value of the control whose look values are valid at `scope`, as the new keys it means. */
function newKeysOf(row: MapRow, node: Obj = {}, scope: "part" | "funnel"): Obj | undefined {
  const path = (typeof node.type === "string" && row.binding.typePaths?.[node.type]) || row.binding.path;
  const keys = Object.keys(row.options);
  const options = keys.length ? keys : row.binding.valueMap.map(v => v.stored);
  const samples = row.factor === 1000 ? [0.2, ...SAMPLES] : SAMPLES;
  for (const v of oneValuePreset(row) ? options : [...options, ...samples]) {
    const look = oldFieldOf(row, setPath(structuredClone(node), path, v))?.look;
    if (look && Object.keys(look).length && !validateLook({ [row.role]: look }, scope).length) return look;
  }
  return undefined;
}


const get = (o: unknown, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], o);
const looks = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.path);
const pathOf = (row: MapRow, node: Obj) => row.binding.typePaths?.[node.type as string] || row.binding.path!;
const inGroup = looks.filter(r => r.binding.owner === "part" && /^props\.dyn\.[^.]+\../.test(pathOf(r, nodeOf(r.entry))));

/** A stored part with `own` in the row's group, and the value of the row in its look only. */
function opened(control: MapRow, own: Obj) {
  // The look stands on the element this part draws: a Text part without a kind is a heading (rowFor, S0 row 3324).
  const node: Obj = { ...nodeOf(control.entry), question_id: "q1" }, row = rowFor(control, node), path = pathOf(row, node), group = path.slice(0, path.lastIndexOf("."));
  const look = newKeysOf(row, node, "part");
  expect(look, `a valid stored value of ${row.control}`).toBeDefined();
  setPath(node, group, own);
  node.look = { [row.role]: look };
  const before = { components: [node] };
  expect(shownField(row, node, node.look), "the editor shows it").toBeDefined();
  return { before, group, leaf: path.split(".").at(-1)!, view: structuredClone(partReadBack(before)) as { components: Obj[] } };
}

describe("every group the read-back fills", () => {
  it("the class is not empty", () => {
    console.log("b5 rows", inGroup.length, "groups", new Set(inGroup.map(r => pathOf(r, nodeOf(r.entry)).split(".")[2])).size);
    expect(inGroup.length).toBeGreaterThan(0);
  });
  for (const row of inGroup) it(row.control, () => {
    // Its own value cleared, the shown one sent back: the group goes, everything else as stored.
    const { before, group, view } = opened(row, { b5_own: 67 });
    expect(JSON.stringify(partWithoutEchoes(before, structuredClone(view))), "nothing touched").toBe(JSON.stringify(before));
    delete get(view.components[0], group).b5_own;
    const out = partWithoutEchoes(before, view) as typeof view, expected = structuredClone(before);
    // The group that makes the part its kind stays, emptied (save.ts groupsOfKind; S0-0046, P01's word C-0039).
    if (groupsOfKind(before.components[0]!).includes(group)) delete get(expected.components[0], group).b5_own;
    else delete get(expected.components[0], group.slice(0, group.lastIndexOf(".")))[group.split(".").at(-1)!];
    expect(out).toEqual(expected);
    // Stored empty and not touched: as stored.
    const empty = opened(row, {});
    expect(JSON.stringify(partWithoutEchoes(empty.before, empty.view))).toBe(JSON.stringify(empty.before));
    // Came in empty from the save: this function took nothing out of it, so it leaves it.
    const sent = opened(row, { b5_own: 67 });
    setPath(sent.view.components[0]!, sent.group, {});
    expect(get((partWithoutEchoes(sent.before, sent.view) as typeof view).components[0], sent.group)).toEqual({});
  });
});

// Settings without one fixed path, as Choice > Look: each option names its own path (found in w1-tests-3's review).
const byOption = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "part" && !r.binding.path).flatMap(row => Object.entries(row.options).flatMap(([option, look]) => {
  const node: Obj = { ...nodeOf(row.entry), question_id: "q1", look: { [row.role]: look } }, path = shownField(row, node, node.look)?.path;
  return path && /^props\.dyn\.[^.]+\../.test(path) ? [{ name: `${row.control}: ${option}`, node, group: path.slice(0, path.lastIndexOf(".")) }] : [];
}));
describe("every group filled by a setting whose options name the path", () => {
  it("Choice > Look is among them", () => {
    console.log("b5 options", byOption.length);
    expect(byOption.some(o => o.name.startsWith("part-choice/style/look: ") && o.group === "props.dyn.choice_look")).toBe(true);
  });
  for (const { name, node, group } of byOption) it(name, () => {
    const with_ = (own: Obj) => { const before = { components: [setPath(structuredClone(node), group, own)] }; return { before, view: structuredClone(partReadBack(before)) as { components: Obj[] } }; };
    const { before, view } = with_({ b5_own: 67 });
    expect(JSON.stringify(partWithoutEchoes(before, structuredClone(view))), "nothing touched").toBe(JSON.stringify(before));
    delete get(view.components[0], group).b5_own;
    expect(get((partWithoutEchoes(before, view) as typeof view).components[0], group), "cleared").toBeUndefined();
    const empty = with_({});
    expect(JSON.stringify(partWithoutEchoes(empty.before, empty.view)), "stored empty").toBe(JSON.stringify(empty.before));
  });
});

it("a group outside props.dyn stays, as before", () => {
  const row = looks.find(r => r.binding.owner === "part" && /^design_overrides\.[^.]+$/.test(pathOf(r, nodeOf(r.entry))) && newKeysOf(r, nodeOf(r.entry), "part"))!;
  const { before, group, view } = opened(row, { b5_own: 67 });
  delete get(view.components[0], group).b5_own;
  expect(get((partWithoutEchoes(before, view) as typeof view).components[0], group)).toEqual({});
});

it("the frame stays, as before", () => {
  const row = looks.find(r => r.binding.owner === "frame" && r.binding.path!.split(".").length === 2 && newKeysOf(r, undefined, "funnel"))!;
  const [group, leaf] = row.binding.path!.split(".") as [string, string], own = { [row.role]: newKeysOf(row, undefined, "funnel") };
  const frame: Obj = { [group]: { b5_own: 67 } }, view = structuredClone(frameReadBack(frame, own));
  expect(get(view, `${group}.${leaf}`), "the editor shows it").toBeDefined();
  delete (view[group] as Obj).b5_own;
  expect(frameWithoutEchoes(frame, view, own)).toEqual({ [group]: {} });
});
