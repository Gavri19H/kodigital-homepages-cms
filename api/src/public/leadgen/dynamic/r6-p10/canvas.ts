// The editable frame keeps its existing selection and drag hosts. Hydrate them
// with the projected section and chart packs from the same preview used by Play.
export const bindChartCanvas = `(function () {
  var frame = document.getElementById('lg-studio-canvas-frame');
  if (!frame || typeof DOMParser !== 'function' || typeof MutationObserver !== 'function') return;
  var inspector = window.__LG_INSPECTOR__, region, observer, timer, request, loaded, current, previous;
  var chartHost = '[data-lg-dyn="Visual"],[data-lg-dyn="Rating"]';
  var chartPacks = new Set(['l1', 'l1-calc', 'l6-text', 'l6-bars', 'l6-charts', 'l6-cycle', 'l6', 'l6-rating', 'r6-p10']);
  function answers() {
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
      // Only the chart packs run. Studio owns navigation and input events, while the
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
      current = config.sections[0];
      win.__LG_DYN__.c('boot', {
        config: config, answers: answers, current: function () { return 0; },
        sectionEl: function (index) { return index === 0 ? region : null; }
      });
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
        style.textContent = '.studio-canvas-render .lg-dyn-visual[data-p10-painted]::before,.studio-canvas-render .lg-dyn-visual[data-p10-painted]::after{display:none}';
        doc.head.appendChild(style);
      }
      region.querySelectorAll('.lg-dyn-visual').forEach(function (el) {
        if (el.childElementCount) el.setAttribute('data-p10-painted', '');
      });
    });
  }
  function schedule() {
    if (!current && !previous && (!region || !region.querySelector(chartHost))) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(refresh, 60);
  }
  function refresh() {
    timer = undefined;
    var studio = inspector.studio;
    if (!region || !studio || !studio.draftSection || !region.querySelector(chartHost)) {
      if (request) request.abort();
      previous = null;
      if (current && region && frame.contentWindow.__LG_DYN__) frame.contentWindow.__LG_DYN__.c('screenLeave', 0, current);
      current = null;
      return;
    }
    var draft = studio.draftSection(), state = studio.state();
    var viewport = frame.getAttribute && frame.getAttribute('data-canvas-frame-viewport') === 'mobile' ? 'mobile' : 'desktop';
    var design = document.getElementById('lg-preview-design'), theme = document.getElementById('lg-preview-theme');
    var body = { runtime: true, content_json: draft.content, section_public_id: state.public_id,
      viewport: viewport, headline: draft.headline_text, subheadline: draft.subheadline_text,
      sim: { answers: answers() }, dyn: draft.dyn, design_overrides: draft.design_overrides };
    if (design && design.value) body.design_id = design.value;
    if (theme && theme.value) body.theme_id = theme.value;
    var input = JSON.stringify(body), firstHost = region.querySelector(chartHost);
    if (previous && previous.input === input && previous.host === firstHost) return;
    if (request) request.abort();
    previous = { input: input, host: firstHost };
    var pending = request = new AbortController(), doc = frame.contentDocument;
    fetch('/api/admin/leadgen/sections/preview', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: input, signal: pending.signal })
      .then(function (res) { if (!res.ok) throw new Error('Chart preview failed.'); return res.json(); })
      .then(function (result) {
        if (request === pending && doc === frame.contentDocument && region.contains(firstHost)) paint(doc, result.preview.events_html);
      }).catch(function () { if (request === pending) previous = null; });
  }
  function attach() {
    var doc = frame.contentDocument, next = doc && doc.getElementById('lg-studio-canvas-render');
    if (region === next) return;
    if (request) request.abort();
    if (observer) observer.disconnect();
    region = next; previous = null; current = null;
    if (!region) return;
    observer = new MutationObserver(schedule);
    observer.observe(region, { childList: true });
    schedule();
  }
  frame.addEventListener('load', attach);
  var samples = document.getElementById('lg-dependency-answers');
  if (samples) samples.addEventListener('change', schedule);
  // Test tools > Apply sample answers writes the sample field without a change event.
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target && target.closest && target.closest('[data-sample-apply]')) setTimeout(schedule, 0);
  }, true);
  if (inspector.on) inspector.on('changes', schedule);
  attach();
})();`;
