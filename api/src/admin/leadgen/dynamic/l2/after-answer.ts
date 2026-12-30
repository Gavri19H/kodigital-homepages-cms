import { AFTER_ANSWER_TYPED_TYPES } from "../../../../public/leadgen/dynamic/l2/shared/after-answer-plan";
import { L2_KEYS, type AfterAnswer } from "../../../../public/leadgen/dynamic/l2/shared/types";
import type { DynInspectorGroup } from "../slots";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../var-picker";
import { messageChipsScript } from "./after-answer-message";
import { savedDestinationScript, ATTACH_POPUP_NOTE, PICK_QUOTE_NOTE, POPUP_LOAD_ERROR } from "./popup-notes";

const modes: Record<"" | "at_once" | NonNullable<AfterAnswer["then"]>, string> = {
  "": "Nothing more (today)",
  at_once: "Move on at once",
  move_after: "Move on after a delay",
  message_move: "Show a message, then move on",
  message_stay: "Show a message and stay",
  popup: "Open a pop-up",
  go_to: "Go to a screen",
};
// The builder owns the destination picker. The classic select also shows a
// saved builder action when reopening that record.
const { go_to: goToLabel, ...classicModes } = modes;
const delays = [100, 500, 700, 1000, 1200, 1500, 1700, 2000, 2500, 3000, 10000];

function html(): string {
  return `
    <style>
      .l2-message-row>[hidden],.l2-message-row>[aria-label="Inserted variables"]{display:none}
      .l2-message-parts:not([hidden]){display:flex;align-items:baseline;flex-wrap:wrap;min-height:3em;gap:.15em}
      .l2-message-parts textarea{field-sizing:content;min-width:1ch;max-width:100%;padding:0;border:0;background:none;color:inherit;font:inherit;resize:none}
      .l2-message-parts .badge{font:inherit;cursor:pointer}
    </style>
    <select class="form-select" data-l2="after-then" aria-label="After an answer">
      ${Object.entries(classicModes).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}
    </select>
    <div data-l2="after-messages" hidden></div>
    <div data-l2="after-delay-field" hidden>
      <label class="form-label">Move on after
        <select class="form-select" data-l2="after-delay">
          ${delays.map(ms => `<option value="${ms}">${ms / 1000} s</option>`).join("")}
          <option value="custom">Custom duration</option>
        </select>
      </label>
      <label class="form-label" data-l2="after-custom-field" hidden>Seconds (0.1\u201310)
        <input class="form-input" data-l2="after-seconds" type="number" min="0.1" max="10" step="0.001">
      </label>
    </div>
    <div data-l2="after-popup-fields" hidden>
      <label class="form-label">Pop-up<select class="form-select" data-l2="after-popup"></select></label>
      <p class="form-help" data-l2="after-popup-note" role="status" hidden>${PICK_QUOTE_NOTE}</p>
      <fieldset class="form-group">
        <legend class="form-label">Only after these answers</legend>
        <div data-l2="after-popup-answers"></div>
        <p class="form-help">Leave all unchecked to open the pop-up after any answer.</p>
      </fieldset>
    </div>
    <template data-l2="after-message-template">
      <div class="form-group l2-message-row">
        <label class="form-label">Message for "<span></span>"</label>
        <textarea class="form-input" data-l2="after-message" data-value="" rows="2"></textarea>
        <div class="form-input l2-message-parts" role="group" hidden></div>
        ${renderVarPickerButton("l2-after-msg")}
      </div>
    </template>
    <template data-l2="after-popup-template">
      <label class="form-label"><input type="checkbox" data-l2="after-popup-for" data-value=""> <span></span></label>
    </template>`;
}

