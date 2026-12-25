import { ADDON_PREVIEW_CSS, CHECKOUT_DEFAULTS, CHECKOUT_PAYMENT_TEXT_FIELDS, CHECKOUT_TEXT_DEFAULTS, PICKED_PREVIEW_CSS, type CheckoutProps } from "../../../../public/leadgen/dynamic/l9/model";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import type { DynInspectorGroup } from "../slots";
import { renderVarPickerButton } from "../var-picker";
import { escapeHtml } from "../../../templates/layout";
import { plansSettingsHtml, PLANS_SETTINGS_SCRIPT, PLANS_SETTINGS_V2_SCRIPT } from "./inspector-plans";

const parts = [
  ["plans", "Plans"],
  ["summary", "Order summary"],
  ["payment", "Payment"],
  ["guarantee", "Guarantee line"],
] as const;

interface TextField {
  key: keyof NonNullable<CheckoutProps["texts"]> | "popular_text";
  id: string;
  label: string;
  placeholder?: string;
  help?: string;
  mode?: CheckoutProps["mode"];
}

const textFields: readonly TextField[] = [
  { key: "button", id: "l9-button", label: "Button text", mode: "one_tap" },
  { key: "skip", id: "l9-skip", label: "Skip text", mode: "one_tap" },
  { key: "popular_text", id: "l9-popular-text", label: "Most popular text", placeholder: "Most popular" },
  { key: "unit", id: "l9-unit", label: "Unit text", placeholder: CHECKOUT_TEXT_DEFAULTS.unit },
  { key: "plans_label", id: "l9-plans-label", label: "Plans label", placeholder: CHECKOUT_TEXT_DEFAULTS.plans_label },
  { key: "guarantee", id: "l9-guarantee", label: "Guarantee text", mode: "buy" },
  {
    key: "discount_line", id: "l9-discount-line", label: "Discount line", mode: "buy", placeholder: "{list} discount ({%})",
    help: "{list} = the price list's name, {%} = the saving",
  },
  { key: "day_total", id: "l9-day-total", label: "Per-day total text", mode: "buy", placeholder: "Total per day:" },
  { key: "total", id: "l9-total", label: "Total text", mode: "buy", placeholder: "Total today:", help: "{amount} = the total, shown inside the text" },
  { key: "save_line", id: "l9-save-line", label: "Save line", mode: "buy", placeholder: "You save {amount} ({%})", help: "{amount} = the saving in money" },
  { key: "load_error", id: "l9-load-error", label: "Price loading error text", placeholder: CHECKOUT_TEXT_DEFAULTS.load_error },
  { key: "retry", id: "l9-retry", label: "Retry button text", placeholder: CHECKOUT_TEXT_DEFAULTS.retry },
  { key: "no_offer", id: "l9-no-offer", label: "Text when no offer is available", placeholder: CHECKOUT_TEXT_DEFAULTS.no_offer },
];

const paymentFields: TextField[] = CHECKOUT_PAYMENT_TEXT_FIELDS.map(({ key, paymentKey, placeholder }) => {
  const words = paymentKey.replace(/_/g, " ").replace(/\bpaypro\b/g, "PayPro").replace(/\baddon\b/g, "add-on");
  const label = paymentKey === "pay" ? "Pay button" : paymentKey === "pay_amount" ? "Pay button with amount"
    : paymentKey === "retry" ? "Retry payment button" : words.charAt(0).toUpperCase() + words.slice(1);
  return { key, id: "l9-payment-" + paymentKey.replace(/_/g, "-"), label, placeholder };
});

