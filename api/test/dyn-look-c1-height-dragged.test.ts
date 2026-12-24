// C1 · Height has steps and an edge to drag, on one stored field. Both are saved as the look of the box they size, so the last hand counts,
// also over a theme's look and on the boxes a script draws (a number with units). A width and the height of a whole group (name, address) stay in
// the old field: there the look of the step before goes.
import { expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

type Obj = Record<string, any>;
const KINDS: [string, Obj][] = [["part-email", { type: "EmailInputQuestion", internal_field: "email" }], ["part-zip", { type: "ZIPInputQuestion", internal_field: "zip" }],
  ["part-button", { type: "ContinueButton" }], ["part-picture-answers", { type: "ImageCardAnswerGrid", internal_field: "pick" }]];
/** The Studio's own save: opened with the stored looks shown, the height changed, sent back. */
function saved(node: Obj, height?: unknown): Obj {
  const stored = { components: [node] }, view = structuredClone(partReadBack(stored)) as { components: Obj[] }, part = view.components[0]!;
  delete part.design_overrides?.size?.height;
  if (height !== undefined) ((part.design_overrides ??= {}).size ??= {}).height = height;
  const out = writePartEdits(partWithoutEchoes(stored, view), partLookEdits(stored, view, undefined, true)) as { components: Obj[] };
  return out.components[0]!;
}
const step = (entry: string) => MAP_ROWS.find(r => r.entry === entry && r.kind === "look" && r.binding.path === "design_overrides.size.height")!;

/** As `saved`, for the width a person drags. */
function draggedWidth(node: Obj, px: number): Obj {
  const stored = { components: [node] }, view = structuredClone(partReadBack(stored)) as { components: Obj[] }, part = view.components[0]!;
  ((part.design_overrides ??= {}).size ??= {}).width = { custom_px: px };
  return (writePartEdits(partWithoutEchoes(stored, view), partLookEdits(stored, view, undefined, true)) as { components: Obj[] }).components[0]!;
}
/** What a dragged height stores: the step's own keys, for these pixels. */
const drag = (entry: string, px: number): Obj => { const { "box.pad.top": pad, ...one } = step(entry).options.medium! as Obj;
  return { ...one, "size.min_height": px, ...(pad !== undefined && { "box.pad.top": (px - 22) / 2, "box.pad.bottom": (px - 22) / 2 }) }; };
const INPUTS: [string, Obj][] = [["part-date", { type: "DateQuestion", internal_field: "day" }], ["part-email", { type: "EmailInputQuestion", internal_field: "email" }],
  ["part-free-text", { type: "FreeTextQuestion", internal_field: "words" }], ["part-number", { type: "NumberInputQuestion", internal_field: "count" }],
  ["part-phone", { type: "PhoneInputQuestion", internal_field: "phone" }], ["part-zip", { type: "ZIPInputQuestion", internal_field: "zip" }]];

it.each(INPUTS)("%s: an inner space set by hand stays when the height is dragged", (entry, part) => {
  const medium = step(entry).options.medium!;
  for (const own of [{ "box.pad.top": 30, "box.pad.bottom": 30 }, { "box.pad.top": 30 }, { "box.pad.left": 40 }]) {
    const node: Obj = { ...part, question_id: "q", look: { input: { ...medium, ...own } } }, after = saved(node, { custom_px: 120 });
    // The step goes with each space that is still its own: Medium's 15 below would hold a lower box open. The hand's own stays.
    expect(after.look).toEqual({ input: { ...drag(entry, 120), ...own } });
    expect(after.design_overrides?.size?.height).toBeUndefined();
  }
});

const CAR: Obj = { type: "ButtonAnswerGroup", internal_field: "make", props: { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1, 2] } };
const shown = (node: Obj) => (partReadBack({ components: [node] }) as { components: Obj[] }).components[0]!;
const lookOf = (control: string, value: number | string) => { const row = MAP_ROWS.find(r => r.control === control)!; return { [row.look[0]!]: value, ...row.companions } as Obj; };

it("a car's exact card width stays, and stays shown, when the answers' height is dragged", () => {
  const exact = lookOf("part-car/style/exact-card-width", "200px");
  const node: Obj = { ...CAR, question_id: "q", look: { answer_card: { ...step("part-car").options.medium, ...exact } } }, after = saved(node, { custom_px: 120 });
  expect(after.look).toEqual({ answer_card: { ...exact, ...drag("part-car", 120) } });
  expect(shown(after).props.dyn.choice_look).toEqual({ card_width: 200 });
  expect(shown(after).design_overrides.size.height).toEqual({ custom_px: 120 });
});

