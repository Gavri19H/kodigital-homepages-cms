import { LOOKUP_EDITORS_SCRIPT } from "./values-lookups";

// This script is emitted by the flag-on inspector. Both the quote tab and the
// catalogue screen use the same Variables form, draft, revision and PUT handler.
export const VALUES_WIDGET_SCRIPT = `
  var inspector = window.__LG_INSPECTOR__;
  var root = document.querySelector('[data-l1-vars]');
  var home = root && root.parentNode, hostPanel;
  function move(slot) {
    if (root && slot && root.parentNode !== slot) slot.appendChild(root);
  }
  function mount(slot) {
    hostPanel = slot.closest('[data-insp-entry]');
    hostPanel.setAttribute('data-p15-values-host', '');
    // The same table now owns every kind, including the samples and the list Save.
    Array.from(hostPanel.querySelectorAll('[data-insp-tab-btn]')).forEach(function (tab) {
      tab.parentNode.removeChild(tab);
    });
    move(tab && tab.classList.contains('active') && !returnToTemplates ? home : hostPanel);
  }
  inspector.widget('r6-p15-3', {
    mount: mount,
    populate: function () {},
    unmount: function () { hostPanel = null; move(home); }
  });
  if (!root) return;
  var tab = document.querySelector('[data-tab="dyn-variables"]');
  var templates = document.querySelector('[data-tab="templates"]');
  var installed, returnToTemplates, loaded, resolveLoad, bootObserver;

  function checkNative() {
    var vars = window.__L1_VARS__;
    if (!vars || !vars.editors.arith || !vars.editors.ifelse) return;
    if (!installed) {
      installed = true;
      installControls(vars);
      if (returnToTemplates && tab.classList.contains('active')) templates.click();
      returnToTemplates = false;
    }
    if (vars.settings) {
      if (bootObserver) bootObserver.disconnect();
      if (resolveLoad) { resolveLoad(vars.settings); resolveLoad = null; }
    } else if (root.querySelector('[data-l1-status]').textContent === 'Not loaded. Reload the page.' && resolveLoad) {
      // The disabled native form already has the single load failure line.
      if (bootObserver) bootObserver.disconnect();
      resolveLoad({});
      resolveLoad = null;
    }
  }
  // The quote page starts all its dynamic scripts once, when a native dynamic tab
  // first opens. A direct catalogue URL must enter that same lazy-start path.
  function requestDraft() {
    checkNative();
    if (window.__L1_VARS__ && window.__L1_VARS__.settings) return window.__L1_VARS__.settings;
    if (!loaded) {
      loaded = new Promise(function (resolve) { resolveLoad = resolve; });
      if (!installed && tab && templates && !tab.classList.contains('active')) {
        returnToTemplates = new URLSearchParams((window.location.hash || '').slice(1)).get('tab') !== 'dyn-variables';
        tab.click();
      }
      Promise.resolve().then(checkNative);
    }
    return loaded;
  }
  inspector.records('quote-area:variables', { label: 'Values', read: requestDraft });
  if (tab) tab.addEventListener('click', function () {
    move(home); Promise.resolve().then(checkNative);
  });
  if (templates) templates.addEventListener('click', function () {
    if (hostPanel && inspector.screens && inspector.screens.current() === 'fn-values') move(hostPanel);
  });
  // A page without MutationObserver (a script-only host) still reaches the native panel through the tab and load hooks.
  if (typeof MutationObserver === 'function') {
    bootObserver = new MutationObserver(checkNative);
    bootObserver.observe(root, { childList: true, subtree: true });
    if (home) bootObserver.observe(home, { attributes: true, attributeFilter: ['class'] });
  }
  document.addEventListener('DOMContentLoaded', function () { Promise.resolve().then(checkNative); });
  checkNative();

  function installControls(vars) {
    var calcEditor = root.querySelector('[data-l1-calc-editor]');
    var timerEditor = root.querySelector('[data-l1-timer-editor]');
    var body = calcEditor.querySelector('[data-l1-calc-body]');
    var status = root.querySelector('[data-l1-status]');
    function add(parent, tag, text) {
      var element = document.createElement(tag);
      if (text !== undefined) element.textContent = text;
      return parent.appendChild(element);
    }
    function option(parent, value, label) { add(parent, 'option', label).value = value; }
    function action(parent, text, fn) {
      var button = add(parent, 'button', text);
      button.setAttribute('type', 'button');
      button.className = 'btn btn-sm btn-outline';
      button.addEventListener('click', fn);
      return button;
    }
    function notify(element) { element.dispatchEvent(new Event('input', { bubbles: true })); }
    ${LOOKUP_EDITORS_SCRIPT}
    var readKind = installLookupEditors();
    var nativeSave = root.querySelector('[data-l1-save]');
    var nativeCalc = root.querySelector('[data-l1-save-calc]');
    var nativeTimer = root.querySelector('[data-l1-save-timer]');
    var selectedCalc, selectedTimer, initialCalc, initialTimer, initialRound, initialTimerName, waiting;
    var outcome = add(timerEditor, 'fieldset');
    timerEditor.insertBefore(outcome, nativeTimer);
    add(outcome, 'legend', 'At zero');
    var target = document.createElement('label');
    target.className = 'form-label';
    target.textContent = 'Destination screen';
    var destination = add(target, 'select');
    destination.className = 'form-select';
    destination.setAttribute('aria-label', 'Destination screen');
    var atZero = '', outcomeButtons = [];
    function setOutcome(id) {
      atZero = id;
      target.hidden = id !== 'go_screen';
      outcomeButtons.forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-p15-outcome') === id));
      });
    }
    [['', 'Nothing else'], ['hide_parts', 'Hide timer parts'], ['go_screen', 'Go to a screen']].forEach(function (pair) {
      var button = action(outcome, pair[1], function () { setOutcome(pair[0]); });
      button.setAttribute('data-p15-outcome', pair[0]);
      outcomeButtons.push(button);
    });
    outcome.appendChild(target);
    function inputValue(parent, label) { return parent.querySelector('[aria-label="' + label + '"]').value; }
    function calcForm() {
      return JSON.stringify([inputValue(calcEditor, 'Calculation name'), inputValue(calcEditor, 'Round to'),
        inputValue(calcEditor, 'Unit follows question'), readKind()]);
    }
    function timerForm() {
      return JSON.stringify(['Timer name', 'Starts when', 'Minutes', 'Seconds'].map(function (label) {
        return inputValue(timerEditor, label);
      }).concat([atZero, atZero === 'go_screen' ? destination.value : '']));
    }
    [calcEditor, timerEditor].forEach(function (editor) {
      ['input','change'].forEach(function (event) {
        editor.addEventListener(event, function () { editor.touched = true; }, true);
      });
    });
    function openCalc(calc) {
      attach(calcEditor, calc && 'calc:' + calc.id);
      selectedCalc = calc;
      readKind.opened();
      initialRound = inputValue(calcEditor, 'Round to');
      initialCalc = calcForm();
      calcEditor.touched = false;
    }
    // Reuse the two Timer part reads. A response for a previously selected timer must
    // never overwrite the current timer or the unsaved Variables draft.
    var uses = add(timerEditor, 'details');
    add(uses, 'summary', 'Uses');
    var usesList = add(uses, 'div');
    var usesVersion = 0, usesRows = [['Select a timer to see its uses.']];
    function paintUses(failed) {
      usesList.className = failed ? 'values-warning' : '';
      usesList.textContent = '';
      usesRows.forEach(function (row) { add(usesList, 'div', row.filter(Boolean).join(' · ')); });
      if (inspector.readonly) inspector.readonly('Timer uses in pop-ups and price lists', function () {
        return { rows: usesRows };
      });
    }
    paintUses();
    function showUses(timer) {
      var version = ++usesVersion;
      uses.open = false;
      usesRows = [[timer ? 'Checking timer uses…' : 'Save the new timer first.']];
      paintUses();
      if (!timer) return;
      var quote = encodeURIComponent(root.getAttribute('data-quote-id'));
      function read(path) {
        return vars.fetch('/api/admin/leadgen/dyn/' + path, { method: 'GET', credentials: 'same-origin' })
          .then(function (response) {
            if (!response.ok) throw new Error('Missing timer details');
            return response.json();
          });
      }
      Promise.all([read('l7/settings?quote=' + quote),
        read('r6-p12/timer-prices?quote=' + quote + '&timer=' + encodeURIComponent(timer.id))])
        .then(function (data) {
          if (version !== usesVersion) return;
          var pop = data[0];
          if (!pop || !Array.isArray(pop.rules) || !data[1] || !Array.isArray(data[1].prices)) {
            throw new Error('Missing timer details');
          }
          usesRows = pop.rules.filter(function (rule) {
            return rule.trigger && rule.trigger.kind === 'timer_end' && rule.trigger.timer === 'timer:' + timer.id;
          }).map(function (rule) {
            var target = (pop.popups || []).find(function (p) { return p.section_public_id === rule.popup; });
            return target && target.name ? ['Pop-up', target.name] : ['Pop-up missing'];
          });
          data[1].prices.forEach(function (price) {
            usesRows.push(['Price list', price.offer_name, price.list_name]);
          });
          if (!usesRows.length) usesRows.push(['Not used']);
          paintUses();
        }).catch(function () {
          if (version !== usesVersion) return;
          usesRows = [['Not loaded. Reload the page.']];
          paintUses(true);
        });
    }
    function openTimer(timer) {
      attach(timerEditor, timer && 'timer:' + timer.id);
      uses.hidden = !!(timer && rowFor('timer:' + timer.id).notice);
      if (uses.hidden) usesVersion++;
      else showUses(timer);
      selectedTimer = timer;
      initialTimerName = inputValue(timerEditor, 'Timer name');
      var start = timerEditor.querySelector('[aria-label="Starts when"]');
      if (timer && start.value !== timer.start) {
        option(start, timer.start, 'Screen missing');
        start.value = timer.start;
      }
      destination.textContent = '';
      option(destination, '', 'Choose a screen');
      vars.data.screens.forEach(function (screen) { option(destination, screen.public_id, screen.name); });
      var stored = timer && timer.at_zero_screen;
      if (stored && !vars.data.screens.some(function (screen) { return screen.public_id === stored; })) {
        option(destination, stored, 'Screen missing');
      }
      destination.value = stored || '';
      setOutcome(timer && timer.at_zero || '');
      initialTimer = timerForm();
      timerEditor.touched = false;
    }
    function calcDirty() { return !calcEditor.hidden && (initialCalc !== calcForm() || !selectedCalc && calcEditor.touched); }
    function timerDirty() { return !timerEditor.hidden && (initialTimer !== timerForm() || !selectedTimer && timerEditor.touched); }
    function settingsChanged() {
      return vars.settings && (vars.sameAsStored ? !vars.sameAsStored() : JSON.stringify(vars.settings) !== JSON.stringify(vars.data.settings));
    }
    function sync() {
      if (!vars.data || !save) return;
      save.disabled = !!waiting || !(calcDirty() || timerDirty() || settingsChanged());
    }
    function confirmCalc(explicit) {
      if (calcEditor.hidden) return true;
      var dirty = calcDirty();
      var missingMapping = readKind.missingMapping;
      if (missingMapping) {
        status.textContent = missingMapping.message;
        fieldMessage(missingMapping.field, missingMapping.field.parentNode);
        missingMapping.field.focus();
        return false;
      }
      if (!dirty && (!explicit || selectedCalc)) { calcEditor.querySelector('[data-l1-cancel]').click(); return true; }
      var previous = selectedCalc && selectedCalc.tree;
      var preserveWrapper = previous && previous.op === 'round' && initialRound === inputValue(calcEditor, 'Round to');
      nativeCalc.click();
      if (!calcEditor.hidden) {
        var name = calcEditor.querySelector('[aria-label="Calculation name"]');
        status.textContent = !name.value.trim() ? 'Enter a name.' :
          status.textContent.indexOf('cycle') >= 0 ? 'Remove circular reference.' : 'Complete calculation.';
        var missing = name.value.trim() && Array.from(body.querySelectorAll('select,input[type=number]')).find(function (field) {
          return !field.hidden && !field.value;
        });
        var field = !name.value.trim() ? name : missing;
        fieldMessage(field, body);
        if (field) field.focus();
      }
      if (calcEditor.hidden && preserveWrapper && selectedCalc.tree.op === 'round') {
        selectedCalc.tree = Object.assign({}, previous, { args: selectedCalc.tree.args });
        vars.markDirty(); // the tab's own Save looks at the settings again
      }
      return calcEditor.hidden;
    }
    function confirmTimer(explicit) {
      if (timerEditor.hidden) return true;
      if (!timerDirty() && (!explicit || selectedTimer)) { timerEditor.querySelector('[data-l1-cancel]').click(); return true; }
      if (inputValue(timerEditor, 'Timer name').trim() && atZero === 'go_screen' && !destination.value) {
        fieldMessage(destination, target);
        status.textContent = 'Check destination.'; destination.focus(); return false;
      }
      var row = selectedTimer;
      var originalName = row && row.label;
      var keepName = row && initialTimerName === inputValue(timerEditor, 'Timer name');
      nativeTimer.click(); // Runs the tab's name, start and duration validation before staging the outcome.
      if (!timerEditor.hidden) {
        var invalid = !inputValue(timerEditor, 'Timer name').trim() ? 'Timer name' :
          !inputValue(timerEditor, 'Starts when') ? 'Starts when' : 'Seconds';
        status.textContent = invalid === 'Timer name' ? 'Enter a name.' :
          invalid === 'Starts when' ? 'Choose start.' : 'Use 1–604800 whole seconds.';
        fieldMessage(timerEditor.querySelector('[aria-label="' + invalid + '"]'), timerEditor);
        return false;
      }
      if (!row) row = vars.settings.timers[vars.settings.timers.length - 1];
      if (keepName) row.label = originalName;
      if (atZero) row.at_zero = atZero;
      else delete row.at_zero;
      if (atZero === 'go_screen') row.at_zero_screen = destination.value;
      else delete row.at_zero_screen;
      vars.markDirty(); // the tab's own Save looks at the settings again
      selectedTimer = null;
      return true;
    }

    // The Variables tab still performs the only network write and its revision check.
    // These buttons include an open lookup or outcome draft and skip unchanged forms.
    function guarded(original, click) {
      var button = original.cloneNode(true);
      original.parentNode.replaceChild(button, original);
      button.addEventListener('click', function () { click(); sync(); });
      return button;
    }
    var stageCalc = guarded(nativeCalc, function () { confirmCalc(true); });
    var stageTimer = guarded(nativeTimer, function () { confirmTimer(true); });
    var save = guarded(nativeSave, function () {
      if (waiting || !vars.settings) return;
      clearMessage();
      var long = Object.keys(vars.settings.samples).find(function (id) { return String(vars.settings.samples[id]).length > 200; });
      if (long) {
        if (!finish()) return;
        status.textContent = 'Example too long. Use 200 letters at most.';
        vars.locate({ path: 'samples.' + long });
        return;
      }
      var wasOpen = !timerEditor.hidden, row = selectedTimer, count = vars.settings ? vars.settings.timers.length : 0;
      if (!confirmCalc() || !confirmTimer() || !settingsChanged() || nativeSave.disabled) return;
      // The timer whose form was open: a refused save opens it again (variables-tab.ts).
      vars.typedTimer = wasOpen && (row || vars.settings.timers[count]) || null;
      waiting = true;
      nativeSave.click();
    });
    save.textContent = 'Save values';
    save.unsaved = function () { return !!waiting || calcDirty() || timerDirty() || !!settingsChanged(); }; // this button stands in the page now
    save.disabled = true;
    root.querySelector('[data-l1-new-timer]').addEventListener('click', function () { openTimer(null); });
    root.querySelector('[data-l1-new-calc]').addEventListener('click', function () { openCalc(null); });
    ['input', 'change', 'click'].forEach(function (event) { root.addEventListener(event, sync); });
    if (typeof MutationObserver === 'function') {
      var saveState = new MutationObserver(sync);
      saveState.observe(nativeSave, { attributes: true, attributeFilter: ['disabled'] });
      saveState.observe(status, { childList: true });
    }

    function duplicate(variable, list, prefix, limit) {
      if (list.length >= limit) { status.setAttribute('data-values-error',''); status.textContent = 'The maximum is ' + limit + (prefix === 't' ? ' timers.' : ' calculations.'); return; }
      var copy = JSON.parse(JSON.stringify(variable));
      copy.id = vars.nextRowId(list, prefix);
      copy.label = ('Copy of ' + variable.label).slice(0, 60);
      list.push(copy);
      vars.markDirty();
      vars.refresh();
    }
    function decorateRows() {
      ['calcs', 'timers'].forEach(function (key) {
        var timers = key === 'timers';
        var list = vars.settings[key];
        list.forEach(function (variable) {
          var row = root.querySelector('[data-l1-row="' + (timers ? 'timer:' : 'calc:') + variable.id + '"]');
          if (!row || row.hasAttribute('data-p15-values-row')) return;
          row.setAttribute('data-p15-values-row', '');
          var actions = row.querySelector('.table-actions'), buttons = actions.querySelectorAll('button');
          buttons[0].addEventListener('click', timers ? function () { openTimer(variable); } : function () { openCalc(variable); });
          buttons[1].textContent = 'Delete'; // The registered handler also records removal intent for the server.
          var copy = action(actions, 'Duplicate', function () { if (finish()) duplicate(variable, list, timers ? 't' : 'c', timers ? 20 : 100); });
          actions.insertBefore(copy, buttons[1]);
        });
      });
    }
    var filter = 'All', search, filters, menu, dock, footer, table, empty, extras, kindList, zeroList;
    function fold(parent, title) {
      var details = add(parent, 'details');
      add(details, 'summary', title);
      return details;
    }
    // listBar in inspector/layout.ts measures the list. Keep the original handlers as the draft owners.
    function fixedList(parent, buttons, attr, title) {
      buttons.forEach(function (button) { button.hidden = true; });
      var select = add(parent, 'select');
      select.setAttribute('data-values-fixed', '');
      select.setAttribute('aria-label', title);
      buttons.forEach(function (button) { option(select, button.getAttribute(attr), button.textContent); });
      select.addEventListener('change', function () {
        buttons.find(function (button) { return button.getAttribute(attr) === select.value; }).click();
      });
      return function () {
        var picked = buttons.find(function (button) { return button.getAttribute('aria-pressed') === 'true'; });
        if (picked) select.value = picked.getAttribute(attr);
      };
    }
    function installTable() {
      vars.table = true;
      root.className = 'values-table';
      root.setAttribute('data-insp-form','list');
      var toolbar = add(root, 'div');
      toolbar.className = 'values-tools';
      var group = add(toolbar, 'div');
      group.className = 'values-filter';
      filters = add(group, 'select');
      filters.setAttribute('data-values-fixed', '');
      filters.setAttribute('aria-label','Filter values');
      ['All', 'Answers', 'Calculations', 'Timers', 'Ready-made'].forEach(function (title) {
        option(filters, title, title);
      });
      filters.addEventListener('change', function () { filter = filters.value; filterRows(); });
      search = add(toolbar, 'input');
      search.type = 'search';
      search.placeholder = 'Search';
      search.setAttribute('aria-label', 'Search values');
      search.addEventListener('input', filterRows);
      menu = fold(toolbar, '+ New');
      menu.className = 'builder-menu';
      var pop = add(menu, 'div');
      pop.className = 'builder-pop';
      ['calc','timer'].forEach(function (kind) {
        var button = root.querySelector('[data-l1-new-' + kind + ']');
        button.textContent = kind === 'calc' ? 'Calculation' : 'Timer';
        pop.appendChild(button);
        button.addEventListener('click', function () { menu.open = false; });
      });
      root.addEventListener('click', function (event) {
        if (status.textContent === 'Saved.' || event.target.closest('[data-l1-cancel]')) clearMessage();
        var start = event.target.closest('[data-l1-new-calc],[data-l1-new-timer]');
        if (start && !finish()) event.stopImmediatePropagation();
        if (!event.target.closest('.builder-menu')) menu.open = false;
      }, true);
      dock = add(root, 'div');
      var card = add(root, 'div');
      card.className = 'values-card';
      table = add(card, 'div');
      table.setAttribute('role','table');
      table.className = 'values-list';
      var head = add(table, 'div');
      head.className = 'values-head';
      head.setAttribute('role','row');
      ['Name','Kind','Example'].forEach(function (title) { add(head, 'span', title).setAttribute('role','columnheader'); });
      Array.from(root.querySelectorAll('h3.card-title')).forEach(function (heading) { heading.parentNode.removeChild(heading); });
      ['answers','calcs','timers','ready'].forEach(function (key) {
        var list = root.querySelector('[data-l1-' + key + ']');
        list.className = '';
        table.appendChild(list);
      });
      empty = add(card, 'div', 'Nothing found.');
      empty.hidden = true;
      footer = add(card, 'div');
      footer.className = 'values-foot';
      footer.appendChild(status);
      footer.appendChild(save);
      var names = add(calcEditor, 'div');
      names.className = 'values-pair';
      calcEditor.insertBefore(names, calcEditor.firstChild);
      names.appendChild(calcEditor.querySelector('label'));
      var example = add(names, 'div', 'Example');
      example.appendChild(calcEditor.querySelector('[data-l1-calc-example]'));
      calcEditor.querySelector('[data-l1-kind="ifelse"]').textContent = 'If then else';
      var kinds = calcEditor.querySelector('fieldset');
      kindList = fixedList(kinds, Array.from(kinds.querySelectorAll('button')), 'data-l1-kind', 'Kind');
      extras = fold(calcEditor, 'More');
      calcEditor.insertBefore(extras, stageCalc);
      var round = calcEditor.querySelector('[aria-label="Round to"]');
      extras.appendChild(round.parentNode);
      extras.appendChild(calcEditor.querySelector('[data-l1-unit-from]'));
      round.setAttribute('data-values-fixed', '');
      var duration = add(timerEditor, 'div');
      duration.className = 'values-pair values-duration';
      timerEditor.insertBefore(duration, outcome);
      ['Minutes','Seconds'].forEach(function (name) {
        duration.appendChild(timerEditor.querySelector('[aria-label="' + name + '"]').parentNode);
      });
      zeroList = fixedList(outcome, outcomeButtons, 'data-p15-outcome', 'At zero');
      outcome.appendChild(target);
      timerEditor.insertBefore(uses, stageTimer);
      [calcEditor, timerEditor].forEach(function (editor) {
        editor.className = 'values-editor';
        dock.appendChild(editor);
        var actions = add(editor, 'div');
        actions.className = 'values-actions';
        actions.appendChild(editor.querySelector('[data-l1-cancel]'));
        actions.appendChild(editor === calcEditor ? stageCalc : stageTimer);
      });
      function updateChoices() {
        kindList(); zeroList();
      }
      root.addEventListener('click', function (event) {
        updateChoices();
        if (event.target.closest('[data-l1-cancel],[data-l1-save-calc],[data-l1-save-timer]') && calcEditor.hidden && timerEditor.hidden) expand(null);
      });
      root.addEventListener('input', updateChoices);
      root.addEventListener('change', updateChoices);
      vars.finished = function () { waiting = false; sync(); };
      root.addEventListener('input', function (event) {
        if (event.target === search) return;
        vars.draftVersion = (vars.draftVersion || 0) + 1;
        clearMessage();
      }, true);
      if (typeof MutationObserver === 'function') new MutationObserver(labelControls).observe(body, { childList: true, subtree: true });
    }
    function tooLong(control) {
      if (control.value.length <= 200 || control.type !== 'text') return;
      status.textContent = 'Example too long. Use 200 letters at most.';
      fieldMessage(control, control.parentNode);
    }
    var described;
    function fieldMessage(field, fallback) {
      vars.listMessage();
      status.setAttribute('role','alert');
      status.setAttribute('data-values-error','');
      status.id = 'values-refusal';
      var label = field && field.closest('label');
      if (field) {
        described = field;
        field.setAttribute('aria-describedby', status.id);
      }
      if (!label) { fallback.appendChild(status); return; }
      var wrapper = document.createElement('div');
      wrapper.className = 'values-invalid';
      label.before(wrapper);
      wrapper.append(label, status);
    }
    vars.listMessage = function () {
      var wrapper = status.closest('.values-invalid');
      if (described) described.removeAttribute('aria-describedby');
      described = null;
      status.setAttribute('role','status');
      footer.insertBefore(status, save);
      if (wrapper) wrapper.replaceWith(wrapper.firstElementChild);
    };
    function clearMessage() {
      status.removeAttribute('data-values-error');
      status.textContent = '';
      vars.listMessage();
    }
    // Keep the rules builder as the only writer, including its typed answer values.
    function answerSwitches(picker) {
      var zone = picker.closest('.lg-rb-val');
      var group = zone.closest('[data-l1-if-cond]');
      var state = group.ruleState;
      if (!state || !state.rows) return;
      var field = zone.closest('.lg-rb-row').querySelector('.lg-rb-field').value;
      var source = state.fields.find(function (entry) { return entry.internal_field === field; });
      var position = Array.from(group.querySelectorAll('.lg-rb-row')).indexOf(zone.closest('.lg-rb-row'));
      var row = state.rows[position];
      if (!source || !source.stored_choices || !row || row.field !== field || !row.values) return;
      var chips = zone.querySelector('.lg-rb-chips');
      if (!picker.switches) {
        var choose = picker.nextElementSibling;
        var custom = add(zone, 'span');
        custom.hidden = true;
        Array.from(zone.children).forEach(function (child) {
          if (child !== custom) custom.appendChild(child);
        });
        picker.hidden = choose.hidden = true;
        picker.switches = add(zone, 'div');
        picker.switches.className = 'values-switches';
        zone.insertBefore(picker.switches, custom);
        var choices = source.stored_choices.slice();
        row.values.forEach(function (item) {
          if (!choices.some(function (entry) { return entry.stored === item.value; })) {
            choices.push({ stored:item.value, label:String(item.value) });
          }
        });
        choices.forEach(function (entry, index) {
          var retained = index >= source.stored_choices.length;
          if (index === source.stored_choices.length) option(picker, index, '');
          var ambiguous = choices.some(function (other) {
            return other !== entry && String(other.label) === String(entry.label);
          });
          var kind = typeof entry.stored === 'string' ? 'text' : typeof entry.stored;
          var label = add(picker.switches, 'label', entry.label + (ambiguous ? ' (' + kind + ')' : ''));
          var check = add(label, 'input');
          check.type = 'checkbox';
          check.storedValue = entry.stored;
          check.addEventListener('change', function () {
            if (check.checked) {
              // Offer the retained typed value only to this synchronous builder action.
              var answers = source.stored_choices;
              var count = answers.length;
              if (retained) answers.push(entry);
              try {
                picker.value = String(retained ? count : index);
                choose.click();
              } finally {
                if (retained) answers.pop();
              }
            } else {
              for (var i = row.values.length - 1; i >= 0; i--) {
                if (row.values[i].value === entry.stored) chips.children[i].querySelector('button').click();
              }
            }
          });
        });
      }
      var selected = row.values.map(function (item) { return item.value; });
      Array.from(picker.switches.querySelectorAll('input')).forEach(function (check, index) {
        var value = check.storedValue;
        check.checked = selected.indexOf(value) >= 0;
        selected.forEach(function (stored, i) { if (stored === value && chips.children[i]) chips.children[i].hidden = true; });
      });
    }
    function labelControls() {
      Array.from(body.querySelectorAll('[aria-label="Answer to add"]')).forEach(answerSwitches);
      Array.from(body.querySelectorAll('.lg-rb-op option')).forEach(function (item) {
        var title = item.value === 'in' ? 'One of' : item.value === 'not_in' ? 'Not one of' : '';
        if (title && item.textContent !== title) item.textContent = title;
      });
      Array.from(body.querySelectorAll('.lg-rb-vtype option[value="choice"]')).forEach(function (item) {
        if (item.textContent !== 'Answer') item.textContent = 'Answer';
      });
      Array.from(body.querySelectorAll('[aria-label="Remove condition"]')).forEach(function (button) {
        if (button.textContent !== 'Remove') button.textContent = 'Remove';
      });
      Array.from(body.querySelectorAll('[data-l1-then] > select,[data-l1-else] > select')).forEach(function (box) {
        var title = box.parentNode.querySelector('strong');
        if (!title) return;
        var label = document.createElement('label');
        label.textContent = title.textContent;
        title.parentNode.replaceChild(label, title);
        label.appendChild(box);
      });
      Array.from(body.querySelectorAll('.lg-rb-row > .lg-rb-field, .lg-rb-row > .lg-rb-op, .lg-rb-val > .lg-rb-vtype, .lg-rb-val > .lg-rb-value, [data-l1-operand] > select, [data-l1-chain] > div > select, input[aria-label="Number"], input[aria-label="Text"]')).forEach(function (box) {
        if (box.parentNode.tagName === 'LABEL' || box.hidden) return;
        var label = document.createElement('label');
        label.textContent = box.getAttribute('aria-label') || 'Value';
        box.parentNode.insertBefore(label, box);
        label.appendChild(box);
      });
    }
    function park() {
      [calcEditor,timerEditor].forEach(function (editor) {
        var actions = editor.querySelector('.table-actions');
        if (actions) editor.parentNode.appendChild(actions);
      });
      footer.querySelectorAll('.values-warning').forEach(function (warning) { warning.remove(); });
      dock.appendChild(calcEditor);
      dock.appendChild(timerEditor);
      if (status.parentNode !== footer) vars.listMessage();
    }
    function rows() { return Array.from(table.querySelectorAll('[data-l1-row]')); }
    function rowFor(id) { return rows().find(function (row) { return row.getAttribute('data-l1-row') === id; }); }
    function filterRows() {
      var term = search.value.trim().toLowerCase();
      filters.value = filter;
      var entries = rows();
      entries.forEach(function (row) {
        row.hidden = row.detail.hidden && ((filter !== 'All' && row.group !== filter) || row.summary.textContent.toLowerCase().indexOf(term) === -1);
        if (row.warning) {
          if (row.hidden) footer.insertBefore(row.warning, save);
          else row.notice.prepend(row.warning);
        }
      });
      table.hidden = !entries.some(function (row) { return !row.hidden; });
      empty.hidden = !table.hidden;
    }
    function finish() { return confirmCalc() && confirmTimer(); }
    function expand(row) {
      vars.opened = (vars.opened || 0) + 1;
      rows().forEach(function (entry) {
        if (entry.actions && entry.actions.parentNode !== entry.detail) entry.detail.appendChild(entry.actions);
        entry.arrow.textContent = entry === row ? '▾' : '▸';
        entry.detail.hidden = entry !== row;
        entry.summary.setAttribute('aria-expanded', String(entry === row));
      });
      filterRows();
    }
    function attach(editor, id) {
      var row = id && rowFor(id);
      expand(row);
      if (row) {
        row.detail.insertBefore(editor, row.actions);
        var actions = editor.querySelector('.values-actions');
        actions.insertBefore(row.actions, actions.firstChild);
      } else dock.appendChild(editor);
      extras.open = false;
      if (editor === calcEditor) { kindList(); labelControls(); }
    }
    function toggle(id) {
      var row = rowFor(id);
      var close = !row.detail.hidden;
      if (!finish()) return;
      row = rowFor(id);
      expand(close ? null : row);
      if (!close && row.actions) row.actions.querySelector('button').click();
    }
    function drawTable() {
      Array.from(table.querySelectorAll('.l1-columns,li > strong')).forEach(function (head) { head.parentNode.removeChild(head); });
      rows().forEach(function (row) {
        var id = row.getAttribute('data-l1-row');
        var name = row.children[0], output = row.children[1];
        var kind = row.closest('[data-l1-answers]') ? 'Answer' : row.closest('[data-l1-ready]') ? 'Ready-made' :
          row.closest('[data-l1-calcs]') ? 'Calculation' : 'Timer';
        row.setAttribute('role', 'row');
        row.group = kind === 'Ready-made' ? kind : kind + 's';
        var summary = row.summary = action(row, '', function () { toggle(id); });
        summary.className = 'values-summary';
        row.insertBefore(summary, name);
        summary.setAttribute('aria-expanded','false');
        summary.title = name.title = name.textContent;
        summary.appendChild(name);
        add(summary, 'span', kind);
        summary.appendChild(output);
        Array.from(summary.children).forEach(function (cell) { cell.setAttribute('role','cell'); });
        row.arrow = add(summary, 'span', '▸');
        row.arrow.setAttribute('aria-hidden', 'true');
        var detail = row.detail = add(row, 'div');
        detail.className = 'values-detail';
        detail.hidden = true;
        var actions = row.actions = row.querySelector('.table-actions');
        if (actions) {
          detail.appendChild(actions);
          actions.querySelector('button').hidden = true;

        } else {
          var control = row.querySelector('input,select');
          if (control) {
            add(detail, 'label', 'Sample value').appendChild(control);
            control.addEventListener('input', function () { tooLong(control); });
            if (control.tagName === 'SELECT') {
              var valueBox = add(control.parentNode, 'span');
              valueBox.className = 'values-choice';
              valueBox.appendChild(control);
              var full = add(valueBox, 'span');
              full.setAttribute('aria-hidden', 'true');
              function showChoice() {
                var picked = control.querySelectorAll('option')[control.selectedIndex];
                full.textContent = picked ? picked.textContent : '';
                full.hidden = !picked;
              }
              control.addEventListener('change', showChoice);
              showChoice();
            }
          } else add(detail, 'div', output.textContent);
        }
      });
      filterRows();
    }
    vars.restore = function (record, places) {
      var row = record.item;
      var previous = row.querySelector('.values-refusal');
      if (previous) row.removeChild(previous);
      var list = root.querySelector(record.list === vars.settings.calcs ? '[data-l1-calcs]' : '[data-l1-timers]');
      list.insertBefore(row, list.children[record.index] || null);
      row.detail.hidden = true;
      row.summary.setAttribute('aria-expanded', 'false');
      row.arrow.textContent = '▸';
      row.setAttribute('data-values-used','');
      var notice = row.notice = add(row, 'div');
      notice.className = 'values-refusal';
      row.warning = add(notice, 'div', '“' + record.value.label + '” is still used. Remove it there first.');
      var uses = fold(notice, 'Uses');
      if (Array.isArray(places)) places.forEach(function (place) { add(uses, 'div', place); });
      row.warning.className = 'values-warning';
      filterRows();
      sync();
    };
    vars.locate = function (issue) {
      var path = String(issue.path || '');
      var match = /^(calcs|timers)\\[(\\d+)\\]/.exec(path);
      var item = match && vars.settings[match[1]][Number(match[2])];
      var id = item ? (match[1] === 'calcs' ? 'calc:' : 'timer:') + item.id : path.replace(/^samples\\./,'');
      var row = rowFor(id);
      if (!row) return;
      if (row.detail.hidden) {
        if (!calcEditor.hidden || !timerEditor.hidden) return;
        expand(row);
        if (row.actions) row.actions.querySelector('button').click();
      }
      var field = row.querySelector('[data-l1-sample]');
      if (item) {
        var names = { label: match[1] === 'calcs' ? 'Calculation name' : 'Timer name', seconds: 'Seconds',
          start: 'Starts when', unit_from: 'Unit follows question', at_zero_screen: 'Destination screen' };
        field = row.querySelector('[aria-label="' + names[path.split('.').pop()] + '"]') || row.querySelector('[data-l1-calc-body]');
      }
      if (field && field.closest('details')) field.closest('details').open = true;
      fieldMessage(field, row.detail);
      if (field) field.focus();
      if (status.scrollIntoView) status.scrollIntoView({ block: 'nearest' });
    };
    installTable();
    var refresh = vars.refresh;
    vars.refresh = function (initial) { park(); refresh(initial); decorateRows(); drawTable(); sync(); checkNative(); };
    if (vars.settings) { decorateRows(); drawTable(); sync(); }
  }
`;
