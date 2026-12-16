import { FUNNEL_TOKEN_ROLES, FUNNEL_TOKEN_ROLE_LABELS, THEME_HEADLINE_PX_OPTIONS } from "../../../../public/leadgen/designs/theme";
import { PICTURE_PX_MAX } from "../../../../public/leadgen/dynamic/r6-p05/picture-size";

// Runs inside the exact-style widget. The catalogue defines a single row
// and names its existing input bindings. A row can have a legacy value, a
// drag value, and a per-device override. Only edits touch those bindings.
export const styleInputs = String.raw`
  var tokenLabels = ${JSON.stringify(Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, FUNNEL_TOKEN_ROLE_LABELS[role]])))};
  var headingSizes = ${JSON.stringify(THEME_HEADLINE_PX_OPTIONS)};
  function canStore(n, rule) {
    return !rule || n >= (rule.min ?? -Infinity) && n <= (rule.max ?? Infinity) &&
      (!rule.step || Number.isInteger((n - (rule.min || 0)) / rule.step));
  }
  // Keep the existing input (and its native validation and save events).
  // Percentages and the other device share this field via the exact draft.
  function linkLength(view, field, role, property, name) {
    var input = field.querySelector('[data-insp-input]');
    if (!input || input.disabled) return;
    var row = input.parentNode, suffix = row.querySelector('.form-help');
    var nativeWide = name.endsWith('/width-on-desktop');
    var binding = data.bindings[name], rule = binding?.number;
    var before = input.value;
    function saved() { return view.values[role] || {}; }
    // The old pop-up value caps the dialog in the interactive runtime
    // only. It can still be edited on existing pop-ups. Newly entered
    // dimensions must reach the editable canvas as well.
    var native = saved()[property + (nativeWide ? 'Desktop' : '')] === undefined &&
      (binding?.path !== 'dyn.popups.width_desktop' || !!before) &&
      binding?.path !== 'props.addon_look.button_width_px';
    var wide = saved()[property] === undefined && (nativeWide || saved()[property + 'Desktop'] !== undefined);
    function key() { return property + (wide ? 'Desktop' : ''); }
    function display() {
      var value = saved()[key()];
      return value === undefined && wide === nativeWide && before ? before + 'px' : value;
    }
    if (suffix) remove(suffix);
    row.className = 'lg-exact-length';
    row.setAttribute('data-exact-property',property);
    var unit = select(row,definitions[property].label + ' unit',{px:'px','%':'%'},'px',function () { change(); });
    var desktop = button(row,'Desktop',function () { wide = !wide; refresh(); },wide);
    desktop.className = 'lg-exact-device';
    field.inspectorPreset = function () { return before; };
    function refresh(active) {
      if (active === input) return;
      var value = display();
      unit.value = value?.endsWith('%') ? '%' : 'px';
      input.value = value ? String(parseFloat(value)) : '';
      desktop.setAttribute('aria-pressed',String(wide));
    }
    function change(event) {
      var value = input.value;
      // A frame's structural minimum still belongs to the frame validator.
      var belowMinimum = binding?.owner === 'frame' && Number(value) < rule?.min;
      if (value !== '' && (Number(value) < 0 || Number(value) > 99999 || !Number.isFinite(Number(value)))) return;
      claim(view,role,[key()]);
      // The responsive pair is atomic. A native desktop declaration cannot
      // outrank an exact base in a named layer. Move it with the base, even
      // if the desktop number was entered first or on an earlier visit.
      var useNative = wide === nativeWide && unit.value === 'px' && native &&
        !(nativeWide && saved()[property] !== undefined) &&
        (value === '' || belowMinimum || canStore(Number(value),rule));
      if (useNative) {
        before = value;
        clear(view,role,[key()]);
        if (!event) onInput(name);
      } else {
        if (event) stop(event);
        var group = saved(), previous = before;
        if (wide === nativeWide || nativeWide && value !== '') {
          before = '';
          if (previous) {
            if (nativeWide && !wide && group[property + 'Desktop'] === undefined) group[property + 'Desktop'] = previous + 'px';
            onInput(name);
          }
        }
        if (value === '') clear(view,role,[key()]);
        else {
          view.values[role] = group;
          group[key()] = Number(value) + unit.value;
          onInput(view.id);
        }
      }
      view.sync(input);
    }
    unit.addEventListener('change',stop);
    unit.addEventListener('input',stop);
    input.addEventListener('input',change);
    input.addEventListener('change',change);
    refresh();
    view.links.push({box:row,refresh:refresh,dispose:function () {
      input.removeEventListener('input',change);
      input.removeEventListener('change',change);
      delete field.inspectorPreset;
      row.removeAttribute('data-exact-property');
      row.className = 'lg-insp-number';
      remove(unit); remove(desktop);
      if (suffix) row.appendChild(suffix);
    }});
  }
  function inline(view, field, role, property, name) {
    var members = styleMembers[name] || {};
    var slot = field.querySelector('[data-insp-widget-slot]');
    var drag = slot && (slot.r6m05 ? 'width' : slot.m04ControlId ? 'height' : '');
    var picture = view.entry === 'part-picture';
    var line = property === 'lineHeight';
    var chips = field.querySelector('.lg-insp-chips') || field.querySelector('.lg-insp-pics');
    // Single-choice widgets can put the options directly in the slot.
    if (!chips && slot && slot.querySelector('[data-insp-option]')?.parentNode === slot) {
      chips = slot;
      chips.classList.add('lg-insp-chips');
    }
    var automatic, original;
    if (line) {
      members = {lineHeight:name};
      original = field.querySelector('.lg-insp-number');
      if (!original) return;
      remove(original);
      chips = add(field,'div','studio-segmented lg-insp-chips');
      automatic = button(chips,'Auto',function () { replace(automatic); });
      automatic.setAttribute('data-insp-option','Auto');
    }
    if (!chips || !chips.querySelector('[data-insp-option]') && !line) return;
    if (styleMembers[name] && !Object.values(members).some(function (id) { return data.bindings[id]; })) return;
    // Some older chip rows store a pixel object in the preset path itself.
    // Preserve that shape until a preset replaces it.
    var source = readMember(name);
    var pixelPreset = property === 'dimensions' || property === 'width' || property === 'height';
    var legacy = pixelPreset && typeof source?.custom_px === 'number' ? source.custom_px : undefined;
    var legacyKey = property === 'dimensions' ? 'height' : property;
    var placement = data.bindings[name]?.path === 'layout.width';
    var legacyOption;
    var kept = field.querySelector('[data-insp-custom-kept]');
    if (kept && legacy !== undefined) remove(kept);
    else if (kept && kept.tagName === 'BUTTON' && typeof source?.custom_px === 'number') {
      kept.textContent = source.custom_px + ' px';
    }
    function writePixels(n) {
      var session = inputSessions[name], def = data.bindings[name];
      legacy = n;
      legacyOption = n === undefined ? def.absentOption || 'Auto' : 'Custom';
      session.bindings[name] = Object.assign({},def,{
        absentOption:def.absentOption || 'Auto',
        valueMap:def.valueMap.concat([{option:'Custom',stored:{custom_px:n}}])
      });
      onInput(name);
    }
    var prior = automatic || chips.querySelector('[aria-pressed=true]');
    var existing = chips.querySelector('[data-insp-option="Custom"]');
    var edge = chips.querySelector('[data-insp-option="Edge to edge"]');
    var extraEdge;
    if (members.column && !edge) {
      edge = extraEdge = button(chips,'Edge to edge',function () { replace(edge); });
    }
    if (extraEdge) extraEdge.setAttribute('data-insp-option','Edge to edge');
    var chip = existing || button(chips,'Custom',open);
    chip.setAttribute('data-exact-custom',property);
    if (existing) existing.addEventListener('click',open);
    // The Button has independent width and height presets. They share one
    // size editor. Picking a width only replaces the two width overrides.
    var box = isolate(add(field,'div'));
    var widthPresets;
    if (data.bindings[members.widthPreset]?.valueMap) {
      widthPresets = isolate(add(field,'div','studio-segmented lg-insp-chips','Width'));
      widthPresets.setAttribute('data-inline-key','widthPreset');
      var widths = data.bindings[members.widthPreset].valueMap;
      var width = readMember(members.widthPreset);
      widths.forEach(function (item) {
        var preset = button(widthPresets,item.option,function () {
          clear(view,role,['width','widthDesktop']);
          writeMember(members.widthPreset,item.option);
          editing = chosen();
          refresh();
        });
        preset.setAttribute('data-insp-option',item.option);
        preset.inspectorWidth = item.stored;
      });
      if (width !== undefined && !widths.some(function (item) { return item.stored === width; })) {
        var saved = add(widthPresets,'button','','','Custom (kept)');
        saved.type = 'button';
        saved.disabled = true;
        saved.setAttribute('data-insp-custom-kept','');
        saved.setAttribute('title',String(width));
        saved.inspectorWidth = width;
      }
    }
    var keys = keysFor(property,false);
    if (members.minHeight) keys.push('minHeight');
    var all = keys.concat(keys.map(function (key) { return key + 'Desktop'; }));
    if (members.alpha) all.push('alpha');
    var wide = false, editing = false, measured;
    var exact = !!role;
    function values() { return view.values[role] || {}; }
    function pixels() {
      var size = drag && (slot.r6m05 ? slot.r6m05.width : slot.m04Value);
      return size && typeof size === 'object' ? size.custom_px : undefined;
    }
    function stored(key) {
      if (key === 'height' && field.heightPixels) return field.heightPixels.value;
      var raw = readMember(members[key]);
      if (raw === undefined && legacyKey === key && legacy !== undefined) return legacy;
      if (raw === undefined && drag === key) raw = pixels();
      return raw;
    }
    function get(key) {
      if (values()[key] !== undefined) return values()[key];
      var raw = stored(key);
      if (raw === undefined) return;
      if (line) return raw + '%';
      var f = definitions[key.replace(/Desktop$/, '')];
      return f && f.input === 'length' ? raw + 'px' : raw;
    }
    function column() { return readMember(members.column); }
    function bleed() { return readMember(members.extend); }
    function resetMember(key) {
      if (readMember(members[key]) !== undefined) writeMember(members[key],undefined);
    }
    function resetInset() {
      resetMember('inset');
      if (inset) inset.exactSet('');
    }
    function resetColumn() {
      resetInset();
      resetMember('column');
    }
    function setExact(key, value) {
      claim(view,role,[key]);
      var group = view.values[role] || (view.values[role] = {});
      if (value === undefined) delete group[key];
      else group[key] = cloneRecord(value);
      if (!Object.keys(group).length) delete view.values[role];
      onInput(view.id);
    }
    function put(key, value) {
      if (key === 'width') measured = undefined;
      claim(view,role,[key]);
      var binding = data.bindings[members[key]];
      var axis = key === drag;
      var unit = typeof value === 'string' && value.match(/(px|%)$/);
      var number = unit ? parseFloat(value) : value;
      var nativeUnit = line ? '%' : 'px';
      var normal = !unit || unit[1] === nativeUnit;
      var paired = property === 'dimensions' && all.some(function (key) { return values()[key] !== undefined; });
      var scalar = binding && binding.kind === 'scalar' && acceptsType(binding,activeRecord.type);
      if (field.heightPixels && key === 'height' && normal && (number === undefined || canStore(number,field.heightPixels.range))) {
        clear(view,role,[key]);
        field.heightPixels.set(number);
        view.sync(box);
        return;
      }
      var baseKey = key.replace(/Desktop$/, '');
      var useMember = scalar && !(key !== baseKey && values()[baseKey] !== undefined) && normal && (!exact || number === undefined || canStore(number,binding.number)) &&
        (line || !paired && (key === 'size' || values()[key] === undefined) || !exact) &&
        binding.path !== 'props.dyn.display_details.title_size_px';
      var grid = {min:key === 'width' ? 200 : 4,max:600,step:4};
      var valid = number === undefined || canStore(number,picture ? {min:1,max:${PICTURE_PX_MAX},step:1} : grid);
      if (key === legacyKey && (legacy !== undefined || placement) && normal && valid) {
        clear(view,role,[key]);
        writePixels(number);
        view.sync(box);
        return;
      }
      // Drag widths are legacy maximums. A typed Width is an actual
      // dimension, even if it happens to fall on a canvas snap point.
      var useDrag = axis && normal && !scalar && (!exact || picture) && valid;
      if (key === 'width') resetColumn();
      // Fixed card height resets the legacy minimum to zero. Keep the
      // authored minimum with its height when the two coexist.
      if (members.minHeight && number !== undefined) {
        if (key === 'minHeight' && get('height') !== undefined) useMember = false;
        if (key === 'height' && readMember(members.minHeight) !== undefined) {
          var minimum = get('minHeight');
          resetMember('minHeight');
          setExact('minHeight',minimum);
        }
      }
      if (useMember || useDrag) {
        clear(view,role,[key]);
        if (useMember) writeMember(members[key],number);
        if (useDrag || axis && pixels() !== undefined) {
          slot.setPicturePixels(useDrag && number !== undefined ?
            Object.assign({custom_px:number},picture ? {exact:true} : {}) : undefined);
        }
      } else if (exact) {
        if (value !== undefined && members[key + 'Desktop']) {
          var desktop = get(key + 'Desktop');
          if (desktop !== undefined) {
            resetMember(key + 'Desktop');
            setExact(key + 'Desktop', desktop);
          }
        }
        resetMember(key);
        if (key === 'height' && field.heightPixels?.value !== undefined) field.heightPixels.set(undefined);
        if (axis && (pixels() !== undefined || slot.r6m05?.edge)) slot.setPicturePixels(undefined);
        if (key === 'width') resetMember('extend');
        setExact(key,line && value !== undefined ? number : value);
      }
      view.sync(box);
    }
    function border(row) {
      var id = members.border, def = data.bindings[id];
      var value = readMember(id), saved = values().border;
      var own = saved?.hex || ownHex(value || '');
      var choices = Object.assign({'':def.absentOption},tokenLabels,{'own':'Own colour'});
      if (value && !own && !choices[value]) choices[value] = value;
      var token = select(row,'Border colour',choices,own ? 'own' : value,function (next) {
        if (next === 'own') {
          picker.hidden = false;
          if (alpha) alpha.parentNode.hidden = false;
          picker.focus();
          return;
        }
        clear(view,role,['border']);
        writeMember(id,next || undefined);
        paint();
      });
      token.setAttribute('data-inline-key','border');
      var picker = add(row,'input','','Custom colour');
      picker.setAttribute('type','color');
      picker.hidden = !own;
      picker.value = own || '#000000';
      function setColourValue() {
        var ink = values().border;
        if (ink) setExact('border',{hex:picker.value,alpha:ink.alpha});
        else writeMember(id,'own_' + picker.value.slice(1).toLowerCase());
        view.sync(box);
      }
      picker.addEventListener('input',setColourValue);
      picker.addEventListener('change',setColourValue);
      // Ink is one value. Never leave a fallback token behind when the
      // colour and its opacity are edited together.
      if (members.alpha || exact) {
        var range = data.bindings[members.alpha]?.number;
        var alpha = numeric(row,{label:'Opacity',unit:'%',min:0,max:100,step:own ? undefined : range?.step},
          saved?.alpha ?? readMember(members.alpha) ?? 100,function (n) {
            if (exact && (values().border || ownHex(readMember(id) || '') || !members.alpha || n !== undefined && !canStore(n,range))) {
              resetMember('alpha');
              resetMember('border');
              setExact('border',{hex:picker.value,alpha:n ?? 100});
            } else writeMember(members.alpha,n);
            view.sync(box);
          });
        alpha.setAttribute('data-inline-key','alpha');
        alpha.parentNode.hidden = !members.alpha && !own;
      }
    }
    function axis(row,key) {
      var base = key.replace(/Desktop$/, '');
      var f = definitions[base];
      var id = members[key], binding = data.bindings[id];
      var value = get(key);
      var before = row.children.length;
      function write(v) { put(key,v); }
      if (members.border && base === 'border') return border(row);
      if (id === 'theme-fonts/sizes/heading-size-exact') {
        var list = select(row,'Heading size',{'':'Theme default'},'',function (v) { write(v ? Number(v) : undefined); });
        headingSizes.forEach(function (n) { option(list,String(n),n + ' px'); });
        if (value !== undefined && headingSizes.indexOf(value) === -1) {
          var kept = add(list,'option','','',value + ' px');
          kept.disabled = true;
          kept.value = String(value);
          kept.setAttribute('data-insp-custom-kept','');
          kept.setAttribute('title',String(value));
        }
        list.value = value === undefined ? '' : String(value);
      } else if (!exact) {
        var range = field.heightPixels?.range || binding?.number || (drag === 'height' ? {min:4,max:600,step:4} : {min:200,max:600,step:4});
        numeric(row,Object.assign({label:f.label,unit:'px'},range),stored(key),write);
      } else if (line) {
        length(row,f,typeof value === 'number' ? value + 'px' : value,write,{line:true,rule:binding.number});
      } else if (base === 'width' && members.extend) {
        length(row,f,value,write,{frame:!!bleed(),extend:function (yes) {
          writeMember(members.extend,yes || undefined);
          resetColumn();
        }});
      } else editor(row,f,value,write);
      var child = row.children[before];
      var input = child && (child.tagName === 'INPUT' || child.tagName === 'SELECT' ? child : child.querySelector('input'));
      if (input) {
        input.setAttribute('data-inline-key',key);
        if (property === 'dimensions' && base !== 'minHeight') input.setAttribute('placeholder',base === 'width' ? 'W' : 'H');
      }
    }
    var reset;
    function showReset() {
      if (reset) reset.hidden = get(keysFor(property,wide)[0]) === undefined && !bleed();
    }
    function paint() {
      box.textContent = '';
      var row = add(box,'div','studio-segmented lg-insp-chips');
      row.setAttribute('data-exact-property',property);
      keysFor(property,wide).forEach(function (key,index) {
        if (index) add(row,'span','form-help','','×');
        axis(row,key);
      });
      if (exact && (property === 'dimensions' || definitions[property].input === 'length')) {
        button(row,'Desktop',function () {
          // A drag handle seeds Custom with the measured canvas width.
          // Visiting Desktop before typing must keep the original base.
          if (measured) {
            slot.setPicturePixels(measured.width);
            measured = undefined;
          }
          wide = !wide;
          paint();
        },wide);
      }
      if (members.minHeight) {
        var min = add(box,'div','studio-segmented lg-insp-chips');
        min.setAttribute('data-exact-property','minHeight');
        add(min,'span','form-help','','Min height');
        axis(min,wide ? 'minHeightDesktop' : 'minHeight');
      }
      if (property !== 'dimensions') {
        reset = button(row,'Reset',function () {
          var key = keysFor(property,wide)[0];
          measured = undefined;
          claim(view,role,[key]);
          if (values()[key] !== undefined) clear(view,role,[key]);
          else {
            resetMember(key);
            if (key === legacyKey && legacy !== undefined) writePixels(undefined);
            if (field.heightPixels && key === 'height') field.heightPixels.set(undefined);
            if (members.alpha) resetMember('alpha');
            if (key === drag && pixels() !== undefined) slot.setPicturePixels(undefined);
            if (key === 'width') resetMember('extend');
          }
          paint(); view.sync(box);
        });
        showReset();
      }
      painted = snapshot();
    }
    function snapshot() {
      return JSON.stringify([all.map(get),bleed()]);
    }
    function chosen() {
      return all.some(function (key) { return get(key) !== undefined; }) || !!bleed();
    }
    var edgeBox, inset, restore, columnMode;
    if (members.column) {
      // A bare picture can still use the original first-picture layout.
      // Once editing a picture settings group, Reset only parks the column
      // choice. Reselecting Edge must not switch back to that layout.
      columnMode = !!(extraEdge || column() || !slot?.r6m05?.edge && readPath(activeRecord,'props.dyn.picture'));
      edgeBox = isolate(add(field,'div'));
      var inner = add(edgeBox,'div','studio-segmented lg-insp-chips');
      inner.setAttribute('data-exact-property','inset');
      add(inner,'span','form-help','','Inset');
      inset = numeric(inner,{label:'Inset',unit:'px',min:0,max:320,step:1},readMember(members.inset),function (n) {
        columnMode = true;
        if (column() !== 'edge') {
          if (slot?.r6m05?.edge) slot.setPicturePixels(undefined);
          writeMember(members.column,'Edge to edge');
        }
        writeMember(members.inset,n);
        refresh();
      });
      inset.setAttribute('data-inline-key','inset');
      restore = button(inner,'Reset',function () {
        resetColumn();
        editing = chosen();
        refresh();
      });
    }
    function isEdge() {
      return column() ? column() === 'edge' : slot?.r6m05?.edge === true;
    }
    var painted;
    editing = !column() && !isEdge() && chosen();
    wide = editing && keys.every(function (k) { return get(k) === undefined; }) &&
      keys.some(function (k) { return get(k + 'Desktop') !== undefined; });
    field.inspectorPreset = function () {
      if (legacyOption) return legacyOption;
      if (prior && (editing || column())) return prior.getAttribute('data-insp-option');
    };
    function refresh(active, visibilityChanged) {
      if (visibilityChanged) editing = chosen();
      if (members.drag && slot?.m04ControlId) {
        sources[name] = slot.m04Value === undefined && !chosen() ? 'theme' : 'part';
        paintSource(name);
      }
      var selected = editing ? chip : column() === 'edge' ? edge : column() === 'content' ? chips.querySelector('[data-insp-option="Full"]') : prior;
      if (edgeBox) {
        edgeBox.hidden = editing || selected !== edge;
        restore.hidden = !column();
      }
      if (widthPresets) {
        var width = readMember(members.widthPreset);
        Array.prototype.forEach.call(widthPresets.querySelectorAll('button'),function (btn) {
          var match = btn.inspectorWidth === width && !has(view,role,'width');
          btn.setAttribute('aria-pressed',String(match));
          if (btn.disabled) btn.hidden = !match;
        });
      }
      box.hidden = !editing;
      if (kept && kept.parentNode && kept.tagName === 'BUTTON') {
        kept.hidden = editing;
        if (kept.textContent === 'Custom (kept)') chip.textContent = 'Edit';
      }
      if (field.heightPixels?.show) field.heightPixels.show(editing && !wide);
      chip.setAttribute('aria-expanded',String(editing));
      chip.setAttribute('aria-pressed',String(editing));
      if (automatic) automatic.setAttribute('aria-pressed',String(!editing));
      if (extraEdge) extraEdge.setAttribute('aria-pressed',String(selected === edge));
      if (selected) Array.prototype.forEach.call(chips.querySelectorAll('[data-insp-option]'),function (btn) {
        btn.setAttribute('aria-pressed',String(btn === selected));
      });
      if (!editing) return;
      if (active !== box && painted !== snapshot()) paint();
      else showReset();
      painted = snapshot();
    }
    function open(event) {
      if (event) stop(event);
      if (drag === 'width' && !picture && !chosen()) {
        measured = {width:slot.r6m05.width};
        slot.setPicturePixels({custom_px:slot.measureWidth()});
      }
      editing = true;
      refresh();
      var input = box.querySelector('input') || box.querySelector('select');
      if (input && input.focus) input.focus();
    }
    function replace(next,event) {
      editing = false;
      wide = false;
      measured = undefined;
      if (kept && kept.tagName === 'BUTTON') {
        if (kept.parentNode) remove(kept);
        if (chip.textContent === 'Edit') chip.textContent = 'Custom';
      }
      claim(view,role,all);
      clear(view,role,all);
      all.forEach(resetMember);
      if (field.heightPixels) field.heightPixels.value = undefined;
      var label = next.getAttribute('data-insp-option');
      if (members.column) {
        if (next === edge && (columnMode || bleed())) {
          if (column() !== 'edge') resetInset();
          columnMode = true;
          writeMember(members.column,'Edge to edge');
          if (event) stop(event);
          refresh();
          return;
        }
        resetInset();
        if (label === 'Full' && column()) writeMember(members.column,'Inside padding');
        else resetMember('column');
        resetMember('extend');
      }
      legacy = legacyOption = undefined;
      prior = next;
      box.textContent = '';
      painted = undefined;
      refresh();
    }
    function preset(event) {
      var next = event.target.closest('[data-insp-option]');
      if (next && next !== chip && next !== extraEdge && !next.disabled) replace(next,event);
    }
    // Let a timeline apply its own selection before reflecting it in the row.
    var picker = data.bindings[name]?.widget === 'timeline' ? slot : chips;
    picker.addEventListener('click',preset);
    var handle = drag ? slot : field.heightPixels ? field : null;
    if (handle) handle.styleDragged = function () {
      measured = undefined;
      claim(view,role,[drag || 'height']);
      clear(view,role,[drag || 'height']);
      resetMember(drag);
      if (drag === 'width') resetColumn();
      editing = true;
      wide = false;
      painted = undefined;
      refresh();
    };
    refresh();
    view.links.push({box:box,refresh:refresh,dispose:function () {
      picker.removeEventListener('click',preset);
      delete field.inspectorPreset;
      if (handle) delete handle.styleDragged;
      if (existing) {
        existing.removeEventListener('click',open);
        existing.removeAttribute('data-exact-custom');
        existing.removeAttribute('aria-expanded');
      } else remove(chip);
      if (edgeBox) remove(edgeBox);
      if (widthPresets) remove(widthPresets);
      if (extraEdge) remove(extraEdge);
      if (original) { remove(chips); field.appendChild(original); }
      remove(box);
    }});
  }
`;
