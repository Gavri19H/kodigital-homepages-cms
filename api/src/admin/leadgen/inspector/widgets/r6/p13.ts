// Inspector widgets of full-editor slice P13 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./p13-ids.ts, in that order.
//
// r6-p13: the Exit offer's addressed controls and the add-on screen pickers (binding config.use):
//   screen      – a Checkout path holding a screen public id (add-on After buying / After skipping).
//   fallback    – section dyn.vars_section.spans.*.fallback (K5b-38 on the pop-up headline's answer values).
//   label       – the claim / decline button's props.label in the open pop-up section.
//   list        – the claim button's props.dyn.button_action.list (price list).
//   decline-as  – the decline button's props.dyn.button_look.look (K9a-27: text_link; Button = no look).
//   does        – the claim button's then_screen / the decline button's action (close or go to a screen).
//   raw         – the pop-up rule row as JSON (View / Edit raw data…).
// The button uses edit the Studio's open content in place (studio.afterModelChange marks the section changed), so an
// untouched open writes nothing. It also registers the read-only rows "p13-addon-price-lines", "p13-addon-charges",
// "p13-payment-fails", "p13-exit-id" and "p13-exit-gaps".
// r6-p13-2: the paywall Checkout's summary_look.show_old_new / new_price (K9a-26 / K9a-24) for the Exit offer, read
// from and saved to the screens in the rule's "On screens" through the owner "quote-area:p13-paywall-checkout".
import { RESET_CAPTION, USE_CAPTION } from "../../../../../public/leadgen/dynamic/r6-m02/words";
import { SAVE_FETCH } from "../../../save-fetch";
import { savedDestinationScript } from "../../../dynamic/l2/popup-notes";
import { registerInspectorWidget } from "../../adapter";
import { IDS } from "./p13-ids";

const [WIDGET, PAYWALL_WIDGET] = IDS as [string, string];
export const PAYWALL_OWNER = "quote-area:p13-paywall-checkout";

const shared = String.raw`
  var p13Api = window.__LG_INSPECTOR__;
  var p13Sources = '/api/admin/leadgen/dyn/l8/checkout-sources';
  // An exit offer, or an ordinary pop-up that opens on leaving.
  function p13OnLeave(rule) {
    return !!rule && !!(rule.exit || (rule.trigger && ['leave', 'leave_pointer', 'back_press'].indexOf(rule.trigger.kind) !== -1));
  }
  function p13Clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
  function p13Json(url, init, send) {
    return (send || fetch)(url, Object.assign({ credentials: 'same-origin', headers: { 'Accept': 'application/json' } }, init || {}))
      .then(function (reply) {
        if (!reply.ok) throw new Error('HTTP ' + reply.status);
        return reply.json().then(function (body) { return { body: body, etag: reply.headers && reply.headers.get ? reply.headers.get('ETag') : null }; });
      });
  }
  function p13Section() { var studio = p13Api.studio; return studio && studio.state && studio.state(); }
  function p13Walk(nodes, visit) {
    (Array.isArray(nodes) ? nodes : []).forEach(function (node) {
      if (!node || typeof node !== 'object') return;
      visit(node);
      p13Walk(node.children, visit);
    });
  }
  function p13Action(node) { return node && node.props && node.props.dyn && node.props.dyn.button_action; }
  // walk's exit pop-ups: the claim is the ContinueButton applying a price list; the decline is the last other button.
  function p13Buttons() {
    var section = p13Section();
    var buttons = [];
    p13Walk(section && section.content && section.content.components, function (node) {
      if (node.type === 'ContinueButton') buttons.push(node);
    });
    var claim = buttons.find(function (node) { var a = p13Action(node); return a && a.do === 'price_list'; });
    var others = buttons.filter(function (node) { return node !== claim; });
    return { claim: claim, decline: others[others.length - 1] };
  }
  function p13Ensure(node, keys) {
    var at = node;
    keys.forEach(function (key) {
      if (!at[key] || typeof at[key] !== 'object' || Array.isArray(at[key])) at[key] = {};
      at = at[key];
    });
    return at;
  }
  function p13Changed() {
    var studio = p13Api.studio;
    if (studio && studio.afterModelChange) studio.afterModelChange();
  }
  function p13El(parent, tag, attrs, text) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { el.setAttribute(name, attrs[name]); });
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function p13Note(slot, text) {
    var note = slot.querySelector('[data-p13-note]') || p13El(slot, 'span', { 'class': 'form-help', 'role': 'status', 'data-p13-note': '' });
    note.textContent = text || '';
    note.hidden = !text;
  }
  function p13Option(select, value, label) {
    var option = p13El(select, 'option', {}, label);
    option.value = value;
    return option;
  }
  // The funnel's screens; on the Sections list, the screens of every funnel that uses this section (ruling C-9).
  var p13ScreenCache = Object.create(null);
  function p13Screens(quoteId) {
    var section = p13Section();
    // Brief step 26: on the Sections list the Exit offer view knows the funnel whose rule it opened (studio-records.ts
    // popupsQuote, C-9); its screens are the ones the claim / decline can go to.
    if (!quoteId && window.__LG_INSPECTOR__.popupsQuote) quoteId = window.__LG_INSPECTOR__.popupsQuote;
    var key = quoteId ? 'q' + quoteId : 's' + (section && section.public_id);
    if (p13ScreenCache[key]) return p13ScreenCache[key];
    var quotes = quoteId ? Promise.resolve([quoteId]) : !section || !section.public_id ? Promise.resolve([])
      : p13Json('/api/admin/leadgen/sections/' + encodeURIComponent(section.public_id) + '/usage').then(function (reply) {
        var ids = [];
        ((reply.body.usage && reply.body.usage.variants) || []).forEach(function (row) {
          if (row.quote_id != null && ids.indexOf(row.quote_id) === -1) ids.push(row.quote_id);
        });
        return ids;
      });
    var screens = quotes.then(function (ids) {
      return Promise.all(ids.map(function (id) {
        return p13Json('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(id)).then(function (reply) { return reply.body.screens || []; });
      }));
    }).then(function (lists) {
      var seen = Object.create(null), found = [];
      lists.forEach(function (list) { list.forEach(function (screen) {
        if (screen.popup || seen[screen.id]) return;
        seen[screen.id] = true;
        found.push(screen);
      }); });
      return found;
    });
    p13ScreenCache[key] = screens;
    screens.catch(function () { delete p13ScreenCache[key]; });
    return screens;
  }
  function p13ScreenLabel(screen) { return screen.name || screen.headline || screen.id; }
  function p13Caption(slot) {
    var field = slot.closest('[data-insp-control]');
    var label = field && field.querySelector('.form-label');
    return label ? label.textContent : '';
  }
`;

