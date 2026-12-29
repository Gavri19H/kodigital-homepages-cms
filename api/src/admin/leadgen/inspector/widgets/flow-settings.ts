import { FUNNEL_TOKEN_ROLES, FUNNEL_TOKEN_ROLE_LABELS } from "../../../../public/leadgen/designs/theme";
import { escapeHtml } from "../../../templates/layout";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";
import { renderControl } from "../render";

export const WIDGET_IDS = ["flow-screen", "progress-steps"] as const;

const flowControls = {
  header: "look/header",
  logo: "look/logo",
  logo_align: "look/logo-alignment",
  counter_number: "look/counter-number",
  back_button: "look/back-button",
  background: "look/background",
  keep_on_top: "look/keep-on-top-while-scrolling-this-screen-overrides-the-funnel",
  back: "flow/back",
  chosen: "flow/chosen-screen",
  report_name: "flow/name-in-reports",
  address: "flow/address-name",
  quiz_end: "flow/the-quiz-ends-after-this-screen",
  show_when: "flow/show-this-screen-only-when",
};

const progressControls = {
  in_steps: "look/count-this-screen-in-the-progress-same-as-this-screen-being-",
  counter_hidden: "look/counter",
  progress_hidden: "look/progress",
};

// Only a rendered widget needs these catalogue fields. Its per-use config selects one at populate.
function renderedControls(paths: Record<string, string>): string {
  const entryId = "screen-settings";
  const entry = CATALOGUE.find(item => item.id === entryId);
  const controls = Object.entries(paths).map(([field, path]) => {
    const id = entryId + "/" + path;
    const control = entry?.controls.find(item => item.id === id);
    if (!control) throw new Error(`Missing catalogue control "${id}" for flow settings.`);
    return [field, renderControl(control, undefined, id)];
  });
  return `<script type="application/json" data-screen-controls>${jsonForScriptTag(Object.fromEntries(controls))}</script>`;
}

const commonScript = `
  var inspector = window.__LG_INSPECTOR__;
  function sectionId(ctx) {
    if (ctx.sectionPublicId) return ctx.sectionPublicId;
    var state = inspector.studio && inspector.studio.state && inspector.studio.state();
    return inspector.screenId || state && state.public_id; // screenId: see copyRecord (ui-section-studio.ts)
  }
  function rendered(html) {
    var host = document.createElement('div');
    host.innerHTML = html;
    var field = host.firstChild;
    // The existing outer control owns events and the binder identity.
    field.removeAttribute('data-insp-control');
    field.removeAttribute('data-insp-covered-by');
    field.className = '';
    return field;
  }
  function viewFor(slot, ctx) {
    var key = ctx.config && ctx.config.field;
    // Reuse the slot's catalogue markup after its first populate clears the JSON element.
    var controls = slot.screenView ? slot.screenView.controls
      : JSON.parse(slot.querySelector('[data-screen-controls]').textContent);
    var view = { key: key, id: sectionId(ctx), controlId: ctx.controlId, controls: controls };
    slot.screenView = view;
    slot.textContent = '';
    var outer = slot.closest('[data-insp-control]');
    var caption = outer && outer.querySelector('.form-label');
    if (caption) caption.hidden = false;
    view.note = document.createElement('span');
    view.note.className = 'form-help';
    view.note.setAttribute('role', 'status');
    slot.appendChild(view.note);
    if (!view.id || !Object.prototype.hasOwnProperty.call(controls, key)) {
      view.note.textContent = view.id ? 'Screen setting unavailable.' : 'Save the section first.';
      return view;
    }
    view.field = rendered(controls[key]);
    if (caption) {
      if (key === 'show_when') view.field.querySelector('.form-label').textContent = caption.textContent;
      caption.hidden = true;
    }
    slot.appendChild(view.field);
    view.input = view.field.querySelector('[data-insp-input]');
    return view;
  }
  // The stored values below follow the options of the rendered catalogue control in order.
  function chips(view, stored, values, select) {
    var buttons = view.field.querySelectorAll('[data-insp-option]');
    var initial = values.indexOf(stored === undefined ? '' : stored);
    var kept;
    if (initial < 0) {
      kept = document.createElement('button');
      kept.type = 'button';
      kept.disabled = true;
      kept.textContent = 'Custom (kept)';
      kept.setAttribute('aria-pressed', 'true');
      buttons[0].parentNode.appendChild(kept);
    }
    Array.prototype.forEach.call(buttons, function (button, i) {
      button.setAttribute('aria-pressed', String(i === initial));
      button.addEventListener('click', function () {
        if (kept) kept.hidden = true;
        Array.prototype.forEach.call(buttons, function (other) {
          other.setAttribute('aria-pressed', String(other === button));
        });
        view.value = values[i];
        if (select) select();
        inspector.onInput(view.controlId);
      });
    });
    view.value = stored === undefined ? '' : stored;
    if (select) select();
  }
`;

