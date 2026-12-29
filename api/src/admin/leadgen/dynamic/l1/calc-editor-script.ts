export const calcEditorScript = (v2: boolean) => `
;(function () {
  var vars = window.__L1_VARS__;
  if (!vars) return;

  var operations = {
    add: '+', sub: '\\u2212', mul: '\\u00d7', div: '\\u00f7', pow: 'power',
    days_between: 'days between', add_days: 'add days', add_weeks: 'add weeks',
    months_between: 'months between', add_months: 'add months', mod: 'remainder',
    day_of: 'day of month', month_of: 'month number (1-12)', year_of: 'year', trunc: 'whole part'
  };
  // These steps change the result so far and take no value of their own.
  var unary = { day_of: true, month_of: true, year_of: true, trunc: true };
  var countPrefix = 'count:';

  function append(parent, tag, text) {
    var el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return parent.appendChild(el);
  }

  function button(parent, label, click) {
    var el = append(parent, 'button', label);
    el.setAttribute('type', 'button');
    el.className = 'btn btn-sm btn-outline';
    el.addEventListener('click', click);
    return el;
  }

  function select(parent, label) {
    var el = append(${v2 ? "append(parent, 'label', label)" : "parent"}, 'select');
    el.setAttribute('aria-label', label);
    return el;
  }

  function option(parent, id, label) {
    var el = append(parent, 'option', label);
    el.value = id;
    return el;
  }

  function fillChoices(group, entries, idPrefix, labelPrefix) {
    group.textContent = '';
    entries.forEach(function (entry) {
      option(group, (idPrefix || '') + entry.id, (labelPrefix || '') + entry.label);
    });
  }

  function choices(picker, label, entries, idPrefix, labelPrefix) {
    var group = append(picker, 'optgroup');
    group.setAttribute('label', label);
    fillChoices(group, entries, idPrefix, labelPrefix);
  }

  function availableCalcs(editingId) {
    var excluded = vars.excludedCalcIds(editingId);
    return vars.settings.calcs.filter(function (entry) { return !excluded.has(entry.id); });
  }

  function refreshChoices(bodyEl, editingId) {
    var calcs = availableCalcs(editingId);
    var pickers = bodyEl.querySelectorAll('select[aria-label="Value"]');
    for (var i = 0; i < pickers.length; i++) {
      var picker = pickers[i];
      var selected = picker.value;
      fillChoices(picker.querySelector('optgroup[label="Calculations"]'), calcs, 'calc:');
      fillChoices(picker.querySelector('optgroup[label="Timers"]'), vars.settings.timers, 'timer:');
      picker.value = selected;
      if (selected && !picker.value) {
        picker.value = '';
        picker.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  function mount(bodyEl, calc, context) {
    var editingId = context ? context.editingId : calc && calc.id;

    function notify() {
      bodyEl.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // A single pick can fire both input and change. Tell the tab once, after
    // the new number field or group is available for its live example.
    function watch(control, update) {
      var previous = control.value;
      function change(event) {
        event.stopPropagation();
        if (control.value === previous) return;
        previous = control.value;
        if (update) update();
        notify();
      }
      control.addEventListener('input', change);
      control.addEventListener('change', change);
    }

    function addOperand(row, node) {
      var holder = append(row, 'div');
      holder.setAttribute('data-l1-operand', '');
      var picker = select(holder, 'Value');
      option(picker, '', 'Choose a value');
${v2 ? `      // A hidden answer is not offered; a stored one stays until another value is picked.
      choices(picker, 'Answers', vars.data.answers.filter(function (answer) { return !answer.readOnly || node && answer.id === node['var']; }));` : `      choices(picker, 'Answers', vars.data.answers);`}
      choices(picker, 'Ready-made', vars.data.ready);
      choices(picker, 'Calculations', availableCalcs(editingId), 'calc:');
      choices(picker, 'Timers', vars.settings.timers, 'timer:');
      var multiChoice = vars.data.answers.filter(function (answer) { return answer.multiChoice === true; });
      if (multiChoice.length) choices(picker, 'Count of choices', multiChoice, countPrefix, 'Count of ');
      option(picker, 'number', 'Type a number');
      option(picker, 'group', '( Group )');

      if (node) {
        if ('var' in node) picker.value = node.var;
        else if ('num' in node) picker.value = 'number';
        else if (node.op === 'count_chosen') {
          var answerRef = node.args[0].var;
          var countId = countPrefix + answerRef;
          picker.value = countId;
          // Older saved trees could count a scalar answer. Preserve the saved
          // operand on edit without offering it for a new pick.
          if (!picker.value) {
            vars.data.answers.forEach(function (answer) {
              if (answer.id !== answerRef) return;
              var stored = option(picker, countId, 'Count of ' + answer.label);
              stored.hidden = true;
              stored.disabled = true;
              picker.value = countId;
            });
          }
        }
        else if (operations[node.op]) picker.value = 'group';
        if (!picker.value) picker.value = '';
      }

      var detail;
      function showDetail(stored) {
        if (detail) holder.removeChild(${v2 ? "detail.parentNode === holder ? detail : detail.parentNode" : "detail"});
        detail = null;
        if (picker.value === 'number') {
          detail = append(${v2 ? "append(holder, 'label', 'Number')" : "holder"}, 'input');
          detail.setAttribute('type', 'number');
          detail.setAttribute('step', 'any');
          detail.setAttribute('aria-label', 'Number');
          if (stored) detail.value = stored.num === 0 && 1 / stored.num < 0 ? '-0' : String(stored.num);
          watch(detail);
        } else if (picker.value === 'group') {
          detail = append(holder, 'div');
          detail.setAttribute('data-l1-group', '');
          detail.setAttribute('role', 'group');
          detail.setAttribute('aria-label', 'Group');
          detail.className = 'lg-panel-card';
          addChain(detail, stored);
        }
      }
      showDetail(node);
      watch(picker, function () { showDetail(null); });
      return holder;
    }

    function addChain(host, tree) {
      var rows = append(host, 'div');
      rows.setAttribute('data-l1-chain', '');

      function addRow(op, node) {
        var row = append(rows, 'div');
        row.className = 'lg-list-row';
        var operand = null;
        var remove = null;
        // A step that takes a value shows its own value picker before Remove.
        function showOperand() {
          var needed = !op || !unary[picker.value];
          if (needed && !operand) {
            operand = addOperand(row, node);
            if (remove) row.appendChild(remove);
          } else if (!needed && operand) {
            row.removeChild(operand);
            operand = null;
          }
          node = null;
        }
        if (op) {
          var picker = select(row, 'Operation');
          Object.keys(operations).forEach(function (id) { option(picker, id, operations[id]); });
          picker.value = op;
          watch(picker, showOperand);
        }
        showOperand();
        if (op) remove = button(row, 'Remove', function () { rows.removeChild(row); notify(); });
      }

      // A saved left operand is the preceding steps. A right subtree must
      // stay together in its own group, including trees saved by older editors.
      function addTree(node) {
        if (node && operations[node.op]) {
          addTree(node.args[0]);
          addRow(node.op, node.args[1]);
        } else {
          addRow(null, node);
        }
      }

      addTree(tree);
      button(host, '+ Step', function () { addRow('add', null); notify(); });
    }

    bodyEl.textContent = '';
    addChain(bodyEl, calc && calc.tree);
    var expression = append(bodyEl, 'output');
    expression.setAttribute('data-l1-expression', '');
    expression.setAttribute('aria-label', 'Calculation order');
    read(bodyEl);
  }

  function readOperand(row) {
    var picker = row.querySelector('select[aria-label="Value"]');
    var id = picker.value;
    if (!id) return { tree: null, text: 'Choose a value' };
    if (id === 'group') return readChain(row.querySelector('[data-l1-group]'));
    if (id === 'number') {
      var raw = row.querySelector('input[aria-label="Number"]').value;
      var number = Number(raw);
      return { tree: raw.trim() !== '' && isFinite(number) ? { num: number } : null, text: raw || 'Number' };
    }
    var tree = id.indexOf(countPrefix) === 0
      ? { op: 'count_chosen', args: [{ var: id.slice(countPrefix.length) }] } : { var: id };
    var options = picker.querySelectorAll('option');
    for (var i = 0; i < options.length; i++) {
      if (options[i].value === id) return { tree: tree, text: options[i].textContent };
    }
  }

  function readChain(host) {
    var rows = host.querySelector('[data-l1-chain]').children;
    var result = readOperand(rows[0]);
    for (var i = 1; i < rows.length; i++) {
      var op = rows[i].querySelector('select[aria-label="Operation"]').value;
      if (unary[op]) {
        result = { tree: result.tree && { op: op, args: [result.tree] }, text: '(' + result.text + ': ' + operations[op] + ')' };
        continue;
      }
      var right = readOperand(rows[i]);
      result = {
        tree: result.tree && right.tree ? { op: op, args: [result.tree, right.tree] } : null,
        text: '(' + result.text + ' ' + operations[op] + ' ' + right.text + ')'
      };
    }
    return result;
  }

  function read(bodyEl) {
    var expression = bodyEl && bodyEl.querySelector('[data-l1-expression]');
    if (!expression) return null;
    var result = readChain(bodyEl);
    expression.textContent = result.text;
    expression.hidden = !bodyEl.querySelector('select[aria-label="Operation"]');
    return result.tree;
  }

  vars.editors.arith = { mount: mount, read: read, refreshChoices: refreshChoices };
})();
`;

export const L1_CALC_EDITOR_SCRIPT = calcEditorScript(true);
