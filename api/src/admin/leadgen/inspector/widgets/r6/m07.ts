// Inspector widgets of full-editor slice M07 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m07-ids.ts, in that order.
//
// Both edit one field inside a part's props.dyn.after_answer (validated by dynamic/l2/after-answer.ts) and leave
// every other after-answer setting exactly as stored:
//   r6-m07   Message when the answer is valid — after_answer.message_valid (K5a-20, SpanText {text, spans?}).
//   r6-m07-2 Message per answer — after_answer.messages (answer value → SpanText).
// The visitor runtime (dynamic/l2/client/after-answer.ts) already shows both. Messages keep their picked variables:
// the field is the same chip editor and "+ Variable" picker the After an answer editor uses.
import { escapeHtml } from "../../../../templates/layout";
import { MESSAGE_CHIPS_SCRIPT } from "../../../dynamic/l2/after-answer-message";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../../../dynamic/var-picker";
import { registerInspectorWidget } from "../../adapter";
import { CATALOGUE } from "../../catalogue.generated";
import type { CatalogueControl } from "../../types";
import { M07_MESSAGE_PER_ANSWER_WIDGET, M07_MESSAGE_VALID_WIDGET } from "./m07-ids";

const AFTER_ANSWER_OWNS = ["props.dyn.after_answer"] as const;
/** after-answer.ts readMessage: 1 to 300 characters. */
const MESSAGE_MAX = 300;

function catalogueControl(id: string): CatalogueControl | undefined {
  const entry = CATALOGUE.find(item => id.startsWith(item.id + "/"));
  const walk = (controls: readonly CatalogueControl[]): CatalogueControl | undefined => {
    for (const control of controls) {
      if (control.id === id) return control;
      const inner = control.items && walk(control.items);
      if (inner) return inner;
    }
    return undefined;
  };
  return entry && walk(entry.controls);
}

const validPlaceholder = catalogueControl("part-email/action/message-after-the-answer/message-when-the-answer-is-valid")
  ?.placeholder ?? "";
const perAnswer = catalogueControl("part-choice/action/message-after-an-answer/message-per-answer");
const [answerCol, messageCol] = perAnswer?.cols ?? ["Answer", "Message (can use answers)"];

const styles = `<style>
  [data-m07] .l2-message-row>[hidden],[data-m07] .l2-message-row>[aria-label="Inserted variables"]{display:none}
  [data-m07] .l2-message-parts:not([hidden]){display:flex;align-items:baseline;flex-wrap:wrap;min-height:3em;gap:.15em}
  [data-m07] .l2-message-parts textarea{field-sizing:content;min-width:1ch;max-width:100%;padding:0;border:0;background:none;color:inherit;font:inherit;resize:none}
  [data-m07] .l2-message-parts .badge{font:inherit;cursor:pointer}
  [data-m07] .m07-hidden-label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
  [data-m07] .m07-row{display:grid;grid-template-columns:minmax(5rem,30%) minmax(0,1fr);gap:.5rem;align-items:start;margin-bottom:.5rem}
  [data-m07] .m07-head{font-size:12px;font-weight:600}
  [data-m07] .m07-answer{overflow-wrap:anywhere;padding-top:.35rem}
</style>`;

// One message field: a plain textarea that becomes text + variable chips once a variable is picked.
function messageRow(label: string, hiddenLabel: boolean): string {
  return `<div class="form-group l2-message-row">
      <label class="${hiddenLabel ? "m07-hidden-label" : "form-label"}" data-m07-label>${escapeHtml(label)}</label>
      <textarea class="form-input" data-m07-message rows="2" maxlength="${MESSAGE_MAX}" placeholder="${escapeHtml(validPlaceholder)}"></textarea>
      <div class="form-input l2-message-parts" role="group" hidden></div>
      ${renderVarPickerButton("")}
    </div>`;
}

function validHtml(): string {
  return `${styles}<div data-m07="valid">${messageRow("Message when the answer is valid", true)}</div>`;
}

function perAnswerHtml(): string {
  return `${styles}<div data-m07="per-answer">
    <p class="form-help" data-m07-mode-note hidden>These messages show when “After an answer” is “Show a message, then move on” or “Show a message and stay”.</p>
    <div class="m07-row m07-head" aria-hidden="true"><span>${escapeHtml(answerCol!)}</span><span>${escapeHtml(messageCol!)}</span></div>
    <div data-m07-rows></div>
    <template data-m07-row-template><div class="m07-row"><span class="m07-answer" data-m07-answer></span>${messageRow("", true)}</div></template>
    <p class="form-help" data-m07-empty hidden>Add answers to this question first.</p>
  </div>`;
}

