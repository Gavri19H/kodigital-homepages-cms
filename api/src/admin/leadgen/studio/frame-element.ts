// WI-52 (integration §13, ruling H-3) · the header, the progress or the footer picked on the canvas. They belong to the
// funnel's frame, not to the section: Content leads to the funnel's layout, Style to what can differ on this screen today.
import { SCREEN_FRAME_KEYS } from "../../../public/leadgen/dynamic/l12/area";

export const frameElementPanel = `<section data-frame-panel hidden aria-label="Page element">
    <div data-frame-title><span aria-hidden="true">▭</span><b data-frame-name></b></div>
    <div class="studio-tabs" role="tablist"><button type="button" class="studio-tab" role="tab" data-frame-tab="Content" aria-selected="false">Content</button><button type="button" class="studio-tab" role="tab" data-frame-tab="Style" aria-selected="true">Style</button></div>
    <div data-frame-view="Content" hidden>
      <p class="form-help">Belongs to the whole funnel, not to this section.</p>
      <button type="button" class="studio-timing-link" data-section-layout>Funnel layout ›</button>
    </div>
    <div data-frame-view="Style">
      <div data-frame-here><span class="form-label">Different here</span>
        <div data-frame-visibility></div>
        <div data-frame-values></div>
        <p class="form-help" data-frame-note role="status"></p>
      </div>
    </div>
  </section>`;

// The "Used in ..." notice stays in sight: Save asks its question there.
export const frameElementCss = `
[data-builder-studio] [data-insp-entry=section-settings]:has(>[data-frame-panel]:not([hidden]))>:not([data-frame-panel]){display:none!important}
[data-builder-studio] [data-frame-visibility]{margin-top:9px}
[data-builder-studio] [data-frame-note]:empty,[data-builder-studio] [data-frame-values] [data-look-tab-toggle]{display:none!important}
[data-builder-studio] [data-frame-values] [data-look-tabs]{margin:0!important}
[data-builder-studio] [data-frame-values] [data-look-tab-body]:not([hidden]){display:block;padding-top:0}
[data-builder-studio] [data-frame-values] [data-look-tab-body]>[data-look-key]>span:not([data-look-input],[data-here-dot]){order:-2;flex:1 1 0;min-width:0}
[data-builder-studio] [data-frame-title]{display:flex;align-items:center;gap:6px;margin:0 0 8px;font:400 12.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none;color:var(--a-ink)}
[data-builder-studio] [data-frame-title]>span{display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:6px;background:var(--a-tint);color:var(--a-navy);font-size:12px}
[data-builder-studio] [data-frame-panel] [data-frame-tab]{border-radius:6px;padding:3px 8px;font-weight:600}
[data-builder-studio] [data-frame-panel] .form-label{font-size:10.5px;letter-spacing:normal;text-transform:none}`;

