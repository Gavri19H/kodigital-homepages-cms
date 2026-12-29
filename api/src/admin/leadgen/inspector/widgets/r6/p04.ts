import { LEADGEN_FIELD_ACCEPT_TYPE, LEADGEN_FIELD_LEADING_ICONS } from "../../../../../public/leadgen/components/content-schema";
import { dropdownWheelCss } from "../../../../../public/leadgen/dynamic/l2/shared/choice-look-css";
import { FUNNEL_TOKEN_ROLES, FUNNEL_TOKEN_ROLE_LABELS } from "../../../../../public/leadgen/designs/theme";
import { COMPONENT_CATALOG } from "../../../../../public/leadgen/components/registry";
import { jsonForScriptTag } from "../../../dynamic/l11/connectors-ui";
import { registerInspectorWidget } from "../../adapter";
import { CATALOGUE } from "../../catalogue.generated";
import { renderControl } from "../../render";
import type { CatalogueControl } from "../../types";
import { IDS } from "./p04-ids";

const acceptLabels = { text: "Any text", number: "Number", currency: "Amount", email: "Email", phone: "Phone",
  us_zip: "ZIP code (5 digits)", date: "Date", street_address: "Street address" };
const formats = Object.entries(LEADGEN_FIELD_ACCEPT_TYPE).map(([format, type]) => ({
  format, type, label: acceptLabels[format as keyof typeof acceptLabels], produces: COMPONENT_CATALOG[type].produces,
}));

const variantIds: Record<string, string> = {
  "button-shadow": "part-button/style/more-style/shadow",
  "name-boxes": "part-name/content/boxes", "amount-look": "part-amount/style/look",
  "dropdown-look": "part-dropdown/style/look", "car-marker": "part-car/style/picked-answer-looks",
  "car-label": "part-car/style/question-label-on-the-page",
  "car-subtitles": "part-car/style/show-each-answer-s-small-line-under-its-label",
};
function variantDrawings(): Record<string, string> {
  function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
    return controls.flatMap(control => control.items ? leaves(control.items) : [control]);
  }
  // A catalogue without the entry (an inspector page built for other entries) draws no variant for it.
  return Object.fromEntries(Object.entries(variantIds).flatMap(([mode, id]) => {
    const entry = CATALOGUE.find(entry => entry.id === id.split("/")[0]);
    const control = entry && leaves(entry.controls).find(control => control.id === id);
    return control ? [[mode, renderControl(control, { kind: "scalar", owner: "part", path: "props", key: "existing:props" })]] : [];
  }));
}

