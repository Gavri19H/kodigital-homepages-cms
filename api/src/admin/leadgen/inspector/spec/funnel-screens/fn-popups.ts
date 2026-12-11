import type { ScalarBinding } from "../../types";
import { collector, screen } from "./shared";

export const entry = "fn-popups";
const popups = screen(entry);
const { bindings, pendingReasons, bind } = collector();

// The Pop-ups tab keeps its rule picker, typed answer choices, screen IDs and Save together.
// Part-opened pop-ups are the computed, read-only rows of this same table (popups-tab-script.ts:344).
// The same panel carries the shared condition editor (#lg-l7-cond, popups-tab.ts:55) behind each rule's
// Set… for trigger.condition (popups-tab-script.ts:211 triggerEditor) and for show_when (:274 showWhen).
bind({
  kind: "widget", widget: "funnel-board", owner: "quote-area:popups", owns: [],
  config: { selector: "[data-l7-quote]" },
  covers: [
    ...popups("Opens", "Pop-ups in this funnel", "Pop-up"),
    ...popups("When", "Opens when", "Timer", "Seconds on the screen", "Question (for “after an answer”)", "Answer value",
      "Condition (for “a condition is true”)", "Only when"),
    ...popups("Where and how often", "On screens", "How often", "+ Add a pop-up rule"),
  ],
});
// Older overlap choices stay visible as Custom (kept) until the operator picks one of these.
export const popupOverlapBinding: ScalarBinding = {
  kind: "scalar", owner: "quote-area:popups", key: "K7b-25", path: "rules.$row.if_another_open",
  valueMap: [
    { option: "Wait, then open", stored: "wait_then_open" },
    { option: "Skip this time", stored: "skip_time" },
  ],
};
bindings[popups("Where and how often", "If another pop-up is open")[0]!] = popupOverlapBinding;

export { bindings, pendingReasons };
