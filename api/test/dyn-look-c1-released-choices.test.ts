// C1 · Release 1 (live since 24 December) stored five choices as looks that are kept another way now. A record somebody saved with it is opened with
// the choice shown, keeps its page until it is saved, and keeps the choice through that save.
import { expect, it } from "vitest";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

type Obj = Record<string, any>;
const COLUMNS = { type: "Columns", question_id: "q", props: { ratio: "50_50" }, children: [] }, LINE = { type: "Visual", question_id: "q", props: { kind: "line", title: "Weight" } },
  PLANS = { type: "Checkout", question_id: "q", props: { source: { kind: "offer" }, show: { plans: true, summary: false, payment: false, guarantee: false }, plan_cards_look: { frame: "card" } } };
const read = (node: Obj, path: string) => path.split(".").reduce<any>((o, k) => o?.[k], node);
/** The stored look as release 1's own map wrote it (commit adc461aa, look/map/part-*.json), and the setting's field. */
const CASES: [string, Obj, string, Obj, string, unknown][] = [
  ...[["stack", "stack"], ["row", "keep"]].map(([look, own]): any => [`Columns on phones ${own}`, COLUMNS, "group_box", { "place.layout@phone": look }, "props.mobile", own]),
  ...["start", "center", "end", "stretch"].map((v): any => [`Columns align ${v}`, COLUMNS, "group_box", { "place.align": v }, "props.align", v]),
  ["Running value size", LINE, "chart_label", { "text.size": 40 }, "props.dyn.chart.running_px", 40],
  ["Plans come in one after another", PLANS, "answer_list", { "motion.in.stagger_ms": 120 }, "props.plan_cards_look.plans_in", "one_by_one"],
  ["Plans come in all together", PLANS, "answer_list", { "motion.in.stagger_ms": 0 }, "props.plan_cards_look.plans_in", "together"],
];
const view = (node: Obj) => (partReadBack({ components: [node] }) as { components: Obj[] }).components[0]!;
/** The Studio's save of what it was shown, changed by `edit`. */
function saved(node: Obj, edit: (part: Obj) => void): Obj {
  const stored = { components: [node] }, sent = structuredClone(partReadBack(stored)) as { components: Obj[] };
  edit(sent.components[0]!);
  return (writePartEdits(partWithoutEchoes(stored, sent), partLookEdits(stored, sent, undefined, true)) as { components: Obj[] }).components[0]!;
}

it.each(CASES)("%s: shown, and kept by the next save of anything else", (_name, part, role, look, path, own) => {
  const neighbour = { "text.colour": "primary" }, node = { ...structuredClone(part), look: { [role]: { ...neighbour, ...look }, headline: { "text.size": 30 } } }, before = structuredClone(node);
  expect(read(view(node), path)).toBe(own);
  expect(node, "opening changes nothing that is stored").toEqual(before);
  const after = saved(node, p => { p.props.name = "Renamed"; });
  expect(read(after, path)).toBe(own);
  expect(after.look, "only that choice leaves the look").toEqual({ [role]: neighbour, headline: { "text.size": 30 } });
  expect(view(after), "opened again it shows the same").toEqual(after);
  // Taken back in the editor, it is gone in both places.
  const cleared = saved(node, p => { const segs = path.split("."), leaf = segs.pop()!; delete read(p, segs.join("."))[leaf]; });
  expect(read(cleared, path)).toBeUndefined();
  expect(cleared.look).toEqual({ [role]: neighbour, headline: { "text.size": 30 } });
});

it.each([["stack", { "place.layout": "stack" }], ["row", { "place.layout": "stack", "place.layout@desktop": "row" }]] as const)("Plan cards, columns on desktop %s: the next save stores today's form", (look, today) => {
  const node = { ...structuredClone(PLANS), look: { answer_list: { "place.layout@desktop": look } } };
  expect(view(node).props.plan_cards_look.columns_desktop).toBe(look === "row" ? "side_side" : "one_under_another");
  const after = saved(node, p => { p.props.name = "Renamed"; });
  expect(after.look).toEqual({ answer_list: today });
  expect(after.props.plan_cards_look.columns_desktop).toBeUndefined();
  expect(saved(after, p => { p.props.name = "Again"; }).look, "and a second save leaves it").toEqual({ answer_list: today });
});

it("a choice the setting cannot hold, a stored field and another part's look are left alone", () => {
  for (const node of [{ ...LINE, look: { chart_label: { "text.size": 6 } } }, { ...PLANS, look: { answer_list: { "motion.in.stagger_ms": 90 } } }, { type: "Visual", question_id: "q", props: { kind: "bars" }, look: { chart_label: { "text.size": 40 } } }]) {
    const shown = view(node) as Obj;
    expect(shown.look).toEqual(node.look);
  }
  const both = view({ ...COLUMNS, props: { ...COLUMNS.props, align: "end" }, look: { group_box: { "place.align": "start" } } });
  expect([both.props.align, both.look]).toEqual(["end", undefined]);
});
