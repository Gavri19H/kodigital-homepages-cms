import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "compare_handle", label: "Compare handle", owner: "S5",
  elements: [
    { part: "part-beforeafter", selector: "[data-lg-compare-handle]" },
    { part: "part-beforeafter", selector: "[data-p06-compare-handle]" },
  ],
};
