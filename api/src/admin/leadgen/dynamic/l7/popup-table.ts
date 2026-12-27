import { popupOverlapBinding } from "../../inspector/spec/funnel-screens/fn-popups";

// Full editor only. The row owns its controls even while folded. The shared
// condition editor follows the currently expanded rule.
export const POPUP_TABLE = String.raw`
  var currentRow;
  var notLoaded = 'Not loaded. Reload the page.';
  root.setAttribute('data-popup-table', '');
  headings[0].textContent = 'Pop-up';
  add.textContent = '+ Pop-up rule';
  var actions = save.parentNode;
  actions.appendChild(status);
  actions.appendChild(save);
  function say(text) {
    var error = text && text !== 'Saved.' && text !== 'Saving…';
    status.setAttribute('role', error ? 'alert' : 'status');
    status.textContent = text;
  }

  function fold(parent, name) {
    var box = append(parent, 'details');
    append(box, 'summary', name);
    return box;
  }
  function group(parent, name) {
    var box = append(parent, 'div');
    box.className = 'popup-group';
    append(box, 'span', name).className = 'popup-label';
    return box;
  }
  function whereText(rule) {
    var ids = rule.where || [];
    if (!ids.length) return 'Every screen';
    if (ids.length > 1) return ids.length + ' screens';
    var screen = data.screens.find(function (s) { return s.section_public_id === ids[0]; });
    return screen ? screen.name : 'Missing screen';
  }
  function wherePicker(parent, rule) {
    var box = fold(parent, whereText(rule));
    box.className = 'popup-where';
    var search = append(box, 'input');
    search.setAttribute('type', 'search');
    search.setAttribute('aria-label', 'Find screen');
    search.placeholder = 'Find screen';
    var list = append(box, 'div');
    list.className = 'popup-screens';
    screenChecks(list, rule);
    function filter() {
      Array.prototype.forEach.call(list.querySelectorAll('label'), function (label) {
        label.hidden = label.textContent.toLowerCase().indexOf(search.value.trim().toLowerCase()) < 0;
      });
    }
    search.addEventListener('input', function (event) { filter(); event.stopPropagation(); });
    search.addEventListener('change', function (event) { event.stopPropagation(); });
    box.addEventListener('toggle', function () {
      if (!box.open) return;
      search.value = '';
      filter();
      Array.prototype.forEach.call(list.querySelectorAll('input'), function (input) {
        if (!input.checked) list.appendChild(input.parentNode);
      });
      list.scrollTop = 0;
    });
  }
  function overlapPicker(row, rule) {
    // The runtime skips the trigger when another pop-up is already open.
    var label = 'If another pop-up is open';
    var choices = ${JSON.stringify(popupOverlapBinding.valueMap!.map(({ stored, option }) => [stored, option]))};
    var stored = rule.if_another_open;
    var other = stored === 'replace' ? 'Replace' : 'Open on top';
    var select = picker(group(row.frequency, label), 'if_another_open', label, choices,
      stored || 'skip_time', other + ' (kept)');
    select.addEventListener('change', function () {
      if (select.value === 'skip_time' && !row.savedOverlap) delete rule.if_another_open;
      else rule.if_another_open = select.value;
    });
  }
  function expand(row) {
    if (row === currentRow) return;
    if (currentRow) {
      closeCondition();
      currentRow.body.hidden = true;
      currentRow.arrow.textContent = '▸';
      currentRow.head.setAttribute('aria-expanded', 'false');
      var timer = currentRow.querySelector('[data-l7-timer-editor]');
      if (timer) timer.textContent = '';
    }
    currentRow = row;
    if (row) {
      row.body.hidden = false;
      row.arrow.textContent = '▾';
      row.head.setAttribute('aria-expanded', 'true');
      var trigger = row.popupRule.trigger;
      if (builder && trigger.kind === 'timer_end' && trigger.timer) readTimerLabel(row.popupRule);
    }
  }
  function readTimerLabel(rule) {
    var trigger = rule.trigger;
    (timerLabels ? Promise.resolve() : loadTimers()).then(function () {
      if (currentRow && currentRow.popupRule === rule && rule.trigger === trigger) {
        ruleControl(rule, '[data-l7-trigger-summary]').textContent = timerSummary(trigger.timer);
      }
    }, function () { timerUnavailable(rule, trigger); });
  }
  function timerUnavailable(rule, trigger) {
    if (!currentRow || currentRow.popupRule !== rule || rule.trigger !== trigger) return;
    ruleControl(rule, '[data-l7-trigger-set]').disabled = true;
    ruleControl(rule, '[data-l7-timer-editor]').textContent = '';
    ruleControl(rule, '[data-l7-trigger-summary]').textContent = notLoaded;
  }
  function makeRow(row, rule) {
    row.popupRule = rule;
    var cell = append(row, 'td');
    cell.setAttribute('colspan', '5');
    var head = row.head = button(cell, '');
    head.className = 'popup-head';
    head.setAttribute('aria-expanded', 'false');
    var name = append(head, 'span'), when = append(head, 'span'), where = append(head, 'span'), frequency = append(head, 'span');
    row.arrow = append(head, 'span', '▸');
    row.arrow.className = 'popup-arrow';
    row.arrow.setAttribute('aria-hidden', 'true');
    var body = row.body = append(cell, 'div');
    body.hidden = true;
    body.className = 'popup-body';
    head.addEventListener('click', function () { expand(currentRow === row ? null : row); });
    var common = append(body, 'div');
    common.className = 'popup-common';
    var first = group(common, 'Pop-up');
    row.when = group(common, 'When');
    row.frequency = group(common, 'How often');
    row.locationBox = group(common, 'Where');
    row.look = fold(body, 'Look');
    row.only = fold(body, 'Only when');
    row.refresh = function () {
      var item = data.popups.find(function (p) { return p.section_public_id === rule.popup; });
      name.textContent = name.title = item ? item.name : rule.popup ? 'Missing pop-up' : 'Choose a pop-up';
      var kind = rule.trigger.kind;
      var choice = kinds.find(function (pair) { return pair[0] === kind; });
      when.textContent = when.title = kind === 'part_percent' ? 'At ' + rule.trigger.percent + '%'
        : kind === 'leave_pointer' ? 'Leaves the page' : kind === 'leave' ? 'Leaves or Back'
        : kind === 'manual' ? 'Button or link' : kind === 'condition' ? 'Condition met' : choice ? choice[1] : 'Choose when';
      where.textContent = where.title = whereText(rule);
      row.locationBox.querySelector('summary').textContent = where.title;
      frequency.textContent = rule.once === false ? 'Every time' : rule.once === 'screen_visit' ? 'Once a visit' : 'Once per visitor';
      row.only.hidden = kind === 'manual';
      head.title = name.title;
      add.disabled = isBusy || !data.popups.length || data.rules.length >= 20;
    };
    row.issue = append(body, 'div');
    row.issue.setAttribute('data-l7-issues', '');
    return first;
  }
  function partList(parts) {
    if (!parts || !parts.length) return;
    var cell = append(append(partRows, 'tr'), 'td');
    cell.setAttribute('colspan', '5');
    var box = fold(cell, 'Set on parts · ' + parts.length);
    parts.forEach(function (part) {
      var line = append(box, 'div');
      line.className = 'popup-part';
      [part.name, part.opened_by, part.screen_name].forEach(function (text) { append(line, 'span', text); });
    });
    partRows.hidden = false;
  }
  function fullSelection(select) {
    select.setAttribute('data-insp-list', '');
    if (!select.before) return;
    // Keep the native list, sizing its closed face to the full selection.
    var face = document.createElement('span');
    face.className = 'popup-selection';
    select.before(face);
    face.appendChild(select);
    var text = append(face, 'span');
    text.setAttribute('aria-hidden', 'true');
    function describe() {
      var option = select.options[select.selectedIndex];
      text.textContent = select.title = option ? option.textContent : '';
    }
    select.addEventListener('change', describe);
    describe();
  }
  // Use the builder's typed add/remove handlers. Values outside today's
  // choices remain editable in the original free-entry controls.
  function conditionAnswers(row, entry) {
    var select = row.querySelector('.lg-rb-answer');
    var choices = conditionFields.find(function (field) { return field.internal_field === entry.field; });
    if (!select || !choices || !choices.stored_choices || !Array.isArray(entry.values)) return;
    var zone = select.parentNode, addAnswer = select.nextElementSibling;
    var list = zone.querySelector('.popup-answers');
    if (!list) {
      var extra = fold(zone, 'Other values');
      extra.className = 'popup-extra';
      Array.prototype.forEach.call(zone.querySelectorAll('.lg-rb-chips,.lg-rb-chip-entry,.lg-rb-chip-vtype,button'), function (control) {
        if (control !== addAnswer && control.parentNode === zone) extra.appendChild(control);
      });
      list = append(zone, 'div');
      list.className = 'popup-answers';
      select.hidden = addAnswer.hidden = true;
      choices.stored_choices.forEach(function (answer, index) {
        var input = checkbox(list, 'answer', String(index), false, answer.label);
        input.addEventListener('change', function () {
          if (input.checked) {
            select.value = String(index);
            addAnswer.click();
          } else if (input.removeAnswer) input.removeAnswer.click();
        });
      });
    }
    var chips = zone.querySelectorAll('.lg-rb-chip');
    if (entry.values.some(function (value) {
      return !choices.stored_choices.some(function (answer) { return answer.stored === value; });
    })) zone.querySelector('.popup-extra').open = true;
    Array.prototype.forEach.call(list.querySelectorAll('input'), function (input, index) {
      var picked = entry.values.indexOf(choices.stored_choices[index].stored);
      input.checked = picked >= 0;
      if (chips[picked]) {
        chips[picked].hidden = true;
        input.removeAnswer = chips[picked].querySelector('button');
      }
    });
  }
  function describeCondition(summary, text) {
    summary.textContent = '';
    if (!/^When /.test(text)) { summary.textContent = text; return; }
    append(summary, 'span', 'when').className = 'popup-when';
    summary.appendChild(document.createTextNode(' ' + text.slice(5)));
  }
  function tidyConditions() {
    if (!activeCondition || conditionBox.hidden || !conditionInput.value) return;
    var advanced = cards.querySelector('.lg-rb-advanced');
    if (advanced && !advanced.hasAttribute('data-fold-ready')) {
      advanced.open = false;
      advanced.setAttribute('data-fold-ready', '');
      var warning = cards.querySelector('.lg-rb-warning');
      if (warning) warning.textContent = 'Read-only condition';
    }
    var groups = (JSON.parse(conditionInput.value) || {}).groups;
    if (!Array.isArray(groups)) return;
    var remaining = groups.slice();
    Array.prototype.forEach.call(cards.querySelectorAll('.lg-rb-row'), function (row) {
      var field = row.querySelector('.lg-rb-field');
      var remove = row.querySelector('[aria-label="Remove condition"]');
      if (remove && remove.textContent !== 'Remove') remove.textContent = 'Remove';
      var answer = row.querySelector('.lg-rb-answer');
      var type = row.querySelector('.lg-rb-vtype option[value="choice"]');
      if (type) type.textContent = 'Answer';
      if (answer && !row.querySelector('.lg-rb-chips') && !answer.hasAttribute('data-insp-list')) fullSelection(answer);
      if (!field) return;
      if (!field.hasAttribute('data-insp-list')) fullSelection(field);
      var index = remaining.findIndex(function (item) { return item.field === field.value; });
      if (index >= 0) conditionAnswers(row, remaining.splice(index, 1)[0]);
    });
  }
  conditionInput.addEventListener('input', tidyConditions);
  function percentFields(parent, trigger) {
    var part = append(append(parent, 'label', 'Part'), 'input');
    part.name = 'part';
    part.type = 'text';
    part.value = trigger.part;
    part.addEventListener('input', function () { trigger.part = part.value.trim(); });
    var percent = append(append(parent, 'label', 'Percent'), 'input');
    percent.name = 'percent';
    percent.type = 'number';
    percent.min = '1';
    percent.max = '99';
    percent.value = trigger.percent;
    percent.addEventListener('input', function () { trigger.percent = Number(percent.value); });
  }
`;

