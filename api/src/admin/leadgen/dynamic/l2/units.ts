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
      <label data-l2="units-kept-pair" hidden><input type="radio" name="${name}-pair" disabled> Custom (kept)</label>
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
      <div class="form-group" data-l2="units-follow-row">
        <label class="form-label">Follow the unit chosen on
          <select class="form-select" data-l2="units-follow" aria-describedby="${name}-follow-help">
            <option value="">No other question</option>
          </select>
        </label>
        <p class="form-help" id="${name}-follow-help">Starts on the unit the visitor chose there. Changing it here changes both.</p>
      </div>
      <fieldset class="form-group" data-l2="units-start-row">
        <legend class="form-label">Start in</legend>
        <label><input type="radio" name="${name}-start" data-l2="units-start" value="a" checked> <span data-unit-label="a">first unit</span></label>
        <label><input type="radio" name="${name}-start" data-l2="units-start" value="b"> <span data-unit-label="b">second unit</span></label>
        <label><input type="radio" name="${name}-start" data-l2="units-start" value="country"> By country</label>
        <label data-l2="units-kept-start" hidden><input type="radio" name="${name}-start" disabled> Custom (kept)</label>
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

// X5: v2 = the full editor (?inspector=2); the classic Studio keeps its bytes (slots.ts v2Script).
function unitsScript(choice: boolean, v2 = false): string {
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
      saved.textContent = 'Custom (kept)';
      saved.title = selected;
      select.appendChild(saved);
    }
    select.value = selected || '';
  }