// Catalogue part-checkout "Messages" (funnel-cms-plan catalogue specs/60-offers.js MSG60): every text the visitor can
// read, grouped by situation. Each row is the catalogue's "Shown when" label and today's text; the stored key is
// found by that text, so the stored `texts.*` fields never change. Add-on messages show on the one-tap checkout.
type MessageRow = readonly [label: string, text: string];
const MESSAGE_GROUPS: readonly { label: string; mode?: TextField["mode"]; rows: readonly MessageRow[] }[] = [
  { label: "Buttons and labels", rows: [["Pay button", "Pay"], ["Pay button with amount", "Pay {amount}"], ["While paying", "Processing"],
    ["Try again button", "Try again"], ["Secure line", "Secure checkout"], ["Checkout not showing? link", "Checkout not showing?"],
    ["Check again button", "Check again"], ["Wallet choice", "One-click payment"], ["Card choice", "Credit card"]] },
  { label: "Card and bank problems", rows: [
    ["Card declined", "Your payment was declined. Check your details or try another card."],
    ["Payment did not go through", "We couldn’t complete this payment. Please try again."],
    ["Bank did not approve", "Your bank did not approve this payment. Please try again."],
    ["Bank return not verified", "We couldn’t verify this bank return. Please check your membership before paying again."],
    ["Choose the plan from the bank check", "Choose the plan from your bank check to finish this payment."],
    ["Wallet not on this device", "Wallet unavailable. You can pay by card."],
    ["Total changed", "Your total is now {total}. Confirm this amount to pay."]] },
  { label: "Loading problems", rows: [
    ["Prices did not load", "Prices could not load. Please try again."], ["Prices: retry button", "Retry"],
    ["No offer available", "This offer isn’t available right now."],
    ["Payment form did not load", "Secure payment could not load. Please try again."],
    ["Secure checkout did not open", "We couldn’t open secure checkout. Please try again."],
    ["Could not prepare payment", "We couldn’t prepare secure payment. Please try again."],
    ["Card form unavailable", "We couldn’t load the secure payment form. Please try again."],
    ["Could not resume payment", "We couldn’t resume secure payment. Please try again."],
    ["Could not save for a bank return", "We couldn’t save this checkout for a bank return. Please try again."]] },
  { label: "Account problems", rows: [
    ["Email missing", "Please enter your email before checking out."], ["Not signed in", "Please sign in before checking out."],
    ["Sign-in not valid", "We couldn’t verify your sign-in. Please sign in again before checking out."],
    ["Account not verified", "We couldn’t verify your account. Please try again."],
    ["Account check failed", "We couldn’t check your membership account. Please try again."],
    ["Account not prepared", "We couldn’t prepare your membership account. Please try again."],
    ["Already a member", "You already have an active membership. Open Account to manage your plan instead of checking out again."],
    ["Status check failed", "We couldn’t check your membership status. Please try again."]] },
  { label: "Plan and price problems", rows: [
    ["Plan no longer exists", "This membership plan is no longer available. Please choose another plan."],
    ["Plan not available", "This membership plan is not available. Please choose another plan."],
    ["Plan did not load", "We couldn’t load this membership plan. Please try again."],
    ["Offer not available", "This membership offer is not available. Please choose another plan."],
    ["Selection not valid", "Checkout is unavailable for this selection. Please go back and choose your plan again."],
    ["Total not confirmed (plan)", "We couldn’t confirm today’s total for this plan. Please choose another plan."],
    ["Total not confirmed", "We couldn’t confirm today’s total. Please try again."],
    ["Discount not applied", "We couldn’t apply your introductory discount. Please try again."],
    ["Membership not started", "We couldn’t start your membership. Please try again."]] },
  { label: "Busy, please wait", rows: [
    ["Checkout already running", "A membership checkout is already in progress. Please wait a moment and try again."],
    ["Too many tries", "Too many payment attempts. Please wait a minute and try again."], ["Try in a moment", "Please try again in a moment."],
    ["Could not start checkout", "Could not start membership checkout. Please try again."],
    ["Could not replace the old checkout", "We couldn’t replace your previous checkout. Please try again."],
    ["Attempt replaced", "This checkout attempt was replaced. Please try again."],
    ["Membership not active yet", "The subscription is not active yet. Please try again."],
    ["Membership can no longer finish", "This subscription can no longer be finalized."],
    ["Checkout not confirmed", "We couldn’t confirm this membership checkout."],
    ["Purchase status unknown", "We couldn’t confirm your purchase status. Please try again in a moment."]] },
  { label: "PayPro", rows: [
    ["Choose the plan from PayPro", "Choose the plan from your PayPro checkout to finish this payment."],
    ["PayPro waiting", "Your PayPro checkout is awaiting confirmation. Please wait before trying another payment."],
    ["PayPro declined", "Your payment was declined. You can try again."],
    ["PayPro not confirmed yet", "We can’t confirm your PayPro payment yet. Please check again in a moment."],
    ["PayPro pending", "Your PayPro checkout is awaiting confirmation."],
    ["PayPro order on hold", "Your PayPro order is awaiting payment confirmation."],
    ["PayPro order on hold, with number", "Your PayPro order is awaiting payment confirmation. Order {order}."],
    ["Another checkout open", "Another checkout is still open. Please check again in a moment."],
    ["PayPro: already a member", "You already have an active membership."]] },
  { label: "Add-on messages", mode: "one_tap", rows: [
    ["Already owned", "You already own this add-on."], ["Sign in to add", "Sign in to your account to add this item."],
    // The catalogue drew "Add a card to buy this add-on."; the stored field keeps today's wording as its placeholder.
    ["No saved card", "We couldn't charge this add-on because no card is saved. No purchase was made. Please continue with the skip button."],
    ["Declined", "Your payment was declined. Please try again."], ["Not confirmed", "We couldn’t confirm this add-on. Please try again."],
    ["Check your account", "We couldn’t confirm this add-on. Check your account for the purchase."],
    ["Bank result not verified", "We couldn’t verify the bank result. Check your account for the purchase."],
    ["Total changed", "Your total is now {total}. Choose the offer again to confirm this amount."],
    ["Total changed (PayPro)", "Your total is now {total}. Refresh the offer and select the add-on again."],
    ["Saved card can’t be used", "This saved payment method is unavailable for this purchase."]] },
];
const sameText = (left?: string, right?: string) => left !== undefined && right !== undefined &&
  left.replace(/[’‘]/g, "'") === right.replace(/[’‘]/g, "'");
