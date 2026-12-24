import { expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { partLookSheet, roleById, themeLookSheet } from "../src/public/leadgen/look";

it("marks the decorations before each answer card media element", () => {
  const outOfFlowBefore = ".lg-card-check,.lg-card-badge";
  expect(roleById("answer_picture")?.elements).toEqual([
    { part: "part-choice", selector: ".lg-card-icon", outOfFlowBefore },
    { part: "part-picture-answers", selector: ".lg-card-img", outOfFlowBefore },
    { part: "part-picture-answers", selector: ".lg-card-img-placeholder", outOfFlowBefore },
    { part: "part-picture-answers", selector: ".lg-card-icon", outOfFlowBefore },
  ]);
});

it("shares loading step width only on the label", () => {
  expect(roleById("chart_label")?.elements.filter(el => el.part === "part-loading-steps")).toEqual([
    { part: "part-loading-steps", selector: "span[data-lg-step-label]", sizedItem: "share" },
    { part: "part-loading-steps", selector: "span[data-lg-step-status]" },
  ]);
});

// The words' colour comes by the chart's variable: their fill reads it.
it("limits line chart SVG text to visibility, glyph styles and offsets", () => {
  expect(roleById("chart_label")?.elements).toContainEqual({
    part: "part-line-chart", selector: "div.lg-dyn-visual--line svg > text",
    only: ["box.visible", "text.font", "text.size", "text.scale", "text.weight", "text.letter_spacing",
      "text.case", "text.italic", "text.decoration", "text.smoothing", "place.offset_x", "place.offset_y"],
  });
});

it("emits zero sheet bytes without stored look values", () => {
  const bp = getFunnelDesign().breakpoints;
  const look = { answer_picture: {}, chart_label: {} };
  expect(themeLookSheet("", undefined, bp)).toBe("");
  expect(themeLookSheet("", { saved: look }, bp)).toBe("");
  expect(partLookSheet("", [{}, { look }], bp)).toBe("");
});
