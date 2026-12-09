import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "list";

export type ListConfig =
  | { mode: "values"; path: string; max?: number; row?: "text" | "pair" }
  | { mode: "children" }
  | { mode: "link"; to: string };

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
    if (row === 'pair') {
      var owner = keys.length ? readPath(record, keys.join('.')) : record;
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
    // The progress area's Steps control edits segment labels (l6/progress-area.ts:52–65).
    if (parent === 'sections' && field === 'segments') {
      return { blank: { label: '', screens: [] }, keys: ['label'], labels: ['Step'] };
    }
    return { blank: '', keys: [null], labels: ['Text'] };
  }

  function inputField(parent, draft, index, key, label) {
    var item = draft.rows[index];
    var original = key === null ? item : item[key];
    var input = document.createElement('input');
    input.setAttribute('type', 'text');
    input.setAttribute('aria-label', label + ' ' + (index + 1));
    if (draft.shape.keys.length > 1) input.setAttribute('placeholder', label);
    input.className = 'form-input';
    input.value = original === undefined ? '' : original;
    var displayed = input.value;
    function edit() {
      // A single-line input can display an old string differently. Keep its
      // exact value (or its absent key) if the operator restores that display.
      var value = input.value === displayed ? original : input.value;
      if (value === (key === null ? draft.rows[index] : item[key])) return;
      draft.edited = true;
      if (key === null) draft.rows[index] = value;
      else if (value === undefined) delete item[key];
      else item[key] = value;
    }
    input.addEventListener('input', edit);
    input.addEventListener('change', edit);
    parent.appendChild(input);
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
      if (known && shape.keys.every(function (key) {
        return key === null || item[key] === undefined || typeof item[key] === 'string';
      })) {
        shape.keys.forEach(function (key, col) { inputField(fields, draft, index, key, shape.labels[col]); });
      } else {
        fields.textContent = 'Custom (kept)';
      }
      var actions = document.createElement('div');
      actions.className = 'studio-pair';
      row.appendChild(actions);
      function move(offset) {
        var moved = rows.splice(index, 1)[0];
        rows.splice(index + offset, 0, moved);
        draft.changed(index + offset);
      }
      button(actions, '↑', 'Move item ' + (index + 1) + ' up', function () { move(-1); }).disabled = draft.fixed || index === 0;
      button(actions, '↓', 'Move item ' + (index + 1) + ' down', function () { move(1); }).disabled = draft.fixed || index === rows.length - 1;
      var remove = button(actions, 'Remove', 'Remove item ' + (index + 1), function () {
        rows.splice(index, 1);
        draft.changed(Math.min(index, rows.length - 1));
      });
      remove.disabled = draft.fixed || (draft.tableHeadings && rows.length <= 2);
      list.appendChild(row);
      if (index === focusIndex) focusTarget = fields.querySelector('input') || remove;
    });
    draft.add.disabled = draft.fixed || rows.length >= draft.max;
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
    if (previous && previous.owner === record && previous.path === path && previous.original === original) return;
    // ENGINE c137755c L1-16 populates with the draft projection (L4-INT2-1).
    // The engine keys this owner by question_id or by the loaded node (engine.ts:801–806).
    // A flushed node already holds the edit and supplies the next baseline.
    var engineOwner = sessions[ctx.owner].owner;
    if (previous && previous.edited && previous.engineOwner === engineOwner && previous.path === path &&
        record !== engineOwner.record && JSON.stringify(previous.rows) === original) return;
    slot.listDraft = null;
    host.textContent = '';
    if (path === undefined) return;
    if (stored !== undefined && !Array.isArray(stored)) {
      host.textContent = 'Custom (kept)';
      return;
    }

    var draft = { owner: record, engineOwner: engineOwner, path: path, original: original,
      rows: JSON.parse(original), edited: false, max: config.max === undefined ? Infinity : config.max,
      fixed: fixed, tableHeadings: tableHeadings,
      shape: rowShape(record, path, config.row), list: document.createElement('ol') };
    if (tableHeadings && stored === undefined) draft.rows = ['', ''];
    slot.listDraft = draft;
    host.appendChild(draft.list);
    var nouns = { left_chips: 'chip', right_chips: 'chip', messages: 'message', steps: 'step', segments: 'step', reviews: 'review' };
    var noun = tableHeadings ? 'column' : nouns[config.path.split('.').pop()] || 'item';
    draft.add = button(host, '+ Add ' + noun, '', function () {
      if (draft.rows.length >= draft.max) return;
      draft.rows.push(cloneRecord(draft.shape.blank));
      draft.changed(draft.rows.length - 1);
    });
    draft.changed = function (focusIndex) {
      draft.edited = true;
      drawValues(draft, focusIndex);
      api.onInput(ctx.controlId);
    };
    drawValues(draft);
  }

  function children(record, host) {
    var list = document.createElement('ul');
    host.appendChild(list);
    var studio = api.studio;
    function open(parent, child, name) {
      if (child.question_id && studio && typeof studio.select === 'function') {
        button(parent, 'Open in outline', name && 'Open in outline for ' + name, function () {
          studio.select(child.question_id);
        });
      }
    }
    (record.children || []).forEach(function (child) {
      var props = child.props || {};
      var name = props.label || props.text || props.title || (typeof typeLabel === 'function' ? typeLabel(child.type) : child.type);
      var row = document.createElement('li');
      row.className = 'studio-pair';
      row.textContent = name;
      open(row, child, name);
      list.appendChild(row);
    });
    if (!list.children.length) open(host, record, '');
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
      slot.listDraft = null;
      host.textContent = '';
      if (!config) return;
      if (config.mode === 'children') children(record, host);
      if (config.mode === 'link') {
        var link = document.createElement('a');
        var control = ctx.controlId.split('/').pop();
        link.textContent = control === 'pause-and-ask' ? 'Pop-up rules' : control === 'events-it-sends' ? 'Event plan' : config.to;
        link.setAttribute('href', config.to);
        host.appendChild(link);
      }
    },
    collect: function (scratch, slot, ctx) {
      var draft = slot.listDraft;
      if (!draft || !draft.edited || !ctx.config || ctx.config.mode !== 'values') return;
      var path = resolveRowPath(scratch, ctx.config.path, ctx.row);
      if (path === undefined) return;
      var original = draft.original;
      // Studio can install collect().record without repopulating the slot
      // (engine.ts:317–328). A subsequent edit can then undo the saved edit.
      if (activeRecord !== draft.owner) {
        var saved = readPath(activeRecord, path);
        original = JSON.stringify(saved === undefined ? [] : saved);
      }
      var rows = draft.rows;
      var previous = readPath(scratch, path);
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