// Each group's fields, matched by today's text; a field no row names stays in the group that holds its neighbours.
export const checkoutMessageGroups = MESSAGE_GROUPS.map(group => ({
  ...group,
  fields: group.rows.map(([label, text]) => {
    const field = [...paymentFields, ...textFields].find(candidate => sameText(candidate.placeholder, text));
    if (!field) throw new Error("No Checkout text matches the catalogue row " + label);
    return { ...field, label, mode: undefined };
  }),
}));
const groupedKeys = new Set(checkoutMessageGroups.flatMap(group => group.fields.map(field => field.key)));
const leftOver = paymentFields.filter(field => !groupedKeys.has(field.key));
if (leftOver.length) throw new Error("Checkout texts with no message group: " + leftOver.map(field => field.key).join(", "));

function messageGroups(): string {
  return checkoutMessageGroups.map(({ label, mode, fields }, index) =>
    `<details class="form-group" data-l9-messages="${index}"${modeAttributes(mode)}${index === 0 ? " open" : ""}>` +
    `<summary class="form-label">${escapeHtml(label)} (${fields.length})</summary>${fields.map(textInput).join("")}</details>`).join("");
}

// Ticks stored only while on, except the original save-line tick.
const flags = [
  ["cross_unit", "l9-cross-unit", "Cross out the old unit price too"],
  ["show_day_total", "l9-show-day-total", "Show the total per day"],
  ["only_on_discount", "l9-only-on-discount", "Show the per-day and save lines only while there is a discount"],
] as const;
// Ticks drawn just before or after a copy field they belong to.
const tickBefore: Record<string, string> = {
  save_line: checkbox("l9-show-save-line", "Show what they save", "buy"),
  day_total: checkbox(flags[1][1], flags[1][2], "buy"),
};
const tickAfter: Record<string, string> = { save_line: checkbox(flags[2][1], flags[2][2], "buy") };

function select(id: string, label: string, options: readonly (readonly [string, string])[]): string {
  return `<div class="form-group"><label class="form-label" for="${id}">${label}</label>
    <select class="form-input" id="${id}">${options.map(([value, name]) => `<option value="${value}">${name}</option>`).join("")}</select></div>`;
}

function modeAttributes(mode: TextField["mode"]): string {
  return mode ? ` data-l9-mode-only="${mode}"${mode === "one_tap" ? " hidden" : ""}` : "";
}

function checkbox(id: string, label: string, mode?: TextField["mode"]): string {
  return `<div class="studio-row-between"${modeAttributes(mode)}><label class="lg-check-label" for="${id}">${label}</label><span class="lg-check"><input type="checkbox" id="${id}" /></span></div>`;
}

function textInput({ id, label, placeholder, help, mode }: TextField): string {
  return `<div class="form-group"${modeAttributes(mode)}>
    <div class="studio-row-between"><label class="form-label" for="${id}">${label}</label>${renderVarPickerButton(id)}</div>
    <textarea rows="1" class="form-input" maxlength="200" id="${id}"${placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : ""}${help ? ` aria-describedby="${id}-help"` : ""}></textarea>
    ${help ? `<p class="form-help" id="${id}-help">${escapeHtml(help)}</p>` : ""}</div>`;
}

