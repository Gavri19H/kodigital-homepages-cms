import { pinFooterWidth } from "../../../public/leadgen/designs/default-funnel/styles";
import { phoneProgress } from "../../../public/leadgen/dynamic/l6/client/progress-slot";
import { embedFn } from "../embed-fn";
import type { StudioModule } from "../inspector/types";
import { LG_DYN_PACKS } from "../../../public/leadgen/dynamic/packs.generated";
import { listOpenCss } from "../../../public/leadgen/dynamic/l2/shared/choice-look-css";
import { phoneCountryCss } from "../../../public/leadgen/dynamic/l1/phone-country-css";
import { layoutToastRow } from "../../../public/leadgen/dynamic/r6-p11/toast-model";
import { STUDIO_CHIP_LAYOUT, STUDIO_STEP_SHAPES } from "../studio-tokens";
import { previewOverlayCss, previewOverlayScript } from "./preview-overlay";

// These srcdoc frames do not boot the browser media pack. Keep its picture
// bounds (dynamic/l3/client/prefetch.ts:83) on the authored image and its slot.
// Opening motion switches the visitor's dropdown to base-select, which also
// changes its intrinsic height at rest. The script-free canvas needs that CSS.
const canvasContentCss = listOpenCss() + "body{margin:0;overflow-wrap:anywhere}[data-lg-dyn-scale-ticks]>span{white-space:nowrap}.lg-image-block{max-width:100%}.lg-image-block-img{max-width:100%}" +
  // l6/client/bars.ts gives an unpositioned number its own row across or up.
  // When the tick replaces it, keep its wrapping height on the canvas.
  '[data-lg-dyn-bars=""]>div>[data-lg-dyn-bar-value][hidden]:not([data-lg-dyn-bar-position]){display:block!important;visibility:hidden}' +
  // The name on a Card, Group or Columns lies over the page and takes no room (ui-section-studio.ts, decorateContainerChips).
  '.lg-stack[data-lg-show-as="slides"]:not([hidden]){display:block;row-gap:0}' +
  '[data-lg-dyn="Reviews"]:has(>[data-lg-review-slides]){display:grid;grid-template-columns:minmax(0,1fr)}' +
  '[data-lg-dyn="Reviews"]:has(>[data-lg-review-slides])>[data-lg-review-card]{grid-area:1/1;min-width:0}' +
  '[data-lg-dyn="Reviews"]>[data-lg-review-slides]~[data-lg-review-card]{visibility:hidden}' +
  ".studio-canvas-render .studio-container-chip{margin:0!important}.studio-canvas-render .studio-container-chip::after{content:attr(aria-label)}";

// "Space above and below" also decides the edge of the neighbour, and only the visitor page's script does that. The canvas runs no
// scripts, so the editor runs that very pack on the canvas's parts: one rule, no copy. Empty where a test mocks the packs away.
const packSource = (name: "l3-place" | "l3-stick") => (LG_DYN_PACKS[name]?.js ?? "").replace(/<\/script/gi, "<\\/script");
export function previewThemeChoices(
  quotes: ReadonlyArray<{ public_id: string; quote_name?: string }>,
  funnelsByQuote: Readonly<Record<string, ReadonlyArray<{ public_id: string; funnel_name?: string }>>>,
): Array<{ funnelPublicId: string; label: string }> {
  var seen: Record<string, boolean> = Object.create(null);
  var choices: Array<{ funnelPublicId: string; label: string }> = [];
  quotes.forEach(function (quote) {
    var rows = funnelsByQuote[quote.public_id];
    if (!Array.isArray(rows)) return;
    rows.forEach(function (funnel) {
      if (!funnel.public_id || seen[funnel.public_id]) return;
      seen[funnel.public_id] = true;
      choices.push({
        funnelPublicId: funnel.public_id,
        label: (quote.quote_name || quote.public_id) + " · " + (funnel.funnel_name || funnel.public_id),
      });
    });
  });
  return choices.sort(function (left, right) {
    return left.label.localeCompare(right.label) || left.funnelPublicId.localeCompare(right.funnelPublicId);
  });
}

