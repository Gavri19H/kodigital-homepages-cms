import { ICON_INK } from "../../../../public/leadgen/dynamic/exact-style/fields";
import { registerInspectorWidget } from "../adapter";
import { EXACT_WIDGET, styleControls } from "../spec/exact-style";
import { styleInputs } from "./style-inputs";
import { editorFields, presetId } from "../spec/exact-style/groups";

// One vocabulary per surface, not a copy of the fields for every element.
const menus: string[][] = [];
const exactFields = editorFields.filter(f => !f.key.endsWith("Desktop"));
const targets = Object.fromEntries(Object.entries(styleControls).map(([entry, spec]) => {
  const roles = spec.targets.map(({role, label, surface, groups}) => {
    const keys = groups.flatMap(g => g.keys);
    const at = menus.findIndex(menu => menu.join() === keys.join());
    const menu = at < 0 ? menus.push(keys) - 1 : at;
    const links = groups.flatMap(g => Object.entries(g.links).map(([name, key]) => [presetId(entry, name), key]));
    return [role, label, menu, Object.fromEntries(links), surface === "icon"];
  });
  return [entry, roles];
}));

// Both entry points use the same draft. A preset clears just its own exact
// value. Opening a dimension, switching devices or choosing a role is read-only.
registerInspectorWidget({
  id: EXACT_WIDGET, lane: "1", owns: [],
  source: {
    kind: "script", html: () => "",
    script: `
  var roles = ${JSON.stringify(targets)};
  var properties = ${JSON.stringify(exactFields)};
  var applicable = ${JSON.stringify(menus)};
  var iconInk = ${JSON.stringify(ICON_INK)};
  var definitions = Object.fromEntries(properties.map(function (f) { return [f.key, f]; }));
  function definition(view, role, key) {
    if (key === 'colour' && roles[view.entry].some(function (t) { return t[0] === role && t[4]; })) return iconInk;
    return definitions[key];
  }
  function add(parent, tag, cls, label, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (label) el.setAttribute('aria-label', label);
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function remove(el) { if (el.parentNode) el.parentNode.removeChild(el); }
  function stop(e) { e.stopPropagation(); }
  function isolate(el) {
    ['click','input','change'].forEach(function (name) { el.addEventListener(name, stop); });
    el.setAttribute('data-exact-editor','');
    return el;
  }
  function button(parent, text, action, active) {
    var el = add(parent, 'button', '', '', text);
    el.type = 'button';
    el.setAttribute('aria-pressed', String(!!active));
    el.addEventListener('click', function (event) { stop(event); action(); });
    return el;
  }
  function option(list, key, text) {
    add(list, 'option', '', '', text).value = key;
  }
  function select(parent, label, choices, value, update) {
    var el = add(parent, 'select', 'form-select', label);
    Object.keys(choices).forEach(function (key) { option(el, key, choices[key]); });
    el.value = value || '';
    el.addEventListener('change', function () { update(el.value); });
    return el;
  }
  function numeric(parent, f, value, update) {
    if (f.unit) parent = add(parent,'span','lg-insp-number');
    var el = add(parent, 'input', 'form-input', f.label);
    el.setAttribute('type','number');
    el.step = f.step || 'any';
    if (f.min !== undefined) el.min = f.min;
    if (f.max !== undefined) el.max = f.max;
    el.value = value == null ? '' : String(value);
    var last = el.value;
    el.exactSet = function (value) { el.value = value; last = el.value; };
    function change() {
      if (el.value === last || el.validity && !el.validity.valid) return;
      if (el.value !== '' && !Number.isFinite(Number(el.value))) return;
      last = el.value;
      update(el.value === '' ? undefined : Number(el.value));
    }
    el.addEventListener('input', change);
    el.addEventListener('change', change);
    if (f.unit) add(parent, 'span', 'form-help', '', f.unit);
    return el;
  }
  function colour(parent, f, value, write) {
    var current = Object.assign({hex:'#000000', alpha:100}, value);
    var picker = add(parent, 'input', '', f.label);
    picker.type = 'color';
    picker.value = current.hex;
    var code = add(parent, 'input', 'form-input', 'Hex colour');
    code.type = 'text';
    code.maxLength = 7;
    code.value = value ? current.hex : '';
    code.spellcheck = false;
    function set(hex) {
      if (!/^#?[a-f0-9]{6}$/i.test(hex)) return;
      current.hex = hex[0] === '#' ? hex : '#' + hex;
      picker.value = current.hex;
      code.value = current.hex;
      write(current);
    }
    picker.oninput = picker.onchange = function () { set(picker.value); };
    code.oninput = code.onchange = function () { set(code.value); };
    numeric(parent, {label:'Colour opacity',unit:'%',min:0,max:100}, current.alpha, function (n) {
      current.alpha = n == null ? 100 : n;
      write(current);
    });
  }
  function length(parent, f, raw, write, options) {
    parent = add(parent, 'span', 'lg-exact-length');
    var match = /^([0-9.]+)(px|%)$/.exec(raw);
    var units = {px:'px','%':'%'};
    var choice = match ? match[2] : options?.line ? '%' : 'px';
    if (options?.extend) {
      units.frame = 'px · frame';
      if (options.frame && choice === 'px') choice = 'frame';
    }
    function changed(n) {
      write(n === undefined ? undefined : String(n) + (choice === 'frame' ? 'px' : choice));
    }
    var input = numeric(parent, {label:f.label,min:0,max:99999,step:0.000001}, match && match[1], function (n) {
      changed(n);
    });
    function range() {
      if (!options?.line) return;
      var rule = choice === '%' ? options.rule : {min:0,max:99999,step:0.000001};
      input.min = rule.min;
      input.max = rule.max;
      input.step = rule.step;
    }
    range();
    select(parent, f.label + ' unit', units, choice, function (next) {
      choice = next;
      range();
      if (options?.extend) options.extend(next === 'frame');
      if (input.value && (!input.validity || input.validity.valid)) changed(Number(input.value));
      input.focus();
    });
  }
  function editor(row, f, value, write) {
    if (f.input === 'length') return length(row, f, value, write);
    if (f.input === 'number') return numeric(row, f, value, write);
    if (f.input === 'colour') return colour(row, f, value, write);
    if (f.input === 'choice') {
      var choices = Object.assign({'':'Default'}, f.choices);
      var list = select(row, f.label, choices, value, function (v) { write(v || undefined); });
      if (value && !Object.hasOwn(choices,value)) {
        var saved = add(list,'option','','','Saved style');
        saved.value = value;
        saved.disabled = true;
        list.value = value;
      }
      return list;
    }
    var shadow = f.input === 'shadow';
    var current = Object.assign(shadow ? {x:0,y:2,blur:6,spread:0,inset:false,hex:'#000000',alpha:20} : {x:50,y:50},
      typeof value === 'object' ? value : {});
    var axes = add(row, 'div', 'studio-segmented lg-insp-chips');
    function axis(key, label) {
      var group = add(axes, 'label', 'form-label', '', label);
      numeric(group, {label:label, unit:shadow ? 'px' : '%', min:key === 'blur' ? 0 : undefined}, current[key], function (v) {
        current[key] = v == null ? 0 : v;
        write(current);
      });
    }
    axis('x','Horizontal');
    axis('y','Vertical');
    if (!shadow) return;
    axis('blur','Blur');
    axis('spread','Spread');
    var bar = add(row,'div','studio-segmented lg-insp-chips');
    axes.hidden = bar.hidden = value === 'none';
    select(row, 'Shadow', {none:'None',outer:'Outside',inner:'Inside'}, value === 'none' ? 'none' : current.inset ? 'inner' : 'outer', function (v) {
      axes.hidden = bar.hidden = v === 'none';
      current.inset = v === 'inner';
      write(v === 'none' ? v : current);
    });
    colour(bar, {label:'Shadow colour'}, current, function (v) {
      current.hex = v.hex;
      current.alpha = v.alpha;
      write(current);
    });
  }
  function keysFor(key, desktop) {
    return (key === 'dimensions' ? ['width','height'] : [key]).map(function (k) { return k + (desktop ? 'Desktop' : ''); });
  }
  function has(view, role, key) {
    var values = view.values[role] || {};
    return keysFor(key,false).concat(keysFor(key,true)).some(function (k) { return values[k] !== undefined; });
  }
  // A named element can be the part itself. Combine its menu and links
  // before mounting controls so an inline field and the picker cannot
  // independently edit the very same node. State variants and child runs
  // (including a plain paragraph's nested list) remain independent.
  function sharedRoles(entry) {
    if (entry === 'part-text') {
      var kind = readPath(activeRecord,'props.role') || 'body';
      if (kind === 'body') return readPath(activeRecord,'props.dyn.icon_list') ? ['list','root','body'] : ['root','body'];
      if (kind === 'category_label') return ['root','eyebrow'];
    }
    if (entry === 'part-number' || entry === 'part-amount') return ['field','number'];
    if (entry === 'part-older') {
      if (activeRecord.type === 'BackButton') return ['root','back'];
      if (activeRecord.type === 'AutoAdvanceButton') return ['root','autoAdvance'];
    }
    return [];
  }
  function elements(view) {
    var list = roles[view.entry] || [];
    var names = sharedRoles(view.entry), main = names[0];
    view.shared = names;
    var links = {}, values = {};
    list.forEach(function (t) {
      if (!names.includes(t[0])) return;
      Object.assign(links,t[3]);
      var row = view.values[t[0]];
      if (!row) return;
      if (row.padding !== undefined) paddingEdges.forEach(function (k) { delete values[k]; });
      Object.assign(values,row);
    });
    // This projection is for display only. Keep the original dictionaries
    // for untouched keys, even when a different style is saved.
    if (names.length && !view.original) {
      view.original = {};
      names.forEach(function (name) {
        view.original[name] = view.values[name];
        delete view.values[name];
      });
      if (Object.keys(values).length) view.values[main] = values;
    }
    return list.filter(function (t) {
      if (t[0] === main) return true;
      if (view.entry === 'part-text' && (t[0] === 'body' || t[0] === 'eyebrow')) return false;
      return !names.includes(t[0]);
    }).map(function (t) {
      if (t[0] !== main) return t;
      var named = list.find(function (item) { return item[0] === names[1]; });
      return [main,main === 'root' ? named[1] : t[1],t[2],links,t[4]];
    });
  }
  function storedRoles(view) {
    if (!view.original) return view.values;
    var out = Object.assign({},view.values);
    var main = view.shared[0];
    view.shared.forEach(function (name) {
      var row = Object.assign({},view.original[name]);
      view.edited.forEach(function (edit) {
        var parts = edit.split('.');
        if (parts[0] !== main) return;
        var key = parts[1], base = key.replace(/Desktop$/, '');
        var keys = base === 'padding' || paddingEdges.includes(base) ? ['padding'].concat(paddingEdges) :
          definitions[base]?.input === 'length' ? [base,base + 'Desktop'] : [key];
        keys.forEach(function (k) {
          var next = view.values[main]?.[k];
          if (name === main && next !== undefined) row[k] = next;
          else delete row[k];
        });
      });
      if (Object.keys(row).length) out[name] = row;
      else delete out[name];
    });
    return out;
  }
  var paddingEdges = ['paddingTop','paddingRight','paddingBottom','paddingLeft'];
  // An individual edge takes over just its side. Expand the shorthand
  // before changing that side so no earlier value can reappear on reset.
  function claimPadding(view, role, key) {
    var row = view.values[role];
    if (!row) return;
    if (key === 'padding') clear(view,role,paddingEdges);
    else if (paddingEdges.includes(key) && row.padding !== undefined) {
      paddingEdges.forEach(function (side) { if (side !== key && row[side] === undefined) row[side] = row.padding; });
      clear(view,role,['padding']);
    }
  }
  function claim(view, role, keys) {
    if (!role) return;
    keys.forEach(function (key) {
      view.edited.add(role + '.' + key);
      claimPadding(view, role, key);
    });
  }
  // The active binding, not the rendered label, identifies a stored
  // preset. Resolve it only for properties the operator actually edited.
  // This also catches native colour widgets that collect a whole group
  // again when another setting in that group changes.
  function replaced(session) {
    var view = connected;
    if (!view?.id || inputSessions[view.id] !== session || !view.edited.size) return;
    var paths = new Set();
    function scalar(id) {
      var b = data.bindings[id];
      if (b?.kind !== 'scalar' || sessions[b.owner] !== session || !acceptsType(b,activeRecord.type)) return;
      var path = session.bindings[id]?.path || b.path;
      // Required content discriminator (first picture or theme surface).
      // The optional painted overlay has its own ink.
      if (path === 'props.dyn.scratch.cover') return;
      if (path && !path.includes('$row')) paths.add(path === 'props.dyn.stick.to' ? 'props.dyn.stick' : path);
    }
    view.edited.forEach(function (edit) {
      var parts = edit.split('.'), role = parts[0], key = parts[1];
      var values = view.values[role] || {};
      var base = key.replace(/Desktop$/, '');
      var field = view.owned.get(role + '.' + base);
      if (!field && paddingEdges.includes(base)) field = view.owned.get(role + '.padding');
      if (!field) return;
      var id = field.getAttribute('data-insp-control');
      var members = styleMembers[id] || {};
      var member = members[key];
      var exact = values[key] !== undefined;
      var binding = data.bindings[id];
      if (exact) {
        scalar(member);
        if (key === 'border') scalar(members.alpha);
        // Colour opacity replaces the box tint, including the automatic
        // Solid chosen when a custom swatch was first picked.
        if (key === 'background' && id.endsWith('/box-colour')) scalar(id.slice(0,-6) + 'strength');
      }
      if (key !== base || !exact && (!member || readMember(member) === undefined)) return;
      // Native tile axes already resolve inside the answer-media layout.
      // Keep that layout for the other axis and for clearing the last pixel
      // value. An exact override still relinquishes both legacy inputs.
      if (!exact && binding?.path === 'props.dyn.answer_media.tile_size') return;
      // The height preset in a dimensions row has no say over width.
      if (key === 'width' && members.widthPreset) scalar(members.widthPreset);
      else if (binding?.kind === 'scalar') {
        if (key === 'width' && binding.path.endsWith('.height')) return;
        scalar(id);
      } else if (exact && session === primary && primaryOwner === 'part') {
        var widget = binding?.widget;
        if (widget === 'r6-m05' && key === 'width') paths.add('design_overrides.size.width');
        if (widget === 'r6-m04' && key === 'height') paths.add('design_overrides.size.height');
        if (widget === 'r6-p10-3' && key === 'background') paths.add('props.colour');
      }
    });
    return Array.from(paths);
  }
  function clear(view, role, keys) {
    var row = view.values[role];
    if (!row || !keys.some(function (k) { return row[k] !== undefined; })) return;
    keys.forEach(function (k) { delete row[k]; });
    if (!Object.keys(row).length) delete view.values[role];
    onInput(view.id);
  }
  function edit(view, host, role, property, desktop) {
    host.textContent = '';
    var keys = keysFor(property, desktop);
    var values = view.values[role] || {};
    var row = add(host, 'div', 'studio-segmented lg-insp-chips');
    row.setAttribute('data-exact-property', property);
    function changed() {
      onInput(view.id);
      view.sync(host);
    }
    keys.forEach(function (key, index) {
      if (index) add(row,'span','form-help','','×');
      var field = definition(view, role, key.replace(/Desktop$/, ''));
      editor(row, field, values[key], function (value) {
        claim(view,role,[key]);
        if (value !== undefined) view.separate.get(role + '.' + key)?.();
        var group = view.values[role] || (view.values[role] = {});
        if (value === undefined) delete group[key];
        else group[key] = cloneRecord(value);
        if (!Object.keys(group).length) delete view.values[role];
        changed();
      });
    });
    if (property === 'dimensions' || definitions[property].input === 'length') {
      button(row, 'Desktop', function () { edit(view, host, role, property, !desktop); }, desktop);
    }
    var reset = property === 'dimensions' ? null : button(row, 'Reset', function () {
      claim(view, role, keys);
      clear(view, role, keys);
      edit(view, host, role, property, desktop);
      view.sync(host);
    });
    if (reset) reset.hidden = !keys.some(function (k) { return values[k] !== undefined; });
    // Do not replace another field on blur. A click into it may already
    // be in progress when the previous number emits its change event.
    function snapshot() {
      return JSON.stringify(keys.map(function (k) { return (view.values[role] || {})[k]; }));
    }
    var painted = snapshot();
    host.exactRefresh = function (active) {
      if (active !== host && painted !== snapshot()) return edit(view, host, role, property, desktop);
      painted = snapshot();
      if (reset) reset.hidden = !keys.some(function (k) { return (view.values[role] || {})[k] !== undefined; });
    };
  }
  function main(view, slot) {
    var list = view.elements;
    var names = Object.fromEntries(list.map(function (t) { return [t[0],t[1]]; }));
    var role = list.find(function (t) { return view.values[t[0]]; }) || list[0];
    var pick = select(slot, 'Element', names, role[0], function (key) {
      role = list.find(function (t) { return t[0] === key; });
      draw();
    });
    if (list.length === 1) pick.hidden = true;
    var property = add(slot, 'select', 'form-select', 'Property');
    var body = add(slot, 'div');
    view.body = body;
    function draw(keep) {
      var previous = keep && property.value;
      var group, current, first;
      property.textContent = '';
      var saved = view.values[role[0]] || {};
      applicable[role[2]].forEach(function (key) {
        var owner = view.owned.get(role[0] + '.' + key);
        if (owner && !owner.hidden) return;
        var f = definition(view,role[0],key);
        if (current !== f.group) {
          current = f.group;
          group = add(property, 'optgroup');
          group.label = current;
        }
        if (!first && has(view, role[0],key)) first = key;
        option(group,key,f.label);
      });
      if (previous) {
        property.value = previous;
        if (property.value === previous) return body.exactRefresh();
      }
      if (first) property.value = first;
      if (!property.value) property.value = property.querySelector('option').value;
      edit(view,body,role[0],property.value,!!first && saved[first] === undefined);
    }
    property.onchange = function () { edit(view,body,role[0],property.value,false); };
    view.draw = draw;
    draw();
  }
  ${styleInputs}
  // Reuse the existing off-theme picker. Alpha is optional and lives next
  // to the swatch. A token choice restores the original theme behaviour.
  function linkInk(view, field, role, property) {
    var select = field.querySelector('.lg-insp-colour select');
    if (!select || select.disabled) return;
    colourTools(select);
    var tools = select.inspectorColours;
    if (!tools) return;
    var own = tools.host;
    var picker = own.querySelector('input[type=color]');
    var before = select.value, active = false;
    field.inspectorPreset = function () { if (active) return before; };
    var group = add(own,'span');
    if (own.insertBefore) own.insertBefore(group, own.querySelector('[data-insp-add-colour]'));
    var alpha = numeric(group, {label:'Colour opacity',unit:'%',min:0,max:100}, 100, function (n) {
      if (select.disabled) return;
      claim(view,role,[property]);
      var hex = ownHex(select.value) || (select.selectedOptions[0] || {}).dataset?.inspColour || picker.value;
      if (!/^#[a-f0-9]{6}$/i.test(hex)) return;
      var values = view.values[role] || (view.values[role] = {});
      values[property] = {hex:hex,alpha:n == null ? 100 : n};
      onInput(view.id);
      view.sync(group);
    });
    function refresh() {
      var ink = (view.values[role] || {})[property];
      if (ink) {
        if (!active) before = select.value;
        setColour(select,'own_' + ink.hex.slice(1).toLowerCase());
        if (document.activeElement !== alpha) alpha.exactSet(ink.alpha);
      } else {
        if (active) setColour(select,before);
        alpha.exactSet(100);
      }
      active = !!ink;
      tools.sync();
    }
    function change(event) {
      claim(view,role,[property]);
      var hex = ownHex(select.value) || (/^#[a-f0-9]{6}$/i.test(select.value) ? select.value : '');
      var binding = data.bindings[field.getAttribute('data-insp-covered-by') || field.getAttribute('data-insp-control')];
      // A native colour can keep an opaque swatch in its original token field.
      // Opacity and colours rejected by a preset still need the exact layer.
      var nativeInk = binding?.owner === 'theme' && select.value[0] === '#' ||
        binding?.colour === 'theme-role' && binding.path !== 'design_overrides.buttonBackground' &&
          !/^props[.](yesStyle|noStyle)[.]/.test(binding.path) || binding?.widget === 'dyn-group' || binding?.widget === 'r6-p11-2';
      if (hex && !active && Number(alpha.value || 100) === 100 && nativeInk) {
        before = select.value;
        return;
      }
      if (hex) {
        // The legacy token picker can otherwise overwrite a custom fill
        // (notably the Filled look) or reject off-theme choice colours.
        stop(event);
        var values = view.values[role] || (view.values[role] = {});
        values[property] = {hex:hex,alpha:Number(alpha.value || 100)};
        active = true;
        onInput(view.id);
      } else {
        before = select.value;
        clear(view,role,[property]);
      }
      view.sync(null);
    }
    var name = field.getAttribute('data-insp-control');
    var strength = name.endsWith('/box-colour') && fields[name.slice(0,-6) + 'strength'];
    function tint(event) {
      if (!active || !event.target.closest('[data-insp-option]')) return;
      // The tint preset owns opacity now. Keep its colour in the native
      // field and remove the exact ink that would otherwise mask it.
      before = select.value;
      claim(view,role,[property]);
      clear(view,role,[property]);
      view.sync(null);
      onInput(name);
    }
    if (strength) strength.addEventListener('click',tint);
    select.addEventListener('change',change);
    refresh();
    view.links.push({box:group,refresh:refresh,dispose:function () {
      if (strength) strength.removeEventListener('click',tint);
      select.removeEventListener('change',change);
      delete field.inspectorPreset;
      remove(group);
    }});
  }
  // Keep using the original number for values it accepts. A finer value
  // uses the same visible input, with the original scalar left intact.
  function linkNumber(view, field, role, key, rules) {
    var input = field.querySelector('[data-insp-input]');
    var before = input.value;
    var f = definitions[key];
    var displayed = false;
    function current() { return (view.values[role] || {})[key]; }
    field.inspectorPreset = function () { if (current() !== undefined) return before; };
    function refresh(active) {
      var value = current();
      if (active !== input && document.activeElement !== input && (displayed || value !== undefined)) {
        input.value = value === undefined ? before : value;
      }
      displayed = value !== undefined;
    }
    function changed(event) {
      claim(view,role,[key]);
      var n = Number(input.value);
      // The native underline weight only paints a line in Underline mode.
      // The same control owns a normal input's full border width.
      var underline = field.getAttribute('data-insp-control') === 'part-number/style/underline-weight';
      var needsBox = underline && readControl('part-number/style/look') !== 'Underline';
      // The native switch_size selector excludes text links (switchCss).
      // Their size needs the exact rule even for whole pixels.
      var links = view.entry === 'part-number' && role === 'unit' && key === 'size' &&
        readPath(activeRecord,'props.dyn.units.switch_look') === 'text_links';
      if (input.value !== '' && Number.isFinite(n) && n >= (f.min ?? -100000) && n <= (f.max ?? 100000) &&
        (needsBox || links || !canStore(n,rules))) {
        stop(event);
        if (current() === n) return;
        var values = view.values[role] || (view.values[role] = {});
        values[key] = n;
        onInput(view.id);
      } else {
        if (event.type === 'change') before = input.value;
        clear(view,role,[key]);
      }
      view.sync(input);
    }
    refresh();
    input.addEventListener('input',changed);
    input.addEventListener('change',changed);
    view.links.push({box:input,refresh:refresh,dispose:function () {
      input.removeEventListener('input',changed);
      input.removeEventListener('change',changed);
      delete field.inspectorPreset;
    }});
  }
  // Alignment uses the same words in both stores. Keep the preset chips
  // and supply only the missing choices (for example, Stretch).
  function linkAlignment(view, field, role) {
    var row = field.querySelector('.lg-insp-chips');
    if (!row) return;
    var original = row.querySelector('[aria-pressed=true]');
    var choices = definitions.align.choices;
    var added = [];
    var options = {};
    Object.keys(choices).forEach(function (key) {
      var label = choices[key];
      var preset = row.querySelector('[data-insp-option="' + label + '"]');
      if (!preset) {
        preset = button(row,label,function () {
          claim(view,role,['align']);
          if (!current()) original = row.querySelector('[data-insp-option][aria-pressed=true]');
          if (current() === key) {
            clear(view,role,['align']);
            if (original) original.setAttribute('aria-pressed','true');
          } else {
            var group = view.values[role] || (view.values[role] = {});
            group.align = key;
            onInput(view.id);
          }
          view.sync(null);
        });
        preset.setAttribute('data-exact-choice',key);
        added.push(preset);
      }
      options[key] = preset;
    });
    function current() { return (view.values[role] || {}).align; }
    field.inspectorPreset = function () {
      if (current() && original) return original.getAttribute('data-insp-option');
    };
    function refresh() {
      var selected = options[current()];
      if (selected) Array.prototype.forEach.call(row.querySelectorAll('button'),function (b) {
        b.setAttribute('aria-pressed',String(b === selected));
      });
      else added.forEach(function (b) { b.setAttribute('aria-pressed','false'); });
    }
    function picked(event) {
      if (!event.target.closest('[data-insp-option]')) return;
      claim(view,role,['align']);
      clear(view,role,['align']);
      refresh();
    }
    row.addEventListener('click',picked);
    refresh();
    view.links.push({box:row,refresh:refresh,dispose:function () {
      row.removeEventListener('click',picked);
      delete field.inspectorPreset;
      added.forEach(remove);
    }});
  }
  // A native radio group or a compound widget may not expose an inline
  // editor. Its ordinary choice and the picker still replace one another.
  function separate(view, field, role, property) {
    var colour = field.getAttribute('data-insp-type') === 'color';
    var select = colour && field.querySelector('select');
    var radio = property === 'position' && field.querySelector('input[type=radio][value=no]');
    if (!(select || radio)) return;
    function picked(event) {
      if (event.target !== select && !(radio && event.target.type === 'radio')) return;
      claim(view,role,[property]);
      clear(view,role,[property]);
      view.sync(null);
    }
    field.addEventListener('change',picked);
    view.separate.set(role + '.' + property,function () {
      if (field.hidden || field.hasAttribute('data-insp-unavailable')) return;
      if (radio && !radio.checked) radio.click();
      if (select && select.value && !select.disabled && select.querySelector('option[value=""]')) {
        select.value = '';
        if (select.dispatchEvent) select.dispatchEvent(new Event('change',{bubbles:true}));
        else onInput(field.getAttribute('data-insp-control'));
      }
    });
    view.links.push({box:field,refresh:function () {},dispose:function () {
      field.removeEventListener('change',picked);
    }});
  }
  function shortcuts(view) {
    var linked = new Set();
    view.elements.forEach(function (target) {
      var role = target[0], links = target[3];
      Object.keys(links).forEach(function (name) {
        var field = fields[name];
        var binding = inputSessions[name]?.bindings[name];
        if (!field || field.hidden && !binding?.showIf || field.hasAttribute('data-insp-pending') || !view.id) return;
        var property = links[name];
        var count = view.links.length;
        if (field.getAttribute('data-insp-type') === 'color') linkInk(view,field,role,property);
        else if (property === 'lineHeight') inline(view,field,role,property,name);
        else if (field.getAttribute('data-insp-type') === 'num') {
          var input = field.querySelector('[data-insp-input]');
          if (!input || input.disabled) return;
          if (definitions[property].input === 'length') linkLength(view,field,role,property,name);
          else linkNumber(view,field,role,property,data.bindings[name]?.number ||
            {min:Number(input.min),max:Number(input.max),step:Number(input.step)});
        } else if (property === 'align') linkAlignment(view,field,role);
        else inline(view,field,role,property,name);
        if (view.links.length === count) {
          separate(view,field,role,property);
          return;
        }
        linked.add(name);
        var keys = keysFor(property,false);
        if (styleMembers[name]?.minHeight) keys.push('minHeight');
        keys.forEach(function (key) { view.owned.set(role + '.' + key,field); });
        if (binding?.showIf) view.conditional.push({field:field,hidden:field.hidden,binding:binding,
          role:role,keys:keys,link:view.links[count]});
      });
    });
    Object.keys(fields).forEach(function (name) {
      var field = fields[name];
      if (linked.has(name) || field.hidden || field.hasAttribute('data-insp-pending')) return;
      var members = styleMembers[name];
      var widget = data.bindings[name]?.widget;
      if (data.bindings[name]?.action === 'plan-height') {
        field.heightPixels = {
          value: readPath(activeRecord,'design_overrides.size.height')?.custom_px,
          range: {min:4,max:600,step:4},
          set: function (n) {
            this.value = n;
            if (n === undefined) resetHeightCustom();
            else setHeightPreset({custom_px:n});
          }
        };
      }
      var property = widget === 'r6-m05' || data.bindings[name]?.path === 'layout.width' ? 'width' : widget === 'r6-m04' || field.heightPixels ? 'height' :
        members?.width && members.height ? 'dimensions' : members && Object.keys(members)[0];
      if (property && (property === 'dimensions' || definitions[property])) inline(view,field,null,property,name);
    });
  }
  var connected;
  // Conditional rows and More style share a single draft. Only a deliberate
  // preset clear removes the dependent values. Merely opening a hidden row
  // must keep its stored overrides accessible through More style.
  function visibility(id) {
    var view = connected;
    if (!view?.id || id === view.id || !view.conditional.length) return;
    var redraw = false;
    view.conditional.forEach(function (item) {
      var hidden = item.field.hidden;
      var clears = hidden && item.binding.showIf.control === id && data.bindings[id]?.clears?.[readControl(id)];
      var drop = clears && clears.includes(item.binding.path);
      if (hidden === item.hidden && !drop) return;
      item.hidden = hidden;
      if (drop) { claim(view,item.role,item.keys); clear(view,item.role,item.keys); }
      item.link.refresh(null,true);
      redraw = true;
    });
    if (redraw) view.draw(true);
  }
  function unmount() {
    if (!connected) return;
    connected.links.forEach(function (link) { link.dispose(); });
    connected.links = [];
    connected = null;
  }
  function connect() {
    if (!panel || !activeRecord) return;
    unmount();
    var slot = panel.querySelector('[data-insp-widget-slot="exact-style"]');
    var view = connected = slot?.exact || {entry:panel.getAttribute('data-insp-entry'),values:{},links:[]};
    view.edited = view.edited || new Set();
    view.elements = elements(view);
    view.owned = new Map();
    view.separate = new Map();
    view.conditional = [];
    view.sync = function (active) {
      if (view.body) view.body.exactRefresh(active);
      view.links.forEach(function (link) { link.refresh(active); });
    };
    shortcuts(view);
    if (view.id) {
      slot.textContent = '';
      main(view,slot);
    }
  }
  on('populate',connect);
  widget('exact-style', {
    mount: function (slot) { isolate(slot); },
    unmount: unmount, connect: connect, visibility: visibility, replaced: replaced,
    populate: function (record, slot, ctx) {
      var entry = ctx.config.entry;
      var saved = readPath(record, ctx.path) || {};
      slot.exact = {entry:entry, id:ctx.controlId, values:cloneRecord(saved[entry] || {}),links:[]};
    },
    collect: function (record,slot,ctx) {
      var view = slot.exact;
      var all = readPath(record,ctx.path) || {};
      var values = storedRoles(view);
      if (Object.keys(values).length) all[view.entry] = values;
      else delete all[view.entry];
      writePath(record,ctx.path,Object.keys(all).length ? all : undefined);
    }
  });
`,
  },
});
