import { MEDIA_PENDING_REF } from "../../../../public/view-models/media-url";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "list";

type ListField = {
  key: string; label: string;
  kind: "text" | "num" | "media" | "value-ref" | "rule" | "choice" | "num-ref" | "answer-rule";
  /** choice: the drawn options and the exact JSON each stores. Another stored value shows "Custom (kept)" in its cell.
   *  answer-rule: the fixed options (Always / Never) beside an answer rule { var, op, value } (l6/visual-model.ts:255–287),
   *  built from the funnel's questions: is, is not, is one of, includes any of, more than, less than. */
  options?: readonly { label: string; stored: unknown }[];
  /** The field is left out of a new row (an optional stored key). */
  optional?: true;
  /** choice: the option label shown for an absent key; picking it deletes the key. */
  absent?: string;
};

export type ListConfig =
  | { mode: "values"; path: string; max?: number; min?: number; row?: "text" | "pair" | { fields: readonly ListField[] };
      /** false: rows keep their stored order (no ↑ ↓). */
      move?: false;
      /** Rows referenced by index from another list (each entry's `key`) cannot be removed, nor can rows before them. */
      guard?: { path: string; key: string };
      /** An optional settings object the validator requires whole. Saving rows into an absent one first stores `value`
       *  there; the binding also owns `path`. */
      parent?: { path: string; value: unknown } }
  | { mode: "children" }
  | { mode: "link"; to: string }
  // Saved reviews (KEYS.md saved-reviews-library, no new stored key): one Reviews part per ordinary
  // library section, created through POST /sections and picked back as a copy (router.ts GET/POST /sections).
  | { mode: "library"; path: "props.reviews"; partType: "Reviews" }
  // R5-E: a Ranked list's "By the tap order of an answer" (dynamic/l3/options.ts:585–598). Writes props.dyn.limit.tap_order
  // ("answer:<id>" of a multi-choice answer) and tap_rows (item part ID -> option value) together.
  | { mode: "tap-order" };

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "4",
  owns: [],
  source: {
    kind: "script",
    html: () => '<div data-insp-list></div>',
    // Script widgets share the inspector's row resolver and scratch path helpers.
    script: `
  var api = window.__LG_INSPECTOR__;

  function button(parent, text, label, act) {
    var el = document.createElement('button');
    el.setAttribute('type', 'button');
    el.className = 'btn btn-sm btn-outline';
    el.textContent = text;
    if (label) { el.setAttribute('aria-label', label); el.title = label; }
    el.addEventListener('click', function () {
      var slot = el.closest('[data-insp-widget-slot]');
      var tableHeadings = slot && slot.listDraft && slot.listDraft.tableHeadings;
      var rows = tableHeadings && readPath(draftRecord(sessions.part), 'props.rows');
      if (Array.isArray(rows) && rows.length) el.disabled = true;
      if (!el.disabled) act();
    });
    parent.appendChild(el);
    return el;
  }

  function rowShape(record, path, row) {
    var keys = path.split('.');
    var field = keys.pop();
    var parent = keys.pop();
    var owner = keys.length ? readPath(record, keys.join('.')) : record;
    if (row && Array.isArray(row.fields)) {
      if (owner && owner.type === 'Table' && parent === 'props' && field === 'rows') {
        // table/model.ts readRows: the saved headings declare the width, and each cell owns text and optional spans.
        var columns = owner.props && Array.isArray(owner.props.columns) ? owner.props.columns : [];
        var cells = columns.map(function (heading, column) {
          return { key: column + '.text', label: heading || (column ? 'Column ' + column : 'Label'), kind: 'text' };
        });
        return { blank: columns.map(function () { return { text: '' }; }), fields: row.fields.length ? row.fields : cells, cells: true };
      }
      var blank = {};
      row.fields.forEach(function (field) {
        if (field.optional) return;
        if (field.kind === 'text') put(blank, field.key, '');
        // WC-4: required row fields start valid (l6/visual-model.ts:367–369,466–468).
        if (field.kind === 'num-ref') put(blank, field.key, { num: 0 });
        if ((field.kind === 'choice' || field.kind === 'answer-rule') && field.options && field.options.length) {
          put(blank, field.key, cloneRecord(field.options[0].stored));
        }
      });
      return { blank: blank, fields: row.fields };
    }
    if (row === 'pair') {
      // K7a-58 and registry.ts:161. Edit the two drawn fields on a copy of
      // the whole row, so a move or a text edit carries its other fields along.
      if (owner && owner.type === 'Reviews' && parent === 'props' && field === 'reviews') {
        return { blank: { stars: 5, text: '', name: '' }, keys: ['text', 'name'], labels: ['Text', 'Name'] };
      }
      if (owner && owner.type === 'TrustBar' && parent === 'props' && field === 'items') {
        return { blank: { icon: '', text: '' }, keys: ['icon', 'text'], labels: ['Icon', 'Text'] };
      }
      return { blank: ['', ''], keys: [0, 1], labels: ['First value', 'Second value'] };
    }
    // A progress step owns its label and the public ids of its screens.
    if (parent === 'sections' && field === 'segments') {
      return { blank: { label: '', screens: [] }, keys: ['label'], labels: ['Step'], progress: true };
    }
    return { blank: '', keys: [null], labels: ['Text'] };
  }

  function inputField(parent, draft, index, key, label, kind) {
    var item = draft.rows[index];
    var cell = draft.shape.cells ? item[parseInt(key, 10)] : item;
    var property = draft.shape.cells ? 'text' : key;
    var original = key === null ? item : own(cell, property) ? cell[property] : undefined;
    var input = document.createElement('input');
    input.setAttribute('type', kind === 'num' ? 'number' : 'text');
    if (kind === 'num') input.setAttribute('step', 'any');
    if (draft.path === 'props.fill.messages') {
      label = 'Message';
      input.setAttribute('data-insp-input', '');
      input.setAttribute('data-insp-values', 'part');
    }
    input.setAttribute('aria-label', label + ' ' + (index + 1));
    if (!kind && draft.shape.keys.length > 1) input.setAttribute('placeholder', label);
    input.className = 'form-input';
    input.value = original === undefined ? '' : original;
    var displayed = input.value;
    function edit() {
      // A single-line input can display an old string differently. Keep its
      // exact value (or its absent key) if the operator restores that display.
      var value = input.value === displayed ? original : input.value;
      if (kind === 'num') {
        if (input.validity && input.validity.badInput) return;
        value = input.value === '' ? undefined : Number(input.value);
        if (value !== undefined && !isFinite(value)) return;
      } else if (kind === 'text' && !draft.shape.cells && value === '' && input.value !== displayed) value = undefined;
      if (value === (key === null ? draft.rows[index] : cell[property])) return;
      draft.edited = true;
      if (key === null) draft.rows[index] = value;
      // JSON omits undefined. Keeping its position in the draft lets a clear/restore preserve key order on a move.
      else if (kind) put(cell, property, value);
      else if (value === undefined) delete item[key];
      else item[key] = value;
      if (draft.inlineEdits) {
        if (!draft.inlineEdits.has(index)) draft.inlineEdits.set(index, new Set());
        draft.inlineEdits.get(index).add(key);
      }
    }
    input.addEventListener('input', edit);
    input.addEventListener('change', edit);
    parent.appendChild(input);
  }

  var emptyDisplay = { text: '', num: '', media: 'No picture', 'value-ref': 'No value', rule: 'Always' };
  function typedDisplay(kind, value, field) {
    if (kind === 'answer-rule') {
      if (value === undefined) return;
      var fixedJson = JSON.stringify(value);
      var fixed = (field.options || []).filter(function (option) { return JSON.stringify(option.stored) === fixedJson; })[0];
      if (fixed) return fixed.label;
      return isAnswerRule(value) ? ruleSentence(value, null) : 'Custom (kept)';
    }
    if (kind === 'choice') {
      if (value === undefined) return field.absent !== undefined ? field.absent : field.optional ? '' : undefined;
      var json = JSON.stringify(value);
      var match = (field.options || []).filter(function (option) { return JSON.stringify(option.stored) === json; })[0];
      return match ? match.label : 'Custom (kept)';
    }
    if (kind === 'num-ref') {
      if (value === undefined) return '';
      kind = 'value-ref';
    }
    if (value === undefined) return emptyDisplay[kind];
    if (kind === 'text') return typeof value === 'string' ? value : undefined;
    if (kind === 'num') return typeof value === 'number' ? String(value) : undefined;
    if (kind === 'media') {
      if (value === null) return 'No picture';
      if (typeof value !== 'string') return;
      var file = value.trim();
      if (!file || file === '${MEDIA_PENDING_REF}') return 'No picture';
      if (file.indexOf('data:') === 0) return 'Picture';
      return file.split(/[?#]/)[0].split('/').pop() || 'Picture';
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    if (kind === 'rule') return value.always === true ? 'Always' : 'Has a rule';
    if (kind === 'value-ref') {
      var count = Object.keys(value).length;
      if (typeof value.num === 'number' && count === 1) return String(value.num);
      if (typeof value.var === 'string' && /^(answer|ready|calc|timer):[A-Za-z0-9_-]+$/.test(value.var) &&
          (count === 1 || (count === 2 && typeof value.format === 'string'))) return value.var;
    }
  }

  function rowDisplays(shape, item) {
    var fields = shape.fields;
    if (!item || typeof item !== 'object' || Array.isArray(item) !== !!shape.cells) return;
    if (shape.cells) {
      if (item.length !== shape.blank.length || !item.every(function (cell) { return cell && typeof cell.text === 'string'; })) return;
      if (!fields.every(function (field) {
        var column = parseInt(field.key, 10);
        return field.kind === 'text' && field.key === column + '.text' && column >= 0 && column < item.length;
      })) return;
    } else if (Object.keys(item).length && !fields.some(function (field) { return own(item, field.key); })) return;
    var displays = fields.map(function (field) {
      return shape.cells ? readPath(item, field.key) : typedDisplay(field.kind, own(item, field.key) ? item[field.key] : undefined, field);
    });
    if (displays.indexOf(undefined) === -1) return displays;
  }

  function showValueName(summary, ref, quoteId) {
    if (quoteId === null) return;
    // Share the Studio values chips' catalogue, including the saved-question-ID lookup (l1/studio-vars.ts).
    var inspector = document.getElementById('lg-studio-inspector') || root;
    var catalogues = inspector.l1VariableCatalogues || (inspector.l1VariableCatalogues = new Map());
    var path = ref.indexOf('answer:q_') === 0 ? 'dyn/l1/variables?answer_refs=1&quote_id=' : 'dyn/variables?quote_id=';
    path += encodeURIComponent(quoteId);
    var url = '/api/admin/leadgen/' + path;
    var entry = catalogues.get(url);
    if (!entry) {
      entry = {};
      entry.ready = libraryRequest(path).then(function (body) {
        var items = new Map();
        body.groups.forEach(function (group) {
          group.items.forEach(function (item) { items.set(item.id, item); });
        });
        entry.items = items;
        return items;
      }).catch(function (error) { catalogues.delete(url); throw error; });
      catalogues.set(url, entry);
    }
    function show(items) {
      var item = items.get(ref);
      if (item) summary.textContent = item.label;
    }
    if (entry.items) show(entry.items);
    else entry.ready.then(show, function () {});
  }

  // WC-4: inline cells that store a whole value (a choice's JSON or a {num} ValueRef) on the row.
  function setInline(draft, index, key, value) {
    var item = draft.rows[index];
    if (JSON.stringify(value) === JSON.stringify(item[key])) return;
    draft.edited = true;
    if (value === undefined) delete item[key];
    else put(item, key, cloneRecord(value));
    if (draft.inlineEdits) {
      if (!draft.inlineEdits.has(index)) draft.inlineEdits.set(index, new Set());
      draft.inlineEdits.get(index).add(key);
    }
  }
  function choiceField(parent, draft, index, field, display) {
    var item = draft.rows[index];
    var original = item[field.key];
    var select = document.createElement('select');
    select.className = 'form-select';
    select.setAttribute('aria-label', field.label + ' ' + (index + 1));
    var options = (field.absent !== undefined ? [{ label: field.absent, stored: undefined }] : []).concat(field.options || []);
    if (display === 'Custom (kept)' || (display === '' && field.optional)) {
      var kept = document.createElement('option');
      kept.value = '-1';
      kept.textContent = display || '—';
      select.appendChild(kept);
    }
    options.forEach(function (option, at) {
      var el = document.createElement('option');
      el.value = String(at);
      el.textContent = option.label;
      select.appendChild(el);
      if (option.label === display) select.value = String(at);
    });
    if (display === 'Custom (kept)' || (display === '' && field.optional)) select.value = '-1';
    function edit() {
      var at = parseInt(select.value, 10);
      setInline(draft, index, field.key, at === -1 ? original : options[at].stored);
    }
    select.addEventListener('change', edit);
    select.addEventListener('input', edit);
    parent.appendChild(select);
  }
  function numRefField(parent, draft, index, field) {
    var item = draft.rows[index];
    var original = item[field.key];
    var input = document.createElement('input');
    input.setAttribute('type', 'number');
    input.setAttribute('step', 'any');
    input.setAttribute('aria-label', field.label + ' ' + (index + 1));
    input.className = 'form-input';
    input.value = original && typeof original.num === 'number' ? String(original.num) : '';
    var displayed = input.value;
    function edit() {
      if (input.validity && input.validity.badInput) return;
      if (input.value === displayed) { setInline(draft, index, field.key, original); return; }
      if (input.value === '') return;
      var value = Number(input.value);
      if (!isFinite(value)) return;
      setInline(draft, index, field.key, { num: value });
    }
    input.addEventListener('input', edit);
    input.addEventListener('change', edit);
    parent.appendChild(input);
  }

  // R5-E: the funnel's questions with their answer options (GET dyn/l1/variables: answers[] =
  // { id: "answer:<key>", label, valueType, multiChoice?, choices?: [{ label, value }] }, l1/samples.ts:170–180).
  var answerLoads = new Map();
  function answerCatalogue(quoteId) {
    if (quoteId === null || quoteId === undefined) return null;
    if (!answerLoads.has(quoteId)) {
      var request = Promise.resolve().then(function () {
        return fetch('/api/admin/leadgen/dyn/l1/variables?quote_id=' + encodeURIComponent(quoteId));
      }).then(function (response) {
        if (!response.ok) throw new Error('Could not load the questions.');
        return response.json();
      }).then(function (data) {
        var items = new Map();
        (data && Array.isArray(data.answers) ? data.answers : []).forEach(function (item) {
          if (!item || typeof item.id !== 'string' || item.id.indexOf('answer:') !== 0) return;
          items.set(item.id, {
            id: item.id, label: typeof item.label === 'string' && item.label ? item.label : item.id,
            valueType: item.valueType, multiChoice: item.multiChoice === true,
            choices: (Array.isArray(item.choices) ? item.choices : []).filter(function (choice) {
              return choice && typeof choice.value === 'string' && typeof choice.label === 'string';
            }),
          });
        });
        return items;
      }).catch(function (error) {
        answerLoads.delete(quoteId);
        throw error;
      });
      answerLoads.set(quoteId, request);
    }
    return answerLoads.get(quoteId);
  }
  // R5-REV-A: opened from the Sections list the inspector has no quote. A section only one funnel uses carries that
  // funnel's quote on the editor (R5-H: ui-sections.ts sectionOnlyQuoteId -> #lg-section-editor[data-lg-quote-id]),
  // so the pickers list its questions. The inspector's own quote and its requests stay as they are.
  function pickerQuote(quoteId) {
    if (quoteId !== null && quoteId !== undefined) return quoteId;
    var editor = typeof document !== 'undefined' && document.querySelector('#lg-section-editor[data-lg-quote-id]');
    var id = editor && editor.getAttribute('data-lg-quote-id');
    return id && id !== '0' ? id : null;
  }
  var NO_QUESTIONS = 'This section is not opened from one funnel, so its questions cannot be listed. The saved setting is kept as it is.';
  // Stack a control to the panel's width (the row's .studio-pair select rule fixes selects at 160px).
  function fill(el) {
    el.style.width = '100%';
    el.style.maxWidth = '100%';
    el.style.minWidth = '0';
    el.style.boxSizing = 'border-box';
    return el;
  }
  function choiceLabel(question, value) {
    var text = String(value);
    var match = question && question.choices.filter(function (choice) { return choice.value === text; })[0];
    return match ? match.label : text;
  }

  // l6/visual-model.ts:11,255–287 and l6/client/cycle.ts:9–28.
  var RULE_OPS = [
    { op: 'eq', label: 'is' }, { op: 'neq', label: 'is not' }, { op: 'in', label: 'is one of' },
    { op: 'has_any', label: 'includes any of' }, { op: 'gt', label: 'more than' }, { op: 'lt', label: 'less than' },
  ];
  function ruleOp(op) { return RULE_OPS.filter(function (item) { return item.op === op; })[0]; }
  function listOp(op) { return op === 'in' || op === 'has_any'; }
  function ruleScalar(item) {
    return typeof item === 'string' || typeof item === 'boolean' || (typeof item === 'number' && isFinite(item));
  }
  function isAnswerRule(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    var keys = Object.keys(value);
    if (keys.length !== 3 || !own(value, 'var') || !own(value, 'op') || !own(value, 'value')) return false;
    if (typeof value.var !== 'string' || !/^(answer|ready|calc|timer):[A-Za-z0-9_-]+$/.test(value.var) || !ruleOp(value.op)) return false;
    return ruleScalar(value.value) || (Array.isArray(value.value) && value.value.every(ruleScalar));
  }
  function ruleValues(value) { return Array.isArray(value) ? value : (value === '' || value === undefined ? [] : [value]); }
  function ruleSentence(rule, catalogue) {
    var question = catalogue && catalogue.get(rule.var);
    var values = ruleValues(rule.value).map(function (item) { return choiceLabel(question, item); });
    return '{' + (question ? question.label : rule.var) + '} ' + ruleOp(rule.op).label + ' ' + values.join(', ');
  }
  function ruleComplete(rule) {
    if (!rule.var || !ruleOp(rule.op)) return false;
    if (listOp(rule.op)) return Array.isArray(rule.value) && rule.value.length > 0;
    if (rule.op === 'gt' || rule.op === 'lt') return typeof rule.value === 'number' && isFinite(rule.value);
    return ruleScalar(rule.value) && rule.value !== '';
  }
  // The same question, comparison and values (in any order) as the loaded rule.
  function sameRule(rule, original) {
    if (!isAnswerRule(original) || rule.var !== original.var || rule.op !== original.op) return false;
    if (Array.isArray(rule.value) !== Array.isArray(original.value)) return false;
    var mine = ruleValues(rule.value).map(String).sort();
    var theirs = ruleValues(original.value).map(String).sort();
    return JSON.stringify(mine) === JSON.stringify(theirs);
  }
  function option(select, value, text) {
    var el = document.createElement('option');
    el.value = value;
    el.textContent = text;
    select.appendChild(el);
    return el;
  }

  // "Lights up when": Always / Never or an answer rule. Opening and re-picking the saved rule write nothing.
  function ruleField(parent, draft, index, field, display) {
    var original = draft.rows[index][field.key];
    var fixed = field.options || [];
    var kept = display === 'Custom (kept)';
    var rule = isAnswerRule(original) ? cloneRecord(original) : { var: '', op: 'in', value: [] };
    var mode = isAnswerRule(original) ? 'rule' : kept ? '-1' : String(fixed.map(function (item) {
      return JSON.stringify(item.stored);
    }).indexOf(JSON.stringify(original)));
    var catalogue = null;
    var status = '';
    var n = ' ' + (index + 1);
    var select = fill(document.createElement('select'));
    select.className = 'form-select';
    select.setAttribute('aria-label', field.label + n);
    parent.appendChild(select);
    // R5-REV-A: question, comparison and value stack under each other inside the panel; tick boxes wrap.
    var editor = document.createElement('div');
    editor.setAttribute('data-insp-answer-rule', '');
    editor.style.flexDirection = 'column';
    editor.style.alignItems = 'stretch';
    editor.style.gap = '4px';
    editor.style.minWidth = '0';
    editor.style.marginTop = '4px';
    parent.appendChild(editor);
    function commit() {
      if (!ruleComplete(rule)) return;
      setInline(draft, index, field.key, sameRule(rule, original) ? original : rule);
    }
    function drawSelect() {
      select.textContent = '';
      if (kept) option(select, '-1', 'Custom (kept)');
      fixed.forEach(function (item, at) { option(select, String(at), item.label); });
      option(select, 'rule', ruleComplete(rule) ? ruleSentence(rule, catalogue) : 'An answer rule');
      select.value = mode;
    }
    function questionOptions(picker) {
      option(picker, '', catalogue ? 'Pick a question' : status || 'Pick a question');
      if (catalogue) catalogue.forEach(function (question) { option(picker, question.id, question.label); });
      if (rule.var && !(catalogue && catalogue.has(rule.var))) option(picker, rule.var, rule.var);
      picker.value = rule.var;
    }
    function drawEditor() {
      editor.textContent = '';
      editor.hidden = mode !== 'rule';
      editor.style.display = mode !== 'rule' ? 'none' : 'flex';
      if (mode !== 'rule') return;
      var question = catalogue && catalogue.get(rule.var);
      var picker = fill(document.createElement('select'));
      picker.className = 'form-select';
      picker.setAttribute('aria-label', 'Question' + n);
      questionOptions(picker);
      picker.addEventListener('change', function () {
        if (picker.value === rule.var) return;
        rule.var = picker.value;
        rule.value = isAnswerRule(original) && original.var === rule.var && original.op === rule.op
          ? cloneRecord(original.value) : listOp(rule.op) ? [] : '';
        commit();
        drawSelect();
        drawEditor();
      });
      editor.appendChild(picker);
      var comparison = fill(document.createElement('select'));
      comparison.className = 'form-select';
      comparison.setAttribute('aria-label', 'Comparison' + n);
      RULE_OPS.forEach(function (item) { option(comparison, item.op, item.label); });
      comparison.value = rule.op;
      comparison.addEventListener('change', function () {
        var op = comparison.value;
        if (op === rule.op || !ruleOp(op)) return;
        var values = ruleValues(rule.value);
        if (isAnswerRule(original) && original.var === rule.var && original.op === op) rule.value = cloneRecord(original.value);
        else if (listOp(op)) rule.value = values.slice();
        else if (op === 'gt' || op === 'lt') rule.value = values.length && isFinite(Number(values[0])) && values[0] !== '' ? Number(values[0]) : '';
        else rule.value = values.length ? values[0] : '';
        rule.op = op;
        commit();
        drawSelect();
        drawEditor();
      });
      editor.appendChild(comparison);
      var choices = question ? question.choices : [];
      if (choices.length && listOp(rule.op)) {
        var picked = ruleValues(rule.value).map(String);
        var shown = choices.map(function (choice) { return choice.value; });
        picked.forEach(function (value) { if (shown.indexOf(value) === -1) shown.push(value); });
        var ticks = document.createElement('div');
        ticks.style.display = 'flex';
        ticks.style.flexWrap = 'wrap';
        ticks.style.gap = '2px 10px';
        ticks.style.minWidth = '0';
        editor.appendChild(ticks);
        shown.forEach(function (value) {
          var box = document.createElement('label');
          box.style.display = 'inline-flex';
          box.style.alignItems = 'center';
          box.style.gap = '4px';
          box.style.maxWidth = '100%';
          var tick = document.createElement('input');
          tick.setAttribute('type', 'checkbox');
          var text = choiceLabel(question, value);
          tick.setAttribute('aria-label', text + n);
          tick.checked = picked.indexOf(value) !== -1;
          tick.addEventListener('change', function () {
            var current = ruleValues(rule.value).filter(function (item) { return String(item) !== value; });
            if (tick.checked) current.push(value);
            rule.value = current;
            commit();
            drawSelect();
          });
          box.appendChild(tick);
          var caption = document.createElement('span');
          caption.textContent = text;
          box.appendChild(caption);
          ticks.appendChild(box);
        });
      } else if (choices.length && (rule.op === 'eq' || rule.op === 'neq')) {
        var answer = fill(document.createElement('select'));
        answer.className = 'form-select';
        answer.setAttribute('aria-label', 'Answer' + n);
        option(answer, '', 'Pick an answer');
        var current = rule.value === '' ? '' : String(rule.value);
        choices.forEach(function (choice) { option(answer, choice.value, choice.label); });
        if (current && !choices.some(function (choice) { return choice.value === current; })) option(answer, current, current);
        answer.value = current;
        answer.addEventListener('change', function () {
          if (answer.value === current) return;
          current = answer.value;
          rule.value = current;
          commit();
          drawSelect();
        });
        editor.appendChild(answer);
      } else {
        var input = fill(document.createElement('input'));
        var numeric = rule.op === 'gt' || rule.op === 'lt';
        input.setAttribute('type', numeric ? 'number' : 'text');
        if (numeric) input.setAttribute('step', 'any');
        input.className = 'form-input';
        input.setAttribute('aria-label', 'Value' + n);
        if (listOp(rule.op)) input.setAttribute('placeholder', 'Values, separated by commas');
        input.value = ruleValues(rule.value).join(', ');
        var typed = input.value;
        input.addEventListener('input', function () {
          if (input.value === typed) return;
          typed = input.value;
          var text = input.value.trim();
          if (numeric) rule.value = text === '' || !isFinite(Number(text)) ? '' : Number(text);
          else if (listOp(rule.op)) rule.value = text.split(',').map(function (item) { return item.trim(); }).filter(Boolean);
          else rule.value = text;
          commit();
          drawSelect();
        });
        editor.appendChild(input);
      }
      if (!ruleComplete(rule)) {
        var hint = document.createElement('p');
        hint.className = 'form-help';
        hint.textContent = 'Pick a question and an answer. The word keeps its saved setting until the rule is complete.';
        editor.appendChild(hint);
      }
      if (pickerQuote(draft.quoteId) === null) {
        var none = document.createElement('p');
        none.className = 'form-help';
        none.setAttribute('data-insp-no-questions', '');
        none.textContent = NO_QUESTIONS;
        editor.appendChild(none);
      }
    }
    // The questions load only for a rule: an Always / Never row opens with no request.
    var requested = false;
    function load() {
      if (requested || mode !== 'rule') return;
      var loading = answerCatalogue(pickerQuote(draft.quoteId));
      if (!loading) return;
      requested = true;
      status = 'Loading questions…';
      loading.then(function (items) {
        catalogue = items;
        drawSelect();
        drawEditor();
      }, function () {
        status = 'Could not load the questions';
        drawEditor();
      });
    }
    select.addEventListener('change', function () {
      if (select.value === mode) return;
      mode = select.value;
      if (mode === '-1') setInline(draft, index, field.key, original);
      else if (mode === 'rule') commit();
      else setInline(draft, index, field.key, fixed[parseInt(mode, 10)].stored);
      load();
      drawEditor();
    });
    load();
    drawSelect();
    drawEditor();
  }

  // R5-E: Ranked list · order and Ranked list · multi-choice answer (catalogue chips + select). The order is the
  // visitor's tap order at runtime (l3/client/limit.ts:259–285); each item may show only for one option of the answer.
  var TAP_ORDER = 'props.dyn.limit.tap_order';
  var TAP_ROWS = 'props.dyn.limit.tap_rows';
  var TAP_CHOICES = ['As built', 'By the tap order of an answer'];
  function plainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
  function itemText(part) {
    var props = (part && part.props) || {};
    var text = typeof props.text === 'string' ? props.text : (typeof props.label === 'string' ? props.label : '');
    var children = (part && part.children) || [];
    for (var i = 0; !text && i < children.length; i++) text = itemText(children[i]);
    return text.replace(/[{][{][^}]*[}][}]/g, '').replace(/[ ]+/g, ' ').trim().slice(0, 40);
  }
  function tapLinks(draft, ref) {
    if (!own(draft.links, ref)) draft.links[ref] = ref === draft.storedOrder && plainObject(draft.storedRows)
      ? cloneRecord(draft.storedRows) : {};
    return draft.links[ref];
  }
  function sameLinks(a, b) {
    var left = a && Object.keys(a).length ? a : undefined;
    var right = b && Object.keys(b).length ? b : undefined;
    if (!left || !right) return left === right;
    var keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every(function (key) { return own(right, key) && right[key] === left[key]; });
  }
  function tapOrder(record, slot, host, ctx) {
    var engineOwner = sessions[ctx.owner] && sessions[ctx.owner].owner;
    var storedOrder = readPath(record, TAP_ORDER);
    var storedRows = readPath(record, TAP_ROWS);
    var items = (Array.isArray(record && record.children) ? record.children : []).filter(function (child) {
      return child && typeof child.question_id === 'string';
    });
    var original = JSON.stringify([storedOrder === undefined ? null : storedOrder, storedRows === undefined ? null : storedRows,
      items.map(function (child) { return child.question_id; })]);
    var previous = slot.tapDraft;
    if (previous && previous.engineOwner === engineOwner && previous.host === host && host.firstChild) {
      if (previous.original === original) return;
      if (previous.edited && engineOwner && record !== engineOwner.record) return;
    }
    // In Studio the answer gets its own addressable field. Standalone widgets
    // keep the single picker inline with the order chips.
    var answerId = ctx.controlId.replace(/ranked-list-order$/, 'ranked-list-multi-choice-answer');
    var answerField = slot.closest('[data-builder-studio]') && ctx.covered && ctx.covered[answerId];
    Object.keys(ctx.covered || {}).forEach(function (id) { ctx.covered[id].hidden = true; });
    slot.listDraft = null;
    host.textContent = '';
    if ((storedOrder !== undefined && (typeof storedOrder !== 'string' || storedOrder.indexOf('answer:') !== 0)) ||
        (storedRows !== undefined && !plainObject(storedRows))) {
      slot.tapDraft = null;
      host.textContent = 'Custom (kept)';
      return;
    }
    var draft = slot.tapDraft = { engineOwner: engineOwner, host: host, original: original, storedOrder: storedOrder,
      storedRows: storedRows, items: items, way: storedOrder ? 1 : 0, ref: storedOrder || '', links: {}, edited: false };
    var catalogue = null;
    var status = '';
    function changed() {
      draft.edited = true;
      api.onInput(ctx.controlId);
    }
    // R5-REV-A: the catalogue chips (render.ts .lg-insp-chips) fill the picked way.
    var chips = document.createElement('div');
    chips.className = 'lg-insp-chips';
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Ranked list · order');
    host.appendChild(chips);
    var body = answerField || document.createElement('div');
    if (!answerField) host.appendChild(body);
    function drawChips() {
      chips.textContent = '';
      TAP_CHOICES.forEach(function (label, at) {
        var chip = button(chips, label, '', function () {
          if (draft.way === at) return;
          draft.way = at;
          changed();
          drawChips();
          drawBody();
        });
        chip.setAttribute('data-insp-tap-choice', label);
        chip.setAttribute('aria-pressed', draft.way === at ? 'true' : 'false');
      });
    }
    function drawBody() {
      body.textContent = '';
      if (answerField) answerField.hidden = draft.way !== 1;
      if (draft.way !== 1) return;
      load();
      var answerBox = document.createElement('label');
      var caption = document.createElement('span');
      caption.className = 'form-label';
      caption.textContent = 'Ranked list · multi-choice answer';
      answerBox.appendChild(caption);
      var picker = document.createElement('select');
      picker.className = 'form-select';
      picker.setAttribute('aria-label', 'Ranked list · multi-choice answer');
      option(picker, '', catalogue ? 'Choose an earlier answer' : status || 'Choose an earlier answer');
      if (catalogue) catalogue.forEach(function (question) {
        if (question.multiChoice || question.id === draft.ref) option(picker, question.id, question.label);
      });
      if (draft.ref && !(catalogue && catalogue.has(draft.ref))) option(picker, draft.ref, draft.ref);
      picker.value = draft.ref;
      picker.addEventListener('change', function () {
        if (picker.value === draft.ref) return;
        draft.ref = picker.value;
        changed();
        drawBody();
      });
      answerBox.appendChild(picker);
      body.appendChild(answerBox);
      var help = document.createElement('p');
      help.className = 'form-help';
      help.textContent = draft.ref ? 'Items take their places in the order the visitor tapped the answers. An item set to an option shows only when that option is tapped.'
        : 'Pick the multi-choice answer whose tap order orders the items. Nothing is saved until an answer is picked.';
      body.appendChild(help);
      if (pickerQuote(ctx.quoteId) === null) {
        var none = document.createElement('p');
        none.className = 'form-help';
        none.setAttribute('data-insp-no-questions', '');
        none.textContent = NO_QUESTIONS;
        body.appendChild(none);
      }
      if (!draft.ref) return;
      var question = catalogue && catalogue.get(draft.ref);
      var links = tapLinks(draft, draft.ref);
      var rows = document.createElement('ol');
      rows.setAttribute('aria-label', 'Show each item');
      body.appendChild(rows);
      draft.items.forEach(function (child, at) {
        var row = document.createElement('li');
        var label = document.createElement('label');
        var text = itemText(child);
        var name = 'Item ' + (at + 1);
        var title = document.createElement('span');
        title.className = 'form-label';
        title.textContent = name + (text ? ': ' + text : '');
        label.appendChild(title);
        var select = document.createElement('select');
        select.className = 'form-select';
        select.setAttribute('aria-label', name);
        option(select, '', 'Always shown');
        var linked = own(links, child.question_id) ? links[child.question_id] : '';
        var choices = question ? question.choices : [];
        choices.forEach(function (choice) { option(select, choice.value, 'Only when "' + choice.label + '" is tapped'); });
        if (linked && !choices.some(function (choice) { return choice.value === linked; })) {
          option(select, linked, 'Only when "' + linked + '" is tapped');
        }
        select.value = linked;
        select.addEventListener('change', function () {
          if (select.value === linked) return;
          linked = select.value;
          if (linked) links[child.question_id] = linked;
          else delete links[child.question_id];
          changed();
        });
        label.appendChild(select);
        row.appendChild(label);
        rows.appendChild(row);
      });
    }
    // The answers load only for a tap order: As built opens with no request.
    var requested = false;
    function load() {
      if (requested) return;
      var loading = answerCatalogue(pickerQuote(ctx.quoteId));
      if (!loading) return;
      requested = true;
      status = 'Loading answers…';
      loading.then(function (found) {
        if (slot.tapDraft !== draft) return;
        catalogue = found;
        drawBody();
      }, function () {
        if (slot.tapDraft !== draft) return;
        status = 'Could not load the answers';
        drawBody();
      });
    }
    drawChips();
    drawBody();
  }
  function collectTapOrder(scratch, slot) {
    var draft = slot.tapDraft;
    if (!draft || !draft.edited) return;
    if (draft.way === 1 && !draft.ref) return;
    var order = draft.way === 1 ? draft.ref : undefined;
    var links = order ? tapLinks(draft, order) : undefined;
    // tap_rows keys must be the container's own items (dynamic/l3/options.ts:543–553).
    var ids = draft.items.map(function (child) { return child.question_id; });
    var rows = links ? Object.keys(links).filter(function (id) { return ids.indexOf(id) !== -1; })
      .reduce(function (kept, id) { kept[id] = links[id]; return kept; }, {}) : undefined;
    if (rows && order === draft.storedOrder && plainObject(draft.storedRows)) {
      // Keep the saved map (and its key order) when the person re-picked the same links.
      if (sameLinks(rows, draft.storedRows)) rows = draft.storedRows;
    }
    if (rows && !Object.keys(rows).length) rows = undefined;
    if (order === draft.storedOrder && sameLinks(rows, draft.storedRows)) return;
    if (readPath(scratch, TAP_ORDER) !== order) writePath(scratch, TAP_ORDER, order);
    if (!sameLinks(readPath(scratch, TAP_ROWS), rows)) writePath(scratch, TAP_ROWS, rows === undefined ? undefined : cloneRecord(rows));
  }

  function drawTypedFields(parent, draft, item, index) {
    var fields = draft.shape.fields;
    var displays = rowDisplays(draft.shape, item);
    if (!displays) {
      parent.textContent = 'Custom (kept)';
      return;
    }
    fields.forEach(function (field, column) {
      var value = item[field.key];
      var number = field.kind === 'num-ref' && (value === undefined || (value && typeof value.num === 'number'));
      if (field.kind === 'answer-rule') {
        var ruleBox = document.createElement('div');
        // R5-REV-A: the rule takes its own full-width line under the word.
        parent.style.flexWrap = 'wrap';
        ruleBox.style.flex = '1 1 100%';
        ruleBox.style.minWidth = '0';
        var ruleCaption = document.createElement('span');
        ruleCaption.className = 'form-label';
        ruleCaption.textContent = field.label;
        ruleBox.appendChild(ruleCaption);
        parent.appendChild(ruleBox);
        ruleField(ruleBox, draft, index, field, displays[column]);
        return;
      }
      if (field.kind === 'choice' || number) {
        var box = document.createElement('label');
        var caption = document.createElement('span');
        caption.className = 'form-label';
        caption.textContent = field.label;
        box.appendChild(caption);
        parent.appendChild(box);
        if (number) numRefField(box, draft, index, field);
        else choiceField(box, draft, index, field, displays[column]);
        return;
      }
      var inline = field.kind === 'text' || field.kind === 'num';
      var cell = document.createElement(inline ? 'label' : 'div');
      var label = document.createElement('span');
      label.className = 'form-label';
      label.textContent = field.label;
      cell.appendChild(label);
      parent.appendChild(cell);
      if (inline) inputField(cell, draft, index, field.key, field.label, field.kind);
      else {
        var summary = document.createElement('span');
        summary.textContent = displays[column];
        cell.appendChild(summary);
        if ((field.kind === 'value-ref' || field.kind === 'num-ref') && value && value.var) showValueName(summary, value.var, draft.quoteId);
        // WC-4: a picked variable on a num-ref cell is kept as is; the row editor for it is not bound yet.
        if (field.kind === 'num-ref') return;
        button(cell, 'Edit', 'Edit ' + field.label + ' ' + (index + 1), function () {
          api.populate(panel.getAttribute('data-insp-entry'), activeRecord, { row: index });
        });
      }
    });
  }

  // WC-4: a removal shifts later indices, e.g. props.scale.zone_messages[].zone (l6/visual-model.ts:409–425).
  function guarded(draft, index) {
    var guard = draft.guard;
    var refs = guard && readPath(draft.owner, guard.path);
    return Array.isArray(refs) && refs.some(function (ref) {
      return ref && typeof ref[guard.key] === 'number' && ref[guard.key] >= index;
    });
  }

  function drawStepScreens(row, draft, item) {
    if (!Array.isArray(item.screens) || !api.progressScreens || !api.progressScreens.length) return;
    var details = document.createElement('details');
    var summary = document.createElement('summary');
    summary.textContent = 'Screens in this step';
    details.appendChild(summary);
    var hint = document.createElement('p');
    hint.textContent = 'Choosing a screen moves it from its previous step.';
    details.appendChild(hint);
    api.progressScreens.forEach(function (screen) {
      var id = screen.section_public_id;
      var label = document.createElement('label');
      label.style.display = 'block';
      var box = document.createElement('input');
      box.setAttribute('type', 'checkbox');
      box.setAttribute('data-progress-screen', id);
      box.checked = item.screens.indexOf(id) !== -1;
      box.addEventListener('change', function () {
        draft.edited = true;
        draft.rows.forEach(function (step) {
          if (!step || !Array.isArray(step.screens)) return;
          var index = step.screens.indexOf(id);
          if (step === item && box.checked) {
            if (index === -1) step.screens.push(id);
          } else if (index !== -1) step.screens.splice(index, 1);
        });
        // Keep the open list and keyboard focus while updating the previous step.
        if (box.checked) Array.prototype.forEach.call(draft.list.querySelectorAll('[data-progress-screen]'), function (other) {
          if (other !== box && other.getAttribute('data-progress-screen') === id) other.checked = false;
        });
      });
      label.appendChild(box);
      label.appendChild(document.createTextNode(' ' + screen.name));
      details.appendChild(label);
    });
    row.appendChild(details);
  }

  function drawValues(draft, focusIndex) {
    var rows = draft.rows;
    var shape = draft.shape;
    var list = draft.list;
    var focusTarget;
    list.textContent = '';
    rows.forEach(function (item, index) {
      var row = document.createElement('li');
      var fields = document.createElement('div');
      fields.className = 'studio-pair';
      row.appendChild(fields);
      var known = item !== null && typeof item === typeof shape.blank && Array.isArray(item) === Array.isArray(shape.blank);
      if (shape.fields) {
        drawTypedFields(fields, draft, item, index);
      } else if (known && shape.keys.every(function (key) {
        return key === null || item[key] === undefined || typeof item[key] === 'string';
      })) {
        shape.keys.forEach(function (key, col) { inputField(fields, draft, index, key, shape.labels[col]); });
        if (shape.progress) drawStepScreens(row, draft, item);
      } else {
        fields.textContent = 'Custom (kept)';
      }
      var actions = document.createElement('div');
      actions.className = 'studio-pair';
      row.appendChild(actions);
      function move(offset) {
        var current = draft.forRowChange();
        if (!current || index + offset >= current.rows.length || index >= current.rows.length) return;
        var moved = current.rows.splice(index, 1)[0];
        current.rows.splice(index + offset, 0, moved);
        current.changed(index + offset);
      }
      if (draft.move) {
        button(actions, '↑', 'Move item ' + (index + 1) + ' up', function () { move(-1); }).disabled = draft.fixed || index === 0;
        button(actions, '↓', 'Move item ' + (index + 1) + ' down', function () { move(1); }).disabled = draft.fixed || index === rows.length - 1;
      }
      var remove = button(actions, 'Remove', 'Remove item ' + (index + 1), function () {
        var current = draft.forRowChange();
        if (!current || index >= current.rows.length) return;
        current.rows.splice(index, 1);
        current.changed(Math.min(index, current.rows.length - 1));
      });
      remove.disabled = draft.fixed || (draft.tableHeadings && rows.length <= 2) || rows.length <= draft.min || guarded(draft, index);
      list.appendChild(row);
      if (index === focusIndex) focusTarget = fields.querySelector('input, button') || remove;
    });
    draft.add.disabled = draft.fixed || rows.length >= draft.max || (!!shape.cells && shape.blank.length < 2);
    if (focusIndex !== undefined) (focusTarget || draft.add).focus();
  }

  function values(record, slot, host, ctx) {
    var config = ctx.config;
    var path = resolveRowPath(record, config.path, ctx.row);
    var stored = path === undefined ? undefined : readPath(record, path);
    var original = JSON.stringify(stored === undefined ? [] : stored);
    // table/model.ts:29–39,68–87. The label and value headings share their positions with every cell row.
    var tableHeadings = path === 'props.columns' && !!record && record.type === 'Table';
    var fixed = tableHeadings && !!(record.props && Array.isArray(record.props.rows) && record.props.rows.length);
    var previous = slot.listDraft && slot.listDraft.fixed === fixed ? slot.listDraft : null;
    var shape = path === undefined ? null : rowShape(record, path, config.row);
    if (previous && shape && shape.cells && previous.shape.cells && JSON.stringify(previous.shape) !== JSON.stringify(shape)) {
      previous.shape = shape;
      drawValues(previous);
    }
    if (previous && previous.owner === record && previous.path === path && previous.original === original) return;
    // ENGINE c137755c L1-16 populates with the draft projection (L4-INT2-1).
    // The engine keys this owner by question_id or by the loaded node (engine.ts:801–806).
    // A flushed node already holds the edit and supplies the next baseline.
    var engineOwner = sessions[ctx.owner].owner;
    if (previous && previous.edited && previous.engineOwner === engineOwner && previous.path === path && record !== engineOwner.record) {
      if (JSON.stringify(previous.rows) === original) return;
      if (previous.inlineEdits && Array.isArray(stored)) {
        // A row-bound editor updated the projection. Keep our pending inline fields on the same draft.
        previous.rows = cloneRecord(stored);
        drawValues(previous);
        return;
      }
    }
    slot.listDraft = null;
    host.textContent = '';
    if (path === undefined) return;
    if (stored !== undefined && !Array.isArray(stored)) {
      host.textContent = 'Custom (kept)';
      return;
    }

    var draft = { owner: record, engineOwner: engineOwner, path: path, original: original, quoteId: ctx.quoteId,
      rows: JSON.parse(original), edited: false, max: config.max === undefined ? Infinity : config.max,
      min: config.min === undefined ? 0 : config.min, move: config.move !== false, guard: config.guard,
      fixed: fixed, tableHeadings: tableHeadings,
      shape: shape, list: document.createElement('ol') };
    if (tableHeadings && stored === undefined) draft.rows = ['', ''];
    if (draft.shape.fields) draft.inlineEdits = new Map();
    slot.listDraft = draft;
    host.appendChild(draft.list);
    var nouns = { left_chips: 'chip', right_chips: 'chip', messages: 'message', steps: 'step', step_names: 'step name', segments: 'step', reviews: 'review' };
    var typedNouns = { 'props.bars.items': 'bar', 'props.cycle.nodes': 'word', 'props.scale.zones': 'zone', 'props.store_badges': 'badge' };
    var noun = (shape.fields && typedNouns[path]) || nouns[config.path.split('.').pop()] || 'item';
    if (shape.cells) noun = 'row';
    if (tableHeadings) noun = 'column';
    draft.add = button(host, '+ Add ' + noun, '', function () {
      var current = draft.forRowChange();
      if (!current || current.add.disabled || current.rows.length >= current.max) return;
      current.rows.push(cloneRecord(current.shape.blank));
      current.changed(current.rows.length - 1);
    });
    draft.forRowChange = function () {
      // Flush the selected row's editors before changing indices, while their $row still names that row.
      if (draft.shape.fields && activeRow !== undefined && config.path === path) {
        api.populate(panel.getAttribute('data-insp-entry'), activeRecord, {});
      }
      return slot.listDraft;
    };
    draft.changed = function (focusIndex) {
      draft.edited = true;
      draft.inlineEdits = null;
      drawValues(draft, focusIndex);
      api.onInput(ctx.controlId);
    };
    drawValues(draft);
  }

  // Saved reviews library. The section library is today's sections list (GET/POST /api/admin/leadgen/sections).
  // Saving creates one ordinary section holding one Reviews part; picking copies its reviews into this part only.
  var SAVED_PREFIX = 'Saved reviews';
  function stripValue(id) {
    // ui-section-studio.ts collectSection reads the section strip selects #lg-section-activity / #lg-section-vertical.
    var el = document.getElementById(id);
    return el && typeof el.value === 'string' ? el.value.trim() : '';
  }
  function routeMessage(body, status) {
    var text = body && typeof body.error === 'string' ? body.error : 'The request failed (' + status + ').';
    var fields = body && body.fields && typeof body.fields === 'object' ? body.fields : null;
    if (fields) {
      var details = Object.keys(fields).map(function (key) { return String(fields[key]); }).filter(Boolean);
      if (details.length) text += ': ' + details.join(' ');
    }
    return text;
  }
  function libraryRequest(path, init) {
    return Promise.resolve().then(function () {
      return fetch('/api/admin/leadgen/' + path, init);
    }).then(function (response) {
      return Promise.resolve(response.json()).catch(function () { return null; }).then(function (body) {
        if (!response.ok) throw new Error(routeMessage(body, response.status));
        return body;
      });
    });
  }
  function savedParts(components, partType, path, found) {
    (Array.isArray(components) ? components : []).forEach(function (part) {
      if (!part || typeof part !== 'object') return;
      if (part.type === partType && Array.isArray(readPath(part, path))) found.push(part);
      savedParts(part.children, partType, path, found);
    });
    return found;
  }
  function library(record, slot, host, ctx) {
    var config = ctx.config;
    var engineOwner = sessions[ctx.owner] && sessions[ctx.owner].owner;
    var previous = slot.libraryDraft;
    if (previous && previous.engineOwner === engineOwner && previous.host === host && host.firstChild) return;
    slot.listDraft = null;
    host.textContent = '';
    var draft = { engineOwner: engineOwner, host: host, picked: undefined };
    slot.libraryDraft = draft;
    var actions = document.createElement('div');
    actions.className = 'studio-pair';
    host.appendChild(actions);
    var panel = document.createElement('div');
    host.appendChild(panel);
    var message = document.createElement('p');
    message.setAttribute('role', 'status');
    message.setAttribute('data-insp-library-message', '');
    host.appendChild(message);
    function say(text) { message.textContent = text; }
    function close() { panel.textContent = ''; }
    function currentRows() {
      var session = sessions[ctx.owner];
      var current = session ? draftRecord(session) : record;
      var path = resolveRowPath(current, config.path, ctx.row);
      return path === undefined ? undefined : readPath(current, path);
    }
    button(actions, 'Pick from saved reviews', '', function () {
      close();
      say('Loading saved reviews…');
      var query = 'search=' + encodeURIComponent(SAVED_PREFIX) + '&status=active&page_size=100';
      var activity = stripValue('lg-section-activity');
      if (activity) query += '&activity=' + encodeURIComponent(activity);
      libraryRequest('sections?' + query, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (body) {
          var choices = [];
          (body && Array.isArray(body.items) ? body.items : []).forEach(function (item) {
            var content = item && item.content_json;
            var parts = savedParts(content && content.components, config.partType, config.path, []);
            if (parts.length) choices.push({ name: String(item.section_name || item.public_id || ''), rows: readPath(parts[0], config.path) });
          });
          say(choices.length ? '' : 'No saved reviews yet' + (activity ? ' for this activity.' : '.'));
          if (!choices.length) return;
          var list = document.createElement('ul');
          panel.appendChild(list);
          choices.forEach(function (choice) {
            var row = document.createElement('li');
            row.className = 'studio-pair';
            list.appendChild(row);
            button(row, choice.name, 'Use ' + choice.name, function () {
              // A copy: later edits in this part never reach the saved section.
              draft.picked = cloneRecord(choice.rows);
              close();
              say('Copied ' + choice.rows.length + ' reviews from “' + choice.name + '”.');
              api.onInput(ctx.controlId);
            });
          });
          button(panel, 'Cancel', 'Cancel picking saved reviews', function () { close(); say(''); });
        })
        .catch(function (error) { say(error && error.message ? error.message : 'Saved reviews could not be loaded.'); });
    });
    button(actions, 'Save these for other funnels', '', function () {
      close();
      say('');
      var input = document.createElement('input');
      input.setAttribute('type', 'text');
      input.setAttribute('aria-label', 'Name for the saved reviews');
      input.setAttribute('placeholder', 'Name');
      input.className = 'form-input';
      panel.appendChild(input);
      var saving = false;
      button(panel, 'Save', 'Save the reviews to the section library', function () {
        if (saving) return;
        var name = String(input.value || '').trim();
        if (!name) { say('Give the saved reviews a name.'); return; }
        var rows = currentRows();
        if (!Array.isArray(rows) || !rows.length) { say('Add at least one review first.'); return; }
        var title = SAVED_PREFIX + ' · ' + name;
        var part = { type: config.partType, props: {} };
        var source = sessions[ctx.owner] ? draftRecord(sessions[ctx.owner]) : record;
        if (source && typeof source.question_id === 'string') part.question_id = source.question_id;
        writePath(part, config.path, cloneRecord(rows));
        var body = { section_name: title, headline_text: title, activity: stripValue('lg-section-activity'),
          vertical: stripValue('lg-section-vertical'), status: 'active', content_json: { components: [part] } };
        saving = true;
        say('Saving…');
        libraryRequest('sections', { method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) })
          .then(function () { close(); say('Saved as “' + title + '”.'); })
          .catch(function (error) { say(error && error.message ? error.message : 'The reviews could not be saved.'); })
          .then(function () { saving = false; });
      });
      button(panel, 'Cancel', 'Cancel saving the reviews', function () { close(); say(''); });
    });
  }

  function children(record, host, slot, ctx) {
    var list = document.createElement('ul');
    host.appendChild(list);
    var studio = api.studio;
    // W3: Columns draws its parts in a two-track grid (presets.ts renderColumns), so the first, third, ... part sits
    // in the left column and the second, fourth, ... in the right one. The Right column row lists those parts, and
    // each part can change column through the Studio's own outline move (one Undo step; nothing else is written).
    var rightList = null;
    var leftSuffix = '/content/left-column';
    var columns = record.type === 'Columns' && ctx && ctx.controlId.slice(-leftSuffix.length) === leftSuffix;
    if (columns) {
      var entry = slot.closest('[data-insp-entry]');
      var rightSlot = entry && entry.querySelector('[data-insp-covers="' + ctx.controlId.slice(0, -leftSuffix.length) + '/content/right-column' + '"]');
      if (rightSlot) {
        rightSlot.textContent = '';
        rightList = document.createElement('ul');
        rightList.setAttribute('data-insp-list-column', 'right');
        rightSlot.appendChild(rightList);
        list.setAttribute('data-insp-list-column', 'left');
      }
    }
    function open(parent, child, name) {
      if (child.question_id && studio && typeof studio.select === 'function') {
        button(parent, 'Open in outline', name && 'Open in outline for ' + name, function () {
          studio.select(child.question_id);
        });
      }
    }
    var parts = record.children || [];
    parts.forEach(function (child, index) {
      var props = child.props || {};
      var name = props.label || props.text || props.title || (typeof typeLabel === 'function' ? typeLabel(child.type) : child.type);
      var row = document.createElement('li');
      row.className = 'studio-pair';
      var caption = document.createElement('span');
      var layer = Array.from(document.querySelectorAll('[data-outline-qid]')).find(function (line) {
        return line.getAttribute('data-outline-qid') === child.question_id;
      });
      var handle = layer && layer.querySelector('[data-outline-handle]');
      if (handle) {
        var icon = document.createElement('span');
        icon.setAttribute('data-part-icon', '');
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = handle.textContent;
        row.appendChild(icon);
      }
      caption.setAttribute('data-part-name', '');
      caption.textContent = caption.title = name;
      row.appendChild(caption);
      open(row, child, name);
      var right = !!rightList && index % 2 === 1;
      var to = right ? index - 1 : index + 1;
      if (rightList && child.question_id && to < parts.length && studio && typeof studio.move === 'function') {
        var label = right ? 'Move to the left column' : 'Move to the right column';
        button(row, label, label + ': ' + name, function () { studio.move(child.question_id, to - index); });
      }
      (right ? rightList : list).appendChild(row);
    });
    if (!list.children.length && !(rightList && rightList.children.length)) open(host, record, '');
    if ((record.type === 'CardPanel' || record.type === 'Stack') && studio) {
      var inside = document.querySelector('[data-part-where="inside"]');
      var search = document.querySelector('[data-part-search]');
      if (inside && search) button(host, '+ Add part', 'Add a part inside', function () {
        if (studio.selected() !== record && record.question_id) studio.select(record.question_id);
        var add = document.querySelector('[data-rail-tab="add"]');
        if (add) add.click(); // the list of parts stands behind this tab
        document.getElementById('lg-add-parts-tab').click();
        inside.click();
        search.value = '';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        search.focus();
        // The Studio's own list has no search field: its first part is ready instead.
        if (document.activeElement !== search) {
          var first = Array.prototype.filter.call(document.querySelectorAll('.studio-parts [data-part-id]'), function (part) { return part.offsetParent; })[0];
          if (first) first.focus();
        }
      });
    }
  }

  api.widget('${WIDGET_ID}', {
    mount: function (slot) {
      var label = slot.closest('[data-insp-control]').querySelector('.form-label');
      if (label) {
        slot.setAttribute('role', 'group');
        slot.setAttribute('aria-label', label.textContent);
      }
    },
    populate: function (record, slot, ctx) {
      var config = ctx.config;
      var host = slot.querySelector('[data-insp-list]');
      if (config && config.mode === 'values') { values(record, slot, host, ctx); return; }
      if (config && config.mode === 'library') { library(record, slot, host, ctx); return; }
      if (config && config.mode === 'tap-order') { tapOrder(record, slot, host, ctx); return; }
      slot.listDraft = null;
      host.textContent = '';
      if (!config) return;
      if (config.mode === 'children') children(record, host, slot, ctx);
      if (config.mode === 'link') {
        var target = config.to === '#popups' ? 'dyn-popups' : config.to === '#event-plan' ? 'dyn-connectors' : '';
        var caption = target === 'dyn-popups' ? 'Pop-up rules' : 'Event plan';
        function addLink(label, href) {
          var link = document.createElement('a');
          link.textContent = label;
          link.setAttribute('href', href);
          host.appendChild(link);
        }
        if (!target) { addLink(config.to, config.to); return; }
        var lookup = window.__LG_INSPECTOR__.m08;
        var ticket = host.linkRequest = {};
        // Standalone inspector panels use their local anchors. Only a funnel
        // or a saved section can resolve links to the owning editor.
        if (!ctx.quoteId && !(lookup && lookup.section && lookup.section())) {
          addLink(caption, config.to);
          return;
        }
        function loadLinks() {
          var quotes = lookup && lookup.funnels ? lookup.funnels() :
            Promise.resolve(ctx.quoteId ? [{ public_id: ctx.quoteId }] : []);
          quotes.then(function (rows) {
            if (host.linkRequest !== ticket) return;
            host.textContent = rows.length ? '' : 'Add this screen to a funnel first.';
            rows.forEach(function (row) {
              addLink(caption + (rows.length > 1 ? ' (' + row.name + ')' : ''),
                '/admin/leadgen/quotes/' + encodeURIComponent(row.public_id) + '/edit' + (config.to === '#event-plan' ? '?screen=scr-event-plan' : '') + '#tab=' + target);
            });
          }, function () { if (host.linkRequest === ticket) host.textContent = 'Could not load the funnels for this screen.'; });
        }
        host.setAttribute('data-insp-link', '');
        host.textContent = 'Loading…';
        if (lookup && lookup.whenShown) lookup.whenShown(slot, loadLinks); else loadLinks();
      }
    },
    collect: function (scratch, slot, ctx) {
      if (ctx.config && ctx.config.mode === 'tap-order') { collectTapOrder(scratch, slot); return; }
      if (ctx.config && ctx.config.mode === 'library') {
        var picked = slot.libraryDraft && slot.libraryDraft.picked;
        if (picked === undefined) return;
        var target = resolveRowPath(scratch, ctx.config.path, ctx.row);
        if (target !== undefined) writePath(scratch, target, cloneRecord(picked));
        return;
      }
      var draft = slot.listDraft;
      if (!draft || !draft.edited || !ctx.config || ctx.config.mode !== 'values') return;
      var path = resolveRowPath(scratch, ctx.config.path, ctx.row);
      if (path === undefined) return;
      var original = draft.original;
      // Studio can install collect().record without repopulating the slot
      // (engine.ts:317–328). A subsequent edit can then undo the saved edit.
      // Step names belong to the progress record even when the active panel edits a theme.
      if (draft.engineOwner.record !== draft.owner) {
        var saved = readPath(draft.engineOwner.record, path);
        original = JSON.stringify(saved === undefined ? [] : saved);
      }
      var rows = draft.rows;
      var previous = readPath(scratch, path);
      if (draft.inlineEdits) {
        // A sibling $row widget may already have written to this scratch. Apply just our inline fields.
        if (!Array.isArray(previous)) return;
        var baseline = JSON.parse(original);
        draft.inlineEdits.forEach(function (keys, index) {
          var row = previous[index];
          var edited = draft.rows[index];
          if (!edited || !rowDisplays(draft.shape, row)) return;
          keys.forEach(function (key) {
            if (draft.shape.cells) {
              writePath(row, key, readPath(edited, key));
              return;
            }
            var value = edited[key];
            if (value === undefined) delete row[key];
            else put(row, key, value, baseline[index]);
          });
        });
        rows = previous;
      }
      if (draft.tableHeadings) {
        var hasCells = scratch.props && Array.isArray(scratch.props.rows) && scratch.props.rows.length;
        if (JSON.stringify(previous === undefined ? [] : previous) !== original) {
          if (!Array.isArray(previous)) return;
          var shown = JSON.parse(original);
          rows = previous.map(function (heading, index) {
            return index < draft.rows.length && heading === shown[index] ? draft.rows[index] : heading;
          });
        }
        if (!hasCells && readPath(draft.engineOwner.snapshot, path) === undefined && rows.length === 2 &&
            rows.every(function (heading) { return heading === ''; })) rows = undefined;
      }
      if (JSON.stringify(rows === undefined ? [] : rows) === original) return;
      if (draft.tableHeadings && rows && rows.length < 2) throw new Error('Add a label column and at least one value column.');
      if (draft.rows.length > draft.max) throw new Error('Keep at most ' + draft.max + ' items.');
      if (draft.inlineEdits) return; // Its touched fields are already on the scratch.
      var parent = ctx.config.parent;
      if (parent && readPath(scratch, parent.path) === undefined) writePath(scratch, parent.path, cloneRecord(parent.value));
      writePath(scratch, path, rows);
      if ((path === 'props.dyn.compare.left_chips' || path === 'props.dyn.compare.right_chips') && Array.isArray(previous)) {
        var compare = scratch.props.dyn.compare;
        var spans = compare.spans;
        if (!spans || !Object.keys(spans).length) return;
        var texts = [compare.left_label, compare.left_caption, compare.right_label, compare.right_caption]
          .concat(compare.left_chips || [], compare.right_chips || []);
        if (Array.isArray(compare.rows_under_pictures)) {
          compare.rows_under_pictures.forEach(function (row) { if (row) texts.push(row.left, row.right); });
        }
        Object.keys(spans).forEach(function (id) {
          var token = '{{v:' + id + '}}';
          function uses(text) { return typeof text === 'string' && text.indexOf(token) !== -1; }
          if (previous.some(uses) && !texts.some(uses)) delete spans[id];
        });
        if (!Object.keys(spans).length) delete compare.spans;
      }
    }
  });`,
  },
});
