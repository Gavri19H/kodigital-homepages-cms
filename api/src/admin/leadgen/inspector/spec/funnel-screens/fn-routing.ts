import { collector, screen } from "./shared";

export const entry = "fn-routing";
const routing = screen(entry);
const { bindings, pendingReasons, bind, defer } = collector();

bind({
  kind: "widget", widget: "funnel-routing", config: { selector: "[data-rules-rail]" }, owns: [],
  covers: [
    ...routing("Rule", "Routing rules", "Rule name", "Checked at", "Priority", "Match", "Conditions", "Rule is on", "Save rule"),
    ...routing("Then", "Send to funnel", "Funnel", "Traffic tag", "Tag", "Facebook value multiplier",
      "Multiply the Facebook value by", "Redirect a share of visitors", "Share", "Redirect to",
      "Present only this offer", "Offer to present"),
  ],
});
defer(routing("Redirect and eligibility"),
  "NEEDS: link that follows the funnel's selected auction (LinkBinding is a static URL, render.ts:295; today's dialog link funnel.ts:596)");

export { bindings, pendingReasons };
