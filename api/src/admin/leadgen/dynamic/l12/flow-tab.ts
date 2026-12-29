import { CHANGED_ELSEWHERE } from "../../save-fetch";
import { FLOW_MESSAGE } from "./flow-editor";
import { SAVE_FETCH } from "../../save-fetch";
import { escapeHtml } from "../../../templates/layout";
import { registerDynQuoteTab } from "../slots";
import { classicPickerScript } from "../var-picker";

const FORM_SAVE = `    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('beforeunload', function (event) {
        if (save.ariaBusy === 'true' || signature() !== clean) {
          event.preventDefault();
          event.returnValue = '';
        }
      });
    }
    function syncSave() { save.disabled = signature() === clean; }
    ['input', 'change', 'click'].forEach(function (type) { root.addEventListener(type, syncSave); });
    // The form shows the record as it was opened. Save writes only the settings changed in this form,
    // over a fresh copy of the stored record, so a setting saved elsewhere since then (for example in
    // the settings panel) is kept. A setting changed both here and elsewhere is refused.
    onAction('[data-l12-save]', function () {
      var edited = collectSettings(settings);
      var changed = Object.keys(Object.assign({}, settings, edited)).filter(function (key) {
        return JSON.stringify(settings[key]) !== JSON.stringify(edited[key]);
      });
      if (!changed.length) {
        // Nothing changed here: the route stores nothing when the bytes are the same (flow-routes.ts:310).
        return request(flowUrl, 'PUT', edited).then(function () { status.textContent = 'Saved'; clean = signature(); syncSave(); });
      }
      return request(flowUrl, 'GET').then(function (current) {
        var fresh = current.settings;
        var clashes = changed.filter(function (key) {
          var now = JSON.stringify(fresh[key]);
          return now !== JSON.stringify(settings[key]) && now !== JSON.stringify(edited[key]);
        });
        if (clashes.length) {
          throw new Error('These settings were changed elsewhere after this form opened: '
            + clashes.map(function (key) { return SETTING_NAMES[key] || key; }).join(', ')
            + '. Reload the page to see them, then make your change again.');
        }
        changed.forEach(function (key) {
          if (edited[key] === undefined) delete fresh[key];
          else fresh[key] = edited[key];
        });
        return request(flowUrl, 'PUT', fresh).then(function () {
          // The form now shows these settings as saved; the others stay as they were opened.
          changed.forEach(function (key) {
            if (edited[key] === undefined) delete settings[key];
            else settings[key] = JSON.parse(JSON.stringify(edited[key]));
          });
          status.textContent = 'Saved';
          clean = signature();
          syncSave();
        });
      });
    });`;

const EDITOR_SAVE = `    var pending;
    function dirty() { return !!pending || signature() !== clean; }
    save.unsaved = dirty; // The top bar reads the same draft, including an unconfirmed write.
    function syncSave() {
      var changed = dirty();
      if (changed && status.textContent === 'Saved') {
        status.textContent = '';
        status.removeAttribute('data-l12-saved');
      }
      save.disabled = root.flowUnloaded || save.ariaBusy === 'true' || !changed;
    }
    window.addEventListener('beforeunload', function (event) {
      if (save.ariaBusy === 'true' || dirty()) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
    ['input', 'change', 'click'].forEach(function (type) { root.addEventListener(type, syncSave); });

    // Advance only the edited settings. Other windows' changes belong in
    // the merged PUT, but were never displayed in this form.
    function accept(sent) {
      settings = sent.edited;
      pending = null;
      clean = JSON.stringify(settings);
      status.setAttribute('role', 'status');
      status.textContent = signature() === clean ? 'Saved' : '';
      status.toggleAttribute('data-l12-saved', !!status.textContent);
    }
    function recordKey(record) {
      return JSON.stringify(record, function (_, value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
        return Object.fromEntries(Object.keys(value).sort().map(function (key) { return [key, value[key]]; }));
      });
    }
    function confirmed(sent, fresh) {
      return sent && sent.payload === recordKey(fresh);
    }
    onAction('[data-l12-save]', function () {
      // Freeze the draft before any read, including a retry after a lost reply.
      var edited = collectSettings(settings);
      return request(flowUrl, 'GET').then(function (record) {
        var fresh = record.settings;
        if (confirmed(pending, fresh)) {
          settings = pending.edited;
          clean = JSON.stringify(settings);
          pending = null;
        }
        var changed = Object.keys(Object.assign({}, settings, edited)).filter(function (key) {
          return JSON.stringify(settings[key]) !== JSON.stringify(edited[key]);
        });
        var sent = { keys: changed, edited: edited };
        var check = pending ? changed.concat(pending.keys) : changed;
        if (check.some(function (key) {
          var now = JSON.stringify(fresh[key]);
          return now !== JSON.stringify(settings[key]) && now !== JSON.stringify(edited[key]);
        })) throw new FlowError(${JSON.stringify(CHANGED_ELSEWHERE)});
        if (!changed.length) return accept(sent);
        changed.forEach(function (key) {
          if (edited[key] === undefined) delete fresh[key];
          else fresh[key] = edited[key];
        });
        sent.payload = recordKey(fresh);
        return request(flowUrl, 'PUT', fresh).then(function (reply) {
          if (!confirmed(sent, reply.settings)) {
            pending = sent;
            throw new FlowError(flowMessage('pending'));
          }
          accept(sent);
        }, function (error) {
          if (error instanceof FlowError && error.refused) throw error;
          // A lost reply can mean a committed write. Even reverting every
          // input cannot make the form clean until the record is checked.
          pending = sent;
          return request(flowUrl, 'GET').then(function (record) {
            if (!confirmed(sent, record.settings)) throw new FlowError(flowMessage('pending'));
            accept(sent);
          }, function () {
            throw new FlowError(flowMessage('pending'));
          });
        });
      }, function () {
        // The preparatory read failed before a write could be sent.
        throw new FlowError(flowMessage('save'));
      });
    });`;

