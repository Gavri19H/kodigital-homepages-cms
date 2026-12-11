import { escapeHtml } from "../../templates/layout";
import { CATALOGUE } from "./catalogue.generated";
import { renderInspectorV2 } from "./engine";
import type { InspectorContext } from "./types";

// C2 screen hosts (ENGINE-EXT §2 C2): a page renders catalogue SCREEN entries with
// renderInspectorV2(ctx, { entries }) and opens one at a time. Screen entries bind
// other owners (theme, frame, quote-area:*, section), so the panel's primary record is
// an empty host record that no binding owns: every edit goes through records() providers
// and is written by saveOwners(), and an open with no edits writes nothing.
export const SCREEN_HOST_OWNER = "screen";

// INT-M19 gate fix: defined in the import-free leaf ./screen-entries (see there).
export { STUDIO_SCREEN_ENTRIES } from "./screen-entries";
import { STUDIO_OFFER_PAGE_LINKS } from "./screen-entries";
export const THEME_SCREEN_ENTRIES = [
  "theme-colours", "theme-fonts", "theme-header", "theme-progress", "theme-frame",
  "theme-templates", "theme-popups", "theme-charts", "theme-library", "part-defaults",
] as const;

function entryName(id: string): string {
  const entry = CATALOGUE.find(item => item.id === id);
  if (!entry || entry.kind !== "screen") throw new Error(`Not a catalogue screen entry: ${id}`);
  return entry.name;
}

/** The screen switcher: one button per entry, labelled with the catalogue entry's own name. */
export function renderScreenNav(entryIds: readonly string[], links = ""): string {
  const buttons = entryIds.map(id =>
    `<button type="button" class="btn btn-secondary btn-sm" data-insp-screen="${escapeHtml(id)}" aria-pressed="false">${escapeHtml(entryName(id))}</button>`,
  ).join("");
  return `<nav class="lg-insp-screens" data-insp-screens aria-label="Settings">${buttons}${links}</nav>`;
}

/**
 * FULL-FN (ruling C-27): the Studio's plain link per offer screen to its own CMS page. Each starts as that kind's list
 * page; a click opens the record of the funnels in view instead (offerPageLinksScript), with the new inspector on.
 */
export function renderOfferPageLinks(): string {
  const links = STUDIO_OFFER_PAGE_LINKS.map(link =>
    `<a class="btn btn-ghost btn-sm" href="${escapeHtml(link.list)}" data-offer-page-link="${escapeHtml(link.kind)}">${escapeHtml(entryName(link.entry))} ›</a>`,
  ).join("");
  return `<span class="lg-insp-page-links" data-offer-page-links>${links}</span>`;
}

