import type { InspectorWidgetDef } from "../../../../admin/leadgen/inspector/types";
import { CONDITION_EDITOR_SCRIPT } from "../../../../admin/leadgen/dynamic/l7/condition-editor";
import { VISITOR_RULE_FIELDS } from "../../../../admin/leadgen/rule-fields-visitor";
import { RULES_BUILDER_SCRIPT } from "../../../../admin/leadgen/ui-rules-builder";
import { FORMAT_DEFS } from "../l1/formats";

// One row may own both ends of a range, or both views of a tile list. Keep a
// draft per mounted selection. The binder copies only explicitly edited paths.
export const highlightWidget: InspectorWidgetDef = {
  id: "r6-p05", lane: "4", owns: [],
  source: { kind: "script", html: () => "", script: String.raw`
  var api = window.__LG_INSPECTOR__, prefix = 'part-highlight/';
  var formats = ${JSON.stringify(FORMAT_DEFS)};
  var newGroups = new WeakMap(), newStats = new WeakMap(), observedStudio;
  function el(parent, tag, label) {
    var item = document.createElement(tag);
    if (label) item.setAttribute('aria-label', label);
    if (tag === 'input') item.className = 'form-input';
    if (tag === 'select') item.className = 'form-select';
    parent.appendChild(item);
    return item;
  }
  function option(select, value, label) {
    var item = el(select, 'option');
    item.value = value;
    item.textContent = label;
  }
  function button(parent, label, click, aria) {
    var item = el(parent, 'button', aria || label);
    item.setAttribute('type', 'button');
    item.className = 'btn btn-sm btn-outline-secondary';
    item.textContent = label;
    if (click) item.addEventListener('click', click);
    return item;
  }
  function chips(box, labels, choose) {
    var group = el(box, 'div');
    group.className = 'studio-segmented lg-insp-chips';
    group.setAttribute('role', 'group');
    var buttons = labels.map(function(label) {
      var item = button(group, label, function() { if (!item.disabled) choose(label); });
      item.setAttribute('data-insp-option', label);
      return item;
    });
    return function(current, enabled) {
      buttons.forEach(function(item) {
        item.setAttribute('aria-pressed', String(item.textContent === current));
        item.disabled = enabled === false;
      });
    };
  }
  function coveredSlot(ctx, suffix) {
    var field = ctx.covered[prefix + suffix];
    var target = field.querySelector('[data-p05-row]');
    if (!target) {
      Array.from(field.children).forEach(function(child) {
        if (!child.classList.contains('form-label') && !child.hasAttribute('data-lg-source')) field.removeChild(child);
      });
      target = el(field, 'div');
      target.setAttribute('data-p05-row', '');
    }
    target.textContent = '';
    return target;
  }
  function touch(ctx) { api.onInput(ctx.controlId); }
  function getJson(url) {
    return fetch(url).then(function(r) { if (!r.ok) throw Error('Could not load choices'); return r.json(); });
  }
  function catalogue(view) {
    if (view.options) return view.options;
    var section = api.studio && api.studio.state && api.studio.state();
    var sectionEl = document.querySelector('[data-section-public-id]');
    var sectionId = section && section.public_id || sectionEl && sectionEl.getAttribute('data-section-public-id');
    view.options = p05QuoteIds(view.ctx).then(function(ids) {
      if (!ids.length) ids = [null];
      // A placed funnel keeps its earlier-question cutoff; a rule-only or
      // detached owner offers every answer of its funnel (p05VariableQuery).
      return Promise.all(ids.map(function(id) {
        return p05VariableQuery(id, sectionId, view.qid).then(function(query) {
          return getJson('/api/admin/leadgen/dyn/variables?' + query);
        });
      }));
    }).then(function(responses) {
      var picks = new Map();
      responses.forEach(function(data) {
        data.groups.forEach(function(group) {
          group.items.forEach(function(item) { if (!picks.has(item.id)) picks.set(item.id, item); });
        });
      });
      return picks;
    }).catch(function(error) { view.options = null; throw error; });
    return view.options;
  }
  function fillPicker(picker, view, selected, after) {
    var request = {};
    picker.p05Request = request;
    function populate(picks) {
      picker.textContent = '';
      option(picker, '', 'Choose a value');
      picks.forEach(function(item) { option(picker, item.id, item.label); });
      if (selected && !picks.has(selected)) option(picker, selected, selected);
      picker.value = selected || '';
    }
    populate(new Map());
    catalogue(view).then(function(picks) {
      if (picker.p05Request !== request) return;
      populate(picks);
      if (after) after(picks);
    }).catch(function() {
      if (picker.p05Request === request) picker.title = 'Could not load values. Open the picker again to retry.';
    });
  }

  function choiceSetting(slot, view) {
    var ctx = view.ctx, cfg = ctx.config;
    var speed = cfg.path === 'props.dyn.count_up.speed';
    var count = readPath(view.record, 'props.dyn.count_up');
    var enabled = !speed || !!count;
    var current = readPath(view.record, cfg.path);
    // Number size: a typed exact size beside the named one, see the binding.
    var exact = cfg.exact, typed = exact && readPath(view.record, exact.path);
    var looks = exact && view.record.look && view.record.look[exact.look[0]];
    var looked = !!looks && looks[exact.look[1]] !== undefined;
    var label = Object.keys(cfg.choices).find(function(key) {
      return looked && typed !== undefined ? exact.px[cfg.choices[key]] === typed : cfg.choices[key] === current;
    }) || cfg.fallback;
    function exactBox() {
      var field = exact && slot.closest('[data-insp-entry]')
        .querySelector('[data-insp-control="' + ctx.controlId.split('/')[0] + '/' + exact.control + '"]');
      return field && field.querySelector('input');
    }
    var show = chips(slot, Object.keys(cfg.choices), function(pick) {
      var stored = cfg.choices[pick], box = exactBox();
      var given = looked ? String(exact.px[stored]) : '';
      if (!enabled || (pick === label && !(box && box.value !== given))) return;
      label = pick;
      if (box) box.value = given;
      view.change = function(record) {
        if (!speed || readPath(record, 'props.dyn.count_up')) {
          var last = !box || box.value === given;
          // One value as a look: the press only types its size. A second changed field would win over a size typed back.
          // A name taken off by the funnel default goes back as the stored size's own: without it the save resets the size.
          if (looked) {
            if (last) writePath(record, exact.path, exact.px[stored]);
            if (readPath(record, cfg.path) === undefined) {
              writePath(record, cfg.path, Object.keys(exact.px).find(function(name) { return exact.px[name] === looks[exact.look[1]]; }));
            }
            return;
          }
          // The opened exact size typed back: the name goes back too, so the part is as it was opened.
          if (exact && !last && box.value !== '' && Number(box.value) === typed) return;
          writePath(record, cfg.path, current === undefined && pick === cfg.fallback ? undefined : stored);
          if (exact && last) writePath(record, exact.path, undefined);
        }
      };
      show(label, enabled);
      touch(ctx);
    });
    show(label, enabled);
    if (!speed) return;
    var panel = slot.closest('[data-insp-entry]');
    var toggle = panel.querySelector('[data-insp-control="' + ctx.controlId.split('/')[0] + '/animation/count-up-when-shown"]');
    function countChanged() {
      if (slot.p05 !== view) return;
      var input = toggle.querySelector('input[type="checkbox"]');
      if (input) { enabled = input.checked; show(label, enabled); }
    }
    if (slot.countListener) toggle.removeEventListener('change', slot.countListener);
    slot.countListener = countChanged;
    toggle.addEventListener('change', countChanged);
  }

  function numberSettings(slot, view) {
    var ctx = view.ctx, props = view.record.props;
    var from = 'number', to = 'number_to';
    var refs = { number: props.number, number_to: props.number_to };
    var edited = new Map();
    var range = props.number_mode === 'range', endpoint = from;
    var orBox = coveredSlot(ctx, 'content/or-a-value'), formatBox = coveredSlot(ctx, 'content/written-as');
    var chooseMode = chips(slot, ['One number', 'A range (from – to)'], function(label) {
      var next = label !== 'One number';
      if (range === next) return;
      range = next;
      edited.set('number_mode', next ? 'range' : props.number_mode === undefined ? undefined : 'one');
      edited.set(to, next ? refs[to] : undefined);
      if (!next) endpoint = from;
      render(); touch(ctx);
    });
    var far = el(slot, 'input', 'End of range');
    far.setAttribute('type', 'number'); far.setAttribute('step', 'any');
    far.addEventListener('input', function() {
      if (!range || (far.validity && far.validity.badInput)) return;
      var value = far.value === '' ? undefined : Number(far.value);
      if (value !== undefined && !Number.isFinite(value)) return;
      refs[to] = value === undefined ? undefined : { num: value };
      endpoint = to; edited.set(to, refs[to]); render();
    });
    var endpoints = el(orBox, 'select', 'Range endpoint');
    option(endpoints, from, 'From'); option(endpoints, to, 'To');
    endpoints.addEventListener('change', function() {
      endpoint = range && endpoints.value === to ? to : from; render();
      if (!picker.hidden) openPicker();
    });
    button(orBox, '+ Value', openPicker);
    button(orBox, 'Format of a value…', function() {
      if (!format.disabled) format.focus(); else openPicker();
    });
    var picker = el(orBox, 'select', 'Use a value');
    picker.hidden = true;
    var format = el(formatBox, 'select', 'Written as');
    formats.forEach(function(item) { option(format, item.id, item.label); });
    function render() {
      var value = refs[endpoint];
      chooseMode(range ? 'A range (from – to)' : 'One number');
      far.hidden = endpoints.hidden = !range;
      far.value = refs[to] && refs[to].num !== undefined ? String(refs[to].num) : '';
      endpoints.value = endpoint;
      format.disabled = !(value && value.var);
      format.value = value && value.var ? (value.format || 'as_is') : 'whole';
      if (value && value.var) {
        if (!picker.querySelectorAll('option').length || !Array.from(picker.querySelectorAll('option')).some(function(o) { return o.value === value.var; })) option(picker, value.var, value.var);
        picker.value = value.var;
      } else picker.value = '';
    }
    function openPicker() {
      picker.hidden = false; picker.focus();
      var selected = refs[endpoint];
      fillPicker(picker, view, selected && selected.var);
    }
    function updateRef(ref) {
      refs[endpoint] = ref; edited.set(endpoint, ref);
      if (endpoint === from) {
        var nearField = slot.closest('[data-insp-entry]').querySelector('[data-insp-control="part-highlight/content/the-number"]');
        var nearSlot = nearField && nearField.querySelector('[data-insp-widget-slot]');
        if (nearSlot && nearSlot.valueRef) {
          var node = cloneRecord(view.record);
          node.props.number = ref;
          widgets['value-ref'].populate(node, nearSlot, { controlId: prefix + 'content/the-number', config: {path:'props.number'}, quoteId: ctx.quoteId });
        }
      }
      render(); touch(ctx);
    }
    picker.addEventListener('change', function() {
      if (!picker.value) return;
      var ref = refs[endpoint], next = ref && ref.var ? Object.assign({}, ref) : {};
      next.var = picker.value; updateRef(next);
    });
    format.addEventListener('change', function() {
      if (format.disabled || !refs[endpoint] || !refs[endpoint].var) return;
      updateRef(Object.assign({}, refs[endpoint], { format: format.value }));
    });
    var nearRow = slot.closest('[data-insp-entry]').querySelector('[data-insp-control="part-highlight/content/the-number"]');
    function typed() {
      var nearSlot = nearRow.querySelector('[data-insp-widget-slot]');
      if (slot.p05 !== view || !nearSlot.valueRef) return;
      refs[from] = nearSlot.valueRef.value;
      edited.delete(from); endpoint = from; render();
    }
    if (slot.nearListener) {
      nearRow.removeEventListener('input', slot.nearListener); nearRow.removeEventListener('change', slot.nearListener);
    }
    slot.nearListener = typed;
    nearRow.addEventListener('input', typed); nearRow.addEventListener('change', typed);
    view.change = function(record) { edited.forEach(function(v, key) { writePath(record, 'props.' + key, v); }); };
    if (refs.number && refs.number.var || refs.number_to && refs.number_to.var) {
      picker.hidden = false; fillPicker(picker, view, refs[endpoint] && refs[endpoint].var);
    }
    render();
  }

  function statsGroup(slot, view) {
    var node = view.record;
    function ref() { return typeof findRef === 'function' && findRef(node.question_id); }
    function existing(r) {
      var parent = r && r.parent;
      return parent && parent.type === 'Stack' && parent.props && parent.props.direction === 'horizontal'
        && parent.children.length <= 3 && parent.children.every(function(child) { return child.type === 'BigNumber'; }) ? parent : null;
    }
    var names = ['One', 'Two side by side', 'Three side by side'];
    var start = existing(ref());
    var show = chips(slot, names, function(name) {
      var target = names.indexOf(name) + 1;
      var r = ref(), group = existing(r);
      if (!r || target === (group ? group.children.length : 1)) return;
      if (!group && r.depth > MAX_DEPTH) {
        if (typeof showRefusal === 'function') showRefusal('This group would exceed the maximum nesting depth.');
        return;
      }
      // Keep the row in the outer sibling list. Width, alignment and offsets
      // still belong to the selected stat.
      api.select(r.node);
      if (api.studio.on && observedStudio !== api.studio) {
        observedStudio = api.studio;
        api.studio.on('saved', function() { newGroups = new WeakMap(); newStats = new WeakMap(); });
      }
      if (!group) {
        group = { type: 'Stack', question_id: newQuestionId(), props: { direction:'horizontal' }, children:[r.node] };
        var originalLayout = r.node.layout && cloneRecord(r.node.layout);
        if (r.node.layout && r.node.layout.row) {
          group.layout = { row:r.node.layout.row };
          delete r.node.layout.row;
          if (!Object.keys(r.node.layout).length) delete r.node.layout;
        }
        newGroups.set(group, { original:r.node, layout:originalLayout, shell:groupShell(group) });
        r.list.splice(r.index, 1, group);
      }
      var groupRef = findRef(group.question_id);
      while (group.children.length < target) {
        var stat = { type:'BigNumber', question_id:newQuestionId(), props:{ number:{ num:150 } } };
        newStats.set(stat, JSON.stringify(stat));
        group.children.push(stat);
      }
      if (group.children.length > target) {
        var keep = group.children.filter(function(child) { return child !== r.node; }).slice(0, target - 1);
        keep.push(r.node);
        // Retract fresh, untouched placeholders. Preserve authored stats as
        // standalone parts after the outer row, with their content intact.
        var detached = group.children.filter(function(child) {
          return keep.indexOf(child) < 0 && newStats.get(child) !== JSON.stringify(child);
        });
        group.children = group.children.filter(function(child) { return keep.indexOf(child) >= 0; });
        var after = groupRef.index + 1, rowId = group.layout && group.layout.row;
        while (rowId && groupRef.list[after] && groupRef.list[after].layout && groupRef.list[after].layout.row === rowId) after++;
        groupRef.list.splice.apply(groupRef.list, [after, 0].concat(detached));
        var draft = newGroups.get(group);
        if (target === 1 && draft && groupShell(group) === draft.shell) {
          if (rowId) writePath(r.node, 'layout.row', rowId, draft.original === r.node ? {layout:draft.layout} : undefined);
          groupRef.list.splice(groupRef.index, 1, r.node);
        }
      }
      api.studio.afterModelChange(); api.studio.select(node.question_id);
      show(name);
    });
    show(names[(start ? start.children.length : 1) - 1]);
  }
  function groupShell(group) {
    var shell = Object.assign({}, group);
    delete shell.children;
    return JSON.stringify(shell);
  }

  function tileSettings(slot, view) {
    var ctx = view.ctx;
    var rows = cloneRecord(view.record.props.tiles_under_number || []);
    var rulesBox = coveredSlot(ctx, 'action/show-a-tile-only-when');
    var edited = false, revision = 0;
    var fieldsReady, fieldNames = new Map();
    function changed() { edited = true; touch(ctx); }
    function valuesTable(parent, headings) {
      var table = el(parent, 'table'); table.className = 'table table-sm';
      table.style.tableLayout = 'fixed'; table.style.width = '100%';
      var top = el(el(table, 'thead'), 'tr');
      headings.forEach(function(title) { var cell = el(top, 'th'); cell.textContent = title; cell.setAttribute('scope','col'); });
      return el(table, 'tbody');
    }
    function ruleFields() {
      if (!fieldsReady) fieldsReady = p05QuoteIds(ctx).then(function(ids) {
        return Promise.all(ids.map(function(id) {
          return getJson('/api/admin/leadgen/dyn/l12/flow?quote_id=' + encodeURIComponent(id));
        }));
      }).then(function(responses) {
        var fields = new Map();
        var meta = document.getElementById('lg-studio-meta');
        function add(field) {
          if (!field || !field.internal_field) return;
          var current = fields.get(field.internal_field);
          if (!current) { fields.set(field.internal_field, field); return; }
          // A shared question can offer different answers in each funnel.
          // Preserve the operator's labels and the stored number/boolean types.
          function union(first, extra, key) {
            var values = new Map();
            (first || []).concat(extra || []).forEach(function(item) {
              if (!values.has(item[key])) values.set(item[key], item);
            });
            return Array.from(values.values());
          }
          function stored(row) {
            return row.stored_choices || (row.choices || []).map(function(opt) { return { label:opt.label, stored:opt.value }; });
          }
          var merged = Object.assign({}, current);
          if (field.choices) merged.choices = union(current.choices, field.choices, 'value');
          if (current.stored_choices || field.stored_choices) merged.stored_choices = union(stored(current), stored(field), 'stored');
          fields.set(field.internal_field, merged);
        }
        responses.forEach(function(response) { (response.rule_fields || []).forEach(add); });
        if (meta) (JSON.parse(meta.textContent).dyn_rule_fields || []).forEach(add);
        ${JSON.stringify(VISITOR_RULE_FIELDS)}.forEach(add);
        fields.forEach(function(field, id) { fieldNames.set(id, field.label); });
        return Array.from(fields.values());
      }).catch(function(error) { fieldsReady = null; throw error; });
      return fieldsReady;
    }
    function sentence(rule) {
      if (!rule) return 'Always';
      if (Array.isArray(rule.conditions)) return rule.conditions.map(sentence).join(rule.match === 'any' ? ' or ' : ' and ');
      var names = { eq:'is', neq:'is not', in:'is in', not_in:'is not in', gt:'is greater than', lt:'is less than',
        gte:'is at least', lte:'is at most', range:'is between' };
      var value = rule.values ? rule.values.join(', ') : rule.op === 'range' ? rule.from + ' and ' + rule.to : rule.value;
      if (value === '' && rule.op === 'neq') return (fieldNames.get(rule.when) || rule.when) + ' is answered';
      return [fieldNames.get(rule.when) || rule.when, names[rule.op], value].join(' ');
    }
    function drawer(root, fields, trigger) {
      if (!window.lgRulesBuilder) { ${RULES_BUILDER_SCRIPT} }
      root.innerHTML = '<div id="lg-l7-cond" hidden><input type="hidden" id="lg-l7-cond-input">' +
        '<div data-l7-cond-fields hidden></div><div data-l7-cond-mount><div class="lg-rb-cards"></div></div>' +
        '<button type="button" class="btn btn-sm" data-l7-cond-done>Done</button>' +
        '<button type="button" class="btn btn-sm" data-l7-cond-cancel>Cancel</button></div>';
      root.querySelector('[data-l7-cond-fields]').textContent = JSON.stringify(fields);
      function ruleControl() { return trigger; }
      ${CONDITION_EDITOR_SCRIPT}
      return { open:openCondition, summary:conditionSummary };
    }
    function rulesTable() {
      var paint = ++revision;
      rulesBox.textContent = '';
      var tbody = valuesTable(rulesBox, ['Tile', 'Rule']);
      rows.forEach(function(row, index) {
        var tr = el(tbody, 'tr'), title = el(tr, 'td'), cell = el(tr, 'td');
        title.textContent = row.label || 'Tile ' + (index + 1);
        var summary = el(cell, 'output');
        function refreshSummary() { summary.textContent = sentence(row.rule); }
        refreshSummary();
        var set = button(cell, 'Set condition', function() {
          ruleFields().then(function(fields) {
            if (slot.p05 !== view || paint !== revision) return;
            var editor = drawer(box, fields, set), holder = { show_when:row.rule };
            editor.open(holder, function() {
              if (holder.show_when === undefined) delete row.rule; else row.rule = holder.show_when;
              clear.hidden = !row.rule; refreshSummary(); changed();
            }, 'show');
            if (row.rule) summary.textContent = editor.summary(row.rule);
          }).catch(function() { if (paint === revision) box.textContent = 'Could not load rule fields. Choose Set condition to retry.'; });
        }, 'Set condition for tile ' + (index + 1));
        var clear = button(cell, 'Clear condition', function() {
          delete row.rule; changed(); rulesTable();
        }, 'Clear condition for tile ' + (index + 1));
        clear.hidden = !row.rule;
        var box = el(cell, 'div');
        if (row.rule) ruleFields().then(function() {
          if (paint === revision) refreshSummary();
        }).catch(function() {});
      });
    }
    function token(key) { return '{{v:' + key + '}}'; }
    function drawPicks(box, row, index) {
      box.textContent = '';
      Object.keys(row.spans || {}).forEach(function(key) {
        var span = row.spans[key], picker = el(box, 'select', 'Tile ' + (index + 1) + ' picked value');
        fillPicker(picker, view, span.var);
        picker.addEventListener('change', function() { if (picker.value) { span.var = picker.value; changed(); } });
        var format = el(box, 'select', 'Tile ' + (index + 1) + ' value format');
        option(format, '', 'As picked');
        formats.forEach(function(item) { option(format, item.id, item.label); });
        if (span.format && !formats.some(function(item) { return item.id === span.format; })) option(format, span.format, span.format);
        format.value = span.format || '';
        format.addEventListener('change', function() {
          if (format.value) span.format = format.value; else delete span.format;
          changed();
        });
        button(box, 'Remove value', function() {
          ['label','value','icon'].forEach(function(field) {
            if (typeof row[field] === 'string') row[field] = row[field].split(token(key)).join('');
          });
          delete row.spans[key];
          if (!Object.keys(row.spans).length) delete row.spans;
          changed(); redraw();
        });
      });
      button(box, '+ Value', function() {
        if (box.querySelector('[data-hl-new-pick]')) return;
        var pick = el(box, 'select', 'Value to add to tile ' + (index + 1));
        pick.setAttribute('data-hl-new-pick',''); fillPicker(pick, view);
        pick.addEventListener('change', function() {
          if (!pick.value) return;
          var spans = row.spans || (row.spans = {}), n = 1;
          while (Object.prototype.hasOwnProperty.call(spans, 'pick' + n)) n++;
          var key = 'pick' + n;
          spans[key] = { var:pick.value };
          row.value = (row.value || '') + token(key);
          changed(); redraw();
        });
      }, 'Add a value to tile ' + (index + 1));
    }
    function redraw() {
      slot.textContent = '';
      var tbody = valuesTable(slot, ['Label', 'Value', 'Icon']);
      rows.forEach(function(row, index) {
        var tr = el(tbody, 'tr'), detail = document.createElement('tr');
        ['label','value','icon'].forEach(function(key) {
          var input = el(el(tr, 'td'), 'input', 'Tile ' + (index + 1) + ' ' + key);
          input.style.width = '100%'; input.style.minWidth = '0';
          input.value = row[key] || '';
          input.addEventListener('input', function() {
            if (key === 'icon' && !input.value) delete row.icon;
            else row[key] = input.value;
            if (key === 'label') rulesTable();
            changed();
          });
        });
        tbody.appendChild(detail);
        var actions = el(detail, 'td'); actions.setAttribute('colspan','3');
        var picks = el(actions, 'div'); drawPicks(picks, row, index);
        var studio = !!slot.closest('[data-builder-studio]');
        if (studio) {
          actions = el(actions, 'div');
          actions.setAttribute('data-tile-actions', '');
        }
        function move(by) {
          var to = index + by; if (to < 0 || to >= rows.length) return;
          rows.splice(index,1); rows.splice(to,0,row); changed(); redraw();
        }
        button(actions, studio ? '↑' : 'Move up', function() { move(-1); }, 'Move tile ' + (index+1) + ' up').disabled = index === 0;
        button(actions, studio ? '↓' : 'Move down', function() { move(1); }, 'Move tile ' + (index+1) + ' down').disabled = index === rows.length-1;
        button(actions, studio ? 'Remove' : 'Remove tile', function() { rows.splice(index,1); changed(); redraw(); }, 'Remove tile ' + (index+1));
      });
      button(slot, '+ Add tile', function() {
        if (rows.length >= 6) return;
        rows.push({label:'', value:''}); changed(); redraw();
        var last = slot.querySelector('[aria-label="Tile ' + rows.length + ' label"]');
        if (last) last.focus();
      }).disabled = rows.length >= 6;
      rulesTable();
    }
    view.change = function(record) {
      if (edited) writePath(record, 'props.tiles_under_number', rows.length ? rows : undefined);
    };
    redraw();
  }

  api.widget('r6-p05', {
    populate: function(record, slot, ctx) {
      slot.textContent = '';
      var view = slot.p05 = { record:record, qid:record.question_id, ctx:ctx };
      switch (ctx.controlId.slice(prefix.length)) {
        case 'content/number': numberSettings(slot, view); break;
        case 'content/several-stats': statsGroup(slot, view); break;
        case 'content/tiles-under-the-number': tileSettings(slot, view); break;
        default: choiceSetting(slot, view);
      }
    },
    collect: function(record, slot) { if (slot.p05 && slot.p05.change) slot.p05.change(record); }
  });` },
};
