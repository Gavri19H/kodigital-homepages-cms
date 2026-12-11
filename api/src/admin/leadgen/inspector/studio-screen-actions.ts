// FULL-FL: the Studio's screen panels (fn-outline, fn-add-part, fn-library, fn-preview, scr-test-links) draw action
// buttons (data-insp-action="studio:<command>" / "raw-view" / "test-link") that no script handled, so they kept the
// hover title "Not available yet" and did nothing (FH report). This client script registers a handler for each of
// those ids that runs the Studio's OWN control for the same command — the same button / chip / select the outline,
// "+ Add part", library box, preview and play modules (studio/*.ts) and the Studio top bar already wire — so the
// panel and the Studio share one code path (undo history, guards, saves). Chip rows mirror the pressed state of the
// Studio control they drive. A command the Studio cannot run right now (no screen selected, nothing playing) shows
// the reason in the row instead of doing something else.
//
// FULL-FO (C-28): Funnel connections and Test links moved to the quote editor (quote-offer-screens.ts); here they are
// plain links in the screen switcher to that page.
//
// Runs inside the Studio inspector client only (ui-section-studio.ts studioInspectorClient), after the Studio
// modules: the flag-off Studio never includes it.

import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { CATALOGUE } from "./catalogue.generated";
import { STUDIO_SCREEN_LINKS } from "./screen-entries";

