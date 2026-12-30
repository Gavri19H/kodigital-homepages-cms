import { LEADGEN_FIELD_ACCEPT_TYPE, LEADGEN_FIELD_LEADING_ICONS, LEADGEN_PHONE_MASK_ERROR } from "../../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../../public/leadgen/components/registry";
import { ensureDynamicRegistered } from "../../../../../public/leadgen/dynamic";
import { questionCanvasScript } from "../../../../../public/leadgen/dynamic/r6-p03/canvas";
import { dynOptionGroups } from "../../../../../public/leadgen/dynamic/registry";
import { fieldAppearanceP03 } from "../../../../../public/leadgen/dynamic/r6-p03";
import { groups as passwordEditors } from "../../../dynamic/l2/hidden-typing";
import { registerInspectorWidget } from "../../adapter";
import { IDS, livePath } from "./p03-ids";

const formats = [
  ["text", "Any text"], ["number", "Number"], ["currency", "Amount ($)"], ["email", "Email"],
  ["phone", "Phone"], ["us_zip", "ZIP code (5 digits)"], ["date", "Date"], ["street_address", "Street address"],
] as const;
const phonePatterns = [
  ["nanp", "US (555) 123-4567"], ["seven_digits", "7 digits 123-4567"], ["e164_intl", "International"],
  ["il", "Israel"], ["custom", "Custom"],
];
// The section validator requires a stored answer_type to equal the new type's catalogue value
// (content-schema.ts answer_type_mismatch), so a kind change carries it along.
const produces = Object.fromEntries(Object.values(LEADGEN_FIELD_ACCEPT_TYPE).map(type =>
  [type, (COMPONENT_CATALOG as Record<string, { produces: string | null }>)[type]?.produces ?? null]));
const iconLabels: Record<string, string> = { location: "Location pin" };
const iconChoices = LEADGEN_FIELD_LEADING_ICONS.map(icon => [icon, iconLabels[icon] ?? (icon[0]!.toUpperCase() + icon.slice(1)).replace(/-/g, " ")]);

