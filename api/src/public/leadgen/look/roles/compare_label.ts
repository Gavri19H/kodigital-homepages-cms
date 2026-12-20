import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "compare_label", label: "Compare label", owner: "S5",
  elements: [
    { part: "part-beforeafter", selector: "[data-lg-compare-label] > small" },
    { part: "part-beforeafter", selector: "[data-lg-compare-label] > strong" },
  ],
};
