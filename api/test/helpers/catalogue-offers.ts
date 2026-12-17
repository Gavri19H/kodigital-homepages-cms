// Legacy offer panels have separate writers for the product document,
// request schema versions, and direct offer fields.
import type { Data } from "./catalogue-edits";

export function productField(leaf: string, before: Data): [string, unknown] {
  if (leaf === "exchange-rates") before.settings.currency.show = "visitor";
  if (leaf === "show-prices-in") before.settings.currency.rates = [{ country: "CA", currency: "CAD", rate: 1.3, decimals: 2 }];
  if (leaf === "codes") before.codes.from_link = true;
  if (leaf === "codes-from-the-link") before.codes.items = [{ code: "SAMPLE", kind: "referral" }];
  const fields: Data = {
    plans: ["name", "Three weeks"], kind: ["kind", "one_time"], "add-on": ["addon", true],
    "stripe-price-id": ["provider_ref", "price_three"], "intro-price-id-stripe": ["intro_provider_ref", "price_intro"],
    "app-plan-id": ["app_plan_id", "three_week"], "trial-days": ["trial_days", 3],
    "renews-into": ["renews_into", "next_plan"], "period-unit": ["interval.unit", "month"],
    "add-on-route": ["addon_route", "special"], "plan-type-label": ["plan_type_label", "4_week"],
    "paypro-variant": ["paypro_variant", "three_weeks"], "product-labels": ["labels", [{ name: "group", text: "Gold" }]],
  };
  if (fields[leaf]) {
    const plan = before.products[0];
    if (leaf === "kind") Object.assign(plan, { interval: { unit: "once", count: 1 }, addon: true });
    if (leaf === "add-on-route") plan.addon = true;
    if (leaf === "renews-into") {
      before.products.push({ ...plan, name: "Renewal", key: "next_plan", app_plan_id: "next_app_plan", provider_ref: "price_renewal" });
      plan.interval = { unit: "week", count: 1 };
    }
    if (leaf === "period-unit") plan.addon = true;
    if (leaf === "intro-price-id-stripe") plan.first_cents = 900;
    return ["products.0." + fields[leaf][0], fields[leaf][1]];
  }
  if (leaf === "price-lists" || leaf === "prices-in-timer-discount") {
    const price = { product: "plan", price_cents: 1200, provider_ref: "price_sale" };
    before.price_lists = [{ name: "Special", key: "special", kind: "sale", items: [price] }];
    return leaf === "price-lists" ? ["price_lists.0.name", "Sale"] : ["price_lists.0.items.0.price_cents", 1000];
  }
  if (leaf.startsWith("paypro-") || leaf.startsWith("test-user-ids")) before.provider = "paypro";
  if (leaf === "paypro-page-template" || leaf === "paypro-parent-domain") before.payment_settings.paypro = { delivery: "iframe" };
  if (leaf === "a-b-version-variable") before.label_settings = { static: {} };
  if (leaf === "fallback-offer") before.provider = "paypro";
  const edits: Data = {
    "fallback-offer": ["payment_settings.fallback_offer_id", before.fallback],
    codes: ["codes.items", [{ code: "SAMPLE", kind: "referral" }]], "codes-from-the-link": ["codes.from_link", true],
    "accept-any-promotion-code-from-the-link": ["settings.promo_from_link", true],
    "apple-pay": ["settings.wallets.apple_pay", true], "google-pay": ["settings.wallets.google_pay", true],
    paypal: ["settings.wallets.paypal", true], "payment-methods-layout": ["settings.wallets.layout", "choice"],
    "offer-currency": ["settings.currency.code", "EUR"], "show-prices-in": ["settings.currency.show", "visitor"],
    "exchange-rates": ["settings.currency.rates", [{ country: "CA", currency: "CAD", rate: 1.3, decimals: 2 }]],
    cache: ["settings.ltv.cache_seconds", 120], "wait-at-most": ["settings.ltv.timeout_ms", 2000],
    "purchase-labels": ["settings.labels", [{ name: "site", source: { fact: "site_host" }, on: ["payment"] }]],
    "paypro-delivery": ["payment_settings.paypro.delivery", "iframe"],
    "paypro-page-template": ["payment_settings.paypro.page_template", "weekly"],
    "paypro-parent-domain": ["payment_settings.paypro.parent_domain", "shop.example.org"],
    "test-user-ids-paypro-test-mode": ["payment_settings.test_user_ids", ["sample_visitor"]],
    "payment-value-forecast": ["payment_settings.ltv", { enabled: true, url: "https://example.org/estimate" }],
    "payment-forecast-address": ["payment_settings.ltv.url", "https://example.org/estimate"],
    "predicted-value-variable": ["payment_settings.predicted_value_var", "ready:plan_days"],
    "a-b-version-variable": ["label_settings.ab_variant_var", "ready:ab_variant"],
    "static-labels": ["label_settings.static", { funnel_source: "sample" }],
  };
  if (leaf === "payment-forecast-address") before.payment_settings.ltv = { enabled: true };
  if (!edits[leaf]) throw Error("Missing product edit " + leaf);
  return edits[leaf];
}

