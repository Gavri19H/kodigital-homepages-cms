import { PRICE_BOX } from "../../box-limits";
import { SAVE_FETCH } from "../../save-fetch";
import { paymentTextDefaults } from "../../../../public/leadgen/dynamic/l10/shared/texts";
import { CHECKOUT_DEFAULTS } from "../../../../public/leadgen/dynamic/l9/model";
import { DYN_MOMENT_LABELS } from "../../../../public/leadgen/dynamic/shared/moments";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { escapeHtml } from "../../../templates/layout";
import { PLAN_CARDS_WIDGET_SCRIPT, PLAN_PLACEMENT_SCRIPT } from "../../dynamic/l9/inspector-plans";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { registerInspectorWidget } from "../adapter";
import { ACCOUNT_MESSAGES_OWNER, ACCOUNT_MESSAGES_OWNS, ACCOUNT_MESSAGES_WIDGET_ID } from "./checkout-ids";

export { ACCOUNT_MESSAGES_OWNER, ACCOUNT_MESSAGES_OWNS, ACCOUNT_MESSAGES_WIDGET_ID };
export const CHECKOUT_WIDGET_ID = "checkout";

// dynamic/l9/inspector.ts collect, including collectTimed and collectPlans in inspector-plans.ts.
export const CHECKOUT_OWNS = [
  "props.source", "props.mode", "props.show.plans", "props.show.summary", "props.show.payment", "props.show.guarantee",
  "props.plans_look", "props.price_shown", "props.show_save_line", "props.cross_unit", "props.show_day_total",
  "props.only_on_discount", "props.popular_text", "props.texts", "props.dyn.vars.spans", "props.timed_list",
  "props.items", "props.products", "props.picked_first", "props.most_popular", "props.picked_first_by_variant",
] as const;

registerInspectorWidget({
  id: CHECKOUT_WIDGET_ID, lane: "9a", owns: CHECKOUT_OWNS,
  source: { kind: "dyn-group", groupKey: "checkout" },
});

