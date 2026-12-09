import type { StudioModule } from "../inspector/types";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { previewRequestBody } from "./preview";
import { parseSectionContinueVisibleWhen } from "../../../public/leadgen/config-dto";
import { LG_DYN_ENGINE_JS } from "../../../public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../../../public/leadgen/dynamic/packs.generated";
import { ACTION_OPEN_POPUP } from "../../../public/leadgen/dynamic/shared/actions";

// The section endpoint inlines packs for a single section. Quote settings
// can require additional visitor scripts, even when every section is classic.
const quotePackNames = ["l1", "l1-calc", "l7", "l7-triggers", "l3-prefetch", "l12"];
const inlineSource = (js: string) => js.replace(/<\/script/gi, "<\\/script");
const quotePackScripts = Object.fromEntries(quotePackNames.map(name => [name, inlineSource(LG_DYN_PACKS[name]!.js)]));

// There is no engine-wide pause. Capture the painted state in the opaque
// runtime document. Its parent replaces the frame, destroying its timers.
const freezeScreen = `window.addEventListener('message', function (event) {
  if (event.source !== window.parent || event.data !== 'lg-play-pause') return;
  (document.getAnimations ? document.getAnimations() : []).forEach(function (animation) {
    animation.pause();
    try { animation.commitStyles(); } catch (_) { /* e.g. a pseudo-element */ }
  });
  var page = document.documentElement;
  Array.prototype.forEach.call(page.querySelectorAll('input,select,textarea'), function (field) {
    if (field.tagName === 'SELECT') {
      Array.prototype.forEach.call(field.options, function (option) { option.toggleAttribute('selected', option.selected); });
    } else if (field.tagName === 'TEXTAREA') field.textContent = field.value;
    else {
      field.setAttribute('value', field.value);
      field.toggleAttribute('checked', field.checked);
    }
  });
  Array.prototype.forEach.call(page.querySelectorAll('script,iframe,object,embed'), function (node) { node.parentNode.removeChild(node); });
  Array.prototype.forEach.call(page.querySelectorAll('[autoplay]'), function (node) { node.removeAttribute('autoplay'); });
  var style = document.createElement('style');
  style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';
  document.head.appendChild(style);
  if (window.scrollY) {
    page.style.overflow = 'hidden';
    document.body.style.position = 'relative';
    document.body.style.top = -window.scrollY + 'px';
  }
  window.parent.postMessage({ type: 'lg-play-frozen', html: '<!doctype html>' + page.outerHTML }, '*');
});
document.addEventListener('DOMContentLoaded', function () { window.parent.postMessage({ type: 'lg-play-running' }, '*'); });`;

