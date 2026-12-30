// The Sections list page's shared code (FULL-FO, conductor ruling C-28): the placement dialog ("Copy into a funnel"),
// its funnel choices, the list's analytics hydrator and its row actions (Duplicate, Delete, Archive, Reactivate,
// Usage). The Sections list page (ui-sections.ts) serves them with the defaults below, byte for byte what it served
// before they moved here. The Section Studio's "Section library" screen (fn-library, inspector/studio-library.ts)
// serves the same code with its own options: it listens inside its panel and redraws its list instead of reloading
// the page. Strict ES5 (layout.ts constraint) and escapeHtml-escaped, as before.
import { escapeHtml } from "../templates/layout";

export interface SectionListScriptOptions {
  /** The element whose clicks run the row actions (an expression). */
  listen?: string;
  /** The statement run after a row action succeeds (inside its callback; `el` is the clicked trigger). */
  done?: string;
  /** Statements run at the end of the script, inside its scope (e.g. to hand `fillRow` to another script). */
  expose?: string;
}
const LIST_PAGE: Required<SectionListScriptOptions> = { listen: "document", done: "window.location.reload();", expose: "" };

export interface SectionPlacementScriptOptions {
  /** The statements run when the dialog closes after a section was added. */
  completed?: string;
}
const PLACEMENT_PAGE: Required<SectionPlacementScriptOptions> = { completed: "window.location.reload(); return;" };

export const SECTION_LIST_STYLES = `
.lg-section-filters{align-items:center;flex-wrap:wrap;max-width:100%}
.lg-section-filters select{width:auto;max-width:100%}
.lg-section-used{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.lg-section-used .btn{border-radius:999px}
.lg-section-placement{margin:auto;width:min(30rem,calc(100% - 32px));max-height:calc(100% - 32px);overflow:auto;color:var(--c-text)}
.lg-section-placement::backdrop{background:rgba(0,0,0,.35)}
.lg-section-placement h2{margin:0 0 4px}
.lg-section-placement-name{margin:0 0 16px;color:var(--c-muted)}
.lg-section-placement-modes{min-width:0;border:0;padding:0;margin:0 0 16px}
.lg-section-placement-modes .btn{margin:0 0 6px;justify-content:flex-start;text-align:left}
.lg-section-placement-modes .btn:has(:checked){background:var(--c-primary-light);border-color:var(--c-primary)}
.lg-section-placement-modes input{accent-color:var(--c-primary);flex:none}
.lg-section-placement-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:16px}
.lg-section-placement-actions .btn:disabled{opacity:.55;cursor:default}
#lg-section-place-error{white-space:pre-line}
`;

export interface PlacementFunnelChoice {
  quote_id: string;
  quote_name: string;
  funnel_id: string;
  funnel_name: string;
}

export async function placementFunnelChoices(db: D1Database): Promise<PlacementFunnelChoice[] | null> {
  try {
    const result = await db.prepare(
      `SELECT q.public_id AS quote_id, q.quote_name, f.public_id AS funnel_id, f.funnel_name
         FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id = q.id
        ORDER BY q.updated_at DESC, q.id DESC, f.id ASC`,
    ).all<PlacementFunnelChoice>();
    return result.results ?? [];
  } catch {
    return null;
  }
}