it.each([["part-car/style/exact-card-height", CAR, "answer_card"], ["part-free-text/style/exact-box-height", { type: "FreeTextQuestion", internal_field: "words" }, "input"]] as const)(
  "%s: a dragged height takes over from it, and no other save does", (control, part, role) => {
    const exact = lookOf(control, 90), node: Obj = { ...part, question_id: "q", look: { [role]: { "text.colour": "primary", ...exact } } };
    expect(JSON.stringify(shown(node))).toContain(":90");
    const after = saved(node, { custom_px: 120 });
    expect(after.look).toEqual({ [role]: { "text.colour": "primary", ...drag(control.split("/")[0]!, 120) } });
    expect(shown(after).design_overrides.size.height).toEqual({ custom_px: 120 });
    expect(JSON.stringify(shown(after).props ?? {}), "the exact height is empty again").not.toContain(":90");
    // An exact height set after the drag keeps the page: a save that changes something else moves nothing.
    const later: Obj = { ...node, design_overrides: { size: { height: { custom_px: 120 } } } }, sent = structuredClone(partReadBack({ components: [later] })) as { components: Obj[] };
    sent.components[0]!.props = { ...sent.components[0]!.props, helper: "New" };
    const again = writePartEdits(partWithoutEchoes({ components: [later] }, sent), partLookEdits({ components: [later] }, sent, undefined, true)) as { components: Obj[] };
    expect(again.components[0]!.look).toEqual(later.look);
  });

it("Yes / No: a dragged width takes the last width out and leaves every other setting of the answers", () => {
  const row = MAP_ROWS.find(r => r.control === "part-yes-no/style/width")!, part: Obj = { type: "TwoButtonYesNo", internal_field: "ok" };
  const card = lookOf("part-yes-no/style/exact-card-height", 80);
  const after = draggedWidth({ ...part, question_id: "q", look: { answer_list: { ...row.options.m, "place.gap": 8 }, answer_card: card } }, 248);
  expect(after).toEqual({ ...part, question_id: "q", look: { answer_list: { "place.gap": 8 }, answer_card: card }, design_overrides: { size: { width: { custom_px: 248 } } } });
});

// The number's Alignment is no look yet: it has nothing here to lose.
it.each(INPUTS.filter(([entry]) => entry !== "part-number"))("%s: Alignment stays when the width is dragged", (entry, part) => {
  const align = MAP_ROWS.find(r => r.control === `${entry}/style/more-style/alignment` && r.kind === "look")!;
  for (const [name, side] of Object.entries(align.options)) {
    const node: Obj = { ...part, question_id: "q", look: { [align.role]: { ...side }, input: { ...(align.role === "input" ? side : {}), "size.width": "384px" } } };
    expect(draggedWidth(node, 248), name).toEqual({ ...part, question_id: "q", design_overrides: { size: { width: { custom_px: 248 } } }, look: { [align.role]: { ...side } } });
  }
});

it.each(KINDS)("%s: a step, then the dragged edge, another drag, a step, then Auto", (entry, part) => {
  const row = step(entry), role = row.role, colour = { "text.colour": "primary" };
  let node: Obj = { ...part, question_id: "q", look: { [role]: colour } };
  node = saved(node, "medium");
  expect(node.look[role]).toEqual({ ...colour, ...row.options.medium });
  for (const px of [120, 240, 52]) {
    node = saved(node, { custom_px: px });
    expect(node.look, `dragged to ${px}`).toEqual({ [role]: { ...colour, ...drag(entry, px) } });
    expect(node.design_overrides?.size?.height, "one place, not two").toBeUndefined();
    expect(saved(node, shown(node).design_overrides.size.height), "saved again without a change").toEqual(node);
  }
  expect(shown(saved(node, { custom_px: 240 })).design_overrides.size.height).toEqual({ custom_px: 240 });
  node = saved(node, "small");
  expect(node.look[role]).toEqual({ ...colour, ...row.options.small });
  node = saved(saved(node, { custom_px: 240 }));
  expect(node.look, "Auto after a drag").toEqual({ [role]: colour });
});

it.each(KINDS)("%s: a height dragged before today stays where it is until the height is changed", (entry, part) => {
  const old: Obj = { ...part, question_id: "q", design_overrides: { size: { height: { custom_px: 120 } } } }, theme = { saved: { [step(entry).role]: { "size.min_height": 60 } } } as never;
  const view = structuredClone(partReadBack({ components: [old] })) as { components: Obj[] };
  view.components[0]!.props = { helper: "New" };
  const after = writePartEdits(partWithoutEchoes({ components: [old] }, view), partLookEdits({ components: [old] }, view, undefined, true)) as { components: Obj[] };
  expect(after.components[0]).toEqual({ ...old, props: { helper: "New" } });
  expect(nodesWithOldLooks([old], theme)[0], "and is drawn as it was").toEqual(old);
  expect(saved(old, { custom_px: 124 }).look).toEqual({ [step(entry).role]: drag(entry, 124) });
});

it.each([["part-name", { type: "NameFieldsGroup" }], ["part-address", { type: "AddressAutocompleteQuestion", internal_field: "home" }], ["part-amount", { type: "CurrencyInputQuestion", internal_field: "sum" }],
  ["part-car", { ...CAR, type: "DropdownQuestion" }], ...["ImageCardAnswerGrid", "ButtonAnswerGroup"].map(type => ["part-car", { ...CAR, type, props: { ...CAR.props, vehicle_asks: "model" } }] as [string, Obj])] as [string, Obj][])("%s: the look sizes another box than the edge does, so a drag stays in its field and the step goes", (entry, part) => {
  const row = step(entry), node = saved({ ...part, question_id: "q", look: { [row.role]: { ...row.options.medium } } }, { custom_px: 320 });
  expect(node).toEqual({ ...part, question_id: "q", design_overrides: { size: { height: { custom_px: 320 } } } });
});