// X5: v2 = the full editor; the classic Studio keeps its bytes (slots.ts v2Script).
const scriptFor = (v2: boolean) => `(function () {
  var defaults = ${JSON.stringify(CHECKOUT_DEFAULTS)};
  var parts = ${JSON.stringify(parts.map(([key]) => key))};
  var textFields = ${JSON.stringify([...textFields, ...paymentFields].map(({ key, id }) => ({ key, id })))};
  var flags = ${JSON.stringify(flags.map(([key, id]) => ({ key, id })))};
  var spanToken = ${SPAN_TOKEN_RE};
  var sourceRequest;
  var sourceOptions;
  var sourceErrorText = 'Could not load product offers. Try again.';

  function renderSources(select, status, value) {
    select.textContent = '';
    var placeholder = appendOption(select, '', 'Choose an offer or auction');
    placeholder.disabled = true;
    var listed = false;
    (sourceOptions || []).forEach(function (option) {
      appendOption(select, option.value, option.label);
      if (option.value === value) listed = true;
    });
    if (value && !listed) appendOption(select, value, 'Saved choice');
    select.value = value;
    if (sourceOptions === null) status.textContent = sourceErrorText;
    else if (sourceOptions === undefined) status.textContent = 'Loading offers\\u2026';
    else status.textContent = sourceOptions.length ? '' : 'No product offers yet. Create one under Offers \\u203a Product offers.';
  }

  function appendOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
    return option;
  }

  function sourceChoices(rows, kind, label) {
    if (!Array.isArray(rows)) return [];
    return rows.filter(function (row) {
      return row && typeof row.id === 'string' && row.id && typeof row.name === 'string';
    }).map(function (row) {
      return { value: kind + ':' + row.id, label: label + ' \\u00b7 ' + row.name, row: row };
    });
  }

  function loadSources() {
    if (sourceRequest) return sourceRequest;
    sourceRequest = fetch('/api/admin/leadgen/dyn/l8/checkout-sources', {
      credentials: 'same-origin', headers: { Accept: 'application/json' }
    }).then(function (response) {
      if (response.status !== 200) throw new Error(sourceErrorText);
      return response.json();
    }).then(function (data) {
      sourceOptions = sourceChoices(data && data.auctions, 'auction', 'Auction')
        .concat(sourceChoices(data && data.offers, 'offer', 'Offer'));
    }).catch(function () { sourceOptions = null; });
    sourceRequest.then(paintPreviews);
    return sourceRequest;
  }

  function populateSource(root, source) {
    var select = root.querySelector('#l9-source');
    var status = root.querySelector('#l9-source-status');
    var value = source.auction ? 'auction:' + source.auction : source.offer ? 'offer:' + source.offer : '';
    renderSources(select, status, value);
    if (${v2 ? "sourceOptions !== undefined" : "sourceRequest"}) return;
    loadSources().then(function () {
      // The static inspector can represent another Checkout by the time the list arrives.
      renderSources(select, status, select.value);
      if (planView) renderPlanProducts(planView);
    });
  }

  // The canvas preview is drawn on the server from the saved settings alone. It
  // cannot know the offer's products, so list here what the visitor will see:
  // the offer's plans (or add-ons) in offer order, without the unticked ones.
  var canvasFrame = document.getElementById('lg-studio-canvas-frame');
  function canvasNode(id) {
    var found = [];
    if (typeof walkTree === 'function' && typeof state !== 'undefined' && state.content) {
      walkTree(state.content.components, 1, function (node) {
        if (node.type === 'Checkout') found.push(node);
      });
    }
    return found.find(function (node) { return id && (node.id === id || node.question_id === id || node.question_key === id); }) ||
      (found.length === 1 ? found[0] : null);
  }
  function previewRow(doc, product, props, picked) {
    var item = props.items && Object.prototype.hasOwnProperty.call(props.items, product.key) ? props.items[product.key] : {};
    var row = doc.createElement('div');
    row.setAttribute('data-l9-preview-plan', '');
    if (product.key === picked) row.setAttribute('data-picked', '');
    var copy = row.appendChild(doc.createElement('span'));
    if (item.heading) copy.appendChild(doc.createElement('small')).textContent = item.heading;
    copy.appendChild(doc.createElement('b')).textContent = item.name || product.name;
    [item.badge, item.note, item.ribbon || (product.key === props.most_popular ? props.popular_text || 'Most popular' : '')].forEach(function (text) {
      if (text) copy.appendChild(doc.createElement('small')).textContent = text;
    });
    return row;
  }
${v2 ? `  // A canvas without the offer's prices shows the server's plain rows: draw the part's own looks on them as the page does.
  var lookCss = ${JSON.stringify(PICKED_PREVIEW_CSS + ADDON_PREVIEW_CSS +
    "span[data-l9-skip-button]{display:block;text-align:center}")};
  function paintLooks(doc, preview, props) {
    var picked = props.mode !== 'one_tap' && props.plan_cards_look && props.plan_cards_look.selected;
    var button = props.mode === 'one_tap' && props.addon_look && props.addon_look.skip_as === 'button';
    if (!picked && !button) return;
    if (!doc.getElementById('lg-l9-preview-looks')) {
      var style = doc.createElement('style');
      style.setAttribute('id', 'lg-l9-preview-looks');
      style.textContent = lookCss;
      (doc.head || doc.documentElement).appendChild(style);
    }
    if (picked) preview.setAttribute('data-l9-preview-selected', picked);
    var skip = button && (preview.querySelector('[data-l9-skip]') || preview.querySelector('[data-l9-preview-part="payment"] > span'));
    if (skip) { skip.setAttribute('data-l9-skip', ''); skip.setAttribute('data-l9-skip-button', ''); }
  }
