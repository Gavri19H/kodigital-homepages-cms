import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import { baseTokenForRole, FUNNEL_TOKEN_ROLES, FUNNEL_TOKEN_ROLE_LABELS } from "../../../../public/leadgen/designs/theme";
import { popupPanels } from "../../../../public/leadgen/dynamic/l7/popups-model";
import { PLAIN_JSON_SCRIPT } from "../slots";
import { SAVE_FETCH } from "../../save-fetch";
import { conditionEditorScript } from "./condition-editor";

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
  ${conditionEditorScript(v2)}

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

  function picker(parent, name, label, choices, selected, missing) {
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
    select.value = selected;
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
  var pendingRules;
  root.setAttribute('data-l7-inline', '');
  add.textContent = '+ Add pop-up rule';
  function screenNames(rule) {
    return (rule.where || []).map(function (id) {
      var screen = data.screens.find(function (item) { return item.section_public_id === id; });
      return screen ? screen.name : 'Saved screen no longer listed';
    }).join(', ') || 'Every screen';
  }
  function picked(select) {
    var item = Array.prototype.find.call(select.options, function (option) { return option.value === select.value; });
    return item ? item.textContent : '';
  }
  function expand(row, show) {
    if (activeCondition && (!show || activeCondition.rule.id !== row.getAttribute('data-l7-rule'))) closeCondition();
    Array.prototype.forEach.call(rows.children, function (item) {
      var visible = item === row && show;
      item.querySelector('[data-l7-summary]').setAttribute('aria-expanded', String(visible));
      Array.prototype.forEach.call(item.children, function (cell, i) { if (i) cell.hidden = !visible; });
    });
  }
  function ruleTab(name) {
    var entry = document.querySelector('[data-insp-entry="fn-popups"]');
    var tab = entry && entry.querySelector('[data-insp-tab-btn="' + name + '"]');
    if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
  }
  ${PLAIN_JSON_SCRIPT}
  // Taken back by hand is as stored: neither the order of a rule's settings nor that of its picked screens says anything.
  function asStored() {
    function plain(rules) { return plainJson(rules.map(function (rule) { return Object.assign({}, rule, { where: (rule.where || []).slice().sort() }); })); }
    return plain(data.rules) === plain(JSON.parse(cleanRules));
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
    save.disabled = ${v2 ? "!pendingRules && asStored()" : "JSON.stringify(data.rules) === cleanRules"};
  }
  ['input', 'change', 'click'].forEach(function (type) { root.addEventListener(type, syncSave); });

  function setBusy(busy) {
    isBusy = busy;
    fields.disabled = ${v2 ? "busy && !data" : "busy"};
    add.disabled = busy || !data.popups.length;
    save.disabled = busy;
    if (!busy) syncSave();
  }

  function edited(row) {
    ${v2 ? 'if (!pendingRules) ' : ""}status.textContent = '';
    if (row) row.querySelector('[data-l7-issues]').textContent = '';${v2 ? `
    if (row && row.describe) {
      row.children[0].appendChild(row.querySelector('[data-l7-issues]'));
      row.describe();
    }` : ""}
    syncSave();
  }

  function answerFields(parent, trigger) {
    var choices = [['', 'Any answer']];
    var current;
    data.questions.forEach(function (q) {
      choices.push([q.question_key, q.label]);
      if (q.question_key === trigger.question) current = q;
    });
    var question = picker(${v2 ? "append(parent, 'label', 'Question')" : "parent"}, 'question', 'Question', choices, trigger.question || '', 'Question no longer on this funnel');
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
    var value = picker(${v2 ? "append(parent, 'label', 'Answer'), 'value', 'Answer'" : "parent, 'value', 'Answer value'"}, valueOptions, selected);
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
    timerRequest = fetch('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quote))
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
        data.rules.forEach(function (rule) {
          if (rule.trigger.kind !== 'timer_end') return;
          var summary = ruleControl(rule, '[data-l7-trigger-summary]');
          if (summary) summary.textContent = timerSummary(rule.trigger.timer);${v2 ? `
          var row = summary && summary.closest('[data-l7-rule]');
          if (row) row.describe();` : ""}
        });
        timerRequest = null;
        return groups;
      }).catch(function (error) { timerRequest = null; throw error; });
    return timerRequest;
  }

  function openTimer(rule, done) {
    closeCondition();
    var container = ruleControl(rule, '[data-l7-timer-editor]');
    var trigger = rule.trigger;
    container.textContent = '';
    var host = append(container, 'div', 'Loading timers...');
    function stillOpen() {
      return data.rules.indexOf(rule) >= 0 && rule.trigger === trigger && host.parentNode === container;
    }
    loadTimers().then(function (groups) {
      if (!stillOpen()) return;
      if (!groups.length) {
        host.textContent = 'This funnel has no timers yet. Add one in Funnel \u203a Variables.';
        return;
      }
      host.textContent = '';
      var select = picker(${v2 ? "append(host, 'label', 'Timer')" : "host"}, 'timer', 'Timer', [['', 'Choose a timer']], '');
      select.firstChild.disabled = true;
      groups.forEach(function (group) {
        var options = append(select, 'optgroup');
        options.setAttribute('label', group.group);
        group.items.forEach(function (item) { append(options, 'option', item.label).value = item.id; });
      });
      select.value = timerLabels[trigger.timer] ? trigger.timer : '';
      select.addEventListener('change', function () {
        if (!stillOpen() || !select.value) return;
        trigger.timer = select.value;
        done();
      });
    }, function () {
      if (stillOpen()) host.textContent = 'Could not load timers. Choose Set timer to try again.';
    });
  }

  function triggerEditor(parent, rule, row, openNow) {
    var kind = rule.trigger.kind;
    var editor = window.__L7_TRIGGER_EDITORS[kind];
    var set = button(parent, 'Set\u2026');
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
      summary.textContent = kind === 'timer_end' ? timerSummary(rule.trigger.timer) : conditionSummary(rule.trigger.condition);
    }
    function open() {
      editor(rule, function () { describe(); edited(row); });
    }
    if (kind === 'timer_end') {
      append(parent, 'div').setAttribute('data-l7-timer-editor', '');
      if (rule.trigger.timer) loadTimers().catch(function () { summary.textContent = 'Could not load the saved timer.'; });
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
    } else if (trigger.kind === 'time_on_screen') {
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
    var caption = append(parent, 'span', 'Only when');
    caption.className = 'form-help';
    var set = button(parent, 'Set\u2026');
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
      summary.textContent = rule.show_when === undefined ? 'Always' : conditionSummary(rule.show_when);
      clear.hidden = rule.show_when === undefined;
    }
    describe();
    if (!builder) {
      set.disabled = true;
      return;
    }
    set.addEventListener('click', function () {
      openCondition(rule, function () { describe(); edited(row); }, 'show');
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
${v2 ? `    var picker = append(parent, 'details');
    picker.setAttribute('data-l7-screens', '');
    var every = append(picker, 'summary', screenNames(rule));
    parent = append(picker, 'div');` : `    var every = append(parent, 'span', 'Every screen');
    every.hidden = !!(rule.where && rule.where.length);`}
    function screen(id, name, missing) {
      var check = checkbox(parent, 'where', id, (rule.where || []).indexOf(id) >= 0, name);
      check.addEventListener('change', function () {
        var where = rule.where || [];
        if (check.checked && where.indexOf(id) < 0) rule.where = where.concat(id);
        if (!check.checked) {
          rule.where = where.filter(function (picked) { return picked !== id; });
          if (missing) parent.removeChild(check.parentNode);
        }
        ${v2 ? "every.textContent = screenNames(rule);" : "every.hidden = !!(rule.where && rule.where.length);"}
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

  function renderPartPopups(parts) {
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

  function renderEditLink(slot, rule) {
    slot.textContent = '';
    if (!rule.id || !rule.popup || slot.getAttribute('data-l7-saved-popup') !== rule.popup) return;
    var link = append(slot, 'a', 'Edit this pop-up ›');
    link.setAttribute('href', '/admin/leadgen/sections/' + encodeURIComponent(rule.popup)
      + '/edit?popup_rule=' + encodeURIComponent(rule.id) + studioContext);
  }

  // Drafts already have a local ID. Only a settings read or a successful Save confirms the target.
  function markRuleSaved(rule, index) {
    var slot = rows.children[index].querySelector('[data-l7-saved-popup]');
    slot.setAttribute('data-l7-saved-popup', rule.popup);
    renderEditLink(slot, rule);
  }

  function renderRule(rule) {
    var row = append(rows, 'tr');
    row.setAttribute('data-l7-rule', rule.id);
${v2 ? `    var head = append(row, 'td');
    var summary = button(head, '');
    summary.setAttribute('data-l7-summary', '');
    var name = append(summary, 'b'), detail = append(summary, 'small');
    summary.addEventListener('click', function () { expand(row, summary.getAttribute('aria-expanded') !== 'true'); });
` : ""}    var openCell = ruleCell(row, ${v2 ? "'Open'" : "headings[0].textContent"});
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
    var shapeLabel = append(openCell, 'label', 'Shape');
    shapeLabel.className = 'form-help';
    var shape = picker(shapeLabel, 'shape', 'Shape', shapes, rule.shape || '');
    shape.addEventListener('change', function () {
      if (shape.value) rule.shape = shape.value;
      else delete rule.shape;
    });
    var panelLabel = append(openCell, 'label', 'Panel colour');
    panelLabel.className = 'form-help';
    var panel = picker(panelLabel, 'panel', 'Panel colour', panels, rule.panel || '', 'Colour no longer offered');
    var palette = ${JSON.stringify(Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, baseTokenForRole(getFunnelDesign(), role)])))};
    var colourBox = append(panelLabel, 'span');
    colourBox.setAttribute('data-theme-colour-box', '');
    var spot = append(colourBox, 'i');
    spot.setAttribute('data-insp-swatch', '');
    var more = append(colourBox, 'button', '⋯');
    more.type = 'button';
    more.setAttribute('aria-label', 'Panel colour choices');
    colourBox.appendChild(panel);
    function paintPanel() { spot.style.backgroundColor = palette[panel.value || 'card_background'] || panel.value; }
    paintPanel();
    var menu = append(colourBox, 'span');
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', 'Panel colour');
    menu.setAttribute('data-colour-menu', '');
    menu.hidden = true;
    more.setAttribute('aria-haspopup', 'listbox');
    function closePanel() { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); }
    more.addEventListener('click', function (event) {
      event.preventDefault();
      if (!menu.hidden) { closePanel(); return; }
      menu.textContent = '';
      Array.prototype.forEach.call(panel.options, function (option) {
        var choice = append(menu, 'button');
        choice.type = 'button';
        choice.setAttribute('role', 'option');
        choice.setAttribute('aria-selected', String(option.selected));
        var chip = append(choice, 'i');
        chip.style.cssText = 'display:inline-block;width:14px;height:14px;border-radius:4px;margin-right:6px';
        chip.style.background = palette[option.value || 'card_background'] || option.value;
        choice.appendChild(document.createTextNode(option.textContent));
        choice.onclick = function (ev) {
          ev.preventDefault();
          panel.value = option.value;
          closePanel();
          panel.dispatchEvent(new Event('change', { bubbles: true }));
          more.focus({ preventScroll: true });
        };
      });
      menu.hidden = false;
      more.setAttribute('aria-expanded', 'true');
      menu.querySelector('button').focus({ preventScroll: true });
    });
    colourBox.addEventListener('focusout', function (ev) { if (!colourBox.contains(ev.relatedTarget)) closePanel(); });
    colourBox.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && !menu.hidden) { ev.preventDefault(); closePanel(); more.focus({ preventScroll: true }); }
    });
    panel.addEventListener('change', function () {
      paintPanel();
      if (panel.value) rule.panel = panel.value;
      else delete rule.panel;
    });
    var issues = append(${v2 ? "head" : "openCell"}, 'div');
    issues.className = 'form-error';
    issues.setAttribute('data-l7-issues', '');
    issues.setAttribute('role', 'alert');

    var when = ruleCell(row, ${v2 ? "'When'" : "headings[1].textContent"});
    var kind = picker(when, 'kind', 'When', kinds, rule.trigger.kind, 'Choose when to open');
    var params = append(when, 'div');
    params.setAttribute('data-l7-params', '');
    parameters(params, rule, row);
    var only = append(when, 'div');
    only.setAttribute('data-l7-show-when', '');
    showWhen(only, rule, row);
    kind.addEventListener('change', function () {
      closeCondition(rule);
      rule.trigger = { kind: kind.value };
      if (kind.value === 'manual') delete rule.show_when;
      showWhen(only, rule, row);
      parameters(params, rule, row, kind.value === 'condition');
    });
    screenChecks(ruleCell(row, ${v2 ? "'Where'" : "headings[2].textContent"}), rule);
    var current = rule.once === false ? 'always' : rule.once === 'screen_visit' ? 'screen_visit' : 'visitor';
    var once = picker(ruleCell(row, 'How often'), 'once', 'How often', often, current);
    once.addEventListener('change', function () {
      rule.once = once.value === 'visitor' ? true : once.value === 'always' ? false : 'screen_visit';
    });
