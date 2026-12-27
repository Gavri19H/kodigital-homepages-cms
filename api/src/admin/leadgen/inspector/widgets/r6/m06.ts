// Inspector widgets of full-editor slice M06 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m06-ids.ts, in that order.
//
// r6-m06 — after-answer destinations. One setting (catalogue 10-questions.js GOTO_NOTE): "Go to a screen" is one
// choice of After an answer; "Then go to" and "Next screen per answer" show its destinations (K5a-11 go_to, K5a-12
// then), and "Wait before moving on", "Pop-up to open" and "Only after these answers" its companion fields (today's
// delay_ms, popup, popup_for). Every row edits props.dyn.after_answer; binding.config.use names the row:
//   then-go-to   one screen for any answer          go_to["*"]
//   next-screen  a screen per answer + Any answer   go_to[<answer value>|"*"]
//   wait         the delay of a timed move          delay_ms (100–10000 ms)
//   popup        the pop-up to open                 popup
//   popup-for    answers that open it               popup_for
// Picking a destination or a pop-up chooses that mode of After an answer and drops the companion fields of the old
// mode, exactly as the After an answer editor does (dynamic/l2/after-answer.ts collect); clearing the last
// destination or the pop-up returns to no mode (a choice part then has no after_answer group; a typed part keeps its
// independent fields). An untouched row writes nothing; an edit writes only props.dyn.after_answer.
// Pickers list the real screens / pop-ups: the open funnel (quote_id), or on the Sections list (no quote_id) every
// funnel that uses this section, grouped by funnel (conductor ruling C-9). A saved destination outside the list keeps
// its name (read from the section itself).
import { AFTER_ANSWER_TYPED_TYPES } from "../../../../../public/leadgen/dynamic/l2/shared/after-answer-plan";
import { registerInspectorWidget } from "../../adapter";

export const WIDGET_ID = "r6-m06";
const DELAYS = [100, 500, 700, 1000, 1200, 1500, 1700, 2000, 2500, 3000, 10000];