` : ""}  function paintPreview(doc, preview) {${v2 ? `
    if (preview.hasAttribute('data-l9-priced')) return;` : ""}
    var host = preview.closest('[data-lg-dyn]');
    var node = canvasNode(host && host.getAttribute('data-lg-dyn-id'));
    var part = preview.querySelector('[data-l9-preview-part="plans"]');
    if (!node || !part) return;
    var props = node.props || {};
${v2 ? `    paintLooks(doc, preview, props);
` : ""}    var source = props.source || {};
    var products = sourceProducts(source.auction ? 'auction:' + source.auction : 'offer:' + source.offer, props.mode || 'buy');
    if (!products) return;
${v2 ? `    // The stored list is also the order the visitor sees ("Order: as listed above").
    var shown = !props.products ? products : props.products.map(function (key) {
      return products.find(function (product) { return product.key === key; });
    }).filter(function (product, index, list) { return product && list.indexOf(product) === index; });
` : `    var shown = products.filter(function (product) { return !props.products || props.products.indexOf(product.key) !== -1; });
`}    if (!shown.length) return;
    var keys = shown.map(function (product) { return product.key; });
    var picked = keys.indexOf(props.picked_first) !== -1 ? props.picked_first : keys[0];
    var rows = part.querySelectorAll('[data-l9-preview-plan]');
    // Keep the server's price placeholder ("- per day") on every row.
    var cells = rows.length ? rows[0].children : [];
    var price = cells[cells.length - 1];
    Array.prototype.forEach.call(rows, function (row) { row.parentNode.removeChild(row); });
    shown.forEach(function (product) {
      var row = part.appendChild(previewRow(doc, product, props, picked));
      if (price) row.appendChild(doc.createElement('span')).textContent = price.textContent;
    });
    var summary = preview.querySelector('[data-l9-preview-part="summary"] .l9-preview-pair span');
    var item = props.items && Object.prototype.hasOwnProperty.call(props.items, picked) ? props.items[picked] : {};
    if (summary) summary.textContent = item.summary_name || item.name || shown[keys.indexOf(picked)].name;
  }
${v2 ? `  // The V2 Studio canvas (studio/preview.ts: a script-less srcdoc of the section as visitors get it) has no
  // .studio-canvas-render ancestor, so the server's preview stays hidden there: show it as the classic canvas does.
  var v2PreviewCss = '[data-lg-dyn="Checkout"] [data-l9-spacer]{display:none}' +
    '[data-lg-dyn="Checkout"] [data-l9-preview][hidden]{display:grid;gap:var(--lg-space-md);overflow-wrap:anywhere}';
  function previewDocs() {
    var docs = [];
    var doc = canvasFrame && canvasFrame.contentDocument;
    var root = doc && doc.getElementById('lg-studio-canvas-render');
    if (root) docs.push({ doc: doc, root: root });
    Array.prototype.forEach.call(document.querySelectorAll('iframe.studio-preview-canvas'), function (frame) {
      var v2;
      try { v2 = frame.contentDocument; } catch (_) { return; }
      if (!v2 || !v2.body || !v2.querySelector('[data-l9-preview]')) return;
      if (!v2.getElementById('lg-l9-v2-preview')) {
        var style = v2.createElement('style');
        style.setAttribute('id', 'lg-l9-v2-preview');
        style.textContent = v2PreviewCss;
        (v2.head || v2.documentElement).appendChild(style);
      }
      docs.push({ doc: v2, root: v2.body });
    });
    return docs;
  }
  function paintPreviews() {
    var docs = previewDocs();
    var any = docs.some(function (item) { return item.root.querySelector('[data-l9-preview]'); });
    if (!any) return;
    if (sourceOptions === undefined) { loadSources(); return; }
    docs.forEach(function (item) {
      Array.prototype.forEach.call(item.root.querySelectorAll('[data-l9-preview]'), function (preview) { paintPreview(item.doc, preview); });
    });
  }
  // The V2 canvas redraws as a new srcdoc after each edit: paint the reloaded document too.
  document.addEventListener('load', function (event) {
    var frame = event.target;
    if (frame && frame.tagName === 'IFRAME' && frame.classList && frame.classList.contains('studio-preview-canvas')) paintPreviews();
  }, true);
