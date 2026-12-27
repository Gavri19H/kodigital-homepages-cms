import { TIMER_DEFAULT_SECONDS } from "../../../../public/leadgen/dynamic/l4/shared/timing-plan";
import { L4_KEYS, type ContinueTiming } from "../../../../public/leadgen/dynamic/l4/shared/types";
import type { DynInspectorGroup } from "../slots";

const MIN_SECONDS = 0.5;
const MAX_SECONDS = 120;

function choice(value: "tap" | "last_answer" | ContinueTiming["mode"], label: string, help: string): string {
  return `<label class="lg-check"><input type="radio" name="l4-move-on" data-l4="move-on" value="${value}" aria-describedby="l4-help-${value}"${value === "tap" ? " checked" : ""}> ${label}</label>
    <p class="form-help" id="l4-help-${value}">${help}</p>`;
}

function html(): string {
  return `<div class="lg-inspector-field">
    <div role="radiogroup" aria-label="When to move on">
      ${choice("tap", "On tap (today)", "Waits for the visitor to tap Continue.")}
      ${choice("last_answer", "After the last answer (today's auto-continue)", "Moves on as soon as the visitor chooses their answer.")}
      ${choice("timer", "After a set time", "The wait starts when this screen opens.")}
      ${choice("visual", "When a visual finishes", "Moves on when the loading bar, ring or chart on this screen finishes.")}
      ${choice("slides", "When the slides finish", "Moves on after the last slide.")}
    </div>
    <div role="radiogroup" aria-label="When the visual finishes" data-l4-visual hidden>
      <label class="lg-check"><input type="radio" name="l4-visual-after" data-l4="visual-after" value="move" checked> Move on</label>
      <label class="lg-check"><input type="radio" name="l4-visual-after" data-l4="visual-after" value="unlock"> Unlock Continue</label>
      <p class="form-help">Unlock Continue keeps the Continue button greyed out until the visual finishes. The visitor then taps it to move on.</p>
    </div>
    <p class="form-help" role="status" data-l4-move-note hidden></p>
    <div data-l4-timer hidden>
      <label class="lg-check">Move on after <input type="number" class="form-input" style="width:6em" data-l4="move-seconds" min="${MIN_SECONDS}" max="${MAX_SECONDS}" step="0.1" value="${TIMER_DEFAULT_SECONDS}" aria-describedby="l4-move-seconds-error"> s</label>
      <p class="form-help" role="status" id="l4-move-seconds-error" hidden>Enter a time from ${MIN_SECONDS} to ${MAX_SECONDS} seconds. Times are rounded to one decimal place.</p>
      <label class="lg-check"><input type="checkbox" data-l4="move-fill" checked> The button fills while it waits; a tap skips the wait</label>
    </div>
  </div>`;
}

// X5: v2 = the full editor; the classic Studio keeps its bytes (slots.ts v2Script).
const scriptFor = (v2: boolean) => `(function () {
  // The question's Behavior buttons can be used before the section detail
  // arrives. Remember the click until the section group receives that detail.
  var behaviorChosen = false;
  if (typeof document !== 'undefined') {
    Array.prototype.forEach.call(document.querySelectorAll('[data-set-continue-mode]'), function (button) {
      button.addEventListener('click', function () { behaviorChosen = true; });
    });
  }

  function inRange(seconds) {
    return typeof seconds === 'number' && seconds >= ${MIN_SECONDS} && seconds <= ${MAX_SECONDS};
  }

  // The ES5 island reads the same stored shapes as the visitor's parseTiming.
  function storedTiming(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    var keys = Reflect.ownKeys(value);
    if (keys.indexOf('mode') < 0) return null;
    var mode = value.mode;
${v2 ? `    // C-20: the slides part's "Turn on Continue" is the same setting ({ mode: 'slides', after: 'unlock' }).
    if ((mode === 'visual' || mode === 'slides') && keys.length === 2 && value.after === 'unlock') return { mode: mode, after: 'unlock' };`
    : "    if (mode === 'visual' && keys.length === 2 && value.after === 'unlock') return { mode: mode, after: 'unlock' };"}
    if (mode === 'visual' || mode === 'slides') return keys.length === 1 ? { mode: mode } : null;
    if (mode !== 'timer' || keys.some(function (key) { return key !== 'mode' && key !== 'seconds' && key !== 'fill'; })) return null;
    var seconds = value.seconds;
    if (keys.indexOf('seconds') < 0 || !inRange(seconds) || Math.round(seconds * 10) / 10 !== seconds) return null;
    var fill = keys.indexOf('fill') < 0 ? true : value.fill;
    return typeof fill === 'boolean' ? { mode: mode, seconds: seconds, fill: fill } : null;
  }

  function bind(root) {
    var radios = Array.prototype.slice.call(root.querySelectorAll('[data-l4="move-on"]'));
    var timer = root.querySelector('[data-l4-timer]');
    var seconds = root.querySelector('[data-l4="move-seconds"]');
    var fill = root.querySelector('[data-l4="move-fill"]');
    var error = root.querySelector('#l4-move-seconds-error');
    var note = root.querySelector('[data-l4-move-note]');
    var visual = root.querySelector('[data-l4-visual]');
    var afters = Array.prototype.slice.call(root.querySelectorAll('[data-l4="visual-after"]'));
    var mode, lastSeconds, lastFill, lastAfter;
${v2 ? `    error.textContent = 'Enter ${MIN_SECONDS} to ${MAX_SECONDS} seconds.';
    // One short line for each reason of sectionAutoAdvanceEligibility.
    var refusals = {
      no_producers: 'Needs one single-choice question.',
      multiple_producers: 'Needs to be the only question on the screen.',
      multi_select: 'Needs a question with one answer.',
      not_click_to_answer: 'Needs a tap answer.',
      conditional_producer: 'Needs an always visible question.'
    };
