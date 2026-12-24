// C1 · Height has steps and an edge to drag, on one stored field. A step is saved as a look; a dragged height stays in the old field, and the
// look of the step before must go with it, or the page keeps the step.
import { expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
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
const INPUTS: [string, Obj][] = [["part-date", { type: "DateQuestion", internal_field: "day" }], ["part-email", { type: "EmailInputQuestion", internal_field: "email" }],
  ["part-free-text", { type: "FreeTextQuestion", internal_field: "words" }], ["part-number", { type: "NumberInputQuestion", internal_field: "count" }],
  ["part-phone", { type: "PhoneInputQuestion", internal_field: "phone" }], ["part-zip", { type: "ZIPInputQuestion", internal_field: "zip" }]];

it.each(INPUTS)("%s: an inner space set by hand stays when the height is dragged", (entry, part) => {
  const medium = step(entry).options.medium!;
  for (const own of [{ "box.pad.top": 30, "box.pad.bottom": 30 }, { "box.pad.top": 30 }, { "box.pad.left": 40 }]) {
    const node: Obj = { ...part, question_id: "q", look: { input: { ...medium, ...own } } }, after = saved(node, { custom_px: 120 });
    // The step goes with each space that is still its own: Medium's 15 below would hold a lower box open. The hand's own stays.
    expect(after).toEqual({ ...part, question_id: "q", look: { input: own }, design_overrides: { size: { height: { custom_px: 120 } } } });
  }
});

const CAR: Obj = { type: "ButtonAnswerGroup", internal_field: "make", props: { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1, 2] } };
const shown = (node: Obj) => (partReadBack({ components: [node] }) as { components: Obj[] }).components[0]!;
const lookOf = (control: string, value: number | string) => { const row = MAP_ROWS.find(r => r.control === control)!; return { [row.look[0]!]: value, ...row.companions } as Obj; };

it("a car's exact card width stays, and stays shown, when the answers' height is dragged", () => {
  const exact = lookOf("part-car/style/exact-card-width", "200px");
  const node: Obj = { ...CAR, question_id: "q", look: { answer_card: { ...step("part-car").options.medium, ...exact } } }, after = saved(node, { custom_px: 120 });
  expect(after).toEqual({ ...CAR, question_id: "q", look: { answer_card: exact }, design_overrides: { size: { height: { custom_px: 120 } } } });
  expect(shown(after).props.dyn.choice_look).toEqual({ card_width: 200 });
});

it.each([["part-car/style/exact-card-height", CAR, "answer_card"], ["part-free-text/style/exact-box-height", { type: "FreeTextQuestion", internal_field: "words" }, "input"]] as const)(
  "%s: a dragged height takes over from it, and no other save does", (control, part, role) => {
    const exact = lookOf(control, 90), node: Obj = { ...part, question_id: "q", look: { [role]: { "text.colour": "primary", ...exact } } };
    expect(JSON.stringify(shown(node))).toContain(":90");
    const after = saved(node, { custom_px: 120 });
    expect(after).toEqual({ ...part, question_id: "q", look: { [role]: { "text.colour": "primary" } }, design_overrides: { size: { height: { custom_px: 120 } } } });
    // An exact height set after the drag keeps the page: a save that changes something else moves nothing.
    const later: Obj = { ...after, look: node.look }, sent = structuredClone(partReadBack({ components: [later] })) as { components: Obj[] };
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

it.each(KINDS)("%s: a step, then the dragged edge, then a step, then Auto", (entry, part) => {
  const row = step(entry), role = row.role;
  let node: Obj = { ...part, question_id: "q", look: { [role]: { "text.colour": "primary" } } };
  node = saved(node, "medium");
  expect(node.look[role]).toEqual({ "text.colour": "primary", ...row.options.medium });
  node = saved(node, { custom_px: 120 });
  expect(node.look, "only the height leaves the look").toEqual({ [role]: { "text.colour": "primary" } });
  expect(node.design_overrides.size.height).toEqual({ custom_px: 120 });
  expect(saved(node, { custom_px: 120 }), "saved again without a change").toEqual(node);
  node = saved(node, "small");
  expect(node.look[role]).toEqual({ "text.colour": "primary", ...row.options.small });
  expect(node.design_overrides?.size?.height).toBeUndefined();
  node = saved(node);
  expect(node.look).toEqual({ [role]: { "text.colour": "primary" } });
});
