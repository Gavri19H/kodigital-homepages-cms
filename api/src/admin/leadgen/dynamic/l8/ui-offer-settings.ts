import { escapeHtml } from "../../../templates/layout";
import {
  currencyDecimals, DEFAULT_OFFER_SETTINGS, FUNNEL_SOURCE_LABEL_NOTE, PURCHASE_FACTS, validateOfferDoc, type OfferDoc, type OfferLabel, type OfferProduct, type OfferSettings,
} from "../../../../public/leadgen/dynamic/l8/model";
import { listProductOffers } from "../../../../public/leadgen/dynamic/l8/store";
import { apiJsonAll, useInspectorV2, type UiContext } from "../../ui";
import { NUMBER_BOX_ATTRS, PRICE_ABOVE_ZERO } from "../../box-limits";
import { renderVarPickerButton } from "../var-picker";
import type { Choice, OfferControls } from "./ui-offers";

export function offerPriceAmount(cents?: number): string {
  if (cents === undefined) return "";
  const digits = String(cents).padStart(3, "0");
  return digits.slice(0, -2) + "." + digits.slice(-2);
}

function periodWords({ count, unit }: OfferProduct["interval"]): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

// Also embedded in the editor for unsaved edits and save responses: an empty or unreadable box
// leaves out its own part of the line, never the rest. A period goes with its price.
export function shortPlanPrice(product: OfferProduct, renewal?: OfferProduct, currency?: string): string {
  const first = product.first_cents ?? product.regular_cents;
  const price = Number.isFinite(first) ? (currency ? currency + " " : "") + (first / 100).toFixed(2) : "";
  if (!renewal && product.interval.unit === "once") return [price, "once"].filter(Boolean).join(" ");
  const next = renewal ?? product;
  const { count, unit } = next.interval;
  const period = Number.isFinite(count) ? " / " + count + " " + unit + (count === 1 ? "" : "s") : "";
  const trial = product.trial_days;
  const start = [trial ? "Trial " + trial + " days" : "", trial || !price ? price : price + " today"].filter(Boolean).join(", ");
  if (trial && next === product && first === next.regular_cents) return start + (price && period);
  const rest = Number.isFinite(next.regular_cents)
    ? (trial || next !== product ? "then " : "") + (next.regular_cents / 100).toFixed(2) + period : "";
  return [start, rest].filter(Boolean).join(" · ");
}

function describePlan(product: OfferProduct, renewal: OfferProduct | undefined, currency?: string): string {
  const price = (cents: number) => (currency ? currency + " " : "") + offerPriceAmount(cents);
  const first = product.first_cents ?? product.regular_cents;
  const when = product.trial_days ? `After a ${product.trial_days}-day trial` : "Today";
  const next = renewal ?? (product.interval.unit === "once" ? undefined : product);
  let words = product.interval.unit === "once"
    ? `${when}, the one-time charge is ${price(first)}.`
    : `${when}, the first charge is ${price(first)} for ${periodWords(product.interval)}.`;
  if (first !== product.regular_cents && next !== product) {
    words += ` The regular price is ${price(product.regular_cents)}.`;
  }
  if (next) {
    const target = next === product ? "the same plan" : next.name;
    const frequency = next.interval.unit === "once" ? "once" : "every " + periodWords(next.interval);
    words += ` It then renews into ${target} at ${price(next.regular_cents)} ${frequency}.`;
  }
  if (product.addon_route) words += ` It uses the ${product.addon_route.replace("_", " ")} add-on route.`;
  if (product.app_plan_id?.trim()) words += ` App plan ID ${product.app_plan_id}.`;
  return words;
}

type PlanRuleContext = Pick<OfferDoc, "provider" | "payment_settings"> & Partial<Pick<OfferDoc, "settings">>;

export interface PlanDescription {
  full: string;
  brief?: string;
  invalid?: boolean;
}

export function planDescriptions(products: readonly OfferProduct[], doc: PlanRuleContext, compact: boolean): PlanDescription[] {
  // Read the model's product issues (model.ts:535–562) once for all rows, including renewal references.
  const { issues } = validateOfferDoc({
    name: "Product offer", mode: "test", price_lists: [], codes: { from_link: false, items: [] },
    settings: DEFAULT_OFFER_SETTINGS, ...doc, products,
  });
  const byKey = new Map(products.map(product => [product.key, product]));
  return products.map((product, index) => {
    const path = `products[${index}]`;
    const issue = issues.find(issue => issue.path === path || issue.path.startsWith(path + "."));
    if (issue) return { full: issue.message, invalid: true };
    const renewal = product.renews_into === undefined ? undefined : byKey.get(product.renews_into);
    const currency = doc.settings?.currency.code;
    return {
      full: describePlan(product, renewal, currency),
      ...(compact && { brief: shortPlanPrice(product, renewal, currency) }),
    };
  });
}