` : ""}
    function select(value) {
      mode = value;
      radios.forEach(function (radio) { radio.checked = radio.value === value; });
      timer.hidden = value !== 'timer';
      visual.hidden = value !== 'visual';
    }
    function checkedAfter() {
      return afters.some(function (radio) { return radio.checked && radio.value === 'unlock'; }) ? 'unlock' : 'move';
    }
    function showError(invalid) {
      seconds.setAttribute('aria-invalid', String(invalid));
${v2 ? "      error.setAttribute('role', 'alert');\n" : ""}      error.hidden = !invalid;
    }
${v2 ? `    function showNote(text, refused) {
      note.setAttribute('role', refused ? 'alert' : 'status');
` : "    function showNote(text) {\n"}      note.textContent = text;
      note.hidden = !text;
    }
    function populate(section) {
      if (behaviorChosen) {
        delete section.continue_timing;
        behaviorChosen = false;
      }
      var timing = storedTiming(section.continue_timing);
      var timed = timing && timing.mode === 'timer';
      lastSeconds = timed ? timing.seconds : ${TIMER_DEFAULT_SECONDS};
      lastFill = timed ? timing.fill : true;
      seconds.value = String(lastSeconds);
      fill.checked = lastFill;
      lastAfter = timing && timing.after === 'unlock' ? 'unlock' : 'move';
      afters.forEach(function (radio) { radio.checked = radio.value === lastAfter; });
      select(timing ? timing.mode : section.continue_mode === 'auto_advance' ? 'last_answer' : 'tap');
      showError(false);
${v2 ? `      showNote(slidesUnlock(timing));
    }
    function slidesUnlock(timing) {
      return timing && timing.mode === 'slides' && timing.after === 'unlock'
        ? 'Continue turns on after the slides.' : '';
    }` : `      showNote('');
    }`}
    function collect(section) {
      if (behaviorChosen) { populate(section); return; }
      var checked = radios.filter(function (radio) { return radio.checked; })[0];
      if (!checked) return;
      var next = checked.value;
      // The studio also collects during saves and tab changes. Only a new
      // choice goes through the legacy writer, which always marks the form dirty.
      var changed = next !== mode;
      if (changed) {
        if (mode === 'timer') seconds.value = String(lastSeconds);
        select(next);
        showNote('');
        showError(false);
        if (next === 'last_answer') {
${v2 ? "          var before = section.continue_timing;\n" : ""}          setContinueMode('auto_advance');
          delete section.continue_timing;
          if (section.continue_mode === 'button') {
${v2 ? `            // Refused: the screen keeps what it had, also "Can be tapped" (REQUESTS 2954).
            if (before) section.continue_timing = before;
            var kept = storedTiming(before);
            select(kept ? kept.mode : 'tap');
            showNote(refusals[sectionAutoAdvanceEligibility().reason] || refusals.no_producers, true);
` : `            select('tap');
            var lock = document.querySelector('[data-continue-lock-note]');
            var reason = lock && lock.textContent.trim();
            showNote("This screen can't move on by itself after the last answer" + (reason ? ': ' + reason : '.'));
`}          }
          return;
        }
        setContinueMode('button');
        if (next === 'tap') delete section.continue_timing;
        else if (next === 'slides') section.continue_timing = { mode: next };
      }
      if (next === 'visual') {
        var after = checkedAfter();
        if (changed || after !== lastAfter) {
          lastAfter = after;
          section.continue_timing = after === 'unlock' ? { mode: 'visual', after: 'unlock' } : { mode: 'visual' };
        }
        return;
      }
      if (next !== 'timer') return;
      var raw = Number(seconds.value);
      var valid = inRange(raw);
      var duration = valid ? Math.round(raw * 10) / 10 : lastSeconds;
      showError(!valid);
      if (changed || duration !== lastSeconds || fill.checked !== lastFill) {
        if (!changed && section.continue_mode !== 'button') setContinueMode('button');
        lastSeconds = duration;
        lastFill = fill.checked;
        section.continue_timing = { mode: 'timer', seconds: duration, fill: lastFill };
      }
    }
    // Keep the draft editable on input (e.g. "7."), then display the saved tenth.
    seconds.addEventListener('change', function () {
      var value = Number(seconds.value);
      if (inRange(value)) seconds.value = String(Math.round(value * 10) / 10);
    });
    return { populate: populate, collect: collect };
  }
  function controls(root) {
    if (!root.l4TimingInspector) root.l4TimingInspector = bind(root);
    return root.l4TimingInspector;
  }
  window.__LG_STUDIO_DYN__.group('${L4_KEYS.timing}', {
    populate: function (section, root) { controls(root).populate(section); },
    collect: function (section, root) { controls(root).collect(section); }
  });
}());`;

export const groups: DynInspectorGroup[] = [{
  lane: "l4", key: L4_KEYS.timing, target: { kind: "section" },
  tab: "content", title: "When to move on", html, script: scriptFor(false), v2Script: scriptFor(true),
}];
