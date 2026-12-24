import { CATALOGUE } from "../../catalogue.generated";
import type { ReadOnlyBinding, ScalarBinding, WidgetBinding } from "../../types";
import { P17_FIELD_WIDGET, P17_PROVIDERS, P17_VISITOR_WIDGET } from "../../widgets/r6/p17-ids";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-traffic-split";
const catalogue = CATALOGUE.find(item => item.id === entry)!;
const tab = (name: string) => (label: string) => controlId(entry, name, label);

// Nested labels are scoped to their catalogue group (Bucket, Share, Rule, How a condition is built).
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
const share = group("Who goes where", "Share");
// #11: the Rules tab is gone; a share's rules open on its share page (Who goes where › … › Open).
const rule = group("Who goes where", "Rule");
const condition = group("Who goes where", "How a condition is built");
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
// #11: a state block that carries its own headings and labels (the share's rules card, the rule form): the row title is hidden.
function ownBlock(selector: string, absent: string, owns: readonly string[], first: string, ...others: string[]): Record<string, WidgetBinding> {
  const binding = stateBlock(selector, absent, owns, first, ...others)[first]!;
  return { [first]: { ...binding, config: { ...binding.config, ownLabel: true } } };
}
// #11: a block whose missing-state line is true only on the split page (offers-legacy config.onSplitPage), or only
// while a share is open there (shareOnly); config.hideGroup hides its group there instead. Elsewhere it keeps its
// normal text.
function withHiddenRows(bindings: Record<string, WidgetBinding>, hideRows: string[]): Record<string, WidgetBinding> {
  const [[first, binding]] = Object.entries(bindings) as [[string, WidgetBinding]];
  return { [first]: { ...binding, config: { ...binding.config, hideRows } } };
}
function pageBlock(selector: string, page: { onSplitPage?: string; shareOnly?: boolean; hideGroup?: boolean },
  owns: readonly string[], first: string, ...others: string[]): Record<string, WidgetBinding> {
  const binding = block(selector, owns, first, ...others)[first]!;
  return { [first]: { ...binding, config: { selector, ...page } } };
}
// #11: every split has buckets and its rules belong to a share; the share page (?share=) draws them, the
// buckets list draws the buckets (ui-auctions.ts renderRulesPanel).
const openShare = "Open a share (Who goes where › Edit bucket › Open) to see and add its rules.";
const shareOpen = "A share is open below. Use Who goes where in its trail to get back to the buckets.";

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
  [settings("Use card timing and slot filling on dynamic pages")]: auctionField("dynamic_cards"),
  [settings("Cards appear")]: auctionField("render_mode", { valueMap: choices({ // :833
    "All at once": "all_at_once", "One by one": "progressive",
  }) }),
  // #11 (D2): the one click choice; who wins and the card counts moved to each Bucket share (the Share group).
  [settings("When a card is clicked")]: auctionField("click_behavior", { valueMap: choices({
    "Keep the page as it is": "keep", "Open the partner in a new tab and hide that card": "new_tab_hide",
  }) }),
  [settings("Card matching version")]: auctionField("carrier_normalization_version", { absentOption: "", number: { min: 1, step: 1 } }), // :840
  [settings("Card design")]: auctionField("banner_design_id"), // :823, bannerDesignOptions also keeps the saved design
};

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...settingsFields,
    // The New split form creates a split: it never edits the split in view, so it keeps the shared "offer" owner.
    [newSplit("Name")]: { ...settingsFields[settings("Name")]!, owner: "offer" },
    [newSplit("Quote it belongs to")]: { ...settingsFields[settings("Quote it belongs to")]!, owner: "offer" },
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
    // #11: while a share is open on the split page, Buckets says so once and the Bucket form's group hides. In the
    // Studio (no split page) both keep their normal text.
    ...pageBlock("[data-buckets-list], [data-buckets-empty], [data-buckets-error]", { onSplitPage: shareOpen, shareOnly: true }, [], who("Buckets")),
    ...pageBlock("#lg-bk-form", { hideGroup: true, shareOnly: true }, ["name", "conditions_json", "shares"], bucket("Bucket name"),
      bucket("If the visitor’s answers match (all of these)"), bucket("Shares (must add up to 100%)"), bucket("Total")),
    [bucket("Bucket buttons")]: { kind: "action", action: "auction-bucket-buttons" },
    // #11: the share page (ui-auctions.ts renderShareSettingsCard) saves its settings in the bucket's PATCH { shares }.
    // Its trail (which bucket and share are open) moves in first, the settings card with it.
    [share("Wait for partners at most")]: { kind: "widget", widget: "offers-legacy", owner: "offer", owns: ["shares"],
      covers: [share("Wait for partners at most"), ...[
        "Winner", "Lowest accepted bid", "Lowest accepted bid value", "Lowest accepted bid counts",
        "Warn when offers are paid differently", "Show", "Include fixed-price offers", "Show at most",
        "From one offer, at most", "Fill empty slots", "Fill them", "Fill from offer",
      ].map(share)],
      // The settings card has its own Save, so the Share buttons row hides while the card is here (hideRows).
      config: { selector: "[data-share-crumb]", with: ["[data-share-settings]"], ownLabel: true, hideRows: [share("Share buttons")],
        absent: "Open a share (Who goes where › Edit bucket › Open) to set how its auction runs." } },
    [share("Share buttons")]: { kind: "action", action: "auction-share-buttons" },
    // The share's rules card: grouped list, its row buttons, "+ Add a rule" and "← Back to Buckets".
    // The card and the rule form carry their own headings ("Rules", "Add a rule"), so their row titles are hidden.
    ...ownBlock("[data-share-rules]", openShare, [], share("Waterfalls"), share("Show or hide rules")),
    // L9b-08 GET /dyn/l8/quotes/:quote_id/answer-buckets supplies the values.
    // Display comparisons whose buckets include this auction_public_id. Editing a
    // value belongs to its source section, where lock.ts:192 reads the same route.
    [who("Answer values the buckets read")]: readout("answer-buckets", "usage"),

    // Keep the builder intact. Edit/Cancel show and hide it as a unit. saveRule
    // sends tiers for a waterfall, tier_offer_ids for a group and target_offer_id
    // for one offer. The current share supplies share_id only on creation.
    // The rule form has its own Add rule / Save changes / Cancel, so the Rule buttons row hides while it is here.
    ...withHiddenRows(ownBlock("#lg-a-rule-builder", openShare, [
      "rule_level", "action", "priority", "target_offer_id", "tier_offer_ids",
      "tiers", "carrier_match_json", "conditions_json", "strictly_override", "enabled",
    ], rule("Applies to"), ...[
      "Then", "Order", "Offer", "Offers in the group", "Waterfall steps",
      "Companies", "From offer", "If none of them is there", "If", "Overrides other rules", "On",
    ].map(rule), ...[
      "Question or visitor fact", "Custom field name", "Condition", "Value", "Value type (typed values)",
      'From / To (for "between")', 'Values (for "in list")',
    ].map(condition)), [rule("Rule buttons")]),
    [rule("Rule buttons")]: { kind: "action", action: "auction-rule-buttons" },
    [condition("Condition buttons")]: { kind: "action", action: "auction-condition-buttons" },

    // These controls edit only the existing POST /simulate request.
    ...block("#lg-sim-funnel", [], visitor("Funnel")),
    ...block("#lg-sim-answer-picker", [], visitor("Answers")),
    // FIX-X2: the simulator draws the Bucket and Share pickers once the split's buckets load (ui-auctions.ts
    // bucketPicker; #11: every split has Everyone else). Until then the split page says so; elsewhere (the Studio)
    // the slot says where the pickers are. The moved pickers carry their own labels ("Bucket", "Share"), so the row's
    // label is hidden (ownLabel: never "Bucket Bucket").
    [visitor("Bucket")]: { kind: "widget", widget: "offers-legacy", owner: "offer", owns: [],
      covers: [visitor("Bucket"), visitor("Share")],
      config: { selector: "[data-sim-buckets]", ownLabel: true,
        onSplitPage: "The Bucket and Share pickers show once this split’s buckets load (every split has Everyone else).",
        absent: "Pick a Bucket and Share on the split’s own page (Traffic splits › Edit › Try a visitor)." } },
    // The waterfall path picker was drawn only for a split without buckets (ui-auctions.ts renderSimulatorPanel).
    // #11 (0097): every split now has buckets, so this message is what shows.
    ...stateBlock("#lg-sim-waterfall", "No waterfall to pick: the buckets pick the share’s waterfall (force one with Bucket and Share).",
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
    // Keep the list page's delete dialog, including the exact-name check (ui-auctions.ts:359,526).
    // The operator's confirmation is transient and never edits auction_name.
    ...block("#lg-auction-delete-modal", [], deletion("Type the name to confirm")),
    [deletion("Delete window buttons")]: { kind: "action", action: "auction-delete-buttons" },
    // GET /auctions/:id/analytics returns analytics.from, analytics.to and its metrics (auctions-handlers.ts:1985).
    [reports("Time range")]: readout("auction-analytics-range"),
    [reports("Numbers")]: readout("auction-analytics"),

    // P17. GET/PUT /banner (auctions-handlers.ts): mode is a leadgen_auction_banners column, the copy fields are
    // leaves of banner_config_json. Each control owns one path of the banner record and collects only when changed.
    // #11 (K6): cards are always made from each offer's own card, so "Cards made" and its four boxes are gone.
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
