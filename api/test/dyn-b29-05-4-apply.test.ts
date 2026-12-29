import { expect, it } from "vitest";
import { validateLook } from "../src/public/leadgen/look/shape";

it.each(["theme","funnel"] as const)("Share a row with next is for one part, never the %s", scope => {
  const row = {slot:{"place.row":"with_next"}};
  expect(validateLook(row,"part")).toEqual([]);
  expect(validateLook(row,scope)).toMatchObject([{path:"slot.place.row",message:expect.stringContaining("can only be set on a single part")}]);
});
