import { CREATE_FETCH, SAVE_FETCH } from "../../save-fetch";
import { CLOSED_BOX, offerSave, planPriceScript } from "./offer-save";
import { varPickerScript } from "../var-picker";
import { PRICE_BOX, REFUSED_BOX } from "../../box-limits";

// Only in the newer editor's new offer: a refused price or a box in a fold gets its line here, every other box the browser's bubble.
const newOfferCheck = String.raw`
  ${REFUSED_BOX}
  ${CLOSED_BOX}
  ${PRICE_BOX}
  form.noValidate = true;
  // Returns why the press stops, or ''.
  function stopAtBox() {
    if (fields.disabled) return '';
    clearIssues();
    status.textContent = '';
    var names = all(form, '[name=offer_name],[name=product_name],[name=list_name]');
    names.forEach(function (box) {
      box.setCustomValidity(box.value.trim().length > 0 && box.value.trim().length <= 80 ? '' : 'use 1 to 80 characters.');
    });
    var prices = all(form, '[data-price-box]');
    prices.forEach(readPrice);
    var stopped = refusedOfferBox({});
    if (stopped && names.includes(stopped.target)) {
      stopped.message = stopped.target.closest('label').querySelector('.form-label').textContent + ': use 1 to 80 characters.';
    }
    // The browser passes over a box in a closed fold: showIssues() opens its folds, and it gets the line.
    // stopped.focus: the box itself is closed, which the browser passes over too.
    if (stopped) {
      showIssues([stopped]);
      (stopped.focus || stopped.target).focus();
      return stopped.message;
    }
    // Another box stops first: the bubble must not move on to a price. The next press reads it again.
    prices.forEach(function (box) { box.setCustomValidity(''); });
    return form.reportValidity() ? '' : 'Fill in the marked field first.';
  }
  // The server's words for a price and for a list's coupon name no box: refusedBox() puts its name before these.
  function namedIssue(target, path, message) {
    if (/^products\[\d+\]\.interval(?:\.(?:unit|count))?$/.test(path)) {
      return { target: target, message: 'Choose 4 weeks, 1 week then 4, or 12 weeks then 4.', inlineOnly: true };
    }
    var says = /_cents$/.test(path) ? 'enter a price like 1299.00' : /^price_lists.*\.provider_ref$/.test(path) ? 'fill this in' : '';
    if (target && says) {
      target.setCustomValidity(says);
      var stopped = refusedBox(target.closest('label'), {});
      target.setCustomValidity('');
      if (stopped) message = stopped.message;
    }
    if (path === 'settings.promo_from_link') message = 'Any promo code needs Link codes and Stripe.';
    if (target && /^(offer_name|product_name|list_name)$/.test(target.name)) {
      message = target.closest('label').querySelector('.form-label').textContent + ': use 1 to 80 characters.';
    }
    return { target: target, message: message };
  }
  // The rest of a caption: heard, and read by refusedBox(), not seen.
  function said(words) {
    var rest = document.createElement('span');
    rest.className = 'l8-said';
    rest.textContent = words;
    return rest;
  }
  // After a refusal: the topmost box with a line.
  function focusRefused() {
    var box = form.querySelector('[aria-errormessage^="l8-issue-"]');
    if (!box) return;
    if (box.tagName === 'FIELDSET') box = box.querySelector('input:checked') || box.querySelector('input');
    if (box.nextElementSibling?.matches('[data-choice-bar]')) box = box.nextElementSibling.querySelector('button:not(:disabled)');
    box.scrollIntoView({ block: 'center' });
    box.focus({ preventScroll: true });
  }
`;

