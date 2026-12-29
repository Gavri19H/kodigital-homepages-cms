import { contentField, exactSize, localColour, localWeight, pixels } from "./fields";
import { std } from "../../engine";
import type { Binding, ControlId, InspectorWidgetDef } from "../../types";
import { beforeAfter, columnSettings, imageKey, imageField, imageAlt, imageCorners, mediaPicker, leftPicture, rightPicture, compareTextFields, compareTextControls, compareChips } from "./shared";
import { VALUE_NAME_SCRIPT } from "../../../dynamic/value-names";
import { ANSWER_LIST_NOTE } from "../../../dynamic/answer-list-note";
import { mechanismRows } from "../pending/mechanisms";

import { valueCanvasScript } from "../../../../../public/leadgen/dynamic/r6-p06/preview-values";
import { FORMAT_DEFS, UNIT_LABEL_FORMAT } from "../../../../../public/leadgen/dynamic/l1/formats";

export const entry = "part-beforeafter";

// Insertions use the normal text editor. The format control owns the span map on the same record as that text.
export function answerValueBindings(id: string, owner: "part" | "section", path: string): Record<ControlId, Binding> {
  const buttons = id + "/content/values-from-answers/btns-1";
  const formats = id + "/content/values-from-answers/values-used";
  if (path === "props.dyn.vars") return {
    [buttons]: { kind: "widget", owner, widget: "r6-p06-2", covers: [buttons], owns: [], config: { mode: "answer-buttons" } },
    [formats]: { kind: "widget", owner, widget: "values", covers: [formats], owns: [path] },
  };
  return {
    [formats]: { kind: "widget", owner, widget: "r6-p06-2", covers: [formats, buttons], owns: [path],
      config: { mode: owner === "section" ? "section-values" : "comparison-values", path } },
  };
}

