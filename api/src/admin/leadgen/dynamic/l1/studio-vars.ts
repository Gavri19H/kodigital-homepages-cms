import { VALUE_BOX_GRID } from "../value-box";
import { VALUE_NAME_SCRIPT } from "../value-names";
import { FORMAT_DEFS, UNIT_LABEL_FORMAT } from "../../../../public/leadgen/dynamic/l1/formats";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { CATALOGUE } from "../../inspector/catalogue.generated";
import { registerDynInspectorGroup } from "../slots";
import { VALUE_LOAD_FAILED, VAR_PICKER_SCRIPT } from "../var-picker";

const formatControls = CATALOGUE.find(entry => entry.id === "fn-values-picker")!.controls
  .filter(control => control.tab === "Format")
  .map(({ label, options, placeholder }) => ({ label, options: options?.map(option => option.label), placeholder }));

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

// T156: the canvas title follows each key until the regular redraw. Drawn chips may be replaced; highlighted words and
// value tokens need the server's markup and wait for that redraw. v2 only (the classic Studio keeps its bytes).
const CANVAS_TITLE = `
  function mirrorCanvasTitle() {
    var studio = window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.studio;
    if (!canvasRoot || !studio || !studio.titleText || inlineEditing) return;
    var node = findBoundNode('section_headline');
    if (!node || node.props && node.props.dyn && node.props.dyn.highlight) return;
    var heading = Array.from(canvasRoot.querySelectorAll('h1.lg-headline')).find(function (el) {
      return el.getAttribute('data-question-id') === node.question_id;
    });
    if (!heading || heading.querySelector(':not([data-l1-chip])')) return;
    var text = studio.titleText('headline_text') || '';
    if (text.match(tokenPattern) || /\\{(make|year)\\}/.test(text) || heading.textContent === text && !heading.firstElementChild) return;
    heading.textContent = text;
    heading.style.whiteSpace = text.indexOf('\\n') === -1 ? '' : 'pre-line';
  }
  document.addEventListener('input', function () { Promise.resolve().then(mirrorCanvasTitle); });`;

// FIX-Z3 (review M7; catalogue: a value shows "as a chip, never as code"). The Studio's visible canvas is the read-only
// preview frame (studio/preview.ts: a srcdoc page, redrawn on every paint), not the edit frame CANVAS_CHIPS decorates.
// Its value tokens become the same chips there: the value's name, or its sample answer while Play › "Use sample
// answers" is on (the sample endpoint the comparison preview reads, r6-p06/preview-values.ts). Only this admin frame
// changes; the page visitors get is not touched. v2 only (the classic Studio keeps its bytes).
const PREVIEW_CHIPS = `
  var previewCanvas = document.querySelector('iframe.studio-preview-canvas');
  var previewSamples = new Map();
  var CHIP_LOOK = 'display:inline-block;border:1px solid rgba(37,99,235,.45);border-radius:1em;padding:0 .45em;background:#EFEAFF;color:#5B3FD6;font-size:.85em;line-height:1.35;max-width:100%;overflow-wrap:anywhere';
  function playSamplesOn() {
    var mode = document.querySelector('[data-play-mode="sample"]');
    return !mode || mode.getAttribute('aria-pressed') === 'true'; // the Studio has no such switch: Play always uses samples there
  }
  function previewSample(quote, span) {
    var key = JSON.stringify([quote, span.var, span.format]);
    if (!previewSamples.has(key)) previewSamples.set(key, fetch('/api/admin/leadgen/dyn/l1/variables/example?quote_id=' + encodeURIComponent(quote), {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: span.var, format: span.format })
    }).then(function (reply) { return reply.ok ? reply.json() : {}; })
      .then(function (result) { return typeof result.text === 'string' ? result.text : ''; })
      .catch(function () { previewSamples.delete(key); return ''; }));
    return previewSamples.get(key);
  }
  function paintPreviewChips() {
    var doc = previewCanvas && previewCanvas.contentDocument;
    if (!doc || !doc.body || typeof state === 'undefined' || !state) return;
    // A sample chip goes back to a plain chip first, so switching Play's answers redraws from the same tokens.
    Array.from(doc.querySelectorAll('[data-l1-sample-chip]')).forEach(function (old) {
      var chip = doc.createElement('span');
      chip.setAttribute('data-l1-chip', old.getAttribute('data-l1-sample-chip'));
      chip.setAttribute('contenteditable', 'false');
      old.parentNode.replaceChild(chip, old);
    });
    decorateCanvasText(doc, doc.body);
    var chips = Array.from(doc.querySelectorAll('[data-l1-chip]'));
    if (!chips.length) return;
    chips.forEach(function (chip) { chip.style.cssText = CHIP_LOOK; });
    var quote = quoteFor(previewCanvas);
    nameChips(doc.body, quote, canvasSpans);
    if (!quote || !playSamplesOn()) return;
    chips.forEach(function (chip) {
      var spans = canvasSpans(chip);
      var id = chip.getAttribute('data-l1-chip');
      var span = spans && Object.prototype.hasOwnProperty.call(spans, id) && spans[id];
      if (!span || typeof span.var !== 'string') return;
      previewSample(quote, span).then(function (text) {
        if (!text || !chip.parentNode || previewCanvas.contentDocument !== doc || !playSamplesOn()) return;
        // A new element: a name that loads later is written to the replaced chip, never over the sample.
        var sample = doc.createElement('span');
        sample.setAttribute('data-l1-sample-chip', id);
        sample.setAttribute('title', chip.title || chip.textContent);
        sample.style.cssText = CHIP_LOOK;
        sample.textContent = text;
        chip.parentNode.replaceChild(sample, chip);
      });
    });
  }
  if (previewCanvas) {
    previewCanvas.addEventListener('load', paintPreviewChips);
    Promise.resolve().then(paintPreviewChips);
    document.addEventListener('click', function (event) {
      if (event.target.closest && event.target.closest('[data-play-mode]')) Promise.resolve().then(paintPreviewChips);
    });
  }`;

