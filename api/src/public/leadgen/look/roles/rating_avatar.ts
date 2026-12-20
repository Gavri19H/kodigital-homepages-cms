import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "rating_avatar", label: "Rating avatar", owner: "S3",
  elements: [
    { part: "part-rating", selector: "[data-lg-rating-avatar]" },
    { part: "part-reviews", selector: "[data-lg-rating-avatar]" },
  ],
};