const script = `
  var m06Typed = ${JSON.stringify(AFTER_ANSWER_TYPED_TYPES)};
  var m06Delays = ${JSON.stringify(DELAYS)};
  var m06Views = [];
  var m06Seq = 0;
  var m06Lists = Object.create(null);
  var m06Names = Object.create(null);
  var M06_PATH = 'props.dyn.after_answer';
  function m06Has(record, key) { return record != null && Object.prototype.hasOwnProperty.call(record, key); }
  function m06Copy(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
  function m06Object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function m06Timed(mode) { return mode === 'move_after' || mode === 'message_move'; }
  function m06El(tag, attrs, text) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { el.setAttribute(name, attrs[name]); });
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // ---- the stored setting -------------------------------------------------------------------------------------
  // A question fed by the vehicle list saves the make's number, the year or the model's code (leadgen/vehicles/props.ts).
  var m06Makes = null, m06MakesAsked = false;
  function m06Vehicle(node) { return !!(node && node.props && node.props.choice_source === 'vehicle'); }
  function m06LoadMakes(view) {
    if (m06MakesAsked || !m06Vehicle(view.node) || view.node.props.vehicle_asks !== 'make'
      || (view.use !== 'next-screen' && view.use !== 'popup-for')) return;
    m06MakesAsked = true;
    m06Json('/api/admin/leadgen/vehicles/live').then(function (body) {
      if (!Array.isArray(body.makes)) throw new Error('makes');
      m06Makes = body.makes.map(function (make) { return { value: String(make.make_id), label: make.name }; });
      m06Views.forEach(m06Draw);
    }).catch(function () { m06MakesAsked = false; });
  }
  function m06VehicleAnswers(node, config) {
    var asks = node.props.vehicle_asks, answers = [];
    if (asks === 'make') answers = (m06Makes || []).slice();
    if (asks === 'year') for (var year = new Date().getFullYear() + 1; year >= 1981; year--) answers.push({ value: String(year), label: String(year) });
    // ponytail: models run to thousands, so only stored ones are listed; a make and year picker like r6/m07.ts if asked for.
    var stored = Object.keys(m06Object(config.go_to) ? config.go_to : {}).concat(Array.isArray(config.popup_for) ? config.popup_for.map(String) : []);
    stored.forEach(function (value) {
      if (value !== '*' && !answers.some(function (answer) { return answer.value === value; })) answers.push({ value: value, label: 'Saved answer ' + value });
    });
    return answers;
  }
  function m06Answers(node, config) {
    var props = node && node.props || {};
    if (node && node.type === 'TwoButtonYesNo') {
      return [{ value: 'true', label: props.yesLabel || 'Yes' }, { value: 'false', label: props.noLabel || 'No' }];
    }
    if (m06Vehicle(node)) return m06VehicleAnswers(node, config);
    var answers = [];
    (Array.isArray(node && node.choices) ? node.choices : []).forEach(function (choice) {
      if (!choice || typeof choice !== 'object') return;
      var value = choice.value;
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return;
      var label = typeof choice.label === 'string' && choice.label.trim() ? choice.label : String(value);
      answers.push({ value: String(value), label: label });
    });
    return answers;
  }
  // Switch After an answer to another mode: the old mode's companion fields go, independent ones (icon,
  // message_valid) stay. Same rule as dynamic/l2/after-answer.ts collect.
  function m06Mode(config, mode) {
    var next = m06Object(config) ? m06Copy(config) : {};
    if (next.then === mode || (!mode && next.then === undefined)) return next;
    if (mode !== 'go_to') delete next.go_to;
    if (mode !== 'popup') { delete next.popup; delete next.popup_for; }
    if (!m06Timed(mode)) delete next.delay_ms;
    if (mode !== 'message_move' && mode !== 'message_stay') delete next.messages;
    if (mode) next.then = mode;
    else delete next.then;
    return next;
  }
  // A choice part needs a mode (the l2 validator); a typed part, or a tick box with its valid message, keeps the rest.
  function m06Finish(config, node) {
    if (!m06Object(config) || !Object.keys(config).length) return undefined;
    if (config.then === undefined && m06Typed.indexOf(node.type) === -1 && config.message_valid === undefined) return undefined;
    return config;
  }
  function m06Apply(stored, node, op) {
    var config = m06Object(stored) ? m06Copy(stored) : {};
    switch (op.use) {
      case 'then-go-to':
      case 'next-screen':
        op.picks.forEach(function (pick) {
          var key = pick[0], screen = pick[1];
          if (screen) {
            config = m06Mode(config, 'go_to');
            config.go_to = Object.assign({}, m06Object(config.go_to) ? config.go_to : {});
            config.go_to[key] = screen;
          } else if (config.then === 'go_to' && m06Object(config.go_to) && m06Has(config.go_to, key)) {
            config.go_to = Object.assign({}, config.go_to);
            delete config.go_to[key];
            if (!Object.keys(config.go_to).length) config = m06Mode(config, '');
          }
        });
        break;
      case 'wait':
        if (config.then === 'popup' || config.then === 'go_to') return stored;
        if (!m06Timed(config.then)) config = m06Mode(config, config.then === 'message_stay' ? 'message_move' : 'move_after');
        config.delay_ms = op.value;
        break;
      case 'popup':
        if (op.value) {
          config = m06Mode(config, 'popup');
          config.popup = op.value;
        } else if (config.then === 'popup') {
          config = m06Mode(config, '');
        } else return stored;
        break;
      case 'popup-for':
        if (config.then !== 'popup') return stored;
        if (op.value.length) config.popup_for = op.value.slice();
        else delete config.popup_for;
        break;
      default:
        return stored;
    }
    var result = m06Finish(config, node);
    return JSON.stringify(result) === JSON.stringify(stored) ? stored : result;
  }
  // What the rows show: the loaded group plus every pending edit of this panel's rows, in edit order.
  function m06Effective(view) {
    var config = view.base;
    m06Views.filter(function (other) { return other.node === view.node && other.op; })
      .sort(function (a, b) { return a.seq - b.seq; })
      .forEach(function (other) { config = m06Apply(config, view.node, other.op); });
    return m06Object(config) ? config : {};
  }

  // ---- screens and pop-ups of the funnel(s) ---------------------------------------------------------------------
  function m06Json(url) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('No network on this page.'));
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error('Could not load ' + url);
      return response.json();
    });
  }
  function m06Screens(quote) {
    var key = 'q:' + quote;
    if (!m06Lists[key]) {
      m06Lists[key] = m06Json('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(quote)).then(function (data) {
        var screens = Array.isArray(data && data.screens) ? data.screens : [];
        screens.forEach(function (screen) { if (screen && screen.id && screen.name) m06Names[screen.id] = screen.name; });
        return screens.filter(function (screen) { return screen && typeof screen.id === 'string' && screen.id; });
      }).catch(function (error) { delete m06Lists[key]; throw error; });
    }
    return m06Lists[key];
  }
  function m06SectionId() {
    var editor = document.getElementById('lg-section-editor') || document.querySelector('[data-section-public-id]');
    var id = editor && editor.getAttribute('data-section-public-id');
    if (id) return id;
    var path = typeof window !== 'undefined' && window.location && window.location.pathname || '';
    var match = String(path).match(/\\/sections\\/([^\\/]+)\\/edit/);
    return match ? decodeURIComponent(match[1]) : '';
  }
  // C-9: without a funnel, list the funnels that use this section (their screens and pop-ups), one group each.
  function m06Groups(quoteId) {
    if (quoteId !== null && quoteId !== undefined && quoteId !== '') {
      return m06Screens(quoteId).then(function (screens) { return [{ label: '', screens: screens }]; });
    }
    var section = m06SectionId();
    if (!section) return Promise.resolve([]);
    var key = 's:' + section;
    if (!m06Lists[key]) {
      m06Lists[key] = m06Json('/api/admin/leadgen/sections/' + encodeURIComponent(section) + '/usage').then(function (data) {
        var funnels = [];
        var seen = Object.create(null);
        (data && data.usage && Array.isArray(data.usage.variants) ? data.usage.variants : []).forEach(function (row) {
          if (!row || !row.quote_public_id || seen[row.quote_public_id]) return;
          seen[row.quote_public_id] = true;
          funnels.push({ id: row.quote_public_id, name: row.quote_name || row.quote_public_id });
        });
        return Promise.all(funnels.map(function (funnel) {
          return m06Screens(funnel.id).then(function (screens) { return { label: funnel.name, screens: screens }; });
        }));
      }).catch(function (error) { delete m06Lists[key]; throw error; });
    }
    return m06Lists[key];
  }
  function m06NameOf(id, popup, done) {
    if (m06Names[id]) { done(m06Names[id]); return; }
    fetch('/api/admin/leadgen/sections/' + encodeURIComponent(id)).then(function (response) {
      if (response.status === 404) {
        m06Names[id] = (popup ? 'Deleted pop-up · ' : 'Deleted screen · ') + id;
        done();
      } else if (response.ok) return response.json();
    }).then(function (data) {
      if (data && typeof data.section_name === 'string' && data.section_name) {
        m06Names[id] = data.section_name;
        done(data.section_name);
      }
    }).catch(function () { /* The saved id stays shown as a saved screen. */ });
  }

  // ---- drawing ---------------------------------------------------------------------------------------------------
  function m06Note(view, text) {
    view.note.textContent = text || '';
    view.note.hidden = !text;
  }
  function m06Known(view, popup) {
    var ids = Object.create(null);
    (view.groups || []).forEach(function (group) {
      group.screens.forEach(function (screen) { if (!!screen.popup === popup) ids[screen.id] = true; });
    });
    return ids;
  }
  function m06Fill(view, select, popup, selected, first) {
    select.setAttribute('data-entry-list', '');
    if (popup) select.setAttribute('data-popup-list', '');
    select.textContent = '';
    select.appendChild(m06El('option', { value: '' }, first));
    (view.groups || []).forEach(function (group) {
      var list = group.screens.filter(function (screen) { return !!screen.popup === popup; });
      if (!list.length) return;
      var parent = select;
      if (group.label) {
        parent = m06El('optgroup', { label: group.label });
        select.appendChild(parent);
      }
      list.forEach(function (screen) {
        parent.appendChild(m06El('option', { value: screen.id },
          screen.name || screen.headline || (popup ? 'Untitled pop-up' : 'Untitled screen')));
      });
    });
    if (selected && !m06Known(view, popup)[selected]) {
      var kept = m06El('option', { value: selected, 'data-m06-kept': '' },
        view.loading ? 'Loading…' : (m06Names[selected] || (popup ? 'Saved pop-up' : 'Saved screen')) +
          (view.groups && view.groups.length ? ' (not in ' + (view.quoteId === null ? 'these funnels' : 'this funnel') + ')' : ''));
      select.appendChild(kept);
      if (view.loaded && !m06Names[selected]) m06NameOf(selected, popup, function () { if (kept.parentNode === select) m06Draw(view); });
    }
    select.value = selected || '';
  }
  function m06ListNote(view, popup) {
    if (view.loading) return 'Loading the ' + (popup ? 'pop-ups' : 'screens') + '…';
    if (!view.loaded) return '';
    if (view.failed) return 'Could not load the ' + (popup ? 'pop-ups' : 'screens') + '. The saved choice is kept.';
    if (!view.groups.length) return view.quoteId === null
      ? 'This section is not in a funnel yet. Add it to a funnel to choose a ' + (popup ? 'pop-up.' : 'screen.') : '';
    var any = view.groups.some(function (group) {
      return group.screens.some(function (screen) { return !!screen.popup === popup; });
    });
    if (!any) return popup ? 'No pop-ups yet. Add one in the funnel\\u2019s Pop-ups tab.' : 'No other screens yet.';
    return view.quoteId === null && view.groups.length > 1 ? 'Grouped by the funnels that use this section.' : '';
  }
  function m06Draw(view) {
    // C-15: once the inspector has collected this part, the rows show its draft, the value Save writes.
    var config = view.shown ? view.shown.config : m06Effective(view);
    if (!m06Object(config)) config = {};
    var goTo = config.then === 'go_to' && m06Object(config.go_to) ? config.go_to : {};
    switch (view.use) {
      case 'then-go-to':
        m06Fill(view, view.pick, false, m06Has(goTo, '*') ? goTo['*'] : '', 'Next screen');
        m06Note(view, m06ListNote(view, false));
        break;
      case 'popup':
        m06Fill(view, view.pick, true, config.then === 'popup' && config.popup || '', 'None');
        m06Note(view, m06ListNote(view, true));
        break;
      case 'next-screen': {
        var body = view.body;
        body.textContent = '';
        var rows = [{ value: '*', label: 'Any answer' }].concat(m06Answers(view.node, config));
        rows.forEach(function (answer) {
          var row = m06El('tr');
          row.appendChild(m06El('td', {}, answer.label));
          var cell = m06El('td');
          var select = m06El('select', { class: 'form-select', 'data-m06-key': answer.value,
            'aria-label': 'Goes to, ' + answer.label });
          m06Fill(view, select, false, m06Has(goTo, answer.value) ? goTo[answer.value] : '', 'Next screen');
          cell.appendChild(select);
          row.appendChild(cell);
          body.appendChild(row);
        });
        m06Note(view, m06ListNote(view, false));
        break;
      }
      case 'wait': {
        var off = config.then === 'popup' || config.then === 'go_to';
        // C-15: the row shows the stored wait. Without a timed move nothing is stored, so it shows "Not used".
        var ms = m06Timed(config.then) && typeof config.delay_ms === 'number' ? config.delay_ms : null;
        var idle = view.pick.querySelector('option[value=""]');
        if (idle) idle.hidden = ms !== null;
        view.pick.value = ms === null ? '' : m06Delays.indexOf(ms) === -1 ? 'custom' : String(ms);
        view.custom.hidden = view.pick.value !== 'custom';
        view.seconds.value = ms === null ? '' : String(ms / 1000);
        view.pick.disabled = view.seconds.disabled = off;
        m06Note(view, off ? 'Used when After an answer goes on after a wait. Not used while it ' +
          (config.then === 'popup' ? 'opens a pop-up.' : 'goes to a screen.')
          : ms === null ? 'Used when After an answer goes on after a wait. Picking a wait makes it go on after it.' : '');
        break;
      }
      case 'popup-for': {
        var chips = view.chips;
        chips.textContent = '';
        var answers = m06Answers(view.node, config);
        var open = config.then === 'popup';
        var picked = open && Array.isArray(config.popup_for) ? config.popup_for.map(String) : [];
        if (!answers.length) {
          var anyLabel = view.node && view.node.props && view.node.props.choice_source === 'vehicle' ? 'Any make' : 'Any answer';
          chips.appendChild(m06El('button', { type: 'button', 'aria-pressed': 'true', disabled: '', 'data-m06-any': '' }, anyLabel));
        }
        answers.forEach(function (answer) {
          var button = m06El('button', { type: 'button', 'data-m06-answer': answer.value,
            'aria-pressed': String(picked.indexOf(answer.value) !== -1) }, answer.label);
          if (!open) button.setAttribute('disabled', '');
          chips.appendChild(button);
        });
        m06Note(view, !open ? 'Choose a pop-up to open first.'
          : answers.length ? 'None picked: any answer opens the pop-up.' : 'The pop-up opens after any answer.');
        break;
      }
    }
  }
  function m06Repaint(view) {
    m06Views.forEach(function (other) {
      if (other !== view && other.node === view.node) m06Draw(other);
    });
  }
  // The lists are read only once the row is on screen (or touched): opening a part never sends a request for a
  // row the person does not look at (the Action tab is closed on open).
  function m06NeedsList(view) { return view.use !== 'wait' && view.use !== 'popup-for'; }
  function m06Wake(view) {
    if (view.seen) m06LoadMakes(view);
    if (view.seen && view.wanted && !view.loading && !view.loaded) m06Load(view);
  }
  function m06Load(view) {
    if (!m06NeedsList(view)) return;
    view.loading = true;
    view.failed = false;
    view.groups = [];
    var request = view.request = {};
    m06Groups(view.quoteId).then(function (groups) {
      if (view.request !== request) return;
      view.loading = false;
      view.loaded = true;
      view.groups = groups;
      m06Draw(view);
    }, function () {
      if (view.request !== request) return;
      view.loading = false;
      view.loaded = true;
      view.failed = true;
      m06Draw(view);
    });
  }

  // ---- edits ------------------------------------------------------------------------------------------------------
  function m06Edited(view, op) {
    view.op = op;
    view.seq = ++m06Seq;
    m06Views.forEach(function (other) { if (other.node === view.node) other.shown = null; });
    m06Repaint(view);
  }

  // ---- RULING C-15: one setting, one value on screen ---------------------------------------------------------------
  // The older After an answer editor (dynamic/l2/after-answer.ts) and these rows all edit props.dyn.after_answer; the
  // inspector collects them in the order they were last edited. After any edit of either, the rows redraw from the
  // inspector's own draft of the part (draftRecord), so each row shows the value Save writes, and the After an answer
  // row shows the mode that is stored (its previous-mode mark moves with it: it is shown, not edited).
  var m06RefreshQueued = false;
  function m06Refresh() {
    if (m06RefreshQueued || typeof draftRecord !== 'function' || typeof setTimeout !== 'function') return;
    m06RefreshQueued = true;
    setTimeout(function () {
      m06RefreshQueued = false;
      if (!primary || primaryOwner !== 'part') return;
      var draft = draftRecord(primary);
      if (!draft || !draft.question_id) return;
      var config = m06Copy(readPath(draft, M06_PATH));
      m06Views.forEach(function (view) {
        if (!view.node || view.node.question_id !== draft.question_id) return;
        view.shown = { config: config };
        m06Draw(view);
        m06ShowMode(view, config);
      });
      m06Announce(draft.question_id, config);
    }, 0);
  }
  // Brief step 28: rows that depend on the mode (M07's per-answer messages) follow a pick here at once. Setting the
  // older select's value fires no change event, so the stored mode is announced to the page.
  function m06Announce(questionId, config) {
    if (typeof document.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
    var mode = m06Object(config) && typeof config.then === 'string' ? config.then : '';
    document.dispatchEvent(new CustomEvent('lg-insp-after-answer-mode', { detail: { question_id: questionId, then: mode } }));
  }
  function m06ShowMode(view, config) {
    var panel = view.slot.closest('[data-insp-entry]');
    var then = panel && panel.querySelector('[data-l2="after-then"]');
    if (!then) return;
    var mode = m06Object(config) && typeof config.then === 'string' ? config.then : '';
    if (!mode) {
      // No action stored: the editor's own "nothing" choice (dynamic/l2/after-answer.ts populate).
      if (then.value === '' || then.value === 'at_once') return;
      var waits = m06Typed.indexOf(view.node.type) !== -1 || view.node.type === 'MultiChoiceCardGroup';
      mode = !waits && typeof state === 'object' && state && state.continue_mode === 'auto_advance' ? 'at_once' : '';
    }
    if (then.value === mode) return;
    var option = then.querySelector('option[value="' + mode + '"]');
    if (!option || option.disabled) return;
    then.value = mode;
    then.setAttribute('data-previous-mode', mode);
  }
  function m06AfterAnswerEdit(event) {
    var target = event.target;
    // A custom wait is being typed (or Custom was just picked and has no seconds yet): redraw once it is committed.
    if (target && target.hasAttribute && (target.hasAttribute('data-m06-seconds') && event.type !== 'change' ||
        target.hasAttribute('data-m06-pick') && target.value === 'custom')) return;
    var field = target && target.closest ? target.closest('[data-insp-control]') : null;
    if (!field) return;
    var id = field.getAttribute('data-insp-control') || '';
    var tail = '/after-an-answer';
    if (id.slice(-tail.length) === tail || field.querySelector('[data-m06-note]')) m06Refresh();
  }
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('change', m06AfterAnswerEdit);
    document.addEventListener('input', m06AfterAnswerEdit);
    document.addEventListener('click', m06AfterAnswerEdit);
  }
  function m06Mount(slot, ctx) {
    var use = ctx.config && ctx.config.use;
    var caption = slot.closest('[data-insp-control]');
    var label = caption && caption.querySelector('.form-label');
    var name = label ? label.textContent.trim() : '';
    var view = slot.m06 = { slot: slot, use: use, controlId: ctx.controlId, quoteId: ctx.quoteId, op: null, seq: 0,
      node: null, base: undefined, groups: [], loading: false, loaded: false, failed: false, seen: false, wanted: false };
    slot.textContent = '';
    if (use === 'then-go-to' || use === 'popup' || use === 'wait') {
      view.pick = m06El('select', { class: 'form-select', 'data-m06-pick': '', 'aria-label': name });
      slot.appendChild(view.pick);
    }
    if (use === 'wait') {
      view.pick.appendChild(m06El('option', { value: '' }, 'Not used'));
      m06Delays.forEach(function (ms) { view.pick.appendChild(m06El('option', { value: String(ms) }, ms / 1000 + ' s')); });
      view.pick.appendChild(m06El('option', { value: 'custom' }, 'Custom'));
      view.custom = m06El('label', { class: 'form-label', 'data-m06-custom': '' }, 'Seconds (0.1\\u201310) ');
      view.seconds = m06El('input', { class: 'form-input', type: 'number', min: '0.1', max: '10', step: '0.001',
        'data-m06-seconds': '' });
      view.custom.appendChild(view.seconds);
      view.custom.hidden = true;
      slot.appendChild(view.custom);
    }
    if (use === 'next-screen') {
      var table = m06El('table', { 'data-m06-table': '' });
      var head = m06El('thead');
      var headRow = m06El('tr');
      headRow.appendChild(m06El('th', { scope: 'col' }, 'Answer'));
      headRow.appendChild(m06El('th', { scope: 'col' }, 'Goes to'));
      head.appendChild(headRow);
      table.appendChild(head);
      view.body = m06El('tbody');
      table.appendChild(view.body);
      slot.appendChild(table);
    }
    if (use === 'popup-for') {
      view.chips = m06El('div', { class: 'studio-segmented lg-insp-chips', role: 'group', 'aria-label': name });
      slot.appendChild(view.chips);
    }
    view.note = m06El('p', { class: 'form-help', role: 'status', 'data-m06-note': '' });
    view.note.hidden = true;
    slot.appendChild(view.note);
    m06Views.push(view);
    function seen() {
      view.seen = true;
      m06Wake(view);
    }
    if (typeof IntersectionObserver === 'function') {
      var observer = new IntersectionObserver(function (entries) {
        if (entries.some(function (entry) { return entry.isIntersecting; })) seen();
      });
      observer.observe(slot);
    }
    slot.addEventListener('focusin', seen);
    slot.addEventListener('pointerdown', seen);

    function withPick(key, value) {
      var list = (view.op ? view.op.picks : []).filter(function (pick) { return pick[0] !== key; });
      list.push([key, value]);
      return list;
    }
    function choose(event) {
      var target = event.target;
      if (!target || !target.getAttribute) return;
      if (view.use === 'then-go-to' && target === view.pick) {
        m06Edited(view, { use: 'then-go-to', picks: withPick('*', target.value) });
      } else if (view.use === 'next-screen' && target.hasAttribute('data-m06-key')) {
        m06Edited(view, { use: 'next-screen', picks: withPick(target.getAttribute('data-m06-key'), target.value) });
      } else if (view.use === 'popup' && target === view.pick) {
        m06Edited(view, { use: 'popup', value: target.value });
      } else if (view.use === 'wait' && (target === view.pick || target === view.seconds)) {
        if (!view.pick.value) return; // "Not used" stores nothing.
        var custom = view.pick.value === 'custom';
        view.custom.hidden = !custom;
        if (custom && target === view.pick) return; // The seconds field supplies the value.
        var ms = custom ? Math.round(Number(view.seconds.value) * 1000) : Number(view.pick.value);
        if (!(ms >= 100 && ms <= 10000)) { m06Note(view, 'Enter 0.1 to 10 seconds.'); return; }
        m06Note(view, '');
        m06Edited(view, { use: 'wait', value: ms });
      }
    }
    slot.addEventListener('change', choose);
    slot.addEventListener('input', function (event) { if (event.target === view.seconds) choose(event); });
    slot.addEventListener('click', function (event) {
      var button = event.target && event.target.closest && event.target.closest('[data-m06-answer]');
      if (!button || button.hasAttribute('disabled') || view.use !== 'popup-for') return;
      button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
      var values = [];
      Array.prototype.forEach.call(view.chips.querySelectorAll('[data-m06-answer]'), function (chip) {
        if (chip.getAttribute('aria-pressed') === 'true') values.push(chip.getAttribute('data-m06-answer'));
      });
      m06Edited(view, { use: 'popup-for', value: values });
      window.__LG_INSPECTOR__.onInput(view.controlId);
    });
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: m06Mount,
    populate: function (record, slot, ctx) {
      var view = slot.m06;
      view.quoteId = ctx.quoteId;
      view.node = record;
      view.base = m06Copy(readPath(record, M06_PATH));
      view.shown = null;
      view.op = null;
      view.seq = 0;
      // A new part (or the preview funnel changing) reads its lists again, once the row is seen.
      view.request = null;
      view.loading = view.loaded = view.failed = false;
      view.groups = [];
      view.wanted = m06NeedsList(view);
      if (view.use === 'popup' && slot.closest('[data-builder-studio]')) view.seen = true;
      m06Draw(view);
      m06Wake(view);
    },
    collect: function (scratch, slot) {
      var view = slot.m06;
      if (!view || !view.op) return;
      var stored = readPath(scratch, M06_PATH);
      var next = m06Apply(stored, scratch, view.op);
      if (next === stored || JSON.stringify(next) === JSON.stringify(stored)) return;
      writePath(scratch, M06_PATH, next);
    }
  });`;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "5a",
  owns: ["props.dyn.after_answer"],
  source: { kind: "script", html: () => "", script },
});
