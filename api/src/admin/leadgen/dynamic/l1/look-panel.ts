import { MAX_LOOK_CONDITIONS } from "../../../../public/leadgen/dynamic/l1/look";
import { LOOK_PATH } from "./look-routes";

// Quote > Themes > "Use this other theme when" (T13, GAP-W3). A designless card in
// the Themes rail: a saved theme preset and rule rows picked like Flow > "Show this
// screen only when". The rule belongs to the quote (every funnel of it). ES5, ASCII.
const RULE_OP_OPTIONS = [
  ["eq", "is"], ["neq", "is not"], ["gt", "greater than"], ["lt", "less than"], ["gte", "at least"], ["lte", "at most"],
  ["range", "between"], ["in", "one of"], ["not_in", "not one of"],
].map(([value, label]) => `<option value="${value}">${label}</option>`).join("");

export function renderLookPanel(): string {
  return `<div class="lg-panel-card" id="lg-theme-look" data-lg-look-panel>
  <h3>Use this other theme when</h3>
  <p class="form-help">Show another saved theme to the visitors who match these conditions, for example a returning visitor. Checked once when the page opens. Applies to every funnel of this quote.</p>
  <label class="form-label"><input type="checkbox" name="look_on" disabled> Use another theme for some visitors</label>
  <div data-lg-look-body hidden>
    <label class="form-label">Other theme<select class="form-select" name="look_theme" aria-label="Other theme"><option value="">Choose a theme</option></select></label>
    <select class="form-select" name="look_match" aria-label="Match all or any of these conditions" hidden><option value="all">Match ALL of these</option><option value="any">Match ANY of these</option></select>
    <div data-lg-look-rows></div>
    <button type="button" class="btn btn-sm btn-secondary" data-lg-look-add>+ Add condition</button>
  </div>
  <button type="button" class="btn btn-sm btn-primary" data-lg-look-save disabled>Save theme rule</button>
  <p class="form-help" data-lg-look-status role="status"></p>
  <template data-lg-look-rule-template>
    <select class="form-select" name="rule_field" aria-label="Field"><option value="">Choose a field</option></select>
    <select class="form-select" name="rule_op" aria-label="Comparison">${RULE_OP_OPTIONS}</select>
    <select class="form-select" name="rule_value" aria-label="Answer" hidden></select>
    <input class="form-input" type="text" name="rule_text" aria-label="Value" placeholder="value">
    <input class="form-input" type="number" name="rule_from" aria-label="From" placeholder="from" hidden>
    <input class="form-input" type="number" name="rule_to" aria-label="To" placeholder="to" hidden>
    <div data-lg-look-choices hidden></div>
    <button type="button" class="btn btn-sm btn-secondary" data-lg-look-remove>Remove condition</button>
  </template>
</div>`;
}

