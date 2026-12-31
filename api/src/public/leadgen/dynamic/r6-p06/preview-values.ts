import { ownColourHex, ownColourInk } from "../../designs/colour";
import { overlayCss } from "../l3/compare-overlay";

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
      function css() {
        if (doc.getElementById('lg-p06-compare-preview-css')) return;
        var style = add(doc.head, 'style', 'id', 'lg-p06-compare-preview-css');
        style.textContent = '[data-p06-compare-preview]{position:relative;display:grid;max-width:100%;overflow:hidden;border-radius:inherit}' +
          /* The theme shape that [data-lg-compare] gets for a visitor (designs/theme-dyn.ts). */
          '.lg-image-block>[data-p06-compare-preview]{border:var(--lg-dyn-shape-border-width,0px) solid var(--lg-dyn-role-border);border-radius:var(--lg-dyn-shape-radius,inherit)}' +
          '[data-p06-compare-preview]>img{width:100%;height:100%;object-fit:cover;min-width:0}' +
          '[data-p06-compare-preview=slider]>img{grid-area:1/1}' +
          '[data-p06-compare-preview=side_by_side]{grid-template-columns:repeat(2,minmax(0,1fr));gap:2px}' +
          '[data-p06-compare-preview] [data-lg-compare-label]{position:absolute;top:.5em;max-width:45%;display:grid;padding:.2em .35em;color:white;background:rgba(0,0,0,.55);overflow-wrap:anywhere}' +
          '[data-lg-compare-label=left]{left:.4em}[data-lg-compare-label=right]{right:.4em;text-align:end}' +
          '[data-p06-compare-preview] [data-lg-compare-chips]{position:absolute;bottom:.5em;max-width:45%;display:flex;flex-wrap:wrap;gap:.2em}' +
          '[data-lg-compare-chips=left]{left:.4em}[data-lg-compare-chips=right]{right:.4em;justify-content:flex-end}' +
          '[data-lg-compare-chips]>span{background:var(--lg-dyn-role-card_background,#fff);border-radius:1em;padding:.15em .45em;overflow-wrap:anywhere}' +
          '[data-lg-compare-rows]{display:grid;gap:var(--lg-space-sm,.5rem);margin:var(--lg-space-sm,.5rem) 0 0;padding:0;list-style:none}' +
          '[data-lg-compare-rows]>li{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.25em .75em;text-align:start;overflow-wrap:anywhere}' +
          '[data-lg-compare-rows]>li>strong{grid-column:1/-1}[data-lg-compare-value=right]{justify-self:end;text-align:end}' +
          '[data-lg-compare-value][role=img]:not([hidden]){display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:.15em;width:min(100%,5em)}' +
          '[data-lg-compare-value]>i{height:.4em;border-radius:1em;background:var(--lg-dyn-role-border,#bbb)}' +
          '[data-lg-compare-value]>[data-filled=true]{background:var(--lg-dyn-role-brand_primary,currentColor)}' + ${JSON.stringify(overlayCss.replace("[data-p06-compare-handle]::before", "[data-p06-compare-handle]>span"))} +
          '[data-p06-compare-handle]{position:absolute;inset-block:0;left:50%;width:3px;background:white;display:grid;align-items:center}' +
          '[data-p06-compare-handle]>span{display:grid;place-content:center;width:2.75rem;height:2.75rem;transform:translateX(-50%);border-radius:50%;background:inherit}';
      }
      function paintComparison(host, comparison) {
        var custom = host.hasAttribute('data-lg-compare-custom');
        if (!comparison || !comparison.right) return;
        var left = host.querySelector('img.lg-image-block-img');
        if (!left) return;
        css();
        var box = host.querySelector('[data-p06-compare-preview]');
        if (!box) {
          box = add(host, 'div', 'data-p06-compare-preview', comparison.look || 'slider');
          box.appendChild(left);
          var right = add(box, 'img', 'alt', '');
          right.setAttribute('src', '/media/' + comparison.right);
          right.setAttribute('loading', 'lazy');
          if (comparison.look !== 'side_by_side') {
            right.style.clipPath = 'inset(0 0 0 ' + (comparison.start === undefined ? 50 : comparison.start) + '%)';
          }
          if (custom && comparison.gradient) add(box, 'div', 'data-p06-compare-shade');
          if (comparison.look !== 'side_by_side') {
            var handle = add(box, 'div', 'data-p06-compare-handle');
            handle.setAttribute('data-lg-compare-handle', '');
            var knob = add(handle, 'span', 'aria-hidden', 'true');
            knob.textContent = '‹ ›';
            var colour = comparison.handle_colour;
            if (colour) {
              var ownColourHex = ${ownColourHex.toString()};
              var ownColourInk = ${ownColourInk.toString()};
              handle.style.backgroundColor = knob.style.backgroundColor = ownColourHex(colour) || 'var(--lg-dyn-role-' + colour + ')';
              knob.style.color = ownColourInk(colour) || 'var(--lg-dyn-ink-on-' + colour + ',var(--lg-dyn-role-text_primary))';
            }
            if (comparison.handle_hint && comparison.handle_hint !== 'none')
              box.setAttribute('data-p06-compare-hint', comparison.handle_hint);
            handle.style.left = (comparison.start === undefined ? 50 : comparison.start) + '%';
          }
          if (comparison.shape && !comparison.height_px) box.style.aspectRatio = { square: '1 / 1', '4_3': '4 / 3', tall_3_4: '3 / 4' }[comparison.shape];
        }
        var spans = comparison.spans || {};
        Array.from(box.querySelectorAll('[data-lg-compare-label], [data-lg-compare-chips]')).forEach(function (label) { label.parentNode.removeChild(label); });
        ['left', 'right'].forEach(function (side) {
          var bottom = comparison.chip_position === 'bottom' && comparison.look !== 'side_by_side';
          var values = bottom ? (side === 'left' ? (comparison.left_chips || []).concat(comparison.right_chips || []) : []) : comparison[side + '_chips'];
          if (values && values.length) {
            var chips = add(box, 'div', 'data-lg-compare-chips', bottom ? 'bottom' : side);
            values.forEach(function (raw) {
              var chip = add(chips, 'span');
              sampleText(raw, spans, function (value) { chip.textContent = value; });
            });
          }
          if (!comparison[side + '_label'] && !comparison[side + '_caption']) return;
          var label = add(box, 'div', 'data-lg-compare-label', side);
          var typed = comparison.label_size_px || comparison.caption_size_px || comparison.label_weight || comparison.caption_weight;
          (typed ? ['label', 'caption'] : ['caption', 'label']).forEach(function (key, i) {
            if (custom && !comparison[side + '_' + key]) return;
            var line = add(label, i === 0 ? 'small' : 'strong');
            sampleText(comparison[side + '_' + key], spans, function (text) { line.textContent = text; });
          });
        });
        var old = host.querySelector('[data-lg-compare-rows]');
        if (old) old.parentNode.removeChild(old);
        if (!comparison.rows_under_pictures || !comparison.rows_under_pictures.length) return;
        var list = add(host, 'ul', 'data-lg-compare-rows');
        comparison.rows_under_pictures.forEach(function (row) {
          var li = add(list, 'li');
          add(li, 'strong').textContent = row.label;
          ['left', 'right'].forEach(function (side) {
            var cell = add(li, 'span', 'data-lg-compare-value', side);
            if (row.shown_as !== 'level_bars') {
              sampleText(row[side], spans, function (text) { cell.textContent = text; });
              return;
            }
            cell.setAttribute('role', 'img');
            for (var i = 0; i < 5; i++) add(cell, 'i');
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
      if (state && region) paintValues(frame, region, state.content, state.public_id, editorQuote());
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