const SHARED_SCRIPT = `
  var m07Seq = 0;
  var m07Prefix = 'lg-m07-' + Math.random().toString(36).slice(2, 8) + '-';
  function own(record, key) {
    return record !== null && typeof record === 'object' && !Array.isArray(record) && Object.prototype.hasOwnProperty.call(record, key);
  }
  function addOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
    return option;
  }
  function quoteIdFor(root) {
    var owner = root.closest('[data-insp-quote-id], [data-quote-public-id], [data-quote-id], [data-lg-quote-id]');
    var id = owner && (owner.getAttribute('data-insp-quote-id') || owner.getAttribute('data-quote-public-id') ||
      owner.getAttribute('data-quote-id') || owner.getAttribute('data-lg-quote-id'));
    if (id) { return id; }
    var frame = document.querySelector('[data-frame-pick-quote]');
    if (frame && frame.value) { return frame.value; }
    return (window.location && new URLSearchParams(window.location.search).get('quote_id')) || '';
  }
  function afterAnswer(record) {
    var props = own(record, 'props') ? record.props : undefined;
    var dyn = own(props, 'dyn') ? props.dyn : undefined;
    return own(dyn, 'after_answer') && dyn.after_answer && typeof dyn.after_answer === 'object' ? dyn.after_answer : undefined;
  }
  // Same shape as the After an answer editor's readMessage: drop spans whose token is gone.
  function readMessage(field) {
    var text = field.value;
    if (!text.trim()) { return null; }
    var spans = {};
    try { spans = JSON.parse(field.getAttribute('data-dyn-spans') || '{}') || {}; } catch (error) { spans = {}; }
    Object.keys(spans).forEach(function (key) {
      if (text.indexOf('{{v:' + key + '}}') === -1) { delete spans[key]; }
    });
    return Object.keys(spans).length ? { text: text, spans: spans } : { text: text };
  }
  function savedText(message) {
    return message && typeof message === 'object' && typeof message.text === 'string' ? message : null;
  }
  // Fill a fresh copy of a message row and mount the chip editor on it.
  function mountRow(row, message, labelText) {
    var id = m07Prefix + (++m07Seq);
    var field = row.querySelector('[data-m07-message]');
    var label = row.querySelector('[data-m07-label]');
    var parts = row.querySelector('.l2-message-parts');
    var button = row.querySelector('[data-dyn-var-target]');
    field.setAttribute('id', id);
    label.setAttribute('id', id + '-label');
    if (labelText) { label.textContent = labelText; }
    parts.setAttribute('aria-labelledby', label.id);
    button.setAttribute('data-dyn-var-target', id);
    button.setAttribute('data-quote-id', quoteIdFor(row));
    button.addEventListener('click', function () { button.setAttribute('data-quote-id', quoteIdFor(row)); });
    var saved = savedText(message);
    field.value = saved ? saved.text : '';
    if (saved && saved.spans && typeof saved.spans === 'object') { field.setAttribute('data-dyn-spans', JSON.stringify(saved.spans)); }
    // A host without a full DOM (the inspector's script tests) keeps the plain textarea with its saved tokens.
    try { mountMessageChips(field, parts, label, button); } catch (error) { parts.hidden = true; field.hidden = false; }
    return field;
  }
  function namesFor(root) {
    try { loadMessageNames(root, quoteIdFor(root)); } catch (error) { /* names stay "Variable" */ }
  }
  function ensureAfterAnswer(record) {
    if (!own(record, 'props') || !record.props || typeof record.props !== 'object') { record.props = {}; }
    if (!own(record.props, 'dyn') || !record.props.dyn || typeof record.props.dyn !== 'object') { record.props.dyn = {}; }
    if (!afterAnswer(record)) { record.props.dyn.after_answer = {}; }
    return record.props.dyn.after_answer;
  }
  function dropEmptyAfterAnswer(record) {
    var config = afterAnswer(record);
    if (config && !Object.keys(config).length) { delete record.props.dyn.after_answer; }
  }
${MESSAGE_CHIPS_SCRIPT}
`;

const validScript = `
  var m07PickerReady = false;
  // The "+ Variable" dialog (dynamic/var-picker.ts) starts once, on the first real page that shows this field.
  function startPicker() {
    if (m07PickerReady || !document.head || !document.body || typeof window.HTMLDialogElement !== 'function') { return; }
    m07PickerReady = true;
    ${VAR_PICKER_SCRIPT}
  }
  widget(${JSON.stringify(M07_MESSAGE_VALID_WIDGET)}, {
    mount: startPicker,
    populate: function (record, slot) {
      var host = slot.querySelector('[data-m07="valid"]');
      if (!host.m07Template) { host.m07Template = host.querySelector('.l2-message-row').cloneNode(true); }
      host.textContent = '';
      var row = host.appendChild(host.m07Template.cloneNode(true));
      var config = afterAnswer(record);
      var field = mountRow(row, config && config.message_valid, '');
      slot.m07Field = field;
      slot.m07Loaded = JSON.stringify(readMessage(field));
      namesFor(host);
    },
    collect: function (record, slot) {
      var field = slot.m07Field;
      if (!field) { return; }
      var message = readMessage(field);
      if (JSON.stringify(message) === slot.m07Loaded) { return; }
      if (message) { ensureAfterAnswer(record).message_valid = message; }
      else {
        var config = afterAnswer(record);
        if (config) { delete config.message_valid; }
        dropEmptyAfterAnswer(record);
      }
    }
  });
`;

