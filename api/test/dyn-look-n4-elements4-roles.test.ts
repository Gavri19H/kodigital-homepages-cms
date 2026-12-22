import { expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { partLookSheet, roleById, themeLookSheet } from "../src/public/leadgen/look";

it("marks only the plain divider stroke as a shrinking item", () => {
  expect(roleById("divider")?.elements.filter(el => el.sizedItem)).toEqual([
    { part: "part-divider", selector: ".lg-spacer.lg-spacer-line > span:not(.lg-divider-row)", sizedItem: "shrink" },
  ]);
});

it("keeps the regular number field and limits shared sizing to its proxies", () => {
  expect(roleById("input")?.elements.filter(el => el.part === "part-number")).toEqual([
    { part: "part-number", selector: ".lg-input" },
    { part: "part-number", selector: ".lg-input:where([data-l2-proxy])", sizedItem: "share",
      only: ["size.width", "size.basis", "place.bleed", "box.pad.left", "box.pad.right"] },
  ]);
});

it("limits the segment gap to the progress frame", () => {
  const frame = '.lg-frame-region.lg-frame-progress[data-frame-region="progress"]';
  expect(roleById("progress_row")?.elements).toEqual([
    { part: "frame", selector: frame },
    { part: "frame", selector: frame + " [data-lg-dyn-progress] > :has(> [data-lg-dyn-seg])", only: ["place.gap"] },
  ]);
});

it("emits zero sheet bytes without stored look values", () => {
  const bp = getFunnelDesign().breakpoints;
  const look = { divider: {}, input: {}, progress_row: {} };
  expect(themeLookSheet("", undefined, bp)).toBe("");
  expect(themeLookSheet("", { saved: look }, bp)).toBe("");
  expect(partLookSheet("", [{}, { look }], bp)).toBe("");
});
