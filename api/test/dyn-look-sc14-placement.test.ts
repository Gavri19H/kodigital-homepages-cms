import { expect, it } from "vitest";
import { bindingCensus } from "../scripts/dyn-look/binding-census";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { NUDGE_ACTION, REMOVE_FROM_ROW_ACTION, SIDE_BY_SIDE_ACTION } from "../src/admin/leadgen/inspector/spec/std/M03";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { validateSectionContent, type LeadgenComponentNode as Node } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, renderSectionComponentsVisible } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

const controls = bindingCensus([]).controls, key = "place.row", yes = "with_next", keep = "with_next_keep";
const actions = [...controls.values()].filter(c => c.binding?.kind === "action");
const rows = actions.flatMap((c): MapRow[] => {
  const proof = bindingEvidence(c, controls);
  if (proof?.binding.kind !== "action") return [];
  const remove = proof.binding.action === REMOVE_FROM_ROW_ACTION, axes = proof.binding.action === NUDGE_ACTION;
  const look = axes ? ["place.offset_x", "place.offset_y"] : [key];
  const fields = axes ? proof.paths.map((path, i) => ({ path, role: "slot", key: look[i]! })) : undefined;
  return [{ ...c.row!, desktop: false, kind: "look", role: "slot", look, why: "", look_kind: remove ? "preset" : "value",
    options: remove ? { own: { [key]: "own" } } : {}, binding: { kind: "action", owner: proof.owner,
      path: "", valueMap: [], owns: proof.paths, ...(fields && { fields }) } }];
});
const part = (question_id: string, row?: string): Node => ({ type: "FreeTextQuestion", question_id, internal_field: question_id,
  ...(row && { layout: { row } }) });
const legacy = (count: number) => Array.from({ length: count }, (_, i) => part("q" + i, "row_0"));
const choices = (nodes: Node[]) => nodes.map(n => n.look?.slot?.[key]);
const clean = (nodes: Node[]) => nodes.every(n => n.layout?.row === undefined && n.layout?.mobile === undefined);
function patch(components: Node[], nodePath: number[], value: string | null, row?: MapRow, path?: string) {
  const current = { nodePath, section: { content_json: { components }, revision: "rev" } };
  const edit = row ? { control: { id: row.control, value, path } } : { role: "slot", changes: { [key]: value } };
  const requests = lookSaveRequests(planLookSave({ scope: "part", targetId: "s", current, rows, ...edit }));
  expect(requests).toMatchObject([{ method: "PATCH", url: "/api/admin/leadgen/sections/s", headers: { "If-Match": "rev" } }]);
  return (requests[0]!.body as { content_json: { components: Node[] } }).content_json.components;
}
const open = (components: Node[]) => (partReadBack({ components }, rows) as { components: Node[] }).components;
function save(before: Node[], after: Node[], count = 1, map: readonly MapRow[] = rows) {
  const edits = partLookEdits({ components: before }, { components: after }, map, true);
  expect(edits).toHaveLength(count);
  return writePartEdits(partWithoutEchoes({ components: before }, { components: after }, map), edits, map).components as Node[];
}

