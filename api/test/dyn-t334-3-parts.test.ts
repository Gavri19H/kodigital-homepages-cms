import { describe } from "vitest";
import { partCases, type PartRow } from "./helpers/dyn-t334-page";

const rows: PartRow[] = [
  ["P05:U039", "beforeafter", ["exact-height", "148"], ["corners", "Rounded"]],
  ["P05:U109", "columns", ["split", "70 / 30"], ["space-between-parts", "Extra large"]],
  ["P05:U122", "divider", ["height", "Extra large"], ["line", "Thick"]],
  ["P05:U176", "foldout", ["look", "Cards"], ["look", "Plain"]],
  ["P05:U195", "grid", ["space-between-tiles", "Extra large"], ["columns-on-phones", "2"]],
  ["P05:U214", "group", ["background", "Soft wash"], ["space-between-parts", "Extra large"]],
];

for (const width of [390, 1280]) describe(width + "px", () => partCases(rows, width));
