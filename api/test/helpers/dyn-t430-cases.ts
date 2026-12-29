// Keep the queue identifiers stable in CI, including independent failures on a shared page.
const names = ['',
  "T430.1-1 order:197",
  "T430.1-2 S0:TEXT-SIZE-EMPTY-SAYS-NOTHING",
  "T430.1-3 S0:EVENT-BUTTON-LOOK",
  "T430.1-4 S0:HIGHLIGHT-SIZE-TWO-VALUES",
  "T430.1-5 S0:SIZE-WORD-NO-RESET",
  "T430.1-6 S0:TEXT-REFUSAL-NO-LIMITS",
  "T430.1-7 P02:ST-155",
  "T430.1-8 S0:TEXT-SIZE-AND-FOLD-SIZE",
  "T430.1-9 P06:R8-191",
  "T430.1-10 S0:TEXT-WEIGHT-RAW-BOX",
  "T430.2-11 P09:R6B-23",
  "T430.2-12 S0:FONT-LIBRARY",
  "T430.3-13 P06:R6A-23",
  "T430.3-14 P02:ST-156",
  "T430.3-15 P02:R4-04",
  "T430.3-16 P02:R7-087",
  "T430.3-17 P02:OM-03",
  "T430.3-18 order:68",
  "T430.3-19 P05:ST-174",
];
export const widths = [390, 1280] as const;
export function title(row: number, width?: number) {
  return names[row]! + (width ? " " + width : "");
}

export function check(action: string, seen: unknown, expected: string, ok: unknown): asserts ok {
  if (!ok) throw Error(action + " → saw " + String(JSON.stringify(seen)).slice(0, 260) + ", expected " + expected);
}