// The widget runs in the flag-on inspector closure. All reads come from the displayed record.
// Only the paths declared by that particular binding are copied from its scratch record on save.
const fieldScript = `
  var api = window.__LG_INSPECTOR__;
  var formats = ${JSON.stringify(formats)};
  var formatTypes = ${JSON.stringify(LEADGEN_FIELD_ACCEPT_TYPE)};
  var produces = ${JSON.stringify(produces)};
  var icons = ${JSON.stringify(iconChoices)};
  var patterns = ${JSON.stringify(phonePatterns)};
  var live = ${JSON.stringify(livePath)};
  var requests = new Map();

  function element(parent, tag, label) {
    var el = document.createElement(tag);
    if (label) el.setAttribute('aria-label', label);
    if (tag === 'select') el.className = 'form-select';
    if (['textarea', 'input'].includes(tag)) el.className = 'form-input';
    if (tag === 'button') { el.type = 'button'; el.setAttribute('type','button'); el.className = 'btn btn-sm btn-secondary'; }
    parent.appendChild(el);
    return el;
  }
  function option(select, value, label) {
    var item = document.createElement('option');
    item.value = value;
    item.textContent = label;
    select.appendChild(item);
  }
  function choices(select, rows, value) {
    select.textContent = '';
    rows.forEach(function (row) { option(select, row[0], row[1]); });
    if (value && !rows.some(function (row) { return row[0] === value; })) option(select, value, value + ' (saved)');
    select.value = value || '';
  }
  function inputEvents(input, callback) {
    input.addEventListener('input', callback);
    input.addEventListener('change', callback);
  }
  function fieldLabel(ctx) { return labels[ctx.controlId] || ctx.controlId.split('/').pop(); }
  function button(parent, label, action) {
    var el = element(parent, 'button', label);
    el.textContent = label;
    el.addEventListener('click', action);
    return el;
  }
  function cached(url) {
    if (!requests.has(url)) requests.set(url, fetch(url).then(function (response) {
      if (!response.ok) throw Error('Could not load the funnel values.');
      return response.json();
    }).catch(function (error) { requests.delete(url); throw error; }));
    return requests.get(url);
  }
  function funnels(ctx) {
    if (ctx.quoteId !== null) return Promise.resolve([{ quote_id: ctx.quoteId }]);
    if (typeof fetch !== 'function') return Promise.resolve([]);
    var path = window.location && window.location.pathname;
    var pieces = typeof path === 'string' ? path.split('/') : [];
    var at = pieces.lastIndexOf('sections');
    var section = at >= 0 && pieces[at + 2] === 'edit' ? pieces[at + 1] : null;
    if (!section) return Promise.resolve([]);
    return cached('/api/admin/leadgen/sections/' + encodeURIComponent(section) + '/usage').then(function (body) {
      return Array.from(new Map(body.usage.variants.map(function (row) { return [row.quote_id, row]; })).values());
    });
  }
  function catalogue(ctx) {
    return funnels(ctx).then(function (quotes) {
      return Promise.all(quotes.map(function (quote) {
        return cached('/api/admin/leadgen/dyn/l1/variables?quote_id=' + encodeURIComponent(quote.quote_id))
          .then(function (data) { return { quote: quote, data: data }; });
      }));
    });
  }

  // setAcceptFormat clears the classic validation limits. Clear only incompatible dynamic
  // settings here, before its single history entry, retaining supported settings in shared groups.
  function clearIncompatible(props, type) {
    if (type !== 'PhoneInputQuestion') delete props.phone_format;
    var dyn = props.dyn;
    if (!dyn) return;
    Object.keys(dyn).forEach(function (key) {
      if (groupTypes[key] && !groupTypes[key].includes(type)) delete dyn[key];
    });
    function trim(key, member, keep) {
      if (keep || !dyn[key]) return;
      delete dyn[key][member];
      if (!Object.keys(dyn[key]).length) delete dyn[key];
    }
    trim('input_look', 'box_size', type === 'FreeTextQuestion');
    trim('input_look', 'clear_button_box', type === 'DateQuestion');
    trim('input_look', 'format', type === 'CurrencyInputQuestion');
    trim('input_look', 'layout_boxes', type === 'AddressAutocompleteQuestion');
    // field_appearance is shared with P04's field questions: keep only P03's own members and looks.
    if (dyn.field_appearance) Object.keys(dyn.field_appearance).forEach(function (member) {
      trim('field_appearance', member, ['look','icon_colour','live_line_icon'].includes(member));
    });
    trim('field_appearance', 'icon_colour', ['PhoneInputQuestion','EmailInputQuestion','NumberRangeQuestion'].includes(type));
    trim('field_appearance', 'live_line_icon', type === 'NumberInputQuestion');
    var look = dyn.field_appearance && dyn.field_appearance.look;
    trim('field_appearance', 'look', (['PhoneInputQuestion','EmailInputQuestion','FreeTextQuestion'].includes(type) &&
      ['label_above','label_inside','box','underline'].includes(look)) ||
      (type === 'NumberInputQuestion' && ['box','label_above'].includes(look)));
    if (type === 'DateQuestion' && dyn.live_line) {
      trim('live_line', 'live_line_look', false);
      if (dyn.live_line && dyn.live_line.live_line_appears === 'count_up') trim('live_line', 'live_line_appears', false);
      var under = dyn.live_line && dyn.live_line.live_line_under;
      if (under && under.shows_when === 'after_continue') delete under.shows_when;
    }
    if (!Object.keys(dyn).length) delete props.dyn;
  }
  function showKind(record, slot, ctx) {
    var select = element(slot, 'select', fieldLabel(ctx));
    var current = formats.find(function (f) { return formatTypes[f[0]] === record.type; });
    choices(select, formats, current && current[0]);
    var note = element(slot, 'small');
    select.addEventListener('change', function (event) {
      event.stopPropagation();
      var selected = api.studio && api.studio.selected();
      var format = select.value;
      if (!selected || selected.question_id !== record.question_id || selected.type === formatTypes[format]) return;
      if (!Object.prototype.hasOwnProperty.call(formatTypes, format)) return;
      var edited = api.collect(selected);
      if (readPath(edited.record, 'props.dyn.secret') || readPath(edited.record, 'props.dyn.hidden_typing')) {
        select.value = current[0];
        note.textContent = 'Turn off Hide typing before changing the kind of a password field.';
        return;
      }
      if (edited.changed) api.select(selected);
      if (selected.props) clearIncompatible(selected.props, formatTypes[format]);
      var answerType = produces[formatTypes[format]];
      if (selected.answer_type !== undefined && answerType) selected.answer_type = answerType;
      api.studio.swapType(selected, { format: format, type: formatTypes[format] });
    });
  }
  function showIcon(record, slot, ctx) {
    var line = ctx.config.mode === 'lineIcon';
    var path = line ? 'props.dyn.field_appearance.live_line_icon' : 'props.icon';
    var select = element(slot, 'select', fieldLabel(ctx));
    var saved = readPath(record, path);
    choices(select, line ? [['☝️', '☝️']].concat(icons) : icons, saved || 'none');
    slot.saveField = function (scratch) {
      var value = select.value;
      if (value === (saved || 'none')) return;
      writePath(scratch, path, value === 'none' ? undefined : value);
    };
  }
  function showStart(record, slot, ctx) {
    var input = element(slot, 'input', fieldLabel(ctx));
    input.setAttribute('type', 'number');
    input.setAttribute('step', 'any');
    var props = record.props || {};
    if (typeof props.min === 'number') input.setAttribute('min', String(props.min));
    if (typeof props.max === 'number') input.setAttribute('max', String(props.max));
    var value = props.defaultValue === undefined ? props.default : props.defaultValue;
    input.value = value == null ? '' : String(value);
    var initial = input.value;
    slot.saveField = function (scratch) {
      if (input.value === initial || (input.validity && input.validity.badInput)) return;
      var number = input.value === '' ? undefined : Number(input.value);
      if (number !== undefined && (!Number.isFinite(number) || (typeof props.min === 'number' && number < props.min) ||
          (typeof props.max === 'number' && number > props.max))) throw Error('Choose a starting number between Lowest and Highest.');
      writePath(scratch, 'props.defaultValue', number);
      writePath(scratch, 'props.default', number);
    };
  }

  function showTextRule(record, slot, ctx) {
    var row = ctx.covered['part-free-text/content/custom-rule'];
    var pattern = row.querySelector('[data-insp-input]');
    var props = record.props || {};
    var original = props.pattern_preset || (props.pattern ? 'custom' : 'none');
    var preset = original;
    var modes = [['none','Anything'],['letters','Letters and spaces only'],['digits','Numbers only'],['custom','Custom rule']];
    var chips = element(slot, 'div'); chips.className = 'lg-insp-chips';
    var tester = row.querySelector('[data-p03-test-rule]');
    if (!tester) {
      tester = element(row, 'div'); tester.setAttribute('data-p03-test-rule','');
      var sample = element(tester, 'input', 'Test answer'); sample.placeholder = 'Test answer';
      var status = element(tester, 'output'); status.setAttribute('aria-live','polite');
      button(tester, 'Test it', function () {
        status.textContent = '';
        if (tester.worker) tester.worker.terminate();
        if (!pattern.value || !sample.value) { status.textContent = 'Enter a rule and a test answer.'; return; }
        var source = "onmessage=function(e){try{postMessage(new RegExp(e.data[0]).test(e.data[1])?'Matches':'Does not match')}catch(_){postMessage('Invalid pattern')}}";
        var url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
        var worker = tester.worker = new Worker(url);
        URL.revokeObjectURL(url);
        function done(message) { if (tester.worker === worker) { status.textContent = message; tester.worker = null; } worker.terminate(); }
        var timer = setTimeout(function () { done('This rule took too long to test.'); }, 750);
        worker.onmessage = function (event) { clearTimeout(timer); done(event.data); };
        worker.onerror = function () { clearTimeout(timer); done('Could not test this pattern.'); };
        worker.postMessage([pattern.value, sample.value]);
      });
    }
    pattern.value = props.pattern || '';
    function paint() {
      row.hidden = preset !== 'custom';
      Array.from(chips.querySelectorAll('button')).forEach(function (b) { b.setAttribute('aria-pressed',String(b.value === preset)); });
    }
    modes.forEach(function (mode) {
      var item = button(chips,mode[1],function () { preset = mode[0]; paint(); api.onInput(ctx.controlId); });
      item.value = mode[0]; item.setAttribute('data-insp-option',mode[1]);
    });
    tester.querySelector('input').value = '';
    tester.querySelector('output').textContent = '';
    paint();
    slot.saveField = function (scratch) {
      if (preset === 'custom' && !pattern.value && (preset !== original || props.pattern)) throw Error('Enter the custom rule first.');
      if (preset !== original) writePath(scratch,'props.pattern_preset',preset === 'none' ? undefined : preset);
      if (preset === 'custom') {
        if (pattern.value !== (props.pattern || '')) {
          if (pattern.value.length > 200) throw Error('Use at most 200 characters in the custom rule.');
          if (pattern.value) { try { new RegExp(pattern.value); } catch (_) { throw Error('Enter a valid regular expression.'); } }
          writePath(scratch,'props.pattern',pattern.value || undefined);
        }
      } else if (preset !== original) writePath(scratch,'props.pattern',undefined);
    };
  }

  function phoneMode(format) {
    if (!format || format === 'nanp') return 'nanp';
    if (typeof format === 'string') return format;
    var pattern = format.mask && format.mask.pattern;
    if (pattern === '(3) 3-4') return 'nanp';
    return pattern === '3-4' ? 'seven_digits' : 'custom';
  }
  function showPhone(record, slot, ctx) {
    var props = record.props || {};
    var source = props.phone_format;
    var draft = cloneRecord(props);
    var current = phoneMode(source);
    var custom = ctx.covered['part-phone/content/custom-pattern'].querySelector('input');
    var message = ctx.covered['part-phone/content/if-the-answer-is-wrong-say'].querySelector('input');
    var group = element(slot, 'div');
    group.className = 'studio-segmented lg-insp-chips';
    var preview = element(custom.parentNode, 'small');
    preview.setAttribute('data-p03-mask-preview', '');
    function savedMessage() {
      var f = draft.phone_format;
      return draft.error_text || (f && (f.mask || f.custom) || {}).message || '';
    }
    function setMessage(value) {
      var f = draft.phone_format;
      var owner = !draft.error_text && f && (f.mask || f.custom);
      var obj = owner || draft, key = owner ? 'message' : 'error_text';
      if (value) obj[key] = value;
      else delete obj[key];
    }
    function newFormat(next) {
      var value = savedMessage();
      draft.phone_format = next;
      if (value && !draft.error_text) setMessage(value);
    }
    function draw() {
      var f = draft.phone_format;
      var mask = f && f.mask;
      var pattern = mask && mask.pattern;
      custom.value = pattern || '';
      custom.disabled = current !== 'custom';
      message.value = savedMessage();
      preview.textContent = f && f.custom ? 'Saved custom rule: ' + f.custom.regex : pattern ? (parseMask(pattern) || {}).scaffold || pattern : '';
      Array.from(group.querySelectorAll('button')).forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-pattern') === current));
      });
    }
    var parseMask = typeof parsePhoneMask === 'function' ? parsePhoneMask : function () { return null; };
    patterns.forEach(function (pair) {
      var b = button(group, pair[1], function () {
        if (current === pair[0]) return;
        current = pair[0];
        if (current !== 'custom') newFormat(current === 'seven_digits' ? { mask: { pattern: '3-4' } } :
          current === 'nanp' ? { mask: { pattern: '(3) 3-4' } } : current);
        draw();
        if (current === 'custom') custom.focus();
        api.onInput(ctx.controlId);
      });
      b.setAttribute('data-insp-option', pair[1]);
      b.setAttribute('data-pattern', pair[0]);
    });
    // Covered rows live beside the owning slot and survive a selection change.
    function editPattern() {
      if (current !== 'custom') return;
      var raw = custom.value.trim();
      var parsed = raw && parseMask(raw);
      preview.textContent = parsed ? parsed.scaffold : raw ? ${JSON.stringify(LEADGEN_PHONE_MASK_ERROR)} : '';
      if (custom.setCustomValidity) custom.setCustomValidity(raw && !parsed ? ${JSON.stringify(LEADGEN_PHONE_MASK_ERROR)} : '');
      if (!raw) {
        if (draft.phone_format && typeof draft.phone_format === 'object') {
          var previous = savedMessage();
          delete draft.phone_format;
          if (previous) draft.error_text = previous;
        }
        return;
      }
      if (!parsed) return;
      var f = draft.phone_format;
      if (f && f.mask) f.mask.pattern = raw;
      else newFormat({ mask: { pattern: raw } });
    }
    // As the legacy mask editor: the saved message carries no surrounding spaces.
    function editMessage() { setMessage(message.value.trim()); }
    // A single pair of listeners follows the current draft across repopulation.
    if (!custom.p03Forward) { inputEvents(custom, function () { custom.p03Edit(); }); custom.p03Forward = true; }
    if (!message.p03Forward) { inputEvents(message, function () { message.p03Edit(); }); message.p03Forward = true; }
    custom.p03Edit = editPattern;
    message.p03Edit = editMessage;
    draw();
    slot.saveField = function (scratch) {
      if (current === 'custom' && custom.value && !parseMask(custom.value)) throw Error(${JSON.stringify(LEADGEN_PHONE_MASK_ERROR)});
      ['phone_format','error_text'].forEach(function (key) {
        if (JSON.stringify(draft[key]) !== JSON.stringify(props[key]))
          writePath(scratch, 'props.' + key, replayValue(props[key], draft[key], readPath(scratch, 'props.' + key)));
      });
    };
  }

  function showList(record, slot, ctx) {
    var countries = ctx.config.mode === 'countries';
    var path = countries ? 'props.dyn.phone_country.country.countries_offered' : 'props.dyn.email_check.blocked_domains';
    var saved = readPath(record, path);
    // Catalogue: Countries offered lists United States · US pattern and Israel · Israel pattern.
    var defaults = countries ? [{iso:'US',pattern:'nanp'},{iso:'IL',pattern:'il'}] : [];
    var displayed = Array.isArray(saved) ? saved : defaults;
    // The picker row is covered by this widget: the phone_country validator needs the country list
    // whenever the picker shows (dynamic/l1/inputs.ts readPhoneCountry), so both save together.
    var pickerPath = 'props.dyn.phone_country.country.picker';
    var pickerRow = countries && ctx.covered['part-phone/content/country/country-picker'];
    var savedPicker = countries ? readPath(record, pickerPath) : undefined;
    var pickerLabels = { hidden: 'Hidden', flag_and_code: 'Flag and code' };
    if (pickerRow) Array.from(pickerRow.querySelectorAll('[data-insp-option]')).forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-insp-option') === pickerLabels[savedPicker || 'hidden']));
    });
    function chosenPicker() {
      var pressed = pickerRow && pickerRow.querySelector('[data-insp-option][aria-pressed="true"]');
      var label = pressed && pressed.getAttribute('data-insp-option');
      return label === 'Flag and code' ? 'flag_and_code' : label === 'Hidden' ? 'hidden' : savedPicker || 'hidden';
    }
    var rows = cloneRecord(displayed);
    var list = element(slot, 'ol', fieldLabel(ctx));
    var add = button(slot, countries ? '+ Add country' : '+ Add an ending', function () {
      rows.push(countries ? { iso: '', pattern: 'nanp' } : '');
      draw();
      var fields = list.querySelectorAll('input');
      if (fields.length) fields[fields.length - 1].focus();
    });
    function draw() {
      list.textContent = '';
      rows.forEach(function (item, index) {
        var row = element(list, 'li');
        var input = element(row, 'input', countries ? 'Country code' : 'Email ending');
        input.value = countries ? item.iso : item;
        if (countries) {
          input.setAttribute('maxlength','2');
          input.setAttribute('placeholder','US');
          var pattern = element(row, 'select', 'Typing pattern');
          choices(pattern, patterns, item.pattern);
          inputEvents(pattern, function () { item.pattern = pattern.value; });
        } else input.setAttribute('placeholder','@example.com');
        inputEvents(input, function () {
          if (countries) item.iso = input.value.trim().toUpperCase();
          else rows[index] = input.value;
        });
        button(row, countries ? 'Remove' : 'Remove ending ' + (index + 1), function () {
          rows.splice(index, 1);
          draw();
          api.onInput(ctx.controlId);
        });
      });
      add.disabled = !countries && rows.length >= 50;
    }
    draw();
    slot.saveField = function (scratch) {
      var filled = rows.filter(function (row) { return countries ? row.iso : row.trim(); });
      var picker = countries ? chosenPicker() : undefined;
      if (countries && picker !== (savedPicker || 'hidden')) {
        // Hidden is the absent default: choosing it clears only the stored picker leaf.
        writePath(scratch, pickerPath, picker === 'hidden' && savedPicker !== 'hidden' ? undefined : picker);
        if (picker === 'flag_and_code' && !Array.isArray(saved)) {
          if (!filled.length) throw Error('Offer at least one country with a typing pattern.');
          writePath(scratch, path, filled);
          return;
        }
      }
      if (JSON.stringify(displayed) !== JSON.stringify(filled)) writePath(scratch, path, filled.length ? filled : undefined);
    };
  }

  function loadPicker(select, slot, ctx, selected, onlyCalculations) {
    select.setAttribute('data-entry-list', '');
    choices(select, [['', onlyCalculations ? 'Choose a calculation' : 'Insert a value']], selected);
    var note = element(slot, 'small');
    var token = slot.p03Selection;
    if (typeof fetch !== 'function') return;
    catalogue(ctx).then(function (catalogues) {
      if (slot.p03Selection !== token) return;
      function draw(items) {
        var options = [], seen = new Set();
        items.forEach(function (result) {
          var data = result.data;
          function add(items, prefix) {
            (items || []).forEach(function (item) {
              var ref = prefix + item.id;
              if (!seen.has(ref)) { seen.add(ref); options.push([ref, item.label]); }
            });
          }
          add(data.settings.calcs, 'calc:');
          if (!onlyCalculations) {
            add(data.answers, ''); add(data.ready, ''); add(data.settings.timers, 'timer:');
          }
        });
        choices(select, [['', onlyCalculations ? 'Choose a calculation' : 'Insert a value']].concat(options), select.value);
        note.textContent = options.length ? '' : items.length ? 'Add one in Logic › Variables.' : 'This section has no funnel yet.';
      }
      if (catalogues.length > 1) {
        var scope = element(slot, 'select', 'Funnel for these values');
        var rows = catalogues.map(function (c) { return [String(c.quote.quote_id), c.quote.quote_name || String(c.quote.quote_id)]; });
        choices(scope, [['', 'All funnels using this section']].concat(rows), '');
        scope.addEventListener('input', function (event) { event.stopPropagation(); });
        scope.addEventListener('change', function (event) {
          event.stopPropagation();
          draw(scope.value ? catalogues.filter(function (c) { return String(c.quote.quote_id) === scope.value; }) : catalogues);
        });
      }
      draw(catalogues);
    }).catch(function () { if (slot.p03Selection === token) note.textContent = 'Could not load funnel values. Reopen the question to retry.'; });
  }
  function showCalculation(record, slot, ctx) {
    var path = live + '.' + ctx.config.field;
    var spanPath = live + '.spans.' + ctx.config.chip;
    var select = element(slot, 'select', fieldLabel(ctx));
    var saved = readPath(record, path);
    loadPicker(select, slot, ctx, saved, true);
    slot.saveField = function (scratch) {
      if (select.value === (saved || '')) return;
      var ref = select.value || undefined;
      writePath(scratch, path, ref);
      var span = readPath(scratch, spanPath);
      // The projector synthesizes value/band when absent. Update an explicit chip in place,
      // preserving its format, round and fallback, and keep it when clearing the picker.
      if (ref && span) span.var = ref;
    };
  }
  function showLiveText(record, slot, ctx) {
    var path = live + '.' + ctx.config.field;
    var saved = readPath(record, path) || '';
    var area = element(slot, 'textarea', fieldLabel(ctx));
    area.value = saved;
    if (api.liveValueBox && slot.closest('[data-builder-studio]')) {
      var initial = readPath(record, live + '.spans') || {};
      var readSpans = api.liveValueBox(area, ctx, initial);
      slot.saveField = function (scratch) {
        if (area.value !== saved) writePath(scratch, path, area.value || undefined);
        var spans = readSpans();
        Object.keys(spans).forEach(function (key) {
          if (JSON.stringify(initial[key]) !== JSON.stringify(spans[key])) writePath(scratch, live + '.spans.' + key, spans[key]);
        });
      };
      return;
    }
    var added = new Map();
    var select = element(slot, 'select', 'Insert a value');
    loadPicker(select, slot, ctx, '', false);
    select.addEventListener('change', function () {
      var ref = select.value;
      if (!ref) return;
      var spans = readPath(record, live + '.spans') || {};
      var key = Object.keys(spans).find(function (key) { return spans[key].var === ref && !spans[key].format; });
      if (!key) {
        var base = ref.toLowerCase().replace(/[^a-z0-9_]/g,'_').slice(0,26);
        key = base;
        var index = 1;
        while (Object.prototype.hasOwnProperty.call(spans,key) || (added.has(key) && added.get(key) !== ref)) key = base + '_' + index++;
        added.set(key, ref);
      }
      var start = area.selectionStart == null ? area.value.length : area.selectionStart;
      var end = area.selectionEnd == null ? start : area.selectionEnd;
      var chip = '{{v:' + key + '}}';
      area.value = area.value.slice(0,start) + chip + area.value.slice(end);
      area.focus();
      if (area.setSelectionRange) area.setSelectionRange(start + chip.length, start + chip.length);
      select.value = '';
    });
    slot.saveField = function (scratch) {
      if (area.value !== saved) writePath(scratch, path, area.value || undefined);
      added.forEach(function (ref, key) {
        if (area.value.includes('{{v:' + key + '}}')) writePath(scratch, live + '.spans.' + key, { var: ref });
      });
    };
  }
  var show = { textRule: showTextRule, kind: showKind, icon: showIcon, lineIcon: showIcon, start: showStart, phone: showPhone,
    countries: showList, domains: showList, liveText: showLiveText, calculation: showCalculation };
  api.p03Sources = {
    funnels: funnels, catalogue: catalogue,
    section: function (id) {
      return cached('/api/admin/leadgen/sections/' + encodeURIComponent(id)).then(function (result) {
        var section = result.section || result;
        var raw = section.content || section.content_json;
        var content = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return content && content.components || [];
      });
    }
  };
  api.widget('r6-p03', {
    populate: function (record, slot, ctx) {
      slot.textContent = '';
      slot.saveField = null;
      slot.p03Selection = {};
      if (ctx.config.mode === 'phone') {
        var prior = ctx.covered['part-phone/content/custom-pattern'].querySelector('[data-p03-mask-preview]');
        if (prior) prior.parentNode.removeChild(prior);
      }
      show[ctx.config.mode](record, slot, ctx);
    },
    collect: function (scratch, slot) { if (slot.saveField) slot.saveField(scratch); }
  });`;

