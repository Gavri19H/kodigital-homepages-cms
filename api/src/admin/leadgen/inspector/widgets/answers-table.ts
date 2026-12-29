import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";
import { LOCK_SIGN } from "../lock-sign";

export const WIDGET_ID = "answers-table";

const rows = "[data-inspector-choices]";
const answers = { roots: [rows, "#lg-choice-add"], populate: "renderChoiceEditor", collect: "collectChoices" };

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["choices", "props.other", "props.dyn.only_this"],
  source: {
    kind: "legacy-dom",
    selector: rows,
    populate: answers.populate,
    collect: answers.collect,
    uses: {
      answers,
      // Both lists already collect on their own events. Reading the live part avoids
      // collecting a hidden Other list when only a main answer changed.
      full: { roots: [...answers.roots, "[data-other-editor-block]"], populate: "populateFullAnswers", collect: "", direct: true },
      // Dropdown row inputs already commit via Studio. Fill appends to that same model
      // without asking text inputs to serialize the previously saved answers again.
      range: { roots: answers.roots, populate: "populateRangeAnswers", fill: ["record", "slot"], collect: "", direct: true },
      other: { roots: ["[data-other-editor-block]"], populate: "populateOtherEditor", collect: "collectOther" },
      // Multi-select rows add the catalogue's "Clears the others" column (props.dyn.only_this.values, l2/only-this.ts).
      multi: {
        roots: answers.roots, populate: "populateMultiAnswers", fill: ["record", "slot"],
        collect: "collectMultiAnswers", save: ["record", "slot"],
      },
    },
  },
});

