// Look role "review_text" (draw-api v1 §5): the body text of one review of a Reviews part (stored type Reviews →
// part-reviews, dynamic/r6-m02/looks.ts:72). Selector verified in today's code: `<blockquote data-lg-review-text>`
// (dynamic/reviews/render.ts:43), inside the review card (render.ts:60 / :64 / :72). Not this role: the reviewer's name
// `[data-lg-review-name]` (render.ts:52), the date / country / verified tick (render.ts:37-39), the stars (render.ts:48)
// and the More / Less button the Reviews pack adds under a cut text (client/pack.ts:63-77). No states in today's markup.
import type { RoleDef } from "../roles";

const TEXT = "[data-lg-review-text]";

export const role: RoleDef = {
  id: "review_text", label: "Review text", owner: "S4",
  elements: [
    { part: "part-reviews", selector: TEXT },
  ],
};