function payloadField(leaf: string, before: Data): [string, unknown] {
  const base = { path: "data.field", name: "field", type: "string", source: "answer", internal_field: "age" };
  const schema = before.schema_json = { version: 1, root: { type: "object", children: [base] } };
  const answerFields: Data = {
    name: ["name", "edited"], label: ["label", "Sample"], required: ["required", true], type: ["type", "number"],
    "filled-by": ["internal_field", "score"], "longest-text-accepted": ["free_text_max_length", 36],
    "allowed-characters": ["free_text_pattern", "letters"], "my-own-pattern": ["free_text_pattern_custom", "^[A-Z]{2}$"],
    "allowed-values": ["valid_values", ["up", "down"]], "free-text-no-fixed-answer-list": ["valid_values", undefined],
    "date-sent-as": ["transform", [{ kind: "formatDate", format: "YYYY-MM-DD" }]],
    "my-own-date-format": ["transform", [{ kind: "formatDate", format: "DD/MM/YYYY" }]],
    "yes-no-sent-as": ["transform", [{ kind: "mapBoolean" }]], "for-yes-send": ["value_map", { true: "Accepted" }],
    "for-no-send": ["value_map", { false: "Declined" }], "change-before-sending": ["transform", [{ kind: "trim" }]],
    "when-it-has-no-value-send": ["default", "Missing"], "when-it-is-not-valid-send": ["fallback", "Unknown"],
    "value-to-send-instead": ["fallback", "Other"], "time-value-to-send-instead": ["fallback", "12:34"],
    "send-this-field-only-when": ["conditional", { when: "plan", op: "eq", value: "monthly" }],
    "copy-from-field": ["internal_field", "first_answer"],
  };
  if (leaf === "allowed-values") Object.assign(base, { type: "enum", valid_values: ["unknown"] });
  if (leaf === "name") base.path = "data.edited";
  if (leaf === "my-own-pattern") Object.assign(base, { free_text_pattern: "custom" });
  if (leaf === "free-text-no-fixed-answer-list") Object.assign(base, { valid_values: ["up", "down"] });
  const target = "schema_json.root.children";
  if (answerFields[leaf]) return [target + ".0." + answerFields[leaf][0], answerFields[leaf][1]];
  if (leaf === "fixed-value" || leaf === "value-from") return [target + ".0", {
    name: "field", path: "data.field", type: "string", source: "static", value: "Sample",
  }];
  if (leaf === "group-or-list" || leaf.startsWith("list-") || leaf === "fixed-list-items") {
    return [target + ".0", { name: "items", path: "items", type: "array", source: "static", value: ["a", "b"] }];
  }
  if (["add", "fields", "copy", "whole-list-as-raw-data", "raw-field-data", "field-buttons"].includes(leaf)) {
    return [target, [...schema.root.children, { ...base, path: "data.extra", name: "extra", internal_field: "extra" }]];
  }
  return [target + ".0.value_map", { option_1: "A", option_2: "B" }];
}

export function leadField(path: string, leaf: string, before: Data): [string, unknown] {
  if (path === "headers") {
    before.headers = [{ header_name: "X-Example", value_kind: "static", value_text: "Original" }];
    return ["headers.0.value_text", "Edited"];
  }
  if (path === "region_rules") {
    before.region_rules = [{ dimension: "state", action: "exclude", values: ["CA"], priority: 10 }];
    return ["region_rules.0.values", ["UT"]];
  }
  if (leaf === "when-capped-show-instead") return ["cap_fallback_offer_id", before.fallback];
  if (path === "placements") {
    before.placements = [{ placement_id: "default", is_default: true }];
    return ["placements.0.placement_id", "newfeed"];
  }
  if (path === "schema_json.root.children") return payloadField(leaf, before);
  if (path === "send_only_json") return [path,
    { display: "send_only", accept: { kind: "field_equals", field: "result.status", value: "Accepted" } }];
  if (leaf === "or-send-to-this-link") return ["cap_fallback_url", "https://example.org/offer"];
  const edits: Data = {
    calls_provider_api: true, placements: ["sample"], static_logo_url: "https://example.org/sample.webp",
    static_bid_currency: "EUR", clickout_meta_event_name: "Lead", banner_url_template: "https://example.org/deal?from={utm_source}",
    cap_timezone: "America/New_York",
  };
  if (!Object.hasOwn(edits, path)) throw Error("Missing lead offer edit " + path);
  return [path, edits[path]];
}

