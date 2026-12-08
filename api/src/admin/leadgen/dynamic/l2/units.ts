import { CHOICE_UNITS_KEY, L2_CHOICE_TYPES, L2_KEYS, type NumberLook, type Units } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { startUnit, UNIT_CHOSEN_PREFIX, UNIT_COUNTRIES, unitLabels } from "../../../../public/leadgen/dynamic/l2/shared/units-math";
import type { DynInspectorGroup } from "../slots";

const target = { kind: "component", forTypes: ["NumberInputQuestion"] } as const;
const presets = ["kg_lbs", "cm_ftin"] as const satisfies readonly Units["pair"][];
const bigLook: NumberLook = { look: "big" };

// choice: the same controls for a choice question (walk-fit 005). Its custom pair is two
// names only, and each answer gets its words in the second unit. Names differ per block.
function unitsHtml(choice = false): string {
  const name = choice ? "l2-cunits" : "l2-units";
  const pairs = presets.map(pair => {
    const { a, b } = unitLabels({ pair });
    return `<label><input type="radio" name="${name}-pair" data-l2="units-pair" value="${pair}" data-unit-a="${a}" data-unit-b="${b}"> ${a} / ${b}</label>`;
  }).join("\n");
  const countries = UNIT_COUNTRIES.map(({ code, name }) => {
    const checked = startUnit({ start: "country" }, code) === "b";
    return `<label><input type="checkbox" data-l2="units-country" value="${code}"${checked ? " checked" : ""}> ${name}</label>`;
  }).join("\n");
  return `
    <div class="form-group" role="radiogroup" aria-label="Unit pair">
      ${pairs}
      <label><input type="radio" name="${name}-pair" data-l2="units-pair" value="custom"> Custom pair</label>
      <label><input type="radio" name="${name}-pair" data-l2="units-pair" value="" checked> None</label>
    </div>
    <div data-l2="units-settings" hidden>
      <div class="form-group" data-l2="units-custom" hidden>
        <label class="form-label">${choice ? "First unit" : "First unit, the one saved"}
          <input class="form-input" type="text" data-l2="units-a" aria-describedby="${name}-error">
        </label>
        <label class="form-label">Second unit
          <input class="form-input" type="text" data-l2="units-b" aria-describedby="${name}-error">
        </label>${choice ? "" : `
        <label class="form-label">1 <span data-unit-label="a">first unit</span> =
          <input class="form-input" type="number" step="any" min="0" max="1000000" data-l2="units-factor" aria-describedby="l2-units-error">
          <span data-unit-label="b">second unit</span>
        </label>`}
        <p class="form-help" id="${name}-error" data-l2="units-error" aria-live="polite" hidden></p>
      </div>
      <div class="form-group">
        <label class="form-label">Follow the unit chosen on
          <select class="form-select" data-l2="units-follow" aria-describedby="${name}-follow-help">
            <option value="">No other question</option>
          </select>
        </label>
        <p class="form-help" id="${name}-follow-help">Starts on the unit the visitor chose there. Changing it here changes both.</p>
      </div>
      <fieldset class="form-group">
        <legend class="form-label">Start in</legend>
        <label><input type="radio" name="${name}-start" data-l2="units-start" value="a" checked> <span data-unit-label="a">first unit</span></label>
        <label><input type="radio" name="${name}-start" data-l2="units-start" value="b"> <span data-unit-label="b">second unit</span></label>
        <label><input type="radio" name="${name}-start" data-l2="units-start" value="country"> By country</label>
      </fieldset>
      <fieldset class="form-group" data-l2="units-countries" hidden>
        <legend class="form-label">Start in <span data-unit-label="b">second unit</span> in these countries</legend>
        ${countries}
      </fieldset>
      ${choice ? `<fieldset class="form-group">
        <legend class="form-label">Label in the second unit (<span data-unit-label="b">second unit</span>)</legend>
        <div data-l2="units-answers"></div>
        <p class="form-help">Leave an answer empty to keep its words in both units.</p>
      </fieldset>
      <template><label class="form-label"><span></span>
        <input class="form-input" type="text" maxlength="120" data-l2="units-answer"></label></template>`
    : `<output class="form-help" data-l2="units-hint" for="lg-vprop-min lg-vprop-max lg-vprop-step">The allowed range and step above are in <span data-unit-label="a">first unit</span>.</output>`}
    </div>`;
}

