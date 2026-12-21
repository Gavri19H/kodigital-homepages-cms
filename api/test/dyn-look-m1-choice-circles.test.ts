import { expect, it } from "vitest";
import { groups } from "../src/public/leadgen/dynamic/l2/choice-look";

const choiceLook = groups.find(group => group.key === "choice_look")!;
const circleSideIssue = {
  path: "circle_side", code: "invalid_choice_look", message: "Circle side is for List with circles only.",
};

it("accepts a right circle with list_circles in the old field", () => {
  const choice_look = { look: "list_circles", circle_side: "right" };
  const node = { type: "ButtonAnswerGroup", props: { dyn: { choice_look } } };
  expect(choiceLook.validate(choice_look, node)).toEqual([]);
});

it("refuses a right circle with list in the old field", () => {
  const choice_look = { look: "list", circle_side: "right" };
  const node = { type: "ButtonAnswerGroup", props: { dyn: { choice_look } } };
  expect(choiceLook.validate(choice_look, node)).toContainEqual(circleSideIssue);
});

it("accepts a right circle when the mapped list variant shows List with circles", () => {
  const choice_look = { circle_side: "right" };
  const look = { answer_card: { "place.variant": "list" } };
  const node = { type: "ButtonAnswerGroup", look, props: { dyn: { choice_look } } };
  expect(choiceLook.validate(choice_look, node)).toEqual([]);
  expect(choiceLook.project(choice_look, node)).toEqual({ look: "list_circles", circle_side: "right" });
});

it("refuses a right circle when the mapped variant shows Pills", () => {
  const choice_look = { circle_side: "right" };
  const look = { answer_card: { "place.variant": "pills" } };
  const node = { type: "ButtonAnswerGroup", look, props: { dyn: { choice_look } } };
  expect(choiceLook.validate(choice_look, node)).toEqual([circleSideIssue]);
});