export function planRuleLines(products: readonly OfferProduct[], doc: PlanRuleContext, compact = false): string[] {
  return planDescriptions(products, doc, compact).map(plan => plan.brief ?? plan.full);
}

export function planRuleWords(
  product: OfferProduct, products: readonly OfferProduct[], doc: Pick<OfferDoc, "provider" | "payment_settings">,
): string {
  const rows = [...products];
  let index = rows.indexOf(product);
  if (index < 0) {
    index = rows.findIndex(row => product.id !== undefined
      ? row.id === product.id : product.key !== undefined && row.key === product.key);
    if (index < 0) index = rows.length;
    rows[index] = product;
  }
  return planRuleLines(rows, doc)[index]!;
}

function ownDecimals(code = ""): string {
  return /^[A-Z]{3}$/.test(code) ? String(currencyDecimals(code)) : "";
}

// `comma`: the newer editor, where the rate takes a typed comma (box-limits.ts).
function rateRow(ui: OfferControls, comma: boolean, row?: OfferSettings["currency"]["rates"][number], charged?: string): string {
  // The price shown in the offer's own currency is the amount charged, so its decimals are not a choice.
  const own = row !== undefined && row.currency === charged;
  return `<div class="l8-entry l8-grid" data-l8-rate>
    ${ui.input("Country", "country", row?.country, 'type="text" maxlength="2"')}
    ${ui.input("Currency", "currency", row?.currency, 'type="text" maxlength="3"')}
    ${ui.input("Rate", "rate", row?.rate, comma ? `${NUMBER_BOX_ATTRS} ${PRICE_ABOVE_ZERO}` : 'type="number" step="any" min="0"')}
    ${ui.input("Decimals", "decimals", row?.decimals, `${comma ? 'type="text" inputmode="numeric" pattern="[0-4]" title="Enter a whole number from 0 to 4."' : 'type="number" step="1"'} min="0" max="4" placeholder="${ownDecimals(row?.currency)}"${own ? " disabled" : ""}`)}
    ${ui.button("Remove rate", "remove-rate")}
    <p class="form-help" style="grid-column:1/-1" data-l8-own-currency${own ? "" : " hidden"}>This is the currency you charge in, so the price always shows its real cents.</p>
  </div>`;
}

// R7-314: a warning, never a refusal. The page's script shows it while the name is typed.
function funnelSourceNote(name?: string): string {
  return `<p class="form-help" data-l8-label-note role="status"${name === "funnel_source" ? "" : " hidden"}>${escapeHtml(FUNNEL_SOURCE_LABEL_NOTE)}</p>`;
}

function purchaseLabelRow(ui: OfferControls, label?: OfferLabel): string {
  const source = label?.source ?? { text: "" };
  const selected = "fact" in source ? source.fact : "text";
  const options = [{ id: "text", label: "Fixed text" }, ...PURCHASE_FACTS].map(({ id, label: title }) =>
    `<option value="${id}"${id === selected ? " selected" : ""}>${escapeHtml(title)}</option>`
  ).join("");
  const targets = label?.on ?? ["subscription"];
  return `<tr data-l8-label>
    <td><input class="form-input" type="text" name="label_name" aria-label="Label name" value="${escapeHtml(label?.name)}">${funnelSourceNote(label?.name)}</td>
    <td><select class="form-select" name="value_from" aria-label="Value from">${options}</select></td>
    <td><input class="form-input" type="text" name="label_value" aria-label="Value" ${"text" in source ? `value="${escapeHtml(source.text)}"` : "disabled"}></td>
    <td><div class="l8-choices">
      ${ui.checkbox("Customer", "customer", targets.includes("customer"))}
      ${ui.checkbox("Subscription", "subscription", targets.includes("subscription"))}
      ${ui.checkbox("Payment", "payment", targets.includes("payment"))}
    </div></td>
    <td>${ui.button("Remove label", "remove-label")}</td>
  </tr>`;
}

export function productLabelRow(ui: OfferControls, label?: OfferProduct["labels"][number]): string {
  return `<div class="l8-entry l8-grid" data-l8-product-label>
    ${ui.input("Label name", "label_name", label?.name)}
    ${ui.input("Value", "label_value", label?.text)}
    ${ui.button("Remove product label", "remove-product-label")}${funnelSourceNote(label?.name)}
  </div>`;
}