// widgetClientTable installs this module's dyn-group first, then runs its client script.
// Its collector also normalizes untouched settings (inspector.ts:371–392, inspector-plans.ts:474–484).
// Keep that same adapter and its parser, and publish only the inputs edited inside its slot.
const checkoutInputs = String.raw`(function () {
  if (typeof widgets === 'undefined' || !widgets.checkout) return;
  ${PRICE_BOX}
  var adapter = widgets.checkout;
  var populateGroup = adapter.populate;
  var collectGroup = adapter.collect;
  var owns = ${jsonForScriptTag(CHECKOUT_OWNS)};
  var defaults = { props: ${jsonForScriptTag(CHECKOUT_DEFAULTS)} };
  var keptSource = 'custom-kept';

  function keepSource(select) {
    if (select.value !== keptSource) return;
    var option = Array.prototype.find.call(select.querySelectorAll('option'), function (item) { return item.value === keptSource; });
    if (option && option.textContent !== 'Custom (kept)') option.textContent = 'Custom (kept)';
    if (option) option.disabled = true;
  }
  adapter.mount = function (slot, ctx) {
    slot.setAttribute('data-dyn-group', 'checkout');
    if (ctx.quoteId !== null) slot.setAttribute('data-quote-id', String(ctx.quoteId));
    // Reuse adapter.ts's picker scoping, including product inputs added after the offers GET.
    rememberGroupIds(slot);
    slot.addEventListener('click', function (event) {
      if (event.target.closest('[data-dyn-var-target]')) scopePickerTargets(slot);
    });
    function edited(event) { slot.checkoutInputs.add(event.target); }
    slot.addEventListener('input', edited);
    slot.addEventListener('change', edited);
    // Refresh the comparison fields when the offer loads or the editor
    // changes which add-ons are included.
    var compare = ctx.covered && ctx.covered['part-addon-offer/content/compare-at-price'];
    if (compare) {
      var sample = compare.querySelector('[data-insp-input]');
      if (sample) sample.parentNode.removeChild(sample);
      var fields = compare.appendChild(document.createElement('div'));
      slot.checkoutCompare = function (products) {
        fields.textContent = '';
        products.forEach(function (product) {
          var label = fields.appendChild(document.createElement('label'));
          label.textContent = product.name;
          var input = label.appendChild(document.createElement('input'));
          input.className = 'form-input';
          input.setAttribute('type', 'text');
          input.inputMode = 'decimal';
          input.setAttribute('data-price-box', '');
          input.setAttribute('data-price-above-zero', '');
          input.setAttribute('min', '0.01');
          input.setAttribute('max', '999999.99');
          input.setAttribute('step', '0.01');
          input.setAttribute('data-l9-compare-at', product.key);
          var cents = readPath(slot.checkoutDraft, 'props.items.' + product.key + '.compare_at_cents');
          input.value = cents == null ? '' : String(cents / 100);
          function change(event) {
            event.stopPropagation();
            slot.checkoutInputs.add(input);
            window.__LG_INSPECTOR__.onInput(ctx.controlId);
          }
          input.addEventListener('input', change);
          input.addEventListener('change', change);
        });
      };
    }
    var select = slot.querySelector('#l9-source');
    if (typeof MutationObserver === 'function') {
      // The offer list can replace its options after populate.
      new MutationObserver(function () { keepSource(select); }).observe(select, { childList: true });
    }
  };
  adapter.populate = function (record, slot, ctx) {
    var session = inputSessions[ctx.controlId];
    if (slot.checkoutSession !== session) slot.checkoutPaths = new Set();
    slot.checkoutSession = session;
    slot.checkoutInputs = new Set();
    slot.checkoutDraft = cloneRecord(record);
    populateGroup(record, slot, ctx);
    var source = record.props && record.props.source;
    var select = slot.querySelector('#l9-source');
    if (source && !source.offer && !source.auction && !select.value) {
      var option = select.appendChild(document.createElement('option'));
      option.value = keptSource;
      select.value = keptSource;
      keepSource(select);
    }
  };
  function copyField(target, source, path) {
    var value = readPath(source, path);
    if (JSON.stringify(value) === JSON.stringify(readPath(target, path))) return false;
    writePath(target, path, value);
    // Match the group's removal of a last text, item, or variable span.
    while (value === undefined && path.lastIndexOf('.') !== -1) {
      path = path.slice(0, path.lastIndexOf('.'));
      var parent = readPath(target, path);
      if (readPath(source, path) !== undefined || !parent || Object.keys(parent).length) break;
      writePath(target, path, undefined);
    }
    return true;
  }
  function inputPaths(input, loaded, before, after, add) {
    if (input.hasAttribute('data-l9-compare-at')) {
      var compare = 'props.items.' + input.getAttribute('data-l9-compare-at') + '.compare_at_cents';
      var draft = input.cloneNode();
      readPrice(draft);
      if (!draft.validity.valid || Number(draft.value) > 999999.99) {
        input.setCustomValidity(draft.validationMessage || 'Enter a price up to 999999.99.');
        return;
      }
      input.setCustomValidity('');
      writePath(after, compare, draft.value === '' ? undefined : Math.round(Number(draft.value) * 100));
      add(compare);
      return;
    }
    var id = input.id.replace(/^l9-/, '').replace(/-/g, '_');
    var item = input.closest('[data-l9-item]');
    function direct(path) {
      // Restoring a displayed default also restores its originally absent or explicit value.
      var saved = readPath(loaded, path);
      var shown = saved === undefined ? readPath(defaults, path) : saved;
      var same = input.getAttribute('type') === 'checkbox' ? input.checked === (shown === true)
        : input.value === (shown == null ? '' : String(shown));
      if (same) copyField(after, loaded, path);
      add(path);
    }
    function textField(path) {
      direct(path);
      [readPath(before, path), readPath(after, path)].forEach(function (text) {
        if (typeof text === 'string') text.replace(${SPAN_TOKEN_RE}, function (token, key) {
          add('props.dyn.vars.spans.' + key);
          return token;
        });
      });
    }
    if (item) {
      var prefix = 'props.items.' + item.getAttribute('data-l9-item') + '.';
      var copy = input.closest('[data-l9-copy]');
      if (copy) {
        var key = copy.getAttribute('data-l9-copy');
        textField(prefix + key);
        if (key === 'name' && readPath(after, prefix + 'media')) add(prefix + 'media_alt');
      }
      else if (input.hasAttribute('data-l9-media')) { add(prefix + 'media'); add(prefix + 'media_alt'); }
      else if (input.closest('[data-l9-note-when]')) add(prefix + 'note_when');
      else if (input.hasAttribute('data-l9-note-hide-choice')) add(prefix + 'note_hide');
    } else if (input.tagName === 'TEXTAREA') {
      // The price-loader and payment-provider Retry controls have distinct keys.
      if (id !== 'payment_retry') id = id.replace(/^payment_/, '');
      textField(id === 'popular_text' ? 'props.popular_text' : 'props.texts.' + id);
    } else if (id === 'source' || id === 'mode' || input.closest('[data-l9-products]')) {
      if (id === 'source' || id === 'mode') {
        var setting = 'props.' + id;
        if (input.value === keptSource || JSON.stringify(readPath(before, setting)) === JSON.stringify(readPath(after, setting))) return;
        if (id === 'mode') direct(setting);
        else add(setting);
      }
      // collectPlans reconciles these choices when the eligible products change.
      ['products', 'picked_first', 'most_popular', 'picked_first_by_variant'].forEach(function (key) { add('props.' + key); });
    } else if (input.closest('[data-l9-variant]')) add('props.picked_first_by_variant');
    else if (input.closest('[data-l9-timed]')) add('props.timed_list');
    else {
      var path = 'props.' + id;
      if (owns.indexOf(path) === -1) path = path.replace('props.show_', 'props.show.');
      if (owns.indexOf(path) !== -1) direct(path);
    }
  }
  adapter.collect = function (record, slot, ctx) {
    slot.checkoutPaths.forEach(function (path) { copyField(record, slot.checkoutDraft, path); });
    if (!slot.checkoutInputs.size) return;
    var collected = cloneRecord(record);
    collectGroup(collected, slot, ctx);
    var paths = new Set();
    slot.checkoutInputs.forEach(function (input) {
      inputPaths(input, slot.checkoutSession.owner.snapshot, record, collected, function (path) { paths.add(path); });
    });
    paths.forEach(function (path) {
      if (copyField(record, collected, path)) slot.checkoutPaths.add(path);
    });
    slot.checkoutDraft = cloneRecord(record);
    // The plans editor keeps this scratch object's identity for later offer/variant replies.
    if (slot.inspectorGroupDraft) replaceFields(slot.inspectorGroupDraft, cloneRecord(record));
    slot.checkoutInputs.clear();
  };
}());`;