// Studio also redraws these lists from the canvas. Run the companion at the two
// row renderers and collectors so a redraw cannot briefly expose a saved key.
export const answerRowLocksScript = `
  var answerRowLocks = (function () {
    var root = document.querySelector('[data-insp-root]');
    if (!root || root.getAttribute('data-insp-live') !== 'true') return;
    var api = inspectorApi.lock;
    var protectedFields = ['value', 'analytics_id'];
    var slotSelector = '[data-insp-widget-slot="answers-table"]';
    var usageWarning = document.getElementById('lg-section-usage-warning');
    var storedParts = new Map();
    var savedRows = new WeakMap();

    function choices(node, kind) {
      var list = kind === 'choice' ? node.choices : node.props && node.props.other && node.props.other.choices;
      return Array.isArray(list) ? list : [];
    }
    function rememberSaved(nodes) {
      nodes.forEach(function (node) {
        if (!node || typeof node !== 'object') return;
        var lists = {};
        ['choice', 'other'].forEach(function (kind) {
          lists[kind] = choices(node, kind);
          lists[kind].forEach(function (choice) {
            if (choice && typeof choice === 'object') savedRows.set(choice, true);
          });
        });
        if (lists.choice.length || lists.other.length) storedParts.set(node.question_id, lists);
        if (Array.isArray(node.children)) rememberSaved(node.children);
      });
    }
    rememberSaved(state.content.components);

    function protect(row, container, qid, kind, field) {
      var input = row.querySelector('[data-' + kind + '-field="' + field + '"]');
      var cell = input.closest('[data-choice-cell]');
      input.setAttribute('data-auto', 'false');

      function currentRow() {
        var part = inspectorApi.studio.selected();
        if (!part || part.question_id !== qid || row.parentNode !== container) return;
        var at = Array.prototype.indexOf.call(container.children, row);
        return choices(part, kind)[at];
      }
      // L1-22 resolves equal literals through the active bound row (lock.ts,
      // activeScalar / permissionKey). Expose just this cell during the API call.
      function withRow(method, choice, view) {
        var literal = String(choice[field]);
        cell.inspectorLock = { owner: qid, name: field, value: literal, row: choice,
          visible: function () { return true; }, view: view };
        cell.setAttribute('data-insp-lock-path', field);
        try { return api[method](qid, field, literal); }
        finally { cell.removeAttribute('data-insp-lock-path'); delete cell.inspectorLock; }
      }
      var choice = currentRow();
      if (choice && choice[field] === row.inspectorProtectedChoice[field] && !withRow('isLocked', choice)) return;
      input.setAttribute('disabled', '');
      var host = document.createElement('span');
      host.setAttribute('data-insp-lock', '');
      host.innerHTML = '<span data-insp-lock-sign role="img" aria-label="Locked">${LOCK_SIGN}</span><button type="button" class="btn btn-sm btn-outline">Unlock…</button>' +
        '<span role="status" class="form-help"></span>';
      cell.appendChild(host);
      var button = host.querySelector('button');
      var status = host.querySelector('[role="status"]');
      if (usageWarning) {
        button.disabled = true;
        status.textContent = 'Could not check where this section is used';
      }
      // The range widget treats a bubbled row click as an edit.
      host.addEventListener('click', function (event) { event.stopPropagation(); });
      button.addEventListener('click', function () {
        var choice = currentRow();
        if (!choice || choice[field] !== row.inspectorProtectedChoice[field]) return;
        var view = { row: choice, field: cell, host: host, button: button, status: status,
          current: function () { return currentRow() === choice && host.parentNode === cell; } };
        withRow('unlock', choice, view).then(function (approved) {
          if (!approved || !view.current()) return;
          input.removeAttribute('disabled');
          cell.removeChild(host);
          input.focus();
        });
      });
    }

    function paint(node, container, kind) {
      var lists = node && storedParts.get(node.question_id);
      var slot = container.closest(slotSelector);
      if (!slot) return;
      // Other's native input handler has already changed the model by the time
      // its mirrored catalogue row records the edit. Compare with the loaded list.
      if (kind === 'other' && slot.inspectorSyncLegacyRows) slot.inspectorCollectFromSnapshot = true;
      if (!lists) return;
      var shown = choices(node, kind);
      var previous = lists[kind];
      Array.prototype.forEach.call(container.children, function (row, index) {
        var choice = shown[index];
        if (!choice || typeof choice !== 'object') return;
        // The binder can repaint an equivalent JSON clone. Carry saved/new
        // provenance at the same position, never a permission from another row.
        var before = previous[index];
        if (!savedRows.has(choice)) {
          var same = before && JSON.stringify(before) === JSON.stringify(choice);
          savedRows.set(choice, same ? savedRows.get(before) : !!row.inspectorStoredChoice);
        }
        if (!savedRows.get(choice)) return;
        row.inspectorProtectedChoice = row.inspectorStoredChoice || Object.assign({}, choice);
        protectedFields.forEach(function (field) { protect(row, container, node.question_id, kind, field); });
      });
      lists[kind] = shown;
    }

    function collected(node, kind, rows, result) {
      var lists = storedParts.get(node.question_id);
      if (!lists || !rows.length || !rows[0].closest(slotSelector)) return;
      result.forEach(function (choice, index) {
        var row = rows[index];
        var stored = row.inspectorProtectedChoice;
        savedRows.set(choice, !!stored);
        if (!stored) return;
        // A locked cell must preserve absence and JSON types.
        protectedFields.forEach(function (field) {
          var input = row.querySelector('[data-' + kind + '-field="' + field + '"]');
          var original = stored[field] == null ? '' : String(stored[field]);
          if (!input.disabled && input.value !== original) return;
          if (Object.prototype.hasOwnProperty.call(stored, field)) choice[field] = stored[field];
          else delete choice[field];
        });
      });
      lists[kind] = result;
    }
    return { paint: paint, collected: collected };
  }());`;

const rangeGroup = CATALOGUE.find(entry => entry.id === "part-dropdown")!.controls
  .find(control => control.label === "Fill answers from a number range")!;
const drawn = Object.fromEntries(rangeGroup.items!.map(control => [control.label, control.drawn]));