// ES5. A click resolves the record of the funnels in view (the open funnel, or per C-9 the funnels that use the open
// section: widgets/r6/p17.ts offerViewIds) and opens its own page with ?inspector=2; with none it keeps the list link.
export function offerPageLinksScript(): string {
  return `
(function () {
  var links = document.querySelector('[data-offer-page-links]');
  var inspector = window.__LG_INSPECTOR__;
  if (!links || !inspector) return;
  function quoteOf() {
    var params = window.location && typeof URLSearchParams !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    var quote = params && params.get('quote_id');
    if (quote) return Promise.resolve(quote);
    var editor = document.getElementById('lg-section-editor');
    var section = editor && editor.getAttribute('data-section-public-id');
    if (!section) return Promise.resolve(null);
    return fetch('/api/admin/leadgen/sections/' + encodeURIComponent(section) + '/usage', { credentials: 'same-origin' })
      .then(function (res) { return res.ok ? res.json() : null; }).then(function (body) {
        var usage = body && body.usage || {};
        var row = (usage.variants || []).concat(usage.rules || []).filter(function (item) { return item && (item.quote_public_id || item.quote_id); })[0];
        return row ? String(row.quote_public_id || row.quote_id) : null;
      }, function () { return null; });
  }
  function target(kind, ids, quote) {
    var e = encodeURIComponent;
    if (kind === 'offer' && ids.offer) return '/admin/leadgen/offers/' + e(ids.offer) + '/edit?inspector=2';
    if (kind === 'auction' && ids.auction) return '/admin/leadgen/auction/' + e(ids.auction) + '/edit?inspector=2';
    if (kind === 'rules' && ids.auction) return '/admin/leadgen/auction/' + e(ids.auction) + '/edit?inspector=2&tab=rules&screen=scr-funnel-offer-rules';
    if (kind === 'productOffer' && ids.productOffer) return '/admin/leadgen/dyn/l8/offers/' + e(ids.productOffer) + '?inspector=2';
    if (kind === 'productSplit' && ids.productSplit) return '/admin/leadgen/dyn/l8/auctions/' + e(ids.productSplit) + '?inspector=2';
    if (kind === 'quote' && quote) return '/admin/leadgen/quotes/' + e(quote) + '/edit?inspector=2&screen=scr-build-path#tab=templates';
    return null;
  }
  links.addEventListener('click', function (event) {
    var link = event.target.closest('[data-offer-page-link]');
    if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    var kind = link.getAttribute('data-offer-page-link');
    var fallback = link.getAttribute('href');
    var ids = kind === 'quote' || !inspector.offerViewIds ? Promise.resolve({}) : inspector.offerViewIds().catch(function () { return {}; });
    Promise.all([ids, kind === 'quote' ? quoteOf() : null]).then(function (found) {
      var url = target(kind, found[0] || {}, found[1]) || fallback;
      link.setAttribute('href', url);
      window.location.assign(url);
    });
  });
}());`;
}

/** A standalone host page: switcher + the entries' panels + a Save that writes only changed owners. */
export function renderScreenHost(ctx: InspectorContext, entryIds: readonly string[]): string {
  return `<div class="lg-insp-host" data-insp-host>${renderScreenNav(entryIds)}`
    + renderInspectorV2(ctx, { entries: entryIds })
    // Z2: an off Save looks off, so it matches the pane's "Nothing has been changed, so Save is off".
    + `<style>[data-insp-host-save]:disabled{opacity:.45;cursor:not-allowed;box-shadow:none}</style>`
    + `<div class="lg-insp-host-save"><button type="button" class="btn btn-primary" data-insp-host-save disabled>Save</button>`
    + `<p data-insp-host-status role="status" hidden></p></div></div>`;
}

