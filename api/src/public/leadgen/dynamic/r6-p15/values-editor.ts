import { LOOKUP_EDITORS_SCRIPT } from "./values-lookups";

// This script is emitted by the flag-on inspector. Both the quote tab and the
// catalogue screen use the same Variables form, draft, revision and PUT handler.
export const VALUES_WIDGET_SCRIPT = `
  var inspector = window.__LG_INSPECTOR__;
  var root = document.querySelector('[data-l1-vars]');
  var home = root && root.parentNode, currentSlot, hostPanel, hosts;
  function move(slot) {
    if (root && slot && root.parentNode !== slot) slot.appendChild(root);
  }
  function showGroup(name) {
    if (!root) return;
    if (name) root.setAttribute('data-p15-values-tab', name);
    else root.removeAttribute('data-p15-values-tab');
    var group;
    Array.from(root.children).forEach(function (el) {
      if (el.tagName === 'H3') group = el.textContent === 'Timers' ? 'Timer' : el.textContent === 'Calculations' ? 'Calculation' : 'Samples';
      if (el.hasAttribute('data-l1-save')) group = 'Save';
      var visible = !name || !group || group === name || group === 'Save';
      if (visible) el.removeAttribute('data-p15-offstage');
      else el.setAttribute('data-p15-offstage', '');
    });
  }
  function showTab(tab) {
    if (!hosts || !hosts[tab]) return;
    move(hosts[tab]);
    showGroup(tab);
  }
  function mount(slot, ctx) {
    currentSlot = slot;
    hostPanel = slot.closest('[data-insp-entry]');
    hosts = { Calculation: slot };
    // The other labels are represented by live controls in the Variables form. The
    // form moves between tabs, retaining its focused record, selections and draft.
    var anchors = {
      'fn-values/timer/at-zero-also': 'Timer',
      'fn-values/samples/sample-answers': 'Samples',
      'fn-values/save/btns-1': 'Save'
    };
    Object.keys(ctx.covered || {}).forEach(function (id) {
      var field = ctx.covered[id];
      if (!anchors[id]) { field.hidden = true; return; }
      var anchor = field.querySelector('[data-p15-values-slot]');
      if (!anchor) {
        Array.from(field.children).forEach(function (child) { child.hidden = true; });
        anchor = document.createElement('div');
        anchor.setAttribute('data-p15-values-slot', '');
        field.appendChild(anchor);
      }
      hosts[anchors[id]] = anchor;
    });
    if (!hostPanel.hasAttribute('data-p15-values-host')) {
      hostPanel.setAttribute('data-p15-values-host', '');
      hostPanel.addEventListener('click', function (event) {
        var tab = event.target.closest('[data-insp-tab-btn]');
        if (tab) showTab(tab.getAttribute('data-insp-tab-btn'));
      });
    }
    var active = hostPanel.querySelector('[data-insp-tab-btn][aria-selected="true"]');
    showTab(active && active.getAttribute('data-insp-tab-btn') || 'Calculation');
  }
  inspector.widget('r6-p15-3', {
    mount: mount,
    populate: function (record, slot, ctx) { mount(slot, ctx); },
    unmount: function () { currentSlot = null; hosts = null; move(home); showGroup(null); }
  });
  if (!root) return;
  var tab = document.querySelector('[data-tab="dyn-variables"]');
  var templates = document.querySelector('[data-tab="templates"]');
  var installed, returnToTemplates, loaded, resolveLoad, rejectLoad, bootObserver;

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
      if (resolveLoad) { resolveLoad(vars.settings); resolveLoad = rejectLoad = null; }
    } else if (root.querySelector('[data-l1-status]').textContent === 'Could not load variables.' && rejectLoad) {
      rejectLoad(Error('Could not load funnel values.')); resolveLoad = rejectLoad = null;
    }
  }
  // The quote page starts all its dynamic scripts once, when a native dynamic tab
  // first opens. A direct catalogue URL must enter that same lazy-start path.
  function requestDraft() {
    checkNative();
    if (window.__L1_VARS__ && window.__L1_VARS__.settings) return window.__L1_VARS__.settings;
    if (!loaded) {
      loaded = new Promise(function (resolve, reject) { resolveLoad = resolve; rejectLoad = reject; });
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
    if (hosts) {
      var active = hostPanel.querySelector('[data-insp-tab-btn][aria-selected="true"]');
      showTab(active && active.getAttribute('data-insp-tab-btn') || 'Calculation');
    } else showGroup('Calculation');
    Promise.resolve().then(checkNative);
  });
  if (templates) templates.addEventListener('click', function () {
    if (currentSlot && inspector.screens && inspector.screens.current() === 'fn-values') {
      var active = hostPanel.querySelector('[data-insp-tab-btn][aria-selected="true"]');
      showTab(active && active.getAttribute('data-insp-tab-btn') || 'Calculation');
    }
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
    function choiceBar(group, buttons, key, label) {
      var bar = add(group, 'div');
      bar.setAttribute('data-l1-bar', '');
      var list = add(group, 'select');
      list.className = 'form-select';
      list.setAttribute('aria-label', label);
      buttons.forEach(function (button) {
        bar.appendChild(button);
        option(list, button.getAttribute(key), button.textContent);
      });
      list.addEventListener('change', function () {
        buttons.find(function (button) { return button.getAttribute(key) === list.value; }).click();
      });
      return list;
    }
    ${LOOKUP_EDITORS_SCRIPT}
    var rules = document.createElement('style');
    rules.textContent = '[data-l1-vars] > [data-p15-offstage]{display:none!important}' +
      '[data-l1-vars] [data-l1-calc-body] table{width:100%;table-layout:fixed}' +
      '[data-l1-vars] [data-l1-calc-body] td :is(input,textarea){box-sizing:border-box;width:100%;min-width:0}';
    root.appendChild(rules);
    var readKind = installLookupEditors();
    var nativeSave = root.querySelector('[data-l1-save]');
    var nativeCalc = root.querySelector('[data-l1-save-calc]');
    var nativeTimer = root.querySelector('[data-l1-save-timer]');
    root.querySelector('[data-l1-new-calc]').textContent = '+ Add calculation';
    root.querySelector('[data-l1-new-timer]').textContent = '+ Add timer';
    var selectedCalc, selectedTimer, initialCalc, initialTimer, initialRound, initialTimerName, waiting, submittedFrom;
    var outcome = add(timerEditor, 'fieldset');
    timerEditor.insertBefore(outcome, nativeTimer);
    add(outcome, 'legend', 'At zero, also');
    var target = document.createElement('label');
    target.className = 'form-label';
    target.textContent = 'Destination screen';
    var destination = add(target, 'select');
    destination.className = 'form-select';
    destination.setAttribute('aria-label', 'Destination screen');
    var atZero = '', outcomeButtons = [];
    function setOutcome(id) {
      atZero = id;
      outcomeList.value = id;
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
    var outcomeList = choiceBar(outcome, outcomeButtons, 'data-p15-outcome', 'At zero, also');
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
    // Keep the same form (and its live inputs) across list refreshes and tab changes.
    function placeForm(form, row) {
      var timer = form === timerEditor;
      var item = row && root.querySelector('[data-l1-row="' + (timer ? 'timer:' : 'calc:') + row.id + '"]');
      if (item) {
        form.removeAttribute('data-p15-offstage');
        item.appendChild(form);
      } else {
        var addButton = root.querySelector(timer ? '[data-l1-new-timer]' : '[data-l1-new-calc]');
        var siblings = Array.from(root.children);
        root.insertBefore(form, siblings[siblings.indexOf(addButton) + 1] || null);
        showGroup(root.getAttribute('data-p15-values-tab'));
      }
    }
    function openCalc(calc) {
      placeForm(calcEditor, calc);
      selectedCalc = calc;
      readKind.opened();
      initialRound = inputValue(calcEditor, 'Round to');
      initialCalc = calcForm();
    }
    // Reuse the two Timer part reads. A response for a previously selected timer must
    // never overwrite the current timer or the unsaved Variables draft.
    var usesVersion = 0, usesRows = [['Select a timer to see its uses.']];
    function paintUses() {
      if (inspector.readonly) inspector.readonly('Timer uses in pop-ups and price lists', function () {
        return { rows: usesRows };
      });
    }
    paintUses();
    function showUses(timer) {
      var version = ++usesVersion;
      if (!inspector.readonly || !hostPanel) return;
      usesRows = [[timer ? 'Checking timer uses…' : 'Save the new timer to use it in a pop-up or price list.']];
      paintUses();
      if (!timer) return;
      var quote = encodeURIComponent(root.getAttribute('data-quote-id'));
      function read(path) {
        return fetch('/api/admin/leadgen/dyn/' + path, { method: 'GET', credentials: 'same-origin' })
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
          usesRows = (pop.rules || []).filter(function (rule) {
            return rule.trigger && rule.trigger.kind === 'timer_end' && rule.trigger.timer === 'timer:' + timer.id;
          }).map(function (rule) {
            var target = (pop.popups || []).find(function (p) { return p.section_public_id === rule.popup; });
            return ['Pop-up', target ? target.name : rule.popup];
          });
          (data[1].prices || []).forEach(function (price) {
            usesRows.push(['Price list', price.offer_name, price.list_name]);
          });
          if (!usesRows.length) usesRows.push(['No pop-up or price list uses this timer.']);
          paintUses();
        }, function () {
          if (version !== usesVersion) return;
          usesRows = [['Could not load timer uses.']];
          paintUses();
        });
    }
    function openTimer(timer) {
      placeForm(timerEditor, timer);
      showUses(timer);
      selectedTimer = timer;
      initialTimerName = inputValue(timerEditor, 'Timer name');
      var start = timerEditor.querySelector('[aria-label="Starts when"]');
      if (timer && start.value !== timer.start) {
        option(start, timer.start, timer.start + ' (kept)');
        start.value = timer.start;
      }
      destination.textContent = '';
      option(destination, '', 'Choose a screen');
      vars.data.screens.forEach(function (screen) { option(destination, screen.public_id, screen.name); });
      var stored = timer && timer.at_zero_screen;
      if (stored && !vars.data.screens.some(function (screen) { return screen.public_id === stored; })) {
        option(destination, stored, stored + ' (kept)');
      }
      destination.value = stored || '';
      setOutcome(timer && timer.at_zero || '');
      initialTimer = timerForm();
      if (hosts && root.hasAttribute('data-p15-values-tab') && root.getAttribute('data-p15-values-tab') !== 'Timer') {
        var next = hostPanel.querySelector('[data-insp-tab-btn="Timer"]');
        if (next) next.click();
      }
    }
    function calcDirty() { return !calcEditor.hidden && initialCalc !== calcForm(); }
    function timerDirty() { return !timerEditor.hidden && initialTimer !== timerForm(); }
    function settingsChanged() {
      return vars.settings && (vars.sameAsStored ? !vars.sameAsStored() : JSON.stringify(vars.settings) !== JSON.stringify(vars.data.settings));
    }
    function sync() {
      if (!vars.data || !save) return;
      if (waiting && (submittedFrom !== vars.data.settings || !nativeSave.disabled)) waiting = false;
      save.disabled = !!waiting || !(calcDirty() || timerDirty() || settingsChanged());
    }
    function confirmCalc() {
      if (calcEditor.hidden) return true;
      if (!calcDirty()) { calcEditor.querySelector('[data-l1-cancel]').click(); return true; }
      var previous = selectedCalc && selectedCalc.tree;
      var preserveWrapper = previous && previous.op === 'round' && initialRound === inputValue(calcEditor, 'Round to');
      nativeCalc.click();
      if (calcEditor.hidden && preserveWrapper && selectedCalc.tree.op === 'round') {
        selectedCalc.tree = Object.assign({}, previous, { args: selectedCalc.tree.args });
        vars.markDirty(); // the tab's own Save looks at the settings again
      }
      return calcEditor.hidden;
    }
    function confirmTimer() {
      if (timerEditor.hidden) return true;
      if (!timerDirty()) { timerEditor.querySelector('[data-l1-cancel]').click(); return true; }
      if (atZero === 'go_screen' && !destination.value) {
        status.textContent = 'Choose a destination screen.'; destination.focus(); return false;
      }
      var row = selectedTimer;
      var originalName = row && row.label;
      var keepName = row && initialTimerName === inputValue(timerEditor, 'Timer name');
      nativeTimer.click(); // Runs the tab's name, start and duration validation before staging the outcome.
      if (!timerEditor.hidden) return false;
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
    function finish(form, native, confirm) {
      var done = guarded(native, confirm);
      done.textContent = 'Done';
      var actions = add(form, 'div');
      actions.className = 'table-actions';
      var cancel = form.querySelector('[data-l1-cancel]');
      cancel.addEventListener('click', function () { placeForm(form, null); });
      actions.appendChild(cancel);
      actions.appendChild(done);
    }
    finish(calcEditor, nativeCalc, confirmCalc);
    finish(timerEditor, nativeTimer, confirmTimer);
    var save = guarded(nativeSave, function () {
      var wasOpen = !timerEditor.hidden, row = selectedTimer, count = vars.settings ? vars.settings.timers.length : 0;
      if (waiting || !confirmCalc() || !confirmTimer() || !settingsChanged() || nativeSave.disabled) return;
      // The timer whose form was open: a refused save opens it again (variables-tab.ts).
      vars.typedTimer = wasOpen && (row || vars.settings.timers[count]) || null;
      submittedFrom = vars.data.settings;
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
      if (list.length >= limit) { status.textContent = 'The maximum is ' + limit + (prefix === 't' ? ' timers.' : ' calculations.'); return; }
      var used = new Set(list.map(function (row) { return row.id; }));
      var number = Math.max.apply(null, list.map(function (row) { return Number(row.id.slice(1)); })) + 1;
      if (number > 9999) number = 1;
      while (used.has(prefix + number)) number++;
      var copy = JSON.parse(JSON.stringify(variable));
      copy.id = prefix + number;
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
          buttons[1].classList.add('btn-danger');
          buttons[1].textContent = 'Delete'; // The registered handler also records removal intent for the server.
          var copy = action(actions, 'Duplicate', function () { duplicate(variable, list, timers ? 't' : 'c', timers ? 20 : 100); });
          actions.insertBefore(copy, buttons[1]);
        });
      });
    }
    var refresh = vars.refresh;
    vars.refresh = function (initial) {
      if (calcEditor.parentNode !== root) placeForm(calcEditor, null);
      if (timerEditor.parentNode !== root) placeForm(timerEditor, null);
      refresh(initial);
      decorateRows();
      if (!calcEditor.hidden && selectedCalc) placeForm(calcEditor, selectedCalc);
      if (!timerEditor.hidden && selectedTimer) placeForm(timerEditor, selectedTimer);
      sync();
      checkNative();
    };
    if (vars.settings) { decorateRows(); sync(); }
  }
`;