registerInspectorWidget({
  id: IDS[0], lane: "3",
  owns: ["props.icon", "props.firstIcon", "props.lastIcon", "props.currency", "props.min", "props.max", "props.provider",
    "props.defaultValue", "props.default", "props.fields", "props.pattern_preset", "props.dyn.field_appearance", "props.dyn.input_look", "props.dyn.number_look",
    "props.dyn.choice_look", "props.dyn.button_style.shadow", "props.selected_marker", "design_overrides.iconColor"],
  source: { kind: "script", html: () => "", get script() { return `
  var api = window.__LG_INSPECTOR__;
  var icons = ${jsonForScriptTag(LEADGEN_FIELD_LEADING_ICONS)};
  var roles = ${jsonForScriptTag(FUNNEL_TOKEN_ROLES.map(role => [role, FUNNEL_TOKEN_ROLE_LABELS[role]]))};
  function element(slot, tag, label) {
    var el = document.createElement(tag);
    el.className = tag === 'select' ? 'form-select' : tag === 'button' ? 'btn btn-sm btn-outline' : 'form-input';
    el.setAttribute('aria-label', label);
    if (tag === 'button') { el.setAttribute('type', 'button'); el.textContent = label; }
    slot.appendChild(el);
    return el;
  }
  function option(select, value, label) {
    var el = document.createElement('option');
    el.value = value; el.textContent = label;
    select.appendChild(el);
  }
  function iconLabel(name) {
    if (name === 'location') return 'Map pin';
    return name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' ');
  }
  var drawings = ${jsonForScriptTag(variantDrawings())};
  // ui-sections passes decideEngine's result to renderSectionStudio, which emits this mount
  // exactly on newer-engine pages (even when hidden). Only change this page's parsed binding.
  var carMarker = data.bindings[${jsonForScriptTag(variantIds["car-marker"])}];
  if (carMarker && document.querySelector('[data-studio-module="header-part"]')) {
    carMarker.forTypes = carMarker.config.forTypes;
  }
  function variantFields(mode, node) {
    var appearance = 'props.dyn.field_appearance.';
    var card = mode === 'car-marker' && carMarker.config.forTypes.indexOf(node.type) >= 0;
    if (mode === 'button-shadow') return [['None','props.dyn.button_style.shadow','none'], ['Soft','props.dyn.button_style.shadow','soft']];
    if (mode === 'name-boxes') return [
      ['First and last'], ['First only', appearance + 'boxes', 'first'], ['Full name in one box','props.dyn.input_look.name_full',true]
    ];
    if (mode === 'amount-look') return [
      ['Box with sign', appearance + 'look','sign'], ['Label above', appearance + 'look','above'], ['Big number','props.dyn.number_look.look','big']
    ];
    if (mode === 'dropdown-look') return [
      ['Closed box', appearance + 'look','closed'], ['Box with arrow', appearance + 'look','arrow'],
      ['Scroll wheel','props.dyn.choice_look.dropdown_look','scroll_wheel']
    ];
    if (mode === 'car-marker') return [
      ['Filled',card ? 'props.selected_marker' : appearance + 'marker',card ? 'wash' : 'filled'],
      ['Outline',appearance + 'marker','outline'], ['Tick mark',card ? 'props.selected_marker' : appearance + 'marker',card ? 'mark' : 'tick'],
      ['Funnel default']
    ];
    if (mode === 'car-label') return [['Show above the answers'], ['Hide','props.dyn.choice_look.label','hidden']];
    return [[false,appearance + 'subtitles',false], [true,node.type === 'ButtonAnswerGroup' ? 'props.dyn.choice_look.subtitles' : appearance + 'subtitles',true]];
  }
  function variant(slot, ctx, node) {
    var mode = ctx.config.use;
    // Only make and year draw choice buttons. The engine resets hidden on each forTypes match.
    if (mode === 'car-marker' && carMarker.forTypes && ['make','year'].indexOf(readPath(node, 'props.vehicle_asks')) < 0) {
      slot.closest('[data-insp-control]').hidden = true;
      slot.collectField = function () {};
      return;
    }
    var options = variantFields(mode, node);
    var initial = options.find(function (item) { return item[1] && readPath(node, item[1]) === item[2]; });
    var fallback = mode === 'dropdown-look' ? 'Box with arrow' : mode === 'car-marker' ? 'Funnel default' : options[0][0];
    var start = initial ? initial[0] : fallback;
    var current = start;
    var holder = document.createElement('div');
    holder.innerHTML = drawings[mode];
    var body = holder.querySelector('.lg-insp-pics, .lg-insp-chips, .lg-insp-toggle');
    slot.appendChild(body);
    var buttons = Array.prototype.slice.call(body.querySelectorAll('[data-insp-option]'));
    function paint() {
      buttons.forEach(function (button) { button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === current)); });
    }
    paint();
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () { current = btn.getAttribute('data-insp-option'); paint(); api.onInput(ctx.controlId); });
    });
    var toggle = body.querySelector('input');
    if (toggle) {
      toggle.checked = !!start;
      toggle.addEventListener('change', function () { current = toggle.checked; });
    }
    slot.collectField = function (scratch) {
      if (current === start) return;
      var chosen = options.find(function (item) { return item[0] === current; });
      if (!chosen) return;
      options.forEach(function (item) {
        if (item[1] && item[1] !== chosen[1] && readPath(scratch, item[1]) !== undefined) writePath(scratch, item[1], undefined);
      });
      if (chosen[1]) writePath(scratch, chosen[1], chosen[2]);
      // A selector may bridge a legacy look and one newly expressible option. Keep every independent sibling.
      ['field_appearance','choice_look','input_look','number_look'].forEach(function (group) {
        var path = 'props.dyn.' + group;
        if (options.some(function (item) { return item[1] && item[1].indexOf(path + '.') === 0; })) {
          var bag = readPath(scratch, path);
          if (bag && !Object.keys(bag).length) writePath(scratch, path, undefined);
        }
      });
    };
  }
  function fieldPicker(slot, ctx, node, label, current) {
    var select = element(slot, 'select', label);
    var choices = [];
    var use = ctx.config.use;
    if (use === 'icon-colour') {
      choices = [['',ctx.config.inherited]].concat(roles);
      var older = readPath(node, 'design_overrides.iconColor');
      if (older && (current === undefined || (ctx.config.olderFirst && String(older).charAt(0) !== '#'))) current = older;
    } else if (use === 'icon') {
      var inherited = ctx.path === 'props.dyn.field_appearance.icon' && node.props && node.props.icon;
      current = current === undefined && inherited ? inherited : current;
      choices.push(['', 'None']);
      icons.forEach(function (id) { if (id !== 'none') choices.push([id, iconLabel(id)]); });
      if (current === 'none') current = '';
    } else if (use === 'provider') {
      choices.push(['google', 'Google Maps'], ['manual', 'Manual entry']);
      if (current === undefined) current = 'google';
    } else {
      choices.push(['', 'None']);
      (node.choices || []).forEach(function (c) { choices.push([c.value, c.label]); });
      if (current === undefined && node.props) current = node.props.default;
    }
    choices.forEach(function (pair) { option(select, String(pair[0]), pair[1]); });
    var initial = current == null ? '' : String(current);
    if (!choices.some(function (pair) { return String(pair[0]) === initial; })) option(select, initial, initial + ' (kept)');
    select.value = initial;
    slot.collectField = function (scratch) {
      if (select.value === initial) return;
      var pick = choices.find(function (pair) { return String(pair[0]) === select.value; });
      if (use === 'icon-colour' && /^own_[a-f0-9]{6}$/i.test(select.value)) pick = [select.value];
      if (!pick) return;
      var val = pick[0] === '' ? undefined : pick[0];
      if (ctx.path === 'props.dyn.field_appearance.icon' && node.props && node.props.icon) writePath(scratch, 'props.icon', undefined);
      if (use === 'icon-colour') writePath(scratch, 'design_overrides.iconColor', undefined);
      if (use === 'default') writePath(scratch, 'props.default', undefined);
      writePath(scratch, ctx.path, val);
    };
  }
  function currency(slot, ctx, current) {
    var signs = ['$','€','£','₪'];
    var initial = current === undefined ? '$' : current;
    var chosen = signs.indexOf(initial) < 0 ? 'Other…' : initial;
    var chips = document.createElement('div');
    chips.className = 'lg-insp-chips'; slot.appendChild(chips);
    var buttons = signs.concat(['Other…']).map(function (sign) {
      var btn = element(chips, 'button', sign);
      btn.setAttribute('aria-pressed', String(chosen === sign));
      btn.addEventListener('click', function () {
        chosen = sign;
        buttons.forEach(function (item) { item.setAttribute('aria-pressed', String(item === btn)); });
        custom.hidden = chosen !== 'Other…';
        if (custom.hidden || custom.value.trim()) api.onInput(ctx.controlId);
        else custom.focus();
      });
      return btn;
    });
    var custom = element(slot, 'input', 'Other currency sign');
    custom.hidden = chosen !== 'Other…'; custom.value = custom.hidden ? '' : initial;
    slot.collectField = function (scratch) {
      var value = chosen === 'Other…' ? custom.value.trim() : chosen;
      if (value && value !== initial) writePath(scratch, ctx.path, value);
    };
  }
  // A Name group contributes two independent fields. Resolve both against the saved section's
  // mappings and all of its funnel placements before granting a live edit.
  // ES5 tokens (the inspector's inline script gate): promise chains only.
  function nameReferences(node, names) {
    var section = api.studio && api.studio.state();
    if (!section || !section.public_id) return Promise.reject(Error('Section usage is unavailable'));
    function get(path) {
      return fetch('/api/admin/leadgen/' + path, {credentials:'same-origin', headers:{Accept:'application/json'}}).then(function (response) {
        if (!response.ok) throw Error('Unable to load usage');
        return response.json();
      });
    }
    var path = 'sections/' + encodeURIComponent(section.public_id);
    var feeds = new Set();
    function addRules(body) {
      body.items.forEach(function (rule) {
        if (rule.conditions_json.groups.some(function (condition) { return names.indexOf(condition.field) >= 0; })) {
          feeds.add('Routing rule · ' + (rule.rule_name || rule.rule_type));
        }
      });
    }
    return Promise.all([get(path), get(path + '/usage')]).then(function (info) {
      info[0].answer_maps.forEach(function (map) {
        if (map.question_id === node.question_id && names.indexOf(map.internal_field) >= 0) {
          var offer = info[0].offer_values.find(function (value) { return value.offer_id === map.offer_id; });
          feeds.add((offer ? offer.offer_name : 'Offer ' + map.offer_id) + ' · ' + map.offer_payload_field_path);
        }
      });
      var quotes = new Map();
      info[1].usage.variants.forEach(function (placement) {
        var id = placement.quote_public_id;
        if (!id) throw Error('Missing funnel reference');
        if (!quotes.has(id)) quotes.set(id, new Set());
        quotes.get(id).add(placement.variant_public_id);
      });
      return Promise.all(Array.from(quotes, function (item) {
        var base = 'quotes/' + encodeURIComponent(item[0]);
        var variants = item[1];
        var ids = variants.has(null)
          ? get(base + '/variants').then(function (body) { return body.items.map(function (v) { return v.public_id; }); })
          : Promise.resolve(Array.from(variants));
        return ids.then(function (list) {
          return Promise.all([get(base + '/routing-rules').then(addRules)].concat(list.map(function (id) {
            return get('variants/' + encodeURIComponent(id) + '/rules').then(addRules);
          })));
        });
      }));
    }).then(function () { return Array.from(feeds); });
  }
  function nameKeys(slot, ctx, node) {
    var stored = node.props && node.props.fields;
    var names = Array.isArray(stored) && stored.length ? stored : ['first', 'last'];
    var row = slot.closest('[data-insp-control]');
    // Advanced checks this same path before it will accept a raw edit.
    var permission = { owner: node.question_id || node, unlocked: !ctx.live };
    row.setAttribute('data-insp-lock-path', 'props.fields'); row.inspectorLock = permission;
    var inputs = [0,1].map(function (i) {
      var owner = document.createElement('label');
      owner.className = 'form-label';
      owner.textContent = i === 0 ? 'First name' : 'Last name';
      slot.appendChild(owner);
      var input = element(owner, 'input', i === 0 ? 'First name answer key' : 'Last name answer key');
      input.value = names[i] || '';
      if (ctx.live) input.setAttribute('disabled', '');
      return input;
    });
    if (ctx.live) {
      var unlock = element(slot, 'button', 'Unlock answer keys');
      unlock.addEventListener('click', function () {
        unlock.disabled = true;
        nameReferences(node, names).then(function (feeds) {
          if (row.inspectorLock !== permission) return;
          var message = feeds.length ? feeds.join('\\n') : 'No offer fields or routing rules use these answer keys.';
          return window.__studio.messages.confirmStep({ title: 'Unlock both name keys?', body: 'Changing keys can break saved connections.', confirm: 'Unlock', cancel: 'Cancel' }).then(function (yes) {
            if (!yes) { return; }
            permission.unlocked = true;
            inputs.forEach(function (input) { input.removeAttribute('disabled'); });
            unlock.hidden = true;
          });
        }).catch(function () { status.textContent = 'Could not check where these answer keys are used. Try again.'; })
          .then(function () { unlock.disabled = false; });
      });
    }
    var status = document.createElement('span'); status.setAttribute('role','alert'); slot.appendChild(status);
    slot.collectField = function (scratch) {
      if (!permission.unlocked) return;
      var keys = inputs.map(function (input) { return input.value.trim(); });
      if (keys[0] === names[0] && keys[1] === (names[1] || '')) return;
      if (keys.some(function (key) { return !key || key.indexOf('__') === 0; }) || keys[0] === keys[1]) {
        status.textContent = 'Enter two different answer keys.'; return;
      }
      status.textContent = ''; writePath(scratch, 'props.fields', keys);
    };
  }
  // These two older looks paint themselves in the visitor and Play packs. The Studio canvas
  // is a same-origin, script-free frame, so draw their resting states on each server repaint.
  function connectCanvas() {
    var frame = document.getElementById('lg-studio-canvas-frame');
    if (!frame || typeof MutationObserver !== 'function') return;
    var watched = null;
    function connect() {
      var doc = frame.contentDocument;
      var region = doc && doc.getElementById('lg-studio-canvas-render');
      // A replaced frame document: stop watching the old region (it is gone with its document).
      if (watched && watched !== region && watched.p04Observer) { watched.p04Observer.disconnect(); watched.p04Observer = null; }
      watched = region || null;
      if (!region || region.p04Observer) return;
      function draw() {
        var names = region.querySelectorAll('.lg-name-group[data-question-id]');
        Array.prototype.forEach.call(names, function (el) {
          if (el.querySelector('[data-lg-preview-full]') || typeof findRef !== 'function') return;
          var ref = findRef(el.getAttribute('data-question-id'));
          var part = ref && ref.node;
          if (part && api.studio && api.studio.selected() === part) part = api.collect(part).record;
          if (!part || !readPath(part, 'props.dyn.input_look.name_full')) return;
          var fields = el.querySelectorAll('label.lg-field');
          if (fields.length !== 2) return;
          var label = doc.createElement('label'); label.className = 'lg-field'; label.setAttribute('data-lg-preview-full','');
          var caption = doc.createElement('span'); caption.className = 'lg-label'; caption.textContent = 'Full name';
          var input = doc.createElement('input'); input.className = 'lg-input'; input.autocomplete = 'name';
          label.append(caption,input); fields[0].before(label); fields[0].hidden = fields[1].hidden = true;
        });
        Array.prototype.forEach.call(region.querySelectorAll('[data-l2-wheel]'), function (el) {
          var native = el.matches('select') ? el : el.querySelector('select.lg-dropdown');
          if (!native || native.previousElementSibling && native.previousElementSibling.classList.contains('lg-l2-wheel')) return;
          var wheel = doc.createElement('span');
          wheel.className = 'lg-l2-wheel'; wheel.setAttribute('role','listbox');
          Array.prototype.forEach.call(native.options, function (item) {
            var option = doc.createElement('span'); option.setAttribute('role','option');
            option.setAttribute('aria-selected',String(item.selected)); option.textContent = item.text; wheel.appendChild(option);
          });
          native.before(wheel); native.setAttribute('aria-hidden','true');
          if (!doc.getElementById('p04-wheel-style')) {
            var css = doc.createElement('style'); css.id='p04-wheel-style';
            css.textContent=${jsonForScriptTag(dropdownWheelCss() + "@media(min-width:481px){.lg-l2-wheel{display:none}}")};
            doc.head.appendChild(css);
          }
        });
      }
      region.p04Observer = new MutationObserver(draw);
      region.p04Observer.observe(region, {childList:true});
      draw();
    }
    frame.addEventListener('load', connect);
    connect();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', connectCanvas);
  else connectCanvas();
  api.widget('${IDS[0]}', {
    populate: function (node, slot, ctx) {
      slot.textContent = '';
      var current = readPath(node, ctx.path);
      var label = slot.closest('[data-insp-control]').querySelector('.form-label').textContent;
      if (Object.prototype.hasOwnProperty.call(drawings, ctx.config.use)) return variant(slot, ctx, node);
      if (ctx.config.use === 'letters') {
        var mark = element(slot, 'input', label);
        mark.type = 'checkbox'; mark.setAttribute('role', 'switch');
        var on = current === 'letters_hyphen_apostrophe';
        mark.checked = on;
        slot.collectField = function (scratch) {
          if (mark.checked !== on) writePath(scratch, ctx.path, mark.checked ? 'letters_hyphen_apostrophe' : undefined);
        };
        return;
      }
      if (ctx.config.use === 'currency') return currency(slot, ctx, current);
      if (ctx.config.use === 'names') return nameKeys(slot, ctx, node);
      if (ctx.config.use === 'bound') {
        var input = element(slot, 'input', label);
        input.setAttribute('type', 'number'); input.setAttribute('step', 'any');
        input.value = current === undefined ? '' : String(current);
        slot.collectField = function (scratch) {
          if (input.validity && input.validity.badInput) return;
          var n = input.value.trim() === '' ? undefined : Number(input.value);
          if (n === undefined || Number.isFinite(n)) writePath(scratch, ctx.path, n);
        };
        return;
      }
      fieldPicker(slot, ctx, node, label, current);
    },
    collect: function (scratch, slot) { slot.collectField(scratch); }
  });`; } },
});

