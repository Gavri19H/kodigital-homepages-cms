import { LG_DYN_PACKS } from "../packs.generated";

// Empty where a test mocks the packs away.
const compareSource = (LG_DYN_PACKS["l3-compare"]?.js ?? "").replace(/<\/script/gi, "<\\/script");
/** The page's comparison script, ready to draw in a canvas document. studio/preview.ts carries it into the Studio (the inspector's own
 *  script stays free of packed code). A canvas painted before it is there waits in line and is painted then. */
export const compareDrawerScript = String.raw`(function () {
  var waiting = window.lgCompareWaiting || [];
  window.lgCompareHooks = function (doc) {
    if (doc.lgCompareHooks) return doc.lgCompareHooks;
    var view = doc.defaultView, hooks = null;
    var page = { __LG_DYN__: { vars: function () {}, register: function (lane, own) { hooks = own; } }, matchMedia: function () { return { matches: true }; } };
    (function (window, document, getComputedStyle) {
      ${compareSource}
    })(page, doc, view && view.getComputedStyle ? view.getComputedStyle.bind(view) : function () { return { getPropertyValue: function () { return ''; } }; });
    doc.lgCompareHooks = hooks;
    return hooks;
  };
  window.lgCompareWaiting = null;
  waiting.forEach(function (paint) { paint(); });
}());`;

