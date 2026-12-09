import { CATALOGUE } from "../../catalogue.generated";
import type { CatalogueControl, WidgetBinding } from "../../types";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-lead-offer";
const partner = (label: string) => controlId(entry, "Partner", label);
const card = (label: string) => controlId(entry, "Card", label);
const sends = (label: string) => controlId(entry, "What it sends", label);

// controlId locates a top-level row. Resolve nested labels within that particular catalogue group.
function groupFields(groupId: string) {
  const group = CATALOGUE.find(item => item.id === entry)!.controls.find(item => item.id === groupId)!;
  const fields = new Map<string, string>();
  function index(controls: readonly CatalogueControl[]) {
    for (const control of controls) {
      if (control.items) index(control.items);
      else if (control.t !== "note") fields.set(control.label, control.id);
    }
  }
  index(group.items!);
  return (label: string) => {
    const id = fields.get(label);
    if (!id) throw new Error(`Missing catalogue control in ${groupId}: ${label}`);
    return id;
  };
}

const facebook = groupFields(partner("Facebook event on every click"));
const creative = groupFields(card("Card the visitor sees"));
const media = groupFields(card("Media library"));
const field = groupFields(sends("The chosen field"));
const values = groupFields(sends('Value list (opens from "Open the value list")'));
const advanced = groupFields(sends("Advanced"));

function block(selector: string, owns: readonly string[], first: string, ...others: string[]): Record<string, WidgetBinding> {
  return {
    [first]: { kind: "widget", widget: "offers-legacy", owner: "offer", config: { selector }, owns, covers: [first, ...others] },
  };
}

const offerCheck = "NEEDS: lane-1 conformance check 4 for owner offer (checkExisting has no offer branch; the real validator is validateOfferCreate, leadgen/validation.ts:176)";
const offerFields = [
  partner("Offer name"), partner("Partner"), partner("Tag"), partner("Activity"), partner("Vertical"),
  partner("How the partner reports a sale"), partner("Paid by"), partner("How it gets a price"), partner("Status"),
  facebook("Send a Facebook event on every click of this offer"), facebook("Facebook dataset (pixel) ID"),
  facebook("Facebook event"), facebook("Value multiplier"), facebook("Fixed value per click"), facebook("Facebook test event code"),
  card("Fixed price (bid)"), card("Price currency"), card("Order among fixed-price offers"), card("Click link"), card("Backup click link"),
  creative("Brand name"), creative("Headline"), creative("Subheadline"), creative("Small print"),
];

// The schema-version route saves buildSchemaJson(), independently of the offer PATCH
// (ui-payload-builder.ts:1927,4884). Only the editable tree belongs to these islands.
const children = ["schema_json.root.children"];

export const part: EntrySpecPart = {
  entry,
  bindings: {
    [partner("Offer id")]: { kind: "readonly", source: "computed", owner: "offer", path: "public_id", describe: "Offer public ID" },
    // Basics: Placements (provider placement/feed id). collectPlacements preserves the public IDs (ui-offers.ts:2835).
    ...block("#lg-placements-rows", ["placements"], partner("Placements (the partner’s feed ids)")),

    // Static / Banner creative: the URL, Choose + Clear, and the upload/picker all edit the same field (ui-offers.ts:2090,2121,3250,3325).
    ...block("#lg-edit-logo", ["static_logo_url"], creative("Logo")),
    ...block(".lg-logo-actions", ["static_logo_url"], creative("Logo buttons")),
    ...block("#lg-offer-media-picker", ["static_logo_url"], media("Upload"), media("Pictures")),

    // Payload builder: the version label, sample and test chip update in place. Their display owns no saved field.
    ...block("#lg-payload-meta", [], sends("Version in use")),
    // The toolbar and search are siblings of #lg-pb-tree (ui-payload-builder.ts:994–1002).
    ...block(".lg-pb-toolbar", children, sends("Add")),
    ...block("#lg-pb-search", [], sends("Find a field")),
    ...block("#lg-pb-tree", children, sends("Fields")),
    // The field editor template starts at ui-payload-builder.ts:562.
    ...block("#lg-pb-editor", children, field("Name"), ...[
      // Source, Filled by a funnel question, Static value.
      "Label", "Type", "Required", "Value from", "Filled by", "Fixed value", "Free text (no fixed answer list)",
      // Max length, Pattern, Custom pattern, Value map, Valid values (allow-list).
      "Longest text accepted", "Allowed characters", "My own pattern", "Value per answer", "Allowed values",
      // Date output format, Boolean output and their custom values and previews.
      "Date sent as", "My own date format", "Try a date", "Yes / no sent as", "For yes send", "For no send",
      // Output format, Try a sample value, Add child field, Item type and List source.
      "Change before sending", "Try a value", "Group or list", "List items are", "List comes from", "Fixed list items",
      // Default when absent and Fallback when invalid support the same value, computed and copy modes.
      "When it has no value, send", "When it is not valid, send", "Value to send instead", "Time value to send instead",
      "Copy from field", "Copy", "Send this field only when", "Notes", "Field buttons", "Raw field data",
    ].map(field)),
    // Value map editor and Validation (including Jump) are separate islands (ui-payload-builder.ts:866,1010).
    ...block("#lg-pb-valuemap-modal", children, values("Add rows"), ...[
      // Bulk paste, Import CSV, Internal value column, Provider output column, Main-choice column.
      "Find a value", "Paste: one per line, answer=sent", "CSV: answer value column", "CSV: sent value column",
      "CSV: main choice column (optional)", "Rows", "Value list buttons",
    ].map(values)),
    ...block("#lg-pb-validation", [], sends("Checks")),
    ...block("#lg-pb-sample", [], sends("Example of what is sent")),
    ...block("#lg-pb-test-chip", [], sends("Last test")),
    // Advanced raw JSON (whole schema), Generate from example, and the dry run with raw JSON answers.
    ...block("#lg-schema-advanced", children, advanced("Whole list as raw data"), advanced("Build from a partner example"), advanced("Example")),
    ...block("#lg-dryrun-advanced", [], advanced("Try with typed answers (nothing is sent)"), advanced("Try")),
  },
  pendingReasons: {
    ...Object.fromEntries(offerFields.map(id => [id, offerCheck])),
    [card("Insert a value into the link")]: "NEEDS: L9b-15a/L9b-15b",
    [partner("Page buttons")]: "NEEDS: lead-offer page action for Save, Archive, Duplicate…, Delete… and ← Offers (Duplicate and Delete are in the offers list)",
    [facebook("Facebook status")]: "NEEDS: lead-offer readonly provider combining the server token status and the last click (ui-offers.ts:1946–1947)",
    [sends("Show the whole list as it will be sent, chosen field highlighted")]:
      "NEEDS: lead-offer preview toggle for #lg-schema-preview (ui-payload-builder.ts:1008,2429 draws the highlighted preview)",
    [sends("Save")]: "NEEDS: payload action for Save a new version, Copy as code and Open the Test tab (ui-payload-builder.ts:1017–1022 has separate button blocks)",
  },
};

