import type { InspectorWidgetDef } from "../../../../admin/leadgen/inspector/types";
import { pictureGeneratorScript } from "./picture-generator";
import { answerPictureEditorScript } from "./picture-rows";
import { PICTURE_PX_MAX } from "./picture-size";

export const pictureWidget: InspectorWidgetDef = {
  id: "r6-p05-2", lane: "4", owns: [],
  source: {
    kind: "script", html: () => "",
    script: String.raw`
  var photoEditor = window.__LG_INSPECTOR__;
  var pictureGroup = 'props.dyn.picture.', mediaPath = 'props.dyn.media', actionPath = 'props.dyn.button_action';
  function photoEl(tag, text) {
    var el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function photoInput(slot, label, type, attr) {
    var wrapper = photoEl('label', label + ' '), el = photoEl('input');
    el.type = type; el.setAttribute('type', type); el.setAttribute(attr, '');
    el.className = type === 'checkbox' ? 'form-check-input' : 'form-input';
    el.setAttribute('aria-label', label); wrapper.appendChild(el); slot.appendChild(wrapper);
    return el;
  }
  function photoButton(host, label, click) {
    var el = photoEl('button', label); el.setAttribute('type', 'button'); el.className = 'btn btn-sm btn-outline';
    el.addEventListener('click', click); host.appendChild(el); return el;
  }
  function photoOption(select, value, label) {
    var el = photoEl('option', label); el.value = value; el.setAttribute('value', value); select.appendChild(el);
  }
  function photoSelect(host, label) {
    var wrap = photoEl('label', label + ' '), el = photoEl('select'); el.className = 'form-select';
    el.setAttribute('aria-label', label); wrap.appendChild(el); host.appendChild(wrap); return el;
  }
  function photoChoices(host, labels, onPick) {
    var buttons = labels.map(function (label) { return photoButton(host, label, function () { paint(label); onPick(label); }); });
    function paint(selected) {
      buttons.forEach(function (button, index) { button.setAttribute('aria-pressed', String(labels[index] === selected)); });
    }
    return paint;
  }
  function pickerJson(url, body) {
    var init = { credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body) { init.method = 'POST'; init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch(url, init).then(function (reply) { return reply.json().then(function (data) {
      if (!reply.ok) throw new Error(data.error || 'The request failed.');
      return data;
    }); });
  }
  function loadPicturePopups(ctx) {
    return p05QuoteIds(ctx).then(function (ids) {
      return Promise.all(ids.map(function (id) { return pickerJson('/api/admin/leadgen/dyn/l7/popups?quote=' + encodeURIComponent(id)); }));
    }).then(function (results) {
      var unique = new Map(); results.forEach(function (data) { data.items.forEach(function (item) { unique.set(item.section_public_id, item.name); }); });
      return unique;
    });
  }
  function mountPixels(slot, axis) {
    var entry = slot.closest('[data-insp-entry]');
    var size = entry.querySelector('[data-insp-covers="part-picture/style/' + axis + '"]');
    var input = photoEl('input');
    input.setAttribute('type', 'number');
    input.setAttribute('aria-label', 'Exact ' + axis);
    input.setAttribute('min', '1');
    input.setAttribute('max', '${PICTURE_PX_MAX}');
    input.setAttribute('step', '1');
    input.className = 'form-input';
    slot.appendChild(input);
    slot.appendChild(photoEl('span', ' px'));
    // Size chips, canvas drags and typed pixels share a single draft and writer.
    size.picturePixels = input;
    function edit() {
      if (input.value && (!Number.isInteger(Number(input.value)) || Number(input.value) < 1 ||
          Number(input.value) > ${PICTURE_PX_MAX})) { input.reportValidity(); return; }
      size.setPicturePixels(input.value ? { custom_px: Number(input.value), exact: true } : undefined);
    }
    input.addEventListener('input', edit);
    input.addEventListener('change', edit);
    slot.readPhoto = function (record) {
      var value = readPath(record, 'design_overrides.size.' + axis);
      input.value = value && typeof value.custom_px === 'number' ? String(value.custom_px) : '';
    };
    slot.savePhoto = function () {};
  }
  function mountTap(slot, ctx) {
    var link, popup, generation = 0, edited = false, selected, status;
    var kinds = { 'Nothing': '', 'Open a link': 'link', 'Open a pop-up': 'popup_open', 'Go to the next screen': 'continue' };
    var paint = photoChoices(slot, Object.keys(kinds), function (label) {
      selected = kinds[label]; edited = true; show(); photoEditor.onInput(ctx.controlId);
      if (selected === 'link') link.focus();
    });
    link = photoInput(slot, 'Web address', 'text', 'data-p05-link');
    popup = photoSelect(slot, 'Pop-up'); status = photoEl('p'); status.setAttribute('role', 'status'); slot.appendChild(status);
    function show() {
      link.parentNode.hidden = selected !== 'link'; popup.parentNode.hidden = status.hidden = selected !== 'popup_open';
      paint(Object.keys(kinds).find(function (label) { return selected === kinds[label]; }));
    }
    function targetChanged() { edited = true; }
    link.addEventListener('input', targetChanged); link.addEventListener('change', targetChanged); popup.addEventListener('change', targetChanged);
    slot.readPhoto = function (rec) {
      var value = readPath(rec, actionPath) || {}, id = ++generation;
      edited = false; selected = value.do || ''; link.value = value.links && value.links.other || '';
      popup.textContent = ''; photoOption(popup, '', 'Choose a pop-up');
      if (value.popup) photoOption(popup, value.popup, value.popup);
      popup.value = value.popup || ''; show();
      // Fetch on selection, including a saved pop-up. A fresh populate invalidates older requests.
      var requested = false;
      function load() {
        if (id !== generation || requested || selected !== 'popup_open') return;
        requested = true; status.textContent = 'Loading pop-ups…';
        loadPicturePopups(ctx).then(function (items) {
          if (id !== generation) return;
          var keep = popup.value; popup.textContent = ''; photoOption(popup, '', 'Choose a pop-up');
          if (keep && !items.has(keep)) photoOption(popup, keep, keep + ' (stored)');
          items.forEach(function (name, key) { photoOption(popup, key, name); }); popup.value = keep;
          status.textContent = items.size ? '' : 'No pop-ups are used by this funnel.';
        }).catch(function (error) { if (id === generation) { requested = false; status.textContent = error.message; } });
      }
      slot.loadP05Target = load; load();
    };
    slot.addEventListener('click', function () { if (slot.loadP05Target) slot.loadP05Target(); });
    slot.savePhoto = function (scratch) {
      if (!edited) return;
      var old = readPath(scratch, actionPath);
      if (!selected) { writePath(scratch, actionPath, undefined); return; }
      var next = old && old.do === selected ? Object.assign({}, old) : { do: selected };
      if (selected === 'link') next.links = Object.assign({}, next.links, { other: link.value.trim() });
      if (selected === 'popup_open') next.popup = popup.value;
      writePath(scratch, actionPath, next);
    };
  }
  // Brief step 29 (C-15): Show is the one Picture / Site logo / Video / Moving picture choice. The shared media widget's
  // own kind radios repeat it, so they are hidden and follow Show; the catalogue's Video file and Play in a loop rows
  // (the media widget's covered rows) are the video's only file box.
  function mediaGroupOf(slot) {
    var panel = slot.closest('[data-insp-entry]');
    return panel && panel.querySelector('[data-insp-widget-slot="media"] [data-insp-media-group]');
  }
  function hideMediaKinds(slot) {
    var group = mediaGroupOf(slot), radios = group && group.querySelector('[role="radiogroup"]');
    if (radios) radios.hidden = true;
    return group;
  }
  function followShow(slot, kind) {
    var group = hideMediaKinds(slot);
    var radio = group && group.querySelector('input[type="radio"][value="' + kind + '"]');
    if (!radio || radio.checked) return !!radio;
    Array.prototype.forEach.call(group.querySelectorAll('input[type="radio"]'), function (item) { item.checked = item === radio; });
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function mountSource(slot, ctx) {
    var source, edited = false, followed = false;
    var kinds = { 'Picture': 'picture', 'Site logo': 'picture', 'Video': 'video', 'Moving picture': 'moving' };
    var art = { 'Success tick': 'success_tick', 'Gift cards': 'gift_cards', 'Reward steps': 'reward_steps' };
    var options = Object.keys(kinds).concat(Object.keys(art));
    var paint = photoChoices(slot, options, function (value) {
      source = value; edited = true;
      followed = followShow(slot, kinds[value] || 'picture');
      photoEditor.onInput(ctx.controlId);
    });
    slot.readPhoto = function (rec) {
      var media = readPath(rec, mediaPath) || {}; edited = false; followed = false;
      source = readPath(rec, 'props.source') === 'auto_logo' ? 'Site logo' : media.kind === 'video' ? 'Video' : media.kind === 'moving' ? 'Moving picture' : 'Picture';
      source = Object.keys(art).find(function (label) { return art[label] === readPath(rec, 'props.source'); }) || source;
      paint(source);
      hideMediaKinds(slot);
    };
    slot.savePhoto = function (scratch) {
      if (!edited) return;
      var old = readPath(scratch, mediaPath), props = scratch.props || {};
      if (source === 'Site logo' || art[source]) { writePath(scratch, 'props.source', art[source] || 'auto_logo'); writePath(scratch, mediaPath, undefined); return; }
      if (props.source && props.source !== 'media') writePath(scratch, 'props.source', 'media');
      // The media widget (now on the same kind) writes props.dyn.media with its own Video file and loop.
      if (followed) return;
      if (source === 'Picture') { writePath(scratch, mediaPath, undefined); return; }
      writePath(scratch, mediaPath, Object.assign({}, old, { kind: kinds[source] }));
    };
  }
  function mountCrop(slot, ctx) {
    var draft, original, fields = {}, panel = photoEl('div');
    var toggle = photoButton(slot, 'Crop and focus point', function () { panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden)); });
    slot.appendChild(panel); panel.hidden = true;
    var photo = photoEl('img'); photo.setAttribute('alt', 'Click to set the focus point'); photo.style.maxWidth = '100%'; panel.appendChild(photo);
    var labels = { x: 'Left (%)', y: 'Top (%)', w: 'Width (%)', h: 'Height (%)', focusX: 'Focus across (%)', focusY: 'Focus down (%)' };
    function paint() {
      Object.keys(fields).forEach(function (key) {
        var value = key === 'focusX' ? draft.focus && draft.focus.x : key === 'focusY' ? draft.focus && draft.focus.y : draft[key];
        fields[key].value = value === undefined ? '' : String(Math.round(value * 100000) / 1000);
      });
    }
    function change(key) {
      var input = fields[key], value = Number(input.value) / 100;
      if (input.value === '' || !Number.isFinite(value)) return;
      if (key === 'focusX' || key === 'focusY') {
        draft.focus = Object.assign({ x: 0.5, y: 0.5 }, draft.focus);
        draft.focus[key === 'focusX' ? 'x' : 'y'] = value;
      } else {
        var rect = { x: 0, y: 0, w: 1, h: 1 };
        Object.keys(rect).forEach(function (name) { if (draft[name] === undefined) draft[name] = rect[name]; });
        draft[key] = value;
      }
    }
    Object.keys(labels).forEach(function (key) {
      var input = fields[key] = photoInput(panel, labels[key], 'number', 'data-p05-crop');
      input.setAttribute('data-p05-crop', key); input.min = '0'; input.max = '100'; input.step = 'any';
      input.addEventListener('input', function () { change(key); }); input.addEventListener('change', function () { change(key); });
    });
    photo.addEventListener('click', function (event) {
      var box = photo.getBoundingClientRect(); if (!box.width || !box.height) return;
      function fraction(n) { return Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000; }
      draft.focus = { x: fraction((event.clientX - box.left) / box.width), y: fraction((event.clientY - box.top) / box.height) };
      paint(); photoEditor.onInput(ctx.controlId);
    });
    photoButton(panel, 'Clear crop and focus', function () { draft = {}; paint(); photoEditor.onInput(ctx.controlId); });
    slot.readPhoto = function (rec) {
      original = readPath(rec, pictureGroup + 'crop'); draft = original ? JSON.parse(JSON.stringify(original)) : {}; paint();
      var src = readPath(rec, 'props.logoMediaId'); photo.hidden = !src;
      if (src && typeof mediaSrc === 'function') photo.setAttribute('src', mediaSrc(src));
    };
    slot.savePhoto = function (scratch) {
      if (JSON.stringify(draft) === JSON.stringify(original || {})) return;
      writePath(scratch, pictureGroup + 'crop', Object.keys(draft).length ? draft : undefined);
    };
  }
  function mountToggle(slot, ctx, answers) {
    var label = answers ? 'Picture changes with an answer' : 'Sound off, plays by itself';
    var path = answers ? pictureGroup + 'picture_changes' : 'props.dyn.picture_playback';
    var el = photoInput(slot, label, 'checkbox', answers ? 'data-p05-changes' : 'data-p05-sound');
    // The enclosing inspector already renders the control label.
    el.parentNode.removeChild(el.parentNode.firstChild);
    slot.readPhoto = function (rec) { el.checked = answers ? readPath(rec, path) === true : readPath(rec, path) !== false; };
    slot.savePhoto = function (scratch) {
      var current = readPath(scratch, path);
      if (el.checked === (answers ? current === true : current !== false)) return;
      writePath(scratch, path, answers ? (el.checked || undefined) : (el.checked ? undefined : false));
      if (answers && !el.checked) writePath(scratch, pictureGroup + 'per_answer', undefined);
    };
  }
` + answerPictureEditorScript + pictureGeneratorScript + String.raw`
  photoEditor.widget('r6-p05-2', {
    mount: function (slot, ctx) {
      var mode = ctx.config.mode;
      if (mode === 'width' || mode === 'height') mountPixels(slot, mode);
      if (mode === 'tap') mountTap(slot, ctx);
      if (mode === 'show') mountSource(slot, ctx);
      if (mode === 'crop') mountCrop(slot, ctx);
      if (mode === 'changes' || mode === 'sound') mountToggle(slot, ctx, mode === 'changes');
      if (mode === 'rows') mountPhotoRows(slot, ctx);
      if (mode === 'make') mountPhotoMake(slot, ctx);
    },
    populate: function (rec, slot) { slot.readPhoto(rec); },
    collect: function (scratch, slot) { slot.savePhoto(scratch); }
  });`,
  },
};
