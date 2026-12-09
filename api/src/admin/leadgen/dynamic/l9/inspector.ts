import { CHECKOUT_DEFAULTS, CHECKOUT_PAYMENT_TEXT_FIELDS, CHECKOUT_TEXT_DEFAULTS, type CheckoutProps } from "../../../../public/leadgen/dynamic/l9/model";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import type { DynInspectorGroup } from "../slots";
import { renderVarPickerButton } from "../var-picker";
import { escapeHtml } from "../../../templates/layout";
import { plansSettingsHtml, PLANS_SETTINGS_SCRIPT } from "./inspector-plans";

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

const script = `(function () {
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
    if (sourceRequest) return;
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
  function paintPreview(doc, preview) {
    var host = preview.closest('[data-lg-dyn]');
    var node = canvasNode(host && host.getAttribute('data-lg-dyn-id'));
    var part = preview.querySelector('[data-l9-preview-part="plans"]');
    if (!node || !part) return;
    var props = node.props || {};
    var source = props.source || {};
    var products = sourceProducts(source.auction ? 'auction:' + source.auction : 'offer:' + source.offer, props.mode || 'buy');
    if (!products) return;
    var shown = products.filter(function (product) { return !props.products || props.products.indexOf(product.key) !== -1; });
    if (!shown.length) return;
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
  function paintPreviews() {
    var doc = canvasFrame && canvasFrame.contentDocument;
    var root = doc && doc.getElementById('lg-studio-canvas-render');
    var previews = root ? Array.prototype.slice.call(root.querySelectorAll('[data-l9-preview]')) : [];
    if (!previews.length) return;
    if (sourceOptions === undefined) { loadSources(); return; }
    previews.forEach(function (preview) { paintPreview(doc, preview); });
  }
  var previewRoot;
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

  ${PLANS_SETTINGS_SCRIPT}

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
      ${textFields.map(field => (tickBefore[field.key] ?? "") + textInput(field) + (tickAfter[field.key] ?? "")).join("")}
      <details class="form-group"><summary class="form-label">Payment wording</summary>
        ${paymentFields.map(textInput).join("")}</details>`;
  },
  script,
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