export const bindings: Record<ControlId, Binding> = {
  ...columnSettings(entry),
  ...std(beforeAfter),
  [entry + "/style/exact-height"]: contentField("30", pixels(1, 2000)),
  [entry + "/style/label-size"]: contentField("31", exactSize),
  [entry + "/style/label-weight"]: contentField("32", localWeight),
  [entry + "/style/caption-size"]: contentField("33", exactSize),
  [entry + "/style/caption-weight"]: contentField("34", localWeight),
  [entry + "/style/overlay-colour"]: contentField("35", localColour),
  [entry + "/style/chip-position"]: contentField("36", {
    absentOption: "Each side", valueMap: [{ option: "Bottom row", stored: "bottom" }],
  }),
  ...answerValueBindings(entry, "part", "props.dyn.compare.spans"),
  [entry + "/content/rows-under-the-pictures"]: {
    kind: "widget", owner: "part", widget: "r6-p06-2", config: { mode: "comparison-rows" },
    covers: [entry + "/content/rows-under-the-pictures"],
    owns: ["props.dyn.compare.rows_under_pictures", "props.dyn.compare.spans"],
  },
  [leftPicture]: mediaPicker("props.logoMediaId", [leftPicture]),
  // dynamic/l3/options.ts:338–342 requires the right picture's storage key.
  [rightPicture]: mediaPicker("props.dyn.compare.right", [rightPicture]),
  // text-image.ts:378–440 reconciles the four text fields with the shared spans checked by dynamic/l3/options.ts:343–364.
  [compareTextControls[0]!]: {
    kind: "widget", owner: "part", widget: "dyn-group", config: { groupKey: "compare" }, covers: compareTextControls,
    owns: [...compareTextFields.map(field => "props.dyn.compare." + field), "props.dyn.compare.spans"],
  },
  [beforeAfter + "/content/left-chips-up-to-3"]: compareChips("left"),
  [beforeAfter + "/content/right-chips-up-to-3"]: compareChips("right"),
  [beforeAfter + "/content/descriptions-for-screen-readers"]: imageAlt,
  [beforeAfter + "/style/look"]: {
    ...imageKey("K6a-13"), absentOption: "Drag handle",
    valueMap: [{ option: "Drag handle", stored: "slider" }, { option: "Side by side", stored: "side_by_side" }],
  },
  // dynamic/l3/options.ts:359,364–366 checks the switch and the integer percentage.
  [beforeAfter + "/style/handle-starts-at"]: imageField("props.dyn.compare.start", {
    absentOption: "50", number: { min: 5, max: 95, step: 1 },
  }),
  [beforeAfter + "/style/dark-shade-behind-the-text"]: imageField("props.dyn.compare.gradient"),
  [beforeAfter + "/style/shape"]: {
    ...imageKey("K6a-10"), valueMap: [
      { option: "Square", stored: "square" }, { option: "4:3", stored: "4_3" }, { option: "Tall 3:4", stored: "tall_3_4" },
    ],
  },
  [beforeAfter + "/style/corners"]: imageCorners,
  // ui-section-studio.ts:11227–11237 stores the part's width preset separately from its width within a row.
  [beforeAfter + "/style/width"]: imageField("design_overrides.size.width", {
    valueMap: [{ option: "Medium", stored: "m" }, { option: "Large", stored: "l" }, { option: "Full", stored: "full" }],
  }),
  [beforeAfter + "/style/handle-colour"]: { ...imageKey("K6a-11"), colour: "theme-role" },
  [beforeAfter + "/animation/handle-hint"]: {
    ...imageKey("K6a-12"), absentOption: "None", valueMap: [
      { option: "None", stored: "none" }, { option: "Slides once to show it moves", stored: "slides_once_show_moves" },
      { option: "Wiggles until first touch", stored: "wiggles_until_first_touch" },
    ],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");

// This script runs in the inspector island. The picker attached to data-dyn-var-target supplies the
// placement-aware catalogue, visitor sample, caret insertion and collision-free token allocation.
export function makeP06ValuesWidget(tableScript: string, legalScript: string): InspectorWidgetDef {
  const formats = [...FORMAT_DEFS, UNIT_LABEL_FORMAT];
  return {
    id: "r6-p06-2", lane: "4", owns: [],
    source: { kind: "script", html: () => "", script: String.raw`
  ${VALUE_NAME_SCRIPT}
  var formats = ${JSON.stringify(formats)};
  var catalogues = new Map();
  var nextId = 0;

  function element(parent, tag, label, text) {
    var el = document.createElement(tag);
    if (label) el.setAttribute('aria-label', label);
    if (text !== undefined) el.textContent = text;
    if (tag === 'button') {
      el.setAttribute('type', 'button');
      el.className = 'btn btn-sm btn-outline';
    } else if (tag === 'input' || tag === 'textarea') el.className = 'form-input';
    else if (tag === 'select') el.className = 'form-select';
    parent.appendChild(el);
    return el;
  }
  function option(select, value, caption) {
    var el = element(select, 'option', null, caption);
    el.value = value;
    return el;
  }
  function entryRow(panel, name) {
    return panel.querySelector('[data-insp-control="' + panel.getAttribute('data-insp-entry') + '/' + name + '"]');
  }
  function panelOf(slot) { return slot.closest('[data-insp-entry]'); }
  function textOf(panel) {
    var entry = panel.getAttribute('data-insp-entry');
    var key = entry === 'part-beforeafter' ? 'left-label' : entry === 'part-headline' ? 'headline' :
      entry === 'part-subheadline' ? 'subheadline' : 'text';
    var row = entryRow(panel, 'content/' + key);
    return row && row.querySelector('[data-compare-text], [data-insp-input]');
  }
  function visitPanel(slot, event, fn) {
    if (!slot.p06Events[event]) {
      panelOf(slot).addEventListener(event, function (e) {
        if (slot.p06Events[event] && !panelOf(slot).hidden) slot.p06Events[event](e.target);
      });
    }
    slot.p06Events[event] = fn;
  }
  function picked(field) { return JSON.parse(field.getAttribute('data-dyn-spans') || '{}'); }
  function putSpans(field, spans) {
    if (field) field.setAttribute('data-dyn-spans', JSON.stringify(spans || {}));
  }
  function hasToken(text, key) { return typeof text === 'string' && text.indexOf('{{v:' + key + '}}') !== -1; }
  function usedSpans(spans, text) {
    return Object.fromEntries(Object.entries(spans).filter(function (pair) { return hasToken(text, pair[0]); }));
  }
  function picker(button, field, ctx) {
    if (!field) { button.removeAttribute('data-dyn-var-target'); return; }
    if (!field.id) field.setAttribute('id', 'lg-p06-answer-' + (++nextId));
    button.setAttribute('data-dyn-var-target', field.id);
    if (ctx.quoteId) button.setAttribute('data-quote-id', String(ctx.quoteId));
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'lg-dyn-var-picker');
  }
  function buttonPair(parent, target, ctx, focusFormat) {
    var add = element(parent, 'button', null, '+ Value');
    var format = element(parent, 'button', null, 'Format of a value…');
    add.addEventListener('click', function () { picker(add, target(), ctx); });
    format.addEventListener('click', function () { if (!focusFormat()) add.click(); });
    return add;
  }
  function focusFormat(root, field) {
    var current = field && field.value && typeof field.selectionStart === 'number' &&
      field.value.slice(0, field.selectionStart).match(/\{\{v:([a-z0-9_]+)\}\}(?![\s\S]*\{\{v:)/);
    var el = current && root.querySelector('[data-p06-format="' + current[1] + '"], [data-l1-span="' + current[1] + '"] select');
    if (!el) el = root.querySelector('[data-p06-format], [data-l1-span] select');
    if (!el) return false;
    var details = el.closest('details');
    while (details) {
      details.open = true;
      details = details.parentNode && details.parentNode.closest && details.parentNode.closest('details');
    }
    el.focus();
    return true;
  }
  function answerButtons(slot, ctx) {
    var panel = panelOf(slot);
    buttonPair(slot, function () { return textOf(panel); }, ctx, function () {
      var row = entryRow(panel, 'content/values-from-answers/values-used');
      return row && focusFormat(row, textOf(panel));
    });
  }

  // Fetch labels and types with the same section and part boundary as the real picker's request.
  function catalogue(ctx) {
    var api = inspector.studio;
    var state = api && api.state();
    var node = api && api.selected();
    var params = new URLSearchParams();
    var frame = document.querySelector('[data-frame-pick-quote]');
    var quoteId = frame && frame.value || ctx.quoteId;
    if (quoteId) params.set('quote_id', String(quoteId));
    if (state && state.public_id) {
      params.set('section_id', state.public_id);
      params.set('before', node && node.question_id || '');
    }
    var url = '/api/admin/leadgen/dyn/variables?' + params.toString();
    if (!catalogues.has(url)) {
      catalogues.set(url, fetch(url).then(function (reply) {
        if (!reply.ok) throw new Error('Could not load value names.');
        return reply.json();
      }).then(function (data) {
        var items = new Map();
        data.groups.forEach(function (group) {
          group.items.forEach(function (item) { items.set(item.id, item); });
        });
        // Only the quote's answer list marks a multi-choice answer.
        if (!quoteId || !Array.from(items.keys()).some(function (id) { return id.indexOf('answer:') === 0; })) return items;
        return fetch('/api/admin/leadgen/dyn/l1/variables?answer_refs=1&quote_id=' + encodeURIComponent(quoteId)).then(function (reply) {
          if (!reply.ok) throw new Error('Could not load the answer list.');
          return reply.json();
        }).then(function (refs) {
          refs.groups.forEach(function (group) {
            group.items.forEach(function (answer) {
              var item = items.get(answer.id);
              if (item && answer.multiChoice === true) items.set(answer.id, Object.assign({}, item, { multiChoice: true }));
            });
          });
        }).catch(function () { catalogues.delete(url); items.answersMissing = true; }).then(function () { return items; });
      }).catch(function () { catalogues.delete(url); return new Map(); }));
    }
    return catalogues.get(url);
  }
  function formatList(root, spans, ctx, onFormat) {
    root.textContent = '';
    Object.keys(spans).forEach(function (key) {
      var span = spans[key];
      var row = element(root, 'div');
      var label = element(row, 'label', null, span.var);
      var select = element(row, 'select', 'Format for ' + span.var);
      select.setAttribute('id', 'lg-p06-format-' + (++nextId));
      label.setAttribute('for', select.id);
      select.setAttribute('data-p06-format', key);
      var initial = span.format || '';
      var current = initial.split(':')[0];
      var words = element(row, 'input', 'Format words');
      words.setAttribute('type', 'text');
      var delimiter = initial.indexOf(':');
      words.value = delimiter < 0 ? '' : initial.slice(delimiter + 1);
      function extra() {
        words.hidden = ['list', 'list_each', 'unit_label'].indexOf(select.value) === -1;
        words.setAttribute('aria-label', select.value === 'unit_label' ? 'Unit spellings' : 'Joining word');
        words.maxLength = select.value === 'unit_label' ? 64 : 20;
      }
      function fill(item) {
        var chosen = select.childNodes.length ? select.value : current;
        select.textContent = '';
        formats.forEach(function (def) {
          if (def.id !== chosen && def.id !== 'as_is') {
            if (item && def.for.indexOf(item.valueType) === -1 && !(item.multiChoice && def.for.indexOf('choice') !== -1)) return;
            if (def.id === 'unit_label' && span.var.indexOf('ready:unitlabel_') !== 0) return;
          }
          option(select, def.id === 'as_is' ? '' : def.id, def.label);
        });
        if (chosen === 'as_is') chosen = '';
        if (chosen && !Array.from(select.querySelectorAll('option')).some(function (opt) { return opt.value === chosen; })) {
          option(select, chosen, 'Custom (kept)');
        }
        select.value = chosen;
        if (item) {
          var caption = ctx.config.mode === 'section-values' ? nameOf(item) : item.label;
          label.textContent = caption;
          select.setAttribute('aria-label', 'Format for ' + caption);
        }
        extra();
      }
      function edit() {
        extra();
        var value = select.value;
        if (!words.hidden && words.value) value += ':' + words.value;
        onFormat(key, value || (span.format === 'as_is' || span.format === '' ? span.format : undefined));
      }
      fill();
      if (typeof fetch === 'function' && typeof URLSearchParams !== 'undefined') {
        catalogue(ctx).then(function (items) { 
          if (row.parentNode !== root) return;
          fill(items.get(span.var));
          if (!items.answersMissing || span.var.indexOf('answer:') !== 0) return;
          var note = element(row, 'p', null, '${ANSWER_LIST_NOTE}');
          note.className = 'form-help';
          note.setAttribute('role', 'status');
        });
      }
      select.addEventListener('change', edit);
      words.addEventListener('input', edit);
    });
  }
  function valueControls(record, slot, ctx, section) {
    var panel = panelOf(slot);
    var path = ctx.config.path;
    var textKey = panel.getAttribute('data-insp-entry') === 'part-subheadline' ? 'subheadline_text' : 'headline_text';
    var otherKey = textKey === 'headline_text' ? 'subheadline_text' : 'headline_text';
    var group = readPath(record, path);
    var initial = (section ? group && group.spans : group) || {};
    var spans = Object.assign(Object.create(null), initial);
    var previousText = record[textKey] || '';
    var removed = new Set();
    var formatChanges = new Map();
    var additions = new Map();
    var focus = null;
    var list = element(slot, 'div');
    var buttonsRow = entryRow(panel, 'content/values-from-answers/btns-1');
    var buttons = buttonsRow.querySelector('.lg-insp-buttons') || element(buttonsRow, 'div');
    buttons.className = 'lg-insp-buttons';
    buttons.textContent = '';
    function target() { return focus && focus.closest('[data-insp-entry]') === panel ? focus : textOf(panel); }
    function refresh(text) {
      formatList(list, section ? usedSpans(spans, text) : spans, ctx, function (key, format) {
        formatChanges.set(key, format);
        spans[key] = Object.assign({}, spans[key]);
        if (format === undefined) delete spans[key].format;
        else spans[key].format = format;
        if (section) putSpans(target(), spans);
        inspector.onInput(ctx.controlId);
      });
    }
    function currentComparisonSpans() {
      var session = inputSessions[ctx.controlId];
      return session && readPath(draftRecord(session), path) || {};
    }
    function isChip(field) {
      var control = field.tagName === 'INPUT' && field.closest('[data-insp-control]');
      if (!control) return false;
      var id = control.getAttribute('data-insp-control');
      return id === 'part-beforeafter/content/left-chips-up-to-3' || id === 'part-beforeafter/content/right-chips-up-to-3';
    }
    function comparisonText(field) {
      return field.hasAttribute('data-compare-text') || field.hasAttribute('data-p06-row-value') || isChip(field);
    }
    if (panel.closest('[data-builder-studio]')) {
      var boxes = section ? [textOf(panel)] : Array.from(panel.querySelectorAll('[data-compare-text]'));
      boxes.forEach(function (field) {
        if (!field) return;
        field.studioFormat = function () {
          if (!section) { spans = Object.assign(Object.create(null), currentComparisonSpans()); refresh(); }
          return focusFormat(list, field);
        };
      });
    }
    buttonPair(buttons, function () {
      if (!section) spans = Object.assign(Object.create(null), currentComparisonSpans());
      var field = target();
      putSpans(field, spans);
      return field;
    }, ctx, function () {
      if (!section) {
        spans = Object.assign(Object.create(null), currentComparisonSpans());
        refresh();
      }
      return focusFormat(list, target());
    });
    visitPanel(slot, 'focusin', function (field) {
      if (!section && comparisonText(field)) focus = field;
    });
    function update(field) {
      if (section) {
        if (field !== textOf(panel)) return;
        var fieldSpans = picked(field);
        Object.keys(fieldSpans).forEach(function (key) {
          if (!spans[key] && hasToken(field.value, key)) { spans[key] = fieldSpans[key]; additions.set(key, spans[key]); }
        });
        Object.keys(spans).forEach(function (key) {
          if (hasToken(previousText, key) && !hasToken(field.value, key)) removed.add(key);
          if (hasToken(field.value, key)) removed.delete(key);
        });
        previousText = field.value;
        refresh(field.value);
        if (field.p06Paint) field.p06Paint();
        if (additions.size || removed.size) inspector.onInput(ctx.controlId);
      } else if (comparisonText(field) ||
                 field.closest('[data-insp-control="part-beforeafter/content/rows-under-the-pictures"]')) {
        // The chip list owns its strings. The picker puts the new reference on the focused input.
        if (isChip(field)) {
          var pickedSpans = picked(field);
          Object.keys(pickedSpans).forEach(function (key) {
            if (!initial[key] && hasToken(field.value, key)) additions.set(key, pickedSpans[key]);
          });
          if (additions.size) inspector.onInput(ctx.controlId);
        }
        Promise.resolve().then(function () {
          if (!inputSessions[ctx.controlId] || panel.hidden || slot.p06Owner !== record) return;
          spans = Object.assign(Object.create(null), currentComparisonSpans());
          refresh();
        });
      }
    }
    visitPanel(slot, 'input', update);
    visitPanel(slot, 'change', update);
    refresh(previousText);
    if (section) coverChips(textOf(panel), function () { return spans; }, ctx);
    // X7: a title that already holds a value opens its "Values from answers" group, so its rows are in view.
    var group = buttonsRow.closest('details');
    if (group && !group.open && Object.keys(section ? usedSpans(spans, previousText) : spans).length) group.open = true;
    slot.p06Collect = function (scratch) {
      var group = readPath(scratch, path);
      var original = (section ? group && group.spans : group) || {};
      var next = Object.assign(Object.create(null), original);
      additions.forEach(function (span, key) {
        if (section || Array.from(panel.querySelectorAll('input,textarea')).some(function (field) {
          return comparisonText(field) && hasToken(field.value, key);
        })) next[key] = span;
      });
      removed.forEach(function (key) { if (!hasToken(scratch[otherKey], key)) delete next[key]; });
      formatChanges.forEach(function (format, key) {
        if (!next[key]) return;
        next[key] = Object.assign({}, next[key]);
        if (format === undefined) delete next[key].format;
        else next[key].format = format;
      });
      if (JSON.stringify(original) !== JSON.stringify(next)) {
        writePath(scratch, path, Object.keys(next).length ? (section ? Object.assign({}, group, { spans: next }) : next) : undefined);
      }
    };
  }

  // X7 (C-30, "It shows as a chip, never as code"): the words of a title stay drawn with named chips over its box,
  // also while the operator types (only the caret shows through), like the shared decorator in l1/studio-vars.ts.
  function coverChips(field, spansNow, ctx) {
    if (!field) return;
    var cover = field.p06Cover;
    if (!cover) {
      cover = document.createElement('div');
      cover.setAttribute('data-l1-box-chips', '');
      cover.setAttribute('aria-hidden', 'true');
      cover.className = field.className;
      cover.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden;white-space:pre-wrap;background:var(--c-surface, #fff)';
      field.insertAdjacentElement('afterend', cover);
      field.p06Cover = cover;
      ['input', 'change', 'focus', 'blur', 'scroll'].forEach(function (name) { field.addEventListener(name, paint); });
    }
    function paint() {
      var raw = field.value || '';
      var shown = /\{\{v:[a-z0-9_]+\}\}/.test(raw) && !field.closest('[hidden]');
      cover.hidden = !shown;
      field.style.color = shown ? 'transparent' : '';
      field.style.caretColor = shown ? 'var(--c-text, #111)' : '';
      if (!shown) return;
      var parent = field.parentNode;
      if (parent && typeof getComputedStyle === 'function' && getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      cover.style.left = field.offsetLeft + 'px'; cover.style.top = field.offsetTop + 'px';
      cover.style.width = field.offsetWidth + 'px'; cover.style.height = field.offsetHeight + 'px';
      cover.textContent = '';
      var spans = spansNow() || {};
      var chips = [];
      var end = 0;
      raw.replace(/\{\{v:([a-z0-9_]+)\}\}/g, function (token, key, at) {
        if (at > end) cover.appendChild(document.createTextNode(raw.slice(end, at)));
        var chip = element(cover, 'span', null, spans[key] ? spans[key].var : key);
        chip.style.cssText = 'display:inline-block;border:1px solid var(--c-border);border-radius:1em;padding:0 .45em;background:var(--c-surface);color:var(--c-primary)';
        chips.push({ el: chip, span: spans[key] });
        end = at + token.length;
        return token;
      });
      if (end < raw.length) cover.appendChild(document.createTextNode(raw.slice(end)));
      cover.scrollTop = field.scrollTop;
      if (typeof fetch === 'function' && typeof URLSearchParams !== 'undefined') catalogue(ctx).then(function (items) {
        chips.forEach(function (chip) {
          var item = chip.span && items.get(chip.span.var);
          if (item && chip.el.parentNode === cover) chip.el.textContent = item.label;
        });
      });
    }
    field.p06Paint = paint;
    paint();
  }

  function compareRows(record, slot, ctx) {
    var saved = record.props && record.props.dyn && record.props.dyn.compare;
    if (!saved) return;
    var original = saved.rows_under_pictures || [];
    var rows = cloneRecord(original);
    var additions = new Map();
    var list = element(slot, 'div');
    var add = element(slot, 'button', null, '+ Add row');
    add.setAttribute('data-p06-add-row', '');
    function tokens(row) { return [row.left, row.right].join(' '); }
    function draw() {
      list.textContent = '';
      add.disabled = rows.length >= 12;
      rows.forEach(function (row, index) {
        var item = element(list, 'fieldset');
        var line = String(index + 1);
        var label = element(item, 'input', 'Label ' + line);
        label.setAttribute('type', 'text'); label.maxLength = 120; label.value = row.label;
        function readLabel() { row.label = label.value; }
        label.addEventListener('input', readLabel); label.addEventListener('change', readLabel);
        ['left', 'right'].forEach(function (side) {
          var input = element(item, 'input', (side === 'left' ? 'Left ' : 'Right ') + line);
          input.setAttribute('type', 'text');
          input.setAttribute('data-p06-row-value', side);
          input.maxLength = 120;
          input.value = String(row[side]);
          var shown = input.value, before = row[side];
          function edit() {
            var value = input.value;
            row[side] = value === shown ? before : row.shown_as === 'level_bars' && /^[0-5]$/.test(value) ? Number(value) : value;
            var chosen = picked(input);
            Object.keys(chosen).forEach(function (key) {
              if (hasToken(value, key) && !(saved.spans && saved.spans[key])) additions.set(key, chosen[key]);
            });
          }
          input.addEventListener('input', edit); input.addEventListener('change', edit);
          var pick = element(item, 'button', 'Pick a value for ' + input.getAttribute('aria-label'), '+ Value');
          pick.addEventListener('click', function () {
            var session = inputSessions[ctx.controlId];
            var map = session && readPath(draftRecord(session), 'props.dyn.compare.spans');
            putSpans(input, Object.assign(Object.create(null), map, Object.fromEntries(additions)));
            if (row.shown_as === 'level_bars' && input.setSelectionRange) input.setSelectionRange(0, input.value.length);
          });
          if (slot.closest('[data-builder-studio]')) pick.setAttribute('data-box-picker', '');
          input.studioFormat = function () {
            var list = entryRow(panelOf(slot), 'content/values-from-answers/values-used');
            return list && focusFormat(list, input);
          };
          picker(pick, input, ctx);
        });
        var mode = element(item, 'select', 'Shown as ' + line);
        option(mode, 'text', 'Text'); option(mode, 'level_bars', 'Level bars'); mode.value = row.shown_as;
        mode.addEventListener('change', function () {
          row.shown_as = mode.value;
          ['left', 'right'].forEach(function (side) {
            var value = String(row[side]);
            if (mode.value === 'level_bars' && /^[0-5]$/.test(value)) row[side] = Number(value);
            else if (mode.value === 'text') row[side] = value;
          });
          draw();
          inspector.onInput(ctx.controlId);
        });
        var remove = element(item, 'button', 'Remove row ' + line, 'Remove');
        remove.addEventListener('click', function () { rows.splice(index, 1); draw(); inspector.onInput(ctx.controlId); });
      });
    }
    add.addEventListener('click', function () {
      if (rows.length >= 12) return;
      rows.push({ label: '', left: '', right: '', shown_as: 'text' });
      draw();
      inspector.onInput(ctx.controlId);
    });
    draw();
    slot.p06Collect = function (scratch) {
      var compare = readPath(scratch, 'props.dyn.compare');
      if (!compare || JSON.stringify(rows) === JSON.stringify(original) && !additions.size) return;
      if (rows.length) compare.rows_under_pictures = cloneRecord(rows);
      else delete compare.rows_under_pictures;
      var previous = compare.spans || {};
      var next = Object.assign(Object.create(null), previous);
      var text = [compare.left_label, compare.right_label, compare.left_caption, compare.right_caption]
        .concat(compare.left_chips || [], compare.right_chips || [], rows.map(tokens)).join(' ');
      additions.forEach(function (span, key) { if (hasToken(text, key)) next[key] = span; });
      var oldText = original.map(tokens).join(' ');
      Object.keys(previous).forEach(function (key) { if (hasToken(oldText, key) && !hasToken(text, key)) delete next[key]; });
      if (JSON.stringify(previous) !== JSON.stringify(next)) {
        if (Object.keys(next).length) compare.spans = next;
        else delete compare.spans;
      }
    };
  }

  ${valueCanvasScript}
  ${tableScript}
  ${legalScript}

  // Live lines share one span map between the title and line, separate
  // from ordinary part text. Use the same picker and formatter as cells.
  inspector.liveValueBox = function (area, ctx, initial) {
    var slot = area.parentNode;
    var panel = panelOf(slot);
    var add = element(slot, 'button', null, '+ Variable');
    picker(add, area, ctx);
    var list = element(slot, 'div');
    area.setAttribute('data-live-value', '');
    putSpans(area, initial);
    function sync() {
      var spans = picked(area);
      panel.querySelectorAll('[data-live-value]').forEach(function (other) {
        if (other !== area) putSpans(other, spans);
      });
    }
    area.addEventListener('input', sync);
    area.studioFormat = function () {
      formatList(list, usedSpans(picked(area), area.value), ctx, function (key, format) {
        var spans = picked(area);
        if (!spans[key]) return;
        if (format === undefined) delete spans[key].format;
        else spans[key].format = format;
        putSpans(area, spans);
        sync();
        inspector.onInput(ctx.controlId);
      });
      return focusFormat(list, area);
    };
    return function () { return usedSpans(picked(area), area.value); };
  };

  inspector.widget('r6-p06-2', {
    populate: function (record, slot, ctx) {
      slot.textContent = '';
      slot.p06Collect = null;
      slot.p06Owner = record;
      slot.p06Events = slot.p06Events || Object.create(null);
      switch (ctx.config.mode) {
        case 'answer-buttons': answerButtons(slot, ctx); break;
        case 'section-values': valueControls(record, slot, ctx, true); break;
        case 'comparison-values': valueControls(record, slot, ctx, false); break;
        case 'comparison-rows': compareRows(record, slot, ctx); break;
        case 'cell-values': cellValues(record, slot, ctx); break;
        case 'last-column': lastColumn(record, slot, ctx); break;
        case 'legal-popup': legalPopup(record, slot, ctx); break;
      }
    },
    collect: function (scratch, slot) { if (slot.p06Collect) slot.p06Collect(scratch); }
  });` },
  };
}