/*
 * L9b-34 can place these bindings before part and spread offerBindings into bindings once the offer owner check is available.
 * Coverage names below are the existing Basics and Static labels (ui-offers.ts:1951,2020).
 *
type ScalarBinding = import("../../types").ScalarBinding;
function offerField(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "offer", path, key: "existing:leadgen_offers." + path, ...options };
}
const offerBindings = {
  // LeadgenOfferRow, db-types.ts:198–204. Provider, Conversion tracking method, Offer type.
  [partner("Offer name")]: offerField("offer_name"),
  [partner("Partner")]: offerField("provider"),
  [partner("Tag")]: offerField("tag"),
  [partner("Activity")]: offerField("activity"),
  [partner("Vertical")]: offerField("vertical"),
  [partner("How the partner reports a sale")]: offerField("conversion_tracking_method", { valueMap: [
    { option: "Server postback", stored: "s2s_postback" }, { option: "Browser pixel", stored: "browser_side_pixel" },
    { option: "Script", stored: "script" },
  ] }),
  [partner("Paid by")]: offerField("offer_type", { valueMap: [
    { option: "Click (CPC)", stored: "cpc" }, { option: "Lead (CPL)", stored: "cpl" },
    { option: "Sale (CPA)", stored: "cpa" }, { option: "Install (CPI)", stored: "cpi" },
  ] }),
  // Auction mode uses two columns, db-types.ts:205–206. Keep the editor's MODE_FLAGS and tab switching (ui-offers.ts:2488–2490).
  // "Fixed price, no request to the partner" -> false/static; "Sends the lead, fixed price" -> true/static;
  // "Asks the partner for a price" -> true/response. A scalar at either column would lose information.
  ...block('fieldset:has(input[name="auction_mode"])', ["calls_provider_api", "bid_source"], partner("How it gets a price")),
  [partner("Status")]: offerField("status", { valueMap: [ // db-types.ts:234
    { option: "Active", stored: "active" }, { option: "Paused", stored: "paused" }, { option: "Archived", stored: "archived" },
  ] }),
  // Meta event on every click, db-types.ts:237–243 (boolean API projection at :305).
  [facebook("Send a Facebook event on every click of this offer")]: offerField("clickout_meta_conversion"),
  [facebook("Facebook dataset (pixel) ID")]: offerField("clickout_meta_dataset_id"),
  // This catalogue select has no fixed options. Use the offer-specific choices from #lg-edit-clickout-meta-event
  // (renderClickoutMetaFieldset, ui-offers.ts:1887) with Custom (kept) for an unlisted saved event.
  [facebook("Facebook event")]: offerField("clickout_meta_event_name"),
  [facebook("Value multiplier")]: offerField("clickout_meta_value_multiplier", { number: { min: 0.01, max: 100, step: 0.01 } }),
  [facebook("Fixed value per click")]: offerField("clickout_meta_value", { number: { min: 0, step: 0.01 } }),
  [facebook("Facebook test event code")]: offerField("clickout_meta_test_event_code"),
  // Static bid value, Static bid currency, Static order, Banner URL template, Static fallback banner URL (db-types.ts:208–212).
  [card("Fixed price (bid)")]: offerField("static_bid_value", { number: { min: 0.01, step: 0.01 } }),
  // The catalogue supplies these choices in a note. Use BID_CURRENCIES from the editor (ui-offers.ts:292,2034)
  // with Custom (kept) for a saved currency outside USD/EUR/GBP/ILS.
  [card("Price currency")]: offerField("static_bid_currency"),
  [card("Order among fixed-price offers")]: offerField("static_order", { number: { step: 1 } }),
  [card("Click link")]: offerField("banner_url_template"),
  [card("Backup click link")]: offerField("static_fallback_banner_url"),
  // Banner creative: Brand name, Headline, Subheadline, Disclaimer (db-types.ts:248,250–252).
  [creative("Brand name")]: offerField("static_brand_name"),
  [creative("Headline")]: offerField("static_headline"),
  [creative("Subheadline")]: offerField("static_subheadline"),
  [creative("Small print")]: offerField("static_disclaimer"),
};
*/
