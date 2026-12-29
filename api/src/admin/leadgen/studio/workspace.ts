import { escapeHtml } from "../../templates/layout";
import { renderStudioTools } from "../inspector/screen-host";
import type { InspectorContext } from "../inspector/types";
import type { StudioMappingSummary, StudioSectionView } from "../ui-section-studio";
import { module as preview } from "./preview";
import { previewOverlayHtml } from "./preview-overlay";
import { sectionViewScript } from "./section-view";

// The IDs are the section owner's actual inputs. A preview choice or opening a
// menu must never change the section record.
export function workspaceHeader(view: StudioSectionView, summary: StudioMappingSummary, inspector: InspectorContext): string {
  const complete = summary.required_fields_total > 0 && summary.required_fields_total === summary.required_mapped_total;
  const status = view.public_id ? view.status : "New";
  const start = `<a href="/admin/leadgen/sections" class="studio-back" aria-label="Sections">‹<span> Sections</span></a>
    <input id="lg-section-name" name="section_name" required aria-label="Section name" title="Section*" placeholder="Name" value="${escapeHtml(view.section_name)}">
    <span class="studio-status" data-studio-status="${escapeHtml(status)}">${escapeHtml(status.charAt(0).toUpperCase() + status.slice(1))}</span>
    <button type="button" class="studio-usage"${view.public_id ? "" : " hidden"} data-studio-usage aria-expanded="false" aria-controls="lg-usage-list" title="Where this section is used, and what is locked">Used in …</button>
    <span class="builder-spacer"></span>
    <span data-studio-dirty-indicator data-dirty="false" role="status" title="Unsaved changes"><span class="studio-unsaved" aria-hidden="true"></span>Unsaved changes</span>
    <button type="button" class="studio-chip-fit" data-studio-validation-chip data-issue-count="0" aria-live="polite">Checks</button>`;
  const actions = `<strong data-full-section-name hidden></strong>
        <button type="button" data-studio-act="undo" title="Undo">Undo</button>
        <button type="button" data-studio-act="redo" title="Redo">Redo</button>
        <button type="button" data-section-design>Design overrides</button>
        <button type="button" data-studio-mapping-badge data-publishable="${summary.publishable}" data-mapping-complete="${complete}">Offer mapping ${summary.required_mapped_total}/${summary.required_fields_total}</button>
        <div data-studio-tools>${renderStudioTools()}</div>
        <div data-more-extra></div>`;
  const archive = `<button type="button" id="lg-section-archive"${!view.public_id || view.status === "archived" ? " disabled" : ""}>Archive</button>`;
  const end = `<button type="button" id="lg-section-save" class="btn btn-primary"${view.public_id ? ' disabled aria-disabled="true" title="No changes"' : ""}>Save</button>
    <div class="studio-usage-list" id="lg-usage-list" data-studio-usage-list role="region" aria-label="Where this section is used" hidden></div>`;
  return `<div class="studio-topbar" data-studio-topbar>
    ${start}
    <div data-studio-module-region="${preview.region}" data-studio-module="${preview.key}">${preview.html(inspector, { actions, archive })}</div>
    ${end}
  </div>
  <div data-section-feedback><div data-usage-failure role="alert" hidden>Usage not loaded. Try again. <button type="button">Retry</button></div></div>
  ${previewOverlayHtml}`;
}