// GetApp uses only the link arm of button_action (l4/button-action.ts:102–111).
// Keep its four catalogue rows together when collecting so the first URL also supplies do: "link".
const getAppLinks = String.raw`(function () {
  if (typeof widgets === 'undefined' || !widgets['dyn-group'] || !document.querySelector('[data-insp-entry="part-get-app"]')) return;
  var adapter = widgets['dyn-group'];
  var populateGroup = adapter.populate;
  var collectGroup = adapter.collect;
  var content = 'part-get-app/content/';
  var anchor = content + 'iphone-link';
  var opens = 'part-get-app/action/opens';
  var path = 'props.dyn.button_action';
  // A half typed address ("https://ex") is no link yet. A site path or a whole HTTPS address is.
  function wholeLink(value) {
    if (/[\\\u0000-\u001f\u007f]/.test(value)) return false;
    if (value.charAt(0) === '/') return value.charAt(1) !== '/';
    if (!/^https:\/\/[^\/]/i.test(value)) return false;
    try { return /\.[^.]{2,}$|^\d+(\.\d+){3}$/.test(new URL(value).hostname); } catch (_) { return false; }
  }

  adapter.populate = function (record, slot, ctx) {
    if (ctx.controlId !== anchor) return populateGroup(record, slot, ctx);
    if (!slot.getAppInputs) {
      var android = ctx.covered[content + 'android-link'].querySelector('[data-insp-input]');
      var iphone = slot.querySelector('[data-l4="link-ios"]') || android.cloneNode(false);
      slot.textContent = '';
      iphone.removeAttribute('id');
      iphone.removeAttribute('aria-describedby');
      iphone.setAttribute('aria-label', 'iPhone link');
      iphone.setAttribute('data-insp-input', '');
      slot.appendChild(iphone);
      slot.getAppInputs = {
        ios: iphone,
        android: android,
        other: ctx.covered[content + 'other-devices-link'].querySelector('[data-insp-input]')
      };
    }
    var action = readPath(record, path) || {};
    slot.getAppDisplayed = {};
    Object.keys(slot.getAppInputs).forEach(function (device) {
      var input = slot.getAppInputs[device];
      input.value = action.links && action.links[device] || '';
      slot.getAppDisplayed[device] = input.value;
    });
    var field = ctx.covered[opens];
    var kept = field.querySelector('[data-insp-custom-kept]');
    if (kept) kept.parentNode.removeChild(kept);
    slot.getAppTab = action.new_tab === true ? 'New tab'
      : action.new_tab === false || action.new_tab === undefined ? 'Same tab' : null;
    press(field, slot.getAppTab);
    if (slot.getAppTab === null) showCustom(opens, field, record, action.new_tab);
  };
  adapter.collect = function (record, slot, ctx) {
    if (ctx.controlId !== anchor) return collectGroup(record, slot, ctx);
    var changed = false;
    var boxes = { ios: slot, android: ctx.covered[content + 'android-link'], other: ctx.covered[content + 'other-devices-link'] };
    var devices = Object.keys(slot.getAppInputs);
    var edited = devices.filter(function (device) { return slot.getAppInputs[device].value !== slot.getAppDisplayed[device]; });
    var half = edited.find(function (device) { return slot.getAppInputs[device].value && !wholeLink(slot.getAppInputs[device].value); });
    var emptied = !half && edited.length && devices.every(function (device) { return !slot.getAppInputs[device].value; }) && edited[0];
    // This collector replaces the shared one, so it names its own box (adapter.ts saveError) and stores nothing.
    devices.forEach(function (device) { if (device !== half && device !== emptied) collectedField(boxes[device]); });
    if (half) throw saveError(boxes[half], 'Store link', 'Enter the whole link, starting with https://, or a site path starting with /.');
    if (emptied) throw saveError(boxes[emptied], 'Store link', 'Add at least one store link.');
    edited.forEach(function (device) {
      var value = slot.getAppInputs[device].value;
      writePath(record, path + '.links.' + device, value || undefined);
      changed = true;
    });
    var selected = ctx.covered[opens].querySelector('[data-insp-option][aria-pressed="true"]');
    var tab = selected && selected.getAttribute('data-insp-option');
    var tabChanged = tab && tab !== slot.getAppTab;
    if (tabChanged) writePath(record, path + '.new_tab', tab === 'New tab');
    if (changed || tabChanged) writePath(record, path + '.do', 'link');
  };
}());`;

