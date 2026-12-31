import { escapeHtml } from "../../../templates/layout";
import type { InspectorContext } from "../../inspector/types";
import { SAVE_FETCH } from "../../save-fetch";

export function renderCheckPanel(ctx: InspectorContext): string {
  return `<section class="studio-check" data-studio-check-panel data-section="${escapeHtml(ctx.sectionPublicId ?? "")}" aria-labelledby="studio-check-title">
      <header><h3 id="studio-check-title">This screen</h3><button type="button" data-check-again>Check again</button></header>
      <p role="status" data-check-status></p>
      <ul data-check-rows aria-label="Findings"></ul>
    </section>`;
}

export const CHECKS_LOST = "Checks not loaded. Press Check again.";

/** The one list behind the number on Checks (studio/outline.ts) and the menu below. blocks and hints are this screen's own; found is
 *  the publish check's answer for every funnel that holds it. Each row gets said (its words here), here, level, old and offer.
 *  words(row, text), when given, says a row in the words of another list (quotes-tabs/check-list.ts); a check that failed is a row there. */
export const checkListScript = String.raw`function checkList(blocks, hints, found, section, checkouts, words) {
    var OLD = 'Old finding on a live funnel: ', seen = Object.create(null), failed = false;
    function bare(row) { var text = String(row.message); return text.indexOf(OLD) === 0 ? text.slice(OLD.length) : text; }
    function said(row) {
      var own = words && words(row, bare(row));
      if (own) return own;
      if (!words) {
        var text = bare(row), match;
        if (row.rule === 'lander_closed') return 'Opening lander never shows. Check text and pop-up.';
        if ((match = /^.* — '(.*)' is stored twice,/.exec(text))) return match[1] + ' stands on the shared page and on page 2.';
        if ((match = /^(Accent .*? is too pale for the winner card):/.exec(text))) return match[1] + '.';
        if ((match = /^Checkout offer has no payment keys [(](.*)[)]:/.exec(text))) return match[1] + ' has no payment keys. Visitors sent by the split cannot pay.';
      }
      if (row.field === 'section_name') return 'Section name missing. Enter a name.';
      if (row.rule === 'email_identity_before_checkout') return "Buyers can't pay. Add an email question before the checkout.";
      if (/^live_change\.version\./.test(row.key || '')) return 'No visitors yet. Check its screens before it goes live.';
      if (/^“(?:dyn|calc|timer|ready|answer):[^”]*” is not a known value/.test(bare(row))) return 'This value is gone. Pick another.';
      // What tells two of these apart stands first; the title keeps the whole sentence.
      var coupon = row.rule === 'price_list_coupon' && /^Price list "(.*)" in (.*) has no coupon ID for (.*?): buyers/.exec(bare(row));
      if (coupon) return coupon[3] + ': no coupon ID in ' + coupon[1] + ', ' + coupon[2];
      return (row.choice ? row.choice + ' — ' : '') + bare(row) + (row.theme_context ? ' · ' + row.theme_context.split(' · ').pop() : '');
    }
    // Said by both sides = one row. What blocks saving stays and takes one finding away; a hint gives way to the finding, which knows its level.
    function twin(row) {
      return function (other) { return bare(row) === bare(other) && (row.qid || null) === (other.qid || null); };
    }
    function mine(row) { return row.section ? row.section === section : !row.quote; }
    function offer(row) {
      if (row.rule !== 'provider_id' || !/ has not been checked yet \(offer /.test(row.message)) return null;
      var id = /\.([^.]+)\.(?:products|price_lists)\[/.exec(row.key || ''), name = /\(offer (.*?)(?:, plan .*)?\)$/.exec(row.message);
      return id && name ? { id: id[1], name: name[1] } : null;
    }
    var own = found.filter(mine);
    var rows = blocks.concat(hints.filter(function (row) { return !own.some(twin(row)); })).map(function (row) { return [row, true]; })
      .concat(found.map(function (row) { return [row, mine(row)]; }));
    var list = [];
    rows.forEach(function (pair) {
      var row = pair[0];
      if (!words && (row.rule === 'check_failed' || row.rule === 'destinations_unavailable')) { failed = true; return; }
      var line = Object.assign({}, row, { here: pair[1], said: said(row), old: bare(row) !== String(row.message), offer: offer(row),
        level: row.level === 'ok' ? 'ok' : row.level === 'block' || row.level === 'error' ? 'block' : 'warning' });
      // This screen's own Fix › opens the part right here, whichever funnel its link names.
      var fix = line.here && row.section ? String(row.fix_url || '').replace(/([?&])quote_id=[^&#]*/, '$1') : row.fix_url;
      line.id = JSON.stringify([line.here ? '' : row.quote || row.quote_name, row.section, row.qid, row.path, row.field, row.rule, row.message, line.said, row.key, fix, row.tab]);
      if (seen[line.id]) { if (line.level === 'block') seen[line.id].level = 'block'; return; }
      seen[line.id] = line;
      list.push(line);
    });
    blocks.forEach(function (block) {
      var same = twin(block), at = list.findIndex(function (line) { return line.here && line.quote && same(line); });
      if (at >= 0) list.splice(at, 1);
    });
    // Two funnels may both have a version A: then the funnel's part of the name stands there too, without the quote's.
    list.map(function (line) {
      return line.theme_context && list.some(function (other) {
        return other.theme_context && other.quote === line.quote && other.said === line.said && other.theme_context !== line.theme_context;
      });
    }).forEach(function (twice, i) {
      var line = list[i], context = line.theme_context;
      if (twice) line.said = bare(line) + ' · ' + (line.quote_name && context.indexOf(line.quote_name + ' — ') === 0 ? context.slice(line.quote_name.length + 3) : context);
    });
    // The same words about two checkouts: which one stands first.
    list.map(function (line) {
      return line.here && !line.offer && checkouts && checkouts.indexOf(line.qid) >= 0 && list.some(function (other) {
        return other.here && !other.offer && other.said === line.said && other.qid !== line.qid;
      });
    }).forEach(function (twice, i) { if (twice) list[i].said = 'Checkout ' + (checkouts.indexOf(list[i].qid) + 1) + ': ' + list[i].said; });
    if (failed) list.unshift({ failed: true, here: false, level: 'warning', said: "One check didn't run. Press Check again.", id: 'failed' });
    return list;
  }`;

