import { checkListScript } from "../dynamic/check/panel";
import { LAUNCH_PASSES } from "./shared";

/** Launch, Status: the list under Check. The one place that draws it, at first load too. Runs inside the editor's own script (funnel.ts)
 *  and uses its helpers. Each row keeps the marks and, hidden, the whole wording that the question, build-checklist.ts and r6/p15.ts read. */
export const launchCheckScript = String.raw`
  ${checkListScript}
  var PASSED = ${JSON.stringify(LAUNCH_PASSES)};
  var checkRefused = false;
  var NOT_PUBLISHED = 'Not published. Fix the errors below.';

  // The funnel on the board that has this version, or null: its settings can't be opened from here.
  function versionFunnel(variant) {
    return ((readBlob('lg-board-data') || {}).funnels || []).filter(function (f) {
      return (f.variant_public_ids || [f.active_variant_public_id]).indexOf(variant) >= 0;
    })[0] || null;
  }

  function checkBlockWords(b, short) {
    if (short && b.variant_id) {
      var funnel = versionFunnel(b.variant_id), many = ((readBlob('lg-board-data') || {}).funnels || []).length > 1;
      return (funnel && many ? funnel.name + ', version ' : 'Version ') + b.variant_name + ': The auction is not set up right';
    }
    var fields = (b.fields || []).map(function (field) { return b.code === 'offer_ineligible' ? eligibilityLabel(field) : field; });
    var names = short ? [b.section_name, b.offer_name].filter(Boolean).join(' · ') : '';
    var label = !short ? preflightCodeLabel(b.code)
      : b.code === 'missing_required_provider_fields' ? (names ? 'r' : 'R') + 'equired fields missing'
      : b.code === 'auction_config_invalid' ? 'The auction is not set up right' : preflightCodeLabel(b.code);
    label += fields.length ? ': ' + fields.join(', ') : '';
    if (short) return (names ? names + ': ' : '') + label;
    return (b.section_name ? 'Section: ' + b.section_name + ' · ' : '') + (b.offer_name ? 'Offer: ' + b.offer_name + ' · ' : '') + label;
  }

  // This list's words. An empty answer leaves the line to checkList.
  function launchCheckWords(row, text) {
    var m;
    if (row.words) return row.words;
    if (row.rule === 'price_list_coupon') return '';
    if (row.single) return "One check didn't run.";
    if (row.rule === 'lander_closed') {
      return /This funnel is on the older engine, which has no opening lander\.$/.test(text)
        ? 'The older engine has no opening lander.' : 'Opening lander never shows. Check text and pop-up.';
    }
    if (row.key.indexOf('live_change.version.') === 0 && (m = /^Version (.*?) of .* has no visitors now\./.exec(text))) {
      return 'Version ' + m[1] + ': No visitors. Check screens before launch.';
    }
    if (row.path === 'theme.palette.accent' && (m = /^(Accent .*? is too pale for the winner card):/.exec(text))) return m[1] + '.';
    if (row.path.indexOf(OVERLAP_PATH) === 0 && (m = /^.* — '(.*)' is stored twice,/.exec(text))) {
      return m[1] + ' stands on the shared page and on page 2.';
    }
    if ((m = /^Checkout offer has no payment keys(?: \((.*)\))?: visitors the split sends to it cannot pay\.$/.exec(text))) {
      return (m[1] || 'Checkout') + ' has no payment keys. Visitors sent by the split cannot pay.';
    }
    var labels = {
      rule_never_matches: 'Rule cannot match. Check the available answers.',
      returning_link: 'Link needs Remember progress.',
      popup_never_opens: 'No button or answer opens this pop-up.',
      raw_code: 'Unknown value. Visitors see the code.',
      lost_partner_field: 'The partner no longer receives a required field.',
      nothing_after_payment: 'Add a next step after payment.',
      email_before_checkout: 'Ask for email before checkout.',
      jump_past_routing: 'This jump skips a routing rule.',
      jump_to_skipped: 'This jump may lead to a hidden screen.',
      lead_condition: 'Lead condition uses a removed answer.',
      deleted_question: 'This rule uses a deleted question.',
      payment_keys: 'Checkout has no payment keys.'
    };
    return labels[row.rule] || text;
  }

  // Funnel and version, where the finding names them.
  function checkNames(text) {
    var m = /^“(.*)” \(variant (.*?)\): /.exec(text);
    if (m) return m[1] + ', version ' + m[2] + ': ';
    if ((m = /^Version (.*?) of (.*) has no visitors now\./.exec(text))) return m[2] + ', version ' + m[1] + ': ';
    if ((m = /^Page 1 of '(.*)'(.*?) — '.*' is stored twice,/.exec(text))) {
      var version = /variant ([^)]*)/.exec(m[2]);
      return m[1] + (version ? ', version ' + version[1] : '') + ': ';
    }
    return '';
  }

  function launchCheckLines(preflight) {
    var rows = (preflight.blocks || []).filter(Boolean).map(function (b) {
      return { block: b, rule: '', path: '', key: 'block ' + JSON.stringify(b), level: 'block', message: checkBlockWords(b, false), words: checkBlockWords(b, true) };
    }).concat((preflight.problems || []).filter(function (p) { return p && p.path !== 'activation.check.live_change.engine'; }).map(function (p) {
      var path = String(p.path || ''), key = path.indexOf('activation.check.') === 0 ? path.slice('activation.check.'.length) : '';
      var rule = key.split('.')[0];
      var single = key.indexOf('unavailable.') === 0 || rule === 'destinations_unavailable' || rule === 'check_failed';
      return { problem: p, rule: rule, path: path, key: key, single: single, lost: key === 'unavailable', fix_url: p.fix_url || '',
        level: p.severity === 'error' ? 'block' : 'warning', message: String(p.message || '') };
    }));
    var lines = checkList([], [], rows, null, null, launchCheckWords), said = Object.create(null);
    lines.forEach(function (line) { if (!line.offer) said[line.said] = (said[line.said] || 0) + 1; });
    lines.forEach(function (line) {
      if (line.offer || said[line.said] < 2) return;
      var names = checkNames(line.message.replace(/^Old finding on a live funnel: /, ''));
      if (names) line.said = names + line.said.replace(/^Version .*?: /, '');
    });
    return lines;
  }

  function checkMake(tag, name, text) {
    var el = document.createElement(tag);
    if (name) el.setAttribute(name, '');
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function checkMark(level) {
    var icon = checkMake('span', 'data-check-icon', level === 'ok' ? '✓' : '!');
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', { block: 'Error', warning: 'Warning', ok: 'Passed' }[level]);
    return icon;
  }

  function checkWords(text) {
    var said = checkMake('span', 'data-check-said', text);
    said.setAttribute('title', text);
    return said;
  }

  function checkFix(line, href, label) {
    var own = '/admin/leadgen/quotes/' + encodeURIComponent(quotePublicId) + '/edit';
    if (!href || String(href).split(/[?#]/)[0] === own) return;
    var a = checkMake('a', 'data-check-fix', label);
    a.setAttribute('href', href);
    line.appendChild(a);
  }

  function checkJump(line, place) {
    var jump = publishReasonFixNode({ target: { tab: place.tab, sel: place.sel, label: 'Fix ›' } });
    jump.className = '';
    jump.setAttribute('data-check-fix', '');
    return line.appendChild(jump);
  }

  function checkRow(row) {
    var line = checkMake('li'), whole = checkMake('span', '', row.message);
    line.setAttribute('data-level', row.level);
    // First in the row: the older readers take a row's first span.
    whole.className = 'lg-problem-msg';
    var lander = row.rule === 'lander_closed' && row.message.includes('Show lander as a pop-up on dynamic pages');
    if (lander) whole.setAttribute('popover', 'auto');
    else whole.hidden = true;
    line.appendChild(whole);
    if (row.lost) line.setAttribute('data-check-unavailable', '');
    else line.appendChild(checkMark(row.level));
    if (row.rule === 'deleted_destination' || row.rule === 'lead_condition' || row.rule === 'checkout_not_connected') line.setAttribute('data-check-wrap', '');
    line.appendChild(checkWords(row.said));
    if (lander) {
      var info = checkMake('button', 'data-lander-info');
      info.type = 'button';
      info.setAttribute('aria-label', 'Opening lander details');
      info.popoverTargetElement = whole;
      line.appendChild(info);
    }
    if (row.block) {
      var links = row.block.fix_links || {};
      line.className = 'lg-preflight-block';
      line.setAttribute('data-preflight-code', row.block.code || '');
      checkFix(line, links.section_mapping, 'Fix ›');
      checkFix(line, links.offer_schema, 'Offer ›');
      if (row.block.variant_id && versionFunnel(row.block.variant_id)) {
        checkJump(line, { tab: 'builder', sel: '#lg-auction-id' }).setAttribute('data-auction-version', row.block.variant_id);
      }
      return line;
    }
    line.setAttribute('data-problem-severity', row.problem.severity || '');
    line.setAttribute('data-problem-path', row.path);
    var place = overlapFixTarget(row.path);
    if (place) checkJump(line, place);
    else checkFix(line, row.fix_url, 'Fix ›');
    return line;
  }

  function checkFold(key, text, open, level) {
    var line = checkMake('li', 'data-check-fold'), fold = checkMake('details'), head = checkMake('summary'), rows = checkMake('ul');
    fold.setAttribute('data-check-key', key);
    fold.open = open.indexOf(key) >= 0;
    if (level) { line.setAttribute('data-level', level); head.appendChild(checkMark(level)); }
    head.appendChild(checkWords(text));
    fold.appendChild(head);
    fold.appendChild(rows);
    line.appendChild(fold);
    return { line: line, rows: rows };
  }

  // Draws the last answer whole. The list stays open or closed as it is, and so does each fold that is still there.
  function drawLaunchCheck(panel, preflight) {
    var open = Array.prototype.filter.call(panel.querySelectorAll('details'), function (fold) { return fold.open; })
      .map(function (fold) { return fold.getAttribute('data-check-key'); });
    var list = checkMake('ul', 'data-check-rows');
    list.setAttribute('aria-label', 'Findings');
    if (!preflight) {
      panel.setAttribute('data-preflight-state', 'unknown');
      var lost = checkMake('li', 'data-check-unavailable');
      lost.appendChild(checkWords("The check couldn't run. Try again."));
      list.appendChild(lost);
    } else {
      var lines = launchCheckLines(preflight), folds = Object.create(null), order = [];
      var blocked = !preflight.ok || (preflight.problems || []).some(function (p) { return p && p.severity === 'error'; });
      panel.setAttribute('data-preflight-state', blocked ? 'blocked' : 'pass');
      ['block', 'warning'].forEach(function (level) {
        lines.forEach(function (line) {
          if (line.level !== level) return;
          if (!line.offer || level === 'block') { list.appendChild(checkRow(line)); return; }
          var key = 'offer ' + line.offer.id;
          if (!folds[key]) { folds[key] = { name: line.offer.name, lines: [] }; order.push(key); }
          folds[key].lines.push(line);
        });
      });
      if (!lines.length && !blocked) list.appendChild(checkMake('li', 'data-check-none', 'Nothing to fix.'));
      order.forEach(function (key) {
        var count = folds[key].lines.length;
        var fold = checkFold(key, '“' + folds[key].name + '”: ' + count + ' unchecked id' + (count === 1 ? '' : 's'), open, 'warning');
        folds[key].lines.forEach(function (line) { fold.rows.appendChild(checkRow(line)); });
        list.appendChild(fold.line);
      });
      if (!blocked) {
        // The refusal goes with its errors. Any other sentence stays.
        var refusal = byId('lg-quote-error');
        if (refusal && refusal.textContent === NOT_PUBLISHED) refusal.hidden = true;
        var passed = checkFold('passed', PASSED.length + ' passed', open, 'ok');
        PASSED.forEach(function (check) {
          var line = checkMake('li');
          line.setAttribute('data-preflight-check', check.id);
          line.appendChild(checkWords(check.label));
          passed.rows.appendChild(line);
        });
        list.appendChild(passed.line);
      }
    }
    clearChildren(panel);
    panel.appendChild(list);
  }

  function renderPreflight(preflight) {
    var panel = byId('lg-preflight-panel');
    if (!panel || !preflight) { return; }
    checkRefused = false;
    drawLaunchCheck(panel, preflight);
    updatePublishBadge(preflight);
  }

  // The refusal stands left of Save where the name stays whole, or a cut one keeps 240 px; else in its own row under the head. Every other sentence stays there.
  function placeRefusal() {
    var line = byId('lg-quote-error'), save = byId('lg-variant-save'), head = root.querySelector('.lg-editor-head'), title = byId('lg-quote-title');
    if (!line || !save || !head || !title || save.parentNode !== head) return;
    if (line.parentNode === head) head.parentNode.insertBefore(line, head.nextSibling);
    if (line.hidden || line.textContent !== NOT_PUBLISHED || window.innerWidth <= 640) return;
    head.insertBefore(line, save);
    if (title.scrollWidth > title.clientWidth && title.clientWidth < 240 || head.scrollWidth > head.clientWidth) head.parentNode.insertBefore(line, head.nextSibling);
  }
  window.addEventListener('resize', placeRefusal);
  // 'Unsaved changes' beside it comes and goes.
  if (window.ResizeObserver) [byId('lg-quote-title'), root.querySelector('.studio-unsaved')].forEach(function (el) { if (el) new ResizeObserver(placeRefusal).observe(el); });

  function checkToggle() { return document.querySelector('#lg-publish-check [data-check-toggle]'); }

  function showLaunchCheck(open) {
    var panel = byId('lg-preflight-panel'), button = checkToggle();
    if (!panel || !button) return;
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Close check' : 'Open check ›';
  }

  // The list open, its top in sight: under the page's head where that one stays in place.
  function standAtLaunchCheck() {
    var button = checkToggle();
    showLaunchCheck(true);
    if (!button) return;
    var head = root.querySelector('.lg-editor-head');
    function under() { return Math.max(0, head ? head.getBoundingClientRect().bottom : 0); }
    var top = button.getBoundingClientRect().top;
    if (top < under() || top > window.innerHeight / 2) {
      button.style.scrollMarginTop = '8px';
      button.scrollIntoView({ block: 'start', inline: 'nearest' });
      if (button.getBoundingClientRect().top < under()) {
        button.style.scrollMarginTop = under() + 8 + 'px';
        button.scrollIntoView({ block: 'start', inline: 'nearest' });
      }
    }
    button.focus({ preventScroll: true });
  }

  if (checkToggle()) checkToggle().addEventListener('click', function () { showLaunchCheck(byId('lg-preflight-panel').hidden); });
`;