function unitsScript(choice: boolean): string {
  const key = choice ? CHOICE_UNITS_KEY : L2_KEYS.units;
  return `
  var CHOICE = ${choice};
  var KEY = ${JSON.stringify(key)};
  function field(root, name) {
    return root.querySelector('[data-l2="units-' + name + '"]');
  }

  function radios(root, name) {
    return Array.from(root.querySelectorAll('[data-l2="units-' + name + '"]'));
  }

  function checked(radio) { return radio.checked; }
  function validLabel(label) { return !!label.trim() && Array.from(label).length <= 8; }

  // Read the native bounds on demand. The studio fills them after it populates
  // this block and can edit them independently of the Units controls.
  function describeRange(event) {
    var hint = event.currentTarget;
    var panel = hint.closest('[data-studio-panel="content"]');
    if (!panel) { return; }
    var parts = [];
    ['min', 'max', 'step'].forEach(function (key) {
      var input = panel.querySelector('[data-inspector-vprop="' + key + '"]');
      if (input && input.value !== '') {
        parts.push({ min: 'Minimum', max: 'Maximum', step: 'Step' }[key] + ' ' + input.value);
      }
    });
    hint.title = parts.join(', ');
  }

  var FOLLOW_PREFIX = ${JSON.stringify(UNIT_CHOSEN_PREFIX)};

  function quoteIdFor(root) {
    var owner = root.closest('[data-quote-public-id], [data-quote-id], [data-lg-quote-id]');
    var id = owner && (owner.getAttribute('data-quote-public-id') || owner.getAttribute('data-quote-id') ||
      owner.getAttribute('data-lg-quote-id'));
    if (id) { return id; }
    var frame = typeof document !== 'undefined' && document.querySelector('[data-frame-pick-quote]');
    if (frame && frame.value) { return frame.value; }
    return (window.location && new URLSearchParams(window.location.search).get('quote_id')) || '';
  }

  // Number questions with units elsewhere in the quote, from the variables list.
  function renderFollow(root, selected) {
    var select = field(root, 'follow');
    var radio = radios(root, 'pair').find(checked);
    var a = radio ? radio.getAttribute('data-unit-a') || '' : '';
    var b = radio ? radio.getAttribute('data-unit-b') || '' : '';
    var names = [a, b, b === 'ft + in' ? 'ft' : b];
    Array.from(select.querySelectorAll('option')).forEach(function (option) {
      if (option.value) { select.removeChild(option); }
    });
    var found = false;
    (root.l2FollowItems || []).forEach(function (item) {
      var name = item.id.slice(FOLLOW_PREFIX.length);
      if (name === root.l2FollowSelf) { return; }
      if (item.example && a && names.indexOf(item.example) === -1 && name !== selected) { return; }
      var option = document.createElement('option');
      option.value = name;
      option.textContent = item.label.replace(/ \\u00b7 unit chosen$/, '');
      select.appendChild(option);
      if (name === selected) { found = true; }
    });
    if (selected && !found) {
      var saved = document.createElement('option');
      saved.value = selected;
      saved.textContent = 'Saved question';
      select.appendChild(saved);
    }
    select.value = selected || '';
  }

  function loadFollow(root) {
    var quoteId = quoteIdFor(root);
    if (!quoteId || typeof fetch !== 'function') { return; }
    var request = {};
    root.l2FollowRequest = request;
    fetch('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quoteId)).then(function (response) {
      if (!response.ok) { throw new Error('Could not list questions.'); }
      return response.json();
    }).then(function (data) {
      if (root.l2FollowRequest !== request) { return; }
      var items = [];
      data.groups.forEach(function (group) {
        group.items.forEach(function (item) {
          if (item.id.indexOf(FOLLOW_PREFIX) === 0) { items.push(item); }
        });
      });
      root.l2FollowItems = items;
      renderFollow(root, field(root, 'follow').value);
    }).catch(function () {});
  }

  function readControls(root) {
    var radio = radios(root, 'pair').find(checked);
    var pair = radio.value;
    var custom = pair === 'custom';
    var start = radios(root, 'start').find(checked).value;
    var a = custom ? field(root, 'a').value : radio.getAttribute('data-unit-a') || '';
    var b = custom ? field(root, 'b').value : radio.getAttribute('data-unit-b') || '';
    root.querySelectorAll('[data-unit-label="a"]').forEach(function (label) { label.textContent = a || 'first unit'; });
    root.querySelectorAll('[data-unit-label="b"]').forEach(function (label) { label.textContent = b || 'second unit'; });
    field(root, 'settings').hidden = !pair;
    field(root, 'custom').hidden = !custom;
    field(root, 'countries').hidden = !pair || start !== 'country';
    if (!CHOICE) { field(root, 'hint').hidden = !a.trim(); }

    var units = { pair: pair, start: start };
    var message = '';
    if (custom) {
      var factor = CHOICE ? 1 : Number(field(root, 'factor').value);
      if (!validLabel(a)) { message = 'Enter 1 to 8 characters for the first unit.'; }
      else if (!validLabel(b)) { message = 'Enter 1 to 8 characters for the second unit.'; }
      else if (!Number.isFinite(factor) || factor <= 0 || factor > 1000000) {
        message = 'Enter a number greater than 0 and no more than 1,000,000.';
      }
      units.custom = CHOICE ? { a: a, b: b } : { a: a, b: b, factor: factor };
    }
    var error = field(root, 'error');
    error.textContent = message;
    error.hidden = !message;
    if (message) { return undefined; }
    if (!pair) { return null; }
    var follow = field(root, 'follow').value;
    if (follow) { units.follow = follow; }
    if (start === 'country') {
      units.b_countries = Array.from(root.querySelectorAll('[data-l2="units-country"]'))
        .filter(checked).map(function (input) { return input.value; });
    }
    if (CHOICE) { units.labels = readAnswers(root); }
    return units;
  }

  // One "Label in the second unit" field per answer, from the question's own answers.
  function renderAnswers(node, root, labels) {
    var rows = field(root, 'answers');
    var sample = root.querySelector('template').content.querySelector('label');
    rows.textContent = '';
    (node.choices || []).forEach(function (choice) {
      var value = String(choice.value);
      var row = sample.cloneNode(true);
      var input = row.querySelector('input');
      input.setAttribute('data-value', value);
      input.value = Object.prototype.hasOwnProperty.call(labels, value) ? labels[value] : '';
      row.querySelector('span').textContent = choice.label;
      rows.appendChild(row);
    });
  }

  function readAnswers(root) {
    var labels = {};
    root.querySelectorAll('[data-l2="units-answer"]').forEach(function (input) {
      if (input.value.trim()) { labels[input.getAttribute('data-value')] = input.value; }
    });
    return labels;
  }

  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn[KEY] || {};
    radios(root, 'pair').forEach(function (radio) { radio.checked = radio.value === (saved.pair || ''); });
    radios(root, 'start').forEach(function (radio) { radio.checked = radio.value === (saved.start || 'a'); });
    field(root, 'a').value = saved.custom ? saved.custom.a : '';
    field(root, 'b').value = saved.custom ? saved.custom.b : '';
    if (CHOICE) { renderAnswers(node, root, saved.labels || {}); }
    else { field(root, 'factor').value = saved.custom ? String(saved.custom.factor) : ''; }
    root.querySelectorAll('[data-l2="units-country"]').forEach(function (input) {
      input.checked = saved.b_countries ? saved.b_countries.indexOf(input.value) !== -1 : input.hasAttribute('checked');
    });
    if (!CHOICE) { field(root, 'hint').onmouseenter = describeRange; }
    root.l2FollowSelf = node.internal_field || '';
    renderFollow(root, saved.follow || '');
    loadFollow(root);
    // Collect also runs on save and when leaving a tab. An untouched form must
    // preserve the stored representation, including an implicit country list.
    root.l2UnitsSnapshot = JSON.stringify(readControls(root));
  }

  function collect(node, root) {
    var follow = field(root, 'follow');
    renderFollow(root, follow.value);
    var units = readControls(root);
    if (units === undefined) { return; }
    var snapshot = JSON.stringify(units);
    if (root.l2UnitsSnapshot === snapshot) { return; }
    if (units) {
      node.props = node.props || {};
      node.props.dyn = node.props.dyn || {};
      node.props.dyn[KEY] = units;
    } else if (node.props && node.props.dyn) {
      delete node.props.dyn[KEY];
    }
    root.l2UnitsSnapshot = snapshot;
  }

  window.__LG_STUDIO_DYN__.group(KEY, { populate: populate, collect: collect });`;
}

