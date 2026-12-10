import { collector, screen } from "./shared";

export const entry = "fn-values";
const values = screen(entry);
const { bindings, pendingReasons, bind } = collector();

// The Variables editor holds the selected calculation/timer and its revision until Save.
// readTree wraps/unwraps the selected expression for Round to (dynamic/l1/variables-tab.ts:449–473).
// applyTimer combines both inputs into the one stored duration (:557–572).
bind({
  kind: "widget", widget: "r6-p15-3", owner: "quote-area:variables", owns: [],
  config: { selector: "[data-l1-vars]" },
  covers: [
    ...values("Calculation", "Calculations and timers", "Name", "Kind", "From", "Answer → words shown", "When empty", "If", "Then", "Else", "Round to", "Unit follows the question",
      "Example with the sample visitor", "Save calculation"),
    ...values("Timer", "Name", "Timer starts", "Minutes", "Seconds", "At zero, also", "Save timer"),
    ...values("Samples", "Sample answers"),
    ...values("Save", "Save values"),
  ],
});
bindings[values("Timer", "At zero, set where it lives today (read-only here)")[0]!] = {
  kind: "readonly", owner: "quote-area:variables", source: "computed", describe: "Timer uses in pop-ups and price lists",
  href: "#tab=dyn-popups",
};

export { bindings, pendingReasons };
