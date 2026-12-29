// Inspector widgets of full-editor slice M01 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./m01-ids.ts, in that order.
//
// r6-m01 — Content › Advanced › Saved looks: "Apply a saved look" and "Save this look" (catalogue 0-shared.js:43).
// The looks are today's named style presets (KV `lg-component-presets`, GET/POST /api/admin/leadgen/component-presets,
// sections-handlers.ts): {name, component_type, overrides, props_subset, look?}. Apply merges a look of the same
// part type onto the part, writing only the keys the look carries (the classic Studio's applyPreset merge, without
// touching anything else on the part). Save stores the part's current look under a name and writes nothing to the
// part. Opening a menu, picking nothing or applying a look the part already has writes nothing.
import { registerInspectorWidget } from "../../adapter";
import { LOOK_OVERRIDE_KEYS, LOOK_PATHS, LOOK_PROP_KEYS, PART_LOOK_FIELDS, WIDGET_ID } from "../../spec/std/M01";
import { rowsFor } from "../../../../../public/leadgen/look/map";

const PRESETS_URL = "/api/admin/leadgen/component-presets";
const titleSizes = rowsFor("part-headline").find(row => row.control === "part-headline/style/size")!.options;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "1",
  owns: LOOK_PATHS,
  source: {
    kind: "script",
    html: () => `<div class="lg-insp-buttons" data-m01-actions>`
      + `<button type="button" class="btn btn-sm btn-outline" data-m01-apply aria-expanded="false">Apply a saved look</button>`
      + `<button type="button" class="btn btn-sm btn-outline" data-m01-save aria-expanded="false">Save this look</button></div>`
      + `<div data-m01-apply-panel hidden><select class="form-select" aria-label="Saved look to apply" data-m01-looks data-entry-list>`
      + `<option value="">Pick a saved look…</option></select></div>`
      + `<div data-m01-save-panel hidden><input class="form-input" type="text" maxlength="64" aria-label="Name of this look" `
      + `placeholder="Name of this look" data-m01-name> `
      + `<button type="button" class="btn btn-sm" data-m01-save-confirm>Save look</button></div>`
      + `<p class="form-help" role="status" data-m01-status></p>`,
    script: `
  var api = window.__LG_INSPECTOR__;
  var overrideKeys = ${JSON.stringify(LOOK_OVERRIDE_KEYS)};
  var propKeys = ${JSON.stringify(LOOK_PROP_KEYS)};
  var partFields = ${JSON.stringify(PART_LOOK_FIELDS)};
  var titleSizes = ${JSON.stringify(titleSizes)};
  var url = ${JSON.stringify(PRESETS_URL)};
  var looks = null, loading = null;
  function own(record, key) { return record != null && Object.prototype.hasOwnProperty.call(record, key); }
  function scalar(value) { return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'; }
  function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function fieldOf(record) {
    return partFields.find(function (field) { return field.type === record.type; });
  }
  // The editor reads a stored text.size back into the named and exact fields. Keep one choice,
  // with the exact value winning on an older title that carries both.
  function choiceOf(record, field) {
    var dyn = record.props && record.props.dyn;
    var group = dyn && dyn[field.group] || {};
    if (field.group === 'button_look') return scalar(group.look) ? { look: group.look } : null;
    var px = group.size_px;
    if (px == null && group.size == null && record.look && record.look.headline) px = record.look.headline['text.size'];
    if (scalar(px)) {
      var name = Object.keys(titleSizes).find(function (key) { return titleSizes[key]['text.size'] === px; });
      return name ? { size: name } : { size_px: px };
    }
    return scalar(group.size) ? { size: group.size } : null;
  }
  // The same scalar maps as parsePresetScalarMap, plus the part's own style choice when set.
  function lookOf(record) {
    var overrides = {}, props = {};
    var ov = record && object(record.design_overrides) ? record.design_overrides : {};
    var pr = record && object(record.props) ? record.props : {};
    overrideKeys.forEach(function (key) { if (own(ov, key) && scalar(ov[key])) overrides[key] = ov[key]; });
    propKeys.forEach(function (key) { if (own(pr, key) && scalar(pr[key])) props[key] = pr[key]; });
    var result = { component_type: record && record.type, overrides: overrides, props_subset: props };
    var field = record && fieldOf(record);
    var choice = field && choiceOf(record, field);
    if (choice) result.look = choice;
    return result;
  }
  // One change per setting: [top-level group or part field, key, value].
  function writesOf(record, look) {
    var writes = [];
    function add(group, keys, values) {
      if (!object(values)) return;
      keys.forEach(function (key) {
        if (!own(values, key) || !scalar(values[key])) return;
        var parent = record && object(record[group]) ? record[group] : null;
        if (parent && own(parent, key) && parent[key] === values[key]) return;
        writes.push([group, key, values[key]]);
      });
    }
    if (!record || !look || record.type !== look.component_type) return writes;
    add('design_overrides', overrideKeys, look.overrides);
    add('props', propKeys, look.props_subset);
    var field = fieldOf(record);
    if (field && object(look.look)) {
      var key = field.keys.find(function (k) { return own(look.look, k) && scalar(look.look[k]); });
      var current = choiceOf(record, field);
      if (key && (!current || current[key] !== look.look[key])) writes.push([field, key, look.look[key]]);
    }
    return writes;
  }
  function settingCount(look) {
    return Object.keys(look.overrides || {}).length + Object.keys(look.props_subset || {}).length + Object.keys(look.look || {}).length;
  }
  function plural(n) { return n + (n === 1 ? ' setting' : ' settings'); }
  function load() {
    if (looks) return Promise.resolve(looks);
    if (loading) return loading;
    var request;
    try {
      request = fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } });
    } catch (error) { request = Promise.reject(error); }
    loading = Promise.resolve(request).then(function (response) {
      if (!response.ok) throw new Error('Saved looks could not be loaded.');
      return response.json();
    }).then(function (body) {
      looks = body && Array.isArray(body.items) ? body.items : [];
      return looks;
    });
    loading.then(function () { loading = null; }, function () { loading = null; });
    return loading;
  }

  api.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var applyButton = slot.querySelector('[data-m01-apply]');
      var saveButton = slot.querySelector('[data-m01-save]');
      var applyPanel = slot.querySelector('[data-m01-apply-panel]');
      var savePanel = slot.querySelector('[data-m01-save-panel]');
      var select = slot.querySelector('[data-m01-looks]');
      var name = slot.querySelector('[data-m01-name]');
      var status = slot.querySelector('[data-m01-status]');
      var node, applied = [];
      function say(text) { status.textContent = text; }
      function show(panel, button, open) {
        panel.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
      }
      function closePanels() { show(applyPanel, applyButton, false); show(savePanel, saveButton, false); }
      slot.inspectorPopulateLooks = function (record) {
        if (node !== record) applied = [];
        node = record;
        closePanels();
        say('');
      };
      slot.inspectorCollectLooks = function (scratch) {
        applied.forEach(function (look) {
          writesOf(scratch, look).forEach(function (write) {
            var field = write[0];
            if (object(field)) {
              var props = scratch.props || (scratch.props = {});
              var dyn = props.dyn || (props.dyn = {});
              var group = dyn[field.group] || (dyn[field.group] = {});
              field.keys.forEach(function (key) { delete group[key]; });
              group[write[1]] = write[2];
              // As in syncPair, keep the exact read-back field in step until Save files it in text.size.
              if (write[1] === 'size' && own(titleSizes, write[2]) && scratch.look && scratch.look.headline && scratch.look.headline['text.size'] != null) {
                group.size_px = titleSizes[write[2]]['text.size'];
              }
              return;
            }
            if (!object(scratch[write[0]])) scratch[write[0]] = {};
            scratch[write[0]][write[1]] = write[2];
          });
        });
      };
      // The part as it stands now, with every unsaved edit (the Raw part data widget's idiom, widgets/advanced.ts).
      // Reading never changes what this control has applied.
      function current() {
        var selected = api.studio && api.studio.selected && api.studio.selected();
        var record = selected || node;
        if (!record) return null;
        if (api.collect) {
          var result = api.collect(record);
          return result && result.record ? result.record : record;
        }
        return record;
      }
      // Earlier Applies that no longer show as unsaved changes were saved or discarded: start over from the part.
      function pending() {
        if (!api.changes) return applied.length > 0;
        return api.changes().some(function (change) { return change && change.control === ctx.controlId; });
      }
      function fill(list, record) {
        Array.prototype.slice.call(select.querySelectorAll('option'), 1).forEach(function (option) { select.removeChild(option); });
        var mine = list.filter(function (look) { return look && look.component_type === record.type; });
        mine.forEach(function (look) {
          var option = document.createElement('option');
          var inUse = settingCount(look) > 0 && writesOf(record, look).length === 0;
          option.value = look.name;
          option.textContent = look.name + ' (' + plural(settingCount(look)) + ')' + (inUse ? ' · in use' : '');
          select.appendChild(option);
        });
        select.value = '';
        return mine;
      }
      applyButton.addEventListener('click', function () {
        if (!applyPanel.hidden) { closePanels(); say(''); return; }
        closePanels();
        show(applyPanel, applyButton, true);
        say('Loading saved looks…');
        load().then(function (list) {
          var record = current();
          if (!record) return;
          var mine = fill(list, record);
          say(mine.length ? 'Pick a look to apply it to this part.'
            : 'No saved looks for this kind of part yet. Use “Save this look” to keep this one.');
        }, function (error) { say((error && error.message) || 'Saved looks could not be loaded.'); });
      });
      function drafting(event) { event.stopPropagation(); }
      select.addEventListener('input', drafting);
      select.addEventListener('change', function (event) {
        event.stopPropagation();
        var picked = select.value;
        select.value = '';
        if (!picked || !looks) return;
        var look = null;
        looks.forEach(function (item) { if (item && item.name === picked) look = item; });
        var record = current();
        if (!look || !record) return;
        var writes = writesOf(record, look);
        if (!writes.length) { say('This part already has the look “' + look.name + '”.'); return; }
        if (applied.length && !pending()) applied = [];
        applied.push(look);
        api.onInput(ctx.controlId);
        if (look.look && api.reread) api.reread(node);
        fill(looks, current());
        say('Applied “' + look.name + '”: ' + plural(writes.length) + ' changed. Save to keep it.');
      });
      saveButton.addEventListener('click', function () {
        if (!savePanel.hidden) { closePanels(); say(''); return; }
        closePanels();
        show(savePanel, saveButton, true);
        say('');
        if (name.focus) name.focus();
      });
      name.addEventListener('input', drafting);
      name.addEventListener('change', drafting);
      slot.querySelector('[data-m01-save-confirm]').addEventListener('click', function () {
        var title = String(name.value || '').trim();
        if (!title) { say('Give the look a name first.'); return; }
        if (title.length > 64) { say('Use a name of 64 characters or fewer.'); return; }
        var record = current();
        if (!record) return;
        var payload = lookOf(record);
        payload.name = title;
        say('Saving…');
        load().catch(function () { return []; }).then(function (list) {
          var taken = list.filter(function (look) { return look && look.name === title; })[0];
          return (taken ? window.__studio.messages.confirmStep({ title: 'Replace the saved look “' + title + '”?', body: taken.component_type === record.type ? 'The old one is gone for good.' : 'The old one is for another kind of part.', confirm: 'Replace', cancel: 'Cancel' }) : Promise.resolve(true)).then(function (yes) {
            if (!yes) { say('Not saved.'); return; }
            return fetch(url, {
              method: 'POST', credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
              body: JSON.stringify(payload)
            }).then(function (response) {
              return response.json().then(function (body) { return { ok: response.ok, body: body }; });
            }).then(function (result) {
              if (!result.ok) {
                var fields = (result.body && result.body.fields) || {};
                var reasons = Object.keys(fields).map(function (key) { return fields[key]; });
                say('The look was not saved. ' + (reasons.length ? reasons.join(' ') : (result.body && result.body.error) || ''));
                return;
              }
              if (result.body && Array.isArray(result.body.items)) looks = result.body.items;
              name.value = '';
              closePanels();
              say('Saved “' + title + '” (' + plural(settingCount(payload)) + '). It is listed under “Apply a saved look” for this kind of part.');
            });
          });
        }).catch(function () { say('The look was not saved. Check the connection and try again.'); });
      });
    },
    populate: function (record, slot) {
      if (slot.inspectorPopulateLooks) slot.inspectorPopulateLooks(record);
    },
    collect: function (scratch, slot) {
      if (slot.inspectorCollectLooks) slot.inspectorCollectLooks(scratch);
    }
  });`,
  },
});
