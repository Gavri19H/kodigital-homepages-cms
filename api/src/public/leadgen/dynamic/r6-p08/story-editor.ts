// Embedded only in inspector v2. Gestures and progress each combine independent stored fields.
import { SLIDE_CHANGE_TIMES, SLIDE_START_TIMES } from "../l3/options";

export const storyEditorScript = `
  var inspector = window.__LG_INSPECTOR__;
  var seedPart = inspector.seedNewPart;
  // These compound controls have no scalar seed. Studio calls seedNewPart only when inserting
  // a part, so saved Story rows keep their original gestures, progress, and funnel transition.
  inspector.seedNewPart = function (type) {
    var props = seedPart(type);
    if (type === 'Story' && data.entries['part-story']) {
      props.visitor_can = ['tap_skip', 'swipe'];
      props.story_bars = true;
      var options = props.dyn || (props.dyn = {});
      options.show_as = Object.assign({ mode: 'slides', transition: 'fade', transition_s: 0.5 }, options.show_as);
    }
    return props;
  };
  var deck = 'props.dyn.show_as';
  var independentTime = 'props.dyn.story_settings.transition_s';
  var controls = {
    progress: ['Story bars at the top', 'Dots', 'Nothing'],
    gestures: ['Tap to skip ahead', 'Pause while touched', 'Swipe']
  };
  var times = { duration: ${JSON.stringify(SLIDE_CHANGE_TIMES)}, wait: ${JSON.stringify([0, ...SLIDE_START_TIMES])} };
  function toggles(record, mode) {
    if (mode === 'progress') {
      var nav = readPath(record, deck + '.nav');
      var bars = readPath(record, 'props.story_bars') === true;
      var dots = !nav || nav === 'dots';
      return [bars, dots, !bars && !dots];
    }
    var gestures = readPath(record, 'props.visitor_can');
    return [Array.isArray(gestures) && gestures.indexOf('tap_skip') !== -1,
      readPath(record, deck + '.pause_while_touched') === true,
      !Array.isArray(gestures) || gestures.indexOf('swipe') !== -1];
  }
  function setDeck(scratch, field, value) {
    if (value !== undefined && !readPath(scratch, deck)) writePath(scratch, deck, { mode: 'slides' });
    writePath(scratch, deck + '.' + field, value);
  }
  function paint(view, states) {
    view.buttons.forEach(function (button, i) { button.setAttribute('aria-pressed', String(states[i])); });
  }
  function seconds(record, mode) {
    var stored = mode === 'wait' ? readPath(record, deck + '.start_s') : readPath(record, deck + '.transition_s');
    if (stored === undefined && mode === 'duration') stored = readPath(record, independentTime);
    return stored === undefined ? (mode === 'wait' ? 0 : 0.5) : stored;
  }

  window.__LG_INSPECTOR__.widget('r6-p08-3', {
    mount: function (slot, ctx) {
      var mode = ctx.config.mode;
      var view = { mode: mode, buttons: [], config: ctx.config };
      slot.storyControl = view;
      if (times[mode]) {
        var select = document.createElement('select');
        select.setAttribute('data-insp-input', '');
        select.setAttribute('aria-label', slot.closest('[data-insp-control]').querySelector('.form-label').textContent);
        select.className = 'form-select';
        times[mode].forEach(function (seconds) {
          var option = document.createElement('option');
          option.value = String(seconds);
          option.textContent = seconds + ' s';
          select.appendChild(option);
        });
        slot.appendChild(select);
        view.input = select;
        return;
      }
      var labels = mode === 'single' ? Object.keys(ctx.config.options) : controls[mode];
      labels.forEach(function (label, i) {
        var button = document.createElement('button');
        button.setAttribute('type', 'button');
        button.setAttribute('data-insp-option', label);
        button.className = 'lg-insp-chip';
        button.textContent = label;
        button.addEventListener('click', function () {
          var states = view.buttons.map(function (item) { return item.getAttribute('aria-pressed') === 'true'; });
          if (mode === 'single') {
            if (states[i]) return;
            states = states.map(function (_, index) { return index === i; });
            if (view.own) { view.own.value = ''; view.reason.hidden = true; view.typed = undefined; }
          } else states[i] = !states[i];
          if (mode === 'progress') {
            if (i === 2) states = [false, false, true];
            else states[2] = !states[0] && !states[1];
          }
          paint(view, states);
          window.__LG_INSPECTOR__.onInput(ctx.controlId);
        });
        view.buttons.push(button);
        slot.appendChild(button);
      });
      var limits = ctx.config.pixels;
      if (!limits) return;
      var own = view.own = document.createElement('input');
      own.className = 'form-input';
      own.setAttribute('type', 'number');
      own.setAttribute('step', 'any');
      own.setAttribute('aria-label', 'Custom text size in pixels');
      own.setAttribute('placeholder', 'Custom px');
      var reason = view.reason = document.createElement('p');
      reason.className = 'form-help';
      reason.setAttribute('role', 'alert');
      reason.hidden = true;
      own.addEventListener('input', function (event) {
        event.stopPropagation();
        var good = own.value !== '' && Number(own.value) >= limits.min && Number(own.value) <= limits.max;
        reason.hidden = good || (own.value === '' && !(own.validity && own.validity.badInput));
        reason.textContent = reason.hidden ? '' : 'Enter ' + limits.min + ' to ' + limits.max + ' pixels. The size before stays until then.';
        view.typed = good ? Number(own.value) : undefined;
        paint(view, good ? view.buttons.map(function () { return false; }) : view.shown);
        window.__LG_INSPECTOR__.onInput(ctx.controlId);
      });
      slot.appendChild(own);
      slot.appendChild(reason);
    },
    populate: function (record, slot) {
      var view = slot.storyControl;
      if (view.input) {
        view.initial = seconds(record, view.mode);
        view.input.value = String(view.initial);
      } else if (view.mode === 'single') {
        var storedValue = readPath(record, view.config.path);
        var labels = Object.keys(view.config.options);
        view.initial = storedValue === undefined ? 0 : labels.findIndex(function (label) { return view.config.options[label] === storedValue; });
        view.shown = labels.map(function (_, i) { return i === view.initial; });
        paint(view, view.shown);
        if (view.own) {
          view.typed = undefined;
          view.stored = storedValue;
          view.reason.hidden = true;
          view.own.value = typeof storedValue === 'number' ? String(storedValue) : '';
        }
      } else {
        view.initial = toggles(record, view.mode);
        paint(view, view.initial);
      }
    },
    collect: function (scratch, slot) {
      var view = slot.storyControl;
      if (view.input) {
        var value = Number(view.input.value);
        if (value === view.initial || times[view.mode].indexOf(value) === -1) return;
        if (view.mode === 'wait') setDeck(scratch, 'start_s', value || undefined);
        else if (readPath(scratch, deck + '.transition_s') !== undefined ||
          (readPath(scratch, deck + '.transition') && readPath(scratch, independentTime) === undefined)) {
          setDeck(scratch, 'transition_s', value);
        } else writePath(scratch, independentTime, value);
        return;
      }
      var selected = view.buttons.map(function (item) { return item.getAttribute('aria-pressed') === 'true'; });
      if (view.mode === 'single') {
        if (view.typed !== undefined) {
          if (view.typed !== view.stored) writePath(scratch, view.config.path, view.typed);
          return;
        }
        var at = selected.indexOf(true);
        if (at === -1 || at === view.initial) return;
        var config = view.config;
        var value = config.options[Object.keys(config.options)[at]];
        if (config.path === deck + '.transition') setDeck(scratch, 'transition', value === null ? undefined : value);
        else writePath(scratch, config.path, value);
        if (value === null) config.clears.forEach(function (key) { writePath(scratch, key, undefined); });
        return;
      }
      var changed = function (i) { return selected[i] !== view.initial[i]; };
      if (view.mode === 'progress') {
        if (changed(0)) writePath(scratch, 'props.story_bars', selected[0]);
        if (changed(1)) setDeck(scratch, 'nav', selected[1] ? 'dots' : 'swipe');
        return;
      }
      if (changed(0) || changed(2)) {
        var gestures = [];
        if (selected[0]) gestures.push('tap_skip');
        if (selected[2]) gestures.push('swipe');
        writePath(scratch, 'props.visitor_can', gestures);
      }
      if (changed(1)) setDeck(scratch, 'pause_while_touched', selected[1] || undefined);
    }
  });`;
