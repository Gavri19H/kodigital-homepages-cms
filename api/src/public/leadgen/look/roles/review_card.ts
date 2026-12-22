// Look role "review_card" (draw-api v1 §5): one review of a Reviews part (stored type Reviews → part-reviews,
// dynamic/r6-m02/looks.ts:72). Selectors verified in today's code: each review is `<figure data-lg-review-card>`
// (dynamic/reviews/render.ts:72), drawn in one of these containers —
// stack (and carousel before its deck mounts, and every place without the Slides pack): direct children of the part
// root `<div data-lg-dyn="Reviews">` (components/presets.ts:6144), block flow (render.ts:66 spaces them with an inline
// margin); grid: direct children of `.lg-grid-container` (render.ts:75, a grid; client/css.ts:5 and pack.ts:19 read it);
// carousel on the visitor page: the Slides pack moves the cards into `[data-lg-slide-track]` (dynamic/l3/client/
// slides.ts:110 + :121-124; a grid or, with peek, a flex row, :57 / :71), or, with a scroll time, into `[data-lg-marquee]`
// (slides.ts:519-524; a flex row, :50). Picked / hover / pressed / off / wrong: today's markup has none (hidden cards,
// pack.ts:53-54, are not a state), so no states.
import type { RoleDef } from "../roles";

const STACK = '[data-lg-dyn="Reviews"] > [data-lg-review-card]';
const GRID = ".lg-grid-container > [data-lg-review-card]";
const SLIDES = "[data-lg-slide-track] > [data-lg-review-card]";
const MARQUEE = "[data-lg-marquee] > [data-lg-review-card]";
// R-k: the row-based containers the cards sit in, so the gap between cards spaces rows, never cards of one row.
const GRID_LIST = ".lg-grid-container";
const SLIDES_LIST = "[data-lg-slide-track]";
const MARQUEE_LIST = "[data-lg-marquee]";

export const role: RoleDef = {
  id: "review_card", label: "Review card", owner: "S4",
  elements: [
    { part: "part-reviews", selector: STACK },
    { part: "part-reviews", selector: GRID, list: GRID_LIST },
    { part: "part-reviews", selector: SLIDES, list: SLIDES_LIST },
    { part: "part-reviews", selector: MARQUEE, list: MARQUEE_LIST },
  ],
};