${v2 ? `    var frequency = once.parentNode;
    var overlap = picker(append(frequency, 'label', 'If another opens'), 'if_another_open', 'If another opens',
      [['wait_then_open', 'Wait, then open'], ['skip_time', 'Skip this time']], rule.if_another_open || 'skip_time', 'Custom (kept)');
    overlap.addEventListener('change', function () { rule.if_another_open = overlap.value; });
    row.describe = function () {
      name.textContent = picked(open);
      var trigger = rule.trigger, whenText = picked(kind);
      if (trigger.kind === 'time_on_screen' && trigger.seconds) whenText = 'After ' + trigger.seconds + ' seconds';
      if (trigger.question) {
        var answer = params.querySelector('[name="value"]');
        whenText = 'After ' + picked(params.querySelector('[name="question"]')) + (answer && answer.value ? ' · ' + picked(answer) : '');
      }
      var text = params.querySelector('[data-l7-trigger-summary]');
      detail.textContent = [text && text.textContent || whenText, screenNames(rule), picked(once)].join(' · ');
    };
    row.describe();
    summary.setAttribute('aria-expanded', 'false');
` : ""}    var remove = button(append(row, 'td'), 'Remove');
    remove.setAttribute('data-l7-remove', '');
    remove.addEventListener('click', function () {
      closeCondition(rule);
      data.rules.splice(data.rules.indexOf(rule), 1);
      rows.removeChild(row);
      empty.hidden = data.rules.length > 0 || partRows.children.length > 0;
      edited();
      add.focus();
    });
