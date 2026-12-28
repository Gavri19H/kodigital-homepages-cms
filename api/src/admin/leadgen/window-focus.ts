// One rule for every window of the LeadGen editor, by keyboard: when it opens, the cursor goes in; when it closes, the
// cursor goes back to the button that opened it. Included once, by the two page shells in ui.ts, like clip-reveal.ts and
// for the same reason (the admin shell also serves the Conversions pages).
//
// The windows keep their own code and open and close as they always did: this handles no key and presses nothing. It
// only moves a cursor that was left behind:
//  - opened, and the cursor is not inside: to the first field, else to Cancel or Close.
//  - closed, and the cursor is nowhere: to the opener. Drawn anew: to the same button. Hidden in a closed group or menu: to
//    its heading, or to where the cursor was before, the button of the menu. Gone (Delete): to the first thing still there
//    in the same list. Save, switched off only while its save runs: nowhere, the end of the save puts the cursor on it.
//
// No comments in the emitted script (see clip-reveal.ts). ES5, ASCII.

// The one list. A new kind of window: mark it role="dialog", or name it here.
const WINDOWS = `dialog,[role="dialog"],#lg-bk-form,#lg-publish-confirm`;
// The Funnel settings standing in the panel are part of the page: their Cancel puts the saved values back and leaves them
// there, so they never open or close. The same settings opened over the page are a window.
const IN_PLACE = `[data-insp-widget-slot] [data-funnel-settings]`;
export const LG_WINDOW_FOCUS_SCRIPT = `
(function () {
  if (window.lgWindowFocus || !window.MutationObserver || !window.addEventListener) { return; }
  window.lgWindowFocus = true;
  var WINDOWS = '${WINDOWS}';
  var STOPS = 'a[href],button,input,select,textarea,summary,[tabindex]';
  var trail = [];
  var open = [];
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
  function isOpen(win) {
    if (!win.isConnected || win.matches('${IN_PLACE}')) { return false; }
    if (win.tagName === 'DIALOG') { return win.hasAttribute('open'); }
    return !win.hidden && !win.classList.contains('hidden') && !win.classList.contains('lg-hidden') &&
      win.getAttribute('aria-hidden') !== 'true' && win.style.display !== 'none';
  }
  function shown(el) {
    if (!el || !el.isConnected || (el.checkVisibility && !el.checkVisibility())) { return false; }
    var box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && window.getComputedStyle(el).visibility !== 'hidden';
  }
  function usable(el) { return shown(el) && !el.disabled && el.tabIndex >= 0; }
  function stops(root) { return Array.prototype.filter.call(root.querySelectorAll(STOPS), usable); }
  function words(el) { return (el.textContent || '').replace(/\\s+/g, ' ').trim(); }
  function sign(el) {
    var data = [];
    each(el.attributes, function (a) { if (a.name === 'id' || a.name === 'aria-label' || a.name.indexOf('data-') === 0) { data.push(a.name + '=' + a.value); } });
    return el.tagName + '|' + data.sort().join('|') + '|' + words(el);
  }
  function remember(el) {
    if (!el || el === document.body || !el.closest) { return; }
    var parents = [];
    for (var p = el.parentElement; p && p !== document.body && p.tagName !== 'MAIN'; p = p.parentElement) { parents.push(p); }
    trail.push({ el: el, parents: parents, sign: sign(el) });
    if (trail.length > 12) { trail.shift(); }
  }
  function leave(el) { return /^(cancel|close)$/i.test(el.getAttribute('aria-label') || words(el)); }
  function enter(win) {
    var list = stops(win);
    var to = list.filter(function (el) { return el.hasAttribute('autofocus'); })[0] ||
      list.filter(function (el) { return /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !/^(checkbox|radio|file)$/.test(el.type); })[0] ||
      list.filter(leave)[0] || list[0];
    if (!to) { to = win; win.setAttribute('tabindex', '-1'); }
    to.focus();
  }
  function near(from) {
    if (usable(from.el)) { return from.el; }
    for (var i = 0; i < from.parents.length; i++) {
      var p = from.parents[i];
      if (!p.isConnected) { continue; }
      var list = stops(p);
      var same = list.filter(function (el) { return sign(el) === from.sign; })[0];
      if (same) { return same; }
      if (p.tagName === 'DETAILS' && !p.open && usable(p.querySelector('summary'))) { return p.querySelector('summary'); }
      if (list[0] && !from.el.isConnected) { return list[0]; }
    }
    return null;
  }
  function giveBack(path) {
    for (var i = path.length - 1; i >= 0; i--) {
      var to = near(path[i]);
      if (to) { to.focus(); return; }
      if (path[i].el.lgSaveRunning) { return; }
    }
  }
  function check(win, quiet) {
    var entry = open.filter(function (e) { return e.win === win; })[0];
    if (isOpen(win) === !!entry) { return; }
    if (!entry) {
      open.push({ win: win, path: trail.filter(function (f) { return !win.contains(f.el); }) });
      if (!quiet) { setTimeout(function () { if (isOpen(win) && !win.contains(document.activeElement)) { enter(win); } }, 0); }
      return;
    }
    open.splice(open.indexOf(entry), 1);
    setTimeout(function () {
      var at = document.activeElement;
      if (!at || at === document.body || !shown(at)) { giveBack(entry.path); }
    }, 0);
  }
  document.addEventListener('focusin', function (e) { remember(e.target); }, true);
  document.addEventListener('click', function (e) { if (e.isTrusted && e.target.closest) { remember(e.target.closest(STOPS)); } }, true);
  new MutationObserver(function (records) {
    records.forEach(function (r) {
      if (r.type === 'attributes') { if (r.target.matches(WINDOWS)) { check(r.target); } return; }
      each(r.addedNodes, function (node) {
        if (node.nodeType !== 1) { return; }
        if (node.matches(WINDOWS)) { check(node); }
        each(node.querySelectorAll(WINDOWS), function (win) { check(win); });
      });
    });
    open.slice().forEach(function (entry) { check(entry.win); });
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'open', 'aria-hidden'] });
  each(document.querySelectorAll(WINDOWS), function (win) { check(win, true); });
}());
`;
