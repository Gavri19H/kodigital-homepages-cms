import type { ControlId } from "./types";

// X1 (review M7, rule C-31 item 3): the catalogue-default rows (engine.ts catalogueDefaultCandidates) whose visitor
// output with the key absent is byte-equal to the output with the catalogue default written (renderComponent html and
// the public part data, on the live section parts of each type). Only these show the default pressed when absent.
// X9: plus the 23 rows whose html is equal but whose public part data differs, where the visitor runtime's reading of
// the key falls back, when absent, to the catalogue default value (the code line is named per row in the test).
// test/x1-default-equivalence.test.ts recomputes the set and fails on any difference.
export const ABSENT_IS_DEFAULT: ReadonlySet<ControlId> = new Set<ControlId>([
  "part-address/style/more-style/alignment",
  "part-amount/animation/when-the-answer-is-valid",
  "part-amount/style/more-style/alignment",
  "part-beforeafter/style/width",
  "part-car/style/answer-text-size",
  "part-car/style/more-style/alignment",
  "part-card/style/more-placement/alignment",
  "part-checkout/content/payment-methods/payment-method-picked-first",
  "part-choice/content/answer-order",
  "part-choice/style/answer-text-size",
  "part-choice/style/more-style/alignment",
  "part-date/style/more-style/alignment",
  "part-dropdown/style/more-style/alignment",
  "part-dropdown/style/text-in-the-box",
  "part-email/style/more-style/alignment",
  "part-foldout/animation/opening",
  "part-free-text/animation/when-the-answer-is-valid",
  "part-free-text/style/more-style/alignment",
  "part-get-app/content/buttons-shown",
  "part-headline/style/alignment",
  "part-highlight/style/alignment",
  "part-highlight/style/inside-a-tile",
  "part-highlight/style/tiles-per-row",
  "part-highlight/style/width",
  "part-multi-select/content/answer-order",
  "part-multi-select/style/answer-text-size",
  "part-multi-select/style/more-style/alignment",
  "part-name/animation/when-the-answer-is-valid",
  "part-name/style/more-style/alignment",
  "part-phone/style/more-style/alignment",
  "part-picture-answers/content/answer-order",
  "part-picture-answers/style/answer-text-size",
  "part-picture-answers/style/more-style/alignment",
  "part-reviews/content/order",
  "part-reviews/style/more-style/name",
  "part-reviews/style/more-style/stars",
  "part-slider/style/alignment",
  "part-story/animation/photo",
  "part-story/style/look",
  "part-subheadline/style/alignment",
  "part-table/style/alignment",
  "part-table/style/look",
  "part-table/style/text-size",
  "part-yes-no/style/alignment",
  "part-zip/style/more-style/alignment",
]);

// S0-0125, S0-0160: with nothing stored these don't draw the option the catalogue names as the default, so the panel
// must not show it as picked. undefined = no option stands picked until one is, and a pick is stored. A word here (for
// example "None") stands picked instead, and picking it stores nothing. Nothing stored keeps drawing what it drew.
export const SHOWN_WITH_NOTHING_STORED: Readonly<Record<ControlId, string | undefined>> = {
  "part-bars-chart/animation/bars-grow": undefined,
  "part-bars-chart/style/bar-thickness": undefined,
  "part-beforeafter/style/shape": undefined,
  "part-button/style/width": "Design default (up to 320 px when unpinned)",
  "part-date/animation/when-the-live-line-appears": undefined,
  "part-divider/style/line": undefined,
  "part-divider/style/line-width": undefined,
  "part-foldout/style/title-size": undefined,
  "part-number/animation/when-the-live-line-appears": undefined,
  "part-number/style/live-line-look": undefined,
  "part-plan-cards/style/picked-plan": undefined,
  "part-plan-stages/style/tabs-look": undefined,
  "part-scratch/animation/gift-appears": undefined,
  "part-slides/style/space-between-slides": undefined,
  "part-tick-box/animation/when-the-answer-is-wrong": undefined,
  "part-tick-box/animation/when-ticked": undefined,
  "part-tick-box/style/alignment": undefined,
};
