// T133, the newer editor only: the delete question of a funnel, and what Settings says and keeps. Parts of the board
// island in funnel.ts (its req, renderGuard, funnelByPublic, reloadPage, fsById and fsettings). ES5.

import { CHANGED_ELSEWHERE } from "../save-fetch";

export const DELETE_FUNNEL_SCRIPT = String.raw`  function deleteFunnel(pub) {
    var f = funnelByPublic(pub), base = API + '/quotes/' + encodeURIComponent(quoteId);
    if (!f) { return; }
    function count(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }
    // At most three names, each on its own line and cut only where that line ends (whole in its title); the rest is counted.
    function names(list) {
      var shown = list.slice(0, 3), rest = list.length - shown.length, line = Math.min(360, window.innerWidth - 48) - 24;
      return shown.map(function (name, i) {
        var last = i === shown.length - 1, after = last ? (rest ? ' and ' + rest + ' more' : '') + '.' : ',';
        return ['“', { name: name, wide: line - 6 - guardWidth('“”' + after) }, '”' + after];
      });
    }
    var title = ['Delete “', { name: f.name, wide: 190, bold: true }, '” for good?'];
    function unread(what) {
      renderGuard(['Its ' + what + ' couldn’t be read. Try again.'], title, function () { deleteFunnel(pub); }, 'Try again');
    }
    // Read now, not from the page: the pages of every version, and the rules beside the board.
    Promise.all([base + '/structure?all_pages=1', base + '/routing-rules'].map(function (url) {
      return req('GET', url, undefined, null, AbortSignal.timeout(15000)).catch(function () { return { ok: false }; });
    })).then(function (res) {
      var all = res[0].ok && res[0].body && res[0].body.funnels;
      if (!Array.isArray(all)) { unread('pages'); return; }
      var now = all.filter(function (item) { return item.public_id === pub; })[0];
      if (!now) { reloadPage(); return; } // gone already: an earlier Delete whose answer was lost, or another window
      if (!Array.isArray(now.all_pages)) { unread('pages'); return; }
      if (!res[1].ok || !res[1].body || !Array.isArray(res[1].body.items)) { unread('rules'); return; }
      var pages = now.all_pages, screens = {}, named = [], other = 0;
      pages.forEach(function (page) {
        page.screens.forEach(function (id) { screens[id] = 1; });
        if (!page.name) { other++; } else if (named.indexOf(page.name) === -1) { named.push(page.name); }
      });
      var left = res[1].body.items.filter(function (rule) { return rule.target_funnel_id === f.id && rule.status !== 'active'; })
        .sort(function (a, b) { return a.priority - b.priority; }).map(function (rule) { return rule.rule_name; });
      renderGuard(['It has ' + count(now.variants.length, 'version') + ': ' + count(pages.length, 'page') + ' with ' + count(Object.keys(screens).length, 'screen') + '.']
        .concat(named.length ? [(named.length + other === 1 ? 'Page' : 'Pages') + ' gone for good' + (other ? ', ' + other + ' without a name' : '') + ':'].concat(names(named)) : ['Everything in it is gone for good.'],
          ['The screens stay in Sections.'],
          left.length ? ['Switched-off rules left without a funnel:'].concat(names(left)) : []),
      title, function () { removeFunnel(pub, f.name); });
    }).catch(function () { unread('pages'); });
  }
  // The width of a name in the lines of the question. The page's own font, measured before the window stands there.
  function guardWidth(text, bold) {
    var pen = guardWidth.pen || (guardWidth.pen = document.createElement('canvas').getContext('2d'));
    if (!pen) { return 0; }
    pen.font = (bold ? '700 13px ' : '400 11.5px ') + getComputedStyle(document.querySelector('[data-board-guard]')).fontFamily;
    return Math.ceil(pen.measureText(text).width) + 1;
  }
  // A line of the question: words, or words with names in them.
  function guardLine(row, line) {
    [].concat(line).forEach(function (part) {
      if (typeof part === 'string') { row.appendChild(document.createTextNode(part)); return; }
      var name = document.createElement('span');
      name.className = 'lg-guard-name';
      var text = part.name, end = '';
      while (text && guardWidth(text + end, part.bold) > part.wide) { text = text.slice(0, -1).trim(); end = '…'; }
      name.textContent = text + end;
      name.title = part.name;
      row.appendChild(name);
    });
  }
  function removeFunnel(pub, name) {
    function unsure() { showInlineErr(null, 'No answer from the server. Reload the page to see whether “' + name + '” is still there.'); }
    req('DELETE', API + '/funnels/' + encodeURIComponent(pub), undefined, null, AbortSignal.timeout(15000)).then(function (res) {
      var why = res.status === 409 && res.body && res.body.reasons;
      if (Array.isArray(why) && why.length) {
        renderGuard(why.map(function (item) {
          return item.code === 'rule' ? 'Change the rule “' + item.rule + '” first.' : item.code === 'test' ? 'Stop its A/B test first.' : 'Make another funnel the default first.';
        }), '“' + name + '” can’t be deleted');
        return;
      }
      if (res.status >= 500) { unsure(); return; } // it may be deleted
      if (!res.ok && res.status !== 404) { showInlineErr(null, 'Not deleted. Try again.'); return; } // 404: it is gone already
      reloadPage();
    }, unsure);
  }
`;