// The enclosing document owns frame-src. Even a visitor action that assigns
// location in the inner frame cannot navigate it to a tracking or payment URL.
// The screen inherits connect-src, including the restriction on sendBeacon.
const playShell = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src about:; connect-src 'none'; form-action 'none'; base-uri 'none'; script-src 'unsafe-inline'; script-src-attr 'none'; style-src 'unsafe-inline' https: http:; img-src https: http: data: blob:; font-src https: http: data:; media-src https: http: data: blob:">
<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0}</style></head><body>
<iframe sandbox="allow-scripts" title="Playing screen"></iframe><script>
var screenFrame = document.querySelector('iframe');
var paused = false;
window.addEventListener('message', function (event) {
  var data = event.data;
  if (event.source === window.parent) {
    if (data === 'lg-play-pause') {
      paused = true;
      screenFrame.contentWindow.postMessage(data, '*');
    } else if (data && data.type === 'lg-play-document' && !screenFrame.hasAttribute('srcdoc')) {
      screenFrame.setAttribute('srcdoc', data.html);
    }
    return;
  }
  if (event.source !== screenFrame.contentWindow || !data) return;
  if (!paused && (data.type === 'lg-preview-event' || data.type === 'lg-play-running')) {
    window.parent.postMessage(data, '*');
  } else if (paused && data.type === 'lg-play-frozen') {
    var still = document.createElement('iframe');
    still.setAttribute('title', 'Paused screen');
    still.setAttribute('sandbox', '');
    still.setAttribute('inert', '');
    still.setAttribute('srcdoc', data.html);
    screenFrame.parentNode.replaceChild(still, screenFrame);
    screenFrame = still;
    window.parent.postMessage({ type: 'lg-play-paused' }, '*');
  }
});
window.parent.postMessage({ type: 'lg-play-ready' }, '*');
</script></body></html>`;

export const module: StudioModule = {
  key: "play",
  region: "top",
  html: () => `<div data-play-controls role="group" aria-label="Play">
    <button type="button" class="btn btn-sm btn-primary" data-play-screen>▶ Play this screen</button>
    <button type="button" class="btn btn-sm btn-secondary" data-play-start>Play from the start</button>
    <button type="button" class="btn btn-sm btn-secondary" data-play-pause disabled>Pause</button>
    <div data-play-answers role="group" aria-label="Answers while playing">
      <span>Answers while playing</span>
      <button type="button" class="btn btn-sm" data-play-mode="ask" aria-pressed="false">Ask me</button>
      <button type="button" class="btn btn-sm" data-play-mode="sample" aria-pressed="true">Use sample answers</button>
    </div>
    <span data-play-status role="status"></span>
    <p class="form-help">Play runs animations, timers, pop-ups and Continue rules exactly as visitors see them. No events are sent.</p>
  </div>`,
  css: `[data-play-controls]{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
    [data-play-answers]{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
    [data-play-mode][aria-pressed="true"]{font-weight:700;background:var(--c-primary,#1b3a5c);color:#fff}
    [data-play-controls] p{flex-basis:100%;margin:0}
    .studio-play-host{position:relative}
    .studio-play-surface{position:absolute;inset:0;z-index:2;overflow:hidden;background:var(--c-surface,#fff)}
    .studio-root .studio-play-surface iframe{position:absolute;left:50%;top:0;max-width:none;border:0;transform-origin:top center}`,
  script: `window.__LG_INSPECTOR__.module('play', { mount: function (root, studio) {
    var buildBody = ${previewRequestBody.toString()};
    var continueRule = ${parseSectionContinueVisibleWhen.toString()};
    var host = document.querySelector('.studio-cell-canvas');
    var preview = document.querySelector('[data-studio-module="preview"]');
    var picker = preview && preview.querySelector('[data-preview-in]');
    var pause = root.querySelector('[data-play-pause]');
    var status = root.querySelector('[data-play-status]');
    var surface = document.createElement('div');
    surface.className = 'studio-play-surface';
    var frame, request, pendingHtml, width;

    var modeKey = 'lg-studio-play-answers';
    var mode = 'sample';
    try { if (window.localStorage.getItem(modeKey) === 'ask') mode = 'ask'; } catch (_) {}
    var modes = root.querySelectorAll('[data-play-mode]');
    function showMode() {
      Array.prototype.forEach.call(modes, function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-play-mode') === mode));
      });
    }
    showMode();
    Array.prototype.forEach.call(modes, function (button) {
      button.addEventListener('click', function () {
        var next = button.getAttribute('data-play-mode');
        if (next === mode) return;
        stop();
        mode = next;
        try { window.localStorage.setItem(modeKey, mode); } catch (_) {}
        showMode();
      });
    });
    function answersForPlay() {
      if (mode === 'ask') return null;
      var field = document.getElementById('lg-dependency-answers');
      if (!field || !field.value.trim()) return null;
      try {
        var answers = JSON.parse(field.value);
        return answers && typeof answers === 'object' && !Array.isArray(answers) && Object.keys(answers).length ? answers : null;
      } catch (_) { return null; }
    }

    function stop() {
      if (request) request.abort();
      request = null;
      frame = null;
      pendingHtml = null;
      surface.textContent = '';
      if (surface.parentNode) surface.parentNode.removeChild(surface);
      if (host) host.classList.remove('studio-play-host');
      pause.disabled = true;
      status.textContent = '';
    }
    function fit() {
      if (!frame || !surface.clientWidth) return;
      var scale = Math.min(1, surface.clientWidth / width);
      frame.style.width = width + 'px';
      frame.style.height = Math.ceil(surface.clientHeight / scale) + 'px';
      frame.style.transform = 'translateX(-50%) scale(' + scale + ')';
    }
    if (host && window.ResizeObserver) new window.ResizeObserver(fit).observe(host);

    function read(path, signal, body) {
      var init = { credentials: 'same-origin', signal: signal, headers: { Accept: 'application/json' } };
      if (body !== undefined) {
        init.method = 'POST';
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return window.fetch('/api/admin/leadgen' + path, init).then(function (response) {
        if (!response.ok) throw new Error('Could not load the screen for Play.');
        return response.json();
      });
    }
    function selectedVariant(funnel, editedId, signal) {
      // L2-05 draws the exact picked variant and quote IDs on its preview root.
      var canvas = preview.querySelector('.studio-preview-canvas');
      var drawn = canvas && canvas.contentDocument && canvas.contentDocument.getElementById('lg-funnel-root');
      if (drawn && drawn.getAttribute('data-funnel-id') === funnel && drawn.getAttribute('data-funnel-variant-id')) {
        return Promise.resolve(drawn.getAttribute('data-funnel-variant-id'));
      }
      // The picker can change before its canvas paints. Use the same first
      // usage row per funnel as preview.ts, including an inactive picked arm.
      var usage = editedId ? read('/sections/' + encodeURIComponent(editedId) + '/usage', signal) : Promise.resolve(null);
      return usage.then(function (reply) {
        var row = reply && reply.usage.variants.find(function (item) { return item.funnel_public_id === funnel; });
        if (row && row.variant_public_id) return row.variant_public_id;
        return read('/funnels/' + encodeURIComponent(funnel), signal).then(function (owner) {
          var variant = owner.variants.find(function (v) { return v.status === 'active'; }) || owner.variants[0];
          if (!variant) throw new Error('This funnel has no version to play.');
          return variant.public_id;
        });
      });
    }
    function screenDocument(id, model, device, signal, answers) {
      // frame_context returns composed markup before the handler's runtime branch.
      var body = buildBody({ content: model.content, viewport: device, funnelPublicId: null });
      if (id) body.section_public_id = id;
      body.runtime = true;
      if (answers) body.sim = { answers: answers };
      body.headline = model.headline_text;
      body.subheadline = model.subheadline_text;
      body.continue_mode = model.continue_mode;
      body.address_validation_enabled = model.address_validation_enabled;
      body.design_overrides = model.design_overrides;
      body.continue_timing = model.continue_timing;
      body.dyn = model.dyn;
      body.display_mode = model.display_mode;
      return read('/sections/preview', signal, body).then(function (reply) {
        if (!reply.preview || !reply.preview.events_html) throw new Error('The runtime preview is unavailable.');
        var doc = new DOMParser().parseFromString(reply.preview.events_html, 'text/html');
        var shell = doc.getElementById('lg-funnel-root');
        if (!shell || shell.getAttribute('data-lg-preview') !== '1') throw new Error('The runtime preview is unavailable.');
        var config = JSON.parse(doc.getElementById('lg-config').textContent);
        var section = config.sections[0];
        var rule = continueRule(body.content_json);
        if (rule) section.continue_visible_when = rule;
        return { doc: doc, config: config, section: section, el: shell.querySelector('[data-lg-section]') };
      });
    }
    function assemble(units, quote, openPopup) {
      var first = units[0], doc = first.doc, mount = doc.querySelector('[data-lg-mount]');
      var banners = mount.querySelector('[data-lg-banners]');
      var dynamicEngine, packs = new Map(), styles = new Set();
      function addPack(name) {
        if (packs.has(name)) return;
        var scripts = ${jsonForScriptTag(quotePackScripts)};
        var tag = doc.createElement('script');
        tag.setAttribute('data-lg-dyn-pack', name);
        tag.textContent = scripts[name];
        packs.set(name, tag);
      }
      first.config.sections = units.map(function (unit, index) {
        unit.section.section_index = index;
        unit.el.setAttribute('data-lg-index', index);
        if (index) unit.el.setAttribute('data-screen-label', String(index + 1).padStart(2, '0') + ' · ' + unit.section.headline);
        unit.el.hidden = index !== 0;
        if (index) mount.insertBefore(unit.el, banners);
        // Answer media and choice styles depend on the parts in each screen.
        Array.prototype.forEach.call(unit.doc.querySelectorAll('head style'), function (style) {
          if (index && !styles.has(style.textContent)) doc.head.appendChild(style);
          styles.add(style.textContent);
        });
        dynamicEngine = dynamicEngine || unit.doc.querySelector('script[data-lg-dyn-engine]');
        Array.prototype.forEach.call(unit.doc.querySelectorAll('script[data-lg-dyn-pack]'), function (tag) {
          packs.set(tag.getAttribute('data-lg-dyn-pack'), tag);
        });
        return unit.section;
      });
      if (Object.keys(quote).length) {
        first.config.dyn = { quote: quote };
        if (quote.variables) ['l1', 'l1-calc'].forEach(addPack);
        if (quote.popups) ['l7', 'l7-triggers'].forEach(addPack);
        if (!dynamicEngine) {
          dynamicEngine = doc.createElement('script');
          dynamicEngine.setAttribute('data-lg-dyn-engine', '');
          dynamicEngine.textContent = ${jsonForScriptTag(inlineSource(LG_DYN_ENGINE_JS))};
          ['l3-prefetch', 'l12'].forEach(addPack);
        }
      }
      if (dynamicEngine) {
        // One engine and one instance of each visitor pack for the whole run.
        Array.prototype.forEach.call(doc.querySelectorAll('script[data-lg-runtime-version],script[data-lg-dyn-engine],script[data-lg-dyn-pack]'),
          function (tag) { tag.parentNode.removeChild(tag); });
        doc.body.appendChild(dynamicEngine);
        packs.forEach(function (tag) { doc.body.appendChild(tag); });
      }
      doc.getElementById('lg-config').textContent = JSON.stringify(first.config).replace(/</g, '\\\\u003c');
      var bridge = doc.createElement('script');
      bridge.textContent = ${jsonForScriptTag(freezeScreen)};
      if (openPopup) {
        bridge.textContent += '\\ndocument.addEventListener("DOMContentLoaded", function () { window.__LG_DYN__.actions.' +
          ${JSON.stringify(ACTION_OPEN_POPUP)} + '({section:' + JSON.stringify(openPopup).replace(/</g, '\\\\u003c') + ',via:"preview"}); });';
      }
      doc.body.appendChild(bridge);
      return '<!doctype html>' + doc.documentElement.outerHTML;
    }
    function quoteVariables(settings) {
      // GET returns validated settings. Mirror the visitor projection in
      // dynamic/l1/area.ts:193-207, including the unit source for calculations.
      var vars = {}, units = {};
      if (settings.calcs.length) vars.calcs = settings.calcs.map(function (calc) {
        if (calc.unit_from) units['calc:' + calc.id] = calc.unit_from;
        return { id: calc.id, tree: calc.tree };
      });
      if (Object.keys(units).length) vars.unit_from = units;
      if (settings.timers.length) vars.timers = settings.timers.map(function (timer) {
        var row = { id: timer.id, start: timer.start, seconds: timer.seconds };
        if (timer.counts_to) row.counts_to = { kind: timer.counts_to.kind, value: timer.counts_to.value };
        if (timer.at_zero) row.at_zero = timer.at_zero;
        if (timer.at_zero === 'go_screen') row.at_zero_screen = timer.at_zero_screen;
        return row;
      });
      return vars;
    }
    function start(fromStart) {
      stop();
      if (!host) return;
      var funnel = picker && picker.value;
      if (fromStart && !funnel) { status.textContent = 'Choose a funnel in Preview in to play from the start.'; return; }
      var controller = request = new AbortController();
      var signal = controller.signal;
      var editedId = studio.state().public_id;
      var draft = studio.draftSection();
      var answers = answersForPlay();
      var deviceButton = preview && preview.querySelector('[data-preview-device][aria-pressed="true"]');
      var device = deviceButton && deviceButton.getAttribute('data-preview-device') === 'desktop' ? 'desktop' : 'mobile';
      width = device === 'desktop' ? 1280 : 390;
      status.textContent = 'Loading Play…';
      function unit(id) {
        if (id === editedId) return screenDocument(id, draft, device, signal, answers);
        return read('/sections/' + encodeURIComponent(id), signal).then(function (row) {
          row.content = row.content_json;
          row.design_overrides = row.design_overrides_json;
          return screenDocument(id, row, device, signal, answers);
        });
      }
      var result;
      if (!funnel) {
        result = unit(editedId).then(function (current) {
          return assemble([current], {}, draft.display_mode === 'popup' && current.section.section_public_id);
        });
      } else {
        result = selectedVariant(funnel, editedId, signal).then(function (variant) {
          // The composed variant preview resolves the shared first page before
          // the chosen variant's screens (quotes-handlers.ts, sectionsFromPages).
          return read('/variants/' + encodeURIComponent(variant) + '/preview', signal, { mode: 'frame' });
        }).then(function (reply) {
          var sections = reply.config.sections;
          var ids = sections.filter(function (s) {
            return (s.section_public_id === editedId ? draft.display_mode : s.display_mode) !== 'popup';
          }).map(function (s) { return s.section_public_id; });
          if (!fromStart) {
            var at = ids.indexOf(editedId);
            ids = at < 0 ? [editedId] : ids.slice(at);
          }
          if (!ids.length) throw new Error('This funnel has no screens to play.');
          var quoteId = encodeURIComponent(reply.config.quote_id);
          return Promise.all([read('/dyn/l7/settings?quote=' + quoteId, signal),
            read('/dyn/l1/variables?quote_id=' + quoteId, signal)]).then(function (settings) {
            // Rules and target content come from the same quote as the preview.
            // The real l7 packs decide where, when and how often a rule fires.
            var quote = {}, vars = quoteVariables(settings[1].settings);
            if (Object.keys(vars).length) quote.variables = vars;
            var rules = settings[0].rules.filter(function (rule) {
              return !rule.where.length || rule.where.some(function (id) { return ids.indexOf(id) !== -1; });
            });
            if (rules.length) quote.popups = { rules: rules };
            var popups = new Set();
            sections.forEach(function (s) { if (s.display_mode === 'popup') popups.add(s.section_public_id); });
            // Like resolver.ts:2050-2064, append only existing active pop-ups.
            // The settings route puts every rule target first in its picker.
            var active = new Set(settings[0].popups.map(function (row) { return row.section_public_id; }));
            rules.forEach(function (rule) { if (active.has(rule.popup)) popups.add(rule.popup); });
            ids.forEach(function (id) { popups.delete(id); });
            ids = ids.concat(Array.from(popups));
            var units = [], cursor = 0;
            function loadNext() {
              if (signal.aborted || cursor === ids.length) return;
              var index = cursor++;
              return unit(ids[index]).then(function (loaded) { units[index] = loaded; return loadNext(); });
            }
            return Promise.all(ids.slice(0, 4).map(loadNext)).then(function () {
              if (signal.aborted) return;
              return assemble(units, quote, !fromStart && draft.display_mode === 'popup' && units[0].section.section_public_id);
            });
          });
        });
      }
      result.then(function (html) {
        if (request !== controller) return;
        pendingHtml = html;
        frame = document.createElement('iframe');
        frame.setAttribute('title', 'Play this screen');
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.setAttribute('srcdoc', ${jsonForScriptTag(playShell)});
        host.classList.add('studio-play-host');
        host.appendChild(surface);
        surface.appendChild(frame);
        fit();
      }).catch(function (error) {
        if (request !== controller) return;
        stop();
        status.textContent = error.message || 'Could not load the screen for Play.';
      });
    }
    window.addEventListener('message', function (event) {
      var data = event.data;
      if (!frame || event.source !== frame.contentWindow || !data) return;
      if (data.type === 'lg-play-ready' && pendingHtml) {
        frame.contentWindow.postMessage({ type: 'lg-play-document', html: pendingHtml }, '*');
        pendingHtml = null;
      } else if (data.type === 'lg-play-running') {
        pause.disabled = false;
        status.textContent = 'Playing';
      } else if (data.type === 'lg-play-paused') {
        status.textContent = 'Paused';
      } else if (data.type === 'lg-preview-event' && Array.isArray(data.events)) {
        // The Studio listener accepts only its own two windows. Apply the same
        // source check above to this module's frame and use the existing list.
        var list = document.querySelector('[data-studio-events-list]');
        if (list) data.events.forEach(function (event) {
          var fields = Object.assign({}, event), name = String(fields.event_type || 'event');
          delete fields.event_type;
          var row = document.createElement('li'), label = document.createElement('span');
          label.className = 'studio-event-type';
          label.textContent = name;
          row.setAttribute('data-event-type', name);
          row.appendChild(label);
          row.appendChild(document.createTextNode(' ' + JSON.stringify(fields)));
          list.appendChild(row);
        });
      }
    });
    root.querySelector('[data-play-screen]').addEventListener('click', function () { start(false); });
    root.querySelector('[data-play-start]').addEventListener('click', function () { start(true); });
    pause.addEventListener('click', function () {
      if (!frame || pause.disabled) return;
      pause.disabled = true;
      frame.contentWindow.postMessage('lg-play-pause', '*');
    });
    if (preview) {
      var launch = preview.querySelector('.studio-preview-play');
      if (launch) launch.addEventListener('click', function (event) {
        event.stopImmediatePropagation();
        start(false);
      }, true);
      var edit = preview.querySelector('.studio-preview-edit');
      if (edit) edit.addEventListener('click', stop);
      if (picker) picker.addEventListener('change', stop);
      Array.prototype.forEach.call(preview.querySelectorAll('[data-preview-device]'), function (device) { device.addEventListener('click', stop); });
    }
    studio.on('change', stop);
    studio.on('saved', stop);
    // Inspector controls publish pending edits before the Studio tree is saved.
    if (window.__LG_INSPECTOR__.on) window.__LG_INSPECTOR__.on('changes', stop);
  }});`,
};
