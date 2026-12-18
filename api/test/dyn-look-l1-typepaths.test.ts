// S2 L1 (R2R3 finding 1): a part type listed in a row's binding.typePaths stores the value at its own path
// (inspector/types.ts ScalarBinding.typePaths, WC-4). The projector reads it there and a save clears it there.
import { describe, expect, it } from "vitest";
import { effectiveLook } from "../src/public/leadgen/look/index";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import { lookSavePlanner } from "../src/public/leadgen/look/save";

const ROW: MapRow = {
  control: "t/style/answer-text-colour", entry: "part-choice", kind: "look", look_kind: "value", role: "answer_text",
  look: ["text.colour"], options: {}, desktop: false, why: "", owner: "S2",
  binding: { owner: "part", path: "props.choice_text.text_color_role", valueMap: [],
    typePaths: { DropdownQuestion: "props.dyn.field_appearance.text_colour" } },
} as MapRow;
const DROPDOWN = { type: "DropdownQuestion", props: { dyn: { field_appearance: { text_colour: "#112233" } } } };
const CHOICE = { type: "ButtonAnswerGroup", props: { choice_text: { text_color_role: "#445566" } } };
const look = (node: unknown) => effectiveLook("answer_text", { old: { part: { node } }, rows: [ROW] } as never);
const plan = (node: Record<string, unknown>) => lookSavePlanner({ declareElements: () => [{ role: "answer_text" }] })({
  scope: "part", targetId: "s1", rows: [ROW], role: "answer_text", changes: { "text.colour": "#000000" },
  current: { section: { public_id: "s1", content_json: { components: [node] } }, node, nodePath: [0], entry: "part-choice" },
} as never);

describe("typePaths", () => {
  it("the projector reads a listed part type at its own path, others at binding.path", () => {
    expect(look(DROPDOWN)).toEqual({ "text.colour": "#112233" });
    expect(look(CHOICE)).toEqual({ "text.colour": "#445566" });
  });
  it("a save on a listed part type clears its own path", () => {
    expect(plan(DROPDOWN).clear.map(c => c.path)).toEqual(["props.dyn.field_appearance.text_colour"]);
    expect(plan(CHOICE).clear.map(c => c.path)).toEqual(["props.choice_text.text_color_role"]);
  });
});