export function renderSectionPlacementDialog(funnels: PlacementFunnelChoice[] | null): string {
  const groups = new Map<string, { name: string; options: string[] }>();
  for (const funnel of funnels ?? []) {
    let group = groups.get(funnel.quote_id);
    if (!group) {
      group = { name: funnel.quote_name, options: [] };
      groups.set(funnel.quote_id, group);
    }
    group.options.push(`<option value="${escapeHtml(funnel.funnel_id)}">${escapeHtml(funnel.funnel_name)}</option>`);
  }
  const options = Array.from(groups, ([id, group]) =>
    `<optgroup label="${escapeHtml(group.name)}" data-quote-id="${escapeHtml(id)}">${group.options.join("")}</optgroup>`,
  ).join("");
  return `
<dialog id="lg-section-place" class="card lg-section-placement" aria-labelledby="lg-section-place-title" aria-describedby="lg-section-place-name">
  <h2 id="lg-section-place-title" class="card-title" tabindex="-1" autofocus>Copy into a funnel</h2>
  <p id="lg-section-place-name" class="lg-section-placement-name"></p>
  <form>
    <div id="lg-section-place-choices">
      <div class="form-group">
        <label class="form-label" for="lg-section-place-funnel">Funnel</label>
        <select id="lg-section-place-funnel" class="form-select" required disabled${funnels === null ? " data-load-failed" : ""}>
          <option value="">Choose a funnel</option>${options}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="lg-section-place-page">Put it</label>
        <select id="lg-section-place-page" class="form-select" required disabled></select>
      </div>
      <fieldset id="lg-section-place-mode" class="lg-section-placement-modes">
        <legend class="form-label">Add it as</legend>
        <label class="btn btn-secondary"><input type="radio" name="placement-mode" value="copy" checked> A copy for this funnel</label>
        <label class="btn btn-secondary"><input type="radio" name="placement-mode" value="same"> The same section (changes reach every funnel)</label>
      </fieldset>
    </div>
    <p id="lg-section-place-status" role="status"></p>
    <p id="lg-section-place-error" class="form-error" role="alert" hidden></p>
    <div class="lg-section-placement-actions">
      <button id="lg-section-place-retry" type="button" class="btn btn-secondary" hidden>Try again</button>
      <button id="lg-section-place-cancel" type="button" class="btn btn-secondary">Cancel</button>
      <button id="lg-section-place-add" type="submit" class="btn btn-primary" disabled>Add</button>
    </div>
  </form>
</dialog>`;
}

// The questions of the older editor, in the order of the script: first the row actions, then the placement.
export const OLDER_SECTION_ASKS = [
  `'Delete \\u201c' + deleteName + '\\u201d for good? Its answers and its look are gone and nobody can bring them back. A section that a funnel uses is not deleted.'`,
  `'Archive this Section? It can be reactivated later from this list.'`,
  `'Reactivate this Section?'`,
  `'This funnel is live on ' + sites.join(', ') + '. Add anyway?'`,
];