/** Runs inside the Studio island, after the screen host: both canvases call pickFrameElement. ES5. */
export const frameElementScript = String.raw`
var frameElementPanel = document.querySelector('[data-frame-panel]');
var frameSection = document.querySelector('[data-insp-entry="section-settings"]');
var framePick;
// The existing screen widgets can finish loading in either order. Their view owns all edits,
// including while Save runs. Reuse the visibility field itself until the next populate.
function fillFramePanel() {
  var pick = framePick;
  if (!pick || frameElementPanel.hidden) return;
  var note = frameElementPanel.querySelector('[data-frame-note]');
  function viewOf(name) {
    var slot = frameSection.querySelector('[data-insp-control="screen-settings/look/' + name + '"] [data-insp-widget-slot]');
    var unavailable = slot && slot.closest('[data-insp-unavailable]');
    if (unavailable && unavailable.getAttribute('data-insp-unavailable') !== 'Loading…') note.textContent = 'Not loaded. Reload the page.';
    return slot && !unavailable && slot.screenView;
  }
  var flow = viewOf('header');
  var visibility = pick.id === 'progress' ? viewOf('progress') : pick.id === 'footer' ? flow && flow.footer : flow;
  if (visibility && visibility.field) {
    var place = frameElementPanel.querySelector('[data-frame-visibility]');
    if (!place.contains(visibility.field)) place.replaceChildren(visibility.field);
  }
  if (!flow || !flow.frameLooks || pick.view === flow) return;
  pick.view = flow;
  var role = pick.id + '_row';
  var host = frameElementPanel.querySelector('[data-frame-values]');
  var context = canvasFrameContext();
  Promise.resolve(context ? { public_id: context.funnel_public_id } : inspectorApi.funnelContext()).then(function (funnel) {
    return inspectorApi.frameLook(role, funnel.public_id, ${JSON.stringify(SCREEN_FRAME_KEYS)});
  }).then(function (draw) {
    if (framePick !== pick || pick.view !== flow) return;
    if (note.textContent === 'Loading…') note.textContent = '';
    draw(host, flow.frameLooks[role] || {}, function (key, value) {
      var values = flow.frameLooks[role] || {};
      if (value === null) delete values[key];
      else values[key] = value;
      if (Object.keys(values).length) flow.frameLooks[role] = values;
      else delete flow.frameLooks[role];
      inspectorApi.onInput(flow.controlId);
    });
  }).catch(function () {
    if (framePick === pick && pick.view === flow) note.textContent = 'Not loaded. Reload the page.';
  });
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
  var section = sectionProvider.read();
  if (!frameSection || !section) return true;
  inspectorApi.populate('section-settings', section, { owner: 'section' });
  // The Section is not what is picked. Layers marks it again on the next pick.
  Array.prototype.forEach.call(document.querySelectorAll('[data-outline-current-section]'), function (row) {
    row.removeAttribute('data-outline-selected');
    row.setAttribute('aria-pressed', 'false');
  });
  frameElementPanel.setAttribute('data-frame-element', id);
  frameElementPanel.querySelector('[data-frame-name]').textContent = { header: 'Header', progress: 'Progress', footer: 'Footer' }[id];
  frameElementPanel.querySelector('[data-frame-note]').textContent = 'Loading…';
  framePick = { id: id };
  showFrameTab('Style');
  frameElementPanel.hidden = false;
  fillFramePanel();
  return true;
}
if (frameElementPanel && frameSection) {
  frameSection.appendChild(frameElementPanel);
  inspectorApi.frameFields = function () { Promise.resolve().then(fillFramePanel); };
  new MutationObserver(fillFramePanel).observe(frameSection, { subtree: true, attributes: true, attributeFilter: ['data-insp-unavailable'] });
  // Preview reads the same pending owner records as Save, including removal of the last value.
  inspectorApi.frameDraft = function () {
    var current = inspectorApi.studio.state().public_id, id = inspectorApi.screenId || current, draft;
    if (!id) return;
    inspectorApi.collectOwners().forEach(function (edit) {
      var record = edit.record;
      if (edit.owner === 'quote-area:flow' && edit.paths.indexOf('screens') !== -1) {
        var row = (record.screens || []).find(function (item) { return item.section === id; }) || {};
        draft = draft || { section: current };
        draft.flow = { header: row.header, footer: row.footer, frame_looks: row.frame_looks };
      }
      if (edit.owner === 'quote-area:progress') {
        var counter = record.counter || {};
        var hide = record.sections && record.sections.hide_on || counter.bar_hide_on || counter.hide_on || [];
        draft = draft || { section: current };
        draft.hideBar = hide.indexOf(id) !== -1;
      }
    });
    return draft;
  };
  if (inspectorApi.on) inspectorApi.on('populate', function () {
    framePick = null;
    frameElementPanel.hidden = true;
    frameElementPanel.querySelector('[data-frame-visibility]').replaceChildren();
    frameElementPanel.querySelector('[data-frame-values]').replaceChildren();
  });
  frameElementPanel.addEventListener('click', function (event) {
    var tab = event.target.closest('[data-frame-tab]');
    if (tab) showFrameTab(tab.getAttribute('data-frame-tab'));
  });
}
`;
