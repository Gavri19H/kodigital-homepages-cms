import type { ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import {
  MOTION_ENTER_FROM, MOTION_SCREEN_FROM, MOTION_SPEED_MS, MOTION_THEME_DEFAULTS, MOTION_THEME_OPTIONS, motionThemeCssVars,
} from "../../../../public/leadgen/dynamic/l5/theme-motion";
import { STUDIO_COLOR, STUDIO_GEOMETRY } from "../../studio-tokens";
import type { DynThemeTab } from "../slots";
import { segmentedControl, segmentedStyles } from "./segmented-control";

const radioGroups = [
  ["speed", "Speed"], ["enter", "Things enter by"], ["screen", "Screen change"],
] as const;

const optionLabels = {
  calm: "Calm", normal: "Normal", quick: "Quick",
  fade_up: "Fade up", slide: "Slide", pop: "Pop", none: "None", fade: "Fade",
  filled: "Filled", outline: "Outline", tick: "Tick",
};

const toggle = STUDIO_GEOMETRY.toggle;
const switchStyles = `<style>
.lg-l5-switch{display:inline-flex;align-items:center;gap:8px;margin-bottom:12px;cursor:pointer}
.lg-l5-switch input{appearance:none;position:relative;flex:none;width:${toggle.trackWidth}px;height:${toggle.trackHeight}px;border:0;border-radius:20px;margin:0;background:${toggle.off};cursor:pointer}
.lg-l5-switch input::before{content:"";position:absolute;top:2px;left:2px;width:${toggle.knob}px;height:${toggle.knob}px;border-radius:50%;background:${STUDIO_COLOR.white}}
.lg-l5-switch input:checked{background:${toggle.on}}
.lg-l5-switch input:checked::before{transform:translateX(${toggle.trackWidth - toggle.trackHeight}px)}
.lg-l5-switch input:focus-visible{outline:2px solid ${STUDIO_COLOR.navy};outline-offset:2px}
@media (forced-colors:active){.lg-l5-switch input{appearance:auto}.lg-l5-switch input::before{content:none}}
</style>`;

export const motionThemeTab: DynThemeTab = {
  lane: "l5",
  key: "motion",
  label: "Motion",
  render(theme: ThemeRecord & ThemeRecordDyn) {
    const motion = theme.dyn?.motion ?? {};
    const buttonSelected = theme.button_style?.selected === "mark" ? "mark" : "wash";
    const selectedAnswer = buttonSelected === "mark" ? "tick" : motion.selected === "outline" ? "outline" : "filled";
    const reduce = typeof motion.reduce === "boolean" ? motion.reduce : MOTION_THEME_DEFAULTS.reduce;
    const groups = radioGroups.map(([name, legend]) => {
      const options = MOTION_THEME_OPTIONS[name];
      const current = options.find(option => option === motion[name]) ?? MOTION_THEME_DEFAULTS[name];
      return segmentedControl(name, legend, options, optionLabels, current);
    });
    return `${segmentedStyles}${switchStyles}<div data-l5-button-selected="${buttonSelected}">
      ${groups.join("\n")}
      <label class="lg-l5-switch"><input type="checkbox" name="reduce"${reduce ? " checked" : ""}> Respect "reduce motion" on phones</label>
      <div><button type="button" class="btn btn-secondary" data-l5-replay>▶ Replay on the sample</button></div>
      ${segmentedControl("selected", "Selected answer", MOTION_THEME_OPTIONS.selected, optionLabels, selectedAnswer)}
      <p>In Shapes, Filled is Wash and Tick is Mark.</p>
      <p data-l5-error role="alert" hidden></p>
    </div>`;
  },
  script: `
(function () {
  'use strict';

  var form = document.querySelector('form[data-tm-dyn="motion"]');
  if (!form) { return; }
  var style = form.querySelector('[data-l5-button-selected]');
  var tick = form.querySelector('input[name="selected"][value="tick"]');
  var error = form.querySelector('[data-l5-error]');
  var playing = [];

  function replayMotion() {
    playing.forEach(function (animation) { animation.cancel(); });
    playing = [];
    var frame = document.querySelector('.tm-canvas-frame');
    var doc = frame && frame.contentDocument;
    var screen = doc && doc.querySelector('[data-lg-section]');
    if (!screen || !screen.animate) { return; }
    if (form.querySelector('[name="reduce"]').checked && window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }

    var choices = {};
    var radios = form.querySelectorAll('input[type="radio"]');
    for (var i = 0; i < radios.length; i++) {
      if (radios[i].checked) { choices[radios[i].getAttribute('name')] = radios[i].value; }
    }
    var timing = { duration: ${JSON.stringify(MOTION_SPEED_MS)}[choices.speed],
      easing: ${JSON.stringify(motionThemeCssVars({})["--lg-dyn-motion-ease"])} };
    function play(element, from) {
      playing.push(element.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], timing));
    }
    if (choices.screen !== 'none') { play(screen, ${JSON.stringify(MOTION_SCREEN_FROM)}[choices.screen]); }
    if (choices.enter !== 'none') {
      var from = ${JSON.stringify(MOTION_ENTER_FROM)}[choices.enter];
      var parts = screen.querySelectorAll('[data-component-type]');
      for (var p = 0; p < parts.length; p++) { play(parts[p], from); }
    }
  }
  form.querySelector('[data-l5-replay]').addEventListener('click', replayMotion);
  if (window.__LG_INSPECTOR__ && window.__LG_INSPECTOR__.action) {
    window.__LG_INSPECTOR__.action('replay-motion', replayMotion);
  }

  function changedStyle(isTick) {
    var wanted = isTick ? 'mark' : 'wash';
    return wanted === style.getAttribute('data-l5-button-selected') ? null : wanted;
  }
  form.tmExtraPatch = function (settings, changes) {
    if (!changes.selected) { return {}; }
    var selected = changedStyle(settings.selected === 'tick');
    return selected ? { button_style: { selected: selected } } : {};
  };

  document.addEventListener('submit', function (event) {
    if (event.target !== form) { return; }
    // A Shapes save can update the selected radio in place between Motion saves.
    var stored = JSON.parse(form.getAttribute('data-dyn-values') || '{}');
    form.tmInitialValues.selected = style.getAttribute('data-l5-button-selected') === 'mark' ? 'tick'
      : stored.selected === 'outline' ? 'outline' : 'filled';
    error.hidden = true;
    if (!changedStyle(tick.checked)) { return; }
    event.preventDefault();
    event.stopPropagation();
    form.tmSaveSettings(function (message) {
      error.textContent = message;
      error.hidden = false;
    });
  }, true);
}());
`,
};