// Flow tab rule editor (dynamic/l12/flow-tab.ts:497–500, 587–602). Option values and
// comparison captions are those accepted by the existing screen rule validator.
const ruleOperators = [
  ["eq", "is"], ["neq", "is not"], ["gt", "greater than"], ["lt", "less than"],
  ["gte", "at least"], ["lte", "at most"], ["range", "between"], ["in", "one of"], ["not_in", "not one of"],
];
const ruleRowHtml = `
  <select class="form-select" name="rule_field" aria-label="Field"><option value="">Choose a field</option></select>
  <select class="form-select" name="rule_op" aria-label="Comparison">${ruleOperators.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select>
  <select class="form-select" name="rule_value" aria-label="Answer" hidden></select>
  <input class="form-input" type="text" name="rule_text" aria-label="Value" placeholder="value">
  <input class="form-input" type="number" name="rule_from" aria-label="From" placeholder="from" hidden>
  <input class="form-input" type="number" name="rule_to" aria-label="To" placeholder="to" hidden>
  <div data-l12-rule-choices hidden></div>
  <button type="button" class="btn btn-sm btn-secondary" data-l12-rule-remove>Remove condition</button>`;
const ruleEditorHtml = `
  <select class="form-select" name="show_match" aria-label="Match all or any of these conditions" hidden>
    <option value="all">Match ALL of these</option><option value="any">Match ANY of these</option>
  </select>
  <div data-l12-show-rows></div>
  <button type="button" class="btn btn-sm btn-secondary" data-l12-show-add>+ Condition</button>`;

