import { RENEWAL_LINE_TOKENS } from "../../../../public/leadgen/dynamic/l9/model";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { CONDITION_EDITOR_SCRIPT } from "../../dynamic/l7/condition-editor";
import { TIMED_SENTENCE_SCRIPT } from "../../dynamic/l9/inspector-plans";
import { checkoutMessageGroups } from "../../dynamic/l9/inspector";
import { VISITOR_RULE_FIELDS } from "../../rule-fields-visitor";
import { RULES_BUILDER_SCRIPT } from "../../ui-rules-builder";
import type { SpecFile } from "../types";
import { ACCOUNT_MESSAGES_WIDGET_ID } from "../widgets/checkout-ids";
import { planCards, checkout, exitOffer, addon, account, getApp, content, checkoutContent, legal, checkoutAction, checkoutMessageTables, addonMessageTable, addonContent, accountExisting, accountExistingPath, onScreens, opensWhen, onlyWhen } from "./offer-parts/shared";
import * as partPlanCards from "./offer-parts/part-plan-cards";
import * as partCheckout from "./offer-parts/part-checkout";
import * as partAddonOffer from "./offer-parts/part-addon-offer";
import * as partCreateAccount from "./offer-parts/part-create-account";
import * as partExitOffer from "./offer-parts/part-exit-offer";
import * as partGetApp from "./offer-parts/part-get-app";

const entries = [
  addon,
  checkout,
  account,
  exitOffer,
  getApp,
  planCards,
] as const;

// resolveEntry prefers the longer equality path. WC-1 one-tap add-on route: the combined
// key keeps a one-tap add-on with its payment panel hidden (Walk 41, Walk 42) on the add-on entry.
export const typeMap: Readonly<Record<string, string>> = {
  Checkout: "part-checkout",
  "Checkout?props.show.payment=false": planCards,
  "Checkout?props.mode=one_tap": addon,
  "Checkout?props.mode=one_tap&props.show.payment=false": addon,
  GetApp: getApp,
};

// S0: one file per entry (spec/offer-parts/<entry>.ts). Bindings and reasons keep the merge order they had before S0.
const bindingOrder = [partPlanCards, partCheckout, partExitOffer, partAddonOffer, partCreateAccount, partGetApp];
const reasonOrder = [partPlanCards, partCheckout, partAddonOffer, partExitOffer, partCreateAccount, partGetApp];
for (const part of bindingOrder) {
  if (!(entries as readonly string[]).includes(part.entry)) throw new Error(`Unexpected parts-offers entry "${part.entry}"`);
  for (const id of [...Object.keys(part.bindings), ...Object.keys(part.pendingReasons)]) {
    if (!id.startsWith(part.entry + "/")) throw new Error(`parts-offers control "${id}" belongs outside "${part.entry}"`);
  }
}
const pendingReasons: Record<string, string> = Object.assign({}, ...reasonOrder.map(part => part.pendingReasons));

export const spec: SpecFile = {
  lane: "9a",
  entries,
  bindings: Object.assign({}, ...bindingOrder.map(part => part.bindings)),
  pending: Object.keys(pendingReasons),
  pendingReasons,
};