registerInspectorWidget({
  id: IDS[0], lane: "3", owns: [],
  source: { kind: "script", html: () => "", get script() {
    ensureDynamicRegistered();
    const groups: Record<string, readonly string[] | "*"> = Object.fromEntries(dynOptionGroups().filter(group => group.forTypes !== "*").map(group => [group.key, group.forTypes]));
    // The shared field_appearance group also covers P04's field questions; a kind change here keeps it only on P03's types.
    groups.field_appearance = fieldAppearanceP03.types;
    return "var groupTypes = " + JSON.stringify(groups) + ";\n" + fieldScript + "\n" + questionCanvasScript;
  } },
});

// Keep the L2 password collector and its secret flag together. Move each native input into its
// catalogue row inside the same collector root, so its existing validation and enable switch apply.
const passwordRows = {
  "show-a-show-hide-button": "reveal", "at-least": "min", "message-when-it-is-too-short": "short-text",
  "must-match": "match", "message-when-they-don-t-match": "mismatch-text",
};
registerInspectorWidget({
  id: IDS[1], lane: "3", owns: ["props.dyn.hidden_typing", "props.dyn.secret"],
  source: { kind: "script", html: passwordEditors[0]!.html, script: `
    var rows = ${JSON.stringify(passwordRows)};
    var stored = {reveal:'show_hide', min:'min_length', 'short-text':'short_text', match:'must_match', 'mismatch-text':'mismatch_text'};
    var group = dynGroupWidget('$config', 'Hide typing');
    function addMatches(select, nodes, current, seen) {
      (nodes || []).forEach(function (node) {
        if (node.type === 'FreeTextQuestion' && node.question_id !== current.question_id && node.props && node.props.dyn && node.props.dyn.hidden_typing) {
          var key = node.question_key || (/^[A-Za-z0-9_-]{1,62}$/.test(node.question_id) ? 'q_' + node.question_id : '');
          if (key && !seen.has(key)) {
            var opt = document.createElement('option');
            opt.value = key;
            opt.textContent = node.props.label || node.label || node.internal_field || key;
            select.appendChild(opt);
            seen.add(key);
          }
        }
        if (node.children) addMatches(select, node.children, current, seen);
      });
    }
    window.__LG_INSPECTOR__.widget('r6-p03-2', {
      mount: function (slot, ctx) {
        Object.keys(ctx.covered).forEach(function (id) {
          var row = ctx.covered[id];
          var caption = row.querySelector('.form-label').textContent;
          var input = slot.querySelector('[data-l2="hidden-' + rows[id.split('/').pop()] + '"]');
          var old = input.closest('label');
          var parent = old.parentNode;
          parent.appendChild(row);
          row.textContent = '';
          var label = document.createElement('label');
          label.className = 'form-label';
          label.textContent = caption;
          input.setAttribute('aria-label', caption);
          var key = stored[rows[id.split('/').pop()]];
          ['input','change'].forEach(function (event) { input.addEventListener(event, function () { slot.passwordChanges.add(key); }); });
          label.appendChild(input);
          row.appendChild(label);
          parent.removeChild(old);
        });
      },
      populate: function (record, slot, ctx) {
        if (slot.passwordQuestion !== record.question_id || !slot.passwordChanges) {
          slot.passwordQuestion = record.question_id;
          slot.passwordChanges = new Set();
        }
        group.populate(record, slot, ctx);
        var select = slot.querySelector('[data-l2="hidden-match"]');
        var config = readPath(record, 'props.dyn.hidden_typing');
        var version = slot.passwordQuery = {};
        if (!config || !select || typeof fetch !== 'function') return;
        window.__LG_INSPECTOR__.p03Sources.catalogue(ctx).then(function (catalogues) {
          var screens = new Set();
          catalogues.forEach(function (item) { (item.data.screens || []).forEach(function (s) { screens.add(s.public_id); }); });
          return Promise.all(Array.from(screens, function (id) {
            return window.__LG_INSPECTOR__.p03Sources.section(id);
          }));
        }).then(function (sections) {
          if (slot.passwordQuery !== version) return;
          var userChoice = select.value;
          var seen = new Set(Array.from(select.querySelectorAll('option'), function (opt) { return opt.value; }));
          sections.forEach(function (nodes) { addMatches(select, nodes, record, seen); });
          if (userChoice) select.value = userChoice;
          else if (config.must_match && !slot.passwordEdited && seen.has(config.must_match)) select.value = config.must_match;
          slot.querySelector('[data-l2="hidden-match-missing"]').hidden = !config.must_match || seen.has(config.must_match);
        }).catch(function () { /* Keep the local password choices and the original saved match. */ });
        slot.passwordEdited = false;
        select.onchange = function () { slot.passwordEdited = true; };
      },
      collect: function (scratch, slot, ctx) {
        var path = 'props.dyn.hidden_typing';
        var before = readPath(scratch,path);
        var target = cloneRecord(scratch);
        group.collect(target,slot,ctx);
        var after = readPath(target,path);
        if (!!before !== !!after) {
          writePath(scratch,path,after);
          writePath(scratch,'props.dyn.secret',readPath(target,'props.dyn.secret'));
        } else if (after) {
          slot.passwordChanges.forEach(function (key) {
            if (before[key] !== after[key]) writePath(scratch,path+'.'+key,after[key]);
          });
        }
      }
    });` },
});

