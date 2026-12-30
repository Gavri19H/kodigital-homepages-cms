import { CHANGED_ELSEWHERE } from "../../save-fetch";
import { ENGINE_REFUSAL_SCRIPT } from "../../looks-move/engine-way";

// The newer editor's Connections page: one line per connection, opened in its place. connectors-ui.ts puts these
// pieces where the older editor has its cards and dialogs; the area, keys, discarding and Save around them are shared.

// Replaces the served dialogs before anything looks them up.
export const ROWS_SHELL = String.raw`
  function make(tag, attributes, text) {
    var node = document.createElement(tag);
    Object.keys(attributes || {}).forEach(function (key) { node.setAttribute(key, attributes[key]); });
    if (text) node.textContent = text;
    return node;
  }
  function pressable(text, attribute, main) {
    var attributes = { type: 'button', 'class': main ? 'btn btn-primary' : 'btn' };
    attributes[attribute] = '';
    return make('button', attributes, text);
  }
  function kindName(choice) {
    return { web: 'Web address', ga4_server: 'Google Analytics' }[choice.key] || choice.label;
  }
  (function () {
    panel.classList.add('l11-rows', 'one-card');
    [find('[data-l11-picker]'), find('[data-l11-editor]')].forEach(function (dialog) { dialog.parentNode.removeChild(dialog); });
    var served = find('[data-l11-list]');
    var rows = make('table', { 'data-l11-list': '', 'class': 'one-table', 'aria-label': 'Funnel connections' });
    var heads = rows.appendChild(make('thead')).appendChild(make('tr'));
    ['Name', 'Kind', 'State'].forEach(function (text) { heads.appendChild(make('th', { scope: 'col' }, text)); });
    served.parentNode.replaceChild(rows, served);
    var box = make('div', { 'data-l11-editor': '', role: 'group', 'aria-label': 'Connection settings' });
    box.appendChild(make('div', { 'data-l11-fields': '' }));
    box.appendChild(make('p', { 'data-l11-editor-status': '', role: 'alert' }));
    var last = box.appendChild(make('div', { 'data-l11-last': '' }));
    last.appendChild(pressable('Remove', 'data-l11-remove'));
    last.appendChild(make('span', { 'data-l11-space': '' }));
    last.appendChild(pressable('Cancel', 'data-l11-cancel'));
    last.appendChild(pressable('Done', 'data-l11-done'));
    var foot = make('div', { 'data-l11-foot': '' });
    var kinds = make('div', { 'data-l11-picker': '', role: 'group', 'aria-label': 'Add a connection', hidden: '' });
    var tiles = kinds.appendChild(make('div', { 'data-l11-tiles': '' }));
    choices.forEach(function (choice) {
      tiles.appendChild(make('button', { type: 'button', 'data-l11-choice': choice.key }, kindName(choice)));
    });
    kinds.appendChild(pressable('Cancel', 'data-l11-cancel'));
    var add = find('[data-l11-add]');
    var bar = add.parentNode;
    add.textContent = '+ Connection';
    foot.appendChild(add);
    foot.appendChild(find('[data-l11-status]'));
    foot.appendChild(find('[data-l11-save]')).textContent = 'Save data';
    bar.parentNode.removeChild(bar);
    var site = make('details', { 'data-l11-site': '', 'class': 'l11-fold' });
    site.appendChild(make('summary', {}, 'Site connections'));
    site.appendChild(make('div', { 'data-l11-postbacks': '' }));
    site.appendChild(make('a', { href: '/admin/conversions/connections' }, 'All site connections \u203a'));
    [box, kinds, foot, site].reduce(function (before, node) {
      before.parentNode.insertBefore(node, before.nextSibling);
      return node;
    }, rows);
    box.hidden = true;
  }());`;

export const ROWS_LIST = String.raw`
  var openId;
  var openNew;
  var keyNames = new Map();
  var checkKeys = false;
  var unconfirmed; // Exact body and version of the unanswered area PUT
  var lostFields = new Map(); // field Saves without a proven answer: what each may have stored
  var saving; // the page's Save, while it runs
  var offerState;
  function onPlan() {
    var host = panel.closest('[data-fo-hosting]');
    return !!host && host.getAttribute('data-fo-hosting') === 'scr-event-plan';
  }
  // The saved keys this connection sends with. Without one of them it sends nothing.
  function neededKeys(connector) {
    var names = [];
    ((connector.web || {}).headers || []).forEach(function (header) {
      if (header.vault) names.push(header.vault);
      String(header.value || '').replace(/\{\{vault:([a-z0-9_]+)\}\}/g, function (all, name) { names.push(name); });
    });
    (choiceFor(connector).keyFields || []).forEach(function (key) {
      if (key.name !== 'test_event_code' && (connector.kind !== 'facebook' || connector.facebook.server)) names.push(key.name);
    });
    return names;
  }
  function bodyOf(id) {
    return Array.from(list.children).find(function (item) { return item.getAttribute('data-l11-card') === id; });
  }
  function sendState(connector) {
    if (connector.kind === 'web' && !(connector.web.url || '').trim() ||
        connector.kind === 'pixel' && !(connector.pixel.pixel_id || '').trim() ||
        connector.kind === 'facebook' && !connector.facebook.pixel_ids.some(Boolean)) return 'Off';
    if (connector.kind === 'app_account') {
      // It sends with the key of the funnel's first product offer. A row that isn't saved yet says so until that is read.
      if (checkKeys && offerState === undefined) {
        offerState = 'asked';
        readOffer().then(function (found) { offerState = found.stored; }, function () { offerState = 'failed'; }).then(paintStates);
      }
      return offerState === true ? 'On' : offerState === false ? 'No key' : offerState === 'failed' || !savedArea.connectors.some(function (item) { return item.id === connector.id; }) ? 'Not checked' : '';
    }
    if (connector.kind === 'facebook' && !connector.facebook.browser && !connector.facebook.server) return 'Off';
    var needed = neededKeys(connector);
    if (!needed.length) return 'On';
    var keys = keyNames.get(connector.id);
    if (checkKeys && keys === undefined) {
      keyNames.set(connector.id, 'asked');
      listKeys(connector.id).then(function (rows) {
        keyNames.set(connector.id, rows.map(function (row) { return row.name; }));
      }).catch(function () { keyNames.set(connector.id, 'failed'); }).then(paintStates);
    }
    if (Array.isArray(keys)) return needed.some(function (name) { return keys.indexOf(name) < 0; }) ? 'No key' : 'On';
    return keys === 'failed' ? 'Not checked' : '';
  }
  function paintStates() {
    area.connectors.concat(openNew || []).forEach(function (connector) {
      var line = bodyOf(connector.id);
      if (!line) return;
      var state = line.querySelector('[data-l11-state]');
      state.textContent = sendState(connector);
      state.classList.toggle('is-on', state.textContent === 'On');
    });
  }
  // One body per connection: its row and, open, a second one that holds the settings.
  function drawLine(connector) {
    var open = connector.id === openId;
    var line = make('tbody', { 'data-l11-card': connector.id });
    var row = line.appendChild(make('tr'));
    var head = row.appendChild(make('th', { scope: 'row' })).appendChild(make('button', { type: 'button', 'data-l11-edit': '', 'aria-expanded': String(open), title: connector.name }));
    head.appendChild(make('span', { 'data-l11-name': '' }, connector.name));
    var kind = kindName(choiceFor(connector));
    row.appendChild(make('td', { 'data-l11-kind': '' }, kind === connector.name ? '' : kind));
    var last = row.appendChild(make('td'));
    last.appendChild(make('span', { 'class': 'one-arrow', 'aria-hidden': 'true' }, open ? '\u25be' : '\u25b8'));
    last.appendChild(make('span', { 'data-l11-state': '' }));
    if (open) line.appendChild(make('tr')).appendChild(make('td', { colspan: '3', 'class': 'one-open' })).appendChild(editor);
    return list.appendChild(line);
  }
  function renderList() {
    // What is typed in the open line stays: its box is only carried over.
    var typing = document.activeElement;
    if (openId) list.parentNode.insertBefore(editor, list.nextSibling);
    Array.from(list.tBodies).forEach(function (line) { line.remove(); });
    var shown = area.connectors.concat(openNew || []);
    list.tHead.hidden = !shown.length;
    shown.forEach(drawLine);
    if (typing && editor.contains(typing)) typing.focus();
    paintStates();
  }
  if (typeof IntersectionObserver === 'function') {
    var seen = new IntersectionObserver(function (entries) {
      if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
      seen.disconnect();
      checkKeys = true;
      paintStates();
    });
    seen.observe(list);
  } else checkKeys = true;`;

