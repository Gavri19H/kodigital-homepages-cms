import { expect, it } from "vitest";
import * as generator from "../src/public/leadgen/dynamic/r6-p05/picture-generator";

// The CMS maps both landscape shapes to 1536 × 1024 and Tall to 1024 × 1536.
// The chosen file must keep its catalogue shape without an extra edit to the part.
it.each([
  ["square", 1024, 1024, { left: 0, top: 0, width: 1024, height: 1024 }],
  ["4_3", 1536, 1024, { left: 86, top: 0, width: 1364, height: 1023 }],
  ["16_9", 1536, 1024, { left: 0, top: 80, width: 1536, height: 864 }],
  ["tall_3_4", 1024, 1536, { left: 0, top: 86, width: 1023, height: 1364 }],
] as const)("prepares the approved %s proportions for a generated picture", (shape, w, h, wanted) => {
  expect(generator.generatedPictureCrop(w, h, shape)).toEqual(wanted);
});
