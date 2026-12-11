import { SLIDE_CHANGE_TIMES } from "../l3/options";

// The row edits one leaf in its stored representation. Shared slide decks require a slide-change
// choice before they accept a duration. A native duration is independent of that choice.
export const stageMotionEditor = `(function () {
  var nativeBase = 'props.dyn.plan_stage.';
  var sharedBase = 'props.dyn.show_as.';
  var choices = {
    transition: [['Funnel default', 'theme'], ['Fade', 'fade'], ['Slide across', 'across'], ['Leave upward', 'up']],
    picture_shape: [['Wide', 'wide'], ['Square', 'square'], ['None', 'none']],
    card: [['Plain', 'plain'], ['Outline', 'outline'], ['Filled', 'filled']]
  };
  var times = ${JSON.stringify(SLIDE_CHANGE_TIMES)};
  function display(view, value) {
    if (view.config.type === 'chips') {
      view.buttons.forEach(function (btn, i) { btn.setAttribute('aria-pressed', String(choices[view.config.field][i][1] === value)); });
    } else if (view.config.type === 'toggle') view.input.checked = !!value;
    else view.input.value = String(value);
  }
  function current(view) {
    if (view.config.type === 'chips') return view.pick;
    if (view.config.type === 'toggle') return view.input.checked;
    if (view.config.type === 'text') return view.input.value;
    return view.input.value.trim() === '' ? undefined : Number(view.input.value);
  }
  return {
    mount: function (slot, ctx) {
      var config = ctx.config;
      var view = slot.stageSetting = { config: config, buttons: [] };
      if (config.type === 'chips') {
        var group = document.createElement('div');
        group.className = 'lg-insp-chips';
        choices[config.field].forEach(function (pair) {
          var btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'btn btn-small';
          btn.setAttribute('data-insp-option', pair[0]); btn.textContent = pair[0];
          btn.addEventListener('click', function () {
            view.pick = pair[1]; display(view, view.pick); window.__LG_INSPECTOR__.onInput(ctx.controlId);
          });
          group.appendChild(btn); view.buttons.push(btn);
        });
        slot.appendChild(group);
      } else {
        var input = document.createElement('input');
        input.type = config.type === 'toggle' ? 'checkbox' : config.type;
        input.setAttribute('type', input.type);
        input.className = config.type === 'toggle' ? '' : 'form-input';
        input.setAttribute('aria-label', config.label);
        input.setAttribute('data-insp-input', '');
        if (config.type === 'toggle') input.setAttribute('role', 'switch');
        if (config.type === 'text') input.setAttribute('maxlength', '80');
        if (config.type === 'number') {
          input.setAttribute('step', 'any');
          input.setAttribute('min', config.field === 'duration_s' ? String(times[0]) : '0');
          input.setAttribute('max', config.field === 'duration_s' ? String(times[times.length-1]) : '30');
          input.setAttribute('title', config.field === 'duration_s' ? times.join(', ') + ' seconds' : '0, or 1–30 seconds');
        }
        slot.appendChild(input); view.input = input;
      }
    },
    populate: function (record, slot) {
      var view = slot.stageSetting, config = view.config;
      view.nativeValue = readPath(record, nativeBase + config.field);
      view.shared = readPath(record, 'props.dyn.show_as');
      var fallback = config.fallback;
      if (config.field === 'last_label' && window.__LG_INSPECTOR__.studio) {
        var state = window.__LG_INSPECTOR__.studio.state && window.__LG_INSPECTOR__.studio.state();
        var nodes = state && state.content && state.content.components;
        var button = Array.isArray(nodes) && nodes.find(function (n) { return n.type === 'ContinueButton'; });
        if (button && button.props && typeof button.props.label === 'string' && button.props.label) fallback = button.props.label;
      }
      var saved = view.nativeValue;
      if (saved === undefined && config.sharedField && view.shared) saved = view.shared[config.sharedField];
      view.loaded = saved === undefined || (config.field === 'last_label' && saved === '') ? fallback : saved;
      view.pick = view.loaded;
      display(view, view.loaded);
    },
    collect: function (scratch, slot) {
      var view = slot.stageSetting, config = view.config, picked = current(view);
      if (picked === view.loaded || picked === undefined) return;
      if (config.field === 'duration_s' && times.indexOf(picked) < 0) throw new Error('Choose a stage change time of ' + times.join(', ') + ' seconds.');
      if (config.field === 'autoplay_s' && !(picked === 0 || picked >= 1 && picked <= 30)) throw new Error('Use 0 or between 1 and 30 seconds per stage.');
      var useShared = view.nativeValue === undefined && config.sharedField && view.shared && view.shared.mode === 'slides'
        && config.field !== 'tap_tabs' && (config.field !== 'transition' || picked !== 'theme')
        && (config.field !== 'duration_s' || view.shared.transition !== undefined);
      var path = useShared ? sharedBase + config.sharedField : nativeBase + config.field;
      // An explicit empty override restores the section button while keeping an imported label intact.
      var clearLabel = config.field === 'last_label' && picked === '' &&
        (useShared || !view.shared || !view.shared.last_label);
      writePath(scratch, path, clearLabel ? undefined : picked);
    }
  };
}())`;