// The list-page analytics hydrator + row actions (strict ES5).
export function sectionListScript(options: SectionListScriptOptions = {}): string {
  const o = { ...LIST_PAGE, ...options };
  return `
(function () {
  function fmtInt(v) { var n = Number(v); if (!isFinite(n)) { n = 0; } return String(Math.round(n)); }
  function fmtPct(v) { var n = Number(v); if (!isFinite(n)) { n = 0; } return (n * 100).toFixed(2) + '%'; }
  var FORMATS = { views: fmtInt, continue_rate: fmtPct, validation_error_rate: fmtPct };

  function clearChildren(el) { while (el.firstChild) { el.removeChild(el.firstChild); } }

  function fillRow(table, row) {
    var id = row.getAttribute('data-entity-id');
    if (!id) { return; }
    var prefix = table.getAttribute('data-analytics-url-prefix') || '';
    var from = table.getAttribute('data-analytics-from') || '';
    var to = table.getAttribute('data-analytics-to') || '';
    var url = prefix + encodeURIComponent(id) + '/analytics?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to);
    fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, body: j }; });
    }).then(function (res) {
      var cells = row.querySelectorAll('td[data-metric]');
      var i, key, has, metrics;
      metrics = (res.ok && res.body && res.body.analytics) ? res.body.analytics : {};
      for (i = 0; i < cells.length; i++) {
        key = cells[i].getAttribute('data-metric');
        has = metrics[key] !== undefined && metrics[key] !== null;
        clearChildren(cells[i]);
        cells[i].appendChild(document.createTextNode(has ? (FORMATS[key] || fmtInt)(metrics[key]) : '\\u2014'));
      }
    }).catch(function () {
      var cells = row.querySelectorAll('td[data-metric]');
      var i;
      for (i = 0; i < cells.length; i++) { clearChildren(cells[i]); cells[i].appendChild(document.createTextNode('\\u2014')); }
    });
  }

  var tables = document.querySelectorAll('table[data-lg-analytics]');
  var t, rows, j;
  for (t = 0; t < tables.length; t++) {
    rows = tables[t].querySelectorAll('tbody tr[data-entity-id]');
    for (j = 0; j < rows.length; j++) { fillRow(tables[t], rows[j]); }
  }

  // row actions: archive/reactivate (confirm + response.ok-checked PATCH/
  // DELETE), usage (inline expandable panel — R4a E3-S1, replaces alert()),
  // duplicate + delete (Round-4 A-2 kebab rollout, row R4-02/R4-38).
  ${o.listen}.addEventListener('click', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) { return; }
    var dupId = el.getAttribute('data-section-duplicate');
    if (dupId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      fetch('/api/admin/leadgen/sections/' + encodeURIComponent(dupId) + '/duplicate', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({})
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
      }).then(function (res) {
        if (!res.ok) { window.alert((res.body && res.body.error) || 'Duplicate failed'); return; }
        ${o.done}
      }).catch(function () { window.alert('Duplicate request failed'); });
      return;
    }
    var deleteId = el.getAttribute('data-section-delete');
    if (deleteId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      var deleteName = el.getAttribute('data-entity-name') || 'this section';
      return window.__studio.messages.confirmStep({ title: 'Delete “' + deleteName + '”?', body: 'Its answers and look are gone for good.', confirm: 'Delete', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        fetch('/api/admin/leadgen/sections/' + encodeURIComponent(deleteId), {
          method: 'DELETE', credentials: 'same-origin', headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(15000)
        }).then(function (r) {
          return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
        }).then(function (res) {
          if (!res.ok) { window.alert((res.body && res.body.error) || ('Delete failed (' + res.status + ')')); return; }
          ${o.done}
        }).catch(function () { window.alert('No answer from the server. Reload the list to see whether \\u201c' + deleteName + '\\u201d is still there.'); });
        return;
      });
    }
    var archiveId = el.getAttribute('data-section-archive');
    if (archiveId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      return window.__studio.messages.confirmStep({ title: 'Archive this section?', body: 'You can reactivate it later.', confirm: 'Archive', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        // Fix-round correction: DELETE now HARD-deletes an unreferenced section
        // (P1c commit 3943892/4bc4600) — Archive must use the SEPARATE,
        // unconditional PATCH {status} leg (matching Reactivate just below and
        // the quotes/auctions kebabs) so this button's own confirm text
        // ("can be reactivated later") stays true instead of silently
        // performing an irreversible delete.
        fetch('/api/admin/leadgen/sections/' + encodeURIComponent(archiveId), {
          method: 'PATCH', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ status: 'archived' })
        }).then(function (r) {
          return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
        }).then(function (res) {
          // R4a E3-NEW-9: check response.ok — a failure shows an error, no
          // silent redirect (previously this .then() had no ok-check at all).
          if (!res.ok) { window.alert((res.body && res.body.error) || 'Archive failed'); return; }
          ${o.done}
        }).catch(function () { window.alert('Archive request failed'); });
        return;
      });
    }
    // R4a E3-NEW-9: reactivate — the server already supports flipping
    // status back to 'active' via the general PATCH (patchSectionHandler);
    // this is the ONLY new client action, no new server work needed.
    var reactivateId = el.getAttribute('data-section-reactivate');
    if (reactivateId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      return window.__studio.messages.confirmStep({ title: 'Reactivate this section?', body: '', confirm: 'Reactivate', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        fetch('/api/admin/leadgen/sections/' + encodeURIComponent(reactivateId), {
          method: 'PATCH', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ status: 'active' })
        }).then(function (r) {
          return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok, body: j }; });
        }).then(function (res) {
          if (!res.ok) { window.alert((res.body && res.body.error) || 'Reactivate failed'); return; }
          ${o.done}
        }).catch(function () { window.alert('Reactivate request failed'); });
        return;
      });
    }
    var usageId = el.getAttribute('data-section-usage');
    if (usageId) {
      if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
      var panelRow = document.querySelector('[data-section-usage-row="' + usageId + '"]');
      if (!panelRow) { return; }
      var wasHidden = panelRow.hidden;
      // toggle: a second click on the SAME row collapses it again.
      panelRow.hidden = !wasHidden;
      el.setAttribute('aria-expanded', wasHidden ? 'true' : 'false');
      if (!wasHidden) { return; }
      var panel = panelRow.querySelector('[data-section-usage-panel]');
      if (!panel || panel.getAttribute('data-loaded') === 'true') { return; }
      panel.appendChild(document.createTextNode('Loading usage\\u2026'));
      fetch('/api/admin/leadgen/sections/' + encodeURIComponent(usageId) + '/usage', {
        credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function (r) { return r.json(); }).then(function (body) {
        // Fix-round (P1c commit 3943892 sectionUsageHandler shape): usage
        // carries TWO independent, non-cascading references — variants
        // (a funnel variant orders this section) AND rules (a funnel rule's
        // target_section_id points at it, e.g. show_section/skip_section,
        // WITHOUT the section ever being placed in a variant's order) — the
        // SAME two legs deleteSectionHandler's guard checks, so Usage must
        // show both or an operator sees "not used" here while Delete still
        // 409s. Empty-state fires only when BOTH are empty.
        //
        // Rework M2 (§4.3-1 "shared first page"): body.usage.variants can ALSO
        // carry quote-owned SHARED-PAGE rows (readSectionUsageRows,
        // sections-handlers.ts) — a Section placed on a Quote's shared page
        // directly rather than any one funnel variant's own order. Those rows
        // have no funnel_public_id (there is no single owning funnel), so
        // they are split out here into their own list instead of rendering a
        // misleading "Funnel › Variant ?" line.
        var variants = (body && body.usage && body.usage.variants) ? body.usage.variants : [];
        var rules = (body && body.usage && body.usage.rules) ? body.usage.rules : [];
        clearChildren(panel);
        panel.setAttribute('data-loaded', 'true');
        if (variants.length === 0 && rules.length === 0) {
          panel.appendChild(document.createTextNode('Not used by any funnel variant, shared page, or rule.'));
          return;
        }
        var i, v, r, li;
        var sharedPages = [];
        var inSettings = [];
        var funnelVariants = [];
        for (i = 0; i < variants.length; i++) {
          // No funnel and no position: only the quote's settings name the section, such as a rule that opens it as a pop-up.
          if (variants[i] && !variants[i].funnel_public_id && variants[i].position === null) { inSettings.push(variants[i]); }
          else if (variants[i] && !variants[i].funnel_public_id) { sharedPages.push(variants[i]); }
          else { funnelVariants.push(variants[i]); }
        }
        if (sharedPages.length > 0) {
          var shead = document.createElement('p');
          shead.appendChild(document.createTextNode('Used by ' + sharedPages.length + ' shared first page(s):'));
          panel.appendChild(shead);
          var slist = document.createElement('ul');
          for (i = 0; i < sharedPages.length; i++) {
            v = sharedPages[i];
            li = document.createElement('li');
            li.appendChild(document.createTextNode((v.quote_name || 'Quote') + ' \\u203A shared first page'));
            slist.appendChild(li);
          }
          panel.appendChild(slist);
        }
        if (inSettings.length > 0) {
          var qhead = document.createElement('p');
          qhead.appendChild(document.createTextNode('Used by ' + inSettings.length + (body.popup ? ' quote(s) as a pop-up:' : ' quote(s) in their settings:')));
          panel.appendChild(qhead);
          var qlist = document.createElement('ul');
          for (i = 0; i < inSettings.length; i++) {
            v = inSettings[i];
            li = document.createElement('li');
            li.appendChild(document.createTextNode((body.popup ? 'Pop-up of quote ' : 'Settings of quote ') + (v.quote_name || v.quote_public_id)));
            qlist.appendChild(li);
          }
          panel.appendChild(qlist);
        }
        if (funnelVariants.length > 0) {
          var vhead = document.createElement('p');
          vhead.appendChild(document.createTextNode('Used by ' + funnelVariants.length + ' funnel variant(s):'));
          panel.appendChild(vhead);
          var vlist = document.createElement('ul');
          for (i = 0; i < funnelVariants.length; i++) {
            v = funnelVariants[i];
            li = document.createElement('li');
            li.appendChild(document.createTextNode(
              (v.quote_name || 'Quote') + ' \\u203A ' + (v.funnel_name || v.funnel_public_id || 'Funnel') + ' \\u203A Variant ' + (v.variant_label || '?')
            ));
            vlist.appendChild(li);
          }
          panel.appendChild(vlist);
        }
        if (rules.length > 0) {
          var rhead = document.createElement('p');
          rhead.appendChild(document.createTextNode('Used by ' + rules.length + ' funnel rule(s):'));
          panel.appendChild(rhead);
          var rlist = document.createElement('ul');
          for (i = 0; i < rules.length; i++) {
            r = rules[i];
            li = document.createElement('li');
            li.appendChild(document.createTextNode(r.name || r.public_id || String(r.id)));
            rlist.appendChild(li);
          }
          panel.appendChild(rlist);
        }
      }).catch(function () {
        clearChildren(panel);
        panel.appendChild(document.createTextNode('Failed to load usage.'));
      });
    }
  });
${o.expose}}());
`;
}