export const SETTINGS_SCRIPT = String.raw`
  var fsLast = ''; // the funnel shown last: Settings stays on it when the board is drawn again
  // One line for a refusal: under its field, else beside Cancel and Save, or under them. A closed fold opens for it.
  function fsSay(text, field, way) {
    var line = fsettingsEl && fsettingsEl.querySelector('[data-fs-error]');
    if (!line) { return; }
    line.textContent = text;
    line.hidden = !text;
    if (!text) { return; }
    if (way) { line.appendChild(way); }
    if (field) {
      field.parentNode.insertBefore(line, field.nextSibling);
      var fold = field.closest('details');
      if (fold) { fold.open = true; }
      if (field.focus) { field.focus(); }
    } else {
      var foot = fsettingsEl.querySelector('.lg-board-guard-foot');
      foot.insertBefore(line, foot.firstChild);
    }
  }
  // A closed fold says that something in it is set. A long name of an auction stands whole in the list's title.
  function fsMarks() {
    if (!fsettingsEl) { return; }
    function on(id) { var el = fsById(id); return !!el && (el.type === 'checkbox' ? el.checked : !!el.value.trim()); }
    var auction = fsById('lg-auction-id'), picked = auction && auction.selectedOptions[0];
    if (auction) { auction.title = picked && picked.value ? picked.text : ''; }
    var sets = { lander: ['lg-lander-enabled', 'lg-lander-popup', 'lg-lander-headline', 'lg-lander-sub', 'lg-lander-hero'],
      tracking: ['lg-funnel-meta-pixel', 'lg-funnel-bot-check', 'lg-show-prior-answers'] };
    Object.keys(sets).forEach(function (key) {
      var mark = fsettingsEl.querySelector('[data-fs-fold="' + key + '"] [data-fs-set]');
      if (mark) { mark.textContent = sets[key].some(on) ? 'Set' : ''; }
    });
  }
  // A lander picture still on its way would be lost by a Save (board-ab-editor.ts landerPicker): the line goes when it is here.
  function fsWaits() {
    if (!window.__lgLanderWaits || !window.__lgLanderWaits(function () { fsSay(''); })) { return false; }
    fsSay('Wait for the picture, then save.');
    return true;
  }
  function fsEdited(ev) {
    if (!fsettingsEl || !ev.target || !ev.target.closest || !ev.target.closest('[data-funnel-settings]')) { return; }
    fsMarks();
    if (!fsettings || !fsettings.writing) { fsSay(''); }
  }
  document.addEventListener('input', fsEdited);
  document.addEventListener('change', fsEdited);
  // The answer to a Save came late or never: what is stored as it was sent is what this window has read now, and isn't sent again.
  // Anything else keeps what was read before, so the server can tell when another window stored that field since.
  function fsTakeStored(opened, now) {
    var s = [now.settings].concat(now.version_settings || []).filter(function (item) { return item && item.variant_public_id === opened.variant; })[0], unsure = opened.unsure;
    if (!s) { return false; }
    function plain(value) { return value === null || value === undefined ? '' : typeof value === 'string' ? value.trim() : value; }
    Object.keys(unsure).forEach(function (key) {
      var sent = unsure[key].sent, stored = typeof sent === 'boolean' ? !!s[key] : s[key];
      delete unsure[key];
      if (plain(stored) !== plain(sent)) { return; }
      opened.late = true; // stored, and this page doesn't show it yet
      if (key === 'meta_pixel_id') { opened.pixel = plain(sent); }
      else if (key === 'bot_check') { opened.bot = sent; }
      else if (key === 'show_prior_answers') { opened.prior = sent; }
      else { opened.fields[key] = sent; }
    });
    opened.saved = s;
    return true;
  }
  // What is stored now for this funnel, as the page's own data has it.
  function fsRead(opened) {
    return fetch(window.location.href, { credentials: 'same-origin', headers: { 'Accept': 'text/html' }, signal: AbortSignal.timeout(15000) }).then(function (res) {
      if (!res.ok) { throw new Error(); }
      return res.text();
    }).then(function (html) {
      var stored = readBoardBlob(new DOMParser().parseFromString(html, 'text/html').getElementById('lg-board-data'));
      if (!stored || !Array.isArray(stored.funnels)) { throw new Error(); }
      return stored.funnels.filter(function (item) { return item.public_id === opened.funnel; })[0];
    });
  }
  function fsKeep(opened, now) {
    var shown = funnelByPublic(opened.funnel);
    if (!now || !shown || !fsTakeStored(opened, now)) { throw new Error(); }
    shown.settings = now.settings; shown.version_settings = now.version_settings;
  }
  // After a write without a sure answer the page doesn't know what is stored: read it, then go on. Not read: all stays as typed.
  // "keep": what is typed stays, for the next Save.
  function fsReread(then, keep) {
    var opened = fsettings, dialog = fsettingsEl, save = dialog.querySelector('[data-funnel-settings-save]'), body = dialog.querySelector('.lg-fsettings-body');
    function here() { return opened === fsettings && dialog === fsettingsEl; }
    function free() { opened.writing = save.disabled = false; body.removeAttribute('inert'); }
    opened.writing = save.disabled = true;
    body.setAttribute('inert', '');
    fsSay('');
    fsRead(opened).then(function (now) {
      if (!here()) { return; }
      if (keep) { fsKeep(opened, now); return true; }
      var shown = funnelByPublic(opened.funnel);
      fsettings = null;
      if (!now || !shown) { reloadPage(); return; }
      shown.settings = now.settings; shown.version_settings = now.version_settings;
      then();
    }).catch(function () {
      if (here()) { fsSay('The stored values couldn’t be read. Try again.'); }
    }).then(function (kept) {
      free();
      if (kept) { then(); }
    });
  }
  function fsUnsure() { return !!fsettings && !fsettings.writing && Object.keys(fsettings.unsure || {}).length > 0; }
  // The line for a refused write of Settings, and the field it belongs to. Never the server's words.
  // "half": this Save has stored the version already, only the funnel (all of Tracking) is refused.
  function fsRefusal(res, half) {
    var fields = (res.body && res.body.fields) || {}, error = new Error(half ? 'Saved, except Tracking. Try again.' : 'Not saved. Try again.');
    var known = { auction_id: ['lg-auction-id', 'This auction is gone. Pick another.'], funnel_design_id: ['lg-funnel-design', 'This design is gone. Pick another.'],
      meta_pixel_id: ['lg-funnel-meta-pixel', 'Enter the number from Meta Events Manager.'] };
    Object.keys(known).some(function (key) {
      if (!fields[key]) { return false; }
      error = new Error(known[key][1]); error.field = fsById(known[key][0]);
      return true;
    });
    // The two 409s of these routes: the older engine (look/engine-guard.ts explainRefusal) and the lock of a running test (quotes-handlers.ts).
    if (res.status === 409 && res.body) {
      if (res.body.how === 'Use Move to the new engine' && res.body.fix_url) { error = new Error(half ? 'Saved. Tracking needs the new engine first.' : 'This needs the new engine first.'); error.way = engineWay(res.body); }
      else if (res.body.error === 'stop the running A/B test before changing its variants/labels') { error = new Error('Stop its A/B test first.'); }
    }
    if (res.status === 412) { error = new Error('${CHANGED_ELSEWHERE}'); }
    error.unsure = res.status >= 500 || (res.ok && !res.body);
    return error;
  }
  // One write of Settings. What was sent and not surely answered stays in "unsure".
  // "moved": other settings were stored since this window read; the new number is read and the same save goes once more.
  function fsSend(method, url, body, opened, half, again) {
    var unsure = opened.unsure, keys = Object.keys(body).filter(function (key) { return key !== 'read' && body[key] !== undefined; });
    function settled(sure) { keys.forEach(function (key) { if (sure) { delete unsure[key]; } else { unsure[key] = { sent: body[key] }; } }); }
    return req(method, url, body, null, AbortSignal.timeout(15000)).then(function (res) {
      if (res.ok && res.body) { settled(true); return res; }
      if (res.status === 412 && res.body && res.body.moved && (again || 0) < 4) {
        return fsRead(opened).then(function (now) { fsKeep(opened, now); }).catch(function () { throw new Error('The stored values couldn’t be read. Try again.'); }).then(function () {
          var number = method === 'PUT' ? 'content_version' : 'updated_at';
          body.read[number] = opened.saved[number];
          return fsSend(method, url, body, opened, half, (again || 0) + 1);
        });
      }
      var error = fsRefusal(res, half || opened.partialTracking);
      if (error.unsure) { settled(false); error.message = 'Save not confirmed. Try again.'; }
      throw error;
    }, function () { settled(false); throw new Error('Save not confirmed. Try again.'); });
  }
`;