const script = String.raw`
${shared}
${savedDestinationScript}
  ${SAVE_FETCH}
  function p13KeepScreen(select, current, screens, label) {
    if (!current || (screens && screens.some(function (screen) { return screen.id === current; }))) return;
    var option = p13Option(select, current, label || 'Saved screen');
    if (screens) readSavedDestination(option, 'screen');
  }
  function p13Chips(slot, labels, onPick) {
    var group = p13El(slot, 'div', { 'class': 'studio-segmented lg-insp-chips', role: 'group', 'aria-label': p13Caption(slot) });
    labels.forEach(function (label) {
      var button = p13El(group, 'button', { type: 'button', 'data-insp-option': label, 'aria-pressed': 'false' }, label);
      button.type = 'button';
    });
    group.addEventListener('click', function (event) {
      var button = event.target.closest && event.target.closest('[data-insp-option]');
      if (!button || button.disabled || button.getAttribute('aria-pressed') === 'true') return;
      onPick(button.getAttribute('data-insp-option'));
    });
    return function press(label) {
      Array.prototype.forEach.call(group.querySelectorAll('[data-insp-option]'), function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
      });
    };
  }
  function p13Select(slot) { return p13El(slot, 'select', { 'class': 'form-select', 'data-entry-list': '', 'aria-label': p13Caption(slot) }); }
  function p13Input(slot) { return p13El(slot, 'input', { 'class': 'form-input', type: 'text', 'aria-label': p13Caption(slot) }); }
  var p13Uses = {
    // A switch that is on while its path is absent (today's behaviour); off stores false, on again removes it.
    'default-on': {
      mount: function (slot, ctx) {
        var toggle = p13El(slot, 'input', { type: 'checkbox', role: 'switch', 'aria-label': p13Caption(slot) });
        toggle.addEventListener('change', function () { onInput(ctx.controlId); });
        slot.p13 = { toggle: toggle };
      },
      populate: function (record, slot, ctx) {
        var stored = readPath(record, ctx.config.path);
        slot.p13.loaded = stored !== false;
        slot.p13.toggle.checked = slot.p13.loaded;
      },
      collect: function (scratch, slot, ctx) {
        var on = slot.p13.toggle.checked;
        if (on === slot.p13.loaded) return;
        writePath(scratch, ctx.config.path, on ? undefined : false);
      }
    },
    screen: {
      mount: function (slot, ctx) {
        var select = p13Select(slot);
        select.addEventListener('change', function () { onInput(ctx.controlId); });
        slot.p13 = { select: select };
      },
      populate: function (record, slot, ctx) {
        var view = slot.p13, select = view.select;
        var stored = readPath(record, ctx.config.path);
        view.loaded = typeof stored === 'string' ? stored : '';
        select.textContent = '';
        p13Option(select, '', 'The next screen');
        p13KeepScreen(select, view.loaded);
        select.value = view.loaded;
        p13Note(slot, 'Loading screens…');
        var revision = view.revision = (view.revision || 0) + 1;
        p13Screens(ctx.quoteId).then(function (screens) {
          if (revision !== view.revision) return;
          var current = select.value;
          select.textContent = '';
          p13Option(select, '', 'The next screen');
          screens.forEach(function (screen) { p13Option(select, screen.id, 'Go to: ' + p13ScreenLabel(screen)); });
          p13KeepScreen(select, current, screens, 'Saved screen (not in this funnel)');
          select.value = current;
          p13Note(slot, screens.length ? '' : 'No screens found. Open the section from a funnel that uses it.');
        }, function () { if (revision === view.revision) p13Note(slot, 'Could not load the screens.'); });
      },
      collect: function (scratch, slot, ctx) {
        var value = slot.p13.select.value;
        if (value === slot.p13.loaded) return;
        writePath(scratch, ctx.config.path, value || undefined);
      }
    },
    fallback: {
      mount: function (slot) {
        var input = p13Input(slot);
        input.maxLength = 60;
        slot.p13 = { input: input };
      },
      populate: function (record, slot) {
        var spans = readPath(record, 'dyn.vars_section.spans');
        var names = spans && typeof spans === 'object' ? Object.keys(spans) : [];
        var shown = '';
        names.forEach(function (name) { if (!shown && spans[name] && typeof spans[name].fallback === 'string') shown = spans[name].fallback; });
        slot.p13.loaded = shown;
        slot.p13.input.value = shown;
        slot.p13.input.disabled = !names.length;
        p13Note(slot, names.length ? '' : 'First add a value to the headline.');
      },
      collect: function (scratch, slot) {
        var typed = slot.p13.input.value.trim();
        if (typed === slot.p13.loaded) return;
        var vars = readPath(scratch, 'dyn.vars_section');
        if (!vars || !vars.spans || typeof vars.spans !== 'object') return;
        var next = p13Clone(vars);
        Object.keys(next.spans).forEach(function (name) {
          if (typed) next.spans[name].fallback = typed;
          else delete next.spans[name].fallback;
        });
        writePath(scratch, 'dyn.vars_section', next);
      }
    },
    label: {
      mount: function (slot, ctx) {
        var input = p13Input(slot);
        slot.p13 = { input: input };
        input.addEventListener('change', function () {
          var node = p13Buttons()[ctx.config.target];
          if (!node || input.value === slot.p13.loaded) return;
          p13Ensure(node, ['props']).label = input.value;
          slot.p13.loaded = input.value;
          p13Changed();
        });
      },
      populate: function (record, slot, ctx) {
        var node = p13Buttons()[ctx.config.target];
        var label = node && node.props && typeof node.props.label === 'string' ? node.props.label : '';
        slot.p13.loaded = label;
        slot.p13.input.value = label;
        slot.p13.input.disabled = !node;
        p13Note(slot, node ? '' : ctx.config.target === 'claim' ? 'Add a button that applies a price list to this pop-up.' : 'Add a second button to this pop-up.');
      },
      collect: function () {}
    },
    list: {
      mount: function (slot) {
        var select = p13Select(slot);
        slot.p13 = { select: select };
        select.addEventListener('change', function () {
          var node = p13Buttons().claim;
          if (!node || !select.value || p13Action(node).list === select.value) return;
          p13Action(node).list = select.value;
          p13Changed();
          p13Repaint('p13-exit-gaps');
        });
      },
      populate: function (record, slot) {
        var view = slot.p13, node = p13Buttons().claim, action = p13Action(node);
        var current = action && typeof action.list === 'string' ? action.list : '';
        view.select.textContent = '';
        if (current) p13Option(view.select, current, current);
        view.select.value = current;
        view.select.disabled = !node;
        if (!node) return p13Note(slot, 'Add a button that applies a price list to this pop-up.');
        p13Json(p13Sources).then(function (reply) {
          var seen = Object.create(null), lists = [];
          (reply.body.offers || []).forEach(function (offer) {
            (offer.price_lists || []).forEach(function (list) {
              if (seen[list.key] || list.kind !== 'extra') return;
              seen[list.key] = true;
              lists.push(list);
            });
          });
          view.select.textContent = '';
          lists.forEach(function (list) { p13Option(view.select, list.key, list.name); });
          if (current && !seen[current]) p13Option(view.select, current, current + ' (not found)');
          view.select.value = current;
          p13Note(slot, lists.length ? '' : 'No price lists found — add an extra price list to the product offer first.');
        }, function () { p13Note(slot, 'Could not load the price lists.'); });
      },
      collect: function () {}
    },
    'decline-as': {
      mount: function (slot) {
        slot.p13 = {};
        slot.p13.press = p13Chips(slot, ['Text link', 'Button'], function (label) {
          var node = p13Buttons().decline;
          if (!node) return;
          if (label === 'Text link') p13Ensure(node, ['props', 'dyn', 'button_look']).look = 'text_link';
          else if (node.props && node.props.dyn && node.props.dyn.button_look) {
            delete node.props.dyn.button_look.look;
            if (!Object.keys(node.props.dyn.button_look).length) delete node.props.dyn.button_look;
            if (!Object.keys(node.props.dyn).length) delete node.props.dyn;
          }
          slot.p13.press(label);
          p13Changed();
        });
      },
      populate: function (record, slot) {
        var node = p13Buttons().decline;
        var look = node && node.props && node.props.dyn && node.props.dyn.button_look && node.props.dyn.button_look.look;
        slot.p13.press(look === 'text_link' ? 'Text link' : 'Button');
        p13Note(slot, node ? '' : 'Add a second button to this pop-up.');
      },
      collect: function () {}
    },
    does: {
      mount: function (slot, ctx) {
        var select = p13Select(slot);
        slot.p13 = { select: select };
        select.addEventListener('change', function () {
          var node = p13Buttons()[ctx.config.target];
          if (!node) return;
          var screen = select.value;
          if (ctx.config.target === 'claim') {
            var picked = select.selectedOptions?.[0];
            if (picked?.title) select.title = picked.title;
            // FULL-U4 (sweep B5): the claim goes on to ONE next step — a screen or a pop-up (l4/button-action.ts
            // then_popup: "Choose either a screen to go to or a pop-up to open next."). Picking a screen replaces the
            // saved next pop-up; picking the saved pop-up's row keeps it; "stay" drops both.
            var action = p13Action(node);
            if (screen.indexOf('popup:') === 0) { action.then_popup = screen.slice(6); delete action.then_screen; }
            else if (screen) { action.then_screen = screen; delete action.then_popup; }
            else { delete action.then_screen; delete action.then_popup; }
          } else {
            p13Ensure(node, ['props', 'dyn']).button_action = screen ? { do: 'go_to', screen: screen } : { do: 'popup_close' };
          }
          p13Changed();
        });
      },
      populate: function (record, slot, ctx) {
        var view = slot.p13, claim = ctx.config.target === 'claim';
        var node = p13Buttons()[ctx.config.target], action = p13Action(node) || {};
        var listName = claim && typeof action.list === 'string' ? action.list : '';
        var stay = claim ? 'Apply "' + listName + '" prices, close, stay on the paywall' : 'Close, keep today’s prices';
        // FULL-U4 (sweep B5): a claim that opens a pop-up next (WF P3: then_popup = the checkout sheet) shows that as its
        // choice, not as "stay on the paywall".
        var nextPopup = claim && typeof action.then_popup === 'string' && action.then_popup ? action.then_popup : '';
        var current = claim ? (action.then_screen || (nextPopup ? 'popup:' + nextPopup : '')) : (action.do === 'go_to' ? action.screen || '' : '');
        var names = {};
        function label(text) { return names[listName] ? text.split('"' + listName + '"').join('"' + names[listName] + '"') : text; }
        var screensShown;
        function fill(screens) {
          screensShown = screens;
          view.select.textContent = '';
          function destination(value, full, short) {
            var compact = claim && slot.closest('[data-builder-studio]');
            var option = p13Option(view.select, value, compact ? short : full);
            if (compact) {
              option.title = full;
              if (value === current) view.select.title = full;
            }
          }
          destination('', label(stay), 'Apply price, close');
          if (nextPopup) destination('popup:' + nextPopup, label('Apply "' + listName + '" prices, close, open the next pop-up'), 'Apply price, next pop-up');
          (screens || []).forEach(function (screen) {
            var name = p13ScreenLabel(screen);
            destination(screen.id, label(claim ? 'Apply "' + listName + '" prices, close, go to: ' : 'Go to: ') + name, 'Apply price, go to: ' + name);
          });
          if (!nextPopup || current !== 'popup:' + nextPopup) p13KeepScreen(view.select, current, screens);
          view.select.value = current;
        }
        fill();
        view.select.disabled = !node;
        if (!node) return p13Note(slot, claim ? 'Add a button that applies a price list to this pop-up.' : 'Add a second button to this pop-up.');
        p13Note(slot, !claim && action.do && action.do !== 'popup_close' && action.do !== 'go_to'
          ? 'This button does something else now; picking a choice replaces it.' : '');
        p13Screens(ctx.quoteId).then(fill, function () { p13Note(slot, 'Could not load the screens.'); });
        if (claim && listName) p13Json(p13Sources).then(function (reply) {
          (reply.body.offers || []).forEach(function (offer) {
            (offer.price_lists || []).forEach(function (list) { if (list.key === listName) names[listName] = list.name; });
          });
          fill(screensShown);
        }, function () {});
      },
      collect: function () {}
    },
    nudge: {
      mount: function (slot, ctx) {
        var view = slot.p13 = { x: 0, y: 0 };
        var moves = { '← 4 px': [-4, 0], '→ 4 px': [4, 0], '↑ 4 px': [0, -4], '↓ 4 px': [0, 4] };
        ['← 4 px', '→ 4 px', '↑ 4 px', '↓ 4 px', 'Reset'].forEach(function (label) {
          var button = p13El(slot, 'button', { type: 'button', 'class': 'btn btn-sm btn-outline', 'data-insp-option': label }, label);
          button.addEventListener('click', function () {
            view.edited = true;
            var move = moves[label];
            var clamp = function (n) { return Math.max(-48, Math.min(48, n)); };
            view.x = move ? clamp(view.x + move[0]) : 0;
            view.y = move ? clamp(view.y + move[1]) : 0;
            p13Note(slot, window.__LG_INSPECTOR__.positionText(view, true));
            onInput(ctx.controlId);
          });
        });
      },
      populate: function (record, slot) {
        var stored = readPath(record, 'dyn.exit_offer.nudge');
        var fallback = stored === undefined;
        if (fallback) stored = readPath(record, 'dyn.popup_part.nudge');
        var view = slot.p13;
        view.loaded = window.__LG_INSPECTOR__.positionOf(stored, 4, fallback);
        view.edited = false;
        view.x = view.loaded.x; view.y = view.loaded.y;
        p13Note(slot, window.__LG_INSPECTOR__.positionText(view.loaded, true));
      },
      collect: function (scratch, slot) {
        var view = slot.p13;
        if (!view.edited) return;
        writePath(scratch, 'dyn.exit_offer.nudge', view.x || view.y ? { x: view.x, y: view.y } : undefined);
        writePath(scratch, 'dyn.popup_part.nudge', undefined);
      }
    },
    'funnel-look': {
      mount: function (slot, ctx) {
        var view = slot.p13 = {};
        function wait(kind) {
          view.pending = kind;
          p13Note(slot, kind === 'all' ? 'Saving puts this ' + view.what + ' on ' + view.others + '.'
            : kind ? 'This exit offer goes back to the theme’s pop-up frame and colour when you save.' : '');
          onInput(ctx.controlId);
        }
        [['${USE_CAPTION}', 'all'], ['${RESET_CAPTION}', 'reset']].forEach(function (pair) {
          var button = p13El(slot, 'button', { type: 'button', 'class': 'btn btn-sm btn-outline', 'data-insp-option': pair[0] }, pair[0]);
          button.addEventListener('click', function () {
            if (pair[1] === 'all') {
              // This press takes the place of a Reset that is not saved yet: the look counts as it was before it.
              var waiting = view.pending;
              if (waiting) wait(undefined);
              // The rule as it stands now: an edit that is not saved yet, else the stored one.
              var edited = p13Api.collectOwners().filter(function (item) { return item.owner === 'quote-area:popups'; })[0];
              var rules = edited ? edited.record.rules : view.rules, rule = rules && rules[ctx.row];
              if (!rule || (rule.shape === undefined && rule.panel === undefined)) return p13Note(slot, 'Pick a shape or panel colour first.');
              // Ordinary pop-ups that open on leaving change too, so the question says how many.
              var count = rules.filter(function (item, index) { return index !== ctx.row && p13OnLeave(item); }).length;
              if (!count) return waiting ? wait(waiting) : p13Note(slot, 'No other pop-up opens when someone leaves.');
              view.what = [rule.shape !== undefined && 'shape', rule.panel !== undefined && 'panel colour'].filter(Boolean).join(' and ');
              view.others = (count === 1 ? 'the other pop-up that opens' : 'the ' + count + ' other pop-ups that open') + ' when someone leaves';
              return window.__studio.messages.confirmStep({ title: 'Use this look on exit?', body: count + (count === 1 ? ' other exit pop-up loses its ' : ' other exit pop-ups lose their ') + view.what + '.', confirm: 'Use look', cancel: 'Cancel' }).then(function (yes) {
                if (yes) wait(pair[1]);
                else if (waiting) wait(waiting);
              });
            }
            wait(pair[1]);
          });
        });
      },
      populate: function (record, slot, ctx) {
        // studio-records.ts hides this row for parts without a funnel default of their own; this widget draws it.
        var row = slot.closest('[data-insp-control]');
        if (row) row.hidden = false;
        slot.p13.pending = undefined; p13Note(slot, '');
        slot.p13.rules = record && record.rules;
      },
      collect: function (scratch, slot, ctx) {
        var pending = slot.p13.pending, rules = scratch.rules, row = rules && rules[ctx.row];
        if (!pending || !row) return;
        var next = p13Clone(rules), look = { shape: row.shape, panel: row.panel };
        next.forEach(function (rule, index) {
          if (index !== ctx.row && (pending === 'reset' || !p13OnLeave(rule))) return;
          ['shape', 'panel'].forEach(function (key) {
            if (pending === 'reset') delete rule[key];
            else if (look[key] !== undefined) rule[key] = look[key];
          });
        });
        if (JSON.stringify(next) !== JSON.stringify(rules)) scratch.rules = next;
      }
    },
    raw: {
      mount: function (slot, ctx) {
        var view = slot.p13 = {};
        var show = p13El(slot, 'button', { type: 'button', 'class': 'btn btn-sm btn-outline', 'data-p13-raw-view': '' }, 'View');
        var edit = p13El(slot, 'button', { type: 'button', 'class': 'btn btn-sm btn-outline', 'data-p13-raw-edit': '' }, 'Edit raw data…');
        var preview = p13El(slot, 'pre', { 'data-p13-raw-preview': '' });
        var editor = p13El(slot, 'textarea', { 'class': 'form-input', rows: '10', 'aria-label': 'Raw part data', 'data-p13-raw-editor': '' });
        var apply = p13El(slot, 'button', { type: 'button', 'class': 'btn btn-sm', 'data-p13-raw-apply': '' }, 'Apply');
        preview.hidden = editor.hidden = apply.hidden = true;
        show.addEventListener('click', function () {
          preview.textContent = JSON.stringify(view.edited || view.rule, null, 2);
          preview.hidden = !preview.hidden;
        });
        edit.addEventListener('click', function () {
          return window.__studio.messages.confirmStep({ title: 'Edit raw data?',
            body: 'It can break this pop-up. Save checks it.', confirm: 'Edit', cancel: 'Cancel' }).then(function (yes) {
            if (!yes) { return; }
            editor.value = JSON.stringify(view.edited || view.rule, null, 2);
            editor.hidden = apply.hidden = false;
          });
        });
        apply.addEventListener('click', function () {
          var parsed;
          try { parsed = JSON.parse(editor.value); } catch (error) { return p13Note(slot, 'Raw part data must be valid JSON.'); }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return p13Note(slot, 'Raw part data must be a JSON object.');
          if (parsed.id !== view.rule.id || parsed.popup !== view.rule.popup) return p13Note(slot, 'The rule ID and its pop-up cannot be changed here.');
          view.edited = parsed;
          p13Note(slot, 'Applied. Save to keep it.');
          onInput(ctx.controlId);
        });
      },
      populate: function (record, slot, ctx) {
        var rules = record && Array.isArray(record.rules) ? record.rules : [];
        slot.p13.rule = p13Clone(rules[ctx.row]) || {};
        slot.p13.edited = undefined;
        p13Note(slot, '');
      },
      collect: function (scratch, slot, ctx) {
        var edited = slot.p13.edited;
        if (!edited || !Array.isArray(scratch.rules) || !scratch.rules[ctx.row]) return;
        if (JSON.stringify(scratch.rules[ctx.row]) === JSON.stringify(edited)) return;
        var rules = p13Clone(scratch.rules);
        rules[ctx.row] = p13Clone(edited);
        scratch.rules = rules;
      }
    }
  };
  widget(${JSON.stringify(WIDGET)}, {
    mount: function (slot, ctx) {
      slot.textContent = '';
      var use = p13Uses[ctx.config && ctx.config.use];
      if (use) use.mount(slot, ctx);
    },
    populate: function (record, slot, ctx) {
      var use = p13Uses[ctx.config && ctx.config.use];
      if (use && slot.p13) use.populate(record, slot, ctx);
    },
    collect: function (scratch, slot, ctx) {
      var use = p13Uses[ctx.config && ctx.config.use];
      if (use && slot.p13) use.collect(scratch, slot, ctx);
    }
  });

  // Read-only rows.
  function p13Rule(record, ctx) {
    var rules = record && Array.isArray(record.rules) ? record.rules : [];
    return rules[ctx && ctx.row];
  }
  var p13Offers = Object.create(null);
  function p13Offer(id) {
    if (!p13Offers[id]) {
      p13Offers[id] = p13Json('/api/admin/leadgen/dyn/l8/offers/' + encodeURIComponent(id), null, saveFetch).then(function (reply) { return reply.body; });
      p13Offers[id].catch(function () { delete p13Offers[id]; });
    }
    return p13Offers[id];
  }
  function p13Money(cents, offer) {
    if (typeof cents !== 'number') return '—';
    var code = (offer && typeof offer.currency === 'string' && offer.currency) || 'USD';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(cents / 100); }
    catch (error) { return (cents / 100).toFixed(2); }
  }
  function p13ScreenGaps(where, offers, list) {
    var auctions = new Set(), members = new Set();
    return Promise.all(where.map(function (id) {
      return p13Json('/api/admin/leadgen/sections/' + encodeURIComponent(id)).then(function (reply) {
        var content = reply.body.content_json;
        p13Walk(content && content.components, function (node) {
          var props = node.props;
          if (node.type === 'Checkout' && props && props.mode !== 'one_tap' && props.source && props.source.auction) {
            auctions.add(props.source.auction);
          }
        });
      });
    })).then(function () {
      return Promise.all(Array.from(auctions).map(function (id) {
        return p13Json('/api/admin/leadgen/dyn/l8/auctions/' + encodeURIComponent(id) + '/members').then(function (reply) {
          reply.body.members.forEach(function (member) {
            if (member.share > 0) members.add(member.offer);
          });
        });
      }));
    }).then(function () {
      var name, missing = [];
      offers.forEach(function (offer) {
        var match = (offer.price_lists || []).find(function (item) { return item.kind === 'extra' && item.key === list; });
        if (match) name = name || match.name;
        else if (members.has(offer.id)) missing.push(offer);
      });
      return missing.map(function (offer) {
        return [offer.name, 'Claim would change nothing · Add "' + (name || list) + '" to that offer ›'];
      });
    });
  }
  function p13OfferGaps(offers, list) {
    var matches = offers.filter(function (offer) {
      return (offer.price_lists || []).some(function (item) { return item.key === list; });
    });
    return Promise.all(matches.map(function (offer) { return p13Offer(offer.id); })).then(function (docs) {
      var seen = Object.create(null), rows = [];
      docs.forEach(function (doc) {
        (doc.split || []).forEach(function (split) {
          (split.gaps || []).forEach(function (gap) {
            if (gap.list_key !== list) return;
            (gap.missing || []).forEach(function (offer) {
              if (seen[offer.offer]) return;
              seen[offer.offer] = true;
              rows.push([offer.name, 'Claim would change nothing · Add "' + gap.list_name + '" to that offer ›']);
            });
          });
        });
      });
      return rows;
    });
  }
  var p13Rows = Object.create(null);
  function p13Repaint(describe) {
    var provider = p13Providers[describe];
    if (describe.indexOf('p13-addon-') !== 0) return readonly(describe, provider);
    p13Api.partRows(describe, function (field, record) {
      var rows = provider(record).rows;
      if (describe === 'p13-addon-charges') {
        var kinds = Array.from(new Set(rows.map(function (row) { return row[1] || row[0]; })));
        rows = kinds.length === 1 ? [['Billing', kinds[0]]] : rows;
      }
      p13DrawRows(field, rows);
    });
  }
  function p13OfferRows(describe, record, build) {
    var source = record && record.props && record.props.source;
    if (!source) return { rows: [['Pick an offer first']] };
    if (source.auction) return { rows: [['Set by the auction']] };
    if (source.follow_payment) return { rows: [['From the paid offer']] };
    if (!source.offer) return { rows: [['Pick an offer first']] };
    var key = describe + ':' + source.offer + ':' + JSON.stringify(record.props.products || null);
    if (p13Rows[key]) return p13Rows[key];
    p13Rows[key] = { rows: [['Loading…']] };
    p13Offer(source.offer).then(function (offer) {
      p13Rows[key] = { rows: build(offer, record) };
      p13Repaint(describe);
    }, function () {
      p13Rows[key] = { rows: [['Offer not loaded']] };
      p13Repaint(describe);
    });
    return p13Rows[key];
  }
  // Checkout: Payment methods and If payment fails, one line each. An answer is kept under its offer's id and the rows
  // are always drawn for the offer picked now, so a late answer of another offer never shows.
  var p13Wallets = Object.create(null), p13Lost = Object.create(null), p13Asked = Object.create(null);
  // The part and offer drawn last, and the offer whose Try again was pressed by keyboard.
  var p13Last = '', p13Again = '';
  function p13Pick(record, id) {
    var pick = id ? (record.question_id || '') + ' ' + id : '';
    if (pick === p13Last) return;
    // Another pick: an earlier failure is forgotten, so the offer is asked anew. The same pick redrawn keeps it.
    p13Last = pick;
    delete p13Wallets[id];
    p13Again = '';
    delete p13Lost[id];
  }
  function p13Ask(id) {
    if (p13Asked[id]) return;
    p13Asked[id] = true;
    delete p13Lost[id];
    p13Offer(id).then(function (offer) {
      if (!offer || !offer.settings || !offer.settings.wallets) {
        delete p13Offers[id];
        throw new Error('No payment methods');
      }
      p13Wallets[id] = offer;
    }).catch(function () { p13Lost[id] = true; }).then(function () {
      delete p13Asked[id];
      p13DrawPayment();
    });
  }
  function p13PaymentRows(record) {
    var source = record && record.props && record.props.source || {};
    var id = source.auction || source.follow_payment ? '' : source.offer;
    p13Pick(record, id);
    var offer = p13Wallets[id];
    if (source.auction) return [['Set by the auction']];
    if (source.follow_payment) return [['The offer just paid']];
    if (!id) return [['No offer yet']];
    if (p13Lost[id]) return [['Offer not loaded', null, id]];
    if (!offer) {
      p13Ask(id);
      return [['Loading…']];
    }
    var wallets = offer.settings.wallets;
    return [['Card', 'Always'], ['Apple Pay', wallets.apple_pay ? 'On' : 'Off'], ['Google Pay', wallets.google_pay ? 'On' : 'Off'],
      ['PayPal', wallets.paypal ? 'On · check Stripe' : 'Off'], ['PayPro', offer.provider === 'paypro' ? 'Own checkout' : 'Not this offer'],
      ['Layout', wallets.layout === 'choice' ? 'As a choice' : 'Shown together']];
  }
  function p13DrawRows(field, rows) {
    var list = field.querySelector('[data-part-rows]'), drawn = JSON.stringify(rows);
    field.hidden = !rows.length;
    if (!list) {
      list = document.createElement('ul');
      list.setAttribute('data-part-rows', '');
      list.setAttribute('role', 'status');
      field.appendChild(list);
    }
    // The same rows stay as they are: a redraw never takes a button from under the pointer.
    if (list.p13Drawn === drawn) return;
    list.p13Drawn = drawn;
    var focusFirst = p13Again && rows[0] && rows[0][0] === 'Card';
    list.textContent = '';
    rows.forEach(function (cells) {
      var row = document.createElement('li');
      cells.slice(0, 2).forEach(function (text) {
        if (!text) return;
        var cell = document.createElement('span');
        cell.textContent = text;
        cell.title = text;
        row.appendChild(cell);
      });
      if (cells[2]) {
        var again = document.createElement('button');
        again.type = 'button';
        again.textContent = 'Try again';
        again.addEventListener('click', function () {
          p13Again = document.activeElement === again ? cells[2] : '';
          p13Ask(cells[2]);
          p13DrawPayment();
        });
        row.setAttribute('data-lost', '');
        row.appendChild(again);
      }
      list.appendChild(row);
      if (focusFirst && row === list.firstElementChild) {
        p13Again = '';
        row.tabIndex = -1;
        if (document.activeElement === document.body) row.focus();
      }
      if (again && p13Again === cells[2]) {
        p13Again = '';
        // Failed again: back to the button, unless the person went on to another field meanwhile.
        if (!document.activeElement || document.activeElement === document.body) again.focus();
      }
    });
  }
  function p13DrawPayment() {
    p13Api.partRows('Payment methods from the offer', function (field, record) {
      p13DrawRows(field, p13PaymentRows(record).filter(function (cells) { return cells[0] !== 'Layout'; }));
    });
    p13Api.partRows('Payment methods layout', function (field, record) {
      p13DrawRows(field, p13PaymentRows(record).filter(function (cells) { return cells[0] === 'Layout'; }));
    });
  }
  p13DrawPayment();
  // A part without these rows was picked: coming back is another pick.
  p13Api.on('populate', function () {
    if (!document.querySelector('[data-insp-entry]:not([hidden]) [data-part-rows]')) p13Pick(null, '');
  });
  p13Api.partRows('p13-payment-fails', function (field) { p13DrawRows(field, [['If payment fails', 'Stays, shows why']]); });
  function p13Addons(offer, record) {
    var products = (offer.products || []).filter(function (product) { return product.addon; });
    var picked = record.props && Array.isArray(record.props.products) ? record.props.products : null;
    return picked ? products.filter(function (product) { return picked.indexOf(product.key) !== -1; }) : products;
  }
  var p13Providers = {
    'p13-exit-id': function (record, ctx) { var rule = p13Rule(record, ctx); return rule ? rule.id : ''; },
    'p13-addon-price-lines': function (record) {
      return p13OfferRows('p13-addon-price-lines', record, function (offer, part) {
        var rows = p13Addons(offer, part).map(function (product) {
          var regular = product.regular_cents, first = product.first_cents;
          var now = first != null ? first : regular;
          return [product.name || product.key, now !== regular ? p13Money(regular, offer) + ' → ' + p13Money(now, offer) : p13Money(now, offer)];
        });
        return rows.length ? rows : [['This offer has no add-on products.']];
      });
    },
    'p13-addon-charges': function (record) {
      return p13OfferRows('p13-addon-charges', record, function (offer, part) {
        var rows = p13Addons(offer, part).map(function (product) {
          return [product.name || product.key, product.kind === 'subscription' ? 'Subscription' : 'One payment'];
        });
        return rows.length ? rows : [['This offer has no add-on products.']];
      });
    },
    'p13-exit-gaps': function (record, ctx) {
      var action = p13Action(p13Buttons().claim);
      var list = action && action.list;
      if (!list) return { rows: [['The claim button applies no price list.']] };
      var rule = p13Rule(record, ctx);
      var where = rule && Array.isArray(rule.where) ? rule.where : [];
      var key = 'gaps:' + JSON.stringify([where, list]);
      if (p13Rows[key]) return p13Rows[key];
      p13Rows[key] = { rows: [['Checking the split…']] };
      p13Json(p13Sources).then(function (reply) {
        var offers = reply.body.offers || [];
        return where.length ? p13ScreenGaps(where, offers, list) : p13OfferGaps(offers, list);
      }).then(function (rows) {
        p13Rows[key] = { rows: rows.length ? rows : [['Every offer in the split has this price list.']] };
        p13Repaint('p13-exit-gaps');
      }, function () {
        p13Rows[key] = { rows: [['The split could not be checked.']] };
        p13Repaint('p13-exit-gaps');
      });
      return p13Rows[key];
    }
  };
  Object.keys(p13Providers).forEach(p13Repaint);
`;

