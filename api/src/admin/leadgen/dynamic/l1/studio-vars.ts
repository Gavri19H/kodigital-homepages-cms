import { FORMAT_DEFS, UNIT_LABEL_FORMAT } from "../../../../public/leadgen/dynamic/l1/formats";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { registerDynInspectorGroup } from "../slots";
import { VAR_PICKER_SCRIPT } from "../var-picker";

// The Studio replaces the contents of this same-origin frame on every preview
// paint. Decorate its text nodes in place so selection and inline editing keep
// their original hosts. Only the section group installs the frame listeners.
const CANVAS_CHIPS = `
  var canvasFrame = document.getElementById('lg-studio-canvas-frame');
  var canvasObserver;
  var canvasRoot;
  function canvasSpans(chip) {
    var host = chip.closest('[data-question-id]');
    // Several question presets render their label and help as siblings of
    // the marked control, even inside a layout part with its own span keys.
    var copy = chip.closest('.lg-label, .lg-field-help');
    if (copy) {
      var sibling = copy.classList.contains('lg-label') ? copy.nextElementSibling : copy.previousElementSibling;
      if (sibling) host = (sibling.hasAttribute('data-question-id') ? sibling : sibling.querySelector('[data-question-id]')) || host;
    }
    var placeholder = chip.closest('[data-l1-placeholder-for]');
    var qid = placeholder ? placeholder.getAttribute('data-l1-placeholder-for') : host && host.getAttribute('data-question-id');
    var ref = qid && findRef(qid);
    var group = ref && !ref.node.bind
      ? ref.node.props && ref.node.props.dyn && ref.node.props.dyn.vars
      : state.dyn && state.dyn.vars_section;
    return group && group.spans;
  }

  function decoratePlaceholder(doc, input) {
    var raw = input.getAttribute('placeholder');
    if (!raw || !raw.match(tokenPattern)) return;
    var host = input.closest('[data-question-id]');
    var wrap = doc.createElement('span');
    wrap.setAttribute('data-l1-placeholder', '');
    wrap.style.cssText = 'display:block;position:relative';
    input.parentNode.replaceChild(wrap, input);
    wrap.appendChild(input);
    input.setAttribute('placeholder', ' ');
    var line = doc.createElement('span');
    line.setAttribute('data-l1-placeholder-for', host ? host.getAttribute('data-question-id') : '');
    line.style.cssText = 'position:absolute;inset-inline:0;top:50%;transform:translateY(-50%);pointer-events:none;white-space:nowrap;overflow:hidden;color:var(--c-muted)';
    var style = doc.defaultView.getComputedStyle(input);
    line.style.paddingInlineStart = style.paddingInlineStart;
    line.style.paddingInlineEnd = style.paddingInlineEnd;
    appendTokens(doc, line, raw);
    wrap.appendChild(line);
  }

  function decorateCanvasText(doc, node) {
    if (node.nodeType === 3) {
      var raw = node.textContent;
      if (raw.indexOf('{{v:') === -1 || !raw.match(tokenPattern)) return;
      var fragment = doc.createDocumentFragment();
      appendTokens(doc, fragment, raw);
      node.parentNode.replaceChild(fragment, node);
    } else if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') {
      decoratePlaceholder(doc, node);
    } else if (node.nodeType === 1 && node.tagName !== 'STYLE' && node.tagName !== 'SCRIPT' &&
        !node.hasAttribute('data-l1-chip') && node.getAttribute('contenteditable') !== 'true') {
      Array.from(node.childNodes).forEach(function (child) { decorateCanvasText(doc, child); });
    }
  }

  function paintCanvas() {
    decorateCanvasText(canvasFrame.contentDocument, canvasRoot);
    refreshCanvas();
  }

  // The inline editor commits the host's textContent on Enter or blur.
  // Restore each surviving chip's token before that synchronous read.
  function commitCanvasText(event) {
    if (event.type === 'keydown' && event.key !== 'Enter') return;
    var host = event.target;
    if (!host.getAttribute || host.getAttribute('contenteditable') !== 'true') return;
    host.querySelectorAll('[data-l1-chip]').forEach(function (chip) {
      chip.textContent = '{{v:' + chip.getAttribute('data-l1-chip') + '}}';
    });
    Promise.resolve().then(paintCanvas);
  }

  function bindCanvas() {
    var doc = canvasFrame.contentDocument;
    var root = doc && doc.getElementById('lg-studio-canvas-render');
    if (!root || root === canvasRoot) return;
    if (canvasObserver) canvasObserver.disconnect();
    canvasRoot = root;
    var style = doc.createElement('style');
    style.textContent = '[data-l1-placeholder]:has(input:not(:placeholder-shown), textarea:not(:placeholder-shown)) > [data-l1-placeholder-for]{display:none}';
    doc.head.appendChild(style);
    canvasObserver = new MutationObserver(function () { previewFields(); paintCanvas(); });
    canvasObserver.observe(root, { childList: true });
    doc.addEventListener('blur', commitCanvasText, true);
    doc.addEventListener('keydown', commitCanvasText, true);
    paintCanvas();
  }
  refreshCanvas = function () {
    if (canvasRoot) nameChips(canvasRoot, quoteFor(canvasFrame), canvasSpans);
  };
  if (canvasFrame) {
    canvasFrame.addEventListener('load', bindCanvas);
    Promise.resolve().then(bindCanvas);
  }`;

