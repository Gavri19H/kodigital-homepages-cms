// With nothing stored the page draws none of these settings' options, so the panel shows nothing chosen until one is picked, and a pick is stored.
// Written out here, not read from the product (catalogue-defaults.ts SHOWN_WITH_NOTHING_STORED): a setting that falls off that list turns red here.
export const NOTHING_CHOSEN: ReadonlySet<string> = new Set([
  "part-bars-chart/animation/bars-grow", "part-bars-chart/style/bar-thickness", "part-beforeafter/style/shape", "part-date/animation/when-the-live-line-appears",
  "part-divider/style/line", "part-divider/style/line-width", "part-foldout/style/title-size", "part-number/animation/when-the-live-line-appears",
  "part-number/style/live-line-look", "part-plan-cards/style/picked-plan", "part-plan-stages/style/tabs-look", "part-scratch/animation/gift-appears",
  "part-slides/style/space-between-slides", "part-tick-box/animation/when-the-answer-is-wrong", "part-tick-box/animation/when-ticked", "part-tick-box/style/alignment",
]);
/** `pressed`: the option could be pressed on a part that stores nothing (a chosen one can't); `cleared`: the save stored nothing for it. */
export function chosenFaults(control: string, pressed: boolean, cleared: boolean): string[] {
  if (!NOTHING_CHOSEN.has(control)) return [];
  return !pressed ? ["the panel shows it as chosen while nothing is stored"] : cleared ? ["a pick of it stores nothing"] : [];
}
