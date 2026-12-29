import { it } from "vitest";
import { run, type Case } from "./dyn-t03-rows";

const names = {
  1: "T480.1-1 P08:CT-F5",
  2: "T480.1-2 order:134",
  3: "T480.1-3 S0:ORDER-REFUSAL-WORDS",
  4: "T480.1-4 S0:AB-FUNNEL-NAMED-TWICE",
  5: "T480.1-5 P07:R7-035",
  6: "T480.1-6 S0:CHECK-LINE-CUT-390",
  7: "T480.1-7 S0:CANVAS-SUMMARY-OTHER-PLAN",
  8: "T480.1-8 S0:HIDDEN-LIST-OPENS-CONTENT",
  9: "T480.1-9 S0:HIDDEN-LIST-GONE",
  10: "T480.1-10 S0:LAYERS-WHEN-OVERLAP",
  11: "T480.1-11 order:172",
  12: "T480.1-12 order:89",
  13: "T480.1-13 S0:NAME-MARK-STAYS-390",
  14: "T480.1-14 S0:YES-NO-NAME-TOUCHES-390",
  15: "T480.1-15 P07:R8-130",
  16: "T480.1-16 P01:P01-REG-PIN-FOOTER",
  17: "T480.1-17 order:209",
  18: "T480.1-18 P09:R8-141",
  19: "T480.1-19 order:159",
  20: "T480.1-20 order:143",
  21: "T480.1-21 P01:P01-REG-GATE-JOIN-ABSENT",
  22: "T480.1-22 P01:P01-REG-GATE-CAPTURE-SHA",
  23: "T480.1-23 order:129",
  24: "T480.1-24 P01:ST-203",
} as const;

export function row(id: keyof typeof names, width: number | null, action: string, prove: (c: Case) => Promise<void>) {
  const title = [names[id], action, width].filter(Boolean).join(" ");
  it(title, () => run(title, prove), 120_000);
}

