// Inspector widgets of full-editor slice P11 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./p11-ids.ts, in that order.
import {
  SCROLL_TIMES, SLIDE_CHANGE_TIMES, SLIDE_START_TIMES,
} from "../../../../../public/leadgen/dynamic/l3/options";
import { RATING_STARS } from "../../../../../public/leadgen/dynamic/l6/rating";
import { MAX_SHOWN } from "../../../../../public/leadgen/dynamic/reviews/model";
import { TOAST_HEIGHT_PX, TOAST_NUDGE_MAX, TOAST_STAYS, TOAST_TEXT_PX } from "../../../../../public/leadgen/dynamic/r6-p11/toast-model";
import { funnelOwnBody } from "../../../../../public/leadgen/dynamic/r6-m02/funnel-look";
import { embedFn } from "../../../embed-fn";
import { SAVE_FETCH, CHANGED_ELSEWHERE } from "../../../save-fetch";
import { LOOK_VERSION } from "../../../record-etag";
import { FUNNEL_LOOK_HEADING, RESET_CAPTION, USE_CAPTION } from "../../../../../public/leadgen/dynamic/r6-m02/words";
import { registerInspectorWidget } from "../../adapter";
import { groups as afterAnswerEditors } from "../../../dynamic/l2/after-answer";
import {
  REVIEWS_DECK_COVERS, REVIEWS_RULES, TOAST_COLOUR_ROWS, TOAST_TEXT_SIZE_ROW,
} from "./p11-ids";

const T = "part-answer-toast/";

// Helpers shared by the toast and review-rule widgets (each widget script runs in its own closure).
const SHARED_SCRIPT = `
  function tEl(tag, text, attrs) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    Object.keys(attrs || {}).forEach(function (key) { el.setAttribute(key, attrs[key]); });
    return el;
  }
  function tButton(parent, text, label, act) {
    var b = tEl('button', text, { type: 'button', 'data-r6-toast-own': '' });
    b.className = 'btn btn-sm btn-outline';
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', function (event) { event.stopPropagation(); act(); });
    parent.appendChild(b);
    return b;
  }
  function toastFields() {
    var state = window.__LG_INSPECTOR__.studio && window.__LG_INSPECTOR__.studio.state && window.__LG_INSPECTOR__.studio.state();
    var list = [];
    (function walk(parts) {
      (Array.isArray(parts) ? parts : []).forEach(function (part) {
        if (!part || typeof part !== 'object') return;
        var id = part.internal_field || part.question_key;
        if (id) list.push({ id: id, label: (part.props && (part.props.label || part.props.title)) || part.question_key || id,
          choices: Array.isArray(part.choices) ? part.choices.map(function (c) { return String(c.value); }) : [] });
        walk(part.children);
      });
    })(state && state.content && state.content.components);
    return list;
  }
  var ruleOps = [['eq', 'is'], ['neq', 'is not'], ['in', 'is one of'], ['not_in', 'is none of'], ['gt', 'is more than'], ['lt', 'is less than']];
  // One simple rule { when, op, value | values } (the shapes shared/part-rule.ts accepts); a stored group is kept as is.
  function drawRule(host, rule, onChange, label) {
    host.textContent = '';
    var simple = !rule || (typeof rule.when === 'string' && ruleOps.some(function (op) { return op[0] === rule.op; }));
    if (!simple) {
      host.appendChild(tEl('span', 'Custom rule (kept)'));
      tButton(host, 'Always', 'Show ' + label + ' always', function () { onChange(undefined); });
      return;
    }
    var fields = toastFields();
    var field = tEl('select', '', { 'data-entry-list': '', 'aria-label': label + ': question' });
    field.className = 'form-select';
    field.appendChild(tEl('option', 'Always', { value: '' }));
    fields.forEach(function (item) { field.appendChild(tEl('option', item.label, { value: item.id })); });
    if (rule && !fields.some(function (item) { return item.id === rule.when; })) field.appendChild(tEl('option', rule.when, { value: rule.when }));
    field.value = rule ? rule.when : '';
    host.appendChild(field);
    var op = tEl('select', '', { 'aria-label': label + ': comparison' });
    op.className = 'form-select';
    ruleOps.forEach(function (item) { op.appendChild(tEl('option', item[1], { value: item[0] })); });
    op.value = rule ? rule.op : 'eq';
    var value = tEl('input', '', { type: 'text', 'aria-label': label + ': value', placeholder: 'Value' });
    value.className = 'form-input';
    value.value = rule ? (Array.isArray(rule.values) ? rule.values.join(', ') : rule.value === undefined ? '' : String(rule.value)) : '';
    op.hidden = value.hidden = !rule;
    host.appendChild(op);
    host.appendChild(value);
    function commit() {
      if (!field.value) { op.hidden = value.hidden = true; onChange(undefined); return; }
      op.hidden = value.hidden = false;
      var next = { when: field.value, op: op.value };
      var text = value.value.trim();
      if (op.value === 'in' || op.value === 'not_in') next.values = text ? text.split(',').map(function (item) { return item.trim(); }).filter(Boolean) : [];
      else if (op.value === 'gt' || op.value === 'lt') { if (text === '' || !isFinite(Number(text))) return; next.value = Number(text); }
      else { if (text === '') return; next.value = isFinite(Number(text)) && /^-?\\d/.test(text) && String(Number(text)) === text ? Number(text) : text; }
      if ((next.op === 'in' || next.op === 'not_in') && !next.values.length) return;
      onChange(next);
    }
    [field, op, value].forEach(function (el) {
      el.setAttribute('data-r6-toast-own', '');
      el.addEventListener('change', function (event) { event.stopPropagation(); commit(); });
      el.addEventListener('input', function (event) { event.stopPropagation(); });
    });
  }
`;

// ---------------------------------------------------------------------------------------------------------------------
// r6-p11 — Reviews › Animation: the shared Slides settings (props.dyn.show_as, l3/options.ts showAsOption) plus
// "On phones: visitors can swipe" (props.phone_swipe, KR6-P11-04). A Reviews carousel with no stored deck plays
// today's deck { mode: slides, peek: true } (reviews/client/pack.ts). The first edit stores that deck with the change,
// so untouched settings keep drawing the same. Only a Carousel moves as slides (r6-p11/index.ts refuses the rest).