registerInspectorWidget({
  id: IDS[1], lane: "3", owns: ["children"],
  source: { kind: "legacy-dom", selector: "[data-grid-questions-list]", populate: "", collect: "",
    uses: { questions: { roots: ["[data-grid-questions-list]", "[data-grid-questions-empty]",
      "[data-content-questiongrid-block] > .studio-add-ghost-row"], populate: "renderGridQuestionsEditor", direct: true, collect: "" } } },
});

registerInspectorWidget({
  id: IDS[2], lane: "3", owns: [],
  source: { kind: "script", html: () => "", script: `
  var api = window.__LG_INSPECTOR__;
  var formats = ${jsonForScriptTag(formats)};
  function selectBox(slot, label) {
    var select = document.createElement('select'); select.className = 'form-select'; select.setAttribute('aria-label', label);
    slot.appendChild(select); return select;
  }
  function option(select, value, label) {
    var item = document.createElement('option'); item.value = value; item.textContent = label; select.appendChild(item);
  }
  function button(slot, label, action) {
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn-sm btn-outline';
    btn.textContent = label; btn.addEventListener('click', action); slot.appendChild(btn); return btn;
  }
  // Apply the outgoing panel first, as Studio does for its other type swaps.
  function current(draft) {
    var selected = api.studio && api.studio.selected();
    if (!selected || selected.question_id !== draft.question_id) return null;
    if (api.collect(selected).changed) api.select(selected);
    return selected;
  }
  api.widget('${IDS[2]}', {
    populate: function (node, slot, ctx) {
      slot.textContent = '';
      if (ctx.config.use === 'kind') {
        var select = selectBox(slot, 'Kind of answer');
        formats.forEach(function (choice) { option(select, choice.format, choice.label); });
        var old = formats.find(function (choice) { return choice.type === node.type; });
        select.value = old.format;
        select.addEventListener('change', function () {
          var next = formats.find(function (choice) { return choice.format === select.value; });
          if (!next || next === old) return;
          var selected = current(node);
          if (!selected) return;
          // A stored answer_type belongs to the outgoing type. Its absence lets the target catalog supply it.
          if (selected.answer_type !== undefined && selected.answer_type !== next.produces) delete selected.answer_type;
          if (!selected.internal_field && next.format !== 'street_address') selected.internal_field = uniqueFieldName(selected.question_id);
          if (selected.props && next.format !== 'street_address' && selected.type === 'AddressAutocompleteQuestion') delete selected.props.maps;
          var dyn = selected.props && selected.props.dyn;
          if (dyn) {
            if (!['currency','street_address','us_zip'].includes(next.format)) delete dyn.field_appearance;
            else if (dyn.field_appearance) {
              var appearance = dyn.field_appearance;
              // field_appearance is shared with P03's typed questions: drop P03-only members (live line icon).
              Object.keys(appearance).forEach(function (member) {
                if (!['look','icon','icon_colour','text_colour','label','boxes','marker','subtitles'].includes(member)) delete appearance[member];
              });
              if (next.format !== 'currency') delete appearance.icon;
              if (next.format === 'street_address') delete appearance.icon_colour;
              if (appearance.look && !(next.format === 'currency' ? ['above','sign'] : ['above','inside','box','underline']).includes(appearance.look)) delete appearance.look;
              cleanupEmpty(dyn, 'field_appearance');
            }
            if (next.format !== 'currency' && next.format !== 'number') delete dyn.number_look;
            if (dyn.answer_motion && next.format !== 'street_address') {
              delete dyn.answer_motion.lookup_fills_boxes;
              cleanupEmpty(dyn, 'answer_motion');
            }
            // FULL-U4 (sweep B6): the box settings that only one kind allows (l1/inputs.ts: layout of the boxes =
            // Address, Clear (×) button = Date, thousands separators = Amount; Show the town = ZIP) leave with that kind,
            // so switching kind never saves a setting the new kind refuses and has no control for.
            if (dyn.input_look) {
              if (next.format !== 'street_address') delete dyn.input_look.layout_boxes;
              if (next.type !== 'DateQuestion') delete dyn.input_look.clear_button_box;
              if (next.type !== 'CurrencyInputQuestion') delete dyn.input_look.format;
              cleanupEmpty(dyn, 'input_look');
            }
            if (dyn.zip_town && next.type !== 'ZIPInputQuestion') delete dyn.zip_town;
            cleanupEmpty(selected.props, 'dyn');
          }
          api.studio.swapType(selected, next);
        });
      } else if (ctx.config.use === 'search') {
        var input = document.createElement('input'); input.setAttribute('type','checkbox');
        input.setAttribute('aria-label','Search inside the list'); input.checked = node.type === 'SearchableDropdownQuestion';
        slot.appendChild(input);
        input.addEventListener('change', function () {
          var selected = current(node);
          if (selected && input.checked !== (selected.type === 'SearchableDropdownQuestion') && toggleSearchableDropdown(selected)) api.studio.select(selected.question_id);
        });
      } else {
        var picker = selectBox(slot, 'Box to move out');
        picker.setAttribute('data-entry-list', '');
        (node.children || []).forEach(function (child) {
          option(picker, child.question_id, child.props && child.props.label || ({ NameFieldsGroup: 'Name fields', EmailInputQuestion: 'Email', PhoneInputQuestion: 'Phone' })[child.type] || child.type);
        });
        button(slot, 'Ungroup', function () {
          if (!current(node)) return;
          var children = ungroupSelection(node.question_id);
          if (children && children.length) api.studio.select(children[0].question_id);
        });
        button(slot, 'Move a box out', function () {
          if (current(node) && picker.value && moveOutOfContainer(picker.value)) api.studio.select(picker.value);
        });
      }
    }
  });` },
});
