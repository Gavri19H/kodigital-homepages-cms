import { CATALOGUE } from "../../catalogue.generated";
import type { ScalarBinding, WidgetBinding } from "../../types";
import { P17_ACTIONS, P17_APPLE_PAY_WIDGET, P17_FIELD_WIDGET, P17_PROVIDERS } from "../../widgets/r6/p17-ids";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-product-offer";
const tab = (name: string) => (label: string) => controlId(entry, name, label);
const plans = tab("Plans");
const prices = tab("Prices");
const payment = tab("Payment");
const keys = tab("Keys and test");

function group(id: string) {
  const children = CATALOGUE.find(item => item.id === entry)!.controls.find(control => control.id === id)!.items!;
  return (label: string) => {
    const child = children.find(control => control.label === label);
    if (!child) throw new Error(`Missing catalogue control in ${id}: ${label}`);
    return child.id;
  };
}

const plan = group(plans("One plan, more settings (1-week)"));
const domain = group(payment("Apple Pay domain file, per site"));
const paypro = group(payment("PayPro"));
const forecast = group(payment("Value forecast and labels"));
const provider = plans("Provider");

function field(path: string, choices: Pick<ScalarBinding, "absentOption" | "valueMap"> = {}): ScalarBinding {
  // FULL-FJ (C-22): the product offer document is its own record (GET/PUT /dyn/l8/offers/:id, owner "product-offer").
  return { kind: "scalar", owner: "product-offer", key: "existing:" + path, path, ...choices };
}

// Paths are relative to OfferDoc (public/leadgen/dynamic/l8/model.ts:108–117).
export const productOfferScalars: Readonly<Record<string, ScalarBinding>> = {
  // validateOfferDoc, model.ts:518–520. The offer save reads these three in ui-offer-script.ts:570–572.
  [plans("Offer name")]: field("name"),
  [provider]: field("provider", { valueMap: [
    { option: "Stripe", stored: "stripe" }, { option: "PayPro", stored: "paypro" },
  ] }),
  [plans("Mode")]: field("mode", { valueMap: [
    { option: "Test", stored: "test" }, { option: "Live", stored: "live" },
  ] }),
  // model.ts:360–363. Older records can omit the entire payment_settings object.
  [payment("Plan source")]: field("payment_settings.plan_source", { absentOption: "This offer", valueMap: [
    { option: "This offer", stored: "offer" }, { option: "App account", stored: "app_account" },
  ] }),
  [payment("Buyer identity")]: field("payment_settings.identity", { absentOption: "Email address", valueMap: [
    { option: "Email address", stored: "email" }, { option: "App account", stored: "app_account" },
  ] }),
  [payment("App API base URL")]: field("payment_settings.app_api_base"),
};