// The quote tab and Studio edit the same condition tree. Keep the quote tab's
// conversions, typed values, advanced-condition fallback, Done and Cancel.
function popupRuleFieldsScript(): string {
  return `(function () {
    var triggerId = ${jsonForScriptTag(opensWhen)}, onlyId = ${jsonForScriptTag(onlyWhen)};
    var rules = widgets.rules;
    if (!rules || !data.bindings[triggerId]) return;
    var populateRules = rules.populate, collectRules = rules.collect;
    var visitorFields = ${jsonForScriptTag(VISITOR_RULE_FIELDS)};
    var choices = [
      ['leave_pointer', 'Leaving the page (desktop)'], ['back_press', 'Back press (phone)'],
      ['time_on_screen', 'Time on screen'], ['timer_end', 'A timer ends'],
      ['condition', 'A condition'], ['manual', 'Only by a button']
    ];
    function button(host, text) {
      var el = host.appendChild(document.createElement('button'));
      el.type = 'button';
      el.className = 'btn btn-sm btn-outline';
      el.textContent = text;
      return el;
    }
    function lookup(path) {
      return fetch('/api/admin/leadgen/dyn/' + path + '?quote_id=' + encodeURIComponent(quote))
        .then(function (reply) { if (!reply.ok) throw new Error('Choices unavailable'); return reply.json(); });
    }
    var fieldRequest;
    function ruleFields() {
      if (!fieldRequest) fieldRequest = lookup('l12/flow').then(function (body) {
        // Flow supplies this quote's typed question and dynamic field definitions.
        var fields = body.rule_fields.slice();
        visitorFields.forEach(function (visitor) {
          if (!fields.some(function (field) { return field.internal_field === visitor.internal_field; })) fields.push(visitor);
        });
        return fields;
      }).catch(function (error) { fieldRequest = null; throw error; });
      return fieldRequest;
    }
    function conditionEditor(root, fields, ruleControl) {
      if (!window.lgRulesBuilder) { ${RULES_BUILDER_SCRIPT} }
      root.innerHTML = '<div id="lg-l7-cond" hidden><input type="hidden" id="lg-l7-cond-input">' +
        '<div data-l7-cond-fields hidden></div><div data-l7-cond-mount><div class="lg-rb-cards"></div></div>' +
        '<button type="button" class="btn btn-sm" data-l7-cond-done>Done</button>' +
        '<button type="button" class="btn btn-sm" data-l7-cond-cancel>Cancel</button></div>';
      root.querySelector('[data-l7-cond-fields]').textContent = JSON.stringify(fields);
      ${CONDITION_EDITOR_SCRIPT}
      return { open: openCondition, close: closeCondition, summary: conditionSummary };
    }
    rules.populate = function (record, slot, ctx) {
      if (ctx.controlId !== triggerId) return populateRules(record, slot, ctx);
      var saved = record.rules && record.rules[ctx.row];
      var only = ctx.covered[onlyId].querySelector('[data-insp-widget-slot]');
      slot.textContent = '';
      only.textContent = '';
      if (!saved) { slot.popupView = null; return; }
      var rule = cloneRecord(saved), view = { rule: rule, edited: new Set(), row: ctx.row };
      // A redraw after the pop-up rule widget's Show when edit (engine repaintSharedRows): keep this row's other edits
      // (the draft already holds them); Show when is now that widget's edit.
      var prior = slot.inspectorRepaint && slot.popupView && slot.popupView.row === ctx.row ? slot.popupView.edited : null;
      if (prior) prior.forEach(function (key) { if (key !== 'show_when') view.edited.add(key); });
      slot.popupView = view;
      var group = slot.appendChild(document.createElement('div'));
      group.className = 'studio-segmented lg-insp-chips';
      var params = slot.appendChild(document.createElement('div'));
      var setOnly = button(only, 'Set condition'), clearOnly = button(only, 'Clear condition');
      var summary = only.appendChild(document.createElement('output'));
      var drawer = document.createElement('div'), editor, triggerSet, editing;
      function changed(key) {
        view.edited.add(key);
        api.onInput(triggerId);
      }
      function updateOnly() {
        only.hidden = rule.trigger.kind === 'manual';
        clearOnly.hidden = rule.show_when === undefined;
        summary.textContent = rule.show_when === undefined ? 'Always' : editor ? editor.summary(rule.show_when) : 'Saved condition';
      }
      function editCondition(key) {
        var holder = key === 'show_when' ? only : params;
        var requested = {};
        editing = requested;
        holder.appendChild(drawer);
        ruleFields().then(function (fields) {
          if (slot.popupView !== view || editing !== requested) return;
          if (!editor) editor = conditionEditor(drawer, fields, function (_, selector) {
            return selector === '[data-l7-show-set]' ? setOnly : triggerSet;
          });
          editor.open(rule, function () { changed(key); updateOnly(); }, key === 'show_when' ? 'show' : 'trigger');
        }).catch(function () {
          if (slot.popupView === view && editing === requested) drawer.textContent = 'Could not load conditions. Choose Set condition to retry.';
        });
      }
      setOnly.addEventListener('click', function () { editCondition('show_when'); });
      clearOnly.addEventListener('click', function () {
        editing = null;
        if (editor) editor.close();
        delete rule.show_when;
        changed('show_when');
        updateOnly();
      });
      function draw() {
        group.textContent = '';
        params.textContent = '';
        var trigger = rule.trigger, kind = trigger.kind;
        if (!choices.some(function (choice) { return choice[0] === kind; }) && kind !== 'leave') {
          group.appendChild(document.createTextNode('Custom (kept)'));
        }
        choices.forEach(function (choice, i) {
          var chip = button(group, choice[1]);
          chip.setAttribute('aria-pressed', String(kind === choice[0] || (kind === 'leave' && i < 2)));
          chip.addEventListener('click', function () {
            var next = choice[0];
            if (i < 2) {
              var other = choices[1 - i][0];
              if (kind === other) next = 'leave';
              else if (kind === 'leave') next = other;
            }
            if (kind === next) return;
            if (editor) editor.close();
            editing = null;
            rule.trigger = { kind: next };
            draw();
            changed('trigger');
          });
        });
        if (kind === 'time_on_screen') {
          var input = params.appendChild(document.createElement('input'));
          input.type = 'number';
          input.min = '1'; input.max = '600';
          input.setAttribute('aria-label', 'Seconds on screen');
          input.value = trigger.seconds === undefined ? '' : String(trigger.seconds);
          input.addEventListener('input', function () {
            trigger.seconds = input.value === '' ? undefined : Number(input.value);
            changed('trigger');
          });
        } else if (kind === 'timer_end') {
          var select = params.appendChild(document.createElement('select'));
          select.setAttribute('aria-label', 'Timer');
          select.setAttribute('data-entry-list', '');
          select.disabled = true;
          option(select, '', 'Loading timers…', true);
          lookup('variables').then(function (body) {
            if (slot.popupView !== view || rule.trigger !== trigger) return;
            select.textContent = '';
            option(select, '', 'Choose a timer', true);
            var found = false;
            body.groups.forEach(function (group) { group.items.forEach(function (item) {
              if (item.id.indexOf('timer:') !== 0) return;
              option(select, item.id, item.label);
              if (item.id === trigger.timer) found = true;
            }); });
            if (trigger.timer && !found) option(select, trigger.timer, 'Custom (kept)', true);
            select.value = trigger.timer || '';
            select.disabled = false;
          }).catch(function () { select.firstChild.textContent = 'Could not load timers'; });
          select.addEventListener('change', function () { trigger.timer = select.value; changed('trigger'); });
        } else if (kind === 'condition') {
          triggerSet = button(params, 'Set condition');
          triggerSet.addEventListener('click', function () { editCondition('trigger'); });
        }
        updateOnly();
      }
      draw();
    };
    rules.collect = function (record, slot, ctx) {
      if (ctx.controlId !== triggerId) return collectRules(record, slot, ctx);
      var view = slot.popupView;
      if (!view || !view.edited.size) return;
      var trigger = view.rule.trigger;
      if ((trigger.kind === 'time_on_screen' && !(trigger.seconds >= 1 && trigger.seconds <= 600)) ||
          (trigger.kind === 'timer_end' && !trigger.timer) || (trigger.kind === 'condition' && !trigger.condition)) {
        throw saveError(slot, 'Opens when', 'Choose the timer, condition or duration for this trigger.');
      }
      view.edited.forEach(function (key) {
        var path = resolveRowPath(record, 'rules.$row.' + key, ctx.row);
        if (path !== undefined) writePath(record, path, view.rule[key]);
      });
      collectedField(slot);
    };
  }());`;
}

