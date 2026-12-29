import type { LeadgenOfferRow } from "../../../db-types";
import { CATALOGUE } from "../../catalogue.generated";
import type { CatalogueControl, ScalarBinding, WidgetBinding } from "../../types";
import { P17_ACTIONS, P17_FIELD_WIDGET, P17_PROVIDERS } from "../../widgets/r6/p17-ids";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-lead-offer";
const partner = (label: string) => controlId(entry, "Partner", label);
const card = (label: string) => controlId(entry, "Card", label);
const sends = (label: string) => controlId(entry, "What it sends", label);
const request = (label: string) => controlId(entry, "Request", label);
const test = (label: string) => controlId(entry, "Test", label);
const who = (label: string) => controlId(entry, "Who can get it", label);
const usage = (label: string) => controlId(entry, "Used by", label);
const reports = (label: string) => controlId(entry, "Reports", label);
const list = (label: string) => controlId(entry, "List", label);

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
const delivery = groupFields(request("Lead delivery (fixed price with a request)"));
const visitor = groupFields(test("Pretend visitor (US defaults)"));
const reading = groupFields(test("Reading the reply"));
const rawAnswers = groupFields(test("Advanced"));
const duplicate = groupFields(usage("Duplicate"));
const remove = groupFields(usage("Delete"));
const newOffer = groupFields(list("New lead offer"));

// These islands carry their own caption or sit directly under the fold that names them.
const selfLabelled = new Set([
  creative("Logo buttons"), sends("Version in use"), field("Name"), test("Sample answers"),
  visitor("Visit values"), test("Placement"), test("Send to"), test("Result in plain words"),
  rawAnswers("Typed answers"), who("When capped, show instead"),
  list("Find an offer"), list("Filters"), newOffer("Offer name"),
]);

function block(selector: string, owns: readonly string[], first: string, ...others: string[]): Record<string, WidgetBinding> {
  const config = selfLabelled.has(first) ? { selector, ownLabel: true } : { selector };
  return {
    [first]: { kind: "widget", widget: "offers-legacy", owner: "offer", config, owns, covers: [first, ...others] },
  };
}

// The schema-version route saves buildSchemaJson(), independently of the offer PATCH
// (ui-payload-builder.ts:1927,4884). Only the editable tree belongs to these islands.
const children = ["schema_json.root.children"];

function offerColumn(path: keyof LeadgenOfferRow, options: Pick<ScalarBinding, "valueMap" | "absentOption" | "number" | "price" | "seed"> = {}): ScalarBinding {
  // FULL-FJ (C-22): the lead offer row is its own record (GET/PATCH /offers/:id, owner "lead-offer").
  return { kind: "scalar", owner: "lead-offer", path, key: "existing:leadgen_offers." + path, ...options };
}

// Blank URL controls and the illustrated, abbreviated dataset ID need valid
// examples for check 4. seedNewPart only writes seeds for owner "part".
const urlSample = { seed: { value: "https://example.invalid/offer" } };

