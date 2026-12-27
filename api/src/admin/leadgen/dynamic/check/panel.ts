import { escapeHtml } from "../../../templates/layout";
import type { InspectorContext } from "../../inspector/types";

export function renderCheckPanel(ctx: InspectorContext): string {
  return `<section class="studio-check" data-studio-check-panel data-section="${escapeHtml(ctx.sectionPublicId ?? "")}" aria-labelledby="studio-check-title">
      <style>
        .studio-check{padding:14px;border:1px solid #dce1e7;border-radius:8px;background:#fff}
        .studio-check header,.studio-check li{display:flex;align-items:center;gap:8px}
        .studio-check header{flex-wrap:wrap}.studio-check h3{font-size:14px;margin:0}
        .studio-check [data-check-again],.studio-check [data-check-fix]{margin-inline-start:auto}
        .studio-check [data-check-count],.studio-check [data-check-icon]{border-radius:12px;padding:2px 7px;font-size:12px;font-weight:600}
        .studio-check [data-check-count=block],.studio-check [data-level=block] [data-check-icon]{background:#fce8e6;color:#922a21}
        .studio-check [data-check-count=warning],.studio-check [data-level=warning] [data-check-icon]{background:#fff1cc;color:#775100}
        .studio-check [data-level=ok] [data-check-icon]{background:#e4f4e9;color:#20643a}
        .studio-check ul{list-style:none;padding:0;margin:10px 0}
        .studio-check li{border-top:1px solid #e3e7eb;padding:7px 0;overflow-wrap:anywhere}
        .studio-check small{color:#536173}.studio-check [data-check-fix]{flex:none}
        .studio-check [role=status]:empty,.studio-check[data-mounted] + [data-studio-validation-list],
        [data-studio-drawer-panel=validation] > p:has(+ .studio-check[data-mounted]){display:none}
      </style>
      <header><h3 id="studio-check-title">Check before publishing</h3>
        <span data-check-count="block">Blocked · 0</span><span data-check-count="warning">0 warnings</span>
        <button type="button" class="btn btn-sm btn-outline" data-check-again>Check again</button></header>
      <ul data-check-rows aria-label="Publish findings"></ul>
      <p class="form-help" role="status" data-check-status></p>
      <p class="form-help">Publish stays off until no block is left.</p>
    </section>`;
}