it("round-trips only the proved inspector writers, including the button and each signed axis", () => {
  expect(actions).toHaveLength(153);
  const counts = new Map<string, number>();
  for (const row of rows) {
    const binding = bindingEvidence(row)!.binding;
    if (binding.kind !== "action") throw new Error(row.control);
    counts.set(binding.action, (counts.get(binding.action) ?? 0) + 1);
    expect(bindingProblems(row)).toEqual([]);
    const { type, defaultProps: props, childTypes } = ADD_PART_TYPES[row.entry]!;
    const node = { ...part("a"), type, props, children: childTypes?.map(type => ({ type })) } as Node;
    if (binding.action === NUDGE_ACTION) {
      const saved = save([node], [{ ...node, layout: { nudge_x: -12, nudge_y: 4 } }], 2);
      expect(saved[0]!.look?.slot).toEqual({ "place.offset_x": -12, "place.offset_y": 4 });
      expect(open(saved)[0]!.layout).toMatchObject({ nudge_x: -12, nudge_y: 4 });
      expect(save(saved, saved, 2)[0]!.look).toBeUndefined();
    } else {
      const value = binding.action === REMOVE_FROM_ROW_ACTION ? "own" : keep;
      const saved = patch([{ ...node, layout: { row: "r" } }, part("b", "r")], [0], value, row);
      expect(choices(saved)).toEqual([value, undefined]);
      expect(clean(saved)).toBe(true);
      expect(save(saved, open(saved), 0)).toEqual(saved);
    }
  }
  expect(Object.fromEntries(counts)).toEqual({ [NUDGE_ACTION]: 55, [SIDE_BY_SIDE_ACTION]: 52, [REMOVE_FROM_ROW_ACTION]: 14 });
});

it("round-trips both signed desktop nudges for the real part-text row", () => {
  const { type, defaultProps: props } = ADD_PART_TYPES["part-text"]!;
  const node = { ...part("a"), type, props } as Node;
  const saved = save([node], [{ ...node, layout: { nudge_x: -12, nudge_y: 4 } }], 2, MAP_ROWS);
  expect(saved[0]!.look?.slot).toEqual({ "place.offset_x@desktop": -12, "place.offset_y@desktop": 4 });
  const view = partReadBack({ components: saved }, MAP_ROWS) as { components: Node[] };
  expect(view.components[0]!.layout).toMatchObject({ nudge_x: -12, nudge_y: 4 });
  expect(save(saved, saved, 2, MAP_ROWS)[0]!.look).toBeUndefined();
});

it("migrates every member, renders identical markup and drops only the editor identifiers", () => {
  for (const n of [2, 3]) for (const value of [yes, keep]) {
    const old = legacy(n), design = getFunnelDesign();
    Object.assign(old[0]!.layout!, { width: "m", nudge_x: -7, nudge_y: 3 });
    if (value === keep) old[n - 1]!.layout!.mobile = "keep";
    const saved = patch(old, [n - 2], value), view = open(saved);
    expect(choices(saved)).toEqual(old.map((_, i) => i < n - 1 ? value : undefined));
    expect(clean(saved)).toBe(true);
    expect(clean([saved[0]!, ...old.slice(1)])).toBe(false);
    expect(validateSectionContent({ components: saved }).errors).toEqual([]);
    expect(view[0]!.layout!.row).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect([yes, keep, "own"]).not.toContain(view[0]!.layout!.row);
    for (const node of view) expect([node.layout?.row, node.layout?.mobile]).toEqual([view[0]!.layout!.row, value === keep ? "keep" : undefined]);
    expect(JSON.stringify(save(saved, view, 0))).toBe(JSON.stringify(saved));
    const visible = new Set(old.map(n => n.question_id));
    const draw = (nodes: Node[]) => [renderSectionComponents(nodes, design), renderSectionComponentsVisible(nodes, design, visible)];
    expect(draw(saved)).toEqual(draw(old));
    expect(markupRecord(saved[0], saved[0]!.look, rows)).toBe(saved[0]);
  }
});

it("joins, extends and changes phones once while generic legacy writes stay unchanged", () => {
  const raw = legacy(3), bare = raw.map(n => part(n.question_id));
  expect(partLookEdits({ components: bare }, { components: raw }, rows)).toEqual([]);
  const pair = save(bare, [raw[0]!, raw[1]!, bare[2]!]), view = open(pair);
  for (const node of view) node.layout = { row: view[0]!.layout!.row, mobile: "keep" };
  const triple = save(pair, view), reopened = open(triple);
  expect(choices(triple)).toEqual([keep, keep, undefined]);
  for (const node of reopened) delete node.layout!.mobile;
  expect(choices(save(triple, reopened))).toEqual([yes, yes, undefined]);
});

