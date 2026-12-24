// A group below props.dyn can be what makes a part its kind: "icon_list" turns a text into a list, "stick" a stack into a
// pinned bar. When a look save or a reset clears the last old value in it, the emptied group stays and so does the kind.
import { describe, expect, it } from "vitest";
import "../src/public/leadgen/serve";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { PART_LOOK_TYPES, lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

type Part = { type: string; props: Record<string, any>; look?: unknown };
const press = (part: Part, row: MapRow, value: unknown): Part => {
  const plan = planLookSave({ scope: "part", targetId: "s", rows: [row], control: { id: row.control, value },
    current: { section: { content_json: { components: [part] } }, nodePath: [0] } } as never);
  return (lookSaveRequests(plan)[0]!.body as any).content_json.components[0];
};
const kind = (part: Part) => lookEntryOf(PART_LOOK_TYPES, part);
const lines = (part: Part) => (renderComponent(part as never, getFunnelDesign()).match(/class="lg-text-li"/g) ?? []).length;

const GAP = MAP_ROWS.find(r => r.control === "part-iconlist/style/space-between-icon-and-words")!;
const list = (icon_list: object): Part => ({ type: "TextBlock", props: { role: "body", text: "One\nTwo", dyn: { icon_list } } });

describe("a list whose only setting is the space between icon and words", () => {
  it.each([["a first look", 20], ["a reset", null]])("stays a list after %s", (_, value) => {
    const saved = press(list({ icon_gap_px: 12 }), GAP, value);
    expect(saved.props.dyn).toEqual({ icon_list: {} });
    expect(kind(saved)).toBe("part-iconlist");
    expect(lines(saved)).toBe(2);
    expect(validateSectionContent({ components: [{ ...saved, question_id: "q_1" }] } as never).errors).toEqual([]);
  });
});

// No look setting lives in these groups today: the row is planted, on a look value the part really has.
const types = (entry: string, group: string) =>
  Object.keys(PART_LOOK_TYPES).filter(key => key.endsWith(`?props.dyn.${group}`) && PART_LOOK_TYPES[key] === entry).map(key => key.split("?")[0]!);
const PLANTED = [["part-beforeafter", "compare"], ["part-sticky", "stick"], ["part-scratch", "scratch"], ["part-tick-box", "tick_box"]]
  .flatMap(([entry, group]) => types(entry!, group!).map(type => [type, group!, entry!] as const));
it("the planted cases cover every kind a group makes", () => {
  const made = Object.keys(PART_LOOK_TYPES).filter(key => /\?props\.dyn\.\w+$/.test(key));
  expect(made.map(key => key.replace("?props.dyn.", " ")).sort())
    .toEqual([...PLANTED.map(([type, group]) => `${type} ${group}`), "TextBlock icon_list"].sort());
});
describe.each(PLANTED)("%s with %s", (type, group, entry) => {
  const row = { ...GAP, control: `${entry}/style/planted`, entry, role: "slot", look: ["place.above"],
    binding: { ...GAP.binding, path: `props.dyn.${group}.planted_px` } } as unknown as MapRow;
  it.each([["a first look", 20], ["a reset", null]])("keeps its kind after %s", (_, value) => {
    const part: Part = { type, props: { dyn: { [group]: { planted_px: 12 } } } };
    expect(kind(part)).toBe(entry);
    const saved = press(part, row, value);
    expect(saved.props.dyn).toEqual({ [group]: {} });
    expect(kind(saved)).toBe(entry);
  });
});

it("a group that makes no kind is still removed when emptied", () => {
  const row = { ...GAP, binding: { ...GAP.binding, path: "props.dyn.spacing.planted_px" } } as unknown as MapRow;
  const part = list({ columns_phones: 2 });
  part.props.dyn.spacing = { planted_px: 12 };
  expect(press(part, row, 20).props.dyn).toEqual({ icon_list: { columns_phones: 2 } });
});

describe("through the section editor's Save", () => {
  const section = (part: Part) => ({ components: [{ ...part, question_id: "q_1" }] });
  /** What the editor opens, changed by `edit`, sent back and stored as sections-handlers.ts does. */
  const save = (part: Part, edit: (dyn: any) => void) => {
    const before = section(part), sent = structuredClone(partReadBack(before)) as ReturnType<typeof section>;
    edit(sent.components[0]!.props.dyn);
    const edits = partLookEdits(before, sent, undefined, true);
    return (writePartEdits(partWithoutEchoes(before, sent), edits) as ReturnType<typeof section>).components[0]!;
  };
  const looked = { ...list({}), look: { body_text: { "place.gap": 20 } } };
  it.each<[string, Part, (dyn: any) => void, unknown]>([
    ["the old value changed", list({ icon_gap_px: 12 }), dyn => { dyn.icon_list.icon_gap_px = 20; }, { body_text: { "place.gap": 20 } }],
    ["the look changed", looked, dyn => { dyn.icon_list.icon_gap_px = 30; }, { body_text: { "place.gap": 30 } }],
    ["the look sent back unchanged", looked, () => {}, { body_text: { "place.gap": 20 } }],
    ["the look reset", looked, dyn => { delete dyn.icon_list.icon_gap_px; }, undefined],
    ["its last own setting cleared beside a look", { ...looked, props: { ...looked.props, dyn: { icon_list: { columns_phones: 2 } } } },
      dyn => { delete dyn.icon_list.columns_phones; }, { body_text: { "place.gap": 20 } }],
  ])("stays a list: %s", (_, part, edit, look) => {
    const saved = save(part, edit);
    expect(saved.props.dyn).toEqual({ icon_list: {} });
    expect(saved.look).toEqual(look);
    expect(lines(saved)).toBe(2);
  });
});
