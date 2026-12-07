import { MOTION_ENTERS, MOTION_LOOPS, MOTION_STARTS } from "../../../../public/leadgen/dynamic/l5/motion-option";
import { MOTION_THEME_DEFAULTS } from "../../../../public/leadgen/dynamic/l5/theme-motion";
import type { DynInspectorGroup } from "../slots";
import { segmentedControl, segmentedStyles } from "./segmented-control";

const labels = {
  theme: `Follow theme (${MOTION_THEME_DEFAULTS.enter.replace("_", " ")})`, fade: "Fade", slide: "Slide", pop: "Pop", none: "None",
  show: "When the screen shows", delay: "After a delay", after_prev: "After the part before it", scroll: "When scrolled into view",
  pulse: "Pulse", shine: "Shine", float: "Float",
};

function options(values: readonly (keyof typeof labels)[]): string {
  return values.map(value => `<option value="${value}">${labels[value]}</option>`).join("");
}

export const motionInspectorGroup: DynInspectorGroup = {
  lane: "l5",
  key: "motion",
  target: { kind: "component", forTypes: "*" },
  tab: "motion",
  title: "Motion",
  html() {
    const loops = segmentedControl("lg-l5-motion-loop", "Loop", ["none", ...MOTION_LOOPS], labels, "none");
    return `${segmentedStyles}<div class="form-group">
      <label class="form-label" for="lg-l5-motion-enter">Enter</label>
      <select class="form-input" id="lg-l5-motion-enter">${options(MOTION_ENTERS)}</select>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-l5-motion-start">Starts</label>
      <select class="form-input" id="lg-l5-motion-start">${options(MOTION_STARTS)}</select>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-l5-motion-delay">Delay (seconds)</label>
      <input class="form-input" id="lg-l5-motion-delay" type="number" min="0" max="30" step="0.1" value="0" disabled>
    </div>
    <div data-l5-countup-slot></div>
    ${loops}`;
  },
  script: `
(function () {
  'use strict';
  var panel = document.querySelector('[data-dyn-group="motion"]');
  var loopSelector = 'input[name="lg-l5-motion-loop"]';

  function syncDelay(root) {
    root.querySelector('#lg-l5-motion-delay').disabled = root.querySelector('#lg-l5-motion-start').value === 'show';
  }

  if (panel) {
    var countUp = document.querySelector('[data-dyn-group="count_up"]');
    if (countUp) { panel.querySelector('[data-l5-countup-slot]').appendChild(countUp); }
    panel.querySelector('#lg-l5-motion-start').addEventListener('change', function () { syncDelay(panel); });
  }

  window.__LG_STUDIO_DYN__.group('motion', {
    populate: function (node, root) {
      var motion = (node.props && node.props.dyn && node.props.dyn.motion) || {};
      root.querySelector('#lg-l5-motion-enter').value = motion.enter || 'theme';
      root.querySelector('#lg-l5-motion-start').value = motion.start || 'show';
      root.querySelector('#lg-l5-motion-delay').value = motion.delay_s == null ? '0' : String(motion.delay_s);
      syncDelay(root);
      var radios = root.querySelectorAll(loopSelector);
      for (var i = 0; i < radios.length; i++) {
        radios[i].checked = radios[i].value === (motion.loop || 'none');
      }
    },
    collect: function (node, root) {
      var motion = {};
      var enter = root.querySelector('#lg-l5-motion-enter').value;
      if (enter !== 'theme') { motion.enter = enter; }
      var start = root.querySelector('#lg-l5-motion-start').value;
      if (start !== 'show') {
        motion.start = start;
        var delay = Number(root.querySelector('#lg-l5-motion-delay').value);
        if (delay !== 0) { motion.delay_s = delay; }
      }
      var radios = root.querySelectorAll(loopSelector);
      for (var i = 0; i < radios.length; i++) {
        if (radios[i].checked && radios[i].value !== 'none') { motion.loop = radios[i].value; }
      }
      if (Object.keys(motion).length) {
        node.props = node.props || {};
        node.props.dyn = node.props.dyn || {};
        node.props.dyn.motion = motion;
      } else if (node.props && node.props.dyn) {
        delete node.props.dyn.motion;
      }
    }
  });
}());`,
};