const perAnswerScript = `
  var messageModes = ['message_move', 'message_stay'];
  function answersOf(record) {
    if (record.type === 'TwoButtonYesNo') {
      var props = record.props || {};
      return [{ value: 'true', label: props.yesLabel || 'Yes' }, { value: 'false', label: props.noLabel || 'No' }];
    }
    return (Array.isArray(record.choices) ? record.choices : []).filter(function (choice) {
      return choice && (typeof choice.value === 'string' || typeof choice.value === 'number' || typeof choice.value === 'boolean');
    }).map(function (choice) {
      return { value: String(choice.value), label: typeof choice.label === 'string' && choice.label.trim() ? choice.label : String(choice.value) };
    });
  }
  // The stored mode applies on open; a pick in the same panel's After an answer row applies at once.
  function syncMode(slot) {
    var on = messageModes.indexOf(slot.m07Mode) !== -1;
    slot.querySelector('[data-m07-mode-note]').hidden = on;
    Array.prototype.forEach.call(slot.querySelectorAll('[data-m07-rows] textarea, [data-m07-rows] button'), function (el) {
      el.disabled = !on;
    });
  }
  var m07PickerReady = false;
  function startPicker() {
    if (m07PickerReady || !document.head || !document.body || typeof window.HTMLDialogElement !== 'function') { return; }
    m07PickerReady = true;
    ${VAR_PICKER_SCRIPT}
  }
  widget(${JSON.stringify(M07_MESSAGE_PER_ANSWER_WIDGET)}, {
    mount: function (slot) {
      startPicker();
      if (typeof document.addEventListener !== 'function') { return; }
      document.addEventListener('change', function (event) {
        var select = event.target;
        if (!select || !select.matches || !select.matches('[data-l2="after-then"]')) { return; }
        var panel = slot.closest('[data-insp-entry]');
        if (panel && panel.contains(select) && slot.m07Fields) {
          slot.m07Mode = select.value;
          syncMode(slot);
        }
      });
    },
    populate: function (record, slot) {
      var host = slot.querySelector('[data-m07="per-answer"]');
      var rows = host.querySelector('[data-m07-rows]');
      var template = host.querySelector('[data-m07-row-template]').content.querySelector('.m07-row');
      var config = afterAnswer(record);
      var saved = config && config.messages && typeof config.messages === 'object' ? config.messages : {};
      rows.textContent = '';
      slot.m07Fields = [];
      slot.m07Mode = config && config.then;
      answersOf(record).forEach(function (answer) {
        var row = template.cloneNode(true);
        row.querySelector('[data-m07-answer]').textContent = answer.label;
        rows.appendChild(row);
        var field = mountRow(row, own(saved, answer.value) ? saved[answer.value] : null, 'Message for \\u201c' + answer.label + '\\u201d');
        slot.m07Fields.push({ value: answer.value, field: field, loaded: JSON.stringify(readMessage(field)) });
      });
      host.querySelector('[data-m07-empty]').hidden = slot.m07Fields.length > 0;
      namesFor(rows);
      syncMode(slot);
    },
    collect: function (record, slot) {
      var edits = (slot.m07Fields || []).map(function (item) {
        return { value: item.value, message: readMessage(item.field), loaded: item.loaded };
      }).filter(function (item) { return JSON.stringify(item.message) !== item.loaded; });
      if (!edits.length) { return; }
      var config = ensureAfterAnswer(record);
      var messages = config.messages && typeof config.messages === 'object' && !Array.isArray(config.messages) ? config.messages : {};
      edits.forEach(function (item) {
        if (item.message) { messages[item.value] = item.message; }
        else { delete messages[item.value]; }
      });
      if (Object.keys(messages).length) { config.messages = messages; }
      else { delete config.messages; }
      dropEmptyAfterAnswer(record);
    }
  });
`;

function ascii(script: string): string {
  return script.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
}

registerInspectorWidget({
  id: M07_MESSAGE_VALID_WIDGET,
  lane: "5a",
  owns: AFTER_ANSWER_OWNS,
  source: { kind: "script", html: validHtml, script: ascii(SHARED_SCRIPT + validScript) },
});

registerInspectorWidget({
  id: M07_MESSAGE_PER_ANSWER_WIDGET,
  lane: "5a",
  owns: AFTER_ANSWER_OWNS,
  source: { kind: "script", html: perAnswerHtml, script: ascii(SHARED_SCRIPT + perAnswerScript) },
});
