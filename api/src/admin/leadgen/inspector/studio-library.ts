// FULL-FO (conductor ruling C-28, item 1): the Studio's "Section library" screen (fn-library, group "Building") works
// IN the Studio. Its Find tab lists the saved sections (search, activity, vertical, status, used, kind, numbers for a
// period with previous / next period), its Row tab acts on the row picked in that list (the open section until another
// is picked) and its "Copy into a funnel" tab adds it to a funnel. The behaviour is the Sections list page's own code,
// moved to ../sections-list-shared.ts and served here with Studio options: the same analytics hydrator (fillRow), the
// same row actions (Duplicate, Delete, Archive, Reactivate, Usage — the list's document listener, here listening inside
// the panel and redrawing the list instead of reloading the page) and the same "Copy into a funnel" dialog.
//
// Served only by the full Studio (ui-sections.ts sectionEditorHtml), after the Studio script, so the
// inspector client (window.__LG_INSPECTOR__) exists. The Sections list page and the flag-off Studio are unchanged.
import { sectionListScript, sectionPlacementScript } from "../sections-list-shared";

const PANEL = `document.querySelector('[data-insp-entry="fn-library"]')`;

// The list's row-action listener runs inside the panel; a finished action redraws the Studio list (the page reload is
// kept as the fallback the list page uses).
const ROW_ACTIONS = sectionListScript({
  listen: `(${PANEL} || document)`,
  done: "if (window.__LG_SECTION_LIBRARY__) { window.__LG_SECTION_LIBRARY__.done(el); return; } window.location.reload();",
  expose: "  window.__LG_SECTION_LIBRARY_FILL__ = fillRow;\n",
});
// After "Done" the dialog is ready for the next placement and the list redraws (the list page reloads instead).
const PLACEMENT = sectionPlacementScript({
  completed: "completed = false; choices.hidden = false; add.hidden = false; cancel.textContent = 'Cancel';"
    + " if (window.__LG_SECTION_LIBRARY__) { window.__LG_SECTION_LIBRARY__.done(null); return; } window.location.reload(); return;",
});

