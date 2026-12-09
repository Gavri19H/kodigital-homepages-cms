import type { StudioModule } from "../inspector/types";

export function previewRequestBody(opts: {
  content: unknown;
  funnelPublicId: string | null;
  variantPublicId?: string | null;
  siteId?: string | null;
  viewport: "desktop" | "mobile";
}): Record<string, unknown> {
  // This function also runs in the Studio island. Keep it self-contained.
  var body: Record<string, unknown> = {
    content_json: typeof opts.content === "string" ? opts.content : JSON.stringify(opts.content),
    viewport: opts.viewport,
  };
  if (opts.funnelPublicId && opts.funnelPublicId.trim()) {
    var frame: Record<string, string> = { funnel_public_id: opts.funnelPublicId.trim() };
    if (opts.variantPublicId && opts.variantPublicId.trim()) frame.variant_public_id = opts.variantPublicId.trim();
    if (opts.siteId && opts.siteId.trim()) frame.site_id = opts.siteId.trim();
    body.frame_context = frame;
    body.match_live = true;
  }
  return body;
}

export const module: StudioModule = {
  key: "preview",
  region: "top",
  html: () => `<div class="studio-preview-controls">
    <label class="studio-preview-in">Preview in <select data-preview-in aria-label="Preview in"></select></label>
    <div class="studio-preview-device" role="group" aria-label="Device">
      <button type="button" class="studio-preview-phone" data-preview-device="mobile" aria-pressed="true">Phone</button>
      <button type="button" class="studio-preview-desktop" data-preview-device="desktop" aria-pressed="false">Desktop</button>
    </div>
    <button type="button" class="studio-preview-play">Play</button>
    <button type="button" class="studio-preview-edit">Edit on canvas</button>
    <span data-preview-status role="status"></span>
    <button type="button" data-preview-retry hidden>Retry</button>
  </div>
  <div class="studio-preview-surface" hidden>
    <iframe class="studio-preview-canvas" title="Funnel preview" sandbox="allow-same-origin"></iframe>
  </div>`,
  css: `.studio-preview-controls,.studio-preview-device{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
    .studio-preview-controls{padding:8px 14px}.studio-preview-in{min-width:0}.studio-preview-in select{max-width:100%}
    .studio-preview-device [aria-pressed="true"]{font-weight:700}
    .studio-preview-surface{overflow:auto}.studio-root .studio-preview-surface .studio-preview-canvas{
      display:block;width:390px;max-width:none;height:75vh;min-height:320px;border:0;margin:0 auto}
    .studio-root .studio-preview-surface .studio-preview-canvas[data-device="desktop"]{width:1280px}`,
  script: `window.__LG_INSPECTOR__.module('preview', { mount: function (root, studio) {
    var buildBody = ${previewRequestBody.toString()};
    var picker = root.querySelector('[data-preview-in]');
    var devices = root.querySelectorAll('[data-preview-device]');
    var status = root.querySelector('[data-preview-status]');
    var retry = root.querySelector('[data-preview-retry]');
    var surface = root.querySelector('.studio-preview-surface');
    var canvas = surface.querySelector('iframe');
    var editor = document.querySelector('[data-studio-canvas]');
    var edit = root.querySelector('.studio-preview-edit');
    var viewport = 'mobile';
    var funnels = Object.create(null);
    var usageReady = false, usageVersion = 0, renderVersion = 0, timer;

    // The editable canvas owns its document and drag/inline-edit listeners.
    // Show the visitor markup in the same pane, with its own CSS and viewport.
    if (editor) editor.parentNode.appendChild(surface);
    else edit.hidden = true;
    function showPreview(on) {
      surface.hidden = !on;
      if (editor) editor.hidden = on;
      edit.textContent = on ? 'Edit on canvas' : 'Preview';
    }
    showPreview(true);
    edit.addEventListener('click', function () { showPreview(surface.hidden); });
    canvas.addEventListener('load', function () {
      var doc = canvas.contentDocument;
      if (!doc) return;
      Array.prototype.forEach.call(doc.querySelectorAll('.lg-frame-logo-fallback, [data-admin-preview-hint]'), function (hint) {
        hint.setAttribute('data-lg-editor-only', '');
        // With a brand name, the frame groups the badge and its settings link
        // in a separate div beside the visitor's brand text.
        if (hint.classList.contains('lg-frame-logo-fallback') && hint.closest('.lg-header-inner') === hint.parentNode.parentNode) {
          hint.parentNode.setAttribute('data-lg-editor-only', '');
        }
      });
      doc.addEventListener('click', function (event) {
        event.preventDefault();
        var part = event.target.closest('[data-question-id]');
        if (part) studio.select(part.getAttribute('data-question-id'));
      });
    });
    // Use the native request here. The Build canvas's island-local fetch adds
    // studio_hidden_buttons for editing (ui-section-studio.ts, STUDIO_HIDDEN_BUTTON_CANVAS).
    function readJson(url, init) {
      return window.fetch(url, init).then(function (res) {
        if (!res.ok) throw new Error('Preview request failed');
        return res.json();
      });
    }
    function message(value, failed) {
      status.textContent = value;
      retry.hidden = !failed;
    }
    function draw(version) {
      var state = studio.state();
      var draft = studio.draftSection ? studio.draftSection() : state;
      var row = funnels[picker.value];
      var body = buildBody({ content: draft.content, viewport: viewport,
        funnelPublicId: row && row.funnel_public_id, variantPublicId: row && row.variant_public_id });
      if (state.public_id) body.section_public_id = state.public_id;
      body.headline = draft.headline_text;
      body.subheadline = draft.subheadline_text;
      body.continue_mode = draft.continue_mode;
      body.design_overrides = draft.design_overrides;
      readJson('/api/admin/leadgen/sections/preview', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify(body)
      }).then(function (reply) {
        if (version !== renderVersion) return;
        canvas.setAttribute('data-device', viewport);
        canvas.setAttribute('srcdoc', '<!doctype html><html><head><meta charset="utf-8">' +
          '<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}</style><style>' +
          reply.preview.css + '</style></head><body>' + reply.preview.html + '</body></html>');
        message('', false);
      }).catch(function () {
        if (version === renderVersion) message('Could not load the preview.', true);
      });
    }
    function refresh(delay) {
      var version = ++renderVersion;
      clearTimeout(timer);
      if (usageReady) timer = setTimeout(function () { draw(version); }, delay);
    }
    function setChoices(rows) {
      var previous = picker.value;
      picker.textContent = '';
      funnels = Object.create(null);
      rows.forEach(function (row) {
        var id = row.funnel_public_id;
        if (!id || funnels[id]) return;
        funnels[id] = row;
        var option = document.createElement('option');
        option.value = id;
        option.textContent = [row.quote_name, row.funnel_name].filter(Boolean).join(' · ') || id;
        picker.appendChild(option);
      });
      if (!picker.firstChild) {
        var alone = document.createElement('option');
        alone.value = '';
        alone.textContent = 'Section only';
        picker.appendChild(alone);
      }
      picker.value = funnels[previous] ? previous : picker.firstChild.value;
      picker.disabled = !picker.firstChild.value;
      usageReady = true;
      refresh(0);
    }
    function loadUsage() {
      var id = studio.state().public_id;
      var version = ++usageVersion;
      usageReady = false;
      refresh(0);
      message('Loading preview…', false);
      if (!id) { setChoices([]); return; }
      readJson('/api/admin/leadgen/sections/' + encodeURIComponent(id) + '/usage',
        { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (reply) {
        if (version === usageVersion) setChoices(reply.usage.variants);
      }).catch(function () {
        if (version === usageVersion) message('Could not load the funnels for this section.', true);
      });
    }
    picker.addEventListener('change', function () { showPreview(true); refresh(0); });
    Array.prototype.forEach.call(devices, function (button) {
      button.addEventListener('click', function () {
        viewport = button.getAttribute('data-preview-device');
        Array.prototype.forEach.call(devices, function (other) { other.setAttribute('aria-pressed', String(other === button)); });
        showPreview(true);
        refresh(0);
      });
    });
    root.querySelector('.studio-preview-play').addEventListener('click', function () {
      var tab = document.querySelector('[data-studio-drawer-tab="preview"]');
      var frame = document.getElementById('lg-preview-frame');
      if (tab) tab.click();
      if (frame) frame.focus();
    });
    retry.addEventListener('click', function () { if (usageReady) refresh(0); else loadUsage(); });
    studio.on('change', function () { refresh(200); });
    studio.on('saved', loadUsage);
    loadUsage();
  }});`,
};
