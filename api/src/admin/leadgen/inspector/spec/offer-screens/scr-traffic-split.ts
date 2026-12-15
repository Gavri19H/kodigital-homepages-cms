import { CATALOGUE } from "../../catalogue.generated";
import type { ReadOnlyBinding, ScalarBinding, WidgetBinding } from "../../types";
import { P17_FIELD_WIDGET, P17_PROVIDERS, P17_VISITOR_WIDGET } from "../../widgets/r6/p17-ids";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-traffic-split";
const catalogue = CATALOGUE.find(item => item.id === entry)!;
const tab = (name: string) => (label: string) => controlId(entry, name, label);

// Nested labels are scoped to their catalogue group, including Rule › Partner card match.
function group(tabName: string, groupName: string) {
  const id = controlId(entry, tabName, groupName);
  const children = catalogue.controls.find(item => item.id === id)!.items!;
  const fields = children.flatMap(child => child.items ?? [child]);
  return (label: string) => {
    const field = fields.find(item => item.label === label);
    if (!field) throw new Error(`Missing control in ${id}: ${label}`);
    return field.id;
  };
}

const offers = tab("Offers");
const who = tab("Who goes where");
const bucket = group("Who goes where", "Bucket");
const rules = tab("Rules");
const rule = group("Rules", "Rule");
const condition = group("Rules", "How a condition is built");
const visitor = tab("Try a visitor");
const raw = group("Try a visitor", "Advanced");
const settings = tab("Settings");
const card = tab("Card look");
const usage = tab("Used by");
const deletion = group("Used by", "Delete");
const reports = tab("Reports");
const list = tab("List");
const newSplit = group("List", "New split");

// Paths are relative to the record saved by this particular form (/offers, /buckets,
// /rules or /banner). Lists with their own row actions never replace an entire split.
function block(selector: string, owns: readonly string[], first: string, ...others: string[]): Record<string, WidgetBinding> {
  return {
    [first]: { kind: "widget", widget: "offers-legacy", owner: "offer", config: { selector }, owns, covers: [first, ...others] },
  };
}
// FULL-FN: a block the split editor draws only in some states says why it is missing (offers-legacy config.absent).
function stateBlock(selector: string, absent: string, owns: readonly string[], first: string, ...others: string[]): Record<string, WidgetBinding> {
  const binding = block(selector, owns, first, ...others)[first]!;
  return { [first]: { ...binding, config: { selector, absent } } };
}
// A split with buckets keeps its rules per share (ui-auctions.ts renderRulesPanel, Buckets list mode).
const perShare = "This split sorts visitors into buckets, so its rules belong to a share: open them with a share’s "
  + "“Open rules” in Who goes where › Buckets.";

function readout(describe: string, source: ReadOnlyBinding["source"] = "computed"): ReadOnlyBinding {
  return { kind: "readonly", owner: "offer", source, describe };
}