export function previewRequestBody(opts: {
  content: unknown;
  designOverrides?: unknown;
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
  // The preview handler uses picture_editor to select the V2 renderer for
  // placement, pinning and motion too, even on screens without an image.
  var overrides = typeof opts.designOverrides === "string" ? opts.designOverrides : JSON.stringify(opts.designOverrides);
  if ((typeof body.content_json === "string" && /"type"\s*:\s*"ImageBlock"|"mobile"\s*:\s*"keep"|"(stick|button_look)"\s*:/.test(body.content_json))
    || (overrides && /"verticalAlign"\s*:\s*"center"/.test(overrides))) {
    body.picture_editor = true;
    if (opts.siteId) body.picture_site = opts.siteId;
  }
  if (opts.funnelPublicId && opts.funnelPublicId.trim()) {
    var frame: Record<string, string> = { funnel_public_id: opts.funnelPublicId.trim() };
    if (opts.variantPublicId && opts.variantPublicId.trim()) frame.variant_public_id = opts.variantPublicId.trim();
    if (opts.siteId && opts.siteId.trim()) frame.site_id = opts.siteId.trim();
    body.frame_context = frame;
    body.match_live = true;
  }
  return body;
}

export const module = {
  key: "preview",
  region: "top",
  // ⋯ and ▶ Preview in the top bar, and the read-only surface. The Studio page passes ⋯'s other entries.
  html: (_ctx, menu?: { actions: string; archive: string }) => `<details class="builder-menu builder-context">
      <summary title="More actions">⋯</summary>
      <div class="builder-pop">
        ${menu?.actions ?? ""}
        <label class="studio-chip-fit">Funnel <select class="studio-chip-fit" data-preview-in aria-label="Preview in a funnel"></select></label>
        <label>Site branding <select data-preview-site data-frame-pick-site disabled></select></label>
        <label>Funnel version <select data-preview-version disabled></select></label>
        <label>Page frame<input type="checkbox" data-preview-frame title="Show funnel layout" checked></label>
        <div><button type="button" data-preview-refresh class="studio-chip-fit" title="Refresh preview">Refresh</button>
        <button type="button" data-preview-open disabled class="studio-chip-fit" title="New tab">New tab</button></div>
        ${menu?.archive ?? ""}
      </div>
    </details>
    <button type="button" class="studio-chip-fit" data-preview-show title="Preview" aria-label="Preview">▶<span> Preview</span></button>
  <div class="studio-preview-controls"><span class="studio-chip-fit" data-preview-status role="status"></span>
    <button type="button" data-preview-retry hidden class="studio-chip-fit" title="Retry">Retry</button></div>
  <div hidden>
    <select id="lg-preview-theme" data-studio-preview-theme aria-label="Canvas theme"><option value="">Funnel theme</option></select>
    <button type="button" data-preview-device="mobile" data-canvas-viewport="mobile" aria-pressed="true" aria-label="Phone"></button>
    <button type="button" data-preview-device="desktop" data-canvas-viewport="desktop" aria-pressed="false" aria-label="Desktop"></button>
    <label hidden>Jump to screen <select data-preview-screen disabled></select></label>
  </div>
  <div class="studio-preview-surface" data-off>
    <iframe class="studio-preview-canvas" title="Funnel preview" sandbox="allow-same-origin" tabindex="-1"></iframe>
  </div>`,
  css: `.studio-preview-controls,.studio-preview-device{display:flex;align-items:center;flex-wrap:wrap;gap:${STUDIO_CHIP_LAYOUT.rowGap}px;min-width:0;max-width:100%;box-sizing:border-box}
    .studio-preview-controls:has([data-preview-status]:empty){position:absolute;height:1px;width:1px;overflow:hidden;clip-path:inset(50%)}
    .studio-preview-controls:has([data-preview-retry][hidden]):not(:has([data-preview-status]:empty)){height:0;margin-bottom:-12px;align-items:flex-end;flex-wrap:nowrap}
    .studio-preview-controls:has([data-preview-retry][hidden])>[data-preview-status]{min-height:0;line-height:12px;white-space:nowrap}
    [data-builder-studio] [data-studio-canvas-preview-error]{color:#C0392B;font-size:11.5px;font-weight:600;flex:none}
    @media(max-width:640px){
      [data-builder-studio] [data-studio-canvas-preview-error]{position:fixed;bottom:0;left:0;right:0;z-index:30;background:white;padding:6px;justify-content:center}
      [data-builder-studio][data-preview-error] .studio-cell-inspector{padding-bottom:56px}
    }
    @media(min-width:901px){
      [data-builder-studio] .builder-desk[data-preview-error]{row-gap:4px}
      [data-builder-studio] .studio-canvas-controls:has(+[data-studio-canvas-preview-error]){display:contents}
      [data-builder-studio] .studio-canvas-controls:has(+[data-studio-canvas-preview-error]) [data-studio-selection-toolbar]{order:1;flex:none}
      [data-builder-studio] [data-studio-canvas-preview-error]~*{order:2}
    }
    [data-studio-canvas-preview-error] button:disabled{opacity:.55;cursor:wait}
    [data-studio-canvas-preview-error]+.studio-preview-controls{display:none}
    .studio-root #lg-studio-canvas{overflow-x:clip;overflow-y:visible}
    .studio-root #lg-studio-canvas:not([hidden]){display:flow-root}
    .studio-root #lg-studio-canvas-frame{position:relative;left:50%;max-width:none;margin:0;transform:translateX(-50%);transform-origin:top center}
    .studio-root #lg-studio-canvas-frame[data-canvas-frame-viewport="desktop"]{width:1280px!important}
    .studio-root #lg-studio-canvas-frame[data-canvas-frame-viewport="mobile"]{width:390px!important}
    .studio-root .studio-canvas-empty{position:static;text-align:center}
    .studio-preview-surface{position:relative;height:320px;overflow:clip}
    .studio-root .studio-preview-surface[data-off]{position:absolute;inset:0 0 auto;height:0!important;visibility:hidden}
    .studio-root .studio-preview-surface .studio-preview-canvas{position:absolute;top:0;left:50%;display:block;
      width:390px;max-width:none;height:75vh;min-height:320px;border:0;transform:translateX(-50%);transform-origin:top center}
    .studio-root .studio-preview-surface .studio-preview-canvas[data-device="desktop"]{width:1280px}${previewOverlayCss}`,
  script: `window.__LG_INSPECTOR__.module('preview', { mount: function (root, studio) {
    var buildBody = ${embedFn(previewRequestBody)};
    var themeChoices = ${embedFn(previewThemeChoices)};
    var picker = root.querySelector('[data-preview-in]');

    var themePicker = root.querySelector('[data-studio-preview-theme]');
    var designPicker = document.getElementById('lg-preview-design');
    var devices = root.querySelectorAll('[data-preview-device]');
    var site = root.querySelector('[data-preview-site]');
    var variant = root.querySelector('[data-preview-version]');
    var frameToggle = root.querySelector('[data-preview-frame]');
    var screen = root.querySelector('[data-preview-screen]');
    var open = root.querySelector('[data-preview-open]');
    var status = root.querySelector('[data-preview-status]');
    var retry = root.querySelector('[data-preview-retry]');
    var surface = root.querySelector('.studio-preview-surface');
    var canvas = surface.querySelector('iframe');
    if (window.__LG_INSPECTOR__.bindPreviewCharts) window.__LG_INSPECTOR__.bindPreviewCharts(canvas);
    var editor = document.querySelector('[data-studio-canvas]');
    var editorFrame = document.getElementById('lg-studio-canvas-frame');
    var storageKey = 'lg-studio-preview-pick', sectionOnly = 'Section only';
    var pick = {};
    try { pick = JSON.parse(window.localStorage.getItem(storageKey)) || {}; } catch (e) {}
    if (typeof pick !== 'object' || Array.isArray(pick)) pick = {};
    // A narrow window always opens on Phone, as the canvas itself does.
    var viewport = pick.device === 'desktop' && !(window.innerWidth <= 760) ? 'desktop' : 'mobile';
    frameToggle.checked = pick.frame !== false;
    var funnels = Object.create(null);
    var structure = null;
    var savedSiteUnavailable = false;
    var catalogueWarning = '', detailWarning = '', screenWarning = '';
    var choicesLoaded, choiceTimer, wasTyping = false, opened = false, drawAgain = false, keeps = false;
    var frameless = false, painting = false, canvasWarning = '';
    var ready = false, contextVersion = 0, renderVersion = 0, drawnVersion = -1, timer;
    var playControls = document.querySelector('[data-play-controls]');
    if (playControls) {
      playControls.appendChild(screen.parentNode);
      screen.parentNode.hidden = false;
    }

    // The canvas is always editable; ▶ Preview is the read-only view. This surface draws the visitor markup behind it,
    // with its own CSS and viewport, for "Open in a new tab". It comes to the front only for another screen of the
    // funnel ("Jump to screen"), which cannot be edited here.
    if (editor) {
      editor.parentNode.appendChild(surface);
      var desk = editor.parentNode.parentNode;
      if (desk && desk.insertBefore) desk.insertBefore(root.querySelector('.studio-preview-controls'), editor.parentNode);
    }
    function visiting() { return !!screen.value && screen.value !== studio.state().public_id; }

    // The scriptless canvas never gets L5's entrance completion or the measurements
    // from L3 stick.layout. Match the visitor's section box, before iframe scaling.
    var phoneProgress = ${embedFn(phoneProgress)};
    function layoutPins(doc) {
      phoneProgress(doc);
      Array.prototype.forEach.call(doc.querySelectorAll('[data-lg-pin="bottom"]'), function (pin) {
        if (pin.getAttribute('data-lg-motion') === 'pending') pin.removeAttribute('data-lg-motion');
        var section = pin.closest('[data-lg-section]') || pin.closest('.lg-preview');
        if (!section) return;
        var rect = section.getBoundingClientRect();
        if (!rect.width) return;
        section.style.setProperty('--lg-stick-left', rect.left + 'px');
        section.style.setProperty('--lg-stick-width', rect.width + 'px');
        // The scriptless canvas pin is fixed. Give it the sticky footer's containing block.
        var stuck = doc.defaultView.getComputedStyle(pin).getPropertyValue('--lg-rest-edge');
        if (stuck || (pin.matches('.lg-continue:not([data-lg-stick-overlay])') && pin.closest('.lg-question-card,.lg-continue-slot'))) {
          var parent = pin.parentElement;
          if (parent.matches('[data-selection-wrap]')) parent = parent.parentElement;
          if (parent.matches('.lg-el,.lg-continue-slot')) parent = parent.parentElement;
          var bounds = parent.getBoundingClientRect(), css = doc.defaultView.getComputedStyle(parent);
          var left = parseFloat(css.paddingLeft), right = parseFloat(css.paddingRight);
          pin.style.setProperty('--lg-pin-start', (bounds.left + parent.clientLeft + left) + 'px');
          pin.style.setProperty('--lg-pin-space', (parent.clientWidth - left - right) + 'px');
          if (!stuck) {
            pin.style.setProperty('width', '${pinFooterWidth("var(--lg-pin-space)")}', 'important');
            pin.style.setProperty('max-width', '100%', 'important');
            pin.style.setProperty('left', 'var(--lg-pin-start)', 'important');
            pin.style.setProperty('right', 'calc(100% - var(--lg-pin-start) - var(--lg-pin-space))', 'important');
            pin.style.setProperty('margin-inline', 'auto', 'important');
          }
        }
        if (pin.hasAttribute('data-lg-pin-fade')) {
          var bottom = parseFloat(doc.defaultView.getComputedStyle(pin).bottom) || 0;
          section.style.setProperty('--lg-fade-height', (pin.getBoundingClientRect().height + bottom) + 'px');
        }
      });
    }
    var place = (function () {
      var hooks;
      var page = { __LG_DYN__: { register: function (lane, own) { hooks = own; } },
        getComputedStyle: function (el) { return window.getComputedStyle(el); }, addEventListener: function () {} };
      (function (window) { ${packSource("l3-place")} })(page);
      return hooks;
    })();
    var layoutToastRow = ${embedFn(layoutToastRow)};
    function spaceParts(doc) {
      Array.prototype.forEach.call(doc.querySelectorAll('[data-r6-toast-beside]'), function (toast) {
        if (toast.nextElementSibling) layoutToastRow(toast, toast.nextElementSibling);
      });
      if (place) Array.prototype.forEach.call(doc.querySelectorAll('[data-lg-part-space]'), function (part) {
        var section = part.closest('[data-lg-section]') || part.closest('.lg-preview');
        if (section) place.decorateSection(null, section);
      });
    }
    // "Stick to the bottom" on a Group, Card, note or timer: the visitor page's own script lays the bar out, once per drawing. It gets
    // no observers and no events, because the canvas is laid out again after every change anyway. Sliding in and hiding stay the page's.
    // The parts are those of the draft last sent for this drawing: a pick still waiting in the panel is in them, not in studio.state().
    function stickParts(doc, parts) {
      if (doc.lgLeaveStuck) doc.lgLeaveStuck();
      doc.lgLeaveStuck = null;
      var view = doc.defaultView, hooks, none = function () {}, section;
      if (!view) return;
      var Watch = function () { this.observe = this.disconnect = none; };
      var page = { __LG_DYN__: { register: function (lane, own) { hooks = own; } }, innerHeight: view.innerHeight, scrollX: 0, scrollY: 0,
        addEventListener: none, removeEventListener: none };
      if (!parts) {
        var model = studio.state && studio.state();
        parts = model && model.content && model.content.components;
      }
      (function walk(nodes) {
        (nodes || []).forEach(function (node) {
          var dyn = node.props && node.props.dyn, stick = dyn && dyn.stick;
          // The visitor's scratch pack centres the card inside its row slot.
          var scratch = dyn && dyn.scratch;
          var width = scratch && (scratch.size === 'small' ? '60%' : scratch.size === 'medium' ? '80%' : '');
          var host = (scratch || stick && /^bottom/.test(stick.to)) && doc.querySelector('[data-question-id="' + node.question_id + '"],[data-lg-dyn-id="' + node.question_id + '"]');
          if (host && width && host.style.width !== width) {
            Object.assign(host.style, { width: width, marginLeft: 'auto', marginRight: 'auto' });
            host.lgScratchWidth = true;
          } else if (host && !width && host.lgScratchWidth) {
            Object.assign(host.style, { width: '', marginLeft: '', marginRight: '' });
            host.lgScratchWidth = false;
          }
          if (host && stick && /^bottom/.test(stick.to) && !host.hasAttribute('data-lg-pin')) {
            if (!hooks) (function (window, document, getComputedStyle, requestAnimationFrame, cancelAnimationFrame, ResizeObserver, MutationObserver) {
              ${packSource("l3-stick")}
            })(page, doc, view.getComputedStyle.bind(view), none, none, Watch, Watch);
            section = host.closest('[data-lg-section]') || host.closest('.lg-preview');
            if (hooks && section) hooks.decorateComponent({ props: node.props, dyn: { stick: { to: 'bottom', leave_room: stick.leave_room } } }, host);
          }
          walk(node.children);
        });
      })(parts);
      if (!hooks || !section) return;
      hooks.screenEnter(0, { section_public_id: '' }, section);
      doc.lgLeaveStuck = function () { hooks.screenLeave(0); };
    }
    function editImages(doc) {
      if (editor.hidden) return;
      Array.prototype.forEach.call(doc.querySelectorAll('[data-l9-priced] img[data-l9-src]'), function (image) {
        image.setAttribute('src', image.getAttribute('data-l9-src'));
        image.removeAttribute('data-l9-src');
      });
    }
    function setDevice() {
      if (editor) editor.parentNode.setAttribute('data-device', viewport);
      if (editorFrame) editorFrame.setAttribute('data-canvas-frame-viewport', viewport);
      Array.prototype.forEach.call(switches, function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-canvas-switch') === viewport));
      });
    }
    // Phone | Desktop above the canvas press the module's own two buttons, which the scripts read.
    var switches = document.querySelectorAll('[data-canvas-switch]');
    Array.prototype.forEach.call(switches, function (button) {
      button.addEventListener('click', function () {
        root.querySelector('[data-preview-device="' + button.getAttribute('data-canvas-switch') + '"]').click();
      });
    });
    setDevice();
    var editorScale = 1;
    // A scaled frame still takes its full height in the pane. The island sets that height after every redraw.
    function closeEditorGap() { editorFrame.style.marginBottom = editorFrame.offsetHeight * (editorScale - 1) + 'px'; }
    function fitCanvas() {
      if (editor && !editor.hidden) fitFrame(editorFrame);
      fitFrame(canvas);
    }
    function fitFrame(frame) {
      if (!frame || !frame.offsetWidth) return;
      var doc = frame.contentDocument;
      if (!doc || !doc.body) return;
      // Keep the scrollable extent until the final scaled height is known.
      // Otherwise forcing layout at the device minimum clamps the scroll
      // position before the page has even been measured.
      var host = frame === canvas ? surface : editor;
      var previous = host.style.minHeight;
      host.style.minHeight = host.offsetHeight + 'px';
      try {
        measureFrame(frame, doc);
      } finally {
        host.style.minHeight = previous;
      }
    }
    function measureFrame(frame, doc) {
      var minimum = 320;
      if (frame === canvas) {
        // Measure from the device's CSS height. A 100vh theme root would
        // otherwise retain the previous page's height when content shrinks.
        frame.style.height = '';
        minimum = frame.offsetHeight;
      } else {
        // The page is laid out at its real 390 or 1280 and scaled into the pane, so words wrap where a visitor's do.
        // Inside the frame a pointer keeps the page's own pixels; only what is measured from outside needs the scale.
        if (!doc.getElementById('lg-studio-canvas-render')) return;
        var pane = frame.parentNode;
        var padding = window.getComputedStyle(pane);
        var available = pane.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight);
        editorScale = available > 0 ? Math.min(1, available / frame.offsetWidth) : 1;
        frame.style.transform = 'translateX(-50%) scale(' + editorScale + ')';
        // The editor scrolls inside the device bezel. Convert its inner height
        // back to page pixels, keeping the visitor viewport as a lower bound.
        var deviceHeight = viewport === 'mobile' ? 844 : 900;
        // The frame grows with its contents. A dialog is capped by the device instead.
        doc.documentElement.style.setProperty('--lg-studio-device-height', deviceHeight + 'px');
        minimum = Math.max(deviceHeight,
          Math.ceil((editor.parentNode.clientHeight || 0) / editorScale));
        doc.body.style.paddingTop = '';
        doc.body.style.minHeight = minimum + 'px';
        // A viewport-sized theme must be able to shrink after a taller draft.
        frame.style.height = minimum + 'px';
      }
      layoutPins(doc);
      spaceParts(doc);
      var region = doc.getElementById('lg-studio-canvas-render');
      // The server's merged parts of this drawing, else the draft as sent.
      stickParts(doc, (frame === canvas ? canvas.mergedParts : region && region.drawnParts) || !visiting() && frame.drawnParts);
      // Measure after resetting the frame and top padding, before either edge gets its reserve.
      var height = Math.max(minimum, doc.body.scrollHeight, Math.ceil(doc.body.getBoundingClientRect().height));
      frame.style.height = height + 'px';
      if (frame !== canvas) {
        reservePinnedSpace(doc, frame, height);
        closeEditorGap();
      }
      else {
        // Keep Phone/Desktop media queries at their real device width. Only
        // scale the presentation.
        var scale = Math.min(1, surface.clientWidth / frame.offsetWidth);
        frame.style.transform = 'translateX(-50%) scale(' + scale + ')';
        surface.style.height = Math.ceil(height * scale) + 'px';
      }
    }
    // The outer pane scrolls the entire iframe. A fixed footer moves with it,
    // so scrolling alone cannot uncover a part already behind that footer.
    function reservePinnedSpace(doc, frame, pageHeight) {
      var region = doc.getElementById('lg-studio-canvas-render');
      var pins = region.studioPins = [];
      region.querySelectorAll('*').forEach(function (el) {
        var style = doc.defaultView.getComputedStyle(el);
        if ((style.position === 'fixed' || style.position === 'sticky') &&
            !el.closest('[data-selection-wrap],[data-canvas-name],[data-container-chip],[data-m04-height-handle]') &&
            isBar(style, el.getBoundingClientRect(), pageHeight)) pins.push(el);
      });
      if (!pins.length) return;
      var first = Infinity, last = -Infinity;
      region.querySelectorAll('[data-question-id]').forEach(function (part) {
        if (pins.some(function (pin) { return pin.contains(part) || part.contains(pin); })) return;
        var box = part.getBoundingClientRect();
        if (!box.width || !box.height) return;
        first = Math.min(first, box.top);
        last = Math.max(last, box.bottom);
      });
      var above = 0, below = 0;
      pinnedEdges(region, null, function (box, atTop) {
        if (atTop) above = Math.max(above, box.bottom + 9 - first);
        else below = Math.max(below, last + 9 - box.top);
      });
      if (above) doc.body.style.paddingTop = Math.ceil(above) + 'px';
      if (above || below) frame.style.height = Math.ceil(pageHeight + above + below) + 'px';
    }
    function isBar(style, box, height) {
      // A full-page background touches both edges. It never reserves space or clips the selection.
      return style.pointerEvents !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' &&
        box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < height &&
        !(box.top <= 1 && box.bottom >= height - 1) &&
        // Allow the inset around a fixed button, but exclude floating controls in the middle.
        (style.position === 'sticky' || Math.min(box.top, height - box.bottom) <= box.height);
    }
    function pinnedEdges(region, selected, visit) {
      var view = region.ownerDocument.defaultView;
      (region.studioPins || []).forEach(function (pin) {
        if (!pin.isConnected || pin.contains(selected) || (selected && pin.closest('[data-question-id]') === selected)) return;
        var style = view.getComputedStyle(pin), box = pin.getBoundingClientRect();
        if (!isBar(style, box, view.innerHeight)) return;
        var atTop = box.top + box.bottom < view.innerHeight;
        if (style.position === 'sticky') {
          // A sticky element still in normal flow takes no edge away.
          if (Math.abs(box.top - parseFloat(style.top)) <= 1) atTop = true;
          else if (Math.abs(view.innerHeight - box.bottom - parseFloat(style.bottom)) <= 1) atTop = false;
          else return;
        } else if (style.position !== 'fixed') return;
        visit(box, atTop);
      });
    }
    // Work in the frame's own pixels. Only the scroll port is measured outside.
    function trackCanvasNames(doc) {
      var region = doc.getElementById('lg-studio-canvas-render');
      var pane = editor.parentNode;
      var hovered = null, entry = null, pending = false, reopenedRow, lastPick;
      var names = '[data-container-chip],[data-canvas-name]';
      var targets = '[data-question-id]';
      var spare = [0, 1].map(function () {
        var tag = doc.createElement('span');
        tag.setAttribute('data-canvas-name', '');
        tag.setAttribute('aria-hidden', 'true');
        doc.body.appendChild(tag);
        return tag;
      });
      function schedule() {
        if (pending) return;
        pending = true;
        window.requestAnimationFrame(placeNames);
      }
      function point(part, event) {
        if (part === hovered) return;
        hovered = part;
        // Anchor once on entry, so the chip is within reach and never follows the mouse.
        entry = part && { left: event.clientX, top: event.clientY };
        schedule();
      }
      function follow(event) {
        if (event.pointerType === 'touch') return;
        point(event.target.closest(targets), event);
      }
      doc.addEventListener('pointerover', follow, true);
      doc.addEventListener('pointermove', follow, true);
      doc.addEventListener('pointerout', function (event) { if (!event.relatedTarget) point(null); }, true);
      editorFrame.addEventListener('pointerleave', function () { point(null); });
      window.addEventListener('scroll', schedule, true);
      // Focusing or opening a setting can scroll the stacked editor without
      // changing the selection. Follow that interaction, not manual scrolling.
      var panelChanged = false;
      function panelInteraction(event) {
        if (!event.target.closest || !event.target.closest('.studio-cell-inspector')) return;
        panelChanged = true;
        schedule();
      }
      document.addEventListener('focusin', panelInteraction, true);
      document.addEventListener('input', panelInteraction, true);
      document.addEventListener('click', panelInteraction, true);
      window.addEventListener('resize', schedule);
      doc.addEventListener('scroll', schedule, true);
      doc.addEventListener('load', schedule, true);
      doc.addEventListener('error', schedule, true);
      if (doc.fonts) doc.fonts.addEventListener('loadingdone', schedule);
      if (window.ResizeObserver) {
        var sizes = new ResizeObserver(schedule);
        sizes.observe(pane);
        sizes.observe(editorFrame);
        sizes.observe(region);
      }
      var layers = document.querySelector('[data-outline-parts]');
      if (layers) {
        if (window.ResizeObserver) sizes.observe(layers);
        // Loading the funnel can replace the initially selected row.
        if (window.MutationObserver) new MutationObserver(function () {
          if (region.studioReopenedPart) schedule();
        }).observe(layers, { childList: true, subtree: true, attributeFilter: ['data-outline-selected'] });
      }
      // A selection can replace just the chrome, or only toggle the selected class.
      // Wrapping the control breaks adjacent label selectors and changes the
      // visitor's flex/grid items. Keep the generated handles and their listeners,
      // but return the part to its exact slot before the browser paints.
      function liftSelection() {
        // The shared decoration pass builds these for the classic editor.
        // Remove answer and question rows before measuring the full editor's frame.
        region.querySelectorAll('[data-add-ghost-row]:has([data-choice-ghost],[data-question-ghost])').forEach(function (row) { row.remove(); });
        var part = region.querySelector('[data-selection-wrap] > [data-question-id]');
        if (!part) {
          // Containers use their own chip and height grip. They need the
          // same cut-out border without acquiring field resize listeners.
          var container = region.querySelector('.studio-selected-node[data-question-id]:has(> [data-container-chip])');
          if (container) {
            var frame = doc.createElement('span');
            frame.setAttribute('data-selection-wrap','1');
            frame.style.cssText = 'position:fixed;pointer-events:none;z-index:10;margin:0;padding:0;border:0';
            frame.studioTarget = container;
            frame.appendChild(doc.createElement('div')).setAttribute('data-selection-chrome','');
            region.appendChild(frame);
            alignSelection([]);
          }
          return;
        }
        var layer = part.parentNode;
        var origin = layer.getBoundingClientRect(), box = part.getBoundingClientRect();
        // A question can also mark a hidden form field with the same ID.
        layer.studioTarget = box.width && box.height ? part :
          Array.from(region.querySelectorAll('[data-question-id]')).find(function (candidate) {
            var bounds = candidate.getBoundingClientRect();
            return candidate.getAttribute('data-question-id') === part.getAttribute('data-question-id') && bounds.width && bounds.height;
          }) || part;
        layer.parentNode.insertBefore(part, layer);
        layer.style.cssText = 'position:fixed;pointer-events:none;z-index:10;margin:0;padding:0;border:0';
        // The section fade paints at 19, above the selection layer's usual 10.
        if (part.matches('[data-lg-pin-fade]') || part.querySelector('[data-lg-pin-fade]')) layer.style.zIndex = '21';
        region.appendChild(layer);
        // Handles were measured relative to the old wrapper. Express their
        // centres relative to the part so resizing the pane keeps them aligned.
        layer.querySelectorAll('span[data-selection-chrome]').forEach(function (handle) {
          function edge(px, offset, size) {
            return size ? Math.round(2 * (parseFloat(px) + 5.5 - offset) / size) / 2 : 0;
          }
          handle.studioX = edge(handle.style.left, box.left - origin.left, box.width);
          handle.studioY = edge(handle.style.top, box.top - origin.top, box.height);
        });
        alignSelection([]);
      }
      function alignSelection(obstacles) {
        var layer = region.querySelector('[data-selection-wrap]');
        if (!layer || !layer.studioTarget) return;
        var rect = layer.studioTarget.getBoundingClientRect();
        var width = doc.documentElement.clientWidth, height = doc.documentElement.clientHeight;
        var x = Math.max(2, rect.left - 4), y = Math.max(2, rect.top - 4);
        var endX = Math.min(width - 2, rect.right + 4), endY = Math.min(height - 2, rect.bottom + 4);
        var w = endX - x, h = endY - y;
        layer.style.left = x + 'px';
        layer.style.top = y + 'px';
        layer.style.width = w + 'px';
        layer.style.height = h + 'px';
        var outline = layer.firstElementChild;
        outline.style.cssText = 'position:absolute;inset:-1px;border:2px solid #1B3A5C;border-radius:6px;pointer-events:none';
        // Break the line where a neighbour or a choice remove button crosses it.
        // Merge overlapping text and control intervals on each edge.
        // Two overlapping holes in an even-odd path would repaint the frame.
        var cut = ['0 0','100% 0','100% 100%','0 100%','0 0'];
        function strip(vertical, start, end, lo, hi) {
          var spans = [];
          obstacles.forEach(function (r) {
            if (r.own) return;
            var l = r.left-x, t = r.top-y, b = r.bottom-y+2, e = r.right-x+2;
            if (vertical ? e <= start || l >= end : b <= start || t >= end) return;
            var a = Math.max(lo, vertical ? t : l), z = Math.min(hi, vertical ? b : e);
            if (a < z) spans.push([a,z]);
          });
          function point(u,v) { return (vertical ? v : u) + 'px ' + (vertical ? u : v) + 'px'; }
          spans.sort(function (a,b) { return a[0]-b[0]; }).forEach(function (span) {
            var a = Math.max(lo, span[0]), z = span[1];
            if (z <= a) return;
            cut.push(point(a,start),point(z,start),point(z,end),point(a,end),point(a,start),'0 0');
            lo = z;
          });
        }
        strip(false,0,4,0,w+2);
        strip(false,h-2,h+2,0,w+2);
        strip(true,0,4,4,h-2);
        strip(true,w-2,w+2,4,h-2);
        outline.style.clipPath = cut.length > 5 ? 'polygon(evenodd,' + cut.join(',') + ')' : '';
        // Keep the original resize axes and listeners.
        layer.querySelectorAll('span[data-selection-chrome]').forEach(function (handle) {
          var fx = handle.studioX, fy = handle.studioY;
          handle.hidden = true;
          if (rect.height < 24 && fy === 0.5) return;
          var cx = x + w*fx, cy = y + h*fy;
          var radius = cx < 4 || cy < 4 || cx > width-4 || cy > height-4 ? 2 : 4;
          function tryAt(a, b) {
            if (a < radius || b < radius || a > width-radius || b > height-radius) return false;
            if (obstacles.some(function (r) {
              return r.right > a-radius && r.left < a+radius && r.bottom > b-radius && r.top < b+radius;
            })) return false;
            handle.style.left = (a-x-radius) + 'px';
            handle.style.top = (b-y-radius) + 'px';
            handle.style.width = handle.style.height = (2*radius) + 'px';
            handle.hidden = false;
            obstacles.push(handle.getBoundingClientRect());
            return true;
          }
          for (var d = 0; d <= Math.max(w,h)/2; d++) {
            if (fy !== 0.5 && d <= w/2 && ((fx !== 1 && tryAt(cx+d,cy)) || (fx !== 0 && tryAt(cx-d,cy)))) return;
            if (fx !== 0.5 && d <= h/2 && ((fy !== 1 && tryAt(cx,cy+d)) || (fy !== 0 && tryAt(cx,cy-d)))) return;
          }
        });
      }
      // Subsequent selections must leave flow before the island measures frame height.
      region.studioScheduleNames = schedule;
      region.studioLiftSelection = liftSelection;
      liftSelection();
      if (window.MutationObserver) new MutationObserver(schedule).observe(region, {
        subtree: true, childList: true, characterData: true, attributeFilter: ['class']
      });
      function placeNames() {
        pending = false;
        if (editorFrame.contentDocument !== doc || editor.hidden) return;
        var frame = editorFrame.getBoundingClientRect(), port = pane.getBoundingClientRect();
        var scale = frame.width / editorFrame.offsetWidth;
        if (!scale) return;
        // Size names in screen pixels before measuring their space in the drawing.
        var nameScale = String(Math.max(1, 1 / scale));
        var rootStyle = doc.documentElement.style;
        if (rootStyle.getPropertyValue('--studio-name-scale') !== nameScale) {
          rootStyle.setProperty('--studio-name-scale', nameScale);
        }
        var x = port.left + pane.clientLeft, y = port.top + pane.clientTop;
        var left = Math.max(0, (Math.max(0, x) - frame.left) / scale) + 3;
        var paneTop = Math.max(0, (Math.max(0, y) - frame.top) / scale);
        var right = Math.min(frame.width, Math.min(window.innerWidth, x + pane.clientWidth) - frame.left) / scale - 3;
        var bottom = Math.min(frame.height, Math.min(window.innerHeight, y + pane.clientHeight) - frame.top) / scale - 3;
        var selection = region.querySelector('[data-selection-wrap]');
        var selected = selection && selection.studioTarget || region.querySelector('.studio-selected-node[data-question-id]');
        // Recheck the phone after image loads and frame resizes until the first user input.
        var reopened = region.studioReopenedPart;
        if (reopened && reopened.isConnected === false) reopened = null;
        if (reopened && layers) {
          var row = layers.querySelector('.studio-outline-line[data-outline-selected]');
          var list = window.innerWidth <= 900 ? layers : layers.closest('.studio-cell-library');
          if (row && list && list.clientHeight && row.offsetHeight &&
              (!reopenedRow || reopenedRow.row !== row || reopenedRow.height !== list.clientHeight)) {
            // Let fitOutlineRows apply its measured cap before moving this list.
            reopenedRow = { row: row, height: list.clientHeight };
            window.requestAnimationFrame(function () {
              if (region.studioReopenedPart !== reopened || !row.isConnected || !row.hasAttribute('data-outline-selected')) return;
              if (list.clientHeight !== reopenedRow.height) { schedule(); return; }
              var rect = row.getBoundingClientRect();
              var offset = rect.top - list.getBoundingClientRect().top - list.clientTop;
              if (offset < 0 || offset + rect.height > list.clientHeight)
                list.scrollTop += offset - (list.clientHeight - rect.height) / 2;
            });
          }
        }
        var freeTop = (y - frame.top) / scale, freeBottom = freeTop + pane.clientHeight / scale;
        var pinTop = 0, pinBottom = doc.documentElement.clientHeight;
        pinnedEdges(region, selected, function (r, atTop) {
          if (r.right <= left || r.left >= right) return;
          if (atTop) pinTop = Math.max(pinTop, r.bottom);
          else pinBottom = Math.min(pinBottom, r.top);
        });
        freeTop = Math.max(freeTop, pinTop);
        freeBottom = Math.min(freeBottom, pinBottom);
        paneTop = Math.max(paneTop, freeTop);
        var top = paneTop + 3;
        bottom = Math.min(bottom, freeBottom - 3);
        var pick = selected && selected.getAttribute('data-question-id');
        var phone = window.innerWidth < 900, focus = document.activeElement;
        var follow = reopened || (selected && (pick === addedPart || (phone && (pick !== lastPick || panelChanged))) && selected);
        if (phone && focus && focus.id === 'lg-section-headline') {
          var heading = studio.state().content.components.find(function (part) { return part.bind === 'section_headline'; });
          if (heading) follow = region.querySelector('[data-question-id="' + CSS.escape(heading.question_id) + '"]');
        }
        if (follow) {
          var box = follow.getBoundingClientRect();
          var room = freeBottom - freeTop;
          if (room > 0 && (box.top < freeTop - 1 || box.bottom > freeBottom + 1)) {
            var before = pane.scrollTop;
            pane.scrollTop += scale * (box.top - freeTop - Math.max(0, (room - box.height) / 2));
            if (pane.scrollTop !== before) { schedule(); return; }
          }
          // Scrolling the page back to the canvas would hide the focused answer and its buttons.
          if (phone && !focus?.closest('[data-choice-row],#lg-choice-add')) {
            var upper = Math.max(y, frame.top + box.top * scale);
            var lower = Math.min(y + pane.clientHeight, frame.top + box.bottom * scale);
            // The window need not own the scroll. Reveal the target through
            // the frame and its scrolling ancestors without moving focus.
            if ((upper < 0 || lower > window.innerHeight) && lower > upper)
              follow.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
          }
          addedPart = null;
        }
        panelChanged = false;
        lastPick = pick;
        // Wraps hold the outline, text tag, optional Custom badge and resize handles.
        var labels = [];
        region.querySelectorAll('[data-selection-wrap] > div[data-selection-chrome]').forEach(function (tag) {
          if (tag.firstChild && tag.firstChild.nodeType === 3 && tag.textContent.trim()) {
            tag.setAttribute('data-canvas-name', '');
            labels.push(tag);
          }
        });
        doc.querySelectorAll(names).forEach(function (tag) { tag.removeAttribute('data-name-visible'); });
        if (hovered && !region.contains(hovered)) {
          hovered = region.querySelector('[data-question-id]:hover:not(:has([data-question-id]:hover))');
          entry = null;
        }
        // Clip the whole overlay, including handles that extend beyond its outline.
        var layer = region.querySelector('[data-selection-wrap]');
        var grip = doc.querySelector('[data-m04-height-handle]');
        function clipToRoom(el) {
          if (!el) return;
          var rect = el.getBoundingClientRect();
          el.style.clipPath = pinTop || pinBottom < doc.documentElement.clientHeight
            ? 'inset(' + (pinTop - rect.top) + 'px -100vw ' + (rect.bottom - pinBottom) + 'px -100vw)' : '';
        }
        clipToRoom(grip);
        if ((!selected && !hovered) || right <= left || bottom <= top) {
          clipToRoom(layer);
          return;
        }
        var blocked = [];
        function protect(r, owner) {
          // Keep the full perimeter clear, including edges outside the scroll port.
          // Nested parts can cross a container's frame even when its own controls do not.
          if (r.width && r.height) blocked.push({
            left:r.left, right:r.right, top:r.top, bottom:r.bottom,
            own: owner && selected && (owner.contains(selected) || owner.closest(targets) === selected)
          });
        }
        var walker = doc.createTreeWalker(doc.body, 4), range = doc.createRange(), text;
        while ((text = walker.nextNode())) {
          if (!text.data.trim() || text.parentElement.closest(names + ',script,style,[data-choice-x]')) continue;
          range.selectNodeContents(text);
          // The selected name must clear the whole line, including its leading.
          Array.prototype.forEach.call(range.getClientRects(), function (r) { protect(r, text.parentElement); });
        }
        doc.body.querySelectorAll('img,svg,canvas,hr,video,audio,iframe,input,textarea,select,button,a,summary,[role=button],[role=img],[role=switch],[contenteditable=true],[data-lg-choice],[data-choice-x],[data-resize-handle],.studio-resize-handle,${STUDIO_STEP_SHAPES}').forEach(function (el) {
          // A picture behind the parts leaves the room free.
          if (!el.closest(names + ',.lg-frame-background,.lg-bg-panel-img')) protect(el.getBoundingClientRect(), el);
        });
        if (grip) protect(grip.getBoundingClientRect());
        alignSelection(blocked);
        clipToRoom(layer);
        // Each free rectangle can slide up to the edge of an obstacle or the pane.
        // At each such height, scan the horizontal gaps nearest the part first.
        // Reserve clearance in displayed pixels even on a scaled phone.
        function padObstacle(r, pixels) {
          var gap = (pixels + 0.1) / scale;
          return {left:r.left-gap, right:r.right+gap, top:r.top-gap, bottom:r.bottom+gap};
        }
        blocked = blocked.map(function (r) { return padObstacle(r, 3); }).filter(function (r) {
          return r.right > left && r.left < right && r.bottom > top && r.top < bottom;
        });
        function place(tag, anchor, near, picked, optional, narrow) {
          tag.style.left = tag.style.top = '0px';
          // Allow a compact single line between tightly spaced questions.
          if (picked && !optional) {
            tag.style.width = narrow ? 'min-content' : '';
            tag.style.overflowWrap = narrow ? 'normal' : '';
            tag.style.setProperty('padding',narrow ? '1px 2px' : '1px 4px','important');
            tag.style.setProperty('line-height','1.15','important');
            tag.style.setProperty('min-height','0','important');
          }
          var box = tag.getBoundingClientRect(), w = box.width, h = box.height;
          if (!w || !h || w > right - left || h > bottom - top) return;
          function show(x, y) {
            tag.style.left = (x - box.left) + 'px';
            tag.style.top = (y - box.top) + 'px';
            tag.setAttribute('data-name-visible', '');
            blocked.push(padObstacle(tag.getBoundingClientRect(), 4));
          }
          if (picked) {
            // Try outside corners in reading order. Only the name may use the free-space scan.
            var pad = Math.min(6, Math.max(0, (anchor.width - w) / 2));
            var first = Math.max(left, Math.min(right - w, anchor.left + pad));
            var last = Math.max(left, Math.min(right - w, anchor.right - w - pad));
            function corner(x, y) {
              if (y < top || y + h > bottom || blocked.some(function (r) {
                return Math.min(r.right, x + w) - Math.max(r.left, x) > 0 &&
                  Math.min(r.bottom, y + h) - Math.max(r.top, y) > 0;
              })) return false;
              show(x, y);
              return true;
            }
            if (corner(first, anchor.top + 5) || corner(last, anchor.top + 5) ||
                corner(first, anchor.bottom - h - 5) || corner(last, anchor.bottom - h - 5) ||
                corner(first, anchor.top - h) || corner(last, anchor.top - h) ||
                corner(first, anchor.bottom) || corner(last, anchor.bottom)) return;
            if (optional) return;
          }
          var ideal = Math.max(top, Math.min(bottom - h, near ? near.top - h / 2 : anchor.top - h - 2));
          var preferred = near ? near.left + 2 : anchor.left;
          var rows = [ideal, top, bottom - h, anchor.top, anchor.bottom - h];
          blocked.sort(function (a, b) { return a.left - b.left; });
          blocked.forEach(function (r) { rows.push(r.top - h, r.bottom); });
          // Prefer the nearest clear row on either side of the picked part.
          function distance(y) {
            return picked ? Math.max(0, anchor.top - y - h, y - anchor.bottom) : 0;
          }
          rows.push(anchor.bottom + 1);
          rows.sort(function (a, b) {
            return distance(a) - distance(b) || Math.abs(a - ideal) - Math.abs(b - ideal);
          });
          for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            if (row < top || row + h > bottom) continue;
            var start = left, best = null;
            function gap(end) {
              if (end - start < w) return;
              var at = Math.max(start, Math.min(end - w, preferred));
              if (best === null || Math.abs(at - preferred) < Math.abs(best - preferred)) best = at;
            }
            blocked.forEach(function (r) {
              if (r.bottom <= row || r.top >= row + h) return;
              gap(r.left);
              start = Math.max(start, r.right);
            });
            gap(right);
            if (best === null) continue;
            // Try wrapping at spaces before moving the name past another part.
            if (distance(row) > h) {
              if (narrow) return;
              if (tag.textContent.indexOf(" ") >= 0) {
                place(tag, anchor, near, picked, optional, true);
                if (tag.hasAttribute('data-name-visible')) return;
                tag.style.width = tag.style.overflowWrap = '';
                tag.style.setProperty('padding','1px 4px','important');
              }
            }
            show(best, row);
            return;
          }
        }
        function namePart(part, index) {
          if (!part) return;
          var anchor = part.getBoundingClientRect();
          var picked = part === selected;
          // An empty text part still has a selectable frame and resize handles.
          if (!anchor.width || (!picked && !anchor.height)) return;
          if (picked) {
            var wrap = region.querySelector('[data-selection-wrap]');
            if (wrap && wrap.studioTarget) anchor = wrap.getBoundingClientRect();
          }
          if (anchor.bottom <= top - 3 || anchor.top >= bottom + 3 ||
              anchor.right <= left - 3 || anchor.left >= right + 3) return;
          if (picked && labels.length) {
            // The wrap emits the name first. Reserve its rectangle before
            // trying the optional size badge, which needs a free corner.
            place(labels[0], anchor, null, true);
            if (labels[1]) place(labels[1], anchor, null, true, true);
            return;
          }
          var chip = part.querySelector(':scope > [data-container-chip]');
          var tag = chip || spare[index];
          var id = part.getAttribute('data-question-id');
          var row = Array.prototype.find.call(document.querySelectorAll('[data-outline-qid]'), function (el) {
            return el.getAttribute('data-outline-qid') === id;
          });
          var kind = row && row.querySelector('[data-outline-row] > b');
          tag.setAttribute('aria-label', kind ? kind.textContent : chip ? chip.getAttribute('aria-label') : 'Part');
          place(tag, anchor, chip && index === 1 && entry, picked);
        }
        namePart(selected, 0);
        if (hovered !== selected) namePart(hovered, 1);
      }
      schedule();
    }
    var addedPart;
    studio.showAddedPart = function (id) {
      addedPart = id;
      if (studio.flushCanvas) studio.flushCanvas();
    };
    function fitEditorDocument() {
      var doc = editorFrame.contentDocument;
      if (!doc || !doc.head || !doc.getElementById('lg-studio-canvas-render') || doc.getElementById('studio-canvas-fit')) return;
      var style = doc.createElement('style');
      // The island replaces the render region on edit. Rules in the head
      // survive that repaint and let its own height measurement shrink too.
      style.setAttribute('id', 'studio-canvas-fit');
      style.textContent = ${JSON.stringify(canvasContentCss + phoneCountryCss)} +
        '#lg-studio-canvas-render{margin:0 auto}' +
        // Only the editing canvas omits the settings hint and its brand-row wrapper.
        '.lg-frame-logo-fallback,[data-admin-preview-hint],.lg-header-inner>div:has(>.lg-frame-logo-fallback){display:none!important}' +
        // The canvas's own drawing makes a stuck part sticky, in a sheet it writes again with every drawing. The page's script decides here.
        '[data-lg-stick-fixed][data-lg-stick-fixed]{position:fixed!important}' +
        // A pinned Continue gets no script here. On the page that script lifts its screen over the footer (l3/client/stick.ts).
        '.lg-frame-slot.lg-frame-slot:has([data-lg-pin="bottom"]){z-index:2}';
      style.textContent +=
        '[data-canvas-name],.studio-canvas-render .studio-container-chip{position:fixed!important;visibility:hidden;opacity:0!important;pointer-events:none!important;z-index:1000;max-width:calc(100vw - 12px);width:max-content;box-sizing:border-box;white-space:normal!important;overflow-wrap:anywhere;left:0;top:0;background:#1B3A5C;color:white;font-family:Inter,sans-serif;font-weight:600;' +
        'font-size:calc(11px * var(--studio-name-scale,1))!important;line-height:calc(15px * var(--studio-name-scale,1))!important;' +
        'padding:calc(3px * var(--studio-name-scale,1)) calc(5px * var(--studio-name-scale,1))!important;border-radius:calc(6px * var(--studio-name-scale,1))!important}' +
        '.studio-canvas-render:has([data-selection-wrap]) .studio-selected-node{outline:none}' +
        '.studio-canvas-render .studio-choice-selected{outline-color:var(--a-navy,#1B3A5C)!important}' +
        'body>[data-canvas-name]::after{content:attr(aria-label)}' +
        '[data-name-visible],.studio-canvas-render .studio-container-chip[data-name-visible]{visibility:visible;opacity:1!important}' +
        '.studio-canvas-render [data-name-visible]:is([data-container-chip],[data-move-handle]){pointer-events:auto!important}';
      doc.head.appendChild(style);
      // The sample is a sibling of its question. Open the same view as its outline entry.
      doc.addEventListener('click', function (event) {
        var toast = event.target.closest('[data-r6-toast-beside]');
        if (!toast) return;
        var row = document.querySelector('[data-outline-view="part-answer-toast"][data-outline-for="' +
          CSS.escape(toast.getAttribute('data-r6-toast-beside')) + '"]');
        if (row) {
          event.stopPropagation();
          row.click();
        }
      }, true);
      if (window.requestAnimationFrame && window.addEventListener) trackCanvasNames(doc);
      // Slides, fonts and pictures change a part's size after the drawing was measured. The sizes are told after the
      // next picture's layout and before it is painted, so the page is measured again at its final size.
      var partSizes = window.ResizeObserver && new window.ResizeObserver(function () {
        if (editor.hidden || editorFrame.contentDocument !== doc) return;
        fitFrame(editorFrame);
        var drawn = doc.getElementById('lg-studio-canvas-render');
        if (drawn && drawn.studioScheduleNames) drawn.studioScheduleNames();
      });
      function watchParts() {
        if (!partSizes) return;
        partSizes.disconnect();
        doc.querySelectorAll('#lg-studio-canvas-render [data-question-id]').forEach(function (part) { partSizes.observe(part); });
      }
      watchParts();
      if (window.MutationObserver) {
        new window.MutationObserver(function (records) {
          // Moving only the overlay must not restart the page's layout scripts.
          if (records && records.every(function (record) {
            return record.addedNodes.length + record.removedNodes.length === 1 &&
              (record.addedNodes[0] || record.removedNodes[0]).studioTarget;
          })) return;
          if (!editor.hidden) { editImages(doc); fitFrame(editorFrame); }
          watchParts();
        }).observe(doc.getElementById('lg-studio-canvas-render'), { childList: true });
      }
      if (doc.fonts) doc.fonts.addEventListener('loadingdone', fitCanvas);
      if (!editor.hidden) fitCanvas();
    }
    if (editorFrame) {
      fitEditorDocument();
      editorFrame.studioFit = function () { fitFrame(editorFrame); };
      editorFrame.addEventListener('load', fitEditorDocument);
    }
    if (window.ResizeObserver) {
      // A height-only resize changes the visible page even at the same scale.
      new window.ResizeObserver(fitCanvas).observe(surface.parentNode);
      if (editorFrame) new window.ResizeObserver(closeEditorGap).observe(editorFrame);
    }
    function showScreen() {
      var on = visiting();
      if (on) surface.removeAttribute('data-off');
      else surface.setAttribute('data-off', '');
      if (editor) editor.hidden = on;
      if (studio.drawingArrived) studio.drawingArrived(on ? 'canvas' : 'preview');
      if (!on && editorFrame && editorFrame.contentDocument) editImages(editorFrame.contentDocument);
      fitCanvas();
    }
    showScreen();
    canvas.addEventListener('load', function () {
      var doc = canvas.contentDocument;
      if (!doc) return;
      var docVersion = drawnVersion;
      var inspector = document.querySelector('[data-insp-root]');
      var design = doc.querySelector('[data-funnel-design]');
      if (inspector && design && doc.defaultView) {
        var style = doc.defaultView.getComputedStyle(design);
        var colour = ['--lg-dyn-role-button_primary_bg', '--lg-role-button_primary_bg', '--lg-primary']
          .map(function (key) { return style.getPropertyValue(key).trim(); }).find(Boolean);
        if (colour) {
          inspector.style.setProperty('--insp-theme-button', colour);
          inspector.setAttribute('data-insp-theme-button', '');
        }
      }
      fitCanvas();
      doc.addEventListener('load', fitCanvas, true);
      doc.addEventListener('error', fitCanvas, true);
      if (doc.fonts) doc.fonts.ready.then(fitCanvas);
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
        if (docVersion !== renderVersion || visiting()) return;
        if (typeof pickFrameElement === 'function' && pickFrameElement(event.target)) return;
        // Charts, stars and the checkout carry their own id (bindDynCanvasTargets, dynamic/studio-slots.ts).
        var part = event.target.closest('[data-question-id],[data-lg-dyn-id]');
        if (part) studio.select(part.getAttribute('data-question-id') || partOf(part.getAttribute('data-lg-dyn-id'), studio.state().content.components));
      });
    });
    function partOf(id, nodes) {
      return (nodes || []).reduce(function (found, node) {
        return found || ((node.id || node.question_id) === id ? node.question_id : partOf(id, node.children));
      }, null);
    }
    // Use the native request here. The Build canvas's island-local fetch adds
    // studio_hidden_buttons for editing (ui-section-studio.ts, STUDIO_HIDDEN_BUTTON_CANVAS).
    function read(path, body) {
      var init = { credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
      if (body !== undefined) {
        init.method = 'POST';
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return window.fetch('/api/admin/leadgen' + path, init).then(function (res) {
        if (!res.ok) throw new Error('Preview request failed');
        return res.json();
      });
    }
    function message(value, failed) {
      status.setAttribute('role', failed ? 'alert' : 'status');
      status.textContent = value;
      status.setAttribute('title', value);
      retry.hidden = !failed;
      // Another refusal takes the place of a failed drawing; a loading note leaves it standing.
      if (failed && studio.drawingArrived) studio.drawingArrived('preview');
    }
    function remember() {
      try { window.localStorage.setItem(storageKey, JSON.stringify(pick)); } catch (e) {}
    }
    function titleChoice(select) {
      var value = select.value;
      var chosen = Array.prototype.find.call(select.querySelectorAll('option'), function (o) { return o.value === value; });
      select.setAttribute('title', chosen ? chosen.textContent : '');
    }
    // The empty option inherits the current version's theme. Label it without
    // selecting an override or dispatching a change to the section owner.
    function showThemeName() {
      if (!themePicker || !themePicker.firstChild) return;
      var owner = structure && structure.funnels.find(function (row) { return row.public_id === picker.value; });
      var version = owner && (owner.variants || []).find(function (row) { return row.public_id === variant.value; });
      var themeId = version && version.frame_overrides_json && version.frame_overrides_json.theme_id ||
        owner && owner.theme_json && owner.theme_json.theme_id;
      var inherited = themeId && Array.prototype.find.call(themePicker.querySelectorAll('option'), function (option) {
        return option.value === themeId;
      });
      themePicker.firstChild.textContent = inherited ? inherited.textContent : 'Funnel theme';
      titleChoice(themePicker);
      var label = document.querySelector('[data-theme-name]');
      if (label) {
        var name = themePicker.getAttribute('title') || themePicker.firstChild.textContent;
        label.textContent = '· ' + name;
        label.setAttribute('title', name);
      }
    }
    if (themePicker) {
      themePicker.addEventListener('change', showThemeName);
      if (typeof MutationObserver === 'function') new MutationObserver(showThemeName).observe(themePicker, { childList: true });
      showThemeName();
    }
    function setChoices(select, rows, value, placeholder) {
      select.textContent = '';
      function add(id, label) {
        var option = document.createElement('option');
        option.value = id;
        option.textContent = label;
        option.setAttribute('title', label);
        select.appendChild(option);
      }
      if (placeholder) add('', placeholder);
      rows.forEach(function (row) { add(row.value, row.label); });
      select.value = rows.some(function (row) { return row.value === value; }) ? value : select.firstChild.value;
      select.disabled = rows.length === 0;
      titleChoice(select);
    }
    function draw(version) {
      if (savedSiteUnavailable && frameToggle.checked) { message(detailWarning, true); return; }
      var state = studio.state();
      var id = screen.value || state.public_id;
      var otherScreen = visiting();
      var model = otherScreen ? read('/sections/' + encodeURIComponent(id))
        : Promise.resolve(studio.draftSection ? studio.draftSection() : state);
      model.then(function (section) {
        if (version !== renderVersion) return;
        var body = buildBody({ content: otherScreen ? section.content_json : section.content, viewport: viewport,
          designOverrides: otherScreen ? section.design_overrides_json : section.design_overrides,
          funnelPublicId: frameToggle.checked ? picker.value : null, variantPublicId: variant.value, siteId: site.value });
        var timing = section.continue_timing;
        var dyn = section.dyn;
        if (section.display_mode === 'popup' || timing || (dyn && dyn.continue_timing) ||
            /"(conditional|button_look|button_action|stick|answer_toast|hidden_typing|Checkout|Visual|Rating|InPageProgress)"/.test(body.content_json)) {
          body.studio_preview = true;
          if (otherScreen && studio.draftSection && /"Checkout"/.test(body.content_json)) {
            var draft = studio.draftSection();
            body.studio_sibling = { id: state.public_id, content: draft.content, display_mode: draft.display_mode };
          }
          if (timing) body.continue_timing = timing;
          if (dyn) body.dyn = dyn;
          if (!body.frame_context && picker.value) {
            body.studio_funnel = picker.value;
            body.studio_variant = variant.value;
          }
          var samples = document.getElementById('lg-dependency-answers');
          if (samples && samples.value) {
            try { body.studio_answers = JSON.parse(samples.value); } catch (_) {}
          }
        }
        if (themePicker && themePicker.value) body.theme_id = themePicker.value;
        if (designPicker && designPicker.value) body.design_id = designPicker.value;
        if (id) body.section_public_id = id;
        if (!otherScreen) body.look_read_back = true;
        // The scripts that draw what the page adds after its start (the country picker, an icon list's words) read the parts here.
        var content = JSON.parse(body.content_json);
        body.headline = section.headline_text;
        body.subheadline = section.subheadline_text;
        body.continue_mode = section.continue_mode;
        body.design_overrides = otherScreen ? section.design_overrides_json : section.design_overrides;
        if (section.display_mode === 'popup') body.display_mode = 'popup';
        return read('/sections/preview', body).then(function (reply) {
          if (version !== renderVersion) return;
          // Charts need the projected parts for this exact draft or visited screen.
          canvas.mergedParts = reply.preview.drawn_parts;
          if (canvas.mergedParts) content.components = canvas.mergedParts;
          canvas.drawnParts = content.components;
          canvas.chartAnswers = reply.preview.chart_answers || {};
          canvas.chartRequest = { runtime: true, section_public_id: id,
            content_json: canvas.mergedParts ? JSON.stringify(content) : body.content_json,
            viewport: viewport, headline: body.headline, subheadline: body.subheadline,
            studio_canvas: true, studio_funnel: picker.value, studio_variant: variant.value, studio_answers: body.studio_answers };
          // The chart pack reads Visuals from the helper document's :root.
          if (body.look_read_back) canvas.chartRequest.look_read_back = true;
          if (body.frame_context) canvas.chartRequest.theme_from = body.frame_context;
          return reply;
        });
      }).then(function (reply) {
        if (version !== renderVersion) return;
        var html = '<!doctype html><html><head><meta charset="utf-8">' +
          '<meta name="viewport" content="width=device-width, initial-scale=1"><style>' + ${JSON.stringify(canvasContentCss + phoneCountryCss)} + '</style><style>' +
          reply.preview.css + '</style></head><body>' + reply.preview.html + '</body></html>';
        drawnVersion = version;
        canvas.setAttribute('data-device', viewport);
        canvas.setAttribute('srcdoc', html);
        canvas.style.visibility = '';
        open.disabled = false;
        showStatus();
        if (studio.drawingArrived) studio.drawingArrived('preview');
      }).catch(function () {
        if (version === renderVersion && visiting() && studio.drawingFailed) studio.drawingFailed('preview', function () { refresh(0); });
      });
    }
    // Slow is not failed: while the reads run and none has failed, the line says so quietly. Measured on 30 Dec 2026, live:
    // the last read came after 4.2 s and the drawing took up to 2.4 s more. Three times that sum is a read that hangs.
    // One deadline runs from discovery through the accepted edit paint. A
    // visitor preview, or a fallback paint while reads are pending, cannot end it.
    var HANGS = 20000;
    function showStatus() {
      var warning = [catalogueWarning, detailWarning, screenWarning].filter(Boolean).join(' ');
      var waiting = (painting || !ready && frameToggle.checked && !!studio.state().public_id) &&
        editorFrame && editorFrame.style.visibility !== 'hidden';
      var progress = canvasWarning || (waiting ? opened ? 'Updating page frame…' : 'Still loading the page frame…' : '');
      var note = ready && !picker.value && !picker.disabled ? sectionOnly : '';
      message([progress, warning].filter(Boolean).join(' ') || note, !!(warning || canvasWarning));
    }
    function settled() {
      painting = false;
      if (editorFrame) editorFrame.style.visibility = '';
      if (!ready) return;
      opened = true;
      if (choiceTimer) clearTimeout(choiceTimer);
      choiceTimer = null;
      wasTyping = false;
      canvasWarning = '';
      showStatus();
    }
    studio.on('canvasSettled', settled);
    function failedChoices(reason) {
      if (choiceTimer) clearTimeout(choiceTimer);
      choiceTimer = null;
      wasTyping = false;
      withoutChoice(true);
      screen.value = '';
      showScreen();
      canvasWarning = reason;
      refresh(0);
    }
    // Keep only the chosen funnel's frame. A failed catalogue can leave the picker empty.
    function withoutChoice(failed) {
      keeps = failed && !!studio.canvasStands && studio.canvasStands(picker.value || pick.funnel || '');
      frameless = failed && !keeps;
    }
    function timedOut() {
      var typing = studio.typingOnCanvas && studio.typingOnCanvas();
      if (typing || wasTyping) {
        wasTyping = typing;
        choiceTimer = setTimeout(timedOut, HANGS);
        return;
      }
      var reason = 'Could not load the page frame in time.';
      if (editorFrame) editorFrame.style.visibility = '';
      if (!ready) return failedChoices(reason);
      choiceTimer = null;
      canvasWarning = reason;
      showStatus();
    }
    // After 701 ms, renderStudioCanvas reveals the section so edits can start while the frame loads.
    function openingSlow() {
      if (!ready && !(studio.canvasStands && studio.canvasStands())) { frameless = true; refresh(0); }
      else showStatus();
    }
    if (editorFrame) editorFrame.onOpeningSlow = openingSlow;
    function loadingChoices(restart) {
      if (restart || ready) {
        if (choiceTimer && editorFrame && editorFrame.style.visibility !== 'hidden') {
          clearTimeout(choiceTimer);
          choiceTimer = null;
          wasTyping = false;
        }
        canvasWarning = '';
        frameless = !studio.state().public_id;
        keeps = false;
      }
      ready = false;
      refresh(0);
    }
    function choicesReady() {
      ready = true;
      var selected = funnels[picker.value];
      withoutChoice(!!(detailWarning || screenWarning || (selected ? selected.partial : catalogueWarning)));
      refresh(0);
    }
    function refresh(delay) {
      var version = ++renderVersion;
      if (typeof clearTimeout === 'function') clearTimeout(timer);
      open.disabled = true;
      if (!delay) canvas.style.visibility = 'hidden';
      var bare = frameless || !frameToggle.checked || (ready && !picker.value && !keeps);
      if (bare && editorFrame) editorFrame.style.visibility = '';
      // The canvas is drawn again also when the choice came back the same.
      var known = bare || ready && !keeps;
      if (studio.previewContextChanged && studio.previewContextChanged(known, frameless, known && drawAgain)) painting = true;
      drawAgain = !known;
      if (ready && !painting) settled();
      else {
        if (!choiceTimer && !canvasWarning && typeof setTimeout === 'function') choiceTimer = setTimeout(timedOut, HANGS);
        showStatus();
      }
      if (!ready) return;
      if (typeof setTimeout === 'function') timer = setTimeout(function () { draw(version); }, delay);
      else draw(version);
    }
    function loadCatalogue() {
      var catalogue = { quotes: [], groups: Object.create(null), incomplete: false };
      function incomplete() {
        catalogue.incomplete = true;
      }
      function page(n) {
        return read('/quotes?page_size=100&page=' + n).then(function (reply) {
          catalogue.quotes = catalogue.quotes.concat(reply.items);
          if (reply.paging && reply.paging.has_next) return page(n + 1);
        });
      }
      var cursor = 0;
      function nextQuote() {
        if (cursor >= catalogue.quotes.length) return;
        var quote = catalogue.quotes[cursor++];
        return read('/quotes/' + encodeURIComponent(quote.public_id) + '/funnels').then(function (reply) {
          catalogue.groups[quote.public_id] = reply.items;
        }).catch(incomplete).then(nextQuote);
      }
      return page(1).catch(incomplete).then(function () {
        return Promise.all(catalogue.quotes.slice(0, 4).map(nextQuote));
      }).then(function () { return catalogue; });
    }
    // FULL-FK: the funnel Preview in starts on — the one the editor was opened from (quote_id: the section's
    // placements in that quote first, then the quote's other funnels), or, opened from the Sections list, the
    // section's only funnel. '' when neither applies, or once the operator has picked a funnel here.
    var operatorPicked = false;
    function startFunnel(catalogue, usage, context) {
      if (operatorPicked) return '';
      if (context) return context.public_id;
      var root = document.querySelector('[data-insp-root]');
      var opened = root && root.getAttribute('data-insp-quote-id');
      var ids = [];
      function add(id) { if (id && funnels[id] && ids.indexOf(id) === -1) ids.push(id); }
      function quoteFunnels(publicId) { (catalogue.groups[publicId] || []).forEach(function (row) { add(row.public_id); }); }
      if (opened) {
        var match = function (id, publicId) { return String(id) === opened || publicId === opened; };
        usage.forEach(function (row) { if (match(row.quote_id, row.quote_public_id)) add(row.funnel_public_id); });
        catalogue.quotes.forEach(function (quote) { if (match(quote.id, quote.public_id)) quoteFunnels(quote.public_id); });
        return ids[0] || '';
      }
      // A placement names its funnel; a quote-wide use (shared page, pop-up rule) reaches every funnel of the quote.
      usage.forEach(function (row) { add(row.funnel_public_id); });
      usage.forEach(function (row) {
        var placed = usage.some(function (other) { return other.quote_public_id === row.quote_public_id && other.funnel_public_id; });
        if (!row.funnel_public_id && !placed) quoteFunnels(row.quote_public_id);
      });
      return ids.length === 1 ? ids[0] : '';
    }
    function populateFunnels(catalogue, usage, context) {
      funnels = Object.create(null);
      catalogue.quotes.forEach(function (quote) {
        (catalogue.groups[quote.public_id] || []).forEach(function (row) {
          funnels[row.public_id] = { quote: quote.public_id, variants: row.variants };
        });
      });
      var options = themeChoices(catalogue.quotes, catalogue.groups).map(function (choice) {
        var pieces = choice.label.split(' · ');
        var label = pieces.length === 2 && pieces[1].indexOf(pieces[0]) === 0 ? pieces[1] : choice.label;
        return { value: choice.funnelPublicId, label: label };
      });
      var placed = '';
      usage.forEach(function (row) {
        var id = row.funnel_public_id;
        if (!id) return;
        var funnel = funnels[id];
        // Placements supply the original default version, and permit a partial
        // preview (with Retry) if the saved funnel catalogue is unavailable.
        if (!funnel && catalogue.incomplete) {
          funnel = funnels[id] = { quote: row.quote_public_id, variants: [], partial: true };
          options.push({ value: id, label: [row.quote_name, row.funnel_name].filter(Boolean).join(' · ') || id });
        }
        if (!funnel) return;
        if (!placed) placed = id;
        if (!funnel.placement) funnel.placement = row.variant_public_id;
        if (funnel.partial && row.variant_public_id && !funnel.variants.some(function (v) { return v.public_id === row.variant_public_id; })) {
          funnel.variants.push({ public_id: row.variant_public_id, variant_label: row.variant_label, status: row.variant_status });
        }
      });
      // FULL-FK: Preview in starts on the funnel the editor was opened from (quote_id), or — opened from the Sections
      // list — on the section's only funnel. Otherwise the last pick (or the first placement) as before.
      var opening = startFunnel(catalogue, usage, context);
      if (opening && !funnels[opening]) {
        catalogueWarning = 'Could not load the saved funnel.';
        setChoices(picker, options, '', 'Saved funnel unavailable');
        picker.firstChild.disabled = true;
        return;
      }
      if (opening) {
        setChoices(picker, options, opening, '');
        return;
      }
      var saved = funnels[pick.funnel];
      if (catalogue.incomplete && pick.funnel && (!saved ||
          (saved.partial && pick.variant && !saved.variants.some(function (v) { return v.public_id === pick.variant; })))) {
        // The unread quote can still own this pick. Preserve it across other
        // controls and a Retry until the operator chooses a different funnel.
        setChoices(picker, options, '', 'Saved funnel unavailable');
        picker.firstChild.disabled = true;
        return;
      }
      // The remembered pick is shared across sections. An unused one has no
      // opening frame until a funnel is explicitly picked here.
      var unused = studio.state().public_id && !operatorPicked && !usage.length;
      setChoices(picker, options, saved && !unused ? pick.funnel : placed, unused || !options.length ? sectionOnly : '');
    }
    function loadScreens(previous) {
      var ticket = ++contextVersion;
      var rows = [];
      screenWarning = '';
      function add(id, name) {
        rows.push({ value: id, label: (rows.length + 1) + ' · ' + (name || id) });
      }
      function pageScreens(page) {
        page.slots.forEach(function (slot) {
          slot.candidates.forEach(function (candidate) { add(candidate.section_id, candidate.section_name); });
        });
      }
      function show() {
        setChoices(screen, rows, previous, 'Section being edited');
        showScreen();
        choicesReady();
      }
      var owner = structure && structure.funnels.find(function (f) { return f.public_id === picker.value; });
      if (!owner) { show(); return; }
      var shared = structure.shared_page;
      if (!variant.value || variant.value === owner.active_variant_public_id) {
        // Page and slot position determine visitor order. A later insertion
        // into an early page keeps its flat attachment at the end (quotes-handlers.ts:4505).
        if (shared) pageScreens(shared);
        owner.active_variant_pages.forEach(pageScreens);
        show();
        return;
      }
      // Only the board arm's pages ride /structure. The variant preview resolves
      // shared + version pages with sectionsFromPages (quotes-handlers.ts:6442).
      loadingChoices(false);
      setChoices(screen, [], '', 'Loading screens…');
      var version = owner.variants.find(function (v) { return v.public_id === variant.value; });
      var labels = Object.create(null);
      (shared ? shared.sections : []).concat(version ? version.sections : []).forEach(function (s) {
        labels[s.section_public_id] = s.section_name;
      });
      return read('/variants/' + encodeURIComponent(variant.value) + '/preview', { mode: 'frame' }).then(function (reply) {
        if (ticket !== contextVersion) return;
        reply.config.sections.forEach(function (s) { add(s.section_public_id, labels[s.section_public_id] || s.headline); });
        show();
      }).catch(function () {
        if (ticket !== contextVersion) return;
        screenWarning = 'Could not load screens for this version.';
        show();
      });
    }
    function selectFunnel(byOperator, previousScreen) {
      var ticket = ++contextVersion;
      loadingChoices(byOperator);
      structure = null;
      showThemeName();
      savedSiteUnavailable = false;
      detailWarning = '';
      screenWarning = '';
      var funnel = funnels[picker.value];
      var waitingForPick = !picker.value && catalogueWarning && pick.funnel;
      if (!waitingForPick && pick.funnel !== picker.value) {
        pick.funnel = picker.value;
        delete pick.variant;
        delete pick.site;
      }
      titleChoice(picker);
      var versions = funnel ? funnel.variants : [];
      var preferredVersion = versions.find(function (v) { return v.public_id === pick.variant; }) ||
        versions.find(function (v) { return v.public_id === funnel.placement; }) ||
        versions.find(function (v) { return v.status === 'active'; });
      setChoices(variant, versions.map(function (v) {
        return { value: v.public_id, label: v.variant_label || v.public_id };
      }), preferredVersion && preferredVersion.public_id, versions.length ? '' : 'No version');
      if (!waitingForPick) pick.variant = variant.value;
      setChoices(site, [], '', 'No site branding');
      setChoices(screen, [], '', 'Section being edited');
      frameToggle.disabled = !funnel;
      if (waitingForPick) { failedChoices(catalogueWarning); return; }
      if (!funnel || !funnel.quote) { choicesReady(); return; }
      var base = '/quotes/' + encodeURIComponent(funnel.quote);
      function detail(path, label) {
        return read(base + path).catch(function () {
          if (ticket === contextVersion) failedChoices('Could not load ' + label + '.');
          return null;
        });
      }
      return Promise.all([
        detail('/activation', 'site branding'),
        detail('/structure', 'screens')
      ]).then(function (replies) {
        if (ticket !== contextVersion) return;
        var activation = replies[0];
        savedSiteUnavailable = !activation && !!pick.site;
        structure = replies[1];
        showThemeName();
        var sites = activation ? activation.sites : [];
        var enabled = sites.filter(function (s) { return s.enabled; });
        var defaultSite = (byOperator || !funnel.placement) && enabled.length === 1 ? enabled[0].site_id : '';
        var siteValue = pick.site === '' || sites.some(function (s) { return s.site_id === pick.site; }) ? pick.site : defaultSite;
        setChoices(site, sites.map(function (s) {
          return { value: s.site_id, label: s.domain || s.site_name || s.site_id };
        }), siteValue, savedSiteUnavailable ? 'Saved site unavailable' : 'No site branding');
        if (activation) pick.site = site.value;
        if (!activation || !structure) detailWarning = 'Could not load ' +
          [!activation && 'site branding', !structure && 'screens'].filter(Boolean).join(' and ') + '.';
        if (byOperator) remember();
        return loadScreens(previousScreen);
      });
    }
    function loadChoices() {
      var ticket = ++contextVersion;
      var previousScreen = screen.value;
      catalogueWarning = detailWarning = screenWarning = '';
      loadingChoices(true);
      picker.disabled = variant.disabled = site.disabled = screen.disabled = true;
      var id = studio.state().public_id;
      var usage = id ? read('/sections/' + encodeURIComponent(id) + '/usage').then(function (r) { return r.usage.variants; }).catch(function () { return null; })
        : Promise.resolve([]);
      // Use the inspector's opening choice, including its fallback for a stale address.
      var inspector = window.__LG_INSPECTOR__;
      var context = !operatorPicked && inspector.funnelContext ? inspector.funnelContext() : null;
      // An unused section need not wait for the catalogue of unrelated funnels.
      if (id && context && !pick.funnel) context = context.then(function (row) {
        if (!row && ticket === contextVersion) { frameless = true; refresh(0); }
        return row;
      });
      choicesLoaded = Promise.all([loadCatalogue(), usage, context]);
      choicesLoaded.then(function (replies) {
        if (ticket !== contextVersion) return;
        catalogueWarning = replies[0].incomplete || !replies[1] ? 'Could not load all saved funnels.' : '';
        populateFunnels(replies[0], replies[1] || [], replies[2]);
        return selectFunnel(false, previousScreen);
      }).catch(function () {
        if (ticket === contextVersion) failedChoices('Could not load the saved funnels.');
      });
    }
    function changeLook() { refresh(0); }
    if (themePicker) themePicker.addEventListener('change', changeLook);
    if (designPicker) designPicker.addEventListener('change', changeLook);
    picker.addEventListener('change', function () {
      if (themePicker) themePicker.value = '';
      operatorPicked = true;
      selectFunnel(true, '');
      remember();
    });
    variant.addEventListener('change', function () {
      pick.variant = variant.value;
      showThemeName();
      titleChoice(variant);
      remember();
      if (structure) loadScreens(screen.value);
      else refresh(0);
    });
    site.addEventListener('change', function () {
      pick.site = site.value;
      titleChoice(site);
      remember();
      refresh(0);
    });
    frameToggle.addEventListener('change', function () {
      pick.frame = frameToggle.checked;
      remember();
      refresh(0);
    });
    screen.addEventListener('change', function () { titleChoice(screen); showScreen(); refresh(0); });
    Array.prototype.forEach.call(devices, function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-preview-device') === viewport));
      button.addEventListener('click', function () {
        pick.device = viewport = button.getAttribute('data-preview-device');
        setDevice();
        remember();
        Array.prototype.forEach.call(devices, function (other) { other.setAttribute('aria-pressed', String(other === button)); });
        refresh(0);
      });
    });
    root.querySelector('[data-preview-refresh]').addEventListener('click', loadChoices);
    open.addEventListener('click', function () {
      if (open.disabled || drawnVersion !== renderVersion) return;
      var tab = window.open('', '_blank');
      if (!tab) { message('Allow a new tab to open the preview.', false); return; }
      tab.opener = null;
      var doc = tab.document;
      doc.title = 'Funnel preview';
      doc.body.style.margin = '0';
      var base = doc.createElement('base');
      base.href = document.baseURI;
      doc.head.appendChild(base);
      var frame = doc.createElement('iframe');
      frame.setAttribute('title', canvas.getAttribute('title'));
      frame.setAttribute('sandbox', canvas.getAttribute('sandbox'));
      var currentDoc = canvas.contentDocument;
      frame.setAttribute('srcdoc', currentDoc && currentDoc.querySelector('[data-p10-painted]')
        ? '<!doctype html>' + currentDoc.documentElement.outerHTML : canvas.getAttribute('srcdoc'));
      var width = viewport === 'mobile' ? 390 : 1280;
      frame.style.cssText = 'position:absolute;top:0;left:50%;border:0;transform-origin:top center;width:' + width + 'px';
      function fit() {
        var scale = Math.min(1, tab.innerWidth / width);
        frame.style.height = Math.ceil(tab.innerHeight / scale) + 'px';
        frame.style.transform = 'translateX(-50%) scale(' + scale + ')';
      }
      tab.addEventListener('resize', fit);
      fit();
      doc.body.appendChild(frame);
    });
    retry.addEventListener('click', function () {
      // The same choice must be drawn again too: its last drawing may never have been answered.
      drawAgain = true;
      loadChoices();
    });
    function refreshDraft() {
      if (!screen.value || screen.value === studio.state().public_id) refresh(200);
    }
    var sampleField = document.getElementById('lg-dependency-answers');
    if (sampleField) sampleField.addEventListener('change', function () { refresh(0); });
    // A widget can finish its own event after it has published a change. Read
    // the settled draft on the same debounce as a normal inspector change.
    function changedControl(event) {
      if (event.target && event.target.closest && event.target.closest('[data-insp-control]')) refreshDraft();
    }
    document.addEventListener('input', changedControl, true);
    document.addEventListener('change', changedControl, true);
    document.addEventListener('click', changedControl, true);
    studio.on('change', refreshDraft);
    if (window.__LG_INSPECTOR__.on) window.__LG_INSPECTOR__.on('changes', refreshDraft);
    studio.on('saved', loadChoices);
    loadChoices();
    // Zero means the 701 ms timer fired before this module mounted.
    if (editorFrame && editorFrame.openingTimer === 0) openingSlow();
    // The canvas starts as Phone. Once the page's own listeners stand, bring it to the remembered size.
    if (viewport === 'desktop') Promise.resolve().then(function () { root.querySelector('[data-preview-device="desktop"]').click(); });
    ${previewOverlayScript}
  }});`,
} satisfies StudioModule;
