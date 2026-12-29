import { TRIM_ROWS } from "../../condition-rows";

export const ifEditorScript = (v2: boolean) => `
;(function () {
  var vars = window.__L1_VARS__;
  if (!vars) return;

  function append(parent, tag, text) {
    var el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return parent.appendChild(el);
  }

  function option(parent, id, label) {
    append(parent, 'option', label).value = id;
  }

  function choices(picker, label, entries, prefix) {
    var group = append(picker, 'optgroup');
    group.setAttribute('label', label);
    entries.forEach(function (entry) { option(group, (prefix || '') + entry.id, entry.label); });
  }

  function availableCalcs(editingId) {
    var excluded = vars.excludedCalcIds(editingId);
    return vars.settings.calcs.filter(function (calc) { return !excluded.has(calc.id); });
  }

  function currentRuleFields(serverFields, editingId) {
    var calcPrefix = 'dyn:l1:calc_';
    var timerPrefix = 'dyn:l1:timer_';
    var fields = serverFields.filter(function (field) {
      return field.internal_field.indexOf(calcPrefix) !== 0 && field.internal_field.indexOf(timerPrefix) !== 0;
    });
    availableCalcs(editingId).forEach(function (calc) {
      fields.push({ internal_field: calcPrefix + calc.id, label: calc.label + ' (calculation)', group: 'question' });
    });
    vars.settings.timers.forEach(function (timer) {
      fields.push({
        internal_field: timerPrefix + timer.id + '_ended', label: timer.label + ' has ended', group: 'question',
        choices: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }],
        stored_choices: [{ label: 'Yes', stored: true }, { label: 'No', stored: false }]
      });
    });
    return fields;
  }

${v2 ? `  // A hidden answer gives a calculation no value. A stored one stays until another value is picked.
  function fillPicker(picker, calcs, kept) {` : `  function fillPicker(picker, calcs) {`}
    picker.textContent = '';
    option(picker, '', 'Choose a value');
    choices(picker, 'Answers', vars.data.answers${v2 ? `.filter(function (answer) { return !answer.readOnly || answer.id === kept; })` : ""});
    choices(picker, 'Ready-made', vars.data.ready);
    choices(picker, 'Calculations', calcs, 'calc:');
    choices(picker, 'Timers', vars.settings.timers, 'timer:');
    option(picker, 'number', 'Type a number');
    option(picker, 'text', 'Type text');
  }

  function refreshChoices(bodyEl, editingId) {
    var calcs = availableCalcs(editingId);
    var groups = bodyEl.querySelectorAll('[data-l1-then], [data-l1-else]');
    for (var i = 0; i < groups.length; i++) {
      var picker = groups[i].querySelector('select');
      var selected = picker.value;
      fillPicker(picker, calcs${v2 ? `, selected` : ""});
      picker.value = selected;
      if (selected && !picker.value) {
        picker.value = '';
        picker.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  function onEdit(control, listener) {
    control.addEventListener('input', listener);
    control.addEventListener('change', listener);
  }

  function mount(bodyEl, calc, context) {
    var editingId = context ? context.editingId : calc && calc.id;
    bodyEl.textContent = '';
    var tree = calc && calc.tree.op === 'if' ? calc.tree : null;
    var calcs = availableCalcs(editingId);

    function section(attribute, label) {
      var group = append(bodyEl, 'div');
      group.setAttribute(attribute, '');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', label);
      append(group, 'strong', label);
      return group;
    }

    // Both input and change can report one pick. Notify the tab once its
    // controls and the value read by the example are up to date.
    function changedValue(control, update) {
      var previous = control.value;
      return function (event) {
        event.stopPropagation();
        if (control.value === previous) return;
        previous = control.value;
        if (update) update();
        bodyEl.dispatchEvent(new Event('input', { bubbles: true }));
      };
    }

    var condEl = section('data-l1-if-cond', 'If');
    var outEl = append(bodyEl, 'input');
    outEl.setAttribute('type', 'hidden');
    outEl.setAttribute('data-l1-if-out', '');
    var builder = window.lgRulesBuilder;
    if (builder) {
      var rawJson = JSON.stringify(tree && tree.cond || { groups: [] });
      var fields = currentRuleFields(vars.data.rule_fields, editingId);
      var mounted = builder.mount(condEl, rawJson, outEl, { fields: fields, match: 'all'${v2 ? `, listedFieldsOnly: true` : ""} });
      // Mount can name and reorder legacy OR clusters. Keep the stored JSON
      // until a condition edit, including when only a result changes.
      outEl.value = rawJson;
${v2 ? `      var modal = condEl;
      function qs(parent, selector) { return parent.querySelector(selector); }
      function qsa(parent, selector) { return parent.querySelectorAll(selector); }
      function txt(el, words) { if (el) el.textContent = words; }
      ${TRIM_ROWS}
      function dress() {
        trimRows();
        Array.prototype.forEach.call(qsa(condEl, 'select'), function (box) {
          var picked = box.options[box.selectedIndex];
          if (picked) {
            if (picked.value === 'choice' && box.classList.contains('lg-rb-vtype')) picked.textContent = 'Answer';
            box.title = picked.textContent;
            if (box.classList.contains('lg-rb-field') || box.classList.contains('lg-rb-answer')) box.setAttribute('data-own-entry', '');
          }
        });
      }
      dress();
      outEl.addEventListener('input', dress);
      var nothing = append(condEl, 'p');
      nothing.className = 'form-help';
      function sayNothing() {
        nothing.textContent = fields.some(function (field) { return !field.hidden; }) ? '' : 'Nothing to compare yet: add a question to this funnel first.';
        nothing.hidden = !nothing.textContent;
      }
      sayNothing();
` : ""}      var conditionChanged = changedValue(outEl);
      onEdit(outEl, conditionChanged);
      onEdit(condEl, conditionChanged);

      // Draft calculations are immediately available. Refresh the quote's question
      // fields on open without replacing the draft or rewinding edited conditions.
      fetch('/api/admin/leadgen/dyn/l1/variables?quote_id=' + encodeURIComponent(vars.quoteId),
        { method: 'GET', credentials: 'same-origin' }).then(function (response) {
        return response.ok ? response.json() : null;
      }).then(function (data) {
        if (condEl.parentNode !== bodyEl || !data || !Array.isArray(data.rule_fields)) return;
        var updated = currentRuleFields(data.rule_fields, editingId);
        if (JSON.stringify(updated) === JSON.stringify(fields)) return;
        fields.length = 0;
        Array.prototype.push.apply(fields, updated);
${v2 ? `        sayNothing();
` : ""}        if (mounted.setMatch && condEl.querySelector('.lg-rb-field')) {
          var current = outEl.value;
          mounted.setMatch('all');${v2 ? "\n          dress();" : ""}
          outEl.value = current;
        }
      }).catch(function () { /* The question fields from this tab are still available. */ });
    } else {
      condEl.textContent = 'The condition picker could not load.';
    }

    function result(attribute, label, node) {
      var group = section(attribute, label);
      var picker = append(group, 'select');
      picker.setAttribute('aria-label', 'Value');
      fillPicker(picker, calcs${v2 ? `, node && node['var']` : ""});
      if (node) {
        if ('var' in node) picker.value = node.var;
        else if ('num' in node) picker.value = 'number';
        else if ('text' in node) picker.value = 'text';
        if (!picker.value) picker.value = '';
      }

      var input;
      function showLiteral(stored) {
        if (input) group.removeChild(${v2 ? "input.parentNode" : "input"});
        input = null;
        var kind = picker.value;
        if (kind !== 'number' && kind !== 'text') return;
        input = append(${v2 ? "append(group, 'label', kind === 'number' ? 'Number' : 'Text')" : "group"}, 'input');
        input.setAttribute('type', kind);
        input.setAttribute('aria-label', kind === 'number' ? 'Number' : 'Text');
        if (kind === 'number') {
          input.setAttribute('step', 'any');
          if (stored) input.value = stored.num === 0 && 1 / stored.num < 0 ? '-0' : String(stored.num);
        } else if (stored) {
          input.value = stored.text;
          // Single-line inputs strip line breaks from a saved text result.
          if (input.value !== stored.text) input.setAttribute('data-l1-original-text', stored.text);
        }
        onEdit(input, changedValue(input, function () { input.removeAttribute('data-l1-original-text'); }));
      }
      showLiteral(node);
      onEdit(picker, changedValue(picker, function () { showLiteral(null); }));
    }

    result('data-l1-then', 'Then', tree && tree.args[0]);
    result('data-l1-else', 'Else', tree && tree.args[1]);
  }

  function readResult(group) {
    var id = group.querySelector('select').value;
    if (!id) return null;
    if (id !== 'number' && id !== 'text') return { var: id };
    var input = group.querySelector('input');
    if (!input) return null;
    var value = input.getAttribute('data-l1-original-text') || input.value;
    if (value.trim() === '') return null;
    if (id === 'text') return { text: value };
    var num = Number(value);
    return isFinite(num) ? { num: num } : null;
  }

  function read(bodyEl) {
    var out = bodyEl.querySelector('[data-l1-if-out]');
    var builder = window.lgRulesBuilder;
    if (!builder || !out) return null;
    var parsed = builder.parseConditions(out.value);
    if (!parsed.ok || !parsed.rows.some(function (row) { return !row.values || row.values.length > 0; })) return null;
    var thenNode = readResult(bodyEl.querySelector('[data-l1-then]'));
    var elseNode = readResult(bodyEl.querySelector('[data-l1-else]'));
    if (!thenNode || !elseNode) return null;
    return { op: 'if', cond: JSON.parse(out.value), args: [thenNode, elseNode] };
  }

  vars.editors.ifelse = { mount: mount, read: read, refreshChoices: refreshChoices };
})();
`;

export const L1_IF_EDITOR_SCRIPT = ifEditorScript(true);
