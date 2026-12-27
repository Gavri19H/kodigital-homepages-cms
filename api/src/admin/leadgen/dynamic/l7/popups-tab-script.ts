import { SAVE_FETCH } from "../../save-fetch";
import { POPUP_SAVE, POPUP_TABLE } from "./popup-table";
import { FUNNEL_TOKEN_ROLE_LABELS } from "../../../../public/leadgen/designs/theme";
import { popupPanels } from "../../../../public/leadgen/dynamic/l7/popups-model";
import { PLAIN_JSON_SCRIPT } from "../slots";
import { CONDITION_EDITOR_SCRIPT } from "./condition-editor";

// Panel colour choices: the theme's card colour (as before), then the theme colours
// whose text colour the theme pairs with them.
const PANEL_CHOICES = [["", "Card colour (default)"], ...popupPanels.map(panel => [panel, FUNNEL_TOKEN_ROLE_LABELS[panel]])];

// v2 = the full editor; the older one keeps its bytes.
export const popupsTabScript = (v2: boolean) => String.raw`(function () {
  var root = document.querySelector('[data-l7-quote]');
  if (!root) return;
  var quote = root.getAttribute('data-l7-quote');
  var url = '/api/admin/leadgen/dyn/l7/settings?quote=' + encodeURIComponent(quote);
  var editor = document.querySelector('#lg-quote-editor');
  var funnel = editor && editor.getAttribute('data-funnel-public-id');
  var studioContext = '&quote_id=' + encodeURIComponent(quote)
    + (funnel ? '&funnel=' + encodeURIComponent(funnel) : '');
  var fields = root.querySelector('[data-l7-fields]');
  var rows = root.querySelector('[data-l7-rows]');
  var partRows = root.querySelector('[data-l7-parts]');
  var headings = root.querySelectorAll('[data-l7-heading]');
  var warnings = root.querySelector('[data-l7-warnings]');
  var empty = root.querySelector('[data-l7-empty]');
  var add = root.querySelector('[data-l7-add]');
  var save = root.querySelector('[data-l7-save]');
  var status = root.querySelector('[data-l7-status]');
  var data;
  var kinds = [
    ['after_answer', 'After an answer'],
    ['leave', 'Tries to leave or presses back'],
    ['leave_pointer', 'Tries to leave (desktop pointer)'],
    ['back_press', 'Presses back'],
    ['time_on_screen', 'Time on a screen'],
    ['timer_end', 'A timer ends'],
    ['condition', 'A condition becomes true'],
    ['manual', 'Only from a button or a linked word']
  ];
  var shapes = [['', 'Theme default'], ['sheet', 'Bottom sheet'], ['card', 'Centre card'], ['toast', 'Small toast'],
    ['sheet_card', 'Sheet on phones, centre card on wider screens']];
  var panels = ${JSON.stringify(PANEL_CHOICES)};
  // Stored as once: true / "screen_visit" / false.
  var often = [['visitor', 'Once per visitor'], ['screen_visit', 'Once per screen visit'], ['always', 'Every time']];
  ${CONDITION_EDITOR_SCRIPT}${v2 ? SAVE_FETCH + POPUP_TABLE : ""}

  window.__L7_TRIGGER_EDITORS = builder ? { condition: openCondition, timer_end: openTimer } : {};

  function append(parent, tag, text) {
    var child = document.createElement(tag);
    if (text !== undefined) child.textContent = text;
    parent.appendChild(child);
    return child;
  }

  function button(parent, text) {
    var el = append(parent, 'button', text);
    el.setAttribute('type', 'button');
    el.className = 'btn btn-secondary btn-sm';
    return el;
  }

  function picker(parent, name, label, choices, selected, missing) {${v2 ? `
    if (name === 'question' || name === 'value' || name === 'timer') parent = group(parent, name === 'value' ? 'Answer' : label);` : ""}
    var select = append(parent, 'select');
    select.className = 'form-select';
    select.setAttribute('name', name);
    select.setAttribute('aria-label', label);
    choices.forEach(function (choice) {
      append(select, 'option', choice[1]).value = choice[0];
    });
    if (missing && !choices.some(function (choice) { return choice[0] === selected; })) {
      var old = append(select, 'option', missing);
      old.value = selected;
      old.disabled = true;
    }
    select.value = selected;${v2 ? `
    if (['popup','question','value'].indexOf(name) >= 0) fullSelection(select);` : ""}
    return select;
  }

  function checkbox(parent, name, value, checked, text) {
    var label = append(parent, 'label');
    var input = append(label, 'input');
    input.setAttribute('type', 'checkbox');
    input.setAttribute('name', name);
    input.setAttribute('value', value);
    input.checked = checked;
    label.appendChild(document.createTextNode(' ' + text));
    return input;
  }

  // Save stays off until the operator changes something: opening and saving
  // without a change never writes (a stored area turns a live funnel dynamic).
  var cleanRules;${v2 ? `
  ${PLAIN_JSON_SCRIPT}
  // Taken back by hand is as stored: neither the order of a rule's settings nor that of its picked screens says anything.
  function asStored() {
    function plain(rules) { return plainJson(rules.map(function (rule) { return Object.assign({}, rule, { where: (rule.where || []).slice().sort() }); })); }
    return !uncertain && plain(data.rules) === plain(JSON.parse(cleanRules));
  }` : ""}
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', function (event) {
      if (save.ariaBusy === 'true' || (cleanRules !== undefined && ${v2 ? "!asStored()" : "JSON.stringify(data.rules) !== cleanRules"})) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }
  var isBusy = true;
  function syncSave() {
    if (!data || isBusy) return;
    save.disabled = ${v2 ? "asStored()" : "JSON.stringify(data.rules) === cleanRules"};
  }
  ['input', 'change', 'click'].forEach(function (type) { root.addEventListener(type, syncSave); });

  function setBusy(busy) {
    isBusy = busy;
    fields.disabled = busy${v2 ? " && !data" : ""};${v2 ? `
    Array.prototype.forEach.call(rows.querySelectorAll('[data-l7-remove]'), function (remove) { remove.disabled = busy; });` : ""}
    add.disabled = busy || !data.popups.length${v2 ? ` || data.rules.length >= 20` : ""};
    save.disabled = busy;
    if (!busy) syncSave();${v2 ? `
    if (!busy) Array.prototype.forEach.call(rows.querySelectorAll('[data-l7-colour]'), function (select) {
      if (select.inspectorColours) select.inspectorColours.sync();
    });` : ""}
  }

  function edited(row) {
    status.textContent = '';
    ${v2 ? "if (row) { clearIssues(row); row.refresh(); }" : String.raw`if (row) row.querySelector('[data-l7-issues]').textContent = '';`}
    syncSave();
  }

  function answerFields(parent, trigger) {
    var choices = [['', 'Any answer']];
    var current;
    data.questions.forEach(function (q) {
      choices.push([q.question_key, q.label]);
      if (q.question_key === trigger.question) current = q;
    });
    var question = picker(parent, 'question', 'Question', choices, trigger.question || '', 'Question no longer on this funnel');
    question.addEventListener('change', function () {
      if (question.value) trigger.question = question.value;
      else delete trigger.question;
      delete trigger.value;
      parent.textContent = '';
      answerFields(parent, trigger);
      parent.querySelector('[name="question"]').focus();
      // The rebuilt picker replaced this one, so its change may not reach the tab root.
      syncSave();
    });

    var answers = current && current.choices ? current.choices.slice() : [];
    var valueOptions = [['', 'Any value']];
    var selected = '';
    if (trigger.value !== undefined && !answers.some(function (a) { return a.value === trigger.value; })) {
      answers.push({ value: trigger.value, label: trigger.value === '' ? 'Empty answer' : String(trigger.value) });
    }
    if (!answers.length) return;
    // Selects return strings. The index keeps 0, false and the empty answer distinct.
    answers.forEach(function (a, i) {
      valueOptions.push([String(i), a.label]);
      if (a.value === trigger.value) selected = String(i);
    });
    var value = picker(parent, 'value', 'Answer value', valueOptions, selected);
    value.addEventListener('change', function () {
      if (value.value === '') delete trigger.value;
      else trigger.value = answers[Number(value.value)].value;
    });
  }

  function ruleControl(rule, selector) {
    return rows.querySelector('[data-l7-rule="' + rule.id + '"] ' + selector);
  }

  var timerLabels;
  var timerRequest;
  function timerSummary(id) {
    if (!id) return '';
    if (!timerLabels) return 'Loading timer...';
    return timerLabels[id] ? 'When ' + timerLabels[id] + ' ends' : 'Saved timer is no longer listed.';
  }

  // Initial summaries share one read. Opening a picker refreshes the quote's
  // timers, including changes made on its Variables tab.
  function loadTimers() {
    if (timerRequest) return timerRequest;
    timerRequest = ${v2 ? "saveFetch" : "fetch"}('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quote))
      .then(function (response) {
        if (!response.ok) throw new Error();
        return response.json();
      }).then(function (variables) {
        var labels = Object.create(null);
        var groups = [];
        variables.groups.forEach(function (group) {
          var items = group.items.filter(function (item) { return item.id.indexOf('timer:') === 0; });
          if (items.length) groups.push({ group: group.group, items: items });
          items.forEach(function (item) { labels[item.id] = item.label; });
        });
        timerLabels = labels;
${v2 ? "" : String.raw`        data.rules.forEach(function (rule) {
          if (rule.trigger.kind !== 'timer_end') return;
          var summary = ruleControl(rule, '[data-l7-trigger-summary]');
          if (summary) summary.textContent = timerSummary(rule.trigger.timer);
        });
        timerRequest = null;