export const STUDIO_SCREEN_ACTIONS_SCRIPT = String.raw`
(function () {
  var inspector = window.__LG_INSPECTOR__;
  if (!inspector || typeof inspector.action !== 'function') return;
  function one(selector) { return document.querySelector(selector); }
  function all(selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); }
  function text(el) { return String(el.textContent || el.value || '').replace(/\s+/g, ' ').trim(); }
  function field(id) { return one('[data-insp-control="' + id + '"]'); }
  // The reason line of a control row (role=status, replaced on every click of that row).
  function say(ctx, message) {
    var row = field(ctx.controlId);
    if (!row) return;
    var note = row.querySelector('[data-fl-note]');
    if (!message) { if (note) note.parentNode.removeChild(note); return; }
    if (!note) {
      note = document.createElement('p');
      note.className = 'form-help';
      note.setAttribute('data-fl-note', '');
      note.setAttribute('role', 'status');
      row.appendChild(note);
    }
    note.textContent = message;
  }
  function usable(el) {
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    for (var node = el; node && node !== document.body; node = node.parentNode) if (node.hidden) return false;
    return true;
  }
  // A Studio control inside a closed Studio tab (Play | Test tools) is shown by clicking that tab, as the operator would.
  function reveal(el) {
    for (var node = el; node && node !== document.body; node = node.parentNode) {
      if (!node.hidden || node.getAttribute('role') !== 'tabpanel') continue;
      var tab = document.getElementById(node.getAttribute('aria-labelledby') || '');
      if (tab && tab.getAttribute('role') === 'tab') tab.click();
    }
  }
  // Runs the Studio control: a click, exactly as the operator clicking it in the Studio. evenHidden: a command button
  // the Studio keeps in a closed surface (the events list's Clear, under QA tools) still runs its own handler.
  function run(ctx, el, why, evenHidden) {
    if (el) reveal(el);
    if (evenHidden ? !el || el.disabled : !usable(el)) { say(ctx, why); return false; }
    say(ctx, '');
    el.click();
    later(sync);
    return true;
  }
  // After the Studio control's own click handlers (a microtask: some hosts and test harnesses have no timers).
  function later(fn) { Promise.resolve().then(fn); }

  // Chip rows whose pressed state mirrors a Studio control: control id -> caption -> Studio element.
  var mirrors = [];
  function mirror(controlId, find) { mirrors.push({ id: controlId, find: find }); }
  function sync() {
    mirrors.forEach(function (item) {
      var row = field(item.id);
      if (!row) return;
      Array.prototype.forEach.call(row.querySelectorAll('[data-insp-option]'), function (chip) {
        var target = item.find(chip.getAttribute('data-insp-option'));
        if (!target) return;
        var on = target.tagName === 'DETAILS' ? target.open : target.getAttribute('aria-pressed') === 'true';
        chip.setAttribute('aria-pressed', String(on));
        chip.hidden = target.tagName !== 'DETAILS' && !!target.hidden;
      });
    });
  }

  // ---- fn-outline: the Outline module's tools (studio/outline.ts) and the Studio top bar ----
  var arrange = { 'Duplicate': 'duplicate', 'Ungroup': 'ungroup', 'Move out of the group': 'move-out', 'Delete': 'delete' };
  var noPart = 'Select a part in the outline first.';
  inspector.action('studio:outline:arrange', function (ctx) {
    var caption = ctx.caption;
    if (arrange[caption]) return run(ctx, one('[data-outline-act="' + arrange[caption] + '"]'), noPart);
    if (caption === 'Group') {
      var menu = one('[data-outline-group]');
      if (!usable(menu)) return say(ctx, noPart);
      menu.open = true;
      say(ctx, 'Choose how to group it: Stack, Card, Grid or Columns (Group as).');
      return;
    }
    if (caption === 'Move into a group ▾') {
      var into = one('[data-outline-move-into]');
      if (!usable(into) || into.options.length < 2) return say(ctx, 'There is no group this part can move into.');
      say(ctx, '');
      var row = field(ctx.controlId);
      var picker = row.querySelector('[data-fl-move-into]');
      if (!picker) {
        picker = document.createElement('select');
        picker.className = 'form-select';
        picker.setAttribute('data-fl-move-into', '');
        picker.setAttribute('aria-label', 'Move into a group');
        row.appendChild(picker);
        picker.addEventListener('change', function () {
          var studioPicker = one('[data-outline-move-into]');
          if (!picker.value || !studioPicker) return;
          studioPicker.value = picker.value;
          studioPicker.dispatchEvent(new Event('change', { bubbles: true }));
          picker.parentNode.removeChild(picker);
        });
      }
      picker.textContent = '';
      Array.prototype.forEach.call(into.options, function (option) {
        var copy = document.createElement('option');
        copy.value = option.value;
        copy.textContent = option.textContent;
        picker.appendChild(copy);
      });
      picker.focus();
    }
  });
  var wraps = { 'Stack': 'Stack', 'Card': 'CardPanel', 'Grid': 'GridContainer', 'Columns': 'Columns' };
  inspector.action('studio:outline:group-as', function (ctx) {
    run(ctx, one('[data-outline-wrap="' + wraps[ctx.caption] + '"]'), noPart);
  });
  inspector.action('studio:outline:history', function (ctx) {
    var act = ctx.caption.indexOf('Undo') !== -1 ? 'undo' : 'redo';
    run(ctx, one('[data-outline-act="' + act + '"]'), act === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.');
  });
  // "Next part goes" is the "+ Add part" placement (studio/add-part.ts data-part-where), stored for this editor.
  var nextGoes = { 'After this part': 'after', 'Before this part': 'before', 'Inside this group': 'inside' };
  function whereChip(where) { return one('[data-part-where="' + where + '"]'); }
  inspector.action('studio:outline:next-part-goes', function (ctx) {
    run(ctx, whereChip(nextGoes[ctx.caption]), 'Select a group to add parts inside it.');
  });
  mirror('fn-outline/part/next-part-goes', function (caption) { return nextGoes[caption] && whereChip(nextGoes[caption]); });
  var screenActs = { 'Duplicate screen': 'duplicate', 'Move up': 'up', 'Move down': 'down', 'Delete screen': 'delete' };
  inspector.action('studio:outline:screen', function (ctx) {
    run(ctx, one('[data-outline-screen-act="' + screenActs[ctx.caption] + '"]'),
      'Select a screen in the outline first (screens show when the section is opened from a funnel).');
  });
  inspector.action('studio:outline:save', function (ctx) {
    if (ctx.caption === 'Archive') return run(ctx, one('#lg-section-archive'), 'This section is already archived or not saved yet.');
    run(ctx, one('#lg-section-save'), 'There is nothing to save.');
  });
  // Kept parts: the selected part's stored settings, read as the Advanced tab's View reads them (widgets/advanced.ts).
  inspector.action('raw-view', function (ctx) {
    var node = inspector.studio && inspector.studio.selected && inspector.studio.selected();
    if (!node || !node.type) return say(ctx, noPart);
    say(ctx, '');
    var record = inspector.collect ? inspector.collect(node).record : node;
    var row = field(ctx.controlId);
    var pre = row.querySelector('[data-fl-raw]');
    if (!pre) {
      pre = document.createElement('pre');
      pre.setAttribute('data-fl-raw', '');
      pre.style.cssText = 'max-height:320px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px';
      row.appendChild(pre);
    }
    pre.textContent = JSON.stringify(record, null, 2);
  });

  // ---- fn-add-part: the "+ Add part" module and its library box (studio/add-part.ts, studio/library-box.ts) ----
  function partGroup(caption) {
    return all('[data-part-group]').filter(function (details) {
      var summary = details.querySelector('summary');
      return summary && text(summary) === caption;
    })[0];
  }
  inspector.action('studio:add-part:groups-open', function (ctx) {
    var details = partGroup(ctx.caption);
    if (!details) return say(ctx, 'This group has no parts in this editor.');
    say(ctx, '');
    details.open = !details.open;
    later(sync);
  });
  mirror('fn-add-part/search/groups-open', partGroup);
  var lands = { 'After the selected part': 'after', 'Before the selected part': 'before',
    'Inside the selected group': 'inside', 'At the end of the section': 'end' };
  inspector.action('studio:add-part:placement', function (ctx) {
    run(ctx, whereChip(lands[ctx.caption]), 'Select a group to add parts inside it.');
  });
  mirror('fn-add-part/where-it-goes/new-part-lands', function (caption) { return lands[caption] && whereChip(lands[caption]); });
  function libraryVertical(caption) {
    return all('[data-library-vertical]').filter(function (chip) {
      return text(chip).toLowerCase() === caption.toLowerCase();
    })[0];
  }
  // The library box reads its sections (and so its vertical chips) when its tab first opens (library-box.ts load).
  function withLibrary(fn) {
    if (all('[data-library-vertical]').length) return fn();
    var tab = one('#lg-add-library-tab');
    if (tab) tab.click();
    var tries = 0;
    (function wait() {
      if (all('[data-library-vertical]').length || ++tries > 40 || typeof setTimeout !== 'function') return fn();
      setTimeout(wait, 150);
    }());
  }
  inspector.action('studio:library-box:vertical', function (ctx) {
    withLibrary(function () {
      run(ctx, libraryVertical(ctx.caption), 'No library section is in ' + ctx.caption + '.');
    });
  });
  mirror('fn-add-part/from-the-library/vertical', libraryVertical);
  var addAs = { 'A copy for this funnel': 'copy', 'The same section (changes reach every funnel)': 'shared' };
  function modeChip(caption) { return addAs[caption] && one('[data-library-mode="' + addAs[caption] + '"]'); }
  inspector.action('studio:library-box:add-it-as', function (ctx) {
    run(ctx, modeChip(ctx.caption), 'The library is busy; try again in a moment.');
  });
  mirror('fn-add-part/from-the-library/add-it-as', modeChip);

  // ---- fn-library: the same library box (kind, add it as) and the Studio's own "+ New activity / vertical" ----
  var kinds = { 'Page sections': 'page', 'Pop-up sections': 'popup' };
  function kindChip(caption) { return kinds[caption] && one('[data-library-kind="' + kinds[caption] + '"]'); }
  inspector.action('studio:sections-list:kind', function (ctx) {
    run(ctx, kindChip(ctx.caption), 'The library is busy; try again in a moment.');
  });
  mirror('fn-library/find/kind', kindChip);
  inspector.action('studio:sections-list:copy-mode', function (ctx) {
    run(ctx, modeChip(ctx.caption), 'The library is busy; try again in a moment.');
  });
  mirror('fn-library/copy-into-a-funnel/add-it-as', modeChip);
  inspector.action('studio:sections-list:new-activity', function (ctx) {
    run(ctx, one('[data-studio-new-activity]'), 'New activities are created from an Activity picker; none is on this page.');
  });
  inspector.action('studio:sections-list:new-vertical', function (ctx) {
    run(ctx, one('[data-studio-new-vertical]'), 'New verticals are created from a Vertical picker; none is on this page.');
  });

  // ---- fn-preview: the preview and play modules (studio/preview.ts, studio/play.ts) and the events panel ----
  var devices = { 'Phone': 'mobile', 'Desktop': 'desktop' };
  function deviceChip(caption) { return devices[caption] && one('[data-preview-device="' + devices[caption] + '"]'); }
  inspector.action('studio:preview:device', function (ctx) { run(ctx, deviceChip(ctx.caption), 'The preview is loading.'); });
  mirror('fn-preview/preview/device', deviceChip);
  inspector.action('studio:preview:refresh-or-open', function (ctx) {
    if (ctx.caption === 'Open in a new tab') return run(ctx, one('[data-preview-open]'), 'The preview has not loaded yet; press Refresh first.');
    run(ctx, one('[data-preview-refresh]'), 'The preview is loading.');
  });
  var playback = { '▶ Play this screen': '[data-play-screen]', 'Play from the start': '[data-play-start]', 'Pause': '[data-play-pause]' };
  inspector.action('studio:play:playback', function (ctx) {
    run(ctx, one(playback[ctx.caption]), ctx.caption === 'Pause' ? 'Nothing is playing.' : 'Play is busy; try again in a moment.');
  });
  var answerModes = { 'Ask me': 'ask', 'Use sample answers': 'sample' };
  function answerChip(caption) { return answerModes[caption] && one('[data-play-mode="' + answerModes[caption] + '"]'); }
  inspector.action('studio:play:answers-mode', function (ctx) { run(ctx, answerChip(ctx.caption), 'Play is busy; try again in a moment.'); });
  mirror('fn-preview/play/answers-while-playing', answerChip);
  function stateChip(caption) {
    return all('[data-play-state]').filter(function (chip) { return text(chip) === caption; })[0];
  }
  inspector.action('studio:preview:part-state', function (ctx) { run(ctx, stateChip(ctx.caption), noPart); });
  mirror('fn-preview/test-tools/show-the-part-as', stateChip);
  inspector.action('studio:play:apply-sample-answers', function (ctx) {
    run(ctx, one('[data-sample-apply]'), 'There are no sample answers to apply.');
  });
  inspector.action('studio:play:clear-events', function (ctx) {
    run(ctx, one('[data-studio-events-clear]'), 'There is no event list on this page.', true);
  });

  // ---- FULL-INT2: the panels' text, select and switch rows drive the Studio's own control for the same command ----
  // (studio/add-part.ts, library-box.ts, outline.ts, preview.ts, play.ts): a typed value, a picked option or a switch is
  // copied to that control and its own input / change listeners run, so the Studio does exactly what it does today.
  function rowInput(controlId) {
    var row = field(controlId);
    return row && row.querySelector('input, select, textarea');
  }
  // Returns the row's handler; each command is registered by its literal id below.
  function forward(controlId, selector, events) {
    function apply(ctx) {
      var mine = rowInput(controlId), native = one(selector);
      if (!mine) return;
      if (!native) { say(ctx || { controlId: controlId }, 'This Studio control is not on this page.'); return; }
      if (native.disabled) { say(ctx || { controlId: controlId }, 'Not available until the preview has loaded.'); return; }
      say(ctx || { controlId: controlId }, '');
      if (mine.type === 'checkbox') native.checked = mine.checked; else native.value = mine.value;
      events.forEach(function (type) { native.dispatchEvent(new Event(type, { bubbles: true })); });
    }
    var mine = rowInput(controlId);
    if (!mine) return apply;
    // A select row offers the Studio control's own choices; every row starts from the Studio control's value.
    function load() {
      var native = one(selector);
      if (!native) return;
      if (mine.tagName === 'SELECT' && native.tagName === 'SELECT') {
        mine.textContent = '';
        Array.prototype.forEach.call(native.options || native.querySelectorAll('option'), function (option) {
          var copy = document.createElement('option');
          copy.value = option.value;
          copy.textContent = option.textContent;
          mine.appendChild(copy);
        });
        mine.disabled = native.disabled;
      }
      if (mine.type === 'checkbox') mine.checked = native.checked; else mine.value = native.value;
    }
    load();
    var native = one(selector);
    if (native && typeof MutationObserver === 'function') {
      new MutationObserver(load).observe(native, { childList: true, attributes: true, attributeFilter: ['disabled'] });
    }
    mine.addEventListener(mine.tagName === 'SELECT' || mine.type === 'checkbox' ? 'change' : 'input', function (event) {
      event.stopPropagation();
      apply(null);
    });
    return apply;
  }
  inspector.action('studio:add-part:search', forward('fn-add-part/search/search-parts', '[data-part-search]', ['input']));
  inspector.action('studio:library-box:search', forward('fn-add-part/from-the-library/search-sections', '#lg-library-search', ['input']));
  inspector.action('studio:outline:screen-name', forward('fn-outline/screen/screen-name', '[data-outline-screen-name]', ['input', 'change']));
  inspector.action('studio:preview:theme', forward('fn-preview/preview/preview-in', '[data-preview-in]', ['change']));
  inspector.action('studio:preview:site-branding', forward('fn-preview/preview/site-branding', '[data-preview-site]', ['change']));
  inspector.action('studio:preview:funnel-version', forward('fn-preview/preview/funnel-version', '[data-preview-version]', ['change']));
  inspector.action('studio:preview:page-frame', forward('fn-preview/preview/show-the-page-frame-header-footer', '[data-preview-frame]', ['change']));
  inspector.action('studio:play:jump-to-screen', forward('fn-preview/play/jump-to-screen', '[data-preview-screen]', ['change']));
  // Sample answers: the Play module's own sample table (studio/play.ts); this row brings it into view to edit there.
  inspector.action('studio:play:sample-answers', function (ctx) {
    var table = one('[data-sample-questions]');
    if (!table) { say(ctx, 'Open Play to edit the sample answers.'); return; }
    if (typeof table.scrollIntoView === 'function') table.scrollIntoView({ block: 'nearest' });
    var first = table.querySelector('input, select');
    if (first && typeof first.focus === 'function') first.focus();
  });
  // Where each answer goes: the funnel's Answer → offer map screen (scr-answer-offer-map) shows it for this screen.
  inspector.action('studio:preview:offer-links', function (ctx) {
    var mine = rowInput(ctx.controlId);
    if (mine && mine.type === 'checkbox' && !mine.checked) return;
    if (inspector.screens && typeof inspector.screens.open === 'function') inspector.screens.open('scr-answer-offer-map');
    else say(ctx, 'Open Answer → offer map from the screen list.');
  });
  (function () {
    var mine = rowInput('fn-preview/test-tools/show-where-each-answer-goes-offer-links');
    if (mine) mine.addEventListener('change', function (event) {
      event.stopPropagation();
      if (!mine.checked) return;
      if (inspector.screens && typeof inspector.screens.open === 'function') inspector.screens.open('scr-answer-offer-map');
    });
  }());

  // ---- FIX-X4 (M3): the read-only lists of + Add part, the outline, Section settings and Play, each from the Studio ----
  // Each list reads the Studio's own module (the add-part search results, its Recent list, the library box, the events
  // panel) and refreshes when that module redraws. A row that stands for a Studio item (a found part, a recent part, a
  // starter, a library section) adds it with the Studio's own button for it (one code path, its guards and undo).
  // C-15: with the new inspector on, the old "+ Add part" block below is not drawn a second time; its controls stay in
  // the page (hidden) because the panel's rows run them.
  var boot = one('#lg-inspector-bootstrap');
  var bootData = {};
  try { bootData = boot ? JSON.parse(boot.textContent || '{}') : {}; } catch (e) { bootData = {}; }
  function typeName(type) {
    var entryId = bootData.typeMap && bootData.typeMap[type];
    var entry = entryId && bootData.entries && bootData.entries[entryId];
    return entry && entry.name ? entry.name : String(type || 'Part');
  }
  var readouts = {};
  function readout(describe, items, emptyText) {
    function rows() {
      var list = items().map(function (item) { return item.cells; });
      return { rows: list.length ? list : (emptyText ? [[emptyText]] : []) };
    }
    readouts[describe] = { items: items, empty: emptyText };
    inspector.readonly(describe, rows);
    return function refresh() { inspector.readonly(describe, rows); decorate(describe); };
  }
  function fieldsOf(describe) {
    var bindings = bootData.bindings || {};
    return Object.keys(bindings).filter(function (id) {
      var b = bindings[id];
      return b && b.kind === 'readonly' && b.describe === describe;
    }).map(field).filter(Boolean);
  }
  // A row that adds a Studio item is a button for the keyboard and screen readers too.
  function decorate(describe) {
    var spec = readouts[describe];
    if (!spec) return;
    var list = spec.items();
    fieldsOf(describe).forEach(function (row) {
      Array.prototype.forEach.call(row.querySelectorAll('li, tbody tr'), function (li, index) {
        var item = list[index];
        if (item && item.el) {
          li.setAttribute('role', 'button');
          li.setAttribute('tabindex', '0');
          li.setAttribute('data-x4-pick', String(index));
          li.style.cursor = 'pointer';
        } else {
          li.removeAttribute('role'); li.removeAttribute('tabindex'); li.removeAttribute('data-x4-pick');
          li.style.cursor = '';
        }
      });
      if (row.x4Wired) return;
      row.x4Wired = true;
      function pick(event) {
        var li = event.target.closest && event.target.closest('[data-x4-pick]');
        if (!li || !row.contains(li)) return;
        if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        var item = readouts[describe].items()[Number(li.getAttribute('data-x4-pick'))];
        if (item && item.el && !item.el.disabled && item.el.getAttribute('aria-disabled') !== 'true') item.el.click();
        else if (item && item.el) say({ controlId: row.getAttribute('data-insp-control') }, item.el.getAttribute('data-part-hint') || 'This item cannot be added here.');
      }
      row.addEventListener('click', pick);
      row.addEventListener('keydown', pick);
    });
  }
  function watch(target, refresh) {
    if (!target || typeof MutationObserver !== 'function') return;
    new MutationObserver(function () { refresh(); }).observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  }
  function shown(el) {
    for (var node = el; node && node !== document.body; node = node.parentNode) {
      if (node.hidden && node.id !== 'lg-add-recent-panel') return false;
    }
    return true;
  }
  function partRows(selector, where) {
    return all(selector).filter(shown).map(function (el) {
      var group = el.closest('[data-part-group]');
      var summary = group && group.querySelector('summary');
      return { el: el, cells: [text(el), where || (summary ? text(summary) : '')].filter(Boolean) };
    });
  }
  // + Add part › Search › Found: the Studio's search results for the words in Search parts.
  var refreshFound = readout('studio:add-part:found', function () {
    var results = one('[data-part-results]');
    if (!results || results.hidden) return [];
    return all('[data-part-results] [data-part-id]').map(function (el) {
      var id = el.getAttribute('data-part-id');
      var tile = id && all('[data-part-groups] [data-part-id="' + id + '"]')[0];
      var group = tile && tile.closest('[data-part-group]');
      var summary = group && group.querySelector('summary');
      var name = tile ? text(tile) : text(el);
      return { el: el, cells: [name].concat(summary ? [text(summary)] : []) };
    });
  }, 'Type in Search parts to find a part.');
  watch(one('[data-part-results]'), refreshFound);
  // Recent parts (this editor): the Studio's Recent list (newest first).
  var refreshRecent = readout('studio:add-part:recent', function () {
    return partRows('#lg-add-recent-panel [data-part-recent-list] [data-part-id]', 'Recent');
  }, 'No recent parts yet.');
  watch(one('#lg-add-recent-panel'), refreshRecent);
  // Starters that add several parts: the palette tiles that insert a ready group (Contact; Questions on one screen).
  var STARTERS = { 'part-contact': 'name, email and phone together', 'part-question-group': 'a group with two yes / no questions' };
  readout('studio:add-part:starters', function () {
    return Object.keys(STARTERS).map(function (id) {
      var el = all('[data-part-groups] [data-part-id="' + id + '"]')[0];
      return el ? { el: el, cells: [text(el), STARTERS[id]] } : null;
    }).filter(Boolean);
  });
  // From the library › Sections / Pop-up sections: the library box's own lists (loaded when it first opens).
  // A library row is the section name, then its note in a <small> ("in this funnel", "opens as a pop-up").
  function libraryCells(el) {
    var note = el.querySelector('small');
    var name = Array.prototype.filter.call(el.childNodes, function (node) { return node !== note; })
      .map(function (node) { return node.textContent; }).join(' ').replace(/\s+/g, ' ').trim();
    return note && text(note) ? [name, text(note)] : [name];
  }
  var refreshSections = readout('studio:library-box:sections', function () {
    return all('[data-library-sections] [data-library-section]').map(function (el) { return { el: el, cells: libraryCells(el) }; });
  }, 'Loading the library…');
  var refreshPopups = readout('studio:library-box:popups', function () {
    return all('[data-library-popups] [data-library-popup]').map(function (el) { return { el: el, cells: libraryCells(el) }; });
  }, 'Pop-up sections are listed when Kind is Pop-up sections (Section library).');
  // The library box draws its lists inside the add-part block when it first loads: watch the block (one refresh per
  // burst of redraws).
  var libraryQueued = false;
  watch(one('.studio-parts') || one('[data-studio-library]'), function () {
    if (libraryQueued) return;
    libraryQueued = true;
    later(function () { libraryQueued = false; refreshSections(); refreshPopups(); });
  });
  // The library loads when its (old) tab opens: opening the panel's From the library tab opens it; the old block then
  // goes back to its part tiles.
  document.addEventListener('click', function (event) {
    var tab = event.target.closest && event.target.closest('[data-insp-entry="fn-add-part"] [data-insp-tab-btn="From the library"]');
    if (!tab) return;
    withLibrary(function () {
      var parts = one('#lg-add-parts-tab');
      if (parts && parts.getAttribute('aria-selected') !== 'true') parts.click();
      refreshSections(); refreshPopups();
    });
  });
  // Outline › Keys: the keys the outline handles (studio/outline.ts keydown) and the canvas's double-click edit.
  readout('studio:outline:keyboard', function () {
    return [['Delete or Backspace', 'delete the part'], ['Esc', 'select the group around it'], ['Cmd/Ctrl + Z', 'undo'],
      ['Shift + Cmd/Ctrl + Z', 'redo'], ['Cmd/Ctrl + D', 'duplicate'], ['Enter on a row', 'rename'],
      ['Double-click text', 'edit it on the page'], ['↑ ↓', 'move through the outline']].map(function (cells) { return { cells: cells }; });
  });
  // Outline › Kept parts › Read-only types: the older part types the Studio keeps read-only (studio-records.ts).
  readout('studio:outline:read-only-types', function () {
    var names = inspector.olderPartNames || {};
    return Object.keys(names).map(function (type) { return { cells: [names[type]] }; });
  });
  // Section settings › Screen timeline: the open section's parts in order and when each appears (dyn.reveal:
  // one after another at gap_s, default 0.4 s; absent = all at once).
  readout('studio:outline:screen-timeline', function () {
    var studio = inspector.studio;
    var section = studio && typeof studio.state === 'function' ? studio.state() : null;
    var parts = section && section.content && section.content.components || [];
    var reveal = section && section.dyn && section.dyn.reveal;
    var oneByOne = reveal && reveal.reveal === 'one_by_one';
    var gap = oneByOne && typeof reveal.gap_s === 'number' ? reveal.gap_s : 0.4;
    return parts.map(function (node, index) {
      var name = (node.props && node.props.dyn && node.props.dyn.name) || typeName(node.type);
      return { cells: [name, (oneByOne ? index * gap : 0).toFixed(1) + ' s'] };
    });
  }, 'This section has no parts yet.');
  if (inspector.studio && typeof inspector.studio.on === 'function') {
    inspector.studio.on('change', function () { inspector.readonly('studio:outline:screen-timeline', function () {
      return { rows: readouts['studio:outline:screen-timeline'].items().map(function (item) { return item.cells; }) };
    }); });
  }
  // Play › Test tools › Events that would fire: the Studio's events panel (filled while Play runs).
  var refreshEvents = readout('studio:play:events', function () {
    return all('[data-studio-events-list] li').map(function (li) { return { cells: [text(li)] }; });
  }, 'No events yet. Play the screen to see them.');
  watch(one('[data-studio-events-list]'), refreshEvents);
  // C-15: the old "+ Add part" block's search, results, placement chips, Recent and library tabs are the panel's twins;
  // they stay in the page (the panel's rows run them) but are not drawn a second time. Its part tiles (the groups that
  // Groups open opens and closes) stay where they are.
  var oldAddPart = one('.studio-parts');
  if (oldAddPart && one('[data-insp-entry="fn-add-part"]')) {
    oldAddPart.setAttribute('data-x4-old-add-part', '');
    var twins = document.createElement('style');
    twins.textContent = '[data-x4-old-add-part] > [role="tablist"],[data-x4-old-add-part] [data-part-search],'
      + '[data-x4-old-add-part] [data-part-count],[data-x4-old-add-part] #lg-add-parts-panel > details:not([data-part-group]),'
      + '[data-x4-old-add-part] [data-part-results],[data-x4-old-add-part] [data-part-recent-group],'
      + '[data-x4-old-add-part] #lg-add-recent-panel,[data-x4-old-add-part] #lg-add-library-panel{display:none!important}';
    (document.head || oldAddPart.parentNode).appendChild(twins);
  }
  ['studio:add-part:found', 'studio:add-part:recent', 'studio:add-part:starters', 'studio:library-box:sections',
    'studio:library-box:popups'].forEach(function (describe) {
    decorate(describe);
    // FULL-U2 (SA-3): the panel draws a list's rows when its screen populates, after this boot pass. Decorate the
    // rows each time the panel (re)draws them, so a starter row (never redrawn by a Studio module) is a button too.
    if (typeof MutationObserver !== 'function') return;
    fieldsOf(describe).forEach(function (row) {
      new MutationObserver(function () { decorate(describe); }).observe(row, { childList: true, subtree: true });
    });
  });

  // ---- FULL-FO (C-28): Funnel connections and Test links are plain links to the quote editor that hosts them ----
  // (quote-offer-screens.ts): the funnel being edited, or on the Sections list path each funnel that uses the section.
  var screenNav = one('[data-insp-screens]');
  var LINKS = ${jsonForScriptTag(STUDIO_SCREEN_LINKS.map(link => ({ ...link, name: CATALOGUE.find(entry => entry.id === link.id)!.name })))};
  function linkTo(quoteRef, link) {
    return '/admin/leadgen/quotes/' + encodeURIComponent(quoteRef) + '/edit?inspector=2&screen=' + encodeURIComponent(link.id)
      + '#tab=' + link.tab;
  }
  function drawLinks(quotes) {
    if (!screenNav) return;
    all('[data-fo-screen-link]').forEach(function (old) { old.parentNode.removeChild(old); });
    LINKS.forEach(function (link) {
      if (!quotes.length) {
        var none = document.createElement('span');
        none.className = 'form-help';
        none.setAttribute('data-fo-screen-link', link.id);
        none.textContent = link.name + ': no funnel uses this section yet.';
        screenNav.appendChild(none);
        return;
      }
      quotes.forEach(function (q) {
        var a = document.createElement('a');
        a.className = 'btn btn-secondary btn-sm';
        a.setAttribute('data-fo-screen-link', link.id);
        if (q.ref === null) a.setAttribute('data-fo-resolve', '');
        a.setAttribute('href', q.ref === null ? '#' : linkTo(q.ref, link));
        a.textContent = link.name + (quotes.length > 1 ? ' · ' + q.name : '') + ' ›';
        screenNav.appendChild(a);
      });
    });
  }
  var pageQuote = window.location && window.location.search ? new URLSearchParams(window.location.search).get('quote_id') : null;
  if (pageQuote) drawLinks([{ ref: pageQuote, name: '' }]);
  else if (inspector.m08 && typeof inspector.m08.funnels === 'function' && screenNav) {
    // Sections list path: the funnels that use the section are read when the operator reaches for a link (the
    // Studio's opening requests stay as they were).
    drawLinks([{ ref: null, name: '' }]);
    var resolving = null;
    var resolveLinks = function () {
      if (!resolving) resolving = inspector.m08.funnels().then(function (quotes) {
        drawLinks(quotes.map(function (q) { return { ref: q.public_id, name: q.name }; }));
        return quotes;
      });
      return resolving;
    };
    ['pointerover', 'focusin'].forEach(function (type) {
      screenNav.addEventListener(type, function (event) {
        if (event.target.closest && event.target.closest('[data-fo-resolve]')) resolveLinks();
      });
    });
    screenNav.addEventListener('click', function (event) {
      var pending = event.target.closest && event.target.closest('[data-fo-resolve]');
      if (!pending) return;
      event.preventDefault();
      var id = pending.getAttribute('data-fo-screen-link');
      resolveLinks().then(function (quotes) {
        var links = all('[data-fo-screen-link="' + id + '"][href]');
        if (quotes.length === 1 && links.length === 1) window.location.href = links[0].getAttribute('href');
      });
    });
  } else drawLinks([]);

  if (typeof inspector.on === 'function') inspector.on('populate', function () { later(sync); });
  document.addEventListener('click', function (event) {
    if (event.target.closest && event.target.closest('[data-insp-screen], [data-outline-settings], [data-part-where], [data-library-kind], [data-library-mode], [data-preview-device], [data-play-mode], [data-play-state], [data-part-group] > summary')) later(sync);
  });
  sync();
}());
`;
