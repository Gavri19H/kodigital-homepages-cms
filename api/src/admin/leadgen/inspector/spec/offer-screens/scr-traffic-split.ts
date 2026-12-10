import { CATALOGUE } from "../../catalogue.generated";
import type { ReadOnlyBinding, WidgetBinding } from "../../types";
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

function readout(describe: string, source: ReadOnlyBinding["source"] = "computed"): ReadOnlyBinding {
  return { kind: "readonly", owner: "offer", source, describe };
}

const scalarIds = [
  ...[
    "Name", "Quote it belongs to", "Type", "Winner", "Lowest accepted bid", "Lowest accepted bid value",
    "Show", "Cards appear", "Also show fixed-price offers next to the winner", "Card slots",
    "Most cards per offer", "Most cards in total", "Wait for partners at most", "Fill empty slots",
    "Fill them", "Fill from offer", "Remove offers once clicked", "Remove", "Card matching version",
    "Card design", "Warn when offers are paid differently",
  ].map(settings),
  ...["Cards made", "Headline", "Subheadline", "Logo link", "Small print", "Button text", "Top card badge"].map(card),
  ...["Name", "Quote it belongs to", "Type"].map(newSplit),
];
// Keep the 16:50Z ruling's exact reason until L9b-34 lifts these bindings.
// L1-37 has since accepted the 21 Settings paths. Its checkSplitField still
// checks only top-level auction settings. Card look uses the separate banner route.
const offerCheck = "NEEDS: lane-1 conformance check 4 for owner offer (checkExisting has no offer branch)";

export const part: EntrySpecPart = {
  entry,
  bindings: {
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
    ...block("#lg-a-rules-list", [], rules("Waterfalls"), rules("Show or hide rules")),
    // Keep the builder intact. Edit/Cancel show and hide it as a unit. saveRule
    // sends tiers for a waterfall, tier_offer_ids for a group and target_offer_id
    // for one offer. The current share supplies share_id only on creation.
    ...block("#lg-a-rule-builder", [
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
    ...block("[data-sim-buckets]", [], visitor("Bucket"), visitor("Share")),
    ...block("#lg-sim-waterfall", [], visitor("Waterfall path")),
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

    // The widget moves one element. The toolbar (including Dates) and the table
    // card share a parent on the list page (ui-auctions.ts:322,417–425).
    ...block(":has(> .toolbar > .toolbar-filters):has(> .card .leadgen-auctions-list)", [],
      list("Find a split"), list("Type"), list("Status"), list("Dates"), list("Columns"), list("Row buttons")),
    // Keep Back with the form whose submit handler sends the create body (ui-auctions.ts:751,757,807).
    ...block(":has(> .lg-editor-head):has(> .card > #lg-auction-new-form)", [], newSplit("New split buttons")),
  },
  pendingReasons: {
    ...Object.fromEntries(scalarIds.map(id => [id, offerCheck])),
    [offers("Shares and caps at a glance")]: "NEEDS: L9b-23",
    [visitor("Answers")]: "NEEDS: L9b-23",
    [visitor("Visitor")]: "NEEDS: simulator visitor-fact table synchronized with #lg-sim-context",
  },
};

/*
 * L9b-34: Settings use PATCH /auctions/:id. Card look uses PUT /banner.
 * checkExisting at L1-37 accepts all Settings bindings below. Card look also
 * needs validation of banner mode and the individual keys of banner_config_json.
 * db-types.ts:815,850,949 and ui-auctions.ts:2049,2984 are the records and collectors.
 *
type ScalarBinding = import("../../types").ScalarBinding;
function auctionField(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "offer", path, key: "existing:leadgen_auctions." + path, ...options };
}
function choices(values: Record<string, string>) {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}
const scalarBindings = {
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
  // GET/PUT /banner exposes mode from leadgen_auction_banners, not a column on leadgen_auctions (db-types.ts:952).
  [card("Cards made")]: { kind: "scalar", owner: "offer", path: "mode", key: "existing:leadgen_auction_banners.mode",
    valueMap: choices({ "By hand": "manual", "From the partner’s reply": "automatic" }) },
  // The other banner fields are leaves of leadgen_auctions.banner_config_json (db-types.ts:841; ui-auctions.ts:1587–1603).
  [card("Headline")]: auctionField("banner_config_json.headline"),
  [card("Subheadline")]: auctionField("banner_config_json.subheadline"),
  [card("Logo link")]: auctionField("banner_config_json.logo"),
  [card("Small print")]: auctionField("banner_config_json.legal"),
  [card("Button text")]: auctionField("banner_config_json.cta"),
  [card("Top card badge")]: auctionField("banner_config_json.badge"),
} satisfies Record<string, import("../../types").Binding>;
*/