const offerFields = {
  // LeadgenOfferRow, db-types.ts:198–204. Provider, Conversion tracking method, Offer type.
  [partner("Offer name")]: offerColumn("offer_name"),
  [partner("Partner")]: offerColumn("provider"),
  [partner("Tag")]: offerColumn("tag"),
  [partner("Activity")]: offerColumn("activity"),
  [partner("Vertical")]: offerColumn("vertical"),
  [partner("How the partner reports a sale")]: offerColumn("conversion_tracking_method", { valueMap: [
    { option: "Server postback", stored: "s2s_postback" }, { option: "Browser pixel", stored: "browser_side_pixel" },
    { option: "Script", stored: "script" },
  ] }),
  [partner("Paid by")]: offerColumn("offer_type", { valueMap: [
    { option: "Click (CPC)", stored: "cpc" }, { option: "Lead (CPL)", stored: "cpl" },
    { option: "Sale (CPA)", stored: "cpa" }, { option: "Install (CPI)", stored: "cpi" },
  ] }),
  // Auction mode uses two columns, db-types.ts:205–206. Keep the editor's MODE_FLAGS and tab switching (ui-offers.ts:2584–2588).
  // "Fixed price, no request to the partner" -> false/static; "Sends the lead, fixed price" -> true/static;
  // "Asks the partner for a price" -> true/response. A scalar at either column would lose information.
  ...block("fieldset:has(input#lg-edit-mode-0)", ["calls_provider_api", "bid_source"], partner("How it gets a price")),
  [partner("Status")]: offerColumn("status", { valueMap: [ // db-types.ts:234
    { option: "Active", stored: "active" }, { option: "Paused", stored: "paused" }, { option: "Archived", stored: "archived" },
  ] }),
  // Meta event on every click, db-types.ts:237–243 (boolean API projection at :305).
  [facebook("Send a Facebook event on every click of this offer")]: offerColumn("clickout_meta_conversion"),
  [facebook("Facebook dataset (pixel) ID")]: offerColumn("clickout_meta_dataset_id", { seed: { value: "1234567890" } }),
  // The actual picker supplies the closed event list and the offer-type default (ui-offers.ts:1933).
  ...block("#lg-edit-clickout-meta-event", ["clickout_meta_event_name"], facebook("Facebook event")),
  [facebook("Value multiplier")]: offerColumn("clickout_meta_value_multiplier", { price: "number", absentOption: "", number: { min: 0.01, max: 100, step: 0.01 } }),
  [facebook("Fixed value per click")]: offerColumn("clickout_meta_value", { absentOption: "", number: { min: 0.01, step: 0.01 }, price: true }),
  [facebook("Facebook test event code")]: offerColumn("clickout_meta_test_event_code"),
  // Static bid value, Static bid currency, Static order, Banner URL template, Static fallback banner URL (db-types.ts:208–212).
  [card("Fixed price (bid)")]: offerColumn("static_bid_value", { absentOption: "", number: { min: 0.01, step: 0.01 }, price: true }),
  // The four currency choices are in a catalogue note. Use the existing BID_CURRENCIES picker.
  ...block("#lg-edit-bid-currency", ["static_bid_currency"], card("Price currency")),
  [card("Order among fixed-price offers")]: offerColumn("static_order", { absentOption: "", number: { step: 1 } }),
  [card("Click link")]: offerColumn("banner_url_template"),
  [card("Backup click link")]: offerColumn("static_fallback_banner_url", urlSample),
  // Banner creative: Brand name, Headline, Subheadline, Disclaimer (db-types.ts:248,250–252).
  [creative("Brand name")]: offerColumn("static_brand_name"),
  [creative("Headline")]: offerColumn("static_headline"),
  [creative("Subheadline")]: offerColumn("static_subheadline"),
  [creative("Small print")]: offerColumn("static_disclaimer"),
  // db-types.ts:207,213–215. Server is a stored execution mode, including on older offers.
  [request("Live address")]: offerColumn("endpoint_production"),
  [request("Test address")]: offerColumn("endpoint_staging", urlSample),
  // The GET projects SQL NULL. Match it on populate; absentOption still
  // removes the field when the operator explicitly returns to the default.
  [request("Method")]: offerColumn("request_method", { absentOption: "Default (POST)", valueMap: [
    { option: "Default (POST)", stored: null },
    { option: "POST", stored: "POST" }, { option: "GET", stored: "GET" }, { option: "PUT", stored: "PUT" },
  ] }),
  [request("Who calls the partner")]: offerColumn("request_execution_mode", { valueMap: [
    { option: "Our server (default)", stored: "server" }, { option: "The visitor’s browser", stored: "client" },
  ] }),
  // db-types.ts:217–218. These settings do not decide whether the vault is cleared.
  [request("API token goes in")]: offerColumn("api_token_placement", { absentOption: "No token", valueMap: [
    { option: "No token", stored: null },
    { option: "A header", stored: "header" }, { option: "The data sent", stored: "payload" }, { option: "The link", stored: "query" },
  ] }),
  [request("Header or link name")]: offerColumn("api_token_param_name"),
  // db-types.ts:228–231. The GET/PATCH projection of cap_enabled is boolean (db-types.ts:297).
  [who("Daily cap")]: offerColumn("cap_enabled"),
  [who("Cap")]: offerColumn("cap_amount", { absentOption: "", number: { min: 1, step: 1 } }),
  [who("Count")]: offerColumn("cap_count_by", { valueMap: [
    { option: "Clicks", stored: "clicks" }, { option: "Conversions", stored: "conversions" },
  ] }),
};

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...offerFields,
    [partner("Offer id")]: { kind: "readonly", source: "computed", owner: "lead-offer", path: "public_id", describe: "Offer public ID" },
    // Basics: Placements (provider placement/feed id). collectPlacements preserves the public IDs (ui-offers.ts:2835).
    ...block("#lg-placements-rows", ["placements"], partner("Placements (the partner’s feed ids)")),

    // Static / Banner creative: the URL, Choose + Clear, and the upload/picker all edit the same field (ui-offers.ts:2090,2121,3250,3325).
    ...block("#lg-edit-logo", ["static_logo_url"], creative("Logo")),
    ...block(".lg-logo-actions", ["static_logo_url"], creative("Logo buttons")),
    ...block("#lg-offer-media-picker", ["static_logo_url"], media("Upload"), media("Pictures")),
    ...block("#lg-link-values", ["banner_url_template"], card("Insert a value into the link")),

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

    // Request. collectBody builds the discriminated send_only_json from all four
    // inputs. Keep the reply-field warning and the field/value visibility together.
    ...block("[data-lg-send-only]", ["send_only_json"], delivery("What the visitor sees"),
      delivery("Accepted when"), delivery("Reply field"), delivery("Equals")),
    ...block(".card:has(> #lg-headers-rows)", ["headers"], request("Headers")),
    // The password and clear checkbox are PATCH-only commands, never offer fields.
    // Keep the real password input empty on load. The page's save reads these
    // independently (ui-offers.ts:3049–3050, offers-handlers.ts:1666–1686).
    ...block(".form-group:has(> #lg-token-value)", [], request("API token")),
    // FIX-X2: the page draws "Remove the saved token" only while a token is saved (ui-payload-builder.ts
    // api_token_present); with none saved the slot says so instead of "could not be found". The moved checkbox is
    // labelled by its own text, so the row's label is hidden (ownLabel).
    [request("Remove the saved token")]: { kind: "widget", widget: "offers-legacy", owner: "offer", owns: [],
      covers: [request("Remove the saved token")],
      config: { selector: ".form-group:has(#lg-token-clear)", ownLabel: true,
        absent: "No token is saved, so there is nothing to remove. After you save a token, this box removes it." } },

    // Test inputs and drafts are separate from the offer. Keep the existing
    // loading/empty states, regenerate/save buttons and versioned parser save.
    ...block(".form-group:has(> #lg-test-form)", [], test("Sample answers"), test("Sample answer buttons")),
    ...block("#lg-test-context", [], visitor("Visit values")),
    ...block("#lg-test-placement-wrap", [], test("Placement")),
    ...block(".form-group:has(> #lg-test-environment)", [], test("Send to")),
    // One hidden-until-run result includes the masked response, actionable reply
    // values and their missing-field warnings (ui-payload-builder.ts:5615–5637).
    ...block("#lg-test-results", [], test("Result in plain words"), test("Cards read from the reply"),
      test("Data sent"), test("Headers sent (hidden values)"), test("Partner’s reply"), test("Reading problems"),
      test("Visit values used"), test("Values from the reply")),
    ...block(".card:has(> #lg-parse-rows)", [], reading("Where the list of cards is"),
      reading("Card field ← reply field"), reading("Reply fields from the sample reply"), reading("Reading buttons")),
    ...block("#lg-test-advanced", [], rawAnswers("Typed answers"), rawAnswers("Raw sample answers")),

    // These two blocks contain the Fix links for the server's exact reasons.
    // A readonly text provider cannot render the focusable links (ui-offers.ts:2661–2689).
    // FULL-FN: the test panel draws this note only for an offer the live auction blocks (ui-payload-builder.ts).
    [test("Blocked from the live auction")]: { kind: "widget", widget: "offers-legacy", owner: "offer", owns: [],
      covers: [test("Blocked from the live auction")],
      config: { selector: "[data-test-eligibility]", ownLabel: true, absent: "Nothing blocks this offer from the live auction." } },
    ...block("[data-eligibility-banner]", [], who("Ready for the live auction")),
    ...block('[data-lg-tab-panel="region"] .card', ["region_rules"], who("Region rules")),
    // The catalogue supplies no select options here. Keep the existing time zone
    // picker and the fallback offer search (the submitted ID is a hidden input).
    // FULL-U1 (sweep SB-1): "Day ends at" belongs to the lead offer row with Daily cap / Cap / Count (owner
    // "lead-offer", one PATCH): the moved picker's own value is that row's cap_timezone, never the old form's.
    [who("Day ends at")]: { kind: "widget", widget: "offers-legacy", owner: "lead-offer",
      config: { selector: "#lg-edit-cap-timezone", value: "cap_timezone" }, owns: ["cap_timezone"], covers: [who("Day ends at")] },
    ...block("#lg-cap-conditional fieldset", ["cap_fallback_offer_id", "cap_fallback_url"],
      who("When capped, show instead"), who("Or send to this link")),

    // P17. Readouts of the saved offer and its own GET routes; the buttons drive the page's existing saves and runs.
    // GET /offers/:id clickout_meta_last_* plus the server's token status ([data-lg-clickout-meta-status]).
    [facebook("Facebook status")]: { kind: "readonly", source: "check", describe: P17_PROVIDERS.offerFacebook },
    // Save = #lg-offer-save, Archive = PATCH status, Duplicate…/Delete… = the list page's dialogs, ← Offers = the list.
    [partner("Page buttons")]: { kind: "action", action: P17_ACTIONS.offerPage },
    // GET /dyn/l8/quotes/:quote_id/test-visits (last 7 days) fills the test's sample answers; nothing is stored.
    [test("From a test visit")]: { kind: "action", action: P17_ACTIONS.offerTestVisit },
    // #lg-test-run keeps its schema check and live-address confirmation (ui-payload-builder.ts:5399).
    [test("Run")]: { kind: "action", action: P17_ACTIONS.offerTestRun },
    // The saved last_test_status, as the payload chip shows it (ui-payload-builder.ts:5361).
    [test("Test status")]: { kind: "readonly", source: "check", describe: P17_PROVIDERS.offerTestStatus },
    [who("Today")]: { kind: "readonly", source: "usage", describe: P17_PROVIDERS.offerCap },
    [usage("Used by")]: { kind: "readonly", source: "usage", describe: P17_PROVIDERS.offerUsage },
    // A screen-only switch: shows #lg-schema-preview (the whole list, chosen field highlighted). It writes nothing.
    [sends("Show the whole list as it will be sent, chosen field highlighted")]: {
      kind: "widget", widget: P17_FIELD_WIDGET, owner: "lead-offer", owns: [],
      covers: [sends("Show the whole list as it will be sent, chosen field highlighted")],
      config: { view: "#lg-schema-preview" },
    },
    // Save a new version = #lg-schema-save, Copy as code = #lg-schema-copy, Open the Test tab = [data-pb-open-test].
    [sends("Save")]: { kind: "action", action: P17_ACTIONS.offerSchema },

    // The list page owns these dialogs. Their forms act on the selected offer
    // through the existing duplicate, usage/409 and delete handlers.
    ...block("#lg-offer-duplicate-modal", [], duplicate("New name"), duplicate("New default placement id"),
      duplicate("Copy region rules"), duplicate("Copy request settings (secrets never move)"),
      duplicate("Copy cap settings (copied turned off)"), duplicate("Duplicate buttons")),
    ...block("#lg-offer-delete-modal", [], remove("Type the offer name to confirm"), remove("Delete buttons")),
    ...block('[data-lg-tab-panel="analytics"] .toolbar-filters', [], reports("Time range")),
    // Both outcomes of renderAnalyticsPanel (ui-offers.ts:2649–2674) belong to the same date range.
    ...block('[data-lg-tab-panel="analytics"] .stats-grid, [data-lg-tab-panel="analytics"] [role="alert"]', [], reports("Numbers")),

    // The date window is a sibling of the other filters. Row actions require the
    // clicked offer's public ID, and creating an offer is a separate form/POST.
    ...block("#lg-offers-root form.toolbar-search", [], list("Find an offer")),
    ...block("#lg-offers-root .toolbar:has(> .lg-offer-filters)", [], list("Filters")),
    ...block(".leadgen-offers-list", [], list("Columns"), list("Row buttons")),
    ...block("#lg-offer-modal", [], newOffer("Offer name"), newOffer("Activity"), newOffer("Vertical"),
      newOffer("How the partner reports a sale"), newOffer("Paid by"), newOffer("Placement ids"),
      newOffer("How it gets a price"), newOffer("Fixed price, currency, order"),
      newOffer("Daily cap (set it up in the editor)"), newOffer("Tag and partner"), newOffer("New offer buttons")),
  },
  pendingReasons: {},
};
