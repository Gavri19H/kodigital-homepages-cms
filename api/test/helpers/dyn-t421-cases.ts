const labels = [
  "T421.1-1 S0:ACTIVITY-INTERNAL-WORD",
  "T421.1-2 S0:ADDON-PANEL",
  "T421.1-3 S0:SHOW-WHEN-HIDE-GAP",
  "T421.1-4 S0:LIVE-NOTE-PANEL-LONG",
  "T421.1-5 S0:PANEL-SMALL-PLACES",
  "T421.1-6 S0:AFTER-FOLD-MIXED",
  "T421.1-7 S0:PANEL-WHICH-FUNNEL-GONE",
  "T421.1-8 S0:PANEL-AFTER-DELETION",
  "T421.1-9 S0:PANEL-SECOND-FUNNEL-PICK",
  "T421.2-10 P07:R6A-07",
  "T421.2-11 order:123",
  "T421.2-12 P02:R4-06",
  "T421.2-13 S0:T40-MISSING-WORDS",
  "T421.2-14 order:127",
  "T421.2-15 P03:R4-05",
  "T421.2-16 S0:SECTION-USED-IN-NOTE",
  "T421.2-17 S0:SECTION-OUTLINE-TWICE",
  "T421.2-18 P04:R4-07",
  "T421.2-19 order:104",
  "T421.2-20 order:166",
  "T421.3-21 S0:BUTTON-OFF-ONE-LOOK",
  "T421.3-22 S0:OPEN-ROW-ONE-PIECE",
  "T421.3-23 S0:BOX-UNIT-ONE-PIECE",
  "T421.3-24 S0:PIECES-NEXT-PLACES",
  "T421.3-25 S0:SWITCH-ROW-ONE-PIECE",
] as const;

export function row(number: number, width?: number) {
  return labels[number - 1] + (width ? " " + width : "");
}

export function check(pressed: string, seen: unknown, expected: string, pass: boolean) {
  if (!pass) throw new Error((pressed + " → saw " + JSON.stringify(seen) + ", expected " + expected).replace(/\s+/g, " "));
}
