import { FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel } from "../../../../../public/leadgen/designs/theme";
import { SPAN_TOKEN_RE } from "../../../../../public/leadgen/dynamic/shared/variables";
import { registerInspectorWidget } from "../../adapter";
import { makeP06ValuesWidget } from "../../spec/content/part-beforeafter";
import { legalPopupScript } from "../../spec/content/part-legal";
import { tableValueScript } from "../../spec/content/part-table";

registerInspectorWidget({
  id: "r6-p06", lane: "4",
  owns: ["props.dyn.count_up.from", "props.dyn.count_up.seconds", "props.dyn.count_up.in_turn", "props.dyn.highlight", "props.dyn.title_appearance.word_styles"],
  source: { kind: "script", html: () => "", script: `
  var inspector = window.__LG_INSPECTOR__;
  var colourNames = ${JSON.stringify(Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, funnelTokenRoleLabel(role)])))};
  var kinds = { bold: 'Bold', colour: 'Bold in a theme colour', underlined: 'Underlined', struck: 'Struck through' };
  function element(tag, parent, attrs, text) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) { el.setAttribute(key, attrs[key]); });
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function picker(parent, labels, key, caption, value) {
    var select = element('select', parent, { 'class': 'form-select', 'aria-label': caption });
    select.setAttribute(key, '');
    Object.keys(labels).forEach(function (item) { element('option', select, { value: item }, labels[item]); });
    if (labels === colourNames) {
      setColour(select, value);
      colourTools(select);
    } else select.value = value;
    return select;
  }
  function dynOf(record) { return record.props && record.props.dyn || {}; }
  function refreshTitleVisibility(event) {
    var field = event.target.closest('[data-insp-control]');
    var id = field && field.getAttribute('data-insp-control');
    if (id !== 'part-headline/content/hide-on-this-screen-the-text-is-kept' &&
        id !== 'part-subheadline/content/hide-on-this-screen-the-text-is-kept') return;
    var node = selectedNode();
    if (!primary || fields[id] !== field || inputSessions[id] !== primary || !node || node !== primary.owner.record) return;
    if (dynOf(node).hidden === dynOf(draftRecord(primary)).hidden) return;
    var ref = findRef(node.question_id);
    if (!ref || ref.node !== node) return;
    // The Studio canvas reads its own component tree. Install the same collected edit used by Save.
    var collected = inspector.collect(node);
    ref.list[ref.index] = collected.record;
    acceptCollected(collected.record);
    scheduleCanvasRender();
  }
  if (typeof root !== 'undefined' && root && typeof selectedNode === 'function' && typeof findRef === 'function' &&
      typeof scheduleCanvasRender === 'function') {
    // The inspector's root listeners have already collected the checkbox and recorded its Undo step.
    root.addEventListener('input', refreshTitleVisibility);
    root.addEventListener('change', refreshTitleVisibility);
  }
  function savedPhrases(dyn) {
    var highlight = dyn.highlight || {};
    var styles = new Map((highlight.word_styles || dyn.title_appearance && dyn.title_appearance.word_styles || []).map(function (style) {
      return [style.words, style.how];
    }));
    var entries = new Map();
    (highlight.words || []).forEach(function (word) {
      var colour = highlight.colours && Object.prototype.hasOwnProperty.call(highlight.colours, word) ? highlight.colours[word] : 'accent';
      entries.set(word, { how: styles.get(word) || 'colour', colour: colour });
    });
    (highlight.struck || []).forEach(function (word) {
      if (!entries.has(word)) entries.set(word, { how: 'struck', colour: 'accent' });
    });
    return entries;
  }
  function selection(field) {
    if (!field) return '';
    var start = field.selectionStart, end = field.selectionEnd;
    if (typeof start !== 'number' || typeof end !== 'number' || start === end) return '';
    var tokens = ${SPAN_TOKEN_RE}, match;
    while ((match = tokens.exec(field.value))) {
      var last = match.index + match[0].length;
      if (start > match.index && start < last) start = match.index;
      if (end > match.index && end < last) end = last;
    }
    return field.value.slice(start, end).trim();
  }
  function renderPhraseTable(slot) {
    var state = slot.p06Phrases;
    var rows = new Map(state.saved);
    state.edits.forEach(function (next, word) { if (next) rows.set(word, next); else rows.delete(word); });
    state.table.textContent = '';
    state.empty.hidden = rows.size > 0;
    rows.forEach(function (current, word) {
      var tr = element('tr', state.table);
      var words = element('td', tr, {}, word);
      var remove = element('button', words, { type: 'button', 'class': 'btn btn-sm btn-outline', 'aria-label': 'Remove ' + word }, 'Remove');
      remove.addEventListener('click', function () { changePhrase(slot, word, null); });
      var how = picker(element('td', tr), state.kinds, 'data-p06-row-how', 'How to highlight ' + word, current.how);
      var cell = element('td', tr);
      var colour = picker(cell, colourNames, 'data-p06-row-colour', 'Colour for ' + word, current.colour);
      colour.hidden = current.how !== 'colour';
      function changeStyle() {
        changePhrase(slot, word, { how: how.value, colour: how.value === 'colour' ? colour.value : 'accent' });
      }
      how.addEventListener('change', changeStyle);
      colour.addEventListener('change', changeStyle);
    });
    if (state.wordList) {
      var bold = [];
      rows.forEach(function (row, word) { if (row.how !== 'struck') bold.push(word); });
      state.wordList.value = JSON.stringify(bold);
    }
    return rows;
  }
  function changePhrase(slot, word, next) {
    var state = slot.p06Phrases;
    var before = state.saved.get(word);
    if ((!next && !before) || (before && next && before.how === next.how && (next.how !== 'colour' || before.colour === next.colour))) {
      state.edits.delete(word);
    } else state.edits.set(word, next);
    renderPhraseTable(slot);
    inspector.onInput(state.id);
  }
  function mountHighlight(slot, ctx) {
    var panel = slot.closest('[data-insp-entry]');
    var entry = panel.getAttribute('data-insp-entry');
    var textId = entry + '/content/' + entry.slice('part-'.length);
    var list = ctx.covered[entry + '/content/highlight-words/highlighted'];
    var table = list.querySelector('tbody');
    var empty = element('p', list, { 'class': 'form-help' }, 'Select words in the text, then Highlight');
    var body = entry === 'part-text';
    var choices = body ? Object.assign({}, kinds, { bold_underlined: 'Bold and underlined' }) : kinds;
    var how = picker(slot, choices, 'data-p06-highlight-how', 'How to highlight the selected words', body ? 'colour' : 'bold');
    var colour = picker(slot, colourNames, 'data-p06-highlight-colour', 'Highlight colour', 'accent');
    colour.hidden = !body;
    how.addEventListener('change', function () { colour.hidden = how.value !== 'colour'; });
    var add = element('button', slot, { type: 'button', 'class': 'btn btn-secondary btn-sm', 'data-p06-highlight-add': '' }, 'Highlight selected words');
    var hint = element('p', slot, { 'class': 'form-hint', role: 'status' });
    slot.p06Phrases = { kinds: choices, table: table, empty: empty, saved: new Map(), edits: new Map(), id: ctx.controlId, hint: hint };
    // Retain Text's selection hooks and its ordered word list for existing Studio integrations.
    if (body) {
      add.setAttribute('data-l3-highlight-add', '');
      how.setAttribute('data-l3-highlight-style', '');
      colour.setAttribute('data-l3-highlight-colour', '');
      slot.p06Phrases.wordList = element('input', slot, { type: 'hidden', 'data-l3-highlight-words': '' });
    }
    add.addEventListener('click', function () {
      var field = panel.querySelector('[data-insp-control="' + textId + '"] textarea');
      var word = selection(field);
      var rows = renderPhraseTable(slot);
      if (!word || word.length > 200 || (!rows.has(word) && rows.size >= 20)) {
        hint.textContent = !word ? 'Select words in the text above first.'
          : word.length > 200 ? 'Select up to 200 characters.' : 'Remove a highlight before adding another (up to 20).';
        return;
      }
      hint.textContent = '';
      changePhrase(slot, word, { how: how.value, colour: how.value === 'colour' ? colour.value : 'accent' });
    });
  }
  function setMember(obj, key, word, include) {
    var values = obj[key] || [];
    if (values.includes(word) === include) return;
    var updated = include ? values.concat(word) : values.filter(function (item) { return item !== word; });
    if (updated.length) obj[key] = updated; else delete obj[key];
  }
  function collectHighlight(record, slot) {
    var changes = slot.p06Phrases.edits;
    if (!changes.size) return;
    record.props = record.props || {};
    var dyn = record.props.dyn = record.props.dyn || {};
    var highlight = Object.assign({}, dyn.highlight);
    var appearance = dyn.title_appearance;
    var body = record.type === 'TextBlock';
    var styles = (body ? highlight.word_styles || [] : appearance && appearance.word_styles || []).slice();
    changes.forEach(function (next, word) {
      setMember(highlight, 'words', word, !!next && next.how !== 'struck');
      setMember(highlight, 'struck', word, !!next && next.how === 'struck');
      if (next && next.how === 'colour' && next.colour !== 'accent') {
        highlight.colours = highlight.colours || {};
        Object.defineProperty(highlight.colours, word, { value: next.colour, writable: true, configurable: true, enumerable: true });
      } else if (highlight.colours && Object.prototype.hasOwnProperty.call(highlight.colours, word)) {
        delete highlight.colours[word];
        if (!Object.keys(highlight.colours).length) delete highlight.colours;
      }
      var index = styles.findIndex(function (style) { return style.words === word; });
      if (next && (next.how === 'bold' || next.how === 'underlined' || (body && next.how === 'bold_underlined'))) {
        var style = { words: word, how: next.how };
        if (index >= 0) styles[index] = style; else styles.push(style);
      } else if (index >= 0) styles.splice(index, 1);
    });
    if (body) {
      if (styles.length) highlight.word_styles = styles; else delete highlight.word_styles;
    }
    if (Object.keys(highlight).length) dyn.highlight = highlight; else delete dyn.highlight;
    if (body) return;
    if (styles.length) {
      dyn.title_appearance = appearance || {};
      dyn.title_appearance.word_styles = styles;
    } else if (appearance) delete appearance.word_styles;
  }

  function mountTiming(slot, ctx) {
    var panel = slot.closest('[data-insp-entry]');
    var key = ctx.config.timing;
    var toggleId = panel.getAttribute('data-insp-entry') + '/animation/count-up-when-shown';
    var timing = slot.p06Timing = { key: key, value: null };
    if (key === 'in_turn') {
      var group = element('div', slot, { 'class': 'studio-segmented lg-insp-chips', role: 'group', 'aria-label': 'Several numbers' });
      timing.buttons = ['Count together', 'Count one after another'].map(function (label, index) {
        var button = element('button', group, { type: 'button', 'data-insp-option': label }, label);
        button.addEventListener('click', function () {
          timing.value = !!index;
          timing.buttons.forEach(function (option) { option.setAttribute('aria-pressed', String(option === button)); });
          inspector.onInput(ctx.controlId);
        });
        return button;
      });
    } else {
      var attrs = { type: 'number', step: 'any', 'class': 'form-input', 'data-insp-input': '',
        'aria-label': key === 'seconds' ? 'Count-up time' : 'Count up from' };
      if (key === 'seconds') { attrs.min = '0.3'; attrs.max = '10'; }
      timing.input = element('input', slot, attrs);
      if (key === 'seconds') element('span', slot, { 'class': 'form-help' }, ' seconds (0.3–10)');
    }
    timing.enable = function (enabled) {
      (timing.buttons || [timing.input]).forEach(function (input) { input.disabled = !enabled; });
    };
    function syncToggle(event) {
      var control = event.target.closest('[data-insp-control]');
      if (control && control.getAttribute('data-insp-control') === toggleId) timing.enable(event.target.checked);
    }
    panel.addEventListener('input', syncToggle);
    panel.addEventListener('change', syncToggle);
  }
  // What a headline holds in its look while its switch is missing: it comes back when the counting is switched on
  // (look/write-through.ts countsInField), so the boxes show it, and leaving it out has to be said.
  function waitingCount(record, key) {
    var look = record.look && record.look.headline || {};
    if (dynOf(record).count_up) return undefined;
    if (key === 'from') return look['motion.count.from'];
    if (key === 'in_turn') return look['motion.count.in_turn'];
    var ms = look['motion.count.duration_ms'];
    return typeof ms === 'number' ? Math.min(10, Math.max(0.3, ms / 1000)) : undefined;
  }
  function populateTiming(record, timing) {
    var saved = dynOf(record).count_up;
    timing.enable(!!saved);
    timing.waiting = waitingCount(record, timing.key);
    var value = saved ? saved[timing.key] : timing.waiting;
    if (timing.buttons) {
      timing.shown = timing.value = value === true;
      timing.buttons.forEach(function (button, index) { button.setAttribute('aria-pressed', String(!!index === timing.value)); });
    } else {
      timing.shown = value === undefined ? (timing.key === 'seconds' ? 1.5 : 0) : value;
      timing.input.value = String(timing.shown);
    }
  }
  inspector.widget('r6-p06', {
    mount: function (slot, ctx) {
      if (ctx.config.timing) mountTiming(slot, ctx); else mountHighlight(slot, ctx);
    },
    populate: function (record, slot, ctx) {
      if (ctx.config.timing) populateTiming(record, slot.p06Timing);
      else {
        var state = slot.p06Phrases;
        state.saved = savedPhrases(dynOf(record));
        state.edits.clear();
        state.hint.textContent = '';
        renderPhraseTable(slot);
      }
    },
    collect: function (record, slot, ctx) {
      if (!ctx.config.timing) { collectHighlight(record, slot); return; }
      var timing = slot.p06Timing;
      var count = dynOf(record).count_up;
      if (!count) return;
      if (timing.buttons) {
        if (!timing.buttons[0].disabled && timing.value !== timing.shown) count.in_turn = timing.value;
        return;
      }
      if (timing.input.disabled) return;
      var raw = timing.input.value;
      if (timing.input.validity && timing.input.validity.badInput) throw new Error('Enter a number.');
      if (raw === '') {
        if (timing.waiting === undefined) delete count[timing.key];
        else count[timing.key] = timing.key === 'seconds' ? 1.5 : 0;
        return;
      }
      var value = Number(raw);
      if (!Number.isFinite(value) || (timing.key === 'seconds' && (value < 0.3 || value > 10))) {
        throw new Error(timing.key === 'seconds' ? 'Enter a time between 0.3 and 10 seconds.' : 'Enter a number for Count up from.');
      }
      if (value !== timing.shown) count[timing.key] = value;
    }
  });` },
});