export const LOOK_PANEL_SCRIPT = `(function () {
  var root = document.querySelector('[data-lg-look-panel]');
  var editor = document.querySelector('#lg-quote-editor');
  var quote = editor ? editor.getAttribute('data-quote-id') : '';
  if (!root || !quote) return;
  var url = '/api/admin/leadgen/dyn/${LOOK_PATH}?quote_id=' + encodeURIComponent(quote);
  function find(selector) { return root.querySelector(selector); }
  function named(name) { return root.querySelector('[name="' + name + '"]'); }
  var on = named('look_on');
  var body = find('[data-lg-look-body]');
  var theme = named('look_theme');
  var match = named('look_match');
  var rows = find('[data-lg-look-rows]');
  var status = find('[data-lg-look-status]');
  var save = find('[data-lg-look-save]');
  var add = find('[data-lg-look-add]');
  var ruleFields = [];
  var ruleInfo = {};

  function addOption(select, value, label) {
    var option = document.createElement('option');
    option.value = String(value);
    option.setAttribute('value', String(value));
    option.textContent = label;
    select.appendChild(option);
  }
  // The answers a field can be compared with, typed as the rule stores them.
  function choicesOf(field) {
    if (field.stored_choices && field.stored_choices.length) {
      return field.stored_choices.map(function (choice) { return { value: choice.stored, label: choice.label }; });
    }
    return field.choices && field.choices.length ? field.choices : null;
  }
  function isListOp(op) { return op === 'in' || op === 'not_in'; }
  function isNumberOp(op) { return op === 'gt' || op === 'lt' || op === 'gte' || op === 'lte'; }
  function numberOf(raw) {
    var text = String(raw).trim();
    return text === '' ? text : Number(text);
  }
  function sameValue(a, b) { return String(a) === String(b); }

  function syncRuleRow(rule, saved) {
    var info = ruleInfo[rule.querySelector('[name="rule_field"]').value];
    var choices = info ? info.choices : null;
    var op = rule.querySelector('[name="rule_op"]').value;
    var valueSelect = rule.querySelector('[name="rule_value"]');
    var textInput = rule.querySelector('[name="rule_text"]');
    var ticks = rule.querySelector('[data-lg-look-choices]');
    var pickOne = Boolean(choices) && (op === 'eq' || op === 'neq');
    var pickMany = Boolean(choices) && isListOp(op);
    while (valueSelect.firstChild) valueSelect.removeChild(valueSelect.firstChild);
    while (ticks.firstChild) ticks.removeChild(ticks.firstChild);
    (choices || []).forEach(function (choice, index) {
      addOption(valueSelect, String(index), choice.label);
      if (saved && pickOne && sameValue(choice.value, saved.value)) valueSelect.value = String(index);
      var label = document.createElement('label');
      label.className = 'form-label';
      var box = document.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('type', 'checkbox');
      box.setAttribute('data-lg-look-choice', String(index));
      if (saved && pickMany && (saved.values || []).some(function (value) { return sameValue(value, choice.value); })) box.checked = true;
      label.appendChild(box);
      label.appendChild(document.createTextNode(' ' + choice.label));
      ticks.appendChild(label);
    });
    valueSelect.hidden = !pickOne;
    ticks.hidden = !pickMany;
    textInput.hidden = op === 'range' || Boolean(choices) && (pickOne || pickMany);
    textInput.setAttribute('placeholder', isListOp(op) ? 'values, comma-separated' : 'value');
    rule.querySelector('[name="rule_from"]').hidden = op !== 'range';
    rule.querySelector('[name="rule_to"]').hidden = op !== 'range';
    if (saved) {
      if (op === 'range') {
        rule.querySelector('[name="rule_from"]').value = saved.from === undefined ? '' : String(saved.from);
        rule.querySelector('[name="rule_to"]').value = saved.to === undefined ? '' : String(saved.to);
      } else if (!choices) {
        textInput.value = isListOp(op) ? (saved.values || []).join(', ') : saved.value === undefined ? '' : String(saved.value);
      }
    }
  }

  function syncMatch() {
    var count = rows.querySelectorAll('[data-lg-look-rule]').length;
    match.hidden = count < 2;
    add.disabled = count >= ${MAX_LOOK_CONDITIONS};
  }

  function addRuleRow(saved) {
    var rule = document.createElement('div');
    rule.className = 'form-group';
    rule.setAttribute('data-lg-look-rule', '');
    rule.appendChild(document.importNode(find('[data-lg-look-rule-template]').content, true));
    var fieldSelect = rule.querySelector('[name="rule_field"]');
    ruleFields.forEach(function (field) { addOption(fieldSelect, field.internal_field, field.label); });
    if (saved && !ruleInfo[saved.when]) addOption(fieldSelect, saved.when, 'Field no longer on this quote');
    if (saved) {
      fieldSelect.value = saved.when;
      rule.querySelector('[name="rule_op"]').value = saved.op;
    }
    syncRuleRow(rule, saved);
    fieldSelect.addEventListener('change', function () { syncRuleRow(rule, null); });
    rule.querySelector('[name="rule_op"]').addEventListener('change', function () { syncRuleRow(rule, null); });
    rule.querySelector('[data-lg-look-remove]').addEventListener('click', function () {
      rows.removeChild(rule);
      syncMatch();
    });
    rows.appendChild(rule);
    syncMatch();
  }

  function collectCondition(rule, n) {
    var when = rule.querySelector('[name="rule_field"]').value;
    if (!when) throw new Error('Choose a field for condition ' + n + ', or remove the condition.');
    var info = ruleInfo[when];
    var choices = info ? info.choices : null;
    var op = rule.querySelector('[name="rule_op"]').value || 'eq';
    var text = rule.querySelector('[name="rule_text"]').value;
    var condition = { when: when, op: op };
    if (op === 'range') {
      condition.from = numberOf(rule.querySelector('[name="rule_from"]').value);
      condition.to = numberOf(rule.querySelector('[name="rule_to"]').value);
    } else if (isListOp(op)) {
      condition.values = choices
        ? Array.prototype.filter.call(rule.querySelectorAll('[data-lg-look-choice]'), function (box) { return box.checked; })
          .map(function (box) { return choices[Number(box.getAttribute('data-lg-look-choice'))].value; })
        : text.split(',').map(function (value) { return value.trim(); }).filter(Boolean);
    } else if (isNumberOp(op)) {
      condition.value = numberOf(text);
    } else if (choices) {
      var picked = choices[Number(rule.querySelector('[name="rule_value"]').value)];
      condition.value = picked ? picked.value : '';
    } else {
      condition.value = info && (info.input === 'date' || info.input === 'time') ? numberOf(text) : text.trim();
    }
    return condition;
  }

  function show() { body.hidden = !on.checked; }

  function draft() {
    if (!on.checked) return null;
    if (!theme.value) throw new Error('Choose the other theme.');
    var conditions = Array.prototype.map.call(rows.querySelectorAll('[data-lg-look-rule]'), function (rule, index) {
      return collectCondition(rule, index + 1);
    });
    if (!conditions.length) throw new Error('Add the conditions for the other theme.');
    return { v: 1, theme_id: theme.value, when: { match: match.value === 'any' ? 'any' : 'all', conditions: conditions } };
  }

  on.addEventListener('change', function () {
    show();
    if (on.checked && !rows.querySelector('[data-lg-look-rule]')) addRuleRow(null);
  });
  add.addEventListener('click', function () { addRuleRow(null); });
  save.addEventListener('click', function () {
    var look;
    try { look = draft(); } catch (error) {
      status.textContent = error.message;
      return;
    }
    save.disabled = true;
    status.textContent = '';
    fetch(url, {
      method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ look: look }),
    }).then(function (response) {
      return response.json().then(function (data) {
        if (response.ok) return 'Saved';
        if (data.issues && data.issues.length) return data.issues.map(function (issue) { return issue.message; }).join(' ');
        return data.error || 'Could not save the theme rule.';
      });
    }).catch(function () {
      return 'Could not save the theme rule.';
    }).then(function (message) {
      status.textContent = message;
      save.disabled = false;
    });
  });

  fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (response) {
    if (!response.ok) throw new Error('unavailable');
    return response.json();
  }).then(function (data) {
    ruleFields = data.rule_fields || [];
    ruleFields.forEach(function (field) { ruleInfo[field.internal_field] = { choices: choicesOf(field), input: field.input }; });
    (data.themes || []).forEach(function (item) { addOption(theme, item.id, item.name); });
    var look = data.look;
    if (look) {
      on.checked = true;
      if (!(data.themes || []).some(function (item) { return item.id === look.theme_id; })) {
        addOption(theme, look.theme_id, 'Theme no longer saved');
      }
      theme.value = look.theme_id;
      match.value = look.when.match;
      look.when.conditions.forEach(function (condition) { addRuleRow(condition); });
    }
    show();
    on.disabled = false;
    save.disabled = false;
  }).catch(function () {
    status.textContent = 'Could not load the theme rule.';
  });
})();`;
