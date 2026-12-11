import type { ControlId } from "./types";

// X1 (review M7, rule C-31 item 3): the catalogue-default rows (engine.ts catalogueDefaultCandidates) whose visitor
// output with the key absent is byte-equal to the output with the catalogue default written (renderComponent html and
// the public part data, on the live section parts of each type). Only these show the default pressed when absent.
// test/x1-default-equivalence.test.ts recomputes the set and fails on any difference.
export const ABSENT_IS_DEFAULT: ReadonlySet<ControlId> = new Set<ControlId>([
  "part-address/style/more-style/alignment",
  "part-amount/style/more-style/alignment",
  "part-beforeafter/style/shape",
  "part-car/style/more-style/alignment",
  "part-card/style/more-placement/alignment",
  "part-choice/style/more-style/alignment",
  "part-date/animation/when-the-live-line-appears",
  "part-date/style/more-style/alignment",
  "part-dropdown/style/more-style/alignment",
  "part-dropdown/style/text-in-the-box",
  "part-email/style/more-style/alignment",
  "part-foldout/animation/opening",
  "part-free-text/style/more-style/alignment",
  "part-headline/style/alignment",
  "part-highlight/style/alignment",
  "part-highlight/style/look",
  "part-highlight/style/tiles-per-row",
  "part-highlight/style/width",
  "part-iconlist/style/columns-on-phones",
  "part-multi-select/style/more-style/alignment",
  "part-name/style/more-style/alignment",
  "part-number/animation/when-the-live-line-appears",
  "part-number/style/live-line-look",
  "part-number/style/more-style/alignment",
  "part-phone/style/more-style/alignment",
  "part-picture-answers/style/more-style/alignment",
  "part-picture/style/alignment",
  "part-plan-stages/style/tabs-look",
  "part-scratch/animation/gift-appears",
  "part-slider/style/alignment",
  "part-subheadline/style/alignment",
  "part-tick-box/animation/when-the-answer-is-wrong",
  "part-tick-box/animation/when-ticked",
  "part-tick-box/style/alignment",
  "part-yes-no/style/alignment",
  "part-zip/style/more-style/alignment",
]);
