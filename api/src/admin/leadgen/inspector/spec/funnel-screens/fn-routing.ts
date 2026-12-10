import { collector, screen } from "./shared";

export const entry = "fn-routing";
const routing = screen(entry);
const { bindings, pendingReasons, bind } = collector();

bind({
  kind: "widget", widget: "funnel-routing", config: { selector: "[data-rules-rail]" }, owns: [],
  covers: [
    ...routing("Rule", "Routing rules", "Rule name", "Checked at", "Priority", "Match", "Conditions", "Rule is on", "Save rule"),
    ...routing("Then", "Send to funnel", "Funnel", "Traffic tag", "Tag", "Facebook value multiplier",
      "Multiply the Facebook value by", "Redirect a share of visitors", "Share", "Redirect to",
      "Present only this offer", "Offer to present"),
  ],
});
// M08: eligibility and redirect rules live on the auction the funnel selects (Funnel settings › Auction,
// quotes-tabs/funnel.ts:596). Every row of this tab is a link that follows that auction's rules editor
// (/admin/leadgen/auction/<id>/edit?tab=rules); render.ts draws "follow:" links, widgets/r6/m08.ts resolves them per
// funnel (C-9: the funnels that use the section when no funnel is open).
for (const id of routing("Redirect and eligibility")) bindings[id] = { kind: "link", to: "follow:auction-rules" };

export { bindings, pendingReasons };
