// T320 list 4 and 5, the save planner alone: what a typed size takes along, and what it leaves.
import { expect, it } from "vitest";
import { lookSaveRequests, PART_ENTRIES, planLookSave } from "../src/public/leadgen/look/save";
import { partWithoutEchoes } from "../src/public/leadgen/look/write-through";
import { rowsFor } from "../src/public/leadgen/look/map/index";

const typeOf = (entry: string) => Object.entries(PART_ENTRIES).find(([, e]) => e === entry)![0];
const save = (entry: string, part: object, role: string, changes: object) => {
  const node = { type: typeOf(entry), question_id: "q1", props: {}, ...part };
  const plan = planLookSave({ scope: "part", targetId: "s1", rows: rowsFor(entry as never), role, changes,
    current: { section: { public_id: "s1", content_json: { components: [structuredClone(node)] } }, node, nodePath: [0], entry } } as never);
  const body = lookSaveRequests(plan)[0]!.body as any;
  return (body.content_json ?? body).components[0];
};
const card = { "text.size": 29, "text.size@desktop": 40 }, all = { ...card, "text.size@phone": 25 };
for (const entry of ["part-choice", "part-picture-answers", "part-multi-select"]) {
  for (const role of ["answer_card", "answer_text"]) {
    // Only a Choice draws its card's numbers: elsewhere one that was never seen must not come out.
    const along = (look: object) => entry === "part-choice" ? look : {};
    const type = (look: object, changes: object = { "text.size": 31 }, props = {}) => save(entry, { look, props }, role, changes).look;
    it(`${entry} ${role}: a number for every screen takes the card's other screens along`, () => {
      expect(type({ answer_card: card })).toEqual({ answer_text: { "text.size": 31, ...along({ "text.size@desktop": 40 }) } });
      expect(type({ answer_card: { ...all, "text.weight": 700 } })).toEqual({ answer_card: { "text.weight": 700 }, answer_text: { ...along(all), "text.size": 31 } });
      expect(type({ answer_card: card }, undefined, { choice_text: { size: "s" } })).toEqual({ answer_text: { "text.size": 31, ...along({ "text.size@desktop": 40 }) } });
    });
    it(`${entry} ${role}: the words' own stay`, () => {
      expect(type({ answer_card: all, answer_text: { "text.size@desktop": 33 } })).toEqual({ answer_text: { "text.size": 31, "text.size@desktop": 33, ...along({ "text.size@phone": 25 }) } });
      expect(type({ answer_card: all, answer_text: { "text.size": 20 } })).toEqual({ answer_text: { "text.size": 31 } });
    });
    it(`${entry} ${role}: a computer number moves alone`, () => {
      const look = type({ answer_card: { "text.size": 29, "text.size@phone": 25 } }, { "text.size@desktop": 31 });
      expect(look).toEqual({ answer_card: { "text.size": 29, "text.size@phone": 25 }, answer_text: { "text.size@desktop": 31 } });
    });
  }
  it(`${entry}: a reset and a name take out the number for every screen only`, () => {
    expect(save(entry, { look: { answer_card: all } }, "answer_card", { "text.size": null }).look).toEqual({ answer_card: { "text.size@phone": 25, "text.size@desktop": 40 } });
    expect(save(entry, { look: { answer_card: all } }, "answer_text", { "text.scale": 0.9 }).look)
      .toEqual({ answer_card: { "text.size@phone": 25, "text.size@desktop": 40 }, answer_text: { "text.scale": 0.9 } });
  });
}
for (const entry of ["part-email", "part-free-text"]) it(`${entry}: an exact height takes only the name's own values`, () => {
  const type = (input: object, size?: string) => { const part = save(entry, { look: { input }, ...(size && { design_overrides: { size: { height: size } } }) }, "input", { "size.height": "90px" });
    expect(part.design_overrides?.size?.height).toBeUndefined(); return part.look.input; };
  const named = { "size.min_height": 60, "box.pad.top": 19, "box.pad.bottom": 19 };
  expect(type({ "box.pad.top": 7 }, "small")).toEqual({ "size.height": "90px", "box.pad.top": 7 });
  expect(type({ "box.pad.top": 7, "box.pad.bottom": 7, "box.pad.left": 9 }, "small")).toEqual({ "size.height": "90px", "box.pad.top": 7, "box.pad.bottom": 7, "box.pad.left": 9 });
  expect(type({ "box.pad.top": 11, "box.pad.bottom": 7 }, "small")).toEqual({ "size.height": "90px", "box.pad.bottom": 7 });
  expect(type(named)).toEqual({ "size.height": "90px" });
  expect(type(named, "small")).toEqual({ "size.height": "90px" });
});
it("a save of the page does not put an older name back beside a new exact height", () => {
  const look = { input: { "box.pad.top": 7, "box.pad.bottom": 7 } }, was = { type: typeOf("part-email"), question_id: "q1", props: {}, design_overrides: { size: { height: "large" } }, look };
  const after = (input: object) => (partWithoutEchoes({ components: [was] }, { components: [{ ...was, design_overrides: { size: {} }, look: { input }, unmatched_presets: ["part-email/style/box-height"] }] }) as any).components[0].design_overrides?.size?.height;
  expect(after({ ...look.input, "size.height": "90px" })).toBeUndefined();
  expect(after({ ...look.input, "box.pad.left": 9 })).toBe("large");
});