// Runs in the V2 inspector after its registered widgets. Keep the legacy Checkout
// group as the collector for its messages, including variable spans and empty overrides.
export function offerFieldsScript(): string {
  const tables = checkoutMessageGroups.map((group, index) => ({
    id: group.mode === "one_tap" ? addonMessageTable : checkoutMessageTables[index],
    fields: group.fields.map(({ id, label }) => ({ id, label })),
  }));
  return `(function () {
    var api = window.__LG_INSPECTOR__;
    // X3 / ruling C-9: the opened funnel, else (Sections list) the funnel that uses this section.
    var quotePromise;
    function funnelQuote() {
      if (!quotePromise) quotePromise = quote ? Promise.resolve(String(quote))
        : api.funnelContext ? api.funnelContext().then(function (row) { return row && row.quote_id != null ? String(row.quote_id) : null; }, function () { quotePromise = null; return null; })
        : Promise.resolve(null);
      return quotePromise;
    }
    var checkoutSlot = ${jsonForScriptTag(checkoutContent + "offer-from")};
    var addonSlot = ${jsonForScriptTag(addonContent + "offer-from")};
    var tables = ${jsonForScriptTag(tables)};
    // Run once for a field: now, or when its panel first opens and its fields are unpacked.
    function whenThere(id, run) {
      var done = false;
      function look() {
        var field = !done && root.querySelector('[data-insp-control="' + id + '"]');
        if (!field) return;
        done = true;
        run(field);
      }
      look();
      if (!done) api.on('populate', look);
    }
    whenThere('${account}/action/saves-to', function (destination) {
      var connections = destination.querySelector('a');
      if (!connections) return;
      var caption = connections.querySelector('.form-label');
      if (caption) destination.appendChild(caption);
      destination.appendChild(connections);
      connections.textContent = 'App account (Funnel connections)';
      connections.removeAttribute('href');
      funnelQuote().then(function (id) {
        if (id) connections.setAttribute('href', '/admin/leadgen/quotes/' + encodeURIComponent(id) + '/edit#tab=dyn-connectors');
        else connections.textContent = 'App account (Funnel connections) — no funnel uses this section yet';
      });
    });
    var adapter = widgets.checkout;
    if (!adapter) return;
    var populate = adapter.populate, collect = adapter.collect;
    function option(select, value, label, disabled) {
      var item = select.appendChild(document.createElement('option'));
      item.value = value;
      item.textContent = label;
      item.disabled = !!disabled;
      return item;
    }
    var accounts = widgets[${jsonForScriptTag(ACCOUNT_MESSAGES_WIDGET_ID)}], existingId = ${jsonForScriptTag(accountExisting)};
    // Email reads the same registration cells as Create account. A missing rule sends a reset.
    var existingPath = ${jsonForScriptTag(accountExistingPath)};
    api.readonly(existingPath, function (record) {
      var values = readPath(record, existingPath) || [];
      if (!values.length) return 'No app account sign-up in Funnel connections.';
      return values.map(function (value, index) {
        var row = record.rows && record.rows[index];
        var label = values.length > 1 && row ? (row.label || row.key) + ': ' : '';
        return label + (value === 'none' ? 'Go on without sending an email'
          : !value || value === 'reset_password' ? 'Send a set-password email and go on' : 'Custom (kept)');
      }).join(' · ');
    });
    if (accounts && data.bindings[existingId]) {
      var populateAccounts = accounts.populate, collectAccounts = accounts.collect;
      accounts.populate = function (record, slot, ctx) {
        if (ctx.controlId !== existingId) return populateAccounts(record, slot, ctx);
        slot.textContent = '';
        slot.existingInputs = [];
        var values = readPath(record, existingPath) || [];
        record.rows.forEach(function (row, i) {
          var label = slot.appendChild(document.createElement('label'));
          var name = row.label;
          if (record.rows.some(function (other) { return other !== row && other.label === name; })) name += ' · ' + row.key;
          if (values.length > 1) label.textContent = name;
          var select = label.appendChild(document.createElement('select'));
          select.className = 'form-select';
          select.setAttribute('aria-label', 'Email already has an account · ' + name);
          select.setAttribute('data-insp-input', '');
          // l11/client/account.ts sends the reset for both an absent rule and reset_password.
          option(select, 'reset_password', 'Send a set-password email and go on');
          option(select, 'none', 'Go on without sending an email');
          if (values[i] && values[i] !== 'none' && values[i] !== 'reset_password') option(select, values[i], 'Custom (kept)', true);
          select.value = values[i] || 'reset_password';
          slot.existingInputs.push({ select: select, initial: select.value, stored: values[i] });
        });
        if (!record.rows.length) slot.textContent = 'No app account sign-up in Funnel connections.';
      };
      accounts.collect = function (record, slot, ctx) {
        if (ctx.controlId !== existingId) return collectAccounts(record, slot, ctx);
        var values = slot.existingInputs.map(function (field) {
          return field.select.value === field.initial ? field.stored : field.select.value;
        });
        writePath(record, existingPath, values);
      };
    }
    ${popupRuleFieldsScript()}

    function showMessages(slot, ctx) {
      tables.forEach(function (table) {
        var field = ctx.covered[table.id];
        var body = field && field.querySelector('tbody');
        if (!body) return;
        body.textContent = '';
        table.fields.forEach(function (item) {
          var input = slot.querySelector('#' + item.id);
          if (!input) return;
          input.closest('[data-l9-messages]').hidden = true;
          var row = body.appendChild(document.createElement('tr'));
          var label = row.appendChild(document.createElement('th'));
          label.setAttribute('scope', 'row');
          label.textContent = item.label;
          var cell = row.appendChild(document.createElement('td'));
          var edit = cell.appendChild(input.cloneNode(false));
          edit.setAttribute('id', slot.inspectorIdPrefix + item.id);
          edit.setAttribute('aria-label', item.label);
          edit.setAttribute('data-insp-input', '');
          edit.value = input.value;
          var picker = input.closest('.form-group').querySelector('[data-dyn-var-target]');
          if (picker) {
            var plus = cell.appendChild(picker.cloneNode(true));
            plus.setAttribute('data-dyn-var-target', edit.id);
            if (ctx.quoteId !== null) plus.setAttribute('data-quote-id', String(ctx.quoteId));
          }
          function changed() {
            input.value = edit.value;
            input.setAttribute('data-dyn-spans', edit.getAttribute('data-dyn-spans') || '{}');
            slot.checkoutInputs.add(input);
          }
          edit.addEventListener('input', changed);
          edit.addEventListener('change', changed);
        });
      });
    }

    function sourceOnly(slot) {
      var source = slot.querySelector('#l9-source');
      var group = source.closest('.form-group');
      Array.prototype.forEach.call(slot.children, function (child) { if (child !== group) child.hidden = true; });
      source.setAttribute('aria-label', 'Offer from');
      source.setAttribute('data-entry-list', '');
      source.setAttribute('data-insp-input', '');
      group.querySelector('label').hidden = true;
      function showKeptSource() {
        Array.prototype.forEach.call(source.querySelectorAll('option'), function (item) {
          if (item.textContent === 'Saved choice' && item.value !== 'follow_payment') {
            item.textContent = 'Custom (kept)';
            item.disabled = true;
            item.title = item.value;
          }
        });
      }
      if (!slot.offerSourceMounted) {
        slot.offerSourceMounted = true;
        source.addEventListener('focus', showKeptSource);
        if (typeof MutationObserver === 'function') new MutationObserver(showKeptSource).observe(source, { childList: true });
      }
      showKeptSource();
    }
    // INT-M19 ruling: a payment-only Checkout (the walk-fit payment sheet) stores its own timed exit price list
    // (props.timed_list, l9/client/pay.ts) and nothing else edits it, so its Offer-from slot keeps that one list.
    // Every other Checkout shows only the catalogue's Offer-from select.
    ${TIMED_SENTENCE_SCRIPT}
    function showTimedList(slot) {
      var form = slot.querySelector('[data-l9-plans-settings]');
      var timed = form && form.querySelector('[data-l9-timed]');
      if (!timed) return;
      var plans = slot.querySelector('#l9-show-plans'), payment = slot.querySelector('#l9-show-payment');
      var mode = slot.querySelector('#l9-mode');
      var paymentOnly = !!(plans && payment && !plans.checked && payment.checked && (!mode || mode.value === 'buy'));
      form.hidden = !paymentOnly;
      Array.prototype.forEach.call(form.children, function (child) { if (child !== timed) child.hidden = true; });
      function head() { timed.querySelector('legend').textContent = timedSentence(timed); }
      if (!slot.timedSentence) {
        slot.timedSentence = true;
        // The timers arrive later, and taking the price list out empties them.
        Array.prototype.forEach.call(timed.querySelectorAll('select'), function (select) { select.addEventListener('change', head); });
        if (typeof MutationObserver === 'function') new MutationObserver(head).observe(timed.querySelector('#l9-timed-timer'), { childList: true });
      }
      head();
    }
    // "Show" (WI-37): one switch per thing the Checkout can show, in all three of its panels. With Payment off the same part
    // opens the Plan cards panel, so the way back on has to stand there too. The switches drive the group's own inputs.
    var showParts = [['plans', 'Plans'], ['summary', 'Order summary'], ['payment', 'Payment'], ['guarantee', 'Guarantee']];
    function standAfter(el, added) {
      if (el.after) el.after(added); else el.parentNode.appendChild(added);
    }
    function showSwitches(slot, ctx) {
      var rows = slot.checkoutShow;
      if (!rows) {
        var own = slot.closest('[data-insp-control]');
        var field = ctx.covered[${jsonForScriptTag(checkoutContent + "show")}];
        if (field) {
          var chips = field.querySelector('.lg-insp-chips');
          chips.parentNode.removeChild(chips);
        } else {
          field = document.createElement('div');
          field.className = own.className;
          var caption = field.appendChild(document.createElement('span'));
          caption.className = 'form-label';
          caption.textContent = 'Show';
          standAfter(own, field);
        }
        field.setAttribute('data-checkout-show', '');
        rows = slot.checkoutShow = showParts.map(function (part) {
          var label = field.appendChild(document.createElement('label'));
          label.className = 'lg-insp-toggle';
          var toggle = label.appendChild(document.createElement('input'));
          toggle.type = 'checkbox';
          toggle.setAttribute('role', 'switch');
          toggle.setAttribute('aria-label', part[1]);
          var words = label.appendChild(document.createElement('span'));
          words.className = 'form-label';
          words.textContent = part[1];
          toggle.addEventListener('input', function (event) { event.stopPropagation(); });
          toggle.addEventListener('change', function (event) {
            event.stopPropagation();
            var input = slot.querySelector('#l9-show-' + part[0]);
            input.checked = toggle.checked;
            slot.checkoutInputs.add(input);
            if (slot.checkoutShowChanged) slot.checkoutShowChanged();
            api.onInput(ctx.controlId);
          });
          return toggle;
        });
      }
      rows.forEach(function (toggle, i) { toggle.checked = slot.querySelector('#l9-show-' + showParts[i][0]).checked; });
    }
    // "Mode" (studio-prototype.html, var I, Checkout): the same part sells the offer's plans or its add-ons, never both, so the
    // switch asks first and then lets go of the picked products and of what only an add-on may store (l9/model.ts, readCheckout).
    var modes = [['buy', 'Buy'], ['one_tap', 'One-tap add-on']];
    var onlyAddon = ['value_multiplier', 'final_value_base'];
    function switchMode(mode) {
      var studio = api.studio, node = studio.selected();
      if (!node || node.type !== 'Checkout') return;
      if (api.collect(node).changed) api.select(node); // edits still in the panel go into the part first, as in the Studio's swapType
      var props = node.props || (node.props = {});
      if ((props.mode || 'buy') === mode) return;
      var paidOffer = !!(props.source && props.source.follow_payment), value = onlyAddon.some(function (key) { return props[key] !== undefined; });
      var ask = mode === 'one_tap'
        ? 'Switch to One-tap add-on? This part then sells the add-ons of the offer, not its plans. The picked plans are cleared.'
        : 'Switch to Buy? This part then sells the plans of the offer, not its add-ons. The picked add-ons are cleared.'
          + (value ? ' The purchase value of the add-on is cleared too.' : '')
          + (paidOffer ? ' Choose an offer afterwards: “Same offer the visitor just paid with” works only for an add-on.' : '');
      return window.__studio.messages.confirmStep({ title: mode === 'one_tap' ? 'Switch to One-tap?' : 'Switch to Buy?', body: mode === 'one_tap' ? 'The picked plans are cleared.' : 'The picked add-ons and their settings are cleared.', confirm: 'Switch', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        ['products', 'picked_first', 'most_popular', 'picked_first_by_variant'].concat(mode === 'buy' ? onlyAddon : [])
          .forEach(function (key) { delete props[key]; });
        if (mode === 'buy') {
          delete props.mode;
          if (paidOffer) delete props.source;
        } else props.mode = mode;
        studio.afterModelChange();
        studio.select(node.question_id);
      });
    }
    function modeChips(slot, record) {
      if (!api.studio || typeof api.studio.afterModelChange !== 'function') return;
      if (!slot.checkoutMode) {
        var own = slot.closest('[data-insp-control]');
        var field = document.createElement('div');
        field.className = own.className;
        field.setAttribute('data-checkout-mode', '');
        var caption = field.appendChild(document.createElement('span'));
        caption.className = 'form-label';
        caption.textContent = 'Mode';
        var group = field.appendChild(document.createElement('div'));
        group.className = 'studio-segmented lg-insp-chips';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', 'Mode');
        slot.checkoutMode = modes.map(function (mode) {
          var chip = group.appendChild(document.createElement('button'));
          chip.type = 'button';
          chip.textContent = mode[1];
          chip.addEventListener('click', function (event) { event.stopPropagation(); switchMode(mode[0]); });
          return chip;
        });
        standAfter(own, field);
      }
      var now = record.props && record.props.mode || 'buy';
      slot.checkoutMode.forEach(function (chip, i) { chip.setAttribute('aria-pressed', String(modes[i][0] === now)); });
    }
    function showCheckoutParts(slot, ctx) {
      if (!ctx.covered[${jsonForScriptTag(checkoutContent + "show")}]) return;
      sourceOnly(slot);
      showTimedList(slot);
      slot.checkoutShowChanged = function () { showTimedList(slot); };
    }
    function showAddonSource(slot, record) {
      sourceOnly(slot);
      var source = slot.querySelector('#l9-source');
      var follow = 'follow_payment';
      slot.followsPayment = !!(record.props && record.props.source && record.props.source.follow_payment === true);
      function includePaidOffer() {
        var paid = source.querySelector('option[value="follow_payment"]');
        if (!paid) paid = option(source, follow, 'Same offer the visitor just paid with');
        else if (paid.textContent !== 'Same offer the visitor just paid with') paid.textContent = 'Same offer the visitor just paid with';
        paid.disabled = false;
        if (slot.followsPayment) {
          var kept = source.querySelector('option[value="custom-kept"]');
          if (kept) source.removeChild(kept);
          source.value = follow;
        }
      }
      if (!slot.addonSource) {
        slot.addonSource = source;
        source.addEventListener('change', function () { slot.followsPayment = source.value === follow; });
        source.addEventListener('focus', includePaidOffer);
        if (typeof MutationObserver === 'function') {
          new MutationObserver(includePaidOffer).observe(source, { childList: true });
        }
      }
      includePaidOffer();
    }

    // The one-tap renderer filters the paid offer by these product keys (l9/client/onetap.ts).
    // A split or a follow-payment source can resolve to several different offers.
    var addonSources;
    function addonChoices(data, source) {
      var split = data.auctions.find(function (row) { return 'auction:' + row.id === source; });
      var choices = new Map();
      data.offers.forEach(function (offer) {
        if (source !== 'follow_payment' && 'offer:' + offer.id !== source && !(split && split.offers.indexOf(offer.id) >= 0)) return;
        offer.products.forEach(function (product) {
          if (!product.addon) return;
          var label = product.name;
          if (source === 'follow_payment' || split) label += ' (' + offer.name + ')';
          var prior = choices.get(product.key);
          choices.set(product.key, prior ? prior + ' / ' + label : label);
        });
      });
      return choices;
    }
    function showAddons(slot, record, ctx) {
      var field = ctx.covered[${jsonForScriptTag(addonContent + "add-on")}];
      var mode = ctx.covered[${jsonForScriptTag(addonContent + "visitor-picks")}];
      if (!field || !mode) return;
      var select = field.querySelector('select');
      var buttons = mode.querySelectorAll('[data-insp-option]');
      var view = { keys: readPath(record, 'props.products'), multiple: null, edited: false };
      slot.addonView = view;
      slot.previousAddons = record.previousAddons;
      function update(keys) {
        view.keys = keys;
        view.edited = true;
        api.onInput(addonSlot);
      }
      function draw() {
        if (slot.addonView !== view) return;
        var choices = view.sources && addonChoices(view.sources, slot.addonSource.value);
        var selected = view.keys || (choices ? Array.from(choices.keys()) : []);
        var multiple = view.multiple === null ? selected.length !== 1 : view.multiple;
        Array.prototype.forEach.call(buttons, function (button, i) {
          button.disabled = !choices || choices.size < (i === 1 ? 2 : 1);
          button.setAttribute('aria-pressed', String(!!choices && multiple === (i === 1)));
        });
        select.textContent = '';
        select.multiple = multiple;
        select.setAttribute('data-entry-list', '');
        select.disabled = !choices || !choices.size;
        if (!choices || !choices.size || !multiple) {
          option(select, '', !choices ? (view.failed ? 'Could not load add-ons' : 'Loading add-ons…') :
            choices.size ? 'Choose an add-on' : 'No add-ons in this offer', true);
        }
        if (choices) choices.forEach(function (label, key) {
          option(select, key, label).selected = multiple && selected.indexOf(key) !== -1;
        });
        (view.keys || []).forEach(function (key) {
          if (!choices || !choices.has(key)) option(select, key, 'Custom (kept)', true).selected = multiple;
        });
        if (!multiple) select.value = selected.length === 1 ? selected[0] : '';
        // Several add-ons: one switch each. The list box stays as the group's own input, out of sight.
        var list = field.querySelector('[data-addon-switches]');
        if (!list) {
          list = document.createElement('div');
          standAfter(select, list);
          list.setAttribute('data-addon-switches', '');
        }
        list.textContent = '';
        list.hidden = !multiple || !choices || !choices.size;
        select.hidden = !list.hidden;
        if (list.hidden) select.multiple = false; // while the add-ons load, or when they can't, it only says so
        if (!list.hidden) Array.prototype.forEach.call(select.querySelectorAll('option'), function (item) {
          if (!item.value) return;
          var label = list.appendChild(document.createElement('label'));
          label.className = 'lg-insp-toggle';
          var toggle = label.appendChild(document.createElement('input'));
          toggle.type = 'checkbox';
          toggle.setAttribute('role', 'switch');
          toggle.checked = item.selected;
          toggle.disabled = item.disabled;
          var words = label.appendChild(document.createElement('span'));
          words.className = 'form-label';
          words.textContent = item.textContent;
          toggle.addEventListener('input', function (event) { event.stopPropagation(); });
          toggle.addEventListener('change', function (event) {
            event.stopPropagation();
            item.selected = toggle.checked;
            view.changeProducts();
          });
        });
        view.changeMode = function (several) {
          if (!choices || multiple === several) return;
          view.multiple = several;
          var first = readPath(record, 'props.picked_first');
          if (!choices.has(first) || selected.indexOf(first) < 0) first = selected.find(function (key) { return choices.has(key); });
          // An absent product list means every add-on. Keep an explicit selection in its original order.
          var owner = JSON.stringify([record.question_id, slot.addonSource.value]);
          var previous = slot.previousAddons || record.previousAddons;
          var restored = previous && previous.owner === owner ? previous.keys : undefined;
          slot.previousAddons = { owner: owner, keys: view.keys };
          if (several) update(restored);
          else update(restored && restored.length === 1 && choices.has(restored[0])
            ? restored : [first || choices.keys().next().value]);
          draw();
        };
        view.changeProducts = function () {
          var keys = multiple ? Array.prototype.filter.call(select.querySelectorAll('option'), function (item) {
            return item.value && item.selected;
          }).map(function (item) { return item.value; }) : [select.value];
          if (keys.length) { view.multiple = keys.length > 1; update(keys); }
          draw();
        };
      }
      if (!slot.addonChoicesMounted) {
        slot.addonChoicesMounted = true;
        Array.prototype.forEach.call(buttons, function (button, i) {
          button.addEventListener('click', function (event) { event.stopPropagation(); slot.addonView.changeMode(i === 1); });
        });
        select.addEventListener('change', function () { slot.addonView.changeProducts(); });
        slot.addonSource.addEventListener('change', function () { slot.addonView.draw(); });
      }
      view.draw = draw;
      draw();
      if (!addonSources) addonSources = fetch('/api/admin/leadgen/dyn/l8/checkout-sources')
        .then(function (reply) { if (!reply.ok) throw new Error('Offer choices unavailable'); return reply.json(); })
        .catch(function () { addonSources = null; return null; });
      addonSources.then(function (data) { view.sources = data; view.failed = !data; draw(); });
    }

    adapter.populate = function (record, slot, ctx) {
      populate(record, slot, ctx);
      if (!ctx.covered || !slot.inspectorGroupDraft) return;
      if (ctx.controlId === checkoutSlot || ctx.controlId === addonSlot) showMessages(slot, ctx);
      if (ctx.controlId === checkoutSlot) showCheckoutParts(slot, ctx);
      if (ctx.controlId === addonSlot) { showAddonSource(slot, record); showAddons(slot, record, ctx); }
      if (slot.querySelector('#l9-show-payment')) { showSwitches(slot, ctx); modeChips(slot, record); }
    };
    adapter.collect = function (record, slot, ctx) {
      var editedFollow = ctx.controlId === addonSlot && slot.followsPayment && slot.checkoutInputs.delete(slot.addonSource);
      collect(record, slot, ctx);
      if (editedFollow) {
        writePath(record, 'props.source', { follow_payment: true });
        writePath(slot.checkoutDraft, 'props.source', { follow_payment: true });
        slot.checkoutPaths.add('props.source');
      }
      if (ctx.controlId === addonSlot && slot.addonView && slot.addonView.edited) {
        writePath(record, 'props.products', slot.addonView.keys);
        writePath(slot.checkoutDraft, 'props.products', slot.addonView.keys);
        slot.checkoutPaths.add('props.products');
        // Only props go through the checkout projection. Keep the inactive filter on the part.
        writePath(record, 'previousAddons', slot.previousAddons);
        writePath(slot.checkoutDraft, 'previousAddons', slot.previousAddons);
        slot.checkoutPaths.add('previousAddons');
      }
    };

    function tokenPicker(id, choices, field) {
      var input = field.querySelector('textarea[data-insp-input]');
      if (!input || !data.bindings[id] || data.bindings[id].kind !== 'scalar') return;
      if (field.closest('[data-builder-studio]') && field.hasAttribute('data-insp-values')) {
        input.studioTokens = choices;
        return;
      }
      var picker = field.appendChild(document.createElement('select'));
      picker.className = 'form-select';
      picker.setAttribute('aria-label', 'Insert a value in ' + input.getAttribute('aria-label'));
      var prompt = picker.appendChild(document.createElement('option'));
      prompt.value = '';
      prompt.textContent = '+ Insert a value';
      choices.forEach(function (choice) {
        var option = picker.appendChild(document.createElement('option'));
        option.value = choice.value;
        option.textContent = choice.label;
      });
      picker.addEventListener('change', function (event) {
        event.stopPropagation();
        if (!picker.value || input.disabled) return;
        var start = input.selectionStart, end = input.selectionEnd;
        if (typeof start === 'number' && typeof end === 'number') input.setRangeText(picker.value, start, end, 'end');
        else input.value += picker.value;
        picker.value = '';
        api.onInput(id);
        input.focus();
      });
    }
    whenThere(${jsonForScriptTag(content + "line-under-the-button-follows-the-picked-plan")}, function (field) { tokenPicker(${jsonForScriptTag(content + "line-under-the-button-follows-the-picked-plan")}, ${jsonForScriptTag(RENEWAL_LINE_TOKENS)}, field); });
    whenThere(${jsonForScriptTag(legal + "legal-line-above-pay")}, function (field) { tokenPicker(${jsonForScriptTag(legal + "legal-line-above-pay")}, [{ label: 'Site name', value: '{site name}' }], field); });

    var screens;
    function loadScreens() {
      if (!screens) screens = funnelQuote().then(function (id) {
        if (!id) return { screens: [] };
        return fetch('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(id))
          .then(function (reply) { if (!reply.ok) throw new Error('Screens unavailable'); return reply.json(); });
      })
        .then(function (body) { return body.screens.filter(function (screen) { return screen.popup === false; }); })
        .catch(function () { screens = null; return null; });
      return screens;
    }
    // Use the list collector for the addressed row. Only actual funnel screens are offered.
    var list = widgets.list, whereId = ${jsonForScriptTag(onScreens)};
    if (list && data.bindings[whereId]) {
      var popupScreens = [];
      api.rememberPopupScreens = function (screens) { popupScreens = screens; };
      var populateList = list.populate;
      list.populate = function (record, slot, ctx) {
        populateList(record, slot, ctx);
        if (ctx.controlId !== whereId || !slot.listDraft) return;
        var draft = slot.listDraft;
        slot.querySelector('[data-insp-list]').hidden = true;
        var host = slot.querySelector('[data-offer-screens]');
        if (!host) {
          host = slot.appendChild(document.createElement('div'));
          host.setAttribute('data-offer-screens', '');
          host.className = 'studio-segmented lg-insp-chips';
        }
        host.textContent = popupScreens.length ? '' : 'No screens in this funnel';
        function chip(key, name, kept) {
          var button = host.appendChild(document.createElement('button'));
          button.setAttribute('type', 'button');
          button.className = 'btn btn-sm btn-outline';
          button.textContent = name;
          if (kept) button.title = key;
          button.setAttribute('aria-pressed', String(draft.rows.indexOf(key) >= 0));
          button.addEventListener('click', function () {
            var index = draft.rows.indexOf(key);
            if (index < 0) draft.rows.push(key);
            else draft.rows.splice(index, 1);
            button.setAttribute('aria-pressed', String(index < 0));
            if (kept && index >= 0) host.removeChild(button);
            draft.edited = true;
            api.onInput(whereId);
          });
        }
        popupScreens.forEach(function (screen) { chip(screen.section_public_id, screen.name || 'Untitled screen'); });
        draft.rows.forEach(function (key) {
          if (!popupScreens.some(function (screen) { return screen.section_public_id === key; })) chip(key, 'Custom (kept)', true);
        });
      };
    }
    var goId = ${jsonForScriptTag(checkoutAction + "after-payment-go-to")};
    var field, select;
    if (!data.bindings[goId] || data.bindings[goId].kind !== 'scalar') return;
    function showScreens(record, choices, prompt) {
      select.setAttribute('data-entry-list', '');
      var stored = readPath(record, data.bindings[goId].path);
      select.textContent = '';
      // The destination is required once assigned. An old Checkout may still have no destination.
      option(select, '', prompt, !!stored);
      choices.forEach(function (screen) {
        option(select, screen.id, screen.name || screen.headline || 'Untitled screen');
      });
      if (stored && !choices.some(function (screen) { return screen.id === stored; })) {
        option(select, stored, 'Custom (kept)', true).setAttribute('data-insp-custom-kept', '');
      }
      select.value = stored || '';
      select.disabled = !choices.length;
    }
    api.on('populate', function () {
      // The page keeps a part's fields packed until its panel first opens, so they are looked up here.
      if (!select) {
        field = root.querySelector('[data-insp-control="' + goId + '"]');
        select = field && field.querySelector('select');
      }
      if (!select || panel !== field.closest('[data-insp-entry]') || !primary) return;
      var session = primary;
      var current = draftRecord(session);
      showScreens(current, [], 'Loading screens…');
      loadScreens().then(function (choices) {
        if (primary !== session || panel !== field.closest('[data-insp-entry]')) return;
        showScreens(draftRecord(session), choices || [], choices ? (choices.length ? 'Choose a screen' : 'No screens in this funnel') : 'Could not load screens');
      });
    });
  }());`;
}