export const ROWS_FIELD = String.raw`
  // Fixed short choices are one bar. The list behind it keeps the value and its readers.
  function choiceBar(row, control, options, label) {
    control.hidden = true;
    var bar = row.appendChild(make('div', { 'data-l11-bar': '', role: 'group', 'aria-label': label }));
    options.forEach(function (option) {
      var pick = bar.appendChild(make('button', { type: 'button' }, option[1]));
      pick.addEventListener('click', function () {
        control.value = option[0];
        control.dispatchEvent(new Event('input', { bubbles: true }));
        control.dispatchEvent(new Event('change', { bubbles: true }));
        control.paint();
      });
    });
    control.paint = function () {
      Array.from(bar.children).forEach(function (pick, i) { pick.setAttribute('aria-pressed', String(options[i][0] === control.value)); });
    };
    control.paint();
  }
  function field(parent, label, name, type, value, options, bar) {
    var toggle = type === 'checkbox';
    var row = element(parent, 'div', toggle ? 'l11-switch' : 'l11-field');
    var id = 'l11-connector-field-' + (++fieldNumber);
    var caption = element(row, bar ? 'span' : 'label', 'form-label', label);
    if (!bar) caption.setAttribute('for', id);
    var control = element(row, type === 'select' ? 'select' : 'input', type === 'select' ? 'form-select' : toggle ? '' : 'form-input');
    control.setAttribute('id', id);
    control.setAttribute('name', name);
    if (type === 'select') options.forEach(function (option) { element(control, 'option', '', option[1]).value = option[0]; });
    else {
      // The server names a wrong address; the browser's own check stays out.
      control.setAttribute('type', type === 'url' ? 'text' : type);
      if (type === 'url') control.setAttribute('inputmode', 'url');
      if (type === 'password') control.setAttribute('autocomplete', 'new-password');
    }
    if (toggle) {
      control.setAttribute('role', 'switch');
      control.checked = Boolean(value);
    } else if (value !== undefined) control.value = value;
    if (bar) choiceBar(row, control, options, label);
    return control;
  }
  function fold(parent, title) {
    var box = parent.appendChild(make('details', { 'class': 'l11-fold' }));
    box.appendChild(make('summary', {}, title));
    return box.appendChild(make('div', { 'class': 'l11-grid' }));
  }
  function reveal(control) {
    for (var node = control.parentNode; node && node !== editor; node = node.parentNode) if (node.tagName === 'DETAILS') node.open = true;
  }
  // One line at the box it is about, until something is typed there.
  function sayAt(control, text) {
    var row = control.closest('.l11-field, .l11-switch') || control.parentNode;
    var line = row.querySelector('[data-l11-line]') || row.appendChild(make('p', { 'data-l11-line': '', role: 'alert' }));
    line.id = control.id + '-line';
    line.classList.remove('is-good');
    line.textContent = text;
    control.setAttribute('aria-describedby', line.id);
    control.setAttribute('aria-invalid', 'true');
    function clear() {
      line.textContent = '';
      control.removeAttribute('aria-invalid');
      control.removeAttribute('aria-describedby');
      control.removeEventListener('input', clear);
    }
    control.addEventListener('input', clear);
    reveal(control);
  }`;

export const ROWS_OPEN = String.raw`
  function placeSave() {
    var inside = openId && !onPlan();
    var place = inside ? editor.querySelector('[data-l11-last]') : find('[data-l11-foot]');
    if (save.parentNode !== place) place.appendChild(save);
    if (status.parentNode !== place) place.insertBefore(status, save);
    save.textContent = 'Save data';
  }
  function openDialog(box) {
    box.hidden = false;
    box.setAttribute('open', '');
    placeSave();
  }
  function closeDialog(box) {
    box.hidden = true;
    box.removeAttribute('open');
    if (box !== editor) return;
    fields.querySelectorAll('input[type="password"]').forEach(function (input) { input.value = ''; });
    fields.textContent = '';
    editorStatus.textContent = '';
    applyEditor = undefined;
    cancelEditor = undefined;
    openId = undefined;
    openNew = undefined;
    sendLogView++;
    placeSave();
    renderList();
    showStatus();
  }`;

// How a request ended: 'saved', 'refused' (4xx) or 'unsure' (5xx, no answer, no JSON where one is due).
export const ROWS_KEYS = String.raw`
  function ended(response) { return response.ok ? 'saved' : response.status >= 400 && response.status < 500 ? 'refused' : 'unsure'; }
  // A key and a field are stored with an empty 204; a good answer that is neither that nor whole JSON proves nothing.
  function proven(response) {
    return response.ok && response.status !== 204 ? response.json().then(function () { return response; }) : response;
  }
  function listKeys(id) {
    return saveFetch(vaultPath(id), { credentials: 'same-origin' }).then(function (response) {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(function (rows) {
      if (!Array.isArray(rows)) throw new Error();
      return rows;
    });
  }
  function sendKey(url, value) {
    return saveFetch(url, {
      method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: value })
    }).then(proven).then(ended).catch(function () { return 'unsure'; });
  }
  function putKey(id, name, value) {
    var keys = freshKeys.get(id);
    if (keys) keys.add(name);
    var write = sendKey(vaultPath(id) + '/' + encodeURIComponent(name), value);
    keyWrites.set(write, id);
    write.then(function () { keyWrites.delete(write); });
    return write;
  }`;

