import { beforeAll, expect, it } from "vitest";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { SIDE_BY_SIDE_ACTION } from "../src/admin/leadgen/inspector/spec/std/M03";
import type { LeadgenComponentNode as Node } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { lookEntryOf, PART_LOOK_TYPES } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { isRowMembership } from "../src/public/leadgen/look/binding-fields";
import { rowsFor, rowsForKey, type MapRow } from "../src/public/leadgen/look/map/index";
import { bindingHomes, effectiveLook, lookSources } from "../src/public/leadgen/look/project";
import { declareElements } from "../src/public/leadgen/look/roles";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { partReadBack } from "../src/public/leadgen/look/write-through";

// Load the checker after collection so the I5 suite stays in its own lane.
let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

const key = "place.row", paths = ["layout.row", "layout.mobile"];
const actions = [
  { entry: "part-group", line: 16, original: "group_box", types: ["Stack"] },
  { entry: "part-picture", line: 18, original: "picture", types: ["ImageBlock"] },
  { entry: "part-sticky", line: 9, original: "pinned_bar", types: ["Stack", "GridContainer", "Columns", "CardPanel"] },
] as const;
const rows = actions.map(({ entry, line }) => rowsFor(entry)[line - 2]!);
const cases = actions.flatMap(({ entry, types }, index) => types.map(type => {
  const part = (question_id: string): Node => {
    if (type === "ImageBlock") return { type, question_id, props: { logoMediaId: "example.webp", alt: question_id } };
    const props = entry === "part-sticky" ? { dyn: { stick: { to: "bottom" } } } : {};
    return { type, question_id, props, children: [
      { type: "QuestionHeadline", question_id: question_id + "_title", props: { text: question_id } },
    ] };
  };
  return { row: rows[index]!, part };
}));
const joins = ["with_next", "with_next_keep"] as const;
const draw = (nodes: Node[]) => renderSectionComponents(nodes, getFunnelDesign());
const choices = (nodes: Node[]) => nodes.map(n => n.look?.slot?.[key]);

function save(row: MapRow, components: Node[], index: number, value: string) {
  const current = { nodePath: [index], section: { content_json: { components }, revision: "rev" } };
  const plan = planLookSave({ scope: "part", targetId: "section", current, rows, control: { id: row.control, value } });
  const requests = lookSaveRequests(plan);
  expect(requests).toMatchObject([{ method: "PATCH", url: "/api/admin/leadgen/sections/section", headers: { "If-Match": "rev" } }]);
  return (requests[0]!.body as { content_json: { components: Node[] } }).content_json.components;
}

it("binds the three existing actions to the declared slot and rejects each original role under strict I5", () => {
  for (const [index, { entry, original, types }] of actions.entries()) {
    const row = rows[index]!, control = entry + "/style/more-placement/side-by-side-with-the-next-part";
    expect(row).toStrictEqual({ control, entry, binding: { kind: "action", owner: "part", path: "", valueMap: [], owns: paths },
      kind: "look", look_kind: "value", role: "slot", look: [key], options: {}, desktop: false, why: "", owner: "S5" });
    expect(rowsForKey("slot", key)).toContain(row);
    expect(declareElements(entry).filter(e => e.role === "slot")).toEqual([{ role: "slot", selector: ".lg-el" }]);
    expect(isRowMembership(row.binding)).toBe(true);
    expect(bindingEvidence(row)).toMatchObject({ source: control, owner: "part", paths,
      binding: { kind: "action", action: SIDE_BY_SIDE_ACTION } });
    expect(bindingProblems(row)).toEqual([]);
    expect(i5.strictProblems(row)).toEqual([]);
    expect(i5.strictProblems({ ...row, role: original })).toContainEqual({
      check: "role", control, detail: `"place.row" is not offered on "${original}"`,
    });
    const supported = Object.entries(PART_LOOK_TYPES).filter(([, id]) => id === entry).map(([type]) => type.split("?")[0]);
    expect(supported.sort()).toEqual([...types].sort());
  }
  for (const { row, part } of cases) {
    const node = part("selected");
    expect(lookEntryOf(PART_LOOK_TYPES, node)).toBe(row.entry);
    expect(bindingHomes(row, node)).toEqual(paths);
  }
});

it("projects only outgoing joins and reproduces each legacy pair and triple in one section save", () => {
  for (const { row, part } of cases) for (const size of [2, 3]) for (const join of joins) {
    const keep = join === "with_next_keep";
    // An enum-shaped row id would give the terminal member a false join if read as a scalar.
    const members = Array.from({ length: size }, (_, i): Node => ({ ...part("member" + i),
      layout: { row: "with_next", nudge_x: i + 1, ...(keep && i === size - 1 && { mobile: "keep" }) } }));
    const outside = ["other1", "other2"].map((id): Node => ({ ...part(id), layout: { row: "other", mobile: "keep" } }));
    const components = [...members, ...outside], before = structuredClone(components);
    const section = { content_json: { components } };
    for (const [i, node] of members.entries()) {
      const src = { rows, old: { part: { node, section } } };
      const terminal = i === size - 1;
      expect(effectiveLook("slot", src)).toEqual(terminal ? {} : { [key]: join });
      expect(lookSources("slot", src)).toEqual(terminal ? {} : { [key]: { from: "old", level: "part", control: row.control } });
    }
    const saved = save(row, components, size - 2, join);
    expect(components).toStrictEqual(before);
    expect(saved).toStrictEqual([...members.map((node, i) => ({ ...node, layout: { nudge_x: i + 1 },
      ...(i < size - 1 && { look: { slot: { [key]: join } } }) })), ...outside]);
    const html = draw(saved);
    expect(html).toBe(draw(before));
    expect(html).toContain(`<div class="lg-el-row" data-row-cols="${size}"${keep ? ' data-mobile="keep"' : ""}>`);
    const opened = partReadBack({ components: saved }, rows) as { components: Node[] };
    const id = opened.components[0]!.layout!.row;
    expect(id).toBeTruthy();
    expect(opened.components.slice(0, size).map(n => n.layout)).toStrictEqual(members.map((_, i) =>
      ({ nudge_x: i + 1, row: id, ...(keep && { mobile: "keep" }) })));
    expect(opened.components.slice(size)).toStrictEqual(outside);
  }
});

it("joins up to three siblings, rejects a terminal join and breaks both sides on take-out", () => {
  for (const { row, part } of cases) for (const join of joins) {
    const bare = ["first", "middle", "last"].map(part);
    const pair = save(row, bare, 0, join);
    expect(choices(pair)).toEqual([join, undefined, undefined]);
    const triple = save(row, pair, 1, join);
    expect(choices(triple)).toEqual([join, join, undefined]);
    expect(() => save(row, triple, 2, join)).toThrow(/below/);
    expect(() => save(row, [...triple, part("fourth")], 2, join)).toThrow(/three/);
    const legacy = bare.map((node): Node => ({ ...node, layout: { row: "shared",
      ...(join === "with_next_keep" && { mobile: "keep" }) } }));
    for (const run of [legacy, triple]) {
      const removed = save(row, run, 1, "own");
      expect(choices(removed)).toEqual([undefined, "own", undefined]);
      for (const node of removed) {
        expect(node).not.toHaveProperty("layout.row");
        expect(node).not.toHaveProperty("layout.mobile");
      }
      expect(draw(removed)).not.toContain('class="lg-el-row"');
      expect(choices(save(row, run, 2, "own"))).toEqual([join, undefined, "own"]);
    }
  }
});
