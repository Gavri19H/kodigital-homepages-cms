import { PRICE_LIST_START } from "../../../../public/leadgen/dynamic/l1/timer-start";
import { escapeHtml } from "../../../templates/layout";
import { ENGINE_WAY_SCRIPT } from "../../looks-move/engine-way";
import { registerDynQuoteTab } from "../slots";
import { L1_CALC_EDITOR_SCRIPT } from "./calc-editor-script";
import { L1_IF_EDITOR_SCRIPT } from "./if-editor-script";
import { REMOVED_VARIABLES_HEADER, VARIABLES_REVISION_HEADER } from "./variables-routes";

export const PRICE_LIST_TRIGGER_LABEL = "A button applies a price list (starts again on every tap)";

export function registerL1VariablesTab(): void {
  registerDynQuoteTab({
    lane: "l1",
    key: "variables",
    label: "Variables",
    async render({ quoteId }) {
      return `<section class="card" data-l1-vars data-quote-id="${escapeHtml(quoteId)}">
  <style>
    [data-l1-vars] .table { list-style:none; padding:0; margin:0 0 1rem }
    [data-l1-vars] .card-title { margin:1.25rem 0 .5rem }
    [data-l1-vars] .card-title:first-of-type { margin-top:0 }
    [data-l1-vars] [data-l1-row], [data-l1-vars] .l1-columns {
      display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:.75rem; align-items:center;
      padding:.5rem .75rem; border-bottom:1px solid var(--c-border); overflow-wrap:anywhere
    }
    [data-l1-vars] .l1-columns { background:var(--c-bg-alt); font-weight:600 }
    [data-l1-vars] .table-actions { flex-wrap:wrap }
    [data-l1-calc-body] :is(input,select):not([class]) {
      max-width:100%; padding:.5rem .75rem; border:1px solid var(--c-border); border-radius:6px;
      background:var(--c-bg); color:var(--c-text); font:inherit
    }
    @media (max-width:600px) {
      [data-l1-vars] [data-l1-row] { grid-template-columns:repeat(2,minmax(0,1fr)) }
      [data-l1-vars] [data-l1-row] > :nth-child(3) { grid-column:1 / -1 }
      [data-l1-vars] .l1-columns { display:none }
    }
  </style>
  <h3 class="card-title">Answers</h3>
  <ul class="table" data-l1-answers></ul>
  <h3 class="card-title">Ready-made</h3>
  <ul class="table" data-l1-ready></ul>
  <h3 class="card-title">Calculations</h3>
  <ul class="table" data-l1-calcs></ul>
  <button type="button" class="btn btn-outline" data-l1-new-calc disabled>New calculation</button>
  <div class="card" data-l1-calc-editor hidden>
    <label class="form-label">Calculation name <input class="form-input" type="text" aria-label="Calculation name" maxlength="60"></label>
    <button type="button" class="btn btn-outline" data-l1-kind="arith">Arithmetic</button>
    <button type="button" class="btn btn-outline" data-l1-kind="ifelse">If \u2026 then \u2026 else</button>
    <div data-l1-calc-body></div>
    <p data-l1-calc-example>Example with this visitor: \u2014</p>
    <label class="form-label">Round to <select class="form-select" aria-label="Round to">
      <option value="">Don't round</option><option value="0">Whole</option>
      <option value="1">1 decimal</option><option value="2">2 decimals</option>
    </select></label>
    <label class="form-label" data-l1-unit-from>Unit follows question <select class="form-select" aria-label="Unit follows question"></select></label>
    <button type="button" class="btn btn-primary" data-l1-save-calc>Save calculation</button>
    <button type="button" class="btn btn-outline" data-l1-cancel>Cancel</button>
  </div>
  <h3 class="card-title">Timers</h3>
  <ul class="table" data-l1-timers></ul>
  <button type="button" class="btn btn-outline" data-l1-new-timer disabled>New timer</button>
  <div class="card" data-l1-timer-editor hidden>
    <label class="form-label">Timer name <input class="form-input" type="text" aria-label="Timer name" maxlength="60"></label>
    <label class="form-label">Starts when <select class="form-select" aria-label="Starts when"></select></label>
    <label class="form-label">Minutes <input class="form-input" type="number" aria-label="Minutes" min="0"></label>
    <label class="form-label">Seconds <input class="form-input" type="number" aria-label="Seconds" min="0"></label>
    <button type="button" class="btn btn-primary" data-l1-save-timer>Save timer</button>
    <button type="button" class="btn btn-outline" data-l1-cancel>Cancel</button>
  </div>
  <button type="button" class="btn btn-primary" data-l1-save disabled>Save variables</button>
  <p data-l1-status role="status"></p>
</section>`;
    },
    script: L1_TAB_SCRIPT + L1_CALC_EDITOR_SCRIPT + L1_IF_EDITOR_SCRIPT,
  });
}