const lookScript = `
  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn.number_look;
    root.querySelector('[data-l2="number-look"]').value = saved ? saved.look : '';
  }

  function collect(node, root) {
    var look = root.querySelector('[data-l2="number-look"]').value;
    if (look === ${JSON.stringify(bigLook.look)}) {
      node.props = node.props || {};
      node.props.dyn = node.props.dyn || {};
      node.props.dyn.number_look = { look: look };
    } else if (node.props && node.props.dyn) {
      delete node.props.dyn.number_look;
    }
  }

  window.__LG_STUDIO_DYN__.group(${JSON.stringify(L2_KEYS.numberLook)}, { populate: populate, collect: collect });`;

export const groups: DynInspectorGroup[] = [
  { lane: "l2", key: L2_KEYS.units, target, tab: "content", title: "Units", html: () => unitsHtml(), script: unitsScript(false) },
  {
    lane: "l2", key: CHOICE_UNITS_KEY, target: { kind: "component", forTypes: L2_CHOICE_TYPES }, tab: "content", title: "Units",
    html: () => unitsHtml(true), script: unitsScript(true),
  },
  {
    lane: "l2", key: L2_KEYS.numberLook, target, tab: "style", title: "Look",
    html: () => `<select class="form-select" data-l2="number-look" aria-label="Look">
      <option value="">Standard (today)</option><option value="${bigLook.look}">From theme · big number</option>
    </select>`,
    script: lookScript,
  },
];
