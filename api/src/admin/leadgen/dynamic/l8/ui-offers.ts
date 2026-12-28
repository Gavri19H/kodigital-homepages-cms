import { editorFontFaces } from "../../builder-design";
import { listFilterBar, listHeader } from "../../builder-list";
import { escapeHtml } from "../../../templates/layout";
import { apiJson, branding, leadgenListQuery, leadgenPageShell, renderLeadgenTabs, statusBadge, useInspectorV2, type UiContext } from "../../ui";
import {
  DEFAULT_OFFER_SETTINGS, type OfferCode, type OfferDoc, type OfferPriceItem, type OfferPriceList, type OfferProduct,
} from "../../../../public/leadgen/dynamic/l8/model";
import { listProductOffers, readOfferSnapshot } from "../../../../public/leadgen/dynamic/l8/store";
import { listOfferFunnels } from "./offers-handlers";
import { newOfferLookScript, newOfferStyles } from "./offer-look";
import { renderOfferKeys } from "./ui-offer-keys";
import { PRICE_BOX_ATTRS } from "../../box-limits";
import { numberedTag } from "../../record-etag";
import { OFFER_EDITOR_SCRIPT, OFFER_EDITOR_SCRIPT_NEW, OFFER_EDITOR_SCRIPT_V2 } from "./ui-offer-script";
import {
  offerPriceAmount, offerSettingsTemplates, type PlanDescription, planDescriptions, productLabelRow, renderOfferSettings, renderPaymentSettings,
} from "./ui-offer-settings";

const offersPath = "/admin/leadgen/dyn/l8/offers";
const providers = { stripe: "Stripe", paypro: "PayPro" };
const modes = { test: "Test", live: "Live" };

export async function productOfferListEntries(c: UiContext) {
  const offers = await listProductOffers(c.env.DB);
  if (!offers.length) return [];
  const [usage, ready] = await Promise.all([
    listOfferFunnels(c.env.DB, "product"),
    apiJson<{ items: Array<{ id: string; check: string }> }>(c.env, "/api" + offersPath + "/ready"),
  ]);
  const checks = new Map(ready.ok ? ready.body.items.map(item => [item.id, item.check]) : []);
  return offers.map(offer => ({
    kind: "product" as const, id: offer.id, name: offer.name, href: offersPath + "/" + encodeURIComponent(offer.id),
    provider: providers[offer.provider], mode: modes[offer.mode], status: offer.status,
    usedBy: usage.get(offer.id) ?? [], check: checks.get(offer.id) ?? "Check unavailable",
  }));
}

const styles = `
.l8-header,.l8-actions,.l8-choices{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
.l8-header{justify-content:space-between;margin-bottom:16px}
.l8-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:14px;align-items:end}
.l8-entry{border-top:1px solid var(--c-border);padding-top:16px;margin-top:16px}
.l8-entry .l8-actions,.l8-prices .l8-grid{margin-top:12px}
.l8-fields,.l8-group{border:0;padding:0;min-width:0}
.l8-choice{display:inline-flex;align-items:center;gap:6px}
#l8-offer [role=status]{overflow-wrap:anywhere}
.l8-issue{display:block;overflow-wrap:anywhere}
`;

function shell(c: UiContext, content: string, scripts?: string, form = false): string {
  return leadgenPageShell({
    builder: useInspectorV2(c), form,
    ...branding(c), activePath: offersPath,
    content: renderLeadgenTabs("product") + content, styles, scripts,
  });
}

