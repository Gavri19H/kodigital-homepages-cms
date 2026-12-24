// Inspector widgets of full-editor slice M08 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m08-ids.ts, in that order.
import { POPUP_NAME_SCRIPT } from "../../../popup-name";
import { registerInspectorWidget } from "../../adapter";
import { FINISH_OWNS } from "../../spec/std/M08";
import { EVENTS_WIDGET, FINISH_WIDGET } from "./m08-ids";

// One funnel resolver for the whole slice. The page knows its funnel (the inspector root's quote id) or, on the
// Sections list path, only its section: then every funnel that uses the section counts (C-9, GET /sections/:id/usage).
// Each funnel is read through GET /quotes/:id (its funnels, versions and their selected auction_id).
const funnelsScript = `
  var m08 = window.__LG_INSPECTOR__.m08 || (window.__LG_INSPECTOR__.m08 = {});
  function m08Json(url) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('No network in this page.'));
    return fetch(url, { credentials: 'same-origin' }).then(function (response) {
      if (!response.ok) throw new Error('Could not load ' + url);
      return response.json();
    });
  }
  function m08QuoteOnPage() {
    var root = document.querySelector('[data-insp-root][data-insp-quote-id]');
    if (root) return root.getAttribute('data-insp-quote-id');
    var match = (typeof location !== 'undefined' ? String(location.search || '') : '').match(/[?&]quote_id=([^&#]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }
  function m08SectionOnPage() {
    var editor = typeof document.getElementById === 'function' ? document.getElementById('lg-section-editor') : null;
    var id = editor && editor.getAttribute('data-section-public-id');
    if (id) return id;
    var match = (typeof location !== 'undefined' ? String(location.pathname || '') : '').match(/\\/admin\\/leadgen\\/sections\\/([^/]+)\\/edit/);
    return match && match[1] !== 'new' ? decodeURIComponent(match[1]) : null;
  }
  m08.section = m08SectionOnPage;
  m08.json = m08Json;
  // [{ id, public_id, name, viaSection, funnels: [{ public_id, name, auctions: [auction_id|null…] }] }]
  m08.funnels = function () {
    if (m08.loaded) return m08.loaded;
    var quote = m08QuoteOnPage();
    var section = m08SectionOnPage();
    function readQuote(id, onlyVariants) {
      return m08Json('/api/admin/leadgen/quotes/' + encodeURIComponent(id)).then(function (q) {
        return {
          id: q.id, public_id: q.public_id, name: q.quote_name, viaSection: !quote,
          funnels: (q.funnels || []).map(function (f) {
            var all = f.variants || [];
            var used = !onlyVariants || all.some(function (v) { return onlyVariants.indexOf(v.public_id) !== -1; });
            var variants = onlyVariants ? all.filter(function (v) { return onlyVariants.indexOf(v.public_id) !== -1; }) : all;
            var auctions = [];
            variants.forEach(function (v) {
              var auction = v.auction_id === undefined ? null : v.auction_id;
              if (auctions.indexOf(auction) === -1) auctions.push(auction);
            });
            return { public_id: f.public_id, name: f.funnel_name, auctions: auctions, used: used };
          }).filter(function (f) { return f.used; })
        };
      });
    }
    if (quote) {
      m08.loaded = readQuote(quote, null).then(function (q) { return [q]; });
    } else if (section) {
      m08.loaded = m08Json('/api/admin/leadgen/sections/' + encodeURIComponent(section) + '/usage').then(function (body) {
        var rows = (body && body.usage && body.usage.variants) || [];
        var order = [];
        var variants = {};
        rows.forEach(function (row) {
          var key = row.quote_public_id;
          if (!key) return;
          if (order.indexOf(key) === -1) { order.push(key); variants[key] = []; }
          // A shared page or trigger belongs to the whole quote: every funnel of it uses the section.
          if (row.variant_public_id === null || row.variant_public_id === undefined) variants[key] = null;
          else if (variants[key]) variants[key].push(row.variant_public_id);
        });
        return Promise.all(order.map(function (key) { return readQuote(key, variants[key]); }));
      });
    } else {
      m08.loaded = Promise.resolve([]);
    }
    return m08.loaded;
  };
  var m08Auctions = {};
  m08.auction = function (id) {
    if (!m08Auctions[id]) m08Auctions[id] = m08Json('/api/admin/leadgen/auctions/' + encodeURIComponent(id))
      .catch(function () { return null; });
    return m08Auctions[id];
  };
  // Targets of a follow link, one per funnel (and per distinct auction within a funnel).
  m08.targets = function (kind) {
    return m08.funnels().then(function (quotes) {
      if (kind === 'event-plan') {
        return quotes.map(function (q) {
          return { href: '/admin/leadgen/quotes/' + encodeURIComponent(q.public_id) + '/edit#tab=dyn-connectors', name: q.name };
        });
      }
      var pending = [];
      quotes.forEach(function (q) {
        q.funnels.forEach(function (f) {
          var label = (quotes.length > 1 || q.viaSection ? q.name + ' › ' : '') + f.name;
          f.auctions.forEach(function (id) {
            pending.push(id === null
              ? Promise.resolve({ href: '/admin/leadgen/quotes/' + encodeURIComponent(q.public_id) + '/edit#tab=builder',
                  name: label + ': choose an auction' })
              : m08.auction(id).then(function (a) {
                  return a ? { href: '/admin/leadgen/auction/' + encodeURIComponent(a.public_id) + '/edit?tab=rules&screen=scr-funnel-offer-rules',
                    name: label + ': ' + a.auction_name } : null;
                }));
          });
        });
      });
      return Promise.all(pending).then(function (list) { return list.filter(Boolean); });
    });
  };
  // render.ts draws "follow:" links with a working fallback (the list page). Point them at this funnel's target;
  // with several funnels, one link per funnel.
  m08.followLinks = function () {
    var links = Array.prototype.slice.call(document.querySelectorAll('[data-insp-root] a[data-insp-follow]'));
    var kinds = {};
    links.forEach(function (a) { kinds[a.getAttribute('data-insp-follow')] = true; });
    return Promise.all(Object.keys(kinds).map(function (kind) {
      return m08.targets(kind).then(function (targets) {
        links.filter(function (a) { return a.getAttribute('data-insp-follow') === kind; }).forEach(function (a) {
          if (!targets.length) {
            a.setAttribute('title', 'No funnel uses this yet. Opens the list.');
            return;
          }
          var text = a.textContent;
          var last = a;
          targets.forEach(function (target, index) {
            var link = index === 0 ? a : a.cloneNode(true);
            link.setAttribute('href', target.href);
            link.setAttribute('title', target.name);
            link.setAttribute('data-insp-follow-ready', '');
            if (targets.length > 1) link.textContent = text + ' (' + target.name + ')';
            if (index > 0) { last.parentNode.insertBefore(link, last.nextSibling); last = link; }
          });
        });
      }).catch(function () { /* The fallback list link stays. */ });
    }));
  };
  // FULL-INT: resolve the follow links once one is on screen (opening the editor or a part reads nothing; the byte
  // pins fix the request list of opening a part). Without an observer the fallback list links stay.
  function m08WatchFollow() {
    var links = Array.prototype.slice.call(document.querySelectorAll('[data-insp-root] a[data-insp-follow]'));
    if (!links.length || typeof window.IntersectionObserver !== 'function') return;
    var watcher = new window.IntersectionObserver(function (entries) {
      if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
      watcher.disconnect();
      m08.followLinks();
    });
    links.forEach(function (a) { watcher.observe(a); });
  }
  if (document.querySelector('[data-insp-root] a[data-insp-follow]')) m08WatchFollow();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', m08WatchFollow);
`;

