import { describe, expect, it } from "vitest";
import { markupRecord } from "../src/public/leadgen/look/reader";
import type { Looks } from "../src/public/leadgen/look/shape";
import { partLookRows } from "../src/public/leadgen/look/write-through";

const wide = (width: string): Looks => ({ answer_list: { "size.width": width } });
const car = (type: string, asks: string) => ({
  type, question_id: "car_" + asks,
  props: { choice_source: "vehicle", vehicle_asks: asks,
    ...(asks !== "make" && { vehicle_make_field: "car_make" }),
    ...(asks === "model" && { vehicle_year_field: "car_year" }) },
});
type Part = ReturnType<typeof car> & { look?: Looks; design_overrides?: { size: { width: unknown } } };
const draw = (node: Part, looks = node.look) => markupRecord(node, looks, partLookRows(node));

describe("a car list takes its own width as a field", () => {
  it.each([
    ["DropdownQuestion", "make"],
    ["SearchableDropdownQuestion", "year"],
    ["ButtonAnswerGroup", "model"],
  ])("%s asking for a %s uses field steps and keeps dragged pixels", (type, asks) => {
    const node = car(type, asks);
    const widths = ["300px", "384px", "480px", "fill", "252px", "252.5px"].map(value =>
      draw({ ...node, look: wide(value) }).design_overrides?.size.width);
    expect(widths).toEqual(["s", "m", "l", "full", { custom_px: 252 }, { custom_px: 252.5 }]);
    expect(draw(node, wide("300px"))).toBe(node);
  });

  it("only changes the render copy, leaving an older setting alone without a local width", () => {
    const node = { ...car("DropdownQuestion", "make"), design_overrides: { size: { width: "l" } } };
    expect(draw(node, wide("300px"))).toBe(node);
    expect(draw({ ...node, look: wide("300px") }).design_overrides?.size.width).toBe("s");
    expect(node.design_overrides.size.width).toBe("l");
  });

  it("leaves Make buttons and Year cards on the answer-list scale", () => {
    for (const part of [car("ButtonAnswerGroup", "make"), car("IconCardAnswerGrid", "year")]) {
      const node = { ...part, look: wide("300px") };
      expect(draw(node)).toBe(node);
    }
  });
});
