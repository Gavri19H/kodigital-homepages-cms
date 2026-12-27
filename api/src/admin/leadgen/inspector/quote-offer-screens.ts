// FULL-FO (conductor ruling C-28, item 2): "Funnel connections" (scr-connections) and "Test links" (scr-test-links),
// group "Connections and events", are hosted on the quote editor with the new inspector, where the
// connector editor (picker, presets, key vault: dynamic/l11/connectors-ui.ts) and the test-link inputs (Flow tab,
// dynamic/l12/flow-tab.ts) live. The quote editor's single screen host (screen-host.ts, also the Templates tab's theme
// screens) moves to the Connectors tab for Funnel connections and to the Flow tab for Test links; opening one of these
// screens switches to its tab, and opening the tab opens its screen. The Studio mounts these screens in the right inspector.
//
// This client script (quote editor, flag-on only, after the engine, studioRecordsScript and before the screen host):
//   - owner "quote-area:connectors": the Connectors tab's own editable area (window.__L11_AREA__). An inspector Save
//     writes only the changed leaves into that area and saves it with the Connectors tab's own Save (one save path, the
//     key vault and its guards included). Registered after the checkout widget's projection of the same owner (a
//     microtask later), which belongs to the Studio's Create account part, not to this page.
//   - the selected connection ($row): a "Connection" picker above the panel; a tab opens that kind's first connection.
//   - owner "site" (read-only rows): Measurement ID per site (the Connectors tab's own table), ad-platform postbacks
//     (GET /media-platforms); App account › Calls from the connection's event-plan cells.
//   - "Add a connection" (l11-add): the connector editor's "+ Connector" picker, choosing the preset of the caption.
//   - Test links: Mark / Force a product offer (the Flow tab's offer list) / Start fresh, Make a test link (POST
//     /dyn/l8/test-link for this funnel, as the Flow tab does, plus Start fresh) and Copy. The Flow tab's own test-link
//     card is hidden while this panel is shown there (one control per catalogue row).
import { DYN_MOMENT_LABELS } from "../../../public/leadgen/dynamic/shared/moments";
import { PRESETS } from "../../../public/leadgen/dynamic/l11/shared/presets";
import { jsonForScriptTag, L11_AREA_GLOBAL } from "../dynamic/l11/connectors-ui";
import { FLOW_MESSAGE } from "../dynamic/l12/flow-editor";
import { SAVE_FETCH } from "../save-fetch";
import { CATALOGUE } from "./catalogue.generated";

// FIX-X4 (B3, C-28): Event plan (same "Connections and events" group) is the Connectors tab's own event-plan grid,
// cell window and "Copy from a saved funnel" (dynamic/l11/plan-script.ts), so it shares the Connectors tab.
// FIX-X4 (B3): Publish (Funnel tools) is the Activation tab's own sites list, Save / Deactivate, check and status
// (publish widget, quotes-tabs/funnel.ts), and opening it shows that tab, so the host moves there for it too.
export const QUOTE_OFFER_SCREEN_ENTRIES = ["scr-connections", "scr-event-plan", "scr-test-links", "fn-publish"] as const;
// The quote editor tab each screen lives on.
export const QUOTE_OFFER_SCREEN_TABS: Readonly<Record<(typeof QUOTE_OFFER_SCREEN_ENTRIES)[number], string>> = {
  "scr-connections": "dyn-connectors",
  "scr-event-plan": "dyn-connectors",
  "fn-publish": "activation",
  "scr-test-links": "dyn-flow",
};
// FIX-Z3 (review M8): the six "Funnel tools" screens the Templates switcher draws (spec/screens-engine.ts
// quoteScreensScript) each open from the funnel editor tab a person looks for them on: opening that tab shows the
// screen's new-editor panel (and its own block moves into it, as from the switcher). Visits and links shares the Flow
// tab with Test links. Visits opens first unless a link requested Test links.
export const FUNNEL_TOOL_SCREEN_TABS: Readonly<Record<string, string>> = {
  "fn-board": "builder",
  "fn-ab": "ab",
  "fn-analytics": "analytics",
  "fn-values": "dyn-variables",
  "fn-popups": "dyn-popups",
  "fn-visits": "dyn-flow",
};
// The tabs whose whole panel is the screen's own block (fn-board: the builder panel, fn-ab: the A/B panel): the host
// sits beside that panel, never inside it, because the screen moves the panel itself into the host.
const BESIDE_TABS = ["builder", "ab"];

const CALL_NAMES: Record<string, string> = {
  register: "Register", profile: "Save profile", checkout_opened: "Checkout opened", set_password: "Set password",
};
const calls = Object.keys(PRESETS.app_account.operations ?? {}).map(op => [op, CALL_NAMES[op] ?? op]);
// "Add a connection" captions (catalogue) -> the connector editor's choices (connectors-ui.ts data-l11-choice).
const ADD_CHOICES: Record<string, string> = {
  "Amplitude": "amplitude", "Facebook": "facebook_server", "Google Analytics": "ga4_server", "Google Ads": "google_ads",
  "AppLovin": "applovin", "Loops": "loops", "App account": "app_account", "Pixel": "pixel", "Web address": "web",
};
const connectionTabs = CATALOGUE.find(entry => entry.id === "scr-connections")?.tabs ?? [];