// T214.3: a Title or Subtitle that isn't shown has no panel to keep its values. The section's own boxes then work on the
// one list both share (dyn.vars_section), with what a panel still holds unsaved in it.
const SECTION_VALUES = `  var keptValues = Object.create(null);
  var heldKeys = { headline_text: new Set(), subheadline_text: new Set() };
  var noDyn;
  function titleKey(field) { return field.id === 'lg-section-subheadline' ? 'subheadline_text' : 'headline_text'; }
  function keysIn(text) { return ((text || '').match(tokenPattern) || []).map(function (token) { return token.slice(4, -2); }); }
  function has(map, id) { return Object.prototype.hasOwnProperty.call(map, id); }
  function sectionValues() {
    var engine = window.__LG_INSPECTOR__;
    var edit = engine && engine.collectOwners && engine.collectOwners().filter(function (item) { return item.owner === 'section'; })[0];
    var dyn = edit ? edit.record.dyn : state.dyn;
    return dyn && dyn.vars_section || {};
  }
  function storeSectionValues(group, spans) {
    var next = Object.keys(spans).length ? Object.assign({}, group, { spans: spans }) : undefined;
    var dyn = Object.assign({}, state.dyn);
    if (!state.dyn) noDyn = { was: state.dyn };
    if (next) dyn.vars_section = JSON.parse(JSON.stringify(next));
    else delete dyn.vars_section;
    state.dyn = !next && noDyn && !Object.keys(dyn).length ? noDyn.was : dyn;
    // A panel that holds the group unsaved goes on from this list, or its Save would write the older one over it.
    var engine = window.__LG_INSPECTOR__;
    if (engine && engine.overtake) engine.overtake('section', 'dyn.vars_section', next);
    if (typeof markDirty === 'function') markDirty();
  }
  function titleShown(key) {
    var shown = false;
    walkTree(state.content.components, 1, function (node) {
      if (node.bind === (key === 'subheadline_text' ? 'section_subheadline' : 'section_headline')) shown = true;
    });
    return shown;
  }
  function otherText(key) {
    var other = key === 'headline_text' ? 'subheadline_text' : 'headline_text';
    var studio = window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.studio;
    if (studio && studio.titleText) return studio.titleText(other) || '';
    var box = document.getElementById(other === 'headline_text' ? 'lg-section-headline' : 'lg-section-subheadline');
    return box ? box.value : '';
  }
  function offerSectionValues(field) {
    var key = titleKey(field);
    var spans = Object.assign({}, sectionValues().spans);
    // An ID that stands in the other text, or was deleted here and can come back, isn't given to a new value.
    keysIn(otherText(key)).concat(Object.keys(keptValues)).forEach(function (id) { if (!has(spans, id)) spans[id] = null; });
    field.setAttribute('data-dyn-spans', JSON.stringify(spans));
    keysIn(field.value).forEach(function (id) { heldKeys[key].add(id); });
  }
  function holdTitleValues(event) {
    if (!event.target.matches || !event.target.matches('#lg-section-headline, #lg-section-subheadline')) return;
    keysIn(event.target.value).forEach(function (id) { heldKeys[titleKey(event.target)].add(id); });
  }
  function keepTitleValues(event) {
    var field = event.target;
    var strip = field.id === 'lg-section-headline' || field.id === 'lg-section-subheadline';
    if (!strip && !(field.closest && field.closest('[data-insp-entry="part-headline"],[data-insp-entry="part-subheadline"]'))) return;
    if (typeof field.value !== 'string' || state.public_id && !dynSectionReady) return;
    var used = keysIn(field.value);
    var picked = {};
    if (strip && field.hasAttribute('data-dyn-spans')) {
      try { picked = JSON.parse(field.getAttribute('data-dyn-spans')) || {}; }
      catch (_) { valueLoadFailed(field); return; }
      Object.keys(picked).forEach(function (id) { if (!picked[id]) delete picked[id]; });
      field.setAttribute('data-dyn-spans', JSON.stringify(picked));
    }
    if (!strip && !used.some(function (id) { return has(keptValues, id); })) return;
    var group = sectionValues();
    var spans = Object.assign({}, group.spans);
    var changed = false;
    used.forEach(function (id) {
      var value = !has(spans, id) && (keptValues[id] || has(picked, id) && picked[id]);
      if (value) { spans[id] = value; changed = true; }
      delete keptValues[id];
    });
    if (strip) {
      var key = titleKey(field);
      if (!titleShown(key)) {
        var others = keysIn(otherText(key));
        heldKeys[key].forEach(function (id) {
          if (used.indexOf(id) !== -1 || others.indexOf(id) !== -1 || !has(spans, id)) return;
          keptValues[id] = spans[id];
          delete spans[id];
          changed = true;
        });
      }
      heldKeys[key] = new Set(used);
    }
    if (changed) {
      storeSectionValues(group, spans);
      if (view) view.spans = spans;
      buttons.forEach(function (_, box) { box.setAttribute('data-dyn-spans', JSON.stringify(spans)); });
      previewFields();
      refreshCanvas();
    }
  }

`;

