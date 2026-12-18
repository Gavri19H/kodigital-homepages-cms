// S2-4.2b: the answer picture's saved height draws in all four places (check 7 size.height). The design caps the
// picture with max-height (default-funnel `.lg-card-img` max-height:32px), and a max-height beats any height, so the
// edit canvas, Preview and Play drew the cap (raised to 47px by check 7's min_height sample) instead of the saved 97px;
// the visitor page only looked right because its pictures are in screens not on view, where the browser reports the
// stored value. The one look writer now lifts the cap with a saved px height on the answer picture; "auto" keeps it,
// and other roles write the height alone (dyn-look-l1-css pins that).
import { describe, expect, it } from "vitest";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/index";

const BP = { desktopMin: "768px" };
const sheet = (role: string, height: string) => lookCss(LOOK_SCOPE, { [role]: { "size.height": height } }, BP);

describe("answer picture size.height", () => {
  it("a saved px height lifts the design's max-height cap, on every element of the role", () => {
    const css = sheet("answer_picture", "97px");
    for (const el of [".lg-card-icon", ".lg-card-img", ".lg-card-img-placeholder"]) {
      expect(css).toContain(`${LOOK_SCOPE} ${el}{height:97px!important;max-height:none!important}`);
    }
  });

  it("auto keeps the design's cap; another role writes the height alone", () => {
    expect(sheet("answer_picture", "auto")).not.toContain("max-height");
    expect(sheet("answer_card", "97px")).not.toContain("max-height");
  });
});
