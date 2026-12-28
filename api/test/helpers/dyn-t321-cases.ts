// Keep the order keys visible even when several checks share an editor.
export const rows = [
  "T321.1-1 order:8",
  "T321.1-2 P07:R3-02",
  "T321.1-3 P07:R8-042",
  "T321.1-4 order:56",
  "T321.1-5 P07:R7-284",
  "T321.1-6 P07:R7-241",
  "T321.1-7 S0:TIMER-SENTENCES-TOUCH",
  "T321.1-8 S0:PANEL-UNDER-NOTES",
  "T321.1-9 S0:PANEL-LONG-CHOICES",
  "T321.1-10 S0:PANEL-OWN-VIEWS-WORDS",
  "T321.1-11 S0:BOX-WITHOUT-NAME",
  "T321.2-12 S0:WIDTH-L-WORD",
  "T321.2-13 S0:PANEL-POSITION-WORDS",
  "T321.2-14 S0:ANALYTICS-ID-PLACEHOLDER",
  "T321.2-15 S0:ANSWER-EXAMPLE-REPEATS",
  "T321-save-panel-1",
  "T321-save-panel-2",
  "T321-save-panel-3",
  "T321-save-panel-4",
  "T321-save-panel-5",
  "T321-save-panel-6",
  "T321-longest-panel-checkout",
  "T321-longest-panel-button-lists",
  "T321-longest-panel-head",
  "T321-longest-panel-names",
  "T321-longest-panel-more",
  "T321-longest-panel-answers",
  "T321-longest-panel-section",
  "T321-longest-panel-popup",
  "T321-longest-panel-text",
] as const;
export const widths = [390, 1280] as const;

export function title(index: number, action: string, width: number) {
  return [rows[index - 1], action, width].join(" ");
}

export function report(action: string, issues: string[]) {
  if (issues.length) throw Error((action + " — " + [...new Set(issues)].join(" | ")).replace(/\s+/g, " "));
}
