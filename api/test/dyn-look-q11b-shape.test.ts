import { describe, expect, it } from "vitest";
import { LOOK_ROLES, lookKeyOffered, validateLook } from "../src/public/leadgen/look/shape";
import shape from "../src/public/leadgen/look/shape.v2.json";

const count = "place.segment_count";
const variants = ["continuous", "segments", "smooth", "blocks", "one_colour"];

describe("v2.5 chart drawing (Q11b)", () => {
  it("offers segment count only on chart_drawing and refuses it on every other role", () => {
    expect(shape.values[count]).toEqual({
      int: [2, 20], not_on: shape.values["box.bar_colour"].not_on, reader: "markup",
    });
    expect(LOOK_ROLES.filter(role => lookKeyOffered(role, count))).toEqual(["chart_drawing"]);
    for (const role of LOOK_ROLES) {
      if (role === "chart_drawing") continue;
      expect(validateLook({ [role]: { [count]: 5 } }, "part"), role).toMatchObject([
        { path: `${role}.${count}`, code: "invalid_look", message: expect.stringContaining("not offered") },
      ]);
    }
  });

  it("accepts only whole segment counts from 2 through 20", () => {
    for (let n = 2; n <= 20; n++) {
      expect(validateLook({ chart_drawing: { [count]: n } }, "part")).toEqual([]);
    }
    for (const n of [1, 21, 2.5, "5"]) {
      expect(validateLook({ chart_drawing: { [count]: n } }, "part")).toHaveLength(1);
    }
  });

  it("accepts the five chart variants and rejects an unknown variant", () => {
    for (const value of variants) {
      expect(validateLook({ chart_drawing: { "place.variant": value } }, "part"), value).toEqual([]);
    }
    expect(validateLook({ chart_drawing: { "place.variant": "bogus" } }, "part")).toHaveLength(1);
  });

  it("preserves the variant lists for all other roles", () => {
    expect(shape.values["place.variant"].enum_per_role).toEqual({
      frame_background: ["flat", "brand", "brand_gradient"],
      back_button: ["hidden", "text", "icon_text", "arrow_only", "button", "round_icon"],
      answer_card: ["buttons", "list", "cards", "icon_cards", "picture_right", "pills"],
      progress_label: ["label", "no_label"],
      brand_strip: ["row", "grid"],
      chart_drawing: variants,
      header_logo: ["small", "medium", "large"],
    });
  });
});