` : `  function paintPreviews() {
    var doc = canvasFrame && canvasFrame.contentDocument;
    var root = doc && doc.getElementById('lg-studio-canvas-render');
    var previews = root ? Array.prototype.slice.call(root.querySelectorAll('[data-l9-preview]')) : [];
    if (!previews.length) return;
    if (sourceOptions === undefined) { loadSources(); return; }
    previews.forEach(function (preview) { paintPreview(doc, preview); });
  }
`}  var previewRoot;
  function bindPreviews() {
    var doc = canvasFrame.contentDocument;
    var root = doc && doc.getElementById('lg-studio-canvas-render');
    if (!root || root === previewRoot) return;
    previewRoot = root;
    if (typeof MutationObserver !== 'undefined') new MutationObserver(paintPreviews).observe(root, { childList: true });
    paintPreviews();
  }
  if (canvasFrame) {
    canvasFrame.addEventListener('load', bindPreviews);
    Promise.resolve().then(bindPreviews);
  }

  function bindPickerQuote(root) {
    if (root.l9PickerBound) return;
    root.l9PickerBound = true;
    root.addEventListener('click', function (event) {
      var button = event.target.closest && event.target.closest('[data-dyn-var-target]');
      if (!button) return;
      // The shared picker reads the button before falling back to its ancestor.
      var frame = document.querySelector('[data-frame-pick-quote]');
      var quote = (frame && frame.value) || new URLSearchParams(window.location.search).get('quote_id');
      if (quote) button.setAttribute('data-quote-id', quote);
      else button.removeAttribute('data-quote-id');
    });
  }

  function spanAt(spans, key) {
    return Object.prototype.hasOwnProperty.call(spans, key) ? spans[key] : null;
  }

  function eachToken(text, visit) {
    if (typeof text !== 'string') return;
    text.replace(spanToken, function (token, key) {
      visit(key);
      return token;
    });
  }

  function matchingSpans(text, saved) {
    var spans = Object.create(null);
    eachToken(text, function (key) {
      var ref = spanAt(saved, key);
      if (ref) spans[key] = ref;
    });
    return spans;
  }

  function sameSpan(left, right) {
    return left === right || (left && right && left.var === right.var && left.format === right.format);
  }

  function mergeSpans(fields, items, saved) {
    var reserved = Object.create(null);
    var assigned = Object.create(null);
    var spans = Object.create(null);
    var next = 1;

    // Keep unedited item bindings, then keep the saved bindings still used by inputs.
    Object.keys(items).forEach(function (product) {
      itemTextFields.forEach(function (key) {
        eachToken(items[product] && items[product][key], function (tokenKey) {
          reserved[tokenKey] = true;
          assigned[tokenKey] = spanAt(saved, tokenKey);
        });
      });
    });
    fields.forEach(function (field) {
      eachToken(field.input.value, function (key) {
        reserved[key] = true;
        var ref = spanAt(field.spans, key);
        if (sameSpan(ref, spanAt(saved, key))) assigned[key] = ref;
      });
    });

    // Each picker allocates keys within its field. Resolve collisions at the node level.
    fields.forEach(function (field) {
      var keys = Object.create(null);
      var local = Object.create(null);
      var edits = [];
      field.input.value.replace(spanToken, function (token, key, offset) {
        var ref = spanAt(field.spans, key);
        if (!keys[key]) {
          var assignedKey = key;
          if (assigned[key] !== undefined && !sameSpan(ref, assigned[key])) {
            while (reserved['s' + next]) next++;
            assignedKey = 's' + next++;
            reserved[assignedKey] = true;
          }
          assigned[assignedKey] = ref;
          keys[key] = assignedKey;
        }
        if (ref) local[keys[key]] = ref;
        if (keys[key] !== key) edits.push({ start: offset, end: offset + token.length, token: '{{v:' + keys[key] + '}}' });
        return token;
      });
      for (var i = edits.length - 1; i >= 0; i--) {
        var edit = edits[i];
        field.input.setRangeText(edit.token, edit.start, edit.end, 'preserve');
      }
      field.input.setAttribute('data-dyn-spans', JSON.stringify(local));
    });
    Object.keys(assigned).forEach(function (key) {
      if (assigned[key]) spans[key] = assigned[key];
    });
    return spans;
  }

  ${v2 ? PLANS_SETTINGS_V2_SCRIPT : PLANS_SETTINGS_SCRIPT}

  window.__LG_STUDIO_DYN__.group('checkout', {
    populate: function (node, root) {
      var props = node.props || {};
      var show = props.show || {};
      var texts = props.texts || {};
      var saved = (props.dyn && props.dyn.vars && props.dyn.vars.spans) || {};
      populateSource(root, props.source || {});
      bindPickerQuote(root);
      root.querySelector('#l9-mode').value = props.mode || defaults.mode;
      populatePlans(node, root);
      parts.forEach(function (key) {
        root.querySelector('#l9-show-' + key).checked = typeof show[key] === 'boolean' ? show[key] : defaults.show[key];
      });
      root.querySelector('#l9-plans-look').value = props.plans_look || defaults.plans_look;
      root.querySelector('#l9-price-shown').value = props.price_shown || defaults.price_shown;
      root.querySelector('#l9-show-save-line').checked = props.show_save_line === true;
      flags.forEach(function (flag) { root.querySelector('#' + flag.id).checked = props[flag.key] === true; });
      textFields.forEach(function (field) {
        var input = root.querySelector('#' + field.id);
        var value = field.key === 'popular_text' ? props.popular_text : texts[field.key];
        var previousText = input.value;
        var previousSpans = input.getAttribute('data-dyn-spans');
        input.value = typeof value === 'string' ? value : '';
        var spans = JSON.stringify(matchingSpans(input.value, saved));
        input.setAttribute('data-dyn-spans', spans);
        // Refresh the shared picker's chips without firing the inspector's collector.
        if (input.lgDynVarPreview && (input.value !== previousText || spans !== previousSpans)) {
          input.dispatchEvent(new Event('input', { bubbles: false }));
        }
      });
    },
    collect: function (node, root) {
      // The V2 wrapper tracks real input events for this slot. A pristine
      // slot must not normalize saved flags, text order, or variable spans.
      if (root.checkoutInputs && !root.checkoutInputs.size) return;
      var props = node.props || (node.props = {});
      var vars = props.dyn && props.dyn.vars;
      var savedTexts = props.texts || {};
      var fields = textFields.map(function (field) {
        var input = root.querySelector('#' + field.id);
        var savedText = field.key === 'popular_text' ? props.popular_text : savedTexts[field.key];
        return { key: field.key, input: input, savedText: savedText, spans: JSON.parse(input.getAttribute('data-dyn-spans') || '{}') };
      });
      var items = preparePlanItems(planView, props, fields);
      var spans = mergeSpans(fields, items, (vars && vars.spans) || {});

      var value = root.querySelector('#l9-source').value;
      var split = value.indexOf(':');
      var sourceId = value.slice(split + 1);
      var kind = value.slice(0, split);
      if (sourceId && kind === 'auction') props.source = { auction: sourceId };
      else if (sourceId && kind === 'offer') props.source = { offer: sourceId };
      else delete props.source;
      function collectSetting(key, value, fallback) {
        if (props[key] !== undefined || value !== fallback) props[key] = value;
      }
      collectSetting('mode', root.querySelector('#l9-mode').value, defaults.mode);
      parts.forEach(function (key) {
        var checked = root.querySelector('#l9-show-' + key).checked;
        if ((props.show && props.show[key] !== undefined) || checked !== defaults.show[key]) {
          if (!props.show) props.show = {};
          props.show[key] = checked;
        }
      });
      collectSetting('plans_look', root.querySelector('#l9-plans-look').value, defaults.plans_look);
      collectSetting('price_shown', root.querySelector('#l9-price-shown').value, defaults.price_shown);
      collectSetting('show_save_line', root.querySelector('#l9-show-save-line').checked, false);
      flags.forEach(function (flag) {
        if (root.querySelector('#' + flag.id).checked) props[flag.key] = true;
        else delete props[flag.key];
      });

      var texts = {};
      delete props.popular_text;
      fields.forEach(function (field) {
        var text = field.input.value;
        // A saved empty override suppresses the visitor's default copy.
        if (text === '' && field.savedText !== '') return;
        // A textarea displays normalized line endings even before the operator edits its copy.
        if (typeof field.savedText === 'string' && field.savedText.replace(/\\r\\n?/g, '\\n') === text) text = field.savedText;
        if (field.item) {
          if (text.trim()) field.item[field.key] = text;
        } else if (field.key === 'popular_text') props.popular_text = text;
        else texts[field.key] = text;
      });
      if (Object.keys(texts).length) props.texts = texts;
      else delete props.texts;
      if (Object.keys(spans).length) {
        var dyn = props.dyn || (props.dyn = {});
        vars = dyn.vars || (dyn.vars = {});
        vars.spans = spans;
      } else if (vars) {
        delete vars.spans;
        if (!Object.keys(vars).length) delete props.dyn.vars;
      }
      collectPlans(planView, props, items);
    }
  });
})();`;