export const ROWS_EDIT = String.raw`
  // One saved key: "•••• 1357" with Replace, or a box with Save key.
  // state() gives undefined (being read), false (not readable), null (none) or the words of the saved one.
  function keyBox(parent, label, inputName, state, store, retry) {
    var input = field(parent, label, inputName, 'password');
    var row = input.parentNode;
    var saved = element(row, 'span', 'l11-key');
    var replacing = false;
    var line = make('p', { 'data-l11-line': '', role: 'alert' });
    var replace = button(row, 'Replace', function () { replacing = true; show(); input.focus(); });
    var again = button(row, 'Retry', function () { retry(); });
    var submit = button(row, 'Save key', function () {
      var value = input.value;
      if (!value) { say('Enter the key.'); return; }
      var sent = store(value);
      if (!sent) return;
      submit.disabled = true;
      say('');
      sent.then(function (end) {
        submit.disabled = false;
        if (end !== 'saved') { say(end === 'refused' ? 'Key not saved. Try again.' : 'Key not confirmed. Save it again.'); return; }
        // Typed since: that is another key.
        if (input.value === value) { input.value = ''; replacing = false; }
        if (!pendingKeyInput()) editorStatus.textContent = '';
        showStatus();
        show();
      });
    });
    function say(text) { line.textContent = text; if (text) reveal(input); }
    function show() {
      var now = state();
      var closed = (now === undefined || !!now) && !replacing && !input.value;
      input.hidden = submit.hidden = closed;
      saved.hidden = !closed;
      saved.textContent = now || '\u2026';
      replace.hidden = !closed || !now;
      again.hidden = now !== false;
      if (now === false && !line.textContent) line.textContent = 'Could not load. Retry.';
      else if (now !== false && line.textContent === 'Could not load. Retry.') line.textContent = '';
    }
    row.classList.add('l11-keyrow');
    var feedback = element(row, 'div', 'l11-key-feedback');
    feedback.appendChild(line);
    feedback.appendChild(again);
    input.addEventListener('input', function () { line.textContent = ''; showStatus(); });
    show();
    return { input: input, update: show };
  }

  // Each open line owns its boxes and what it read: a late answer for another connection changes nothing here.
  function keyControls(connectorId) {
    var hints = new Set();
    var metadata;
    var request = 0;
    function refresh() {
      var sequence = ++request;
      var pending = pendingWrites(connectorId);
      function read() { return listKeys(connectorId); }
      function done(rows) {
        if (sequence !== request) return;
        metadata = rows;
        if (rows) {
          keyNames.set(connectorId, rows.map(function (row) { return row.name; }));
          paintStates();
        }
        hints.forEach(function (show) { show(); });
      }
      return (pending.length ? Promise.all(pending).then(read) : read()).then(done, function () { done(false); });
    }
    function addKey(parent, label, inputName, readName, nameBox) {
      var control = keyBox(parent, label, inputName, function () {
        if (!metadata) return metadata;
        var row = metadata.find(function (key) { return key.name === readName(); });
        return row ? '\u2022\u2022\u2022\u2022 ' + (row.last4 || 'saved') : null;
      }, function (value) {
        if (discards.has(connectorId)) return;
        if (!readName()) { if (nameBox) sayAt(nameBox, 'Check the key.'); return; }
        return putKey(connectorId, readName(), value).then(function (end) {
          return end === 'saved' ? refresh().then(function () { return end; }) : end;
        });
      }, refresh);
      hints.add(control.update);
      if (!request) refresh();
      return {
        input: control.input, update: control.update,
        remove: function () { control.input.value = ''; hints.delete(control.update); }
      };
    }
    return { addKey: addKey, refresh: refresh };
  }

  function headerRows(parent, headers, presetNames, addKey) {
    var wrap = element(parent, 'div', 'l11-wide');
    element(wrap, 'span', 'form-label', 'Headers');
    var rows = element(wrap, 'div');
    var readers = new Map();
    function add(header) {
      var row = element(rows, 'div', 'l11-header');
      var name = field(row, 'Header name', 'header_name', 'text', header.name);
      // A preset may wrap its saved key in fixed text (e.g. the Loops Bearer header).
      var wrapped = typeof header.value === 'string' &&
        /^([^{}]*)\{\{vault:([a-z][a-z0-9_]{1,47})\}\}([^{}]*)$/.exec(header.value);
      var savedName = header.vault || (wrapped && wrapped[2]) || '';
      var source = field(row, 'Sends', 'header_source', 'select', savedName ? 'vault' : 'value', [['value', 'Text'], ['vault', 'Key']], true);
      var details = element(row, 'div', 'l11-value');
      var read;
      var keyControl;
      function showSource() {
        if (keyControl && keyControl.input.value) {
          source.value = 'vault';
          source.paint();
          keysReady();
          return;
        }
        if (keyControl) keyControl.remove();
        keyControl = undefined;
        details.textContent = '';
        if (source.value === 'value') {
          var plain = field(details, 'Header value', 'header_value', 'text', savedName ? '' : header.value);
          read = function () { return { name: name.value, value: plain.value }; };
          return;
        }
        var key = field(details, 'Key name', 'key_name', 'text', savedName);
        var secret = element(details, 'div');
        function readName() { return key.value; }
        function bindName() {
          if (keyControl && (keyControl.input.value || !presetNames.has(key.value))) keyControl.update();
          else if (keyControl) {
            keyControl.remove();
            keyControl = undefined;
            secret.textContent = '';
          } else if (!presetNames.has(key.value)) keyControl = addKey(secret, 'Key value', 'header_key', readName, key);
        }
        bindName();
        key.addEventListener('input', bindName);
        key.addEventListener('change', bindName);
        read = function () {
          return wrapped ? { name: name.value, value: wrapped[1] + '{{vault:' + key.value + '}}' + wrapped[3] }
            : { name: name.value, vault: key.value };
        };
      }
      showSource();
      source.addEventListener('change', showSource);
      var initial = read();
      readers.set(row, function () {
        var next = read();
        if (next.value === initial.value && next.vault === initial.vault) {
          return next.name === initial.name ? header : Object.assign({}, header, { name: next.name });
        }
        return ('vault' in next) === ('vault' in header) ? Object.assign({}, header, next) : next;
      });
      button(row, 'Remove', function () {
        if (keyControl) keyControl.remove();
        readers.delete(row);
        rows.removeChild(row);
        markTyped();
      }).setAttribute('aria-label', 'Remove header');
    }
    headers.forEach(add);
    button(wrap, '+ Header', function () { add({ name: '', value: '' }); markTyped(); }).className = 'l11-add';
    return function () { return Array.from(readers.values(), function (read) { return read(); }); };
  }
  // A row added or taken away counts as typed, like a letter in a box.
  function markTyped() { name0().dispatchEvent(new Event('input', { bubbles: true })); }
  function name0() { return fields.querySelector('[name="name"]'); }

  function pixelRows(parent, ids) {
    var wrap = element(parent, 'div', 'l11-field');
    element(wrap, 'span', 'form-label', 'Pixels');
    var rows = element(wrap, 'div');
    function add(value) {
      var row = element(rows, 'div', 'l11-field l11-pixel');
      var input = make('input', { type: 'text', name: 'pixel_id', 'class': 'form-input', 'aria-label': 'Pixel ID', id: 'l11-connector-field-' + (++fieldNumber) });
      input.value = value;
      row.appendChild(input);
      button(row, 'Remove', function () { rows.removeChild(row); markTyped(); check(); }).setAttribute('aria-label', 'Remove pixel');
    }
    (ids.length ? ids : ['']).forEach(add);
    button(wrap, '+ Pixel', function () { add(''); markTyped(); }).className = 'l11-add';
    var warning = element(wrap, 'div');
    warning.setAttribute('role', 'status');
    warning.hidden = true;
    var sequence = 0;
    function read() {
      return Array.from(rows.querySelectorAll('[name="pixel_id"]'), function (input) { return input.value.trim(); }).filter(Boolean);
    }
    function check() {
      var current = ++sequence;
      warning.hidden = true;
      // Funnel settings and the connector both accept pixel IDs of 5 to 20 digits.
      var pixels = Array.from(new Set(pixelIds.concat(read()).filter(function (id) { return /^\d{5,20}$/.test(id); })));
      var requests = [];
      // The Conversions check accepts six IDs. Cover every pixel of a larger quote.
      for (var i = 0; i < pixels.length; i += 6) {
        requests.push(saveFetch('/api/admin/conversions/double-count-check', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destination_connection_ids: [], offer_scope: { type: 'all', value: 'all' },
            product_scope: 'leadgen', pixel_ids: pixels.slice(i, i + 6) })
        }).then(function (response) {
          if (!response.ok) throw new Error();
          return response.json();
        }));
      }
      Promise.all(requests).then(function (replies) {
        if (current !== sequence) return;
        var twice = replies.flatMap(function (reply) { return reply && Array.isArray(reply.warnings) ? reply.warnings : []; });
        warning.textContent = '';
        warning.hidden = !twice.length;
        if (!twice.length) return;
        element(warning, 'p', 'l11-hint', 'Facebook may count the same event twice.');
        twice.forEach(function (match) { element(warning, 'p', 'l11-hint', [match.offer_label, match.event_name, match.dataset_id].filter(Boolean).join(' \u00b7 ')); });
      }).catch(function () { /* The advisory check is optional for this editor. */ });
    }
    rows.addEventListener('change', check);
    check();
    return read;
  }

  function accountCalls(parent, connectorId) {
    var table = document.importNode(find('[data-l11-account-calls]').content, true);
    table.querySelectorAll('[data-l11-call]').forEach(function (tr) {
      var moments = new Set();
      var names = new Set();
      area.plan.forEach(function (row) {
        row.cells.forEach(function (cell) {
          if (cell.connector_id !== connectorId || cell.op !== tr.getAttribute('data-l11-call')) return;
          moments.add(momentLabels[row.moment]);
          cell.fields.forEach(function (item) { names.add(item.name); });
        });
      });
      tr.querySelector('th').removeAttribute('title');
      tr.querySelector('[data-l11-when]').textContent = Array.from(moments).join(', ') || 'Not in the event plan';
      var sends = tr.querySelector('[data-l11-sends]');
      var text = Array.from(names).join(', ');
      if (!text) { sends.textContent = '\u2014'; return; }
      var whole = sends.appendChild(make('button', { type: 'button', 'class': 'l11-sends', 'aria-expanded': 'false' }, text));
      whole.addEventListener('click', function () { whole.setAttribute('aria-expanded', String(whole.getAttribute('aria-expanded') !== 'true')); });
    });
    element(parent, 'div', 'l11-wide l11-calls').appendChild(table);
  }

  // The key of the app belongs to a product offer, the Checkout's own first. The offers of this funnel come from the page that also stands alone.
  function readOffer(product) {
    var quote = document.getElementById('lg-quote-editor');
    var params = new URLSearchParams({ quote_id: panel.getAttribute('data-quote-public-id'), tab: 'App account', panel: '1' });
    if (quote && quote.getAttribute('data-variant-public-id')) params.set('variant', quote.getAttribute('data-variant-public-id'));
    if (product) params.set('product', product);
    return saveFetch('/admin/leadgen/dyn/r6-p16/scr-connections?' + params, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (reply) {
      if (!reply.ok) throw new Error();
      return reply.json();
    }).then(function (result) {
      if (typeof result.html !== 'string') throw new Error();
      var source = make('div');
      source.innerHTML = result.html;
      // The page has lists of quotes, funnels and versions too.
      var select = source.querySelector('select[name=product]');
      var state = source.querySelector('[data-key-state]');
      return { offers: Array.from(select ? select.options : [], function (option) { return [option.value, option.textContent]; }),
        selected: select && select.value, endpoint: result.data && result.data.endpoint, stored: !!state && state.textContent.indexOf('\u2022') === 0 };
    });
  }
  function offerKey(parent) {
    var box = element(parent, 'div', 'l11-wide l11-grid');
    var pick = 0;
    function load(product) {
      var own = ++pick;
      // The key box belongs to one offer: it goes until the other offer's own answer is here.
      box.querySelectorAll('.l11-keyrow').forEach(function (row) { row.parentNode.removeChild(row); });
      readOffer(product).then(function (found) {
        if (own !== pick) return;
        box.textContent = '';
        if (!found.endpoint) { element(box, 'p', 'l11-hint', 'No product offer in this funnel.'); return; }
        var offer = field(box, 'Product offer', 'product_offer', 'select', found.selected, found.offers);
        var stored = found.stored ? '\u2022\u2022\u2022\u2022 saved' : null;
        var key = keyBox(box, 'App internal key', 'app_internal_key', function () { return stored; }, function (value) {
          return sendKey(found.endpoint, value).then(function (end) {
            if (end === 'saved') {
              stored = '\u2022\u2022\u2022\u2022 ' + (Array.from(value).length < 12 ? 'saved' : Array.from(value).slice(-4).join(''));
              if (found.selected === found.offers[0][0]) { offerState = true; paintStates(); }
            }
            return end;
          });
        });
        // The picker only says whose key stands here; it is no change of the connection.
        offer.addEventListener('input', function (event) { event.stopPropagation(); });
        offer.addEventListener('change', function (event) {
          event.stopPropagation();
          if (!key.input.value) { load(offer.value); return; }
          offer.value = found.selected;
          keysReady();
        });
      }).catch(function () {
        if (own !== pick) return;
        box.textContent = '';
        element(box, 'p', 'l11-hint', 'Could not load. Retry.');
        button(box, 'Retry', function () { load(product); });
      });
    }
    load();
  }

  function matchTag(value) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))).then(function (hash) {
      return '"' + Array.from(new Uint8Array(hash), function (byte) { return ('0' + byte.toString(16)).slice(-2); }).join('') + '"';
    });
  }
  // Every version that may stand on the server: each unanswered field as it was, or as one of its Saves left it.
  function possibleTags() {
    var versions = [JSON.stringify(savedArea)].concat(unconfirmed ? unconfirmed.versions : []);
    lostFields.forEach(function (stores) {
      var before = versions;
      stores.forEach(function (store) {
        versions = versions.concat(before.map(function (text) {
          var version = JSON.parse(text);
          store(version);
          return JSON.stringify(version);
        }));
      });
      // At most 64. One left out is refused like another window's change, never overwritten.
      versions = Array.from(new Set(versions)).slice(0, 64);
    });
    return Promise.all(versions.map(function (text) { return matchTag(JSON.parse(text)); })).then(function (tags) { return tags.join(', '); });
  }
  // Test email endings and the API version of a stored connection can be saved alone.
  function fieldSave(control, connector, part, key) {
    var row = control.parentNode;
    row.classList.add('l11-keyrow');
    var mark = connector.id + ' ' + key;
    var submit = button(row, 'Save', function () {
      submit.disabled = true;
      said('');
      (function start() {
        // The page's Save first: this one builds on what it stored.
        if (saving) return saving.then(start);
        var write = send();
        keyWrites.set(write, connector.id);
        write.then(function () {
          keyWrites.delete(write);
          submit.disabled = false;
          // Only now is this field's Save over: the foot and the dot follow.
          if (areaMessage === 'Unsaved changes' && !save.unsaved()) showStatus('');
          listeners.forEach(function (fn) { fn(area); });
        });
      }());
    });
    function send() {
      var old = savedArea.connectors.find(function (item) { return item.id === connector.id; });
      var before = old && old[part][key];
      var listed = area.connectors.find(function (item) { return item.id === connector.id; });
      var held = listed && listed[part][key];
      var value = control.value.trim();
      if (!lostFields.has(mark) && value === (before || '')) { said('Saved.'); return Promise.resolve(); }
      return matchTag(before === undefined ? null : before).then(function (tag) {
        var body = {};
        body[key] = value || null;
        return saveFetch('/api/admin/leadgen/dyn/r6-p16/quotes/' + encodeURIComponent(panel.getAttribute('data-quote-public-id')) + '/connectors/' + encodeURIComponent(connector.id), {
          method: 'PATCH', credentials: 'same-origin', body: JSON.stringify(body),
          headers: { 'Content-Type': 'application/json', 'If-Match': tag }
        });
      }).then(proven).then(function (reply) {
        if (reply.ok) {
          lostFields.delete(mark);
          savedArea.connectors.forEach(function (item) { if (item.id === connector.id) put(item); });
          // A newer value that went into the list meanwhile stays.
          area.connectors.forEach(function (item) { if (item.id === connector.id && item[part][key] === held) put(item); });
          put(connector);
          boxStored.set(control, value);
          control.dispatchEvent(new CustomEvent('l11-stored', { detail: value }));
          listeners.forEach(function (fn) { fn(area); });
          if (control.value.trim() === value) said('Saved.');
          return;
        }
        if (ended(reply) === 'unsure') throw new Error();
        said(reply.status === 412 ? otherWindow : reply.status === 404 ? 'Check the connection.'
          : reply.status === 400 ? key === 'api_version' ? 'Choose a listed option.' : 'Enter endings like @test.com.' : notSaved);
      }).catch(function () {
        lostFields.set(mark, (lostFields.get(mark) || []).concat(function (version) {
          version.connectors.forEach(function (item) { if (item.id === connector.id) put(item); });
        }));
        // It may be stored: it stands in the list as not saved, so the page's Save sends it once more.
        area.connectors.forEach(function (item) { if (item.id === connector.id && item[part][key] === held) put(item); });
        said(unsure);
      });
      function put(item) {
        if (value) item[part][key] = value;
        else delete item[part][key];
      }
    }
    var line = row.appendChild(make('p', { 'data-l11-line': '', role: 'status' }));
    function said(text) { line.setAttribute('role', text && text !== 'Saved.' ? 'alert' : 'status'); line.textContent = text; line.classList.toggle('is-good', text === 'Saved.'); }
    control.addEventListener('input', function () { said(''); });
  }

  // As l8/endings.ts shows a stored setting; the exact stored text stays until it is changed.
  function endingsText(stored) {
    if (stored === undefined) return stored;
    if (stored === '@(example|test)\\.com$') return '@example.com, @test.com';
    return stored.split(',').map(function (entry) {
      var ending = entry.trim();
      return /^@.*\$$/.test(ending) ? ending.slice(0, -1).split('\\.').join('.') : ending;
    }).filter(Boolean).join(', ');
  }
  function endingsFit(text) {
    return !text.trim() || text.split(',').every(function (ending) {
      return /^@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]+$/i.test(ending.trim());
    });
  }

  // Taken back by hand, or stored by its own Save: a box then says what is stored, and nothing is unsaved.
  var boxStored = new Map();
  function boxControls() {
    return Array.from(editor.querySelectorAll('input:not([type=password]),select,textarea')).filter(function (control) { return control.name !== 'product_offer'; });
  }
  function boxValue(control) { return control.type === 'checkbox' ? control.checked : control.value.trim(); }
  save.isSaving = function () { return !!saving; };
  // The stored plan and the open draft have separate lifetimes.
  save.storedCount = 0;
  function draftChanged() {
    return (openId && !save.boxSame()) || (save.cellUnsaved && save.cellUnsaved());
  }
  function planStored() {
    if (savedRevision === revision) save.storedCount++;
    showStatus(savedRevision !== revision || draftChanged() ? 'Unsaved changes' : 'Saved');
  }
  save.cellChanged = function () {
    if (areaMessage === 'Saved' && draftChanged()) showStatus('Unsaved changes');
    else if (areaMessage === 'Unsaved changes' && !draftChanged() && !save.unsaved()) showStatus('');
  };
  save.boxSame = function () {
    var now = boxControls();
    return !openNew && now.length === boxStored.size && now.every(function (control) { return boxStored.get(control) === boxValue(control); });
  };

  function edit(draft, choice, isNew) {
    if (openId) closeDialog(editor);
    fields.textContent = '';
    editorStatus.textContent = '';
    openId = draft.id;
    openNew = isNew ? draft : undefined;
    renderList();
    var main = element(fields, 'div', 'l11-grid');
    var facebook = draft.kind === 'facebook';
    var stored = savedArea.connectors.some(function (item) { return item.id === draft.id; });
    var web = facebook ? draft.web || clone(choice.settings.web) : draft.kind === 'web' ? draft.web : undefined;
    var name = field(main, 'Name', 'name', 'text', draft.name);
    var initialName = name.value;
    function showName() {
      var row = bodyOf(draft.id);
      if (row) {
        row.querySelector('[data-l11-name]').textContent = name.value;
        row.querySelector('[data-l11-edit]').title = name.value;
      }
    }
    name.addEventListener('input', showName);
    var readers = [];
    var original = isNew ? undefined : clone(draft);
    var keyFields = choice.keyFields || [];
    var keys = keyControls(draft.id);
    keyFields.filter(function (key) { return key.name !== 'test_event_code'; }).forEach(function (key) {
      keys.addKey(main, key.label, key.name, function () { return key.name; });
    });
    if (facebook) {
      var fb = draft.facebook;
      var pixels = pixelRows(main, isNew ? pixelIds : fb.pixel_ids);
      var side = element(main, 'div', 'l11-side');
      var browser = field(side, 'Send from browser', 'browser', 'checkbox', fb.browser);
      var server = field(side, 'Send from server', 'server', 'checkbox', fb.server);
      var listed = choice.settings.facebook.api_version;
      var version = field(side, 'API version', 'api_version', 'select', fb.api_version,
        (fb.api_version === listed ? [] : [[fb.api_version, fb.api_version]]).concat([[listed, listed]]));
      var own = element(side, 'div', 'l11-link');
      element(own, 'span', 'form-label', 'Funnel pixel');
      own.appendChild(make('a', { href: '#tab=builder', 'data-goto-tab': 'builder' }, (pixelIds.join(', ') || 'None') + ' \u203a'));
      own.lastChild.addEventListener('click', function (event) { event.preventDefault(); });
      if (stored) fieldSave(version, draft, 'facebook', 'api_version');
      readers.push(function () { Object.assign(fb, { pixel_ids: pixels(), browser: browser.checked, server: server.checked, api_version: version.value }); });
    }
    if (draft.preset === 'ga4_server') {
      var ids = element(main, 'div', 'l11-wide l11-ids');
      ids.appendChild(document.importNode(find('[data-l11-measurement-ids]').content.querySelector('table'), true));
      ids.querySelector('caption').textContent = 'Measurement ID';
      ids.querySelector('thead th + th').textContent = 'ID';
      ids.querySelectorAll('tbody th + td').forEach(function (cell) { if (cell.textContent.indexOf('none:') === 0) cell.textContent = 'None'; });
      ids.appendChild(make('a', { href: '#tab=activation', target: '_blank', rel: 'noopener' }, 'Launch \u203a Activation \u203a Sites'));
    }
    if (draft.kind === 'google_ads') {
      var tag = field(main, 'Tag ID', 'tag_id', 'text', draft.google_ads.tag_id);
      readers.push(function () { draft.google_ads.tag_id = tag.value; });
      var labels = new Set(purchaseCells(area.plan, draft.id).map(function (cell) { return cell.event; }));
      var count = element(main, 'div', 'l11-link');
      element(count, 'span', 'form-label', 'Conversion labels');
      var link = count.appendChild(make('a', { href: '#', 'data-l11-labels': '' }, (labels.size || 'None') + ' in Event plan \u203a'));
      link.addEventListener('click', function (event) {
        event.preventDefault();
        var plan = document.querySelector('[data-insp-screens] [data-insp-screen="scr-event-plan"]');
        if (plan) plan.click();
      });
    }
    if (draft.kind === 'applovin') {
      var eventKey = field(main, 'Event key', 'event_key', 'text', draft.applovin.event_key);
      var initialKey = eventKey.value;
      readers.push(function () { if (eventKey.value !== initialKey) draft.applovin.event_key = eventKey.value; });
    }
    if (draft.kind === 'app_account') {
      offerKey(main);
      accountCalls(main, draft.id);
    }
    if (draft.kind === 'pixel') pixelFields(main, draft, name, choice, isNew, readers);

    if (web || draft.kind === 'app_account') {
      var request = fold(fields, 'Request');
      var url = field(request, 'Address', web ? 'url' : 'base_url', 'url', web ? web.url : draft.app_account.base_url);
      var initialUrl = url.value;
      if (!initialUrl) request.parentNode.open = true;
      if (!web) readers.push(function () { if (url.value !== initialUrl) draft.app_account.base_url = url.value; });
    }
    if (web) {
      if (!facebook) {
        var method = field(request, 'Method', 'method', 'select', web.method, [['GET', 'GET'], ['POST', 'POST'], ['PUT', 'PUT']], true);
        var body = field(request, 'Body type', 'body', 'select', web.body,
          [['json', 'JSON'], ['query', 'Address parameters'], ['form', 'Form']], true);
        readers.push(function () { web.method = method.value; web.body = body.value; });
      }
      var headers = headerRows(request, web.headers, new Set(keyFields.map(function (key) { return key.name; })), keys.addKey);
      // Read-only tracking details must preserve an omitted web spec and the saved header encoding.
      var initialHeaders = JSON.stringify(headers());
      readers.push(function () {
        var nextHeaders = headers();
        var headersChanged = JSON.stringify(nextHeaders) !== initialHeaders;
        if (!headersChanged && url.value === initialUrl) return;
        if (headersChanged) web.headers = nextHeaders;
        if (url.value !== initialUrl) web.url = url.value;
        draft.web = web;
      });
    }

    var amplitude = draft.preset === 'amplitude';
    if (stored || facebook || amplitude || draft.preset === 'loops') {
      var test = fold(fields, 'Test');
      keyFields.filter(function (key) { return key.name === 'test_event_code'; }).forEach(function (key) {
        keys.addKey(test, key.label, key.name, function () { return key.name; });
      });
      if (draft.preset === 'loops') {
        var only = field(test, 'Test mode', 'test_addresses_only', 'checkbox', web.test_addresses_only);
        readers.push(function () { if (only.checked || web.test_addresses_only !== undefined) web.test_addresses_only = only.checked; });
      }
      if (amplitude || draft.preset === 'loops') {
        var pattern = web.test_address_pattern;
        var endings = field(test, 'Test email endings', 'test_address_pattern', 'text',
          amplitude ? endingsText(pattern) : endingLabels.has(pattern) ? endingLabels.get(pattern) : pattern);
        var initialEndings = endings.value;
        endings.placeholder = '@test.com, @example.com';
        if (amplitude && stored) {
          fieldSave(endings, draft, 'web', 'test_address_pattern');
          endings.addEventListener('l11-stored', function (event) {
            initialEndings = event.detail;
            if (event.detail) original.web.test_address_pattern = event.detail;
            else delete original.web.test_address_pattern;
          });
        }
        if (amplitude ? !endingsFit(endings.value) : unmatchedEndings.has(pattern)) sayAt(endings, 'Enter endings like @test.com.');
        readers.push(function () {
          if (endings.value === initialEndings) return;
          if (endings.value.trim()) web.test_address_pattern = endings.value.trim();
          else delete web.test_address_pattern;
        });
      }
      if (stored) sendLog(test, draft);
    }

    applyEditor = function () {
      if (discards.has(draft.id) || !keysReady()) return false;
      // As the field's own Save checks it (r6-p16/connector-field.ts).
      if (amplitude && endings.value !== initialEndings && !endingsFit(endings.value)) {
        sayAt(endings, 'Enter endings like @test.com.');
        if (onPlan()) showStatus(draft.name + ': Enter endings like @test.com.');
        else endings.focus();
        return false;
      }
      if (name.value !== initialName) draft.name = name.value;
      readers.forEach(function (read) { read(); });
      var plan = isNew && draft.kind === 'pixel' && draft.pixel.preset ? withPresetCells(area.plan, draft) : area.plan;
      if (isNew || plainJson(draft) !== plainJson(original)) {
        var connectors = isNew ? area.connectors.concat(draft) : area.connectors.map(function (item) { return item.id === draft.id ? draft : item; });
        openNew = undefined;
        access.set(Object.assign({}, area, { connectors: connectors, plan: plan }));
      }
      closeDialog(editor);
      backTo(draft.id);
      return true;
    };
    cancelEditor = function () {
      if (isNew) discardFresh(draft.id, editor, function () { closeDialog(editor); backTo(draft.id); }, keys.refresh);
      else { closeDialog(editor); backTo(draft.id); }
    };
    editor.querySelector('[data-l11-remove]').hidden = isNew;
    boxStored = new Map(boxControls().map(function (control) { return [control, boxValue(control)]; }));
    openDialog(editor);
    editor.closest('[data-l11-card]').querySelector('[data-l11-edit]').focus({ preventScroll: true });
    if (isNew) editor.closest('[data-l11-card]').scrollIntoView({ block: 'nearest' });
  }

  function pixelFields(main, draft, name, choice, isNew, readers) {
    var px = draft.pixel;
    var call = px.call;
    var platform = field(main, 'Platform', 'pixel_preset', 'select', px.preset || '',
      pixelKeys.map(function (key) { return [key, pixelPresets[key].label]; }).concat([['', 'Custom']]));
    var pixelId = field(main, 'Pixel ID', 'pixel_id', 'text', px.pixel_id);
    var script = field(main, 'Script address', 'script_url', 'text', px.script_url);
    var custom = element(main, 'div', 'l11-wide l11-grid');
    var globalName = field(custom, 'Global name', 'pixel_global', 'text', call.global);
    var style = field(custom, 'Call style', 'pixel_style', 'select', call.style,
      [['fn', 'Function'], ['method', 'Method'], ['push', 'Queue']], true);
    var initVerb = field(custom, 'Init verb', 'pixel_init', 'text', call.init || '');
    var trackVerb = field(custom, 'Track verb', 'pixel_track', 'text', call.track);
    var initial = { platform: platform.value, script: script.value, id: pixelId.value };
    // A stored value that never works keeps saving; its line stays while it is there.
    [['script_url', script], ['global', globalName], ['name_var', globalName], ['init', initVerb]].forEach(function (entry) {
      pixelProblems.forEach(function (problem) {
        if (problem.id === draft.id && problem.key === entry[0]) sayAt(entry[1], entry[0] === 'script_url' ? 'Use a public script address.' : 'Choose another pixel name.');
      });
    });
    var shown = platform.value;
    function showPlatform() { custom.hidden = !!pixelPresets[platform.value]; }
    if (isNew && pixelPresets[shown] && name.value === choice.label) name.value = pixelPresets[shown].label;
    name.dispatchEvent(new Event('input'));
    platform.addEventListener('change', function () {
      var preset = pixelPresets[platform.value];
      if (preset) {
        if (pixelPresets[shown] && name.value === pixelPresets[shown].label) name.value = preset.label;
        name.dispatchEvent(new Event('input'));
        call = clone(preset.call);
        script.value = preset.script_url;
        globalName.value = call.global;
        style.value = call.style;
        style.paint();
        initVerb.value = call.init || '';
        trackVerb.value = call.track;
      }
      shown = platform.value;
      showPlatform();
    });
    showPlatform();
    readers.push(function () {
      if (script.value !== initial.script) px.script_url = script.value.trim();
      if (pixelId.value !== initial.id) px.pixel_id = pixelId.value.trim();
      if (platform.value) {
        if (platform.value === initial.platform) return;
        px.preset = platform.value;
        px.call = call;
        return;
      }
      delete px.preset;
      // Custom edits the four verbs on top of the call it started from.
      var next = Object.assign({}, call, { global: globalName.value.trim(), style: style.value, track: trackVerb.value.trim() });
      if (initVerb.value.trim()) next.init = initVerb.value.trim();
      else delete next.init;
      if (JSON.stringify(next) !== JSON.stringify(px.call)) px.call = next;
    });
  }

  // The keyboard goes on where the closed box stood.
  function backTo(id) {
    var line = bodyOf(id);
    (line ? line.querySelector('[data-l11-edit]') : find('[data-l11-add]')).focus({ preventScroll: true });
  }
  ['input', 'change'].forEach(function (type) {
    editor.addEventListener(type, function () { if (areaMessage === 'Saved') showStatus(''); });
  });
  function openLine(id) {
    var connector = area.connectors.find(function (item) { return item.id === id; });
    if (connector) edit(clone(connector), choiceFor(connector), false);
  }
  find('[data-l11-add]').addEventListener('click', function () {
    if (applyEditor && !applyEditor()) return;
    if (picker.hidden) openDialogPlain(picker); else closeDialog(picker);
  });
  function openDialogPlain(box) { box.hidden = false; box.querySelector('button').focus(); }
  picker.querySelector('[data-l11-cancel]').addEventListener('click', function () { closeDialog(picker); });
  picker.querySelectorAll('[data-l11-choice]').forEach(function (control) {
    control.addEventListener('click', function () {
      if (picker.hidden) return;
      var choice = choices.find(function (item) { return item.key === control.getAttribute('data-l11-choice'); });
      var draft = Object.assign({ id: crypto.randomUUID(), name: kindName(choice), kind: choice.kind }, clone(choice.settings));
      freshKeys.set(draft.id, new Set());
      keyNames.set(draft.id, []); // a new one has no key yet: nothing to ask the server
      if (choice.preset) draft.preset = choice.preset;
      closeDialog(picker);
      edit(draft, choice, true);
    });
  });
  editor.querySelector('[data-l11-cancel]').addEventListener('click', function () { if (cancelEditor) cancelEditor(); });
  editor.querySelector('[data-l11-done]').addEventListener('click', function () { if (applyEditor) applyEditor(); });
  editor.querySelector('[data-l11-remove]').addEventListener('click', function () {
    var id = openId;
    var removed = area.connectors.find(function (item) { return item.id === id; });
    if (!removed || discards.has(id)) return;
    confirmStep({
      title: 'Remove \u201c' + removed.name + '\u201d?',
      body: 'Its event plan entries go with the next Save.',
      confirm: 'Remove', cancel: 'Cancel'
    }).then(function (yes) {
      if (!yes || !area.connectors.some(function (item) { return item.id === id; })) return;
      var nextIndex = area.connectors.indexOf(removed);
      discardFresh(id, editor, function () {
        if (openId === id) closeDialog(editor);
        access.set(Object.assign({}, area, {
          connectors: area.connectors.filter(function (item) { return item.id !== id; }),
          plan: area.plan.map(function (row) {
            return Object.assign({}, row, { cells: row.cells.filter(function (cell) { return cell.connector_id !== id; }) });
          })
        }));
        var next = list.querySelectorAll('[data-l11-edit]')[nextIndex];
        (next || find('[data-l11-add]')).focus();
      });
    });
  });
  list.addEventListener('click', function (event) {
    // Anywhere in the row; the open settings under it are not part of it.
    var line = event.target.closest('[data-l11-card]');
    if (!line || editor.contains(event.target)) return;
    var id = line.getAttribute('data-l11-card');
    if (discards.has(id)) return;
    var same = id === openId;
    if (!picker.hidden) closeDialog(picker);
    // Another line: what is typed here goes into the list first, as with Done.
    if (applyEditor && !applyEditor()) return;
    if (!same) openLine(id);
  });
  if (typeof MutationObserver === 'function' && panel.closest('.lg-qpanel')) {
    new MutationObserver(placeSave).observe(panel.closest('.lg-qpanel'), { attributes: true, attributeFilter: ['data-fo-hosting'] });
  }

  renderList();

  // The site's own connections, read only when asked for.
  find('[data-l11-site]').addEventListener('toggle', function () {
    var box = find('[data-l11-postbacks]');
    if (!this.open || box.firstChild) return;
    (function load() {
      box.textContent = '';
      element(box, 'p', 'l11-hint', 'Loading\u2026');
      saveFetch('/api/admin/leadgen/media-platforms', { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (reply) {
        if (!reply.ok) throw new Error();
        return reply.json();
      }).then(function (body) {
        var platforms = body.media_platforms || body.items;
        if (!Array.isArray(platforms)) throw new Error();
        box.textContent = '';
        element(box, 'span', 'form-label', 'Postbacks');
        if (!platforms.length) element(box, 'p', 'l11-hint', 'None');
        platforms.forEach(function (item) {
          var on = item.enabled === true || item.enabled === 1;
          var line = element(box, 'div', 'l11-postback');
          element(line, 'span', '', item.name || item.platform || item.id);
          var address = item.postback_url_template || '';
          element(line, 'span', 'l11-cut', address).setAttribute('title', address);
          element(line, 'span', on ? 'is-on' : '', on ? 'On' : 'Off');
        });
      }).catch(function () {
        box.textContent = '';
        element(box, 'p', 'l11-hint', 'Could not load. Retry.');
        button(box, 'Retry', load);
      });
    }());
  });`;

