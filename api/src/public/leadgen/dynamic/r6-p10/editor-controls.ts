import { FUNNEL_TOKEN_ROLE_LABELS } from "../../designs/theme";

export const controlsScript = `
  var p10Inspector = window.__LG_INSPECTOR__;
  var p10Roles = ${JSON.stringify(FUNNEL_TOKEN_ROLE_LABELS)};
  function p10Element(parent, tag, label) {
    var el = document.createElement(tag);
    if (label !== undefined) el.textContent = label;
    parent.appendChild(el);
    return el;
  }
  function p10Option(el, value, label) {
    var item = p10Element(el, 'option', label);
    item.setAttribute('value', value);
    return item;
  }
  function p10Select(parent, label) {
    var wrapper = p10Element(parent, 'label');
    p10Element(wrapper, 'span', label).className = 'form-label';
    var select = p10Element(wrapper, 'select');
    select.className = 'form-select';
    select.setAttribute('aria-label', label);
    return select;
  }
  function p10Chips(slot, options, stored, change) {
    var row = p10Element(slot, 'div');
    row.className = 'studio-segmented lg-insp-chips';
    options.forEach(function (option) {
      var button = p10Element(row, 'button', option[0]);
      button.setAttribute('type', 'button');
      button.setAttribute('data-insp-option', option[0]);
      button.setAttribute('aria-pressed', String(stored === option[1]));
      button.addEventListener('click', function () {
        row.querySelectorAll('button').forEach(function (other) {
          other.setAttribute('aria-pressed', String(other === button));
        });
        change(option[1]);
      });
    });
  }
  function p10Role(parent, label, stored, fallback, change) {
    var sel = p10Select(parent, label);
    sel.setAttribute('data-insp-colour-pick', '');
    p10Option(sel, '', fallback);
    Object.keys(p10Roles).forEach(function (role) { p10Option(sel, role, p10Roles[role]); });
    p10Inspector.setColour(sel, stored || '');
    // The per-bar rows can be rebuilt after the panel has finished populating.
    colourTools(sel);
    sel.addEventListener('change', function () { change(sel.value || undefined); });
    return sel;
  }
  function p10View(record, slot, ctx) {
    slot.textContent = '';
    return slot.p10View = { id: record.question_id, record: record, config: ctx.config, edits: new Map() };
  }
  function p10Edit(view, path, value, fallback) {
    var initial = readPath(view.record, path);
    if (JSON.stringify(initial === undefined ? fallback : initial) === JSON.stringify(value)) view.edits.delete(path);
    else view.edits.set(path, value);
  }
  function p10Collect(record, slot) {
    var view = slot.p10View;
    if (!view || view.id !== record.question_id) return;
    view.edits.forEach(function (value, path) {
      var parent = view.config.parent;
      if (value !== undefined && parent && readPath(record, parent.path) === undefined) writePath(record, parent.path, cloneRecord(parent.value));
      writePath(record, path, value);
    });
  }
`;