function groupScript(key: "vars" | "vars_section"): string {
  const script = VAR_PICKER_SCRIPT + `
(function () {
  var key = ${JSON.stringify(key)};
  var section = key === 'vars_section';
  var formats = ${JSON.stringify([...FORMAT_DEFS, UNIT_LABEL_FORMAT])};
  var tokenPattern = ${SPAN_TOKEN_RE};
  var inspector = document.getElementById('lg-studio-inspector');
  var frameQuote = document.querySelector('[data-frame-pick-quote]');
  var queryQuote = window.location && new URLSearchParams(window.location.search).get('quote_id');
  var catalogues = inspector.l1VariableCatalogues || (inspector.l1VariableCatalogues = new Map());
  var buttons = new Map();
  var previews = new Map();
  var urlFallbacks = new WeakSet();
  var listeningToInspector;
  var view;
  var pendingHeadline;
  var refreshCanvas;

  function controlId(field) {
    var control = field.closest('[data-insp-control]');
    return control && control.getAttribute('data-insp-control');
  }

  function freeTextName(name) {
    return !/(Icon|MediaId|Url)$/i.test(name) && name !== 'currency' && name !== 'image_fit';
  }

  function fields() {
    if (section) return Array.from(document.querySelectorAll('#lg-section-headline, #lg-section-subheadline'));
    var classic = Array.from(inspector.querySelectorAll('[data-inspector-field]')).filter(function (field) {
      var name = field.getAttribute('data-inspector-field');
      var text = field.tagName === 'TEXTAREA' || (field.tagName === 'INPUT' && field.type === 'text');
      return text && freeTextName(name) && !field.closest('[hidden]') && field.getClientRects().length > 0;
    });
    var engine = window.__LG_INSPECTOR__;
    if (!engine || typeof engine.textFields !== 'function' || view.root.closest('[data-insp-entry][hidden]')) return classic;
    return classic.concat(engine.textFields().filter(function (field) {
      var id = controlId(field);
      if (!id) return false;
      var name = id.split('/').pop();
      var setting = /(^|[-_])(icon|media|url|currency|image[-_]fit)([-_]|$)/i.test(name);
      // The catalogue names URL destinations "iPhone link" and "Link on iPhone".
      var link = /(^|-)link$|^link-(on|elsewhere)-/.test(name);
      return freeTextName(name) && !setting && !link;
    }));
  }

  function quoteFor(element) {
    // Remove only a fallback we supplied. An explicit button quote wins,
    // and a newly chosen frame must win over the page URL.
    if (urlFallbacks.delete(element) && element.getAttribute('data-quote-id') === queryQuote) {
      element.removeAttribute('data-quote-id');
    }
    var id = element.getAttribute('data-quote-id');
    if (id !== null) return id;
    var owner = element.closest('[data-lg-quote-id]');
    if (owner) return owner.getAttribute('data-lg-quote-id');
    if (frameQuote && frameQuote.value) return frameQuote.value;
    if (queryQuote && element.hasAttribute('data-dyn-var-target')) {
      element.setAttribute('data-quote-id', queryQuote);
      urlFallbacks.add(element);
    }
    return queryQuote;
  }

  function decorate(field) {
    if (buttons.has(field)) return;
    var name = field.getAttribute('data-inspector-field');
    if (!field.id) {
      var id = name !== null ? 'lg-l1-f-' + name : 'lg-l1-v2-' + controlId(field).replace(/[^a-z0-9-]/g, '-');
      field.setAttribute('id', id);
    }
    var button = document.createElement('button');
    button.setAttribute('type', 'button');
    button.className = 'btn btn-secondary btn-sm';
    button.setAttribute('data-dyn-var-target', field.id);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'lg-dyn-var-picker');
    button.setAttribute('aria-expanded', 'false');
    button.textContent = '+ Variable';
    if (section || name !== null) field.setAttribute('data-l1-variable-field', '');
    field.insertAdjacentElement('afterend', button);
    buttons.set(field, button);
    if (section) button.addEventListener('click', function (event) {
      if (view && !view.root.hidden) return;
      // The headline strip is editable even when the Studio opens on a part.
      // Open its Content group so the picker uses the saved section spans.
      var scope = inspector.querySelector('[data-scope-pill="section"]');
      if (!scope) return;
      scope.click();
      if (!view || view.root.hidden) {
        event.stopPropagation();
        pendingHeadline = button;
        document.addEventListener('click', function () { pendingHeadline = null; }, { once: true });
      }
    });
    if (queryQuote) {
      quoteFor(button);
      button.addEventListener('click', function () { quoteFor(button); });
    }
  }

  function answerRefsUrl(quote) {
    return '/api/admin/leadgen/dyn/l1/variables?answer_refs=1&quote_id=' + encodeURIComponent(quote);
  }

  function catalogue(quote, ref) {
    var byId = quote && typeof ref === 'string' && ref.indexOf('answer:q_') === 0;
    return catalogueAt(byId ? answerRefsUrl(quote)
      : '/api/admin/leadgen/dyn/variables' + (quote ? '?quote_id=' + encodeURIComponent(quote) : ''));
  }

  // The answer list names every saved answer ref and marks a multi-choice answer.
  // It decides the list formats; when it cannot load, the row keeps the shared item.
  function answerItem(quote, ref, items) {
    var item = items.get(ref);
    if (!quote || !item || typeof ref !== 'string' || ref.indexOf('answer:') !== 0) return item;
    return catalogueAt(answerRefsUrl(quote)).ready.then(function (answers) {
      var answer = answers.get(ref);
      return answer && answer.multiChoice === true ? Object.assign({}, item, { multiChoice: true }) : item;
    }, function () { return item; });
  }

  function catalogueAt(url) {
    if (!catalogues.has(url)) {
      var entry = {};
      entry.ready = fetch(url)
        .then(function (response) {
          if (!response.ok) throw new Error('Could not load variable names.');
          return response.json();
        }).then(function (data) {
          var items = new Map();
          data.groups.forEach(function (group) {
            group.items.forEach(function (item) { items.set(item.id, item); });
          });
          entry.items = items;
          return items;
        }).catch(function (error) {
          catalogues.delete(url);
          throw error;
        });
      catalogues.set(url, entry);
    }
    return catalogues.get(url);
  }

  function appendTokens(doc, parent, raw) {
    var end = 0;
    raw.replace(tokenPattern, function (token, id, start) {
      if (start > end) parent.appendChild(doc.createTextNode(raw.slice(end, start)));
      var chip = doc.createElement('span');
      chip.setAttribute('data-l1-chip', id);
      chip.setAttribute('contenteditable', 'false');
      chip.style.cssText = 'display:inline-block;border:1px solid var(--c-border);border-radius:1em;padding:0 .45em;background:var(--c-surface);color:var(--c-primary)';
      parent.appendChild(chip);
      end = start + token.length;
      return token;
    });
    if (end < raw.length) parent.appendChild(doc.createTextNode(raw.slice(end)));
  }

  // A stored format can carry the operator's words after a colon: "list: y ", "unit_label:lbs=lb".
  function formatId(format) { return (format || '').split(':')[0]; }
  function formatWords(format) {
    var at = (format || '').indexOf(':');
    return at < 0 ? '' : format.slice(at + 1);
  }

  function chipFormat(span, item) {
    var def = formats.find(function (format) { return format.id === (formatId(span.format) || 'as_is'); });
    if (span.format === 'unit_visitor' && span.var.indexOf('answer:') === 0) {
      var units = item && item.units;
      walkTree(state.content.components, 1, function (node) {
        if (item && item.questionId ? node.question_id === item.questionId : node.question_key === span.var.slice(7)) {
          units = node.props && node.props.dyn && node.props.dyn.units;
        }
      });
      if (units && units.pair === 'kg_lbs') return 'kg or lbs';
      if (units && units.pair === 'cm_ftin') return 'cm or ft + in';
      if (units && units.pair === 'custom' && units.custom && units.custom.a && units.custom.b) {
        return units.custom.a + ' or ' + units.custom.b;
      }
    }
    return def ? def.label : 'As is';
  }

  function nameChips(root, quote, spansFor) {
    var chips = Array.from(root.querySelectorAll('[data-l1-chip]'), function (el) {
      var spans = spansFor(el);
      var id = el.getAttribute('data-l1-chip');
      return { el: el, span: spans && Object.prototype.hasOwnProperty.call(spans, id) && spans[id] };
    });
    if (!chips.length) return;
    var hasReady = chips.some(function (chip) { return chip.span && /^ready:/.test(chip.span.var); });
    // A pending request for the previous quote or selection can finish last.
    var binding = {};
    root.l1ChipBinding = binding;
    chips.forEach(function (chip) {
      var span = chip.span;
      var entry = (quote || hasReady) && catalogue(quote || '', span && span.var);
      function label(items) {
        if (root.l1ChipBinding !== binding) return;
        var caption = 'Unavailable variable';
        if (span && typeof span.var === 'string') {
          var item = items && items.get(span.var);
          var name = item ? item.label : items ? caption : 'Variable';
          caption = name + ' \\u00b7 ' + chipFormat(span, item);
        }
        if (chip.el.textContent !== caption) chip.el.textContent = caption;
      }
      label(entry && entry.items);
      if (entry && !entry.items) entry.ready.then(label, function () {});
    });
  }

  function previewField(field, anchor, raw, spans) {
    var line = previews.get(field);
    if (!raw || !raw.match(tokenPattern)) {
      if (line) line.hidden = true;
      return;
    }
    if (!line) {
      line = document.createElement('div');
      line.className = 'form-help';
      line.setAttribute('data-l1-preview-for', field.id);
      line.setAttribute('aria-live', 'polite');
      anchor.insertAdjacentElement('afterend', line);
      previews.set(field, line);
    }
    line.hidden = false;
    line.textContent = 'Shows as: ';
    appendTokens(document, line, raw);
    nameChips(line, quoteFor(anchor), function () { return spans; });
  }

  function previewFields() {
    var saved = section && state.dyn && state.dyn.vars_section;
    var spans = section ? saved && saved.spans : view && view.spans;
    buttons.forEach(function (button, field) {
      var visible = section || view && !view.root.hidden && !button.hidden;
      previewField(field, button, visible && field.value, spans);
    });
    if (section) document.querySelectorAll('[data-bound-shared-input]').forEach(function (field) {
      var sub = field.getAttribute('data-bound-shared-input') === 'section_subheadline';
      var strip = document.getElementById(sub ? 'lg-section-subheadline' : 'lg-section-headline');
      if (strip) previewField(field, field, strip.value, spans);
    });
  }

  ${key === "vars_section" ? CANVAS_CHIPS : ""}

  // The unit names a visitor can choose come from the quote's Variables catalogue.
  var unitCatalogues = new Map();
  function unitNames(quote, ref) {
    var url = '/api/admin/leadgen/dyn/l1/variables?quote_id=' + encodeURIComponent(quote);
    if (!unitCatalogues.has(url)) {
      unitCatalogues.set(url, fetch(url).then(function (response) {
        if (!response.ok) throw new Error('Could not load unit names.');
        return response.json();
      }).catch(function (error) {
        unitCatalogues.delete(url);
        throw error;
      }));
    }
    return unitCatalogues.get(url).then(function (data) {
      var item = (data.ready || []).find(function (entry) { return entry.id === ref; });
      return item && Array.isArray(item.choices) ? item.choices.map(function (choice) { return String(choice.value); }) : [];
    });
  }

  function wordInput(box, caption, attribute, name, value) {
    var label = document.createElement('label');
    label.textContent = caption + ' ';
    var input = document.createElement('input');
    input.setAttribute('type', 'text');
    input.setAttribute('maxlength', '20');
    input.setAttribute(attribute, name);
    input.className = 'form-control form-control-sm';
    input.value = value;
    label.appendChild(input);
    box.appendChild(label);
  }

  // The same words the event-plan editor shows; rowFormat keeps the saved spellings.
  function unitsMissing(box) {
    var note = document.createElement('p');
    note.className = 'form-help';
    note.textContent = 'Could not load the unit names. Saved spellings are kept.';
    box.appendChild(note);
  }

  // The list joiner and the unit spellings are the operator's own words.
  function fillWords(box, select, span, quote) {
    var id = select.value;
    var saved = formatId(span.format) === id ? formatWords(span.format) : '';
    var fill = {};
    box.l1Fill = fill;
    box.textContent = '';
    box.setAttribute('data-l1-words', saved);
    if (id === 'list' || id === 'list_each') {
      wordInput(box, 'Joining word (spaces count)', 'data-l1-joiner', '', saved || ' and ');
    } else if (id === 'unit_label' && quote) {
      unitNames(quote, span.var).then(function (names) {
        if (box.l1Fill !== fill) return;
        names.forEach(function (name) {
          var spelled = name;
          saved.split('/').forEach(function (pair) {
            if (pair.indexOf(name + '=') === 0) spelled = pair.slice(name.length + 1);
          });
          wordInput(box, 'Write ' + name + ' as', 'data-l1-unit', name, spelled);
        });
        if (!names.length) unitsMissing(box);
      }, function () {
        if (box.l1Fill === fill) unitsMissing(box);
      });
    }
  }

  function rowFormat(row, select) {
    var id = select.value;
    var box = row.querySelector('[data-l1-words]');
    if (!id || !box) return id;
    var joiner = box.querySelector('[data-l1-joiner]');
    if (joiner) return id + (joiner.value && joiner.value !== ' and ' ? ':' + joiner.value : '');
    var units = Array.from(box.querySelectorAll('[data-l1-unit]'));
    // Unit names still loading keep the saved spellings.
    if (!units.length) return id === 'unit_label' && box.getAttribute('data-l1-words') ? id + ':' + box.getAttribute('data-l1-words') : id;
    var pairs = [];
    units.forEach(function (input) {
      var name = input.getAttribute('data-l1-unit');
      var spelled = input.value.replace(/[\/=]/g, '').trim();
      if (spelled && spelled !== name && !/[\/=]/.test(name)) pairs.push(name + '=' + spelled);
    });
    return pairs.length ? id + ':' + pairs.join('/') : id;
  }

  function fillRow(row, span, item, quote) {
    var label = item ? item.label : span.var;
    var current = formatId(span.format);
    var select = document.createElement('select');
    select.setAttribute('aria-label', 'Format for ' + label);
    // A multi-choice answer holds a list of picks, so the list formats apply to it.
    var types = item ? [item.valueType].concat(item.multiChoice === true ? ['choice'] : []) : [];
    formats.forEach(function (def) {
      if (item && def.id !== 'as_is' && !def.for.some(function (type) { return types.indexOf(type) !== -1; })) return;
      // Only the unit a visitor chose has unit names to spell.
      if (def.id === 'unit_label' && span.var.indexOf('ready:unitlabel_') !== 0 && current !== def.id) return;
      var option = document.createElement('option');
      option.value = def.id === 'as_is' ? '' : def.id;
      option.textContent = def.label;
      select.appendChild(option);
      if (def.id === current) select.value = option.value;
    });
    row.textContent = label;
    row.appendChild(select);
    var box = document.createElement('span');
    row.appendChild(box);
    fillWords(box, select, span, quote);
    select.addEventListener('change', function () { fillWords(box, select, span, quote); });
  }

  function render() {
    previewFields();
    if (refreshCanvas) refreshCanvas();
    var list = view.list;
    list.textContent = '';
    var first = buttons.get(view.fields[0]) || list;
    if (!quoteFor(first)) {
      var note = document.createElement('p');
      note.textContent = 'Pick a quote above to see variable names';
      list.appendChild(note);
    }
    Object.keys(view.spans).forEach(function (id) {
      var token = '{{v:' + id + '}}';
      var field = view.fields.find(function (el) { return el.value.indexOf(token) !== -1; });
      if (!field) return;
      var span = view.spans[id];
      var row = document.createElement('div');
      row.setAttribute('data-l1-span', id);
      list.appendChild(row);
      var quote = quoteFor(buttons.get(field));
      if (!quote) { fillRow(row, span); return; }
      catalogue(quote, span.var).ready.then(function (items) {
        return answerItem(quote, span.var, items);
      }).then(function (item) {
        if (row.parentNode === list) fillRow(row, span, item, quote);
      }, function () {
        if (row.parentNode === list) fillRow(row, span, undefined, quote);
      });
    });
  }

  function writeSpans() {
    var json = JSON.stringify(view.spans);
    buttons.forEach(function (button, field) { field.setAttribute('data-dyn-spans', json); });
  }

  function syncSpans() {
    var spans = Object.assign(Object.create(null), view.spans);
    buttons.forEach(function (button, field) {
      Object.assign(spans, JSON.parse(field.getAttribute('data-dyn-spans')));
    });
    // A picker insertion adds a new key without a format. Set the timer
    // default here so the saved span and visitor use the same selection.
    Object.keys(spans).forEach(function (id) {
      var span = spans[id];
      if (!Object.prototype.hasOwnProperty.call(view.spans, id) && span && !span.format &&
          typeof span.var === 'string' && span.var.indexOf('timer:') === 0) {
        spans[id] = { var: span.var, format: 'mmss' };
        if (span.fallback !== undefined) spans[id].fallback = span.fallback;
        if (span.round !== undefined) spans[id].round = span.round;
      }
    });
    view.list.querySelectorAll('[data-l1-span]').forEach(function (row) {
      var id = row.getAttribute('data-l1-span');
      var select = row.querySelector('select');
      if (!select || !spans[id]) return;
      var saved = spans[id];
      var span = { var: saved.var };
      if (select.value) span.format = rowFormat(row, select);
      if ((saved.fallback !== undefined || saved.round !== undefined) &&
          (span.format || 'as_is') === (saved.format || 'as_is')) return;
      if (saved.fallback !== undefined) span.fallback = saved.fallback;
      if (saved.round !== undefined) span.round = saved.round;
      spans[id] = span;
    });
    view.spans = spans;
    writeSpans();
  }

  function usesToken(value, token) {
    if (typeof value === 'string') return value.indexOf(token) !== -1;
    return value && typeof value === 'object' && Object.keys(value).some(function (prop) {
      return usesToken(value[prop], token);
    });
  }

  function collect(node, root) {
    if (!view || view.node !== node || view.root !== root) populate(node, root);
    syncSpans();
    var owner = section ? node : node.props;
    if (!owner) return;
    var text = section ? view.fields.map(function (field) { return field.value; }) : owner;
    var spans = Object.create(null);
    Object.keys(view.spans).forEach(function (id) {
      if (usesToken(text, '{{v:' + id + '}}')) spans[id] = view.spans[id];
    });
    if (Object.keys(spans).length) {
      if (!owner.dyn) owner.dyn = {};
      owner.dyn[key] = { spans: spans };
    } else if (owner.dyn) {
      delete owner.dyn[key];
    }
  }

  function fieldTokens(field) {
    return (field.value.match(tokenPattern) || []).join('');
  }

  function bindFields(visible) {
    view.fields = visible;
    visible.forEach(decorate);
    if (view.widgetControl) visible.forEach(function (field) { view.tokens.set(field, fieldTokens(field)); });
    buttons.forEach(function (button, field) {
      var hide = visible.indexOf(field) === -1;
      if (button.hidden !== hide) button.hidden = hide;
    });
    writeSpans();
    render();
  }

  function populate(node, root) {
    var owner = section ? node : node.props;
    var saved = owner && owner.dyn && owner.dyn[key];
    view = { node: node, root: root, list: root.querySelector('[data-l1-spans]'), spans: saved && saved.spans || {} };
    // Studio loads the groups before it installs the V2 engine.
    var engine = !section && window.__LG_INSPECTOR__;
    if (engine && typeof engine.on === 'function') {
      view.widgetControl = root.getAttribute('data-insp-covers');
      if (view.widgetControl) view.tokens = new Map();
      if (listeningToInspector !== engine) {
        listeningToInspector = engine;
        // The full sentence preview already shows each inserted chip.
        var style = document.createElement('style');
        style.textContent = '[data-insp-input] + [aria-label="Inserted variables"]:has(~ [data-l1-preview-for]){display:none}';
        (document.head || document.body).appendChild(style);
        engine.on('populate', function () {
          if (view && !view.root.hidden) bindFields(fields());
        });
      }
    }
    bindFields(fields());
    if (section && pendingHeadline && !root.hidden) {
      var button = pendingHeadline;
      pendingHeadline = null;
      button.click();
    }
    // Studio switches tabs before repopulating its built-in inputs. Read the
    // final visibility AND values once that synchronous selection finishes.
    if (!section && !root.hidden) {
      var selection = view;
      Promise.resolve().then(function () {
        if (view === selection && !root.hidden) bindFields(fields());
      });
    }
  }

  function edited(event) {
    var target = event.target;
    if (view && target === frameQuote) { render(); return; }
    if (view && (section || !view.root.hidden) && view.fields.indexOf(target) !== -1) {
      if (view.widgetControl && target.hasAttribute('data-insp-input')) {
        // The engine has touched the text binding. When tokens change, collect
        // the span widget after the text, including on the picker's final change.
        if (view.tokensEdited || fieldTokens(target) !== view.tokens.get(target)) {
          view.tokensEdited = true;
          syncSpans();
          window.__LG_INSPECTOR__.onInput(view.widgetControl);
        }
      } else {
        collect(view.node, view.root);
      }
      render();
      return;
    }
    if (section && (target === frameQuote || target.closest('[data-l1-span], [data-bound-shared-input], [data-l1-variable-field]'))) {
      previewFields();
      refreshCanvas();
    } else if (view && target.closest('[data-l1-span]') && target.closest('[data-dyn-group]') === view.root) {
      previewFields();
    }
  }
  document.addEventListener('input', edited);
  document.addEventListener('change', edited);
  if (section) {
    fields().forEach(decorate);
    Promise.resolve().then(function () {
      previewFields();
      // The existing section-detail request populates state even when a part
      // is selected. In that case it does not invoke the section group.
      if (!state.public_id || dynSectionReady || !fields().some(function (field) { return field.value.match(tokenPattern); })) return;
      function whenLoaded(delay) {
        if (dynSectionReady) { previewFields(); refreshCanvas(); return; }
        var refusal = document.querySelector('[data-studio-drop-refusal]');
        if (!refusal || refusal.hidden) setTimeout(function () { whenLoaded(Math.min(2 * delay, 1000)); }, delay);
      }
      whenLoaded(50);
    });
  } else {
    var observer = new MutationObserver(function () {
      if (!view || view.root.hidden) return;
      var visible = fields();
      if (visible.length !== view.fields.length || visible.some(function (field, i) { return field !== view.fields[i]; })) {
        bindFields(visible);
      }
    });
    observer.observe(inspector, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
    // Tabs and disclosures can reveal a field without populating another part.
    var panel = document.querySelector('[data-insp-root]');
    if (panel) observer.observe(panel, {
      subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'disabled', 'readonly', 'inert']
    });
  }

  window.__LG_STUDIO_DYN__.group(key, { populate: populate, collect: collect });
}());`;
  // The picker and format labels include typographic characters in string
  // literals. Preserve their displayed text in the ASCII Studio script.
  return script.replace(/[^\x00-\x7f]/g, char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
}

export function registerL1StudioGroups(): void {
  const html = () => '<div data-l1-spans></div>';
  registerDynInspectorGroup({
    lane: "l1", key: "vars", target: { kind: "component", forTypes: "*" },
    tab: "content", title: "Variables in this part", html, script: groupScript("vars"),
  });
  registerDynInspectorGroup({
    lane: "l1", key: "vars_section", target: { kind: "section" },
    tab: "content", title: "Variables in the headline",
    // Free-text Studio fields have a full sentence preview alongside the picker.
    html: () => '<style>[data-l1-variable-field] + [aria-label="Inserted variables"]{display:none}</style>' + html(),
    script: groupScript("vars_section"),
  });
}
