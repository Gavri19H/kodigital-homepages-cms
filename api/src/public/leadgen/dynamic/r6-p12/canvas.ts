import { LG_DYN_PACKS } from "../packs.generated";
import type { DynAdminRoute } from "../registry";

// The script runs in Studio, where the parent can draw into the script-free canvas.
// Only compiled, first-party part code is served. Unsaved content is passed as data.
export const canvasRoute: DynAdminRoute = {
  lane: "r6-p12", method: "GET", path: "r6-p12/canvas.js",
  async handler(c) {
    const scripts = ["l1", "timer", "loading-steps", "inpage-progress", "r6-p12"].map(name => LG_DYN_PACKS[name]?.js ?? "");
    return c.body("window.__lgP12MountPacks = function(window, document) {\n" + scripts.join("\n;\n") + "\n};",
      200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
  },
};

// Runs in the inspector island. The three ordinary visitor packs own painting and timing.
export const canvasScript = `
  (function () {
    var frame = document.getElementById('lg-studio-canvas-frame');
    if (!frame || typeof MutationObserver === 'undefined') return;
    var sheet, observer, oldRoot, previous = [], cleanup, request = 0, ownerKey = '';
    var selector = '[data-lg-dyn="Timer"],[data-lg-dyn="LoadingSteps"],[data-lg-dyn="InPageProgress"]';
    function previewOwner(quote) {
      var funnel = document.querySelector('[data-preview-in]'), id = sectionId();
      if (!funnel || !funnel.value || !id) return owners(frame, { quoteId: quote }).then(function (list) { return list[0]; });
      return read('sections/' + encodeURIComponent(id) + '/usage').then(function (reply) {
        var row = (reply.usage.variants || []).find(function (v) { return v.funnel_public_id === funnel.value; });
        if (row) return { id: row.quote_public_id };
        return read('funnels/' + encodeURIComponent(funnel.value)).then(function (f) { return { id: f.quote_id }; });
      });
    }
    // Play assembles its isolated screen documents with Variables and Pop-ups. Supply the same
    // saved Progress map used by the canvas to the running sandbox, after its own ready handshake.
    if (typeof window.addEventListener === 'function') window.addEventListener('message', function (event) {
      if (!event.data || event.data.type !== 'lg-play-running') return;
      var shell = document.querySelector('.studio-play-surface iframe[title="Play this screen"]');
      if (!shell || event.source !== shell.contentWindow || !shell.contentWindow.frames.length) return;
      var inner = shell.contentWindow.frames[0];
      previewOwner(document.querySelector('[data-insp-root]').getAttribute('data-insp-quote-id')).then(function (q) {
        return q && progress(q);
      }).then(function (reply) {
        var segments = reply && reply.settings && reply.settings.sections && reply.settings.sections.segments;
        if (segments && shell.isConnected && shell.contentWindow.frames[0] === inner) {
          inner.postMessage({ type: 'lg-p12-play-progress', segments: segments }, '*');
        }
      }).catch(function (error) { console.warn('Play progress map', error); });
    });
    function install() {
      if (window.__lgP12MountPacks) return Promise.resolve();
      if (!sheet) sheet = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = '/api/admin/leadgen/dyn/r6-p12/canvas.js';
        script.onload = resolve;
        script.onerror = function () { sheet = null; reject(new Error('Could not load the part preview.')); };
        document.head.appendChild(script);
      });
      return sheet;
    }
    function bind() {
      var doc = frame.contentDocument, root = doc && doc.getElementById('lg-studio-canvas-render');
      if (!root || root === oldRoot) return;
      if (observer) observer.disconnect();
      oldRoot = root;
      observer = new MutationObserver(paint);
      observer.observe(root, { childList: true, subtree: true });
      paint();
    }
    function paint() {
      var root = oldRoot;
      if (!root) return;
      var nodes = Array.from(root.querySelectorAll(selector));
      var framePick = document.querySelector('[data-frame-pick-quote]');
      var quote = framePick && framePick.value || document.querySelector('[data-insp-root]').getAttribute('data-insp-quote-id') || '';
      var funnel = document.querySelector('[data-preview-in]');
      var key = quote + '/' + (funnel && funnel.value || '');
      if (key === ownerKey && previous.length === nodes.length && nodes.every(function (n, i) { return n === previous[i]; })) return;
      ownerKey = key; previous = nodes;
      var ticket = ++request;
      if (cleanup) { cleanup(); cleanup = null; }
      if (!nodes.length) return;
      previewOwner(quote).then(function (q) {
        return Promise.all([install(), q ? progress(q) : {}, q ? read('dyn/l1/variables?quote_id=' + encodeURIComponent(q.id)) : {}]);
      }).then(function (results) {
        if (request !== ticket || !root.isConnected) return;
        var progressData = results[1], variables = results[2].settings || {};
        var current = sectionId(), screens = (progressData.screens || []).map(function (s) {
          return { section_public_id: s.section_public_id, headline: s.name, components: [] };
        });
        var at = screens.findIndex(function (s) { return s.section_public_id === current; });
        if (at < 0) { at = screens.length; screens.push({ section_public_id: current, components: [] }); }
        var config = { sections: screens, dyn: { quote: { variables: variables, progress: progressData.settings } } };
        var events = new EventTarget(), hooks = [], textPack, started = performance.now();
        var byTimer = new Map((variables.timers || []).map(function (d) { return ['timer:' + d.id, d]; }));
        var samples = variables.samples || {};
        function value(ref) {
          if (ref.indexOf('timer:') !== 0) return samples[ref];
          var def = byTimer.get(ref);
          if (def) return Math.max(0, def.seconds - (def.start === current ? Math.floor((performance.now() - started) / 1000) : 0));
        }
        function fill(copy, spans) { return local.__LG_DYN_TEXT__.fill(copy, spans || {}); }
        var runtime = { register: function (name, h) { if (name === 'l1') textPack = h; else hooks.push(h); },
          actions: {}, vars: value, l6Text: { fill: fill },
          c: function (name, arg, part) {
            if (name === 'formatText') return fill(arg, part.dyn && part.dyn.vars && part.dyn.vars.spans);
            if (name === 'ruleValue') {
              var m = /^dyn:l1:timer_(.+)_ended$/.exec(arg), def = m && byTimer.get('timer:' + m[1]);
              return !!def && def.start === current && value('timer:' + def.id) === 0;
            }
          } };
        var local = { __LG_DYN__: runtime, addEventListener: events.addEventListener.bind(events),
          dispatchEvent: events.dispatchEvent.bind(events), removeEventListener: events.removeEventListener.bind(events),
          matchMedia: frame.contentWindow.matchMedia.bind(frame.contentWindow) };
        window.__lgP12MountPacks(local, frame.contentDocument);
        var wasSection = root.hasAttribute('data-lg-section'); root.setAttribute('data-lg-section', '');
        var engine = { config: config, current: function () { return at; }, sectionEl: function () { return root; }, answers: function () { return samples; }, goTo: function () {} };
        textPack.boot(engine); runtime.vars = value;
        hooks.forEach(function (h) { if (h.boot) h.boot(engine); });
        var seed = document.getElementById('lg-section-data');
        var content = api.studio ? api.studio.draftSection().content : seed && JSON.parse(seed.textContent).content;
        var parts = new Map();
        function indexParts(items) {
          (items || []).forEach(function (part) {
            var id = part.id || part.question_id || part.question_key;
            if (id) parts.set(id, part);
            if (part.children) indexParts(part.children);
          });
        }
        indexParts(content && content.components);
        nodes.forEach(function (host) {
          var part = parts.get(host.getAttribute('data-lg-dyn-id')); if (!part) return;
          var comp = Object.assign({}, part, { dyn: part.props && part.props.dyn });
          var colour = part.design_overrides && part.design_overrides.featureColor;
          if (typeof colour === 'string') comp.progress_colour = colour.charAt(0) === '#' ? colour : 'var(--lg-dyn-role-' + colour + ')';
          hooks.forEach(function (h) {
            if (h.renderComponent) h.renderComponent(comp, host);
            if (h.decorateComponent) h.decorateComponent(comp, host);
          });
        });
        hooks.forEach(function (h) { if (h.screenEnter) h.screenEnter(at, screens[at], root); });
        var timerTick;
        function tick() {
          local.dispatchEvent(new CustomEvent('lg:dyn-vars', { detail: { ids: [] } }));
          if (Array.from(byTimer.values()).some(function (t) { return t.start === current && value('timer:' + t.id) > 0; })) {
            timerTick = setTimeout(tick, 1000);
          }
        }
        if (byTimer.size) tick();
        cleanup = function () {
          clearTimeout(timerTick);
          if (!wasSection) root.removeAttribute('data-lg-section');
          hooks.forEach(function (h) { if (h.screenLeave) h.screenLeave(at, screens[at]); if (h.boot) h.boot(engine); });
        };
      }).catch(function (error) { console.warn('Part canvas preview', error); });
    }
    frame.addEventListener('load', bind);
    document.addEventListener('change', function (e) { if (e.target && typeof e.target.matches === 'function' && e.target.matches('[data-frame-pick-quote],[data-preview-in]')) paint(); });
    bind();
  })();
`;