registerInspectorWidget(makeP06ValuesWidget(tableValueScript, legalPopupScript));

const partsWidgetScript = String.raw`
  function el(tag, text, attr, value) {
    var node = document.createElement(tag);
    if (text !== null) node.textContent = text;
    if (attr) node.setAttribute(attr, value === undefined ? '' : value);
    return node;
  }
  function button(label, attr, key, click) {
    var item = el('button', label, attr, key);
    item.setAttribute('type', 'button');
    item.className = 'btn btn-sm btn-outline';
    item.addEventListener('click', click);
    return item;
  }
  function choices(slot, labels, current, changed) {
    var group = el('div', null, 'role', 'group');
    group.className = 'studio-segmented lg-insp-chips';
    labels.forEach(function (label) {
      var pick = button(label, 'data-p06-pick', label, function () {
        if (pick.getAttribute('aria-pressed') === 'true') return;
        group.querySelectorAll('[data-p06-pick]').forEach(function (other) {
          other.setAttribute('aria-pressed', String(other === pick));
        });
        changed(label);
      });
      pick.setAttribute('data-insp-option', label);
      pick.setAttribute('aria-pressed', String(current === label));
      group.appendChild(pick);
    });
    slot.appendChild(group);
    return group;
  }
  function textInput(label, value, area, attr, key, root) {
    var wrap = el('label', label);
    var input = el(area ? 'textarea' : 'input', null, attr, key);
    if (!area) input.setAttribute('type', 'text');
    input.setAttribute('aria-label', label);
    input.className = 'form-input';
    input.value = typeof value === 'string' ? value : '';
    wrap.appendChild(input);
    root.appendChild(wrap);
    return input;
  }
  function saveLook(record, key, value) {
    if (value === undefined) {
      var old = record.props && record.props.dyn && record.props.dyn.trust_look;
      if (old) delete old[key];
      return;
    }
    record.props = record.props || {};
    var dyn = record.props.dyn || (record.props.dyn = {});
    (dyn.trust_look || (dyn.trust_look = {}))[key] = value;
  }
  function showMode(record, slot, ctx) {
    var props = record.props || {};
    var look = props.dyn && props.dyn.trust_look || {};
    var mode = look.show || 'both';
    var labels = { Badges: 'badges', Logos: 'logos', Both: 'both' };
    slot.p06Loaded = look.show;
    slot.p06Default = mode;
    var panel = slot.closest('[data-insp-entry]');
    function syncBadgeRows() {
      if (record.type !== 'LogoStrip') return;
      var list = panel.querySelector('[data-insp-control="part-trust/content/badges"]');
      if (list) list.hidden = mode === 'logos';
    }
    choices(slot, Object.keys(labels), Object.keys(labels).find(function (label) { return labels[label] === mode; }), function (label) {
      var next = labels[label];
      mode = next;
      syncBadgeRows();
      slot.p06Value = next === slot.p06Default && slot.p06Loaded === undefined ? undefined : next;
      slot.p06Edited = true;
      inspector.onInput(ctx.controlId);
    });
    slot.p06SyncLists = syncBadgeRows;
    if (!slot.p06ListSubscribed) {
      slot.p06ListSubscribed = true;
      inspector.on('populate', function () { if (!panel.hidden) slot.p06SyncLists(); });
    }
    // Badge-role TextBlocks open as Trust in the type map. This is the same part's Text panel, including its glyph.
    if (record.type === 'TextBlock') {
      var link = el('button', 'Edit text', 'data-insp-view', 'part-text');
      link.setAttribute('type', 'button');
      link.className = 'btn btn-sm btn-outline';
      slot.appendChild(link);
    }
  }
  function logoHeight(record, slot, ctx) {
    var props = record.props || {};
    var look = props.dyn && props.dyn.trust_look || {};
    // A native section strip uses the design's 32px base. Per-picture sizes apply only in the page frame.
    var nativeStrip = record.type === 'LogoStrip' && Array.isArray(props.logos) && props.logos.length;
    var common = look.logo_height || (nativeStrip ? 'm' : 's');
    var sizesByLabel = { Small: 's', Medium: 'm', Large: 'l' };
    var current = Object.keys(sizesByLabel).find(function (label) { return sizesByLabel[label] === common; });
    choices(slot, Object.keys(sizesByLabel), current, function (label) {
      slot.p06Value = sizesByLabel[label];
      slot.p06Edited = true;
      inspector.onInput(ctx.controlId);
    });
  }
  function badgeList(record, slot, ctx) {
    var strip = record.type === 'LogoStrip';
    var path = strip ? 'props.dyn.trust_look.badges' : 'props.items';
    var row = strip ? { fields: [
      { key: 'icon', label: 'Icon', kind: 'text', optional: true },
      { key: 'text', label: 'Text', kind: 'text' },
    ] } : 'pair';
    slot.p06PairCtx = Object.assign({}, ctx, { config: { mode: 'values', path: path, row: row } });
    var props = record.props || {};
    var look = props.dyn && props.dyn.trust_look || {};
    if (record.type === 'LogoStrip' && !look.badges && Array.isArray(props.items)) {
      record = Object.assign({}, record, { props: Object.assign({}, props, { dyn: Object.assign({}, props.dyn, {
        trust_look: Object.assign({}, look, { badges: props.items }),
      }) }) });
    }
    // Reuse the normal badge-pair list, including its per-cell edits and preserved legacy row properties.
    slot.appendChild(el('div', null, 'data-insp-list'));
    widgets.list.populate(record, slot, slot.p06PairCtx);
    if (slot.listDraft && slot.listDraft.add) slot.listDraft.add.textContent = '+ Add badge';
  }
  function collectBadgeList(record, slot) {
    var props = record.props || {};
    var look = props.dyn && props.dyn.trust_look || {};
    var inherited = record.type === 'LogoStrip' && !look.badges && Array.isArray(props.items) && slot.listDraft && slot.listDraft.edited;
    if (inherited) saveLook(record, 'badges', cloneRecord(props.items));
    widgets.list.collect(record, slot, slot.p06PairCtx);
    if (inherited && JSON.stringify(record.props.dyn.trust_look.badges) === JSON.stringify(props.items)) {
      saveLook(record, 'badges', undefined);
    }
  }
  function logoTable(record, slot, ctx) {
    var props = record.props || {};
    var look = props.dyn && props.dyn.trust_look;
    var initial = record.type === 'LogoStrip' ? props.logos : look && look.logos;
    var rows = Array.isArray(initial) ? initial.slice() : [];
    slot.p06Rows = rows;
    var token = {};
    slot.p06Token = token;
    function mark() {
      slot.p06Edited = true;
      inspector.onInput(ctx.controlId);
    }
    function pick(index) {
      var service = inspector.studio;
      if (!service || !service.openMediaPicker) return;
      var owner = service.selected();
      var input = el('input', null);
      input.value = rows[index] && rows[index].mediaId || '';
      service.openMediaPicker({ input: input, onpick: function () {
        if (slot.p06Token !== token || service.selected() !== owner || !input.value) return;
        if (index === rows.length) rows.push({ mediaId: input.value, alt: '' });
        else rows[index] = Object.assign({}, rows[index], { mediaId: input.value });
        draw();
        mark();
      } });
    }
    function draw() {
      slot.textContent = '';
      rows.forEach(function (row, index) {
        var current = row || {};
        var group = el('div', null, 'data-p06-logo-row', String(index));
        group.className = 'form-group';
        var pickLogo = button(current.mediaId ? 'Change picture' : 'Choose picture', 'data-p06-logo-pick', String(index), function () { pick(index); });
        if (current.mediaId && typeof mediaSrc === 'function') {
          var preview = el('img', null, 'src', mediaSrc(current.mediaId));
          preview.setAttribute('alt', current.alt || '');
          preview.style.cssText = 'max-width:100%;width:auto;height:32px;object-fit:contain;display:block';
          group.appendChild(preview);
          pickLogo.title = current.mediaId;
        }
        pickLogo.setAttribute('aria-label', 'Choose logo ' + (index + 1));
        group.appendChild(pickLogo);
        var alt = textInput('Description', current.alt, false, 'data-p06-logo-alt', String(index), group);
        alt.addEventListener('input', function () {
          rows[index] = Object.assign({}, rows[index], { alt: alt.value });
          slot.p06Edited = true;
        });
        group.appendChild(button('Remove', 'data-p06-logo-remove', String(index), function () {
          rows.splice(index, 1);
          draw();
          mark();
        }));
        slot.appendChild(group);
      });
      slot.appendChild(button('+ Add logo (Upload · Library)', 'data-p06-logo-add', '', function () { pick(rows.length); }));
    }
    draw();
  }
  function glyphKind(value) {
    if (!value) return 'None';
    return /\p{Emoji_Presentation}|\uFE0F/u.test(value) ? 'Emoji' : 'Icon';
  }
  function glyphPicker(record, slot, ctx) {
    var props = record.props || {};
    var loaded = typeof props.icon === 'string' ? props.icon : props.role === 'secure_badge' ? '🔒' : '✓';
    var picker = el('div', null);
    var kinds = { Emoji: ['🔒', '🛡️', '⭐', '💚'], Icon: ['✓', '★', '●', '♥'] };
    var chips = choices(slot, ['None', 'Emoji', 'Icon'], glyphKind(loaded), function (kind) {
      slot.p06Value = kind === 'None' ? '' : glyphKind(loaded) === kind ? loaded : kinds[kind][0];
      slot.p06Edited = true;
      draw(kind, slot.p06Value);
      inspector.onInput(ctx.controlId);
    });
    function draw(kind, value) {
      picker.textContent = '';
      if (kind === 'None') return;
      var list = el('select', null, 'aria-label', kind);
      var items = kinds[kind].slice();
      if (value && items.indexOf(value) < 0) items.push(value);
      items.forEach(function (item) {
        var option = el('option', item);
        option.setAttribute('value', item);
        list.appendChild(option);
      });
      list.value = value;
      list.addEventListener('change', function () {
        slot.p06Value = list.value;
        slot.p06Edited = true;
        custom.value = list.value;
      });
      picker.appendChild(list);
      var custom = textInput('Glyph', value, false, 'data-p06-glyph', '', picker);
      custom.addEventListener('input', function () {
        slot.p06Edited = true;
        slot.p06Value = custom.value;
        var shown = glyphKind(custom.value);
        chips.querySelectorAll('[data-p06-pick]').forEach(function (chip) {
          chip.setAttribute('aria-pressed', String(chip.getAttribute('data-p06-pick') === shown));
        });
        list.value = custom.value;
      });
    }
    slot.appendChild(picker);
    draw(glyphKind(loaded), loaded);
    var panel = slot.closest('[data-insp-entry]');
    var roleField = panel.querySelector('[data-insp-control="part-text/content/role"]');
    function syncRole() {
      var selectedRole = roleField && roleField.querySelector('[aria-pressed="true"]');
      var role = selectedRole && selectedRole.getAttribute('data-insp-option');
      slot.closest('[data-insp-control]').hidden = role ? role !== 'Reassurance' && role !== 'Secure badge' :
        props.role !== 'reassurance' && props.role !== 'secure_badge';
      if (!role || slot.p06Edited || typeof props.icon === 'string') return;
      var implicit = role === 'Secure badge' ? '🔒' : '✓';
      if (implicit === loaded) return;
      loaded = implicit;
      var kind = glyphKind(implicit);
      chips.querySelectorAll('[data-p06-pick]').forEach(function (chip) {
        chip.setAttribute('aria-pressed', String(chip.getAttribute('data-p06-pick') === kind));
      });
      draw(kind, implicit);
    }
    slot.p06SyncRole = syncRole;
    if (!slot.p06RoleSubscribed) {
      slot.p06RoleSubscribed = true;
      inspector.on('changes', function () { if (!panel.hidden) slot.p06SyncRole(); });
    }
    syncRole();
  }
  function olderText(record, slot) {
    var props = record.props || {};
    var keys = record.type === 'SuccessState' ? ['heading', 'message'] : ['text'];
    slot.p06TextEdits = {};
    keys.forEach(function (key) {
      var label = key.charAt(0).toUpperCase() + key.slice(1);
      var input = textInput(label, props[key], true, 'data-p06-older', key, slot);
      input.addEventListener('input', function () {
        if (input.value === (props[key] || '')) delete slot.p06TextEdits[key];
        else slot.p06TextEdits[key] = input.value;
        slot.p06Edited = true;
      });
    });
  }
  function olderOutline(record, slot, ctx) {
    var copy = record.question_id;
    function locate() {
      var studio = inspector.studio;
      if (!studio || !studio.selected() || studio.selected().question_id !== copy) return null;
      var walk = function (list) {
        if (!Array.isArray(list)) return null;
        for (var i = 0; i < list.length; i++) {
          if (list[i].question_id === copy) return { list: list, index: i };
          var nested = walk(list[i].children);
          if (nested) return nested;
        }
        return null;
      };
      var content = studio.state().content;
      return content && walk(content.components);
    }
    var directions = el('div', null);
    directions.hidden = true;
    var move = button('Move up / down', 'data-p06-outline', 'move', function () {
      var ref = locate();
      if (!ref) return;
      up.disabled = ref.index === 0;
      down.disabled = ref.index + 1 === ref.list.length;
      directions.hidden = !directions.hidden;
      move.setAttribute('aria-expanded', String(!directions.hidden));
    });
    move.setAttribute('aria-expanded', 'false');
    function step(by) {
      var ref = locate();
      if (!ref || ref.index + by < 0 || ref.index + by >= ref.list.length) return;
      if (typeof moveWithin === 'function') moveWithin(copy, by);
      else {
        ref.list.splice(ref.index + by, 0, ref.list.splice(ref.index, 1)[0]);
        inspector.studio.afterModelChange();
      }
      directions.hidden = true;
      move.setAttribute('aria-expanded', 'false');
    }
    var up = button('Move up', 'data-p06-outline', 'up', function () { step(-1); });
    var down = button('Move down', 'data-p06-outline', 'down', function () { step(1); });
    directions.appendChild(up);
    directions.appendChild(down);
    slot.appendChild(move);
    slot.appendChild(directions);
    slot.appendChild(button('Delete (asks first on live screens)', 'data-p06-outline', 'delete', function () {
      if (!locate()) return;
      if (!ctx.live || window.confirm('Delete this part from the screen?')) inspector.studio.remove(copy);
    }));
  }
  inspector.widget('r6-p06-3', {
    populate: function (record, slot, ctx) {
      slot.textContent = '';
      slot.p06Edited = false;
      var modes = { show: showMode, badges: badgeList, logos: logoTable, height: logoHeight, glyph: glyphPicker, 'older-text': olderText, outline: olderOutline };
      modes[ctx.config.mode](record, slot, ctx);
    },
    collect: function (record, slot, ctx) {
      var mode = ctx.config.mode;
      if (mode === 'badges') {
        collectBadgeList(record, slot);
        return;
      }
      if (!slot.p06Edited) return;
      if (mode === 'show') saveLook(record, 'show', slot.p06Value);
      if (mode === 'height') saveLook(record, 'logo_height', slot.p06Value);
      if (mode === 'logos') {
        if (record.type === 'LogoStrip') {
          record.props = record.props || {};
          record.props.logos = slot.p06Rows;
        } else saveLook(record, 'logos', slot.p06Rows.length ? slot.p06Rows : undefined);
      }
      if (mode === 'glyph' && record.props && (record.props.role === 'secure_badge' || record.props.role === 'reassurance')) {
        record.props.icon = slot.p06Value;
      }
      if (mode === 'older-text') {
        Object.keys(slot.p06TextEdits).forEach(function (key) {
          record.props = record.props || {};
          record.props[key] = slot.p06TextEdits[key];
        });
      }
    }
  });
`;

registerInspectorWidget({
  id: "r6-p06-3", lane: "4",
  owns: ["props.logos", "props.items", "props.icon", "props.text", "props.heading", "props.message",
    "props.dyn.trust_look.badges",
    "props.dyn.trust_look.show", "props.dyn.trust_look.logo_height", "props.dyn.trust_look.logos"],
  source: { kind: "script", html: () => "", script: partsWidgetScript },
});
