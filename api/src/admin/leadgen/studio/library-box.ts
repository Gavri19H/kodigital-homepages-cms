import type { StudioModule } from "../inspector/types";

export interface LibraryRow {
  public_id: string;
  section_name: string;
  activity: string;
  vertical: string;
  display_mode?: "popup";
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
    <label data-library-location hidden>Current screen <select class="form-input" data-library-screen></select></label>
    <h3>Sections</h3>
    <p role="status" data-library-status></p>
    <button type="button" data-library-refresh hidden>Refresh sections</button>
    <div data-library-gaps aria-label="Place screen" hidden></div>
    <ul data-library-sections></ul>
  </section>`,
  css: `.studio-library-verticals{border:0;padding:0;margin:8px 0}
    [data-library-verticals]{display:flex;flex-wrap:wrap;gap:4px}
    [data-library-verticals] [aria-pressed="true"]{background:var(--c-primary);color:#fff}
    [data-library-sections]{list-style:none;margin:0;padding:0}
    [data-library-sections] button{width:100%;font:inherit;text-align:start;overflow-wrap:anywhere;padding:6px 8px;margin-block:2px;border:1px solid var(--c-border);border-radius:5px;background:var(--c-surface)}
    [data-library-sections] button[draggable="true"]{cursor:grab}
    [data-library-sections] small{display:block}
    [data-library-gaps] div{padding:5px;border-block-start:2px dashed var(--c-border)}
    [data-library-gaps] [data-library-over]{border-color:var(--c-primary);background:var(--c-surface)}`,
  script: `window.__LG_INSPECTOR__.module('library-box', { mount: function (root, studio) {
    var box = root.querySelector('[data-library-box]');
    var tab = document.getElementById('lg-add-library-tab');
    var panel = document.getElementById('lg-add-library-panel');
    if (!box || !panel || !tab) return;
    panel.appendChild(box);
    box.hidden = false;
    var libraryText = ${libraryText.toString()};
    var filterRows = ${matchingRows.toString()};
    var api = '/api/admin/leadgen';
    var editor = document.getElementById('lg-section-editor');
    var quote = box.getAttribute('data-library-quote') || (editor && editor.getAttribute('data-lg-quote-id'));
    if (!quote && window.location && window.location.search) quote = new URLSearchParams(window.location.search).get('quote_id');
    var search = box.querySelector('#lg-library-search');
    var verticals = box.querySelector('[data-library-verticals]');
    var list = box.querySelector('[data-library-sections]');
    var screenChoice = box.querySelector('[data-library-location]');
    var screen = box.querySelector('[data-library-screen]');
    var status = box.querySelector('[data-library-status]');
    var refresh = box.querySelector('[data-library-refresh]');
    var gaps = box.querySelector('[data-library-gaps]');
    var rows = [], sectionRefs = Object.create(null), structure, targets = [];
    var vertical = 'All', loaded = false, busy = false, dragged = null;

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
            if (row.display_mode === 'popup' || (allowed.length && allowed.indexOf(row.vertical) === -1)) return;
            items.push({ public_id: row.public_id, section_name: row.section_name, activity: row.activity, vertical: row.vertical });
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
      return targets.length === 1 ? targets[0] : targets[screen.value];
    }
    function drawSections() {
      list.textContent = '';
      var target = currentTarget();
      var matches = filterRows(rows, search.value, vertical, libraryText);
      matches.forEach(function (row) {
        var item = document.createElement('li');
        var button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('data-library-section', row.public_id);
        button.disabled = !target || busy;
        button.setAttribute('draggable', String(!button.disabled));
        button.textContent = row.section_name;
        var note = '';
        if (!quote) note = 'Open this section from a funnel to add screens.';
        else if (target && (pageHas(structure.shared_page, row.public_id) ||
          target.funnel.active_variant_pages.some(function (page) { return pageHas(page, row.public_id); }))) note = 'in this funnel';
        if (note) {
          var detail = document.createElement('small');
          detail.textContent = note;
          button.appendChild(detail);
        }
        item.appendChild(button);
        list.appendChild(item);
      });
      if (!matches.length) status.textContent = 'No sections found.';
      else if (quote && !targets.length) status.textContent = 'Open a section on a funnel screen to add screens.';
    }
    function drawVerticals() {
      var values = ['All'];
      var seen = new Set(['all']);
      rows.forEach(function (row) {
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
        rows = items;
        findTargets();
        drawVerticals();
        loaded = true;
        busy = false;
        status.textContent = '';
        drawSections();
      }).catch(function (error) {
        busy = false;
        status.textContent = error.message || 'Could not load sections.';
        refresh.hidden = false;
      });
    }
    function filter() {
      if (!loaded || busy) return;
      status.textContent = '';
      drawSections();
    }
    search.addEventListener('input', filter);
    screen.addEventListener('change', filter);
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
    function addScreen(id, target, index) {
      if (!loaded || busy || !target) return;
      busy = true;
      drawSections();
      status.textContent = 'Adding screen…';
      var funnel = target.funnel;
      var stored = funnel.active_variant_pages;
      Promise.resolve().then(function () {
        var pages = stored.map(function (page, i) {
          var item = { name: page.name, slots: page.slots.map(slotToPut) };
          if (i >= index) item.page_id = page.page_id;
          return item;
        });
        pages.splice(index, 0, { name: null, slots: [{ kind: 'fixed', section_id: id }] });
        return pagesTag(stored).then(function (tag) {
          return request('/variants/' + encodeURIComponent(funnel.active_variant_public_id), {
            method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'If-Match': tag },
            body: JSON.stringify({ pages: pages })
          });
        });
      }).then(function (body) {
        funnel.active_variant_pages = body.pages;
        findTargets();
        busy = false;
        drawSections();
        status.textContent = 'Screen added.';
      }).catch(function (error) {
        busy = false;
        loaded = false;
        targets = [];
        drawSections();
        status.textContent = error.message || 'Could not add the screen.';
        refresh.hidden = false;
      });
    }
    list.addEventListener('click', function (event) {
      var button = event.target.closest('[data-library-section]');
      var target = currentTarget();
      if (button && !button.disabled && target) addScreen(button.getAttribute('data-library-section'), target, target.after);
    });
    list.addEventListener('dragstart', function (event) {
      var button = event.target.closest('[data-library-section]');
      var target = currentTarget();
      if (!button || button.disabled || !target || !event.dataTransfer) return;
      dragged = button.getAttribute('data-library-section');
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData('text/plain', 'section:' + dragged);
      var pages = target.funnel.active_variant_pages;
      gaps.textContent = '';
      for (var i = 0; i <= pages.length; i++) {
        var gap = document.createElement('div');
        gap.setAttribute('data-library-gap', String(i));
        gap.textContent = i ? 'After ' + pageLabel(pages[i - 1], i - 1) : pages.length ? 'Before ' + pageLabel(pages[0], 0) : 'First screen';
        gaps.appendChild(gap);
      }
      gaps.hidden = false;
    });
    function endDrag() { dragged = null; gaps.hidden = true; }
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