// Undo, grouping, placement and selection commands on the outline use the
// same handlers as keyboard shortcuts. Only the choice tools are contextual.
export function selectionTools(): string {
  return `<div data-studio-selection-toolbar>
    <div hidden>
      ${["duplicate", "delete", "move-out", "group-stack", "group-cardpanel", "group-grid", "group-columns", "ungroup", "add-before", "add-after"]
        .map(act => `<button type="button" data-studio-act="${act}"></button>`).join("")}
      <label data-studio-move-into-field hidden><select data-studio-move-into><option value="">Move into a group</option></select></label>
    </div>
    <nav data-studio-breadcrumb aria-label="Selection breadcrumb" hidden></nav>
    <div data-builder-scope hidden></div>
    <div data-toolbar-cluster="structure" hidden>
      <button type="button" data-studio-act="move-up" aria-label="Move up">↑<span> Move up</span></button>
      <button type="button" data-studio-act="move-down" aria-label="Move down">↓<span> Move down</span></button>
    </div>
    <button type="button" data-add-question hidden>+ Add a question</button>
    <div data-toolbar-cluster="choice" hidden>
      <button type="button" data-choice-value-chip title="Open this answer's settings">Edit</button>
      <button type="button" data-choice-act="image" title="Image / icon…">Image</button>
      <button type="button" data-choice-act="badge">Badge</button>
      <button type="button" data-choice-act="disabled">Disable</button>
      <button type="button" data-choice-act="duplicate" aria-label="Duplicate choice" title="Duplicate choice">Copy</button>
      <button type="button" data-choice-act="left" aria-label="Move choice left" title="← Move left">←</button>
      <button type="button" data-choice-act="right" aria-label="Move choice right" title="→ Move right">→</button>
      <button type="button" data-choice-act="delete">Delete</button>
      <button type="button" data-add-answer hidden>+ Add choice</button>
      <details class="builder-menu" data-answer-more hidden>
        <summary aria-label="More answer actions">⋯</summary>
        <div class="builder-pop"></div>
      </details>
    </div>
  </div>`;
}