export function sectionPlacementScript(options: SectionPlacementScriptOptions = {}): string {
  const o = { ...PLACEMENT_PAGE, ...options };
  return `
(function () {
  var dialog = document.getElementById('lg-section-place');
  var form = dialog.querySelector('form');
  var name = document.getElementById('lg-section-place-name');
  var choices = document.getElementById('lg-section-place-choices');
  var funnel = document.getElementById('lg-section-place-funnel');
  var page = document.getElementById('lg-section-place-page');
  var mode = document.getElementById('lg-section-place-mode');
  var status = document.getElementById('lg-section-place-status');
  var error = document.getElementById('lg-section-place-error');
  var retry = document.getElementById('lg-section-place-retry');
  var cancel = document.getElementById('lg-section-place-cancel');
  var add = document.getElementById('lg-section-place-add');
  var sectionId, returnFocus, retryLoad;
  var revision = 0;
  var placementTarget = null;
  var checking = false;
  var completed = false;

  function request(path, fallback, payload, tag) {
    var options = { credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (payload) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.headers['If-Match'] = tag;
      options.body = JSON.stringify(payload);
    }
    return fetch('/api/admin/leadgen' + path, options).then(function (response) {
      return response.json().catch(function () { return null; }).then(function (body) {
        if (response.ok && body) { return body; }
        var fields = (body && body.fields) || {};
        var messages = Object.keys(fields).map(function (key) { return fields[key]; });
        var message = new Error(messages.length ? messages.join('\\n') : ((body && body.error) || fallback));
        message.refused = response.status >= 400 && response.status < 500;
        message.refreshPages = Boolean(fields.page || fields.funnel);
        throw message;
      });
    });
  }

  function setError(message, load) {
    error.textContent = message;
    error.hidden = !message;
    retryLoad = load;
    retry.hidden = !load;
  }

  function option(parent, value, label) {
    var item = document.createElement('option');
    item.value = value;
    item.textContent = label;
    parent.appendChild(item);
  }

  function resetSelect(select, label) {
    select.textContent = '';
    select.disabled = true;
    option(select, '', label);
  }

  function setChecking(value) {
    checking = value;
    funnel.disabled = value;
    page.disabled = value || !placementTarget;
    mode.disabled = value;
    cancel.disabled = value;
    add.disabled = value || !placementTarget || !page.value;
  }

  function selectedFunnel() {
    return funnel.options[funnel.selectedIndex];
  }

  function quotePath(target) {
    return '/quotes/' + encodeURIComponent(target.parentNode.getAttribute('data-quote-id'));
  }

  function readFunnel(target) {
    return request(quotePath(target) + '/structure?placement=1', 'Could not load pages.').then(function (body) {
      for (var i = 0; i < body.funnels.length; i++) {
        var item = body.funnels[i];
        if (item.public_id === target.value) { return item; }
      }
      return null;
    });
  }

  function showPages(item) {
    item.active_variant_pages.forEach(function (entry, index) {
      var number = index + 1;
      var label = 'Page ' + number;
      if (entry.name && entry.name !== label) { label += ' · ' + entry.name; }
      option(page, String(number), label);
    });
    option(page, 'new', 'A new page at the end');
    page.disabled = false;
  }

  function loadPages() {
    var wanted = ++revision;
    var target = selectedFunnel();
    placementTarget = null;
    add.disabled = true;
    setError('');
    resetSelect(page, target.value ? 'Choose a page' : 'Choose a funnel first');
    status.textContent = target.value ? 'Loading pages…' : '';
    if (!target.value) { return; }
    readFunnel(target).then(function (item) {
      if (wanted !== revision || !dialog.open) { return; }
      status.textContent = '';
      if (!item) { setError('This funnel is no longer available. Choose another funnel.'); }
      else if (!item.pages_tag) { setError('This funnel has no active version.', loadPages); }
      else { placementTarget = item; showPages(item); }
    }).catch(function () {
      if (wanted !== revision || !dialog.open) { return; }
      status.textContent = '';
      setError('Could not load pages.', loadPages);
    });
  }

  function liveSites(target) {
    return request('/funnels/' + encodeURIComponent(target.value) + '?live_sites=1', 'Could not check live sites.').then(function (body) {
      if (!Array.isArray(body.live_sites) || !body.live_sites.every(function (site) { return typeof site === 'string' && site.trim(); })) {
        throw new Error('Could not check live sites.');
      }
      return body.live_sites;
    });
  }

  document.addEventListener('click', function (event) {
    var trigger = event.target.closest && event.target.closest('[data-section-place]');
    if (!trigger || dialog.open || completed) { return; }
    var menu = trigger.closest('[data-kebab-menu]');
    returnFocus = menu && document.querySelector('[data-kebab-target="' + menu.id + '"]');
    if (window.lgCloseKebabs) { window.lgCloseKebabs(); }
    sectionId = trigger.getAttribute('data-section-place');
    name.textContent = trigger.getAttribute('data-entity-name');
    ++revision;
    placementTarget = null;
    form.reset();
    funnel.disabled = funnel.options.length === 1;
    add.disabled = true;
    resetSelect(page, 'Choose a funnel first');
    status.textContent = '';
    setError('');
    if (funnel.hasAttribute('data-load-failed')) {
      setError('Could not load funnels.', function () { window.location.reload(); });
    } else if (funnel.disabled) {
      status.textContent = 'There are no funnels to add this section to.';
    }
    dialog.showModal();
  });
  funnel.addEventListener('change', loadPages);
  page.addEventListener('change', function () { add.disabled = !page.value; setError(''); });
  mode.addEventListener('change', function () { if (!retryLoad) { setError(''); } });
  retry.addEventListener('click', function () { if (retryLoad) { retryLoad(); } });
  cancel.addEventListener('click', function () { dialog.close(); });
  dialog.addEventListener('cancel', function (event) { if (checking) { event.preventDefault(); } });
  dialog.addEventListener('close', function () {
    if (dialog.open) { return; }
    if (completed) { ${o.completed} }
    if (returnFocus) { returnFocus.focus(); }
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (checking || completed || !placementTarget || add.disabled) { return; }
    var target = selectedFunnel();
    var position = page.value === 'new' ? 'new' : Number(page.value);
    var placementMode = mode.querySelector('input:checked').value;
    var sent = false;
    setError('');
    setChecking(true);
    status.textContent = 'Checking the funnel…';
    liveSites(target).then(function (sites) {
      return (sites.length ? window.__studio.messages.confirmStep({ title: 'Add to this live funnel?', body: 'Visitors see this section immediately.', confirm: 'Add section', cancel: 'Cancel' }) : Promise.resolve(true)).then(function (yes) {
        if (!yes) { status.textContent = ''; setChecking(false); add.focus(); return; }
        sent = true;
        status.textContent = 'Adding section…';
        return request('/funnels/' + encodeURIComponent(target.value) + '/place-section', 'Could not add the section.', {
          section_id: sectionId, page: position, as: placementMode
        }, placementTarget.pages_tag).then(function (body) {
          var confirmation = body.section.name + ' added to page ' + body.page + ' of ' + target.textContent + '.';
          completed = true;
          choices.hidden = true;
          add.hidden = true;
          cancel.textContent = 'Done';
          cancel.disabled = false;
          checking = false;
          status.textContent = confirmation;
          cancel.focus();
        });
      });
    }).catch(function (failure) {
      status.textContent = '';
      if (failure.refreshPages) { placementTarget = null; }
      setChecking(false);
      if (sent && !failure.refused) {
        setError('Could not confirm the placement. Check the funnel before trying again.');
      } else {
        setError(sent ? failure.message : 'Could not check the funnel. Try Add again.', failure.refreshPages ? loadPages : null);
      }
      if (failure.refreshPages) { retry.focus(); }
      else { add.focus(); }
    });
  });
}());
`;
}
