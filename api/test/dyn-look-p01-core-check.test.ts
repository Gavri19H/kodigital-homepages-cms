import { expect, it } from "vitest";
import { checkLookKeys, type LookValue } from "../src/public/leadgen/look/shape";
import type shape from "../src/public/leadgen/look/shape.v2.json";

// PLAN-P01 A1, Appendix A. Refusing one setting must preserve the theme's other button settings.
it("names the unavailable Layout setting and keeps the other 29 button values", () => {
  const button = {
    "box.fill.type": "gradient",
    "box.fill.colour": "brand_primary",
    "box.fill.colour2": "accent",
    "box.fill.angle": 135,
    "box.border.width": 2,
    "box.border.colour": "border",
    "box.border.style": "solid",
    "box.corners.all": 9,
    "box.pad.top": 7,
    "box.pad.right": 13,
    "box.pad.bottom": 8,
    "box.pad.left": 14,
    "text.size": 17,
    "text.weight": 500,
    "text.colour": "button_primary_text",
    "text.letter_spacing": 0.3,
    "text.line_height": "1.3x",
    "text.case": "upper",
    "text.italic": false,
    "text.align": "center",
    "size.width": "75%",
    "size.height": "52px",
    "size.min_height": 40,
    "size.max_width": 360,
    "place.layout": "row",
    "place.above": 11,
    "place.below": 15,
    "place.left": "auto",
    "place.right": "auto",
    "place.align": "center",
  } satisfies Partial<Record<keyof typeof shape.values, LookValue>>;
  const { "place.layout": layout, ...offered } = button;
  expect(Object.keys(button)).toHaveLength(30);

  const { kept, refused } = checkLookKeys({ button }, "theme");

  expect(kept).toStrictEqual({ button: offered });
  expect(refused).toEqual([
    { role: "button", key: "place.layout", reason: expect.stringMatching(/\bLayout\b/) },
  ]);
  expect(button).toStrictEqual({ ...offered, "place.layout": layout });
});