const ruleScript = `
  // dynamic/l12/flow-tab.ts:192–349 and 452–453. Each editor gets its own lookup for the
  // GET's rule_fields. Keep the original typed value when its displayed control is unchanged.
  function ruleEditor(view, body, saved) {
    var row = view.field.querySelector('[data-insp-widget-slot]');
    row.innerHTML = ${jsonForScriptTag(ruleEditorHtml)};
    var ruleFields = body.rule_fields;
    var ruleInfo = Object.create(null);
    var screen = body.screens.find(function (item) { return item.public_id === view.id; }) || { public_id: view.id, name: view.id };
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

    // Show the value control the field and the operator need.
    function syncRuleRow(rule, saved) {
      var info = ruleInfo[rule.querySelector('[name="rule_field"]').value];
      var choices = info ? info.choices : null;
      var op = rule.querySelector('[name="rule_op"]').value;
      if (choices && saved && (op === 'eq' || op === 'neq' || isListOp(op))) {
        choices = choices.slice();
        var storedValues = isListOp(op) ? saved.values || [] : [saved.value];
        storedValues.forEach(function (value) {
          if (!choices.some(function (choice) { return sameValue(choice.value, value); })) {
            choices.push({ value: value, label: 'Custom (kept)' });
          }
        });
      }
      rule.l12Choices = choices;
      var valueSelect = rule.querySelector('[name="rule_value"]');
      var textInput = rule.querySelector('[name="rule_text"]');
      var ticks = rule.querySelector('[data-l12-rule-choices]');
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
        box.setAttribute('data-l12-rule-choice', String(index));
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
        } else if (!pickOne && !pickMany) {
          textInput.value = isListOp(op) ? (saved.values || []).join(', ') : saved.value === undefined ? '' : String(saved.value);
        }
      }
    }

    function syncMatch(row) {
      row.querySelector('[name="show_match"]').hidden = row.querySelectorAll('[data-l12-rule]').length < 2;
    }

    function addRuleRow(row, screen, saved) {
      var host = row.querySelector('[data-l12-show-rows]');
      var rule = document.createElement('div');
      rule.className = 'form-group';
      rule.setAttribute('data-l12-rule', '');
      rule.innerHTML = ${jsonForScriptTag(ruleRowHtml)};
      var fieldSelect = rule.querySelector('[name="rule_field"]');
      var answers = document.createElement('optgroup');
      answers.setAttribute('label', 'Answers');
      var dynamic = document.createElement('optgroup');
      dynamic.setAttribute('label', 'Dynamic');
      ruleFields.forEach(function (field) {
        // Only answers already given when this screen shows (known_on): never the
        // screen's own answers or answers asked only on later screens.
        if (field.screens && (field.known_on || []).indexOf(screen.public_id) === -1) return;
        if (field.hidden && field.internal_field !== (saved && saved.when)) return;
        addOption(field.screens ? answers : dynamic, field.internal_field, field.label);
      });
      fieldSelect.appendChild(answers);
      fieldSelect.appendChild(dynamic);
      ['rule_field', 'rule_op', 'rule_value', 'rule_text', 'rule_from', 'rule_to'].forEach(function (name) {
        rule.querySelector('[name="' + name + '"]').setAttribute('aria-label',
          rule.querySelector('[name="' + name + '"]').getAttribute('aria-label') + ' - ' + screen.name);
      });
      if (saved) {
        var offered = Array.prototype.some.call(fieldSelect.querySelectorAll('option'), function (option) { return option.value === saved.when; });
        selectSaved(fieldSelect, saved.when);
        if (!offered) {
          // The rule still runs for visitors and an answer nobody gave never meets it: said plainly, instead of standing there as a blank or unknown field.
          var known = ruleFields.find(function (field) { return field.internal_field === saved.when; });
          if (known) Array.prototype.forEach.call(fieldSelect.querySelectorAll('option'), function (option) { if (option.value === saved.when) option.textContent = known.label; });
          var stale = document.createElement('p');
          stale.className = 'form-help';
          stale.setAttribute('role', 'note');
          stale.setAttribute('data-l12-rule-stale', '');
          stale.textContent = 'This condition can\\u2019t be met any more: its question '
            + (known ? 'is not asked before this screen now' : 'was deleted') + '. Until you choose another field or remove it, this screen can stay hidden from visitors.';
          rule.appendChild(stale);
          fieldSelect.addEventListener('change', function () { stale.hidden = fieldSelect.value !== saved.when; });
        }
        selectSaved(rule.querySelector('[name="rule_op"]'), saved.op);
      }
      syncRuleRow(rule, saved);
      if (saved) {
        // Controls can display the same text for a number, a boolean and a string.
        rule.l12Saved = saved;
        rule.l12Initial = collectCondition(rule);
      }
      fieldSelect.addEventListener('change', function () { syncRuleRow(rule, null); });
      rule.querySelector('[name="rule_op"]').addEventListener('change', function () { syncRuleRow(rule, null); });
      rule.querySelector('[data-l12-rule-remove]').addEventListener('click', function () {
        host.removeChild(rule);
        syncMatch(row);
        inspector.onInput(view.controlId);
      });
      host.appendChild(rule);
      syncMatch(row);
    }

    function collectCondition(rule) {
      var when = rule.querySelector('[name="rule_field"]').value;
      if (!when) return null;
      var info = ruleInfo[when];
      var choices = rule.l12Choices;
      var op = rule.querySelector('[name="rule_op"]').value || 'eq';
      var text = rule.querySelector('[name="rule_text"]').value;
      var condition = { when: when, op: op };
      if (op === 'range') {
        condition.from = numberOf(rule.querySelector('[name="rule_from"]').value);
        condition.to = numberOf(rule.querySelector('[name="rule_to"]').value);
      } else if (isListOp(op)) {
        condition.values = choices
          ? Array.prototype.filter.call(rule.querySelectorAll('[data-l12-rule-choice]'), function (box) { return box.checked; })
            .map(function (box) { return choices[Number(box.getAttribute('data-l12-rule-choice'))].value; })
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

    // A condition left on "Choose a field" stops the save and names its screen.
    function collectRule(row, saved) {
      var conditions = Array.prototype.map.call(row.querySelectorAll('[data-l12-rule]'), function (rule, index) {
        var condition = collectCondition(rule);
        if (condition === null) {
          invalid(view, 'Screen "' + screen.name + '": choose a field for condition '
            + (index + 1) + ' in "' + view.field.querySelector('.form-label').textContent + '", or remove the condition.');
        }
        var initial = rule.l12Initial;
        if (initial && initial.when === condition.when && initial.op === condition.op) {
          var entry = Object.assign({}, rule.l12Saved);
          Object.keys(condition).forEach(function (key) {
            if (JSON.stringify(initial[key]) !== JSON.stringify(condition[key])) entry[key] = condition[key];
          });
          return entry;
        }
        return condition;
      });
      if (!conditions.length) return null;
      return Object.assign({}, saved, { match: row.querySelector('[name="show_match"]').value === 'any' ? 'any' : 'all', conditions: conditions });
    }
    ruleFields.forEach(function (field) {
      ruleInfo[field.internal_field] = { choices: choicesOf(field), input: field.input };
    });
    var match = row.querySelector('[name="show_match"]');
    match.value = saved && saved.match === 'any' ? 'any' : 'all';
    if (saved) saved.conditions.forEach(function (condition) { addRuleRow(row, screen, condition); });
    row.querySelector('[data-l12-show-add]').addEventListener('click', function () {
      addRuleRow(row, screen, null);
      inspector.onInput(view.controlId);
    });
    view.readRule = function () { return collectRule(row, saved); };
  }
`;

