// The Variables tab exposes its calculation editors through mount/read/refreshChoices.
// The two lookup operations keep the same sample preview, rounding and save lifecycle.
export const LOOKUP_EDITORS_SCRIPT = String.raw`
  function installLookupEditors() {
    var native = vars.editors.arith, conditional = vars.editors.ifelse;
    var arithmetic = calcEditor.querySelector('[data-l1-kind="arith"]');
    var ifElse = calcEditor.querySelector('[data-l1-kind="ifelse"]');
    var rounding = calcEditor.querySelector('[aria-label="Round to"]');
    var numericRound;
    var kinds = [arithmetic, ifElse];
    var selected, editingId, readLookup;
    var catalog = { answer_words: 'Words per answer', points_total: 'Total of points' };

    function showKind(kind) {
      selected = kind;
      kinds.forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-l1-kind') === kind));
      });
    }
    function optionsFor(select, items, stored, placeholder) {
      option(select, '', placeholder);
      items.forEach(function (item) { option(select, item.id, item.label); });
      if (stored && !items.some(function (item) { return item.id === stored; })) option(select, stored, stored + ' (kept)');
      select.value = stored || '';
    }
    function labelInput(parent, label, tag) {
      var wrapper = add(parent, 'label', label);
      wrapper.className = 'form-label';
      var input = add(wrapper, tag);
      input.className = tag === 'select' ? 'form-select' : 'form-input';
      input.setAttribute('aria-label', label);
      return input;
    }
    // A hidden answer is not offered; one the stored calculation holds stays.
    function offered(stored) {
      return vars.data.answers.filter(function (answer) { return !answer.readOnly || stored.indexOf(answer.id) !== -1; });
    }
    function sectionChoices(ref) {
      var source = vars.data.answers.find(function (answer) { return answer.id === ref; });
      return source && source.choices || [];
    }

    // The stored keys are answer values, not the possibly translated display labels.
    // An untouched suggested answer has no row in the saved lookup.
    function mappingTable(parent, stored, choices, numeric) {
      var card = add(parent, 'div');
      card.className = 'values-mapping';
      var table = add(card, 'table');
      table.className = 'table';
      var title = numeric ? 'Points for each answer' : 'Answer → words shown';
      table.setAttribute('aria-label', title);

      var titles = add(table, 'tr');
      add(titles, 'th', 'Answer');
      add(titles, 'th', numeric ? 'Points' : 'Words shown');
      add(titles, 'th');
      var rows = [];
      var byValue = new Map(choices.map(function (choice) { return [choice.value, choice.label]; }));
      var valueAttr = numeric ? 'data-p15-point' : 'data-p15-word';

      function row(key, mapped, suggested) {
        var tr = add(table, 'tr');
        var name = add(tr, 'td'), keyInput;
        if (suggested) { name.textContent = byValue.get(key); }
        else {
          keyInput = add(name, 'input');
          keyInput.className = 'form-input';
          keyInput.setAttribute('aria-label', 'Answer');
          keyInput.value = key;
        }
        var cell = add(tr, 'td'), value = add(cell, numeric ? 'input' : 'textarea');
        value.className = 'form-input';
        value.setAttribute(valueAttr, key);
        value.setAttribute('aria-label', (numeric ? 'Points for ' : 'Words shown for ') + (byValue.get(key) || key || 'answer'));
        if (numeric) { value.type = 'number'; value.setAttribute('step', 'any'); }
        else { value.setAttribute('maxlength', '60'); value.setAttribute('rows', '1'); }
        value.value = mapped ? String(stored[key]) : '';
        var item = { row: tr, key: key, keyInput: keyInput, value: value, mapped: mapped };
        rows.push(item);
        action(add(tr, 'td'), 'Remove', function () {
          rows.splice(rows.indexOf(item), 1);
          table.removeChild(tr);
          notify(body);
        });
      }
      Object.keys(stored).forEach(function (key) { row(key, true, byValue.has(key)); });
      byValue.forEach(function (_, key) { if (!Object.hasOwn(stored, key)) row(key, false, true); });
      action(card, '+ Add answer', function () { row('', false, false); rows[rows.length - 1].keyInput.focus(); }).className = 'values-add';
      return function () {
        var result = Object.create(null);
        for (var item of rows) {
          var key = item.keyInput ? item.keyInput.value : item.key;
          var raw = item.value.value;
          if (item.keyInput && key && (!item.mapped || key !== item.key) && !raw.trim()) {
            current.missingMapping = { field: item.value, message: numeric ? 'Enter the points.' : 'Enter the words.' };
            return null;
          }
          if (!item.mapped && raw === '') continue;
          if (numeric && raw === '') continue;
          if ((!key && !item.mapped) || Object.hasOwn(result, key)) return null;
          if (numeric && !Number.isFinite(Number(raw))) return null;
          result[key] = numeric ? Number(raw) : raw;
        }
        return result;
      };
    }

    function wordsEditor(tree) {
      var heading = add(body, 'fieldset');

      var from = labelInput(heading, 'From', 'select');
      var ready = vars.data.ready.filter(function (item) {
        return item.valueType === 'text' && /^ready:(link_|ad_|click_)/.test(item.id);
      });
      optionsFor(from, offered(tree ? [tree.args[0].var] : []).concat(ready), tree && tree.args[0].var, 'Choose a value');
      var list = add(heading, 'div');
      var read = mappingTable(list, tree ? tree.lookup.words : {}, sectionChoices(from.value), false);
      from.addEventListener('change', function () {
        var words = read();
        if (!words) return;  // Keep incomplete draft rows visible to finish.
        list.textContent = '';
        read = mappingTable(list, words, sectionChoices(from.value), false);
      });
      var fallback = labelInput(heading, 'When empty', 'textarea');
      fallback.setAttribute('rows', '1');
      fallback.value = tree ? tree.lookup.when_empty : '';
      return function () {
        var words = read();
        if (!from.value || !words) return null;
        // Keep optional metadata and existing key order on an edit to just one subfield.
        return Object.assign({}, tree || { op: 'answer_words' }, {
          args: [Object.assign({}, tree && tree.args[0], { var: from.value })],
          lookup: Object.assign({}, tree && tree.lookup, { words: words, when_empty: fallback.value })
        });
      };
    }

    function pointsEditor(tree) {
      var group = add(body, 'fieldset');
      add(group, 'legend', 'Questions to add');
      var picked = tree ? tree.args.map(function (arg) { return arg.var; }) : [];
      var sources = offered(picked);
      picked.forEach(function (ref) {
        if (!sources.some(function (answer) { return answer.id === ref; })) sources.push({ id: ref, label: ref + ' (kept)' });
      });
      var readers = new Map();
      sources.forEach(function (source) {
        var ref = source.id;
        var row = add(group, 'div'), label = add(row, 'label');
        var check = add(label, 'input');
        check.type = 'checkbox';
        check.setAttribute('type', 'checkbox');
        check.setAttribute('data-p15-points-question', ref);
        add(label, 'span', source.label);
        label.appendChild(check);
        check.checked = picked.indexOf(ref) !== -1;
        var holder = add(row, 'div');
        function table() {
          holder.hidden = !check.checked;
          if (check.checked && !readers.has(ref)) {
            var stored = tree && tree.lookup.points[ref] || {};
            readers.set(ref, mappingTable(holder, stored, source.choices || [], true));
          }
        }
        table();
        check.addEventListener('change', function () {
          if (check.checked && picked.indexOf(ref) === -1) {
            if (picked.length === 20) { check.checked = false; status.textContent = 'Choose up to 20 questions.'; return; }
            picked.push(ref);
          } else if (!check.checked) { picked = picked.filter(function (id) { return id !== ref; }); }
          table();
        });
      });
      return function () {
        if (!picked.length) return null;
        var points = Object.create(null);
        for (var ref of picked) {
          var values = readers.get(ref)();
          if (!values) return null;
          points[ref] = values;
        }
        return Object.assign({}, tree || { op: 'points_total' }, {
          args: picked.map(function (ref) { return { var: ref }; }), lookup: { points: points }
        });
      };
    }

    function mountLookup(kind, tree) {
      body.textContent = '';
      readLookup = kind === 'answer_words' ? wordsEditor(tree) : pointsEditor(tree);
      showKind(kind);
    }
    function storedCalc() {
      var calc = vars.settings && vars.settings.calcs.find(function (item) { return item.id === editingId; });
      if (!calc) return null;
      return Object.assign({}, calc, { tree: calc.tree.op === 'round' ? calc.tree.args[0] : calc.tree });
    }
    vars.editors.arith = {
      mount: function (slot, calc, context) {
        editingId = context.editingId;
        var tree = calc && calc.tree;
        if (tree && Object.hasOwn(catalog, tree.op)) return mountLookup(tree.op, tree);
        readLookup = null;
        native.mount(slot, calc, context);
        showKind('arith');
      },
      read: function (slot) { return readLookup ? readLookup() : native.read(slot); },
      refreshChoices: function (slot, id) { if (!readLookup) native.refreshChoices(slot, id); }
    };
    vars.editors.ifelse = Object.assign({}, conditional, {
      mount: function (slot, calc, context) {
        editingId = context.editingId;
        readLookup = null;
        conditional.mount(slot, calc, context);
        showKind('ifelse');
      }
    });
    arithmetic.addEventListener('click', function () {
      if (!readLookup) return;
      var calc = storedCalc();
      readLookup = null;
      native.mount(body, calc && !Object.hasOwn(catalog, calc.tree.op) && calc.tree.op !== 'if' ? calc : null, { editingId: editingId });
      showKind('arith');
      notify(body);
    });
    function restoreRound() {
      if (numericRound === undefined) return;
      rounding.value = numericRound.value;
      if (numericRound.index === -1) rounding.selectedIndex = -1;
      numericRound = undefined;
    }
    arithmetic.addEventListener('click', restoreRound);
    ifElse.addEventListener('click', restoreRound);
    Object.keys(catalog).forEach(function (kind) {
      var button = action(calcEditor, catalog[kind], function () {
        if (selected === kind) return;
        if (selected === 'ifelse') arithmetic.click();  // Use the tab's active editor and sample preview.
        var calc = storedCalc();
        // A previous arithmetic round consumes numbers. A newly chosen words
        // expression must return the mapped string for both preview and visitors.
        if (kind === 'answer_words') {
          numericRound = { value: rounding.value, index: rounding.selectedIndex };
          rounding.value = '';
        } else restoreRound();
        mountLookup(kind, calc && calc.tree.op === kind ? calc.tree : null);
        notify(body);
      });
      button.setAttribute('data-l1-kind', kind);
      calcEditor.insertBefore(button, body);
      kinds.push(button);
    });
    var kindGroup = document.createElement('fieldset');
    calcEditor.insertBefore(kindGroup, arithmetic);
    add(kindGroup, 'legend', 'Kind');
    kinds.forEach(function (button) { kindGroup.appendChild(button); });
    function current() {
      current.missingMapping = null;
      return [selected, selected === 'ifelse' ? conditional.read(body) : vars.editors.arith.read(body)];
    }
    current.opened = function () { numericRound = undefined; };
    return current;
  }`;