function staticLabelRow(ui: OfferControls, name = "", value = ""): string {
  return `<div class="l8-entry l8-grid" data-l8-static-label>
    ${ui.input("Static label name", "static_name", name)}
    ${ui.input("Static label value", "static_value", value)}
    ${ui.button("Remove static label", "remove-static-label")}
  </div>`;
}

function variableField(label: string, name: string, ref?: string): string {
  const id = "l8-" + name;
  return `<div class="form-group"><label class="form-label" for="${id}">${escapeHtml(label)}</label>
    <input class="form-input" type="text" id="${id}" name="${name}" readonly data-dyn-pick-only value="${escapeHtml(ref)}">
    ${renderVarPickerButton(id)}
  </div>`;
}

export async function renderPaymentSettings(c: UiContext, ui: OfferControls, doc: OfferDoc): Promise<string> {
  const payment = doc.payment_settings;
  const fallback = payment?.fallback_offer_id;
  const [offers, quoteList] = await Promise.all([
    listProductOffers(c.env.DB),
    apiJsonAll<{ id: number; public_id: string; quote_name: string }>(c.env, "/api/admin/leadgen/quotes"),
  ]);
  const fallbacks: Choice[] = [["", "None"]];
  const names = new Map<string, number>();
  const visible = offers.filter(o => o.id === fallback || (o.status !== "archived" && o.id !== doc.id));
  for (const o of visible) names.set(o.name, (names.get(o.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const offer of visible) {
    const index = (seen.get(offer.name) ?? 0) + 1;
    seen.set(offer.name, index);
    const unavailable = offer.status === "archived" || offer.id === doc.id;
    if (!unavailable || offer.id === fallback) fallbacks.push([offer.id, useInspectorV2(c) ? offer.name + (names.get(offer.name)! > 1 ? ` (${index})` : "") : `${offer.name} (${offer.id})`, unavailable]);
  }
  if (fallback && !fallbacks.some(([id]) => id === fallback)) fallbacks.push([fallback, useInspectorV2(c) ? "Unavailable offer" : `Unavailable offer (${fallback})`, true]);
  const quotes = quoteList.ok ? quoteList.body.items : [];
  const query = c.req.query("quote_id");
  const quoteId = quotes.find(q => q.public_id === query || String(q.id) === query)?.public_id ?? "";
  const quoteChoices: Choice[] = [["", "Shared variables only"], ...quotes.map((q): Choice => [q.public_id, q.quote_name])];
  const ltv = payment?.ltv;
  const paypro = payment?.paypro;
  return `<div data-lg-quote-id="${escapeHtml(quoteId)}">
    <section class="card" data-l8-issue-path="payment_settings">
      <h2 class="card-title">Payment settings</h2>
      <div class="l8-grid">
        ${ui.select("Plan source", "plan_source", [["offer", "This offer"], ["app_account", "App account"]], payment?.plan_source ?? "offer")}
        ${ui.select("Buyer identity", "identity", [["email", "Email address"], ["app_account", "App account"]], payment?.identity ?? "email")}
        ${ui.input("App API base URL", "app_api_base", payment?.app_api_base, 'type="url"')}
        ${ui.select("Fallback offer", "fallback_offer_id", fallbacks, fallback ?? "")}
        ${ui.select("PayPro delivery", "paypro_delivery", [["", "Provider default"], ["iframe", "Embedded checkout"], ["redirect", "Redirect to PayPro"]], paypro?.delivery ?? "")}
        ${ui.input("Test user IDs (PayPro test mode)", "test_user_ids", payment?.test_user_ids?.join(", "), 'type="text" placeholder="Comma-separated IDs"')}${useInspectorV2(c) ? `
        <p class="form-help">PayPro Test never charges real money. Only buyers whose user ID matches this list exactly, including case, can check out. A blank list blocks everyone. Test also requires a PayPro secret key and an offer that was not forced.</p>` : ""}
        ${ui.paymentText("PayPro page template", "paypro_page_template", paypro?.page_template, !paypro)}
        ${ui.paymentText("PayPro parent domain", "paypro_parent_domain", paypro?.parent_domain, !paypro)}
        ${ui.select("Payment value forecast", "payment_forecast", [["", "Use the offer forecast"], ["on", "On"], ["off", "Off"]], ltv ? (ltv.enabled ? "on" : "off") : "")}
        ${ui.input("Payment forecast address", "payment_forecast_url", ltv?.url, 'type="url"' + ((useInspectorV2(c) ? ltv?.enabled : ltv) ? "" : " disabled"))}
      </div>
      <div class="l8-entry l8-grid">
        <div>${ui.select("Variables from quote", "variable_quote", quoteChoices, quoteId)}
          <p class="form-help">${quoteList.ok ? "Choose a quote to include its answers and calculations in the variable pickers." : "Reload to try loading the quote list again."}</p></div>
        ${variableField("Predicted value variable", "predicted_value_var", payment?.predicted_value_var)}
      </div>
    </section>
    <section class="card" data-l8-issue-path="label_settings">
      <div class="l8-header"><h2 class="card-title">Static labels</h2>${ui.button("Add static label", "add-static-label")}</div>
      <p class="form-help">For example, set origin to movetogether-payment.</p>
      <div id="l8-static-labels">${Object.entries(doc.label_settings?.static ?? {}).map(([name, value]) => staticLabelRow(ui, name, value)).join("")}</div>
      ${variableField("A/B version variable", "ab_variant_var", doc.label_settings?.ab_variant_var)}
    </section>
  </div>`;
}

// PayPal and the method layout act only through Stripe. A PayPro offer hides them and keeps their values.
export function renderOfferSettings(ui: OfferControls, { wallets, currency, labels, ltv }: OfferSettings, provider?: string, comma = false): string {
  return `<div data-l8-settings data-l8-issue-path="settings">
    <section class="card" data-l8-issue-path="settings.wallets">
      <h2 class="card-title">Wallets</h2>
      <div class="l8-choices">
        ${ui.checkbox("Apple Pay", "apple_pay", wallets.apple_pay)}
        ${ui.checkbox("Google Pay", "google_pay", wallets.google_pay)}
        <span data-l8-stripe-only${provider === "paypro" ? " hidden" : ""}>${ui.checkbox("PayPal", "paypal", wallets.paypal === true)}</span>
      </div>
      <div data-l8-stripe-only${provider === "paypro" ? " hidden" : ""}>
        ${ui.radios("Payment methods", "methods_layout", { together: "Shown together", choice: "As a choice (first pre-selected)" }, wallets.layout ?? "together")}
        <p class="form-help">PayPal shows only when the Stripe account has PayPal turned on. Otherwise checkout offers the card.</p>
      </div>
    </section>
    <section class="card" data-l8-issue-path="settings.currency">
      <div class="l8-header"><h2 class="card-title">Currency display</h2>${ui.button("Add rate", "add-rate")}</div>
      <div class="l8-grid">
        ${ui.input("Offer currency", "offer_currency", currency.code, 'type="text" maxlength="3"')}
        ${ui.radios("Show prices in", "show_prices", { offer: "Offer currency only", visitor: "Visitor's currency" }, currency.show)}
      </div>
      <div id="l8-rates">${currency.rates.map(row => rateRow(ui, comma, row, currency.code)).join("")}</div>
    </section>
    <section class="card">
      <div class="l8-header"><h2 class="card-title" id="l8-labels-title">Purchase labels</h2>${ui.button("Add label", "add-label")}</div>
      <div class="table-wrapper"><table class="table" aria-labelledby="l8-labels-title">
        <thead><tr><th scope="col">Label name</th><th scope="col">Value from</th><th scope="col">Value</th>
          <th scope="col">Apply to</th><th scope="col">Action</th></tr></thead>
        <tbody id="l8-labels">${labels.map(label => purchaseLabelRow(ui, label)).join("")}</tbody>
      </table></div>
    </section>
    <section class="card" data-l8-issue-path="settings.ltv">
      <h2 class="card-title">Value forecast</h2>
      <div class="form-group">${ui.checkbox("Use the value forecast", "use_forecast", ltv.enabled)}</div>
      <div class="l8-grid">
        ${ui.input("Forecast address", "forecast_url", ltv.url, 'type="text" inputmode="url"')}
        ${ui.input("Cache seconds", "cache_seconds", ltv.cache_seconds, 'type="number" step="1" min="0" max="3600"')}
        ${ui.input("Wait at most (ms)", "timeout_ms", ltv.timeout_ms, 'type="number" step="1" min="100" max="10000"')}
      </div>
    </section>
  </div>`;
}

export function offerSettingsTemplates(ui: OfferControls, comma = false): string {
  return `<template id="l8-rate-template">${rateRow(ui, comma)}</template>
    <template id="l8-label-template">${purchaseLabelRow(ui)}</template>
    <template id="l8-static-label-template">${staticLabelRow(ui)}</template>
    <template id="l8-product-label-template">${productLabelRow(ui)}</template>`;
}