const backgroundHtml = `
  <label class="form-label" data-flow-role>Theme colour
    <select class="form-select" name="background_role" aria-label="Theme colour"><option value="">Choose a colour</option>
      ${FUNNEL_TOKEN_ROLES.map(role => `<option value="${role}">${escapeHtml(FUNNEL_TOKEN_ROLE_LABELS[role])}</option>`).join("")}
    </select>
  </label>
  <div data-flow-image>
    <input type="hidden" name="background_media">
    <button type="button" class="btn btn-secondary" data-flow-pick>Choose image…</button>
    <output data-flow-picked></output>
  </div>`;

// Called by the Studio flow provider after its fresh GET. The PUT replaces the area,
// whereas a widget owns just the local before/after difference on a specific screen.
const mergeFlowScript = `
  // The provider passes a fresh copy of its opening snapshot on every Save.
  // Remember only the conflicting values reported on the last attempt.
  var warnedFrameLooks = new Set();
  // Frame edits share the screen row. Keep edits to other roles and other values from the fresh read.
  function mergeFrameLooks(fresh, before, edited, id, conflicts) {
    var next = Object.assign({}, fresh);
    ['header_row', 'progress_row', 'footer_row'].forEach(function (role) {
      var old = before && before[role] || {}, changed = edited && edited[role] || {};
      var values = Object.assign({}, next[role]);
      Object.keys(Object.assign({}, old, changed)).forEach(function (key) {
        if (old[key] === changed[key]) return;
        if (values[key] !== old[key] && values[key] !== changed[key]) {
          conflicts.add(JSON.stringify([id, role, key, old[key], values[key]]));
        }
        if (changed[key] === undefined) delete values[key];
        else values[key] = changed[key];
      });
      if (Object.keys(values).length) next[role] = values;
      else delete next[role];
    });
    return Object.keys(next).length ? next : undefined;
  }
  inspector.mergeFlowScreenEdits = function (fresh, before, edited) {
    var previous = before.screens || [];
    var next = edited.screens || [];
    var conflicts = new Set();
    var rows = (fresh.screens || []).map(function (row) { return Object.assign({}, row); });
    var hadRows = rows.length > 0;
    var ids = new Set(previous.concat(next).map(function (row) { return row.section; }));
    ids.forEach(function (id) {
      var oldRow = screenRow(previous, id) || {};
      var newRow = screenRow(next, id) || {};
      var target = screenRow(rows, id);
      var fields = new Set(Object.keys(oldRow).concat(Object.keys(newRow)).filter(function (key) {
        return key !== 'section' && JSON.stringify(oldRow[key]) !== JSON.stringify(newRow[key]);
      }));
      if (!fields.size) return;
      // A single catalogue choice can use mutually exclusive stored keys. Drop its
      // inactive companions even when one was introduced since this screen was opened.
      [['back', 'stay'], ['background', 'background_role', 'background_media']].forEach(function (group) {
        if (group.some(function (key) { return fields.has(key); })) {
          group.forEach(function (key) { fields.add(key); });
        }
      });
      fields.forEach(function (key) {
        var value = key === 'frame_looks' ? mergeFrameLooks(target && target[key], oldRow[key], newRow[key], id, conflicts) : newRow[key];
        if (value === undefined) {
          if (target) delete target[key];
        } else {
          if (!target) {
            target = { section: id };
            rows.push(target);
          }
          target[key] = value;
        }
      });
      if (target && Object.keys(target).length === 1) rows.splice(rows.indexOf(target), 1);
    });
    if (Array.from(conflicts).some(function (change) { return !warnedFrameLooks.has(change); })) {
      warnedFrameLooks = conflicts;
      throw new Error('Someone else changed this setting. Save again to use yours.');
    }
    warnedFrameLooks.clear();
    if (rows.length) fresh.screens = rows;
    else if (hadRows) delete fresh.screens;
  };
`;