`}        return groups;
      }).catch(function (error) { ${v2 ? "throw error;" : String.raw`timerRequest = null; throw error;`} });
    return timerRequest;
  }

  function openTimer(rule, done) {
    closeCondition();
    var container = ruleControl(rule, '[data-l7-timer-editor]');
    var trigger = rule.trigger;
    container.textContent = '';
    var host = append(container, 'div', 'Loading timers...');
    function stillOpen() {
      return data.rules.indexOf(rule) >= 0 && rule.trigger === trigger && host.parentNode === container${v2 ? ` && currentRow && currentRow.popupRule === rule && ruleControl(rule, '[data-l7-timer-editor]') === container` : ""};
    }
    loadTimers().then(function (groups) {
      if (!stillOpen()) return;
      if (!groups.length) {
        host.textContent = ${v2 ? "'Add a timer in Variables.'" : String.raw`'This funnel has no timers yet. Add one in Funnel \u203a Variables.'`};
        return;
      }
      host.textContent = '';
      var select = picker(host, 'timer', 'Timer', [['', 'Choose a timer']], '');
      select.firstChild.disabled = true;
      groups.forEach(function (group) {
        var options = append(select, 'optgroup');
        options.setAttribute('label', group.group);
        group.items.forEach(function (item) { append(options, 'option', item.label).value = item.id; });
      });
      select.value = timerLabels[trigger.timer] ? trigger.timer : '';${v2 ? `
      fullSelection(select);` : ""}
      select.addEventListener('change', function () {
        if (!stillOpen() || !select.value) return;
        trigger.timer = select.value;
        done();
      });
    }, function () {
      ${v2 ? "if (stillOpen()) timerUnavailable(rule, trigger);" : String.raw`if (stillOpen()) host.textContent = 'Could not load timers. Choose Set timer to try again.';`}
    });
  }

  function triggerEditor(parent, rule, row, openNow) {
    var kind = rule.trigger.kind;
    var editor = window.__L7_TRIGGER_EDITORS[kind];
    var set = button(parent, ${v2 ? "kind === 'timer_end' ? 'Set timer' : 'Set condition'" : String.raw`'Set\u2026'`});
    var summary = append(parent, 'div');
    summary.className = 'form-help';
    set.setAttribute('data-l7-trigger-set', '');
    set.setAttribute('aria-label', kind === 'timer_end' ? 'Set timer' : 'Set condition');
    if (kind === 'condition') {
      set.setAttribute('aria-controls', 'lg-l7-cond');
      set.setAttribute('aria-expanded', 'false');
    }
    summary.setAttribute('data-l7-trigger-summary', '');
    if (!editor) {
      set.disabled = true;
      summary.textContent = 'This setting could not load. Reload the page to change it.';
      return;
    }
    function describe() {
      ${v2 ? "if (kind === 'condition') return describeCondition(summary, conditionSummary(rule.trigger.condition));\n      " : ""}summary.textContent = kind === 'timer_end' ? timerSummary(rule.trigger.timer) : conditionSummary(rule.trigger.condition);
    }
    function open() {
      ${v2 ? "if (kind === 'condition') parent.appendChild(conditionBox);" : ""}editor(rule, function () { describe(); edited(row); });${v2 ? ' tidyConditions();' : ''}
    }
    if (kind === 'timer_end') {
      append(parent, 'div').setAttribute('data-l7-timer-editor', '');
      ${v2 ? "" : String.raw`if (rule.trigger.timer) loadTimers().catch(function () { summary.textContent = 'Could not load the saved timer.'; });`}
    }
    describe();
    set.addEventListener('click', open);
    if (openNow) open();
  }

  function parameters(parent, rule, row, openNow) {
    parent.textContent = '';
    var trigger = rule.trigger;
    if (trigger.kind === 'after_answer') {
      answerFields(parent, trigger);
    } else${v2 ? ` if (trigger.kind === 'part_percent') { percentFields(parent, trigger); } else` : ""} if (trigger.kind === 'time_on_screen') {
      var label = append(parent, 'label', 'Seconds');
      var seconds = append(label, 'input');
      seconds.className = 'form-input';
      seconds.setAttribute('type', 'number');
      seconds.setAttribute('name', 'seconds');
      seconds.setAttribute('min', '1');
      seconds.setAttribute('max', '600');
      seconds.setAttribute('step', 'any');
      seconds.value = trigger.seconds === undefined ? '' : String(trigger.seconds);
      var readSeconds = function () {
        if (seconds.value === '') delete trigger.seconds;
        else trigger.seconds = Number(seconds.value);
      };
      seconds.addEventListener('input', readSeconds);
      seconds.addEventListener('change', readSeconds);
    } else if (trigger.kind === 'condition' || trigger.kind === 'timer_end') {
      triggerEditor(parent, rule, row, openNow);
    }
  }

  // "Only when": every trigger except a button/link can wait for a condition
  // (for example not after "Exit discount claimed" is Yes). Stored as show_when.
  function showWhen(parent, rule, row) {
    parent.textContent = '';
    if (rule.trigger.kind === 'manual') return;
${v2 ? "" : String.raw`    var caption = append(parent, 'span', 'Only when');
    caption.className = 'form-help';`}
    var set = button(parent, ${v2 ? "'Set condition'" : String.raw`'Set\u2026'`});
    set.setAttribute('data-l7-show-set', '');
    set.setAttribute('aria-label', 'Set Only when');
    set.setAttribute('aria-controls', 'lg-l7-cond');
    set.setAttribute('aria-expanded', 'false');
    var clear = button(parent, 'Always');
    clear.setAttribute('data-l7-show-clear', '');
    clear.setAttribute('aria-label', 'Show always');
    var summary = append(parent, 'div');
    summary.className = 'form-help';
    summary.setAttribute('data-l7-show-summary', '');
    function describe() {
      ${v2 ? "describeCondition(summary, rule.show_when === undefined ? 'Always' : conditionSummary(rule.show_when));" : "summary.textContent = rule.show_when === undefined ? 'Always' : conditionSummary(rule.show_when);"}
      clear.hidden = rule.show_when === undefined;
    }
    describe();
    if (!builder) {
      set.disabled = true;
      return;
    }
    set.addEventListener('click', function () {
      ${v2 ? "parent.appendChild(conditionBox);" : ""}openCondition(rule, function () { describe(); edited(row); }, 'show');${v2 ? ' tidyConditions();' : ''}
    });
    clear.addEventListener('click', function () {
      if (activeCondition && activeCondition.rule === rule && activeCondition.slot === 'show') closeCondition(rule, true);
      delete rule.show_when;
      describe();
      edited(row);
      set.focus();
    });
  }

  function screenChecks(parent, rule) {
    var every = append(parent, 'span', 'Every screen');
    every.hidden = !!(rule.where && rule.where.length);
    function screen(id, name, missing) {
      var check = checkbox(parent, 'where', id, (rule.where || []).indexOf(id) >= 0, name);
      check.addEventListener('change', function () {
        var where = rule.where || [];
        if (check.checked && where.indexOf(id) < 0) rule.where = where.concat(id);
        if (!check.checked) {
          rule.where = where.filter(function (picked) { return picked !== id; });
          if (missing) parent.removeChild(check.parentNode);
        }
        every.hidden = !!(rule.where && rule.where.length);
      });
    }
    var ids = data.screens.map(function (s) {
      screen(s.section_public_id, s.name, false);
      return s.section_public_id;
    });
    (rule.where || []).forEach(function (id) {
      if (ids.indexOf(id) < 0) {
        ids.push(id);
        screen(id, 'Saved screen no longer listed', true);
      }
    });
  }

  function ruleCell(row, label) {
    var cell = append(row, 'td');
    var caption = append(cell, 'span', label);
    caption.className = 'form-label';
    caption.setAttribute('data-l7-cell-label', '');
    caption.setAttribute('aria-hidden', 'true');
    return cell;
  }

${v2 ? "var renderPartPopups = partList;" : String.raw`  function renderPartPopups(parts) {
    if (!parts || !parts.length) return;
    var caption = root.querySelector('[data-l7-caption]');
    caption.hidden = false;
    root.querySelector('[data-l7-table]').setAttribute('aria-label', caption.textContent);
    for (var i = 0; i < headings.length; i++) headings[i].textContent = headings[i].getAttribute('data-l7-heading');
    parts.forEach(function (part) {
      var row = append(partRows, 'tr');
      append(ruleCell(row, headings[0].textContent), 'span', part.name);
      append(ruleCell(row, headings[1].textContent), 'span', part.opened_by);
      var screen = ruleCell(row, headings[2].textContent);
      screen.setAttribute('colspan', '3');
      append(screen, 'span', part.screen_name);
    });
    partRows.hidden = false;
  }