// FULL-FJ (C-22): the split's settings are their own record (GET/PATCH /auctions/:id, owner "traffic-split"), and the
// card look is the banner record (GET/PUT /auctions/:id/banner, owner "offer-banner"); the Studio registers a provider
// for each (widgets/r6/p17.ts), so neither save ever writes the other's fields.
function auctionField(path: string, options: Pick<ScalarBinding, "valueMap" | "absentOption" | "number"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "traffic-split", path, key: "existing:leadgen_auctions." + path, ...options };
}
function cardCopy(label: string, path: string, map?: Record<string, string>): Record<string, WidgetBinding> {
  const id = card(label);
  return { [id]: {
    kind: "widget", widget: P17_FIELD_WIDGET, owner: "offer-banner", owns: [path], covers: [id],
    config: map ? { path, options: Object.keys(map), stored: Object.values(map) } : { path },
  } };
}
function choices(values: Record<string, string>) {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}
// Settings PATCH columns and API booleans (db-types.ts:815,850).
const settingsFields: Record<string, ScalarBinding> = {
  [settings("Name")]: auctionField("auction_name"), // db-types.ts:818
  [settings("Quote it belongs to")]: auctionField("quote_id", { number: { min: 1, step: 1 } }), // :819, quote choices by id
  [settings("Type")]: auctionField("auction_type", { valueMap: choices({ // :822
    "Fixed prices, no partner request": "static", "Partners bid": "dynamic",
  }) }),
  [settings("Winner")]: auctionField("winner_logic", { valueMap: choices({ // :824
    "Highest bid": "highest_bid", "Average bid": "average_bid", "Sum of bids": "sum_bids",
  }) }),
  [settings("Lowest accepted bid")]: auctionField("floor_type", { valueMap: choices({ // :825
    "% of the top bid": "percentage_of_max", "A fixed amount": "absolute_bid",
  }) }),
  [settings("Lowest accepted bid value")]: auctionField("floor_value", { number: { min: 0, step: 0.01 } }), // :826
  [settings("Show")]: auctionField("multi_offer", { valueMap: choices({ // :828
    "The winner only": "disabled", "All, by bid": "enabled", "All, one per partner card": "enabled_unique",
  }) }),
  [settings("Use card timing and slot filling on dynamic pages")]: auctionField("dynamic_cards"),
  [settings("Cards appear")]: auctionField("render_mode", { valueMap: choices({ // :833
    "All at once": "all_at_once", "One by one": "progressive",
  }) }),
  [settings("Also show fixed-price offers next to the winner")]: auctionField("surface_static_bid_offers"), // API boolean, :864
  [settings("Card slots")]: auctionField("banner_slots_count", { number: { min: 0, step: 1 } }), // :830
  [settings("Most cards per offer")]: auctionField("max_carriers_per_offer", { number: { min: 0, step: 1 } }), // :831
  [settings("Most cards in total")]: auctionField("max_total_carriers", { number: { min: 0, step: 1 } }), // :832
  [settings("Wait for partners at most")]: auctionField("timeout_ms", { number: { min: 0, step: 1 } }), // :839
  [settings("Fill empty slots")]: auctionField("backfill", { valueMap: choices({ // :834
    "Off": "disabled", "On": "enabled", "On, one per partner card": "enabled_unique",
  }) }),
  [settings("Fill them")]: auctionField("backfill_trigger", { valueMap: choices({ // :836
    "When slots run out": "on_slot_exhaustion", "On click": "on_click", "On close": "on_dismiss",
  }) }),
  // :835, offer id choices. saveSettings sends a cleared source to PATCH as null.
  [settings("Fill from offer")]: auctionField("backfill_source_offer_id", {
    absentOption: "All remaining", number: { min: 1, step: 1 },
  }),
  [settings("Remove offers once clicked")]: auctionField("remove_clicked_offers"), // API boolean, :872
  [settings("Remove")]: auctionField("removal_scope", { valueMap: choices({ // :838
    "The whole offer": "offer", "Only that card": "carrier",
  }) }),
  [settings("Card matching version")]: auctionField("carrier_normalization_version", { number: { min: 1, step: 1 } }), // :840
  [settings("Card design")]: auctionField("banner_design_id"), // :823, bannerDesignOptions also keeps the saved design
  [settings("Warn when offers are paid differently")]: auctionField("mixed_payout_warn"), // API boolean, :862
};

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...settingsFields,
    // The New split form creates a split: it never edits the split in view, so it keeps the shared "offer" owner.
    [newSplit("Name")]: { ...settingsFields[settings("Name")]!, owner: "offer" },
    [newSplit("Quote it belongs to")]: { ...settingsFields[settings("Quote it belongs to")]!, owner: "offer" },
    [newSplit("Type")]: { ...settingsFields[settings("Type")]!, owner: "offer" },
    ...block("#lg-a-offer-search", [], offers("Find offers to add")),
    ...block("#lg-a-offer-vertical", [], offers("Vertical")),
    [offers("Search")]: { kind: "action", action: "lg-a-offer-search-btn" },
    // Add from search and Remove from the list both edit PUT /offers { offers } (auctions-handlers.ts:964).
    ...block("#lg-a-offer-results", ["offers"], offers("Found")),
    ...block("#lg-a-participating-list", ["offers"], offers("Offers in this split")),
    // The captions select #lg-a-participating-save, the product split editor, or the split list.
    [offers("Offer buttons")]: { kind: "action", action: "auction-offer-buttons" },

    // The list owns its existing reorder/toggle/delete actions. The form keeps its
    // share template, conditions carrier and error slots together (ui-auctions.ts:1391,2863).
    ...block("[data-buckets-list], [data-buckets-empty], [data-buckets-error]", [], who("Buckets")),
    ...block("#lg-bk-form", ["name", "conditions_json", "shares"], bucket("Bucket name"),
      bucket("If the visitor’s answers match (all of these)"), bucket("Shares (must add up to 100%)"), bucket("Total")),
    [bucket("Bucket buttons")]: { kind: "action", action: "auction-bucket-buttons" },
    // L9b-08 GET /dyn/l8/quotes/:quote_id/answer-buckets supplies the values.
    // Display comparisons whose buckets include this auction_public_id. Editing a
    // value belongs to its source section, where lock.ts:192 reads the same route.
    [who("Answer values the buckets read")]: readout("answer-buckets", "usage"),

    // The current editor chooses a share via its Open rules links (?share=...), or
    // opens the all-visitors rules at the same URL when the split has no buckets.
    [rules("Rules for")]: { kind: "link", to: "?tab=rules" },
    ...stateBlock("#lg-a-rules-list", perShare, [], rules("Waterfalls"), rules("Show or hide rules")),
    // Keep the builder intact. Edit/Cancel show and hide it as a unit. saveRule
    // sends tiers for a waterfall, tier_offer_ids for a group and target_offer_id
    // for one offer. The current share supplies share_id only on creation.
    ...stateBlock("#lg-a-rule-builder", perShare, [
      "rule_level", "action", "priority", "traffic_share_pct", "target_offer_id", "tier_offer_ids",
      "tiers", "carrier_match_json", "conditions_json", "strictly_override", "enabled",
    ], rule("Applies to"), ...[
      "Then", "Order", "Share of visitors", "Offer", "Offers in the group", "Waterfall steps",
      "Card match (raw data)", "If", "Wins over other rules", "On",
    ].map(rule), ...[
      "Question or visitor fact", "Custom field name", "Condition", "Value", "Value type (typed values)",
      'From / To (for "between")', 'Values (for "in list")',
    ].map(condition)),
    [rule("Rule buttons")]: { kind: "action", action: "auction-rule-buttons" },
    [condition("Condition buttons")]: { kind: "action", action: "auction-condition-buttons" },

    // These controls edit only the existing POST /simulate request.
    ...block("#lg-sim-funnel", [], visitor("Funnel")),
    ...block("#lg-sim-answer-picker", [], visitor("Answers")),
    // FIX-X2: the simulator draws the Bucket and Share pickers only for a split with buckets (ui-auctions.ts
    // bucketPicker); without buckets every visitor takes the normal path, and the slot says so. The moved pickers
    // carry their own labels ("Bucket", "Share"), so the row's label is hidden (ownLabel: never "Bucket Bucket").
    [visitor("Bucket")]: { kind: "widget", widget: "offers-legacy", owner: "offer", owns: [],
      covers: [visitor("Bucket"), visitor("Share")],
      config: { selector: "[data-sim-buckets]", ownLabel: true,
        absent: "This split has no buckets, so every visitor takes the normal path. "
          + "Add a bucket in Who goes where › Buckets to force one here." } },
    // The picker exists only for a split without buckets that has a waterfall (ui-auctions.ts renderSimulatorPanel).
    ...stateBlock("#lg-sim-waterfall", "No waterfall to pick: this split has none, or its buckets pick the share’s waterfall.",
      [], visitor("Waterfall path")),
    ...block("#lg-sim-answers", [], raw("Answers as raw data")),
    ...block("#lg-sim-context", [], raw("Visitor as raw data")),
    [visitor("Try")]: { kind: "action", action: "lg-a-simulate" },
    // renderSimulate consumes the current run's bucket, waterfall, status and per-offer explanations.
    [visitor("Step by step")]: readout("auction-simulate-trace"),
    [visitor("Each offer")]: readout("offers_payload_explain"),

    [settings("Settings buttons")]: { kind: "action", action: "lg-a-save" },
    // PUT /banner validates the canonical field_map_json object independently of the card copy.
    ...block("#lg-a-fieldmap", ["field_map_json"], card("Reply card field → card slot")),
    [card("Card look buttons")]: { kind: "action", action: "lg-a-banner-save" },

    [usage("Funnel versions using this split")]: readout("variants_referencing", "usage"),
    [usage("Status buttons")]: { kind: "action", action: "auction-status-buttons" },
    // Keep the list page's delete dialog, including the exact-name check (ui-auctions.ts:341,501).
    // The operator's confirmation is transient and never edits auction_name.
    ...block("#lg-auction-delete-modal", [], deletion("Type the name to confirm")),
    [deletion("Delete window buttons")]: { kind: "action", action: "auction-delete-buttons" },
    // GET /auctions/:id/analytics returns analytics.from, analytics.to and its metrics (auctions-handlers.ts:1985).
    [reports("Time range")]: readout("auction-analytics-range"),
    [reports("Numbers")]: readout("auction-analytics"),

    // P17. GET/PUT /banner (auctions-handlers.ts): mode is a leadgen_auction_banners column, the copy fields are
    // leaves of banner_config_json. Each control owns one path of the banner record and collects only when changed.
    ...cardCopy("Cards made", "mode", { "By hand": "manual", "From the partner’s reply": "automatic" }),
    ...cardCopy("Headline", "banner_config_json.headline"),
    ...cardCopy("Subheadline", "banner_config_json.subheadline"),
    ...cardCopy("Logo link", "banner_config_json.logo"),
    ...cardCopy("Small print", "banner_config_json.legal"),
    ...cardCopy("Button text", "banner_config_json.cta"),
    ...cardCopy("Top card badge", "banner_config_json.badge"),
    // GET /auctions/:id/offers (cap_today), /buckets and /rules?share= (waterfall tiers), read only. No owner: the provider
    // reads the open record (the split on its own page; on the Studio host, the funnels' split).
    [offers("Shares and caps at a glance")]: { kind: "readonly", source: "usage", describe: P17_PROVIDERS.splitSharesCaps },
    // The fact table edits only the transient POST /simulate context (#lg-sim-context), never the split.
    [visitor("Visitor")]: { kind: "widget", widget: P17_VISITOR_WIDGET, owner: "traffic-split", owns: [], covers: [visitor("Visitor")] },

    // The widget moves one element. The toolbar (including Dates) and the table
    // card share a parent on the list page (ui-auctions.ts:322,417–425).
    ...block("[data-native-split-list]", [],
      list("Find a split"), list("Type"), list("Status"), list("Dates"), list("Columns"), list("Row buttons")),
    // Keep Back with the form whose submit handler sends the create body (ui-auctions.ts:751,757,807).
    ...block("[data-native-new-split]", [], newSplit("New split buttons")),
  },
  pendingReasons: {},
};
