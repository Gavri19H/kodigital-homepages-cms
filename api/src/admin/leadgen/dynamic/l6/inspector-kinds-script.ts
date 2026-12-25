import { defaultVisualProps } from "../../../../public/leadgen/dynamic/l6/visual-model";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { cycleChoicesPath, visualFormatScriptFor, visualQuoteContextScript } from "./inspector-formats";

const defaults = Object.fromEntries((["line", "bars", "scale", "ring", "cycle"] as const)
  .map(kind => [kind, defaultVisualProps(kind)]));

// l6_visual loads the shared picker before this group registers.
export const visualKindsInspectorScript = (v2: boolean) => `(function () {
  'use strict';
  var defaults = ${JSON.stringify(defaults).replace(/</g, "\\u003c")};
  var valueToken = ${new RegExp(`^${SPAN_TOKEN_RE.source}$`)};
  var tokens = ${SPAN_TOKEN_RE};
  ${visualQuoteContextScript}
  ${visualFormatScriptFor(v2)}

  function own(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // Compare the form to its own display baseline. A field can show a default,
  // a trimmed value or only part of a stored object (for example a date).
  function mergeEdits(stored, before, after) {
    var result = JSON.parse(JSON.stringify(stored || {}));
    Object.keys(before).forEach(function (key) {
      if (!own(after, key)) delete result[key];
    });
    Object.keys(after).forEach(function (key) {
      var from = before[key], to = after[key];
      if (same(from, to)) return;
      if (from && to && typeof from === 'object' && typeof to === 'object' && !Array.isArray(from) && !Array.isArray(to)) {
        result[key] = mergeEdits(result[key], from, to);
      } else result[key] = to;
    });
    return result;
  }

  function each(scope, selector, visit) {
    Array.prototype.forEach.call(scope.querySelectorAll(selector), visit);
  }

  function field(block, key) {
    return block.querySelector('#lg-l6-detail-' + key);
  }

  function segment(block, key, value) {
    var options = block.querySelectorAll('[name="lg-l6-detail-' + key + '"]');
    for (var i = 0; i < options.length; i++) {
      if (value !== undefined) options[i].checked = options[i].value === value;
      else if (options[i].checked) return options[i].value;
    }
  }

  function readNumber(input) {
    var raw = input.value.trim();
    var n = Number(raw);
    return raw !== '' && isFinite(n) ? n : undefined;
  }

  function whole(input, fallback) {
    var n = readNumber(input);
    return Math.max(Number(input.getAttribute('min')),
      Math.min(Number(input.getAttribute('max')), n === undefined ? fallback : Math.round(n)));
  }

  function spansOf(input) {
    try {
      var spans = JSON.parse(input.getAttribute('data-dyn-spans') || '{}');
      return spans && typeof spans === 'object' && !Array.isArray(spans) ? spans : {};
    } catch (error) { return {}; }
  }

  function nodeSpans(props) {
    return (props.dyn && props.dyn.vars && props.dyn.vars.spans) || {};
  }

  function eachActive(root, selector, visit) {
    var block = root.l6Block;
    if (!block) return;
    each(block, selector, function (input) {
      // Save may collect an entire tab while it is hidden. Only omit the
      // dormant rows and annotation controls inside this kind's block.
      for (var el = input; el !== block; el = el.parentNode) {
        if (el.hidden) return;
      }
      visit(input);
    });
  }

  function syncSpans(root, spans) {
    var json = JSON.stringify(spans);
    root.l6OriginalSpans = JSON.parse(json);
    each(root.l6Block, '[data-l6-span-text]', function (input) { input.setAttribute('data-dyn-spans', json); });
  }

  // Same merge as l6_visual's messages. The two groups share one node's keys.
  function mergeTextSpans(root, props) {
    var stored = nodeSpans(props);
    eachActive(root, '[data-l6-span-text]', function (input) {
      var local = spansOf(input);
      input.value.replace(tokens, function (token, key) {
        var picked = own(local, key) && local[key];
        var original = own(root.l6OriginalSpans, key) && root.l6OriginalSpans[key];
        if (picked && typeof picked.var === 'string' &&
            (!own(stored, key) || !original || original.var !== picked.var || original.format !== picked.format ||
            l6Formats.restore(root.l6Owner, key, picked, stored[key]))) {
          props.dyn = props.dyn || {};
          props.dyn.vars = props.dyn.vars || {};
          props.dyn.vars.spans = stored;
          Object.defineProperty(stored, key, { value: picked, writable: true, configurable: true, enumerable: true });
        }
        return token;
      });
    });
    syncSpans(root, stored);
  }

  function setPicked(input, ref, format) {
    input.value = ref ? '{{v:s1}}' : '';
    input.setAttribute('data-dyn-spans', ref ? JSON.stringify({ s1: { var: ref, format: format } }) : '{}');
  }

  function pickedValue(input) {
    var match = valueToken.exec(input.value);
    var spans = spansOf(input);
    var span = match && own(spans, match[1]) && spans[match[1]];
    return span && typeof span.var === 'string' ? span : undefined;
  }

  function pickedRef(input) {
    var value = pickedValue(input);
    return value && value.var;
  }

  function setPair(pair, value) {
    var input = pair.querySelector('[data-l6-literal]');
    var num = value && value.num;
    setPicked(pair.querySelector('[data-dyn-pick-only]'), value && value.var, value && value.format);
    if (input.getAttribute('type') === 'date') {
      var date = new Date(num);
      input.value = typeof num === 'number' && isFinite(date.getTime()) ? date.toISOString().split('T')[0] : '';
      // A date control cannot display the time of day in an existing epoch.
      input.l6Epoch = num;
      input.l6Day = input.value;
    } else input.value = typeof num === 'number' ? String(num) : '';
  }

  function readPair(pair) {
    var value = pickedValue(pair.querySelector('[data-dyn-pick-only]'));
    if (value) return value;
    var input = pair.querySelector('[data-l6-literal]');
    var num;
    if (input.getAttribute('type') === 'date') {
      num = input.l6Day === input.value && typeof input.l6Epoch === 'number'
        ? input.l6Epoch : input.valueAsNumber;
    } else num = readNumber(input);
    return typeof num === 'number' && isFinite(num) ? { num: num } : undefined;
  }

  function setText(input, text) {
    input.value = text;
    input.l6BeforePick = null;
    input.closest('[data-l6-text-row]').querySelector('[data-l6-text-status]').textContent = '';
  }

  function setAnnotation(block, name, value) {
    var anchor = value && (name === 'zone' ? value.after : value.point);
    field(block, name).value = !value ? 'off' : anchor === 'end' ? 'end' : 'point';
    // Stored point indices start at zero. The first point in Studio is point 1.
    field(block, name + '-point').value = String(typeof anchor === 'number' ? anchor + 1 : 1);
    setText(field(block, name + '-text'), value ? (name === 'zone' ? value.label : value.text) : '');
  }

  function annotation(block, name, points) {
    var mode = field(block, name).value;
    var row = block.querySelector('[data-l6-annotation="' + name + '"]');
    row.querySelector('[data-l6-annotation-fields]').hidden = mode === 'off';
    row.querySelector('[data-l6-point-number]').hidden = mode !== 'point';
    var point = field(block, name + '-point');
    point.setAttribute('max', String(points));
    if (mode === 'off') return;
    var number = readNumber(point);
    var anchor = mode === 'end' ? 'end' : Math.round(number === undefined ? 1 : number) - 1;
    var text = field(block, name + '-text').value;
    return name === 'zone' ? { after: anchor, label: text } : { point: anchor, text: text };
  }

  // "Words at start and end" shows its two words; other label settings keep them hidden and unsaved.
  function showWords(block) {
    block.querySelector('[data-l6-words]').hidden = segment(block, 'labels') !== 'words';
  }

  function setLine(block, line) {
    setPair(field(block, 'from-date').closest('[data-l6-value-pair]'), line.from_date);
    setPair(field(block, 'to-date').closest('[data-l6-value-pair]'), line.to_date);
    segment(block, 'shape', line.shape);
    field(block, 'points').value = String(line.points);
    segment(block, 'labels', line.labels);
    setText(field(block, 'start-word'), line.start_word || '');
    setText(field(block, 'end-word'), line.end_word || '');
    showWords(block);
    field(block, 'area').checked = line.area;
    field(block, 'gradient').checked = line.gradient;
    ['zone', 'callout'].forEach(function (name) {
      setAnnotation(block, name, line[name]);
      annotation(block, name, line.points);
    });
  }

  function readLine(block) {
    var line = { shape: segment(block, 'shape'), points: whole(field(block, 'points'), defaults.line.line.points),
      labels: segment(block, 'labels'), area: field(block, 'area').checked, gradient: field(block, 'gradient').checked };
    var from = readPair(field(block, 'from-date').closest('[data-l6-value-pair]'));
    var to = readPair(field(block, 'to-date').closest('[data-l6-value-pair]'));
    if (from) line.from_date = from;
    if (to) line.to_date = to;
    showWords(block);
    if (line.labels === 'words') {
      var startWord = field(block, 'start-word').value;
      var endWord = field(block, 'end-word').value;
      if (startWord) line.start_word = startWord;
      if (endWord) line.end_word = endWord;
    }
    ['zone', 'callout'].forEach(function (name) {
      var value = annotation(block, name, line.points);
      if (value) line[name] = value;
    });
    return line;
  }

  function showCentre(block) {
    var mode = field(block, 'centre').value;
    each(block, '[data-l6-centre]', function (row) { row.hidden = row.getAttribute('data-l6-centre') !== mode; });
    var key = field(block, 'picture').value;
    var img = block.querySelector('[data-l6-picture-preview]');
    img.hidden = !key;
    if (key) img.setAttribute('src', key.charAt(0) === '/' ? key : '/media/' + key);
    else img.removeAttribute('src');
  }

  function setRing(block, centre) {
    field(block, 'centre').value = centre.picture ? 'picture' : centre.emoji ? 'emoji' : '';
    field(block, 'emoji').value = centre.emoji || '';
    field(block, 'picture').value = centre.picture || '';
    setText(field(block, 'word'), centre.word || '');
    showCentre(block);
  }

  // Include the selected arm even while its input is empty, so changing the
  // selector is distinguishable from leaving a stored empty centre alone.
  function readRing(block) {
    var centre = {};
    var mode = field(block, 'centre').value;
    if (mode === 'emoji' || mode === 'picture') centre[mode] = field(block, mode).value;
    var word = field(block, 'word').value;
    if (word) centre.word = word;
    return centre;
  }

  function pickPicture(block) {
    var input = field(block, 'picture');
    if (typeof openMediaPicker !== 'function') return;
    openMediaPicker({ input: input, onpick: function () {
      showCentre(block);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } });
  }

  function listOp(op) { return op === 'in' || op === 'has_any'; }

  function conditionControls(row) {
    var ref = pickedRef(row.querySelector('[data-dyn-pick-only]'));
    var always = row.querySelector('[data-l6-always]');
    var never = row.querySelector('[data-l6-never]');
    var unlit = !ref && !!row.l6Condition && row.l6Condition.never === true;
    always.setAttribute('aria-pressed', String(!ref && !unlit));
    always.disabled = !ref && !unlit;
    never.setAttribute('aria-pressed', String(unlit));
    never.disabled = unlit;
    row.querySelector('[data-l6-comparison]').hidden = !ref;
    if (!ref) return;
    var op = row.querySelector('[data-l6-condition-operator]').value;
    var many = listOp(op);
    var select = row.querySelector('[data-l6-condition-value]');
    if (many) select.setAttribute('multiple', '');
    else select.removeAttribute('multiple');
    select.textContent = '';
    var load = row.closest('[data-dyn-group]').l6ChoiceLoad;
    var choices = load && load.choices && load.choices[ref] || [];
    var saved = row.l6Condition;
    var values = saved.var === ref ? [].concat(saved.value) : [];
    if (!many) values = values.slice(0, 1);
    var keys = values.map(String);
    function append(value, label, selected, disabled) {
      var option = document.createElement('option');
      option.value = value === undefined ? '' : String(value);
      option.l6Value = value;
      option.textContent = label;
      option.disabled = disabled;
      select.appendChild(option);
      option.selected = selected;
    }
    if (!many) append(undefined, 'Choose an answer', !values.length, true);
    choices.forEach(function (choice) {
      append(choice.value, choice.label, keys.indexOf(String(choice.value)) !== -1, false);
    });
    // A removed answer or an older literal stays visible on its original condition.
    if (saved.op === op) values.forEach(function (value) {
      if (!choices.some(function (choice) { return String(choice.value) === String(value); })) {
        append(value, 'Saved value (' + value + ')', true, true);
      }
    });
    if (!many && keys.length) select.value = keys[0];
    select.disabled = !choices.length;
    var help = row.querySelector('[data-l6-values-help]');
    if (ref.indexOf('answer:') !== 0) help.textContent = 'Pick a question with answer choices to change this condition.';
    else if (!load || !load.quote) help.textContent = 'Choose a quote to see its answer choices.';
    else if (load.error) help.textContent = 'Could not load answers. Open + Variable to retry.';
    else if (!load.choices) help.textContent = 'Loading answer choices...';
    else if (!choices.length) help.textContent = 'Pick a question with answer choices to change this condition.';
    else if (saved.var !== ref) help.textContent = 'Choose an answer to apply this condition.';
    else help.textContent = many ? 'Select one or more answers.' : '';
  }

  function setCondition(row, lit) {
    row.l6Condition = lit;
    setPicked(row.querySelector('[data-dyn-pick-only]'), lit.var);
    row.querySelector('[data-l6-condition-operator]').value = lit.op || 'eq';
    conditionControls(row);
  }

  function editCondition(event) {
    var row = event.target.closest('[data-l6-row]');
    var picked = row.querySelector('[data-dyn-pick-only]');
    var op = row.querySelector('[data-l6-condition-operator]');
    var select = row.querySelector('[data-l6-condition-value]');
    var ref = pickedRef(picked);
    if (event.target === picked) {
      // Clearing the variable returns to Always unless Never was the choice.
      if (!ref) row.l6Condition = row.l6Fixed === 'never' ? { never: true } : { always: true };
      row.l6Fixed = null;
      if (ref !== row.l6Condition.var) op.value = 'eq';
      conditionControls(row);
      return;
    }
    if (event.target === op) conditionControls(row);
    else if (event.target !== select) return;
    if (select.disabled || !ref) return;
    var values = [];
    each(select, 'option', function (option) {
      if (option.selected && !option.disabled) values.push(option.l6Value);
    });
    var many = listOp(op.value);
    if (values.length || (many && event.target === select)) {
      row.l6Condition = { var: ref, op: op.value, value: many ? values : values[0] };
      row.querySelector('[data-l6-values-help]').textContent = many ? 'Select one or more answers.' : '';
    }
  }

  function loadConditionChoices(root, refresh) {
    if (root.l6Kind !== 'cycle') return;
    var quote = quoteContext(root);
    var last = root.l6ChoiceLoad;
    if (last && last.quote === quote && (!refresh || (!last.choices && !last.error))) return;
    var load = root.l6ChoiceLoad = { quote: quote };
    function repaintRows() {
      if (root.l6ChoiceLoad !== load || root.l6Kind !== 'cycle') return;
      each(root.l6Block, '[data-l6-row]', function (row) { if (!row.hidden) conditionControls(row); });
    }
    repaintRows();
    if (!quote) return;
    fetch('/api/admin/leadgen/dyn/${cycleChoicesPath}?quote_id=' + encodeURIComponent(quote)).then(function (response) {
      if (!response.ok) throw new Error('Could not load answers.');
      return response.json();
    }).then(function (data) {
      load.choices = data.choices;
      repaintRows();
    }, function () { load.error = true; repaintRows(); });
  }

  var lists = {
    bars: {
      key: 'items',
      add: function () { return { label: '', value: { num: 0 } }; },
      set: function (row, item) {
        setPair(row.querySelector('[data-l6-value-pair]'), item.value);
      },
      read: function (row) {
        var value = readPair(row.querySelector('[data-l6-value-pair]')) || { num: 0 };
        return { value: value };
      }
    },
    scale: {
      key: 'zones',
      add: function (items) { return { label: '', upto: items[items.length - 1].upto + 1 }; },
      set: function (row, item) {
        row.querySelector('input[type="number"]').value = String(item.upto);
        row.querySelector('[data-l6-zone-tone]').value = item.tone || '';
      },
      read: function (row) {
        var upto = readNumber(row.querySelector('input[type="number"]'));
        var zone = { upto: upto === undefined ? 0 : upto };
        var tone = row.querySelector('[data-l6-zone-tone]').value;
        if (tone) zone.tone = tone;
        return zone;
      }
    },
    cycle: {
      key: 'nodes',
      add: function () { return { label: '', lit: { always: true } }; },
      set: function (row, item) { setCondition(row, item.lit); },
      read: function (row) { return { lit: row.l6Condition }; }
    }
  };

  function rowFields(row, kind) {
    var fields = lists[kind].read(row);
    fields.label = row.querySelector('[data-l6-span-text]').value;
    return fields;
  }

  function setRows(block, kind, items) {
    var list = block.querySelector('[data-l6-list]');
    var rows = list.querySelectorAll('[data-l6-row]');
    var min = Number(list.getAttribute('data-l6-min'));
    Array.prototype.forEach.call(rows, function (row, index) {
      row.hidden = index >= items.length;
      if (row.hidden) return;
      var item = items[index];
      setText(row.querySelector('[data-l6-span-text]'), item.label);
      lists[kind].set(row, item);
      row.l6Item = item;
      row.l6Shown = rowFields(row, kind);
      row.querySelector('[data-l6-list-action="remove"]').disabled = items.length <= min;
      if (kind === 'bars') {
        row.querySelector('[data-l6-list-action="up"]').disabled = index === 0;
        row.querySelector('[data-l6-list-action="down"]').disabled = index === items.length - 1;
      }
    });
    list.querySelector('[data-l6-list-action="add"]').disabled = items.length >= rows.length;
  }

  function readRows(block, kind, stored, accept) {
    var items = [];
    var changed = block.l6ListEdited;
    each(block, '[data-l6-row]', function (row) {
      if (row.hidden) return;
      // A moved row carries its full object. Otherwise start with the latest
      // stored row, including fields edited elsewhere since populate.
      var item = (!block.l6ListEdited && stored && stored[items.length]) || row.l6Item;
      var shown = rowFields(row, kind);
      if (!same(row.l6Shown, shown)) {
        item = mergeEdits(item, row.l6Shown, shown);
        changed = true;
      }
      items.push(item);
      if (accept) {
        row.l6Item = item;
        row.l6Shown = shown;
      }
    });
    if (!block.l6ListEdited && stored) items = items.concat(stored.slice(items.length));
    if (accept) block.l6ListEdited = false;
    return { items: items, changed: changed };
  }

  function repaint(input) {
    if (input.lgDynVarPreview) input.dispatchEvent(new Event('input', { bubbles: false }));
  }

  // The shared picker initializes text previews for fields bound at page load.
  // A later Studio selection can introduce its first saved token in any row.
  function previewFor(input) {
    if (!input.lgDynVarPreview && input.hasAttribute('data-l6-span-text') && input.value.match(tokens)) {
      var row = document.createElement('div');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', 'Inserted variables');
      input.insertAdjacentElement('afterend', row);
      var preview = input.lgDynVarPreview = { row: row };
      input.addEventListener('input', function () {
        var spans = spansOf(input);
        row.textContent = '';
        input.value.replace(tokens, function (token, key) {
          var span = own(spans, key) && spans[key];
          var label = span && preview.labels && preview.labels[span.var];
          if (typeof label === 'string') {
            var chip = document.createElement('span');
            chip.className = 'badge';
            chip.textContent = label;
            row.appendChild(chip);
          }
          return token;
        });
        row.hidden = !row.firstChild;
      });
    }
    return input.lgDynVarPreview;
  }

  function restoreChips(root) {
    var quote = quoteContext(root);
    var selector = '[data-dyn-pick-only],[data-l6-span-text]';
    if (root.l6Quote !== quote) {
      each(root, selector, function (input) { if (input.lgDynVarPreview) input.lgDynVarPreview.labels = null; });
    }
    root.l6Quote = quote;
    var missing = [];
    eachActive(root, selector, function (input) {
      l6Formats.bind(input, quote);
      var preview = previewFor(input);
      if (!preview) return;
      var spans = spansOf(input);
      var needsLabels = false;
      input.value.replace(tokens, function (token, key) {
        var span = own(spans, key) && spans[key];
        if (span && (!preview.labels || !own(preview.labels, span.var))) needsLabels = true;
        return token;
      });
      if (needsLabels) missing.push(input);
      repaint(input);
    });
    if (!missing.length || typeof fetch !== 'function') return;
    l6Formats.catalogue(quote).ready.then(function (catalogue) {
      if (!catalogue) return;
      if (root.l6Quote !== quote || quoteContext(root) !== quote) return;
      missing.forEach(function (input) { input.lgDynVarPreview.labels = catalogue.labels; repaint(input); });
    });
  }

  function editList(root, button) {
    var block = root.l6Block;
    var kind = root.l6Kind;
    var list = button.closest('[data-l6-list]');
    var rows = list.querySelectorAll('[data-l6-row]');
    var row = button.closest('[data-l6-row]');
    var index = row ? Number(row.getAttribute('data-l6-row')) - 1 : 0;
    var action = button.getAttribute('data-l6-list-action');
    var saved = root.l6Owner.props[kind];
    var items = readRows(block, kind, saved && saved[lists[kind].key], false).items;
    if (action === 'add') {
      if (items.length >= rows.length) return;
      index = items.length;
      items.push(lists[kind].add(items));
    } else if (action === 'remove') {
      if (items.length <= Number(list.getAttribute('data-l6-min'))) return;
      items.splice(index, 1);
      index = Math.min(index, items.length - 1);
    } else {
      var next = index + (action === 'up' ? -1 : 1);
      if (next < 0 || next >= items.length) return;
      items.splice(next, 0, items.splice(index, 1)[0]);
      index = next;
    }
    mergeTextSpans(root, root.l6Owner.props);
    setRows(block, kind, items);
    block.l6ListEdited = true;
    syncSpans(root, nodeSpans(root.l6Owner.props));
    restoreChips(root);
    var focus = rows[index].querySelector('[data-l6-span-text]');
    focus.focus();
    focus.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function wire(root) {
    var line = root.querySelector('[data-l6-details="line"]');
    var points = field(line, 'points');
    line.addEventListener('change', function (event) {
      if (event.target === points) points.value = String(whole(points, defaults.line.line.points));
      ['zone', 'callout'].forEach(function (name) {
        var point = field(line, name + '-point');
        if (event.target === point || event.target === points) {
          point.setAttribute('max', points.value);
          point.value = String(whole(point, 1));
        }
      });
    });
    each(root, '[data-l6-value-pair]', function (pair) {
      var picked = pair.querySelector('[data-dyn-pick-only]');
      var literal = pair.querySelector('[data-l6-literal]');
      function useSource(event) {
        if (event.target === picked && picked.value) {
          literal.value = '';
          literal.l6Epoch = undefined;
        } else if (event.target === literal) {
          literal.l6Epoch = undefined;
          if (literal.value && picked.value) { setPicked(picked); repaint(picked); }
        }
      }
      pair.addEventListener('input', useSource);
      pair.addEventListener('change', useSource);
    });
    each(root, '[data-l6-text-row]', function (row) {
      var input = row.querySelector('[data-l6-span-text]');
      var status = row.querySelector('[data-l6-text-status]');
      row.addEventListener('input', function (event) {
        if (event.target !== input) return;
        var before = input.l6BeforePick;
        input.l6BeforePick = null;
        var limit = Number(input.getAttribute('maxlength'));
        if (before && input.value.length > limit) {
          input.value = before.text;
          input.setAttribute('data-dyn-spans', before.spans);
          input.selectionStart = before.start;
          input.selectionEnd = before.end;
          status.textContent = 'Shorten the text so the variable fits within ' + limit + ' characters.';
          repaint(input);
        } else status.textContent = '';
      });
    });
    each(root.querySelector('[data-l6-details="cycle"]'), '[data-l6-row]', function (row) {
      row.addEventListener('input', editCondition);
      row.addEventListener('change', editCondition);
    });
    root.addEventListener('click', function (event) {
      var button = event.target.closest('button');
      if (!button || button.disabled) return;
      if (button.hasAttribute('data-dyn-var-target')) {
        quoteContext(root);
        var input = document.getElementById(button.getAttribute('data-dyn-var-target'));
        if (input.hasAttribute('data-dyn-pick-only') && input.closest('[data-l6-details="cycle"]')) {
          loadConditionChoices(root, true);
        }
        if (input.hasAttribute('data-l6-span-text')) {
          mergeTextSpans(root, root.l6Owner.props);
          input.l6BeforePick = { text: input.value, spans: input.getAttribute('data-dyn-spans'),
            start: input.selectionStart, end: input.selectionEnd };
        }
      } else if (button.hasAttribute('data-l6-always') || button.hasAttribute('data-l6-never')) {
        var fixedRow = button.closest('[data-l6-row]');
        var picked = fixedRow.querySelector('[data-dyn-pick-only]');
        fixedRow.l6Fixed = button.hasAttribute('data-l6-never') ? 'never' : 'always';
        setPicked(picked);
        picked.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (button.hasAttribute('data-l6-list-action')) editList(root, button);
      else if (button.hasAttribute('data-l6-picture-pick')) pickPicture(root.l6Block);
    });
    // The main group collects on bubbling input/change. Prepare its endpoints
    // at the Kind control so a hidden value cannot be written back on Save.
    function updateEndpoints(event) {
      var radio = event.target;
      if (!radio.checked || !root.l6Kind || radio.value === root.l6Kind) return;
      var group = radio.closest('[data-dyn-group]');
      ['start', 'end'].forEach(function (key) {
        var next = defaults[radio.value][key];
        if (next && own(defaults[root.l6Kind], key)) return;
        var row = group.querySelector('[data-l6-value="' + key + '"]');
        var picked = row.querySelector('[data-dyn-pick-only]');
        setPicked(picked);
        repaint(picked);
        row.querySelector('input[type="number"]').value = next ? String(next.num) : '';
      });
    }
    each(root.parentNode, '[name="lg-l6-kind"]', function (radio) {
      radio.addEventListener('input', updateEndpoints);
      radio.addEventListener('change', updateEndpoints);
    });
    // Studio collects only the block that emitted the edit. By the time its
    // event reaches the containing panel, l6_visual has saved the new Kind.
    function followKind(event) {
      if (!root.l6Owner) return;
      if (root.l6Kind !== kindOf(root.l6Owner)) populate(root.l6Owner, root);
      else if (event.type === 'change' && event.target.tagName === 'SELECT' &&
          event.target.closest('[data-l6-annotation]')) restoreChips(root);
    }
    root.parentNode.addEventListener('input', followKind);
    root.parentNode.addEventListener('change', followKind);
    var ringBlock = root.querySelector('[data-l6-details="ring"]');
    ringBlock.addEventListener('change', function (event) {
      if (event.target === field(ringBlock, 'centre')) showCentre(ringBlock);
    });
    var quote = document.querySelector('[data-frame-pick-quote]');
    if (quote) quote.addEventListener('change', function () { restoreChips(root); loadConditionChoices(root); });
  }

  function kindOf(node) {
    var kind = node.props && node.props.kind;
    return own(defaults, kind) ? kind : 'line';
  }

  function detailFields(block, kind) {
    if (kind === 'line') return readLine(block);
    if (kind === 'ring') return readRing(block);
    if (kind === 'scale') return { you_label: field(block, 'you-label').value };
    if (kind === 'cycle') return { reveal: segment(block, 'reveal') };
    var bars = { direction: segment(block, 'direction'), shares: field(block, 'shares').checked };
    if (field(block, 'tick').checked) bars.tick = true;
    return bars;
  }

  function populate(node, root) {
    if (!root.l6Owner) wire(root);
    var kind = kindOf(node);
    var props = node.props || {};
    root.l6Owner = node;
    root.l6Kind = kind;
    root.l6Block = root.querySelector('[data-l6-details="' + kind + '"]');
    var block = root.l6Block;
    each(root, '[data-l6-details]', function (panel) { panel.hidden = panel !== block; });
    var heading = root.querySelector('.studio-panel-eyebrow');
    if (heading) heading.hidden = !block;
    if (!block) return;
    var saved = props[kind] || defaults[kind][kind];
    block.l6ListEdited = false;
    if (kind === 'ring') setRing(block, saved || {});
    else if (kind === 'line') setLine(block, saved);
    else {
      setRows(block, kind, saved[lists[kind].key]);
      if (kind === 'bars') {
        segment(block, 'direction', saved.direction);
        field(block, 'shares').checked = saved.shares;
        field(block, 'tick').checked = saved.tick === true;
      } else if (kind === 'scale') setText(field(block, 'you-label'), saved.you_label);
      else {
        segment(block, 'reveal', saved.reveal);
        loadConditionChoices(root);
      }
    }
    root.l6Shown = detailFields(block, kind);
    syncSpans(root, nodeSpans(props));
    restoreChips(root);
  }

  function collect(node, root) {
    var kind = kindOf(node);
    if (root.l6Owner !== node || root.l6Kind !== kind) populate(node, root);
    var block = root.l6Block;
    if (!block) return;
    var props = node.props || {};
    var saved = props[kind] || defaults[kind][kind] || {};
    var shown = detailFields(block, kind);
    var list = lists[kind];
    var rows = list && readRows(block, kind, saved[list.key], true);
    // l6_visual clears the previous kind on an actual switch (inspector-script.ts:316-324).
    if (!same(root.l6Shown, shown) || (rows && rows.changed)) {
      var next = mergeEdits(saved, root.l6Shown, shown);
      if (kind === 'ring' && (shown.emoji !== root.l6Shown.emoji || shown.picture !== root.l6Shown.picture)) {
        if (shown.emoji && shown.emoji.trim()) next.emoji = shown.emoji.trim();
        else delete next.emoji;
        if (!shown.picture) delete next.picture;
      }
      if (kind === 'line' && root.l6Shown.labels === 'words' && shown.labels !== 'words') {
        delete next.start_word;
        delete next.end_word;
      }
      if (rows && rows.changed) next[list.key] = rows.items;
      if (!node.props) node.props = props;
      if (kind === 'ring' && !Object.keys(next).length) delete props.ring;
      else props[kind] = next;
      root.l6Shown = shown;
    }
    mergeTextSpans(root, props);
    var quote = quoteContext(root);
    eachActive(root, '[data-l6-span-text],[data-l6-format-type]', function (input) { l6Formats.bind(input, quote); });
  }

  window.__LG_STUDIO_DYN__.group("l6_visual_kind", { populate: populate, collect: collect });
}());`;
