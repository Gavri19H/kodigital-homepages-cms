// The editable frame keeps its existing selection and drag hosts. Hydrate them
// with the projected section and chart packs from the same preview used by Play.
export const bindChartCanvas = `(function () {
  if (typeof DOMParser !== 'function' || typeof MutationObserver !== 'function') return;
  var inspector = window.__LG_INSPECTOR__;
  // Each scriptless frame owns its own request, pack instance and current hosts.
  function bind(frame, preview) {
    if (!frame || frame.chartBinding) return;
    frame.chartBinding = true;
    var region, observer, timer, request, loaded, current, previous;
    var chartHost = '[data-lg-dyn="Visual"],[data-lg-dyn="Rating"],[data-lg-dyn="InPageProgress"]';
    // Use the same decorators for still components. Keep navigation, submissions
    // and offer packs out of the helper.
    var stillHost = '[data-lg-dyn="Reviews"],[data-lg-divider-word],[data-lg-story-photo-logo],[data-question-id]';
    function firstPart() {
      if (!region) return null;
      var visual = region.querySelector(chartHost + ',[data-lg-dyn="Reviews"],[data-lg-divider-word]');
      if (visual) return visual;
      var parts = preview ? frame.drawnParts : region.drawnParts || frame.drawnParts;
      if (!parts || !/"(slider_look|input_look|group_look|scratch|show_as|divider_look|logo_photo_slides)"/.test(JSON.stringify(parts))) return null;
      return region.querySelector(stillHost);
    }
    var chartPacks = new Set(['l1-text','l1-slider','l1-inputs','l3','reviews','l3-containers','l3-fold','r6-p07','l3-scratch','story','l1', 'l1-calc', 'l6-text', 'l6-bars', 'l6-charts', 'l6-cycle', 'l6', 'l6-rating', 'r6-p10', 'inpage-progress']);
    function answers() {
      if (preview) return frame.chartAnswers || {};
      var input = document.getElementById('lg-dependency-answers');
      if (!input || !input.value) return {};
      try { return JSON.parse(input.value) || {}; } catch (_) { return {}; }
    }
    // The edit frame's srcdoc pins script-src 'none' on purpose (ui-section-studio.ts studioCanvasFrameSrcdoc), so
    // no pack can run inside it. The packs run in a same-origin helper frame owned by this page and draw into the
    // edit frame's own hosts (sectionEl), the same nodes Studio selects and drags.
    var helper, helperKey;
    function withHelper(parsed, done) {
      var styles = '';
      parsed.querySelectorAll('head > style').forEach(function (el) { styles += el.outerHTML; });
      var win = helper && helper.isConnected && helper.contentWindow;
      if (win && helperKey === styles && helper.getAttribute('data-p10-ready') === '1') return done(helper.contentDocument, win);
      if (helper && helper.parentNode) helper.parentNode.removeChild(helper);
      loaded = new Set(); current = null;
      helperKey = styles;
      var next = helper = document.createElement('iframe');
      next.setAttribute('aria-hidden', 'true');
      next.setAttribute('tabindex', '-1');
      next.setAttribute('data-p10-chart-helper', '');
      // Kept inside the viewport (1 px, transparent) so the browser keeps its animation frames running.
      next.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;z-index:-1';
      next.addEventListener('load', function () {
        if (helper !== next) return;
        next.contentDocument.querySelectorAll('head > style').forEach(function (el) { el.setAttribute('data-p10-base', ''); });
        next.setAttribute('data-p10-ready', '1');
        done(next.contentDocument, next.contentWindow);
      });
      next.srcdoc = '<!doctype html><html><head><meta charset="utf-8">' + styles + '</head><body></body></html>';
      document.body.appendChild(next);
    }
    function paint(doc, source) {
      var parsed = new DOMParser().parseFromString(source, 'text/html');
      var config = JSON.parse(parsed.getElementById('lg-config').textContent);
      withHelper(parsed, function (hdoc, win) {
        if (doc !== frame.contentDocument || !region || !doc.contains(region)) return;
        // Only visual packs run. Studio owns navigation and input events, while the
        // real variable resolver reads the Studio sample answers.
        if (current && win.__LG_DYN__) win.__LG_DYN__.c('screenLeave', 0, current);
        parsed.querySelectorAll('body > script[data-lg-dyn-engine],body > script[data-lg-dyn-pack]').forEach(function (script) {
          var name = script.getAttribute('data-lg-dyn-pack');
          if (name && !chartPacks.has(name) || loaded.has(name)) return;
          var copy = hdoc.createElement('script');
          copy.textContent = script.textContent;
          hdoc.head.appendChild(copy);
          loaded.add(name);
        });
        if (!win.__LG_DYN__) return;
        var deckSource = parsed.querySelector('script[data-studio-review-slides]');
        if (region.querySelector('[data-lg-review-slides]') && !loaded.has('l3-containers') && deckSource) {
          var slides = hdoc.createElement('script');
          slides.textContent = deckSource.textContent;
          hdoc.head.appendChild(slides);
          loaded.add('l3-containers');
        }
        current = config.sections[0];
        // The full engine flattens grid children before boot. Standalone chart
        // previews skip that step, but a cycle can be nested in a card.
        function leaves(nodes) {
          return nodes.reduce(function (out, part) {
            if (part && Array.isArray(part.children)) {
              containers.push(part);
              return out.concat(leaves(part.children));
            }
            if (part && part.type === 'Reviews' && part.props && part.props.layout === 'carousel') {
              part.dyn = part.dyn || {};
              if (!part.dyn.show_as) part.dyn.show_as = { mode: 'slides', peek: true };
            }
            if (part) out.push(part);
            return out;
          }, []);
        }
        var containers = [];
        current.components = leaves(current.components);
        if (containers.length) current.lgGrids = containers;
        // Container packs enumerate direct children. Editor controls have no slide or fold of their own.
        var controls = [];
        region.querySelectorAll('.studio-container-chip,[data-move-handle],.studio-add-ghost-row,.studio-frame-badge').forEach(function (control) {
          var parent = control.parentNode;
          controls.push(function () { parent.appendChild(control); });
          parent.removeChild(control);
        });
        try {
          win.__LG_DYN__.c('boot', {
          config: config, answers: function () { return Object.assign({}, frame.chartAnswers, answers()); }, current: function () { return 0; },
          sectionEl: function (index) { return index === 0 ? region : null; }
          });
        } finally {
          controls.forEach(function (putBack) { putBack(); });
        }
        // Styles a pack adds to its own document (keyframes, input looks) are copied to the edit frame.
        hdoc.querySelectorAll('head > style:not([data-p10-base])').forEach(function (el) {
          if (el.id && doc.getElementById(el.id)) return;
          var copy = doc.importNode(el, true);
          copy.setAttribute('data-p10-copied', '');
          doc.head.appendChild(copy);
        });
        var style = doc.getElementById('lg-p10-live-canvas');
        if (!style) {
          style = doc.createElement('style');
          style.id = 'lg-p10-live-canvas';
          style.textContent = '.lg-spacer-line:has(>.lg-divider-row)::before{content:none!important}.lg-spacer-line[data-lg-divider-word]>.lg-divider-row.lg-divider-row{position:static;inset:auto;border-top:0!important}.lg-spacer-line[data-lg-divider-word]:has(>.lg-divider-row){min-height:min-content}[data-lg-scratch-cover],[data-lg-scratch-hint]{pointer-events:none!important}.studio-canvas-render .lg-dyn-visual[data-p10-painted]::before,.studio-canvas-render .lg-dyn-visual[data-p10-painted]::after{display:none}';
          doc.head.appendChild(style);
        }
        region.querySelectorAll('.lg-dyn-visual,[data-lg-inpage-progress]').forEach(function (el) {
          if (el.childElementCount) el.setAttribute('data-p10-painted', '');
        });
      });
    }
    function schedule() {
      if (!current && !previous && (!region || !firstPart())) return;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(refresh, 60);
    }
    function refresh() {
      timer = undefined;
      var studio = inspector.studio;
      if (!region || !studio || !studio.draftSection || !firstPart()) {
        if (request) request.abort();
        previous = null;
        if (current && helper && helper.contentWindow.__LG_DYN__) helper.contentWindow.__LG_DYN__.c('screenLeave', 0, current);
        current = null;
        return;
      }
      if (preview && !frame.chartRequest) return;
      var draft = preview ? frame.chartRequest : studio.draftSection(), state = studio.state();
      var viewport = frame.getAttribute && frame.getAttribute('data-canvas-frame-viewport') === 'mobile' ? 'mobile' : 'desktop';
      var design = document.getElementById('lg-preview-design'), theme = document.getElementById('lg-preview-theme');
      var body = { runtime: true, content_json: draft.content, section_public_id: state.public_id,
        look_read_back: true, viewport: viewport, headline: draft.headline_text, subheadline: draft.subheadline_text,
        sim: { answers: answers() }, dyn: draft.dyn, design_overrides: draft.design_overrides };
      if (preview) body = frame.chartRequest;
      else {
        if (region.drawnParts) body.content_json = Object.assign({}, draft.content, { components: region.drawnParts });
        var funnel = document.querySelector && document.querySelector('[data-preview-in]');
        var version = document.querySelector && document.querySelector('[data-preview-version]');
        if (funnel && funnel.value) {
          body.studio_canvas = true;
          body.studio_funnel = funnel.value;
          body.studio_variant = version && version.value;
          body.theme_from = { funnel_public_id: funnel.value };
          if (body.studio_variant) body.theme_from.variant_public_id = body.studio_variant;
          body.studio_answers = body.sim.answers;
        }
        if (design && design.value) body.design_id = design.value;
        if (theme && theme.value) body.theme_id = theme.value;
      }
      var input = JSON.stringify(body), firstHost = firstPart();
      if (previous && previous.input === input && previous.host === firstHost) return;
      if (request) request.abort();
      previous = { input: input, host: firstHost };
      var pending = request = new AbortController(), doc = frame.contentDocument;
      fetch('/api/admin/leadgen/sections/preview', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: input, signal: pending.signal })
        .then(function (res) { if (!res.ok) throw new Error('Chart preview failed.'); return res.json(); })
        .then(function (result) {
          if (request !== pending || doc !== frame.contentDocument || !region.contains(firstHost)) return;
          if (!preview) frame.chartAnswers = result.preview.chart_answers || {};
          paint(doc, result.preview.events_html);
        }).catch(function () { if (request === pending) previous = null; });
    }
    function attach() {
      var doc = frame.contentDocument, next = doc && (preview ? doc.body : doc.getElementById('lg-studio-canvas-render'));
      if (region === next) return;
      if (request) request.abort();
      if (observer) observer.disconnect();
      if (current && helper && helper.contentWindow.__LG_DYN__) helper.contentWindow.__LG_DYN__.c('screenLeave', 0, current);
      region = next; previous = null; current = null;
      if (!region) return;
      observer = new MutationObserver(schedule);
      observer.observe(region, { childList: true });
      schedule();
    }
    frame.addEventListener('load', attach);
    attach();
    if (preview) return;
    var samples = document.getElementById('lg-dependency-answers');
    if (samples) samples.addEventListener('change', schedule);
    // Test tools > Apply sample answers writes the sample field without a change event.
    document.addEventListener('click', function (event) {
      var target = event.target;
      if (target && target.closest && target.closest('[data-sample-apply]')) setTimeout(schedule, 0);
    }, true);
    if (inspector.on) inspector.on('changes', schedule);
  }
  bind(document.getElementById('lg-studio-canvas-frame'), false);
  inspector.bindPreviewCharts = function (frame) { bind(frame, true); };
  if (document.querySelector) inspector.bindPreviewCharts(document.querySelector('iframe.studio-preview-canvas'));
})();`;
