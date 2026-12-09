import type { EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-timer",
  bindings: {},
  pendingReasons: {
    // Catalogue: "Stuck to the top or bottom (today’s stick-to-screen setting)". dynamic/l3/options.ts L3_STICK_TYPES
    // (containers + ContinueButton) rejects a Timer node, and the Timer type is not registered in this lane yet.
    "part-timer/style/position":
      "NEEDS: L6a-37 (stick group accepts Timer nodes) and L7b-16 (Timer type). Bind props.dyn.stick.to: In place = absent, top, bottom.",
    // Catalogue: "Hours, minutes, seconds and words under the digits (the Funnel › Values timer formats)".
    // l1/formats.ts timer ids: hmmss = Hours + Minutes + Seconds, mmss = Minutes + Seconds, minutes = Minutes.
    "part-timer/content/show":
      "NEEDS: L7b-16 Timer model to store a Values timer format id (hmmss / mmss / minutes); it stores only timer_id and digits_look.",
    "part-timer/content/words-under-the-digits":
      "NEEDS: a stored Timer field for the words under the digits; the L7b-16 Timer model stores only timer_id and digits_look.",
  },
  typeMap: {},
};
