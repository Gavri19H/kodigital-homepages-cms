const cases = [
  "T446.1-1 S0:CHECK-MISSES-AUCTION",
  "T446.1-2 S0:BLOCKED-ONE-OF-TWO",
  "T446.1-3 S0:CHECKS-SAME-LINES",
  "T446.1-4 S0:CHECKS-OTHER-TABS",
  "T446.1-5 S0:CANVAS-MISSING-LABEL-WORDS",
  "T446.1-6 S0:DELETED-TARGET-WORDS",
  "T446.1-7 S0:WARNING-ENDS-IN-CODE",
  "T446.1-8 S0:NO-HEADLINE-NUMBER",
  "T446.1-9 S0:LAUNCH-LIST-SMALL",
  "T446.1-10 S0:LAUNCH-WARNING-NO-FIX",
  "T446.1-11 S0:LANDER-CHECK-WORDS",
  "T446.1-12 S0:OLD-FINDING-WORDS",
  "T446.1-13 S0:QUESTION-SECTION-NAME",
  "T446.1-14 S0:AUCTION-GONE-EMPTY-BOX",
  "T446.1-15 S0:CHECK-ENGINE-LINE",
  "T446.1-16 S0:MENU-READY-GREEN",
  "T446.1-17 S0:CHECKS-COUNT-AFTER-REMOVE",
  "T446.1-18 S0:SECTION-CHECK-WORDS",
  "T446.1-19 S0:LAUNCH-RARE-WORDS",
  "T446.1-20 S0:CHECKS-UNKNOWN-TABLE",
  "T446.2-21 S0:LAST-NEW-SETTING",
  "T446.2-22 S0:ANSWER-REMOVE-ENGINE-409",
  "T446.2-23 S0:AB-PREVIEW-LOSING-VERSION",
  "T446.2-24 S0:PAYPRO-SPLIT-KEY",
  "T446.2-25 S0:PLAN-WITHOUT-CURRENCY",
  "T446.2-26 S0:JUMP-WARNING-TYPED",
] as const;

export const title = (number: number, width?: number) =>
  cases[number - 1]! + (width ? " " + width : "");

export function verify(action: string, faults: string[]) {
  if (faults.length) throw new Error(action + " — " + faults.join(" | ").replace(/\s+/g, " "));
}

export function short(text: string) {
  return !!text.trim() && text.trim().split(/\s+/).length <= 12 && !/…|\.\.\./.test(text);
}