// l11/client/account.ts:50–51, 213–215: both a failed registration and its deadline use SIGN_UP_FAILED.
// The 401/409 branch has no displayed copy. Show the part-create-account catalogue example as its hint.
const signupFailed = "Registration failed. Please try again.";
const messageRows = [
  ["signup_failed", "Sign-up failed", signupFailed],
  ["already_has_account", "Email already has an account", "You already have an account. We sent you a link to set your password."],
  ["taking_too_long", "Taking too long", signupFailed],
  ["paypro_pending", "PayPro order still pending", paymentTextDefaults.paypro_hold],
] as const;
const errorNote = '<span class="form-help" role="alert" data-account-error hidden></span>';
const messagesTable = '<table><thead><tr><th scope="col">Shown when</th><th scope="col">Text</th></tr></thead><tbody>'
  + messageRows.map(([key, label, hint]) => `<tr><th scope="row">${escapeHtml(label)}</th><td>`
    + `<textarea class="form-input" rows="1" data-account-field="${key}" aria-label="${escapeHtml(label)}" placeholder="${escapeHtml(hint)}"></textarea>`
    + errorNote + "</td></tr>").join("") + "</tbody></table>";
const waitInput = '<input class="form-input" type="number" min="1" max="120" step="1" placeholder="15"'
  + ' aria-label="Wait at most" data-account-field="wait_s"> <span class="form-help">seconds</span>' + errorNote;