function block(selector: string, owns: readonly string[], covers: readonly [string, ...string[]],
  container?: string): Record<string, WidgetBinding> {
  return {
    [covers[0]]: {
      kind: "widget", widget: "offers-legacy", owner: "offer", owns, covers,
      config: container ? { selector, container } : { selector },
    },
  };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    // Check 4 validates these on a saved product offer with validateOfferDoc (contract scr-product-offer, WC-9b).
    ...productOfferScalars,

    // productCard renders the planRuleLines verdict beside each row (ui-offers.ts:145,195,208).
    // Retain its ID pickers, row error targets, add/remove buttons and product labels.
    ...block("#l8-products", ["products"], [plans("Plans"),
      ...["Kind", "Add-on", "Stripe price ID", "Intro price ID (Stripe)", "App plan ID",
        "Lists from Stripe, PayPro and the app", "Trial days", "Renews into", "Period unit", "Add-on route",
        "Plan type label", "PayPro variant", "Product labels"].map(plan),
    ], "section"),
    // Each list contains one price and provider reference per participating plan (ui-offers.ts:165–176).
    ...block("#l8-pricelists", ["price_lists"], [prices("Price lists"), prices('Prices in "Timer discount"')], "section"),
    ...block("#l8-codes", ["codes.items", "codes.from_link", "settings.promo_from_link"], [
      prices("Codes"), prices("Codes from the link"), prices("Accept any promotion code from the link"),
    ], "section"),

    // readSettings scopes its lookups to this element (ui-offer-script.ts:510–535).
    // Pulling a rate or purchase-label table out of this ancestor would empty the next save.
    ...block("[data-l8-settings]", ["settings.wallets", "settings.currency", "settings.labels", "settings.ltv"], [
      payment("Apple Pay"), payment("Google Pay"), payment("PayPal"), payment("Payment methods layout"),
      prices("Offer currency"), prices("Show prices in"), prices("Exchange rates"),
      forecast("Cache"), forecast("Wait at most"), forecast("Purchase labels"),
    ]),
    // Keep the quote selector and both variable pickers under their shared data-lg-quote-id ancestor.
    // This same editor supplies saved offer choices, parses the test IDs into an array and clears
    // dependent PayPro/forecast settings as a unit (ui-offer-settings.ts:127–173, ui-offer-script.ts:538–551).
    ...block("#l8-offer [data-lg-quote-id]", [
      "payment_settings.fallback_offer_id", "payment_settings.paypro", "payment_settings.test_user_ids",
      "payment_settings.ltv", "payment_settings.predicted_value_var", "label_settings",
    ], [
      payment("Fallback offer"), paypro("PayPro delivery"), paypro("PayPro page template"),
      paypro("PayPro parent domain"), paypro("Test user IDs (PayPro test mode)"),
      forecast("Payment value forecast"), forecast("Payment forecast address"), forecast("Variables from quote"),
      forecast("Predicted value variable"), forecast("A/B version variable"), forecast("Static labels"),
    ]),

    // The saved provider and mode guard the vault controls. Their existing write-only editor
    // submits the value directly to its vault slot (ui-offer-keys.ts:10–25, ui-offer-script.ts:325–351).
    // The same card's Check button runs checkIds against the saved offer (ui-offer-script.ts:422–429).
    ...block("[data-l8-keys]", [], [
      keys("Publishable key"), keys("Secret key"), keys("App internal key"), keys("ID check"),
      keys("Check every ID with Stripe, PayPro and the app"),
    ]),

    // P17. GET /dyn/l8/offers/:id returns split[].offers and split[].gaps (offers-handlers.ts:91–102). Read only.
    [prices("Other offers in the same traffic split")]: { kind: "readonly", source: "usage",
      describe: P17_PROVIDERS.productPeers },
    // The Apple Pay page's own form, embedded: GET/PUT /dyn/l10/site-files (l10/apple-pay.ts). It saves itself
    // (Save file), like the key vault above; the offer record is never written.
    [domain("Sites")]: { kind: "widget", widget: P17_APPLE_PAY_WIDGET, owner: "product-offer", owns: [],
      covers: [domain("Sites"), domain("Serve on this site"), domain("File text from Stripe"), domain("")] },
    // RULINGS C-14 + C-32: "Keys for" picks which key set (test / live) the Keys rows above show and save
    // ("<mode>_<shared name>" in the vault; the checkout falls back to the shared key). It opens on the offer's saved
    // mode and NEVER writes the offer: Plans › Mode is the one control that changes the mode.
    [keys("Keys for")]: { kind: "widget", widget: P17_FIELD_WIDGET, owner: "product-offer", owns: [], covers: [keys("Keys for")],
      config: { options: ["Test", "Live"], stored: ["test", "live"], keySet: true } },
    // GET /dyn/l8/offers/:id/ready rows (check, ok, detail). Read only.
    [keys("Ready to go live?")]: { kind: "readonly", source: "check", describe: P17_PROVIDERS.productReady },
    // POST /dyn/l8/test-link { quote, mark: true, force } for the open funnel (or a funnel using this offer); Copy copies it.
    [keys("Force this offer")]: { kind: "action", action: P17_ACTIONS.productForce },
    [keys("Test link")]: { kind: "readonly", source: "computed", describe: P17_PROVIDERS.productTestLink },
  },
  pendingReasons: {},
};
