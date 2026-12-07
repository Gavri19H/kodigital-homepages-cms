import type { ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import { MOTION_THEME_DEFAULTS, MOTION_THEME_OPTIONS } from "../../../../public/leadgen/dynamic/l5/theme-motion";
import { STUDIO_COLOR, STUDIO_GEOMETRY } from "../../studio-tokens";
import type { DynThemeTab } from "../slots";
import { segmentedControl, segmentedStyles } from "./segmented-control";

const radioGroups = [
  ["speed", "Speed"], ["enter", "Things enter by"], ["screen", "Screen change"], ["selected", "Selected answer"],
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
      const current = name === "selected" ? selectedAnswer
        : options.find(option => option === motion[name]) ?? MOTION_THEME_DEFAULTS[name];
      return segmentedControl(name, legend, options, optionLabels, current);
    });
    return `${segmentedStyles}${switchStyles}<div data-l5-button-selected="${buttonSelected}">
      ${groups.join("\n")}
      <p>In Shapes, Filled is Wash and Tick is Mark.</p>
      <label class="lg-l5-switch"><input type="checkbox" name="reduce"${reduce ? " checked" : ""}> Respect "reduce motion" on phones</label>
      <p data-l5-error role="alert" hidden></p>
    </div>`;
  },
  script: `
(function () {
  'use strict';

  function readMotionSettings(form) {
    var settings = JSON.parse(form.getAttribute('data-dyn-values') || '{}');
    var fields = form.querySelectorAll('input[name], select[name], textarea[name]');
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var name = field.getAttribute('name');
      var type = field.getAttribute('type');
      if (!name || field.disabled || (type === 'radio' && !field.checked)) { continue; }
      if (type === 'checkbox') { settings[name] = field.checked; }
      else if (type === 'number' || type === 'range') { settings[name] = field.value === '' ? null : Number(field.value); }
      else if (field.multiple && field.options) {
        settings[name] = Array.prototype.filter.call(field.options, function (option) { return option.selected; })
          .map(function (option) { return option.value; });
      } else { settings[name] = field.value; }
    }
    return settings;
  }

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form || form.tagName !== 'FORM' || form.getAttribute('data-tm-dyn') !== 'motion') { return; }
    var settings = readMotionSettings(form);
    var wanted = settings.selected === 'tick' ? 'mark' : 'wash';
    var stored = form.querySelector('[data-l5-button-selected]').getAttribute('data-l5-button-selected');
    if (wanted === stored) { return; }

    event.preventDefault();
    event.stopPropagation();
    var error = form.querySelector('[data-l5-error]');
    error.hidden = true;
    function showError(message) {
      error.textContent = message || 'Could not save motion settings.';
      error.hidden = false;
    }
    fetch('/api/admin/leadgen/themes/' + encodeURIComponent(form.getAttribute('data-theme-id')), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dyn: { motion: settings }, button_style: { selected: wanted } })
    }).then(function (res) {
      if (res.ok) { window.location.reload(); return; }
      return res.json().then(function (data) { showError(data && data.error); });
    }).catch(function () { showError(); });
  }, true);
}());
`,
};