it("removes the middle, clears incoming joins and splits at either edge without losing keep", () => {
  const triple = patch(legacy(3), [1], keep), draft = open(triple);
  delete draft[1]!.layout;
  const saved = save(triple, draft);
  expect([clean(saved), choices(saved)]).toEqual([true, [undefined, "own", undefined]]);
  expect(choices(patch(triple, [2], "own"))).toEqual([keep, undefined, "own"]);
  expect(choices(patch(triple, [0], null))).toEqual([undefined, keep, undefined]);
  expect(choices(patch(triple, [1], null))).toEqual([keep, undefined, undefined]);
  expect(choices(patch(saved, [1], null))).toEqual([undefined, undefined, undefined]);
});

it("keeps the same id in another list, adjacent runs, order and other looks byte-identical", () => {
  const outside = [part("x", "row_0"), part("y", "row_0")], children = [...legacy(2), part("c")];
  children[1]!.look = { slot: { "place.order": "after", "place.offset_x": -12 } };
  const saved = patch([...outside, { type: "Stack", question_id: "p", children }], [2, 1], keep);
  expect(JSON.stringify(saved.slice(0, 2))).toBe(JSON.stringify(outside));
  expect(saved[2]!.children).toEqual(children.map((n, i) => i === 2 ? n :
    { ...n, layout: {}, look: { slot: { ...n.look?.slot, [key]: keep } } }));
});

it("refuses a dangling join and a fourth member before issuing a PATCH", () => {
  expect(() => patch(legacy(2), [1], yes)).toThrow(/below/);
  expect(() => patch([...legacy(3), part("d")], [2], keep)).toThrow(/three/);
  expect(() => patch([part("a"), ...legacy(3)], [0], yes)).toThrow(/three/);
});

// Use the live mappings, including parts with no membership writer.
const read = (components: Node[]) => (partReadBack({ components }) as { components: Node[] }).components;
const store = (before: Node[], after: Node[], stale = false) => {
  const edits = partLookEdits({ components: before }, { components: after }, MAP_ROWS, true);
  return writePartEdits(partWithoutEchoes({ components: before }, { components: after }, MAP_ROWS, true, stale), edits).components as Node[];
};

it("reads and releases stored joins even when the departing part has no row mapping", () => {
  for (const join of [yes, keep] as const) {
    const text = (question_id: string): Node => ({ type: "TextBlock", question_id, props: { role: "body" },
      look: { slot: { [key]: join } } });
    const mail: Node = { ...part("mail"), type: "EmailInputQuestion" };
    const triple = [text("a"), text("b"), mail], draft = read(triple);
    delete draft[2]!.layout;
    const saved = store(triple, draft), reopened = read(saved);
    expect(choices(saved)[1]).toBeUndefined();
    expect(reopened[0]!.layout?.row).toBeTruthy();
    expect(reopened[1]!.layout?.row).toBe(reopened[0]!.layout?.row);
    expect(reopened[1]!.layout?.mobile).toBe(join === keep ? "keep" : undefined);
    expect(clean([reopened[2]!])).toBe(true);

    const rest: Node[] = [text("a"), { ...mail, look: { slot: { [key]: join } } }, { ...part("drop"), type: "DropdownQuestion" }];
    const split = read(rest);
    delete split[0]!.layout;
    const pair = store(rest, split), view = read(pair);
    expect(store(pair, split, true)).toEqual(pair);
    expect(choices(pair)[1]).toBe(join);
    expect(view[1]!.layout?.row).toBeTruthy();
    expect(view[2]!.layout?.row).toBe(view[1]!.layout?.row);
    expect(store(pair, view)).toEqual(pair);
    for (const member of view.slice(1)) delete member.layout;
    const alone = store(pair, view);
    expect(clean(alone)).toBe(true);
    expect(choices(alone).slice(1)).toEqual([undefined, undefined]);
  }
});

