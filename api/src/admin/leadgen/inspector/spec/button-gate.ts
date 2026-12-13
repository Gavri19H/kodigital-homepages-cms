import type { ScalarBinding } from "../types";

// One gate per section, including when the frame supplies its Continue button.
export const buttonGate = {
  // A pick replaces the whole timing object. Always clears it. A timer is kept until the operator picks.
  // prepareButtonTimingField resolves "When a part finishes" to the screen's visual or slide deck.
  canBeTapped: {
    kind: "scalar", owner: "section", path: "continue_timing", key: "existing:continue_timing (l4/continue-timing.ts:15)",
    absentOption: "Always",
    valueMap: [
      { option: "When the answers on this screen are valid", stored: { mode: "valid_answers" } },
      { option: "When a part finishes", stored: { mode: "visual", after: "unlock" } },
    ],
  },
  delay: {
    kind: "scalar", owner: "section", path: "dyn.continue_delay_s", key: "existing:dyn.continue_delay_s (l4/continue-timing.ts)",
    absentOption: "", pruneEmpty: true, number: { min: 0, max: 120, step: 0.1 },
  },
  whichPart: {
    kind: "scalar", owner: "section", path: "continue_timing.part", key: "K5b-43", absentOption: "",
  },
  untilThen: {
    kind: "scalar", owner: "section", path: "continue_timing.until", key: "K5b-44",
    valueMap: [
      { option: "Dimmed", stored: "dimmed" },
      { option: "Hidden", stored: "hidden" },
    ],
  },
} satisfies Record<string, ScalarBinding>;