export async function productOffersPage(c: UiContext): Promise<Response> {
  const offers = await listProductOffers(c.env.DB);
  if (useInspectorV2(c)) {
    const query = leadgenListQuery(c);
    const search = query.get("search")?.trim() ?? "";
    const provider = query.get("provider") ?? "";
    const mode = query.get("mode") ?? "";
    const status = query.get("status") ?? "";
    const items = offers.filter(offer =>
      (!provider || offer.provider === provider) && (!mode || offer.mode === mode) &&
      (!status || offer.status === status) && offer.name.toLowerCase().includes(search.toLowerCase()));
    const rows = items.map(offer => {
      const href = offersPath + "/" + encodeURIComponent(offer.id);
      return `<tr>
        <td data-row-name><a href="${href}">${escapeHtml(offer.name)}</a></td>
        <td>${providers[offer.provider]}</td><td>${modes[offer.mode]}</td><td data-column="Products">${offer.products}</td>
        <td data-row-status>${statusBadge(offer.status)}</td>
        <td data-row-actions><a class="btn btn-sm btn-secondary" href="${href}">Edit</a></td>
      </tr>`;
    }).join("");
    return c.html(leadgenPageShell({
      builder: true, list: true, ...branding(c), activePath: offersPath,
      content: renderLeadgenTabs("product") + listHeader("Product offers", items.length,
        `<a class="btn btn-primary" href="${offersPath}/new">+ New product offer</a>`) + `
      <div class="builder-filters" data-bars-from="680">
        <form class="toolbar-search" method="get" role="search">
          <input type="search" name="search" placeholder="Search product offers" aria-label="Search product offers" value="${escapeHtml(search)}">
          ${Object.entries({ provider, mode, status }).filter(([, value]) => value).map(([key, value]) =>
            `<input type="hidden" name="${key}" value="${escapeHtml(value)}">`).join("")}
        </form>
        ${listFilterBar(query, "provider", "Provider", provider, [["", "All providers"], ...Object.entries(providers)])}
        ${listFilterBar(query, "mode", "Mode", mode, [["", "All modes"], ...Object.entries(modes)])}
        ${listFilterBar(query, "status", "Status", status, [["", "All statuses"], ["active", "Active"], ["archived", "Archived"]])}
      </div>
      <table data-builder-rows aria-label="Product offers list"><thead><tr>
        <th>Name</th><th>Provider</th><th>Mode</th><th>Products</th><th>Status</th><th>Actions</th>
      </tr></thead><tbody>${rows || '<tr><td colspan="6"><div class="empty-state">No product offers</div></td></tr>'}</tbody></table>`,
    }));
  }
  const rows = offers.map(offer => `<tr>
    <td><a href="${offersPath}/${escapeHtml(encodeURIComponent(offer.id))}">${escapeHtml(offer.name)}</a></td>
    <td>${providers[offer.provider]}</td><td>${modes[offer.mode]}</td><td>${offer.products}</td><td>${statusBadge(offer.status)}</td>
  </tr>`).join("");
  return c.html(shell(c, `<section class="card">
    <div class="l8-header"><h1>Product offers</h1><a class="btn btn-primary" href="${offersPath}/new">+ New product offer</a></div>
    <div class="table-wrapper"><table class="table"><thead><tr>
      <th>Name</th><th>Provider</th><th>Mode</th><th>Products</th><th>Status</th>
    </tr></thead><tbody>${rows || '<tr><td colspan="5">No product offers yet.</td></tr>'}</tbody></table></div>
  </section>`));
}

export type Choice = [value: string, label: string, disabled?: boolean];

function field(label: string, control: string): string {
  return `<label><span class="form-label">${escapeHtml(label)}</span>${control}</label>`;
}

function input(label: string, name: string, value?: string | number, attrs = 'type="text"'): string {
  return field(label, `<input class="form-input" name="${name}" ${attrs} value="${escapeHtml(value)}">`);
}

function paymentText(label: string, name: string, value?: string, disabled = false): string {
  return input(label, name, value, `type="text" data-l8-payment-text="${value === undefined ? "" : "saved"}"${disabled ? " disabled" : ""}`);
}

function select(label: string, name: string, choices: Choice[], value?: string): string {
  const options = choices.map(([key, text, disabled]) =>
    `<option value="${escapeHtml(key)}"${key === value ? " selected" : ""}${disabled ? " disabled" : ""}>${escapeHtml(text)}</option>`
  ).join("");
  return field(label, `<select class="form-select" name="${name}" aria-label="${escapeHtml(label)}">${options}</select>`);
}

function checkbox(label: string, name: string, checked: boolean): string {
  return `<label class="l8-choice"><input name="${name}" type="checkbox"${checked ? " checked" : ""}> ${label}</label>`;
}

