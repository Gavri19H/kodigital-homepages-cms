// S2 L1 (S0 X17): place.above_after is not offered on page — nothing comes before the page. validateLook rejects it
// there, lookKeyOffered says so (the panel hides it, check 7 skips it); every other role keeps it.
import { describe, expect, it } from "vitest";
import { lookKeyOffered, validateLook } from "../src/public/leadgen/look/index";

describe("values not offered on a role", () => {
  it("place.above_after on page is rejected and not offered; on column it is accepted and offered", () => {
    expect(validateLook({ page: { "place.above_after.headline": 8 } }, "theme").map(i => i.path)).toEqual(["page.place.above_after.headline"]);
    expect(validateLook({ column: { "place.above_after.progress_row": 8 } }, "theme")).toEqual([]);
    expect(lookKeyOffered("page", "place.above_after.headline")).toBe(false);
    // CR-S4-8 (v2): not_on is page, header_row and progress_fill; answer_picture may carry it.
    expect(lookKeyOffered("answer_picture", "place.above_after.answer_card")).toBe(true);
    expect(lookKeyOffered("header_row", "place.above_after.headline")).toBe(false);
    expect(lookKeyOffered("progress_fill", "place.above_after.headline")).toBe(false);
    expect(lookKeyOffered("column", "place.above_after.progress_row")).toBe(true);
    expect(lookKeyOffered("page", "place.above")).toBe(true);
    expect(lookKeyOffered("page", "no.such.key")).toBe(false);
  });
});
