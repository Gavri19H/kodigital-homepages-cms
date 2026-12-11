import type { ScalarBinding, WidgetBinding } from "../../types";
import { P17_PROVIDERS } from "../../widgets/r6/p17-ids";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-product-offer-split";
const shares = (label: string) => controlId(entry, "Offers and shares", label);
const rules = (label: string) => controlId(entry, "Rules", label);
const visitor = (label: string) => controlId(entry, "Try a visitor", label);
const usedBy = controlId(entry, "Used by", "Checkouts using this split");

function block(selector: string, ...covers: [string, ...string[]]): Record<string, WidgetBinding> {
  // The forms send their own commands. A picker, a try or a fill cannot contribute
  // a binder write to the saved members, rules or product offers.
  return { [covers[0]]: { kind: "widget", widget: "offers-legacy", owner: "offer", config: { selector }, covers, owns: [] } };
}

// addRule validates the POST's action before inserting this exact column
// (dynamic/l8/auction-handlers.ts:225–245). These are rule choices, not split shares.
export const splitRuleAction: ScalarBinding = {
  kind: "scalar", owner: "offer", path: "action", key: "existing:leadgen_dyn_auction_member_rules.action",
  valueMap: [
    { option: "Only for visitors who match", stored: "include_only" },
    { option: "Never for visitors who match", stored: "exclude" },
  ],
};

export const part: EntrySpecPart = {
  entry,
  bindings: {
    // Keep the share bar, inputs and submit button in the same form. The equal
    // button only fills the inputs and updates the total (dynamic/l8/ui-auction.ts:272–284).
    ...block("#l8-members-form", shares("Product offers"), shares("Product offer"), shares("Add"),
      shares("Share buttons"), shares("Make shares equal")),
    // The split editor starts with its own back link (ui-auction.ts:82).
    ...block("#l8-auction > a", shares("Back")),
    // The form draws the Rule chips and the rules builder for Visitors who match; it POSTs
    // each new rule itself (ui-auction.ts rule form, auction-handlers.ts addRule).
    ...block("#l8-rule-form", rules("Rules"), rules("Rule offer"), rules("Rule"), rules("Visitors who match"),
      rules("Rule buttons")),
    // Use the result status region that the real /try callback updates.
    ...block("#l8-try-form", visitor("Country"), visitor("State or region"), visitor("Visitor key"),
      visitor("Try"), visitor("Result")),
    // P17. The last Try (POST /dyn/l8/auctions/:id/try) explained with the saved members' shares: rules, offers left, pick.
    [visitor("Why this offer, step by step")]: { kind: "readonly", source: "computed",
      describe: P17_PROVIDERS.productSplitWhy },
    // A text-only readout would drop the actual section links supplied by checkoutsUsingSplit.
    ...block('[aria-labelledby="l8-checkouts-title"]', usedBy),
  },
  pendingReasons: {},
};
