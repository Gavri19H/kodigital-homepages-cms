import { shortPlanPrice } from "./ui-offer-settings";
import { embedFn } from "../../embed-fn";
import { PRICE_BOX, REFUSED_BOX } from "../../box-limits";
import { CHANGED_ELSEWHERE, SAVE_FETCH } from "../../save-fetch";

// 'Off' closes the forecast's address but stores it: the page's own check goes on asking the closed box.
export const CLOSED_BOX = String.raw`
  function refusedOfferBox(empty) {
    var box = form.elements.payment_forecast_url;
    var closed = box && box.disabled && form.elements.payment_forecast.value === 'off';
    if (closed) box.disabled = false;
    var stopped = refusedBox(form, empty);
    if (closed) box.disabled = true;
    // A closed box takes no keyboard: it goes to the choice that opens the box.
    if (closed && stopped && stopped.target === box) stopped.focus = form.elements.payment_forecast;
    return stopped;
  }
`;

// Inside the saved offer's form script. Keep row references from the press, even when
// a row disappears or a new row takes its place while the PUT is in flight.
export const planPriceScript = String.raw`
  var shortPlanPrice = ${embedFn(shortPlanPrice)};
  function priceLine(row, product, saved) {
    var next = product.renews_into && saved.products.find(function (p) { return p.key === product.renews_into; });
    var text = shortPlanPrice(product, next || undefined, saved.settings.currency.code);
    var line = row.querySelector(':scope > .form-help') || document.createElement('p');
    line.className = 'form-help';
    line.textContent = text;
    row.querySelector('details').before(line);
    var full = row.querySelector('[data-l8-plan-rule]');
    if (full) full.remove();
  }


  function refreshPlanPrices() {
    var rows = all(form, '[data-l8-product]');
    var products = rows.map(function (row) {
      var unit = field(row, 'unit');
      unit.querySelector('[value=once]').disabled = value(row, 'kind') === 'subscription';
      var product = readProduct(row);
      // Without a digit there is no price: a blank box is an empty one, not 0.
      ['regular', 'first'].forEach(function (name) {
        var text = value(row, name).trim();
        if (!/\d/.test(text)) product[name + '_cents'] = text ? NaN : undefined;
      });
      if (product.interval.unit === 'once') product.renews_into = undefined;
      return product;
    });
    var doc = { products: products, settings: { currency: { code: value(form, 'offer_currency') } } };
    rows.forEach(function (row, i) {
      var trial = products[i].trial_days && products[i].interval.unit !== 'once';
      if (trial || Number.isFinite(products[i].regular_cents)) priceLine(row, products[i], doc);
      else row.querySelector(':scope > .form-help')?.remove();
    });
  }
  var typedPrice = null;
  form.addEventListener('input', function (event) {
    if (/^(regular|first)$/.test(event.target.name)) typedPrice = event.target.value;
    if (/^(regular|first|count|trial_days|offer_currency)$/.test(event.target.name)) refreshPlanPrices();
  });
  // readPrice() has rewritten the box by now (9,99 is 9.99). A box left as typed needs no new line.
  form.addEventListener('focusout', function (event) {
    if (!/^(regular|first)$/.test(event.target.name)) return;
    if (typedPrice !== null && typedPrice !== event.target.value) refreshPlanPrices();
    typedPrice = null;
  });
  form.addEventListener('change', function (event) {
    if (/^(kind|unit|renews_into)$/.test(event.target.name)) refreshPlanPrices();
  });
  all(form, '[data-l8-product]').forEach(function (row) {
    field(row, 'unit').querySelector('[value=once]').disabled = value(row, 'kind') === 'subscription';
  });
`;

