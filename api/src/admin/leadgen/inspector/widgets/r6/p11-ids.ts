// Leaf module: NO imports. Widget ids of full-editor slice P11, in registration order (widgets/ids.ts appends them).
// Reserved names: "r6-p11", "r6-p11-2", "r6-p11-3". Add an id here in the same commit that registers it in ./p11.ts.
// r6-p11: Reviews slide deck. r6-p11-2: the answer toast's own settings. r6-p11-3: review rows and their rules.
export const IDS: readonly string[] = ["r6-p11", "r6-p11-2", "r6-p11-3"];

// Control ids of the three widgets (spec/motion/part-reviews.ts and part-answer-toast.ts bind them).
const R = "part-reviews/";
const T = "part-answer-toast/";
export const REVIEWS_DECK_ROW = R + "animation/slides";
export const REVIEWS_DECK_COVERS = [
  R + "animation/seconds-per-slide", R + "animation/on-phones-visitors-can-swipe",
  R + "animation/more-motion/slides-move", R + "animation/more-motion/time-for-one-full-round-continuous-scroll",
  R + "animation/more-motion/slide-change", R + "animation/more-motion/slide-change-takes",
  R + "animation/more-motion/next-card-peeks-in", R + "animation/more-motion/wait-before-the-first-slide",
  R + "animation/more-motion/move-between-cards-with", R + "animation/more-motion/pause-while-touched",
] as const;
export const REVIEWS_ROWS = R + "content/reviews";
export const REVIEWS_RULES = R + "action/show-a-review-only-when";
export const TOAST_ROW = T + "style/look";
export const TOAST_COLOUR_ROWS = {
  bar_colour: T + "style/bar-colour",
  icon_colour: T + "style/icon-colour",
} as const;
export const TOAST_TEXT_SIZE_ROW = T + "style/text-size";
export const TOAST_COVERS = [
  T + "content/after-an-answer-to", T + "content/values-from-answers", T + "content/advanced/raw-part-data", T + "content/advanced/saved-looks",
  ...Object.values(TOAST_COLOUR_ROWS), TOAST_TEXT_SIZE_ROW,
  T + "style/corners", T + "style/position", T + "style/width-in-its-row", T + "style/more-placement/height",
  T + "style/more-placement/side-by-side-with-the-next-part",
  T + "style/more-placement/fine-tune-position-up-to-48-px-each-way", T + "style/more-placement/pull-up-over-the-part-above",
  T + "style/more-placement/space-above-and-below-overrides-the-section-gap", T + "style/look-for-the-whole-funnel",
  T + "animation/how-it-appears", T + "animation/stays-for", T + "animation/how-it-leaves",
  T + "action/events-it-sends", T + "action/show-when", T + "action/name-in-reports",
] as const;