export function connectionField(leaf: string, before: Data): [string, unknown] {
  const connector = before.connectors[0];
  if (leaf === "pixels") return ["connectors.0.facebook.pixel_ids", ["987654321098765"]];
  if (leaf === "headers") return ["connectors.0.web.headers", [{ name: "X-Example", value: "yes" }]];
  // F4 (CR-S7-3): the Pixel tab's Platform choice is stored as the pixel connection's preset.
  if (leaf === "platform") {
    before.connectors[0] = { id: connector.id, kind: "pixel", name: "Pixel", pixel: { script_url: "https://example.com/pixel.js?id={id}",
      pixel_id: "P1", call: { global: "px", style: "fn", init: "init", track: "track" } } };
    return ["connectors.0.pixel.preset", "reddit"];
  }
  if (leaf === "test-email-endings") {
    connector.preset = "loops";
    return ["connectors.0.web.test_address_pattern", "@example.org"];
  }
  const account = connector.kind === "app_account";
  const cell: Data = { key: "selected", connector_id: connector.id, event: "signup", fields: [], rules: {} };
  let moment = "purchase";
  if (account) { cell.op = "register"; moment = "email_given"; }
  if (leaf === "conversion-label") cell.fields.push({ name: "transaction_id", source: { event: "event_id" } });
  if (leaf === "existing-accounts") {
    cell.op = "profile";
    cell.fields.push({ name: "visitor", source: { event: "event_id" } });
  }
  if (leaf === "pop-up-moments" || leaf === "only-for-these-pop-ups") moment = "popup_shown";
  if (leaf === "parts") moment = "part_seen";
  if (leaf === "only-on-these-screens") moment = "screen_seen";
  if (leaf === "skip-the-event-if-empty") cell.fields.push({ name: "visitor", source: { event: "event_id" } });
  before.plan = [{ moment, cells: [cell] }];
  const screen = "lgs_01M99E5Y84CB1G8T114X6MBKRE";
  const picks: Data = {
    "event-name": ["event", "sample_event"], "conversion-label": ["event", "sample_conversion"],
    "send-as": ["op", "event"], fields: ["fields", [{ name: "visitor", source: { event: "event_id" } }]],
    messages: ["messages.signup_failed", "Please try again"], "wait-at-most": ["wait_s", 19],
    "email-already-has-an-account": ["rules.on_existing", "reset_password"],
    "first-purchase-only": ["rules.first_purchase_only", true], "plan-purchases-only": ["rules.plans_only", true],
    "browser-pixel-only-no-server-copy": ["rules.browser_only", true],
    "only-when-the-browser-pixel-fired": ["rules.only_if_browser_fired", true],
    "only-new-accounts": ["rules.new_accounts_only", true], "how-often": ["rules.how_often", "session"],
    "only-on-these-screens": ["rules.screens", [screen]], "only-for-these-pop-ups": ["rules.popups", [before.popup]],
    parts: ["rules.parts", ["part_1"]], "skip-the-event-if-empty": ["rules.require", ["visitor"]],
    "existing-accounts": ["rules.existing_fields", ["visitor"]], "action-app-account-cells": ["op", "profile"],
  };
  const edit = picks[leaf];
  if (!edit) throw Error("Missing connection edit " + leaf);
  return ["plan.0.cells.0." + edit[0], edit[1]];
}

