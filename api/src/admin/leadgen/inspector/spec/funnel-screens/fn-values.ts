import { collector, screen } from "./shared";

export const entry = "fn-values";
const values = screen(entry);
const { bindings, pendingReasons, bind, defer } = collector();

// The Variables editor holds the selected calculation/timer and its revision until Save.
// readTree wraps/unwraps the selected expression for Round to (dynamic/l1/variables-tab.ts:449–473).
// applyTimer combines both inputs into the one stored duration (:557–572).
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:variables", owns: [],
  config: { selector: "[data-l1-vars]" },
  covers: [
    ...values("Calculation", "Name", "If", "Then", "Else", "Round to", "Unit follows the question",
      "Example with the sample visitor", "Save calculation"),
    ...values("Timer", "Name", "Timer starts", "Minutes", "Seconds", "Save timer"),
    ...values("Samples", "Sample answers"),
    ...values("Save", "Save values"),
  ],
});
defer(values("Calculation", "Calculations and timers"),
  "NEEDS: Duplicate for a selected calculation or timer (variables-tab.ts:288 provides Edit and Remove)");
defer(values("Calculation", "Kind", "From", "Answer → words shown", "When empty"),
  "NEEDS: K5b-39 calculation editor for answer_words and points_total, including their picked inputs and lookup maps");
defer(values("Timer", "At zero, also"),
  "NEEDS: K5b-36 timer outcome picker that sets or clears at_zero_screen together with at_zero");
bindings[values("Timer", "At zero, set where it lives today (read-only here)")[0]!] = {
  kind: "readonly", owner: "quote-area:variables", source: "computed", describe: "Timer uses in pop-ups and price lists",
  href: "#tab=dyn-popups",
};

export { bindings, pendingReasons };
