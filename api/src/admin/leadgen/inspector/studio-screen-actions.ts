// FULL-FL: the Studio's screen panels (fn-outline, fn-add-part, fn-library, fn-preview, scr-test-links) draw action
// buttons (data-insp-action="studio:<command>" / "raw-view" / "test-link") that no script handled, so they kept the
// hover title "Not available yet" and did nothing (FH report). This client script registers a handler for each of
// those ids that runs the Studio's OWN control for the same command — the same button / chip / select the outline,
// "+ Add part", library box, preview and play modules (studio/*.ts) and the Studio top bar already wire — so the
// panel and the Studio share one code path (undo history, guards, saves). Chip rows mirror the pressed state of the
// Studio control they drive. A command the Studio cannot run right now (no screen selected, nothing playing) shows
// the reason in the row instead of doing something else.
//
// Test links (scr-test-links): the quote editor's Flow tab makes them with POST /api/admin/leadgen/dyn/l8/test-link
// (dynamic/l12/flow-tab.ts:476); the panel posts the same body for the funnel being edited, or, opened from the
// Sections list, for every funnel that uses the section (ruling C-9, M08's funnels()).
//
// Runs inside the Studio inspector client only (ui-section-studio.ts studioInspectorClient), after the Studio
// modules: the flag-off Studio never includes it.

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

  // ---- scr-test-links: the quote editor's test link (POST /dyn/l8/test-link), for this funnel or the section's ----
  var testLinks = [];
  inspector.readonly('test-link.url', function () { return testLinks.length ? testLinks[0].url : undefined; });
  function checked(id) {
    var input = field(id) && field(id).querySelector('input[type="checkbox"]');
    return !!(input && input.checked);
  }
  function showLinks(ctx) {
    var row = field('scr-test-links/content/test-link');
    if (!row) return;
    var input = row.querySelector('input');
    if (input) input.value = testLinks.length ? testLinks[0].url : '';
    var list = row.querySelector('[data-fl-test-links]');
    if (list) list.parentNode.removeChild(list);
    if (testLinks.length < 2) return;
    list = document.createElement('ul');
    list.setAttribute('data-fl-test-links', '');
    testLinks.forEach(function (link) {
      var item = document.createElement('li');
      item.textContent = link.name + ': ' + link.url;
      list.appendChild(item);
    });
    row.appendChild(list);
  }
  function post(body) {
    return fetch('/api/admin/leadgen/dyn/l8/test-link', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (json) {
        if (!response.ok) throw new Error(json.error || 'Could not make a test link.');
        return json;
      });
    });
  }
  inspector.action('test-link', function (ctx) {
    if (ctx.caption === 'Copy') {
      if (!testLinks.length) return say(ctx, 'Make a test link first.');
      var copied = testLinks.map(function (link) { return testLinks.length > 1 ? link.name + ': ' + link.url : link.url; }).join('\n');
      var done = function () { say(ctx, testLinks.length > 1 ? 'Copied ' + testLinks.length + ' links.' : 'Copied.'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(copied).then(done, function () {
        say(ctx, 'Could not copy; select the link and copy it.');
      });
      else say(ctx, 'Could not copy; select the link and copy it.');
      return;
    }
    var m08 = inspector.m08;
    if (!m08 || typeof m08.funnels !== 'function') return say(ctx, 'Open this section from a funnel to make a test link.');
    var body = { mark: checked('scr-test-links/content/mark-as-a-test-visit') };
    if (checked('scr-test-links/content/start-fresh-clear-saved-progress-answers-and-timers')) body.fresh = true;
    say(ctx, 'Making the test link…');
    m08.funnels().then(function (quotes) {
      if (!quotes.length) throw new Error('No funnel uses this section yet.');
      return Promise.all(quotes.map(function (quote) {
        return post(Object.assign({ quote: quote.public_id }, body)).then(function (link) {
          return { name: quote.name, url: link.url, warning: link.warning };
        });
      }));
    }).then(function (links) {
      testLinks = links;
      showLinks(ctx);
      var warnings = links.filter(function (link) { return link.warning; }).map(function (link) { return link.warning; });
      say(ctx, 'Valid for 7 days.' + (warnings.length ? ' ' + warnings.join(' ') : ''));
    }, function (error) {
      say(ctx, error && error.message ? error.message : 'Could not make a test link.');
    });
  });

  if (typeof inspector.on === 'function') inspector.on('populate', function () { later(sync); });
  document.addEventListener('click', function (event) {
    if (event.target.closest && event.target.closest('[data-insp-screen], [data-outline-settings], [data-part-where], [data-library-kind], [data-library-mode], [data-preview-device], [data-play-mode], [data-play-state], [data-part-group] > summary')) later(sync);
  });
  sync();
}());
`;
