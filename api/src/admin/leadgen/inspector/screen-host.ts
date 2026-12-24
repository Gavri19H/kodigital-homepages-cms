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
import { STUDIO_OFFER_PAGE_LINKS, STUDIO_SCREEN_LINKS } from "./screen-entries";
export const THEME_SCREEN_ENTRIES = [
  "theme-colours", "theme-fonts", "theme-header", "theme-progress", "theme-frame",
  "theme-templates", "theme-popups", "theme-charts", "theme-library", "part-defaults",
] as const;

function entryName(id: string): string {
  const entry = CATALOGUE.find(item => item.id === id);
  if (!entry || entry.kind !== "screen") throw new Error(`Not a catalogue screen entry: ${id}`);
  const names: Record<string, string> = {
    "existing-funnels": "Usage & locks", "scr-answer-offer-map": "Answer mapping", "scr-lead-offers-split": "Offers & traffic",
    "fn-routing": "Routing", "fn-library": "Library", "fn-preview": "Preview settings", "fn-add-part": "Part settings",
    "scr-build-path": "Build checklist", "scr-offers-list": "Offers", "scr-lead-offer": "Lead offer",
    "scr-traffic-split": "Auction", "scr-funnel-offer-rules": "Offer rules", "scr-product-offer": "Product offer",
    "scr-product-offer-split": "Product split",
  };
  return names[id] ?? entry.name.replace(/^Theme · /, "");
}

function screenButton(id: string): string {
  return `<button type="button" class="btn btn-secondary btn-sm" data-insp-screen="${escapeHtml(id)}" aria-pressed="false">${escapeHtml(entryName(id))}</button>`;
}

export function renderStudioTools(): string {
  return ["fn-add-part", "fn-library", "fn-preview"].map(screenButton).join("");
}

function funnelRow(icon: string, label: string, attrs: string): string {
  return `<button type="button" data-funnel-row ${attrs} aria-pressed="false">
    <span aria-hidden="true">${icon}</span><span data-funnel-label>${escapeHtml(label)}</span></button>`;
}

function localRow(id: string, icon: string): string {
  return funnelRow(icon, entryName(id), `data-insp-screen="${id}"`);
}

export function renderScreenNav(entryIds: readonly string[], links = "", themeHref = "/admin/leadgen/themes"): string {
  if (links) {
    const connections = STUDIO_SCREEN_LINKS.map(link => funnelRow(
      { "scr-connections": "⇄", "scr-event-plan": "▦", "scr-test-links": "↗" }[link.id],
      entryName(link.id), `data-fo-screen-link="${link.id}" data-panel-tab="${link.tab}"`,
    )).join("");
    return `<nav class="studio-funnel" data-insp-screens aria-label="Funnel">
      <details data-studio-theme><summary><span aria-hidden="true">◐</span>Theme <span data-theme-name>· Funnel theme</span></summary>
        ${funnelRow("◐", "Manage themes", `data-panel-url="${escapeHtml(themeHref)}"`)}
      </details>
      <details><summary><span aria-hidden="true">→</span>Flow and screens</summary>
        ${localRow("screen-settings", "▣")}${localRow("section-settings", "▤")}
        ${localRow("fn-routing", "⑂")}${localRow("existing-funnels", "◎")}
      </details>
      <details><summary><span aria-hidden="true">$</span>Offers and checkout</summary>
        ${localRow("scr-answer-offer-map", "⇆")}${localRow("scr-lead-offers-split", "⑂")}${links}
      </details>
      <details data-studio-connections><summary><span aria-hidden="true">⇄</span>Connections and events</summary>${connections}</details>
    </nav>`;
  }
  return `<nav class="lg-insp-screens" data-insp-screens aria-label="Settings">${entryIds.map(screenButton).join("")}</nav>`;
}