${v2 ? `    Array.prototype.forEach.call(row.children, function (cell, i) { if (i) cell.hidden = true; });
` : ""}    row.addEventListener('input', function () { edited(row); });
    row.addEventListener('change', function () { edited(row); });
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

  function addRule(popup) {
    // A library pick chooses the section only. Leave When for the operator.
    var rule = { id: newId(), popup: popup, trigger: { kind: popup ? '' : 'after_answer' }, where: [], once: true };
    data.rules.push(rule);
    empty.hidden = true;
    edited();
    ${v2 ? `var control = renderRule(rule);
    expand(rows.children[data.rules.length - 1], true);
    ruleTab(popup ? 'When' : 'Opens');
    return control;` : "return renderRule(rule);"}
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
      if (pickers[i].value === popup) {${v2 ? " expand(rows.children[i], true); ruleTab('Opens');" : ""} return pickers[i]; }
    }
    if (data.popups.some(function (item) { return item.section_public_id === popup; })) return addRule(popup);

    // The settings picker is capped. An active library pop-up can fall outside it.
    return fetch('/api/admin/leadgen/sections/' + encodeURIComponent(popup)).then(function (response) {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error();
      return response.json();
    }).then(function (section) {
      if (!section || section.public_id !== popup || section.display_mode !== 'popup' || section.status !== 'active') {
        status.setAttribute('role', 'alert'); status.textContent = 'The linked section is no longer available as a pop-up.';
        return;
      }
      data.popups.push({ section_public_id: popup, name: section.section_name });
      return addRule(popup);
    }, function () {
      status.setAttribute('role', 'alert'); status.textContent = 'Could not load the linked pop-up. Reload this page to try again.';
    });
  }

  function showIssues(body) {
    status.setAttribute('role', 'alert'); status.textContent = ${v2 ? "'Not saved. Try again.'" : "body.error || 'Could not save the pop-up rules.'"};
    (body.issues || []).forEach(function (issue) {
      var match = /^rules\[(\d+)\]/.exec(issue.path);
      var row = match && rows.children[Number(match[1])];
${v2 ? `      if (row && /seconds/.test(issue.path)) {
        var field = row.querySelector('[name="seconds"]');
        if (field) {
          expand(row, true);
          ruleTab('When');
          field.parentNode.appendChild(row.querySelector('[data-l7-issues]'));
          field.focus();
        }
      }
` : ""}      append(row ? row.querySelector('[data-l7-issues]') : status, 'div', issue.message);
    });
  }

  var tag; // the rules as this tab shows them
  save.addEventListener('click', function () {
    if (save.disabled) return;
    readCondition();
    save.ariaBusy = 'true';
    setBusy(true);
    for (var i = 0; i < rows.children.length; i++) rows.children[i].querySelector('[data-l7-issues]').textContent = '';
    status.setAttribute('role', 'status'); status.textContent = 'Saving...';
    var sent = JSON.stringify(data.rules);
${v2 ? `    ${SAVE_FETCH}
    function refused(uncertain) {
      status.setAttribute('role', 'alert');
      status.style.color = uncertain ? '#8A5A00' : '#C0392B';
      status.textContent = uncertain ? 'Save not confirmed. Try again.' : 'Not saved. Try again.';
    }
    function confirmed(version, rules) {
      if (!version) return refused(true);
      cleanRules = rules;
      tag = version;
      pendingRules = undefined;
      if (typeof CustomEvent === 'function') root.dispatchEvent(new CustomEvent('lg:popup-rules-saved', { bubbles: true }));
      if (asStored()) {
        closeCondition();
        data.rules.forEach(markRuleSaved);
        status.textContent = 'Saved.';
      } else status.textContent = 'Unsaved changes';
    }
    function writeRules() {
      if (!tag) return Promise.resolve(refused(true));
      pendingRules = sent;
      return saveFetch(url, {
        method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'If-Match': tag },
        body: JSON.stringify({ rules: JSON.parse(sent) })
      }).then(function (response) {
        if (response.ok) return confirmed(response.headers.get('ETag'), sent);
        if (response.status >= 500) throw new Error();
        pendingRules = undefined;
        refused(false);
        return response.json().then(function (body) {
          if (body && Array.isArray(body.issues)) showIssues({ error: status.textContent, issues: body.issues });
        }).catch(function () {});
      });
    }
    function reconcile() {
      return saveFetch(url, { cache: 'no-store' }).then(function (response) {
        if (!response.ok) throw new Error();
        var version = response.headers.get('ETag');
        return response.json().then(function (stored) {
          if (!Array.isArray(stored.rules) || !version) throw new Error();
          if (plainJson(stored.rules) === plainJson(JSON.parse(pendingRules))) {
            var alreadySent = pendingRules === sent;
            confirmed(version, pendingRules);
            if (asStored() || alreadySent) return;
          } else if (version !== tag) {
            pendingRules = undefined;
            return refused(false);
          }
          return writeRules();
        });
      });
    }
    status.style.color = '';
    (pendingRules ? reconcile() : writeRules())
      .catch(function () {
      refused(true);
` : `    fetch(url, {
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
      } else return response.json().then(showIssues${v2 ? ", function () { showIssues({}); }" : ""});
    }).catch(function () {
      status.setAttribute('role', 'alert'); status.textContent = 'Could not save the pop-up rules. Try again.';
`}    }).then(function () { save.ariaBusy = 'false'; setBusy(false); });
  });

  // The settings panel beside this table saves the same rules: take over what it changed, and only from the version shown here.
  document.addEventListener('lg:popup-panel-saved', function (event) {
    // A server on the way may mark a version as weak (W/ in front): it is the same version.
    function strong(version) { return String(version || '').replace(/^W\//, ''); }
    if (!data || !tag || strong(event.detail.before) !== strong(tag)) return;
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
  fetch(url).then(function (response) {
    if (!response.ok) throw new Error();
    tag = response.headers.get('ETag');
    return response.json();
  }).then(function (settings) {
    data = settings;
    function warnPlaced(name) {
      window.__studio.messages.panelNote(append(warnings, 'div', ''), {
        kind: 'warning', text: name + ' is on a page. Check the first page too.'
      });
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
    status.setAttribute('role', 'alert'); status.textContent = 'Could not load the pop-up rules. Reload this page to try again.';
  });
}());`;

export const POPUPS_TAB_SCRIPT = popupsTabScript(true);