export const ROWS_SENDS = String.raw`
  // The last sends of a stored connection. A late answer for another line is dropped.
  function sendLog(parent, connector) {
    var view = sendLogView;
    var wrap = element(parent, 'div', 'l11-wide');
    wrap.setAttribute('data-l11-send-log', '');
    var quote = encodeURIComponent(panel.getAttribute('data-quote-public-id'));
    (function load() {
      wrap.textContent = '';
      element(wrap, 'span', 'form-label', 'Last 50 sends');
      saveFetch('/api/admin/leadgen/dyn/l11/quotes/' + quote + '/connectors/' + encodeURIComponent(connector.id) + '/sends', {
        credentials: 'same-origin'
      }).then(function (response) {
        if (!response.ok) throw new Error();
        return response.json();
      }).then(function (rows) {
        if (!Array.isArray(rows)) throw new Error();
        if (view !== sendLogView) return;
        if (!rows.length) element(wrap, 'p', 'l11-hint', 'No sends yet.');
        else drawSends(wrap, rows, connector);
      }).catch(function () {
        if (view !== sendLogView) return;
        element(wrap, 'p', 'l11-hint', 'Could not load. Retry.');
        button(wrap, 'Retry', load);
      }).then(function () {
        // Known from the plan, so it stands there without the sends too.
        if (view === sendLogView) unwiredMoments(wrap, connector.id);
      });
    }());
  }
  function drawSends(wrap, rows, connector) {
    var table = element(element(wrap, 'div', 'l11-scroll'), 'table', 'table');
    var head = element(element(table, 'thead'), 'tr');
    var columns = ['Time (UTC)', 'Moment', 'Event', 'Answer', 'Reason', 'Test'];
    columns.forEach(function (name) { element(head, 'th', '', name).setAttribute('scope', 'col'); });
    var body = element(table, 'tbody');
    rows.forEach(function (row) {
      var tr = element(body, 'tr');
      var answer = row.reason === 'timeout' ? 'No answer' : row.outcome === 'accepted' && connector.preset === 'ga4_server' ? 'Received' : answerLabels[row.outcome] || '';
      [new Date(row.at).toISOString().slice(0, 19).replace('T', ' '), planMomentLabels[row.moment] || momentLabels[row.moment] || '', row.event,
        answer, row.reason || '', row.test ? 'Test' : ''].forEach(function (text, i) { element(tr, 'td', '', text).setAttribute('data-label', columns[i]); });
    });
  }`;

