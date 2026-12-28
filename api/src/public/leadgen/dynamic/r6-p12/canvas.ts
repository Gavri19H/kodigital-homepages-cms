import { LG_DYN_PACKS } from "../packs.generated";
import { timerBarRules } from "../l3/timer-bar";
import type { DynAdminRoute } from "../registry";

// The script runs in Studio, where the parent can draw into the script-free canvas.
// Only compiled, first-party part code is served. Unsaved content is passed as data.
export const canvasRoute: DynAdminRoute = {
  lane: "r6-p12", method: "GET", path: "r6-p12/canvas.js",
  async handler(c) {
    const scripts = ["l1", "timer", "loading-steps", "inpage-progress", "r6-p12"].map(name => LG_DYN_PACKS[name]?.js ?? "");
    const calc = "window.__lgP12MountCalc = function(window, document) {\n" + LG_DYN_PACKS["l1-calc"]!.js + "\n};\n";
    return c.body(calc + "window.__lgP12MountPacks = function(window, document) {\n" + scripts.join("\n;\n") + "\n};",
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
        if (row) return { id: row.quote_public_id, quoteId: row.quote_id };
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
      var pageRoot = document.querySelector('[data-insp-root]');
      if (!pageRoot) return;
      previewOwner(pageRoot.getAttribute('data-insp-quote-id')).then(function (q) {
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
    // Play gets the same scoped rules as the visitor. Edit and review also need
    // per-row calculations: generic variable samples don't have a rank context.
    var listeningForSave;
    api.layoutPreview = function (parts, id, play) {
      var top, timer, bars;
      (function walk(nodes) {
        (nodes || []).forEach(function (part) {
          var dyn = part.dyn || part.props && part.props.dyn || {};
          if (part.type === 'Timer') timer = true;
          if (!top && dyn.stick && dyn.stick.to === 'top') top = part.question_id;
          if (dyn.limit && dyn.limit.ranked && dyn.limit.bar_behind_label) bars = true;
          if (part.children) walk(part.children);
        });
      })(parts);
      if (timer || !top || !/^[A-Za-z0-9_-]+$/.test(top)) top = null;
      if (!top && (!bars || play)) return;
      var pick = document.querySelector('[data-frame-pick-quote]');
      var pageRoot = document.querySelector('[data-insp-root]');
      if (!pageRoot) return;
      var opened = pageRoot.getAttribute('data-insp-quote-id');
      var quote = pick && pick.value || opened;
      if (!listeningForSave && api.studio && api.studio.on) {
        listeningForSave = true;
        api.studio.on('saved', function () {
          cache.forEach(function (_, key) { if (key.indexOf('dyn/l12/flow?') === 0) cache.delete(key); });
        });
      }
      return previewOwner(quote).then(function (q) {
        if (!q) return {};
        var query = '?quote_id=' + encodeURIComponent(q.id);
        var draft = top && String(q.quoteId || q.id) === opened && api.collectOwners().find(function (owner) {
          return owner.owner === 'quote-area:flow';
        });
        var flow = draft ? Promise.resolve({ settings: draft.record }) : top ? read('dyn/l12/flow' + query) : Promise.resolve({});
        return flow.then(function (body) {
          var preview = {};
          if (top && (body.settings && body.settings.screens || []).some(function (s) {
            return s.section === id && s.keep_on_top === 'timer_bar';
          })) {
            var scope = play ? '#lg-funnel-root [data-lg-section-id="' + CSS.escape(id) + '"] ' : '';
            preview.timer = top;
            preview.css = ${JSON.stringify(timerBarRules("__AREA__"))}.split('__AREA__').join(scope + '[data-question-id="' + top + '"]');
          }
          if (play || (!bars && !preview.timer)) return preview;
          return Promise.all([install(), read('dyn/l1/variables' + query)]).then(function (values) {
            var vars = values[1].settings || {}, calc, context;
            var runtime = { actions: {}, register: function (name, hooks) { calc = hooks; },
              vars: function (key) { return context[key]; } };
            window.__lgP12MountCalc({ __LG_DYN__: runtime }, document);
            calc.boot({ config: { sections: [], dyn: { quote: { variables: { calcs: vars.calcs || [] } } } },
              answers: function () { return context; } });
            preview.sample = function (span, position, count, answers) {
              context = Object.assign({}, vars.samples, answers, { 'ready:rank_position': position, 'ready:rank_count': count });
              (vars.timers || []).forEach(function (t) { context['timer:' + t.id] = t.seconds; });
              var value = span.var.indexOf('calc:') === 0
                ? calc.ruleValue('dyn:l1:calc_' + span.var.slice(5)) : context[span.var];
              if (typeof value !== 'number' || !isFinite(value)) return;
              if (span.format === 'two_digits') return String(Math.trunc(value)).padStart(2, '0');
              return span.format === 'whole' ? String(Math.round(value)) : String(value);
            };
            return preview;
          }).catch(function () { return preview; });
        });
      }).catch(function (error) { console.warn('Layout preview', error); return {}; });
    };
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
      var pageRoot = document.querySelector('[data-insp-root]');
      if (!pageRoot) return;
      var quote = framePick && framePick.value || pageRoot.getAttribute('data-insp-quote-id') || '';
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
        indexParts(root.drawnParts || (content && content.components));
        nodes.forEach(function (host) {
          var part = parts.get(host.getAttribute('data-lg-dyn-id')); if (!part) return;
          var comp = Object.assign({}, part, { dyn: part.props && part.props.dyn });
          var colour = part.design_overrides && part.design_overrides.featureColor;
          if (typeof colour === 'string') {
            if (/^own_[a-fA-F0-9]{6}$/.test(colour)) comp.progress_colour = '#' + colour.slice(4);
            else comp.progress_colour = colour.charAt(0) === '#' ? colour : 'var(--lg-dyn-role-' + colour + ')';
          }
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