// Multi-select answers: Studio's rows plus one "Clears the others" checkbox per row.
// A row without a checkbox (a Studio redraw) keeps its saved membership; an unchanged
// set leaves props.dyn.only_this exactly as stored.
const onlyThisAnswersScript = `
function populateFullAnswers(record) {
  renderChoiceEditor(record);
  populateOtherEditor(record);
  var other = record.props && record.props.other;
  var block = document.querySelector('[data-other-editor-block]');
  if (block && !(other && other.enabled)) block.hidden = true;
}
function paintOnlyThis(record, slot) {
  var saved = record && record.props && record.props.dyn && record.props.dyn.only_this;
  var values = saved && Array.isArray(saved.values) ? saved.values.map(String) : [];
  Array.prototype.forEach.call(slot.querySelectorAll('[data-choice-row]'), function (row) {
    if (row.querySelector('[data-only-this]')) return;
    var input = row.querySelector('[data-choice-field="value"]');
    var label = document.createElement('label');
    label.className = 'form-label';
    label.setAttribute('data-only-this-cell', '');
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.setAttribute('data-only-this', '');
    box.checked = !!input && values.indexOf(String(input.value)) !== -1;
    box.inspectorSaved = box.checked;
    label.appendChild(box);
    label.appendChild(document.createTextNode(' Clears the others'));
    (row.querySelector('[data-answer-more]') || row).appendChild(label);
  });
}
function populateMultiAnswers(record, slot) {
  if (typeof renderChoiceEditor === 'function') renderChoiceEditor(record);
  paintOnlyThis(record, slot);
  if (slot.onlyThisWired) return;
  slot.onlyThisWired = true;
  // Studio's + Add answer appends a row at its own target. Give it a checkbox once it exists.
  slot.addEventListener('click', function () {
    var node = typeof selectedNode === 'function' ? selectedNode() : null;
    if (node) paintOnlyThis(node, slot);
  });
}
function collectMultiAnswers(node, slot) {
  if (typeof collectChoices === 'function') collectChoices();
  var dyn = node.props && node.props.dyn;
  var saved = dyn && dyn.only_this;
  var before = saved && Array.isArray(saved.values) ? saved.values.map(String) : [];
  var changed = false;
  var values = [];
  var rows = slot.querySelectorAll('[data-choice-row]');
  (node.choices || []).forEach(function (choice, index) {
    var value = String(choice.value);
    var box = rows[index] && rows[index].querySelector('[data-only-this]');
    if (box && box.checked !== box.inspectorSaved) changed = true;
    var on = box ? box.checked : before.indexOf(value) !== -1;
    if (on && values.indexOf(value) === -1) values.push(value);
  });
  // A renamed or removed answer also changes the set (the validator rejects a missing value).
  if (!changed && values.length === before.length && values.every(function (value) { return before.indexOf(value) !== -1; })) return;
  if (values.length) {
    node.props = node.props || {};
    node.props.dyn = node.props.dyn || {};
    node.props.dyn.only_this = Object.assign({}, saved, { values: values });
  } else if (dyn) {
    delete dyn.only_this;
  }
}`;