const flowScript = `
  var lookups = new Map();
  function addOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }
  function selectSaved(select, value) {
    select.value = value;
    if (select.value !== value) {
      addOption(select, value, 'Custom (kept)');
      select.value = value;
    }
  }
  function optional(row, key, value) {
    if (value === undefined || value === '' || value === false || value === null) delete row[key];
    else row[key] = value;
  }
  function choicesFrom(body) {
    if (!Array.isArray(body.screens) || !Array.isArray(body.rule_fields)) {
      throw new Error('Could not load screens and rule fields.');
    }
    return { screens: body.screens, rule_fields: body.rule_fields };
  }
  // Studio supplies its owner's GET, including when it found the quote from ?funnel alone.
  // Other hosts with a numeric quote ID share one request for both pickers.
  inspector.rememberFlowChoices = function (quoteId, body) {
    lookups.set(String(quoteId), Promise.resolve(choicesFrom(body)));
  };
  function flowChoices(quoteId) {
    var key = String(quoteId);
    if (!lookups.has(key)) {
      if (quoteId == null) return Promise.reject(new Error('No funnel uses this section yet. Add it to a funnel to change this.'));
      var request = fetch('/api/admin/leadgen/dyn/l12/flow?quote_id=' + encodeURIComponent(quoteId), {
        credentials: 'same-origin', headers: { Accept: 'application/json' }
      }).then(function (response) {
        if (!response.ok) throw new Error('Could not load screens and rule fields.');
        return response.json();
      }).then(choicesFrom).catch(function (error) {
        lookups.delete(key);
        throw error;
      });
      lookups.set(key, request);
    }
    return lookups.get(key);
  }
  function screenRow(rows, id) {
    return rows.find(function (row) { return row.section === id; });
  }
  function invalid(view, message) {
    view.note.textContent = message;
    var error = new Error(message);
    error.name = 'InspectorSaveError';
    throw error;
  }
  function background(view, slot, row) {
    var details = document.createElement('div');
    details.innerHTML = ${jsonForScriptTag(backgroundHtml)};
    view.field.appendChild(details);
    var role = details.querySelector('[name="background_role"]');
    var image = details.querySelector('[name="background_media"]');
    var picked = details.querySelector('[data-flow-picked]');
    var button = details.querySelector('[data-flow-pick]');
    role.setAttribute('data-insp-colour-pick', '');
    selectSaved(role, row.background_role || '');
    if (inspector.colourTools) inspector.colourTools(role);
    image.value = row.background_media || '';
    picked.textContent = image.value;
    view.role = role;
    view.media = image;
    button.disabled = !(inspector.studio && inspector.studio.openMediaPicker);
    button.addEventListener('click', function () {
      inspector.studio.openMediaPicker({ input: image, onpick: function () {
        // Upload/AI/library completions may arrive after navigating to another screen.
        if (slot.screenView !== view || view.value !== 'image') return;
        picked.textContent = image.value;
        inspector.onInput(view.controlId);
      } });
    });
    chips(view, row.background, ['', 'role', 'image'], function () {
      details.querySelector('[data-flow-role]').hidden = view.value !== 'role';
      details.querySelector('[data-flow-image]').hidden = view.value !== 'image';
    });
  }
  function back(view, external, body, row) {
    var field = external || rendered(view.controls.chosen);
    if (!external) view.field.appendChild(field);
    var select = field.querySelector('select');
    select.setAttribute('name', 'back');
    select.textContent = '';
    addOption(select, '', '—');
    body.screens.forEach(function (screen) {
      if (screen.public_id !== view.id) addOption(select, screen.public_id, screen.name);
    });
    var target = row.back || '';
    selectSaved(select, target);
    view.chosen = select;
    chips(view, row.stay ? 'stay' : row.back ? 'chosen' : '', ['', 'chosen', 'stay'], function () {
      if (view.value !== 'chosen') {
        if (!select.disabled) target = select.value;
        select.value = '';
      } else if (select.disabled) {
        select.value = target;
      }
      select.disabled = view.value !== 'chosen';
    });
  }
  function populateFlow(record, slot, ctx) {
    var view = viewFor(slot, ctx);
    var external = ctx.covered && ctx.covered['screen-settings/flow/chosen-screen'];
    if (external) {
      external.hidden = !view.field;
      var select = external.querySelector('select');
      select.textContent = '';
      addOption(select, '', '—');
      select.disabled = true;
    }
    if (!view.field) return;
    var row = screenRow(record.screens || [], view.id) || {};
    switch (view.key) {
      case 'show_when':
      case 'back':
        view.field.hidden = true;
        view.note.textContent = 'Loading…';
        flowChoices(ctx.quoteId).then(function (body) {
          if (slot.screenView !== view) return;
          if (view.key === 'show_when') ruleEditor(view, body, row.show_when);
          else back(view, external, body, row);
          view.field.hidden = false;
          view.note.textContent = '';
          view.ready = true;
        }, function (error) {
          if (slot.screenView === view) view.note.textContent = error.message;
        });
        return;
      case 'background':
        background(view, slot, row);
        break;
      case 'logo':
      case 'header':
        if (view.key === 'header' && inspector.frameFields && slot.closest('[data-builder-studio]')) {
          // Keep a way back to Theme in Screen look even after the footer disappears from the canvas.
          view.footer = { field: rendered(view.controls.header), controlId: view.controlId };
          view.footer.field.querySelector('.form-label').textContent = 'Footer';
          view.footer.field.querySelector('[role=group]').setAttribute('aria-label', 'Footer');
          slot.appendChild(view.footer.field);
          chips(view.footer, row.footer, ['', 'hide']);
          view.frameLooks = JSON.parse(JSON.stringify(row.frame_looks || {}));
        }
        chips(view, row[view.key], ['', 'hide']);
        break;
      case 'back_button':
        chips(view, row.back_button, ['', 'hide', 'arrow_only']);
        break;
      case 'logo_align':
        chips(view, row.logo_align, ['', 'left', 'center', 'right']);
        break;
      case 'counter_number':
        view.input.min = '1';
        view.input.step = '1';
        view.input.value = row.counter_number === undefined ? '' : String(row.counter_number);
        break;
      case 'keep_on_top':
        chips(view, row.keep_on_top, ['', 'none', 'progress', 'timer_bar']);
        break;
      case 'report_name':
      case 'address':
        view.input.setAttribute('maxlength', view.key === 'address' ? '40' : '64');
        view.input.value = row[view.key] || '';
        break;
      case 'quiz_end':
        view.input.checked = row.quiz_end === true;
        break;
    }
    view.ready = true;
    if (view.footer) inspector.frameFields(view);
  }
  function collectFlow(record, slot) {
    var view = slot.screenView;
    if (!view || !view.ready) return;
    var rows = record.screens || [];
    var row = screenRow(rows, view.id) || { section: view.id };
    view.note.textContent = '';
    if (view.footer) {
      optional(row, 'footer', view.footer.value);
      optional(row, 'frame_looks', Object.keys(view.frameLooks).length ? view.frameLooks : undefined);
    }
    switch (view.key) {
      case 'show_when':
        optional(row, 'show_when', view.readRule());
        break;
      case 'back':
        if (view.value === 'chosen' && !view.chosen.value) invalid(view, 'Choose a screen for Back.');
        optional(row, 'back', view.value === 'chosen' && view.chosen.value);
        optional(row, 'stay', view.value === 'stay');
        break;
      case 'background':
        if (view.value === 'role' && !view.role.value) invalid(view, 'Pick a theme colour for the background.');
        // FIX-X8: "An image" waits for its picture. Nothing changes (and nothing is refused) until one is picked.
        if (view.value === 'image' && !view.media.value) {
          view.note.textContent = 'Pick a background image from the media library. Nothing changes until you pick one.';
          return;
        }
        optional(row, 'background', view.value);
        optional(row, 'background_role', view.value === 'role' && view.role.value);
        optional(row, 'background_media', view.value === 'image' && view.media.value);
        break;
      case 'report_name':
      case 'address':
        optional(row, view.key, view.input.value.trim());
        break;
      case 'counter_number':
        optional(row, view.key, view.input.value === '' ? undefined : Number(view.input.value));
        break;
      case 'quiz_end':
        optional(row, 'quiz_end', view.input.checked);
        break;
      default:
        optional(row, view.key, view.value);
    }
    var at = rows.indexOf(row);
    if (Object.keys(row).length > 1) {
      if (at < 0) rows.push(row);
      record.screens = rows;
    } else if (at >= 0) {
      rows.splice(at, 1);
      if (!rows.length) delete record.screens;
    }
  }
  inspector.widget('flow-screen', { populate: populateFlow, collect: collectFlow });
`;