${v2 ? `  // R5-D: a section opened from the Sections list has no quote on the page. Its
  // funnels come from the section's own usage, so the picker still lists their questions.
  function sectionIdFor(root) {
    var owner = root.closest('[data-section-public-id]') ||
      (typeof document !== 'undefined' && document.querySelector('[data-section-public-id]'));
    return owner ? owner.getAttribute('data-section-public-id') || '' : '';
  }

  function readJson(url) {
    return fetch(url).then(function (response) {
      if (!response.ok) { throw new Error('Could not list questions.'); }
      return response.json();
    });
  }

  function usageQuoteIds(root) {
    var section = sectionIdFor(root);
    if (!section) { return Promise.resolve([]); }
    return readJson('/api/admin/leadgen/sections/' + encodeURIComponent(section) + '/usage').then(function (data) {
      var quotes = [];
      (data && data.usage && data.usage.variants || []).forEach(function (row) {
        if (row.quote_public_id && quotes.indexOf(row.quote_public_id) === -1) { quotes.push(row.quote_public_id); }
      });
      return quotes;
    });
  }

  // R5-REV-A: a failed questions request says so in plain words instead of leaving a silent, short list.
  var FOLLOW_FAILED = 'Could not load the questions of this funnel, so some may be missing here. ' +
    'The saved link is kept. Reload the page to try again.';
  function followNotice(root, text) {
    var row = root.querySelector('[data-l2="units-follow-row"]');
    if (!row) { return; }
    var note = row.querySelector('[data-l2="units-follow-error"]');
    if (!text) {
      if (note) { note.hidden = true; note.textContent = ''; }
      return;
    }
    if (!note) {
      note = document.createElement('p');
      note.className = 'form-help';
      note.setAttribute('data-l2', 'units-follow-error');
      note.setAttribute('role', 'status');
      row.appendChild(note);
    }
    note.textContent = text;
    note.hidden = false;
  }

  function loadFollow(root) {
    if (typeof fetch !== 'function') { return; }
    var request = {};
    root.l2FollowRequest = request;
    var failed = false;
    function variables(quotes) {
      return Promise.all(quotes.map(function (quote) {
        return readJson('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quote))
          .catch(function () { failed = true; return { groups: [] }; });
      }));
    }
    var quoteId = quoteIdFor(root);
    (quoteId ? variables([quoteId]) : usageQuoteIds(root).then(variables)).then(function (lists) {
      if (root.l2FollowRequest !== request) { return; }
      followNotice(root, failed ? FOLLOW_FAILED : '');
      if (!lists.length) { return; }
      var items = [];
      var seen = Object.create(null);
      lists.forEach(function (data) {
        (data && data.groups || []).forEach(function (group) {
          group.items.forEach(function (item) {
            if (item.id.indexOf(FOLLOW_PREFIX) === 0 && !seen[item.id]) { seen[item.id] = true; items.push(item); }
          });
        });
      });
      root.l2FollowItems = items;
      renderFollow(root, field(root, 'follow').value);
    }).catch(function () {
      if (root.l2FollowRequest === request) { followNotice(root, FOLLOW_FAILED); }
    });
  }

` : `  function loadFollow(root) {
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

`}  function readControls(root) {
    var radio = radios(root, 'pair').find(checked);
    var startRadio = radios(root, 'start').find(checked);
    var pair = radio ? radio.value : root.l2StoredUnits && root.l2StoredUnits.pair;
    var start = startRadio ? startRadio.value : root.l2StoredUnits && root.l2StoredUnits.start;
    field(root, 'kept-pair').hidden = !!radio;
    field(root, 'kept-pair').querySelector('input').checked = !radio;
    field(root, 'kept-start').hidden = !!startRadio;
    field(root, 'kept-start').querySelector('input').checked = !startRadio;
    var custom = pair === 'custom';
    var names = { a: field(root, 'a').value, b: field(root, 'b').value };
    if (!CHOICE) { names.factor = Number(field(root, 'factor').value); }
    var a = custom ? names.a : radio && radio.getAttribute('data-unit-a') || '';
    var b = custom ? names.b : radio && radio.getAttribute('data-unit-b') || '';
    root.querySelectorAll('[data-unit-label="a"]').forEach(function (label) { label.textContent = a || 'first unit'; });
    root.querySelectorAll('[data-unit-label="b"]').forEach(function (label) { label.textContent = b || 'second unit'; });
    field(root, 'settings').hidden = !pair;
    field(root, 'custom').hidden = !custom;
    field(root, 'countries').hidden = !pair || start !== 'country';
    if (!CHOICE) { field(root, 'hint').hidden = !a.trim(); }

    var message = '';
    if (custom) {
      if (!validLabel(a)) { message = 'Enter 1 to 8 characters for the first unit.'; }
      else if (!validLabel(b)) { message = 'Enter 1 to 8 characters for the second unit.'; }
      else if (!CHOICE && (!Number.isFinite(names.factor) || names.factor <= 0 || names.factor > 1000000)) {
        message = 'Enter a number greater than 0 and no more than 1,000,000.';
      }
    }
    var error = field(root, 'error');
    error.textContent = message;
    error.hidden = !message;
    return {
      pair: pair, start: start, follow: field(root, 'follow').value || undefined, custom: names,
      countries: radios(root, 'country').filter(checked).map(function (input) { return input.value; }),
      labels: CHOICE ? readAnswers(root) : undefined
    };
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
    var labels = Object.create(null);
    root.querySelectorAll('[data-l2="units-answer"]').forEach(function (input) {
      labels[input.getAttribute('data-value')] = input.value.trim() ? input.value : undefined;
    });
    return labels;
  }

  function populate(node, root) {
    root.l2StoredUnits = node.props && node.props.dyn && node.props.dyn[KEY];
    var saved = root.l2StoredUnits || {};
    radios(root, 'pair').forEach(function (radio) { radio.checked = radio.value === (saved.pair || ''); });
    radios(root, 'start').forEach(function (radio) { radio.checked = radio.value === (saved.start || 'a'); });
    field(root, 'a').value = saved.custom && saved.custom.a != null ? saved.custom.a : '';
    field(root, 'b').value = saved.custom && saved.custom.b != null ? saved.custom.b : '';
    if (CHOICE) { renderAnswers(node, root, saved.labels || {}); }
    else { field(root, 'factor').value = saved.custom && saved.custom.factor != null ? String(saved.custom.factor) : ''; }
    root.querySelectorAll('[data-l2="units-country"]').forEach(function (input) {
      input.checked = Array.isArray(saved.b_countries) ? saved.b_countries.indexOf(input.value) !== -1 : input.hasAttribute('checked');
    });
    if (!CHOICE) { field(root, 'hint').onmouseenter = describeRange; }
    root.l2FollowSelf = node.internal_field || '';
    renderFollow(root, saved.follow || '');
    loadFollow(root);
    // Collect also runs on save and when leaving a tab. An untouched form must
    // preserve the stored representation, including an implicit country list.
    root.l2InitialControls = root.l2UnitsSnapshot = readControls(root);
  }

  function same(left, right) { return JSON.stringify(left) === JSON.stringify(right); }
  function copyFields(value, original) {
    var copy = Object.create(null);
    // A deleted and reselected field goes back in its saved position.
    Object.keys(original || {}).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(value, key)) { copy[key] = value[key]; }
    });
    return Object.assign(copy, value);
  }

  // Patch just the displayed leaves that differ. A control returned to its loaded
  // value gets its original representation, including a missing or empty key.
  function patchFields(result, stored, initial, previous, controls, keys) {
    keys.forEach(function (key) {
      if (controls[key] === previous[key]) { return; }
      var value = controls[key];
      if (value === initial[key]) {
        value = stored && Object.prototype.hasOwnProperty.call(stored, key) ? stored[key] : undefined;
      }
      if (value === undefined) { delete result[key]; }
      else { result[key] = value; }
    });
  }

  function selectedCountries(stored, initial, selected) {
    if (same(selected, initial)) { return stored; }
    // Preserve saved order, duplicates and unlisted codes when a checkbox changes.
    var countries = Array.isArray(stored) ? stored : initial;
    return countries.filter(function (code) {
      return initial.indexOf(code) === -1 || selected.indexOf(code) !== -1;
    }).concat(selected.filter(function (code) { return countries.indexOf(code) === -1; }));
  }

  function collect(node, root) {
    renderFollow(root, field(root, 'follow').value);
    var controls = readControls(root);
    var previous = root.l2UnitsSnapshot;
    if (!field(root, 'error').hidden || same(controls, previous)) { return; }
    root.l2UnitsSnapshot = controls;
    var dyn = node.props && node.props.dyn;
    var initial = root.l2InitialControls;
    if (!controls.pair) {
      if (dyn && previous.pair) {
        if (!initial.pair && root.l2StoredUnits !== undefined) { dyn[KEY] = root.l2StoredUnits; }
        else { delete dyn[KEY]; }
      }
      return;
    }

    var original = root.l2StoredUnits || {};
    // None explicitly removes the group. Picking a pair again in this session
    // can recover the saved fields that have no control of their own.
    var saved = dyn && dyn[KEY] || original;
    if (!previous.pair) { previous = initial; }
    var units = copyFields(saved);
    patchFields(units, original, initial, previous, controls, ['pair', 'start', 'follow']);
    if (!saved.pair) {
      units.pair = controls.pair;
      units.start = controls.start;
    }
    if (controls.pair === 'custom' && (!saved.custom || !same(controls.custom, previous.custom))) {
      units.custom = copyFields(saved.custom || controls.custom);
      patchFields(units.custom, original.custom, initial.custom, previous.custom, controls.custom, Object.keys(controls.custom));
    }
    if (CHOICE && (!saved.pair || !same(controls.labels, previous.labels))) {
      var labels = copyFields(saved.labels);
      patchFields(labels, original.labels, initial.labels, previous.labels, controls.labels, Object.keys(controls.labels));
      units.labels = copyFields(labels, original.labels);
    }
    if (controls.start === 'country') {
      if (previous.start !== 'country' || !same(controls.countries, previous.countries)) {
        var countries = selectedCountries(original.b_countries, initial.countries, controls.countries);
        if (countries === undefined) { delete units.b_countries; }
        else { units.b_countries = countries; }
      }
    } else if (previous.start === 'country') {
      // The existing validator permits b_countries only for a country start.
      delete units.b_countries;
    }
    var updated = copyFields(units, original);
    if (dyn && same(dyn[KEY], updated)) { return; }
    node.props = node.props || {};
    node.props.dyn = node.props.dyn || {};
    node.props.dyn[KEY] = updated;
  }

  window.__LG_STUDIO_DYN__.group(KEY, { populate: populate, collect: collect });`;
}

const lookScript = `
  function populate(node, root) {
    var saved = node.props && node.props.dyn && node.props.dyn.number_look;
    var select = root.querySelector('[data-l2="number-look"]');
    var kept = select.querySelector('[data-kept]');
    if (kept) { select.removeChild(kept); }
    if (saved && saved.look && saved.look !== ${JSON.stringify(bigLook.look)}) {
      kept = document.createElement('option');
      kept.setAttribute('data-kept', '');
      kept.disabled = true;
      kept.textContent = 'Custom (kept)';
      kept.value = saved.look;
      select.appendChild(kept);
    }
    select.value = saved && saved.look || '';
    root.l2SavedLook = saved;
    root.l2LookSnapshot = select.value;
  }

  function collect(node, root) {
    var look = root.querySelector('[data-l2="number-look"]').value;
    if (look === root.l2LookSnapshot) { return; }
    root.l2LookSnapshot = look;
    if (look === ${JSON.stringify(bigLook.look)}) {
      node.props = node.props || {};
      node.props.dyn = node.props.dyn || {};
      node.props.dyn.number_look = Object.assign(Object.create(null), node.props.dyn.number_look || root.l2SavedLook, { look: look });
    } else if (node.props && node.props.dyn) {
      if (root.l2SavedLook && !root.l2SavedLook.look) { node.props.dyn.number_look = root.l2SavedLook; }
      else { delete node.props.dyn.number_look; }
    }
  }

  window.__LG_STUDIO_DYN__.group(${JSON.stringify(L2_KEYS.numberLook)}, { populate: populate, collect: collect });`;

export const groups: DynInspectorGroup[] = [
  { lane: "l2", key: L2_KEYS.units, target, tab: "content", title: "Units", html: () => unitsHtml(), script: unitsScript(false), v2Script: unitsScript(false, true) },
  {
    lane: "l2", key: CHOICE_UNITS_KEY, target: { kind: "component", forTypes: L2_CHOICE_TYPES }, tab: "content", title: "Units",
    html: () => unitsHtml(true), script: unitsScript(true), v2Script: unitsScript(true, true),
  },
  {
    lane: "l2", key: L2_KEYS.numberLook, target, tab: "style", title: "Look",
    html: () => `<select class="form-select" data-l2="number-look" aria-label="Look">
      <option value="">Standard (today)</option><option value="${bigLook.look}">From theme · big number</option>
    </select>`,
    script: lookScript,
  },
];
