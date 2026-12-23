import { escapeHtml } from "../../templates/layout";
import { renderStudioTools } from "../inspector/screen-host";
import type { InspectorContext } from "../inspector/types";
import type { StudioMappingSummary, StudioSectionView } from "../ui-section-studio";
import { module as preview } from "./preview";
import { previewOverlayHtml } from "./preview-overlay";

// The IDs are the section owner's actual inputs. A preview choice or opening a
// menu must never change the section record.
export function workspaceHeader(view: StudioSectionView, summary: StudioMappingSummary, inspector: InspectorContext): string {
  const complete = summary.required_fields_total > 0 && summary.required_fields_total === summary.required_mapped_total;
  const status = view.public_id ? view.status : "New";
  const start = `<a href="/admin/leadgen/sections" class="studio-back">‹ Sections</a>
    <input id="lg-section-name" name="section_name" required aria-label="Section name" title="Section*" placeholder="Name this section" value="${escapeHtml(view.section_name)}">
    <span class="studio-unsaved" data-studio-dirty-indicator data-dirty="false" role="status" title="Unsaved changes">Unsaved changes</span>
    <span class="studio-status" data-studio-status="${escapeHtml(status)}">${escapeHtml(status.charAt(0).toUpperCase() + status.slice(1))}</span>
    <i class="studio-bar-break"></i>
    ${view.public_id ? `<button type="button" class="studio-usage" data-studio-usage aria-expanded="false" aria-controls="lg-usage-list" title="Where this section is used, and what is locked">Used in …</button>` : ""}
    <span class="builder-spacer"></span>
    <button type="button" class="studio-chip-fit" data-studio-validation-chip data-issue-count="0" aria-live="polite">Checks</button>`;
  const actions = `<button type="button" data-studio-act="undo" title="Undo">Undo</button>
        <button type="button" data-studio-act="redo" title="Redo">Redo</button>
        <button type="button" data-section-fields>Section details</button>
        <button type="button" data-section-design>Design overrides</button>
        <button type="button" data-studio-mapping-badge data-publishable="${summary.publishable}" data-mapping-complete="${complete}">Offer mapping ${summary.required_mapped_total}/${summary.required_fields_total}</button>
        <div data-studio-tools>${renderStudioTools()}</div>
        <div data-more-extra></div>
        <button type="button" id="lg-section-archive"${!view.public_id || view.status === "archived" ? " disabled" : ""}>Archive</button>`;
  const end = `<button type="button" id="lg-section-save" class="btn btn-primary">Save</button>
    ${view.public_id ? `<div class="studio-usage-list" id="lg-usage-list" data-studio-usage-list role="region" aria-label="Where this section is used" hidden></div>` : ""}`;
  return `<div class="studio-topbar" data-studio-topbar>
    ${start}
    <div data-studio-module-region="${preview.region}" data-studio-module="${preview.key}">${preview.html(inspector, { actions })}</div>
    ${end}
  </div>
  ${previewOverlayHtml}`;
}

export function sectionFields(view: StudioSectionView, maps: boolean): string {
  function picker(key: "activity" | "vertical", label: string, prompt: string) {
    const value = escapeHtml(view[key]);
    return `<div class="builder-pair">
      <label for="lg-section-${key}">${label}</label>
      <select id="lg-section-${key}" name="${key}" data-studio-${key} required>
        <option value="${value}" selected>${value || prompt}</option>
      </select>
      <button type="button" data-studio-new-${key} aria-label="Create a new ${key}" title="Create a new ${key}">+</button>
    </div>`;
  }

  function title(id: string, label: string, value: string, required = "") {
    return `<div class="form-group">
      <label for="lg-section-${id}">${label}</label>
      <input id="lg-section-${id}" name="${id}_text" value="${escapeHtml(value)}"${required}>
      <span data-bound-chip="section_${id}" hidden>Hidden · <button type="button" data-bound-show="section_${id}">Show</button></span>
    </div>`;
  }
  return `<details class="builder-fields" open>
    <summary>Section details</summary>
    <form id="lg-section-form" novalidate>
      ${picker("activity", "Activity", "Choose an activity")}
      ${picker("vertical", "Vertical", "Choose a vertical")}
      ${title("headline", "Question headline *", view.headline_text, " required")}
      ${title("subheadline", "Subheadline · optional", view.subheadline_text ?? "")}
      <span data-vehicle-headline-tip hidden>Vehicle · {make} · {year}</span>
      <button type="button" data-answer-status aria-label="On answer status (read-only)">
        On answer · <span>${view.continue_mode === "auto_advance" ? "Go to next" : "Wait for Continue"}</span> ›
      </button>
      <span data-maps-strip-chip>Maps · ${maps ? "Connected" : "Offline"}</span>
    </form>
    <div data-section-links>
      <button type="button" data-section-layout>Funnel layout <span data-used-count></span> ›</button>
      <button type="button" data-section-auction>Auction rules ›</button>
    </div>
    <div data-bind-banner hidden role="status"></div>
  </details>`;
}