export const offerSave = String.raw`
  ${SAVE_FETCH}
  ${REFUSED_BOX}
  ${CLOSED_BOX}
  ${PRICE_BOX}
  var unsure = 'Save not confirmed. Try again.';
  var refused = 'Not saved. Try again.';
  var conflict = ${JSON.stringify(CHANGED_ELSEWHERE)};
  // The version of the stored offer this page knows. Only a complete answer brings the next one: a repeat goes with the old.
  var offerTag = form.getAttribute('data-offer-tag') || '';
  // The page's own check replaces the browser's, for Save and for Enter.
  form.noValidate = true;
  form.stopAtBox = function () {
    form.querySelectorAll('[data-price-box]').forEach(readPrice);
    var stopped = refusedOfferBox({ regular: 'Enter a regular price.' });
    if (stopped) clearIssues();
    return stopped;
  };
  // The six settings the inspector stores itself, by their place on the page.
  var ownedPaths = {
    name: 'plans/offer-name', provider: 'plans/provider', mode: 'plans/mode',
    'payment_settings.identity': 'payment/buyer-identity',
    'payment_settings.plan_source': 'payment/plan-source',
    'payment_settings.app_api_base': 'payment/app-api-base-url'
  };
  form.ownedPath = function (target) {
    var control = target.closest('[data-insp-control]');
    var id = control && control.getAttribute('data-insp-control');
    return Object.keys(ownedPaths).find(function (path) { return id === 'scr-product-offer/' + ownedPaths[path]; });
  };
  // The host page decides which refusals still stand and writes the line at Save (product-offer-host.ts).
  form.openIssues = [];
  form.drawIssues = function (issues) { showIssues(issues, true); };
  form.dropIssue = dropIssue;
  function dropIssue(target) {
    var note = document.getElementById(target.getAttribute('aria-errormessage'));
    if (note) note.remove();
    if (target.nextElementSibling?.matches('[data-choice-bar]')) target.nextElementSibling.removeAttribute('aria-invalid');
    target.removeAttribute('aria-invalid');
    target.removeAttribute('aria-errormessage');
  }
  // Label, box and line whole between the CMS's bar and the window's lower edge, with the start of the plan when it fits.
  function placeIssue(target, note) {
    var bar = document.querySelector('.admin-header');
    var top = (bar ? bar.getBoundingClientRect().height : 0) + 8;
    var end = Math.max(note.getBoundingClientRect().bottom, target.getBoundingClientRect().bottom) + 8;
    var start = ['[data-l8-product]', 'label', '.l8-group,[data-insp-control]'].map(function (selector) {
      return target.closest(selector);
    }).find(function (el) {
      var box = el && el.getBoundingClientRect();
      return box && box.height && end - box.top <= window.innerHeight - top;
    }) || target;
    if (start.getBoundingClientRect().top >= top && end <= window.innerHeight) return;
    start.style.scrollMarginTop = top + 'px';
    start.scrollIntoView({ block: 'start', behavior: 'instant' });
    start.style.scrollMarginTop = '';
  }
  form.captureOffer = function () {
    clearIssues();
    var offer = readOffer();
    if (!offer) return null;
    var targets = issueTargets();
    Object.keys(ownedPaths).forEach(function (path) {
      var control = form.querySelector('[data-insp-control="scr-product-offer/' + ownedPaths[path] + '"]');
      targets[path] = control && (control.querySelector('input,[role=group]') || control);
    });
    return { offer: offer, targets: targets, products: all(form, '[data-l8-product]'), price_lists: all(form, '[data-l8-pricelist]') };
  };

  function refusal(code, data, press) {
    var issues = data && Array.isArray(data.issues) ? data.issues : [];
    if (code === 409 || code === 412 || issues.some(function (i) { return i && i.code === 'conflict'; })) return conflict;
    if (code === 404) return 'Offer gone. Return to Product offers.';
    if (code === 400 && data && data.error === 'Send the product offer as valid JSON.') return 'Offer unreadable. Try saving again.';
    var messages = [];
    issues.forEach(function (issue) {
      if (!issue || issue.code !== 'invalid_value' || typeof issue.path !== 'string') return;
      var path = issue.path.replace(/^(payment_settings\.test_user_ids|settings\.labels\[\d+\]\.on)\[\d+\]$/, '$1');
      var target = press.targets[path];
      if (!target || !form.contains(target)) return;
      var message = 'Check this value and try again.';
      var match = /^products\[(\d+)\]\.app_plan_id$/.exec(path);
      if (match && !String(press.offer.products[+match[1]].app_plan_id || '').trim()) {
        var payment = press.offer.payment_settings;
        if (payment.identity === 'app_account') message = 'With App account buyers, every plan needs its App plan ID.';
        else if (payment.plan_source === 'app_account') message = 'With App account pricing, every plan needs its App plan ID.';
      }
      // A note inside a label must not become part of the field's accessible name.
      var label = target.closest('label');
      var caption = label && label.querySelector('.form-label');
      if (caption && !target.hasAttribute('aria-label')) target.setAttribute('aria-label', caption.textContent);
      messages.push({ target: target, message: message });
    });
    if (!messages.length) return refused;
    press.issues = messages;
    return messages[0].message;
  }

  function matchesSent(saved, sent, fields) {
    return saved && fields.every(function (key) {
      return sent[key] === undefined || saved[key] === sent[key];
    });
  }

  function complete(saved, press) {
    return saved && saved.id === offerId && typeof saved.name === 'string' && ['stripe','paypro'].includes(saved.provider) &&
      ['live','test'].includes(saved.mode) && ['active','archived'].includes(saved.status) &&
      saved.settings && saved.settings.currency && saved.settings.currency.code && saved.codes && Array.isArray(saved.codes.items) &&
      matchesSent(saved.payment_settings, press.offer.payment_settings, ['identity', 'plan_source', 'app_api_base']) &&
      ['products', 'price_lists'].every(function (key) {
        var rows = saved[key], sent = press.offer[key], ids = new Set(), keys = new Set();
        return Array.isArray(rows) && rows.length === sent.length && rows.every(function (item, i) {
          if (!item || !item.id || !item.key || ids.has(item.id) || keys.has(item.key)) return false;
          ids.add(item.id);
          keys.add(item.key);
          if (sent[i].id && sent[i].id !== item.id) return false;
          if (key === 'price_lists') return Array.isArray(item.items);
          var product = sent[i];
          if (!Number.isInteger(item.regular_cents) ||
              !matchesSent(item, product, ['regular_cents', 'first_cents', 'trial_days', 'provider_ref', 'app_plan_id', 'addon_route']) ||
              !matchesSent(item.interval, product.interval, ['unit', 'count'])) return false;
          if (product.renews_into === undefined) return true;
          // New products get permanent keys in submission order, as in savedKeys.
          var target = sent.findIndex(function (p) { return p.key === product.renews_into; });
          return target >= 0 && rows[target] && item.renews_into === rows[target].key;
        });
      });
  }

  function saveCaptured(url, options, press, again) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(press.offer);
    if (offerTag) options.headers['If-Match'] = offerTag;
    return saveFetch(url, options).then(function (response) {
      if (response.status >= 400 && response.status < 500) {
        return response.json().catch(function () { return null; }).then(function (data) {
          // Stored is still what this page knows, only written anew since: the same Save once more, with the tag of now.
          if (response.status === 412 && data && data.moved && !(again > 3)) {
            offerTag = data.etag;
            return saveCaptured(url, options, press, (again || 0) + 1);
          }
          return refusal(response.status, data, press);
        });
      }
      if (response.status !== 200) return unsure;
      return response.json().then(function (saved) {
        var tag = response.headers.get('ETag');
        if (!tag || !complete(saved, press)) return unsure;
        var productAliases = savedKeys('[data-l8-product]', saved.products, function (row, product) {
          priceLine(row, product, saved);
          var route = field(row, 'addon_route');
          // An omitted route keeps the stored value, even if another window set it.
          if (product.addon_route) {
            var captured = press.fields.find(function (entry) { return entry.el === route; });
            if (captured && captured.text === 'addon_route=') captured.text += product.addon_route;
          }
          if (!route.value) route.value = product.addon_route || '';
          route.options[0].disabled = !!product.addon_route;
          all(row, '[data-l8-payment-text]').forEach(function (input) {
            input.setAttribute('data-l8-payment-text', product[input.name] === undefined ? '' : 'saved');
          });
        }, press.products);
        var listAliases = savedKeys('[data-l8-pricelist]', saved.price_lists, null, press.price_lists);
        refreshProducts(productAliases);
        refreshCodeLists(listAliases);
        press.aliases = { renews_into: productAliases, list: listAliases };
        var payment = saved.payment_settings || {};
        savedAppBase = payment.app_api_base || '';
        ['page_template', 'parent_domain'].forEach(function (key) {
          field(form, 'paypro_' + key).setAttribute('data-l8-payment-text', payment.paypro && payment.paypro[key] !== undefined ? 'saved' : '');
        });
        resetIdReads();
        savedIssueTargets = press.targets;
        press.reload = keyContextChanged(saved.provider, saved.mode);
        offerTag = tag;
        return '';
      });
    }).catch(function () { return unsure; });
  }
`;