export const L1_TAB_SCRIPT = `
;(function () {
  var root = document.querySelector('[data-l1-vars]');
  if (!root) return;
  function find(selector) { return root.querySelector(selector); }
  var status = find('[data-l1-status]');
  var newCalc = find('[data-l1-new-calc]');
  var newTimer = find('[data-l1-new-timer]');
  var save = find('[data-l1-save]');
  var calcEditor = find('[data-l1-calc-editor]');
  var calcBody = find('[data-l1-calc-body]');
  var calcName = calcEditor.querySelector('input');
  var rounding = calcEditor.querySelector('select');
  var unitFromLabel = calcEditor.querySelector('[data-l1-unit-from]');
  var unitFrom = unitFromLabel.querySelector('select');
  var kindButtons = calcEditor.querySelectorAll('[data-l1-kind]');
  var timerEditor = find('[data-l1-timer-editor]');
  var timerName = timerEditor.querySelector('input');
  var screen = timerEditor.querySelector('select');
  var minutes = timerEditor.querySelector('[aria-label="Minutes"]');
  var seconds = timerEditor.querySelector('[aria-label="Seconds"]');
  var timerInputs = [timerName, screen, minutes, seconds];
  var dash = '\\u2014';

  // The two editor scripts register synchronously immediately after this script.
  var vars = window.__L1_VARS__ = {
    quoteId: Number(root.getAttribute('data-quote-id')),
    data: null, settings: null, editors: {}, refresh: refresh, example: example, markDirty: markDirty, excludedCalcIds: excludedCalcIds
  };
  var base = '/api/admin/leadgen/dyn/l1/variables';
  var query = '?quote_id=' + encodeURIComponent(vars.quoteId);
  var listPreviews = new Map();
  var editorPreview = previewLine(find('[data-l1-calc-example]'), 'Example with this visitor: ');
  var revision = 0;
  // The stored revision from the last read or successful save; sent back on Save so
  // a save over someone else's newer save is refused (409).
  var savedRevision = null;
  var removedRows = new Map();
  var editingCalc = null;
  var initialCalcTree;
  var editingTimer = null;
  var initialTimerValues;
  var kind;

${ENGINE_WAY_SCRIPT}
  function element(tag, text) {
    var el = document.createElement(tag);
    if (text !== undefined) el.textContent = String(text);
    return el;
  }

  function option(select, label, value) {
    var el = element('option', label);
    el.value = String(value);
    select.appendChild(el);
  }

  function request(method, suffix, payload) {
    var init = { method: method, credentials: 'same-origin' };
    if (payload !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      if (method === 'PUT' && removedRows.size) {
        var reused = payload.calcs.map(function (calc) { return 'calc:' + calc.id; })
          .concat(payload.timers.map(function (timer) { return 'timer:' + timer.id; }))
          .filter(function (ref) { return removedRows.has(ref); });
        if (reused.length) init.headers['${REMOVED_VARIABLES_HEADER}'] = reused.join(',');
      }
      if (method === 'PUT' && savedRevision) init.headers['${VARIABLES_REVISION_HEADER}'] = savedRevision;
      init.body = JSON.stringify(payload);
    }
    return fetch(base + suffix + query, init);
  }

  function example(tree) {
    return request('POST', '/example', { settings: vars.settings, tree: tree }).then(function (response) {
      if (!response.ok) throw new Error('Example unavailable');
      return response.json();
    });
  }

  function markDirty() {
    revision++;
    status.textContent = 'Unsaved changes';
    syncSave();
  }

  // Save stays off until the operator changes something: opening and saving
  // without a change never writes (a stored area turns a live funnel dynamic).
  var cleanRevision = 0;
  var saving = false;
  function syncSave() {
    save.disabled = !vars.data || saving || (revision === cleanRevision && !hasCalcEdits() && !hasTimerEdits());
  }

  // Each line discards any response that predates its latest input or a cancel.
  function previewLine(output, prefix, fallback) {
    fallback = fallback || dash;
    var version = 0;
    var timeout;
    return function update(tree, delay) {
      var current = ++version;
      clearTimeout(timeout);
      if (!tree) {
        output.textContent = prefix + fallback;
        return;
      }
      function show() {
        vars.example(tree).then(function (result) {
          if (current === version) output.textContent = prefix + result.text;
        }, function () {
          if (current === version) output.textContent = prefix + fallback;
        });
      }
      if (delay) timeout = setTimeout(show, 250);
      else show();
    };
  }

  function row(list, id, label, lastColumn) {
    if (!list.firstChild) {
      var header = element('li');
      header.className = 'l1-columns';
      ['Variable', 'Example', lastColumn].forEach(function (name) { header.appendChild(element('span', name)); });
      list.appendChild(header);
    }
    var item = element('li');
    item.setAttribute('data-l1-row', id);
    item.appendChild(element('span', label));
    var output = element('span');
    output.setAttribute('data-l1-example', '');
    item.appendChild(output);
    list.appendChild(item);
    return { item: item, output: output };
  }

  function sampleRow(list, variable) {
    var id = variable.id;
    var valueType = variable.valueType;
    var choices = variable.choices || [];
    var parts = row(list, id, variable.label, 'Sample value');
    var output = parts.output;
    var readOnly = variable.readOnly || id === 'ready:today' || id === 'ready:current_year';
    var samples = vars.settings.samples;
    function sampleValue() {
      return readOnly || samples[id] === undefined ? variable.defaultSample : samples[id];
    }
    function choiceFor(value) {
      var text = String(value);
      return choices.find(function (entry) { return entry.value === text || entry.authoredValue === text; });
    }
    function showSample() {
      var value = sampleValue();
      if (variable.example !== undefined && (readOnly || samples[id] === variable.sample)) {
        output.textContent = variable.example;
        return;
      }
      var text = String(value);
      var choice = choiceFor(value);
      if (choice) text = choice.label;
      else if (valueType === 'date' && value) {
        var date = new Date(text);
        text = isNaN(date.getTime()) ? 'Invalid date' :
          date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      } else if (value === undefined || value === '') text = 'Empty text';
      else if (variable.unit) text += ' ' + variable.unit;
      output.textContent = text;
    }
    showSample();
    if (readOnly) {
      output.setAttribute('data-l1-sample', '');
      output.setAttribute('aria-label', 'Sample value for ' + variable.label);
      return;
    }
    var numeric = valueType === 'number' || valueType === 'money';
    var control = element(choices.length ? 'select' : 'input');
    control.className = choices.length ? 'form-select' : 'form-input';
    control.setAttribute('data-l1-sample', '');
    control.setAttribute('aria-label', 'Sample value for ' + variable.label);
    if (choices.length) {
      choices.forEach(function (choice) { option(control, choice.label, choice.value); });
    } else {
      control.setAttribute('type', numeric ? 'number' : valueType === 'date' ? 'date' : 'text');
      if (numeric) control.setAttribute('step', 'any');
    }
    var initial = sampleValue();
    var selected = choiceFor(initial);
    control.value = selected ? selected.value : initial === undefined ? '' : String(initial);
    parts.item.appendChild(control);
    function changeSample() {
      var raw = control.value;
      if (raw === '') {
        if (samples[id] === undefined) return;
        delete samples[id];
      } else {
        var value = raw;
        if (numeric) {
          value = Number(raw);
          if (!Number.isFinite(value)) return;
        } else if (valueType === 'bool' && (raw === 'true' || raw === 'false')) {
          value = raw === 'true';
        }
        if (samples[id] === value) return;
        samples[id] = value;
      }
      showSample();
      vars.markDirty();
      listPreviews.forEach(function (update, calc) { update(calc.tree, true); });
      updateEditorExample();
    }
    control.addEventListener('input', changeSample);
    control.addEventListener('change', changeSample);
  }

  function action(item, label, onClick) {
    var button = element('button', label);
    button.setAttribute('type', 'button');
    button.className = 'btn btn-sm btn-outline';
    button.addEventListener('click', onClick);
    item.appendChild(button);
  }

  function variableActions(item, variable, list, open) {
    var actions = element('div');
    actions.className = 'table-actions';
    item.appendChild(actions);
    action(actions, 'Edit', function () { open(variable); });
    action(actions, 'Remove', function () {
      var index = list.indexOf(variable);
      if (index < 0) return;
      list.splice(index, 1);
      if (editingCalc === variable) closeCalc();
      if (editingTimer === variable) timerEditor.hidden = true;
      vars.markDirty();
      // The first row removed under an id is the stored one, which texts and rules use. A new row that took the id and is
      // removed as well must never come back in its place: it would show another value there.
      var ref = item.getAttribute('data-l1-row'), first = removedRows.get(ref);
      removedRows.set(ref, { at: revision, variable: first ? first.variable : variable });
      vars.refresh();
    });
  }

  // A removal the server refuses because the variable is in use: the row comes back where it stood, as it was when it was
  // removed. Everything else that was changed stays. A new row that took its id in the meantime stays too.
  function putBack(issues) {
    var back = false, held = {};
    issues.forEach(function (issue) {
      var removed = issue.code === 'variable_in_use' && removedRows.get(issue.path);
      if (!removed) return;
      var kind = issue.path.indexOf('calc:') === 0 ? 'calcs' : 'timers';
      var list = vars.settings[kind], saved = vars.data.settings[kind].map(function (row) { return row.id; });
      function at(id) { return list.findIndex(function (row) { return row.id === id; }); }
      if (at(removed.variable.id) !== -1) { held[issue.path] = list[at(removed.variable.id)].label; return; }
      // Behind the nearest row that stood before it and is still there.
      var place = -1;
      for (var i = saved.indexOf(removed.variable.id) - 1; i >= 0 && place === -1; i--) place = at(saved[i]);
      list.splice(place + 1, 0, removed.variable);
      removedRows.delete(issue.path);
      back = true;
    });
    if (back) {
      vars.refresh();
      // Nothing else was changed: there is nothing left to save.
      if (JSON.stringify(vars.settings) === JSON.stringify(vars.data.settings)) cleanRevision = revision;
    }
    return held;
  }

  function refresh(initial) {
    if (!vars.data) return;
    var answers = find('[data-l1-answers]');
    var ready = find('[data-l1-ready]');
    var calcs = find('[data-l1-calcs]');
    var timers = find('[data-l1-timers]');
    listPreviews.forEach(function (update) { update(null); });
    listPreviews.clear();
    [answers, ready, calcs, timers].forEach(function (list) { list.textContent = ''; });
    vars.data.answers.forEach(function (variable) { sampleRow(answers, variable); });
    var groups = new Map();
    vars.data.ready.forEach(function (variable) {
      if (!groups.has(variable.group)) groups.set(variable.group, []);
      groups.get(variable.group).push(variable);
    });
    groups.forEach(function (variables, group) {
      var list = ready;
      if (group !== 'Ready-made') {
        var heading = element('li');
        heading.appendChild(element('strong', group));
        list = element('ul');
        list.className = 'table';
        list.setAttribute('aria-label', group);
        heading.appendChild(list);
        ready.appendChild(heading);
      }
      variables.forEach(function (variable) { sampleRow(list, variable); });
    });
    vars.settings.calcs.forEach(function (calc) {
      var parts = row(calcs, 'calc:' + calc.id, calc.label, 'Actions');
      var update = previewLine(parts.output, '', 'Example unavailable');
      listPreviews.set(calc, update);
      var saved = initial && vars.data.calculationExamples && vars.data.calculationExamples[calc.id];
      if (saved) parts.output.textContent = saved;
      else {
        parts.output.textContent = 'Calculating...';
        update(calc.tree);
      }
      variableActions(parts.item, calc, vars.settings.calcs, openCalc);
    });
    vars.settings.timers.forEach(function (timer) {
      var parts = row(timers, 'timer:' + timer.id, timer.label, 'Actions');
      parts.output.textContent = String(Math.floor(timer.seconds / 60)).padStart(2, '0') + ':' +
        String(timer.seconds % 60).padStart(2, '0');
      variableActions(parts.item, timer, vars.settings.timers, openTimer);
    });
    var editor = !calcEditor.hidden && vars.editors[kind];
    if (editor && editor.refreshChoices) editor.refreshChoices(calcBody, editingCalc && editingCalc.id);
    updateEditorExample();
  }

  function nextRowId(list, prefix) {
    var last = list.reduce(function (highest, entry) {
      return Math.max(highest, Number(entry.id.slice(1)));
    }, 0);
    return prefix + (last + 1);
  }

  function saveRow(list, prefix, existing, fields) {
    if (existing) Object.assign(existing, fields);
    else list.push(Object.assign({ id: nextRowId(list, prefix) }, fields));
    vars.markDirty();
    vars.refresh();
  }

  function calcReferences(tree) {
    var ids = [];
    var rulePrefix = 'dyn:l1:calc_';
    function visit(node) {
      if ('var' in node && node.var.startsWith('calc:')) ids.push(node.var.slice(5));
      if (!('op' in node)) return;
      if (node.op === 'if' && node.cond && Array.isArray(node.cond.groups)) {
        node.cond.groups.forEach(function (rule) {
          if (rule && typeof rule.field === 'string' && rule.field.startsWith(rulePrefix)) {
            ids.push(rule.field.slice(rulePrefix.length));
          }
        });
      }
      node.args.forEach(visit);
    }
    visit(tree);
    return ids;
  }

  function excludedCalcIds(editingId) {
    var calcs = vars.settings.calcs;
    var dependents = new Map();
    calcs.forEach(function (calc) {
      calcReferences(calc.tree).forEach(function (ref) {
        if (!dependents.has(ref)) dependents.set(ref, []);
        dependents.get(ref).push(calc.id);
      });
    });
    var excluded = new Set([editingId == null ? nextRowId(calcs, 'c') : editingId]);
    // Set iteration also visits each newly added dependent, once.
    excluded.forEach(function (id) {
      (dependents.get(id) || []).forEach(function (dependent) { excluded.add(dependent); });
    });
    return excluded;
  }

  function mountKind(next) {
    kind = next;
    Array.prototype.forEach.call(kindButtons, function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-l1-kind') === kind));
    });
    calcBody.textContent = '';
    var editor = vars.editors[kind];
    if (editor) {
      var calc = null;
      if (editingCalc) {
        var stored = editingCalc.tree;
        var tree = stored.op === 'round' ? stored.args[0] : stored;
        if (kind === (tree.op === 'if' ? 'ifelse' : 'arith')) {
          calc = { id: editingCalc.id, label: editingCalc.label, tree: JSON.parse(JSON.stringify(tree)) };
        }
      }
      editor.mount(calcBody, calc, { editingId: editingCalc && editingCalc.id });
    } else {
      calcBody.textContent = 'This kind is not available yet.';
    }
    updateEditorExample();
  }

  // "In the visitor's unit" formats the calculation in the unit picked on this question.
  function fillUnitFrom(stored) {
    unitFrom.textContent = '';
    option(unitFrom, 'No unit', '');
    vars.data.answers.forEach(function (answer) {
      if (answer.unitChoice) option(unitFrom, answer.label, answer.id);
    });
    unitFrom.value = stored || '';
    if (stored && unitFrom.value !== stored) {
      option(unitFrom, 'Question no longer in this funnel', stored);
      unitFrom.value = stored;
    }
    unitFromLabel.hidden = unitFrom.querySelectorAll('option').length < 2;
  }

  function openCalc(calc) {
    editingCalc = calc;
    calcName.value = calc ? calc.label : '';
    fillUnitFrom(calc && calc.unit_from);
    var tree = calc && calc.tree;
    rounding.value = '';
    rounding.removeAttribute('title');
    if (tree && tree.op === 'round') {
      var digits = tree.digits === undefined ? 0 : tree.digits;
      rounding.value = String(digits);
      if (rounding.value === '') rounding.setAttribute('title', 'Rounded to ' + digits + ' decimal places');
      tree = tree.args[0];
    }
    calcEditor.hidden = false;
    mountKind(tree && tree.op === 'if' ? 'ifelse' : 'arith');
    initialCalcTree = calc && JSON.stringify(readTree());
    calcName.focus();
  }

  function readTree() {
    var editor = vars.editors[kind];
    var tree = editor && editor.read(calcBody);
    if (!tree) return null;
    if (rounding.value !== '') return { op: 'round', digits: Number(rounding.value), args: [tree] };
    // A stored precision outside the picker leaves it unselected. Choosing
    // Don't round explicitly selects the first option and removes the wrapper.
    if (rounding.selectedIndex === -1 && editingCalc && editingCalc.tree.op === 'round') {
      return Object.assign({}, editingCalc.tree, { args: [tree] });
    }
    return tree;
  }

  function updateEditorExample() {
    if (!calcEditor.hidden) editorPreview(readTree(), true);
  }

  function closeCalc() {
    calcEditor.hidden = true;
    editingCalc = null;
    editorPreview(null);
  }

  newCalc.addEventListener('click', function () { openCalc(null); });
  Array.prototype.forEach.call(kindButtons, function (button) {
    button.addEventListener('click', function () {
      var next = button.getAttribute('data-l1-kind');
      if (kind !== next) mountKind(next);
    });
  });
  calcEditor.addEventListener('input', updateEditorExample);
  calcEditor.addEventListener('change', updateEditorExample);
  calcEditor.querySelector('[data-l1-cancel]').addEventListener('click', closeCalc);
  function readCalcFields() {
    var label = calcName.value.trim();
    var tree = readTree();
    if (!label || !tree) {
      status.textContent = label ? 'Complete the calculation before saving.' : 'Enter a calculation name.';
      return null;
    }
    var existing = editingCalc;
    var excluded = excludedCalcIds(existing && existing.id);
    if (calcReferences(tree).some(function (id) { return excluded.has(id); })) {
      status.textContent = 'A calculation cannot depend on itself, directly or through a cycle.';
      return null;
    }
    // The controls can normalize a stored tree (for example, an implicit rounding precision).
    var fields = {
      label: existing && calcName.value === existing.label ? existing.label : label,
      tree: existing && JSON.stringify(tree) === initialCalcTree ? existing.tree : tree
    };
    if (unitFrom.value) fields.unit_from = unitFrom.value;
    return fields;
  }

  function applyCalc(fields) {
    var existing = editingCalc;
    if (existing && !fields.unit_from) delete existing.unit_from;
    closeCalc();
    saveRow(vars.settings.calcs, 'c', existing, fields);
  }

  find('[data-l1-save-calc]').addEventListener('click', function () {
    var fields = readCalcFields();
    if (fields) applyCalc(fields);
  });

  function hasCalcEdits() {
    return !calcEditor.hidden && (!editingCalc || calcName.value !== editingCalc.label ||
      unitFrom.value !== (editingCalc.unit_from || '') || JSON.stringify(readTree()) !== initialCalcTree);
  }

  function openTimer(timer) {
    editingTimer = timer;
    timerName.value = timer ? timer.label : '';
    screen.textContent = '';
    vars.data.screens.forEach(function (entry) { option(screen, entry.name + ' first shows', entry.public_id); });
    // A picked trigger instead of a screen: every tap of an "Apply a price list" button starts it again.
    option(screen, ${JSON.stringify(PRICE_LIST_TRIGGER_LABEL)}, ${JSON.stringify(PRICE_LIST_START)});
    screen.value = timer ? timer.start : '';
    var length = timer ? timer.seconds : 0;
    minutes.value = String(Math.floor(length / 60));
    seconds.value = String(length % 60);
    initialTimerValues = timerInputs.map(function (input) { return input.value; });
    timerEditor.hidden = false;
    timerName.focus();
  }

  function hasTimerEdits() {
    return !timerEditor.hidden && timerInputs.some(function (input, index) {
      return input.value !== initialTimerValues[index];
    });
  }

  function applyTimer() {
    var label = timerName.value.trim();
    var start = screen.value;
    var min = Number(minutes.value);
    var sec = Number(seconds.value);
    var total = min * 60 + sec;
    if (!label || !start) {
      status.textContent = label ? 'Choose when the timer starts.' : 'Enter a timer name.';
      return false;
    }
    if (min < 0 || sec < 0 || !Number.isInteger(total) || total < 1 || total > 604800) {
      status.textContent = 'Use a whole number of seconds from 1 to 604800.';
      return false;
    }
    timerEditor.hidden = true;
    saveRow(vars.settings.timers, 't', editingTimer, { label: label, start: start, seconds: total });
    editingTimer = null;
    return true;
  }

  newTimer.addEventListener('click', function () { openTimer(null); });
  ['input', 'change', 'click'].forEach(function (type) { root.addEventListener(type, syncSave); });
  timerEditor.querySelector('[data-l1-cancel]').addEventListener('click', function () { timerEditor.hidden = true; });
  find('[data-l1-save-timer]').addEventListener('click', applyTimer);

  save.addEventListener('click', function () {
    var calc = calcEditor.hidden ? null : readCalcFields();
    if (!calcEditor.hidden && !calc) return;
    // A timer typed and sent with this Save: its form opens again when the save is refused.
    var typedTimer = vars.typedTimer || null;
    vars.typedTimer = null;
    if (hasTimerEdits()) {
      typedTimer = editingTimer;
      if (!applyTimer()) return;
      typedTimer = typedTimer || vars.settings.timers[vars.settings.timers.length - 1];
    }
    if (calc) applyCalc(calc);
    var savingRevision = revision;
    var submitted = JSON.parse(JSON.stringify(vars.settings));
    saving = true;
    save.disabled = true;
    var way = null;
    request('PUT', '', submitted).then(function (response) {
      if (response.ok) {
        savedRevision = response.headers.get('${VARIABLES_REVISION_HEADER}') || savedRevision;
        removedRows.forEach(function (removed, ref) {
          if (removed.at <= savingRevision) { removedRows.delete(ref); return; }
          // Removed while this save ran: what is stored under the id now is the row that was just saved.
          var stored = submitted[ref.indexOf('calc:') === 0 ? 'calcs' : 'timers'].find(function (row) { return row.id === ref.slice(ref.indexOf(':') + 1); });
          if (stored) removed.variable = stored;
        });
        vars.data.settings = submitted;
        cleanRevision = savingRevision;
        typedTimer = null;
        return [hasCalcEdits() || hasTimerEdits() ? 'Unsaved changes' : 'Saved'];
      }
      return response.json().then(function (result) {
        if (result.issues && result.issues.length) {
          var held = putBack(result.issues);
          return result.issues.map(function (issue) {
            return issue.message + (held[issue.path] ? '. It can\\u2019t come back while \\u201c' + held[issue.path] + '\\u201d has its place. Remove that one and save again.' : '');
          });
        }
        // The server says why: a newer save, an older funnel in the way, or something else.
        way = engineWay(result);
        return [result.error || 'Could not save variables.'];
      });
    }).catch(function () {
      return ['Could not save variables.'];
    }).then(function (messages) {
      saving = false;
      syncSave();
      if (revision !== savingRevision) return;
      if (typedTimer && timerEditor.hidden) {
        // Its own Edit button, so the page's other timer fields open with it.
        var edit = find('[data-l1-row="timer:' + typedTimer.id + '"] .table-actions button');
        if (edit) edit.click();
      }
      status.textContent = '';
      messages.forEach(function (message, index) {
        if (index) status.appendChild(element('br'));
        status.appendChild(element('span', message));
      });
      if (way) status.appendChild(way);
    });
  });

  request('GET', '').then(function (response) {
    if (!response.ok) return response.json().then(function (result) {
      // Only these three carry a sentence written for a person; any other failure answers with a bare code word.
      throw { says: [503, 409, 404].indexOf(response.status) !== -1 && result.error };
    });
    savedRevision = response.headers.get('${VARIABLES_REVISION_HEADER}');
    return response.json();
  }).then(function (data) {
    data.ready = data.ready.filter(function (variable) { return variable.group !== 'This moment'; });
    vars.data = data;
    vars.settings = JSON.parse(JSON.stringify(data.settings));
    vars.refresh(true);
    [newCalc, newTimer].forEach(function (button) { button.disabled = false; });
    syncSave();
  }).catch(function (error) {
    // The server says why. Nothing can be added or saved on a list that isn't there.
    status.textContent = error && error.says || 'Could not load variables.';
  });
})();
`;