it("opens a join only as layout, so a renamed copy can leave without joining the next part again", () => {
  const pair: Node[] = [
    { ...part("mail"), type: "EmailInputQuestion", look: { slot: { [key]: keep, "place.order": "after" } } },
    { ...part("drop"), type: "DropdownQuestion" },
  ];
  const draft = read(pair);
  expect(draft[0]!.look).toEqual({ slot: { "place.order": "after" } });
  expect(draft[0]!.layout?.mobile).toBe("keep");
  expect(JSON.stringify(store(pair, draft))).toBe(JSON.stringify(pair));
  draft.splice(1, 0, { ...structuredClone(draft[0]!), question_id: "copy", internal_field: "copy" });
  for (const member of draft) delete member.layout;
  const saved = store(pair, draft);
  expect(saved).toEqual(draft);
  expect(choices(saved)).toEqual([undefined, undefined, undefined]);
  expect(clean(read(saved))).toBe(true);
});

it("replays the same draft after a lost response to leaving a stored pair", () => {
  const pair: Node[] = [
    { type: "TextBlock", question_id: "t", props: { role: "body" }, look: { slot: { [key]: yes } } },
    { ...part("mail"), type: "EmailInputQuestion" },
  ];
  const draft = read(pair);
  for (const member of draft) delete member.layout;
  const saved = store(pair, draft);
  expect(saved[0]!.look).toBeUndefined();
  expect(clean(saved)).toBe(true);
  expect(store(saved, draft)).toEqual(saved);
});

it("accepts an omitted own on retry while retaining differences in text and joins", () => {
  const triple: Node[] = [
    { type: "TextBlock", question_id: "a", props: { role: "body" }, look: { slot: { [key]: keep } } },
    { ...part("mail"), type: "EmailInputQuestion", look: { slot: { [key]: keep } } },
    { type: "TextBlock", question_id: "b", props: { role: "body" } },
  ];
  const draft = read(triple);
  for (const member of draft) delete member.layout;
  const saved = store(triple, draft);
  expect(choices(saved)[0]).toBe("own");
  expect(store(saved, draft, true)).toEqual(saved);
  const other = structuredClone(saved); other[2]!.look = { slot: { [key]: "own" } }; expect(store(other, draft, true)).toEqual(other);
  expect(choices(read(other))[2]).toBe("own");
  expect(choices(read(saved))[2]).toBeUndefined();
  other[0]!.props!.text = "Other window"; expect(store(other, draft, true)).not.toEqual(other);
  const changed = structuredClone(saved);
  changed[0]!.props!.text = "Other window";
  expect(store(changed, draft, true)).not.toEqual(changed);
  const joined = structuredClone(saved);
  joined[0]!.look = { slot: { [key]: yes } };
  expect(store(joined, draft, true)).not.toEqual(joined);
});

it("keeps the adjacent survivors of a deletion and restores each original join on unrelated edits", () => {
  const triple: Node[] = [
    { ...part("mail"), type: "EmailInputQuestion", look: { slot: { [key]: yes } } },
    { ...part("mid"), look: { slot: { [key]: keep } } },
    { ...part("drop"), type: "DropdownQuestion" },
  ];
  const draft = read(triple);
  draft[2]!.internal_field = "kind";
  expect(store(triple, draft)).toEqual([triple[0], triple[1], { ...triple[2], internal_field: "kind" }]);
  draft.splice(1, 1);
  const pair = store(triple, draft), reopened = read(pair);
  expect(reopened[0]!.layout?.row).toBeTruthy();
  expect(reopened[1]!.layout).toEqual({ row: reopened[0]!.layout!.row, mobile: "keep" });
  reopened.pop();
  delete reopened[0]!.layout;
  expect(store(pair, reopened)).toEqual([{ ...part("mail"), type: "EmailInputQuestion" }]);
});