// ES5. Runs after the engine client and any records() providers the page registers.
// `inStudio`: the Studio opens a screen entry only while no part is selected.
export function screenHostScript(inStudio: boolean): string {
  return `
(function () {
  var inspector = window.__LG_INSPECTOR__;
  var nav = document.querySelector('[data-insp-screens]');
  if (!inspector || !inspector.populate || !nav) return;
  var hostRecord = {};
  var current = null;
  var buttons = Array.prototype.slice.call(nav.querySelectorAll('[data-insp-screen]'));
  var screens = buttons.map(function (button) { return button.getAttribute('data-insp-screen'); });
  function press(id) {
    buttons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-screen') === id));
    });
  }
  function open(id) {
    if (screens.indexOf(id) === -1) id = screens[0];
    // Populate first: when the outgoing part cannot be collected it throws and nothing switches.
    inspector.populate(id, hostRecord, { owner: '${SCREEN_HOST_OWNER}' });
    current = id;
    press(id);
    nav.hidden = false;
  }
  nav.addEventListener('click', function (event) {
    var button = event.target.closest('[data-insp-screen]');
    if (button) open(button.getAttribute('data-insp-screen'));
  });
  inspector.screens = { open: open, current: function () { return current; }, record: hostRecord };
  ${inStudio ? `
  // The Studio calls select(null) when the screen itself is selected (no part).
  var selectPart = inspector.select;
  inspector.select = function (node) {
    if (node) {
      current = null;
      press(null);
      nav.hidden = true;
      return selectPart(node);
    }
    // Same as the adapter's select: a part that could not be collected keeps its panel and
    // its save error (adapter.ts saveError) instead of throwing out of the Studio's selection.
    try { open(current || screens[0]); } catch (error) {
      if (!error || error.name !== 'InspectorSaveError') throw error;
    }
  };
  nav.hidden = true;
  // After the Studio boots: a page opened with no part selected shows the screen's settings.
  Promise.resolve().then(function () {
    var studio = inspector.studio;
    if (current === null && studio && typeof studio.selected === 'function' && !studio.selected()) open(screens[0]);
  });` : `
  var save = document.querySelector('[data-insp-host-save]');
  var status = document.querySelector('[data-insp-host-status]');
  function paintSave() { if (save) save.disabled = !(inspector.canSave && inspector.canSave()); }
  if (inspector.on) inspector.on('changes', paintSave);
  inspector.hostSave = function () {
    if (status) status.hidden = true;
    return inspector.saveOwners().then(function (report) {
      if (status) {
        status.textContent = report.failed.length
          ? report.failed.map(function (failure) { return 'Could not save: ' + failure.message; }).join(' ')
          : report.saved.length ? 'Saved.' : 'Nothing has been changed, so nothing was written.';
        status.hidden = false;
      }
      paintSave();
      return report;
    });
  };
  if (save) save.addEventListener('click', function () { inspector.hostSave(); });
  var requested = window.location && window.location.search && typeof URLSearchParams !== 'undefined'
    ? new URLSearchParams(window.location.search).get('screen') : null;
  open(requested);
  paintSave();`}
}());`;
}

// The Themes page edits the theme picked in its list, not a funnel's assigned theme.
// Registered after studioRecordsScript() so this "theme" provider wins on that page.
// PATCH shallow-merges each group (themes-handlers.ts validateThemeBody); send only the
// groups the edited paths touch, with explicit nulls for fields the edit removed.
export function savedThemeProviderScript(themeId: string): string {
  return `
(function () {
  var inspector = window.__LG_INSPECTOR__;
  if (!inspector || !inspector.records) return;
  var url = '/api/admin/leadgen/themes/' + encodeURIComponent(${JSON.stringify(themeId).replace(/</g, "\\u003c")});
  var loaded = null;
  function own(object, key) { return object !== null && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key); }
  function request(options) {
    return fetch(url, Object.assign({ credentials: 'same-origin', headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' } }, options || {}))
      .then(function (reply) {
        return reply.text().then(function (text) {
          var body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
          if (!reply.ok) throw new Error((body && body.error) || ('HTTP ' + reply.status));
          return body;
        });
      });
  }
  function read() {
    if (loaded) return loaded;
    return request().then(function (body) { loaded = body && body.item ? body.item : null; return loaded; });
  }
  function patchBody(record, before, paths) {
    var body = {};
    paths.forEach(function (path) {
      var key = path.split('.')[0];
      if (key === 'id' || own(body, key)) return;
      if (!own(record, key)) { body[key] = key === 'dyn' ? {} : null; return; }
      body[key] = JSON.parse(JSON.stringify(record[key]));
      if (before && before[key] && typeof before[key] === 'object' && body[key] && typeof body[key] === 'object') {
        Object.keys(before[key]).forEach(function (field) { if (!own(body[key], field)) body[key][field] = null; });
      }
    });
    return body;
  }
  inspector.records('theme', {
    label: 'Theme', why: 'Loading the theme…', read: read,
    write: function (record, paths) {
      if (!paths.length) return;
      return Promise.resolve(read()).then(function (before) {
        return request({ method: 'PATCH', body: JSON.stringify(patchBody(record, before, paths)) });
      }).then(function (body) { loaded = body && body.item ? body.item : loaded; });
    }
  });
}());`;
}