function radios(label: string, name: string, choices: Record<string, string>, value: string): string {
  const inputs = Object.entries(choices).map(([key, text]) =>
    `<label class="l8-choice"><input type="radio" name="${name}" value="${key}"${key === value ? " checked" : ""}> ${text}</label>`
  ).join("");
  return `<fieldset class="l8-group"><legend class="form-label">${label}</legend><div class="l8-choices">${inputs}</div></fieldset>`;
}

function money(label: string, name: string, comma: boolean, cents?: number): string {
  return input(label, name, offerPriceAmount(cents), comma ? PRICE_BOX_ATTRS : 'type="number" min="0" step="0.01" inputmode="decimal"');
}

function dateTime(label: string, name: string, utc?: string): string {
  return input(label, name, "", `type="datetime-local" step="any" data-utc="${escapeHtml(utc)}"`);
}

function button(label: string, action: string, disabled = false): string {
  return `<button type="button" class="btn btn-secondary btn-sm" data-l8-action="${action}"${disabled ? " disabled" : ""}>${label}</button>`;
}

const controls = { input, paymentText, select, checkbox, radios, button };
export type OfferControls = typeof controls;

function rowAttrs(row?: OfferProduct | OfferPriceList): string {
  return `data-row-key="${escapeHtml(row?.key)}" data-row-id="${escapeHtml(row?.id)}"`;
}

function productCard(products: OfferProduct[], builder: boolean, product?: OfferProduct, rule?: PlanDescription): string {
  const renewals: Choice[] = [["", "None"]];
  for (const other of products) {
    if (other.addon || other.kind !== "subscription") continue;
    if (other.key !== product?.key) renewals.push([other.key!, other.name]);
    // Older offers can already renew into themselves. Preserve that selection on an unrelated edit.
    else if (other.key === product?.renews_into) renewals.push([other.key!, "This product", true]);
  }
  const unit = product?.interval.unit ?? "week";
  return `<div class="l8-entry" data-l8-product ${rowAttrs(product)}>
    <div class="l8-grid">
      ${input("Product name", "product_name", product?.name)}
      ${select("Kind", "kind", [["subscription", "Subscription"], ["one_time", "One-time"]], product?.kind ?? "subscription")}
      ${checkbox("Add-on", "addon", product?.addon ?? false)}
      ${money("Regular price", "regular", builder, product?.regular_cents)}
      ${money("First price", "first", builder, product?.first_cents)}${builder ? `
    </div>
    ${rule?.brief ? `<p class="form-help">${escapeHtml(rule.brief)}</p>` : ""}
    <details class="builder-more"${rule?.invalid ? " open" : ""}><summary>More</summary>
    <div class="l8-grid">` : ""}
      ${paymentText("Intro price id (Stripe)", "intro_provider_ref", product?.intro_provider_ref)}
      ${input("Billing period", "count", product?.interval.count ?? 4, 'type="number" min="1" max="52" step="1"' + (unit === "once" ? " disabled" : ""))}
      ${select("Period unit", "unit", [["week", "Weeks"], ["month", "Months"], ["once", "One time"]], unit)}
      ${select("Renews into", "renews_into", renewals, product?.renews_into ?? "")}
      ${input("Trial days", "trial_days", product?.trial_days, 'type="number" min="0" step="1"')}
      ${input("Provider price or product ID", "provider_ref", product?.provider_ref)}
      ${paymentText("App plan ID", "app_plan_id", product?.app_plan_id)}
      ${select("Add-on route", "addon_route", [["", "None", !!product?.addon_route], ["special", "Special add-on"], ["feature_unlock", "Feature unlock"]], product?.addon_route ?? "")}
      ${paymentText("Plan type label", "plan_type_label", product?.plan_type_label)}
      ${paymentText("PayPro variant", "paypro_variant", product?.paypro_variant)}
    </div>
    <div data-l8-product-labels>${(product?.labels ?? []).map(label => productLabelRow(controls, label)).join("")}</div>
    <div class="l8-actions">${button("Add product label", "add-product-label")}${button("Remove product", "remove-product")}</div>${rule ? `
    <p class="form-help" data-l8-plan-rule>${escapeHtml(rule.full)}</p>` : ""}${builder ? "</details>" : ""}
  </div>`;
}