const LIBRARY = String.raw`
(function () {
  var inspector = window.__LG_INSPECTOR__;
  var panel = ${PANEL};
  if (!inspector || typeof inspector.action !== 'function' || !panel) return;
  var api = '/api/admin/leadgen';
  var editor = document.getElementById('lg-section-editor');
  var current = editor && editor.getAttribute('data-section-public-id');
  var search = new URLSearchParams(window.location.search || '');
  var quoteParam = search.get('quote_id');
  function field(id) { return panel.querySelector('[data-insp-control="fn-library/' + id + '"]'); }
  function make(tag, attrs, text) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { el.setAttribute(name, attrs[name]); });
    if (text !== undefined) el.textContent = text;
    return el;
  }
  // The reason line of a control row (role=status), as the other Studio screen panels show it.
  function say(id, message) {
    var row = field(id);
    if (!row) return;
    var note = row.querySelector('[data-fo-note]');
    if (!message) { if (note) note.parentNode.removeChild(note); return; }
    if (!note) { note = make('p', { 'class': 'form-help', 'data-fo-note': '', role: 'status' }); row.appendChild(note); }
    note.textContent = message;
  }
  function press(id, caption) {
    var row = field(id);
    if (!row) return;
    Array.prototype.forEach.call(row.querySelectorAll('[data-insp-option]'), function (chip) {
      chip.setAttribute('aria-pressed', String(chip.getAttribute('data-insp-option') === caption));
    });
  }
  function input(id) { var row = field(id); return row && row.querySelector('input, select'); }

  // ---- The period: the list page's date window (date-window.ts), with the catalogue's choices. UTC days. ----
  var DAY = 86400000;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var PRESETS = [
    { key: 'today', label: 'Today', days: 1, back: 0 }, { key: 'yesterday', label: 'Yesterday', days: 1, back: 1 },
    { key: '7d', label: 'Last 7 days', days: 7, back: 0 }, { key: '14d', label: 'Last 14 days', days: 14, back: 0 },
    { key: '30d', label: 'Last 30 days', days: 30, back: 0 }, { key: '90d', label: 'Last 90 days', days: 90, back: 0 }
  ];
  function utcDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function dayMs(ymd) { return Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))); }
  function addDays(ymd, days) { return utcDay(dayMs(ymd) + days * DAY); }
  function lengthInDays(from, to) { return Math.round((dayMs(to) - dayMs(from)) / DAY) + 1; }
  function today() { return utcDay(Date.now()); }
  function presetWindow(preset) {
    var to = addDays(today(), -preset.back);
    return { from: addDays(to, -(preset.days - 1)), to: to };
  }
  function presetFor(from, to) {
    return PRESETS.filter(function (p) { var w = presetWindow(p); return w.from === from && w.to === to; })[0] || null;
  }
  function formatDay(ymd, year) {
    return String(Number(ymd.slice(8, 10))) + ' ' + MONTHS[Number(ymd.slice(5, 7)) - 1] + (year ? ' ' + ymd.slice(0, 4) : '');
  }
  function span(from, to) {
    if (from === to) return formatDay(from, true);
    return formatDay(from, from.slice(0, 4) !== to.slice(0, 4)) + ' – ' + formatDay(to, true);
  }
  // shiftDateWindow (date-window.ts): moved by its own length; forward stops at today.
  function shift(win, direction) {
    var days = lengthInDays(win.from, win.to);
    if (direction < 0) return { from: addDays(win.from, -days), to: addDays(win.to, -days) };
    if (win.to >= today()) return null;
    var to = addDays(win.to, days);
    if (to > today()) to = today();
    return { from: addDays(to, -(days - 1)), to: to };
  }
  // "1 Nov 2026 – 30 Nov 2026" or "2026-11-01 – 2026-11-30".
  function parseDay(text) {
    text = text.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return utcDay(dayMs(text)) === text ? text : null;
    var m = text.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/);
    if (!m) return null;
    var month = MONTHS.map(function (name) { return name.toLowerCase(); }).indexOf(m[2].toLowerCase());
    if (month < 0) return null;
    var ymd = utcDay(Date.UTC(Number(m[3]), month, Number(m[1])));
    return Number(ymd.slice(8, 10)) === Number(m[1]) ? ymd : null;
  }
  function parseSpan(text) {
    var parts = String(text || '').split(/\s+[–—-]\s+|\s+to\s+/);
    if (parts.length !== 2) return null;
    var from = parseDay(parts[0]), to = parseDay(parts[1]);
    if (!from || !to || from > to || to > today() || lengthInDays(from, to) > 366) return null;
    return { from: from, to: to };
  }

  // ---- What the list shows ----
  var STATUS = { 'All': '', 'Active': 'active', 'Archived': 'archived' };
  var USED = { 'Any usage': '', 'In live funnels': 'live', 'Not used': 'none' };
  // The catalogue still supplies the old captions. Keep the choices and their actions together.
  var usage = field('find/used');
  if (usage) {
    var captions = Object.keys(USED);
    Array.prototype.forEach.call(usage.querySelectorAll('[data-insp-option]'), function (button, index) {
      var caption = captions[index];
      if (!caption) return;
      button.textContent = caption;
      button.setAttribute('data-insp-option', caption);
      button.setAttribute('aria-label', caption);
    });
  }
  var filters = { search: '', activity: '', vertical: '', status: 'active', used: '' };
  var win = presetWindow(PRESETS[4]);
  var items = [], page = 1, hasNext = false, loading = 0, loaded = false, picked = null;

  var box = make('div', { 'data-fo-library': '' });
  // The inspector column is narrow: each section is one block (name on its own line, then status and numbers).
  box.appendChild(make('style', {}, '[data-fo-library] table{width:100%;border-collapse:collapse}'
    + '[data-fo-library] thead{display:none}'
    + '[data-fo-library] tbody tr{display:grid;grid-template-columns:1fr auto auto;gap:2px 10px;padding:4px 0;border-bottom:1px solid #E4E8EF}'
    + '[data-fo-library] tbody td{padding:0;border:0;font-size:12px}'
    + '[data-fo-library] tbody td:first-child{grid-column:1/-1}'
    + '[data-fo-library] td[data-metric="views"]::before{content:"Views ";color:#6B7486}'
    + '[data-fo-library] td[data-metric="continue_rate"]::before{content:"Continue ";color:#6B7486}'
    + '[data-fo-library] [data-fo-library-pick]{display:block;width:100%;text-align:start;white-space:normal;overflow-wrap:break-word;padding:2px 4px}'
    + '[data-fo-library] [data-fo-library-pick][aria-pressed="true"]{font-weight:600;background:#EAF0F6}'));
  var windowLine = box.appendChild(make('p', { 'class': 'form-help', 'data-fo-library-window': '' }));
  var statusLine = box.appendChild(make('p', { role: 'status', 'class': 'form-help', 'data-fo-library-status': '' }));
  var wrapper = box.appendChild(make('div', { 'class': 'table-wrapper', style: 'max-width:100%;overflow:auto' }));
  var table = wrapper.appendChild(make('table', { 'class': 'table', 'aria-label': 'Sections',
    'data-analytics-url-prefix': '/api/admin/leadgen/sections/' }));
  var head = table.appendChild(make('thead')).appendChild(make('tr'));
  [['Section', ''], ['Status', ''], ['Views', 'lg-num'], ['Continue rate', 'lg-num']].forEach(function (col) {
    head.appendChild(make('th', col[1] ? { scope: 'col', 'class': col[1] } : { scope: 'col' }, col[0]));
  });
  var body = table.appendChild(make('tbody'));
  var more = box.appendChild(make('button', { type: 'button', 'class': 'btn btn-sm btn-secondary', 'data-fo-library-more': '' }, 'More sections'));
  more.hidden = true;
  var triggers = box.appendChild(make('div', { 'data-fo-library-triggers': '' }));
  triggers.hidden = true;
  var findTab = panel.querySelector('[data-insp-tab="Find"]');
  if (findTab) findTab.appendChild(box);

  // The Row tab's "Usage" row shows the list page's usage panel for the picked section.
  var usageRow = field('row/usage-business-start-date');
  var usageHolder = make('div', { 'data-fo-library-usage': '' });
  if (usageRow) {
    var emptyList = usageRow.querySelector('ul');
    if (emptyList) emptyList.hidden = true;
    usageRow.appendChild(usageHolder);
  }

  function drawWindow() {
    var preset = presetFor(win.from, win.to);
    windowLine.textContent = 'Numbers for ' + (preset ? preset.label + ' · ' : '') + span(win.from, win.to) + ' (UTC).';
    table.setAttribute('data-analytics-from', win.from);
    table.setAttribute('data-analytics-to', win.to);
    var period = input('find/numbers-for');
    if (period) period.value = preset ? preset.key : 'custom';
    var dates = input('find/from-to-custom-dates-utc');
    if (dates && document.activeElement !== dates) dates.value = span(win.from, win.to);
    var buttons = field('find/btns-8');
    var next = buttons && Array.prototype.filter.call(buttons.querySelectorAll('[data-insp-action]'), function (b) {
      return /Next period/.test(b.textContent);
    })[0];
    if (next) next.disabled = !shift(win, 1);
  }
  function fillMetrics() {
    var fill = window.__LG_SECTION_LIBRARY_FILL__;
    if (!fill) return;
    Array.prototype.forEach.call(body.querySelectorAll('tr[data-entity-id]'), function (row) {
      Array.prototype.forEach.call(row.querySelectorAll('td[data-metric]'), function (cell) {
        cell.textContent = '…';
      });
      fill(table, row);
    });
  }
  function kind() {
    var chip = field('find/kind') && field('find/kind').querySelector('[data-insp-option][aria-pressed="true"]');
    return chip && chip.getAttribute('data-insp-option') === 'Pop-up sections' ? 'popup' : 'page';
  }
  function rowFor(item) {
    var row = make('tr', { 'data-entity-id': String(item.id), 'data-entity-name': item.section_name });
    var name = make('td');
    var pick = make('button', { type: 'button', 'class': 'btn btn-sm btn-secondary', 'data-fo-library-pick': item.public_id,
      'aria-pressed': String(!!picked && picked.public_id === item.public_id) },
      item.section_name + (item.public_id === current ? ' (open)' : ''));
    name.appendChild(pick);
    row.appendChild(name);
    row.appendChild(make('td', {}, item.status));
    row.appendChild(make('td', { 'class': 'lg-num', 'data-metric': 'views' }, '…'));
    row.appendChild(make('td', { 'class': 'lg-num', 'data-metric': 'continue_rate' }, '…'));
    return row;
  }
  function draw() {
    body.textContent = '';
    var shown = items.filter(function (item) { return (item.display_mode === 'popup' ? 'popup' : 'page') === kind(); });
    shown.forEach(function (item) { body.appendChild(rowFor(item)); });
    if (!shown.length) {
      var empty = make('tr');
      empty.appendChild(make('td', { colspan: '4' }, 'No sections found.'));
      body.appendChild(empty);
    }
    more.hidden = !hasNext;
    fillMetrics();
  }
  function request(path) {
    return fetch(api + path, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (response) {
      return response.json().catch(function () { return null; }).then(function (json) {
        if (!response.ok) throw new Error((json && json.error) || 'Could not load sections.');
        return json;
      });
    });
  }
  function query(pageNumber) {
    var params = new URLSearchParams();
    params.set('page', String(pageNumber));
    params.set('page_size', '50');
    Object.keys(filters).forEach(function (key) { if (filters[key]) params.set(key, filters[key]); });
    return '/sections?' + params.toString();
  }
  function load(append) {
    var ticket = ++loading;
    var wanted = append ? page + 1 : 1;
    statusLine.textContent = 'Loading sections…';
    return request(query(wanted)).then(function (reply) {
      if (ticket !== loading) return;
      page = wanted;
      items = append ? items.concat(reply.items || []) : (reply.items || []);
      hasNext = !!(reply.paging && reply.paging.has_next);
      loaded = true;
      statusLine.textContent = (reply.paging && typeof reply.paging.total === 'number') ? reply.paging.total + ' sections.' : '';
      draw();
    }, function (error) {
      if (ticket !== loading) return;
      statusLine.textContent = error.message || 'Could not load sections.';
    });
  }
  more.addEventListener('click', function () { load(true); });

  // ---- Picking a row: the Row tab acts on it ----
  function defaultPick() {
    if (!current) return null;
    var state = inspector.studio && inspector.studio.state && inspector.studio.state();
    var nameInput = document.getElementById('lg-section-name');
    return { id: Number(editor.getAttribute('data-section-id')), public_id: current,
      section_name: (nameInput && nameInput.value) || (state && state.section_name) || 'This section',
      status: (state && state.status) || 'active' };
  }
  function showUsage() {
    usageHolder.textContent = '';
    if (!picked) {
      usageHolder.appendChild(make('p', { 'class': 'form-help' }, 'Pick a section in the list (Find tab).'));
      return;
    }
    // The list page's usage row (data-section-usage-row / -panel), filled by its own Usage action.
    var holder = make('div', { 'data-section-usage-row': picked.public_id, hidden: '' });
    holder.appendChild(make('div', { 'class': 'lg-usage-panel', 'data-section-usage-panel': '', role: 'status', 'aria-live': 'polite' }));
    usageHolder.appendChild(make('p', { 'class': 'form-help' }, picked.section_name + ' · ' + picked.status));
    usageHolder.appendChild(holder);
    trigger('usage');
  }
  function pick(item) {
    picked = item;
    Array.prototype.forEach.call(body.querySelectorAll('[data-fo-library-pick]'), function (button) {
      button.setAttribute('aria-pressed', String(!!item && button.getAttribute('data-fo-library-pick') === item.public_id));
    });
    say('row/actions', '');
    showUsage();
  }
  box.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-fo-library-pick]');
    if (!button) return;
    var id = button.getAttribute('data-fo-library-pick');
    pick(items.filter(function (item) { return item.public_id === id; })[0] || null);
  });

  // The list page's row actions run from their own triggers (sections-list-shared.ts), here inside the panel.
  var TRIGGERS = { usage: 'data-section-usage', duplicate: 'data-section-duplicate', archive: 'data-section-archive',
    reactivate: 'data-section-reactivate', 'delete': 'data-section-delete', place: 'data-section-place' };
  function trigger(name) {
    triggers.textContent = '';
    var button = make('button', { type: 'button', 'data-entity-name': picked.section_name });
    button.setAttribute(TRIGGERS[name], picked.public_id);
    triggers.appendChild(button);
    button.click();
  }
  var ACTIONS = { 'Duplicate': 'duplicate', 'Usage': 'usage', 'Archive': 'archive', 'Reactivate': 'reactivate', 'Delete': 'delete' };
  function rowAction(ctx) {
    var caption = String(ctx.caption || '').trim();
    if (!picked) return say('row/actions', 'Pick a section in the list (Find tab) first.');
    say('row/actions', '');
    if (caption === 'Open') {
      if (picked.public_id === current) return say('row/actions', 'This section is already open.');
      window.location.href = '/admin/leadgen/sections/' + encodeURIComponent(picked.public_id) + '/edit'
        + (quoteParam ? '?quote_id=' + encodeURIComponent(quoteParam) : '');
      return;
    }
    if (caption === 'Copy into a funnel') return trigger('place');
    if (caption === 'Archive' && picked.status === 'archived') return say('row/actions', 'This section is already archived.');
    if (caption === 'Reactivate' && picked.status !== 'archived') return say('row/actions', 'This section is active; only archived sections can be reactivated.');
    if (caption === 'Usage') {
      var holder = usageHolder.querySelector('[data-section-usage-row]');
      if (!holder) return showUsage();
    }
    if (ACTIONS[caption]) trigger(ACTIONS[caption]);
  }
  inspector.action('studio:sections-list:row-actions', rowAction);

  // After a list-page action or a placement: the open section changed -> the Studio reloads (or, deleted, goes to the
  // Sections list); another section -> the list redraws.
  window.__LG_SECTION_LIBRARY__ = {
    done: function (el) {
      var deleted = el && el.getAttribute && el.getAttribute('data-section-delete');
      var id = el && el.getAttribute && (deleted || el.getAttribute('data-section-archive') || el.getAttribute('data-section-reactivate'));
      if (id && id === current) {
        if (deleted) window.location.href = '/admin/leadgen/sections';
        else window.location.reload();
        return;
      }
      if (deleted || id) pick(defaultPick());
      say('row/actions', el ? 'Done.' : 'Added to the funnel.');
      load(false);
    }
  };

  // ---- Find tab controls ----
  function chips(id, map, key) {
    return function (ctx) {
      var caption = String(ctx.caption || '').trim();
      if (!(caption in map)) return;
      filters[key] = map[caption];
      press(id, caption);
      load(false);
    };
  }
  inspector.action('studio:sections-list:status', chips('find/status', STATUS, 'status'));
  inspector.action('studio:sections-list:used', chips('find/used', USED, 'used'));
  // Kind also picks the Studio's library box kind (studio-screen-actions.ts); the list follows the pressed chip.
  var kindRow = field('find/kind');
  if (kindRow) kindRow.addEventListener('click', function () { Promise.resolve().then(draw); });

  function setWindow(next) {
    win = next;
    drawWindow();
    fillMetrics();
  }
  inspector.action('studio:sections-list:change-period', function (ctx) {
    var previous = /Previous/.test(ctx.caption || '');
    var next = shift(win, previous ? -1 : 1);
    if (!next) return say('find/btns-8', 'The numbers already end today.');
    say('find/btns-8', '');
    setWindow(next);
  });
  function periodChanged() {
    var period = input('find/numbers-for');
    var preset = PRESETS.filter(function (p) { return p.key === period.value; })[0];
    if (preset) { say('find/numbers-for', ''); setWindow(presetWindow(preset)); }
    else {
      say('find/numbers-for', 'Type the dates in From – to (Custom dates, UTC).');
      var dates = input('find/from-to-custom-dates-utc');
      if (dates) dates.focus();
    }
  }
  inspector.action('studio:sections-list:period', periodChanged);
  function datesChanged() {
    var dates = input('find/from-to-custom-dates-utc');
    var next = parseSpan(dates.value);
    if (!next) return say('find/from-to-custom-dates-utc', 'Type two UTC days, e.g. 1 Nov 2026 – 30 Nov 2026 (at most a year, not after today).');
    say('find/from-to-custom-dates-utc', '');
    setWindow(next);
  }
  inspector.action('studio:sections-list:custom-dates', datesChanged);
  var typing;
  function searchChanged() {
    var text = input('find/search');
    filters.search = text ? text.value.trim() : '';
    clearTimeout(typing);
    typing = setTimeout(function () { load(false); }, 250);
  }
  inspector.action('studio:sections-list:search', searchChanged);
  function selectChanged(key) {
    return function () {
      var select = input('find/' + key);
      filters[key] = select ? select.value : '';
      load(false);
    };
  }
  var activityChanged = selectChanged('activity'), verticalChanged = selectChanged('vertical');
  inspector.action('studio:sections-list:filter-activity', activityChanged);
  inspector.action('studio:sections-list:filter-vertical', verticalChanged);

  function fillSelect(select, first, values) {
    if (!select) return;
    var keep = select.value;
    select.textContent = '';
    select.appendChild(make('option', { value: '' }, first));
    values.forEach(function (value) { select.appendChild(make('option', { value: value }, value)); });
    select.value = keep || '';
  }
  var periodSelect = input('find/numbers-for');
  if (periodSelect) {
    periodSelect.textContent = '';
    PRESETS.forEach(function (p) { periodSelect.appendChild(make('option', { value: p.key }, p.label)); });
    periodSelect.appendChild(make('option', { value: 'custom' }, 'Custom dates'));
    periodSelect.addEventListener('change', periodChanged);
  }
  var datesInput = input('find/from-to-custom-dates-utc');
  if (datesInput) datesInput.addEventListener('change', datesChanged);
  var searchInput = input('find/search');
  if (searchInput) searchInput.addEventListener('input', searchChanged);
  var activitySelect = input('find/activity'), verticalSelect = input('find/vertical');
  fillSelect(activitySelect, 'All', []);
  fillSelect(verticalSelect, 'All', []);
  if (activitySelect) activitySelect.addEventListener('change', activityChanged);
  if (verticalSelect) verticalSelect.addEventListener('change', verticalChanged);

  // ---- Copy into a funnel tab: the same dialog as the list page, for the picked section ----
  var placeFunnel = document.getElementById('lg-section-place-funnel');
  var copyFunnel = input('copy-into-a-funnel/funnel');
  var copyPage = input('copy-into-a-funnel/put-it');
  function copyInto() {
    if (!picked) return say('copy-into-a-funnel/funnel', 'Pick a section in the list (Find tab) first.');
    if (!placeFunnel) return say('copy-into-a-funnel/funnel', 'Could not load funnels.');
    say('copy-into-a-funnel/funnel', '');
    var chosen = copyFunnel && copyFunnel.value;
    trigger('place');
    if (chosen) {
      placeFunnel.value = chosen;
      placeFunnel.dispatchEvent(new Event('change'));
    }
  }
  inspector.action('studio:sections-list:copy-funnel', copyInto);
  inspector.action('studio:sections-list:copy-position', copyInto);
  if (copyFunnel && placeFunnel) {
    copyFunnel.textContent = '';
    Array.prototype.forEach.call(placeFunnel.children, function (child) { copyFunnel.appendChild(child.cloneNode(true)); });
    copyFunnel.value = '';
    copyFunnel.addEventListener('change', copyInto);
  }
  if (copyPage) {
    copyPage.textContent = '';
    copyPage.appendChild(make('option', { value: '' }, 'Choose it in the Copy into a funnel window'));
    copyPage.addEventListener('change', copyInto);
  }

  // ---- First open: chips show the list's defaults, the open section is picked, the list loads ----
  function start() {
    if (panel.hidden) return;
    press('find/status', 'Active');
    press('find/used', 'Any usage');
    drawWindow();
    if (loaded || loading) return;
    pick(defaultPick());
    load(false);
    request('/activities').then(function (reply) { fillSelect(activitySelect, 'All', reply.items || []); }, function () {});
    request('/verticals').then(function (reply) { fillSelect(verticalSelect, 'All', reply.items || []); }, function () {});
  }
  if (typeof inspector.on === 'function') inspector.on('populate', function () { Promise.resolve().then(start); });
  start();
}());
`;

export const STUDIO_LIBRARY_SCRIPT = `${ROW_ACTIONS}\n;\n${PLACEMENT}\n;\n${LIBRARY}`.replace(/<\/script/gi, "<\\/script");
