import { it } from "vitest";

export const widths = [390, 1280] as const;
export type Width = typeof widths[number];

// One visit per fixture. Collect each observation independently, including when
// an earlier action is missing. The owning it reports only its own findings.
export class Findings {
  private errors = new Map<string, string[]>();
  async see(key: string, action: string, expected: string, observe: () => unknown | Promise<unknown>) {
    try {
      const result = await observe();
      if (result !== true) throw Error(typeof result === "string" ? result : JSON.stringify(result) ?? "nothing");
    } catch (error) {
      const seen = String(error instanceof Error ? error.message : error).replace(/\s+/g, " ").slice(0, 340);
      this.errors.set(key, [...this.errors.get(key) ?? [], action + " → saw " + seen + ", expected " + expected]);
    }
  }
  report(key: string) {
    const errors = this.errors.get(key);
    if (errors) throw Error(errors.join(" | "));
  }
  cases(keys: string[], width: Width, run: () => Promise<unknown>, timeout = 90000) {
    let visit: Promise<unknown> | undefined;
    for (const key of keys) it(key + " " + width, async () => {
      await (visit ??= run());
      this.report(key);
    }, timeout);
  }
}
export const keys = {
  1: "T424.1-1 P06:OL-39",
  2: "T424.1-2 S0:HEADER-LOOK-HIDES-TEXT",
  3: "T424.1-3 S0:FRAME-RETRY-OWN-CONFLICT",
  4: "T424.1-4 S0:HEADER-COUNTER-NARROW",
  5: "T424.1-5 S0:PINNED-BAR-GAP",
  6: "T424.1-6 S0:PINNED-BAR-EDGE",
  7: "T424.1-7 P06:CT-F6",
  8: "T424.1-8 S0:SCREEN-KEEP-ON-TOP-HELD",
  9: "T424.2-9 S0:LEAVE-ROW-CLOSED-AFTER-MOVE",
  10: "T424.2-10 S0:NO-QUESTION-LEAVES-NO-ROW",
  11: "T424.2-11 S0:ROW-OLD-EDITOR-FORM",
  12: "T424.2-12 S0:ROW-TWO-PAIRS-SPLIT",
  13: "T424.2-13 S0:BESIDE-TEXT-NEIGHBOUR",
  14: "T424.2-14 S0:ACCOUNT-FORM-BESIDE-ALONE",
  15: "T424.2-15 S0:ROW-ALIGNMENT-NOT-SET",
  16: "T424.2-16 S0:ROW-MIDDLE-GROUP-REFUSED",
  17: "T424.2-17 S0:ROW-GROWS-TO-FOUR",
  18: "T424.2-18 S0:EMAIL-ROW-LOST-BY-MOVE",
  19: "T424.2-19 S0:KEEP-ON-PHONES-FIRST-LEAVES",
  20: "T424.2-20 S0:BESIDE-WIDTH-SQUEEZE",
  21: "T424.2-21 S0:CARD-ROW-ODD-VALUE",
  22: "T424.3-22 P05:TR-020",
  23: "T424.3-23 P05:CP-E80",
  24: "T424.3-24 P01:P01-SPACE-SHEET",
} as const;