registerInspectorWidget({
  id: "r6-p11",
  lane: "4",
  owns: ["props.dyn.show_as", "props.phone_swipe"],
  source: {
    kind: "script",
    html: () => `<div class="studio-segmented lg-insp-chips" role="group" aria-label="Slides">` +
      `<button type="button" data-r6-deck-slides="off" aria-pressed="false">Off</button>` +
      `<button type="button" data-r6-deck-slides="on" aria-pressed="false">Every 4 s</button></div>` +
      `<p class="form-help" data-r6-deck-note hidden>Slide settings are used when Layout is Carousel.</p>`,
    script: `
  var deckIds = ${JSON.stringify(REVIEWS_DECK_COVERS)};
  var deckTimes = { change: ${JSON.stringify(SLIDE_CHANGE_TIMES)}, scroll: ${JSON.stringify(SCROLL_TIMES)}, start: ${JSON.stringify(SLIDE_START_TIMES)} };
  var deckDefault = { mode: 'slides', peek: true };
  var stepFields = ['nav', 'peek', 'autoplay_s', 'labels', 'continue_through', 'last_label', 'times', 'transition', 'transition_s',
    'start_s', 'space_between_slides', 'dot_tab_colour', 'pause_while_touched'];
  function deckRow(view, n) { return view.rows[deckIds[n]]; }
  function deckPress(row, label) {
    if (!row) return;
    Array.prototype.forEach.call(row.querySelectorAll('[data-insp-option]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
    });
  }
  function deckPressed(row) {
    var button = row && row.querySelector('[data-insp-option][aria-pressed="true"]');
    return button ? button.getAttribute('data-insp-option') : undefined;
  }
  function deckInput(row) { return row && row.querySelector('input'); }
  function nearest(list, value) {
    return list.reduce(function (best, item) { return Math.abs(item - value) < Math.abs(best - value) ? item : best; }, list[0]);
  }
  function deckShow(slot) {
    var view = slot.reviewsDeck;
    var deck = view.deck;
    var on = typeof deck.autoplay_s === 'number' && deck.autoplay_s > 0;
    Array.prototype.forEach.call(slot.querySelectorAll('[data-r6-deck-slides]'), function (button) {
      button.setAttribute('aria-pressed', String((button.getAttribute('data-r6-deck-slides') === 'on') === on));
    });
    deckInput(deckRow(view, 0)).value = on ? String(deck.autoplay_s) : '';
    deckInput(deckRow(view, 1)).checked = view.swipe;
    deckPress(deckRow(view, 2), deck.scroll_s ? 'Continuous scroll' : 'One at a time');
    deckInput(deckRow(view, 3)).value = deck.scroll_s ? String(deck.scroll_s) : '';
    deckPress(deckRow(view, 4), { fade: 'Fade', across: 'Slide across', up: 'Leave upward' }[deck.transition] || 'Funnel default');
    deckInput(deckRow(view, 5)).value = deck.transition_s ? String(deck.transition_s) : '';
    deckInput(deckRow(view, 6)).checked = deck.peek === true;
    deckInput(deckRow(view, 7)).value = deck.start_s ? String(deck.start_s) : '';
    deckPress(deckRow(view, 8), { arrows: 'Arrows', swipe: 'Swipe only' }[deck.nav] || 'Dots');
    deckInput(deckRow(view, 9)).checked = deck.pause_while_touched === true;
    var carousel = view.layout === 'carousel';
    slot.querySelector('[data-r6-deck-note]').hidden = carousel;
    [slot].concat(deckIds.map(function (id) { return view.rows[id]; })).forEach(function (row) {
      if (!row) return;
      Array.prototype.forEach.call(row.querySelectorAll('input, button'), function (el) {
        if (carousel) el.removeAttribute('data-r6-deck-off'); else el.setAttribute('data-r6-deck-off', '');
        el.disabled = !carousel;
      });
    });
  }
  function deckRead(slot) {
    var view = slot.reviewsDeck;
    var deck = cloneRecord(view.deck);
    var seconds = Number(deckInput(deckRow(view, 0)).value);
    var slides = slot.querySelector('[data-r6-deck-slides][aria-pressed="true"]');
    var playing = slides && slides.getAttribute('data-r6-deck-slides') === 'on';
    if (playing) deck.autoplay_s = seconds >= 2 && seconds <= 15 ? Math.round(seconds) : (deck.autoplay_s || 4);
    else delete deck.autoplay_s;
    if (deckPressed(deckRow(view, 2)) === 'Continuous scroll') {
      var round = Number(deckInput(deckRow(view, 3)).value);
      deck.scroll_s = nearest(deckTimes.scroll, isFinite(round) && round > 0 ? round : 20);
      stepFields.forEach(function (key) { delete deck[key]; });
    } else {
      delete deck.scroll_s;
      var change = { Fade: 'fade', 'Slide across': 'across', 'Leave upward': 'up' }[deckPressed(deckRow(view, 4))];
      if (change) {
        deck.transition = change;
        var takes = Number(deckInput(deckRow(view, 5)).value);
        if (deckInput(deckRow(view, 5)).value !== '' && isFinite(takes)) deck.transition_s = nearest(deckTimes.change, takes);
      } else { delete deck.transition; delete deck.transition_s; }
      if (deckInput(deckRow(view, 6)).checked) deck.peek = true; else delete deck.peek;
      var wait = Number(deckInput(deckRow(view, 7)).value);
      if (deckInput(deckRow(view, 7)).value !== '' && isFinite(wait) && wait > 0) {
        deck.start_s = nearest(deckTimes.start, wait);
      } else delete deck.start_s;
      var nav = { Arrows: 'arrows', 'Swipe only': 'swipe' }[deckPressed(deckRow(view, 8))];
      if (nav) deck.nav = nav; else delete deck.nav;
      if (deckInput(deckRow(view, 9)).checked) deck.pause_while_touched = true; else delete deck.pause_while_touched;
    }
    return { deck: deck, swipe: deckInput(deckRow(view, 1)).checked };
  }
  window.__LG_INSPECTOR__.widget('r6-p11', {
    mount: function (slot, ctx) {
      slot.reviewsDeck = { rows: ctx.covered };
      slot.addEventListener('click', function (event) {
        var button = event.target.closest('[data-r6-deck-slides]');
        if (!button || button.disabled) return;
        Array.prototype.forEach.call(slot.querySelectorAll('[data-r6-deck-slides]'), function (other) {
          other.setAttribute('aria-pressed', String(other === button));
        });
        if (button.getAttribute('data-r6-deck-slides') === 'on' && !deckInput(deckRow(slot.reviewsDeck, 0)).value) {
          deckInput(deckRow(slot.reviewsDeck, 0)).value = '4';
        }
      });
    },
    populate: function (record, slot) {
      var view = slot.reviewsDeck;
      var stored = readPath(record, 'props.dyn.show_as');
      view.stored = stored === undefined ? undefined : JSON.stringify(stored);
      view.deck = stored && typeof stored === 'object' ? cloneRecord(stored) : cloneRecord(deckDefault);
      view.swipe = readPath(record, 'props.phone_swipe') !== false;
      view.layout = readPath(record, 'props.layout') || 'stack';
      deckShow(slot);
    },
    collect: function (scratch, slot) {
      var view = slot.reviewsDeck;
      var next = deckRead(slot);
      var deck = JSON.stringify(next.deck);
      var base = view.stored === undefined ? JSON.stringify(deckDefault) : view.stored;
      if (deck !== base) writePath(scratch, 'props.dyn.show_as', next.deck);
      var swipe = readPath(scratch, 'props.phone_swipe') !== false;
      if (next.swipe !== swipe) writePath(scratch, 'props.phone_swipe', next.swipe ? undefined : false);
    }
  });`,
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// r6-p11-2 — the answer toast's own settings (props.dyn.answer_toast on the question, r6-p11/toast-model.ts). The view
// opens on the question (spec/motion/part-answer-toast.ts). Absent fields follow the funnel default (Short messages).
// Chip rows: catalogue label -> stored value (absent = the label mapped to undefined, or nothing pressed).
const TOAST_CHIPS: Record<string, { field: string; map: Record<string, unknown> }> = {
  [T + "style/corners"]: { field: "corners", map: { "Funnel default": null, Rounded: "rounded", Pill: "pill", Square: "square" } },
  [T + "style/position"]: { field: "position",
    map: { "Under the answers": "inline", "Top of the screen": "top", "Bottom of the screen": "bottom" } },
  [T + "style/width-in-its-row"]: { field: "width",
    map: { Auto: null, Small: "s", Medium: "m", Large: "l", Full: "full" } },
  [T + "style/more-placement/height"]: { field: "height",
    map: { Auto: null, Small: "s", Medium: "m", Large: "l", "Custom (drag the edge)": "custom" } },
  [T + "style/more-placement/side-by-side-with-the-next-part"]: { field: "beside_next",
    map: { No: null, "Yes (up to 3 in a row)": true } },
  [T + "style/more-placement/pull-up-over-the-part-above"]: { field: "pull_up",
    map: { None: null, Small: "sm", Medium: "md", Large: "lg" } },
  [T + "style/more-placement/space-above-and-below-overrides-the-section-gap"]: { field: "space",
    map: { "Section gap": null, None: "none", "Extra small": "xs", Small: "s", Medium: "m", Large: "l", "Extra large": "xl" } },
  [T + "animation/how-it-appears"]: { field: "appear",
    map: { "Funnel default": null, None: "none", "Fade up": "fade_up", "Rise from the bottom": "rise_bottom", Pop: "pop" } },
  [T + "animation/how-it-leaves"]: { field: "leave",
    map: { "Fade out": "fade_out", "Drop down": "drop_down", "Stays until the screen changes": "stays" } },
};
const TOAST_LOOK_FIELDS = ["look", "corners", "position", "width", "height", "height_px", "beside_next", "nudge", "pull_up", "space",
  "appear", "stays_s", "leave", ...Object.keys(TOAST_COLOUR_ROWS), "text_size_px"];
// The theme's Short messages (dynamic/l5/looks.ts TOAST_OPTIONS) that a toast look can become the funnel default for.
const THEME_TOAST = { look: "style", corners: "corner", position: "place", appear: "appear", leave: "leave",
  bar_colour: "bar_colour", icon_colour: "icon_colour" };
// The question types whose after_answer editor draws the toast's messages (spec/motion/part-answer-toast.ts toastViewOf).
function toastTypes(): readonly string[] {
  const target = afterAnswerEditors.find(group => group.key === "after_answer")?.target;
  return target?.kind === "component" && target.forTypes !== "*" ? target.forTypes : [];
}

registerInspectorWidget({
  id: "r6-p11-2",
  lane: "4",
  owns: ["props.dyn.answer_toast", "props.dyn.after_answer"],
  source: {
    kind: "script",
    html: () => `<div class="studio-segmented lg-insp-pics" role="group" aria-label="Local look">` +
      ["Soft", "Solid", "Outline"].map(label => `<button type="button" data-r6-toast-look="${label.toLowerCase()}" ` +
        `aria-pressed="false">${label}</button>`).join("") + `</div>` +
      `<p class="form-help" data-r6-toast-default>Funnel default (Part and motion defaults › Short messages)</p>`,
    script: SHARED_SCRIPT + `
  ${SAVE_FETCH}
  var toastChips = ${JSON.stringify(TOAST_CHIPS)};
  var toastColours = ${JSON.stringify(TOAST_COLOUR_ROWS)};
  var toastSizeRow = ${JSON.stringify(TOAST_TEXT_SIZE_ROW)};
  var toastLookFields = ${JSON.stringify(TOAST_LOOK_FIELDS)};
  var themeToast = ${JSON.stringify(THEME_TOAST)};
  var toastLimits = { nudge: ${TOAST_NUDGE_MAX}, heightMin: ${TOAST_HEIGHT_PX.min}, heightMax: ${TOAST_HEIGHT_PX.max},
    staysMin: ${TOAST_STAYS.min}, staysMax: ${TOAST_STAYS.max}, text: ${JSON.stringify(TOAST_TEXT_PX)} };
  var T = ${JSON.stringify(T)};
  var toastTypes = ${JSON.stringify(toastTypes())};
  var savedLookPrefix = 'Saved toast look';
  // Z2: "After an answer to" lists this screen's questions that can show a toast, the open one selected. One without a
  // message after an answer is listed but cannot be picked (its toast would have nothing to style).
  function hasMessage(part) {
    var after = part.props && part.props.dyn && part.props.dyn.after_answer;
    var messages = after && (after.then === 'message_move' || after.then === 'message_stay') && after.messages;
    return !!messages && typeof messages === 'object' && !Array.isArray(messages) && Object.keys(messages).length > 0;
  }
  function drawFollows(view, record) {
    var row = view.rows[T + 'content/after-an-answer-to'];
    var select = row && row.querySelector('select');
    if (!select) return;
    var state = window.__LG_INSPECTOR__.studio && window.__LG_INSPECTOR__.studio.state && window.__LG_INSPECTOR__.studio.state();
    var questions = [];
    (function walk(parts) {
      (Array.isArray(parts) ? parts : []).forEach(function (part) {
        if (!part || typeof part !== 'object') return;
        if (part.question_id && toastTypes.indexOf(part.type) !== -1) questions.push(part);
        walk(part.children);
      });
    })(state && state.content && state.content.components);
    if (record && record.question_id && !questions.some(function (part) { return part.question_id === record.question_id; })) questions.unshift(record);
    select.setAttribute('data-entry-list', '');
    select.textContent = '';
    questions.forEach(function (part) {
      var props = part.props || {};
      var name = (props.dyn && typeof props.dyn.name === 'string' && props.dyn.name.trim()) || props.label || props.title || 'Answers';
      var current = record && part.question_id === record.question_id;
      var option = tEl('option', name + (current || hasMessage(part) ? ' (this screen)' : ' (add a message after an answer first)'), { value: part.question_id });
      if (!current && !hasMessage(part)) option.disabled = true;
      if (current) option.selected = true;
      select.appendChild(option);
    });
    select.disabled = !questions.length;
    select.removeAttribute('data-insp-owner-disabled');
    view.follows = record && record.question_id;
  }
  function tExtra(row, name) {
    var box = row.querySelector('[data-r6-toast-extra="' + name + '"]');
    if (!box) { box = tEl('div', '', { 'data-r6-toast-extra': name }); row.appendChild(box); }
    return box;
  }
  function tSay(view, text, refused) {
    view.status.setAttribute('role', refused ? 'alert' : 'status');
    view.status.textContent = text || ''; }
  function toastEdit(view) {
    view.edited = true;
    window.__LG_INSPECTOR__.onInput(view.controlId);
  }
  function drawEvents(view) {
    var host = view.rows[T + 'action/events-it-sends'];
    var list = host && host.querySelector('ul');
    if (!list) return;
    list.textContent = '';
    (view.toast.events || []).forEach(function (event, index) {
      var row = tEl('li', '', { 'data-r6-toast-event': String(index) });
      row.className = 'studio-pair';
      var name = tEl('input', '', { type: 'text', 'aria-label': 'Event ' + (index + 1) + ' name', placeholder: 'Event name' });
      name.className = 'form-input';
      name.value = event.name || '';
      var label = tEl('input', '', { type: 'text', 'aria-label': 'Event ' + (index + 1) + ' label', placeholder: 'Label in reports' });
      label.className = 'form-input';
      label.value = event.label || '';
      [name, label].forEach(function (input, column) {
        input.setAttribute('data-r6-toast-own', '');
        input.addEventListener('input', function (e) {
          e.stopPropagation();
          var events = view.toast.events.slice();
          var copy = { name: name.value };
          if (label.value) copy.label = label.value;
          events[index] = copy;
          view.toast.events = events;
          toastEdit(view);
        });
      });
      row.appendChild(name);
      row.appendChild(label);
      tButton(row, 'Remove', 'Remove event ' + (index + 1), function () {
        var events = view.toast.events.filter(function (_, at) { return at !== index; });
        if (events.length) view.toast.events = events; else delete view.toast.events;
        drawEvents(view);
        toastEdit(view);
      });
      list.appendChild(row);
    });
    var add = list.parentNode.querySelector('[data-r6-toast-add-event]');
    if (!add) {
      add = tButton(list.parentNode, '+ Add event', 'Add an event', function () {
        var events = (view.toast.events || []).slice();
        if (events.length >= 5) { tSay(view, 'Keep up to 5 events.'); return; }
        events.push({ name: 'Toast shown' });
        view.toast.events = events;
        drawEvents(view);
        toastEdit(view);
      });
      add.setAttribute('data-r6-toast-add-event', '');
    }
  }
  function drawNudge(view) {
    var row = view.rows[T + 'style/more-placement/fine-tune-position-up-to-48-px-each-way'];
    if (!row) return;
    var nudge = window.__LG_INSPECTOR__.positionOf(view.toast.nudge, 4);
    tExtra(row, 'nudge').textContent = window.__LG_INSPECTOR__.positionText(nudge, true);
  }
  function drawHeight(view) {
    var row = view.rows[T + 'style/more-placement/height'];
    if (!row) return;
    var box = tExtra(row, 'height');
    box.textContent = '';
    if (view.toast.height !== 'custom') return;
    var edge = tEl('div', 'Drag the bottom edge', { 'data-r6-toast-drag': '', role: 'slider', tabindex: '0',
      'aria-label': 'Toast height', 'aria-valuemin': String(toastLimits.heightMin), 'aria-valuemax': String(toastLimits.heightMax) });
    var px = view.toast.height_px || 56;
    edge.setAttribute('aria-valuenow', String(px));
    edge.style.cssText = 'resize:vertical;overflow:hidden;box-sizing:border-box;border:1px dashed currentColor;border-radius:8px;' +
      'padding:4px 8px;min-height:' + toastLimits.heightMin + 'px;max-height:' + toastLimits.heightMax + 'px;height:' + px + 'px';
    var readout = tEl('span', px + ' px', { 'data-r6-toast-height': '' });
    function take(height) {
      height = Math.max(toastLimits.heightMin, Math.min(toastLimits.heightMax, Math.round(height)));
      if (height === view.toast.height_px) return;
      view.toast.height_px = height;
      edge.setAttribute('aria-valuenow', String(height));
      readout.textContent = height + ' px';
      toastEdit(view);
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(function () { if (edge.isConnected && edge.offsetHeight) take(edge.offsetHeight); }).observe(edge);
    edge.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      var next = (view.toast.height_px || px) + (event.key === 'ArrowDown' ? 4 : -4);
      edge.style.height = next + 'px';
      take(next);
    });
    box.appendChild(edge);
    box.appendChild(readout);
    if (!view.toast.height_px) { view.toast.height_px = px; }
  }
  function drawRaw(view, open) {
    var row = view.rows[T + 'content/advanced/raw-part-data'];
    if (!row) return;
    var box = tExtra(row, 'raw');
    box.textContent = '';
    if (!open) return;
    var data = { after_answer: view.afterAnswer, answer_toast: view.toast };
    var area = tEl('textarea', '', { 'aria-label': 'Raw toast data', rows: '10', 'data-r6-toast-own': '' });
    area.className = 'form-input';
    area.value = JSON.stringify(data, null, 2);
    area.readOnly = open === 'view';
    box.appendChild(area);
    if (open !== 'edit') return;
    tButton(box, 'Apply', 'Apply the raw toast data', function () {
      var parsed;
      try { parsed = JSON.parse(area.value); } catch (error) { tSay(view, 'Raw data must be valid JSON.'); return; }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).some(function (key) {
        return key !== 'after_answer' && key !== 'answer_toast';
      })) { tSay(view, 'Raw data holds only after_answer and answer_toast.'); return; }
      return window.__studio.messages.confirmStep({ title: 'Replace this toast’s settings with the raw data?',
        body: 'Save checks it before writing.', confirm: 'Replace', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) { return; }
        view.afterAnswer = parsed.after_answer;
        view.rawAfterAnswer = true;
        view.toast = parsed.answer_toast && typeof parsed.answer_toast === 'object' ? parsed.answer_toast : {};
        toastShow(view);
        tSay(view, 'Raw data applied. Save to keep it.');
        toastEdit(view);
      });
    });
  }
  function toastShow(view) {
    var toast = view.toast;
    Array.prototype.forEach.call(view.slot.querySelectorAll('[data-r6-toast-look]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-r6-toast-look') === toast.look));
    });
    view.slot.querySelector('[data-r6-toast-default]').hidden = !!toast.look;
    Object.keys(toastColours).forEach(function (key) {
      var row = view.rows[toastColours[key]];
      var select = row && row.querySelector('select');
      if (!select) return;
      if (!select.querySelector('[data-insp-absent]')) {
        select.appendChild(tEl('option', 'Funnel default', { value: '', 'data-insp-absent': '' }));
      }
      var setColour = window.__LG_INSPECTOR__.setColour;
      if (setColour) setColour(select, toast[key] || '');
      else select.value = toast[key] || '';
    });
    var size = view.rows[toastSizeRow] && view.rows[toastSizeRow].querySelector('input');
    if (size) {
      size.min = String(toastLimits.text.min);
      size.max = String(toastLimits.text.max);
      size.step = '1';
      size.value = toast.text_size_px === undefined ? '' : String(toast.text_size_px);
    }
    Object.keys(toastChips).forEach(function (id) {
      var row = view.rows[id];
      if (!row) return;
      var chip = toastChips[id];
      var label = Object.keys(chip.map).find(function (key) {
        var stored = chip.map[key];
        return stored === null ? toast[chip.field] === undefined : stored === toast[chip.field];
      });
      Array.prototype.forEach.call(row.querySelectorAll('[data-insp-option]'), function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
      });
      var hint = tExtra(row, 'default');
      hint.className = 'form-help';
      hint.textContent = label === undefined ? 'Funnel default' : '';
      if (label === undefined && ['space', 'pull_up', 'beside_next'].indexOf(chip.field) >= 0) {
        // The space list already shows its disabled Own option.
        hint.textContent = chip.field === 'space' ? '' : 'Custom (kept)';
        if (!hint.clearOnPick) {
          hint.clearOnPick = function (event) { if (event.target.closest('[data-insp-option]')) hint.textContent = ''; };
          row.addEventListener('click', hint.clearOnPick);
        }
      }
    });
    var stays = view.rows[T + 'animation/stays-for'];
    if (stays) {
      var input = stays.querySelector('input');
      input.value = toast.stays_s === undefined ? '' : String(toast.stays_s);
      input.placeholder = 'Funnel default';
      input.min = String(toastLimits.staysMin);
      input.max = String(toastLimits.staysMax);
      input.step = '0.1';
    }
    var name = view.rows[T + 'action/name-in-reports'];
    if (name) name.querySelector('input').value = toast.name || '';
    var rule = view.rows[T + 'action/show-when'];
    if (rule) {
      var host = rule.querySelector('[data-insp-widget-slot]') || rule;
      drawRule(host, toast.show_when, function (next) {
        if (next === undefined) delete view.toast.show_when; else view.toast.show_when = next;
        toastEdit(view);
      }, 'Show the toast');
    }
    drawEvents(view);
    drawNudge(view);
    drawHeight(view);
  }
  // Rows the engine draws (chips, number, text) are read back at collect.
  function toastRead(view) {
    var toast = cloneRecord(view.toast);
    Object.keys(toastColours).forEach(function (key) {
      var row = view.rows[toastColours[key]];
      var select = row && row.querySelector('select');
      if (!select) return;
      if (select.value) toast[key] = select.value; else delete toast[key];
    });
    var size = view.rows[toastSizeRow] && view.rows[toastSizeRow].querySelector('input');
    if (size) {
      if (size.value === '') delete toast.text_size_px;
      else if (isFinite(Number(size.value))) {
        toast.text_size_px = Math.max(toastLimits.text.min, Math.min(toastLimits.text.max, Math.round(Number(size.value))));
      }
    }
    Object.keys(toastChips).forEach(function (id) {
      var row = view.rows[id];
      var pressed = row && row.querySelector('[data-insp-option][aria-pressed="true"]');
      if (!pressed) return;
      var stored = toastChips[id].map[pressed.getAttribute('data-insp-option')];
      if (stored === undefined) return;
      if (stored === null) delete toast[toastChips[id].field]; else toast[toastChips[id].field] = stored;
    });
    if (toast.height !== 'custom') delete toast.height_px;
    else if (!toast.height_px) toast.height_px = 56; // collect can run before drawHeight
    var stays = view.rows[T + 'animation/stays-for'];
    var seconds = stays ? stays.querySelector('input').value.trim() : '';
    if (seconds === '') delete toast.stays_s;
    else if (isFinite(Number(seconds))) {
      toast.stays_s = Math.max(toastLimits.staysMin, Math.min(toastLimits.staysMax, Math.round(Number(seconds) * 10) / 10));
    }
    var name = view.rows[T + 'action/name-in-reports'];
    var text = name ? name.querySelector('input').value.trim().slice(0, 80) : '';
    if (text) toast.name = text; else delete toast.name;
    if (toast.events) toast.events = toast.events.filter(function (event) { return event.name && event.name.trim(); });
    if (toast.events && !toast.events.length) delete toast.events;
    return toast;
  }
  function nudgeBy(view, dx, dy) {
    var toast = toastRead(view);
    var nudge = window.__LG_INSPECTOR__.positionOf(toast.nudge, 4);
    var next = dx === null ? { x: 0, y: 0 } : {
      x: Math.max(-toastLimits.nudge, Math.min(toastLimits.nudge, nudge.x + dx)),
      y: Math.max(-toastLimits.nudge, Math.min(toastLimits.nudge, nudge.y + dy)) };
    if (next.x === 0 && next.y === 0) delete view.toast.nudge; else view.toast.nudge = next;
    drawNudge(view);
    toastEdit(view);
  }
  function valueButton(view, format) {
    // The message editor above (dynamic/l2/after-answer.ts) inserts values; open its picker on the message last used.
    var panelEl = view.slot.closest('[data-insp-entry]');
    var fields = panelEl ? panelEl.querySelectorAll('[data-l2="after-message"]') : [];
    var field = view.lastMessage && view.lastMessage.isConnected ? view.lastMessage : null;
    if (!field && format) field = Array.prototype.find.call(fields, function (item) { return /\\{\\{v:/.test(item.value); }) || null;
    if (!field) field = fields[0] || null;
    var picker = field && panelEl.querySelector('[data-dyn-var-target="' + field.id + '"]');
    if (!picker) { tSay(view, 'Add a message for an answer first (Message for each answer).'); return; }
    if (format && !/\\{\\{v:/.test(field.value)) { tSay(view, 'Insert a value first, then pick its format.'); return; }
    tSay(view, format ? 'Pick the value again to choose its format.' : '');
    picker.click();
  }
  function libraryCall(path, init, seen) {
    return fetch('/api/admin/leadgen/' + path, init).then(function (response) {
      if (seen) seen.tag = response.headers.get('ETag');
      return response.json().catch(function () { return null; }).then(function (body) {
        if (!response.ok) throw new Error([(body && (body.error || body.message)) || ('HTTP ' + response.status)]
          .concat(body && body.fields ? Object.keys(body.fields).map(function (key) { return body.fields[key]; }) : []).join(' '));
        return body;
      });
    });
  }
  function stripValue(id) { var el = document.getElementById(id); return el ? el.value : undefined; }
  function savedLooks(view, apply) {
    var row = view.rows[T + 'content/advanced/saved-looks'];
    var box = tExtra(row, 'looks');
    box.textContent = '';
    if (apply) {
      tSay(view, 'Loading saved looks…');
      libraryCall('sections?search=' + encodeURIComponent(savedLookPrefix) + '&status=active&page_size=100',
        { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (body) {
        var items = (body && Array.isArray(body.items) ? body.items : []).filter(function (item) {
          return String(item.section_name || '').indexOf(savedLookPrefix) === 0;
        });
        tSay(view, items.length ? '' : 'No saved toast looks yet.');
        items.forEach(function (item) {
          var parts = item.content_json && item.content_json.components || [];
          var look = parts[0] && parts[0].props && parts[0].props.dyn && parts[0].props.dyn.answer_toast;
          if (!look) return;
          tButton(box, String(item.section_name).slice(savedLookPrefix.length + 3) || item.public_id, 'Apply ' + item.section_name, function () {
            toastLookFields.forEach(function (key) { if (look[key] === undefined) delete view.toast[key]; else view.toast[key] = cloneRecord(look[key]); });
            box.textContent = '';
            toastShow(view);
            tSay(view, 'Applied “' + item.section_name + '”. Save to keep it.');
            toastEdit(view);
          });
        });
      }).catch(function (error) { tSay(view, error.message || 'Saved looks could not be loaded.', true); });
      return;
    }
    var input = tEl('input', '', { type: 'text', 'aria-label': 'Name for the saved toast look', placeholder: 'Name', 'data-r6-toast-own': '' });
    input.className = 'form-input';
    box.appendChild(input);
    tButton(box, 'Save look', 'Save this toast look to the library', function () {
      var name = input.value.trim();
      if (!name) { tSay(view, 'Give the look a name.', true); return; }
      var toast = toastRead(view);
      var look = {};
      toastLookFields.forEach(function (key) { if (toast[key] !== undefined) look[key] = toast[key]; });
      if (!Object.keys(look).length) { tSay(view, 'Pick a look first.', true); return; }
      var source = sessions.part ? draftRecord(sessions.part) : activeRecord;
      var node = cloneRecord(source);
      node.props = node.props || {};
      var after = readPath(source, 'props.dyn.after_answer');
      node.props.dyn = after === undefined ? { answer_toast: look } : { after_answer: cloneRecord(after), answer_toast: look };
      var title = savedLookPrefix + ' · ' + name;
      var body = { section_name: title, headline_text: title, activity: stripValue('lg-section-activity'),
        vertical: stripValue('lg-section-vertical'), status: 'active', content_json: { components: [node] } };
      tSay(view, 'Saving…');
      libraryCall('sections', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) })
        .then(function () { box.textContent = ''; tSay(view, 'Saved as “' + title + '”.'); })
        .catch(function (error) { tSay(view, error.message || 'The look could not be saved.', true); });
    });
  }
  var funnelOwnBody = ${embedFn(funnelOwnBody)};
  // The same words as every other part's box (r6/m02.ts).
  function funnelLabels(row) {
    var words = ${JSON.stringify([FUNNEL_LOOK_HEADING, USE_CAPTION, RESET_CAPTION])};
    [row.querySelector('.form-label')].concat(Array.prototype.slice.call(row.querySelectorAll('[data-insp-action]'))).forEach(function (item, at) {
      if (item && words[at]) item.textContent = words[at];
    });
  }
  var toastVersion = ${JSON.stringify(LOOK_VERSION)};
  function ownToast(reply) {
    var theme = reply.theme || {}, own = theme.theme_id ? reply.own : theme;
    return own && own.dyn && own.dyn.toast;
  }
  function toastRevision(reply) {
    return JSON.stringify([reply.theme && reply.theme.theme_id, ownToast(reply)]);
  }
  function toastUrl(funnel) {
    return '/api/admin/leadgen/funnels/' + encodeURIComponent(funnel.public_id) + '/theme';
  }
  function readToastTheme(url) {
    return saveFetch(url, { headers: toastVersion }).then(function (reply) {
      var tag = reply.headers.get('ETag');
      if (!reply.ok || !tag) throw 0;
      return reply.json().then(function (body) {
        if (!body || !('theme' in body)) throw 0;
        return { tag: tag, body: body };
      });
    });
  }
  function funnelLook(view, reset) {
    var toast = toastRead(view);
    if (reset) {
      view.toast = toast;
      Object.keys(themeToast).forEach(function (key) { delete view.toast[key]; });
      delete view.toast.text_size_px;
      toastShow(view);
      toastEdit(view);
      // Order 95: the funnel's own message look (on a saved theme it stands beside it, else in the funnel's theme) or the theme.
      var said = 'Follows the theme now. Save to keep it.', find = window.__LG_INSPECTOR__.funnelContext;
      if (!find) { tSay(view, said); return; }
      tSay(view, 'Reset. Save to keep it.');
      var shown = view.status.textContent;
      find().then(function (funnel) {
        if (!funnel) return said;
        return libraryCall('funnels/' + encodeURIComponent(funnel.public_id) + '/theme', { credentials: 'same-origin' }).then(function (reply) {
          var theme = reply.theme || {}, values = theme.theme_id ? reply.own : theme;
          var toast = values && values.dyn && values.dyn.toast;
          return toast && Object.keys(toast).length ? 'Follows the whole funnel look now. Save to keep it.' : said;
        });
      }).then(function (text) {
        // Another press may have said something since.
        if (view.status.textContent === shown) tSay(view, text);
      }, function () {});
      return;
    }
    var picked = Object.keys(themeToast).filter(function (key) { return toast[key] !== undefined; });
    if (!picked.length) { tSay(view, 'Change the style of this part first.', true); return; }
    if (view.promoting) return;
    var save = document.getElementById('lg-section-save');
    var studio = window.__LG_INSPECTOR__.studio;
    if (save && (!save.disabled || (studio && studio.sectionSaveBusy && studio.sectionSaveBusy()))) { tSay(view, 'Save the section first, then use its look.', true); return; }
    var values = {};
    picked.forEach(function (key) { values[themeToast[key]] = toast[key]; });
    view.promoting = true;
    var url, sent;
    function matches(reply, asked) {
      var stored = ownToast(reply);
      return stored && Object.keys(asked).every(function (key) { return stored[key] === asked[key]; });
    }
    function promote(current) {
      var reply = current.body, id = reply.theme && reply.theme.theme_id;
      if (view.pendingLook) {
        if (!matches(reply, view.pendingLook.values) && view.pendingLook.tag !== current.tag) throw 412;
        view.pendingLook = null;
        if (matches(reply, values)) return reply;
      } else if (view.openedToast && view.openedToast !== toastRevision(reply)) {
        throw 412;
      }
      var saved = id ? saveFetch('/api/admin/leadgen/themes/' + encodeURIComponent(id)).then(function (response) {
        if (response.status === 404) return null;
        if (!response.ok) throw 0;
        return response.json().then(function (body) { if (!body.item) throw 0; return body.item; });
      }) : Promise.resolve(null);
      return saved.then(function (record) {
        sent = funnelOwnBody(reply, record, { dyn: { toast: values } });
        view.pendingLook = { tag: current.tag, values: values };
        return saveFetch(url, { method: 'PUT',
          headers: Object.assign({ 'Content-Type': 'application/json' }, toastVersion, { 'If-Match': current.tag }),
          body: JSON.stringify(sent) }).then(function (response) {
          if (!response.ok) throw response.status;
          if (!response.headers.get('ETag')) throw 0;
          return response.json().then(function (body) { if (!body || !('theme' in body)) throw 0; return body; });
        }).catch(function (status) {
          if (status >= 400 && status < 500) { view.pendingLook = null; throw status; }
          return readToastTheme(url).then(function (after) { if (!matches(after.body, values)) throw 0; return after.body; });
        });
      });
    }
    window.__LG_INSPECTOR__.funnelContext().then(function (funnel) {
      if (!funnel) { tSay(view, 'Add this section to a funnel first.', true); return; }
      url = toastUrl(funnel);
      var name = funnel.funnel_name || funnel.public_id;
      return window.__studio.messages.confirmStep({ title: 'Use this look for every answer toast in ' + name + '?',
        body: 'Parts with their own look keep it.', confirm: 'Use', cancel: 'Cancel' }).then(function (yes) {
        if (!yes) return;
        tSay(view, 'Saving…');
        return Promise.resolve(view.openingToast).then(function () { return readToastTheme(url); }).then(promote);
      });
    }).then(function (stored) {
      if (!stored) return;
      view.openedToast = toastRevision(stored);
      view.pendingLook = null;
      if (window.__LG_INSPECTOR__.rereadTheme) window.__LG_INSPECTOR__.rereadTheme(sent ? sent.theme_json : {}, { dyn: { toast: values } });
      tSay(view, 'Saved for the whole funnel.');
    }, function (status) {
      if (status === 412) view.pendingLook = null;
      tSay(view, status === 412 ? ${JSON.stringify(CHANGED_ELSEWHERE)} :
        view.pendingLook ? 'Save not confirmed. Try again.' : 'Not saved. Try again.', true);
    }).finally(function () { view.promoting = false; });
  }
  window.__LG_INSPECTOR__.widget('r6-p11-2', {
    mount: function (slot, ctx) {
      var view = slot.answerToast = { slot: slot, rows: ctx.covered, controlId: ctx.controlId };
      view.status = tEl('p', '', { role: 'status', 'data-r6-toast-status': '' });
      view.status.className = 'form-help';
      slot.appendChild(view.status);
      slot.addEventListener('click', function (event) {
        var button = event.target.closest('[data-r6-toast-look]');
        if (!button) return;
        view.toast = toastRead(view);
        view.toast.look = button.getAttribute('data-r6-toast-look');
        toastShow(view);
        // FULL-FP: a picked look is an edit of the part (Save turns on, collect writes it).
        toastEdit(view);
      });
      var follows = view.rows[T + 'content/after-an-answer-to'];
      var followsSelect = follows && follows.querySelector('select');
      if (followsSelect) followsSelect.addEventListener('change', function (event) {
        event.stopPropagation();
        var id = followsSelect.value;
        if (!id || id === view.follows) return;
        // Open that question's toast (the same outline row a click opens); this is a view change, never an edit.
        var open = document.querySelector('[data-outline-view="part-answer-toast"][data-outline-for="' + id + '"]');
        if (open) open.click();
        else followsSelect.value = view.follows || '';
      }, true);
      var panelEl = slot.closest('[data-insp-entry]');
      if (panelEl) panelEl.addEventListener('focusin', function (event) {
        if (event.target.matches && event.target.matches('[data-l2="after-message"], .l2-message-parts textarea')) {
          var row = event.target.closest('.l2-message-row');
          view.lastMessage = row ? row.querySelector('[data-l2="after-message"]') : event.target;
        }
      });
      function onRow(id, handler) {
        var row = view.rows[id];
        if (!row) return;
        row.addEventListener('click', function (event) {
          var button = event.target.closest('[data-insp-action]');
          if (!button || button.disabled) return;
          handler(button.getAttribute('data-studio-caption') || button.textContent.trim());
        });
      }
      onRow(T + 'style/more-placement/fine-tune-position-up-to-48-px-each-way', function (caption) {
        var steps = { '← 4 px': [-4, 0], '→ 4 px': [4, 0], '↑ 4 px': [0, -4], '↓ 4 px': [0, 4] };
        if (caption === 'Reset') nudgeBy(view, null, null);
        else if (steps[caption]) nudgeBy(view, steps[caption][0], steps[caption][1]);
      });
      onRow(T + 'content/values-from-answers', function (caption) { valueButton(view, caption !== '+ Value'); });
      onRow(T + 'content/advanced/raw-part-data', function (caption) { drawRaw(view, caption === 'View' ? 'view' : 'edit'); });
      onRow(T + 'content/advanced/saved-looks', function (caption) { savedLooks(view, caption === 'Apply a saved look'); });
      onRow(T + 'style/look-for-the-whole-funnel', function (caption) { funnelLook(view, caption === ${JSON.stringify(RESET_CAPTION)}); });
      var height = view.rows[T + 'style/more-placement/height'];
      if (height) height.addEventListener('click', function (event) {
        var option = event.target.closest('[data-insp-option]');
        if (!option) return;
        // The inspector presses the chip after this row's own listener; read it once the click is handled.
        setTimeout(function () { view.toast = toastRead(view); drawHeight(view); }, 0);
      });
    },
    populate: function (record, slot) {
      var view = slot.answerToast;
      var context = window.__LG_INSPECTOR__.funnelContext;
      if (!view.openingToast && context) {
        view.openingToast = context().then(function (funnel) {
          if (funnel) return readToastTheme(toastUrl(funnel)).then(function (current) {
            view.openedToast = toastRevision(current.body);
          });
        }).catch(function () { view.openingToast = null; });
      }
      var stored = readPath(record, 'props.dyn.answer_toast');
      view.loaded = stored === undefined ? '{}' : JSON.stringify(stored);
      view.toast = stored && typeof stored === 'object' && !Array.isArray(stored) ? cloneRecord(stored) : {};
      var after = readPath(record, 'props.dyn.after_answer');
      view.afterAnswer = after === undefined ? undefined : cloneRecord(after);
      view.rawAfterAnswer = false;
      view.edited = false;
      // studio-records.ts hides "Look for the whole funnel" on entries without funnel-default targets; this widget
      // writes the toast's funnel default (the theme's Short messages) itself.
      var whole = view.rows[T + 'style/look-for-the-whole-funnel'];
      if (whole) { whole.hidden = false; funnelLabels(whole); }
      if (!view.pendingLook) tSay(view, '');
      drawRaw(view, null);
      drawFollows(view, record);
      toastShow(view);
    },
    collect: function (scratch, slot) {
      var view = slot.answerToast;
      var toast = toastRead(view);
      if (JSON.stringify(toast) !== view.loaded) {
        writePath(scratch, 'props.dyn.answer_toast', Object.keys(toast).length ? toast : undefined);
      }
      if (view.rawAfterAnswer) writePath(scratch, 'props.dyn.after_answer', view.afterAnswer);
    }
  });`,
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// r6-p11-3 — Reviews › Content › Reviews (each row's stars, text, name, photo, date, country, verified tag; K7a-58) and
// Action › Show a review only when (each row's own rule, K7a-23). One draft of props.reviews serves both rows.

registerInspectorWidget({
  id: "r6-p11-3",
  lane: "4",
  owns: ["props.reviews"],
  source: {
    kind: "script",
    html: () => `<ol data-r6-reviews></ol><p class="form-help" role="status" data-r6-reviews-status></p>`,
    script: SHARED_SCRIPT + `
  var reviewStars = ${JSON.stringify(RATING_STARS)};
  var reviewMax = ${MAX_SHOWN};
  var reviewRules = ${JSON.stringify(REVIEWS_RULES)};
  function rvEl(tag, text, attrs) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    Object.keys(attrs || {}).forEach(function (key) { el.setAttribute(key, attrs[key]); });
    return el;
  }
  function rvButton(parent, text, label, act) {
    var b = rvEl('button', text, { type: 'button', 'aria-label': label });
    b.className = 'btn btn-sm btn-outline';
    b.addEventListener('click', function (event) { event.stopPropagation(); act(); });
    parent.appendChild(b);
    return b;
  }
  function rvEdited(view) { view.edited = true; window.__LG_INSPECTOR__.onInput(view.controlId); }
  function rvText(view, parent, review, key, label, index, multi) {
    var input = rvEl(multi ? 'textarea' : 'input', '', { 'aria-label': label + ' ' + (index + 1), placeholder: label });
    if (!multi) input.setAttribute('type', 'text');
    if (multi) input.rows = 2;
    input.className = 'form-input';
    input.value = typeof review[key] === 'string' ? review[key] : '';
    input.addEventListener('input', function (event) {
      event.stopPropagation();
      if (input.value === '' && (key === 'date' || key === 'country')) delete review[key];
      else review[key] = input.value;
      rvEdited(view);
    });
    var box = rvEl('label', '');
    box.appendChild(rvEl('span', label, { class: 'form-label' }));
    box.appendChild(input);
    parent.appendChild(box);
  }
  // The review photo comes from the Studio's picture picker, Upload or Library (as P02's answer pictures open it); the
  // row stores the picked media key (dynamic/reviews/model.ts accepts media keys only), never a typed file name.
  function rvPhoto(view, parent, review, index) {
    var box = rvEl('div', '', { 'data-r6-review-photo': String(index), role: 'group', 'aria-label': 'Photo ' + (index + 1) });
    box.appendChild(rvEl('span', 'Photo', { class: 'form-label' }));
    if (review.photo && typeof mediaSrc === 'function') {
      var preview = rvEl('img', '', { src: mediaSrc(review.photo), alt: '' });
      preview.style.cssText = 'display:block;width:40px;height:40px;border-radius:50%;object-fit:cover;margin:0 0 4px';
      box.appendChild(preview);
    }
    var service = window.__LG_INSPECTOR__.studio;
    var usable = !!(service && service.openMediaPicker);
    function open(action) {
      if (!usable) return;
      var owner = service.selected();
      var input = rvEl('input', '', { type: 'hidden' });
      input.value = review.photo || '';
      service.openMediaPicker({ input: input, onpick: function () {
        if (service.selected() !== owner || !input.value || view.rows[index] !== review) return;
        review.photo = input.value;
        rvDraw(view); rvEdited(view);
      } });
      var dialog = document.getElementById('lg-media-picker');
      var trigger = dialog && dialog.querySelector(action === 'Upload' ? '[data-ai-upload]' : '[data-picture-library]');
      var tab = trigger && trigger.closest('[role="tabpanel"]');
      var tabButton = tab && document.getElementById(tab.getAttribute('aria-labelledby'));
      if (tabButton) tabButton.click();
      if (action === 'Upload' && dialog && typeof dialog.chooseLibraryFiles === 'function') dialog.chooseLibraryFiles(true);
      else if (trigger) trigger.click();
    }
    var row = rvEl('div', '', { class: 'studio-pair' });
    var upload = rvButton(row, 'Upload', 'Upload photo ' + (index + 1), function () { open('Upload'); });
    upload.setAttribute('data-r6-review-photo-upload', String(index));
    var library = rvButton(row, 'Library', 'Choose photo ' + (index + 1) + ' from the Library', function () { open('Library'); });
    library.setAttribute('data-r6-review-photo-pick', String(index));
    if (!usable) upload.disabled = library.disabled = true;
    if (review.photo) {
      library.setAttribute('title', review.photo);
      rvButton(row, 'Remove photo', 'Remove photo ' + (index + 1), function () {
        delete review.photo;
        rvDraw(view); rvEdited(view);
      }).setAttribute('data-r6-review-photo-remove', String(index));
    }
    box.appendChild(row);
    parent.appendChild(box);
  }
  function rvDraw(view) {
    var list = view.slot.querySelector('[data-r6-reviews]');
    list.textContent = '';
    view.rows.forEach(function (review, index) {
      var item = rvEl('li', '', { 'data-r6-review': String(index) });
      var stars = rvEl('select', '', { 'aria-label': 'Stars ' + (index + 1) });
      stars.className = 'form-select';
      reviewStars.forEach(function (n) { stars.appendChild(rvEl('option', n + ' ★', { value: String(n) })); });
      stars.value = String(review.stars === undefined ? 5 : review.stars);
      stars.addEventListener('change', function (event) { event.stopPropagation(); review.stars = Number(stars.value); rvEdited(view); });
      var starBox = rvEl('label', '');
      starBox.appendChild(rvEl('span', 'Stars', { class: 'form-label' }));
      starBox.appendChild(stars);
      item.appendChild(starBox);
      rvText(view, item, review, 'text', 'Text', index, true);
      rvText(view, item, review, 'name', 'Name', index);
      rvPhoto(view, item, review, index);
      rvText(view, item, review, 'date', 'Date', index);
      rvText(view, item, review, 'country', 'Country', index);
      var verified = rvEl('input', '', { type: 'checkbox', 'aria-label': 'Verified tag ' + (index + 1) });
      verified.checked = review.verified === true;
      verified.addEventListener('change', function (event) {
        event.stopPropagation();
        if (verified.checked) review.verified = true; else delete review.verified;
        rvEdited(view);
      });
      var tag = rvEl('label', '');
      tag.appendChild(verified);
      tag.appendChild(rvEl('span', ' Verified tag'));
      item.appendChild(tag);
      var tools = rvEl('div', '', { class: 'studio-pair' });
      if (index > 0) rvButton(tools, '↑', 'Move review ' + (index + 1) + ' up', function () {
        view.rows.splice(index - 1, 0, view.rows.splice(index, 1)[0]); rvDraw(view); rvEdited(view);
      });
      if (index < view.rows.length - 1) rvButton(tools, '↓', 'Move review ' + (index + 1) + ' down', function () {
        view.rows.splice(index + 1, 0, view.rows.splice(index, 1)[0]); rvDraw(view); rvEdited(view);
      });
      if (view.rows.length > 1) rvButton(tools, 'Remove', 'Remove review ' + (index + 1), function () {
        view.rows.splice(index, 1); rvDraw(view); rvEdited(view);
      });
      item.appendChild(tools);
      list.appendChild(item);
    });
    var add = view.slot.querySelector('[data-r6-reviews-add]');
    if (!add) {
      add = rvButton(view.slot, '+ Add review', 'Add a review', function () {
        if (view.rows.length >= reviewMax) { view.status.textContent = 'Keep up to ' + reviewMax + ' reviews.'; return; }
        view.rows.push({ stars: 5, text: 'Review text', name: 'Reviewer name' });
        rvDraw(view); rvEdited(view);
      });
      add.setAttribute('data-r6-reviews-add', '');
    }
    rvRules(view);
  }
  function rvRules(view) {
    var row = view.covered[reviewRules];
    var body = row && row.querySelector('tbody');
    if (!body) return;
    body.textContent = '';
    view.rows.forEach(function (review, index) {
      var tr = rvEl('tr', '', { 'data-r6-review-rule': String(index) });
      tr.appendChild(rvEl('td', review.name || ('Review ' + (index + 1))));
      var cell = rvEl('td', '');
      tr.appendChild(cell);
      drawRule(cell, review.conditional, function (next) {
        if (next === undefined) delete review.conditional; else review.conditional = next;
        rvEdited(view);
      }, 'Show review ' + (index + 1));
      body.appendChild(tr);
    });
  }
  window.__LG_INSPECTOR__.widget('r6-p11-3', {
    mount: function (slot, ctx) {
      slot.reviewRows = { slot: slot, covered: ctx.covered, controlId: ctx.controlId,
        status: slot.querySelector('[data-r6-reviews-status]') };
    },
    populate: function (record, slot) {
      var view = slot.reviewRows;
      var rows = readPath(record, 'props.reviews');
      view.loaded = JSON.stringify(rows === undefined ? null : rows);
      view.rows = Array.isArray(rows) ? cloneRecord(rows) : [];
      view.edited = false;
      view.status.textContent = '';
      rvDraw(view);
    },
    collect: function (scratch, slot) {
      var view = slot.reviewRows;
      if (!view.edited || JSON.stringify(view.rows) === view.loaded) return;
      writePath(scratch, 'props.reviews', cloneRecord(view.rows));
    }
  });`,
  },
});
