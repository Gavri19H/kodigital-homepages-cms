import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "review_byline", label: "Review byline", owner: "S4",
  elements: [{ part: "part-reviews", selector: "[data-lg-review-name]" }],
};