registerInspectorWidget({
  id: IDS[2], lane: "3", owns: ["props.dyn.vars"],
  source: {
    kind: "script", html: () => '<div data-l1-spans></div>',
    script: `
    var group = dynGroupWidget('$config', 'Values from answers');
    var api = window.__LG_INSPECTOR__;
    api.widget('r6-p03-3', {
      populate: function (record, slot, ctx) {
        group.populate(record, slot, ctx);
        if (ctx.quoteId !== null || typeof fetch !== 'function') return;
        var ticket = slot.quoteQuery = {};
        window.__LG_INSPECTOR__.p03Sources.funnels(ctx).then(function (quotes) {
          if (slot.quoteQuery !== ticket || !quotes.length) return;
          var select = slot.querySelector('[data-p03-funnel]');
          if (!select) {
            select = document.createElement('select');
            select.className = 'form-select';
            select.setAttribute('aria-label', 'Values from funnel');
            select.setAttribute('data-p03-funnel', '');
            select.setAttribute('data-entry-list', '');
            slot.appendChild(select);
            select.addEventListener('input', function (event) { event.stopPropagation(); });
            select.addEventListener('change', function (event) { event.stopPropagation(); slot.refreshP03Funnel(); });
          }
          slot.refreshP03Funnel = function () {
            var entry = slot.closest('[data-insp-entry]');
            entry.setAttribute('data-lg-quote-id', select.value);
            slot.setAttribute('data-quote-id', select.value);
            Array.from(entry.querySelectorAll('[data-dyn-var-target]')).forEach(function (button) {
              button.setAttribute('data-quote-id', select.value);
            });
            // Repaint the existing span rows now that quoteFor() can resolve their names.
            group.populate(slot.inspectorGroupDraft || record, slot, Object.assign({}, ctx, { quoteId: Number(select.value) }));
          };
          var previous = select.value;
          select.textContent = '';
          quotes.forEach(function (q) {
            var opt = document.createElement('option'); opt.value = String(q.quote_id);
            opt.textContent = q.quote_name || String(q.quote_id); select.appendChild(opt);
          });
          select.hidden = quotes.length < 2;
          select.value = quotes.some(function (q) { return String(q.quote_id) === previous; }) ? previous : String(quotes[0].quote_id);
          slot.refreshP03Funnel();
        }).catch(function () {});
      },
      collect: group.collect
    });`,
  },
});