// Both Studio canvases render static HTML. Play runs the normal comparison and table packs.
export const valueCanvasScript = String.raw`
  var frame = document.getElementById('lg-studio-canvas-frame');
  var previewFrame = document.querySelector('iframe.studio-preview-canvas');
  if ((frame || previewFrame) && typeof MutationObserver !== 'undefined') {
    var region, observer, previewContext;
    var paints = new WeakMap(), samples = new Map(), usingQuotes = new Map(), funnelQuotes = new Map();
    function read(path) {
      return fetch('/api/admin/leadgen' + path, { credentials: 'same-origin' }).then(function (reply) {
        if (!reply.ok) throw new Error('Preview context could not be loaded.');
        return reply.json();
      });
    }
    function editorQuote() {
      var frameQuote = document.querySelector('[data-frame-pick-quote]');
      var editor = document.querySelector('#lg-section-editor[data-lg-quote-id]');
      var quote = frameQuote && frameQuote.value || editor && editor.getAttribute('data-lg-quote-id');
      if ((!quote || quote === '0') && window.location && typeof URLSearchParams !== 'undefined')
        quote = new URLSearchParams(window.location.search).get('quote_id');
      return quote;
    }
    function quotesForCanvas(sectionId, quote, funnelId) {
      if (quote && quote !== '0') return Promise.resolve([quote]);
      if (funnelId && typeof fetch === 'function') {
        if (!funnelQuotes.has(funnelId)) funnelQuotes.set(funnelId, read('/funnels/' + encodeURIComponent(funnelId))
          .then(function (owner) { return owner.quote_id ? [owner.quote_id] : []; })
          .catch(function () { funnelQuotes.delete(funnelId); return []; }));
        return funnelQuotes.get(funnelId);
      }
      if (!sectionId || typeof fetch !== 'function') return Promise.resolve([]);
      if (!usingQuotes.has(sectionId)) usingQuotes.set(sectionId, read('/sections/' + encodeURIComponent(sectionId) + '/usage')
          .then(function (body) {
            var quotes = new Map();
            body.usage.variants.forEach(function (row) {
              if (row.quote_id) quotes.set(row.quote_public_id || String(row.quote_id), row.quote_id);
            });
            // A legacy routing rule can reference a section that has no placement in that funnel.
            (body.usage.rules || []).forEach(function (rule) {
              var owner = /^\/admin\/leadgen\/quotes\/([A-Za-z0-9_-]+)\/edit$/.exec(rule.link);
              if (owner && !quotes.has(owner[1])) quotes.set(owner[1], owner[1]);
            });
            return Array.from(quotes.values());
          }).catch(function () { usingQuotes.delete(sectionId); return []; }));
      return usingQuotes.get(sectionId);
    }
    function sample(quote, span) {
      if (typeof fetch !== 'function') return Promise.resolve('');
      var key = JSON.stringify([quote, span.var, span.format]);
      if (!samples.has(key)) samples.set(key, fetch('/api/admin/leadgen/dyn/l1/variables/example?quote_id=' + encodeURIComponent(quote), {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: span.var, format: span.format })
      }).then(function (reply) {
        if (!reply.ok) throw new Error('Sample value could not be loaded.');
        return reply.json();
      }).then(function (result) { return typeof result.text === 'string' ? result.text : ''; })
        .catch(function () { samples.delete(key); return ''; }));
      return samples.get(key);
    }
    function paintValues(frame, region, content, sectionId, quoteId, funnelId) {
      if (!content || !Array.isArray(content.components)) return;
      var doc = frame.contentDocument, version = {};
      paints.set(frame, version);
      function sampleText(raw, spans, apply) {
        var template = String(raw === undefined ? '' : raw);
        var tokens = /\{\{v:([a-z0-9_]{1,32})\}\}/g;
        var keys = Array.from(new Set(Array.from(template.matchAll(tokens), function (match) { return match[1]; })));
        var values = Object.create(null);
        keys.forEach(function (id) { values[id] = spans[id] && spans[id].fallback || ''; });
        function text() { return template.replace(tokens, function (_, key) { return values[key] || ''; }); }
        apply(text());
        if (!keys.length) return;
        quotesForCanvas(sectionId, quoteId, funnelId).then(function (quotes) {
          // The first funnel that has a sample value wins (one funnel after another; ES5 tokens).
          return Promise.all(keys.map(function (id) {
            if (!spans[id]) return undefined;
            function next(i) {
              if (i >= quotes.length) return undefined;
              return Promise.resolve(sample(quotes[i], spans[id])).then(function (value) {
                if (value) { values[id] = value; return undefined; }
                return next(i + 1);
              });
            }
            return next(0);
          }));
        }).then(function () { if (frame.contentDocument === doc && paints.get(frame) === version) apply(text()); });
      }
      var elements = new Map();
      Array.from(region.querySelectorAll('[data-question-id], [data-lg-dyn-id]')).forEach(function (el) {
        var id = el.getAttribute('data-question-id') || el.getAttribute('data-lg-dyn-id');
        if (id && !elements.has(id)) elements.set(id, el);
      });
      function add(parent, tag, attr, value) {
        var el = doc.createElement(tag);
        if (attr) el.setAttribute(attr, value || '');
        parent.appendChild(el);
        return el;
      }
      // The canvas draws the comparison with the visitor page's own script (one rule, no copy): both pictures, the handle with its
      // colour and start, labels, chips and rows. Nothing moves or takes a press here: a press picks the part. The hint is for the page.
      function paintComparison(host, comparison) {
        if (!comparison || !comparison.right) return;
        var box = host.querySelector('[data-lg-compare]');
        if (!box) {
          if (!window.lgCompareHooks) {
            (window.lgCompareWaiting = window.lgCompareWaiting || []).push(function () { if (paints.get(frame) === version) paintComparison(host, comparison); });
            return;
          }
          var hooks = window.lgCompareHooks(doc);
          if (hooks) hooks.decorateComponent({ dyn: { compare: comparison } }, host);
          box = host.querySelector('[data-lg-compare]');
          if (!box) return;
          box.setAttribute('data-p06-compare-preview', comparison.look || 'slider');
          box.style.pointerEvents = 'none';
          var handle = box.querySelector('[data-lg-compare-handle]');
          if (handle) handle.removeAttribute('tabindex');
        }
        // Then the values of a sample visitor go into the same lines.
        var spans = comparison.spans || {};
        function line(el, raw) {
          if (el) sampleText(raw, spans, function (text) { el.textContent = text; el.hidden = !text; });
        }
        function lines(el, texts) {
          texts.forEach(function (raw, i) { line(el && el.children[i], raw); });
        }
        var typed = comparison.label_size_px || comparison.caption_size_px || comparison.label_weight || comparison.caption_weight;
        ['left', 'right'].forEach(function (side) {
          lines(box.querySelector('[data-lg-compare-label=' + side + ']'), (typed ? ['label', 'caption'] : ['caption', 'label'])
            .map(function (key) { return comparison[side + '_' + key]; }).filter(Boolean));
          lines(box.querySelector('[data-lg-compare-chips=' + side + ']'), comparison[side + '_chips'] || []);
        });
        lines(box.querySelector('[data-lg-compare-chips=bottom]'), (comparison.left_chips || []).concat(comparison.right_chips || []));
        var rows = host.querySelector('[data-lg-compare-rows]');
        (rows && comparison.rows_under_pictures || []).forEach(function (row, r) {
          ['left', 'right'].forEach(function (side) {
            var cell = rows.children[r] && rows.children[r].querySelector('[data-lg-compare-value=' + side + ']');
            if (!cell) return;
            if (row.shown_as !== 'level_bars') { line(cell, row[side]); return; }
            sampleText(row[side], spans, function (text) {
              cell.hidden = !/^[0-5]$/.test(text.trim());
              cell.setAttribute('aria-label', text + ' out of 5');
              Array.from(cell.children).forEach(function (bar, i) { bar.setAttribute('data-filled', String(i < Number(text))); });
            });
          });
        });
      }
      function visit(part) {
        var props = part.props || {}, host = elements.get(part.question_id);
        if (host && part.type === 'ImageBlock') paintComparison(host, props.dyn && props.dyn.compare);
        if (host && part.type === 'Table' && Array.isArray(props.rows)) {
          var body = host.querySelector('tbody');
          props.rows.forEach(function (row, r) {
            row.forEach(function (cell, c) {
              var el = body && body.children[r] && body.children[r].children[c];
              if (el && cell.spans) sampleText(cell.text, cell.spans, function (text) { el.textContent = text; });
            });
          });
        }
        if (Array.isArray(part.children)) part.children.forEach(visit);
      }
      content.components.forEach(visit);
    }
    function paintCanvas() {
      var state = inspector.studio && inspector.studio.state();
      // An edit that still waits in the panel is on the canvas already: the same draft is painted here.
      if (state && region) paintValues(frame, region, (inspector.studio.canvasDraft ? inspector.studio.canvasDraft() : state).content, state.public_id, editorQuote());
    }
    function attach() {
      var doc = frame.contentDocument;
      var next = doc && doc.getElementById('lg-studio-canvas-render');
      if (!next || next === region) return;
      if (observer) observer.disconnect();
      region = next;
      observer = new MutationObserver(paintCanvas);
      // Canvas refreshes replace the region's children. Pictures, labels and samples are within those children.
      observer.observe(region, { childList: true });
      paintCanvas();
    }
    if (frame) {
      frame.addEventListener('load', attach);
      Promise.resolve().then(attach);
      document.addEventListener('change', function (event) {
        if (event.target.hasAttribute('data-frame-pick-quote')) paintCanvas();
      });
    }
    if (previewFrame) {
      // The frameless response has neither ID. Keep the screen and funnel that produced this srcdoc,
      // even when the operator changes a picker before the iframe finishes loading.
      function capturePreview() {
        var studio = inspector.studio;
        if (!studio) return;
        var screen = document.querySelector('[data-preview-screen]'), funnel = document.querySelector('[data-preview-in]');
        var state = studio.state(), id = screen && screen.value || state.public_id;
        var srcdoc = previewFrame.getAttribute('srcdoc');
        previewContext = { srcdoc: srcdoc, section: id, edited: state.public_id, funnel: funnel && funnel.value };
        if (id === state.public_id && (!srcdoc || srcdoc.includes('data-component-type="ImageBlock"') || srcdoc.includes('data-lg-dyn="Table"'))) {
          previewContext.content = (studio.draftSection ? studio.draftSection() : state).content;
        }
      }
      function paintPreview() {
        var doc = previewFrame.contentDocument;
        var screen = doc && doc.querySelector('[data-lg-section-id]');
        var region = screen || doc && doc.querySelector('.lg-preview');
        if (!region || !region.querySelector('img.lg-image-block-img, [data-lg-dyn="Table"]')) return;
        if (!previewContext || previewContext.srcdoc !== previewFrame.getAttribute('srcdoc')) capturePreview();
        var context = previewContext;
        if (!context) return;
        var root = doc.getElementById('lg-funnel-root');
        var quote = root && root.getAttribute('data-quote-id'), funnel = root && root.getAttribute('data-funnel-id') || context.funnel;
        if (quote && funnel) funnelQuotes.set(funnel, Promise.resolve([quote]));
        var id = screen && screen.getAttribute('data-lg-section-id') || context.section;
        if (id === 'lgs_preview') id = context.section;
        function draw(content) {
          if (previewFrame.contentDocument === doc && previewContext === context)
            paintValues(previewFrame, region, content, id, quote || (!funnel && editorQuote()), funnel);
        }
        if (id === context.edited) draw(context.content);
        else if (id && typeof fetch === 'function') read('/sections/' + encodeURIComponent(id))
          .then(function (section) { draw(section.content_json); }).catch(function () {});
      }
      if (typeof MutationObserver === 'function') new MutationObserver(capturePreview).observe(previewFrame, { attributes: true, attributeFilter: ['srcdoc'] });
      previewFrame.addEventListener('load', paintPreview);
      Promise.resolve().then(paintPreview);
    }
  }`;