export const QUOTE_OFFER_SCREENS_SCRIPT = String.raw`
(function () {
  var inspector = window.__LG_INSPECTOR__;
  var editorRoot = document.getElementById('lg-quote-editor');
  if (!inspector || !inspector.records || !editorRoot) return;
  var quote = editorRoot.getAttribute('data-quote-public-id');
  var HOMES = ${jsonForScriptTag({ ...FUNNEL_TOOL_SCREEN_TABS, ...QUOTE_OFFER_SCREEN_TABS })};
  var BESIDE = ${jsonForScriptTag(BESIDE_TABS)};
  var MINE = Object.keys(HOMES);
  var TABS = ${jsonForScriptTag(connectionTabs)};
  var CALLS = ${jsonForScriptTag(calls)};
  var MOMENTS = ${jsonForScriptTag(DYN_MOMENT_LABELS)};
  var ADD = ${jsonForScriptTag(ADD_CHOICES)};
  var AREA = ${jsonForScriptTag(L11_AREA_GLOBAL)};
  function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
  function make(tag, attrs, text) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { el.setAttribute(name, attrs[name]); });
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function entry(id) { return document.querySelector('[data-insp-entry="' + id + '"]'); }
  function control(id) { return document.querySelector('[data-insp-control="' + id + '"]'); }
  function say(id, message, target) {
    var row = control(id);
    if (!row) return;
    var note = row.querySelector('[data-fo-note]');
    if (!message) { if (note) note.parentNode.removeChild(note); return; }
    if (!note) { note = make('p', { 'class': 'form-help', 'data-fo-note': '', role: 'status' }); }
    if (note.parentNode !== (target || row)) (target || row).appendChild(note);
    note.textContent = message;
  }
  function current() { return inspector.screens && inspector.screens.current ? inspector.screens.current() : null; }

  // ---- The Connectors tab's editable area ----
  function area() { return window[AREA]; }
  function whenArea(timeout) {
    if (area()) return Promise.resolve(area());
    var waited = 0;
    return new Promise(function (resolve, reject) {
      (function poll() {
        if (area()) return resolve(area());
        if ((waited += 100) > timeout) return reject(new Error('Open the Connectors tab to load this funnel’s connections.'));
        setTimeout(poll, 100);
      }());
    });
  }
  // Only the leaves the inspector changed (after vs before) are written over the area as it is now.
  function applyChanges(target, before, after) {
    var changed = false;
    var keys = {};
    [before, after].forEach(function (side) { if (side && typeof side === 'object') Object.keys(side).forEach(function (k) { keys[k] = true; }); });
    Object.keys(keys).forEach(function (key) {
      var a = before ? before[key] : undefined, b = after ? after[key] : undefined;
      if (JSON.stringify(a) === JSON.stringify(b)) return;
      var nested = a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)
        && (!Array.isArray(a) || a.length === b.length) && target && target[key] && typeof target[key] === 'object';
      if (nested) { if (applyChanges(target[key], a, b)) changed = true; return; }
      if (b === undefined) delete target[key];
      else target[key] = clone(b);
      changed = true;
    });
    return changed;
  }
  function saveThroughTab() {
    var status = document.querySelector('[data-l11-status]');
    var save = document.querySelector('[data-l11-save]');
    if (!status || !save) return Promise.reject(new Error('The Connectors tab could not be found.'));
    status.textContent = '';
    save.click();
    var waited = 0;
    return new Promise(function (resolve, reject) {
      (function poll() {
        var text = status.textContent.trim();
        if (text === 'Saved') return resolve();
        if (text && text !== 'Saving…' && text !== 'Saving…') return reject(new Error(text));
        if ((waited += 100) > 30000) return reject(new Error('Could not confirm the connections were saved.'));
        setTimeout(poll, 100);
      }());
    });
  }
  var loadedArea = null;
  var connectors = {
    label: 'Funnel connections', why: 'Loading the funnel’s connections…',
    read: function () {
      if (loadedArea) return loadedArea;
      return whenArea(30000).then(function (access) { loadedArea = clone(access.get()); return loadedArea; });
    },
    write: function (record, paths) {
      if (!paths.length) return;
      return whenArea(30000).then(function (access) {
        var next = clone(access.get());
        if (!applyChanges(next, loadedArea, record)) return;
        access.set(next);
        return saveThroughTab().then(function () { loadedArea = clone(access.get()); });
      });
    }
  };
  // The checkout widget registers its own projection of this owner in a microtask; this page's provider comes after.
  Promise.resolve().then(function () {
    inspector.records('quote-area:connectors', connectors);
    whenArea(600000).then(function (access) {
      // A connection added, removed or edited in the Connectors tab: show it (the engine keeps unsaved inspector edits).
      var seen = access.get();
      access.changed(function (next) {
        // FIX-X8: an Event plan edit (grid, cell, copy) is an inspector edit of "plan" (offers-legacy reports it), so
        // the loaded record stays the saved one and Save writes it. Re-reading here would make the edit the baseline.
        var others = function (value) { var copy = Object.assign({}, value); delete copy.plan; return JSON.stringify(copy); };
        var planOnly = loadedArea && others(next) === others(seen);
        seen = next;
        if (planOnly) return;
        loadedArea = null;
        inspector.records('quote-area:connectors', connectors);
        drawPicker();
      });
    }, function () {});
  });

  // ---- Read-only rows of this funnel's sites ----
  function nothingToWrite(label) {
    return { label: label, read: function () { return {}; }, write: function (record, paths) {
      if (paths && paths.length) return Promise.reject(new Error(label + ' are not edited on this page.'));
    } };
  }
  inspector.records('site', nothingToWrite('Site settings'));
  // The P16 panel edits Test email endings, API version and App internal key (widgets/r6/p16.ts,
  // owner "section", no stored paths); on this page those controls need no section record.
  inspector.records('section', nothingToWrite('Section settings'));
  function measurementRows() {
    var template = document.querySelector('[data-l11-measurement-ids]');
    if (!template) return { rows: [] };
    var rows = Array.prototype.map.call(template.content.querySelectorAll('tbody tr'), function (tr) {
      return Array.prototype.map.call(tr.children, function (cell) { return cell.textContent.trim(); });
    });
    return { rows: rows };
  }
  inspector.readonly('ga4_measurement_id', measurementRows);
  var platforms = null;
  function platformRows() {
    if (platforms === null) return { rows: [['Loading…']] };
    if (!platforms.length) return { rows: [['No postback platforms are set up for the site.']] };
    return { rows: platforms.map(function (p) {
      return [p.name || p.platform || p.id, (p.enabled === false ? 'off' : 'on') + (p.url || p.postback_url ? ' · ' + (p.url || p.postback_url) : '')];
    }) };
  }
  inspector.readonly('media-platforms', platformRows);
  fetch('/api/admin/leadgen/media-platforms', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : { media_platforms: [] }; })
    .then(function (body) { platforms = body.media_platforms || body.items || []; }, function () { platforms = []; })
    .then(function () { inspector.readonly('media-platforms', platformRows); });
  // App account › Calls: when each call runs and what it sends, from the connection's event-plan cells.
  inspector.readonly('app-account-calls', function (record, ctx) {
    var list = record && record.connectors || [];
    var picked = list[ctx && ctx.row];
    var account = picked && picked.kind === 'app_account' ? picked : list.filter(function (c) { return c.kind === 'app_account'; })[0];
    if (!account) return { rows: [['No App account connection on this funnel.']] };
    return { rows: CALLS.map(function (call) {
      var moments = [], names = [];
      (record.plan || []).forEach(function (row) {
        row.cells.forEach(function (cell) {
          if (cell.connector_id !== account.id || cell.op !== call[0]) return;
          var label = MOMENTS[row.moment] || row.moment;
          if (moments.indexOf(label) === -1) moments.push(label);
          (cell.fields || []).forEach(function (f) { if (names.indexOf(f.name) === -1) names.push(f.name); });
        });
      });
      return [call[1], moments.join(', ') || 'not in the event plan', names.join(', ') || '—'];
    }) };
  });

  // FIX-X8 (Event plan › Grid): "Screen names in reports" = each screen's Name in reports (the Flow settings record,
  // owner quote-area:flow, the same field as Screen settings › Name in reports), in the Connectors tab's screen order;
  // "Question names used as fields" = each question's Analytics label (the funnel's answer variables, /dyn/variables).
  var planSections = [];
  try {
    var sectionScript = document.querySelector('script[data-l11-sections]');
    planSections = sectionScript ? (JSON.parse(sectionScript.textContent).sections || []) : [];
  } catch (e) { planSections = []; }
  inspector.readonly('report_name', function (record) {
    var screens = (record && record.screens) || [];
    var rows = planSections.filter(function (section) { return !section.popup; }).map(function (section) {
      var row = screens.filter(function (item) { return item && item.section === section.public_id; })[0];
      return [section.name, (row && row.report_name) || '—'];
    });
    return { rows: rows.length ? rows : [['This funnel has no screens yet.']] };
  });
  var questionNames = null;
  function questionRows() {
    if (questionNames === null) return { rows: [['Loading…']] };
    if (!questionNames.length) return { rows: [['This funnel has no questions yet.']] };
    return { rows: questionNames };
  }
  inspector.readonly('question_key', questionRows);
  fetch('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quote), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : { groups: [] }; })
    .then(function (body) {
      questionNames = [];
      (body.groups || []).forEach(function (group) {
        (group.items || []).forEach(function (item) {
          if (typeof item.id === 'string' && item.id.indexOf('answer:') === 0) questionNames.push([item.label || item.id.slice(7), item.id.slice(7)]);
        });
      });
    }, function () { questionNames = []; })
    .then(function () { inspector.readonly('question_key', questionRows); });

  // ---- Which connection the panel shows ($row) ----
  function tabOf(connector) {
    if (connector.preset === 'amplitude') return 'Amplitude';
    if (connector.kind === 'facebook') return 'Facebook';
    if (connector.preset === 'ga4_server' || connector.kind === 'google_ads') return 'Google';
    if (connector.kind === 'applovin' || connector.preset === 'loops') return 'AppLovin and Loops';
    if (connector.kind === 'app_account') return 'App account';
    if (connector.kind === 'pixel') return 'Pixel';
    return 'Web address';
  }
  var row = null;
  var rowing = false;
  function list() { return area() ? area().get().connectors : []; }
  function populateRow(index, tab) {
    row = index;
    rowing = true;
    try { inspector.populate('scr-connections', inspector.screens.record, { owner: 'screen', row: index === null ? undefined : index }); }
    finally { rowing = false; }
    showTab(tab || (index !== null && list()[index] ? tabOf(list()[index]) : null));
  }
  function tabButton(name) {
    var panel = entry('scr-connections');
    return panel && Array.prototype.filter.call(panel.querySelectorAll('[data-insp-tab-btn]'), function (b) {
      return b.getAttribute('data-insp-tab-btn') === name;
    })[0];
  }
  var switching = false;
  function showTab(name) {
    var button = name && tabButton(name);
    if (button && button.getAttribute('aria-selected') !== 'true') { switching = true; try { button.click(); } finally { switching = false; } }
    markOtherKinds();
  }
  // Fields of a tab whose kind is not the shown connection's stay out of view (they would show another kind's values).
  function markOtherKinds() {
    var panel = entry('scr-connections');
    if (!panel) return;
    var shown = row !== null && list()[row] ? tabOf(list()[row]) : null;
    TABS.forEach(function (tab) {
      var section = panel.querySelector('[data-insp-tab="' + tab + '"]');
      if (!section) return;
      var other = tab !== shown;
      Array.prototype.forEach.call(section.querySelectorAll('[data-insp-control]'), function (field) {
        var id = field.getAttribute('data-insp-control');
        var keep = /add-a-connection|site-wide-connections|ad-platform-postbacks|measurement-id|funnel-pixel/.test(id);
        if (other && !keep) field.setAttribute('data-fo-other-kind', ''); else field.removeAttribute('data-fo-other-kind');
      });
      var note = section.querySelector('[data-fo-kind-note]');
      if (!note) { note = make('p', { 'class': 'form-help', 'data-fo-kind-note': '', role: 'status' }); section.insertBefore(note, section.firstChild); }
      var count = list().filter(function (c) { return tabOf(c) === tab; }).length;
      note.textContent = other ? (count ? 'Pick a ' + tab + ' connection above.' : 'No ' + tab + ' connection on this funnel yet. Add one with Add a connection (Web address tab).') : '';
      note.hidden = !other;
    });
  }
  var picker;
  function drawPicker() {
    var panel = entry('scr-connections');
    if (!panel) return;
    if (!picker) {
      picker = make('div', { 'class': 'form-group', 'data-fo-connection-pick': '' });
      var label = picker.appendChild(make('label', { 'class': 'form-label', 'for': 'fo-connection-pick' }, 'Connection'));
      label.id = 'fo-connection-pick-label';
      var select = picker.appendChild(make('select', { 'class': 'form-select', id: 'fo-connection-pick' }));
      select.addEventListener('change', function () { populateRow(select.value === '' ? null : Number(select.value)); });
      panel.insertBefore(picker, panel.firstChild);
      panel.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-insp-tab-btn]');
        if (!button || switching) return;
        var tab = button.getAttribute('data-insp-tab-btn');
        var shown = row !== null && list()[row] ? tabOf(list()[row]) : null;
        if (tab === shown) return markOtherKinds();
        var first = -1;
        list().some(function (c, i) { if (tabOf(c) === tab) { first = i; return true; } return false; });
        Promise.resolve().then(function () {
          if (first !== -1) { picker.querySelector('select').value = String(first); populateRow(first, tab); }
          else markOtherKinds();
        });
      });
    }
    var select = picker.querySelector('select');
    select.textContent = '';
    if (!list().length) select.appendChild(make('option', { value: '' }, area() ? 'No connections yet' : 'Loading…'));
    list().forEach(function (c, i) { select.appendChild(make('option', { value: String(i) }, c.name + ' · ' + tabOf(c))); });
    if (row !== null && row >= list().length) row = list().length ? 0 : null;
    if (row === null && list().length) row = 0;
    select.value = row === null ? '' : String(row);
  }
  var style = document.head.appendChild(make('style', { 'data-fo-quote-screens': '' }));
  style.textContent = '[data-fo-other-kind]{display:none!important}'
    + '.lg-qpanel[data-fo-hosting="scr-test-links"] [data-l12-flow] [data-l12-part="test-link"]{display:none}'
    + '[data-fo-connection-pick] select{max-width:100%}';
  inspector.on('populate', function () {
    if (rowing) return;
    // The host opened Funnel connections without a row: show the picked (or first) connection. (The host records the
    // open screen after its populate returns.)
    Promise.resolve().then(function () {
      if (current() !== 'scr-connections') return;
      whenArea(30000).then(function () {
        drawPicker();
        if (current() === 'scr-connections') populateRow(row);
      }, function () { drawPicker(); });
    });
  });

  // "Add a connection": the connector editor's own picker, then the preset of the caption.
  inspector.action('l11-add', function (ctx) {
    var caption = String(ctx.caption || '').trim();
    var id = ctx.controlId;
    whenArea(30000).then(function () {
      var add = document.querySelector('[data-l11-add]');
      if (!add) return say(id, 'The connector editor could not be found.');
      say(id, '');
      add.click();
      var choice = ADD[caption] && document.querySelector('[data-l11-choice="' + ADD[caption] + '"]');
      if (choice) choice.click();
    }, function (error) { say(id, error.message); });
  });

  // ---- Test links: the Flow tab's inputs (Mark, Force) plus Start fresh, for this funnel ----
  var testLink = null;
  inspector.readonly('test-link.url', function () { return testLink ? testLink.url : undefined; });
  var LINK = 'scr-test-links/content/';
  function input(id) { var r = control(LINK + id); return r && r.querySelector('input, select'); }
  function copyUrl(url, site, group) {
    var currentLink = testLink;
    function report(message) {
      if (testLink === currentLink) say(LINK + 'test-link', message, group);
    }
    function byHand() { report(flowMessage('copy')); }
    try {
      navigator.clipboard.writeText(url).then(function () {
        report(site ? 'Copied ' + site : 'Copied.');
      }, byHand);
    } catch (_) { byHand(); }
  }
  // R7-341: the field shows the first active site's link; every other site stands under it.
  function otherSites(links) {
    var row = control(LINK + 'test-link');
    if (!row) return;
    var first = testLink && testLink.links && testLink.links[0];
    row.toggleAttribute('data-has-link', !!(testLink && testLink.url));
    row.querySelector('.form-label').textContent = first && first.site || 'Test link';
    say(LINK + 'test-link', '');
    var list = row.querySelector('[data-fo-sites]');
    if (list) list.parentNode.removeChild(list);
    if (!links.length) return;
    list = make('div', { 'data-fo-sites': '' });
    links.forEach(function (link, index) {
      var label = make('label', { 'class': 'form-label' }, link.site), field = make('input', { 'class': 'form-input', type: 'url', readonly: '' });
      var copy = make('button', { type: 'button', 'class': 'btn btn-sm btn-secondary' }, 'Copy link');
      field.value = link.url;
      var group = make('div', { 'class': 'form-group' });
      copy.addEventListener('click', function () { copyUrl(link.url, link.site, group); });
      label.htmlFor = field.id = 'lg-test-site-' + index;
      group.appendChild(label);
      group.appendChild(field);
      group.appendChild(copy);
      list.appendChild(group);
    });
    row.appendChild(list);
  }
  var linkGeneration = 0;
  function clearLink() {
    linkGeneration++;
    testLink = null;
    inspector.readonly('test-link.url', function () { return undefined; });
    say(LINK + 'btns-6', '');
    otherSites([]);
  }
  var flowMark = function () { return document.querySelector('[data-l12-flow] [name="mark"]'); };
  var flowOffer = function () { return document.querySelector('[data-l12-flow] [name="force_offer"]'); };
  // Mark / Force / Start fresh: a change keeps the Flow tab's own input in step and clears the last link.
  function markChanged() {
    var mark = input('mark-as-a-test-visit'), mirror = flowMark();
    if (mark && mirror) mirror.checked = mark.checked;
    clearLink();
  }
  function forceChanged() {
    var offer = input('force-a-product-offer'), mirror = flowOffer();
    if (offer && mirror) mirror.value = offer.value;
    clearLink();
  }
  inspector.action('test-link-mark', markChanged);
  inspector.action('test-link-force', forceChanged);
  inspector.action('test-link-fresh', clearLink);
  // Brief step 33: the catalogue row lists the funnel's own offers — the Flow tab's list, kept to the product offers
  // this funnel's Checkouts and splits use (GET /dyn/l8/offers?quote=…; "Use the auction" stays first).
  var funnelOffers = null, funnelOffersRequested = false;
  function loadFunnelOffers() {
    if (funnelOffersRequested || typeof fetch !== 'function') return;
    funnelOffersRequested = true;
    fetch('/api/admin/leadgen/dyn/l8/offers?quote=' + encodeURIComponent(quote), { credentials: 'same-origin' }).then(function (response) {
      return response.ok ? response.json() : { items: [] };
    }).then(function (json) {
      funnelOffers = {};
      (json.items || []).forEach(function (item) { funnelOffers[item.id] = true; });
      offers();
    }, function () { funnelOffers = {}; offers(); });
  }
  function offers() {
    var select = input('force-a-product-offer'), source = flowOffer();
    if (!select) return;
    var keep = select.value;
    select.textContent = '';
    if (!source) { select.appendChild(make('option', { value: '' }, 'Use the auction')); return; }
    loadFunnelOffers();
    Array.prototype.forEach.call(source.options, function (option) {
      var own = !option.value || option.value === keep || (funnelOffers && funnelOffers[option.value]);
      if (own) select.appendChild(make('option', { value: option.value }, option.textContent));
    });
    select.value = keep || source.value || '';
  }
  var linkInputsReady = false;
  function prepareTestLinks() {
    if (linkInputsReady || !entry('scr-test-links')) return;
    var mark = input('mark-as-a-test-visit'), fresh = input('start-fresh-clear-saved-progress-answers-and-timers'), offer = input('force-a-product-offer');
    if (!mark || !offer) return;
    linkInputsReady = true;
    // As the Flow tab opens: Mark checked, Start fresh off, the auction chooses the offer.
    mark.checked = !flowMark() || flowMark().checked;
    if (fresh) fresh.checked = false;
    offers();
    var source = flowOffer();
    if (source && typeof MutationObserver === 'function') new MutationObserver(offers).observe(source, { childList: true });
    var all = input('treat-every-visit-as-a-test');
    if (all) all.addEventListener('change', clearLink);
    mark.addEventListener('change', markChanged);
    offer.addEventListener('change', forceChanged);
    if (fresh) fresh.addEventListener('change', clearLink);
  }
  ${SAVE_FETCH}
  ${FLOW_MESSAGE}
  inspector.action('test-link', function (ctx) {
    var id = ctx.controlId;
    if (['Copy', 'Copy link'].includes(String(ctx.caption).trim())) {
      if (!testLink) return say(id, 'Make a test link first.');
      var first = testLink.links && testLink.links[0];
      return copyUrl(testLink.url, first && first.site);
    }
    var mark = input('mark-as-a-test-visit'), fresh = input('start-fresh-clear-saved-progress-answers-and-timers'), offer = input('force-a-product-offer');
    var body = { quote: quote, mark: !!(mark && mark.checked) };
    if (offer && offer.value) body.force = offer.value;
    if (fresh && fresh.checked) body.fresh = true;
    clearLink();
    if (!body.mark && !body.fresh && !body.force) return say(id, flowMessage('empty'));
    var generation = linkGeneration;
    say(id, 'Making the test link…');
    function failed(status) {
      if (generation === linkGeneration) say(id, flowMessage('link', status, body.force));
    }
    Promise.resolve().then(function () {
      return saveFetch('/api/admin/leadgen/dyn/l8/test-link', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
      });
    }).then(function (response) {
      if (!response.ok) return failed(response.status);
      return response.json().then(function (link) {
        if (generation !== linkGeneration) return;
        if (!link || typeof link.url !== 'string' || !link.url ||
            (link.links && (!Array.isArray(link.links) || link.links.some(function (item) {
              return !item || typeof item.url !== 'string' || !item.url || typeof item.site !== 'string';
            })))) return failed();
        testLink = link;
        inspector.readonly('test-link.url', function () { return link.url; });
        otherSites((link.links || []).slice(1));
        say(id, flowMessage('valid', 200, link.warning));
      });
    }).catch(function () { failed(); });
  });

  // ---- FIX-X4: Funnel tools › Pop-ups › "If another pop-up is open" is a per-rule choice (rules.$row): a "Pop-up rule"
  // picker above it chooses the rule it shows and edits (the funnel's rules, GET /dyn/l7/settings), first rule first.
  // The picked rule is kept by its id: the table on this tab can remove a rule, and the others move up. ----
  var popupRule = null, popupRules = null;
  var OVERLAP = 'fn-popups/where-and-how-often/if-another-pop-up-is-open';
  function popupRuleSelect() {
    var row = control(OVERLAP);
    if (!row) return null;
    var holder = row.parentNode.querySelector('[data-x4-popup-rule]');
    if (holder) return holder.querySelector('select');
    holder = make('label', { 'class': 'form-label', 'data-x4-popup-rule': '' }, 'Pop-up rule');
    var select = make('select', { 'class': 'form-select', 'aria-label': 'Pop-up rule' });
    holder.appendChild(select);
    row.parentNode.insertBefore(holder, row);
    select.addEventListener('change', function () {
      popupRule = select.value === '' ? null : popupRules[Number(select.value)].id;
      openPopupRule();
    });
    return select;
  }
  function openPopupRule() {
    if (current() !== 'fn-popups') return;
    var picked = popupRule;
    inspector.populate('fn-popups', inspector.screens.record, { owner: 'screen', row: picked === null ? undefined : function (rules) {
      return rules.findIndex(function (rule) { return rule.id === picked; });
    } });
  }
  function loadPopupRules(again) {
    var select = popupRuleSelect();
    if (!select || (popupRules && !again) || typeof fetch !== 'function') return;
    if (!popupRules) popupRules = [];
    var id = editorRoot.getAttribute('data-quote-id');
    fetch('/api/admin/leadgen/dyn/l7/settings?quote=' + encodeURIComponent(id), { credentials: 'same-origin' }).then(function (res) {
      if (!res.ok && again) throw new Error(); // the list shown stays
      return res.ok ? res.json() : { rules: [] };
    }).then(function (body) {
      var names = {};
      (body.popups || []).forEach(function (item) { names[item.section_public_id] = item.name; });
      popupRules = body.rules || [];
      select.textContent = '';
      if (!popupRules.length) select.appendChild(make('option', { value: '' }, 'No pop-up rule in this funnel yet'));
      popupRules.forEach(function (rule, i) {
        select.appendChild(make('option', { value: String(i) }, 'Rule ' + (i + 1) + ' · ' + (names[rule.popup] || rule.popup)));
      });
      select.disabled = !popupRules.length;
      if (!popupRules.length) { popupRule = null; return; }
      var at = popupRules.findIndex(function (rule) { return rule.id === popupRule; });
      select.value = String(Math.max(at, 0));
      popupRule = popupRules[Math.max(at, 0)].id;
      openPopupRule();
    }, function () { if (!again) popupRules = null; });
  }
  document.addEventListener('lg:popup-rules-saved', function () { loadPopupRules(true); });
  var popupNav = document.querySelector('[data-insp-screens]');
  if (popupNav) popupNav.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-insp-screen="fn-popups"]');
    if (!button) return;
    // After the host opens the screen (its own listener), show the picked rule.
    Promise.resolve().then(function () { loadPopupRules(); if (popupRules && popupRules.length) openPopupRule(); });
  });

  // ---- Where the host sits: Connectors tab, Flow tab, or the Templates tab (theme screens) ----
  var host = document.querySelector('[data-insp-host]');
  var nav = host && host.querySelector('[data-insp-screens]');
  if (!host || !nav) return;
  var home = host.parentNode;
  var settingsSave = host.querySelector('[data-insp-host-save]');
  if (settingsSave) settingsSave.textContent = 'Save settings';
  var actions = document.querySelector('.lg-editor-head .builder-context');
  if (actions) {
    document.addEventListener('click', function (event) {
      if (!actions.contains(event.target) || event.target.closest('[data-goto-tab],.lg-publish-why-fix')) actions.open = false;
    });
    actions.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { actions.open = false; actions.querySelector('summary').focus(); }
    });
  }
  var verdict = document.querySelector('.builder-why');
  if (verdict) {
    document.addEventListener('click', function (event) {
      if (event.target.closest('.builder-why') !== verdict || event.target.closest('.lg-publish-why-fix')) verdict.open = false;
    });
    verdict.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { verdict.open = false; verdict.querySelector('summary').focus(); }
    });
  }
  function templateView(mode) {
    home.setAttribute('data-template-mode', mode);
    Array.prototype.forEach.call(home.querySelectorAll('[data-template-view]'), function (button) {
      button.setAttribute('aria-pressed', String(mode === button.getAttribute('data-template-view')));
    });
  }
  Array.prototype.forEach.call(home.querySelectorAll('[data-template-view]'), function (button) {
    button.addEventListener('click', function () { templateView(button.getAttribute('data-template-view')); });
  });
  function panelOf(tab) { return document.querySelector('.lg-qpanel[data-panel="' + tab + '"]'); }
  function activeTab() {
    var tabs = MINE.map(function (id) { return HOMES[id]; }).concat(['templates']);
    for (var i = 0; i < tabs.length; i++) {
      var panels = document.querySelectorAll('.lg-qpanel[data-panel="' + tabs[i] + '"]');
      for (var j = 0; j < panels.length; j++) if (panels[j].classList.contains('active')) return tabs[i];
    }
    return null;
  }
  function showButtons(tab) {
    var count = 0;
    Array.prototype.forEach.call(nav.querySelectorAll('[data-insp-screen]'), function (button) {
      var id = button.getAttribute('data-insp-screen');
      button.hidden = tab === 'templates' ? MINE.indexOf(id) !== -1 : HOMES[id] !== tab;
      if (!button.hidden) count++;
    });
    if (count === 1) nav.setAttribute('data-single-screen', '');
    else nav.removeAttribute('data-single-screen');
  }
  function place(tab) {
    var target = tab === 'templates' ? home : panelOf(tab);
    if (!target) return false;
    MINE.forEach(function (id) { var p = panelOf(HOMES[id]); if (p) p.removeAttribute('data-fo-hosting'); });
    if (BESIDE.indexOf(tab) !== -1) {
      // FIX-Z3: beside the panels, right after the Templates host panel (every other panel there is hidden, and the
      // Templates tab's own blocks stay first in document order for its scripts' lookups); the screen then moves the
      // tab's panel into the host.
      if (host.previousSibling !== home) home.parentNode.insertBefore(host, home.nextSibling);
    } else if (host.parentNode !== target) {
      if (target === home) target.appendChild(host);
      else target.insertBefore(host, target.firstChild);
    }
    showButtons(tab);
    return true;
  }
  function open(id) {
    if (current() === id) return;
    inspector.screens.open(id);
  }
  var syncing = false;
  function sync() {
    if (syncing) return;
    syncing = true;
    try {
      var tab = activeTab();
      // FIX-Z3: on any other tab the host goes back to Templates (hidden there), closing a screen it was showing,
      // so a panel moved beside one tab never shows on another.
      if (!tab || !place(tab)) tab = 'templates';
      if (tab === 'templates') {
        place('templates');
        if (MINE.indexOf(current()) !== -1) open(nav.querySelector('[data-insp-screen]:not([hidden])').getAttribute('data-insp-screen'));
        return;
      }
      // A tab holding two screens (Connectors: Funnel connections, Event plan) keeps the one already open there.
      var id = HOMES[current()] === tab ? current() : MINE.filter(function (screen) { return HOMES[screen] === tab; })[0];
      // Studio can mount Test links without the full Flow tab’s default Visits screen.
      if (id === 'fn-visits' && !entry(id) && entry('scr-test-links')) id = 'scr-test-links';
      panelOf(tab).setAttribute('data-fo-hosting', id);
      open(id);
      if (id === 'scr-test-links') prepareTestLinks();
      if (id === 'fn-popups') { loadPopupRules(); if (popupRules && popupRules.length) openPopupRule(); }
    } catch (error) {
      // A half-filled edit (+ New activity without its name) keeps its screen, so its tab stays open too, with the reason at the field.
      var back = error && error.name === 'InspectorSaveError' && document.querySelector('.lg-qtab[data-tab="' + (HOMES[current()] || 'templates') + '"]');
      if (!back) throw error;
      back.click();
      // It can stand under another part of that screen (Name, pressed from Settings), or below the fold.
      var reason = Array.prototype.filter.call(host.querySelectorAll('[data-insp-tab] *'), function (node) { return !node.children.length && node.textContent === error.message; })[0];
      var part = reason && reason.closest('[data-insp-tab]');
      if (part && part.hidden) reason.closest('[data-insp-entry]').querySelector('[data-insp-tab-btn="' + part.getAttribute('data-insp-tab') + '"]').click();
      if (reason) window.setTimeout(function () { reason.scrollIntoView({ block: 'center' }); }, 0);
    } finally { syncing = false; }
  }
  // Opening one of these screens from the switcher opens its tab (and the theme screens go back to Templates).
  nav.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-insp-screen]');
    if (!button) return;
    var id = button.getAttribute('data-insp-screen');
    var tab = HOMES[id] || 'templates';
    if (tab === 'templates') templateView('settings');
    if (activeTab() === tab) return;
    var tabButton = document.querySelector('.lg-qtab[data-tab="' + tab + '"]');
    if (tabButton) tabButton.click();
  }, true);
  // Bubble past the nav so the host has populated the selected Flow screen.
  // Switching within Flow does not change the panel class.
  host.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-insp-screen]');
    if (button && HOMES[button.getAttribute('data-insp-screen')] === 'dyn-flow') sync();
  });
  if (typeof MutationObserver === 'function') {
    var observer = new MutationObserver(function () { sync(); });
    MINE.map(function (id) { return HOMES[id]; }).concat(['templates']).forEach(function (tab) {
      Array.prototype.forEach.call(document.querySelectorAll('.lg-qpanel[data-panel="' + tab + '"]'), function (p) {
        observer.observe(p, { attributes: true, attributeFilter: ['class'] });
      });
    });
  }
  showButtons('templates');
  // ?screen=scr-connections / scr-test-links (the Studio's links) opens that screen's tab.
  var requested = window.location && window.location.search ? new URLSearchParams(window.location.search).get('screen') : null;
  Promise.resolve().then(function () {
    if (requested && !HOMES[requested]) templateView('settings');
    if (requested && HOMES[requested]) {
      var button = document.querySelector('.lg-qtab[data-tab="' + HOMES[requested] + '"]');
      if (button && activeTab() !== HOMES[requested]) button.click();
    }
    // A link to a screen of the Templates tab (?screen=part-defaults#tab=templates): that tab is shown a moment later, and
    // until then the Board's own screen must not take the place of the one asked for.
    if (requested && !HOMES[requested] && activeTab() !== 'templates' && /[#&]tab=templates(&|$)/.test(window.location.hash || '')) return;
    sync();
  });
}());
`;
