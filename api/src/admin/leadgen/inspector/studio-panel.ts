import { fixedMarkScript } from "./fixed-mark";

// The offer, theme and connection forms own their own records, validation
// and Save. Keep their documents isolated and mounted across selections so
// changing a panel neither submits a form nor discards an unfinished edit.
export const studioPanel = `<section data-funnel-panel hidden aria-labelledby="studio-panel-title">
  <header><b id="studio-panel-title"></b>
    <a data-panel-open target="_blank" rel="noopener" aria-label="Open in new tab" hidden>↗</a>
    <button type="button" data-panel-close aria-label="Close panel">×</button>
  </header>
  <select data-panel-quote aria-label="Funnel" hidden></select>
  <p role="status" data-panel-status></p>
</section>`;

export const studioPanelScript = `
(function () {
  var nav = document.querySelector('.studio-funnel');
  var panel = document.querySelector('[data-funnel-panel]');
  var inspector = window.__LG_INSPECTOR__;
  if (!nav || !panel || !inspector) return;
  var title = panel.querySelector('#studio-panel-title');
  var status = panel.querySelector('[data-panel-status]');
  var open = panel.querySelector('[data-panel-open]');
  var picker = panel.querySelector('[data-panel-quote]');
  var close = panel.querySelector('[data-panel-close]');
  var frames = [];
  var active = null;
  var selected = null;
  var revision = 0;

  ${fixedMarkScript}
  var grid = panel.closest('.builder-grid');
  function setPanelOpen(on) {
    panel.hidden = !on;
    setFixedMark(grid, 'data-funnel-open', on);
  }
  function hide() {
    revision++;
    if (selected) selected.setAttribute('aria-pressed', 'false');
    selected = null;
    if (active) active.hidden = true;
    active = null;
    setPanelOpen(false);
    picker.hidden = open.hidden = true;
  }
  function back() {
    var button = selected;
    hide();
    if (button) button.focus();
  }
  close.addEventListener('click', back);
  panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') back(); });
  if (inspector.on) inspector.on('populate', hide);
  document.addEventListener('click', function (e) {
    if (selected && e.target.closest && e.target.closest('[data-insp-screen],[data-section-design],[data-outline-row]')) hide();
  }, true);

  function show(url) {
    if (active) active.hidden = true;
    open.setAttribute('href', url);
    open.hidden = false;
    active = frames.filter(function (frame) { return frame.getAttribute('src') === url; })[0];
    if (!active) {
      var frame = document.createElement('iframe');
      frame.setAttribute('title', title.textContent);
      frame.setAttribute('src', url);
      frame.addEventListener('load', function () {
        var doc = frame.contentDocument;
        if (doc && doc.documentElement) doc.documentElement.setAttribute('data-studio-embed', '');
        if (frame === active) status.textContent = '';
      });
      frames.push(frame);
      active = frame;
      panel.appendChild(frame);
    } else {
      active.hidden = false;
      status.textContent = '';
    }
  }
  function offerUrl(kind, ids) {
    var e = encodeURIComponent;
    if (kind === 'offer' && ids.offer) return '/admin/leadgen/offers/' + e(ids.offer) + '/edit';
    if (kind === 'auction' && ids.auction) return '/admin/leadgen/auction/' + e(ids.auction) + '/edit';
    if (kind === 'rules' && ids.auction) return '/admin/leadgen/auction/' + e(ids.auction) + '/edit?tab=rules&screen=scr-funnel-offer-rules';
    if (kind === 'productOffer' && ids.productOffer) return '/admin/leadgen/dyn/l8/offers/' + e(ids.productOffer);
    if (kind === 'productSplit' && ids.productSplit) return '/admin/leadgen/dyn/l8/auctions/' + e(ids.productSplit);
    return null;
  }
  function quotes() {
    var ref = new URLSearchParams(window.location.search).get('quote_id');
    if (ref) return Promise.resolve([{ public_id: ref }]);
    return inspector.m08 && inspector.m08.funnels ? inspector.m08.funnels() : Promise.resolve([]);
  }
  function showQuote(ref) {
    var screen = selected.getAttribute('data-fo-screen-link') || 'scr-build-path';
    var tab = selected.getAttribute('data-panel-tab') || 'templates';
    show('/admin/leadgen/quotes/' + encodeURIComponent(ref) + '/edit?screen=' + screen + '#tab=' + tab);
  }
  picker.addEventListener('change', function () { showQuote(picker.value); });

  nav.addEventListener('click', function (event) {
    var button = event.target.closest('[data-funnel-row]');
    if (!button || button.hasAttribute('data-insp-screen')) return;
    hide();
    selected = button;
    var ticket = revision;
    var kind = button.getAttribute('data-offer-page-link');
    var fallback = button.getAttribute('data-panel-url');
    title.textContent = button.querySelector('[data-funnel-label]').textContent;
    button.setAttribute('aria-pressed', 'true');
    setPanelOpen(true);
    status.textContent = 'Loading…';
    panel.parentNode.scrollTop = 0;
    close.focus();
    if (kind === 'quote' || button.hasAttribute('data-fo-screen-link')) {
      quotes().then(function (rows) {
        if (ticket !== revision) return;
        if (!rows.length) {
          if (fallback) show(fallback);
          else status.textContent = 'No linked funnel';
          return;
        }
        picker.textContent = '';
        rows.forEach(function (row) {
          var option = document.createElement('option');
          option.value = row.public_id;
          option.textContent = row.name || row.public_id;
          picker.appendChild(option);
        });
        picker.hidden = rows.length < 2;
        showQuote(rows[0].public_id);
      }, function () { if (ticket === revision) status.textContent = 'Funnels unavailable'; });
    } else if (!kind || kind === 'offersList' || !inspector.offerViewIds) {
      show(fallback);
    } else {
      inspector.offerViewIds().then(function (ids) {
        if (ticket === revision) show(offerUrl(kind, ids) || fallback);
      }, function () { if (ticket === revision) show(fallback); });
    }
  });
}());`;