export const checkoutInspector: DynInspectorGroup = {
  lane: "l9",
  key: "checkout",
  target: { kind: "component", forTypes: ["Checkout"] },
  tab: "content",
  title: "Checkout",
  html() {
    return `<div class="form-group"><label class="form-label" for="l9-source">Offer from</label>
      <select class="form-input" id="l9-source" aria-describedby="l9-source-status"></select>
      <p class="form-help" id="l9-source-status" role="status"></p></div>
      ${select("l9-mode", "Mode", [["buy", "Buy"], ["one_tap", "One-tap add-on"]])}
      <fieldset class="form-group lg-inspector-field" data-l9-mode-only="buy"><legend class="form-label">Show</legend>
        ${parts.map(([key, label]) => checkbox(`l9-show-${key}`, label)).join("")}</fieldset>
      ${select("l9-plans-look", "Plans look", [["theme", "From theme"], ["cards", "Cards"], ["list", "List"], ["tabs", "Tabs"]])}
      ${select("l9-price-shown", "Price shown", [["per_day", "Per day"], ["per_week", "Per week"], ["total", "Total"]])}
      ${plansSettingsHtml()}
      ${checkbox(flags[0][1], flags[0][2])}
      ${textFields.filter(field => !groupedKeys.has(field.key))
        .map(field => (tickBefore[field.key] ?? "") + textInput(field) + (tickAfter[field.key] ?? "")).join("")}
      <fieldset class="form-group lg-inspector-field"><legend class="form-label">Messages</legend>
        <p class="form-help">Every text the visitor can read, grouped by situation. Each field shows today’s text; clear it to go back to the default. Values in { } are picked with the + button.</p>
        ${messageGroups()}</fieldset>`;
  },
  script: scriptFor(false),
  v2Script: scriptFor(true),
};

export const CHECKOUT_THEME_INSPECTOR_SCRIPT = `(function () {
  var crossed = document.getElementById('tm-checkout-crossed');
  var colour = document.getElementById('tm-checkout-crossed_colour');
  if (!crossed || !colour) return;
  var row = colour.closest('.form-group');
  function showColourWhenUsed() {
    row.hidden = crossed.value !== 'strike_colour';
  }
  showColourWhenUsed();
  crossed.addEventListener('change', showColourWhenUsed);
})();`;