function pricePair(key: string, name: string, heading: boolean, builder: boolean, saved?: { index: number; item: OfferPriceItem }): string {
  const itemIndex = saved ? ` data-l8-saved-item="${saved.index}"` : "";
  return `<div class="l8-grid" data-l8-price-for="${escapeHtml(key)}"${itemIndex}>${heading ? '<strong data-l8-price-plan></strong>' : ""}
    ${money("Price for " + name, "price", builder, saved?.item.price_cents)}
    ${input("Coupon or price ID for " + name, "item_ref", saved?.item.provider_ref)}
  </div>`;
}

function saleDates(list?: OfferPriceList): string {
  return `<div><div class="l8-grid">
    ${dateTime("Starts", "starts_at", list?.starts_at)}
    ${dateTime("Ends", "ends_at", list?.ends_at)}
  </div><p class="form-help">Starts and ends use your local time.</p></div>`;
}

function priceListCard(products: OfferProduct[], builder: boolean, list?: OfferPriceList): string {
  const prices = new Map(list?.items.map((item, index) => [item.product, { item, index }]));
  return `<div class="l8-entry" data-l8-pricelist ${rowAttrs(list)}>
    <div class="l8-grid">
      ${input("List name", "list_name", list?.name)}
      ${select("List kind", "list_kind", [["sale", "Sale until a date"], ["extra", "Extra, applied by a button"], ["code", "Code"]], list?.kind ?? "sale")}
      ${input("Badge text", "badge", list?.label, 'type="text" aria-describedby="l8-badge-help"')}
    </div>
    ${builder ? '<details class="builder-more"><summary>More</summary>' : ""}<div data-l8-sale-dates>${!list || list.kind === "sale" ? saleDates(list) : ""}</div>
    <div class="l8-prices">${products.map(p => pricePair(p.key!, p.name, builder, builder, prices.get(p.key!))).join("")}</div>
    <div class="l8-actions">${button("Remove price list", "remove-pricelist")}</div>${builder ? "</details>" : ""}
  </div>`;
}

function codeRow(lists: OfferPriceList[], code?: OfferCode): string {
  const choices: Choice[] = [["", "None"]];
  for (const list of lists) if (list.kind === "code") choices.push([list.key!, list.name]);
  return `<div class="l8-entry" data-l8-code>
    <div class="l8-grid">
      ${input("Code", "code", code?.code)}
      ${select("Code kind", "code_kind", [["discount", "Discount"], ["referral", "Referral"]], code?.kind ?? "discount")}
      ${select("Price list", "list", choices, code?.list ?? "")}
    </div>
    <div class="l8-actions">${button("Remove code", "remove-code")}</div>
  </div>`;
}