// The shared picker has display characters in its JS strings. Serve those as
// Unicode escapes so the complete Studio script stays ASCII.
function offerEditorScript(searchIds: boolean, newOffer = false): string {
  const builder = searchIds || newOffer;
  const idMenuHost = searchIds ? "row.querySelector('details.builder-more')" : "row";
  const pickerScript = varPickerScript(searchIds, true, searchIds, builder).replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  // The newer editors send it inside confirmStep's answer, two spaces deeper.
  const keyRequest = String.raw`    var ownerUrl = '/api/admin/leadgen/dyn/vault/product_offer/' + encodeURIComponent(offerId);
    var options = { method: save ? 'PUT' : 'DELETE', credentials: 'same-origin' };
    if (save) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify({ value: input.value });
    }
    fields.disabled = true;
    message.setAttribute('role', 'status'); message.textContent = save ? 'Saving key...' : 'Removing key...';
    var failure = save ? 'Could not save the key. Try again.' : 'Could not remove the key. Try again.';
    if (window.AbortSignal) options.signal = window.AbortSignal.timeout(15000);
    fetch(ownerUrl + '/' + encodeURIComponent(name), options).catch(function (error) {
      // It may be stored all the same.
      failure = 'No answer from the server. Reload the offer to see whether the key is ' + (save ? 'saved.' : 'still there.');
      throw error;
    }).then(function (response) {
      if (!response.ok) throw new Error();
      resetIdReads();
      input.value = '';
      failure = 'Could not refresh key status. Reload the offer to check it.';
      return fetch(ownerUrl, { method: 'GET', credentials: 'same-origin', cache: 'no-store' });
    }).then(function (response) {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(function (entries) {
      var info = entries.filter(function (entry) { return entry.name === name; })[0];
      message.textContent = info && info.last4 ? 'Set \u00b7 ends in ' + info.last4${searchIds ? "" : " + ' \\u00b7 updated ' + info.updated_at"} : info ? 'Set' : 'Not set';
      fields.disabled = false;
    }).catch(function () {
      message.setAttribute('role', 'alert'); message.textContent = failure;
      fields.disabled = false;
    });
`.replace(/^(?=.)/gm, builder ? "  " : "");
  return pickerScript + String.raw`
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
  var idInputs = '[name="provider_ref"],[name="intro_provider_ref"],[name="app_plan_id"],[name="item_ref"]';
  var checkBody = keys.querySelector('[data-l8-id-check] tbody');
  var checkStatus = keys.querySelector('[data-l8-id-status]');
  var checkVersion = 0;
  var idLabelCount = 0;
  var savedAppBase = offerId ? value(form, 'app_api_base') : '';

  function all(scope, selector) {
    return Array.prototype.slice.call(scope.querySelectorAll(selector));
  }
  function field(row, name) {
    return row.querySelector('[name="' + name + '"]');
  }
  function edited() {
    if (!status.classList.contains('form-error')) status.textContent = '';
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
  function ownDecimals(code) {
    // Intl refuses a code that is not three letters.
    try { return String(new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits); }
    catch (_) { return ''; }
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
  // Save accepts 4 weeks alone, or 1 or 12 weeks that renew into a 4-week plan (l8/model.ts unsupportedBillingField).
  // Another plan stays in the list but can't be picked; one that is already stored stays selected.
  function refreshPicker(select, choices, aliases, ownKey, refused) {
    var selected = mapped(select.value, aliases);
    var keep = '';
    select.textContent = '';
    addOption(select, '', 'None', false);
    choices.forEach(function (choice) {
      var self = choice.key === ownKey;
      if (self && selected !== ownKey) return;
      addOption(select, choice.key, self ? 'This product' : choice.name, self || !!(refused && refused(choice)));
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
${newOffer ? `      pair.querySelector('[data-l8-price-plan]').textContent = product.name;
      field(pair, 'price').parentNode.querySelector('.form-label').replaceChildren('Price', said(' for ' + product.name));
      field(pair, 'item_ref').parentNode.querySelector('.form-label').replaceChildren('Coupon or ', said('price '), 'ID', said(' for ' + product.name));` : searchIds ? `      pair.querySelector('[data-l8-price-plan]').textContent = product.name;
      field(pair, 'price').parentNode.querySelector('.form-label').textContent = 'Price';
      field(pair, 'item_ref').parentNode.querySelector('.form-label').textContent = 'Coupon or ID';` : `      field(pair, 'price').parentNode.querySelector('.form-label').textContent = 'Price for ' + product.name;
      field(pair, 'item_ref').parentNode.querySelector('.form-label').textContent = 'Coupon or price ID for ' + product.name;`}
      delete pairs[product.key];
    });
    Object.keys(pairs).forEach(function (key) { host.removeChild(pairs[key]); });
  }
  function refreshProducts(aliases) {
    var cards = all(form, '[data-l8-product]');
    var products = cards.map(function (row) {
      return { key: rowKey(row), name: value(row, 'product_name') || 'Unnamed product',
        canRenew: value(row, 'kind') === 'subscription' && !field(row, 'addon').checked,
        fourWeeks: value(row, 'unit') === 'week' && value(row, 'count') === '4' };
    });
    var renewals = products.filter(function (product) { return product.canRenew; });
    cards.forEach(function (row, index) {
      refreshPicker(field(row, 'renews_into'), renewals, aliases, rowKey(row), function (renewal) {
        return !field(row, 'addon').checked && (products[index].fourWeeks || !renewal.fourWeeks);
      });
    });
    all(form, '.l8-prices').forEach(function (host) { refreshPrices(host, products, aliases); });
    if (offerId) all(form, '[data-l8-product],[data-l8-pricelist]').forEach(function (row) {
      if (row.querySelector(idInputs) && !row.querySelector('[data-l8-id-menu]')) ${idMenuHost}.appendChild(template('id-lists'));
    });
  }
  refreshProducts();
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
  function idContextChanged() {
    return keyContextChanged(radio('provider'), radio('mode')) || value(form, 'app_api_base') !== savedAppBase;
  }
  function readIds(route) {
    return fetch(form.getAttribute('action') + '/' + route, { method: 'GET', credentials: 'same-origin', cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error();
        return response.json();
      });
  }
  function idLabel(input) {
    var label = input.parentNode.querySelector('.form-label');
    if (!label.id) {
      label.setAttribute('id', 'l8-id-label-' + (++idLabelCount));
      ${searchIds ? "if (!input.hasAttribute('aria-label')) " : ""}input.setAttribute('aria-labelledby', label.id);
    }
    return label;
  }
  function clearIdCheck() {
    if (!checkBody) return;
    checkVersion++;
    checkBody.textContent = '';
    checkStatus.setAttribute('role', 'status'); checkStatus.textContent = 'Checks the saved IDs.';
    keyRows.querySelector('[data-l8-action="check-ids"]').disabled = false;
    all(form, '[data-l8-id-result]').forEach(function (note) {
      all(note.parentNode, '[aria-describedby="' + note.id + '"]').forEach(function (control) {
        control.removeAttribute('aria-describedby');
      });
      note.parentNode.removeChild(note);
    });
  }
${searchIds ? ID_ROWS : ""}  function showIdRow(row) {
    var input = savedIssueTargets[row.path];
    var matchesSavedId = input && input.closest('#l8-offer') === form && input.value === row.id;
    var where = row.path;
    if (matchesSavedId) {
      var kind = { stripe_price: 'Stripe price', stripe_coupon: 'Stripe coupon', paypro_product: 'PayPro product', app_plan: 'App plan' }[row.kind];
      if (row.kind === 'stripe_price' && input.getAttribute('name') === 'intro_provider_ref') kind = 'Stripe intro price';
      var product = input.closest('[data-l8-product]');
      var list = input.closest('[data-l8-pricelist]');
      if (product) where = [value(product, 'product_name'), kind].filter(Boolean).join(' \u00b7 ');
      if (list) where = [value(list, 'list_name'), ${searchIds ? "input.closest('[data-l8-price-for]').querySelector('[data-l8-price-plan]').textContent" : "idLabel(input).textContent.replace(/^Coupon or price ID for /, '')"}, kind].filter(Boolean).join(' \u00b7 ');
    }
    var result = 'not checked' + (row.reason ? ' \u2014 ' + row.reason : '');
    if (row.status === 'found') result = row.name ? row.name + ' found' : 'found';
    if (row.status === 'not_found') result = 'not found in ' + (row.kind === 'app_plan' ? 'the app' : 'Stripe');
    var tr = document.createElement('tr');
    tr.setAttribute('data-l8-id-path', row.path);
    [where, row.id, result].forEach(function (text) { ${searchIds ? "var td = tr.appendChild(document.createElement('td')); td.textContent = td.title = text;" : "tr.appendChild(document.createElement('td')).textContent = text;"} });${searchIds ? "\n    idResultLine(tr.children[2], row.status === 'found' && row.name);" : ""}
    checkBody.appendChild(tr);
    if (!matchesSavedId) return;
    var note = document.createElement('span');
    note.className = row.status === 'not_found' ? 'form-error' : 'form-help';
    note.setAttribute('id', idLabel(input).id + '-result');
    note.setAttribute('data-l8-id-result', '');
    note.textContent = result;
    input.parentNode.appendChild(note);
    input.setAttribute('aria-describedby', note.id);
    var picker = input.parentNode.querySelector('[data-l8-id-picker]');
    if (picker) picker.setAttribute('aria-describedby', note.id);
  }
  function checkIds(button) {
    clearIdCheck();
    if (idContextChanged()) {
      checkStatus.setAttribute('role', 'status'); checkStatus.textContent = 'Save the provider settings to check the IDs.';
      return;
    }
    var version = checkVersion;
    button.disabled = true;
    checkStatus.setAttribute('role', 'status'); checkStatus.textContent = 'Checking saved IDs...';
    readIds('id-check').then(function (check) {
      if (version !== checkVersion) return;
      check.rows.forEach(showIdRow);${searchIds ? "\n      fitIdRows();" : ""}
      var verdicts = { ok: 'Every saved ID was found.', problems: 'Some saved IDs were not found.', unchecked: 'Some saved IDs could not be checked.' };
      checkStatus.textContent = check.rows.length ? verdicts[check.verdict] : 'No saved IDs to check.';
      button.disabled = false;${searchIds ? "\n      if (document.activeElement === document.body) button.focus();" : ""}
    }).catch(function () {
      if (version !== checkVersion) return;
      clearIdCheck();${searchIds ? "\n      if (document.activeElement === document.body) button.focus();" : ""}
      checkStatus.setAttribute('role', 'alert'); checkStatus.textContent = 'Could not check the IDs. Try again.';
    });
  }
  function typeIds(menu) {
    menu.idListRequest = null;
    var first;
    all(menu.parentNode, '[data-l8-id-picker]').forEach(function (picker) {
      var input = field(picker.parentNode, picker.getAttribute('data-l8-id-picker'));
      var current = input.value;
      picker.parentNode.removeChild(picker);
      input.setAttribute('type', 'text');
      input.value = current;
      if (!first) first = input;
    });
    menu.querySelector('[data-l8-list-tools]').hidden = true;
    menu.querySelector('[data-l8-action="open-id-lists"]').hidden = false;
    menu.querySelector('[data-l8-list-status]').textContent = '';
    return first;
  }
  function showIdPicker(input, choices) {
    var picker = document.createElement('select');
    var current = input.value;
    picker.className = 'form-select';
    picker.setAttribute('data-l8-id-picker', input.getAttribute('name'));
    picker.setAttribute('aria-labelledby', idLabel(input).id);
    if (input.hasAttribute('aria-describedby')) picker.setAttribute('aria-describedby', input.getAttribute('aria-describedby'));
    addOption(picker, '', 'Choose an ID', false);
    if (current && !choices.some(function (entry) { return entry.id === current; })) {
      addOption(picker, current, 'Custom (kept) \u00b7 ' + current, false);
    }
    choices.forEach(function (entry) { addOption(picker, entry.id, entry.name + ' (' + entry.id + ')', false); });
    picker.value = current;
    // Save still reads the original named field. Only the visible select is labelable in list mode.
    input.setAttribute('type', 'hidden');
    input.value = current;
    input.parentNode.appendChild(picker);
  }
  function openIdLists(menu) {
    if (menu.idListRequest) return;
    var card = menu.parentNode;
    var message = menu.querySelector('[data-l8-list-status]');
    if (idContextChanged()) {
      message.setAttribute('role', 'status'); message.textContent = 'Save the provider settings to open their lists.';
      return;
    }
    var stripe = radio('provider') === 'stripe';
    if (!stripe && !field(card, 'app_plan_id')) {
      message.setAttribute('role', 'status'); message.textContent = 'PayPro offers no product lookup.';
      return;
    }
    var request = readIds('id-lists');
    menu.idListRequest = request;
    message.setAttribute('role', 'status'); message.textContent = 'Reading provider lists...';
    request.then(function (lists) {
      if (menu.idListRequest !== request || menu.closest('#l8-offer') !== form) return;
      typeIds(menu);
      var choicesByField = { app_plan_id: lists.app_plans, intro_provider_ref: lists.stripe_prices };
      if (stripe) {
        choicesByField.provider_ref = lists.stripe_prices;
        if (lists.stripe_coupons || lists.stripe_prices) choicesByField.item_ref = (lists.stripe_coupons || []).concat(lists.stripe_prices || []);
      }
      var missing = [];
      all(card, idInputs).forEach(function (input) {
        var name = input.getAttribute('name');
        var choices = choicesByField[name];
        if (choices && (choices.length || input.value)) showIdPicker(input, choices);
        if (!choices || !choices.length) {
          var reason = 'No Stripe IDs listed.';
          if (name === 'app_plan_id') reason = 'No app plans listed.';
          else if (!stripe && name !== 'intro_provider_ref') reason = 'PayPro offers no product lookup.';
          if (missing.indexOf(reason) === -1) missing.push(reason);
        }
      });
      menu.querySelector('[data-l8-action="open-id-lists"]').hidden = true;
      menu.querySelector('[data-l8-list-tools]').hidden = false;
      message.textContent = missing.join(' ');
      var first = card.querySelector('[data-l8-id-picker]');${searchIds ? "\n      if (first && card.closest('[data-l8-product]')) first.scrollIntoView({ block: 'center' });" : ""}
      if (first) first.focus();
    }).catch(function () {
      if (menu.idListRequest !== request) return;
      menu.idListRequest = null;
      message.setAttribute('role', 'alert'); message.textContent = 'Could not read the lists. Try again or type an ID.';
    });
  }
  function resetIdReads() {
    clearIdCheck();
    all(form, '[data-l8-id-menu]').forEach(typeIds);
  }
  function invalidateIdEdit(input, name) {
    if (name === 'provider' || name === 'mode' || name === 'app_api_base') resetIdReads();
    else if (input.closest(idInputs) || name === 'list_name' || name === 'product_name') clearIdCheck();
  }
  function toggleKeyRows() {
    if (!keyRows) return;
    var changed = keyContextChanged(radio('provider'), radio('mode'));
    keys.querySelector('[data-l8-key-pending]').hidden = !changed;
    ${searchIds ? `if (changed && keyRows.parentNode && all(keyRows, 'input[type=password]').some(function (input) { return input.value; }) &&
        !confirm('Discard unsaved keys and change provider or mode?')) {
      ['provider', 'mode'].forEach(function (name) {
        var original = form.querySelector('input[name="' + name + '"][value="' + keys.getAttribute('data-' + name) + '"]');
        if (original && !original.checked) {
          original.checked = true;
          original.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      return;
    }
    ` : ""}if (changed && keyRows.parentNode) keys.removeChild(keyRows);
    if (!changed && !keyRows.parentNode) keys.appendChild(keyRows);
  }
  function writeKey(row, save) {
    if (!offerId || keyContextChanged(radio('provider'), radio('mode'))) return;
    var name = row.getAttribute('data-l8-key');
    var input = row.querySelector('input[type="password"]');
    var message = row.querySelector('[data-l8-key-status]');
${builder ? String.raw`    return (!save ? window.__studio.messages.confirmStep({ title: 'Remove the key \u201c' + row.querySelector('label').textContent.trim() + ${searchIds ? "(/^(test|live)_/.test(name) ? ' (' + name.slice(0, 4) + ')' : '') + " : ""}'\u201d for good?', body: 'What uses it stops working until you enter it again.', confirm: 'Remove', cancel: 'Cancel' }) : Promise.resolve(true)).then(function (yes) {
      if (!yes) { return; }
` : String.raw`    if (!save && !window.confirm('Remove the key \u201c' + row.querySelector('label').textContent.trim() + '\u201d for good? What uses it stops working until you enter it again.')) return;
`}${keyRequest}${builder ? "    });\n" : ""}  }

  form.addEventListener('input', function (event) {
    if (event.target.closest('[data-l8-keys]')) return;
    if (event.target.hasAttribute('data-dyn-pick-only') && event.target.hasAttribute('data-dyn-spans')) {
      // A single pick carries its reference in the span map. This model
      // stores the reference itself, which also stays readable after reload.
      var spans = JSON.parse(event.target.getAttribute('data-dyn-spans'));
      var selected = spans[Object.keys(spans)[0]];
      event.target.value = selected ? selected.var : '';
${builder ? "      if (event.target.hidden && event.target.lgDynVarPreview && !selected) event.target.lgDynVarPreview.row.replaceChildren();\n" : ""}    }
    var name = event.target.getAttribute('name');
    invalidateIdEdit(event.target, name);
    edited();
    ${newOffer ? "if (/^(offer_name|product_name|list_name)$/.test(name)) event.target.setCustomValidity('');\n    " : ""}if (name === 'product_name' || name === 'count') refreshProducts();
    if (name === 'list_name') refreshCodeLists();
    if (name === 'label_name') {
      var labelNote = event.target.closest('[data-l8-label],[data-l8-product-label]').querySelector('[data-l8-label-note]');
      if (labelNote) labelNote.hidden = event.target.value.trim() !== 'funnel_source';
    }
    if (name === 'currency') {
      field(event.target.closest('[data-l8-rate]'), 'decimals').setAttribute('placeholder', ownDecimals(event.target.value));
    }
    if (name === 'currency' || name === 'offer_currency') {
      // As the page draws them: a row in the currency that is charged has no choice of decimals. Its number stays stored.
      all(form, '[data-l8-rate]').forEach(function (row) {
        var own = value(row, 'currency') !== '' && value(row, 'currency') === value(form, 'offer_currency');
        field(row, 'decimals').disabled = own;
        row.querySelector('[data-l8-own-currency]').hidden = !own;
      });
    }
  });
  form.addEventListener('change', function (event) {
    if (event.target.closest('[data-l8-keys]')) return;
    var name = event.target.getAttribute('name');
    var picked = event.target.getAttribute('data-l8-id-picker');
    if (picked) {
      field(event.target.parentNode, picked).value = event.target.value;
      clearIdCheck();
    } else invalidateIdEdit(event.target, name);
    edited();
    if (name === 'provider' || name === 'mode') toggleKeyRows();
    if (name === 'provider') {
      all(form, '[data-l8-stripe-only]').forEach(function (part) { part.hidden = event.target.value === 'paypro'; });
    }
    if (name === 'addon') refreshProducts();
    if (name === 'value_from') {
      field(event.target.closest('[data-l8-label]'), 'label_value').disabled = event.target.value !== 'text';
    }
    if (name === 'list_kind') {
      var dates = event.target.closest('[data-l8-pricelist]').querySelector('[data-l8-sale-dates]');
      ${searchIds ? `// Keep this list's inputs and original instant outside form validation.
      if (event.target.value !== 'sale') {
        if (dates.firstElementChild) dates.saleDraft = dates.removeChild(dates.firstElementChild);
      } else if (!dates.firstElementChild) {
        dates.appendChild(dates.saleDraft || template('sale-dates'));
      }` : `if (event.target.value !== 'sale') dates.textContent = '';
      else if (!dates.firstChild) dates.appendChild(template('sale-dates'));`}
      refreshCodeLists();
    }
    if (name === 'variable_quote') event.target.closest('[data-lg-quote-id]').setAttribute('data-lg-quote-id', event.target.value);
    if (name === 'payment_forecast') field(form, 'payment_forecast_url').disabled = ${searchIds || newOffer ? "event.target.value !== 'on'" : "!event.target.value"};
    if (name === 'paypro_delivery') {
      field(form, 'paypro_page_template').disabled = !event.target.value;
      field(form, 'paypro_parent_domain').disabled = !event.target.value;
    }
    if (name !== 'kind' && name !== 'unit') return;
    var product = event.target.closest('[data-l8-product]');
    if (!product) return;
    var unit = field(product, 'unit');
    var count = field(product, 'count');
    if (name === 'kind') {
      if (event.target.value === 'one_time') {
        if (unit.value !== 'once') product.l8Period = [unit.value, count.value];
        unit.value = 'once';
      } else if (unit.value === 'once') {
        // Back to a subscription: the period it had, else the 4 weeks a new product starts with. Save refuses 1 month.
        var period = product.l8Period || ['week', '4'];
        unit.value = period[0];
        count.value = period[1];
      }
    }
    count.disabled = unit.value === 'once';
    if (count.disabled) count.value = '1';
    refreshProducts();
  });

  form.addEventListener('click', function (event) {
    var button = event.target.closest('[data-l8-action]');
    if (!button || fields.disabled) return;
    var action = button.getAttribute('data-l8-action');
    if (action === 'check-ids') {
      checkIds(button);
      return;
    }
    if (action === 'open-id-lists' || action === 'refresh-id-lists' || action === 'type-id') {
      var menu = button.closest('[data-l8-id-menu]');
      if (action === 'type-id') (typeIds(menu) || menu.querySelector('[data-l8-action="open-id-lists"]')).focus();
      else openIdLists(menu);
      return;
    }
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
    if (kind === 'product' || kind === 'pricelist') resetIdReads();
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
    edited();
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
  function submittedPrices(row) {
    return all(row, '[data-l8-price-for]').filter(function (pair) {
      return value(pair, 'price') !== '' || value(pair, 'item_ref') !== '';
    });
  }
  function readList(row) {
    var items = submittedPrices(row).map(function (pair) {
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
      wallets: {
        apple_pay: field(settings, 'apple_pay').checked, google_pay: field(settings, 'google_pay').checked,
        paypal: field(settings, 'paypal').checked || undefined,
        layout: radio('methods_layout') === 'choice' ? 'choice' : undefined
      },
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
      },
      promo_from_link: field(form, 'promo_from_link').checked || undefined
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
    ${newOffer || searchIds ? `if (!value(form, 'payment_forecast') && value(form, 'payment_forecast_url')) {
      if (!confirm('Offer forecast will discard the payment address. Continue?')) return null;
    }
    ` : ""}var labels = Object.create(null);
    var duplicates = [];
    var rows = all(form, '[data-l8-static-label]');
    for (var i = 0; i < rows.length; i++) {
      var name = field(rows[i], 'static_name');
      if (name.value in labels) {
        duplicates.push({ target: name, message: 'Give each static label a different name.' });
      }
      labels[name.value] = value(rows[i], 'static_value');
    }
    if (duplicates.length) {
      showIssues(duplicates);
      duplicates[0].target.focus();
      return null;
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

  function issueTargets(fromSavedPage) {
    var targets = Object.create(null);
    function bind(scope, prefix, names) {
      Object.keys(names).forEach(function (path) {
        var input = names[path] ? field(scope, names[path]) : scope;
        targets[prefix + path] = input && input.getAttribute('type') === 'radio' ? input.closest('fieldset') : input;
      });
    }
    function rows(path, nodes, names, nested) {
      nodes.forEach(function (row, index) {
        var at = path + '[' + index + ']';
        targets[at] = row;
        bind(row, at + '.', names);
        if (nested) nested(row, at + '.');
      });
    }
    all(form, '[data-l8-issue-path]').forEach(function (group) {
      targets[group.getAttribute('data-l8-issue-path')] = group;
    });
    bind(form, '', { name: 'offer_name', provider: 'provider', mode: 'mode', 'codes.from_link': 'from_link' });
    var fromLink = targets['codes.from_link'];
    targets.codes = fromLink && fromLink.closest('section');
    bind(form, 'settings.', {
      'wallets.apple_pay': 'apple_pay', 'wallets.google_pay': 'google_pay', 'wallets.paypal': 'paypal',
      'wallets.layout': 'methods_layout', 'currency.code': 'offer_currency', 'currency.show': 'show_prices',
      'ltv.enabled': 'use_forecast', 'ltv.url': 'forecast_url', 'ltv.cache_seconds': 'cache_seconds',
      'ltv.timeout_ms': 'timeout_ms', promo_from_link: 'promo_from_link'
    });
    bind(form, 'payment_settings.', {
      plan_source: 'plan_source', identity: 'identity', app_api_base: 'app_api_base', test_user_ids: 'test_user_ids',
      fallback_offer_id: 'fallback_offer_id', predicted_value_var: 'predicted_value_var',
      ltv: 'payment_forecast', 'ltv.enabled': 'payment_forecast', 'ltv.url': 'payment_forecast_url',
      paypro: 'paypro_delivery', 'paypro.delivery': 'paypro_delivery',
      'paypro.page_template': 'paypro_page_template', 'paypro.parent_domain': 'paypro_parent_domain'
    });
    bind(form, 'label_settings.', { ab_variant_var: 'ab_variant_var' });
    var collections = {
      products: 'product', price_lists: 'pricelist', 'codes.items': 'code',
      'settings.currency.rates': 'rate', 'settings.labels': 'label', 'label_settings.static': 'static-label'
    };
    Object.keys(collections).forEach(function (path) {
      targets[path] = form.querySelector('[data-l8-action="add-' + collections[path] + '"]');
    });
    rows('products', all(form, '[data-l8-product]'), {
      id: null, key: null, name: 'product_name', kind: 'kind', addon: 'addon', regular_cents: 'regular', first_cents: 'first',
      interval: 'count', 'interval.count': 'count', 'interval.unit': 'unit', renews_into: 'renews_into',
      trial_days: 'trial_days', provider_ref: 'provider_ref', intro_provider_ref: 'intro_provider_ref',
      app_plan_id: 'app_plan_id', addon_route: 'addon_route', plan_type_label: 'plan_type_label', paypro_variant: 'paypro_variant'
    }, function (row, prefix) {
      targets[prefix + 'labels'] = row.querySelector('[data-l8-action="add-product-label"]');
      rows(prefix + 'labels', all(row, '[data-l8-product-label]'), { name: 'label_name', text: 'label_value' });
    });
    rows('price_lists', all(form, '[data-l8-pricelist]'), {
      id: null, key: null, name: 'list_name', kind: 'list_kind', label: 'badge', starts_at: 'starts_at', ends_at: 'ends_at'
    }, function (row, prefix) {
      targets[prefix + 'items'] = row.querySelector('.l8-prices');
      var prices;
      if (fromSavedPage) {
        // Price inputs are drawn in product order. A saved list can have a different item order.
        prices = [];
        all(row, '[data-l8-saved-item]').forEach(function (pair) {
          prices[Number(pair.getAttribute('data-l8-saved-item'))] = pair;
        });
      } else {
        prices = submittedPrices(row);
      }
      rows(prefix + 'items', prices, { product: null, price_cents: 'price', provider_ref: 'item_ref' });
    });
    rows('codes.items', all(form, '[data-l8-code]'), { code: 'code', kind: 'code_kind', list: 'list' });
    rows('settings.currency.rates', all(form, '[data-l8-rate]'), {
      country: 'country', currency: 'currency', rate: 'rate', decimals: 'decimals'
    });
    rows('settings.labels', all(form, '[data-l8-label]'), {
      name: 'label_name', source: 'value_from', 'source.fact': 'value_from', 'source.text': 'label_value'
    }, function (row, prefix) {
      targets[prefix + 'on'] = row.querySelector('.l8-choices');
    });
    all(form, '[data-l8-static-label]').forEach(function (row) {
      targets['label_settings.static.' + value(row, 'static_name')] = ${newOffer ? "field(row, 'static_name')" : "row"};
    });
    return targets;
  }

  function clearIssues() {${searchIds ? "\n    form.openIssues = [];" : ""}
    all(form, '[aria-errormessage]').forEach(function (target) {
      var note = document.getElementById(target.getAttribute('aria-errormessage'));
      if (!note || !note.classList.contains('l8-issue')) return;
      note.parentNode.removeChild(note);
      target.removeAttribute('aria-invalid');
      target.removeAttribute('aria-errormessage');
    });
    status.setAttribute('role', 'status'); status.classList.remove('form-error');
  }
  function showIssues(issues${searchIds ? ", hosted" : ""}) {
    var summary = issues.length > 1 ? [issues.length + ' issues to fix.'] : [];
    var first;${searchIds ? " var firstTarget;" : ""}
    issues.forEach(function (issue, index) {
      var target = issue.target;${searchIds || newOffer ? `
      if (target && form.contains(target)) {${searchIds ? `
        var tab = target.closest('[data-insp-tab]');
        if (!first && tab && tab.hidden) form.querySelector('[data-insp-tab-btn="' + tab.getAttribute('data-insp-tab') + '"]').click();` : ""}
        for (var node = target.parentElement; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
      }` : ""}
      if (!target || target.closest('#l8-offer') !== form || ${searchIds ? "target.closest('[hidden]:not([data-insp-tab])')" : "target.closest('[hidden]')"}) {
        summary.push(issue.message);
        return;
      }
      if (issues.length === 1${newOffer ? " && !issue.inlineOnly" : ""}) summary.push(issue.message);
      var noteId = target.getAttribute('aria-errormessage');
      var note = noteId && document.getElementById(noteId);
      var isControl = /^(INPUT|SELECT|BUTTON)$/.test(target.tagName);
      if (!note) {
        var host = target;
        if (isControl${searchIds ? " || target.matches('[role=group]')" : ""}) host = target.parentNode;
        if (target.tagName === 'TR') host = target.children[0];
        noteId = 'l8-issue-' + index;
        note = document.createElement('span');
        note.setAttribute('id', noteId);
        ${searchIds ? "" : "note.setAttribute('role', 'alert'); "}note.className = 'form-error l8-issue';
        ${searchIds ? `var label = target.closest('label');
        if (label) {
          // Both prices share one row. Keep their messages below the pair.
          if (target.name === 'regular' && label.parentElement.closest('[data-l8-product]')) {
            label = label.parentElement.querySelector('[name=first]').closest('label');
          }
          label.after(note);
        } else ` : newOffer ? `// Two boxes in one row: the line goes across the row under the pair, after a line that stands there.
        var pairEnd = { regular: 'first', first: 'first', count: 'unit', unit: 'unit' }[target.name];
        if (pairEnd) {
          var above = field(target.closest('[data-l8-product]'), pairEnd).closest('label');
          while (above.nextElementSibling && above.nextElementSibling.matches('.l8-issue')) above = above.nextElementSibling;
          above.after(note);
        } else if (target.type === 'checkbox') target.closest('label').after(note);
        else ` : ""}host.appendChild(note);
        ${searchIds || newOffer ? `if (target.nextElementSibling?.matches('[data-choice-bar]')) target.nextElementSibling.setAttribute('aria-invalid', 'true');
      ` : ""}target.setAttribute('aria-invalid', 'true');
        target.setAttribute('aria-errormessage', noteId);
      }
      note.textContent += (note.textContent ? ' ' : '') + issue.message;
      ${searchIds ? "if (!first) { first = note; firstTarget = target; }" : "if (!first) first = isControl ? target : note;"}
    });${searchIds ? "\n    if (first) placeIssue(firstTarget, first);\n    if (hosted) return;" : ""}
    status.setAttribute('role', 'alert'); status.classList.add('form-error');
    status.textContent = ${newOffer ? "first ? '' : " : ""}summary.join(' ');
    ${searchIds ? "if (!first) status" : "(first || status)"}.scrollIntoView({ block: 'center' });
  }

  // Duplicate validates the saved document, even if rows have since been removed from the draft.
  var savedIssueTargets = offerId ? issueTargets(true) : null;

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
  function savedKeys(selector, saved, updateRow${searchIds ? ", submitted" : ""}) {
    var aliases = Object.create(null);
    ${searchIds ? "(submitted || all(form, selector))" : "all(form, selector)"}.forEach(function (row, index) {
      aliases[rowKey(row)] = saved[index].key;
      row.setAttribute('data-row-key', saved[index].key);
      row.setAttribute('data-row-id', saved[index].id);
      if (updateRow) updateRow(row, saved[index]);
    });
    return aliases;
  }
  // Resolves with '' once the server has said yes, else with the reason (native-host.ts).
${builder ? `  ${newOffer ? (searchIds ? "" : SAVE_FETCH) + CREATE_FETCH : ""}\n` : ""}  ${searchIds || newOffer ? planPriceScript : ""}${searchIds ? offerSave : ""}function persist(action${searchIds ? ", press" : ""}) {
    if (fields.disabled) return Promise.resolve('The offer is still being saved.');
    clearIssues();
    var duplicate = action === 'duplicate';
    var archive = action === 'archive';
    var url = form.getAttribute('action');
    var options = { method: offerId && !duplicate ? 'PUT' : 'POST', credentials: 'same-origin' };
    ${searchIds ? "if (press) return saveCaptured(url, options, press);\n    " : ""}if (duplicate) url += '/duplicate';
    else {
      var offer = readOffer();
      if (!offer) return Promise.resolve(status.textContent);
      if (archive) offer.status = 'archived';
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(offer);
    }
    fields.disabled = true;
    status.textContent = archive ? 'Archiving...' : duplicate ? 'Duplicating...' : 'Saving...';
    var retry = ${newOffer ? "'Save not confirmed. Try again.'" : "'Could not ' + action + ' the offer. Try again.'"};
    return ${newOffer ? "createFetch" : "fetch"}(url, options).then(function (response) {
      return response.json().then(function (saved) {
        if (!response.ok) {
          fields.disabled = false;
          if (Array.isArray(saved.issues) && saved.issues.length) {
            var targets = duplicate ? savedIssueTargets : issueTargets();
            showIssues(saved.issues.map(function (issue) {
              // All entries in these two lists share an editor control or checkbox group.
              var path = issue.path.replace(/^(payment_settings\.test_user_ids|settings\.labels\[\d+\]\.on)\[\d+\]$/, '$1');
              return ${newOffer ? "namedIssue(targets[path], path, issue.message)" : "{ target: targets[path], message: issue.message }"};
            }));${newOffer ? "\n            focusRefused();" : ""}
          } else {
            showIssues([{ message: ${newOffer ? "response.status >= 500 ? retry : 'Not saved. Try again.'" : "saved.error || retry"} }]);
          }
          return status.textContent;
        }
        if (archive) {
          form.setAttribute('data-offer-status', saved.status);
          archivePanel.hidden = true;
          form.querySelector('[data-l8-action="archive"]').hidden = true;
          status.textContent = 'Archived';
          window.location.assign(form.getAttribute('data-list-url'));
          return '';
        }
        status.textContent = 'Saved';
        if (offerId && !duplicate) {
          refreshProducts(savedKeys('[data-l8-product]', saved.products, showSavedProductPayment));
          refreshCodeLists(savedKeys('[data-l8-pricelist]', saved.price_lists));
          var payment = saved.payment_settings || {};
          savedAppBase = payment.app_api_base || '';
          resetIdReads();
          var paypro = payment.paypro || {};
          showPaymentText(field(form, 'paypro_page_template'), paypro.page_template);
          showPaymentText(field(form, 'paypro_parent_domain'), paypro.parent_domain);
          field(form, 'payment_forecast_url').value = payment.ltv && payment.ltv.url || '';
          savedIssueTargets = issueTargets();
          fields.disabled = false;
          if (!keyContextChanged(saved.provider, saved.mode)) return '';
        }
        // The saved page renders the current provider's slots and fresh vault metadata.
        window.location.assign(form.getAttribute('data-list-url') + '/' + encodeURIComponent(saved.id));
        return '';
      });
    }).catch(function () {
      fields.disabled = false;
${builder ? `      ${newOffer ? "status.style.color = '#8A5A00';" : ""}\n` : ""}      status.setAttribute('role', 'alert'); status.textContent = retry;
      return retry;
    });
  }
${newOffer ? newOfferCheck : ""}  form.addEventListener('submit', function (event) {
    event.preventDefault();
    ${newOffer ? "if (stopAtBox()) return;\n    " : ""}${searchIds ? "if (form.hostSave) return form.hostSave();\n    " : ""}persist('save');
  });
  var saveButton = form.querySelector('button[type="submit"]');
  if (saveButton) saveButton.lgSave = function (${searchIds ? "press" : ""}) {${searchIds ? "\n    if (press) return persist('save', press);" : ""}
    ${newOffer ? "var stopped = stopAtBox();\n    return stopped ? Promise.resolve(stopped) : persist('save');"
      : "return form.reportValidity() ? persist('save') : Promise.resolve('Fill in the marked field first.');"}
  };
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) fields.disabled = false;
    toggleKeyRows();
  });
}());
`;
}

// The saved offer's ID check: one line per result. Cut words open whole under it, over the table's width.
const ID_ROWS = String.raw`  // The name gives way first: the word that says the result stays in sight.
  function idResultLine(cell, name) {
    var line = document.createElement('span');
    line.setAttribute('data-l8-id-line', '');
    (name ? [name, ' found'] : [cell.title]).forEach(function (text) {
      line.appendChild(document.createElement('span')).textContent = text;
    });
    cell.textContent = '';
    cell.appendChild(line);
  }
  function fitIdRows() {
    if (!checkBody.offsetWidth) return;
    var range = document.createRange();
    function words(node) { range.selectNodeContents(node); return range.getBoundingClientRect().width; }
    function room(cell) {
      var style = getComputedStyle(cell);
      return cell.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + .05;
    }
    all(checkBody, 'tr').forEach(function (tr) {
      var cell = tr.children[2], line = cell.querySelector('[data-l8-id-line]'), more = cell.querySelector('details');
      var parts = Array.prototype.slice.call(line.children);
      var cut = [tr.children[0], tr.children[1]].filter(function (td) { return words(td) > room(td); });
      var long = parts.reduce(function (sum, part) { return sum + words(part); }, 0) > room(cell);
      if (!cut.length && !long) {
        if (more) { cell.appendChild(line); cell.removeChild(more); }
        return;
      }
      if (!more) {
        more = document.createElement('details');
        more.className = 'builder-more';
        more.appendChild(document.createElement('summary')).appendChild(line);
        more.appendChild(document.createElement('div'));
        cell.appendChild(more);
      }
      // The arrow takes room too.
      if (long || parts.some(function (part) { return words(part) > part.getBoundingClientRect().width + .05; })) cut.push(cell);
      var whole = cut.map(function (td) { return td.title; });
      if (more.idWords === whole.join('\n')) return;
      more.idWords = whole.join('\n');
      more.lastChild.textContent = '';
      whole.forEach(function (text) { more.lastChild.appendChild(document.createElement('p')).textContent = text; });
    });
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitIdRows).observe(checkBody.closest('table'));
  // The whole line opens it, not only the result. Marking words to copy them is no press.
  checkBody.addEventListener('click', function (event) {
    var tr = event.target.closest('tr'), more = tr && tr.querySelector('details');
    if (more && !more.contains(event.target) && getSelection().isCollapsed) more.open = !more.open;
  });
`;

export const OFFER_EDITOR_SCRIPT = offerEditorScript(false);
export const OFFER_EDITOR_SCRIPT_NEW = offerEditorScript(false, true);
export const OFFER_EDITOR_SCRIPT_V2 = offerEditorScript(true);