// X5: v2 = the full editor; the classic Studio keeps its bytes (slots.ts v2Script).
const scriptFor = (v2: boolean) => `
${messageChipsScript(v2)}
  function control(root, name) {
    return root.querySelector('[data-l2="after-' + name + '"]');
  }

  function answers(node) {
    if (node.type !== 'TwoButtonYesNo') { return node.choices || []; }
    var props = node.props || {};
    return [{ value: 'true', label: props.yesLabel || 'Yes' }, { value: 'false', label: props.noLabel || 'No' }];
  }

  function timed(mode) { return mode === 'move_after' || mode === 'message_move'; }
  function withMessage(mode) { return mode === 'message_move' || mode === 'message_stay'; }
  function defaultDelay(mode) { return mode === 'message_move' ? 1700 : 700; }
  var typedQuestions = ${JSON.stringify(AFTER_ANSWER_TYPED_TYPES)};

  function quoteIdFor(root) {
    var owner = root.closest('[data-quote-public-id], [data-quote-id], [data-lg-quote-id]');
    var id = owner && (owner.getAttribute('data-quote-public-id') || owner.getAttribute('data-quote-id') || owner.getAttribute('data-lg-quote-id'));
    if (id) { return id; }
    var frame = document.querySelector('[data-frame-pick-quote]');
    if (frame && frame.value) { return frame.value; }
    return (window.location && new URLSearchParams(window.location.search).get('quote_id')) || '';
  }

  function addOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
    return option;
  }

  function setDelay(root, ms) {
    var select = control(root, 'delay');
    select.value = String(ms);
    if (!select.value) { select.value = 'custom'; }
    control(root, 'seconds').value = String(ms / 1000);
    control(root, 'custom-field').hidden = select.value !== 'custom';
  }

${v2 ? savedDestinationScript + "\n" : ""}  function popupOptions(select, popups, selected) {
    select.textContent = '';
    addOption(select, '', 'Choose a pop-up');
    popups.forEach(function (screen) {
      addOption(select, screen.id, screen.name || screen.headline || 'Pop-up');
    });
    select.value = selected;
    if (selected && select.value !== selected) {
${v2 ? `      var kept = addOption(select, selected, 'Saved pop-up');
      kept.disabled = true;
      readSavedDestination(kept, 'pop-up');` : `      addOption(select, selected, 'Saved pop-up').disabled = true;`}
      select.value = selected;
    }
  }

${v2 ? `  // RULING C-15: in the inspector panel the catalogue draws its own rows for the per-answer messages (M07), the wait
  // and the pop-up with its answers (M06). This editor then keeps only its own row (After an answer) so no control is
  // drawn twice; its hidden fields keep their loaded values, so they write nothing.
  function drawnElsewhere(root, suffix) {
    if (!root.hasAttribute || !root.hasAttribute('data-insp-widget-slot')) { return false; }
    var panel = root.closest && root.closest('[data-insp-entry]');
    return !!(panel && panel.querySelector('[data-insp-control$="' + suffix + '"]'));
  }
  // Z5 (owner: every control works): "Move on at once" is the screen moving on after the answer (the section's
  // continue_mode auto_advance, written by setContinueMode). A screen with more than one question, a list answer or
  // a question shown under a condition cannot do that, and the pick used to fall back to "Nothing more" without a
  // word. There the option is unavailable and a note says why with the nearest working action as a button: move
  // on 0.1 s after the answer (then: move_after, delay_ms: 100), which the visitor runs on any screen.
  function atOnceAvailability(root, ownRule) {
    var then = control(root, 'then');
    var option = then.querySelector('option[value="at_once"]');
    var note = control(root, 'at-once-note');
    if (!note) {
      note = document.createElement('p');
      note.className = 'form-help';
      note.setAttribute('data-l2', 'after-at-once-note');
      note.appendChild(document.createElement('span'));
      note.appendChild(document.createTextNode(' '));
      var use = document.createElement('button');
      use.type = 'button';
      use.className = 'btn btn-sm btn-secondary';
      use.setAttribute('data-l2', 'after-at-once-use');
      use.textContent = 'Move on 0.1 s after the answer';
      use.addEventListener('click', function () {
        var select = control(root, 'then');
        select.value = 'move_after';
        // The mode is set here with its delay, so the collector keeps 0.1 s rather than the mode's default.
        select.setAttribute('data-previous-mode', 'move_after');
        setDelay(root, 100);
        showMode(root, 'move_after', control(root, 'popup').value);
        note.hidden = true;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      note.appendChild(use);
      // Directly under the select; a host without insertBefore (the Studio's test DOM) gets it at the end.
      if (typeof then.parentNode.insertBefore === 'function') { then.parentNode.insertBefore(note, then.nextSibling); }
      else { then.parentNode.appendChild(note); }
    }
    var elig = !ownRule && option && typeof sectionAutoAdvanceEligibility === 'function' ? sectionAutoAdvanceEligibility() : null;
    var blocked = !!(elig && !elig.eligible && then.value !== 'at_once');
    if (elig) { option.disabled = blocked; }
    note.hidden = !blocked;
    if (!blocked) { return; }
    var count = elig.producers ? elig.producers.length : 0;
    note.querySelector('span').textContent = elig.reason === 'multiple_producers'
      ? 'Move on at once needs this to be the only question on the screen (this screen has ' + count + ').'
      : elig.reason === 'not_click_to_answer' ? 'Move on at once needs a tap answer; a list answer is picked, not tapped.'
      : elig.reason === 'conditional_producer' ? 'Move on at once needs a question that always shows; this one shows only under a condition.'
      : 'This screen cannot move on at once.';
  }
` : ""}  function showMode(root, mode, selectedPopup) {
    control(root, 'messages').hidden = !withMessage(mode)${v2 ? " || drawnElsewhere(root, '/message-per-answer')" : ""};
    control(root, 'delay-field').hidden = !timed(mode)${v2 ? " || drawnElsewhere(root, '/wait-before-moving-on')" : ""};
    control(root, 'popup-fields').hidden = mode !== 'popup'${v2 ? " || drawnElsewhere(root, '/pop-up-to-open')" : ""};

    var select = control(root, 'popup');
    // The Studio reuses this block when changing question or preview quote.
    var request = {};
    select.l2PopupRequest = request;
    popupOptions(select, [], selectedPopup);
    if (mode !== 'popup') { return; }
    var quoteId = quoteIdFor(root);
    var note = control(root, 'popup-note');
    note.textContent = quoteId ? ${JSON.stringify(POPUP_LOAD_ERROR)} : ${JSON.stringify(PICK_QUOTE_NOTE)};
    note.hidden = !!quoteId;
    if (!quoteId) { return; }
    fetch('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(quoteId)).then(function (response) {
      if (!response.ok) { throw new Error('Could not list pop-ups.'); }
      return response.json();
    }).then(function (data) {
      if (select.l2PopupRequest !== request) { return; }
      var popups = data.screens.filter(function (screen) { return screen.popup === true; });
      popupOptions(select, popups, select.value);
      if (!popups.length) {
        note.textContent = ${JSON.stringify(ATTACH_POPUP_NOTE)};
        note.hidden = false;
      }
    }).catch(function () {
      if (select.l2PopupRequest === request) { note.hidden = false; }
    });
  }

  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn.after_answer || {};
    var multi = node.type === 'MultiChoiceCardGroup';
    var typed = typedQuestions.indexOf(node.type) !== -1;
    var then = control(root, 'then');
    then.querySelectorAll('[data-l2-saved-mode]').forEach(function (option) { then.removeChild(option); });
    if (saved.then === 'go_to' || root.hasAttribute('data-insp-widget-slot')) {
      addOption(then, 'go_to', ${JSON.stringify(goToLabel)}).setAttribute('data-l2-saved-mode', '');
    }
    then.querySelectorAll('option').forEach(function (option) {
      option.disabled = option.hidden = typed ? option.value !== '' && option.value !== 'go_to' :
        multi && (option.value === 'at_once' || timed(option.value));
      if (!option.value) { option.textContent = typed ? 'Wait for Continue' : ${JSON.stringify(modes[""])}; }
    });
    then.value = saved.then || (!typed && !multi && state.continue_mode === 'auto_advance' ? 'at_once' : '');
    if (saved.then && !then.value) {
      var kept = addOption(then, saved.then, 'Custom (kept)');
      kept.setAttribute('data-l2-saved-mode', '');
      kept.disabled = true;
      then.value = saved.then;
    }
    if (multi && (then.value === 'at_once' || timed(then.value))) { then.value = ''; }
    then.setAttribute('data-previous-mode', then.value);
    setDelay(root, saved.delay_ms == null ? defaultDelay(then.value) : saved.delay_ms);

    var messages = control(root, 'messages');
    var checks = control(root, 'popup-answers');
    messages.textContent = '';
    checks.textContent = '';
    var messageTemplate = control(root, 'message-template').content.querySelector('div');
    var checkTemplate = control(root, 'popup-template').content.querySelector('label');
    var quoteId = quoteIdFor(root);
    answers(node).forEach(function (answer, index) {
      var value = String(answer.value);
      var message = saved.messages && Object.prototype.hasOwnProperty.call(saved.messages, value) ? saved.messages[value] : null;
      var row = messageTemplate.cloneNode(true);
      var field = control(row, 'message');
      var id = 'l2-after-msg-' + index;
      field.setAttribute('id', id);
      field.setAttribute('data-value', value);
      field.value = message ? message.text : '';
      if (message && message.spans) { field.setAttribute('data-dyn-spans', JSON.stringify(message.spans)); }
      var label = row.querySelector('label');
      label.setAttribute('id', id + '-label');
      var parts = row.querySelector('.l2-message-parts');
      parts.setAttribute('aria-labelledby', label.id);
      row.querySelector('span').textContent = answer.label;${v2 ? `
      if (root.closest('[data-builder-studio]')) {
        var letters = Array.from(answer.label || '');
        label.setAttribute('data-studio-user-name', '');
        label.title = 'Message: ' + answer.label;
        label.textContent = 'Message: ' + letters.slice(0, 24).join('') + (letters.length > 24 ? '…' : '');
      }` : ""}
      var button = row.querySelector('[data-dyn-var-target]');
      button.setAttribute('data-dyn-var-target', id);
      button.setAttribute('data-quote-id', quoteId);
      // Resolve again at click time because the preview quote can change.
      button.addEventListener('click', function () { button.setAttribute('data-quote-id', quoteIdFor(root)); });
      mountMessageChips(field, parts, label, button);
      messages.appendChild(row);

      var checkRow = checkTemplate.cloneNode(true);
      var check = control(checkRow, 'popup-for');
      check.setAttribute('data-value', value);
      check.checked = !!saved.popup_for && saved.popup_for.indexOf(value) !== -1;
      checkRow.querySelector('span').textContent = answer.label;
      checks.appendChild(checkRow);
    });
    showMode(root, then.value, saved.popup || '');
${v2 ? "    atOnceAvailability(root, typed || multi);\n" : ""}    root.l2AfterFields = readFields(node, root, then.value);
    root.l2AfterLast = null;
    loadMessageNames(root, quoteId);
    var frame = document.querySelector('[data-frame-pick-quote]');
    if (frame && !root.l2WatchingQuote) {
      root.l2WatchingQuote = true;
      frame.addEventListener('change', function () {
        if (!root.hidden && then.value === 'popup') { showMode(root, then.value, control(root, 'popup').value); }
        if (!root.hidden && withMessage(then.value)) { loadMessageNames(root, quoteIdFor(root)); }
      });
    }
  }

  function readMessage(field) {
    var text = field.value;
    var spans = JSON.parse(field.getAttribute('data-dyn-spans') || '{}');
    Object.keys(spans).forEach(function (key) {
      if (text.indexOf('{{v:' + key + '}}') === -1) { delete spans[key]; }
    });
    return Object.keys(spans).length ? { text: text, spans: spans } : { text: text };
  }

  function readFields(node, root, mode) {
    var config = { then: mode };
    if (timed(mode)) {
      var delay = control(root, 'delay');
      var custom = delay.value === 'custom';
      control(root, 'custom-field').hidden = !custom;
      var seconds = control(root, 'seconds');
      if (!custom) { seconds.value = String(Number(delay.value) / 1000); }
      config.delay_ms = Number((Number(seconds.value) * 1000).toPrecision(15));
    }
    var values = answers(node).map(function (answer) { return String(answer.value); });
    if (withMessage(mode)) {
      var messages = Object.create(null);
      root.querySelectorAll('[data-l2="after-message"]').forEach(function (field) {
        var value = field.getAttribute('data-value');
        if (values.indexOf(value) !== -1 && field.value.trim()) { messages[value] = readMessage(field); }
      });
      if (Object.keys(messages).length) { config.messages = messages; }
    }
    if (mode === 'popup') {
      var popup = control(root, 'popup').value;
      if (popup) { config.popup = popup; }
      var selected = [];
      root.querySelectorAll('[data-l2="after-popup-for"]').forEach(function (check) {
        var value = check.getAttribute('data-value');
        if (check.checked && values.indexOf(value) !== -1 && selected.indexOf(value) === -1) { selected.push(value); }
      });
      if (selected.length) { config.popup_for = selected; }
    }
    return config;
  }

  // Apply only edits to displayed fields. Stored maps can contain additional
  // keys, and their insertion order can differ from the order on the form.
  function applyFieldEdits(saved, before, after) {
    var result = Object.assign(Object.create(null), saved);
    Object.keys(before).forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(after, key)) { delete result[key]; }
    });
    Object.keys(after).forEach(function (key) {
      var next = after[key], prev = before[key];
      if (JSON.stringify(prev) === JSON.stringify(next)) { return; }
      if (prev && next && typeof prev === 'object' && typeof next === 'object' && !Array.isArray(next)) {
        result[key] = applyFieldEdits(result[key], prev, next);
      } else {
        result[key] = next;
      }
    });
    return result;
  }

${v2 ? `  // The destinations stand in their own rows of the panel (inspector/widgets/r6/m06.ts), collected after this one.
  function destinationPicked(root) {
    var panel = root.closest && root.closest('[data-insp-entry]');
    return !!panel && Array.from(panel.querySelectorAll('[data-insp-control$="/then-go-to"] [data-m06-pick], ' +
      '[data-insp-control$="/next-screen-per-answer"] [data-m06-key]')).some(function (select) { return !!select.value; });
  }
` : ""}  function collect(node, root) {
    var then = control(root, 'then');
    var mode = then.value;
${v2 ? `    // Go to waits, unsaved, until its screen is picked. Nothing is touched before that.
    var opened = node.props && node.props.dyn && node.props.dyn.after_answer;
    if (mode === 'go_to' && root.l2AfterFields.then !== 'go_to' && !Object.keys(opened && opened.go_to || {}).length && !destinationPicked(root)) {
      throw new Error('Pick the screen to go to first.');
    }
` : ""}    if (mode !== then.getAttribute('data-previous-mode')) {
      if (timed(mode) || mode === 'at_once') {
        setContinueMode('auto_advance');
        if (mode === 'at_once' && state.continue_mode !== 'auto_advance') { mode = then.value = ''; }
        if (timed(mode)) { setDelay(root, defaultDelay(mode)); }
      } else if (state.continue_mode === 'auto_advance') {
        setContinueMode('button');
      }
      then.setAttribute('data-previous-mode', mode);
      showMode(root, mode, control(root, 'popup').value);
    }

    var saved = node.props && node.props.dyn && node.props.dyn.after_answer;
    // The classic Studio collects into the edited node. A widget may collect
    // the same controls again into a fresh copy of the originally opened node.
    var last = root.l2AfterLast;
    var before = last && last.stored === JSON.stringify(saved) ? last.fields : root.l2AfterFields;
    var after = readFields(node, root, mode);
    if (JSON.stringify(before) === JSON.stringify(after)) { return; }
    var config = applyFieldEdits(saved, before, after);
    if (before.then === 'go_to' && mode !== 'go_to') { delete config.go_to; }
    if (!mode || mode === 'at_once') {
      // Choice parts require a mode. A typed part can keep independent fields
      // such as its icon when the operator goes back to Wait for Continue.
      delete config.then;
      if (typedQuestions.indexOf(node.type) === -1 || !Object.keys(config).length) { config = undefined; }
    }
    if (config) {
      node.props = node.props || {};
      node.props.dyn = node.props.dyn || {};
      node.props.dyn.after_answer = config;
    } else if (node.props && node.props.dyn) {
      delete node.props.dyn.after_answer;
    }
    root.l2AfterLast = { stored: JSON.stringify(config), fields: after };
  }

  window.__LG_STUDIO_DYN__.group(${JSON.stringify(L2_KEYS.afterAnswer)}, { populate: populate, collect: collect });
${VAR_PICKER_SCRIPT}`.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));

export const groups: DynInspectorGroup[] = [{
  lane: "l2",
  key: L2_KEYS.afterAnswer,
  target: { kind: "component", forTypes: ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "TwoButtonYesNo", "MultiChoiceCardGroup"] },
  tab: "content",
  title: "After an answer",
  html,
  script: scriptFor(false),
  v2Script: scriptFor(true),
}];