// Grouping, placement and selection commands on the outline use the same
// handlers as keyboard shortcuts. Only the choice tools are contextual. The
// page's scripts keep the breadcrumb and scope state; Layers shows the place.
export function selectionTools(): string {
  return `<div data-studio-selection-toolbar>
    <div hidden>
      ${["duplicate", "delete", "move-out", "group-stack", "group-cardpanel", "group-grid", "group-columns", "ungroup", "add-before", "add-after"]
        .map(act => `<button type="button" data-studio-act="${act}"></button>`).join("")}
      <label data-studio-move-into-field hidden><select data-studio-move-into><option value="">Move into a group</option></select></label>
    </div>
    <nav data-studio-breadcrumb aria-label="Selection breadcrumb" hidden></nav>
    <div data-builder-scope hidden></div>
    <div data-toolbar-cluster="structure" hidden>
      <button type="button" data-studio-act="move-up">↑ Move up</button>
      <button type="button" data-studio-act="move-down">↓ Move down</button>
    </div>
    <div data-toolbar-cluster="choice" hidden>
      <button type="button" data-choice-value-chip></button>
      <button type="button" data-choice-act="image">Image / icon…</button>
      <button type="button" data-choice-act="badge">Badge</button>
      <button type="button" data-choice-act="disabled">Disable</button>
      <button type="button" data-choice-act="duplicate" aria-label="Duplicate choice">Duplicate</button>
      <button type="button" data-choice-act="left" aria-label="Move choice left" title="← Move left">←</button>
      <button type="button" data-choice-act="right" aria-label="Move choice right" title="→ Move right">→</button>
      <button type="button" data-choice-act="delete">Delete</button>
    </div>
    <span data-toolbar-problems role="status" hidden></span>
  </div>`;
}