// The legacy widget calls this populate function inside the Studio island.
export const numberRangeScript = onlyThisAnswersScript + `
function populateRangeAnswers(record, slot) {
  if (typeof renderChoiceEditor === 'function') renderChoiceEditor(record);
  if (slot.resetNumberRange) { slot.resetNumberRange(record.question_id); return; }
  var group = slot.closest('[data-insp-entry]').querySelector('[data-insp-group="${rangeGroup.id}"]');
  var list = slot.querySelector('[data-inspector-choices]');
  if (!group || !list) return;
  var prefix = group.getAttribute('data-insp-group') + '/';
  function field(name) { return group.querySelector('[data-insp-control="' + prefix + name + '"]'); }
  var order = field('order');
  var from = field('from').querySelector('input');
  var to = field('to').querySelector('input');
  var step = field('step').querySelector('input');
  var orderButtons = order.querySelectorAll('[data-insp-option]');
  var fill = document.createElement('button');
  fill.type = 'button';
  fill.className = 'btn btn-sm btn-secondary';
  fill.setAttribute('data-choice-range-fill', '');
  fill.textContent = 'Fill';
  order.appendChild(fill);
  var status = document.createElement('output');
  status.setAttribute('aria-live', 'polite');
  order.appendChild(status);

  var defaults = ${JSON.stringify(drawn)};
  var inspector = window.__LG_INSPECTOR__;
  var descending;
  function selectOrder(label) {
    descending = label === 'High to low';
    Array.prototype.forEach.call(orderButtons, function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
    });
  }
  var previousId = null;
  slot.resetNumberRange = function (id) {
    if (previousId === id) return;
    previousId = id;
    from.value = defaults.From;
    to.value = '';
    to.setAttribute('placeholder', defaults.To);
    step.value = defaults.Step;
    selectOrder(defaults.Order);
    status.textContent = '';
  };
  slot.resetNumberRange(record.question_id);

  function decimalPlaces(number) {
    var parts = String(number).split('e');
    return Math.max(0, (parts[0].split('.')[1] || '').length - Number(parts[1] || 0));
  }
  function fillAnswers() {
    var node = inspector.studio && inspector.studio.selected();
    if (!node || (node.type !== 'DropdownQuestion' && node.type !== 'SearchableDropdownQuestion') ||
        (node.props && node.props.choice_source === 'vehicle')) return;
    var start = Number(from.value);
    var end = to.value === '' ? new Date().getFullYear() - 18 : Number(to.value);
    var increment = Number(step.value);
    if (!from.value.trim() || (to.validity && to.validity.badInput) ||
        !Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(increment) || increment <= 0 || end < start) {
      status.textContent = 'Enter a number for From, an equal or higher To, and a positive Step.';
      return;
    }
    // Step in whole units of the smallest decimal place so 0.1 + 0.2 produces the saved value "0.3".
    var scale = Math.pow(10, Math.max(decimalPlaces(start), decimalPlaces(end), decimalPlaces(increment)));
    var first = Math.round(start * scale);
    var last = Math.round(end * scale);
    var stride = Math.round(increment * scale);
    if (![first, last, stride, last - first].every(Number.isSafeInteger) || stride < 1) {
      status.textContent = 'Use smaller numbers or fewer decimal places.';
      return;
    }
    var count = Math.floor((last - first) / stride) + 1;
    // Each answer is a full Studio editor row. Refuse oversized fills before changing anything.
    if (count > 1000) {
      status.textContent = 'Fill up to 1,000 numbers at a time. Narrow the range or increase Step.';
      return;
    }
    var choices = node.choices || [];
    var present = new Set(choices.map(function (choice) { return String(choice.value); }));
    var lines = [];
    for (var i = 0; i < count; i++) {
      var index = descending ? count - 1 - i : i;
      var value = String((first + index * stride) / scale);
      if (!present.has(value)) lines.push(value + ' = ' + value);
    }
    if (!lines.length) { status.textContent = 'All numbers are already in the list.'; return; }
    // parseBulkChoices supplies the analytics ID for explicit "label = value" pairs (ui-section-studio.ts:16476).
    var added = parseBulkChoices(lines.join('\\n'));
    var newRows = document.createDocumentFragment();
    added.forEach(function (choice) { newRows.appendChild(buildChoiceRow(choice, node)); });
    node.choices = choices.concat(added);
    list.appendChild(newRows);
    populateDefaultControls(node);
    inspector.onInput(slot.getAttribute('data-insp-covers'));
    inspector.studio.afterModelChange();
    status.textContent = lines.length + (lines.length === 1 ? ' answer added.' : ' answers added.');
  }
  // Editing the tool must never collect the answer table. Only its Fill action changes the record.
  function settingChanged(event) { event.stopPropagation(); status.textContent = ''; }
  group.addEventListener('input', settingChanged);
  group.addEventListener('change', settingChanged);
  group.addEventListener('click', function (event) {
    event.stopPropagation();
    var option = event.target.closest('[data-insp-option]');
    if (option) { selectOrder(option.getAttribute('data-insp-option')); status.textContent = ''; }
    if (event.target === fill) fillAnswers();
  });
}`;
