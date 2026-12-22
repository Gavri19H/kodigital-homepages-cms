import { expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { renderProgressPlaceholder } from "../src/public/leadgen/dynamic/inpage-progress/render";
import { declareElements, partLookSheet, themeLookSheet } from "../src/public/leadgen/look";

it("declares the in-page progress track outside the frame for all six variants", () => {
  expect(declareElements("part-in-page-progress")).toContainEqual({
    role: "progress_track", selector: "[data-lg-inpage-progress]",
  });
  for (const look of ["numbered", "filled_circles", "dots", "bar", "segments", "down_page"] as const) {
    expect(renderProgressPlaceholder(look)).toContain(`data-lg-inpage-progress="${look}"`);
  }
});

it("emits zero sheet bytes for in-page progress without stored look values", () => {
  const bp = getFunnelDesign().breakpoints;
  const look = { progress_track: {} };
  expect(themeLookSheet("", undefined, bp)).toBe("");
  expect(themeLookSheet("", { saved: look }, bp)).toBe("");
  expect(partLookSheet("", [{ type: "InPageProgress" }, { type: "InPageProgress", look }], bp)).toBe("");
});
