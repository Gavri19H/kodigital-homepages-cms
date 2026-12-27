// T133, the newer editor only: the delete question of a funnel, and what Settings says and keeps. Parts of the board
// island in funnel.ts (its req, renderGuard, funnelByPublic, reloadPage, fsById and fsettings). ES5.

export const DELETE_FUNNEL_SCRIPT = String.raw`  function deleteFunnel(pub) {
    var f = funnelByPublic(pub), base = API + '/quotes/' + encodeURIComponent(quoteId);
    if (!f) { return; }
    function count(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }
    function quoted(list) { return list.map(function (name) { return '“' + name + '”'; }).join(', '); }
    // Read now, not from the page: the pages of every version, and the rules beside the board.
    Promise.all([base + '/structure?all_pages=1', base + '/routing-rules'].map(function (url) {
      return req('GET', url, undefined, null, AbortSignal.timeout(15000));
    })).then(function (res) {
      var now = res[0].ok && ((res[0].body && res[0].body.funnels) || []).filter(function (item) { return item.public_id === pub; })[0];
      if (!now || !Array.isArray(now.all_pages) || !res[1].ok || !res[1].body || !Array.isArray(res[1].body.items)) { throw new Error(); }
      var pages = now.all_pages, screens = {}, named = [], other = 0;
      pages.forEach(function (page) {
        page.screens.forEach(function (id) { screens[id] = 1; });
        if (!page.name) { other++; } else if (named.indexOf(page.name) === -1) { named.push(page.name); }
      });
      var gone = named.length ? 'Its ' + (named.length === 1 ? 'page ' : 'pages ') + quoted(named) + (other ? ' and ' + other + ' without a name' : '') +
        (named.length + other === 1 ? ' is' : ' are') + ' gone for good.' : 'Everything in it is gone for good.';
      var left = res[1].body.items.filter(function (rule) { return rule.target_funnel_id === f.id && rule.status !== 'active'; })
        .sort(function (a, b) { return a.priority - b.priority; }).map(function (rule) { return rule.rule_name; });
      renderGuard([
        'It has ' + count(now.variants.length, 'version') + ': ' + count(pages.length, 'page') + ' with ' + count(Object.keys(screens).length, 'screen') + '.',
        gone, 'The screens stay in Sections.'
      ].concat(left.length ? ['Switched-off rules that send visitors here stay, but then lead to no funnel: ' + quoted(left.slice(0, 3)) +
        (left.length > 3 ? ' and ' + (left.length - 3) + ' more' : '') + '.'] : []),
      'Delete “' + f.name + '” for good?', function () { removeFunnel(pub, f.name); });
    }).catch(function () { showInlineErr(null, 'No answer from the server. Nothing was deleted. Try again.'); });
  }
  function removeFunnel(pub, name) {
    req('DELETE', API + '/funnels/' + encodeURIComponent(pub), undefined, null, AbortSignal.timeout(15000)).then(function (res) {
      var why = res.status === 409 && res.body && res.body.reasons;
      if (Array.isArray(why) && why.length) {
        renderGuard(why.map(function (item) {
          return item.code === 'rule' ? 'Change the rule “' + item.rule + '” first.' : item.code === 'test' ? 'Stop its A/B test first.' : 'Make another funnel the default first.';
        }), '“' + name + '” can’t be deleted');
        return;
      }
      if (!res.ok) { showInlineErr(null, 'Not deleted. Try again.'); return; }
      reloadPage();
    }, function () { showInlineErr(null, 'No answer from the server. Reload the page to see whether “' + name + '” is still there.'); });
  }
`;

export const SETTINGS_SCRIPT = String.raw`
  var fsLast = ''; // the funnel shown last: Settings stays on it when the board is drawn again
  // One line for a refusal: under its field, else left of Save. A closed fold opens for it.
  function fsSay(text, field) {
    var line = fsettingsEl && fsettingsEl.querySelector('[data-fs-error]');
    if (!line) { return; }
    line.textContent = text;
    line.hidden = !text;
    if (!text) { return; }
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
  // A closed fold says that something in it is set.
  function fsMarks() {
    if (!fsettingsEl) { return; }
    function on(id) { var el = fsById(id); return !!el && (el.type === 'checkbox' ? el.checked : !!el.value.trim()); }
    var sets = { lander: ['lg-lander-enabled', 'lg-lander-popup', 'lg-lander-headline', 'lg-lander-sub', 'lg-lander-hero'],
      tracking: ['lg-funnel-meta-pixel', 'lg-funnel-bot-check', 'lg-show-prior-answers'] };
    Object.keys(sets).forEach(function (key) {
      var mark = fsettingsEl.querySelector('[data-fs-fold="' + key + '"] [data-fs-set]');
      if (mark) { mark.textContent = sets[key].some(on) ? 'Set' : ''; }
    });
  }
  function fsEdited(ev) {
    if (!fsettingsEl || !ev.target || !ev.target.closest || !ev.target.closest('[data-funnel-settings]')) { return; }
    fsMarks();
    if (!fsettings || !fsettings.writing) { fsSay(''); }
  }
  document.addEventListener('input', fsEdited);
  document.addEventListener('change', fsEdited);
  // The line for a refused write of Settings, and the field it belongs to. Never the server's words.
  function fsRefusal(res) {
    var fields = (res.body && res.body.fields) || {}, error = new Error('Not saved. Try again.');
    var known = { auction_id: ['lg-auction-id', 'This auction is gone. Pick another.'], funnel_design_id: ['lg-funnel-design', 'This design is gone. Pick another.'],
      meta_pixel_id: ['lg-funnel-meta-pixel', 'Enter the number from Meta Events Manager.'] };
    Object.keys(known).some(function (key) {
      if (!fields[key]) { return false; }
      error = new Error(known[key][1]); error.field = fsById(known[key][0]);
      return true;
    });
    if (res.status === 409 || res.status === 412) { error = new Error('Changed in another window. Copy your change, reload, then save again.'); }
    error.unsure = res.status >= 500 || (res.ok && !res.body);
    return error;
  }
  // One write of Settings. What was sent and not surely answered stays in "unsure".
  function fsSend(method, url, body, unsure) {
    var keys = Object.keys(body).filter(function (key) { return body[key] !== undefined; });
    function settled(sure) { keys.forEach(function (key) { if (sure) { delete unsure[key]; } else { unsure[key] = true; } }); }
    return req(method, url, body, null, AbortSignal.timeout(15000)).then(function (res) {
      if (res.ok && res.body) { settled(true); return res; }
      var error = fsRefusal(res);
      if (error.unsure) { settled(false); }
      if (res.ok) { error.message = 'Save not confirmed. Try again.'; }
      throw error;
    }, function () { settled(false); throw new Error('Save not confirmed. Try again.'); });
  }
`;
