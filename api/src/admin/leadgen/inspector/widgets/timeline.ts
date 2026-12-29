import { escapeHtml } from "../../../templates/layout";
import { registerInspectorWidget } from "../adapter";
import type { ValueMapEntry } from "../types";

export const WIDGET_ID = "timeline";

export const MOTION_ABSENT_OPTION = {
  appear: "Funnel default",
  starts: "With the section timing",
  attention: "No",
} as const;

export const MOTION_VALUE_MAP: Record<keyof typeof MOTION_ABSENT_OPTION, readonly ValueMapEntry[]> = {
  // The part's "fade_up" starts at translateY(16px). "fade" changes only opacity (l5/client/motion.ts:26–29).
  appear: [
    { option: "None", stored: "none" },
    { option: "Fade up", stored: "fade_up" },
    { option: "Fade down", stored: "fade_down" },
    { option: "Slide in", stored: "slide" },
    { option: "Pop", stored: "pop" },
  ],
  // A positive wait with section timing uses start "delay" (l5/motion-option.ts:27).
  starts: [
    { option: "When the part above finishes", stored: "after_prev" },
    { option: "When scrolled into view", stored: "scroll" },
  ],
  attention: [
    { option: "Pulse", stored: "pulse" },
    { option: "Shine", stored: "shine" },
    { option: "Float", stored: "float" },
  ],
};

// X1 (review B2): the part Animation rows. The widget's own row is "How it appears" (std() binds the first motion row of
// every part entry, and every bound entry opens its Animation tab with it); "Starts", "Extra wait before it starts" and
// "Keeps drawing attention" are its covered rows (the engine presses their chips and reports the edit to this widget).
// These read and write today's stored part motion, props.dyn.motion { enter, start, delay_s, loop, pulse_s }
// (public/leadgen/dynamic/l5/motion-option.ts); the existing l5 motion code draws it on the canvas, in Play and for
// visitors. Absent = today: an absent field shows its absent option pressed (Funnel default, With the section timing,
// 0 s, No) and picking that option removes the field again. A positive wait with section timing is start "delay"
// (motion-option.ts accepts delay_s only with delay / after_prev / scroll).
const APPEAR_LABEL = "How it appears";
const APPEAR_OPTIONS = [MOTION_ABSENT_OPTION.appear, ...MOTION_VALUE_MAP.appear.map(entry => entry.option)];
const ROWS = { starts: "starts", wait: "extra-wait-before-it-starts", attention: "keeps-drawing-attention", period: "pulse-period" } as const;

/** C-31: the motion a NEW part of an entry starts with — its catalogue defaults, where they differ from the absent
 *  (today) meaning. Existing parts are never changed. Undefined = the defaults are today's behaviour. */
export function timelineSeed(controls: readonly { id: string; drawn?: unknown }[]): Record<string, unknown> | undefined {
  const drawn = (suffix: string) => controls.find(control => control.id.slice(control.id.lastIndexOf("/") + 1) === suffix)?.drawn;
  const stored = (group: keyof typeof MOTION_ABSENT_OPTION, value: unknown) =>
    MOTION_VALUE_MAP[group].find(entry => entry.option === value)?.stored as string | undefined;
  const motion: Record<string, unknown> = {};
  const enter = stored("appear", drawn("how-it-appears"));
  if (enter) motion.enter = enter;
  const start = stored("starts", drawn(ROWS.starts));
  const wait = Number(drawn(ROWS.wait) ?? 0);
  if (start) motion.start = start;
  if (Number.isFinite(wait) && wait > 0 && wait <= 30) {
    if (!start) motion.start = "delay";
    motion.delay_s = wait;
  }
  const loop = stored("attention", drawn(ROWS.attention));
  if (loop) motion.loop = loop;
  return Object.keys(motion).length ? motion : undefined;
}

function html(): string {
  const buttons = APPEAR_OPTIONS.map(option => {
    const text = escapeHtml(option);
    return `<button type="button" data-insp-option="${text}" aria-label="${text}" aria-pressed="${option === MOTION_ABSENT_OPTION.appear}">${text}</button>`;
  }).join("");
  return `<div class="studio-segmented lg-insp-chips" role="group" aria-label="${APPEAR_LABEL}" data-timeline-appear>${buttons}</div>`;
}

function table(group: keyof typeof MOTION_ABSENT_OPTION): Record<string, string | null> {
  return Object.fromEntries([[MOTION_ABSENT_OPTION[group], null], ...MOTION_VALUE_MAP[group].map(entry => [entry.option, entry.stored])]);
}