export const checkPanelScript = `
  (function () {
    ${checkListScript}
    ${SAVE_FETCH}
    function mount() {
      var panel = document.querySelector('[data-studio-check-panel]');
      if (!panel) { return; }
      var studio = window.__LG_INSPECTOR__.studio;
      var section = panel.getAttribute('data-section');
      var list = panel.querySelector('[data-check-rows]');
      var status = panel.querySelector('[data-check-status]');
      var remote = [], request = 0, wait = '', drawn = '', opened = Object.create(null);
      // The menu hangs 6 px under the bar's lowest row of buttons, its right edge under Checks; builder-design.ts holds the rest.
      var drawer = panel.closest && panel.closest('[data-studio-drawer]'), chip = document.querySelector('[data-studio-validation-chip]');
      var saidLine = document.getElementById && document.getElementById('lg-section-error');
      function place() {
        if (!drawer || drawer.hidden || !chip || !chip.getBoundingClientRect) { return; }
        var box = chip.getBoundingClientRect(), wide = document.documentElement.clientWidth, low = box.bottom;
        if (!box.width) { return; }
        Array.prototype.forEach.call(chip.parentNode.children, function (el) {
          if (/^(BUTTON|A|DETAILS)$/.test(el.tagName)) { low = Math.max(low, el.getBoundingClientRect().bottom); }
        });
        // The line of a refused Save stands under the bar; the menu then hangs under it.
        if (saidLine && !saidLine.hidden && saidLine.getBoundingClientRect) { low = Math.max(low, saidLine.getBoundingClientRect().bottom); }
        drawer.style.setProperty('--checks-top', Math.max(10, low + 6) + 'px');
        drawer.style.setProperty('--checks-right', Math.max(10, Math.min(wide - box.right, wide - 430)) + 'px');
      }
      // The outline holds what blocks saving and writes the top bar's chip; both take the same list from it (studio/outline.ts).
      var checks = window.__studio && window.__studio.checks;

      function make(tag, name, text) {
        var el = document.createElement(tag);
        if (name) { el.setAttribute(name, ''); }
        if (text !== undefined) { el.textContent = text; }
        return el;
      }
      function draw(row, into) {
        var level = row.level, line = make('li');
        line.setAttribute('data-level', level);
        if (row.rule) { line.setAttribute('data-check-rule', row.rule); }
        var icon = make('span', 'data-check-icon', level === 'ok' ? '✓ ' : '! ');
        icon.setAttribute('role', 'img');
        icon.setAttribute('aria-label', { block: 'Block', warning: 'Warning', ok: 'Passed' }[level]);
        line.appendChild(icon);
        var message = make('span', 'data-check-said', row.said);
        message.setAttribute('title', row.rule === 'price_list_coupon' ? row.message : row.theme_context ? row.message + ' · ' + row.theme_context : row.said);
        line.appendChild(message);
        into.appendChild(line);
        if (row.failed) { return; }
        var fix = document.createElement(row.fix_url ? 'a' : 'button');
        if (row.fix_url) {
          fix.setAttribute('href', row.fix_url);
          // What stops a save leads away from a page with unsaved work, so it opens beside it.
          if (level === 'block') { fix.setAttribute('target', '_blank'); fix.setAttribute('rel', 'noopener'); }
        } else { fix.setAttribute('type', 'button'); }
        fix.className = 'studio-link-btn';
        fix.setAttribute('data-check-fix', '');
        fix.setAttribute('data-check-key', row.id);
        fix.textContent = 'Fix ›';
        if (!row.fix_url || (row.section === section && row.fix_url.indexOf('/admin/leadgen/sections/') === 0)) {
          fix.addEventListener('click', function (ev) {
            if (row.fix_url && (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey)) { return; }
            ev.preventDefault();
            if (row.field === 'section_name') {
              // The menu closes after this press and gives the focus back to Checks.
              setTimeout(function () { var name = document.getElementById('lg-section-name'); if (name) { name.focus(); } }, 0);
              return;
            }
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
      }
      // One closed line that holds others; it stays open when the list is drawn anew.
      function fold(key, name, tail, into) {
        var line = make('li', 'data-check-fold'), box = make('details'), head = make('summary'), inside = make('ul');
        if (opened[key]) { box.open = true; }
        box.addEventListener('toggle', function () { opened[key] = box.open; });
        head.setAttribute('data-check-key', key);
        head.appendChild(make('span', 'data-check-said', name));
        var end = head.appendChild(make('span'));
        inside.tail = function (text) { end.textContent = text; head.setAttribute('title', name + text); };
        inside.tail(tail);
        box.appendChild(head);
        box.appendChild(inside);
        line.appendChild(box);
        into.appendChild(line);
        return inside;
      }
      // Blocks, warnings, one line per offer with ids not checked yet, older findings under their head, what passed. Returns the number of lines to fix.
      function lines(rows, key, into) {
        var offers = [], byOffer = Object.create(null), count = 0;
        function put(level, old) {
          rows.forEach(function (row) {
            if (row.offer || row.level !== level || row.old !== old) { return; }
            if (old && !put.head) { put.head = into.appendChild(make('li', 'data-check-head', 'Old finding on a live funnel')); }
            draw(row, into);
            if (level !== 'ok') { count++; }
          });
        }
        rows.forEach(function (row) {
          if (!row.offer) { return; }
          if (!byOffer[row.offer.id]) { offers.push(byOffer[row.offer.id] = { name: row.offer.name, id: row.offer.id, rows: [] }); }
          byOffer[row.offer.id].rows.push(row);
        });
        put('block', false);
        put('warning', false);
        offers.forEach(function (offer) {
          var n = offer.rows.length, inside = fold(key + ' ' + offer.id, offer.name, ' · ' + n + (n === 1 ? ' id' : ' ids') + ' not checked', into);
          offer.rows.forEach(function (row) { draw(row, inside); });
          count++;
        });
        put('block', true);
        put('warning', true);
        put('ok', false);
        put('ok', true);
        return count;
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
        return row.message;
      }
      function sentence(row) {
        var last = row.setting[row.setting.length - 1];
        return row.setting.indexOf('go_to') === -1 && (last === 'popup' || last === 'then_popup') ? 'Opens a deleted pop-up.' : 'Goes to a deleted screen.';
      }
      var partNotice = document.querySelector('[data-insp-part-findings]');
      function showPart() {
        if (!partNotice) return;
        var part = studio.selected();
        var rows = part && part.question_id ? destinations(part.question_id) : [];
        var text = rows.map(sentence).filter(function (text, i, all) { return all.indexOf(text) === i; }).join('\\n');
        // The same sentence is not written again: a screen reader would read it at every render.
        var written = !partNotice.hidden && partNotice.textContent === text;
        partNotice.hidden = !rows.length;
        if (rows.length && !written) window.__studio.messages.panelNote(partNotice, { kind: 'warning', text: text });
      }
      function render() {
        showPart();
        var rows = checks ? checks.all() : checkList([], studio.issues(), remote, section);
        var state = checks ? checks.state() : wait;
        panel.setAttribute('data-mounted', '');
        var now = JSON.stringify([state, rows]);
        if (now !== drawn) { drawn = now; paint(rows, state); }
        if (checks) { checks.show(); }
        place();
      }
      function paint(rows, state) {
        status.textContent = state;
        if (state === '${CHECKS_LOST}') { status.setAttribute('data-lost', ''); } else { status.removeAttribute('data-lost'); }
        var active = document.activeElement, held = active && active.getAttribute && active.getAttribute('data-check-key'), top = list.scrollTop;
        list.textContent = '';
        rows.forEach(function (row) { if (row.failed) { draw(row, list); } });
        var here = rows.filter(function (row) { return row.here; });
        if (!state && !(rows[0] && rows[0].failed) && here.every(function (row) { return row.level === 'ok'; })) { list.appendChild(make('li', 'data-check-none', 'Nothing to fix here.')); }
        lines(here, '', list);
        var funnels = [], byFunnel = Object.create(null);
        rows.forEach(function (row) {
          if (row.here || row.failed) { return; }
          var key = 'funnel ' + (row.quote || row.quote_name);
          if (!byFunnel[key]) { funnels.push(byFunnel[key] = { key: key, name: row.quote_name || 'Funnel', rows: [] }); }
          byFunnel[key].rows.push(row);
        });
        funnels.forEach(function (funnel) {
          var inside = fold(funnel.key, funnel.name, '', list), count = lines(funnel.rows, funnel.key, inside);
          inside.tail(' · ' + count);
        });
        if (top) { list.scrollTop = top; }
        if (held) {
          Array.prototype.forEach.call(list.querySelectorAll('[data-check-key]'), function (el) {
            if (el.getAttribute('data-check-key') === held) { el.focus(); }
          });
        }
      }
      function waiting(text) {
        wait = text;
        if (checks) { checks.wait = text; }
        render();
      }
      function refresh() {
        var current = ++request;
        if (!section) { render(); return; }
        waiting('Checking…');
        var pending = saveFetch('/api/admin/leadgen/dyn/check/section/' + encodeURIComponent(section) + '?scope=quotes', { credentials: 'same-origin' })
          .then(function (response) {
            if (!response.ok) { throw new Error(); }
            return response.json();
          }).then(function (result) {
            if (current !== request) { return; }
            if (!Array.isArray(result.findings)) { throw new Error(); }
            remote = result.findings;
            if (checks) { checks.found = remote; }
            waiting('');
          }).catch(function () {
            if (current !== request) { return; }
            waiting('${CHECKS_LOST}');
          }).then(function () {
            if (checks && current === request) checks.pending = null;
          });
        if (checks) checks.pending = pending;
      }
      panel.querySelector('[data-check-again]').addEventListener('click', function () {
        if (checks) { checks.again(); }
        refresh();
      });
      // The Studio's own listeners open the menu in the same press.
      if (drawer) {
        document.addEventListener('click', function () { Promise.resolve().then(place); });
        window.addEventListener('resize', place);
        if (saidLine && window.MutationObserver) { new MutationObserver(place).observe(saidLine, { attributes: true, childList: true }); }
        window.addEventListener('scroll', place, true);
      }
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