const script = String.raw`
  ${checkoutInputs}
  ${getAppLinks}
  ${PLAN_CARDS_WIDGET_SCRIPT}
  ${PLAN_PLACEMENT_SCRIPT}
  var inspector = window.__LG_INSPECTOR__;
  var paths = ${jsonForScriptTag(ACCOUNT_MESSAGES_OWNS)};
  var labels = ${jsonForScriptTag({ ...DYN_MOMENT_LABELS, quote_started: "Funnel started", quote_completed: "Funnel completed" })};
  var openFromFunnel = 'No funnel uses this section yet. Add it to a funnel to change this.';
  var changedElsewhere = 'The connector settings changed. Reload and try again.';
  var missingTag = 'Could not confirm the latest connector settings. Reload and try again.';
  var api = '/api/admin/leadgen';
  var publicId, url, pending, cached, snapshot, etag;

  function showError(input, message) {
    var note = input.parentNode.querySelector('[data-account-error]');
    note.textContent = message;
    note.hidden = !message;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
  function showIssues(issues) {
    var byPath = new Map();
    issues.forEach(function (issue) { byPath.set(issue.path, issue.message); });
    document.querySelectorAll('[data-account-path]').forEach(function (input) {
      showError(input, byPath.get(input.getAttribute('data-account-path')) || '');
    });
  }
  ${SAVE_FETCH}
  function request(path, options) {
    return saveFetch(api + path, options).then(function (reply) {
      if (reply.ok) return reply.json().then(function (body) {
        return { body: body, etag: reply.headers.get('ETag') };
      });
      return reply.text().then(function (text) {
        var body = {};
        try { body = JSON.parse(text) || {}; } catch (_) {}
        var issues = Array.isArray(body.issues) ? body.issues : [];
        if (issues.length) showIssues(issues);
        var reason = body.error || (issues[0] && issues[0].message) || text || reply.statusText || ('HTTP ' + reply.status);
        var error = new Error(reason);
        error.status = reply.status;
        throw error;
      });
    });
  }
  function pageQuote() {
    var root = document.querySelector('[data-insp-quote-id]');
    var id = root && root.getAttribute('data-insp-quote-id');
    if (!id) {
      var studio = document.querySelector('[data-lg-quote-id]');
      id = studio && studio.getAttribute('data-lg-quote-id');
    }
    return id && id !== '0' ? id : null;
  }
  function registerRows(area) {
    var accounts = new Set(area.connectors.filter(function (connector) {
      return connector.kind === 'app_account';
    }).map(function (connector) { return connector.id; }));
    var rows = [];
    area.plan.forEach(function (moment, i) {
      moment.cells.forEach(function (cell, j) {
        if (cell.op === 'register' && accounts.has(cell.connector_id)) {
          rows.push({ cell: cell, label: labels[moment.moment], path: 'plan[' + i + '].cells[' + j + ']' });
        }
      });
    });
    return rows;
  }
  function columns(record) {
    return record['plan[]']['cells[op=register]'];
  }
  function remember(reply) {
    snapshot = JSON.stringify(reply.body);
    etag = reply.etag;
    var rows = registerRows(reply.body);
    // The binder reads dot-separated own properties. Expose the catalogue
    // paths as columns of matching cells. Only the original area goes on the wire.
    cached = {
      rows: rows.map(function (row) { return { label: row.label, key: row.cell.key, path: row.path }; }),
      'plan[]': { 'cells[op=register]': {
        messages: rows.map(function (row) { return row.cell.messages || null; }),
        wait_s: rows.map(function (row) { return row.cell.wait_s === undefined ? null : row.cell.wait_s; }),
        rules: { on_existing: rows.map(function (row) { return row.cell.rules && row.cell.rules.on_existing || null; }) }
      } }
    };
    return cached;
  }
  // studio-records.ts:68–140: a lazy owner, an acknowledged snapshot and a conditional whole-record save.
  function read() {
    if (cached) return cached;
    var quote = pageQuote();
    if (!quote && !inspector.funnelContext) return null;
    if (!pending) {
      // X3 / ruling C-9: on the Sections list the funnel that uses the section is resolved (studio-records.ts).
      var quoteId = quote ? Promise.resolve(quote) : inspector.funnelContext().then(function (row) {
        return row && row.quote_id != null ? String(row.quote_id) : null;
      });
      var resolveId = quoteId.then(function (id) {
        if (!id) return null;
        return /^\d+$/.test(id)
          ? request('/quotes/' + encodeURIComponent(id)).then(function (reply) { return reply.body.public_id; })
          : id;
      });
      pending = resolveId.then(function (id) {
        if (!id) throw new Error(openFromFunnel);
        publicId = id;
        url = '/dyn/l11/quotes/' + encodeURIComponent(id) + '/connectors';
        return request(url);
      }).then(function (reply) {
        if (!reply.etag) throw new Error(missingTag);
        return remember(reply);
      }).catch(function (error) {
        pending = null;
        provider.why = error.message;
        throw error;
      });
    }
    return pending;
  }
  function write(record, changedPaths) {
    if (!changedPaths.length) return;
    if (!cached) return Promise.resolve(read()).then(function (loaded) {
      if (!loaded) throw new Error(provider.why);
      return write(record, changedPaths);
    });
    var next = JSON.parse(snapshot);
    var edited = columns(record);
    registerRows(next).forEach(function (row, index) {
      if (changedPaths.indexOf('plan[].cells[op=register].rules.on_existing') !== -1 &&
          edited.rules.on_existing[index] !== (row.cell.rules && row.cell.rules.on_existing || null)) {
        var existing = edited.rules.on_existing[index];
        if (existing !== null) {
          row.cell.rules = row.cell.rules || {};
          row.cell.rules.on_existing = existing;
        } else if (row.cell.rules) delete row.cell.rules.on_existing;
      }
      ['messages', 'wait_s'].forEach(function (field, column) {
        if (changedPaths.indexOf(paths[column]) === -1) return;
        var value = edited[field][index];
        if (value === null) delete row.cell[field];
        else row.cell[field] = value;
      });
    });
    var body = JSON.stringify(next);
    if (body === snapshot) return;
    function send(tag) {
      return request(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': tag }, body: body })
        .then(remember, function (error) {
          if (error.status === 412) etag = null;
          throw error;
        });
    }
    if (etag) return send(etag);
    // l11/routes.ts returns the editable area without a tag on PUT. Only the
    // next explicit edit needs a GET. Never reuse cell indices across versions.
    return request(url).then(function (fresh) {
      if (!fresh.etag) throw new Error(missingTag);
      if (JSON.stringify(fresh.body) !== snapshot) throw new Error(changedElsewhere);
      etag = fresh.etag;
      return send(etag);
    });
  }
  inspector.connectionsUrl = function () {
    return '/admin/leadgen/quotes/' + encodeURIComponent(publicId) + '/edit#tab=dyn-connectors';
  };
  var provider = { label: 'Funnel connections', why: openFromFunnel, read: read, write: write };
  // Studio wraps records() immediately after the engine script to track owner
  // labels and save the section first (ui-section-studio.ts:4643–4649, 4702).
  Promise.resolve().then(function () { inspector.records(${jsonForScriptTag(ACCOUNT_MESSAGES_OWNER)}, provider); });

  function append(parent, tag, text) {
    var element = parent.appendChild(document.createElement(tag));
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function waitsInAction(ctx) {
    var field = ctx.covered && ctx.covered['part-create-account/action/wait-at-most'];
    if (!field) return null;
    var host = field.querySelector('[data-account-waits]');
    if (!host) {
      // Replace the covered numeric input with one labelled input per register cell.
      var input = field.querySelector('[data-insp-input]');
      var unit = field.querySelector('.form-help');
      if (input) input.parentNode.removeChild(input);
      if (unit) unit.parentNode.removeChild(unit);
      host = append(field, 'div');
      host.setAttribute('data-account-waits', '');
    }
    host.textContent = '';
    return host;
  }
  function block(parent, label) {
    var host = append(parent, label ? 'fieldset' : 'div');
    if (label) append(host, 'legend', label);
    return host;
  }
  function fill(input, slot, row, index, values) {
    var key = input.getAttribute('data-account-field');
    var wait = key === 'wait_s';
    var stored = wait ? values.wait_s[index] : (values.messages[index] || {})[key];
    input.value = stored == null ? '' : String(stored);
    input.setAttribute('data-account-path', row.path + (wait ? '.wait_s' : '.messages.' + key));
    var field = { input: input, index: index, key: key, initial: input.value, stored: stored, edited: false };
    function touched() {
      field.edited = true;
      showError(input, '');
    }
    input.addEventListener('input', touched);
    input.addEventListener('change', touched);
    slot.accountFields.push(field);
  }
  function populate(record, slot, ctx) {
    slot.accountFields = [];
    slot.textContent = '';
    var rows = record.rows;
    var waits = waitsInAction(ctx);
    if (waits) waits.parentNode.hidden = !rows.length;
    if (!rows.length) {
      var line = append(slot, 'p');
      line.appendChild(document.createTextNode('No app account sign-up in '));
      append(line, 'a', 'Funnel connections').setAttribute('href', inspector.connectionsUrl());
      line.appendChild(document.createTextNode(' yet'));
      return;
    }
    var values = columns(record);
    rows.forEach(function (row, index) {
      var label = rows.length > 1 ? row.label : '';
      if (label && rows.some(function (other) { return other !== row && other.label === label; })) label += ' · ' + row.key;
      var messages = block(slot, label);
      var table = append(messages, 'div');
      table.innerHTML = ${jsonForScriptTag(messagesTable)};
      table.querySelectorAll('[data-account-field]').forEach(function (input) { fill(input, slot, row, index, values); });
      var wait = waits ? block(waits, label) : messages;
      if (!waits) append(wait, 'span', 'Wait at most').className = 'form-label';
      var control = append(wait, 'div');
      control.innerHTML = ${jsonForScriptTag(waitInput)};
      fill(control.querySelector('input'), slot, row, index, values);
    });
  }
  function collect(record, slot) {
    var values = columns(record);
    slot.accountFields.forEach(function (field) {
      if (!field.edited) return;
      var input = field.input;
      var index = field.index;
      var value = input.value === field.initial ? field.stored : input.value;
      if (field.key === 'wait_s') {
        // A partial numeric entry must reach the validator, not clear an existing wait.
        if (input.validity && input.validity.badInput) values.wait_s[index] = '';
        else if (value == null || value === '') values.wait_s[index] = null;
        else {
          var seconds = Number(value);
          values.wait_s[index] = Number.isFinite(seconds) ? seconds : value;
        }
      } else {
        var messages = values.messages[index] || {};
        if (value == null || value === '') delete messages[field.key];
        else messages[field.key] = value;
        values.messages[index] = Object.keys(messages).length ? messages : null;
      }
    });
  }
  inspector.widget(${jsonForScriptTag(ACCOUNT_MESSAGES_WIDGET_ID)}, { populate: populate, collect: collect });
`;

registerInspectorWidget({
  id: ACCOUNT_MESSAGES_WIDGET_ID, lane: "9a", owns: ACCOUNT_MESSAGES_OWNS,
  source: { kind: "script", html: () => messagesTable, script },
});
