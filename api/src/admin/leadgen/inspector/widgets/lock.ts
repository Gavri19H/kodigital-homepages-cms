import { fixUrl } from "../../dynamic/check/fix-links";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";
import { LOCK_SIGN } from "../lock-sign";

export const WIDGET_ID = "lock";

const mapping = CATALOGUE.find(entry => entry.id === "scr-answer-offer-map")!;
const actions = mapping.controls.find(control => control.id === mapping.id + "/mapping/btns-10")!;
const values = mapping.controls.find(control => control.id === mapping.id + "/mapping/value-per-answer-allstate")!;
// The browser supplies the selected IDs. The Studio route and tab token come from the check's link builder.
const partActionUrl = fixUrl(
  { section: "__SECTION__", qid: "__QUESTION__", tab: "action", rule: mapping.id, key: actions.id, level: "warning", message: "" },
  { quote: { id: 0, public_id: "", name: "" }, live: false, funnels: [], screens: [], areas: {} },
);

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "1",
  owns: [],
  source: {
    kind: "script",
    html: () => "",
    script: `
  var inspector = window.__LG_INSPECTOR__;
  var root = document.querySelector('[data-insp-root]');
  var context = {
    live: root && root.getAttribute('data-insp-live') === 'true',
    quoteId: root && root.getAttribute('data-insp-quote-id')
  };
  var granted = new Set();
  var rowIds = new WeakMap();
  var nextRow = 0;
  var pending = null;
  var observedStudio;

  function rememberContext(ctx) {
    if (typeof ctx.live === 'boolean') context.live = ctx.live;
    if (Object.prototype.hasOwnProperty.call(ctx, 'quoteId')) context.quoteId = ctx.quoteId;
  }

  function studioState() {
    return inspector.studio && inspector.studio.state();
  }

  function findPart(nodes, qid) {
    for (var i = 0; nodes && i < nodes.length; i++) {
      var node = nodes[i];
      if (node.question_id === qid) return node;
      var child = findPart(node.children, qid);
      if (child) return child;
    }
  }

  function choices(node) {
    return node ? (node.choices || []).concat(node.props && node.props.other && node.props.other.choices || []) : [];
  }

  function activeScalar(qid, field, value) {
    if (currentSelection() !== qid) return;
    var fields = document.querySelectorAll('[data-insp-lock-path]');
    for (var i = 0; i < fields.length; i++) {
      var permission = fields[i].inspectorLock;
      if (permission && permission.owner === qid && permission.name === field && permission.visible() &&
          (!permission.row || permission.value === value)) return permission;
    }
  }

  // The third argument identifies the literal in the protected column: the
  // saved value for "value", or the stored analytics name for "analytics_id".
  // Key fields belong to the question. For equal row literals, only an active
  // bound row identifies one choice (Studio choiceIndexOf, ui-section-studio.ts:5046).
  function permissionKey(qid, field, value, boundRow) {
    var state = studioState();
    // A mapping can show a different section with the very same question ID and saved value.
    if (context.sectionId && (!state || state.public_id !== context.sectionId)) return null;
    var key = [state && state.public_id, qid, field];
    var node = findPart(state && state.content && state.content.components, qid);
    if (!node && inspector.studio && inspector.studio.selected) {
      var selection = inspector.studio.selected();
      if (selection && selection.question_id === qid) node = selection;
    }
    if (!node) return null;
    if (field === 'question_key' || field === 'internal_field') {
      return value === undefined || value === node[field] ? JSON.stringify(key) : null;
    }
    // FIX-W1 (M2): another single field of the part (Scratch card › Saved as, props.dyn.scratch.saved_as) is keyed
    // like the answer key; only the answers table's row columns carry a row value.
    if (field !== 'value' && field !== 'analytics_id') return value === undefined ? JSON.stringify(key) : null;
    if (value === undefined) return null;
    var list = choices(node);
    var matches = list.filter(function (row) { return String(row[field]) === value; });
    if (!boundRow && matches.length > 1) {
      var selected = activeScalar(qid, field, value);
      if (!selected || matches.indexOf(selected.row) === -1) return null;
      boundRow = selected.row;
    }
    var row = boundRow || matches[0];
    if (!row || matches.indexOf(row) === -1) return null;
    // Reusing a literal on a new row must never transfer its former grant.
    // A replacement row object requires its own confirmation.
    if (!rowIds.has(row)) rowIds.set(row, ++nextRow);
    key.push(rowIds.get(row));
    return JSON.stringify(key);
  }

  function get(path) {
    return fetch('/api/admin/leadgen/' + path, {
      credentials: 'same-origin', headers: { Accept: 'application/json' }
    }).then(function (response) {
      if (!response.ok) throw new Error('Usage request failed');
      return response.json();
    });
  }

  function rows(items) {
    if (!Array.isArray(items)) throw new Error('Incomplete usage report');
    return items;
  }

  function liveFunnelCount(body) {
    if (!Number.isSafeInteger(body.live_funnels) || body.live_funnels < 0) throw new Error('Incomplete section usage');
    return body.live_funnels;
  }

  function checkedUsage(body) {
    liveFunnelCount(body);
    rows(body.usage.variants);
    rows(body.usage.rules).forEach(function (rule) {
      if (!rule.name || !rule.public_id || !rule.link) throw new Error('Incomplete rule reference');
    });
    return body;
  }

  function offerFeeds(detail, node, field, value) {
    // contract part-answers-table#A1, L1-22: same key fallback as the save path (sections-handlers.ts:593–595).
    var questionKey = typeof node.question_key === 'string' ? node.question_key : node.question_id;
    return rows(detail.answer_maps).filter(function (map) {
      if (map.question_id !== node.question_id || map.internal_field !== node.internal_field) return false;
      if (field === 'question_key') return map.question_key === questionKey;
      if (field === 'internal_field') return true;
      return field === 'value' && value !== undefined && map.output_value_map != null &&
        Object.prototype.hasOwnProperty.call(map.output_value_map, value);
    }).map(function (map) {
      var offer = rows(detail.offer_values).find(function (item) { return item.offer_id === map.offer_id; });
      var name = offer ? offer.offer_name : 'Offer ' + map.offer_id;
      return { kind: 'offer-map', name: name + ' · ' + map.offer_payload_field_path,
        href: '/admin/leadgen/offers/' + encodeURIComponent(offer && offer.offer_public_id || map.offer_id) + '/edit#payload' };
    });
  }

  // A where-used report identifies stored operands, including exclusions and
  // range endpoints (auction-buckets-handlers.ts:275). It does not run the rule.
  function ruleOperands(group) {
    if (group.op === 'range') return [group.from, group.to];
    if (group.op === 'in' || group.op === 'not_in') return rows(group.values);
    return [group.value];
  }

  function readsOperand(operands, storedValue) {
    return operands.some(function (operand) {
      // payload.ts:1367,1406 treats the two boolean spellings as equal.
      return operand === storedValue ||
        (typeof operand === 'boolean' || typeof storedValue === 'boolean') && String(operand) === String(storedValue);
    });
  }

  function routingFeeds(usage, matches) {
    // /usage lists rules TARGETING a section. Only a rule's saved conditions
    // establish that it reads a particular answer (sections-handlers.ts:2794).
    var quotes = new Map();
    usage.variants.forEach(function (placement) {
      var id = placement.quote_public_id;
      if (!id) throw new Error('Incomplete quote placement');
      if (!quotes.has(id)) quotes.set(id, new Set());
      quotes.get(id).add(placement.variant_public_id);
    });
    var reads = [];
    quotes.forEach(function (variants, quoteId) {
      var quote = 'quotes/' + encodeURIComponent(quoteId);
      var href = '/admin/leadgen/' + quote + '/edit';
      function matchingRules(rules, ruleHref) {
        return rows(rules).filter(function (rule) {
          return rows(rule.conditions_json.groups).some(function (group) {
            return matches(group.field, ruleOperands(group));
          });
        }).map(function (rule) {
          var reference = usage.rules.find(function (ref) { return ref.public_id === rule.public_id; });
          var name = rule.rule_name || (reference ? reference.name : rule.rule_type);
          if (!name) throw new Error('Missing routing rule name');
          return { kind: 'routing-rule', name: name, href: ruleHref };
        });
      }
      reads.push(get(quote + '/routing-rules').then(function (body) { return matchingRules(body.items, href); }));
      // A shared page or quote-level trigger can supply an answer to any variant.
      var variantIds = variants.has(null) ? get(quote + '/variants').then(function (body) {
        return rows(body.items).map(function (variant) { return variant.public_id; });
      }) : Promise.resolve(Array.from(variants));
      reads.push(variantIds.then(function (ids) {
        return Promise.all(ids.map(function (id) {
          return get('variants/' + encodeURIComponent(id) + '/rules').then(function (body) {
            return matchingRules(body.items, href + '?variant=' + encodeURIComponent(id));
          });
        })).then(flatten);
      }));
    });
    return Promise.all(reads).then(flatten);
  }

  function flatten(lists) { return [].concat.apply([], lists); }

  function bucketFeeds(quoteId, matches) {
    if (!quoteId) return Promise.resolve([]);
    return get('dyn/l8/quotes/' + encodeURIComponent(quoteId) + '/answer-buckets').then(function (body) {
      if (body.skipped && body.skipped.length) throw new Error('Incomplete bucket usage');
      var buckets = new Map();
      rows(body.fields).forEach(function (entry) {
        if (!matches(entry.field, rows(entry.values))) return;
        rows(entry.buckets).forEach(function (bucket) {
          buckets.set(bucket.bucket_public_id, { kind: 'bucket', name: bucket.auction_name + ' · ' + bucket.bucket_name,
            href: bucket.href });
        });
      });
      return Array.from(buckets.values());
    });
  }

  // ui-quotes.ts:1285–1316 uses answers.ts:125–174 to present the exact
  // comparison value a rule stores. Only this lookup is normalized.
  function comparisonValue(value, type) {
    if (type === 'number' || type === 'currency') {
      var text = typeof value === 'string' ? value.trim() : value;
      if (type === 'currency' && typeof text === 'string') text = text.replace(/[^0-9.-]/g, '');
      if (text !== '' && (typeof text === 'number' || typeof text === 'string') && Number.isFinite(Number(text))) {
        return Number(text);
      }
    } else if (type === 'boolean') {
      var word = String(value).trim().toLowerCase();
      if (['true', 'yes', 'y', '1'].indexOf(word) !== -1) return true;
      if (['false', 'no', 'n', '0'].indexOf(word) !== -1) return false;
    } else if (type === 'string' || type === 'enum' && typeof value === 'string') {
      return String(value).trim() || value;
    }
    return value;
  }

  function report(sectionId, quoteId, qid, field, value, view) {
    var path = 'sections/' + encodeURIComponent(sectionId);
    var usage = get(path + '/usage').then(checkedUsage);
    var summaryMaps = view && view.summaryMaps;
    // Older per-path hosts supplied only a section summary. Preserve that
    // confirmation when the server verifies the section has left every live funnel.
    if (summaryMaps && summaryMaps.length && summaryMaps.every(function (map) {
      return map.question_id && map.offer_payload_field_path && !('internal_field' in map);
    })) {
      return usage.then(function (body) {
        if (body.live_funnels) return readDetail(body);
        var paths = summaryMaps.filter(function (map) { return map.question_id === qid; })
          .map(function (map) { return map.offer_payload_field_path; });
        return { count: 0, summary: ['Offer maps for this answer', paths.join('\\n') || 'None',
          'Routing rules that send visitors to this section', body.usage.rules.map(function (rule) { return rule.name; }).join('\\n') || 'None'
        ].join('\\n'), feeds: [] };
      });
    }
    return usage.then(readDetail);

    function readDetail(body) {
      return get(path).then(function (detail) {
        var node = findPart(rows(detail.content_json.components), qid);
        // A part added since the last save is not in the saved section yet. No saved
        // offer map, rule or bucket reads its values, so the confirmation lists none.
        if (!node) return { count: body.live_funnels, feeds: [] };
        if ((field === 'question_key' || field === 'internal_field') && value !== undefined && value !== node[field]) {
          return { count: body.live_funnels, feeds: [] };
        }
        var maps = offerFeeds(detail, node, field, value);
        var result = { count: body.live_funnels, feeds: maps };
        // FULL-V2: a Scratch card records its Saved as name as a visitor answer (l3/client/scratch.ts reveal():
        // recordAnswer(saved_as, true)), so routing rules and buckets read that name, never the answer key.
        if (field === 'saved_as') {
          var scratch = node.props && node.props.dyn && node.props.dyn.scratch;
          var savedName = scratch && typeof scratch.saved_as === 'string' ? scratch.saved_as : '';
          if (!savedName) return result;
          var readsSavedName = function (name) { return name === savedName; };
          return Promise.all([routingFeeds(body.usage, readsSavedName), bucketFeeds(quoteId, readsSavedName)]).then(function (lists) {
            result.feeds = maps.concat(lists[0], lists[1]);
            return result;
          });
        }
        // runtime/engine.ts:1524-1529 emits analytics_id as the event's answer_id.
        // Standard routing and auction predicates use internal_field.
        if (field === 'analytics_id' || field === 'question_key') return result;
        var choice = view && view.row || choices(node).find(function (row) { return String(row.value) === value; });
        var storedValue = comparisonValue(choice ? choice.value : value, node.answer_type);
        function matches(name, operands) {
          return !!node.internal_field && name === node.internal_field &&
            (field === 'internal_field' || field === 'value' && value !== undefined && readsOperand(operands, storedValue));
        }
        return Promise.all([routingFeeds(body.usage, matches), bucketFeeds(quoteId, matches)]).then(function (lists) {
          result.feeds = maps.concat(lists[0], lists[1]);
          return result;
        });
      });
    }
  }

  function anchorUnlockDialog(dialog, field) {
    var captureScroll = { capture: true };
    function stop() {
      if (window.removeEventListener) {
        window.removeEventListener('resize', place);
        window.removeEventListener('scroll', place, captureScroll);
      }
    }
    function place() {
      if (dialog.isConnected === false) { stop(); return; }
      var anchor = field.getBoundingClientRect();
      var width = document.documentElement.clientWidth || window.innerWidth;
      var height = document.documentElement.clientHeight || window.innerHeight;
      var gap = 8;
      var below = height - anchor.bottom - 2 * gap;
      var above = anchor.top - 2 * gap;
      var room = Math.max(above, below);
      dialog.style.maxHeight = room > 0 ? 'min(80vh, ' + room + 'px)' : '';
      var panel = dialog.getBoundingClientRect();
      var top = panel.height > below && above > below ? anchor.top - gap - panel.height : anchor.bottom + gap;
      dialog.style.top = Math.max(gap, Math.min(top, height - panel.height - gap)) + 'px';
      dialog.style.left = Math.max(gap, Math.min(anchor.left, width - panel.width - gap)) + 'px';
    }
    place();
    if (window.addEventListener) {
      window.addEventListener('resize', place);
      window.addEventListener('scroll', place, captureScroll);
    }
    return stop;
  }

  function dialogFor(result, quoteId, label) {
    var dialog = document.createElement('dialog');
    dialog.className = 'lg-media-picker-panel';
    dialog.style.boxSizing = 'border-box';
    dialog.style.width = 'min(360px, calc(100% - 16px))';
    dialog.setAttribute('aria-label', 'Unlock this field?');
    dialog.innerHTML = '<h2 class="form-label">Unlock this field?</h2>' +
      '<p data-insp-lock-description style="white-space:pre-line;overflow-wrap:anywhere"></p>' +
      '<ul></ul><p data-insp-lock-scope></p>' +
      '<div class="studio-pair"><button type="button" class="btn btn-sm btn-outline" data-insp-lock-cancel>Keep locked</button>' +
      '<button type="button" class="btn btn-sm btn-secondary" data-insp-lock-confirm>Unlock</button></div>';
    var description = dialog.querySelector('[data-insp-lock-description]');
    var list = dialog.querySelector('ul');
    if (result.summary) {
      description.textContent = result.summary;
      dialog.querySelector('[data-insp-lock-cancel]').textContent = 'Cancel';
    } else {
      description.textContent = label;
      var kinds = { 'offer-map': 'Offer map', 'routing-rule': 'Routing rule', bucket: 'Bucket' };
      result.feeds.forEach(function (feed) {
        var item = document.createElement('li');
        item.appendChild(document.createTextNode(kinds[feed.kind] + ' · '));
        var link = document.createElement('a');
        link.setAttribute('href', feed.href);
        link.textContent = feed.name;
        item.appendChild(link);
        list.appendChild(item);
      });
      if (!result.feeds.length) {
        description.textContent += quoteId ? ' No offer maps, routing rules or buckets reference this field.'
          : ' No offer maps or routing rules reference this field.';
      }
    }
    if (!result.feeds.length) dialog.removeChild(list);
    dialog.querySelector('[data-insp-lock-scope]').textContent =
      'Used in ' + result.count + (result.count === 1 ? ' live funnel.' : ' live funnels.') +
      (quoteId ? '' : ' Open this section from a quote to check its auction buckets.');
    return dialog;
  }

  function currentSelection() {
    var selected = inspector.studio && inspector.studio.selected && inspector.studio.selected();
    return selected && (selected.question_id || selected);
  }

  function ask(qid, field, value, key, view) {
    if (!context.live || !key || granted.has(key)) return Promise.resolve(false);
    var state = studioState();
    var sectionId = state && state.public_id;
    var quoteId = context.quoteId;
    var selected = currentSelection();
    var host = view ? view.host : document.querySelector('[data-builder]') || document.body || root;
    var trigger = view ? view.button : document.activeElement;
    var status = view && view.status;
    if (!status) {
      status = host.querySelector('[data-insp-lock-status]');
      if (!status) {
        status = document.createElement('div');
        status.setAttribute('data-insp-lock-status', '');
        status.setAttribute('role', 'status');
        host.appendChild(status);
      }
    }
    if (!sectionId || document.getElementById('lg-section-usage-warning')) {
      status.setAttribute('role', 'alert');
      status.textContent = 'Could not check where this section is used. This field is still locked.';
      return Promise.resolve(false);
    }
    function stillSelected() {
      var current = studioState();
      return current && current.public_id === sectionId && context.quoteId === quoteId &&
        currentSelection() === selected && (!view || view.current()) && (!trigger || trigger.isConnected !== false) &&
        permissionKey(qid, field, value, view && view.row) === key;
    }
    function finish(message) {
      status.textContent = message;
      if (view) view.button.disabled = false;
    }
    if (pending) pending.cancel();
    if (inspector.studio.on && observedStudio !== inspector.studio) {
      observedStudio = inspector.studio;
      observedStudio.on('select', dismissStale);
    }
    if (view) view.button.disabled = true;
    status.setAttribute('role', 'status');
    status.textContent = 'Checking section usage…';
    return new Promise(function (resolve) {
      var dialog, stopPositioning;
      var review = { current: stillSelected, cancel: function () { close(false); } };
      pending = review;
      function close(accepted, message) {
        if (pending !== review) return;
        var valid = accepted && dialog && dialog.parentNode === host && stillSelected();
        pending = null;
        if (stopPositioning) stopPositioning();
        if (dialog && dialog.parentNode === host) host.removeChild(dialog);
        if (valid) {
          granted.add(key);
          // A direct API call can also target the active scalar. Preserve
          // the binder's path capability without touching its control id.
          Array.prototype.forEach.call(document.querySelectorAll('[data-insp-lock-path]'), function (element) {
            var permission = element.inspectorLock;
            if (permission && permission.key === key && permission.current()) permission.enable();
          });
          finish('');
        } else {
          finish(message || 'Unlock cancelled. This field is still locked.');
          if (trigger && trigger.isConnected !== false && stillSelected()) trigger.focus();
        }
        resolve(!!valid);
      }
      report(sectionId, quoteId, qid, field, value, view).then(function (result) {
        if (pending !== review) return;
        if (!stillSelected()) { close(false, 'The selection changed. This field is still locked.'); return; }
        var labels = { value: 'Saved value', analytics_id: 'Analytics name', question_key: 'Question name', internal_field: 'Answer key',
          saved_as: 'Saved as' };
        var label = (labels[field] || 'This field') + (value === undefined ? '' : ' “' + value + '”');
        dialog = dialogFor(result, quoteId, label);
        var cancel = dialog.querySelector('[data-insp-lock-cancel]');
        cancel.addEventListener('click', function () { close(false); });
        dialog.addEventListener('cancel', function (event) { event.preventDefault(); close(false); });
        dialog.querySelector('[data-insp-lock-confirm]').addEventListener('click', function () { close(true); });
        host.appendChild(dialog);
        status.textContent = '';
        if (dialog.showModal) dialog.showModal();
        else dialog.setAttribute('open', '');
        var anchor = view ? view.field : trigger;
        if (anchor && anchor.getBoundingClientRect) {
          dialog.style.position = 'fixed';
          dialog.style.inset = 'auto';
          dialog.style.margin = '0';
          stopPositioning = anchorUnlockDialog(dialog, anchor);
        }
        cancel.focus();
      }).catch(function () {
        status.setAttribute('role', 'alert');
        close(false, 'Usage could not be loaded. This field is still locked. Try again.');
      });
    });
  }

  function dismissStale() {
    if (pending && !pending.current()) pending.cancel();
  }

  function offerValueLocked(sectionContext, qid, value) {
    // isLocked is synchronous. Scope just this check to the mapping's usage reply so Studio keeps its own context.
    var studioContext = context;
    context = sectionContext;
    try { return inspector.lock.isLocked(qid, 'value', value); }
    finally { context = studioContext; }
  }

  // The offer screen supplies its current question with section_public_id, or the Studio supplies the
  // section through state(). The table owns its rows. This view decorates their Saved value cells.
  function populateOfferMap(record, slot, ctx) {
    var state = studioState();
    var sectionId = record.section_public_id || ctx.sectionPublicId || (state && state.public_id);
    var qid = record.question_id;
    // FIX-X2 + X3: on the section record (the Studio's screen switcher) the part is the Studio's selected question, else
    // the section's first mapped question (the order the mapping view lists them).
    if (!qid) {
      var picked = currentSelection();
      if (typeof picked === 'string' && picked) qid = picked;
      else {
        var maps = (record && record.answer_maps) || (state && state.answer_maps) || [];
        for (var m = 0; m < maps.length && !qid; m++) if (maps[m] && maps[m].question_id) qid = maps[m].question_id;
        // No mapping yet: the section's first question, whose Action tab is where its answer is mapped.
        (function first(nodes) {
          for (var n = 0; nodes && n < nodes.length && !qid; n++) {
            if (nodes[n] && nodes[n].question_id && nodes[n].internal_field) qid = nodes[n].question_id;
            else first(nodes[n] && nodes[n].children);
          }
        })(state && state.content && state.content.components);
      }
    }
    var quoteId = ctx.quoteId || record.quote_id;
    if (!quoteId && window.location && window.location.search) quoteId = new URLSearchParams(window.location.search).get('quote_id');
    var panel = slot.closest('[data-insp-entry]');
    var table = panel && panel.querySelector('[data-insp-control="${values.id}"]');
    if (slot.offerMapObserver) {
      slot.offerMapObserver.disconnect();
      slot.offerMapObserver = null;
    }
    slot.textContent = '';
    var status = document.createElement('span');
    status.setAttribute('role', 'status');
    status.className = 'form-help';
    slot.appendChild(status);
    if (table) Array.prototype.forEach.call(table.querySelectorAll('[data-insp-offer-map-lock]'), function (icon) {
      icon.parentNode.removeChild(icon);
    });
    if (!sectionId || !qid) {
      status.textContent = sectionId && !record.question_id
        ? 'This section has no question that records an answer, so no answer goes to an offer.'
        : 'Choose a saved question to open its settings.';
      return;
    }

    var href = ${jsonForScriptTag(partActionUrl)}.replace(/__SECTION__|__QUESTION__/g, function (token) {
      return encodeURIComponent(token === '__SECTION__' ? sectionId : qid);
    });
    if (quoteId) href += '&quote_id=' + encodeURIComponent(quoteId);
    var buttons = document.createElement('div');
    buttons.className = 'lg-insp-buttons';
    ${jsonForScriptTag(actions.options!.map(option => option.label))}.forEach(function (label) {
      var link = document.createElement('a');
      link.setAttribute('href', href);
      link.textContent = label;
      buttons.appendChild(link);
    });
    slot.appendChild(buttons);
    if (!table) return;

    function showLocks(live, message) {
      if (status.parentNode !== slot) return; // A newer selection owns the table.
      status.textContent = message;
      var sectionContext = { live: live, sectionId: sectionId };
      function paint() {
        if (status.parentNode !== slot) return;
        Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
          var cell = row.children[${values.cols!.indexOf("Saved value")}];
          if (!cell || cell.tagName !== 'TD') return;
          var icon = cell.querySelector('[data-insp-offer-map-lock]');
          var value = Array.prototype.map.call(cell.childNodes, function (child) {
            return child === icon ? '' : child.textContent;
          }).join('');
          if (offerValueLocked(sectionContext, qid, value)) {
            if (icon) return;
            icon = document.createElement('span');
            icon.setAttribute('data-insp-offer-map-lock', '');
            icon.setAttribute('role', 'img');
            icon.setAttribute('aria-label', 'Locked');
            icon.innerHTML = '${LOCK_SIGN}';
            cell.insertBefore(icon, cell.firstChild);
          } else if (icon) cell.removeChild(icon);
        });
      }
      paint();
      // The table's own widget can replace its rows after the lock widget has populated.
      if (live && typeof MutationObserver === 'function') {
        slot.offerMapObserver = new MutationObserver(paint);
        slot.offerMapObserver.observe(table, { childList: true, subtree: true, characterData: true });
      }
    }
    status.textContent = 'Checking where this section is used…';
    get('sections/' + encodeURIComponent(sectionId) + '/usage').then(liveFunnelCount).then(function (count) {
      showLocks(count > 0, '');
    }, function () {
      status.setAttribute('role', 'alert');
      showLocks(true, 'Could not check where this section is used. Saved values stay locked.');
    });
  }

  inspector.lock = {
    isLocked: function (qid, field, value) {
      return !!context.live && !granted.has(permissionKey(qid, field, value));
    },
    feeds: function (qid, field, value) {
      var state = studioState();
      if (!state || !state.public_id) return Promise.reject(new Error('No saved section to check'));
      var scalar = activeScalar(qid, field, value);
      return report(state.public_id, context.quoteId, qid, field, value, scalar && { row: scalar.row })
        .then(function (result) { return result.feeds; });
    },
    unlock: function (qid, field, value) {
      var scalar = activeScalar(qid, field, value);
      return ask(qid, field, value, permissionKey(qid, field, value), scalar && scalar.view);
    }
  };

  inspector.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      if (!ctx.config || ctx.config.view !== 'offer-map') rememberContext(ctx);
    },
    populate: function (record, field, ctx) {
      if (ctx.config && ctx.config.view === 'offer-map') {
        field.selectMapping = function (selected) {
          populateOfferMap({ section_public_id:selected.section, question_id:selected.question, quote_id:selected.quote },
            field, { quoteId:selected.quote });
        };
        populateOfferMap(record, field, ctx);
        return;
      }
      rememberContext(ctx);
      dismissStale();
      if (!context.live || !ctx.path) return;
      var path = ctx.path.split('.');
      var name = path.pop();
      var parent = path.reduce(function (node, key) { return node && node[key]; }, record);
      var isRow = name === 'value' || name === 'analytics_id';
      var value = isRow && parent && parent[name] !== undefined ? String(parent[name]) : undefined;
      var qid = record.question_id;
      var key = permissionKey(qid, name, value, isRow ? parent : null);
      var controls = field.querySelectorAll('[data-insp-input], [data-insp-option]');
      var previous = field.querySelector('[data-insp-lock]');
      if (previous) field.removeChild(previous);
      field.setAttribute('data-insp-lock-path', ctx.path);
      var lock = document.createElement('div');
      var permission = { owner: qid || record, name: name, value: value, row: isRow ? parent : null,
        key: key, unlocked: false, visible: function () {
        var panel = field.closest('[data-insp-entry]');
        return field.inspectorLock === permission && !field.hidden && (!panel || !panel.hidden);
      }, current: function () {
        return permission.visible() && lock.parentNode === field &&
          (!isRow || parent && String(parent[name]) === value);
      }, enable: function () {
        inspector.onInput('unlock:' + ctx.path);
        enableControls();
        if (controls.length) controls[0].focus();
      } };
      field.inspectorLock = permission;
      function enableControls() {
        permission.unlocked = true;
        Array.prototype.forEach.call(controls, function (el) { el.removeAttribute('disabled'); });
        if (lock.parentNode === field) field.removeChild(lock);
      }
      if (granted.has(key)) {
        enableControls();
        // Populate itself is read-only. On reselect the binder has a fresh
        // snapshot, so restore this path's permission on the next real edit.
        Array.prototype.forEach.call(controls, function (el) {
          function editing() {
            if (field.inspectorLock === permission) inspector.onInput('unlock:' + ctx.path);
          }
          el.addEventListener('input', editing);
          el.addEventListener('change', editing);
          el.addEventListener('click', editing);
        });
        return;
      }

      Array.prototype.forEach.call(controls, function (el) { el.setAttribute('disabled', ''); });
      lock.setAttribute('data-insp-lock', '');
      var icon = document.createElement('span');
      icon.innerHTML = '${LOCK_SIGN}';
      icon.setAttribute('data-insp-lock-sign', '');
      icon.setAttribute('role', 'img');
      icon.setAttribute('aria-label', 'Locked');
      lock.appendChild(icon);
      var button = document.createElement('button');
      button.setAttribute('type', 'button');
      button.className = 'btn btn-sm btn-outline';
      button.textContent = 'Unlock…';
      var status = document.createElement('span');
      status.className = 'form-help';
      status.setAttribute('role', 'status');
      lock.appendChild(button);
      lock.appendChild(status);
      field.appendChild(lock);
      if (document.getElementById('lg-section-usage-warning')) {
        var noticeId = 'lg-insp-lock-notice-' + ctx.controlId;
        status.setAttribute('id', noticeId);
        status.setAttribute('role', 'alert');
        status.textContent = 'Could not check where this section is used';
        button.disabled = true;
        button.setAttribute('aria-describedby', noticeId);
        return;
      }
      permission.view = { field: field, host: lock, button: button, status: status, current: permission.current, row: permission.row };
      button.addEventListener('click', function () {
        var state = studioState();
        var view = Object.assign({}, permission.view, { summaryMaps: isRow ? null : state && state.answer_maps });
        ask(qid, name, value, key, view);
      });
    },
    collect: function () {}
  });`,
  },
});