export const workspaceScript = String.raw`
// Keep the original controls in their row. Collectors, locks, the media
// picker and reorder all identify the answer through this same ancestor.
function compactAnswerRow(row) {
  var more = document.createElement('details');
  more.setAttribute('data-answer-more', '');
  var summary = document.createElement('summary');
  summary.textContent = 'More';
  more.appendChild(summary);
  var tools = document.createElement('div');
  tools.setAttribute('data-answer-format', '');
  more.appendChild(tools);
  function presentationOnly(event) { event.stopPropagation(); }
  // Selecting a different row can rebuild its controls. A disclosure is
  // local UI state and should neither select a row nor collect an edit.
  summary.addEventListener('focusin', presentationOnly);
  summary.addEventListener('click', presentationOnly);
  Array.prototype.slice.call(row.children).forEach(function (child) {
    var field = child.getAttribute('data-choice-cell');
    if (field !== 'label' && field !== 'emoji' && !child.classList.contains('studio-choice-reorder')) more.appendChild(child);
  });
  row.appendChild(more);
  var emoji = row.querySelector('[data-choice-cell="emoji"]');
  if (!emoji) return;
  var panel = emoji.querySelector('.lg-choice-emoji-palette');
  var button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', 'Choose emoji');
  button.setAttribute('title', 'Choose emoji');
  button.setAttribute('data-emoji-picker', '');
  button.appendChild(emoji.querySelector('[data-choice-emoji-preview]'));
  panel.appendChild(emoji.querySelector('[data-choice-emoji-clear]'));
  emoji.querySelector('.lg-choice-emoji-head').appendChild(button);
  button.addEventListener('focusin', presentationOnly);
  button.addEventListener('click', presentationOnly);
  panel.addEventListener('focusin', presentationOnly);
  panel.addEventListener('click', function (event) {
    event.stopPropagation();
    if (!event.target.closest('button')) return;
    if (panel.isConnected === false) return;
    if (panel.hidePopover) panel.hidePopover();
    else setOpen(false);
    button.focus();
  });
  if (panel.showPopover) {
    panel.setAttribute('popover', 'auto');
    button.popoverTargetElement = panel;
    return;
  }
  // Browsers without native light dismissal still support a button and Escape.
  function setOpen(open) {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }
  setOpen(false);
  button.addEventListener('click', function () { setOpen(panel.hidden); });
  emoji.addEventListener('focusout', function (event) {
    if (!emoji.contains(event.relatedTarget)) setOpen(false);
  });
  emoji.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !panel.hidden) {
      event.stopPropagation();
      setOpen(false);
      button.focus();
    }
  });
}
// ⋯ takes an entry from another part of the Studio: window.__studio.more.add({ id, label, open }).
window.__studio = window.__studio || {};
window.__studio.more = { add: function (entry) {
  var host = document.querySelector('[data-more-extra]');
  if (!host) return;
  var button = host.querySelector('[data-more-entry="' + entry.id + '"]') || document.createElement('button');
  button.type = 'button';
  button.setAttribute('data-more-entry', entry.id);
  button.textContent = entry.label;
  button.onclick = entry.open;
  if (!button.parentNode) host.appendChild(button);
} };
// "Undo" and "Redo" in ⋯ run the page's own history, like the shortcuts.
['undo', 'redo'].forEach(function (act) {
  var button = document.querySelector('[data-studio-topbar] [data-studio-act="' + act + '"]');
  if (button) button.addEventListener('click', function () { inspectorApi.studio[act](); });
});
// "Used in N quote" opens one list: each quote with its funnels, then the locks.
(function () {
  var chip = document.querySelector('[data-studio-usage]');
  var list = document.querySelector('[data-studio-usage-list]');
  if (!chip || !list) return;
  var edited = window.location && window.location.search && new URLSearchParams(window.location.search).get('funnel');
  function add(parent, tag, text) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function draw(rows, liveIds) {
    var quotes = [], byQuote = Object.create(null);
    rows.forEach(function (row) {
      var quote = byQuote[row.quote_public_id];
      if (!quote) quotes.push(quote = byQuote[row.quote_public_id] = { name: row.quote_name, funnels: [], seen: Object.create(null) });
      var id = row.funnel_public_id || 'shared';
      if (quote.seen[id]) return;
      quote.seen[id] = true;
      var live = row.funnel_public_id ? liveIds.indexOf(row.funnel_public_id) !== -1
        : liveIds.quotes.indexOf(row.quote_public_id) !== -1;
      quote.funnels.push((row.funnel_name || row.quote_name + ' (shared screen)') + ' · ' +
        (row.funnel_public_id && row.funnel_public_id === edited ? 'this funnel' : live ? 'live' : 'not live'));
    });
    list.textContent = '';
    if (!quotes.length) add(list, 'p', 'No quote uses this section yet.');
    quotes.forEach(function (quote) {
      add(list, 'b', quote.name);
      var funnels = add(list, 'ul');
      quote.funnels.forEach(function (text) { add(funnels, 'li', text); });
    });
    add(list, 'b', 'Locks');
    add(list, 'p', liveIds.length ? 'A live funnel uses this section, so saved answer values, analytics names and question names are locked.'
      : 'Nothing is locked: no live funnel uses this section.');
    if (!document.querySelector('[data-insp-screen="existing-funnels"]')) return;
    var more = add(list, 'button', 'Usage & locks ›');
    more.type = 'button';
    more.addEventListener('click', function () {
      show(false);
      document.querySelector('[data-insp-screen="existing-funnels"]').click();
    });
  }
  function show(open) {
    list.hidden = !open;
    chip.setAttribute('aria-expanded', String(open));
  }
  chip.addEventListener('click', function () {
    show(list.hidden);
    if (list.hidden) return;
    if (!list.firstChild) add(list, 'p', 'Loading…');
    saveGuardJson('sections/' + encodeURIComponent(state.public_id) + '/usage').then(function (body) {
      return liveVariantRows(body.usage.variants, body.live_funnels).then(function (live) {
        var ids = distinctUsage(live, 'funnel_public_id');
        ids.quotes = distinctUsage(live, 'quote_public_id');
        draw(body.usage.variants, ids);
      });
    }).catch(function () {
      list.textContent = '';
      add(list, 'p', 'Could not load where this section is used. Press again to retry.');
    });
  });
  document.addEventListener('click', function (event) {
    if (!list.hidden && !chip.contains(event.target) && !list.contains(event.target)) show(false);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !list.hidden) { show(false); chip.focus(); }
  });
}());
(function () {
  var shell = document.querySelector('[data-builder-studio]');
  if (!shell) return;
  function one(selector) { return shell.querySelector(selector); }
  var fields = one('.builder-fields');
  var palette = one('[data-part-palette]');
  var work = one('[data-studio-drawer]');
  var last;
  function reveal(input) {
    var panel = one('[data-funnel-panel]');
    if (panel && !panel.hidden) panel.querySelector('[data-panel-close]').click();
    fields.open = true;
    input.focus();
  }
  var timeline = one('[data-screen-timeline]');
  if (timeline) {
    var groups = window.__LG_STUDIO_DYN__ && window.__LG_STUDIO_DYN__._groups;
    var timing = groups && groups.motion_timeline;
    if (timing) {
      var refreshTimeline = function () { timing.populate(selectedNode(), timeline); };
      inspectorApi.studio.on('select', refreshTimeline);
      inspectorApi.studio.on('change', refreshTimeline);
      timeline.addEventListener('toggle', refreshTimeline);
    } else timeline.hidden = true;
  }
  var status = one('[data-answer-status]');
  function showAnswerMode() {
    if (!status) return;
    var pending = pendingSectionEdit();
    var mode = pending && pending.paths.indexOf('continue_mode') !== -1 ? pending.record.continue_mode : state.continue_mode;
    status.querySelector('span').textContent = mode === 'auto_advance' ? 'Go to next' : 'Wait for Continue';
  }
  if (status) {
    inspectorApi.studio.on('change', showAnswerMode);
    if (inspectorApi.on) inspectorApi.on('changes', showAnswerMode);
    status.addEventListener('click', function () {
      var section = one('[data-outline-current-section]');
      if (section) section.click();
      else {
        var record = sectionProvider.read();
        if (record) inspectorApi.openView('section-settings', record, { owner: 'section' });
      }
      var tab = one('[data-insp-entry="section-settings"] [data-insp-tab-btn="Order and timing"]');
      if (tab) { tab.click(); tab.focus(); }
    });
  }
  function closeWork() {
    work.hidden = true;
    if (last) last.focus();
  }
  function closeMenus(except) {
    Array.prototype.forEach.call(shell.querySelectorAll('.builder-menu[open]'), function (menu) {
      if (!menu.contains(except)) menu.open = false;
    });
  }
  shell.addEventListener('click', function (event) {
    var el = event.target;
    closeMenus(el);
    if (el.closest('[data-section-fields],[data-studio-change-pair]')) {
      closeWork();
      reveal(one(el.closest('[data-studio-change-pair]') ? '#lg-section-activity' : '#lg-section-headline'));
    }
    var layout = el.closest('[data-section-layout]');
    if (layout) openQuoteBuilderNav(layout);
    if (el.closest('[data-section-auction]')) openAuctionRulesNav();
    if (el.closest('[data-section-design]')) one('[data-studio-drawer-tab="design"]').click();
    if (el.closest('[data-close-work],[data-focus-qid],[data-check-fix]')) closeWork();
    if (el.closest('[data-section-fields],[data-section-design],[data-studio-mapping-badge],[data-studio-tools] button,[data-more-extra] button,[data-preview-open],[data-preview-refresh],[data-outline-act],[data-outline-wrap]')) closeMenus(null);
    if (el.closest('[data-insp-live-text]')) one('[data-insp-screen="existing-funnels"]').click();
    if (el.closest('[data-part-id]')) palette.open = false;
    if (el.closest('[data-outline-current-section]')) fields.open = true;
  });
  shell.addEventListener('click', function (event) {
    var trigger = event.target.closest('[data-studio-validation-chip],[data-studio-mapping-badge],[data-studio-open-mapping-drawer],[data-section-design]');
    if (trigger) last = trigger.closest('.builder-menu') ? trigger.closest('.builder-menu').querySelector('summary') : trigger;
  }, true);
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (one('[data-preview-overlay]:not([hidden])')) return;
    if (one('.builder-menu[open]')) closeMenus(null);
    else if (!work.hidden) closeWork();
    else palette.open = false;
  });
  palette.addEventListener('toggle', function () {
    if (palette.open) one('[data-part-search]').focus();
  });
}());`;
