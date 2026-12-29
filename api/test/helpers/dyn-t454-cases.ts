import { it } from "vitest";

const cases = [
  "",
  "T454.1-1 S0:RULE-EMPTY-VALUE-SAVED",
  "T454.1-2 P09:R7-359",
  "T454.1-3 S0:SHOW-WHEN-THREE-BOXES",
  "T454.1-4 S0:RULE-SAYS-QUESTION",
  "T454.1-5 P09:R7-340",
  "T454.1-6 P09:R8-059",
  "T454.2-7 P09:ST-029",
  "T454.2-8 P07:R7-219",
  "T454.2-9 P09:R6B-17",
  "T454.3-10 S0:CANVAS-NUMBER-SAMPLE-RAW",
  "T454.3-11 P09:R7-389",
  "T454.3-12 P09:R7-017",
  "T454.3-13 P09:R7-383",
  "T454.4-14 P07:R8-044",
  "T454.4-15 P06:TR-131",
  "T454.4-16 S0:EXIT-OFFER-TWO-MOVES",
  "T454.4-17 P09:R7-292",
  "T454.4-18 P07:R7-422",
  "T454.4-19 order:4",
  "T454.5-20 P04:R8-135",
  "T454.5-21 P09:R7-282",
];

export function check(id: number, action: string, width: number | null, run: () => Promise<void> | void) {
  it([cases[id], action, width].filter(Boolean).join(" "), async () => {
    try {
      await run();
    } catch (error) {
      const detail = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 440);
      throw new Error(cases[id] + " " + action + " — " + detail);
    }
  }, 45_000);
}

export const widths = [390, 1280] as const;

