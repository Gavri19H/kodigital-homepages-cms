import type { ScalarBinding, ValueMapEntry, WidgetBinding } from "../../types";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-connections";
const id = (tab: string, label: string) => controlId(entry, tab, label);

// edit() builds the fields for one connector when its card is opened. Vault inputs,
// their Save key buttons and the header/pixel row readers must stay in that dialog.
function editor(tab: string, label: string, connector: string, selector: string, field?: string): Record<string, WidgetBinding> {
  const control = id(tab, label);
  return { [control]: {
    kind: "widget", widget: "offers-legacy", owner: "quote-area:connectors", covers: [control],
    owns: field === "plan" ? ["plan"] : field ? ["connectors"] : [],
    config: { connector, selector, field },
  } };
}

function connectorField(field: string, valueMap?: ValueMapEntry[]): ScalarBinding {
  const path = "connectors.$row." + field;
  return { kind: "scalar", owner: "quote-area:connectors", path, key: "existing:" + path, ...(valueMap && { valueMap }) };
}

// The selected connector supplies $row. Check 4 probes versioned connectors samples (conformance.ts).
export const connectorFields: Readonly<Record<string, ScalarBinding>> = {
  // dynamic/l11/shared/model.ts:24–33 (Connector) and :17–22 (FacebookSpec).
  [id("Amplitude", "Name")]: connectorField("name"),
  [id("Facebook", "Send from the browser")]: connectorField("facebook.browser"),
  [id("Facebook", "Send from the server")]: connectorField("facebook.server"),
  // Both the Facebook preset (dynamic/l11/shared/presets.ts:710) and the catalogue draw this version.
  [id("Facebook", "API version")]: connectorField("facebook.api_version", [{ option: "v20.0", stored: "v20.0" }]),
  [id("Google", "Server address")]: connectorField("web.url"),
  [id("Google", "Google Ads tag ID")]: connectorField("google_ads.tag_id"),
  [id("AppLovin and Loops", "AppLovin event key")]: connectorField("applovin.event_key"),
  [id("AppLovin and Loops", "Test mode: only send for test email addresses")]: connectorField("web.test_addresses_only"),
  [id("App account", "Address of the app account system")]: connectorField("app_account.base_url"),
  // dynamic/l11/shared/model.ts:7–15 (WebSpec). The same record can have several web connectors.
  [id("Web address", "Name")]: connectorField("name"),
  [id("Web address", "Address")]: connectorField("web.url"),
  [id("Web address", "Method")]: connectorField("web.method", [
    { option: "GET", stored: "GET" }, { option: "POST", stored: "POST" }, { option: "PUT", stored: "PUT" },
  ]),
  [id("Web address", "Body type")]: connectorField("web.body", [
    { option: "Structured data", stored: "json" }, { option: "Address parameters", stored: "query" }, { option: "Form", stored: "form" },
  ]),
};

// Fields bound on the selected connector (contract scr-connections, WC-9b, WC-9b-3).
const walkFields = [
  id("Amplitude", "Name"), id("Facebook", "Send from the browser"), id("Facebook", "Send from the server"),
  id("Google", "Server address"), id("Google", "Google Ads tag ID"), id("AppLovin and Loops", "AppLovin event key"),
  id("AppLovin and Loops", "Test mode: only send for test email addresses"),
  id("App account", "Address of the app account system"), id("Web address", "Name"), id("Web address", "Address"),
  id("Web address", "Method"), id("Web address", "Body type"),
];

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...Object.fromEntries(walkFields.map(control => [control, connectorFields[control]!])),
    ...editor("Amplitude", "API key", "amplitude", '[name="api_key"]'),
    ...editor("Facebook", "Pixels", "facebook", '[name="pixel_id"]', "facebook.pixel_ids"),
    ...editor("Facebook", "Access token", "facebook", '[name="capi_token"]'),
    ...editor("Facebook", "Test event code", "facebook", '[name="test_event_code"]'),
    // The connector editor applies this label to its own Purchase cells.
    ...editor("Google", "Conversion label", "google_ads", '[name="conversion_label"]', "plan"),
    ...editor("AppLovin and Loops", "Loops API key", "loops", '[name="api_key"]'),
    ...editor("AppLovin and Loops", "Test email endings", "loops", '[name="test_address_pattern"]', "web.test_address_pattern"),
    ...editor("Web address", "Headers", "web",
      '[name="header_name"], [name="header_source"], [name="header_value"], [name="key_name"], h4 + div + button', "web.headers"),
    // The builder board edits the funnel pixel in Funnel settings (quotes-tabs/funnel.ts:5096).
    [id("Facebook", "Funnel pixel (from Funnels board › Funnel settings)")]: { kind: "link", to: "#tab=builder" },
    // Each row belongs to this quote's site link (dynamic/l11/tab.ts:24–36).
    [id("Google", "Measurement ID (from Publish › Per site, read-only)")]: {
      kind: "readonly", source: "site", owner: "site", describe: "ga4_measurement_id", href: "#tab=activation",
    },
    // accountCalls reads the selected connector's plan cells (dynamic/l11/connectors-ui.ts:500).
    [id("App account", "Calls")]: {
      kind: "readonly", source: "computed", owner: "quote-area:connectors", describe: "app-account-calls",
    },
    [id("Web address", "Add a connection")]: { kind: "action", action: "l11-add" },
    // The platform list comes from GET /api/admin/leadgen/media-platforms (leadgen/router.ts:488).
    [id("Web address", "Ad platform postbacks (site-wide, not per funnel · read-only)")]: {
      kind: "readonly", source: "site", owner: "site", describe: "media-platforms",
    },
    [id("Web address", "Site-wide connections")]: { kind: "link", to: "/admin/conversions/connections" },
  },
  pendingReasons: {
    ...Object.fromEntries(Object.entries(connectorFields).filter(([control]) => !walkFields.includes(control))
      .map(([control, binding]) => [
        control, "NEEDS: lane 1 selected connector sample for conformance check 4 (" + binding.path + ")",
      ])),
    [id("Amplitude", "Test email endings")]:
      "NEEDS: Amplitude test-email endings consumer and editor (test_address_pattern is used only for Loops)",
    [id("Facebook", "API version")]:
      "NEEDS: lane 1 selected Facebook sample and fixed select options (API version has drawn v20.0 but no catalogue options)",
    [id("App account", "App internal key")]:
      "NEEDS: selected product offer for its app_internal_key vault editor (the App account connector has no key slot)",
  },
};