// X5 (M5 red line): v2 = the full editor; the classic Studio keeps its bytes (slots.ts v2Script).
// FULL-INT3: the X7 "+ Value" / "Format of a value…" decorator rides v2 only.
function groupScript(key: "vars" | "vars_section", v2: boolean): string {
  const formats = [...FORMAT_DEFS, UNIT_LABEL_FORMAT];
  if (v2) formats.push({ id: "date_month_caps", label: "MAR", for: ["date"] });
  const script = VAR_PICKER_SCRIPT + `
(function () {
  ${v2 ? VALUE_NAME_SCRIPT + VALUE_LOAD_FAILED : ""}var key = ${JSON.stringify(key)};
  var section = key === 'vars_section';
  var formats = ${JSON.stringify(formats)};
  var formatControls = ${JSON.stringify(formatControls)};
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
${v2 ? `    // X7: each answer's own text in the part's answer list (Studio's choice rows, moved into the panel).
    var panelEntry = view.root.closest('[data-insp-entry]');
    var answerTexts = panelEntry ? Array.from(panelEntry.querySelectorAll('input[data-choice-field="label"], input[data-other-field="label"]'))
      .filter(function (field) { return !field.disabled && !field.closest('[hidden]') && (!field.getClientRects || field.getClientRects().length > 0); }) : [];
    return classic.concat(answerTexts, engine.textFields().filter(function (field) {
` : `    return classic.concat(engine.textFields().filter(function (field) {
`}      var id = controlId(field);
      if (!id${v2 ? " || field.hasAttribute('data-live-value')" : ""}) return false;
${v2 ? `      // X7 (C-30): the server marks every text box visitors see (inspector/value-fields.ts). A marked
      // panel uses that classification; an unmarked one keeps the name rules below.
      if (view.root.closest('[data-insp-entry]') && view.root.closest('[data-insp-entry]').querySelector('[data-insp-values]')) {
        return !!field.closest('[data-insp-values="part"]');
      }
` : ``}      var name = id.split('/').pop();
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
${v2 ? `      for (var n = 2, base = id; document.getElementById(id); n++) id = base + '-' + n;
` : ``}      field.setAttribute('id', id);
    }
${v2 ? `    // A plan's copied field already has a picker wired to its own backing input.
    var existing = Array.from(field.parentNode.querySelectorAll('button[data-dyn-var-target]')).find(function (el) {
      return el.getAttribute('data-dyn-var-target') === field.id;
    });
    if (existing) {
      buttons.set(field, existing);
      valueBox(field, existing);
      if (section) existing.addEventListener('click', function () { offerSectionValues(field); });
      return;
    }
` : ''}    var button = document.createElement('button');
    button.setAttribute('type', 'button');
    button.className = 'btn btn-secondary btn-sm';
    button.setAttribute('data-dyn-var-target', field.id);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'lg-dyn-var-picker');
    button.setAttribute('aria-expanded', 'false');
    button.textContent = '+ Variable';
    if (section || name !== null) field.setAttribute('data-l1-variable-field', '');
${v2 ? `    var answerRow = field.closest('[data-choice-row],[data-other-row]');
    var tools = answerRow && answerText(field) && answerRow.querySelector('[data-answer-format]');
    if (tools) tools.appendChild(button);
    else ` : "    "}field.insertAdjacentElement('afterend', button);
    buttons.set(field, button);
${v2 ? `    if (!section && name === null && (field.closest('[data-insp-values]') || answerText(field))) valueBox(field, button);
    else if (section) valueBox(field, button);
    // FULL-U2 (SA-7): the new editor never shows the old Content group the classic strip waited for, so its click
    // was stopped for good. The strip's pair runs the headline part's own "Values from answers" pair instead (one
    // control: that pair saves the value and its span with the section, dyn.vars_section).
    if (section) button.addEventListener('click', function (event) {
      offerSectionValues(field);
    });
` : `    if (section) button.addEventListener('click', function (event) {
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
`}    if (queryQuote) {
      quoteFor(button);
      button.addEventListener('click', function () { quoteFor(button); });
    }
${v2 ? `  }

  // FULL-U2 (SA-7): select the part that shows this strip's text (bind section_headline / section_subheadline) and
  // press its panel's own "+ Value" or "Format of a value…".
  function sectionPanelPair(field, which) {
    var engine = window.__LG_INSPECTOR__;
    var studio = engine && engine.studio;
    if (!studio || typeof studio.select !== 'function' || typeof studio.state !== 'function') return false;
    var sub = field.id === 'lg-section-subheadline';
    var open = studio.state();
    var part = (open && open.content && open.content.components || []).filter(function (node) {
      return node && node.bind === (sub ? 'section_subheadline' : 'section_headline');
    })[0];
    if (!part || !part.question_id) return false;
    function press() {
      var row = document.querySelector('[data-insp-entry="' + (sub ? 'part-subheadline' : 'part-headline') + '"] '
        + '[data-insp-control$="/content/values-from-answers/btns-1"]');
      var target = row && Array.prototype.filter.call(row.querySelectorAll('button'), function (el) {
        var words = el.textContent.trim();
        return !el.disabled && (which === 'format' ? el.hasAttribute('data-l1-format-button') || words === 'Format' || words.indexOf('Format of a value') === 0 : el.hasAttribute('data-l1-value-button') || words === '+ Value');
      })[0];
      if (target) {
        if (which === 'add') target.studioSelection = buttons.get(field) && buttons.get(field).studioSelection;
        target.click();
      }
      return !!target;
    }
    if (studio.selected() !== part) studio.select(part.question_id);
    if (!press()) setTimeout(press, 0);
    return true;
  }

${key === "vars_section" ? SECTION_VALUES : ""}  // X7 (C-30): the new editor names the pair as the catalogue does (fn-values-picker "Values from answers":
  // "+ Value", "Format of a value…") and shows each inserted value as a chip in the box, never as code.
  function valueBox(field, button) {
    valueLabel(button, function () {
      return field.studioFormat ? field.studioFormat() : showFormat(field) || (section && sectionPanelPair(field, 'format'));
    });
    var cover = document.createElement('div');
    cover.setAttribute('data-l1-box-chips', '');
    cover.setAttribute('aria-hidden', 'true');
    cover.className = field.className;
    cover.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden;white-space:' +
      (field.tagName === 'TEXTAREA' ? 'pre-wrap' : 'nowrap') + ';background:var(--c-surface, #fff)';
    // Let the longer of the raw text and the named values size the same box.
    if (field.parentNode.insertBefore && (section || field.closest('[data-insp-entry="part-text"]'))) {
${VALUE_BOX_GRID}
    }
    field.insertAdjacentElement('afterend', cover);
    field.l1Cover = cover;
    // Layers shows the bound title as a read-only reference to this box.
    if (section) field.paintValueReference = function (line) {
      if (!field.value.match(tokenPattern)) return false;
      line.setAttribute('data-l1-box-chips', '');
      appendTokens(document, line, field.value);
      var saved = state.dyn && state.dyn.vars_section;
      nameChips(line, quoteFor(button), function () { return saved && saved.spans; }, true);
      return true;
    };
    function paint() { paintBox(field); }
    field.addEventListener('scroll', function () {
      cover.scrollLeft = field.scrollLeft;
      cover.scrollTop = field.scrollTop;
    });
    field.addEventListener('focus', paint);
    field.addEventListener('blur', paint);
    field.addEventListener('input', paint);
    paint();
  }

  // FULL-W2 (C-30): the pair is named the same on every value picker of the new editor: the headline strip and the
  // pickers the parts' own controls draw (Answer toast messages, Before / after labels, Rating value, plan cards).
  // The picker itself is keyed by data-dyn-var-target, so only the words change.
  // The Studio test DOM has neither insertAdjacentElement nor insertBefore on every node.
  function placeAfter(node, el) {
    if (typeof node.insertAdjacentElement === 'function') { node.insertAdjacentElement('afterend', el); return; }
    var parent = node.parentNode;
    if (!parent) return;
    var next = node.nextSibling;
    if (next && typeof parent.insertBefore === 'function') parent.insertBefore(el, next);
    else parent.appendChild(el);
  }
  function valueLabel(button, format) {
    button.textContent = '+ Value';
    button.setAttribute('aria-label', 'Insert value');
    button.setAttribute('data-l1-value-button', '');
    if (button.l1Format) return;
    // A copied button (a widget redrawing its row from markup) brings a copy of the pair's second button along.
    var copied = button.nextElementSibling;
    if (copied && copied.hasAttribute('data-l1-format-button') && !copied.l1Owner && copied.parentNode) copied.parentNode.removeChild(copied);
    var el = document.createElement('button');
    el.l1Owner = button;
    el.setAttribute('type', 'button');
    el.className = 'btn btn-secondary btn-sm';
    el.setAttribute('data-l1-format-button', '');
    el.textContent = 'Format';
    el.setAttribute('aria-label', 'Format value');
    el.hidden = button.hidden;
    placeAfter(button, el);
    button.l1Format = el;
    mirrorState(button);
    pairStyle();
    el.addEventListener('click', function () { if (!el.disabled && !button.disabled && !format()) button.click(); });
  }

  // FULL-V1 (review A4): the second button is off whenever "+ Value" is (Choice › Action › Message per answer while
  // its row is off) and gives the same reason.
  function mirrorState(button) {
    var format = button.l1Format;
    if (!format) return;
    var off = !!button.disabled;
    if (format.disabled !== off) format.disabled = off;
    var reason = off ? button.getAttribute('title') : null;
    if (reason === null) { if (format.hasAttribute('title')) format.removeAttribute('title'); }
    else if (format.getAttribute('title') !== reason) format.setAttribute('title', reason);
  }

  // FULL-V1 (review A4): an answer's cell in the Choice answers table stacks its children in a column; the pair sits
  // side by side under the answer's box, as it does everywhere else.
  var pairStyled = false;
  function pairStyle() {
    var host = document.head || document.body;
    if (pairStyled || !host) return;
    pairStyled = true;
    var style = document.createElement('style');
    style.setAttribute('data-l1-pair-style', '');
    style.textContent = '.lg-choice-cell:has(> [data-l1-format-button]){flex-direction:row;flex-wrap:wrap;align-items:center;column-gap:4px}'
      + '.lg-choice-cell:has(> [data-l1-format-button]) > :not([data-l1-value-button]):not([data-l1-format-button]){flex:1 1 100%}'
      + '.lg-choice-cell > [data-l1-value-button],.lg-choice-cell > [data-l1-format-button]{flex:0 1 auto;width:auto;max-width:100%;min-width:0;white-space:nowrap}';
    host.appendChild(style);
  }

  // A part's own picker writes the same value tokens: open this part's format row for the token when there is one,
  // otherwise the picker opens (as on a box with no value yet).
  function formatOwnPicker(field) {
    if (field && field.studioFormat) return field.studioFormat();
    var message = field && field.closest('.l2-message-row');
    var format = message && message.querySelector('[data-l2-message-format]');
    if (format) { format.focus(); return true; }
    if (!field || !view || !view.list || view.root.hidden || typeof field.value !== 'string') return false;
    var tokens = field.value.match(tokenPattern) || [];
    var known = tokens.some(function (token) { return view.list.querySelector('[data-l1-span="' + token.slice(4, -2) + '"]'); });
    return known && showFormat(field);
  }

  var ownPickers = [];
  function relabelPickers() {
    Array.prototype.forEach.call(document.querySelectorAll('button[data-dyn-var-target]'), function (button) {
      if (button.l1Format || ownPickers.indexOf(button) !== -1) return;
      var words = button.textContent.trim();
      if (words !== '+ Variable' && !button.hasAttribute('data-l1-value-button') && !button.hasAttribute('data-box-picker')) return;
      valueLabel(button, function () { return formatOwnPicker(document.getElementById(button.getAttribute('data-dyn-var-target'))); });
      ownPickers.push(button);
    });
    // A part's widget can move or hide its picker (Before / after draws its label box afresh): the second button
    // stays beside it.
    ownPickers = ownPickers.filter(function (button) { return button.isConnected !== false; });
    ownPickers.forEach(function (button) {
      var format = button.l1Format;
      if (!format) return;
      if (format.hidden !== button.hidden) format.hidden = button.hidden;
      if (button.parentNode && button.nextElementSibling !== format && typeof button.insertAdjacentElement === 'function') placeAfter(button, format);
    });
    Array.prototype.forEach.call(document.querySelectorAll('button[data-l1-value-button]'), mirrorState);
  }
  var relabelRoot = document.body || document.documentElement;
  if (!section && relabelRoot && typeof MutationObserver === 'function') {
    var relabelQueued = false;
    relabelPickers();
    new MutationObserver(function () {
      if (relabelQueued) return;
      relabelQueued = true;
      Promise.resolve().then(function () { relabelQueued = false; relabelPickers(); });
    }).observe(relabelRoot, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'title'] });
  }

  function paintBox(field) {
    var cover = field.l1Cover;
    if (!cover) return;
    var raw = field.value;
    var shown = !!raw && !!raw.match(tokenPattern) && !field.closest('[hidden]');
    cover.hidden = !shown;
    // While the operator types, the words stay drawn with chips over the box: only the caret shows through.
    field.style.color = shown ? 'transparent' : '';
    field.style.caretColor = shown ? 'var(--c-text, #111)' : '';
    if (cover.l1Box) {
      field.style.height = shown ? '100%' : '';
    } else if (shown) {
      var parent = field.parentNode;
      if (parent && typeof getComputedStyle === 'function' && getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      cover.style.left = field.offsetLeft + 'px';
      cover.style.top = field.offsetTop + 'px';
      cover.style.width = field.offsetWidth + 'px';
      cover.style.height = field.offsetHeight + 'px';
    }
    if (!shown) return;
    cover.textContent = '';
    appendTokens(document, cover, raw);
    if (cover.l1Box) cover.querySelectorAll('[data-l1-chip]').forEach(function (chip) {
      chip.style.cssText += ';box-sizing:border-box;max-width:100%;white-space:normal;overflow-wrap:anywhere';
    });
    cover.scrollLeft = field.scrollLeft;
    cover.scrollTop = field.scrollTop;
    var spans = ${key === "vars_section" ? "state.dyn && state.dyn.vars_section && state.dyn.vars_section.spans" : "view && view.spans"};
    nameChips(cover, quoteFor(buttons.get(field) || field), function () { return spans; });
  }

  function paintBoxes() { buttons.forEach(function (button, field) { paintBox(field); }); }

  // The format rows live in this part's values slot. A part whose catalogue has no "Values from answers"
  // row keeps that slot hidden until the operator asks for the format of a value in one box.
  function showFormat(field) {
    if (!view || !view.list) return false;
    var before = field.value.slice(0, typeof field.selectionEnd === 'number' ? field.selectionEnd : field.value.length);
    var all = field.value.match(tokenPattern) || [];
    var near = before.match(tokenPattern);
    var token = (near && near[near.length - 1]) || all[0];
    if (!token) return false;
    var id = token.slice(4, -2);
    var row = view.list.querySelector('[data-l1-span="' + id + '"]');
    var control = view.root.closest('[data-insp-control]');
    var button = buttons.get(field);
    // A part whose catalogue has no "Values from answers" row keeps its value slot hidden, and the catalogue's
    // own row can sit on another tab: bring the format rows beside the box, and put them back on the next populate.
    var away = control && (control.hasAttribute('data-insp-values-anchor') ||
      control.closest('[data-insp-tab]') !== field.closest('[data-insp-tab]'));
    if (away) {
      if (!control.l1Home) control.l1Home = { parent: control.parentNode, next: control.nextSibling, hidden: control.hidden };
      var after = previews.get(field) || (button && button.l1Format) || field;
      if (after.nextElementSibling !== control) after.insertAdjacentElement('afterend', control);
      control.hidden = false;
    }
    for (var details = view.root.closest('details'); details; details = details.parentNode && details.parentNode.closest && details.parentNode.closest('details')) {
      details.open = true;
    }
    var focus = row && row.querySelector('button:not([disabled]), select');
    if (focus) focus.focus();
    else if (row) row.scrollIntoView && row.scrollIntoView({ block: 'nearest' });
    return !!row;
  }

  function answerText(field) {
    return field.tagName === 'INPUT' && (field.getAttribute('data-choice-field') === 'label' || field.getAttribute('data-other-field') === 'label');
  }

  // Ruling C-9: a section opened under a funnel it is not part of names its values from its own funnels.
  function sectionCatalogue() {
    var id = typeof state !== 'undefined' && state && state.public_id;
    return id ? catalogueAt('/api/admin/leadgen/dyn/variables?section_id=' + encodeURIComponent(id)) : null;
` : ``}  }

  function answerRefsUrl(quote) {
    return '/api/admin/leadgen/dyn/l1/variables?answer_refs=1&quote_id=' + encodeURIComponent(quote);
  }

  function catalogue(quote, ref) {
    var byId = quote && typeof ref === 'string' && ref.indexOf('answer:q_') === 0;
    return catalogueAt(byId ? answerRefsUrl(quote)
      : '/api/admin/leadgen/dyn/variables' + (quote ? '?quote_id=' + encodeURIComponent(quote) : ''));
  }

  // The answer list names every saved answer ref and marks a multi-choice answer.
  // It decides the list formats; when it cannot load, the row keeps the shared item${v2 ? ` and says so` : ""}.
  function answerItem(quote, ref, items) {
    var item = items.get(ref);
    if (!quote || !item || typeof ref !== 'string' || ref.indexOf('answer:') !== 0) return item;
    return catalogueAt(answerRefsUrl(quote)).ready.then(function (answers) {
      var answer = answers.get(ref);
      return answer ? Object.assign({}, item, { multiChoice: item.multiChoice === true || answer.multiChoice === true,
        questionId: answer.questionId || item.questionId, units: answer.units || item.units || null }) : item;
    }, function () { return ${v2 ? `Object.assign({}, item, { answersMissing: item.multiChoice !== true })` : `item`}; });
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
            group.items.forEach(function (item) { items.set(item.id, ${v2 ? "Object.assign({}, item, { label: nameOf(item) })" : "item"}); });
          });
          entry.items = items;
          return items;
        }).catch(function (error) {
          ${v2 ? "" : "catalogues.delete(url);"}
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
      chip.style.cssText = 'display:inline-block;border:1px solid var(--c-border);border-radius:1em;padding:0 .45em;${v2 ? "background:#EFEAFF;color:#5B3FD6" : "background:var(--c-surface);color:var(--c-primary)"}';
      parent.appendChild(chip);
      end = start + token.length;
      return token;
    });
    if (end < raw.length) parent.appendChild(doc.createTextNode(raw.slice(end)));
  }

  // A stored format can carry the operator's words after a colon: "list: y ", "unit_label:lbs=lb".
  function formatId(format) { return typeof format === 'string' ? format.split(':')[0] : ''; }
  function formatWords(format) {
    var at = typeof format === 'string' ? format.indexOf(':') : -1;
    return at < 0 ? '' : format.slice(at + 1);
  }

  function questionUnits(ref, item) {
    var units = item && item.units;
    walkTree(state.content.components, 1, function (node) {
      if (item && item.questionId ? node.question_id === item.questionId : node.question_key === ref.slice(7)) {
        units = node.props && node.props.dyn && node.props.dyn.units || null;
      }
    });
    return units;
  }

  function chipFormat(span, item) {
    var def = formats.find(function (format) { return format.id === (formatId(span.format) || 'as_is'); });
    if (span.format === 'unit_visitor' && span.var.indexOf('answer:') === 0) {
      var units = questionUnits(span.var, item);
      if (units && units.pair === 'kg_lbs') return 'kg or lbs';
      if (units && units.pair === 'cm_ftin') return 'cm or ft + in';
      if (units && units.pair === 'custom' && units.custom && units.custom.a && units.custom.b) {
        return units.custom.a + ' or ' + units.custom.b;
      }
    }
    return def ? def.label : 'Custom (kept)';
  }

  function nameChips(root, quote, spansFor${v2 ? ", namesOnly" : ""}) {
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
${v2 ? `        function showCaption(full, valueName) {
          if (typeof canvasSpans === 'function' && spansFor === canvasSpans) {
            chip.el.title = full;
            chip.el.style.cssText = 'display:inline;font:inherit;padding:0;border:none;background:rgba(37,99,235,.08)';
            if (span.var === 'ready:today' && span.format === 'weekday') {
              var meter = chip.el.cloneNode(false);
              meter.style.cssText += ';position:absolute;visibility:hidden;white-space:nowrap';
              meter.textContent = 'Wednesday';
              chip.el.parentNode.appendChild(meter);
              chip.el.style.display = 'inline-block';
              chip.el.style.width = meter.getBoundingClientRect().width + 'px';
              meter.remove();
            }
            full = valueName || full;
          } else if (namesOnly) full = valueName || full;
          if (chip.el.textContent !== full) chip.el.textContent = full;
        }
        showCaption(caption, name);` : `        if (chip.el.textContent !== caption) chip.el.textContent = caption;`}
${v2 ? `        var own = items && span && typeof span.var === 'string' && !items.get(span.var) && sectionCatalogue();
        if (own) own.ready.then(function (sectionItems) {
          var found = sectionItems.get(span.var);
          if (found && root.l1ChipBinding === binding) showCaption(found.label + ' \\u00b7 ' + chipFormat(span, found), found.label);
        }, function () {});
` : ``}      }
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
${v2 ? `      (anchor.l1Format || anchor).insertAdjacentElement('afterend', line);
` : `      anchor.insertAdjacentElement('afterend', line);
`}      previews.set(field, line);
    }
    line.hidden = false;
    line.textContent = 'Shows as: ';
    appendTokens(document, line, raw);
${v2 ? `    // Words of their own can give way, so the value stays whole on the line (section-view.ts).
    Array.from(line.childNodes || []).forEach(function (node) {
      if (node.nodeType !== 3) return;
      var words = document.createElement('span');
      words.textContent = node.textContent;
      line.replaceChild(words, node);
    });
` : ""}    nameChips(line, quoteFor(anchor), function () { return spans; });
${v2 && key === "vars_section" ? `    // The section strip can be open without a part's format widget.
    var quote = quoteFor(anchor);
    if (quote && spans && (field.value.match(tokenPattern) || []).some(function (token) {
      var span = spans[token.slice(4, -2)];
      return span && typeof span.var === 'string' && span.var.indexOf('answer:') === 0;
    })) {
      catalogueAt(answerRefsUrl(quote)).ready.catch(function () { valueLoadFailed(field); });
    }
` : ""}${v2 ? "\n" : ""}  }

  function previewFields() {
    var saved = section && state.dyn && state.dyn.vars_section;
    var spans = section ? saved && saved.spans : view && view.spans;
    buttons.forEach(function (button, field) {
      var visible = section || view && !view.root.hidden && !button.hidden;
      previewField(field, button, visible && field.value, spans);
    });
${v2 && key === "vars_section" ? "    paintBoxes();\n" : ""}    if (section) document.querySelectorAll('[data-bound-shared-input]').forEach(function (field) {
      var sub = field.getAttribute('data-bound-shared-input') === 'section_subheadline';
      var strip = document.getElementById(sub ? 'lg-section-subheadline' : 'lg-section-headline');
      if (strip) previewField(field, field, strip.value, spans);
    });
  }

  ${key === "vars_section" ? (v2 ? CANVAS_CHIPS.replace("var ref = qid && findRef(qid);", `var ref = null;
    // The inspector temporarily projects the draft onto its part. Read the
    // same record as Layers even when the canvas response arrives later.
    var engine = window.__LG_INSPECTOR__;
    if (qid && engine && engine.draftInPlace) {
      engine.draftInPlace(function () { ref = findRef(qid); }, true, true);
    } else if (qid) ref = findRef(qid);`) : CANVAS_CHIPS) + (v2 ? CANVAS_TITLE + PREVIEW_CHIPS : "") : ""}

  // The unit names a visitor can choose come from the quote's Variables catalogue.
  var unitCatalogues = new Map();
  function unitCatalogue(quote) {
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
    return unitCatalogues.get(url);
  }
  function unitNames(quote, ref) {
    return unitCatalogue(quote).then(function (data) {
      var item = (data.ready || []).find(function (entry) { return entry.id === ref; });
      return item && Array.isArray(item.choices) ? item.choices.map(function (choice) { return String(choice.value); }) : [];
    });
  }
  function calculationUnits(quote, ref) {
    return unitCatalogue(quote).then(function (data) {
      var calc = data.settings.calcs.find(function (entry) { return 'calc:' + entry.id === ref; });
      if (!calc || !calc.unit_from) return null;
      return catalogueAt(answerRefsUrl(quote)).ready.then(function (answers) {
        return questionUnits(calc.unit_from, answers.get(calc.unit_from));
      });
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
    input.defaultValue = input.value;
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
    var spellings = new Map();
    units.forEach(function (input) {
      if (input.value === input.defaultValue) return;
      var name = input.getAttribute('data-l1-unit');
      var spelled = input.value.replace(/[\/=]/g, '').trim();
      if (!/[\/=]/.test(name)) spellings.set(name, spelled && spelled !== name ? name + '=' + spelled : '');
    });
    // A unit may have left the quote since this spelling was saved.
    var pairs = [];
    var previous = box.getAttribute('data-l1-words');
    if (previous) previous.split('/').forEach(function (pair) {
      var name = pair.slice(0, pair.indexOf('='));
      if (!spellings.has(name)) pairs.push(pair);
      else {
        if (spellings.get(name)) pairs.push(spellings.get(name));
        spellings.set(name, '');
      }
    });
    spellings.forEach(function (pair) { if (pair) pairs.push(pair); });
    return pairs.length ? id + ':' + pairs.join('/') : id;
  }

  // Each catalogue combination names one visitor format. The exact-format
  // select still owns list joiners, unit spellings and the other named formats.
  function combination(id, show, unit, letters) {
    return { id: id, 'Show it as': show, Unit: unit || 'None', Letters: letters || 'As answered' };
  }
  var chipFormats = [
    combination('as_is', 'As answered'), combination('whole', 'Number'),
    combination('unit_visitor', 'Number', 'In the visitor’s unit'), combination('date_md_long', 'Date'),
    combination('words', 'Words'), combination('text_lower', 'As answered', 'None', 'lower case'),
    combination('text_capitalised', 'As answered', 'None', 'Capitalised'),
    combination('text_caps', 'As answered', 'None', 'CAPITALS')
  ];
  var formatAxes = ['Show it as', 'Unit', 'Letters'];
  var roundIds = { 'Don’t round': '', 'Whole': 'whole', '1 decimal': 'dec1', '2 decimals': 'dec2' };
  var unitFormats = ['kg_lbs', 'lbs_kg', 'cm_in', 'cm_ftin', 'unit_visitor'];

  // formats.ts:108–150. Currency and compact notation can have variable
  // precision. The visitor unit without a unit source displays the raw number.
  function implicitRound(id, units) {
    if (id === 'unit_visitor') return units === undefined ? null : units ? 'whole' : '';
    if (id === 'dec1' || id === 'dec2') return id;
    if (unitFormats.indexOf(id) !== -1 ||
        ['whole', 'two_digits', 'percent', 'thousands', 'money_whole', 'mmss', 'hmmss', 'minutes'].indexOf(id) !== -1) return 'whole';
    if (id === 'money' || id === 'compact') return null;
    return '';
  }

  function chipGroup(row, control, choose) {
    var field = document.createElement('div');
    field.className = 'form-group';
    var caption = document.createElement('span');
    caption.className = 'form-label';
    caption.textContent = control.label;
    field.appendChild(caption);
    var group = document.createElement('div');
    group.className = 'studio-segmented lg-insp-chips';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', control.label);
    field.appendChild(group);
    row.appendChild(field);
    function button(label) {
      var el = document.createElement('button');
      el.setAttribute('type', 'button');
      el.textContent = label;
      el.addEventListener('click', function () { if (!el.disabled) choose(label); });
      group.appendChild(el);
      return el;
    }
    var buttons = control.options.map(button);
    var custom;
    var note;
    return function (selected, unavailable, hint) {
      if (hint && !note) {
        note = document.createElement('small');
        note.className = 'form-help';
        field.appendChild(note);
      }
      if (note) { note.hidden = !hint; note.textContent = hint || ''; }
      if (selected === 'Custom (kept)' && !custom) {
        custom = button(selected);
        custom.disabled = true;
        custom.className = 'active';
        custom.setAttribute('aria-pressed', 'true');
      } else if (selected !== 'Custom (kept)' && custom) {
        group.removeChild(custom);
        custom = null;
      }
      buttons.forEach(function (el) {
        var reason = unavailable(el.textContent);
        el.disabled = !!reason;
        if (reason) el.setAttribute('title', reason);
        else el.removeAttribute('title');
        var pressed = el.textContent === selected;
        el.setAttribute('aria-pressed', String(pressed));
        el.className = pressed ? 'active' : '';
      });
    };
  }

  function fallbackField(row, control, span) {
    var field = document.createElement('label');
    field.className = 'form-label';
    field.textContent = control.label;
    var input = document.createElement('input');
    input.setAttribute('type', 'text');
    input.className = 'form-input';
    input.setAttribute('aria-label', control.label);
    input.setAttribute('placeholder', control.placeholder);
    var kept = span.fallback;
    input.value = kept === undefined ? '' : kept;
    var initial = input.value;
    field.appendChild(input);
    row.appendChild(field);
    var error = document.createElement('span');
    error.className = 'form-help';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    row.appendChild(error);
    function read() {
      var value = input.value.trim();
      // vars-option.ts:68–74 counts Unicode code points after trimming.
      var invalid = input.value !== initial && (Array.from(value).length > 60 || value.indexOf('{{') !== -1);
      error.hidden = !invalid;
      if (invalid) {
        error.textContent = 'Use 1 to 60 characters of plain text without "{{".';
        input.setAttribute('aria-invalid', 'true');
      } else {
        input.removeAttribute('aria-invalid');
        kept = input.value === initial ? span.fallback : value || undefined;
      }
      return kept;
    }
    function edited(event) {
      read();
      if (!error.hidden) event.stopPropagation();
    }
    input.addEventListener('input', edited);
    input.addEventListener('change', edited);
    return read;
  }

  function fillRow(row, span, item, quote) {
    var label = item ? item.label : ${v2 ? "'Value'" : "span.var"};
    var current = formatId(span.format);
    var select = document.createElement('select');
    select.setAttribute('aria-label', 'Format for ' + label);
    // A multi-choice answer holds a list of picks, so the list formats apply to it.
    var types = item ? [item.valueType].concat(item.multiChoice === true ? ['choice'] : []) : [];
    var offered = new Set();
    formats.forEach(function (def) {${v2 ? `
      if (!item && def.id === 'date_month_caps') return;` : ""}
      if (item && def.id !== 'as_is' && !def.for.some(function (type) { return types.indexOf(type) !== -1; })) return;
      // Only the unit a visitor chose has unit names to spell.
      if (def.id === 'unit_label' && span.var.indexOf('ready:unitlabel_') !== 0 && current !== def.id) return;
      offered.add(def.id);
      var option = document.createElement('option');
      option.value = def.id === 'as_is' ? '' : def.id;
      option.textContent = def.label;
      select.appendChild(option);
      if (def.id === current) select.value = option.value;
    });
    if (span.format !== undefined && span.format !== '' && !offered.has(current)) {
      var custom = document.createElement('option');
      custom.value = current || 'custom-kept';
      custom.textContent = 'Custom (kept)';
      custom.disabled = true;
      select.appendChild(custom);
      select.value = custom.value;
    }
    var initial = select.value;
    row.textContent = label;
    var choices = chipFormats.filter(function (choice) { return offered.has(choice.id); });
    var round = span.round;
    var units;
    var calcRequested = false;
    function unitSource() {
      if (span.var.indexOf('answer:') === 0) return questionUnits(span.var, item);
      if (span.var.indexOf('calc:') !== 0) return null;
      if (quote && !calcRequested) {
        calcRequested = true;
        calculationUnits(quote, span.var).then(function (source) { units = source; paint(); }, function () {});
      }
      return units;
    }
    function matching(axis, label) {
      var id = select.value || 'as_is';
      var active = choices.find(function (choice) { return choice.id === id; });
      if (!active && axis !== 'Show it as') return;
      var base = active || chipFormats[0];
      return choices.find(function (choice) {
        return formatAxes.every(function (key) { return choice[key] === (key === axis ? label : base[key]); });
      });
    }
    var groups = {};
    var readFallback;${v2 ? " var fallback;" : ""}
    formatControls.forEach(function (control) {
      var axis = control.label;
      if (!control.options) { ${v2 ? "fallback = control;" : "readFallback = fallbackField(row, control, span);"} return; }
      if (axis === 'Round to' && !offered.has('whole')) return;
      groups[axis] = chipGroup(row, control, function (label) {
        if (axis === 'Round to') {
          var picked = roundIds[label] || undefined;
          if (round === picked) return;
          round = picked;
          paint();
          row.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          var choice = matching(axis, label);
          var id = choice.id === 'as_is' ? '' : choice.id;
          if (id === select.value) return;
          select.value = id;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    });
    function paint() {
      var id = select.value || 'as_is';
      var active = choices.find(function (choice) { return choice.id === id; });
      formatAxes.forEach(function (axis) {
        groups[axis](active ? active[axis] : axis === 'Show it as' ? 'Custom (kept)' : null, function (label) {
          if (matching(axis, label)) return '';
          return label === 'From the question' ? 'Requires a format for the question’s base unit.'
            : 'Unavailable with these format choices.';
        });
      });
      if (!groups['Round to']) return;
      var implicit = implicitRound(id, id === 'unit_visitor' ? unitSource() : null);
      var label = Object.keys(roundIds).find(function (name) {
        return round === undefined ? roundIds[name] === implicit : roundIds[name] && roundIds[name] === round;
      });
      var hint = round === undefined && implicit === null
        ? (id === 'unit_visitor' ? 'The default depends on the source question’s unit.' : 'This format sets its own precision.') : '';
      if (round !== undefined && label && unitFormats.indexOf(id) === -1) {
        hint = 'This format sets its own precision. The saved rounding applies to unit formats.';
      }
      groups['Round to'](label || (round === undefined ? null : 'Custom (kept)'), function (name) {
        return name === 'Don’t round' && implicit !== '' ? 'This format can round when no precision is set.' : '';
      }, hint);
    }
    // Keep the classic Studio select available in place. The catalogue widget
    // puts the exact formats under a disclosure after its five controls.
    var exact = row;
    if (view.widgetControl) {
      exact = document.createElement('details');
      var summary = document.createElement('summary');
      summary.textContent = 'More formats';
      exact.appendChild(summary);
      row.appendChild(exact);
    }
${v2 ? `    // Keep the select as the format store, including the choices set by the buttons.
    if (fallback) readFallback = fallbackField(row, Object.assign({}, fallback, { label: 'If empty, show' }), span);
    Array.from(select.options).forEach(function (option) {
      if (choices.some(function (choice) { return choice.id === (option.value || 'as_is'); })) {
        option.hidden = true;
        option.textContent = 'Use buttons above';
      }
    });
` : ""}    exact.appendChild(select);
    var box = document.createElement('span');
    exact.appendChild(box);
    function formatChanged() {
      fillWords(box, select, span, quote);
      paint();
    }
    formatChanged();
    select.addEventListener('change', formatChanged);
    select.addEventListener('input', formatChanged);
    var collected = { format: span.format, round: span.round, fallback: span.fallback };
    row.l1Collect = function (saved) {
      var wordsEdited = Array.from(box.querySelectorAll('input')).some(function (el) { return el.value !== el.defaultValue; });
      var format = select.value === initial && !wordsEdited ? span.format : rowFormat(row, select) || undefined;
      var next = { format: format, round: round, fallback: readFallback() };
      var changed = Object.keys(next).filter(function (name) { return next[name] !== collected[name]; });
      if (!changed.length) return saved;
      collected = next;
      changed.forEach(function (name) {
        if (next[name] === undefined) delete saved[name];
        else saved[name] = next[name];
      });
      // Restoring a cleared field also restores its key position. The inspector
      // compares JSON bytes when deciding whether the operator changed the part.
      var ordered = Object.create(null);
      Object.keys(span).forEach(function (name) {
        if (Object.prototype.hasOwnProperty.call(saved, name)) ordered[name] = saved[name];
      });
      return Object.assign(ordered, saved);
    };
  }

  function render() {
    previewFields();
${v2 ? `    paintBoxes();
` : ``}    if (refreshCanvas) refreshCanvas();
    var list = view.list;
    list.textContent = '';
    var first = buttons.get(view.fields[0]) || list;
${v2 ? `    quoteFor(first);` : `    if (!quoteFor(first)) {
      var note = document.createElement('p');
      note.textContent = 'Pick a quote above to see variable names';
      list.appendChild(note);
    }`}
    Object.keys(view.spans).forEach(function (id) {
      var token = '{{v:' + id + '}}';
      var field = view.fields.find(function (el) { return el.value.indexOf(token) !== -1; });
      if (!field) return;
      var span = view.spans[id];
      var row = document.createElement('div');
      row.setAttribute('data-l1-span', id);
      list.appendChild(row);
      var quote = quoteFor(buttons.get(field));
      ${v2 ? "" : "if (!quote) { fillRow(row, span); return; }"}
      catalogue(quote, span.var).ready.then(function (items) {
${v2 ? `        var own = !items.has(span.var) && sectionCatalogue();
        if (own) return own.ready.then(function (local) { return answerItem(quote, span.var, local); });
` : ""}        return answerItem(quote, span.var, items);
      }).then(function (item) {
${v2 ? `        if (row.parentNode !== list) return;
        fillRow(row, span, item, quote);
        if (!item || !item.answersMissing) return;
        valueLoadFailed(field);` : `        if (row.parentNode === list) fillRow(row, span, item, quote);`}
      }, function () {
        if (row.parentNode === list) ${v2 ? "{ valueLoadFailed(field); fillRow(row, span, undefined, quote); }" : "fillRow(row, span, undefined, quote);"}
      });
    });
  }

  function writeSpans() {
    var json = JSON.stringify(view.spans);
    buttons.forEach(function (button, field) {
      if (field.getAttribute('data-dyn-spans') !== json) field.setAttribute('data-dyn-spans', json);
    });
  }

  function syncSpans() {
    var spans = Object.assign(Object.create(null), view.spans);
    buttons.forEach(function (button, field) {
${v2 ? `      try { Object.assign(spans, JSON.parse(field.getAttribute('data-dyn-spans'))); }
      catch (_) { valueLoadFailed(field); }` : `      Object.assign(spans, JSON.parse(field.getAttribute('data-dyn-spans')));`}
    });
    // A picker insertion adds a new key without a format. Set the timer
    // default here so the saved span and visitor use the same selection.
    Object.keys(spans).forEach(function (id) {
      var span = spans[id];
      if (!Object.prototype.hasOwnProperty.call(view.spans, id) && span && !span.format &&
          typeof span.var === 'string' && span.var.indexOf('timer:') === 0) {
        spans[id] = Object.assign({}, span, { format: 'mmss' });
      }
    });
    view.list.querySelectorAll('[data-l1-span]').forEach(function (row) {
      var id = row.getAttribute('data-l1-span');
      if (row.l1Collect && spans[id]) spans[id] = row.l1Collect(spans[id]);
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
${v2 ? `    var text = section ? view.fields.map(function (field) { return field.value; }) : node;
` : `    var text = section ? view.fields.map(function (field) { return field.value; }) : owner;
`}    var spans = Object.create(null);
    Object.keys(view.spans).forEach(function (id) {
      if (usesToken(text, '{{v:' + id + '}}')) {
        if (view.unreferenced) view.unreferenced.delete(id);
        spans[id] = view.spans[id];
      } else if (view.unreferenced && view.unreferenced.has(id)) spans[id] = view.spans[id];
    });
    var saved = owner.dyn && owner.dyn[key];
    if (saved && JSON.stringify(saved.spans) === JSON.stringify(spans)) return;
    if (Object.keys(spans).length) {
      if (!owner.dyn) owner.dyn = {};
      if (saved) saved.spans = spans;
      else owner.dyn[key] = { spans: spans };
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
${v2 ? `      if (button.l1Format && button.l1Format.hidden !== hide) button.l1Format.hidden = hide;
` : ``}    });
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
${v2 ? `    var home = root.closest('[data-insp-control]');
    if (home && home.l1Home) {
      home.l1Home.parent.insertBefore(home, home.l1Home.next);
      home.hidden = home.l1Home.hidden;
      home.l1Home = null;
    }
` : ``}    var visible = fields();
    // Keep spans that already lacked a token when the operator opened this
    // editor. The classic Studio also calls the hidden group for its own cleanup.
    if (!root.hidden || view.widgetControl) {
${v2 ? `      var initialText = section ? visible.map(function (el) { return el.value; }) : node;
` : `      var initialText = section ? visible.map(function (el) { return el.value; }) : owner;
`}      view.unreferenced = new Set(Object.keys(view.spans).filter(function (id) {
        return !usesToken(initialText, '{{v:' + id + '}}');
      }));
    }
    bindFields(visible);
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
${v2 ? `      if (view.widgetControl && (target.hasAttribute('data-insp-input') || answerText(target))) {
` : `      if (view.widgetControl && target.hasAttribute('data-insp-input')) {
`}        // The engine has touched the text binding. When tokens change, collect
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
${v2 && key === "vars_section" ? `  // Before the lines under the boxes are drawn, and before anything reads what waits for Save.
  document.addEventListener('focusin', holdTitleValues);
  document.addEventListener('input', keepTitleValues);
` : ""}  document.addEventListener('input', edited);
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
    observer.observe(inspector, { subtree: true, attributes: true, ${v2 ? "childList: true, attributeFilter: ['hidden', 'open']" : "attributeFilter: ['hidden']"} });
    // Tabs and disclosures can reveal a field without populating another part.
    var panel = document.querySelector('[data-insp-root]');
    if (panel) observer.observe(panel, {
      subtree: true, attributes: true, ${v2 ? 'childList: true, ' : ''}attributeFilter: ['hidden', 'open', 'disabled', 'readonly', 'inert']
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
    tab: "content", title: "Variables in this part", html, script: groupScript("vars", false), v2Script: groupScript("vars", true),
  });
  registerDynInspectorGroup({
    lane: "l1", key: "vars_section", target: { kind: "section" },
    tab: "content", title: "Variables in the headline",
    // Free-text Studio fields have a full sentence preview alongside the picker.
    html: () => '<style>[data-l1-variable-field] + [aria-label="Inserted variables"]{display:none}</style>' + html(),
    script: groupScript("vars_section", false), v2Script: groupScript("vars_section", true),
  });
}