// v2 = the full editor; the older one keeps its bytes.
const flowScript = (v2: boolean) => `(function () {
  var root = document.querySelector('[data-l12-flow]');
  if (!root) return;
  function find(selector) { return root.querySelector(selector); }${v2 ? `
  // The editor may already have moved the save bar outside the form.
  var host = root.closest && root.closest('#lg-quote-editor');
  var inEditor = host && typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  function findInEditor(selector) {
    return find(selector) || (host && host.querySelector(selector));
  }` : ""}
  function field(name) { return find('[name="' + name + '"]'); }
  var controls = find('fieldset');
  var rows = find('[data-l12-links]');
  var screenRows = find('[data-l12-screens]');
  var versionRows = find('[data-l12-versions]');
  var prefillRows = find('[data-l12-prefill]');
  var status = ${v2 ? "findInEditor" : "find"}('[data-l12-status]');${v2 ? `
  var save = findInEditor('[data-l12-save]');
  save.disabled = true;` : ""}
  var offer = field('force_offer');
  var mark = field('mark');
  var testLink = field('test_link');
  var testWarning = find('#l12-test-warning');
  var moreTestLinks = find('[data-l12-test-links]');
  var flowUrl = '/api/admin/leadgen/dyn/l12/flow?quote_id=' + encodeURIComponent(root.getAttribute('data-quote-id'));
  var nextId = 1;
  var SETTING_NAMES = { remember: 'Remember progress', links: 'Links to a screen', ads: 'Keep ad details',
    codes: 'Apply codes from the link', test_all: 'Treat every visit as a test', screens: 'Screens',
    ab_names: 'A/B version names', prefill: 'Answers from the link' };
  // The Back choice "Stay on this screen". Screen ids never contain a colon.
  var STAY = ':stay';
  // "Show this screen only when": the picker's fields by id (GET rule_fields).
  var ruleFields = [];
  var ruleInfo = {};
  var screenNames = Object.create(null);
  // The screen names of the last saved screen rows, in the order sent, so that a
  // refused screen setting (path screens[i]...) names its screen.
  var sentScreens = [];

  function issueText(issue) {${v2 ? `
    if (inEditor && issue.code === 'invalid_remember_days') return 'Choose 1 to 365 whole days.';` : ""}
    var at = /^screens\\[(\\d+)\\]/.exec(issue.path || '');
    var screen = at && sentScreens[Number(at[1])];
    ${v2 ? `if (inEditor) {
      screen = refusalName(screen);
      var condition = /\\.conditions\\[(\\d+)\\]/.exec(issue.path || '');
      var prefix = screen ? screen + ': ' : '';
      switch (issue.code) {
        case 'duplicate_link_section': return 'This screen has a link already.';
        case 'too_many_links': return '20 screen links at most.';
        case 'too_many_click_ids': return '10 click IDs at most.';
        case 'too_many_prefill': return '20 link answers at most.';
        case 'too_many_screen_rule_conditions': return prefix + '20 conditions at most.';
        case 'invalid_address': return prefix + 'address takes only a-z, 0-9 and dashes inside.';
        case 'duplicate_address': return prefix + 'choose a different address name.';
        case 'invalid_report_name':
        case 'invalid_ab_report_name': return prefix + 'Name in reports: no space at the start or end.';
        case 'invalid_prefill_param': return 'Link word: only letters, numbers, dots, dashes and _.';
        case 'invalid_prefill_question':
        case 'unknown_prefill_question': return 'Choose a question for each link word.';
        case 'duplicate_prefill_question': return 'Fill each question from one link word.';
        case 'hidden_prefill_question': return "A hidden question can't be filled from the link.";
        case 'invalid_click_id': return 'Click IDs: up to 40 letters, numbers and _.';
        case 'reserved_click_id': return 'This click ID is kept already. Remove it.';
        case 'duplicate_click_id': return 'The same click ID is there twice.';
      }
      if (screen && condition) {
        var where = screen + ', condition ' + (Number(condition[1]) + 1) + ': ';
        switch (issue.code) {
          case 'invalid_screen_rule_field':
          case 'unknown_screen_rule_field': return where + 'choose a field.';
          case 'invalid_screen_rule_op': return where + 'choose a comparison.';
          case 'invalid_screen_rule_range': return where + 'enter both numbers.';
          case 'invalid_screen_rule_number': return where + 'enter a number.';
          case 'invalid_screen_rule_value':
          case 'invalid_screen_rule_values': return where + 'choose or enter an answer.';
          case 'unknown_screen_rule_value': return where + 'choose an answer from the list.';
          case 'own_screen_rule_field': return where + 'choose an answer from another screen.';
          case 'later_screen_rule_field': return where + 'choose an answer from an earlier screen.';
          case 'no_app_account_screen_rule_field': return where + 'connect an App account first.';
        }
      }
      return;
    }
    ` : ""}return screen ? 'Screen "' + screen + '": ' + issue.message : issue.message;
  }

  ${v2 ? `${SAVE_FETCH}
  ${FLOW_MESSAGE}
  function refusalName(name) {
    var letters = Array.from(name || '');
    return letters.length > 24 ? letters.slice(0, 24).join('') + '\\u2026' : name;
  }
  function FlowError(line, refused, name) {
    this.screen = name;
    this.line = line;
    this.refused = refused;
  }
  ` : ""}function request(url, method, body) {
    var options = { method: method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    ${v2 ? `if (inEditor) return Promise.resolve().then(function () {
      return saveFetch(url, options);
    }).then(function (response) {
      return Promise.resolve().then(function () { return response.json(); }).catch(function () { return null; }).then(function (result) {
        if (!response.ok) {
          var issue = result && Array.isArray(result.issues) && result.issues[0];
          var refused = response.status >= 400 && response.status < 500;
          var detail = issue && issueText(issue);
          var at = detail && /^screens\\[(\\d+)\\]/.exec(issue.path || '');
          throw new FlowError(flowMessage('save', response.status, detail), refused, at && sentScreens[Number(at[1])]);
        }
        if (!result || !result.settings || typeof result.settings !== 'object' || Array.isArray(result.settings) || result.error) {
          throw new FlowError(flowMessage('save'));
        }
        return result;
      });
    });
    ` : ""}return fetch(url, options).then(function (response) {
      return response.json().then(function (result) {
        if (!response.ok) {
          var messages = (result.issues || []).map(issueText);
          throw new Error(messages.join(' ') || result.error || 'Flow settings request failed.');
        }
        return result;
      });
    });
  }

  function addOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }

  function loadOffers() {
    return fetch('/api/admin/leadgen/dyn/l8/offers').then(function (response) {
      if (response.status !== 200) return;
      return response.json().then(function (result) {
        result.items.forEach(function (item) {
          if (item.status === 'active') addOption(offer, item.id, item.name);
        });
      });
    }).catch(function () {
      // The auction is also available on installations without product offers.
    });
  }

  function copyLink(input, note) {
    ${v2 ? `if (inEditor) {
      var url = input.value;
      function failed() { if (input.value === url) { note.setAttribute('role', 'alert'); note.textContent = flowMessage('copy'); } }
      try {
        navigator.clipboard.writeText(url).then(function () {
          if (input.value === url) { note.setAttribute('role', 'status'); note.textContent = 'Copied'; }
        }, failed);
      } catch (_) { failed(); }
      return;
    }
    ` : ""}function byHand() { note.textContent = 'Could not copy; select the link and copy it.'; }
    if (!navigator.clipboard) return byHand();
    var copied = input.value;
    navigator.clipboard.writeText(copied).then(function () {
      if (input.value === copied) note.textContent = 'Copied';
    }, byHand);
  }

  function addSiteLink(row, screen, site) {
    var group = document.importNode(find('[data-l12-site-template]').content, true);
    var input = group.querySelector('input');
    var copy = group.querySelector('button');
    var note = group.querySelector('[data-l12-copied]');${v2 ? `
    if (inEditor) input.parentNode.firstChild.nodeValue = site.domain;` : ""}
    var path = site.slug ? '/lg/' + encodeURIComponent(site.slug) : '/lg';
    function update() {
      input.value = screen.value ? 'https://' + site.domain + path + '?lg_screen=' + encodeURIComponent(screen.value) : '';
      copy.disabled = !input.value;
      note.textContent = '';
    }
    update();
    screen.addEventListener('change', update);
    copy.addEventListener('click', function () { copyLink(input, note); });
    row.querySelector('[data-l12-site-links]').appendChild(group);
  }

  function addRow(id, saved, screens, activations) {
    var row = document.createElement('div');
    row.className = 'card';
    row.setAttribute('data-l12-link', id);
    row.appendChild(document.importNode(find('[data-l12-row-template]').content, true));
    var screen = row.querySelector('[name="section"]');
    var who = row.querySelector('[name="who"]');
    screens.forEach(function (item) { addOption(screen, item.public_id, item.name); });
    if (saved) {
      if (!screens.some(function (item) { return item.public_id === saved.section; })) addOption(screen, saved.section, 'Custom (kept)');
      screen.value = saved.section;
      who.value = saved.who;
    }
    row.l12Saved = saved;
    var helpId = 'l12-who-help-' + id;
    row.querySelector('.form-help').setAttribute('id', helpId);
    who.setAttribute('aria-describedby', helpId);
    activations.forEach(function (site) { addSiteLink(row, screen, site); });
    row.querySelector('[data-l12-remove]').addEventListener('click', function () { rows.removeChild(row); });
    rows.appendChild(row);
  }

  function setOptional(record, key, value) {
    if (value) record[key] = value;
    else delete record[key];
  }

  function setRows(settings, key, entries) {
    // An explicitly empty list round-trips. Clearing the last row still removes the setting.
    if (entries.length || (settings[key] && !settings[key].length)) settings[key] = entries;
    else delete settings[key];
  }

  // Screens and A/B versions are listed in board order. Keep already stored rows in
  // their saved order (including archived versions), inserting new rows by their neighbours.
  function collectPlacedRows(settings, key, host, attr, idKey, read) {
    var entries = (settings[key] || []).slice();
    var insertAt = 0;
    Array.prototype.forEach.call(host.querySelectorAll('[' + attr + ']'), function (row) {
      var id = row.getAttribute(attr);
      var at = entries.findIndex(function (entry) { return entry[idKey] === id; });
      var entry = at < 0 ? {} : entries[at];
      entry[idKey] = id;
      read(row, entry);
      if (Object.keys(entry).length > 1) {
        if (at < 0) entries.splice(insertAt++, 0, entry);
        else insertAt = at + 1;
      } else if (at >= 0) {
        entries.splice(at, 1);
        if (at < insertAt) insertAt--;
      }
    });
    setRows(settings, key, entries);
  }

  function collectSettings(stored) {
    var settings = JSON.parse(JSON.stringify(stored));
    if (field('remember').checked) {
      if (!settings.remember) settings.remember = {};
      settings.remember.days = Number(field('days').value);
    } else delete settings.remember;
    var links = Array.prototype.map.call(rows.querySelectorAll('[data-l12-link]'), function (row) {
      return Object.assign(Object.create(null), row.l12Saved, {
        id: row.getAttribute('data-l12-link'),
        section: row.querySelector('[name="section"]').value,
        who: row.querySelector('[name="who"]').value
      });
    });
    setRows(settings, 'links', links);
    if (field('ads').checked) {
      var names = field('extra_click_ids').value.split(',').map(function (name) { return name.trim(); }).filter(Boolean);
      if (!settings.ads) settings.ads = {};
      setRows(settings.ads, 'extra_click_ids', names);
    } else delete settings.ads;
    setOptional(settings, 'codes', field('codes').checked);
    setOptional(settings, 'test_all', field('test_all').checked);
    collectPlacedRows(settings, 'screens', screenRows, 'data-l12-screen', 'section', function (row, entry) {
      var back = row.querySelector('[name="back"]').value;
      setOptional(entry, 'stay', back === STAY);
      setOptional(entry, 'back', back !== STAY && back);
      setOptional(entry, 'report_name', row.querySelector('[name="report_name"]').value.trim());
      setOptional(entry, 'address', row.querySelector('[name="address"]').value.trim());
      setOptional(entry, 'show_when', collectRule(row, entry.show_when));
      setOptional(entry, 'quiz_end', row.querySelector('[name="quiz_end"]').checked);
    });
    sentScreens = (settings.screens || []).map(function (entry) { return screenNames[entry.section] || entry.section; });
    collectPlacedRows(settings, 'ab_names', versionRows, 'data-l12-version', 'variant', function (row, entry) {
      setOptional(entry, 'name', row.querySelector('[name="ab_name"]').value.trim());
    });
    var prefill = [];
    Array.prototype.forEach.call(prefillRows.querySelectorAll('[data-l12-prefill-row]'), function (row) {
      var param = row.querySelector('[name="prefill_param"]').value.trim();
      var question = row.querySelector('[name="prefill_question"]').value;
      if (param || question) prefill.push(Object.assign({}, row.l12Saved, { param: param, question: question }));
    });
    setRows(settings, 'prefill', prefill);
    return settings;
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

  // Show the value control the field and the operator need.
  function syncRuleRow(rule, saved) {
    var info = ruleInfo[rule.querySelector('[name="rule_field"]').value];
    var choices = info ? info.choices : null;
    var op = rule.querySelector('[name="rule_op"]').value;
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
    valueSelect.hidden = !pickOne;${v2 ? `
    if (inEditor && root.syncBackChoice) root.syncBackChoice(rule);` : ""}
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

  function syncMatch(row) {
    row.querySelector('[name="show_match"]').hidden = row.querySelectorAll('[data-l12-rule]').length < 2;
  }

  function addRuleRow(row, screen, saved) {
    var host = row.querySelector('[data-l12-show-rows]');
    var rule = document.createElement('div');
    rule.className = 'form-group';
    rule.setAttribute('data-l12-rule', '');
    rule.appendChild(document.importNode(find('[data-l12-rule-template]').content, true));
    ${v2 ? `if (inEditor) {
      var remove = rule.querySelector('[data-l12-rule-remove]');
      remove.title = 'Remove condition';
      remove.textContent = 'Remove';
    }
    ` : ""}var fieldSelect = rule.querySelector('[name="rule_field"]');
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
    if (saved && !ruleInfo[saved.when]) addOption(fieldSelect, saved.when, 'Field no longer on this funnel');
    ['rule_field', 'rule_op', 'rule_value', 'rule_text', 'rule_from', 'rule_to'].forEach(function (name) {
      rule.querySelector('[name="' + name + '"]').setAttribute('aria-label',
        rule.querySelector('[name="' + name + '"]').getAttribute('aria-label') + ' - ' + screen.name);
    });
    if (saved) {
      fieldSelect.value = saved.when;
      if (fieldSelect.value !== saved.when) {
        var unavailable = ruleFields.find(function (item) { return item.internal_field === saved.when; });
        addOption(fieldSelect, saved.when, unavailable ? unavailable.label + ' (asked later)' : 'Field no longer on this funnel');
        var reason = document.createElement('p');
        reason.className = 'form-help';
        reason.style.color = '#8A5A00';
        reason.textContent = 'Choose an answer from an earlier screen.';
        fieldSelect.parentNode.appendChild(reason);
        fieldSelect.addEventListener('change', function () { reason.hidden = fieldSelect.value !== saved.when; });
        fieldSelect.value = saved.when;
      }
      rule.querySelector('[name="rule_op"]').value = saved.op;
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
    });
    host.appendChild(rule);
    syncMatch(row);
  }

  function collectCondition(rule) {
    var when = rule.querySelector('[name="rule_field"]').value;
    if (!when) return null;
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
        ${v2 ? `if (inEditor) {
          var name = row.querySelector('[data-l12-screen-name]').textContent;
          throw new FlowError(refusalName(name) + ', condition ' + (index + 1) + ': choose a field.', false, name);
        }
        ` : ""}throw new Error('Screen "' + row.querySelector('[data-l12-screen-name]').textContent + '": choose a field for condition '
          + (index + 1) + ' in "Show this screen only when", or remove the condition.');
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

  function addScreenRow(screen, screens, saved) {
    screenNames[screen.public_id] = screen.name;
    var row = document.createElement('div');
    row.className = 'card';
    row.setAttribute('data-l12-screen', screen.public_id);
    row.appendChild(document.importNode(find('[data-l12-screen-template]').content, true));
    row.querySelector('[data-l12-screen-name]').textContent = screen.name;
    var back = row.querySelector('[name="back"]');
    back.setAttribute('aria-label', 'Back goes to from ' + screen.name);
    screens.forEach(function (item) {
      if (item.public_id !== screen.public_id) addOption(back, item.public_id, item.name);
    });
    addOption(back, STAY, 'Stay on this screen');
    var name = row.querySelector('[name="report_name"]');
    name.setAttribute('aria-label', 'Name in reports for ' + screen.name);
    var address = row.querySelector('[name="address"]');
    address.setAttribute('aria-label', 'Address name for ' + screen.name);
    var quizEnd = row.querySelector('[name="quiz_end"]');
    quizEnd.setAttribute('aria-label', 'The quiz ends after ' + screen.name);
    // One screen ends the quiz: ticking one clears the others.
    quizEnd.addEventListener('change', function () {
      if (!quizEnd.checked) return;
      Array.prototype.forEach.call(screenRows.querySelectorAll('[name="quiz_end"]'), function (box) {
        ${v2 ? `if (box !== quizEnd && box.checked) {
          box.checked = false;
          if (inEditor) box.dispatchEvent(new Event('change'));
        }` : "if (box !== quizEnd) box.checked = false;"}
      });
    });
    if (saved) {
      if (saved.quiz_end) quizEnd.checked = true;
      if (saved.stay) back.value = STAY;
      else if (saved.back) {
        if (!screens.some(function (item) { return item.public_id === saved.back; })) addOption(back, saved.back, 'Custom (kept)');
        back.value = saved.back;
      }
      if (saved.report_name) name.value = saved.report_name;
      if (saved.address) address.value = saved.address;
    }
    var match = row.querySelector('[name="show_match"]');
    match.setAttribute('aria-label', 'Match all or any of these conditions - ' + screen.name);
    if (saved && saved.show_when) {
      match.value = saved.show_when.match === 'any' ? 'any' : 'all';
      saved.show_when.conditions.forEach(function (condition) { addRuleRow(row, screen, condition); });
    }
    row.querySelector('[data-l12-show-add]').addEventListener('click', function () { addRuleRow(row, screen, null); });
    screenRows.appendChild(row);
  }

  function addPrefillRow(questions, saved) {
    var row = document.createElement('tr');
    row.l12Saved = saved;
    row.setAttribute('data-l12-prefill-row', '');
    row.appendChild(document.importNode(find('[data-l12-prefill-template]').content, true));
    var question = row.querySelector('[name="prefill_question"]');
    questions.forEach(function (item) { addOption(question, item.id, item.label); });
    if (saved) {
      row.querySelector('[name="prefill_param"]').value = saved.param;
      var known = questions.some(function (item) { return item.id === saved.question; });
      if (!known) addOption(question, saved.question, 'Custom (kept)');
      question.value = saved.question;
    }
    row.querySelector('[data-l12-prefill-remove]').addEventListener('click', function () { prefillRows.removeChild(row); });
    prefillRows.appendChild(row);
  }

  function addVersionRow(version, saved) {
    var row = document.createElement('div');
    row.className = 'form-group';
    row.setAttribute('data-l12-version', version.public_id);
    row.appendChild(document.importNode(find('[data-l12-version-template]').content, true));
    row.querySelector('[data-l12-version-name]').textContent = version.funnel + ' - version ' + version.label;
    if (saved) row.querySelector('[name="ab_name"]').value = saved;
    versionRows.appendChild(row);
  }

  function showError(error) { ${v2 ? `
    if (inEditor) {
      status.removeAttribute('data-l12-saved');
      if (error instanceof FlowError && error.screen) status.title = error.screen;
      status.setAttribute('role', 'alert');
      status.textContent = error instanceof FlowError ? error.line : flowMessage('save');
      return;
    }
    ` : ""}status.textContent = error.message; }
  function clearTestLink() {
    testLink.value = '';
    testWarning.textContent = '';
    moreTestLinks.textContent = '';
  }

  function onAction(selector, action) {
    var button = ${v2 ? "selector === '[data-l12-save]' ? save : " : ""}find(selector);
    button.addEventListener('click', function () {
      if (selector === '[data-l12-save]') button.ariaBusy = 'true';
      controls.setAttribute('disabled', '');${v2 ? `
      button.disabled = true;
      if (inEditor) { status.removeAttribute('title'); status.setAttribute('role', 'status'); }
      if (root.lockFields) root.lockFields(true);` : ""}
      status.textContent = '';
      Promise.resolve().then(action).catch(showError).then(function () {
        if (selector === '[data-l12-save]') button.ariaBusy = 'false';
        ${v2 ? "if (inEditor && root.flowUnloaded) return failRead();\n        " : ""}controls.removeAttribute('disabled');${v2 ? `
        button.disabled = false;
        if (root.lockFields) root.lockFields(false);
        root.syncSave();` : ""}
      });
    });
  }

  // The number of days counts only while progress is remembered.
  function syncDays() { field('days').disabled = !field('remember').checked; }

  function showFlow(result) {
    var settings = result.settings;
    var screens = result.screens;
    var activations = result.activations;
    field('remember').checked = Boolean(settings.remember);
    if (settings.remember) field('days').value = settings.remember.days;
    syncDays();
    field('remember').addEventListener('change', syncDays);
    field('ads').checked = Boolean(settings.ads);
    if (settings.ads && settings.ads.extra_click_ids) field('extra_click_ids').value = settings.ads.extra_click_ids.join(', ');
    field('codes').checked = Boolean(settings.codes);
    field('test_all').checked = Boolean(settings.test_all);
    find('[data-l12-no-sites]').hidden = activations.length !== 0;
    (settings.links || []).forEach(function (link) { addRow(link.id, link, screens, activations); });
    ruleFields = result.rule_fields || [];
    ruleFields.forEach(function (field) { ruleInfo[field.internal_field] = { choices: choicesOf(field), input: field.input }; });
    var savedScreens = Object.create(null);
    (settings.screens || []).forEach(function (screen) { savedScreens[screen.section] = screen; });
    screens.forEach(function (screen) { addScreenRow(screen, screens, savedScreens[screen.public_id]); });
    find('[data-l12-no-screens]').hidden = screens.length !== 0;
    var versions = result.versions || [];
    var savedNames = Object.create(null);
    (settings.ab_names || []).forEach(function (row) { savedNames[row.variant] = row.name; });
    versions.forEach(function (version) { addVersionRow(version, savedNames[version.public_id]); });
    find('[data-l12-no-versions]').hidden = versions.length !== 0;
    var questions = result.questions || [];
    (settings.prefill || []).forEach(function (row) { addPrefillRow(questions, row); });
    find('[data-l12-no-questions]').hidden = questions.length !== 0;
    find('[data-l12-prefill-add]').addEventListener('click', function () { addPrefillRow(questions, null); });
    find('[data-l12-add]').addEventListener('click', function () {
      while (rows.querySelector('[data-l12-link="k' + nextId + '"]')) nextId++;
      addRow('k' + nextId++, null, screens, activations);
    });
    mark.addEventListener('change', clearTestLink);
    offer.addEventListener('change', clearTestLink);
    ${v2 ? "if (!inEditor) " : ""}onAction('[data-l12-test]', function () {
      clearTestLink();
      var quote = root.closest('[data-quote-public-id]').getAttribute('data-quote-public-id');
      var body = { quote: quote, mark: mark.checked };
      if (offer.value) body.force = offer.value;
      return request('/api/admin/leadgen/dyn/l8/test-link', 'POST', body).then(function (link) {
        testLink.value = link.url;
        if (link.warning) testWarning.textContent = ' ' + link.warning;
        // The first site's link stands above. Each other active site gets its own.
        (link.links || []).slice(1).forEach(function (other) {
          var group = document.importNode(find('[data-l12-site-template]').content, true);
          var input = group.querySelector('input');
          var note = group.querySelector('[data-l12-copied]');
          input.value = other.url;
          input.setAttribute('aria-label', 'Test link for ' + other.site);
          group.querySelector('button').addEventListener('click', function () { copyLink(input, note); });
          moreTestLinks.appendChild(group);
        });
      });
    });
    // Save stays off until the operator changes something: opening and saving
    // without a change never writes (a stored Flow turns a live funnel dynamic).
    // INT-M18: combined with WC-10c's diffed save below (INT-F10 gating + L10 only-changed-settings save).
    ${v2 ? "" : `var save = find('[data-l12-save]');
    `}var clean;
    function signature() {
      try { return JSON.stringify(collectSettings(settings)); } catch (error) { return ''; }
    }
    ${v2 ? `var syncSave = inEditor ? editorSave() : formSave();
    function editorSave() {
${EDITOR_SAVE}
      return syncSave;
    }
    function formSave() {
${FORM_SAVE}
      return syncSave;
    }` : FORM_SAVE.trimStart()}
    clean = signature();${v2 ? `
    root.syncSave = function () { syncDays(); syncSave(); };
    if (inEditor && root.flowUnloaded) return failRead();
    if (root.lockFields) root.lockFields(false);` : ""}
    syncSave();
    controls.removeAttribute('disabled');
  }

  ${v2 ? `function failRead() {
    root.flowUnloaded = true;
    controls.setAttribute('disabled', '');
    save.disabled = true;
    status.removeAttribute('title');
    status.removeAttribute('data-l12-saved');
    status.setAttribute('data-l12-unloaded', '');
    status.setAttribute('role', 'alert');
    status.textContent = flowMessage('read');
    if (root.lockFields) root.lockFields(true);
  }
  if (inEditor) {
    host.failFlowRead = failRead;
    if (host.flowReadFailed) failRead();
  }
  ` : ""}request(flowUrl, 'GET').then(showFlow).catch(${v2 ? "inEditor ? failRead : " : ""}showError);
  loadOffers();
})();`;

