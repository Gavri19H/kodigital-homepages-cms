import { expect, it } from "vitest";
import { lookHeldControls, lookPanelRole } from "../src/admin/leadgen/look-panel/model";

it("keeps the four unmapped segment controls editable with stored progress looks", () => {
  const held = lookHeldControls(["progress_row", "progress_track", "progress_label"]);
  const controls = ["step-look", "segment-gap", "segment-corners", "step-labels"]
    .map(name => `theme-progress/style/${name}`);
  expect(controls.filter(control => held.has(control))).toEqual([]);
});

it("keeps mapped alignment in the Looks panel and preserves behaviour holds", () => {
  const held = lookHeldControls(["progress_row", "review_text"]);
  const alignment = "theme-progress/look/alignment";
  const presets = lookPanelRole("progress_row").tabs.flatMap(tab => tab.presets);
  expect(presets.map(preset => preset.control)).toContain(alignment);
  expect(held.has(alignment)).toBe(false);
  expect(held.get("part-reviews/style/more-style/long-text")?.role).toBe("review_text");
  expect(lookHeldControls(["headline"]).has("theme-fonts/sizes/body-text-size")).toBe(true);
});
