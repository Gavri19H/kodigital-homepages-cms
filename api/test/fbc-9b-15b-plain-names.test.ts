import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

// L9b-15b: the lead offer editor uses the catalogue's plain names (scr-lead-offer A1) and keeps
// today's names as data-old-label aliases. Stored names (name=, id=, data-*) never change.
const leadRoute = "/admin/leadgen/offers";
let db: SqliteDb;
beforeEach(() => { db = createDb(); });
afterEach(() => { db.close(); });

async function editorHtml(): Promise<string> {
  const saved = await call(db, "POST", "/api" + leadRoute, {
    offer_name: "Plain names", activity: "quote_funnel", vertical: "auto", conversion_tracking_method: "s2s_postback",
    offer_type: "cpl", cap_enabled: false, calls_provider_api: true, bid_source: "static", placements: ["main"],
  });
  expect(saved.status).toBe(201);
  const path = leadRoute + "/" + String(saved.json.public_id);
  const schema = await call(db, "POST", "/api" + path + "/payload-schemas", { schema_json: { version: 1, root: { type: "object", children: [
    { path: "count", name: "count", type: "number", source: "static", value: 2 },
  ] } } });
  expect(schema.status).toBe(201);
  return page(db, path + "/edit?inspector=1");
}

// [catalogue word, today's word] pairs, each drawn in 70-auction.js scr-lead-offer.
const RENAMES: ReadonlyArray<readonly [string, string]> = [
  ["Partner", "Basics"], ["Card", "Static"], ["What it sends", "Payload"], ["Reports", "Analytics"],
  ["Partner", "Provider"], ["How the partner reports a sale", "Conversion tracking method"], ["Paid by", "Offer type"],
  ["How it gets a price", "Auction mode"], ["Placements (the partner’s feed ids)", "Placements (provider placement/feed id)"],
  ["Facebook event on every click", "Facebook (Meta) event on every click"],
  ["Send a Facebook event on every click of this offer", "Fire a Facebook event on every click of this offer"],
  ["Facebook dataset (pixel) ID *", "Meta dataset (pixel) ID *"], ["Facebook event", "Meta event"],
  ["Facebook test event code", "Meta test event code (optional)"], ["Fixed price (bid)", "Static bid value"],
  ["Price currency", "Static bid currency"], ["Order among fixed-price offers", "Static order"],
  ["Click link", "Banner URL template"], ["Backup click link", "Static fallback banner URL"],
  ["Small print", "Disclaimer"], ["Card the visitor sees", "Banner creative"], ["Daily cap", "Enable offer cap"],
  ["Cap", "Cap amount *"], ["Day ends at", "Cap timezone *"], ["Count", "Count cap by *"],
  ["Fixed price, no request to the partner", "Static — no provider request"],
  ["Sends the lead, fixed price", "Provider request · static bid (CPL)"],
  ["Asks the partner for a price", "Provider request · dynamic bid (CPC)"],
  ["Server postback", "S2S postback"], ["Browser pixel", "Browser-side pixel"], ["Click (CPC)", "CPC"], ["Lead (CPL)", "CPL"],
  ["Value from", "Source"], ["Filled by", "Filled by a funnel question"], ["Fixed value", "Static value *"],
  ["Value per answer", "Value map"], ["Allowed values", "Valid values (allow-list)"], ["Date sent as", "Date output format"],
  ["Yes / no sent as", "Boolean output"], ["Change before sending", "Output format"], ["List items are", "Item type"],
  ["List comes from", "List source"], ["When it has no value, send", "Default when absent"],
  ["When it is not valid, send", "Fallback when invalid"], ["Save a new version", "Save schema version"],
  ["Live address", "Production endpoint"], ["Test address", "Staging endpoint (optional)"], ["Method", "Request method"],
  ["Who calls the partner", "Execution mode"], ["API token goes in", "Token placement"],
  ["Header or link name", "Header / query param name"], ["Reading the reply", "Response parsing"],
  ["Where the list of cards is", "Carriers path"], ["Send a test", "Run test"], ["Send to", "Environment"],
  ["Partner’s reply", "Response body"], ["Reading problems", "Parse errors"], ["Cards read from the reply", "Extracted carriers"],
  ["Values from the reply", "Response fields (macro chips)"], ["Partner key", "Carrier key (provider_id)"],
  ["Partner name", "Carrier name"], ["Paid by", "Pricing model"],
];

describe("L9b-15b plain names on the lead offer editor", () => {
  it("shows each catalogue word and keeps today's word as data-old-label", async () => {
    const html = await editorHtml();
    for (const [plain, old] of RENAMES) {
      const attr = `data-old-label="${old.replace(/&/g, "&amp;")}"`;
      expect(html.includes(`>${plain}<`) || html.includes(`/> ${plain}<`), `visible: ${plain}`).toBe(true);
      expect(html, `alias: ${old}`).toContain(attr);
    }
  });

  it("no longer shows a replaced word as visible text where the catalogue names it", async () => {
    const html = await editorHtml();
    for (const old of ["Banner URL template", "Static bid value", "Conversion tracking method", "Execution mode", "Production endpoint"]) {
      expect(html.includes(`>${old}<`), `old word still visible: ${old}`).toBe(false);
    }
  });

  it("keeps every form field name and stored hook exactly as before", async () => {
    const html = await editorHtml();
    const names = Array.from(new Set(Array.from(html.matchAll(/\sname="([^"]+)"/g), (m) => m[1]))).sort();
    for (const stored of [
      "offer_name", "provider", "tag", "activity", "vertical", "conversion_tracking_method", "offer_type", "auction_mode",
      "status", "clickout_meta_conversion", "clickout_meta_dataset_id", "clickout_meta_event_name", "clickout_meta_value_multiplier",
      "clickout_meta_value", "clickout_meta_test_event_code", "static_bid_value", "static_bid_currency", "static_order",
      "banner_url_template", "static_fallback_banner_url", "cap_enabled", "cap_amount", "cap_timezone", "cap_count_by",
      "cap_fallback_offer_id", "cap_fallback_url",
    ]) expect(names, stored).toContain(stored);
    for (const hook of ['data-lg-tab-btn="basics"', 'data-lg-tab-btn="static"', 'data-lg-tab-btn="payload"', 'data-lg-tab-btn="analytics"',
      'data-lg-tab-panel="basics"', 'id="lg-edit-bid-value"', 'id="lg-edit-banner-template"', 'data-pb-add="object"', 'data-pb-add="array"',
      'id="lg-schema-save"', 'id="lg-test-run"', 'id="lg-endpoint-production"', 'data-parse-field="click_url"']) expect(html).toContain(hook);
    // The set recorded at the base commit (a1019481 + L9b-15a): only visible text changed.
    expect(names).toEqual(["activity","api_token_param_name","api_token_placement","api_token_value","auction_mode","banner_url_template","cap_amount","cap_count_by","cap_enabled","cap_fallback_offer_id","cap_fallback_url","cap_timezone","clickout_meta_conversion","clickout_meta_dataset_id","clickout_meta_event_name","clickout_meta_test_event_code","clickout_meta_value","clickout_meta_value_multiplier","conversion_tracking_method","endpoint_production","endpoint_staging","offer_name","offer_type","placement_default","provider","range","request_execution_mode","request_method","robots","send_only_accept_field","send_only_accept_kind","send_only_accept_value","send_only_display","static_bid_currency","static_bid_value","static_brand_name","static_disclaimer","static_fallback_banner_url","static_headline","static_logo_url","static_order","static_subheadline","status","tag","vertical","viewport"]);
  });
});