// Action › Events it sends. The Event plan (l11) sends a part's events at the "part_seen" moment: a cell picks parts
// (rules.parts, by dyn_id / question_id / question_key) or, with none picked, every part on its screens
// (l11/client/parts.ts watchParts). This widget lists those cells and links to each funnel's Event plan.
const eventsHtml = () => `<div data-m08-events><ul data-m08-event-rows></ul>`
  + `<p class="form-help" data-m08-event-note role="status"></p><div class="lg-insp-buttons" data-m08-plan-links></div></div>`;

const eventsScript = `
  function m08Cells(area, ids, section) {
    var names = {};
    ((area && area.connectors) || []).forEach(function (c) { names[c.id] = c.name || c.kind || ''; });
    var rows = [];
    ((area && area.plan) || []).forEach(function (moment) {
      if (moment.moment !== 'part_seen') return;
      (moment.cells || []).forEach(function (cell) {
        var rules = cell.rules || {};
        var parts = rules.parts || [];
        var screens = rules.screens || [];
        var mine = parts.length ? parts.some(function (id) { return ids.indexOf(id) !== -1; })
          : !screens.length || (!!section && screens.indexOf(section) !== -1);
        if (mine) rows.push({ event: cell.event || cell.op || '', connector: names[cell.connector_id] || '' });
      });
    });
    return rows;
  }
  // Reading the Event plan costs requests: wait until the person opens the row's tab and closed
  // groups (opening a part reads nothing).
  function m08WhenShown(slot, run) {
    var tab = slot.closest('[data-insp-tab]');
    if (slot.m08Stop) slot.m08Stop();
    slot.m08Stop = null;
    var groups = [];
    for (var at = slot.parentNode; at && at !== tab; at = at.parentNode) if (at.tagName === 'DETAILS') groups.push(at);
    function shown() { return !(tab && tab.hidden) && groups.every(function (group) { return group.open; }); }
    if (shown()) { run(); return; }
    var observer = null;
    function check() {
      if (!shown() || !slot.m08Stop) return;
      slot.m08Stop();
      slot.m08Stop = null;
      run();
    }
    var live = true;
    var onClick = function () { if (live) Promise.resolve().then(check); };
    // Watch the tab's and the groups' own attributes (browsers) and any click.
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(check);
      [tab].concat(groups).forEach(function (el) { if (el) observer.observe(el, { attributes: true, attributeFilter: ['hidden', 'open'] }); });
    }
    document.addEventListener('click', onClick, true);
    slot.m08Stop = function () {
      if (observer) observer.disconnect();
      live = false;
      if (typeof document.removeEventListener === 'function') document.removeEventListener('click', onClick, true);
    };
  }
  m08.whenShown = m08WhenShown;
  widget(${JSON.stringify(EVENTS_WIDGET)}, {
    populate: function (record, slot) {
      var request = slot.m08Request = (slot.m08Request || 0) + 1;
      m08WhenShown(slot, function () { if (request === slot.m08Request) m08Events(record, slot); });
    }
  });
  function m08Events(record, slot) {
      var list = slot.querySelector('[data-m08-event-rows]');
      var note = slot.querySelector('[data-m08-event-note]');
      var links = slot.querySelector('[data-m08-plan-links]');
      var ids = [record && record.dyn_id, record && record.question_id, record && record.question_key].filter(Boolean);
      var request = slot.m08Request;
      note.textContent = 'Loading the Event plan…';
      m08.funnels().then(function (quotes) {
        return Promise.all(quotes.map(function (q) {
          // The Event plan route resolves the funnel by its public id only (l11/routes.ts quoteForRequest).
          return m08Json('/api/admin/leadgen/dyn/l11/quotes/' + encodeURIComponent(q.public_id) + '/connectors')
            .catch(function () { return null; })
            .then(function (area) { return { quote: q, rows: m08Cells(area, ids, m08.section()) }; });
        }));
      }).then(function (found) {
        if (request !== slot.m08Request) return;
        list.textContent = '';
        links.textContent = '';
        var count = 0;
        found.forEach(function (item) {
          item.rows.forEach(function (row) {
            var li = document.createElement('li');
            li.setAttribute('data-m08-event', row.event);
            li.textContent = row.event + (row.connector ? ' · ' + row.connector : '') + (found.length > 1 ? ' · ' + item.quote.name : '');
            list.appendChild(li);
            count++;
          });
          var suffix = found.length > 1 ? ' (' + item.quote.name + ')' : '';
          var href = '/admin/leadgen/quotes/' + encodeURIComponent(item.quote.public_id) + '/edit#tab=dyn-connectors';
          [['Event plan ›', 'plan'], ['+ Add event', 'add']].forEach(function (pair) {
            var a = document.createElement('a');
            a.setAttribute('href', href);
            a.setAttribute('data-m08-plan-link', pair[1]);
            a.textContent = pair[0] + suffix;
            links.appendChild(a);
          });
        });
        note.textContent = !found.length ? 'No funnel uses this screen yet. Add it to a funnel to plan its events.'
          : count ? '' : 'This part sends no events yet.';
      }).catch(function () {
        if (request === slot.m08Request) note.textContent = 'Could not load the Event plan.';
      });
  }
`;