export const checkPanelScript = `
  (function () {
    function mount() {
      var panel = document.querySelector('[data-studio-check-panel]');
      if (!panel) { return; }
      var studio = window.__LG_INSPECTOR__.studio;
      var section = panel.getAttribute('data-section');
      var list = panel.querySelector('[data-check-rows]');
      var status = panel.querySelector('[data-check-status]');
      var remote = [], request = 0;
      // The outline holds what blocks saving and writes the top bar's chip; both count the same rows (studio/outline.ts).
      var checks = window.__studio && window.__studio.checks;

      function draw(row, level) {
        var line = document.createElement('li');
        line.setAttribute('data-level', level);
        if (row.rule) { line.setAttribute('data-check-rule', row.rule); }
        var icon = document.createElement('span');
        icon.setAttribute('data-check-icon', '');
        icon.setAttribute('aria-label', { block: 'Block', warning: 'Warning', ok: 'Passed' }[level]);
        icon.textContent = level === 'ok' ? '✓ ' : '! ';
        line.appendChild(icon);
        var message = document.createElement('span');
        message.textContent = (row.choice ? row.choice + ' — ' : '') + row.message;
        line.appendChild(message);
        if (row.quote_name) {
          var quote = document.createElement('small');
          quote.textContent = row.quote_name + (row.theme_context ? ' · ' + row.theme_context : '');
          line.appendChild(quote);
        }
        var fix = document.createElement(row.fix_url ? 'a' : 'button');
        if (row.fix_url) {
          fix.setAttribute('href', row.fix_url);
          // What stops a save leads away from a page with unsaved work, so it opens beside it.
          if (level === 'block') { fix.setAttribute('target', '_blank'); fix.setAttribute('rel', 'noopener'); }
        } else { fix.setAttribute('type', 'button'); }
        fix.className = 'studio-link-btn';
        fix.setAttribute('data-check-fix', '');
        fix.textContent = 'Fix ›';
        if (!row.fix_url || (row.section === section && row.fix_url.indexOf('/admin/leadgen/sections/') === 0)) {
          fix.addEventListener('click', function (ev) {
            if (row.fix_url && (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey)) { return; }
            ev.preventDefault();
            if (typeof row.fix === 'function') { row.fix(); return; }
            studio.select(row.qid || null);
            if (row.tab || row.qid) {
              // computeIssues has no tab field. Rules are in Show when; names in reports and answer keys are in Content › After; a button's action is in Content.
              var rule = /show-if condition references|“require when” points at/.test(row.message);
              var after = /duplicate analytics label:|needs an internal field$|^Duplicate internal field:/.test(row.message);
              // A refused answer picture or emoji: open that setting itself, not only the part.
              var media = /\\.props\\.dyn\\.answer_media\\b/.test(row.field || '');
              studio.openTab(row.tab || (rule ? 'show when' : after ? 'action' : media ? 'style' : 'content'));
              var setting = media && document.querySelector('[data-insp-entry]:not([hidden]) [data-insp-control$="/pictures-and-icons-on-the-answers/place"]');
              if (setting) {
                for (var fold = setting; fold; fold = fold.parentElement) { if (fold.tagName === 'DETAILS') { fold.open = true; } }
                var first = setting.querySelector('button, input, select');
                if (first) { first.focus(); }
                setting.scrollIntoView({ block: 'nearest' });
                return;
              }
            }
            var target = document.querySelector('[data-insp-root]');
            if (target) {
              var tab = target.querySelector('[data-insp-entry]:not([hidden]) [data-insp-tab-btn][aria-selected="true"]');
              if (tab) { tab.focus(); }
              target.scrollIntoView({ block: 'nearest' });
            }
          });
        }
        line.appendChild(fix);
        list.appendChild(line);
      }
      function destinations(qid) {
        var seen = new Set();
        return remote.filter(function (row) {
          if (row.rule !== 'deleted_destination' || row.section !== section || !row.qid ||
              (qid && row.qid !== qid) || seen.has(row.key)) return false;
          seen.add(row.key);
          return true;
        });
      }
      function describe(row) {
        return row.message + (row.linkedWords ? ' Linked words “' + row.linkedWords + '”.' : '') + ' (' + row.missingId + ')';
      }
      var partNotice = document.querySelector('[data-insp-part-findings]');
      function showPart() {
        if (!partNotice) return;
        var part = studio.selected();
        var rows = part && part.question_id ? destinations(part.question_id) : [];
        partNotice.hidden = !rows.length;
        partNotice.textContent = rows.map(describe).join(' ');
      }
      function render() {
        showPart();
        var groups = { block: [], warning: [], ok: [] };
        // The existing Studio issues are authoring advisories. A publish rule supplies its own level.
        (checks ? checks.all() : studio.issues().concat(remote)).forEach(function (row) {
          groups[row.level === 'block' || row.level === 'ok' ? row.level : 'warning'].push(row);
        });
        list.textContent = '';
        ['block', 'warning', 'ok'].forEach(function (level) {
          groups[level].forEach(function (row) { draw(row, level); });
        });
        panel.setAttribute('data-mounted', '');
        panel.querySelector('[data-check-count="block"]').textContent = 'Blocked · ' + groups.block.length;
        var n = groups.warning.length;
        panel.querySelector('[data-check-count="warning"]').textContent = n + (n === 1 ? ' warning' : ' warnings');
        if (checks) { checks.show(); }
      }
      function refresh() {
        var current = ++request;
        render();
        if (!section) { return; }
        status.textContent = 'Checking…';
        if (checks) { checks.wait = status.textContent; checks.show(); }
        var pending = fetch('/api/admin/leadgen/dyn/check/section/' + encodeURIComponent(section) + '?scope=quotes', { credentials: 'same-origin' })
          .then(function (response) {
            if (!response.ok) { throw new Error(); }
            return response.json();
          }).then(function (result) {
            if (current !== request) { return; }
            if (!Array.isArray(result.findings)) { throw new Error(); }
            remote = result.findings;
            status.textContent = '';
            if (checks) { checks.found = remote; checks.wait = ''; }
            render();
          }).catch(function () {
            if (current !== request) { return; }
            status.textContent = 'Could not refresh publish findings. Choose Check again to retry.';
            if (checks) { checks.wait = status.textContent; checks.show(); }
          }).then(function () {
            if (checks && current === request) checks.pending = null;
          });
        if (checks) checks.pending = pending;
      }
      panel.querySelector('[data-check-again]').addEventListener('click', refresh);
      studio.on('select', showPart);
      studio.on('change', function () { Promise.resolve().then(render); });
      studio.on('saved', function (event) {
        if (event && event.body && event.body.public_id) { section = event.body.public_id; }
        refresh();
      });
      if (checks) { checks.draw = render; checks.destinations = destinations; checks.describe = describe; }
      refresh();
    }
    // computeIssues needs the Studio model and metadata initialized later in the same island.
    document.addEventListener('DOMContentLoaded', mount);
  }());`;
