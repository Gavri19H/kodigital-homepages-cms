import type { RoleDef } from "../roles";

// The mark is the outer tile or unboxed SVG, including when only half is filled.
export const role: RoleDef = {
  id: "rating_mark", label: "Rating mark", owner: "S3",
  elements: [
    { part: "part-rating", selector: "[data-lg-rating-star]" },
    { part: "part-reviews", selector: "[data-lg-rating-star]" },
  ],
};