// r6-p13-2: the paywall Checkout of the open Exit offer, as its own record owner.
const paywallScript = String.raw`
${shared}
  var p13Paywall = { loaded: null, pending: null, key: null };
  function p13PaywallRule() {
    var section = p13Section();
    var popups = providers['quote-area:popups'];
    var record = popups && popups.record;
    if (!section || !record || !Array.isArray(record.rules)) return null;
    // Brief step 26: the OPEN rule row (the Exit offer view's row), then the first rule of this pop-up.
    var open = typeof activeRow === 'number' ? record.rules[activeRow] : null;
    if (open && open.popup === section.public_id) return open;
    return record.rules.find(function (rule) { return rule && rule.popup === section.public_id; }) || null;
  }
  function p13FindCheckouts(content) {
    var found = [];
    p13Walk(content && content.components, function (node) {
      if (node.type === 'Checkout' && !(node.props && node.props.mode === 'one_tap')) found.push(node);
    });
    return found;
  }
  var p13PaywallProvider = {
    label: 'Paywall checkout',
    why: 'Pick the paywall in “On screens” first.',
    read: function () {
      var rule = p13PaywallRule();
      var where = rule && Array.isArray(rule.where) ? rule.where : [];
      var key = JSON.stringify(where);
      if (p13Paywall.key === key && p13Paywall.loaded) return p13Paywall.loaded.record;
      if (p13Paywall.key === key && p13Paywall.pending) return p13Paywall.pending;
      p13Paywall.key = key;
      p13Paywall.loaded = null;
      if (!where.length) return null;
      p13Paywall.pending = Promise.all(where.map(function (id) {
        return p13Json('/api/admin/leadgen/sections/' + encodeURIComponent(id)).then(function (reply) {
          return { id: id, etag: reply.etag, content: reply.body.content_json };
        });
      })).then(function (screens) {
        p13Paywall.pending = null;
        screens = screens.filter(function (screen) { return p13FindCheckouts(screen.content).length; });
        if (!screens.length) {
          p13PaywallProvider.why = 'No Checkout on the screens this pop-up opens on.';
          return null;
        }
        var first = p13FindCheckouts(screens[0].content)[0];
        var record = {};
        if (first.props && first.props.summary_look) record.summary_look = p13Clone(first.props.summary_look);
        p13Paywall.loaded = { screens: screens, record: record };
        return record;
      }, function (error) { p13Paywall.pending = null; throw error; });
      return p13Paywall.pending;
    },
    write: function (record, paths) {
      if (!paths.length || !p13Paywall.loaded) return;
      var saves = p13Paywall.loaded.screens.map(function (screen) {
        var content = p13Clone(screen.content);
        p13FindCheckouts(content).forEach(function (node) {
          paths.forEach(function (path) {
            var field = path.split('.')[1];
            var value = record.summary_look && record.summary_look[field];
            if (value === undefined) {
              if (node.props && node.props.summary_look) {
                delete node.props.summary_look[field];
                if (!Object.keys(node.props.summary_look).length) delete node.props.summary_look;
              }
            } else p13Ensure(node, ['props', 'summary_look'])[field] = value;
          });
        });
        if (JSON.stringify(content) === JSON.stringify(screen.content)) return null;
        var headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
        if (screen.etag) headers['If-Match'] = screen.etag;
        return p13Json('/api/admin/leadgen/sections/' + encodeURIComponent(screen.id), {
          method: 'PATCH', headers: headers, body: JSON.stringify({ content_json: JSON.stringify(content) })
        }).then(function (reply) {
          screen.content = content;
          screen.etag = reply.etag || null;
        });
      });
      return Promise.all(saves).then(function () { p13Paywall.loaded.record = p13Clone(record); });
    }
  };
  records(${JSON.stringify(PAYWALL_OWNER)}, p13PaywallProvider);
  var p13NewPrice = 'part-exit-offer/animation/new-price';
  var p13CountDown = 'Count down from the old price';
  widget(${JSON.stringify(PAYWALL_WIDGET)}, {
    mount: function (slot, ctx) {
      slot.textContent = '';
      var toggle = p13El(slot, 'input', { type: 'checkbox', role: 'switch', 'aria-label': p13Caption(slot), 'data-p13-old-new': '' });
      toggle.addEventListener('change', function () { onInput(ctx.controlId); });
      var priceRow = ctx.covered[p13NewPrice];
      var view = slot.p13 = { toggle: toggle, priceRow: priceRow };
      if (priceRow) priceRow.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-insp-option]');
        if (!button || button.disabled) return;
        event.stopPropagation();
        Array.prototype.forEach.call(priceRow.querySelectorAll('[data-insp-option]'), function (item) {
          item.setAttribute('aria-pressed', String(item === button));
        });
        view.priceTouched = true;
        onInput(ctx.controlId);
      }, true);
    },
    populate: function (record, slot) {
      var view = slot.p13, look = (record && record.summary_look) || {};
      view.oldNew = look.show_old_new;
      view.newPrice = look.new_price;
      view.toggle.checked = look.show_old_new === true;
      view.priceTouched = false;
      if (view.priceRow) Array.prototype.forEach.call(view.priceRow.querySelectorAll('[data-insp-option]'), function (item) {
        var shown = look.new_price === 'count_down_old_price' ? p13CountDown : 'Show at once';
        item.setAttribute('aria-pressed', String(item.getAttribute('data-insp-option') === shown));
      });
    },
    collect: function (scratch, slot) {
      var view = slot.p13;
      if (view.toggle.checked !== (view.oldNew === true)) writePath(scratch, 'summary_look.show_old_new', view.toggle.checked);
      if (!view.priceTouched || !view.priceRow) return;
      var pressed = view.priceRow.querySelector('[data-insp-option][aria-pressed="true"]');
      var picked = pressed && pressed.getAttribute('data-insp-option') === p13CountDown ? 'count_down_old_price' : 'at_once';
      // Show at once is today's behaviour: an absent value stays absent.
      if (picked === (view.newPrice || 'at_once')) return;
      writePath(scratch, 'summary_look.new_price', picked === 'at_once' ? undefined : picked);
    }
  });
`;

registerInspectorWidget({
  id: WIDGET, lane: "9a", owns: [],
  source: { kind: "script", html: () => "", script },
});
registerInspectorWidget({
  id: PAYWALL_WIDGET, lane: "9a", owns: ["summary_look.show_old_new", "summary_look.new_price"],
  source: { kind: "script", html: () => "", script: paywallScript },
});