const progressScript = `
  // Studio navigates back to the editor on Save (ui-section-studio.ts:21029–21043).
  // Keep only the former position in this tab; D1 remains the source of membership.
  var removedFrom = new Map();
  function positionKey(ctx, screen) {
    var owner = ctx.quoteId;
    if (owner == null && window.location) owner = new URLSearchParams(window.location.search).get('funnel');
    return 'lg-progress-position:' + JSON.stringify([owner, screen]);
  }
  function rememberPosition(key, position) {
    var text = JSON.stringify(position);
    if (removedFrom.get(key) === text) return;
    removedFrom.set(key, text);
    try { if (window.sessionStorage) window.sessionStorage.setItem(key, text); }
    catch (_) { /* Keep the position for the open editor when tab storage is unavailable. */ }
  }
  function formerPosition(key) {
    try {
      var text = removedFrom.get(key) || (window.sessionStorage && window.sessionStorage.getItem(key));
      if (!text) return;
      var position = JSON.parse(text);
      if (position && typeof position.label === 'string' && Number.isSafeInteger(position.index) && position.index >= 0 &&
          Number.isSafeInteger(position.at) && position.at >= 0) return position;
    } catch (_) { /* A missing or unreadable hint falls back to the last step. */ }
  }
  // As the save writes them (studio-records.ts progressWriteBody): new steps take over the screens that hide the bar.
  function hiddenScreens(record, view) {
    var counter = record.counter || {};
    if (view.key === 'counter_hidden') return counter.hide_on || [];
    return !view.separate && record.sections.hide_on || counter.bar_hide_on || counter.hide_on || [];
  }
  function populateProgress(record, slot, ctx) {
    var view = viewFor(slot, ctx);
    if (!view.field) return;
    var sections = record.sections;
    var segments = sections && sections.segments;
    if (view.key === 'in_steps' && (!segments || !segments.length)) {
      view.note.textContent = 'Add a progress step first.';
      Array.prototype.forEach.call(view.field.querySelectorAll('input, button'), function (el) { el.disabled = true; });
      return;
    }
    if (view.key === 'in_steps') {
      view.sessionKey = positionKey(ctx, view.id);
      view.input.checked = segments.some(function (segment) { return segment.screens.indexOf(view.id) !== -1; });
    } else {
      view.separate = !segments || !segments.length;
      view.group = view.key === 'counter_hidden' || view.separate ? 'counter' : 'sections';
      view.list = view.key === 'progress_hidden' && view.separate ? 'bar_hide_on' : 'hide_on';
      var hidden = hiddenScreens(record, view);
      chips(view, hidden.indexOf(view.id) === -1 ? '' : 'hide', ['', 'hide']);
    }
    view.ready = true;
    if (view.key === 'progress_hidden' && inspector.frameFields) inspector.frameFields(view);
  }
  function collectProgress(record, slot) {
    var view = slot.screenView;
    if (!view || !view.ready) return;
    if (view.key !== 'in_steps') {
      var group = record[view.group];
      var hidden = hiddenScreens(record, view);
      if ((hidden.indexOf(view.id) !== -1) === (view.value === 'hide')) return;
      if (!group) group = record[view.group] = { hide_on: [] };
      // The first separate edit retains the bar visibility of every other screen.
      if (view.separate && !group.bar_hide_on) group.bar_hide_on = group.hide_on.slice();
      group[view.list] = view.value === 'hide' ? hidden.concat([view.id]) :
        hidden.filter(function (id) { return id !== view.id; });
      return;
    }
    var segments = record.sections.segments;
    var included = segments.findIndex(function (segment) { return segment.screens.indexOf(view.id) !== -1; });
    if (!view.input.checked && included >= 0) {
      var original = segments[included];
      rememberPosition(view.sessionKey, { index: included, label: original.label, at: original.screens.indexOf(view.id) });
      segments.forEach(function (segment) {
        segment.screens = segment.screens.filter(function (id) { return id !== view.id; });
      });
    } else if (view.input.checked && included < 0) {
      var saved = formerPosition(view.sessionKey);
      var target;
      if (saved) {
        target = segments[saved.index];
        if (!target || target.label !== saved.label) {
          target = segments.find(function (segment) { return segment.label === saved.label; });
        }
      }
      if (target) target.screens.splice(saved.at, 0, view.id);
      else segments[segments.length - 1].screens.push(view.id);
    }
  }
  inspector.widget('progress-steps', { populate: populateProgress, collect: collectProgress });
`;

registerInspectorWidget({
  id: "flow-screen",
  lane: "10",
  owns: ["screens"],
  source: {
    kind: "script",
    html: () => renderedControls(flowControls),
    script: `${commonScript}\n${ruleScript}\n${flowScript}\n${mergeFlowScript}`,
  },
});

registerInspectorWidget({
  id: "progress-steps",
  lane: "10",
  owns: ["sections.segments", "counter.hide_on", "counter.bar_hide_on", "sections.hide_on"],
  source: {
    kind: "script",
    html: () => renderedControls(progressControls),
    script: `${commonScript}\n${progressScript}`,
  },
});