// The same operators and words as a part's show-when (Section Studio Rules tab).
const RULE_OP_OPTIONS = [
  ["eq", "is"], ["neq", "is not"], ["gt", "greater than"], ["lt", "less than"], ["gte", "at least"], ["lte", "at most"],
  ["range", "between"], ["in", "one of"], ["not_in", "not one of"],
].map(([value, label]) => `<option value="${value}">${label}</option>`).join("");

export function registerL12FlowTab(): void {
  registerDynQuoteTab({
    lane: "l12",
    key: "flow",
    label: "Flow",
    render: async ({ quoteId }) => `<section data-l12-flow data-quote-id="${escapeHtml(quoteId)}">
  <style>
    [data-l12-flow] > fieldset{border:0;margin:0;padding:0;min-width:0}
    [data-l12-flow] .l12-add-icon::before{content:"+";margin-inline-end:.25em}
    [data-l12-flow] [data-l12-test]{display:block;margin-block:.75rem}
    [data-insp-entry] [data-l12-flow] [data-l12-part="progress"],
    [data-insp-entry] [data-l12-flow] [data-l12-part="screens"],
    [data-insp-entry] [data-l12-flow] [data-l12-part="test-link"],
    [data-insp-entry="fn-visits"] [data-l12-flow] [data-l12-part="ads"],
    [data-insp-entry="fn-visits"] [data-l12-flow] [data-l12-part="codes"],
    [data-insp-entry="fn-visits"] [data-l12-flow] [data-l12-part="ab-names"],
    [data-insp-entry="fn-ab"] [data-l12-flow] [data-l12-part="links"],
    [data-insp-entry="fn-ab"] [data-l12-flow] [data-l12-part="from-link"]{display:none}
  </style>
  <fieldset disabled>
    <section class="card" data-l12-part="progress">
      <h3 class="card-title">Progress</h3>
      <label class="form-label"><input type="checkbox" name="remember" aria-label="Remember progress — a returning visitor continues where they stopped"> Remember progress</label>
      <label class="form-label" for="l12-days">Keep progress for</label>
      <input class="form-input" id="l12-days" name="days" type="number" min="1" max="365" step="1" value="30" aria-label="Keep progress for (days)" aria-describedby="l12-days-unit">
      <span class="form-help" id="l12-days-unit">days (1–365)</span>
    </section>
    <section class="card" data-l12-part="links">
      <h3 class="card-title">Links to a screen</h3>
      <div data-l12-links></div>
      <p class="form-help" data-l12-no-sites hidden>Turn the funnel on for a site to get its link.</p>
      <button type="button" class="btn btn-secondary" data-l12-add><span class="l12-add-icon" aria-hidden="true"></span>Add a link</button>
    </section>
    <section class="card" data-l12-part="from-link">
      <h3 class="card-title">From the link</h3>
      <div class="table-wrapper"><table class="table">
        <caption class="form-label">Answers from the link</caption>
        <thead><tr><th scope="col">Link word</th><th scope="col">Answer</th><th scope="col" aria-label="Actions"></th></tr></thead>
        <tbody data-l12-prefill></tbody>
      </table></div>
      <p class="form-help">A link word fills its question only if it has no answer yet. Hidden-typing questions are never filled.</p>
      <p class="form-help" data-l12-no-questions hidden>Place typed-answer questions on the funnel's pages to fill them from the link.</p>
      <div class="form-group"><button type="button" class="btn btn-secondary" data-l12-prefill-add><span class="l12-add-icon" aria-hidden="true"></span>Add a link answer</button></div>
      <label class="form-label" data-l12-part="ads"><input type="checkbox" name="ads" aria-label="Keep ad details for 90 days (first and latest ad, Facebook, Google, TikTok and AppLovin click ids)"> Keep ad details for 90 days</label>
      <label class="form-label" for="l12-extra-click-ids">Extra click ID names</label>
      <input class="form-input" id="l12-extra-click-ids" name="extra_click_ids" type="text" aria-label="Extra click id names" aria-describedby="l12-click-help">
      <p class="form-help" id="l12-click-help">Separate URL parameter names with commas, e.g. msclkid.</p>
      <label class="form-label" data-l12-part="codes"><input type="checkbox" name="codes"> Apply codes from the link (promo, coupon, ref)</label>
    </section>
    <section class="card" data-l12-part="screens">
      <h3 class="card-title">Screens</h3>
      <p class="form-help">Back goes to: the previous shown screen, or the screen you pick. Stay on this screen: no back button, and the browser Back button keeps the visitor on this screen. Name in reports: the value of the "Screen name for reports" variable on this screen. Address name: while this screen is on view, the page address ends with ?screen=name (lowercase letters, numbers and dashes). The quiz ends after this screen: Funnel completed is sent when the visitor moves on from this screen (one screen; none ticked = after the last screen with a question).</p>
      <p class="form-help" data-l12-no-screens hidden>Place screens on the funnel's pages to set them here.</p>
      <div data-l12-screens></div>
      <p class="form-help">Show this screen only when: the screen is skipped, going forward and on Back, unless its conditions match. Pick answers from earlier screens or dynamic fields. "Email is already a customer" is offered when the funnel has an App account connector. Rule field "Opened with Back" (Yes or No): Yes while the visitor came to the screen with Back. A screen shown when it is Yes opens on Back even when it is skipped going forward.</p>
    </section>
    <section class="card" data-l12-part="ab-names">
      <h3 class="card-title">A/B version names in reports</h3>
      <p class="form-help">The value of the "A/B version name for reports" variable for a visitor on this version. Left empty, it is the version label.</p>
      <p class="form-help" data-l12-no-versions hidden>Add a funnel to the board to name its versions.</p>
      <div data-l12-versions></div>
    </section>
    <section class="card" data-l12-part="test-link">
      <h3 class="card-title">Test link</h3>
      <label class="form-label"><input type="checkbox" name="test_all"> Treat every visit as a test</label>
      <label class="form-label"><input type="checkbox" name="mark" checked> Mark as a test visit</label>
      <label class="form-label" for="l12-offer">Force a product offer</label>
      <select class="form-select" id="l12-offer" name="force_offer"><option value="">Use the auction</option></select>
      <button type="button" class="btn btn-secondary" data-l12-test>Make a test link</button>
      <label class="form-label" for="l12-test-link">Test link</label>
      <input class="form-input" id="l12-test-link" name="test_link" type="url" readonly aria-describedby="l12-test-validity">
      <p class="form-help" id="l12-test-validity">Valid for 7 days.<span id="l12-test-warning" role="status"></span></p>
      <div data-l12-test-links></div>
    </section>
    <button type="button" class="btn btn-primary" data-l12-save>Save flow settings</button>
  </fieldset>
  <p data-l12-status role="status"></p>
  <template data-l12-row-template>
    <label class="form-label">Screen<select class="form-select" name="section" aria-label="Screen"></select></label>
    <label class="form-label">Who can open it<select class="form-select" name="who" aria-label="Who can open it">
      <option value="returning">Returning visitors</option><option value="anyone">Anyone</option>
    </select></label>
    <p class="form-help">A returning visitor = someone with saved progress on this device. Anyone = opens this screen even without earlier answers.</p>
    <div class="form-label">Link per active site</div>
    <div data-l12-site-links></div>
    <button type="button" class="btn btn-sm btn-secondary" data-l12-remove>Remove</button>
  </template>
  <template data-l12-screen-template>
    <strong data-l12-screen-name></strong>
    <label class="form-label">Back goes to<select class="form-select" name="back">
      <option value="">Previous shown screen</option>
    </select></label>
    <label class="form-label">Name in reports<input class="form-input" type="text" name="report_name" maxlength="64"></label>
    <label class="form-label">Address name<input class="form-input" type="text" name="address" maxlength="40"></label>
    <label class="form-label"><input type="checkbox" name="quiz_end"> The quiz ends after this screen</label>
    <fieldset class="form-group" data-l12-show>
      <legend class="form-label">Show this screen only when</legend>
      <select class="form-select" name="show_match" hidden><option value="all">Match ALL of these</option><option value="any">Match ANY of these</option></select>
      <div data-l12-show-rows></div>
      <button type="button" class="btn btn-sm btn-secondary" data-l12-show-add>+ Add condition</button>
    </fieldset>
  </template>
  <template data-l12-rule-template>
    <select class="form-select" name="rule_field" aria-label="Field"><option value="">Choose a field</option></select>
    <select class="form-select" name="rule_op" aria-label="Comparison">${RULE_OP_OPTIONS}</select>
    <select class="form-select" name="rule_value" aria-label="Answer" hidden></select>
    <input class="form-input" type="text" name="rule_text" aria-label="Value" placeholder="value">
    <input class="form-input" type="number" name="rule_from" aria-label="From" placeholder="from" hidden>
    <input class="form-input" type="number" name="rule_to" aria-label="To" placeholder="to" hidden>
    <div data-l12-rule-choices hidden></div>
    <button type="button" class="btn btn-sm btn-secondary" data-l12-rule-remove>Remove condition</button>
  </template>
  <template data-l12-prefill-template>
    <td><input class="form-input" type="text" name="prefill_param" maxlength="40" aria-label="Link word"></td>
    <td><select class="form-select" name="prefill_question" aria-label="Answer"><option value="">Choose a question</option></select></td>
    <td><button type="button" class="btn btn-sm btn-secondary" data-l12-prefill-remove>Remove</button></td>
  </template>
  <template data-l12-version-template>
    <label class="form-label"><span data-l12-version-name></span><input class="form-input" type="text" name="ab_name" maxlength="64"></label>
  </template>
  <template data-l12-site-template>
    <div class="form-group">
      <label class="form-label">Link<input class="form-input" type="url" readonly></label>
      <button type="button" class="btn btn-sm btn-secondary">Copy link</button>
      <span class="form-help" role="status" data-l12-copied></span>
    </div>
  </template>
</section>`,
    script: flowScript(true),
    classicScript: classicPickerScript(flowScript(false)),
  });
}