export function renderOfferPageLinks(): string {
  const icons = { offersList: "☷", offer: "▤", auction: "$", rules: "⑂", productOffer: "□", productSplit: "◫", quote: "✓" };
  return STUDIO_OFFER_PAGE_LINKS.map(link => funnelRow(icons[link.kind], entryName(link.entry),
    `data-offer-page-link="${link.kind}" data-panel-url="${escapeHtml(link.list)}"`)).join("");
}

export function hostSave(): string {
  return `<div class="lg-insp-host-save"><p data-insp-host-status role="status" hidden></p>
    <button type="button" class="btn btn-primary" data-insp-host-save disabled>Save</button>
  </div>`;
}

/** Standalone hosts share a single Save. Themes puts it in the page header above the preview. */
export function renderScreenHost(ctx: InspectorContext, entryIds: readonly string[], options: { heading?: string; externalSave?: boolean } = {}): string {
  return `<div class="lg-insp-host" data-insp-host><div class="builder-head">
    ${options.heading ?? ""}${renderScreenNav(entryIds)}
    ${options.externalSave ? "" : `<span class="builder-spacer"></span>${hostSave()}`}
  </div>${renderInspectorV2(ctx, { entries: entryIds })}</div>`;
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
  ${inStudio ? `// Keep Screen settings first, even though the tools precede it in the header.
  var tools = document.querySelector('[data-studio-tools]');
  if (tools) {
    buttons = buttons.concat(Array.prototype.slice.call(tools.querySelectorAll('[data-insp-screen]')));
    tools.addEventListener('click', switchScreen);
  }` : ""}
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
  function switchScreen(event) {
    var button = event.target.closest('[data-insp-screen]');
    if (!button) return;
    var selected = button.getAttribute('data-insp-screen');
    var studio = inspector.studio;
    var part = studio && studio.selected && studio.selected();
    if (selected === 'scr-answer-offer-map') inspector.mappingQuestion = part && part.question_id;
    if (part && studio.select) studio.select(null);
    open(selected);
  }
  nav.addEventListener('click', switchScreen);
  inspector.screens = { open: open, current: function () { return current; }, record: hostRecord };
  ${inStudio ? `
  // The Studio calls select(null) when the screen itself is selected (no part).
  var selectPart = inspector.select;
  inspector.select = function (node) {
    if (node) {
      current = null;
      press(null);
      nav.hidden = !nav.closest || !nav.closest('.studio-cell-library');
      return selectPart(node);
    }
    // Same as the adapter's select: a part that could not be collected keeps its panel and
    // its save error (adapter.ts saveError) instead of throwing out of the Studio's selection.
    try { open(current || screens[0]); } catch (error) {
      if (!error || error.name !== 'InspectorSaveError') throw error;
    }
  };
  nav.hidden = !nav.closest || !nav.closest('.studio-cell-library');
  // After the Studio boots: a page opened with no part selected shows the screen's settings.
  Promise.resolve().then(function () {
    var studio = inspector.studio;
    if (current === null && studio && typeof studio.selected === 'function' && !studio.selected()) open(screens[0]);
  });` : `
  document.addEventListener('click', function (event) {
    var menu = document.querySelector('.builder-head .builder-menu[open]');
    if (menu && (!menu.contains(event.target) || event.target.closest('#tm-new-theme'))) menu.open = false;
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    var menu = document.querySelector('.builder-head .builder-menu[open]');
    if (menu) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  var save = document.querySelector('[data-insp-host-save]');
  var status = document.querySelector('[data-insp-host-status]');
  var saving = null;
  function paintSave() { if (save) save.disabled = !!saving || !(inspector.canSave && inspector.canSave()); }
  if (inspector.on) inspector.on('changes', paintSave);
  inspector.hostSave = function () {
    if (saving) return saving;
    var saves = inspector.lookSaves;
    if (status) {
      status.hidden = !saves;
      if (saves) status.textContent = 'Saving…';
    }
    var result = inspector.saveOwners().then(function (report) {
      if (status) {
        status.textContent = report.failed.length
          ? report.failed.map(function (failure) {
              return saves && (failure.message === saves.unconfirmed || failure.message === saves.missed || failure.partly)
                ? failure.message : 'Could not save: ' + failure.message;
            }).join(' ')
          : report.saved.length ? 'Saved.' : 'Nothing has been changed, so nothing was written.';
        status.hidden = !!(saves && !report.failed.length && inspector.canSave());
        if (status.hidden) status.textContent = '';
      }
      return report;
    }).finally(function () {
      saving = null;
      paintSave();
    });
    if (saves) { saving = result; paintSave(); }
    return result;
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
  var loaded = null, seen = null, turn = Promise.resolve();
  function own(object, key) { return object !== null && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key); }
  function at(theme, path) { return path.split('.').reduce(function (node, key) { return own(node, key) ? node[key] : undefined; }, theme); }
  function request(options) {
    var init = Object.assign({ credentials: 'same-origin', headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' } }, options || {});
    var saves = inspector.lookSaves;
    return (saves ? saves.fetch(url, init) : fetch(url, init)).then(function (reply) {
      return reply.text().then(function (text) {
        var body = null;
        try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
        // A refused save names its reasons per field; "Validation failed" alone tells a person nothing.
        var reasons = body && body.fields ? Object.keys(body.fields).map(function (key) { return body.fields[key]; }).join(' ') : '';
        if (!reply.ok) throw new Error(reasons || (body && body.error) || ('HTTP ' + reply.status));
        return body;
      });
    });
  }
  // seen: the theme as this page last read or saved it.
  function keep(body, otherwise) {
    loaded = body && body.item ? body.item : otherwise;
    seen = JSON.stringify(loaded);
  }
  function read() {
    if (loaded) return loaded;
    return request().then(function (body) { keep(body, null); return loaded; });
  }
  // The theme as it is stored now, with only the settings edited here.
  function edited(record, before, paths) {
    var fresh = JSON.parse(JSON.stringify(before || {}));
    paths.forEach(function (path) {
      var keys = path.split('.'), from = record, to = fresh, i = 0;
      while (i < keys.length - 1 && from && typeof from[keys[i]] === 'object' && from[keys[i]] && !Array.isArray(from[keys[i]])
        && own(to, keys[i]) && to[keys[i]] && typeof to[keys[i]] === 'object') { from = from[keys[i]]; to = to[keys[i]]; i++; }
      if (own(from, keys[i])) { to[keys[i]] = JSON.parse(JSON.stringify(from[keys[i]])); } else { delete to[keys[i]]; }
    });
    return fresh;
  }
  function patchBody(record, before, paths) {
    var body = {};
    paths.forEach(function (path) {
      var key = path.split('.')[0];
      if (key === 'id' || own(body, key)) return;
      // dyn itself can't be null: emptied, each of its groups is.
      body[key] = own(record, key) ? JSON.parse(JSON.stringify(record[key])) : key === 'dyn' ? {} : null;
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
      record = JSON.parse(JSON.stringify(record));
      // One save at a time, each on the theme as it is stored now: another window may have saved other settings since.
      turn = turn.catch(function () {}).then(function () { return request(); }).then(function (body) {
        var before = body && body.item ? body.item : null, opened = JSON.parse(seen);
        // The same setting changed elsewhere: said once. A second Save knowingly keeps the value of this window.
        var clash = paths.some(function (path) {
          var now = JSON.stringify(at(before, path));
          return now !== JSON.stringify(at(opened, path)) && now !== JSON.stringify(at(record, path));
        });
        if (before) seen = JSON.stringify(before);
        if (clash) throw new Error('Someone else changed this setting. Save again to use yours.');
        return request({ method: 'PATCH', body: JSON.stringify(patchBody(edited(record, before, paths), before, paths)) });
      }).then(function (body) { keep(body, loaded); });
      return turn;
    }
  });
}());`;
}