// The three ends of a save and the line of every known refusal. No word of the server is shown.
export const ROWS_WORDS = String.raw`
${ENGINE_REFUSAL_SCRIPT}
  var notSaved = 'Not saved. Try again.';
  var planRefusals = {
    secret_answer: 'This answer is private, so pick another.',
    ga_ep_prefix: 'Remove the ep. prefix.',
    ga_tid_missing: 'Set the measurement ID in ‘tid’.',
    invalid_frequency: 'Check this rule.',
    invalid_action: 'Check this action.',
    field_count: 'Keep at most 40 fields.',
    reserved_property: 'Choose another name. funnel_source is reserved.',
    meta_user_group: 'Choose User data for this Facebook field.',
    password_tap: 'Choose the Create account button for hidden typing.'
  };
  var unsure = 'Save not confirmed. Try again.';
  var otherWindow = ${JSON.stringify(CHANGED_ELSEWHERE)};
  var refusals = {
    invalid_url: 'Enter an address that starts with https://.', invalid_header: 'Header name: no spaces.',
    invalid_name: 'Enter 1\u201360 characters.', invalid_pattern: 'Enter endings like @test.com.', invalid_value: 'Enter text.',
    ambiguous_header: 'Choose text or key.', invalid_key: 'Check the key.', invalid_vault_name: 'Check the key.',
    browser_vault: 'Omit key references.', invalid_tag: 'Use AW- then digits.', pixel_count: 'Enter 1\u201310 pixels.',
    invalid_pixel: 'Check pixel ID.', invalid_pixel_name: 'Choose another pixel name.', pixel_name_taken: 'Choose another pixel name.',
    unusable_address: 'Use a public script address.', browser_destination_conflict: 'Match browser destinations.', area_size: 'Shorten settings.'
  };
  ['method', 'body', 'flag', 'kind', 'preset', 'style', 'version'].forEach(function (key) { refusals['invalid_' + key] = 'Choose a listed option.'; });
  ['invalid_object', 'invalid_list', 'invalid_json', 'invalid_id', 'duplicate_id', 'unknown_setting'].forEach(function (key) {
    refusals[key] = 'Check connection settings.';
  });
  function lineOf(code, item) {
    var web = item.web || {};
    if (code !== 'invalid_url' || !/^https:\/\//i.test(web.url || (item.app_account || {}).base_url || '')) return refusals[code];
    return item.preset === 'ga4_server' ? 'Enter an address ending in /g/collect.' : 'Check the address.';
  }
  // The box a refused path stands for, in the open line.
  function boxOf(path) {
    function named(name, index) { return fields.querySelectorAll('[name="' + name + '"]')[index || 0]; }
    var header = /^web\.headers\[(\d+)\](?:\.(\w+))?/.exec(path);
    if (header) {
      var row = fields.querySelectorAll('.l11-header')[header[1]];
      if (!row) return;
      return header[2] === 'name' ? row.querySelector('[name="header_name"]')
        : header[2] ? row.querySelector('[name="header_value"], [name="key_name"]') : row.querySelector('[name="header_source"]');
    }
    var pixel = /^facebook\.pixel_ids(?:\[(\d+)\])?/.exec(path);
    if (pixel) return named('pixel_id', pixel[1]);
    var last = path.split('.').pop();
    return named({ global: 'pixel_global', name_var: 'pixel_global', style: 'pixel_style', init: 'pixel_init', track: 'pixel_track',
      preset: 'pixel_preset' }[last] || last);
  }
  // Beside Save one line for each refused place of the plan. The first refused event opens, with its notes at their boxes.
  function planLines(issues, sent) {
    function cellOf(issue) { return /^plan\[(\d+)\]\.cells\[(\d+)\](?:\.fields\[(\d+)\])?/.exec(issue.path || ''); }
    issues = issues.filter(function (issue) { return /^plan/.test(issue.path || ''); });
    var known = issues.filter(function (issue) { return cellOf(issue) && Object.prototype.hasOwnProperty.call(planRefusals, issue.code); });
    var at = known[0] && cellOf(known[0]);
    var there = known.filter(function (issue) { return cellOf(issue)[1] === at[1] && cellOf(issue)[2] === at[2]; });
    var row = at && sent.plan[at[1]];
    var opened = row && row.cells[at[2]] && save.refusedCell && save.refusedCell(row.moment, row.cells[at[2]], there.map(function (issue) {
      return { kind: 'server', index: cellOf(issue)[3], named: /\.name$/.test(issue.path), code: issue.code, message: planRefusals[issue.code] };
    }));
    var said = [];
    return issuesText(issues.map(function (issue) {
      return { path: issue.path, message: known.indexOf(issue) === -1 ? notSaved
        : issue.code === 'ga_ep_prefix' ? 'Remove the ep. prefix from the field name. Google Analytics adds it when sending.'
        : opened && there.indexOf(issue) !== -1 ? 'Check this event.' : planRefusals[issue.code] };
    }).filter(function (line) {
      // What no field owns says the same words once for each event.
      var cell = cellOf(line);
      if (!cell || cell[3]) return true;
      var words = cell[0] + line.message;
      return said.indexOf(words) === -1 && said.push(words);
    }), sent);
  }
  // The first refused connection opens and each of its lines stands at its box. Gives the words for the foot.
  function refusalText(issues, sent) {
    var first = issues[0];
    if (!first) return notSaved;
    var text = Object.prototype.hasOwnProperty.call(refusals, first.code) ? refusals[first.code] : notSaved;
    var at = /^(connectors|plan)\[(\d+)\]/.exec(first.path || '');
    var item = at && (sent[at[1]] || [])[at[2]];
    if (!item) return text;
    if (text !== notSaved) text = lineOf(first.code, item);
    if (at[1] === 'plan') {
      if (!onPlan()) return 'Event plan, ' + (planMomentLabels[item.moment] || item.moment) + ': check its fields.';
      return plainRefusal(planLines(issues, sent));
    }
    if (onPlan()) return item.name + ': ' + text;
    if (openId !== item.id) {
      // Another line was opened meanwhile: it stays, and the words name the refused one.
      if (openId || !area.connectors.some(function (row) { return row.id === item.id; })) return item.name + ': ' + text;
      openLine(item.id);
    }
    var shown;
    issues.forEach(function (issue) {
      if (issue.path.indexOf(at[0] + '.') !== 0) return;
      var control = boxOf(issue.path.slice(at[0].length + 1));
      if (!control || control.getAttribute('aria-invalid') || !refusals[issue.code]) return;
      sayAt(control, lineOf(issue.code, item));
      if (!shown) shown = control;
    });
    if (!shown) editorStatus.textContent = text;
    else if (!shown.hidden) shown.focus();
    return 'Unsaved changes';
  }
  // A refusal without a named field stands at the Save that was pressed: here, or in the page's own line (inspector/screen-host.ts).
  var pressedAbove = false;
  save.refusal = '';
  function plainRefusal(text) {
    save.refusal = text;
    return pressedAbove ? '' : text;
  }
  // The other Save says the same refusal now.
  save.refusalMoved = function () {
    if (save.refusal && areaMessage === save.refusal) showStatus('');
  };
  function newPress() {
    if (save.refusal && areaMessage === save.refusal) showStatus('Unsaved changes');
    save.refusal = '';
    pressedAbove = !!save.fromAbove;
  }
  function saveEnd(response, submitted) {
    if (ended(response) === 'unsure') throw new Error();
    if (response.status === 412) return plainRefusal(otherWindow);
    if (response.status === 404) return plainRefusal('Check the funnel.');
    return response.json().catch(function () { return {}; }).then(function (result) {
      if (response.status === 409) return plainRefusal(engineRefusal(result) || notSaved);
      var issues = result && Array.isArray(result.issues) ? result.issues : [];
      return issues.length ? refusalText(issues, submitted) : plainRefusal(notSaved);
    });
  }`;
