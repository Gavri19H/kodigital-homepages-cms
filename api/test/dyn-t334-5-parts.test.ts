import { describe } from "vitest";
import { partCases, type PartRow } from "./helpers/dyn-t334-page";

const rows: PartRow[] = [
  ["P05:U237", "in-page-progress", ["look", "Filled circles"], ["labels", "Above the steps"]],
  ["P05:U331", "picture", ["corners", "Round"], ["exact-width", "151"]],
  ["P05:U360", "scratch", ["cover-pattern", "Stripes"], ["cover-pattern", "Sparkles"]],
  ["P05:U398", "slides", ["navigation", "Tabs"], ["navigation", "Arrows"]],
  ["P05:U413", "sticky", ["background", "See-through"], ["background", "Card colour"]],
  ["P05:U427", "story", ["look", "Card"], ["look", "Full-screen photo"]]
];

for (const width of [390, 1280]) describe(width + "px", () => partCases(rows, width));