export const workspaceScript = sectionViewScript + String.raw`
// An answer without an Analytics ID says so under its label, red once a Save was refused for it. The refused
// answers are remembered by question, saved value and label, so that Undo and a new drawing find them again.
var refusedAnswerIds = [], sentContent = null;
function answerKey(answers, at) {
  var value = answers[at].value, label = answers[at].label;
  var same = answers.filter(function (answer) { return answer.value === value; });
  var place = answers.slice(0, at).filter(function (answer) { return answer.value === value && answer.label === label; }).length;
  return { value: value, alone: same.length === 1, exact: JSON.stringify([value, label, place]) };
}
function savedAnswers(part) {
  return (part && part.choices || []).map(function (answer) {
    return { value: String(answer.value == null ? '' : answer.value), label: String(answer.label == null ? '' : answer.label) };
  });
}
function refusedAnswer(part, at) {
  if (!part || at < 0 || !refusedAnswerIds.length) return null;
  var key = answerKey(savedAnswers(part), at);
  return refusedAnswerIds.find(function (refused) {
    return refused.part === part.question_id && refused.keys.some(function (known) {
      return known.exact === key.exact || (known.alone && key.alone && known.value === key.value);
    });
  }) || null;
}
function answerIdLine(row, after, part, choice) {
  var id = row.querySelector('[data-choice-field="analytics_id"]');
  if (!id) return;
  var line = document.createElement('div'), refused = null;
  line.setAttribute('data-answer-id-missing', '');
  line.textContent = 'Analytics ID is missing.';
  if (after.after) after.after(line); else row.appendChild(line);
  function draw() {
    line.hidden = !!id.value.trim();
    if (refused) line.setAttribute('role', 'alert'); else line.removeAttribute('role');
  }
  row.answerIdRefused = function (found) { refused = found; draw(); };
  row.answerIdRefused(refusedAnswer(part, part && part.choices ? part.choices.indexOf(choice) : -1));
  // Heard at the row, after the boxes' own listeners: a new answer's label fills its value and ID too.
  row.addEventListener('input', function () {
    draw();
    if (!refused || !row.parentNode) return;
    var rows = Array.prototype.slice.call(row.parentNode.querySelectorAll('[data-choice-row]'));
    refused.keys.push(answerKey(rows.map(function (item) {
      function text(field) { var box = item.querySelector('[data-choice-field="' + field + '"]'); return box ? box.value : ''; }
      return { value: text('value'), label: text('label') };
    }), rows.indexOf(row)));
  });
}
function drawAnswerIdLines() {
  var part = selectedNode();
  Array.prototype.forEach.call(document.querySelectorAll('[data-choice-row]'), function (row) {
    if (row.answerIdRefused) row.answerIdRefused(refusedAnswer(part, Array.prototype.indexOf.call(row.parentNode.querySelectorAll('[data-choice-row]'), row)));
  });
}
if (inspectorApi.studio && inspectorApi.studio.on) {
  // The refusal names places in what was sent; an answer can move before it arrives.
  document.addEventListener('click', function (event) {
    var save = event.target && event.target.closest && event.target.closest('#lg-section-save');
    if (save && save.disabled) sentContent = JSON.parse(JSON.stringify(state.content));
  });
  inspectorApi.studio.on('save-refused', function (detail) {
    var fields = Object.keys(detail.fields || {});
    if (!fields.length) return;
    refusedAnswerIds = [];
    fields.forEach(function (path) {
      var place = /^content\.(components\[\d+\](?:\.children\[\d+\])*)\.choices\[(\d+)\]\.analytics_id$/.exec(path);
      if (!place) return;
      var part = { children: (sentContent || state.content).components };
      place[1].match(/\d+/g).forEach(function (at) { part = part && part.children && part.children[at]; });
      if (part && part.choices && part.choices[place[2]]) refusedAnswerIds.push({ part: part.question_id, keys: [answerKey(savedAnswers(part), Number(place[2]))] });
    });
    drawAnswerIdLines();
  });
  inspectorApi.studio.on('saved', function () { refusedAnswerIds = []; drawAnswerIdLines(); });
}
// Keep the original controls in their row. Collectors, locks, the media
// picker and reorder all identify the answer through this same ancestor.
function compactAnswerRow(row, part, choice) {
  var label = row.querySelector('[data-choice-field="label"]');
  if (label) {
    var note = document.createElement('div');
    note.setAttribute('role', 'alert');
    note.textContent = 'Enter a label.';
    if (label.after) label.after(note); else row.appendChild(note);
    function validateLabel() { note.hidden = !!label.value.trim(); }
    validateLabel();
    label.addEventListener('input', validateLabel);
    answerIdLine(row, note, part, choice);
  }
  var more = document.createElement('details');
  more.setAttribute('data-answer-more', '');
  var summary = document.createElement('summary');
  summary.textContent = 'More';
  more.appendChild(summary);
  var tools = document.createElement('div');
  tools.setAttribute('data-answer-format', '');
  more.appendChild(tools);
  function presentationOnly(event) { event.stopPropagation(); }
  // Selecting a different row can rebuild its controls. A disclosure is
  // local UI state and should neither select a row nor collect an edit.
  summary.addEventListener('focusin', presentationOnly);
  summary.addEventListener('click', presentationOnly);
  Array.prototype.slice.call(row.children).forEach(function (child) {
    var field = child.getAttribute('data-choice-cell');
    if (field !== 'label' && field !== 'emoji' && !child.classList.contains('studio-choice-reorder')) more.appendChild(child);
  });
  if (part && /^(ButtonAnswerGroup|IconCardAnswerGrid|ImageCardAnswerGrid|MultiChoiceCardGroup)$/.test(part.type)) {
    var groupCell = choiceCellWrap('group_title');
    groupCell.style.gridColumn = '1 / -1';
    groupCell.appendChild(buildChoiceTextInput('group_title', choice));
    row.appendChild(groupCell);
  }
  row.appendChild(more);
  var thumb = more.querySelector('[data-choice-thumb]');
  if (thumb && label) {
    thumb.alt = 'Change picture';
    row.insertBefore(thumb, row.firstChild);
  }
  var emoji = row.querySelector('[data-choice-cell="emoji"]');
  if (!emoji) return;
  var panel = emoji.querySelector('.lg-choice-emoji-palette');
  var button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', 'Choose emoji');
  button.setAttribute('title', 'Choose emoji');
  button.setAttribute('data-emoji-picker', '');
  button.appendChild(emoji.querySelector('[data-choice-emoji-preview]'));
  panel.appendChild(emoji.querySelector('[data-choice-emoji-clear]'));
  emoji.querySelector('.lg-choice-emoji-head').appendChild(button);
  button.addEventListener('focusin', presentationOnly);
  button.addEventListener('click', presentationOnly);
  panel.addEventListener('focusin', presentationOnly);
  panel.addEventListener('click', function (event) {
    event.stopPropagation();
    if (!event.target.closest('button')) return;
    if (panel.isConnected === false) return;
    if (panel.hidePopover) panel.hidePopover();
    else setOpen(false);
    button.focus();
  });
  if (panel.showPopover) {
    panel.setAttribute('popover', 'auto');
    button.popoverTargetElement = panel;
    return;
  }
  // Browsers without native light dismissal still support a button and Escape.
  function setOpen(open) {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }
  setOpen(false);
  button.addEventListener('click', function () { setOpen(panel.hidden); });
  emoji.addEventListener('focusout', function (event) {
    if (!emoji.contains(event.relatedTarget)) setOpen(false);
  });
  emoji.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !panel.hidden) {
      event.stopPropagation();
      setOpen(false);
      button.focus();
    }
  });
}
// ⋯ takes an entry from another part of the Studio: window.__studio.more.add({ id, label, open }).
window.__studio = window.__studio || {};
window.__studio.more = { add: function (entry) {
  var host = document.querySelector('[data-more-extra]');
  if (!host) return;
  var button = host.querySelector('[data-more-entry="' + entry.id + '"]') || document.createElement('button');
  button.type = 'button';
  button.setAttribute('data-more-entry', entry.id);
  button.textContent = entry.label;
  button.onclick = entry.open;
  if (!button.parentNode) host.appendChild(button);
} };
// Keep the toolbar with the canvas when mounted alone. The full desk puts it beside the device switch.
(function () {
  var controls = document.querySelector('.builder-desk .studio-canvas-controls');
  var tools = document.querySelector('[data-studio-canvas] [data-studio-selection-toolbar]');
  if (!controls || !tools) return;
  controls.appendChild(tools);
  var more = tools.querySelector('[data-answer-more]');
  if (!more || !window.matchMedia) return;
  var row = more.parentNode, pop = more.querySelector('.builder-pop');
  var image = row.querySelector('[data-choice-act=image]');
  var disable = row.querySelector('[data-choice-act=disabled]');
  var copy = row.querySelector('[data-choice-act=duplicate]');
  var left = row.querySelector('[data-choice-act=left]');
  var add = row.querySelector('[data-add-answer]');
  var narrow = window.matchMedia('(max-width:600px)');
  // Move the existing buttons so their state and delegated actions stay in sync.
  function arrange() {
    var compact = narrow.matches && !row.hidden && !row.hasAttribute('data-question-only') && !image.hidden;
    if (compact === !more.hidden) return;
    more.open = false;
    more.hidden = !compact;
    if (compact) pop.append(disable, copy, add);
    else {
      left.before(disable, copy);
      more.before(add);
    }
  }
  if (narrow.addEventListener) narrow.addEventListener('change', arrange);
  new MutationObserver(arrange).observe(row, { subtree:true, attributes:true, attributeFilter:['hidden','data-question-only'] });
  document.addEventListener('click', function (event) {
    if (more.open && !more.querySelector('summary').contains(event.target)) more.open = false;
  });
  more.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && more.open) {
      event.stopPropagation();
      more.open = false;
      more.querySelector('summary').focus();
    }
  });
  arrange();
}());
// "Undo" and "Redo" in ⋯ run the page's own history, like the shortcuts.
['undo', 'redo'].forEach(function (act) {
  var button = document.querySelector('[data-studio-topbar] [data-studio-act="' + act + '"]');
  if (button) button.addEventListener('click', function () { inspectorApi.studio[act](); });
});
// Move the live controls together so usage updates, errors and focus stay with the same button.
(function () {
  var bar = document.querySelector('[data-builder-studio] [data-studio-topbar]');
  if (!bar) return;
  var name = bar.querySelector('#lg-section-name');
  var full = bar.querySelector('[data-full-section-name]');
  if (!name || !full) return;
  var menu = full.closest('details');
  function showName() {
    full.textContent = name.value;
    full.hidden = name.scrollWidth <= name.clientWidth;
    name.title = full.hidden ? 'Section*' : name.value;
  }
  menu.addEventListener('toggle', function () { if (menu.open) showName(); });
  showName();
  name.addEventListener('input', showName);
  if (window.ResizeObserver) new ResizeObserver(showName).observe(name);
  var chip = bar.querySelector('[data-studio-usage]');
  var list = bar.querySelector('[data-studio-usage-list]');
  if (!chip || !list) return;
  inspectorApi.studio.on('created', function (section) {
    var status = bar.querySelector('[data-studio-status]');
    status.setAttribute('data-studio-status', section.status);
    status.textContent = section.status.charAt(0).toUpperCase() + section.status.slice(1);
    bar.querySelector('#lg-section-archive').disabled = section.status === 'archived';
    chip.hidden = false;
    showName();
  });
  var narrow = window.matchMedia && window.matchMedia('(max-width:900px)');
  // The usage list changes height after its request finishes. When the
  // whole menu won't fit, put the lower edge in the gap after a complete row.
  var pop = full.closest('.builder-pop');
  function fitMenu() {
    if (!pop || !menu.open) return;
    pop.style.maxHeight = '';
    if (!narrow || !narrow.matches || pop.scrollHeight <= pop.clientHeight) return;
    var origin = pop.getBoundingClientRect().top - pop.scrollTop;
    var limit = pop.clientHeight, end = 0;
    Array.prototype.forEach.call(pop.querySelectorAll(':scope > *, [data-more-extra] > button, .studio-usage-list :is(b,li,p,button)'), function (row) {
      var bounds = row.getBoundingClientRect();
      var bottom = Math.ceil(bounds.bottom - origin);
      if (bounds.height && bottom < limit) end = Math.max(end, bottom);
    });
    if (end) pop.style.maxHeight = Math.min(limit, end + 4) + 'px';
  }
  if (pop && window.ResizeObserver) {
    var rows = new ResizeObserver(fitMenu);
    Array.prototype.forEach.call(pop.children, function (row) { rows.observe(row); });
    rows.observe(list);
    window.addEventListener('resize', fitMenu);
  }
  function placeUsage() {
    chip.setAttribute('aria-expanded', 'false');
    list.hidden = true;
    if (narrow && narrow.matches) full.after(chip, list);
    else {
      bar.querySelector('.studio-status').after(chip);
      bar.appendChild(list);
    }
  }
  if (narrow && narrow.addEventListener) narrow.addEventListener('change', placeUsage);
  if (narrow && narrow.matches) placeUsage();
  menu.addEventListener('toggle', function () {
    if (menu.open) fitMenu();
    if (!menu.open && menu.contains(chip)) {
      list.hidden = true;
      chip.setAttribute('aria-expanded', 'false');
    }
  });
}());
// "Used in N funnels" opens one list: each quote with its funnels, then the locks.
(function () {
  var chip = document.querySelector('[data-studio-usage]');
  var list = document.querySelector('[data-studio-usage-list]');
  if (!chip || !list) return;
  var edited = window.location && window.location.search && new URLSearchParams(window.location.search).get('funnel');
  function add(parent, tag, text) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function draw(rows, liveIds) {
    var quotes = [], byQuote = Object.create(null);
    rows.forEach(function (row) {
      var quote = byQuote[row.quote_public_id];
      if (!quote) quotes.push(quote = byQuote[row.quote_public_id] = { name: row.quote_name, funnels: [] });
      var live = row.funnel_public_id ? liveIds.indexOf(row.funnel_public_id) !== -1
        : liveIds.quotes.indexOf(row.quote_public_id) !== -1;
      quote.funnels.push({ name: row.funnel_name || row.quote_name + ' (shared screen)',
        status: row.funnel_public_id && row.funnel_public_id === edited ? 'this funnel' : live ? 'live' : 'not live' });
    });
    list.textContent = '';
    if (!quotes.length) add(list, 'p', 'Not used in a funnel yet');
    quotes.forEach(function (quote) {
      add(list, 'b', quote.name);
      var funnels = add(list, 'ul');
      quote.funnels.forEach(function (funnel) {
        var item = add(funnels, 'li');
        add(item, 'b', funnel.name);
        add(item, 'span', ' · ' + funnel.status);
      });
    });
    add(list, 'b', liveIds.length ? 'Live funnel locks' : 'No locks');
    if (liveIds.length) {
      var locks = add(list, 'ul');
      ['Saved answer values', 'Analytics names', 'Question names'].forEach(function (label) { add(locks, 'li', label); });
    }
    if (!document.querySelector('[data-insp-screen="existing-funnels"]')) return;
    var more = add(list, 'button', 'Usage & locks ›');
    more.type = 'button';
    more.className = 'studio-usage-link';
    more.setAttribute('role', 'link');
    more.addEventListener('click', function () {
      show(false);
      document.querySelector('[data-insp-screen="existing-funnels"]').click();
    });
  }
  function show(open) {
    list.hidden = !open;
    chip.setAttribute('aria-expanded', String(open));
  }
  var latestUsage = 0;
  chip.addEventListener('click', function () {
    show(list.hidden);
    if (list.hidden) return;
    var request = ++latestUsage;
    list.textContent = '';
    add(list, 'p', 'Loading…');
    loadUsage(true).then(function (usage) {
      if (!usage || request !== latestUsage || list.hidden) return;
      var ids = distinctUsage(usage.live, 'funnel_public_id');
      ids.quotes = distinctUsage(usage.live, 'quote_public_id');
      draw(usage.rows, ids);
    }).catch(function () {
      if (request !== latestUsage || list.hidden) return;
      list.textContent = '';
      var refusal = add(list, 'p', 'Usage not loaded. Try again.');
      refusal.setAttribute('role', 'alert');
      var retry = add(refusal, 'button', 'Retry');
      retry.type = 'button';
      retry.addEventListener('click', function (event) {
        event.stopPropagation();
        list.textContent = '';
        show(false);
        chip.click();
      });
    });
  });
  document.addEventListener('click', function (event) {
    if (!list.hidden && !chip.contains(event.target) && !list.contains(event.target)) show(false);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !list.hidden) {
      show(false);
      chip.focus();
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
}());
(function () {
  var shell = document.querySelector('[data-builder-studio]');
  if (!shell) return;
  function one(selector) { return shell.querySelector(selector); }
  var palette = one('[data-part-palette]');
  // A Save that wasn't taken says so in a line under the bar, never over it.
  var bar = one('[data-studio-topbar]'), saidLine = document.getElementById('lg-section-error');
  if (bar && saidLine && bar.parentNode && bar.parentNode.insertBefore) bar.parentNode.insertBefore(saidLine, bar.nextSibling);
  var work = one('[data-studio-drawer]');
  var last;
  var status = one('[data-answer-status]');
  function showAnswerMode() {
    if (!status) return;
    var pending = pendingSectionEdit();
    var mode = pending && pending.paths.indexOf('continue_mode') !== -1 ? pending.record.continue_mode : state.continue_mode;
    status.querySelector('span').textContent = mode === 'auto_advance' ? 'Go to next' : 'Wait for Continue';
  }
  if (status) {
    inspectorApi.studio.on('change', showAnswerMode);
    if (inspectorApi.on) inspectorApi.on('changes', showAnswerMode);
    status.addEventListener('click', function () {
      if (window.__studio.openSection('Timing')) one('[data-insp-entry="section-settings"] [data-insp-tab-btn="Timing"]').focus();
    });
  }
  function closeWork(keepFocus) {
    work.hidden = true;
    if (last && !keepFocus) last.focus();
  }
  // The refused box: red edge and a line under it, as in the product offer. They go when the value is put right, when
  // another part is picked and when a Save succeeds.
  var refusals = {};
  var refusedWords = { headline_text: 'Enter a title.', activity: 'Choose an activity.', vertical: 'Choose a vertical.' };
  function dropRefusal(key) {
    var item = refusals[key];
    if (!item) return;
    item.line.remove();
    item.box.classList.remove('studio-control-invalid');
    ['aria-invalid', 'aria-errormessage', 'data-refused-box'].forEach(function (name) { item.box.removeAttribute(name); });
    delete refusals[key];
  }
  function checkRefusal() {
    var keys = Object.keys(refusals);
    keys.forEach(function (key) {
      var item = refusals[key];
      if (!item.box.isConnected || (item.box.value.trim() && item.box.value !== item.text)) dropRefusal(key);
    });
    var error = one('#lg-section-error');
    if (keys.length && !Object.keys(refusals).length && error && error.textContent === 'Not saved. Check the marked part.') {
      error.hidden = true;
      error.textContent = '';
    }
  }
  function markRefusal(box, key, message) {
    dropRefusal(key);
    var line = document.createElement('span');
    line.id = 'studio-refused-box-' + key;
    line.className = 'form-error';
    line.setAttribute('role', 'alert');
    line.textContent = box.value.trim() ? message : refusedWords[key];
    // The Section's lists share their row with a + button: the line goes under both.
    var plus = box.nextElementSibling;
    while (plus && !plus.matches('button,select,label')) plus = plus.nextElementSibling;
    plus = box.id && box.tagName === 'SELECT' && plus && plus.tagName === 'BUTTON' ? plus : null;
    if (plus) line.style.gridColumn = '1/-1';
    (plus || box).insertAdjacentElement('afterend', line);
    box.setAttribute('aria-invalid', 'true');
    box.setAttribute('aria-errormessage', line.id);
    box.setAttribute('data-refused-box', '');
    refusals[key] = { box: box, line: line, text: box.value };
    line.scrollIntoView({ block: 'nearest' });
  }
  ['select', 'change'].forEach(function (name) { inspectorApi.studio.on(name, checkRefusal); });
  if (inspectorApi.on) ['changes', 'populate'].forEach(function (name) { inspectorApi.on(name, checkRefusal); });
  ['input', 'change'].forEach(function (name) { shell.addEventListener(name, checkRefusal); });
  inspectorApi.studio.on('saved', function () { Object.keys(refusals).forEach(dropRefusal); });
  // A refused title, activity or vertical: the cursor goes to the box to correct, wherever it was typed.
  inspectorApi.studio.on('save-refused', function (detail) {
    var keys = Object.keys(refusedWords).filter(function (key) { return key in (detail.fields || {}); });
    if (!keys.length) return;
    closeWork(true);
    keys.reverse().forEach(function (key) {
      window.__studio.revealField(one('#lg-section-' + (key === 'headline_text' ? 'headline' : key)), function (box) {
        markRefusal(box, key, String(detail.fields[key]));
      });
    });
  });
  function closeMenus(except) {
    Array.prototype.forEach.call(shell.querySelectorAll('.builder-menu[open]'), function (menu) {
      if (!menu.contains(except)) menu.open = false;
    });
  }
  shell.addEventListener('click', function (event) {
    var el = event.target;
    closeMenus(el);
    if (el.closest('[data-studio-change-pair]')) {
      closeWork();
      window.__studio.revealField(one('#lg-section-activity'));
    }
    var layout = el.closest('[data-section-layout]');
    if (layout) openQuoteBuilderNav(layout);
    if (el.closest('[data-section-auction]')) openAuctionRulesNav();
    if (el.closest('[data-section-design]')) one('[data-studio-drawer-tab="design"]').click();
    if (el.closest('[data-close-work],[data-focus-qid],[data-check-fix]')) {
      closeWork(event.defaultPrevented && el.closest('[data-check-fix]') && document.activeElement &&
        document.activeElement.closest('[data-insp-root]'));
    }
    if (el.closest('[data-section-design],[data-studio-mapping-badge],[data-studio-tools] button,[data-more-extra] button,[data-preview-open],[data-preview-refresh],[data-outline-act],[data-outline-wrap]')) closeMenus(null);
    if (el.closest('[data-insp-live-text]')) one('[data-insp-screen="existing-funnels"]').click();
    // A Card still needs its live usage check. Add closes the palette after insertion.
    if (el.closest('[data-part-id]') && !el.closest('[data-part-id="part-card"]') &&
        !palette.querySelector('[data-card-usage-error]:not([hidden])')) palette.open = false;
  });
  shell.addEventListener('click', function (event) {
    // Close before a local refusal can stop the Save click at the button.
    if (event.target.closest('#lg-section-save')) closeWork(true);
    var trigger = event.target.closest('[data-studio-validation-chip],[data-studio-mapping-badge],[data-studio-open-mapping-drawer],[data-section-design]');
    if (trigger) last = trigger.closest('.builder-menu') ? trigger.closest('.builder-menu').querySelector('summary') : trigger;
  }, true);
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (one('[data-preview-overlay]:not([hidden])')) return;
    if (one('.builder-menu[open]')) closeMenus(null);
    else if (!work.hidden) closeWork();
    else palette.open = false;
  });
  palette.addEventListener('toggle', function () {
    if (palette.open) one('[data-part-search]').focus();
  });
}());`;