export function trafficField(leaf: string, path: string, before: Data): [string, unknown] {
  const [a, b] = before.targets as Data[];
  const condition = { groups: [{ field: "state", op: "eq", value: "UT" }] };
  if (path === "field_map_json") {
    before.mode = "automatic";
    return [path, { headline: "headline", click_url: "cta" }];
  }
  if (path === "offers") {
    before.offers = [{ offer_placement_id: a!.placement, static_order: 0 }];
    return ["offers.0.static_bid_override", 5];
  }
  // #11: the share page's settings (saved on the "Everyone else" share, read back as its settings).
  if (path === "shares") {
    before.share_settings = true;
    const share: Record<string, [string, unknown]> = {
      "wait-for-partners-at-most": ["timeout_ms", 20], winner: ["winner_logic", "average_bid"],
      "lowest-accepted-bid": ["floor_type", "absolute_bid"], "lowest-accepted-bid-value": ["floor_value", 0.07],
      "lowest-accepted-bid-counts": ["floor_counts", "bidding"], "warn-when-offers-are-paid-differently": ["mixed_payout_warn", 0],
      show: ["multi_offer", "disabled"], "include-fixed-price-offers": ["surface_static_bid_offers", 1],
      "show-at-most": ["show_at_most", 2], "from-one-offer-at-most": ["per_offer_at_most", 1],
      "fill-empty-slots": ["backfill", "enabled"], "fill-them": ["backfill_trigger", "on_click"],
      "fill-from-offer": ["backfill_source_offer_id", a!.id],
    };
    // The block owns "shares", so the setting is written under shares.settings.
    const settings: Data = {};
    if (leaf === "fill-them" || leaf === "fill-from-offer") settings.backfill = "enabled";
    if (leaf === "lowest-accepted-bid") settings.floor_value = 0.07;
    if (leaf === "show") settings.multi_offer = "enabled";
    if (leaf === "include-fixed-price-offers") settings.surface_static_bid_offers = 0;
    before.shares = { settings };
    const [key, value] = share[leaf] ?? share.winner!;
    return ["shares.settings." + key, value];
  }
  if (path === "name") {
    Object.assign(before, { name: "Group", shares: [{ name: "First", share_pct: 100 }] });
    if (leaf === "bucket-name") return ["name", "Eligible"];
    if (leaf === "if-the-visitor-s-answers-match-all-of-these") return ["conditions_json", condition];
    return ["shares", [{ name: "First", share_pct: 40 }, { name: "Second", share_pct: 60 }]];
  }
  Object.assign(before, { rule_level: "offer", target_offer_id: a!.id, action: "exclude", conditions_json: { groups: [] } });
  // #11: Companies rules (Applies to › Companies): Hide or Show only, From offer, If none of them is there.
  if (["applies-to", "companies", "from-offer", "if-none-of-them-is-there"].includes(leaf)) {
    delete before.target_offer_id;
    before.carrier_match_json = { carrier_keys: [leaf === "companies" ? "sample" : "demo"] };
    if (leaf === "applies-to") return ["rule_level", "carrier"];
    before.rule_level = "carrier";
    if (leaf === "companies") return ["carrier_match_json", { carrier_keys: ["demo"] }];
    if (leaf === "from-offer") return ["target_offer_id", b!.id];
    // "If none of them is there": Show nothing (strict, the default) → Show the others.
    Object.assign(before, { action: "include_only", strictly_override: true });
    return ["strictly_override", false];
  }
  if (leaf === "offers-in-the-group") {
    delete before.target_offer_id;
    Object.assign(before, { rule_level: "tier", action: "include_only" });
    return ["tier_offer_ids", [a!.id, b!.id]];
  }
  if (leaf === "waterfall-steps") {
    delete before.target_offer_id;
    before.action = "waterfall";
    return ["tiers", [{ offer_ids: [a!.id] }, { offer_ids: [b!.id] }]];
  }
  if (leaf === "then") return ["action", "include_only"];
  if (leaf === "offer") return ["target_offer_id", b!.id];
  if (leaf === "order") return ["priority", 57];
  if (leaf === "overrides-other-rules") return ["strictly_override", true];
  if (leaf === "on") return ["enabled", false];
  if (leaf === "values-for-in-list") return ["conditions_json", { groups: [{ field: "state", op: "in", values: ["CA", "UT"] }] }];
  if (leaf === "from-to-for-between") return ["conditions_json", { groups: [{ field: "age", op: "range", from: 20, to: 35 }] }];
  if (leaf === "value-type-typed-values") return ["conditions_json", { groups: [{ field: "homeowner", op: "eq", value: true }] }];
  if (leaf === "custom-field-name") return ["conditions_json", { groups: [{ field: "sample", op: "eq", value: true }] }];
  return ["conditions_json", condition];
}