export const POPUP_SAVE = String.raw`
  var tag, uncertain = false, requestNumber = 0;
  var unsure = 'Save not confirmed. Try again.';
  var refused = 'Not saved. Try again.';
  var conflict = 'Changed in another window. Copy your change, reload, then save again.';
  function clearIssues(row) {
    if (row.issue) row.issue.textContent = '';
    Array.prototype.forEach.call(row.querySelectorAll('[data-l7-issues]'), function (line) {
      if (line.hasAttribute('data-l7-extra')) line.parentNode.removeChild(line);
      else line.textContent = '';
    });
  }
  function showIssues(body, code) {
    if (code === 412) { say(conflict); return; }
    if (code === 404) { say('Reopen the funnel.'); return; }
    if (code === 409 && body && (body.error === "This save would switch the funnel's engine" || body.how === 'Use Move to the new engine')) {
      say('Not saved. Move this funnel to the new engine first.');
      return;
    }
    var issues = body && Array.isArray(body.issues) ? body.issues : [];
    var gone = 'This pop-up is gone. Pick another.';
    if (code === 409 && body && body.error === 'A pop-up in this list was removed just now. Reload the page to see the rules.') {
      say(gone);
      return;
    }
    var labels = {
      answer:['value','Answer'], question:['question','Question'], timer:['timer','Timer'],
      condition:['condition','Condition'], show_when:['show','Only when'], where:['where','Where'],
      once:['once','How often'], shape:['shape','Shape'], panel:['panel','Panel colour'],
      if_another_open:['if_another_open','Overlap'], exit:['exit','Exit'], never_right_after:['exit','Never right after']
    };
    var seen = Object.create(null), first;
    say('');
    issues.forEach(function (issue) {
      if (!issue) return;
      var match = /^rules\[(\d+)\]/.exec(issue.path);
      var row = match && rows.children[Number(match[1])];
      var field, message;
      switch (issue.code) {
        case 'invalid_settings': case 'invalid_rules': case 'unknown_key': message = 'Reopen the funnel.'; break;
        case 'invalid_rule': case 'invalid_id': case 'duplicate_id': field = 'id'; message = 'Recreate this rule.'; break;
        case 'too_many_rules': message = 'Keep at most 20 rules.'; break;
        case 'invalid_popup': field = 'popup'; message = row && !row.popupRule.popup ? 'Pick a pop-up.' : gone; break;
        case 'invalid_screen': field = 'where'; message = 'A screen of this rule is gone. Pick another.'; break;
        case 'invalid_trigger': case 'invalid_trigger_kind': field = 'kind'; message = 'Choose when.'; break;
        case 'invalid_seconds': field = 'seconds'; message = 'Enter between 1 and 600 seconds.'; break;
        case 'invalid_part': case 'invalid_percent': field = 'percent'; message = 'Choose a part and 1–99%.'; break;
        default:
          var key = typeof issue.code === 'string' && /^invalid_/.test(issue.code) && issue.code.slice(8);
          if (!Object.prototype.hasOwnProperty.call(labels, key)) return;
          field = labels[key][0];
          message = 'Choose ' + labels[key][1] + ' again.';
      }
      if (!row || !field) { say(message); return; }
      var id = match[1] + ':' + field;
      if (seen[id]) return;
      seen[id] = true;
      if (!first) first = row;
      var target = row.querySelector('[name="' + field + '"]');
      var parent = field === 'show' ? row.only : field === 'where' ? row.locationBox :
        field === 'seconds' ? row.when : target ? target.parentNode :
        field === 'timer' || field === 'condition' ? row.when : row.body;
      if (parent === row.only || field === 'shape' || field === 'panel') (field === 'show' ? row.only : row.look).open = true;
      if (field === 'panel') parent = row.look;
      if (target && target.closest('.popup-selection')) parent = target.parentNode.parentNode;
      var line = row.issue;
      if (line.textContent) {
        line = append(parent, 'div');
        line.setAttribute('data-l7-extra', '');
      } else parent.appendChild(line);
      line.textContent = message;
      line.className = 'form-error';
      line.setAttribute('role', 'alert');
      line.setAttribute('data-l7-issues', field);
    });
    if (first) {
      expand(first);
      var error = first.issue;
      if (error && error.scrollIntoView) error.scrollIntoView({ block: 'nearest' });
    }
    else if (!status.textContent) say(refused);
  }
  save.addEventListener('click', function () {
    if (save.disabled || isBusy) return;
    readCondition();
    var draft = JSON.stringify(data.rules), request = ++requestNumber;
    var atPress = currentRow;
    save.ariaBusy = 'true';
    setBusy(true);
    Array.prototype.forEach.call(rows.children, clearIssues);
    say('Saving…');

    // Resolve the exact unanswered PUT before attempting any correction.
    // The server acknowledges the same bytes even if their old tag is stale.
    function send(write) {
      function unknown() {
        uncertain = write;
        say(unsure);
      }
      return saveFetch(url, {
        method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'If-Match': write.tag },
        body: write.body
      }).then(function (response) {
        return response.json().catch(function () { return null; }).then(function (body) {
          if (request !== requestNumber || write.tag !== tag) { say(conflict); return; }
          if (response.status >= 400 && response.status < 500) {
            // A definitive refusal settles the replay. The next press submits the current draft.
            var replay = uncertain === write;
            if (response.status !== 412) uncertain = false;
            if (currentRow !== atPress || (!replay && write.rules !== JSON.stringify(data.rules))) {
              say(response.status === 412 ? conflict : refused);
              return;
            }
            return showIssues(body, response.status);
          }
          var version = response.headers.get('ETag');
          if (!response.ok || !body || body.saved !== true || !version || !version.trim() || version.trim() === '*') return unknown();
          tag = version;
          cleanRules = write.rules;
          uncertain = false;
          var stored = JSON.parse(cleanRules);
          data.rules.forEach(function (rule, index) {
            var saved = stored.find(function (item) { return item.id === rule.id; });
            if (saved) markRuleSaved(saved, index);
          });
          if (draft !== cleanRules) return send(submission());
          if (asStored()) {
            if (currentRow === atPress) closeCondition();
            say('Saved.');
          } else say('');
        });
      }).catch(unknown);
    }
    function submission() { return { rules: draft, tag: tag, body: '{"rules":' + draft + '}' }; }
    send(uncertain || submission()).then(function () {
      save.ariaBusy = 'false';
      setBusy(false);
    });
  });`;
