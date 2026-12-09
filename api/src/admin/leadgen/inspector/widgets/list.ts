import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "list";

export type ListConfig =
  | { mode: "values"; path: string; max?: number; row?: "text" | "pair" }
  | { mode: "children" }
  | { mode: "link"; to: string }
  // Saved reviews (KEYS.md saved-reviews-library, no new stored key): one Reviews part per ordinary
  // library section, created through POST /sections and picked back as a copy (router.ts GET/POST /sections).
  | { mode: "library"; path: "props.reviews"; partType: "Reviews" };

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
      if (config && config.mode === 'library') { library(record, slot, host, ctx); return; }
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
