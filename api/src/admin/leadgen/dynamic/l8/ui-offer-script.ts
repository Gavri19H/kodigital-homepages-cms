import { VAR_PICKER_SCRIPT } from "../var-picker";

// The shared picker has display characters in its JS strings. Serve those as
// Unicode escapes so the complete Studio script stays ASCII.
const pickerScript = VAR_PICKER_SCRIPT.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
export const OFFER_EDITOR_SCRIPT = pickerScript + String.raw`
(function () {
  var form = document.getElementById('l8-offer');
  if (!form) return;
  var fields = document.getElementById('l8-fields');
  var status = document.getElementById('l8-offer-status');
  var offerId = form.getAttribute('data-offer-id');
  var keys = form.querySelector('[data-l8-keys]');
  var keyRows = keys.querySelector('[data-l8-key-rows]');
  var archivePanel = document.getElementById('l8-archive-confirm');
  var sequence = 0;

  function all(scope, selector) {
    return Array.prototype.slice.call(scope.querySelectorAll(selector));
  }
  function field(row, name) {
    return row.querySelector('[name="' + name + '"]');
  }
  function value(row, name) {
    return field(row, name).value;
  }
  function paymentText(input) {
    // An omitted field inherits the stored product setting on PUT. An empty
    // string is a valid explicit value for these payment text fields.
    return input.value || (input.getAttribute('data-l8-payment-text') === 'saved' ? '' : undefined);
  }
  function radio(name) {
    return all(form, '[name="' + name + '"]').filter(function (input) { return input.checked; })[0].value;
  }
  function number(row, name) {
    var raw = value(row, name);
    return raw === '' ? undefined : Number(raw);
  }
  function cents(row, name) {
    var raw = value(row, name);
    if (raw === '') return undefined;
    // Move the decimal point in the text before converting to a number.
    var parts = /^(\d*)(?:\.(\d{0,2}))?$/.exec(raw);
    if (parts) return Number(parts[1] + ((parts[2] || '') + '00').slice(0, 2));
    return Math.round(Number(raw) * 100);
  }
  function template(name) {
    var content = document.getElementById('l8-' + name + '-template').content;
    return document.importNode(content.children[0], true);
  }
  function rowKey(row) {
    return row.getAttribute('data-row-key');
  }
  function nextKey() {
    var key;
    do {
      sequence += 1;
      key = 'new_' + sequence;
    } while (form.querySelector('[data-row-key="' + key + '"]'));
    return key;
  }

  all(form, '[data-utc]').forEach(function (input) {
    var utc = input.getAttribute('data-utc');
    if (!utc) return;
    var date = new Date(utc);
    var local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    input.value = local.toISOString().slice(0, -1).replace(/:00\.000$/, '').replace(/\.000$/, '');
    input.setAttribute('data-original-local', input.value);
  });
  function utcValue(input) {
    if (!input.value) return undefined;
    if (input.value === input.getAttribute('data-original-local')) {
      // Keep the exact instant, including precision or a repeated local hour.
      var utc = input.getAttribute('data-utc');
      return utc.length === 10 ? new Date(utc).toISOString() : utc;
    }
    return new Date(input.value).toISOString();
  }

  function addOption(select, key, text, disabled) {
    var option = document.createElement('option');
    option.value = key;
    option.textContent = text;
    option.disabled = disabled;
    select.appendChild(option);
  }
  function mapped(key, aliases) {
    return aliases && aliases[key] || key;
  }
  function refreshPicker(select, choices, aliases, ownKey) {
    var selected = mapped(select.value, aliases);
    var keep = '';
    select.textContent = '';
    addOption(select, '', 'None', false);
    choices.forEach(function (choice) {
      var self = choice.key === ownKey;
      if (self && selected !== ownKey) return;
      addOption(select, choice.key, self ? 'This product' : choice.name, self);
      if (choice.key === selected) keep = selected;
    });
    select.value = keep;
  }
  function refreshPrices(host, products, aliases) {
    var pairs = Object.create(null);
    all(host, '[data-l8-price-for]').forEach(function (pair) {
      pairs[mapped(pair.getAttribute('data-l8-price-for'), aliases)] = pair;
    });
    products.forEach(function (product) {
      // Reuse the inputs so a product rename keeps both unsaved price fields.
      var pair = pairs[product.key] || host.appendChild(template('price'));
      pair.setAttribute('data-l8-price-for', product.key);
      field(pair, 'price').parentNode.querySelector('.form-label').textContent = 'Price for ' + product.name;
      field(pair, 'item_ref').parentNode.querySelector('.form-label').textContent = 'Coupon or price ID for ' + product.name;
      delete pairs[product.key];
    });
    Object.keys(pairs).forEach(function (key) { host.removeChild(pairs[key]); });
  }
  function refreshProducts(aliases) {
    var cards = all(form, '[data-l8-product]');
    var products = cards.map(function (row) {
      return { key: rowKey(row), name: value(row, 'product_name') || 'Unnamed product' };
    });
    cards.forEach(function (row) { refreshPicker(field(row, 'renews_into'), products, aliases, rowKey(row)); });
    all(form, '.l8-prices').forEach(function (host) { refreshPrices(host, products, aliases); });
  }
  function refreshCodeLists(aliases) {
    var lists = all(form, '[data-l8-pricelist]').filter(function (row) {
      return value(row, 'list_kind') === 'code';
    }).map(function (row) {
      return { key: rowKey(row), name: value(row, 'list_name') || 'Unnamed price list' };
    });
    all(form, '[data-l8-code]').forEach(function (row) { refreshPicker(field(row, 'list'), lists, aliases); });
  }

  function keyContextChanged(provider, mode) {
    return provider !== keys.getAttribute('data-provider') || mode !== keys.getAttribute('data-mode');
  }
  function toggleKeyRows() {
    if (!keyRows) return;
    var changed = keyContextChanged(radio('provider'), radio('mode'));
    keys.querySelector('[data-l8-key-pending]').hidden = !changed;
    if (changed && keyRows.parentNode) keys.removeChild(keyRows);
    if (!changed && !keyRows.parentNode) keys.appendChild(keyRows);
  }
  function writeKey(row, save) {
    if (!offerId || keyContextChanged(radio('provider'), radio('mode'))) return;
    var name = row.getAttribute('data-l8-key');
    var input = row.querySelector('input[type="password"]');
    var message = row.querySelector('[data-l8-key-status]');
    var ownerUrl = '/api/admin/leadgen/dyn/vault/product_offer/' + encodeURIComponent(offerId);
    var options = { method: save ? 'PUT' : 'DELETE', credentials: 'same-origin' };
    if (save) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify({ value: input.value });
    }
    fields.disabled = true;
    message.textContent = save ? 'Saving key...' : 'Removing key...';
    var failure = save ? 'Could not save the key. Try again.' : 'Could not remove the key. Try again.';
    fetch(ownerUrl + '/' + encodeURIComponent(name), options).then(function (response) {
      if (!response.ok) throw new Error();
      input.value = '';
      failure = 'Could not refresh key status. Reload the offer to check it.';
      return fetch(ownerUrl, { method: 'GET', credentials: 'same-origin', cache: 'no-store' });
    }).then(function (response) {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(function (entries) {
      var info = entries.filter(function (entry) { return entry.name === name; })[0];
      message.textContent = info && info.last4 ? 'Set \u00b7 ends in ' + info.last4 + ' \u00b7 updated ' + info.updated_at : info ? 'Set' : 'Not set';
      fields.disabled = false;
    }).catch(function () {
      message.textContent = failure;
      fields.disabled = false;
    });
  }

  function initTestLink(block) {
    var link = field(block, 'test_link');
    var copy = block.querySelector('[data-l8-action="copy-link"]');
    var message = block.querySelector('[role="status"]');
    function clearLink() {
      link.value = '';
      copy.disabled = true;
      message.textContent = '';
    }
    block.addEventListener('change', clearLink);
    block.querySelector('[data-l8-action="make-link"]').addEventListener('click', function () {
      if (fields.disabled || block.disabled) return;
      clearLink();
      var body = { quote: value(block, 'quote'), mark: field(block, 'mark').checked };
      if (field(block, 'force').checked) body.force = offerId;
      block.disabled = true;
      message.textContent = 'Making link...';
      var retry = 'Could not make the link. Try again.';
      fetch('/api/admin/leadgen/dyn/l8/test-link', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).then(function (response) {
        return response.json().then(function (result) {
          block.disabled = false;
          if (!response.ok) {
            message.textContent = result.error || retry;
            return;
          }
          link.value = result.url;
          copy.disabled = false;
          message.textContent = 'Link ready.';
        });
      }).catch(function () {
        block.disabled = false;
        message.textContent = retry;
      });
    });
    function selectLink() {
      link.focus();
      link.select();
      message.textContent = 'Link selected. Use your copy command.';
    }
    copy.addEventListener('click', function () {
      if (typeof navigator === 'undefined' || !navigator.clipboard || !navigator.clipboard.writeText) {
        selectLink();
        return;
      }
      navigator.clipboard.writeText(link.value).then(function () { message.textContent = 'Copied.'; }, selectLink);
    });
  }
  var linkBlock = form.querySelector('[data-l8-test-link]');
  if (linkBlock) initTestLink(linkBlock);

  form.addEventListener('input', function (event) {
    if (event.target.closest('[data-l8-keys],[data-l8-test-link]')) return;
    if (event.target.hasAttribute('data-dyn-pick-only') && event.target.hasAttribute('data-dyn-spans')) {
      // A single pick carries its reference in the span map. This model
      // stores the reference itself, which also stays readable after reload.
      var spans = JSON.parse(event.target.getAttribute('data-dyn-spans'));
      var selected = spans[Object.keys(spans)[0]];
      event.target.value = selected ? selected.var : '';
    }
    var name = event.target.getAttribute('name');
    status.textContent = '';
    if (name === 'product_name') refreshProducts();
    if (name === 'list_name') refreshCodeLists();
  });
  form.addEventListener('change', function (event) {
    if (event.target.closest('[data-l8-keys],[data-l8-test-link]')) return;
    var name = event.target.getAttribute('name');
    status.textContent = '';
    if (name === 'provider' || name === 'mode') toggleKeyRows();
    if (name === 'value_from') {
      field(event.target.closest('[data-l8-label]'), 'label_value').disabled = event.target.value !== 'text';
    }
    if (name === 'list_kind') {
      var dates = event.target.closest('[data-l8-pricelist]').querySelector('[data-l8-sale-dates]');
      if (event.target.value !== 'sale') dates.textContent = '';
      else if (!dates.firstChild) dates.appendChild(template('sale-dates'));
      refreshCodeLists();
    }
    if (name === 'variable_quote') event.target.closest('[data-lg-quote-id]').setAttribute('data-lg-quote-id', event.target.value);
    if (name === 'payment_forecast') field(form, 'payment_forecast_url').disabled = !event.target.value;
    if (name === 'paypro_delivery') {
      field(form, 'paypro_page_template').disabled = !event.target.value;
      field(form, 'paypro_parent_domain').disabled = !event.target.value;
    }
    if (name !== 'kind' && name !== 'unit') return;
    var product = event.target.closest('[data-l8-product]');
    if (!product) return;
    var unit = field(product, 'unit');
    if (name === 'kind') {
      if (event.target.value === 'one_time') unit.value = 'once';
      else if (unit.value === 'once') unit.value = 'month';
    }
    var count = field(product, 'count');
    count.disabled = unit.value === 'once';
    if (count.disabled) count.value = '1';
  });

  form.addEventListener('click', function (event) {
    var button = event.target.closest('[data-l8-action]');
    if (!button || fields.disabled) return;
    var action = button.getAttribute('data-l8-action');
    if (action === 'save-key' || action === 'remove-key') {
      writeKey(button.closest('[data-l8-key]'), action === 'save-key');
      return;
    }
    if (action === 'archive' || action === 'cancel-archive') {
      archivePanel.hidden = action === 'cancel-archive';
      form.querySelector(archivePanel.hidden ? '[data-l8-action="archive"]' : '[data-l8-action="cancel-archive"]').focus();
      return;
    }
    if (action === 'confirm-archive' && !archivePanel.hidden) {
      persist('archive');
      return;
    }
    if (action === 'duplicate') {
      persist('duplicate');
      return;
    }
    var match = /^(add|remove)-(product|pricelist|code|rate|label|product-label|static-label)$/.exec(action);
    if (!match) return;
    var kind = match[2];
    var scope = kind === 'product-label' ? button.closest('[data-l8-product]') : form;
    var focus;
    if (match[1] === 'add') {
      var row = template(kind);
      if (kind === 'product' || kind === 'pricelist') row.setAttribute('data-row-key', nextKey());
      var host = kind === 'product-label' ? scope.querySelector('[data-l8-product-labels]') : document.getElementById('l8-' + kind + 's');
      host.appendChild(row);
      focus = row.querySelector('input');
    } else {
      var removed = button.closest('[data-l8-' + kind + ']');
      removed.parentNode.removeChild(removed);
      focus = scope.querySelector('[data-l8-action="add-' + kind + '"]');
    }
    if (kind === 'product' || (kind === 'pricelist' && match[1] === 'add')) refreshProducts();
    if (kind === 'code' || kind === 'pricelist') refreshCodeLists();
    status.textContent = '';
    focus.focus();
  });

  function readProduct(row) {
    var product = {
      id: row.getAttribute('data-row-id') || undefined, key: rowKey(row),
      name: value(row, 'product_name'), kind: value(row, 'kind'), addon: field(row, 'addon').checked,
      regular_cents: cents(row, 'regular'), first_cents: cents(row, 'first'),
      interval: { unit: value(row, 'unit'), count: number(row, 'count') },
      renews_into: value(row, 'renews_into') || undefined, trial_days: number(row, 'trial_days'),
      addon_route: value(row, 'addon_route') || undefined,
      provider_ref: value(row, 'provider_ref'), labels: all(row, '[data-l8-product-label]').map(function (label) {
        return { name: value(label, 'label_name'), text: value(label, 'label_value') };
      })
    };
    all(row, '[data-l8-payment-text]').forEach(function (input) {
      product[input.getAttribute('name')] = paymentText(input);
    });
    return product;
  }
  function readList(row) {
    var items = all(row, '[data-l8-price-for]').filter(function (pair) {
      return value(pair, 'price') !== '' || value(pair, 'item_ref') !== '';
    }).map(function (pair) {
      return { product: pair.getAttribute('data-l8-price-for'), price_cents: cents(pair, 'price'), provider_ref: value(pair, 'item_ref') };
    });
    var kind = value(row, 'list_kind');
    return {
      id: row.getAttribute('data-row-id') || undefined, key: rowKey(row),
      name: value(row, 'list_name'), kind: kind, label: value(row, 'badge') || undefined,
      starts_at: kind === 'sale' ? utcValue(field(row, 'starts_at')) : undefined,
      ends_at: kind === 'sale' ? utcValue(field(row, 'ends_at')) : undefined, items: items
    };
  }
  function readSettings() {
    var settings = form.querySelector('[data-l8-settings]');
    return {
      wallets: { apple_pay: field(settings, 'apple_pay').checked, google_pay: field(settings, 'google_pay').checked },
      currency: {
        code: value(settings, 'offer_currency'), show: radio('show_prices'),
        rates: all(settings, '[data-l8-rate]').map(function (row) {
          return { country: value(row, 'country'), currency: value(row, 'currency'), rate: number(row, 'rate'), decimals: number(row, 'decimals') };
        })
      },
      labels: all(settings, '[data-l8-label]').map(function (row) {
        var source = value(row, 'value_from');
        return {
          name: value(row, 'label_name'), source: source === 'text' ? { text: value(row, 'label_value') } : { fact: source },
          on: ['customer', 'subscription', 'payment'].filter(function (target) { return field(row, target).checked; })
        };
      }),
      ltv: {
        enabled: field(settings, 'use_forecast').checked, url: value(settings, 'forecast_url') || undefined,
        cache_seconds: number(settings, 'cache_seconds'), timeout_ms: number(settings, 'timeout_ms')
      }
    };
  }
  function readPaymentSettings() {
    var forecast = value(form, 'payment_forecast');
    var delivery = value(form, 'paypro_delivery');
    var testUserIds = value(form, 'test_user_ids').split(',').map(function (id) { return id.trim(); }).filter(Boolean);
    return {
      plan_source: value(form, 'plan_source'), identity: value(form, 'identity'),
      test_user_ids: testUserIds.length ? testUserIds : undefined,
      app_api_base: value(form, 'app_api_base') || undefined, fallback_offer_id: value(form, 'fallback_offer_id') || undefined,
      predicted_value_var: value(form, 'predicted_value_var') || undefined,
      ltv: forecast ? { enabled: forecast === 'on', url: value(form, 'payment_forecast_url') || undefined } : undefined,
      paypro: delivery ? {
        delivery: delivery, page_template: paymentText(field(form, 'paypro_page_template')),
        parent_domain: paymentText(field(form, 'paypro_parent_domain'))
      } : undefined
    };
  }
  function readOffer() {
    var labels = Object.create(null);
    var rows = all(form, '[data-l8-static-label]');
    for (var i = 0; i < rows.length; i++) {
      var name = field(rows[i], 'static_name');
      if (name.value in labels) {
        status.textContent = 'Give each static label a different name.';
        name.focus();
        return null;
      }
      labels[name.value] = value(rows[i], 'static_value');
    }
    return {
      id: offerId || undefined, name: value(form, 'offer_name'), provider: radio('provider'), mode: radio('mode'),
      status: form.getAttribute('data-offer-status'), products: all(form, '[data-l8-product]').map(readProduct),
      price_lists: all(form, '[data-l8-pricelist]').map(readList),
      codes: { from_link: field(form, 'from_link').checked, items: all(form, '[data-l8-code]').map(function (row) {
        return { code: value(row, 'code'), kind: value(row, 'code_kind'), list: value(row, 'list') || undefined };
      }) },
      settings: readSettings(), payment_settings: readPaymentSettings(),
      label_settings: { static: labels, ab_variant_var: value(form, 'ab_variant_var') || undefined }
    };
  }

  function showPaymentText(input, text) {
    input.value = text === undefined ? '' : text;
    input.setAttribute('data-l8-payment-text', text === undefined ? '' : 'saved');
  }
  function showSavedProductPayment(row, product) {
    var route = field(row, 'addon_route');
    route.value = product.addon_route || '';
    // The API accepts either named route. Omitting a saved route keeps it.
    route.querySelector('option[value=""]').disabled = !!product.addon_route;
    all(row, '[data-l8-payment-text]').forEach(function (input) {
      showPaymentText(input, product[input.getAttribute('name')]);
    });
  }
  function savedKeys(selector, saved, updateRow) {
    var aliases = Object.create(null);
    all(form, selector).forEach(function (row, index) {
      aliases[rowKey(row)] = saved[index].key;
      row.setAttribute('data-row-key', saved[index].key);
      row.setAttribute('data-row-id', saved[index].id);
      if (updateRow) updateRow(row, saved[index]);
    });
    return aliases;
  }
  function persist(action) {
    if (fields.disabled) return;
    var duplicate = action === 'duplicate';
    var archive = action === 'archive';
    var url = form.getAttribute('action');
    var options = { method: offerId && !duplicate ? 'PUT' : 'POST', credentials: 'same-origin' };
    if (duplicate) url += '/duplicate';
    else {
      var offer = readOffer();
      if (!offer) return;
      if (archive) offer.status = 'archived';
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(offer);
    }
    fields.disabled = true;
    status.textContent = archive ? 'Archiving...' : duplicate ? 'Duplicating...' : 'Saving...';
    var retry = 'Could not ' + action + ' the offer. Try again.';
    fetch(url, options).then(function (response) {
      return response.json().then(function (saved) {
        if (!response.ok) {
          var first = saved.issues && saved.issues[0];
          status.textContent = first && first.message || saved.error || retry;
          fields.disabled = false;
          return;
        }
        if (archive) {
          form.setAttribute('data-offer-status', saved.status);
          archivePanel.hidden = true;
          form.querySelector('[data-l8-action="archive"]').hidden = true;
          status.textContent = 'Archived';
          window.location.assign(form.getAttribute('data-list-url'));
          return;
        }
        status.textContent = 'Saved';
        if (offerId && !duplicate) {
          refreshProducts(savedKeys('[data-l8-product]', saved.products, showSavedProductPayment));
          refreshCodeLists(savedKeys('[data-l8-pricelist]', saved.price_lists));
          var payment = saved.payment_settings || {};
          var paypro = payment.paypro || {};
          showPaymentText(field(form, 'paypro_page_template'), paypro.page_template);
          showPaymentText(field(form, 'paypro_parent_domain'), paypro.parent_domain);
          field(form, 'payment_forecast_url').value = payment.ltv && payment.ltv.url || '';
          fields.disabled = false;
          if (!keyContextChanged(saved.provider, saved.mode)) return;
        }
        // The saved page renders the current provider's slots and fresh vault metadata.
        window.location.assign(form.getAttribute('data-list-url') + '/' + encodeURIComponent(saved.id));
      });
    }).catch(function () {
      fields.disabled = false;
      status.textContent = retry;
    });
  }
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    persist('save');
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) fields.disabled = false;
    toggleKeyRows();
  });
}());
`;