`}  function renderEditLink(slot, rule) {
    slot.textContent = '';
    if (!rule.id || !rule.popup || slot.getAttribute('data-l7-saved-popup') !== rule.popup) return;
    var link = append(slot, 'a', ${v2 ? "'Edit pop-up'" : String.raw`'Edit this pop-up ›'`});
    link.setAttribute('href', '/admin/leadgen/sections/' + encodeURIComponent(rule.popup)
      + '/edit?popup_rule=' + encodeURIComponent(rule.id) + studioContext);
  }

  // Drafts already have a local ID. Only a settings read or a successful Save confirms the target.
  function markRuleSaved(rule, index) {
    var slot = rows.children[index].querySelector('[data-l7-saved-popup]');
    slot.setAttribute('data-l7-saved-popup', rule.popup);
    ${v2 ? `
    var row = rows.children[index];
    var newlySaved = !row.saved;
    row.saved = true;
    if (newlySaved && currentRow === row) overlap(row);
    renderEditLink(slot, row.popupRule);` : "renderEditLink(slot, rule);"}
  }

  function renderRule(rule) {
    var row = append(rows, 'tr');
    row.setAttribute('data-l7-rule', rule.id);
    var openCell = ${v2 ? "makeRow(row, rule)" : "ruleCell(row, headings[0].textContent)"};
    var choices = [['', 'Choose a pop-up']].concat(data.popups.map(function (p) {
      return [p.section_public_id, p.name];
    }));
    var open = picker(openCell, 'popup', 'Open', choices, rule.popup, 'Pop-up no longer available');
    var editSlot = append(openCell, 'div');
    editSlot.setAttribute('data-l7-saved-popup', '');
    open.addEventListener('change', function () {
      rule.popup = open.value;
      renderEditLink(editSlot, rule);
    });
    var shapeLabel = ${v2 ? "group(row.look, 'Shape');" : `append(openCell, 'label', 'Shape');
    shapeLabel.className = 'form-help';`}
    var shape = picker(shapeLabel, 'shape', 'Shape', shapes, rule.shape || ''${v2 ? ", rule.shape === 'full' ? 'Full screen' : 'Side drawer'" : ""});
    shape.addEventListener('change', function () {
      if (shape.value) rule.shape = shape.value;
      else delete rule.shape;
    });
    var panelLabel = ${v2 ? "group(row.look, 'Panel colour');" : `append(openCell, 'label', 'Panel colour');
    panelLabel.className = 'form-help';`}
    var panel = picker(panelLabel, 'panel', 'Panel colour', panels, rule.panel || '', 'Colour no longer offered');${v2 ? `
    panel.setAttribute('data-l7-colour', '');` : ""}
    panel.addEventListener('change', function () {
      if (panel.value) rule.panel = panel.value;
      else delete rule.panel;
    });
${v2 ? "    var when = row.when;" : String.raw`    var issues = append(openCell, 'div');
    issues.className = 'form-error';
    issues.setAttribute('data-l7-issues', '');
    issues.setAttribute('role', 'alert');

    var when = ruleCell(row, headings[1].textContent);`}
    var kind = picker(when, 'kind', 'When', kinds, rule.trigger.kind, 'Choose when to open');${v2 ? `
    if (rule.trigger.kind === 'part_percent') {
      var stored = kind.querySelector('option[value="part_percent"]') || kind.lastChild;
      if (stored) stored.textContent = 'Part progress';
    }` : ""}
    var params = append(when, 'div');
    params.setAttribute('data-l7-params', '');
    parameters(params, rule, row);
    var only = append(${v2 ? "row.only" : "when"}, 'div');
    only.setAttribute('data-l7-show-when', '');
    showWhen(only, rule, row);
    kind.addEventListener('change', function () {
      closeCondition(rule);
      rule.trigger = { kind: kind.value };
      if (kind.value === 'manual') delete rule.show_when;
      showWhen(only, rule, row);
      parameters(params, rule, row, kind.value === 'condition');
    });
    ${v2 ? "wherePicker(row.locationBox, rule);" : String.raw`screenChecks(ruleCell(row, headings[2].textContent), rule);`}
    var current = rule.once === false ? 'always' : rule.once === 'screen_visit' ? 'screen_visit' : 'visitor';
    var once = picker(${v2 ? "row.frequency" : String.raw`ruleCell(row, 'How often')`}, 'once', 'How often', often, current);
    once.addEventListener('change', function () {
      rule.once = once.value === 'visitor' ? true : once.value === 'always' ? false : 'screen_visit';
    });
    var remove = button(${v2 ? "row.body, 'Remove'" : String.raw`append(row, 'td'), 'Remove'`});
    remove.setAttribute('data-l7-remove', '');
    remove.addEventListener('click', function () {${v2 ? `
      if (currentRow === row) expand(null);` : ""}
      closeCondition(rule);
      data.rules.splice(data.rules.indexOf(rule), 1);
      rows.removeChild(row);${v2 ? `
      add.disabled = isBusy || !data.popups.length || data.rules.length >= 20;` : ""}
      empty.hidden = data.rules.length > 0 || partRows.children.length > 0;
      edited();
      add.focus();
    });
    row.addEventListener('input', function () { edited(row); });
    row.addEventListener('change', function () { edited(row); });${v2 ? `
    row.refresh();` : ""}
    return rule.trigger.kind ? open : kind;
  }

  function newId() {
    var letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var id;
    do {
      id = '';
      for (var i = 0; i < 8; i++) id += letters.charAt(Math.floor(Math.random() * letters.length));
    } while (data.rules.some(function (rule) { return rule.id === id; }));
    return id;
  }

  function addRule(popup) {${v2 ? `
    if (data.rules.length >= 20) { status.textContent = 'Keep at most 20 rules.'; return; }` : ""}
    // A library pick chooses the section only. Leave When for the operator.
    var rule = { id: newId(), popup: popup, trigger: { kind: popup ? '' : 'after_answer' }, where: [], once: true };
    data.rules.push(rule);
    empty.hidden = true;
    edited();
${v2 ? "    var input = renderRule(rule); expand(rows.children[data.rules.length - 1]); return input;" : String.raw`    return renderRule(rule);`}
  }

  add.addEventListener('click', function () {
    if (!add.disabled) addRule('').focus();
  });

  function openLinkedRule() {
    var loc = window.location;
    if (!loc || !loc.search || new URLSearchParams((loc.hash || '').slice(1)).get('tab') !== 'dyn-popups') return;
    var popup = new URLSearchParams(loc.search).get('popup');
    // Match the section ID accepted by PopupRule.popup (dynamic/l7/popups-model.ts:55).
    if (!popup || !/^[A-Za-z0-9_-]{6,64}$/.test(popup)) return;
    var pickers = rows.querySelectorAll('[name="popup"]');
    for (var i = 0; i < pickers.length; i++) {
      ${v2 ? "if (pickers[i].value === popup) { expand(rows.children[i]); return pickers[i]; }" : String.raw`if (pickers[i].value === popup) return pickers[i];`}
    }
    if (data.popups.some(function (item) { return item.section_public_id === popup; })) return addRule(popup);

    // The settings picker is capped. An active library pop-up can fall outside it.
    return ${v2 ? "saveFetch" : "fetch"}('/api/admin/leadgen/sections/' + encodeURIComponent(popup)).then(function (response) {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error();
      return response.json();
    }).then(function (section) {
      if (!section || section.public_id !== popup || section.display_mode !== 'popup' || section.status !== 'active') {
        status.textContent = 'The linked section is no longer available as a pop-up.';
        return;
      }
      data.popups.push({ section_public_id: popup, name: section.section_name });
      return addRule(popup);
    }, function () {
      status.textContent = ${v2 ? "notLoaded" : String.raw`'Could not load the linked pop-up. Reload this page to try again.'`};
    });
  }

${v2 ? POPUP_SAVE : String.raw`  function showIssues(body) {
    status.textContent = body.error || 'Could not save the pop-up rules.';
    (body.issues || []).forEach(function (issue) {
      var match = /^rules\[(\d+)\]/.exec(issue.path);
      var row = match && rows.children[Number(match[1])];
      append(row ? row.querySelector('[data-l7-issues]') : status, 'div', issue.message);
    });
  }

  var tag; // the rules as this tab shows them
  save.addEventListener('click', function () {
    if (save.disabled) return;
    readCondition();
    save.ariaBusy = 'true';
    setBusy(true);
    for (var i = 0; i < rows.children.length; i++) rows.children[i].querySelector('[data-l7-issues]').textContent = '';
    status.textContent = 'Saving...';
    var sent = JSON.stringify(data.rules);
    fetch(url, {
      method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'If-Match': tag || '*' },
      body: JSON.stringify({ rules: data.rules })
    }).then(function (response) {
      if (response.ok) {
        cleanRules = sent;
        tag = response.headers.get('ETag');
        if (typeof CustomEvent === 'function') root.dispatchEvent(new CustomEvent('lg:popup-rules-saved', { bubbles: true }));
        closeCondition();
        data.rules.forEach(markRuleSaved);
        status.textContent = 'Saved';
      } else return response.json().then(showIssues);
    }).catch(function () {
      status.textContent = 'Could not save the pop-up rules. Try again.';
    }).then(function () { save.ariaBusy = 'false'; setBusy(false); });
  });`}

  // The settings panel beside this table saves the same rules: take over what it changed, and only from the version shown here.
  document.addEventListener('lg:popup-panel-saved', function (event) {
    // A server on the way may mark a version as weak (W/ in front): it is the same version.
    function strong(version) { return String(version || '').replace(/^W\//, ''); }
    if (!data || ${v2 ? "!cleanRules || !event.detail.tag || !event.detail.tag.trim() || event.detail.tag.trim() === '*' || " : ""}!tag || strong(event.detail.before) !== strong(tag)) return;
    var clean = JSON.parse(cleanRules);
    event.detail.rules.forEach(function (now) {
      function mine(rule) { return rule.id === now.id; }
      var was = clean.find(mine), rule = data.rules.find(mine);
      if (was) Object.keys(Object.assign({}, was, now)).forEach(function (key) {
        if (JSON.stringify(now[key]) === JSON.stringify(was[key])) return;
        [was, rule].forEach(function (one) { if (one) { if (now[key] === undefined) delete one[key]; else one[key] = now[key]; } });
      });
    });
    cleanRules = JSON.stringify(clean);
    tag = event.detail.tag;
    syncSave();
  });

  setBusy(true);
  ${v2 ? `var opening = editor && editor.openPopupSettings ? editor.openPopupSettings() : saveFetch(url).then(function (response) {
    if (!response.ok) throw new Error();
    return response.json().then(function (body) { return { body: body, etag: response.headers.get('ETag') }; });
  });
  opening.then(function (reply) {
    if (!reply.etag || !reply.etag.trim() || reply.etag.trim() === '*') throw new Error();
    tag = reply.etag;
    return reply.body;` : `fetch(url).then(function (response) {
    if (!response.ok) throw new Error();
    tag = response.headers.get('ETag');
    return response.json();`}
  }).then(function (settings) {${v2 ? `
    if (!settings || !Array.isArray(settings.rules) || !Array.isArray(settings.popups) || !Array.isArray(settings.screens)) throw new Error();
    if (settings.questions && !Array.isArray(settings.questions)) throw new Error();
    settings.questions = settings.questions || [];` : ""}
    data = settings;
    function warnPlaced(name) {
      append(warnings, 'p', name + ${v2 ? "' is also on a page. Remove it there.'" : "' is also placed on a page. Remove it from the page; pop-ups open from these rules.'"}).className = 'alert alert-warning';
    }
    data.popups.forEach(function (p) {
      if (p.placed) warnPlaced(p.name);
    });
    (data.otherPlacedPopupNames || []).forEach(warnPlaced);
    renderPartPopups(data.part_popups);
    data.rules.forEach(renderRule);
    data.rules.forEach(markRuleSaved);
    cleanRules = JSON.stringify(data.rules);
    empty.hidden = data.rules.length > 0 || partRows.children.length > 0;
    if (!data.popups.length) empty.textContent = 'Set a section to Pop-up in the Studio to add a rule.';
    status.textContent = '';
    return openLinkedRule();
  }).then(function (control) {
    setBusy(false);
    if (control) control.focus();
  }).catch(function () {
${v2 ? "    rows.textContent = ''; fields.disabled = add.disabled = save.disabled = true; root.setAttribute('data-l7-unloaded', ''); status.textContent = notLoaded;" : String.raw`    status.textContent = 'Could not load the pop-up rules. Reload this page to try again.';`}
  });
}());`;

export const POPUPS_TAB_SCRIPT = popupsTabScript(true);