function editor(doc: OfferDoc, payment: string, keys: string, builder = false, tag = ""): string {
  const path = doc.id ? offersPath + "/" + encodeURIComponent(doc.id) : offersPath;
  const canArchive = doc.id && doc.status !== "archived";
  const rules = planDescriptions(doc.products, doc, builder);
  const isNew = builder && !doc.id;
  const heading = builder ? "" : `<a href="${offersPath}">Product offers</a>
  <h1 class="l8-header" id="l8-offer-title">${doc.id ? "Edit product offer" : "New product offer"}</h1>
`;
  return `${heading}  <form id="l8-offer" ${builder && doc.id ? 'aria-label="Product offer"' : 'aria-labelledby="l8-offer-title"'} method="post" action="/api${escapeHtml(path)}" data-offer-id="${escapeHtml(doc.id)}"
        data-list-url="${offersPath}" data-offer-status="${escapeHtml(doc.status ?? "active")}"${tag && ` data-offer-tag="${escapeHtml(tag)}"`}>
    <fieldset class="l8-fields" id="l8-fields"${isNew ? ` data-l8-new data-insp-entry>
      <div class="l8-head"><div class="builder-head">
        <a href="${offersPath}" class="builder-crumb lg-top-back" aria-label="Back to Product offers">‹<span> Product offers</span></a>
        <h1 id="l8-offer-title">New product offer</h1>
        <button type="submit" class="btn btn-primary">Save offer</button>
      </div>
      <div class="l8-status"><span id="l8-offer-status" role="status"></span></div></div` : ""}>
      <div class="card l8-grid">
        ${input("Offer name", "offer_name", doc.name)}
        ${radios("Provider", "provider", providers, doc.provider)}
        ${radios("Mode", "mode", modes, doc.mode)}
      </div>
      <section class="card">
        <div class="l8-header"><h2 class="card-title">Products</h2>${button("Add product", "add-product")}</div>
        <div id="l8-products">${doc.products.map((product, index) => productCard(doc.products, builder, product, rules[index])).join("")}</div>
      </section>
      <section class="card">
        <div class="l8-header"><h2 class="card-title">Price lists</h2>${button("Add price list", "add-pricelist")}</div>
        <p class="form-help" id="l8-badge-help">{%} becomes the saving, e.g. SAVE {%}</p>
        <div id="l8-pricelists">${doc.price_lists.map(list => priceListCard(doc.products, builder, list)).join("")}</div>
      </section>
      <section class="card">
        <div class="l8-header"><h2 class="card-title">Codes</h2>${button("Add code", "add-code")}</div>
        ${checkbox("Codes from the link", "from_link", doc.codes.from_link)}
        ${checkbox("Accept any promotion code from the link", "promo_from_link", doc.settings.promo_from_link === true)}
        <p class="form-help" data-l8-codes-help>Codes from the link: a code in the link that matches a code below applies it. Accept any promotion code from the link (Stripe only, needs Codes from the link): a link code that matches none below is checked with Stripe, and a valid percent-off promotion code lowers each plan's price.</p>
        <div id="l8-codes">${doc.codes.items.map(code => codeRow(doc.price_lists, code)).join("")}</div>
      </section>
      ${renderOfferSettings(controls, doc.settings, doc.provider, builder)}
      ${payment}
      ${keys}
      ${isNew ? "" : `<div class="l8-actions"><button type="submit" class="btn btn-primary">Save offer</button>
        <span id="l8-offer-status" role="status">${doc.id ? "Saved" : ""}</span>
        ${doc.id ? button("Duplicate offer", "duplicate") : ""}
        ${canArchive ? button("Archive", "archive") : ""}</div>`}
      ${canArchive ? `<div id="l8-archive-confirm" role="group" aria-labelledby="l8-archive-question" hidden>
        <p id="l8-archive-question">Save any edits and archive this offer? It will be removed from checkout choices.</p>
        <div class="l8-actions">${button("Cancel", "cancel-archive")}${button("Confirm archive", "confirm-archive")}</div>
      </div>` : ""}
    </fieldset>
  </form>
  <template id="l8-product-template">${productCard([], builder)}</template>
  <template id="l8-pricelist-template">${priceListCard([], builder)}</template>
  <template id="l8-sale-dates-template">${saleDates()}</template>
  <template id="l8-code-template">${codeRow([])}</template>
  <template id="l8-price-template">${pricePair("", "", builder, builder)}</template>
  ${offerSettingsTemplates(controls, builder)}`;
}

// New product offer asks before what was typed is lost. "Saved" stands only while the page goes to the saved offer.
const newOfferLeaveScript = String.raw`
;(function () {
  var form = document.getElementById('l8-offer');
  var status = document.getElementById('l8-offer-status');
  function values() {
    return JSON.stringify(Array.from(form.querySelectorAll('input,select,textarea')).filter(function (box) {
      return box.type !== 'file';
    }).map(function (box) {
      // A half-typed number or date reads as empty.
      return [box.name, box.type === 'checkbox' || box.type === 'radio' ? box.checked : box.value, box.validity.badInput];
    }));
  }
  var opened = null;
  window.setTimeout(function () { opened = values(); }, 0);
  window.addEventListener('beforeunload', function (event) {
    if (opened !== null && status.textContent !== 'Saved' && values() !== opened) { event.preventDefault(); event.returnValue = ''; }
  });
}());`;

