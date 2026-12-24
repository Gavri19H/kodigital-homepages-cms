// Look role "big_number" (draw-api v1 §5): the large figure a part shows. Selectors verified in today's code (paths
// under api/src/public/leadgen/dynamic): Highlight / big stat — the number line `figure.lg-dyn-highlight > strong`
// (highlight/render.ts:74; it carries the number's size and weight, its digits `span[data-hl-value]` :26 are filled
// inside it by highlight/client/pack.ts:73). A tile's value `b[data-hl-tile-value]` (:37) is not one: Number size, weight
// and colour never reached the tiles (r6-p05/highlight-look.ts, `> strong`); Timer — the clock line
// `div[data-lg-timer-digits]` (timer/render.ts:61, kept by timer/client/pack.ts:153, which redraws only its children;
// the single digits lose their data-lg-timer-digit mark while flipping, pack.ts:112, and the ":" between them is a
// plain span, so the line is the element); Rating — the score `span[data-lg-rating-score]` (l6/rating.ts:280) and a
// store badge's score `strong[data-lg-rating-badge-score]` (:243); Ring loader — the count the browser appends to the
// ring's box `.lg-dyn-visual--ring` (l6/visual-def.ts:37; l6/client/core.ts:233/:244), narrowed to the ring because
// line, scale and bars charts draw the same count element. No states.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "big_number", label: "Big number", owner: "S3",
  elements: [
    { part: "part-highlight", selector: "figure.lg-dyn-highlight > strong" },
    { part: "part-timer", selector: "div[data-lg-timer-digits]" },
    { part: "part-rating", selector: "span[data-lg-rating-score]" },
    { part: "part-rating", selector: "strong[data-lg-rating-badge-score]" },
    { part: "part-ring-loader", selector: "div.lg-dyn-visual--ring > div[data-lg-dyn-count]" },
  ],
};