// Action › When it finishes. One setting per screen, shared with Section settings › When to move on:
//  - Visual / LoadingSteps: continue_timing { mode: "visual", part, after? } (l4 picks these hosts, l4/client/timing.ts
//    pickedHost) — "Turn on the Continue button" = after "unlock", "Move on to the next screen" = no after.
//  - Story: continue_timing { mode: "slides" } moves on after its deck; "Turn on the Continue button" writes the same
//    shared form { mode: "slides", after: "unlock" } (C-24, one setting in three places); an older finish_then unlock
//    still reads as Turn on.
//  - Highlight (BigNumber) / Plan stages: finish_then { then: "next" | "unlock" } (the r6-m08 pack detects the finish).
//  - "Go to a chosen screen" / "Open a pop-up" (all): dyn.finish_then { part, then: "screen" | "popup", screen | popup }.
const finishHtml = () => `<div data-m08-finish><div class="studio-segmented lg-insp-chips" role="group" data-m08-finish-chips></div>`
  + `<label class="form-label" data-m08-dest-row hidden><span data-m08-dest-label>Screen</span>`
  + `<select class="form-select" data-m08-dest></select></label><p class="form-help" data-m08-finish-note role="status"></p></div>`;

const finishScript = `${POPUP_NAME_SCRIPT}
  var m08 = window.__LG_INSPECTOR__.m08;
  var m08Json = m08.json;
  var M08_NOTHING = ['Nothing', 'Stay on the last slide'];
  var M08_UNLOCK = 'Turn on the Continue button';
  var M08_NEXT = 'Move on to the next screen';
  var M08_SCREEN = 'Go to a chosen screen';
  var M08_POPUP = 'Open a pop-up';
  function m08Own(record, key) {
    return record !== null && typeof record === 'object' && !Array.isArray(record) && Object.prototype.hasOwnProperty.call(record, key);
  }
  function m08Kind(node) {
    var type = node && node.type;
    if (type === 'Visual' || type === 'LoadingSteps') return 'l4';
    if (type === 'Story') return 'story';
    return 'own';
  }
  function m08Selected() {
    var studio = window.__LG_INSPECTOR__.studio;
    return studio && typeof studio.selected === 'function' ? studio.selected() : null;
  }
  function m08Finish(section) {
    var dyn = m08Own(section, 'dyn') ? section.dyn : null;
    return m08Own(dyn, 'finish_then') ? dyn.finish_then : undefined;
  }
  function m08TimingIsMine(section, node, kind) {
    var timing = m08Own(section, 'continue_timing') ? section.continue_timing : null;
    if (!timing || typeof timing !== 'object') return false;
    if (kind === 'l4') return timing.mode === 'visual' && (timing.part === undefined || timing.part === node.question_id);
    // C-20: the screen's one slides setting; { mode: 'slides', after: 'unlock' } also holds Continue for the Story's deck.
    if (kind === 'story') return timing.mode === 'slides';
    return false;
  }
  function m08Read(section, node, options) {
    var kind = m08Kind(node);
    var finish = m08Finish(section);
    if (finish && finish.part === node.question_id) {
      var label = { screen: M08_SCREEN, popup: M08_POPUP, unlock: M08_UNLOCK, next: M08_NEXT }[finish.then];
      if (label && options.indexOf(label) !== -1) return { label: label, dest: finish.screen || finish.popup || '' };
    }
    if (m08TimingIsMine(section, node, kind)) {
      if (kind === 'story') return { label: section.continue_timing.after === 'unlock' && options.indexOf(M08_UNLOCK) !== -1 ? M08_UNLOCK : M08_NEXT, dest: '' };
      return { label: section.continue_timing.after === 'unlock' ? M08_UNLOCK : M08_NEXT, dest: '' };
    }
    return { label: options[0], dest: '' };
  }
  function m08Write(section, node, label, dest) {
    var kind = m08Kind(node);
    function clearMine() {
      var finish = m08Finish(section);
      if (!finish || finish.part !== node.question_id) return;
      delete section.dyn.finish_then;
      if (!Object.keys(section.dyn).length) delete section.dyn;
    }
    function clearTiming() {
      if (m08TimingIsMine(section, node, kind)) delete section.continue_timing;
    }
    function setFinish(plan) {
      clearTiming();
      if (!m08Own(section, 'dyn') || !section.dyn || typeof section.dyn !== 'object') section.dyn = {};
      section.dyn.finish_then = plan;
    }
    function setTiming(timing) {
      clearMine();
      section.continue_timing = timing;
      if (section.continue_mode === 'auto_advance') section.continue_mode = 'button';
    }
    if (M08_NOTHING.indexOf(label) !== -1) { clearMine(); clearTiming(); return; }
    var part = node.question_id;
    if (label === M08_SCREEN || label === M08_POPUP) {
      if (!dest) return;
      var plan = { part: part, then: label === M08_SCREEN ? 'screen' : 'popup' };
      plan[plan.then] = dest;
      setFinish(plan);
      return;
    }
    var unlock = label === M08_UNLOCK;
    if (kind === 'l4') setTiming(unlock ? { mode: 'visual', after: 'unlock', part: part } : { mode: 'visual', part: part });
    // C-24 (follows C-20): the Story's Turn on the Continue button is the screen's one slides setting too.
    else if (kind === 'story') setTiming(unlock ? { mode: 'slides', after: 'unlock' } : { mode: 'slides' });
    else setFinish({ part: part, then: unlock ? 'unlock' : 'next' });
  }
  function m08Destinations(slot, label, saved) {
    var row = slot.querySelector('[data-m08-dest-row]');
    var select = slot.querySelector('[data-m08-dest]');
    var note = slot.querySelector('[data-m08-finish-note]');
    var popup = label === M08_POPUP;
    row.hidden = label !== M08_SCREEN && !popup;
    slot.querySelector('[data-m08-dest-label]').textContent = popup ? 'Pop-up' : 'Screen';
    if (row.hidden) { note.textContent = ''; return; }
    var request = slot.m08DestRequest = (slot.m08DestRequest || 0) + 1;
    function option(parent, value, text) {
      var o = document.createElement('option');
      o.value = value;
      o.textContent = text;
      parent.appendChild(o);
      return o;
    }
    select.textContent = '';
    option(select, '', popup ? 'Choose a pop-up' : 'Choose a screen');
    function nameKept(kept, suffix) {
      if (popup) lgPopupName(kept.value, function (name, gone) { kept.textContent = name + (gone ? '' : suffix); });
    }
    if (saved) nameKept(option(select, saved, 'Saved ' + (popup ? 'pop-up' : 'screen')), '');
    select.value = saved || '';
    note.textContent = 'Loading…';
    m08.funnels().then(function (quotes) {
      return Promise.all(quotes.map(function (q) {
        return m08Json('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(q.id))
          .then(function (data) { return { quote: q, screens: (data && data.screens) || [] }; })
          .catch(function () { return { quote: q, screens: [] }; });
      }));
    }).then(function (lists) {
      if (request !== slot.m08DestRequest) return;
      var current = select.value;
      select.textContent = '';
      option(select, '', popup ? 'Choose a pop-up' : 'Choose a screen');
      var seen = {};
      var count = 0;
      var here = m08.section();
      lists.forEach(function (item) {
        var parent = select;
        if (lists.length > 1) {
          parent = document.createElement('optgroup');
          parent.setAttribute('label', item.quote.name);
          select.appendChild(parent);
        }
        item.screens.forEach(function (screen) {
          if (!!screen.popup !== popup || screen.id === here || seen[screen.id]) return;
          option(parent, screen.id, screen.name || screen.headline || (popup ? 'Untitled pop-up' : 'Untitled screen'));
          seen[screen.id] = true;
          count++;
        });
      });
      if (current && !seen[current]) nameKept(option(select, current, 'Saved ' + (popup ? 'pop-up' : 'screen') + ' (not in these funnels)'), ' (not in these funnels)');
      select.value = current;
      note.textContent = !lists.length ? 'No funnel uses this screen yet. Add it to a funnel to pick a destination.'
        : count ? '' : (popup ? 'These funnels have no pop-ups yet.' : 'These funnels have no other screens yet.');
    }).catch(function () {
      if (request === slot.m08DestRequest) note.textContent = 'Could not load the choices.';
    });
  }
  function m08Press(slot, label) {
    Array.prototype.forEach.call(slot.querySelectorAll('[data-insp-option]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
    });
  }
  widget(${JSON.stringify(FINISH_WIDGET)}, {
    mount: function (slot, ctx) {
      var chips = slot.querySelector('[data-m08-finish-chips]');
      var options = (ctx.config && ctx.config.options) || [];
      chips.setAttribute('aria-label', 'When it finishes');
      options.forEach(function (label) {
        var button = document.createElement('button');
        button.setAttribute('type', 'button');
        button.setAttribute('data-insp-option', label);
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-pressed', 'false');
        button.textContent = label;
        chips.appendChild(button);
      });
      slot.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-insp-option]');
        if (!button || button.getAttribute('aria-pressed') === 'true' || !slot.m08Loaded) return;
        var label = button.getAttribute('data-insp-option');
        m08Press(slot, label);
        slot.m08Choice = { label: label, dest: '' };
        m08Destinations(slot, label, '');
        if (label !== M08_SCREEN && label !== M08_POPUP) onInput(ctx.controlId);
      });
      slot.querySelector('[data-m08-dest]').addEventListener('change', function (event) {
        if (!slot.m08Loaded || !slot.m08Choice) return;
        slot.m08Choice = { label: slot.m08Choice.label, dest: event.target.value };
        if (event.target.value) onInput(ctx.controlId);
      });
    },
    populate: function (section, slot, ctx) {
      var node = m08Selected();
      var options = (ctx.config && ctx.config.options) || [];
      if (!node || !section) { slot.m08Loaded = null; return; }
      var read = m08Read(section, node, options);
      slot.m08Loaded = { node: node, label: read.label, dest: read.dest };
      slot.m08Choice = null;
      m08Press(slot, read.label);
      m08Destinations(slot, read.label, read.dest);
    },
    collect: function (section, slot) {
      var loaded = slot.m08Loaded;
      var choice = slot.m08Choice;
      if (!loaded || !choice) return;
      if (choice.label === loaded.label && choice.dest === loaded.dest) return;
      m08Write(section, loaded.node, choice.label, choice.dest);
    }
  });
`;

registerInspectorWidget({
  id: EVENTS_WIDGET,
  lane: "4",
  owns: [],
  source: { kind: "script", html: eventsHtml, script: funnelsScript + eventsScript },
});
registerInspectorWidget({
  id: FINISH_WIDGET,
  lane: "4",
  owns: FINISH_OWNS,
  source: { kind: "script", html: finishHtml, script: finishScript },
});