export async function productOfferEditorPage(c: UiContext): Promise<Response> {
  const id = c.req.param("id");
  const stored = id ? await readOfferSnapshot(c.env.DB, id) : null;
  const doc: OfferDoc | null = id ? stored && stored.doc : {
    name: "", provider: "stripe", mode: "test", products: [], price_lists: [],
    codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS,
  };
  if (!doc) return c.html(shell(c, `<div class="card"><p>Product offer not found.</p><a href="${offersPath}">Product offers</a></div>`), 404);
  // Only the newer editor's saved offer sends its version back (offer-save.ts).
  const tag = stored && useInspectorV2(c) ? await numberedTag(stored.doc, stored.number) : "";
  const [payment, keys] = await Promise.all([
    renderPaymentSettings(c, controls, doc), renderOfferKeys(c.env.DB, doc, controls, useInspectorV2(c)),
  ]);
  const page = editor(doc, payment, keys, useInspectorV2(c), tag);
  // FULL-FN (C-27): a saved offer's page draws the Product offer screen inside its own form (the
  // moved blocks stay in the form its save reads).
  if (id && useInspectorV2(c)) {
    const native = await import("../../inspector/native-host");
    const end = page.indexOf("</form>");
    const v2Script = String.raw`
;(function () {
  var form = document.getElementById('l8-offer');
  var head = form.querySelector('.builder-head');
  var title = head.querySelector('b');
  var back = head.querySelector('.builder-crumb');
  back.classList.add('lg-top-back');
  back.setAttribute('aria-label', 'Back to Product offers');
  back.innerHTML = '‹<span> Product offers</span>';
  head.prepend(back);
  var state = document.createElement('span');
  state.className = 'offer-state';
  state.textContent = form.getAttribute('data-offer-status');
  head.querySelector('.studio-unsaved').after(state);
  head.after(form.querySelector('[data-insp-host-status]'));
  var name = form.querySelector('[data-insp-control$="/plans/offer-name"] input');
  function refreshName() {
    title.textContent = title.title = name.value || 'Product offer';
  }
  title.title = title.textContent;
  name.maxLength = 80;
  name.addEventListener('input', refreshName);
  var app = form.querySelector('[data-insp-control$="/payment/app-api-base-url"]');
  app.querySelector('.form-label').textContent = 'App address';
  app.querySelector('input').setAttribute('aria-label','App address');
  app.querySelector('input').type = 'url';
  var payment = form.querySelector('[data-insp-tab="Payment"]');
  ['app-api-base-url','buyer-identity','plan-source'].forEach(function (key) {
    payment.prepend(payment.querySelector('[data-insp-control$="/payment/' + key + '"]'));
  });
  var domain = payment.querySelector('[data-insp-group$="/apple-pay-domain-file-per-site"] > summary');
  if (domain) domain.textContent = 'Apple Pay domains';
  function fold(card) {
    var heading = card.querySelector('h2');
    var details = document.createElement('details');
    details.className = 'builder-more';
    var summary = document.createElement('summary');
    summary.textContent = heading.textContent;
    details.appendChild(summary);
    heading.hidden = true;
    while (card.firstChild) details.appendChild(card.firstChild);
    card.appendChild(details);
  }
  form.querySelectorAll('[data-l8-settings] > section:not([data-l8-issue-path="settings.wallets"]),[data-l8-issue-path="label_settings"]').forEach(fold);
  var settings = form.querySelector('[data-l8-issue-path="payment_settings"]');
  var test = settings.querySelector('[name=test_user_ids]').parentElement;
  test.querySelector('span').textContent = 'Test user IDs';
  test.nextElementSibling.textContent = 'PayPro Test only allows listed IDs. No real charges.';
  settings.querySelector('[name=payment_forecast]').options[0].textContent = 'Offer forecast';
  var quoteHint = settings.querySelector('[name=variable_quote]').closest('div').querySelector('.form-help');
  // The other text says that the quote list failed; it stays.
  if (quoteHint.textContent.startsWith('Choose')) quoteHint.textContent = 'Adds a quote’s answers to the variable pickers.';
  form.querySelector('[name=use_forecast]').parentElement.lastChild.textContent = 'Use forecast';
  form.querySelector('[name=timeout_ms]').parentElement.querySelector('span').textContent = 'Longest wait (ms)';
  fold(settings);
  form.querySelector('[name=methods_layout][value=choice]').parentElement.lastChild.textContent = 'As a choice';
  form.querySelector('[data-l8-issue-path="settings.wallets"] .form-help').textContent = 'PayPal requires Stripe support.';
  var prices = form.querySelector('[data-insp-tab="Prices"]');
  prices.querySelector('[name=from_link]').parentElement.lastChild.textContent = 'Link codes';
  prices.querySelector('[name=promo_from_link]').parentElement.lastChild.textContent = 'Any promo code';
  prices.querySelector('[data-l8-codes-help]').textContent = 'Any promo code needs Link codes and Stripe.';
  prices.querySelector('[data-insp-control$="/prices/other-offers-in-the-same-traffic-split"] > .form-label').textContent = 'Same traffic split';
  function planLabels(scope) {
    scope.querySelectorAll('[data-l8-product]').forEach(function (row) {
      var more = row.querySelector('details .l8-grid');
      // Keep the common fields first in both the visual and keyboard order.
      ['app_plan_id','provider_ref','unit','count'].forEach(function (key) {
        more.prepend(more.querySelector('[name="' + key + '"]').parentElement);
      });
    });
    [['provider_ref','Price ID'],['intro_provider_ref','Intro price ID']].forEach(function (pair) {
      scope.querySelectorAll('[data-l8-product] [name="' + pair[0] + '"]').forEach(function (input) {
        var label = input.parentElement.querySelector('.form-label');
        input.setAttribute('aria-label', label.textContent);
        label.textContent = pair[1];
      });
    });
    scope.querySelectorAll('[data-l8-action="open-id-lists"]').forEach(function (button) {
      button.textContent = 'Browse IDs';
    });
  }
  planLabels(form);
  planLabels(document.getElementById('l8-product-template').content);
  planLabels(document.getElementById('l8-id-lists-template').content);
  var prefix = '#l8-pricelists=';
  if (!location.hash.startsWith(prefix)) return;
  var key;
  try { key = decodeURIComponent(location.hash.slice(prefix.length)); } catch (_) { return; }
  if (!key) return;
  var rows = document.querySelectorAll('#l8-pricelists [data-l8-pricelist]');
  for (var row of rows) {
    if (row.getAttribute('data-row-key') !== key) continue;
    var input = row.querySelector('input[name="list_name"]');
    var view = row.closest('[data-insp-entry]');
    var tab = view && view.querySelector('[data-insp-tab-btn="Prices"]');
    if (!input || !tab) return;
    tab.click();
    for (var node = input.parentElement; node; node = node.parentElement) {
      if (node.tagName === 'DETAILS') node.open = true;
    }
    requestAnimationFrame(function () { input.scrollIntoView({ block: 'center' }); });
    return;
  }
}());`;
    const offerStyles = `<style>${editorFontFaces}
      [data-builder] #l8-offer [data-insp-native=product-offer] :is([data-l8-product],[data-l8-pricelist]) .builder-more[open]>summary{margin-bottom:9px}
      [data-builder] #l8-offer [data-insp-native=product-offer] .l8-group:has([name=show_prices]){margin-top:0}
    </style>`;
    return c.html(shell(c, offerStyles + page.slice(0, end) + native.renderNativeHost("product-offer", doc.name) + page.slice(end),
      OFFER_EDITOR_SCRIPT_V2 + native.nativeHostScripts("product-offer") + v2Script));
  }
  // Only New product offer gets here in the newer editor. Its look moves boxes, so it runs before the leaving script's first look.
  return c.html(useInspectorV2(c)
    ? shell(c, newOfferStyles + page, OFFER_EDITOR_SCRIPT_NEW + newOfferLookScript + newOfferLeaveScript, true)
    : shell(c, page, OFFER_EDITOR_SCRIPT, true));
}
