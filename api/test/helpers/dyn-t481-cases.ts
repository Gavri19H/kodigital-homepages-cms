import { it } from "vitest";

const cases: Record<number, string> = {
  1: "T481.1-1 order:130",
  2: "T481.1-2 P01:P01-REG-GFAST-MINORS",
  3: "T481.1-3 order:101",
  4: "T481.1-4 S0:BUCKET-CUT-ANSWER-RELOAD",
  5: "T481.1-5 S0:CANVAS-TEXT-BEHIND-QUESTION",
  6: "T481.1-6 S0:SAVE-LIGHTS-AGAIN-AFTER-WARNING",
  7: "T481.1-7 order:140",
  8: "T481.1-8 S0:CAR-SAVED-ID-WARNS-TWICE",
  9: "T481.1-9 S0:CAR-UNDO-AFTER-OTHER-RENAME",
  10: "T481.1-10 S0:THEMES-UNDO-EMPTY-SAYS-SAVED",
  11: "T481.1-11 S0:LOOK-PICKED-PART-GREY",
  12: "T481.1-12 S0:THEMES-TAB-NAMES-LONG",
  13: "T481.1-13 P06:TR-080",
  14: "T481.1-14 P07:TR-085",
  15: "T481.1-15 P05:CT-X58",
  16: "T481.1-16 S0:RELOAD-ZIP-EMPTY",
  17: "T481.1-17 S0:CHECKOUT-NO-RETRY-AFTER-REFUSAL",
  18: "T481.1-18 S0:BACK-FROM-BANK",
  19: "T481.1-19 S0:DOUBLE-PRESS-NEXT-SCREEN",
  20: "T481.1-20 S0:CARD-CREATE-500",
  21: "T481.1-21 P06:CT-B5",
  22: "T481.1-22 P06:ST-141",
  23: "T481.1-23 P06:R8-111",
  24: "T481.1-24 S0:RENEWAL-NEXT-SCREEN",
};

export function proof(id: number, width: number, action: string, run: () => Promise<void>) {
  it(cases[id] + " " + action + " " + width, { timeout: 120_000 }, async () => {
    try {
      await run();
    } catch (error) {
      const seen = String(error).replace(/\s+/g, " ").slice(0, 650);
      throw new Error(action + " at " + width + " — saw " + seen);
    }
  });
}
