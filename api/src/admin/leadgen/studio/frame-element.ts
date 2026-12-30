// WI-52 (integration §13, ruling H-3) · the header, the progress or the footer picked on the canvas. They belong to the
// funnel's frame, not to the section: Content leads to the funnel's layout, Style to what can differ on this screen today.
// P08 W-69c shows and edits those values in [data-frame-here] of the panel named by data-frame-element.

export const frameElementPanel = `<section data-frame-panel hidden aria-label="Page element">
    <div data-frame-title><span aria-hidden="true">▭</span><b data-frame-name></b></div>
    <div class="studio-tabs" role="tablist"><button type="button" class="studio-tab" role="tab" data-frame-tab="Content" aria-selected="false">Content</button><button type="button" class="studio-tab" role="tab" data-frame-tab="Style" aria-selected="true">Style</button></div>
    <div data-frame-view="Content" hidden>
      <p class="form-help">Belongs to the whole funnel, not to this section.</p>
      <button type="button" class="studio-timing-link" data-section-layout>Funnel layout ›</button>
    </div>
    <div data-frame-view="Style">
      <div data-frame-here><span class="form-label">Different here</span>
        <p class="form-help" data-frame-note></p>
        <button type="button" class="studio-timing-link" data-frame-screen>Screen settings ›</button>
      </div>
    </div>
  </section>`;

// The "Used in ..." notice stays in sight: Save asks its question there.
export const frameElementCss = `
[data-builder-studio] .studio-cell-inspector[data-frame-open][data-frame-open] [data-insp-entry]{display:none!important}
[data-builder-studio] [data-frame-title]{display:flex;align-items:center;gap:6px;margin:0 0 8px;font:400 12.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none;color:var(--a-ink)}
[data-builder-studio] [data-frame-title]>span{display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:6px;background:var(--a-tint);color:var(--a-navy);font-size:12px}
[data-builder-studio] [data-frame-panel] [data-frame-tab]{border-radius:6px;padding:3px 8px;font-weight:600}
[data-builder-studio] [data-frame-panel] .form-label{font-size:10.5px;letter-spacing:normal;text-transform:none}`;

/** Runs inside the Studio island, after the screen host: both canvases call pickFrameElement. ES5. */
export const frameElementScript = String.raw`
var frameElementPanel = document.querySelector('[data-frame-panel]');
function setFrameOpen(on) {
  frameElementPanel.hidden = !on;
  setFixedMark(frameElementPanel.parentNode, 'data-frame-open', on);
}
function showFrameTab(name) {
  Array.prototype.forEach.call(frameElementPanel.querySelectorAll('[data-frame-tab]'), function (tab) {
    tab.setAttribute('aria-selected', String(tab.getAttribute('data-frame-tab') === name));
  });
  Array.prototype.forEach.call(frameElementPanel.querySelectorAll('[data-frame-view]'), function (view) {
    view.hidden = view.getAttribute('data-frame-view') !== name;
  });
}
// true: the press was on the header, the progress or the footer, and its panel is open. Two templates mark their header "logo".
function pickFrameElement(target) {
  var region = frameElementPanel && target && target.closest && target.closest(
    '[data-frame-region="header"],[data-frame-region="logo"],[data-frame-region="progress"],[data-frame-region="footer"]');
  if (!region) return false;
  var part = target.closest('[data-question-id]:not([data-question-id^="frame_"])');
  if (part && region.contains(part)) return false;
  var id = region.getAttribute('data-frame-region');
  if (id === 'logo') id = 'header';
  inspectorApi.studio.select(null);
  // A part with a setting that can't be kept stays open with its message.
  if (inspectorApi.studio.selected()) return true;
  // The Section is not what is picked. Layers marks it again on the next pick.
  Array.prototype.forEach.call(document.querySelectorAll('[data-outline-current-section]'), function (row) {
    row.removeAttribute('data-outline-selected');
    row.setAttribute('aria-pressed', 'false');
  });
  frameElementPanel.setAttribute('data-frame-element', id);
  frameElementPanel.querySelector('[data-frame-name]').textContent = { header: 'Header', progress: 'Progress', footer: 'Footer' }[id];
  frameElementPanel.querySelector('[data-frame-note]').textContent = id === 'footer'
    ? 'The footer has no setting for one screen. The funnel layout says where it shows.' : 'Screen settings, under Look, changes it on this screen only.';
  frameElementPanel.querySelector('[data-frame-screen]').hidden = id === 'footer';
  showFrameTab('Style');
  setFrameOpen(true);
  return true;
}
if (frameElementPanel) {
  if (inspectorApi.on) inspectorApi.on('populate', function () { setFrameOpen(false); });
  frameElementPanel.addEventListener('click', function (event) {
    var tab = event.target.closest('[data-frame-tab]');
    if (tab) showFrameTab(tab.getAttribute('data-frame-tab'));
    if (!event.target.closest('[data-frame-screen]')) return;
    inspectorApi.screens.open('screen-settings');
    var look = document.querySelector('[data-insp-entry="screen-settings"] [data-insp-tab-btn="Look"]');
    if (look) look.click();
  });
}
`;
