import type { RoleDef } from "../roles";

export const role: RoleDef = { id: "rating_mark", label: "Rating mark", owner: "S3", elements: [{ part: "part-rating", selector: "[data-lg-rating-star]" }] };
