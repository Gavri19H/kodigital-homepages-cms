import { L3_CONTAINER_TYPES, L3_STICK_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import type { DynInspectorGroup } from "../slots";

function checkbox(key: string, label: string): string {
  return `<label class="lg-check lg-inspector-field"><input type="checkbox" id="lg-l3-${key}"> ${label}</label>`;
}

const showAs: DynInspectorGroup = {
  lane: "l3", key: "show_as", target: { kind: "component", forTypes: L3_CONTAINER_TYPES },
  tab: "content", title: "Show as",
  html: () => `<div role="radiogroup" aria-label="Show as" class="studio-toolbar">
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="list" checked> List</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="slides"> Slides</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="collapsible"> Collapsible</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="over_picture"> Over picture</label>
    <label class="lg-check"><input type="radio" name="lg-l3-show-as" value="ranked"> Ranked list</label>
  </div>
  <div data-ranked-settings hidden>${checkbox("colour_by_position", "Colour by position")}
    <p class="form-help">Text inside each item can pick Position in ranked list and Items shown in ranked list (group Ranked list). Items shown in ranked list also works anywhere else on the same screen. Colour by position paints each item's highlighted words and picked values in the theme's visual colour for its place.</p></div>
  <div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-pull">Pull up over the part above</label>
    <select class="form-input" id="lg-l3-pull"><option value="">None</option><option value="sm">Small</option>
      <option value="md">Medium</option><option value="lg">Large</option></select>
  </div>
  <div data-slide-settings hidden>
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-nav">Move between slides with</label>
      <select id="lg-l3-nav" class="form-input">
        <option value="tabs">Tabs</option><option value="dots" selected>Dots</option>
        <option value="arrows">Arrows</option><option value="swipe">Swipe only</option>
      </select>
    </div>
    <div data-tab-labels></div>
    ${checkbox("peek", "Next slide peeks in")}
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-autoplay_s">Auto-play (seconds, 0 = off)</label>
      <input class="form-input" id="lg-l3-autoplay_s" type="number" min="0" max="30" step="any" value="0">
    </div>
    ${checkbox("continue_through", "Continue goes through the slides first")}
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-last_label">Continue label on the last slide</label>
      <input class="form-input" id="lg-l3-last_label" type="text" maxlength="80" list="lg-l3-last-labels" placeholder="Use button label">
      <datalist id="lg-l3-last-labels"><option value="Get Started"></option><option value="Continue"></option><option value="Finish"></option></datalist>
    </div>
  </div>
  <div data-collapsible-settings hidden>
    ${checkbox("first_open", "First item starts open")}
    ${checkbox("single_open", "Only one open at a time")}
  </div>`,
  script: `
    var slideFlags = ['peek', 'continue_through'];
    var foldFlags = ['first_open', 'single_open'];
    var maxLabels = 12;

    function field(root, key) { return root.querySelector('#lg-l3-' + key); }
    function savedShowAs(node) { return (node.props && node.props.dyn && node.props.dyn.show_as) || {}; }
    function showFields(node, root, mode, saved, populate) {
      root.querySelector('[data-slide-settings]').hidden = mode !== 'slides';
      root.querySelector('[data-collapsible-settings]').hidden = mode !== 'collapsible';
      root.querySelector('[data-ranked-settings]').hidden = mode !== 'ranked';
      var box = root.querySelector('[data-tab-labels]');
      var tabs = mode === 'slides' && field(root, 'nav').value === 'tabs';
      var count = tabs && node.children ? node.children.length : 0;
      var i;
      if (box.children.length !== count) {
        box.textContent = '';
        for (i = 0; i < count; i++) {
          var label = document.createElement('label');
          label.className = 'form-label lg-inspector-field';
          label.textContent = 'Tab ' + (i + 1) + ' label';
          var input = document.createElement('input');
          input.className = 'form-input';
          input.setAttribute('type', 'text');
          input.setAttribute('maxlength', '40');
          input.setAttribute('placeholder', String(i + 1));
          if (i >= maxLabels) {
            input.setAttribute('readonly', '');
            input.setAttribute('title', 'Tabs after the first 12 use their slide number.');
          }
          label.appendChild(input);
          box.appendChild(label);
        }
        populate = true;
      }
      if (populate) {
        var inputs = box.querySelectorAll('input');
        var labels = saved.labels || [];
        for (i = 0; i < inputs.length; i++) {
          var text = i < maxLabels ? (labels[i] || '') : String(i + 1);
          if (inputs[i].value !== text) { inputs[i].value = text; }
        }
      }
    }

    window.__LG_STUDIO_DYN__.group('show_as', {
      populate: function (node, root) {
        var saved = savedShowAs(node);
        var dyn = (node.props && node.props.dyn) || {};
        var mode = dyn.over_picture ? 'over_picture' : (dyn.limit && dyn.limit.ranked ? 'ranked' : (saved.mode || 'list'));
        field(root, 'colour_by_position').checked = !!(dyn.limit && dyn.limit.colour_by_position);
        field(root, 'pull').value = dyn.pull_up ? dyn.pull_up.step : '';
        field(root, 'last_label').value = saved.last_label || '';
        var radios = root.querySelectorAll('input[type="radio"]');
        for (var i = 0; i < radios.length; i++) { radios[i].checked = radios[i].value === mode; }
        field(root, 'nav').value = saved.nav || 'dots';
        field(root, 'autoplay_s').value = String(saved.autoplay_s == null ? 0 : saved.autoplay_s);
        slideFlags.concat(foldFlags).forEach(function (key) { field(root, key).checked = saved[key] === true; });
        showFields(node, root, mode, saved, true);
      },
      collect: function (node, root) {
        var radios = root.querySelectorAll('input[type="radio"]');
        var mode = 'list';
        var i;
        for (i = 0; i < radios.length; i++) { if (radios[i].checked) { mode = radios[i].value; } }
        var saved = savedShowAs(node);
        showFields(node, root, mode, saved, false);
        var pull = field(root, 'pull').value;
        var dyn = node.props && node.props.dyn;
        if (!dyn && mode === 'list' && !pull) return;
        node.props = node.props || {};
        dyn = node.props.dyn = dyn || {};
        if (pull) dyn.pull_up = { step: pull };
        else delete dyn.pull_up;
        if (mode === 'ranked') {
          dyn.limit = dyn.limit || {};
          dyn.limit.ranked = true;
          if (field(root, 'colour_by_position').checked) dyn.limit.colour_by_position = true;
          else delete dyn.limit.colour_by_position;
        } else if (dyn.limit && dyn.limit.ranked) {
          delete dyn.limit.ranked;
          delete dyn.limit.colour_by_position;
          if (!Object.keys(dyn.limit).length) delete dyn.limit;
        }
        if (mode === 'over_picture') dyn.over_picture = { picture: 'first' };
        else delete dyn.over_picture;
        if (mode === 'list' || mode === 'ranked' || mode === 'over_picture') {
          delete dyn.show_as;
          return;
        }
        var value = saved.mode === mode ? saved : { mode: mode };
        function store(key, current, fallback) {
          if (current !== fallback || value[key] !== undefined) { value[key] = current; }
        }
        var flags = mode === 'slides' ? slideFlags : foldFlags;
        flags.forEach(function (key) { store(key, field(root, key).checked, false); });
        if (mode === 'slides') {
          var lastLabel = field(root, 'last_label').value;
          if (lastLabel) value.last_label = lastLabel;
          else delete value.last_label;
          var nav = field(root, 'nav').value;
          store('nav', nav, 'dots');
          store('autoplay_s', Number(field(root, 'autoplay_s').value), 0);
          if (nav === 'tabs') {
            var inputs = root.querySelector('[data-tab-labels]').querySelectorAll('input');
            var labels = [];
            for (i = 0; i < Math.min(inputs.length, maxLabels); i++) { labels.push(inputs[i].value); }
            var existing = value.labels ? value.labels.length : 0;
            while (labels.length > existing && labels[labels.length - 1] === '') { labels.pop(); }
            if (labels.length || value.labels) { value.labels = labels; }
          }
        }
        dyn.show_as = value;
      }
    });`,
};

const limit: DynInspectorGroup = {
  lane: "l3", key: "limit", target: { kind: "component", forTypes: L3_CONTAINER_TYPES },
  tab: "content", title: "Limits and reveal",
  html: () => `<div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-limit-max">Show at most (items)</label>
    <input class="form-input" id="lg-l3-limit-max" type="number" min="1" max="50" step="1">
  </div>
  <div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-limit-min">Show at least (fill with the first hidden items)</label>
    <select class="form-input" id="lg-l3-limit-min"><option value="">None</option>
      ${Array.from({ length: 50 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("")}</select>
  </div>
  <div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-limit-reveal">Reveal items</label>
    <select class="form-input" id="lg-l3-limit-reveal">
      <option value="all">All at once</option><option value="one_by_one">One by one</option>
    </select>
  </div>
  <div class="form-group lg-inspector-field">
    <label class="form-label" for="lg-l3-limit-gap">Gap between items (seconds)</label>
    <input class="form-input" id="lg-l3-limit-gap" type="number" min="0.1" max="5" step="any" value="0.4" disabled>
  </div>`,
  script: `
    function field(root, key) { return root.querySelector('#lg-l3-limit-' + key); }
    function gapField(root, oneByOne) {
      var gap = field(root, 'gap');
      gap.disabled = !oneByOne;
      return gap;
    }
    window.__LG_STUDIO_DYN__.group('limit', {
      populate: function (node, root) {
        var saved = (node.props && node.props.dyn && node.props.dyn.limit) || {};
        var oneByOne = saved.reveal === 'one_by_one';
        field(root, 'max').value = saved.max == null ? '' : String(saved.max);
        field(root, 'min').value = saved.min == null ? '' : String(saved.min);
        field(root, 'reveal').value = oneByOne ? 'one_by_one' : 'all';
        var gap = gapField(root, oneByOne);
        gap.value = saved.gap_s == null ? gap.getAttribute('value') : String(saved.gap_s);
      },
      collect: function (node, root) {
        var max = field(root, 'max').value;
        var min = field(root, 'min').value;
        var oneByOne = field(root, 'reveal').value === 'one_by_one';
        var gap = gapField(root, oneByOne);
        var dyn = node.props && node.props.dyn;
        if (max === '' && min === '' && !oneByOne && !(dyn && dyn.limit && dyn.limit.ranked)) {
          if (dyn) { delete dyn.limit; }
          return;
        }
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        var value = node.props.dyn.limit || {};
        if (max === '') { delete value.max; } else { value.max = Number(max); }
        if (min === '') { delete value.min; } else { value.min = Number(min); }
        if (oneByOne) { value.reveal = 'one_by_one'; } else { delete value.reveal; }
        var seconds = Number(gap.value);
        if (oneByOne && gap.value !== '' && (seconds !== Number(gap.getAttribute('value')) || value.gap_s !== undefined)) {
          value.gap_s = seconds;
        } else {
          delete value.gap_s;
        }
        node.props.dyn.limit = value;
      }
    });`,
};

const stick: DynInspectorGroup = {
  lane: "l3", key: "stick", target: { kind: "component", forTypes: L3_STICK_TYPES },
  tab: "content", title: "Stick to screen",
  html: () => `<div role="radiogroup" aria-label="Stick to screen" class="studio-toolbar">
    <label class="lg-check"><input type="radio" name="lg-l3-stick" value="no" checked> No</label>
    <label class="lg-check"><input type="radio" name="lg-l3-stick" value="top"> Top</label>
    <label class="lg-check"><input type="radio" name="lg-l3-stick" value="bottom"> Bottom</label>
    <label class="lg-check"><input type="radio" name="lg-l3-stick" value="bottom_after_first"> Bottom, after the first part scrolls away</label>
  </div>`,
  script: `
    window.__LG_STUDIO_DYN__.group('stick', {
      populate: function (node, root) {
        var saved = node.props && node.props.dyn && node.props.dyn.stick;
        var to = saved && saved.to;
        if (to !== 'top' && to !== 'bottom' && to !== 'bottom_after_first') { to = 'no'; }
        var radios = root.querySelectorAll('[name="lg-l3-stick"]');
        for (var i = 0; i < radios.length; i++) { radios[i].checked = radios[i].value === to; }
      },
      collect: function (node, root) {
        var radios = root.querySelectorAll('[name="lg-l3-stick"]');
        for (var i = 0; i < radios.length; i++) {
          if (radios[i].checked && radios[i].value !== 'no') {
            node.props = node.props || {};
            node.props.dyn = node.props.dyn || {};
            node.props.dyn.stick = { to: radios[i].value };
            return;
          }
        }
        if (node.props && node.props.dyn) { delete node.props.dyn.stick; }
      }
    });`,
};

export const containerGroups: DynInspectorGroup[] = [showAs, limit, stick];