// The card buttons invoke the same tree operations as the Studio toolbar, including
// its depth, row and history handling. No setting is stored on the selected part.
export const visualWidgetScript = controlsScript + `
  function cardControl(record, slot, ctx) {
    var id = record.question_id;
    var ref = typeof findRef === 'function' && findRef(id);
    var inCard = !!(ref && ref.parent && ref.parent.type === 'CardPanel');
    var chips = ctx.controlId.indexOf('part-bars-chart/') === 0 || ctx.controlId.indexOf('part-scale/') === 0;
    var options = chips ? [['None', false], ['Card', true]] : [['Put it in a card', true], ['Take it out of the card', false]];
    p10Chips(slot, options, inCard, function (wantCard) {
      var current = typeof findRef === 'function' && findRef(id);
      if (!current || (current.parent && current.parent.type === 'CardPanel' || false) === wantCard) return;
      var selected = typeof selectedNode === 'function' && selectedNode();
      if (!selected || selected.question_id !== id) return;
      if (p10Inspector.collect(selected).changed) p10Inspector.select(selected);
      if (wantCard) {
        if (!wrapSelection(id, 'CardPanel')) return;
      } else if (current.parent.children.length === 1) {
        ungroupSelection(current.parent.question_id);
      } else {
        moveOutOfContainer(id);
      }
      selectComponent(id);
    });
  }

  function zoneMessages(record, slot, view) {
    var parent = view.config.parent;
    var scale = readPath(record, 'props.scale') || parent.value;
    var path = 'props.scale.zone_messages';
    var saved = scale.zone_messages || [];
    var table = p10Element(slot, 'table');
    var header = p10Element(p10Element(table, 'thead'), 'tr');
    p10Element(header, 'th', 'Zone');
    p10Element(header, 'th', 'Message');
    var body = p10Element(table, 'tbody');
    scale.zones.forEach(function (zone, index) {
      var row = p10Element(body, 'tr');
      p10Element(row, 'th', zone.label).setAttribute('scope', 'row');
      var field = p10Element(p10Element(row, 'td'), 'textarea');
      field.className = 'form-input';
      field.setAttribute('aria-label', zone.label);
      field.setAttribute('data-p10-zone', String(index));
      field.setAttribute('maxlength', '500');
      var message = saved.find(function (entry) { return entry.zone === index; });
      field.value = message ? message.message : '';
      field.addEventListener('input', function () {
        var messages = (view.edits.has(path) ? view.edits.get(path) : saved) || [];
        var next = messages.slice();
        var at = next.findIndex(function (item) { return item.zone === index; });
        if (at !== -1 && !field.value) next.splice(at, 1);
        else if (at !== -1) next[at] = Object.assign({}, next[at], { message: field.value });
        else if (field.value) next.push({ zone: index, message: field.value });
        p10Edit(view, path, next.length || scale.zone_messages ? next : undefined);
      });
    });
  }

  function ringCentre(record, slot, view, ctx) {
    var ring = readPath(record, 'props.ring') || {};
    var mode = ring.picture ? 'picture' : ring.emoji !== undefined ? 'emoji' : 'none';
    var content;
    function choose(kind, value) {
      view.edits.clear();
      p10Edit(view, 'props.ring.emoji', kind === 'emoji' ? value : undefined);
      p10Edit(view, 'props.ring.picture', kind === 'picture' ? value : undefined);
      p10Inspector.onInput(ctx.controlId);
    }
    function show() {
      content.textContent = '';
      if (mode === 'none') return;
      var field = p10Element(content, 'input');
      field.className = 'form-input';
      field.setAttribute('type', mode === 'emoji' ? 'text' : 'hidden');
      field.setAttribute('aria-label', mode === 'emoji' ? 'Emoji' : 'Picture');
      field.setAttribute('maxlength', mode === 'emoji' ? '16' : '300');
      field.value = (view.edits.has('props.ring.' + mode) ? view.edits.get('props.ring.' + mode) : ring[mode]) || '';
      if (mode === 'emoji') {
        field.addEventListener('input', function () { if (field.value) choose('emoji', field.value); });
        return;
      }
      if (field.value) {
        var image = p10Element(content, 'img');
        image.className = 'lg-choice-thumb';
        image.alt = '';
        image.src = '/media/' + field.value.split('/').map(encodeURIComponent).join('/');
      }
      var button = p10Element(content, 'button', 'Choose picture');
      button.setAttribute('type', 'button');
      button.addEventListener('click', function () {
        p10Inspector.studio.openMediaPicker({ input: field, onpick: function () {
          if (slot.p10View !== view || mode !== 'picture' || !field.value) return;
          choose('picture', field.value);
          show();
        } });
      });
    }
    p10Chips(slot, [['Nothing', 'none'], ['Emoji', 'emoji'], ['Picture', 'picture']], mode, function (next) {
      mode = next;
      if (mode === 'none') choose('none');
      else if (ring[mode]) choose(mode, ring[mode]);
      show();
    });
    content = p10Element(slot, 'div');
    show();
  }

  p10Inspector.widget('r6-p10', {
    populate: function (record, slot, ctx) {
      var view = p10View(record, slot, ctx), config = ctx.config;
      if (config.mode === 'card') { cardControl(record, slot, ctx); return; }
      if (config.mode === 'ring-centre') { ringCentre(record, slot, view, ctx); return; }
      if (config.mode === 'zone-messages') { zoneMessages(record, slot, view); return; }
      var saved = readPath(record, config.path);
      if (config.mode === 'axis') {
        var options = [['Months between the dates', 'months'], ['Weeks', 'weeks'], ['Nothing', 'none']];
        var fallback = readPath(record, 'props.axis_ticks.weeks') ? 'weeks' : 'months';
        p10Chips(slot, options, saved || fallback, function (v) {
          p10Edit(view, config.path, v, fallback);
          p10Inspector.onInput(ctx.controlId);
        });
      } else if (config.mode === 'toggle') {
        var toggle = p10Element(slot, 'input');
        toggle.setAttribute('type', 'checkbox');
        toggle.setAttribute('role', 'switch');
        toggle.setAttribute('aria-label', slot.closest('[data-insp-control]').querySelector('.form-label').textContent);
        toggle.checked = typeof saved === 'boolean' ? saved : config.fallback;
        toggle.addEventListener('change', function () { p10Edit(view, config.path, toggle.checked, config.fallback); });
      }
    },
    collect: p10Collect
  });`;
