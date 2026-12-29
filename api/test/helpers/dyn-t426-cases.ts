import { it } from "vitest";

const cases = ["" ,
  "T426.1-1 S0:CANVAS-FIRST-DRAW",
  "T426.1-2 S0:CANVAS-VARIABLE-WIDTH",
  "T426.1-3 S0:CANVAS-SUMMARY-BOXED",
  "T426.1-4 S0:CANVAS-PLANS-DESKTOP",
  "T426.1-5 S0:CANVAS-SHOWS-BACK",
  "T426.1-6 S0:GROUP-NO-CANVAS",
  "T426.1-7 S0:SPACE-ABOVE-NUMBER",
  "T426.1-8 S0:POPUP-SMALL-CANVAS-LOWER",
  "T426.1-9 S0:POPUP-INSET-CANVAS",
  "T426.1-10 S0:CANVAS-RETRY-SAYS-NOTHING",
  "T426.1-11 S0:CANVAS-REVIEWS-STACKED",
  "T426.1-12 S0:CANVAS-SCALE-NUMBER-BREAKS",
  "T426.1-13 S0:C13-CANVAS",
  "T426.1-14 S0:CANVAS-FOUR-LOOKS-UNDRAWN",
  "T426.1-15 S0:TICKBOX-AUTO-HEIGHT-CANVAS",
  "T426.1-16 S0:CANVAS-UNIT-SWITCH",
  "T426.1-17 S0:CANVAS-LATE-DRAWING",
  "T426.2-18 P05:HO-190",
  "T426.2-19 order:177",
  "T426.2-20 P01:R6A-04",
  "T426.2-21 P01:OM2-04",
  "T426.2-22 P06:ST-110",
  "T426.2-23 P01:P01-PREVIEW-SCREEN",
  "T426.2-24 P06:TR-086",
];
export type Width = 390 | 1280;
export const widths = [390, 1280] as const;
export function row(n: number, width: Width, press: string, test: () => Promise<void> | void) {
  it(cases[n] + " " + width + " " + press, async () => {
    try { await test(); }
    catch (error) { throw Error(press + " → " + String(error).replace(/\s+/g, " ")); }
  }, 90_000);
}
export function verdict(errors: string[]) {
  if (errors.length) throw Error(errors.join(" | "));
}