const script = `
  var TL_ID = ${JSON.stringify(WIDGET_ID)};
  var TL_APPEAR = ${JSON.stringify(table("appear"))};
  var TL_STARTS = ${JSON.stringify(table("starts"))};
  var TL_ATTENTION = ${JSON.stringify(table("attention"))};
  var TL_ROWS = ${JSON.stringify(ROWS)};
  var TL_SECTION = ${JSON.stringify(MOTION_ABSENT_OPTION.starts)};
  function tlMotion(record) {
    var dyn = record && record.props && record.props.dyn;
    var motion = dyn && Object.prototype.hasOwnProperty.call(dyn, 'motion') ? dyn.motion : undefined;
    return motion && typeof motion === 'object' && !Array.isArray(motion) ? motion : undefined;
  }
  // The caption of a stored value; an unknown stored value has none (no chip pressed, the value is kept).
  function tlCaption(choices, value) {
    var found;
    Object.keys(choices).forEach(function (caption) {
      if (choices[caption] === (value === undefined ? null : value)) found = caption;
    });
    return found;
  }
  function tlRow(ctx, name) {
    var covered = ctx.covered || {};
    var found = null;
    Object.keys(covered).forEach(function (id) {
      if (id.slice(id.lastIndexOf('/') + 1) === TL_ROWS[name]) found = covered[id];
    });
    return found;
  }
  function tlPressed(el) {
    if (el && el.tagName === 'SELECT') return el.value || undefined;
    var on = el && el.querySelector('[data-insp-option][aria-pressed="true"]');
    return on ? on.getAttribute('data-insp-option') : undefined;
  }
  function tlRead(slot, ctx) {
    var starts = tlRow(ctx, 'starts'), wait = tlRow(ctx, 'wait'), attention = tlRow(ctx, 'attention');
    var input = wait && wait.querySelector('[data-insp-input]');
    var period = tlRow(ctx, 'period');
    var seconds = period && period.querySelector('[data-insp-input]');
    return { appear: tlPressed(slot), period: seconds ? seconds.value : undefined, starts: tlPressed(starts), wait: input ? input.value : undefined, attention: tlPressed(attention) };
  }
  // Timing edits the selected row with the same populate/collect pair as Animation.
  // Keep these controls outside the section's own bindings.
  var tlWidget = {
    mount: function (slot, ctx) {
      slot.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-insp-option]');
        if (!button || button.disabled || populating || button.getAttribute('aria-pressed') === 'true') return;
        press(slot, button.getAttribute('data-insp-option'));
        onInput(ctx.controlId);
      });
    },
    populate: function (record, slot, ctx) {
      var motion = tlMotion(record) || {};
      var start = motion.start;
      // A stored "theme" is the funnel default (motion-option.ts default).
      press(slot, tlCaption(TL_APPEAR, motion.enter === 'theme' ? undefined : motion.enter));
      var starts = tlRow(ctx, 'starts'), wait = tlRow(ctx, 'wait'), attention = tlRow(ctx, 'attention');
      // Section timing with a wait is stored as start "delay"; "show" is the section timing itself.
      if (starts) {
        var caption = start === 'show' || start === 'delay' ? TL_SECTION : tlCaption(TL_STARTS, start);
        if (starts.tagName === 'SELECT') starts.value = caption;
        else press(starts, caption);
      }
      var input = wait && wait.querySelector('[data-insp-input]');
      if (input) input.value = typeof motion.delay_s === 'number' ? String(motion.delay_s) : '0';
      if (attention) press(attention, tlCaption(TL_ATTENTION, motion.loop));
      var period = tlRow(ctx, 'period');
      if (period) {
        var seconds = period.querySelector('[data-insp-input]');
        seconds.min = '0.5'; seconds.max = '30'; seconds.step = '0.1';
        seconds.value = typeof motion.pulse_s === 'number' ? String(motion.pulse_s) : '';
        function syncPeriod() { period.hidden = tlPressed(attention) !== 'Pulse'; }
        syncPeriod();
        if (!period.tlBound) {
          period.tlBound = true;
          attention.addEventListener('click', function () { Promise.resolve().then(syncPeriod); });
        }
      }
      slot.tlShown = tlRead(slot, ctx);
    },
    collect: function (scratch, slot, ctx) {
      var shown = slot.tlShown;
      if (!shown) return;
      var now = tlRead(slot, ctx);
      var before = tlMotion(scratch);
      var motion = before ? cloneRecord(before) : {};
      function set(key, value) {
        if (value === null || value === undefined) delete motion[key];
        else motion[key] = value;
      }
      if (now.appear !== undefined && now.appear !== shown.appear) set('enter', TL_APPEAR[now.appear]);
      if (now.attention !== undefined && now.attention !== shown.attention) set('loop', TL_ATTENTION[now.attention]);
      if (motion.loop === 'pulse' && now.period !== undefined && now.period !== shown.period) {
        var seconds = Number(now.period);
        if (now.period !== '' && (!isFinite(seconds) || seconds < 0.5 || seconds > 30)) {
          throw new Error('Enter a pulse period from 0.5 to 30 seconds.');
        }
        set('pulse_s', now.period === '' ? undefined : seconds);
      }
      if (now.attention !== shown.attention && motion.loop !== 'pulse') delete motion.pulse_s;
      var waitChanged = now.wait !== undefined && now.wait !== shown.wait && now.wait.trim() !== '' && isFinite(Number(now.wait));
      var startsChanged = now.starts !== undefined && now.starts !== shown.starts;
      if (waitChanged || startsChanged) {
        var delay = waitChanged ? Number(now.wait) : typeof motion.delay_s === 'number' ? motion.delay_s : 0;
        var caption = now.starts;
        if (caption === undefined) {
          // An unknown stored start stays; only the wait changes.
          set('delay_s', delay === 0 ? undefined : delay);
        } else {
          var start = caption === TL_SECTION ? (delay !== 0 ? 'delay' : null) : TL_STARTS[caption];
          set('start', start);
          set('delay_s', start === null || delay === 0 ? undefined : delay);
        }
      }
      if (JSON.stringify(motion) === JSON.stringify(before || {})) return;
      writePath(scratch, 'props.dyn.motion', Object.keys(motion).length ? motion : undefined);
    }
  };
  widget(TL_ID, tlWidget);
  // The four starts of the section's Timing, for every part: what a visitor gets is what stands here.
  var TL_CHOICES = [['show', 'With screen'], ['after_prev', 'After previous'], ['delay', 'At time'], ['scroll', 'On scroll']];
  window.__LG_INSPECTOR__.partTiming = function (node, host, changed, immediate) {
    var motion = tlMotion(node) || {};
    var time = typeof motion.delay_s === 'number' ? motion.delay_s : 0;
    // With the screen and a wait is played as a time after the screen, so it reads so.
    var start = ['after_prev', 'delay', 'scroll'].indexOf(motion.start) >= 0 ? motion.start : time > 0 ? 'delay' : 'show';
    if (host.dataset.follows === 'true' && (!motion.start || motion.start === 'show')) start = 'after_prev';
    var starts = document.createElement('select');
    starts.setAttribute('aria-label', 'Starts');
    starts.className = 'form-select';
    starts.setAttribute('data-timing-starts', '');
    TL_CHOICES.forEach(function (choice) {
      var option = starts.appendChild(document.createElement('option'));
      option.value = choice[0];
      option.textContent = choice[1];
    });
    starts.value = start;
    var wait = document.createElement('div');
    wait.setAttribute('data-timing-wait', '');
    var label = wait.appendChild(document.createElement('label'));
    var seconds = document.createElement('input');
    seconds.type = 'number';
    seconds.min = '0';
    seconds.max = '30';
    seconds.step = 'any';
    seconds.setAttribute('data-insp-input', '');
    seconds.value = String(time);
    label.htmlFor = seconds.id = 'lg-part-start-wait';
    wait.appendChild(seconds);
    wait.appendChild(document.createElement('span')).textContent = 's';
    function show() {
      if (starts.value !== start) starts.value = start;
      if (choices) Array.from(choices.children).forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.dataset.startValue === start));
      });
      label.textContent = start === 'delay' ? 'At' : 'Wait';
    }
    // box: the one the person touched. The other can change with it.
    function store(box) {
      var next = Object.assign({}, tlMotion(node));
      if (start === 'show') delete next.start; else next.start = start;
      if (time === 0) delete next.delay_s; else next.delay_s = time;
      show();
      if (JSON.stringify(next) === JSON.stringify(tlMotion(node) || {})) return;
      writePath(node, 'props.dyn.motion', Object.keys(next).length ? next : undefined);
      changed(box);
    }
    starts.addEventListener('change', function () {
      start = starts.value;
      if (start === 'show') { time = 0; seconds.value = '0'; }
      store('starts');
    });
    function typed(done) {
      var value = seconds.value.trim() === '' ? NaN : Number(seconds.value);
      if (done) {
        // No number: the last one stays. The page plays 0 to 30 seconds.
        value = isFinite(value) ? Math.max(0, Math.min(30, Math.round(value * 1000) / 1000)) : time;
        if (seconds.value !== String(value)) seconds.value = String(value);
      } else if (!(value >= 0 && value <= 30)) return;
      if (value === time) return;
      time = value;
      if (start === 'show' && time > 0) start = 'delay';
      store('wait');
    }
    if (immediate) seconds.addEventListener('input', function () { typed(false); });
    seconds.addEventListener('beforeinput', function (event) {
      if (event.data !== ',') return;
      event.preventDefault();
      document.execCommand('insertText', false, '.');
    });
    seconds.addEventListener('change', function () { typed(true); });
    host.appendChild(starts);
    var choices = document.createElement('div');
    choices.setAttribute('data-start-bar', '');
    TL_CHOICES.forEach(function (choice) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = choice[1];
      button.dataset.startValue = choice[0];
      button.addEventListener('click', function () {
        starts.value = choice[0];
        starts.dispatchEvent(new Event('change', {bubbles:true}));
      });
      choices.appendChild(button);
    });
    host.appendChild(choices);
    host.appendChild(wait);
    show();
  };
`;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "4",
  owns: ["props.dyn.motion"],
  source: { kind: "script", html, script },
});
