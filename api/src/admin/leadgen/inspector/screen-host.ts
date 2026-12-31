import { CHANGED_ELSEWHERE } from "../save-fetch";
import { SAVE_FETCH } from "../save-fetch";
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
export function renderScreenHost(ctx: InspectorContext, entryIds: readonly string[], options: { heading?: string; externalSave?: boolean; layoutGroups?: Readonly<Record<string, string>>; panels?: readonly string[] } = {}): string {
  const nav = Object.keys(options.layoutGroups ?? {}).reduce((html, id) =>
    html.replace(`data-insp-screen="${id}" aria-pressed="false">${escapeHtml(entryName(id))}<`, `data-insp-lead="${id}">${escapeHtml(entryName(id))} ›<`), renderScreenNav(entryIds));
  return `<div class="lg-insp-host" data-insp-host><div class="builder-head">
    ${options.heading ?? ""}${nav}
    ${options.externalSave ? "" : `<span class="builder-spacer"></span>${hostSave()}`}
  </div>${renderInspectorV2(ctx, { entries: options.panels ?? entryIds })}</div>`;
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
  // Progress has no button of its own here: it is opened beside the canvas (progress-panel.ts).
  if (nav.querySelector('[data-insp-lead="theme-progress"]')) screens.push('theme-progress');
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
  var running = 0;
  var themeSaveLabel = Array.isArray(window.__LG_THEME_FUNNELS__) && document.querySelector('[data-insp-save-label]');
  function paintSave() {
    if (!save) return;
    save.disabled = !(inspector.canSave && inspector.canSave());
    if (themeSaveLabel) save.textContent = save.disabled ? 'Save' : themeSaveLabel.textContent;
  }
  if (inspector.on) inspector.on('changes', paintSave);
  // The funnel editor: a refusal and 'Saved.' go with the next change of a setting; an unsure answer stays until the next press.
  var saidAt = null;
  function values() { try { return JSON.stringify(inspector.collectOwners().map(function (change) { return [change.owner, change.record]; })); } catch (error) { return ''; } }
  function changedSince() {
    if (saidAt === null || running || status.hidden || status.textContent.indexOf('Save not confirmed') !== -1) return;
    if (values() !== saidAt) { status.hidden = true; saidAt = null; }
  }
  if (inspector.on) inspector.on('changes', changedSince);
  // The look's settings say it in one line, never in the server's words.
  inspector.lookRefused = function (failure) {
    return failure.status === 422 && ['theme', 'funnel-theme', 'frame', 'quote-area:progress'].indexOf(failure.owner) !== -1;
  };
  inspector.hostSave = function () {
    if (status) status.hidden = true;
    var tab = document.querySelector('.lg-qtab.active'); // the funnel editor: its message belongs to this tab
    if (status && tab) status.setAttribute('data-said-on', tab.getAttribute('data-tab'));
    var above = tab && document.getElementById('lg-quote-ok'); // one Save, one 'Saved.'
    if (above) above.hidden = true;
    running++;
    return inspector.saveOwners().then(function (report) {
      running--;
      if (status) {
        // Typed while the save ran, or on its way with a later press: not covered by this answer.
        status.setAttribute('role', report.failed.length ? 'alert' : 'status');
        var connectors = document.querySelector('[data-l11-save]');
        var refusal = connectors && connectors.refusal;
        var refused = refusal ? report.failed.filter(function (failure) {
          return failure.owner === 'quote-area:connectors' && failure.message === refusal;
        }) : [];
        status.textContent = report.failed.length
          ? report.failed.filter(function (failure) { return refused.indexOf(failure) === -1; }).map(function (failure) {
              if (failure.owner === 'quote-area:flow' && failure.message === 'Choose a whole number from 1 to 365 days to remember progress.') {
                return 'Choose 1 to 365 whole days.';
              }
              if (failure.owner === 'theme') {
                if (failure.message === ${JSON.stringify(CHANGED_ELSEWHERE)}) return failure.message;
                return failure.status >= 400 && failure.status < 500 ? 'Not saved. Try again.' : 'Save not confirmed. Try again.';
              }
              if (tab && inspector.lookRefused(failure)) return 'Not saved. Try again.';
              return 'Could not save: ' + failure.message;
            }).filter(function (text, at, all) { return all.indexOf(text) === at; }).join(' ')
          : running ? 'Saving…'
          : inspector.canSave && inspector.canSave() ? 'Unsaved changes. Press Save to keep them.'
          : report.saved.length ? 'Saved.' : 'Nothing has been changed, so nothing was written.';
        if (refused.length) {
          var line = document.createElement('span');
          line.setAttribute('data-l11-refused', '');
          line.style.whiteSpace = 'pre-line'; // one line for each refused field
          line.textContent = (status.textContent ? ' ' : '') + refusal;
          status.appendChild(line);
          connectors.refusalMoved();
        }
        status.hidden = false;
        saidAt = tab && inspector.collectOwners ? values() : null;
      }
      paintSave();
      if (tab && report.saved.length && !report.failed.length && window.__lgShowStored) window.__lgShowStored();
      return report;
    }, function (error) { running--; throw error; });
  };
  // The Themes page. The funnel editor asks for its whole page (quotes-tabs/funnel.ts), the saved lead offer (ui-offers.ts) and product offer (product-offer-host.ts) for theirs.
  if (save && window.addEventListener) window.addEventListener('beforeunload', function (event) {
    if (!Array.isArray(window.__LG_THEME_FUNNELS__)) return;
    if (running || (inspector.canSave && inspector.canSave())) { event.preventDefault(); event.returnValue = ''; }
  });
  if (save) save.addEventListener('click', function () { inspector.hostSave(); });
  // The Connectors' own Save was pressed: its line stands there now, no longer here.
  document.addEventListener('click', function (event) {
    var line = status && status.querySelector && status.querySelector('[data-l11-refused]');
    var pressed = line && event.target.closest('[data-l11-save]');
    if (!pressed || pressed.fromAbove) return;
    line.remove();
    if (!status.textContent) status.hidden = true;
  });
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
// Each save reads the theme again and puts only the edited paths on it, so another window's changes stay.
export function savedThemeProviderScript(themeId: string): string {
  return `
(function () {
  var inspector = window.__LG_INSPECTOR__;
  if (!inspector || !inspector.records) return;
  var url = '/api/admin/leadgen/themes/' + encodeURIComponent(${JSON.stringify(themeId).replace(/</g, "\\u003c")});
  var loaded = null; // what this page shows, not always what is stored
  var presses = 0, pressedAt = 0, turn = 0, saveOwners = inspector.saveOwners, refused = Object.create(null); // path: the last press made before its refusal
  function own(object, key) { return object !== null && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key); }
  function at(record, path) { return path.split('.').reduce(function (node, key) { return own(node, key) ? node[key] : undefined; }, record); }
  function same(a, b, path) { return JSON.stringify(at(a, path)) === JSON.stringify(at(b, path)); }
  function put(record, path, source) {
    var keys = path.split('.'), last = keys.pop(), value = at(source, path);
    keys.forEach(function (key) { record = record[key] && typeof record[key] === 'object' ? record[key] : (record[key] = {}); });
    if (value === undefined) delete record[last]; else record[last] = value;
  }
  ${SAVE_FETCH}
  function request(send, options, tag) {
    return send(url, Object.assign({ credentials: 'same-origin', headers: Object.assign({ 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-Look-Version': '1' }, tag ? { 'If-Match': tag } : {}) }, options || {}))
      .then(function (reply) {
        return reply.text().then(function (text) {
          var body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
          // A refused save names its reasons per field; "Validation failed" alone tells a person nothing.
          var reasons = body && body.fields ? Object.keys(body.fields).map(function (key) { return body.fields[key]; }).join(' ') : '';
          if (reply.status === 404) reasons = 'This theme is gone: someone deleted it. Your changes are not saved.';
          if (!reply.ok) throw Object.assign(new Error(reasons || (body && body.error) || ('HTTP ' + reply.status)), { status: reply.status });
          if (!options && !(body && body.item)) throw new Error('The theme could not be read. Try again.');
          return { item: body && body.item ? body.item : null, tag: reply.headers && reply.headers.get('ETag') };
        });
      });
  }
  function read(send) {
    if (loaded) return loaded;
    return request(send).then(function (stored) { return loaded = stored.item; });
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
  function save(record, paths, retries) {
    // Emptying a group's last value reports its parents too. They are no change of their own: a parent goes only when nothing is left in it.
    var parents = paths.filter(function (path) { return paths.some(function (other) { return other.indexOf(path + '.') === 0; }); })
      .sort(function (a, b) { return b.length - a.length; });
    var changed = paths.filter(function (path) { return parents.indexOf(path) === -1; });
    function dropEmpty(target) {
      parents.forEach(function (path) { if (JSON.stringify(at(target, path)) === '{}') put(target, path, {}); });
    }
    var clash = new Error(${JSON.stringify(CHANGED_ELSEWHERE)});
    return request(saveFetch).then(function (stored) {
      if (changed.filter(function (path) {
        if (same(stored.item, record, path)) return false;
        if (!same(stored.item, loaded, path)) { put(loaded, path, stored.item); refused[path] = presses; }
        return refused[path] >= turn; // a press from before the refusal is no second one
      }).length) throw clash;
      // A retry may be reading back our own write after its reply was lost.
      if (changed.every(function (path) { return same(stored.item, record, path); })) {
        changed.forEach(function (path) { put(loaded, path, stored.item); });
        dropEmpty(loaded);
        return;
      }
      var next = JSON.parse(JSON.stringify(stored.item));
      changed.forEach(function (path) { if (!same(next, record, path)) put(next, path, record); });
      dropEmpty(next);
      return request(saveFetch, { method: 'PATCH', body: JSON.stringify(patchBody(next, stored.item, changed)) }, stored.tag).then(function (saved) {
        changed.forEach(function (path) { put(loaded, path, saved.item || next); });
        dropEmpty(loaded);
      }, function (error) {
        // Stored by someone else since the reading: read and compare again, up to 5 times.
        if (error.status === 412 && (retries || 0) < 5) return save(record, paths, (retries || 0) + 1);
        throw error.status === 412 ? clash : error;
      });
    });
  }
  inspector.saveOwners = function () {
    var press = Date.now() - pressedAt < 300 ? presses : ++presses; // a double press is one, however fast the refusal came
    pressedAt = Date.now();
    inspector.enqueue(function () { turn = press; });
    return saveOwners.apply(inspector, arguments);
  };
  inspector.records('theme', {
    label: 'Theme', why: 'Loading the theme…', read: function () { return read(fetch); },
    write: function (record, paths) {
      if (paths.length) return Promise.resolve(read(saveFetch)).then(function () {
        return fetch(url + '/funnels', { credentials: 'same-origin', headers: { 'Accept': 'application/json' } });
      }).then(function (reply) {
        if (!reply.ok) throw new Error('Not saved. Try again.');
        return reply.json();
      }).then(function (body) {
        var items = (body && body.items) || [];
        if (items.length < 2) return true;
        return window.__studio.messages.confirmStep({ title: 'Save shared theme?', body: 'These funnels will use the new settings.', items: items.map(function (item) { return item.funnel_name || item.public_id; }), cancel: 'Cancel', confirm: 'Save theme' });
      }).then(function (yes) {
        if (!yes) throw new Error('Not saved. The theme is unchanged.');
        return save(record, paths);
      });
    }
  });
}());`;
}
