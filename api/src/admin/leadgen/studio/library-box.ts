import { embedFn } from "../embed-fn";
import type { StudioModule } from "../inspector/types";

export interface LibraryRow {
  public_id: string;
  section_name: string;
  activity: string;
  vertical: string;
  display_mode?: string | null;
}

export type LibraryKind = "page" | "popup";

export function isPopupRow(row: LibraryRow): boolean {
  return row.display_mode === "popup";
}

function groupRows(items: readonly LibraryRow[], isPopup: typeof isPopupRow): Record<LibraryKind, LibraryRow[]> {
  var groups: Record<LibraryKind, LibraryRow[]> = { page: [], popup: [] };
  items.forEach(function (row) {
    groups[isPopup(row) ? "popup" : "page"].push(row);
  });
  return groups;
}

export function splitByKind(items: readonly LibraryRow[]): Record<LibraryKind, LibraryRow[]> {
  return groupRows(items, isPopupRow);
}

function libraryText(value: string): string {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// The same search runs in the inline Studio script. Pass the normalizer so
// the browser function has no references to names from the server bundle.
function matchingRows(items: readonly LibraryRow[], query: string, vertical: string, fold: typeof libraryText): LibraryRow[] {
  var term = fold(query);
  var chosen = fold(vertical);
  return items.filter(function (row) {
    return (!chosen || chosen === "all" || fold(row.vertical) === chosen) &&
      [row.section_name, row.activity, row.vertical].some(function (value) {
        return fold(value).indexOf(term) !== -1;
      });
  });
}

export function filterLibrary(items: readonly LibraryRow[], query: string, vertical: string): LibraryRow[] {
  return matchingRows(items, query, vertical, libraryText);
}

export const module: StudioModule = {
  key: "library-box",
  region: "left",
  html: ctx => `<section data-library-box${ctx.quoteId ? ` data-library-quote="${Number(ctx.quoteId)}"` : ""} hidden>
    <label for="lg-library-search">Search sections</label>
    <input type="search" class="form-input" id="lg-library-search" placeholder="Name, activity or vertical">
    <fieldset class="studio-library-verticals"><legend>Vertical</legend><div data-library-verticals></div></fieldset>
    <fieldset><legend>Kind</legend>
      <div data-library-kinds>
        <button type="button" class="studio-chip" data-library-kind="page" aria-pressed="true">Page sections</button>
        <button type="button" class="studio-chip" data-library-kind="popup" aria-pressed="false">Pop-up sections</button>
      </div>
    </fieldset>
    <p role="status" data-library-status></p>
    <button type="button" data-library-refresh hidden>Refresh sections</button>
    <div data-library-page-group>
      <label data-library-location hidden>Current screen <select class="form-input" data-library-screen></select></label>
      <h3>Sections</h3>
      <div data-library-gaps aria-label="Place screen" hidden></div>
      <ul data-library-sections></ul>
      <fieldset class="studio-library-modes"><legend>Add it as</legend>
        <div data-library-modes>
          <button type="button" class="studio-chip" data-library-mode="copy" aria-pressed="true">A copy for this funnel</button>
          <button type="button" class="studio-chip" data-library-mode="shared" aria-pressed="false">The same section (changes reach every funnel)</button>
        </div>
      </fieldset>
    </div>
    <div data-library-popup-group hidden>
      <h3>Pop-up sections (their own group)</h3>
      <ul data-library-popups></ul>
    </div>
  </section>`,
  css: `[data-library-box] fieldset{border:0;padding:0;margin:8px 0;min-width:0}
    [data-library-box] fieldset>div{display:flex;flex-wrap:wrap;gap:4px}
    [data-library-box] fieldset [aria-pressed="true"]{background:var(--c-primary);color:#fff}
    [data-library-box] ul{list-style:none;margin:0;padding:0}
    [data-library-sections] button,[data-library-popup]{width:100%;max-width:100%;box-sizing:border-box;white-space:normal;font:inherit;text-align:start;overflow-wrap:anywhere;padding:6px 8px;margin-block:2px;border:1px solid var(--c-border);border-radius:5px;background:var(--c-surface)}
    a[data-library-popup]{display:block;box-sizing:border-box}
    [data-library-sections] button[draggable="true"]{cursor:grab}
    [data-library-box] li small{display:block}
    [data-library-gaps] div{padding:5px;border-block-start:2px dashed var(--c-border)}
    [data-library-gaps] [data-library-over]{border-color:var(--c-primary);background:var(--c-surface)}`,
  script: `window.__LG_INSPECTOR__.module('library-box', { mount: function (root, studio) {
    var box = root.querySelector('[data-library-box]');
    var tab = document.getElementById('lg-add-library-tab');
    var panel = document.getElementById('lg-add-library-panel');
    if (!box || !panel || !tab) return;
    panel.appendChild(box);
    box.hidden = false;
    var libraryText = ${embedFn(libraryText)};
    var filterRows = ${embedFn(matchingRows)};
    var isPopupRow = ${embedFn(isPopupRow)};
    var splitRows = ${embedFn(groupRows)};
    var api = '/api/admin/leadgen';
    var editor = document.getElementById('lg-section-editor');
    var quote = box.getAttribute('data-library-quote') || (editor && editor.getAttribute('data-lg-quote-id'));
    if (!quote && window.location && window.location.search) quote = new URLSearchParams(window.location.search).get('quote_id');
    var search = box.querySelector('#lg-library-search');
    var verticals = box.querySelector('[data-library-verticals]');
    var kinds = box.querySelectorAll('[data-library-kind]');
    var pageGroup = box.querySelector('[data-library-page-group]');
    var popupGroup = box.querySelector('[data-library-popup-group]');
    var list = box.querySelector('[data-library-sections]');
    var popupList = box.querySelector('[data-library-popups]');
    var screenChoice = box.querySelector('[data-library-location]');
    var screen = box.querySelector('[data-library-screen]');
    var status = box.querySelector('[data-library-status]');
    var refresh = box.querySelector('[data-library-refresh]');
    var gaps = box.querySelector('[data-library-gaps]');
    var modes = box.querySelectorAll('[data-library-mode]');
    var addAs = 'copy';
    var copiesForRetry = Object.create(null);
    var kind = 'page', rows = splitRows([], isPopupRow);
    var sectionRefs = Object.create(null), structure, targets = [];
    var vertical = 'All', loaded = false, busy = false, dragged = null;
    var reloadPending = false;

    function request(path, options) {
      return fetch(api + path, options).then(function (response) {
        return response.json().then(function (body) {
          if (response.ok) return body;
          var first = body.fields && Object.keys(body.fields)[0];
          throw new Error((first && body.fields[first]) || body.error || 'Could not complete the request.');
        });
      });
    }
    function readSections(quoteInfo) {
      var items = [];
      // Same library eligibility as the board (ui-quotes.ts:1001,1027).
      var allowed = quoteInfo && quoteInfo.verticals_json || [];
      var path = '/sections?page_size=100' + (quoteInfo ? '&status=active&activity=' + encodeURIComponent(quoteInfo.activity) : '');
      sectionRefs = Object.create(null);
      function next(page) {
        return request(path + '&page=' + page).then(function (body) {
          body.items.forEach(function (row) {
            sectionRefs[row.id] = row.public_id;
            if (allowed.length && allowed.indexOf(row.vertical) === -1) return;
            items.push({ public_id: row.public_id, section_name: row.section_name, activity: row.activity,
              vertical: row.vertical, display_mode: row.display_mode });
          });
          return body.paging.has_next ? next(page + 1) : items;
        });
      }
      return next(1);
    }
    function pageHas(page, id) {
      return page && page.slots.some(function (slot) {
        return slot.candidates.some(function (candidate) { return candidate.section_id === id; });
      });
    }
    function pageLabel(page, index) { return page.name || 'Screen ' + (index + 1); }
    function findTargets() {
      var id = studio.state().public_id;
      targets = [];
      if (structure && id) structure.funnels.forEach(function (funnel) {
        if (!funnel.active_variant_public_id) return;
        if (pageHas(structure.shared_page, id)) targets.push({ funnel: funnel, after: 0, label: 'Shared first page' });
        funnel.active_variant_pages.forEach(function (page, index) {
          if (pageHas(page, id)) targets.push({ funnel: funnel, after: index + 1, label: pageLabel(page, index) });
        });
      });
      screenChoice.hidden = targets.length < 2;
      screen.textContent = '';
      if (targets.length > 1) {
        var prompt = document.createElement('option');
        prompt.value = '';
        prompt.textContent = 'Choose a screen';
        screen.appendChild(prompt);
        targets.forEach(function (target, index) {
          var option = document.createElement('option');
          option.value = String(index);
          option.textContent = target.funnel.funnel_name + ' · ' + target.label;
          screen.appendChild(option);
        });
        screen.value = '';
      }
    }
    function currentTarget() {
      if (kind !== 'page') return null;
      return targets.length === 1 ? targets[0] : targets[screen.value];
    }
    function popupChoice(row) {
      var pick = document.createElement(quote ? 'a' : 'button');
      pick.setAttribute('data-library-popup', row.public_id);
      pick.setAttribute('draggable', 'false');
      if (quote) {
        pick.setAttribute('href', '/admin/leadgen/quotes/' + encodeURIComponent(quote) +
          '/edit?popup=' + encodeURIComponent(row.public_id) + '#tab=dyn-popups');
        pick.setAttribute('target', '_blank');
        pick.setAttribute('rel', 'noopener');
      } else {
        pick.type = 'button';
        pick.addEventListener('click', function () {
          status.textContent = 'Open this section from a funnel to add a pop-up.';
        });
      }
      return pick;
    }
    function drawSections() {
      list.textContent = '';
      popupList.textContent = '';
      screen.disabled = busy;
      Array.prototype.forEach.call(modes, function (chip) { chip.disabled = busy; });
      Array.prototype.forEach.call(kinds, function (chip) { chip.disabled = busy; });
      var target = currentTarget();
      var popup = kind === 'popup';
      var activeList = popup ? popupList : list;
      var matches = filterRows(rows[kind], search.value, vertical, libraryText);
      matches.forEach(function (row) {
        var item = document.createElement('li');
        var pick;
        var note = '';
        if (popup) {
          pick = popupChoice(row);
          note = 'opens as a pop-up';
        } else {
          pick = document.createElement('button');
          pick.type = 'button';
          pick.setAttribute('data-library-section', row.public_id);
          pick.disabled = !target || busy;
          pick.setAttribute('draggable', String(!pick.disabled));
          if (!quote) note = 'Open this section from a funnel to add screens.';
          else if (target && (pageHas(structure.shared_page, row.public_id) ||
            target.funnel.active_variant_pages.some(function (page) { return pageHas(page, row.public_id); }))) note = 'in this funnel';
        }
        pick.title = row.section_name;
        if (!popup) pick.setAttribute('aria-keyshortcuts', 'ArrowDown');
        pick.textContent = row.section_name;
        if (note) {
          var detail = document.createElement('small');
          detail.textContent = note;
          pick.appendChild(detail);
        }
        item.appendChild(pick);
        activeList.appendChild(item);
      });
      if (!matches.length) status.textContent = 'No sections found.';
      else if (!popup && quote && !targets.length) status.textContent = 'Open a section on a funnel screen to add screens.';
    }
    function drawVerticals() {
      var values = ['All'];
      var seen = new Set(['all']);
      rows.page.concat(rows.popup).forEach(function (row) {
        var key = libraryText(row.vertical);
        if (key && !seen.has(key)) { seen.add(key); values.push(row.vertical); }
      });
      if (!seen.has(libraryText(vertical))) vertical = 'All';
      verticals.textContent = '';
      values.forEach(function (value) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'studio-chip';
        chip.textContent = value;
        chip.setAttribute('data-library-vertical', value);
        chip.setAttribute('aria-pressed', String(libraryText(value) === libraryText(vertical)));
        verticals.appendChild(chip);
      });
    }
    function load() {
      if (busy || loaded) return;
      busy = true;
      refresh.hidden = true;
      status.textContent = 'Loading sections…';
      var tree = quote ? request('/quotes/' + encodeURIComponent(quote) + '/structure') : Promise.resolve(null);
      tree.then(function (body) {
        structure = body;
        return readSections(body && body.quote);
      }).then(function (items) {
        if (!finishRequest()) return;
        rows = splitRows(items, isPopupRow);
        findTargets();
        drawVerticals();
        loaded = true;
        status.textContent = '';
        drawSections();
      }).catch(function (error) {
        if (!finishRequest()) return;
        status.textContent = error.message || 'Could not load sections.';
        refresh.hidden = false;
      });
    }
    // A save can arrive during a paginated read or a screen placement. Only
    // publish the results when no newer save is waiting for a fresh list.
    function finishRequest() {
      busy = false;
      if (!reloadPending) return true;
      reloadPending = false;
      load();
      return false;
    }
    if (studio.on) studio.on('saved', function () {
      var reload = loaded || !panel.hidden;
      loaded = false;
      rows = splitRows([], isPopupRow);
      list.textContent = '';
      popupList.textContent = '';
      endDrag();
      if (busy) reloadPending = true;
      else if (reload) load();
    });
    function filter() {
      if (!loaded || busy) return;
      status.textContent = '';
      drawSections();
    }
    search.addEventListener('input', filter);
    screen.addEventListener('change', filter);
    Array.prototype.forEach.call(kinds, function (chip) {
      chip.addEventListener('click', function () {
        kind = chip.getAttribute('data-library-kind');
        Array.prototype.forEach.call(kinds, function (item) { item.setAttribute('aria-pressed', String(item === chip)); });
        pageGroup.hidden = kind !== 'page';
        popupGroup.hidden = kind !== 'popup';
        endDrag();
        filter();
      });
    });
    verticals.addEventListener('click', function (event) {
      var chip = event.target.closest('[data-library-vertical]');
      if (!chip) return;
      vertical = chip.getAttribute('data-library-vertical');
      Array.prototype.forEach.call(verticals.children, function (item) {
        item.setAttribute('aria-pressed', String(item === chip));
      });
      filter();
    });
    tab.addEventListener('click', load);
    refresh.addEventListener('click', load);
    Array.prototype.forEach.call(modes, function (chip) {
      chip.addEventListener('click', function () {
        if (busy) return;
        addAs = chip.getAttribute('data-library-mode');
        Array.prototype.forEach.call(modes, function (item) { item.setAttribute('aria-pressed', String(item === chip)); });
      });
    });

    // quotes-tabs/funnel.ts:5460 slotToPut. Rules and allocations carry numeric
    // IDs, while each fixed candidate already carries its public section ID.
    function sectionRef(id) { return sectionRefs[id] || String(id); }
    function slotToPut(slot) {
      if (slot.kind === 'fixed' && slot.candidates.length === 1) return { kind: 'fixed', section_id: slot.candidates[0].section_id };
      if (slot.kind === 'ab') return { kind: 'ab', allocations: slot.allocations.map(function (item) {
        return { section_id: sectionRef(item.section_id), bp: item.bp };
      }) };
      if (slot.kind === 'ruled') {
        var rules = slot.rules;
        var out = { kind: 'ruled', cases: rules.cases.map(function (item) {
          return { conditions: item.conditions, section_id: sectionRef(item.section_id) };
        }) };
        if (rules.default_section_id != null) out.default_section_id = sectionRef(rules.default_section_id);
        return out;
      }
      throw new Error('This screen contains a slot that could not be read.');
    }
    // The board's If-Match is boardPagesTag (quotes-handlers.ts:3926).
    function pagesTag(pages) {
      var version = pages.map(function (page) {
        return [page.page_id, page.name, page.slots.map(function (slot) { return [slot.slot_id, slot.slot_revision]; })];
      });
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(version))).then(function (bytes) {
        return '"' + Array.from(new Uint8Array(bytes), function (n) { return n.toString(16).padStart(2, '0'); }).join('') + '"';
      });
    }
    function sharedSectionId(id) {
      return request('/sections/' + encodeURIComponent(id) + '/usage', { cache: 'no-store' }).then(function (body) {
        if (!loaded) return null;
        var count = body.live_funnels;
        if (!Number.isSafeInteger(count) || count < 0) throw new Error('Could not check where this section is used.');
        if (count > 0) {
          var notice = 'Used in ' + count + (count === 1 ? ' live funnel.' : ' live funnels.');
          status.textContent = notice;
          if (!window.confirm(notice + ' Add the same section to this funnel?')) return null;
        }
        return id;
      });
    }
    function pageListed(id) {
      return rows.page.some(function (row) { return row.public_id === id; });
    }
    function copySectionId(id, key, stored, variantId) {
      // The duplicate and placement are separate requests. Reuse a saved copy
      // after refreshing a stale plan, including when its PUT reply was lost.
      var previous = copiesForRetry[key];
      if (previous) {
        if (stored.some(function (page) { return pageHas(page, previous.public_id); })) {
          delete copiesForRetry[key];
          status.textContent = 'Screen added.';
          return Promise.resolve(null);
        }
        if (pageListed(previous.public_id)) return Promise.resolve(previous.public_id);
        delete copiesForRetry[key];
        throw new Error('The saved copy is no longer available as a page section. Refresh sections.');
      }
      return request('/sections/' + encodeURIComponent(id) + '/duplicate', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ into_variant: variantId })
      }).then(function (copy) {
        if (typeof copy.public_id !== 'string' || !copy.public_id || copy.public_id === id) {
          throw new Error('Could not identify the copied section.');
        }
        if (isPopupRow(copy)) {
          throw new Error('The copy “' + copy.section_name + '” was saved as a pop-up. Refresh sections to find it in Pop-up sections.');
        }
        var row = { public_id: copy.public_id, section_name: copy.section_name, activity: copy.activity, vertical: copy.vertical };
        copiesForRetry[key] = row;
        sectionRefs[copy.id] = copy.public_id;
        rows.page.unshift(row);
        return copy.public_id;
      });
    }
    function addScreen(id, target, index) {
      if (!loaded || busy || !target || !pageListed(id)) return;
      busy = true;
      drawSections();
      status.textContent = 'Adding screen…';
      var funnel = target.funnel;
      var stored = funnel.active_variant_pages;
      var copyKey = addAs === 'copy' ? funnel.active_variant_public_id + '/' + id : null;
      var tag, pages;
      Promise.resolve().then(function () {
        pages = stored.map(function (page, i) {
          var item = { slots: page.slots.map(slotToPut) };
          if (page.name !== null) item.name = page.name;
          if (i >= index) item.page_id = page.page_id;
          return item;
        });
        return pagesTag(stored);
      }).then(function (version) {
        if (!loaded) return null;
        tag = version;
        return copyKey ? copySectionId(id, copyKey, stored, funnel.active_variant_public_id) : sharedSectionId(id);
      }).then(function (sectionId) {
        if (!loaded || !sectionId) return null;
        // preparePages inherits an omitted name by position. Only the new screen starts unnamed.
        pages.splice(index, 0, { name: '', slots: [{ kind: 'fixed', section_id: sectionId }] });
        return request('/variants/' + encodeURIComponent(funnel.active_variant_public_id), {
          method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'If-Match': tag },
          body: JSON.stringify({ pages: pages })
        });
      }).then(function (body) {
        if (body && copyKey) delete copiesForRetry[copyKey];
        if (!finishRequest()) return;
        if (body) {
          funnel.active_variant_pages = body.pages;
          findTargets();
        }
        drawSections();
        if (body) status.textContent = 'Screen added.';
      }).catch(function (error) {
        if (!finishRequest()) return;
        loaded = false;
        targets = [];
        drawSections();
        status.textContent = error.message || 'Could not add the screen.';
        var saved = copyKey && copiesForRetry[copyKey];
        if (saved) status.textContent += ' The copy “' + saved.section_name + '” is saved. Refresh sections to retry.';
        refresh.hidden = false;
      });
    }
    list.addEventListener('click', function (event) {
      var button = event.target.closest('[data-library-section]');
      var target = currentTarget();
      if (button && !button.disabled && target) addScreen(button.getAttribute('data-library-section'), target, target.after);
    });
    box.addEventListener('keydown', function (event) {
      if (event.altKey || event.ctrlKey || event.metaKey || busy) return;
      if (event.key === '/' && !event.target.closest('input,textarea,select,[contenteditable]')) {
        event.preventDefault();
        search.focus();
        return;
      }
      if (event.target === search && (event.key === 'Enter' || event.key === 'ArrowDown')) {
        event.preventDefault();
        var first = (kind === 'page' ? list : popupList).querySelector('button:not(:disabled),a');
        if (first) first.focus();
        return;
      }
      var pick = event.target.closest('[data-library-section]');
      var gap = event.target.closest('[data-library-gap]');
      if (pick && event.key === 'ArrowDown' && currentTarget()) {
        event.preventDefault();
        showPlaces(pick.getAttribute('data-library-section'), currentTarget(), true);
        gaps.firstChild.focus();
      } else if (gap) {
        var move = event.key === 'ArrowDown' ? gap.nextElementSibling : event.key === 'ArrowUp' ? gap.previousElementSibling : null;
        if (move) { event.preventDefault(); move.focus(); }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          var source = list.querySelector('[data-library-section="' + dragged + '"]');
          endDrag();
          if (source) source.focus();
        }
      }
    });
    gaps.addEventListener('click', function (event) {
      var gap = event.target.closest('button[data-library-gap]');
      if (!gap || !dragged) return;
      var id = dragged;
      endDrag();
      addScreen(id, currentTarget(), Number(gap.getAttribute('data-library-gap')));
    });
    list.addEventListener('dragstart', function (event) {
      var button = event.target.closest('[data-library-section]');
      var target = currentTarget();
      if (!loaded || busy || !button || button.disabled || !target || !event.dataTransfer) return;
      var id = button.getAttribute('data-library-section');
      if (!pageListed(id)) return;
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData('text/plain', 'section:' + id);
      showPlaces(id, target, false);
    });
    function showPlaces(id, target, keyboard) {
      dragged = id;
      var pages = target.funnel.active_variant_pages;
      gaps.textContent = '';
      for (var i = 0; i <= pages.length; i++) {
        var gap = document.createElement(keyboard ? 'button' : 'div');
        if (keyboard) { gap.type = 'button'; gap.className = 'studio-chip'; }
        gap.setAttribute('data-library-gap', String(i));
        gap.textContent = i ? 'After ' + pageLabel(pages[i - 1], i - 1) : pages.length ? 'Before ' + pageLabel(pages[0], 0) : 'First screen';
        gaps.appendChild(gap);
      }
      gaps.hidden = false;
    }
    function endDrag() { dragged = null; gaps.hidden = true; gaps.textContent = ''; }
    list.addEventListener('dragend', endDrag);
    gaps.addEventListener('dragover', function (event) {
      var gap = event.target.closest('[data-library-gap]');
      if (dragged && gap) { event.preventDefault(); gap.setAttribute('data-library-over', ''); }
    });
    gaps.addEventListener('dragleave', function (event) {
      var gap = event.target.closest('[data-library-gap]');
      if (gap) gap.removeAttribute('data-library-over');
    });
    gaps.addEventListener('drop', function (event) {
      var gap = event.target.closest('[data-library-gap]');
      if (!gap || !dragged) return;
      event.preventDefault();
      var id = dragged;
      endDrag();
      addScreen(id, currentTarget(), Number(gap.getAttribute('data-library-gap')));
    });
  }});`,
};
