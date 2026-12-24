import { canvasScript } from "../../../../../public/leadgen/dynamic/r6-p12/canvas";
import { POPUP_NAME_SCRIPT } from "../../../popup-name";
import { registerInspectorWidget } from "../../adapter";
import { FORMAT_DEFS } from "../../../../../public/leadgen/dynamic/l1/formats";
import { IDS } from "./p12-ids";

// Each widget script runs in its own scope inside the inspector island.
const controls = `
  var api = window.__LG_INSPECTOR__;
  function element(tag, parent, label) {
    var el = document.createElement(tag);
    if (label !== undefined) el.textContent = label;
    parent.appendChild(el);
    return el;
  }
  function select(parent, label) {
    var el = element('select', parent);
    el.className = 'form-select';
    el.setAttribute('aria-label', label);
    el.setAttribute('data-insp-input', '');
    return el;
  }
  function option(el, value, label) {
    var item = element('option', el, label);
    item.value = String(value);
    return item;
  }
  function button(parent, label, fn) {
    var el = element('button', parent, label);
    el.type = 'button';
    el.addEventListener('click', fn);
    return el;
  }
  function choices(parent, labels, picked, change) {
    var buttons = labels.map(function (label) {
      var el = button(parent, label, function () { change(label); });
      el.setAttribute('aria-pressed', String(picked.indexOf(label) !== -1));
      return el;
    });
    return function (pressed) {
      buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(pressed.indexOf(b.textContent) !== -1)); });
    };
  }
  function kept(picker, value) {
    if (value && !Array.from(picker.children).some(function (o) { return o.value === String(value); })) {
      option(picker, value, String(value)).setAttribute('data-insp-record-option', '');
    }
    picker.value = value === undefined ? '' : String(value);
  }
`;
const context = `
  var cache = new Map();
  function read(path) {
    if (!cache.has(path)) cache.set(path, fetch('/api/admin/leadgen/' + path).then(function (r) {
      if (!r.ok) throw new Error('Could not load this funnel.');
      return r.json();
    }).catch(function (e) { cache.delete(path); throw e; }));
    return cache.get(path);
  }
  function sectionId() {
    var root = document.querySelector('[data-section-public-id]');
    var match = window.location && /\\/sections\\/([^/]+)\\/edit\\/?$/.exec(window.location.pathname);
    return (root && root.getAttribute('data-section-public-id')) || (match && decodeURIComponent(match[1]));
  }
  function owners(slot, ctx) {
    if (ctx.quoteId) return Promise.resolve([{ id: ctx.quoteId, name: '' }]);
    var id = sectionId();
    if (!id) return Promise.resolve([]);
    return read('sections/' + encodeURIComponent(id) + '/usage').then(function (data) {
      var result = new Map();
      (data.usage.variants || []).forEach(function (v) {
        result.set(v.quote_public_id, { id: v.quote_public_id, name: v.quote_name });
      });
      (data.usage.rules || []).forEach(function (rule) {
        var match = /^\\/admin\\/leadgen\\/quotes\\/([^/]+)\\/edit/.exec(rule.link);
        if (match && !result.has(match[1])) result.set(match[1], { id: match[1], name: rule.name });
      });
      return Array.from(result.values());
    });
  }
  function across(slot, ctx, task, use) {
    var ticket = slot.p12Request = {};
    if (typeof fetch !== 'function') return;
    owners(slot, ctx).then(function (quotes) {
      return Promise.all(quotes.map(function (q) { return task(q).then(function (data) { return { q: q, data: data }; }); }));
    }).then(function (rows) {
      if (ticket === slot.p12Request) use(rows);
    }).catch(function () {
      if (ticket === slot.p12Request) element('p', slot, 'Could not load funnel choices. Reload to try again.');
    });
  }
  function variableRows(q) {
    return read('dyn/variables?quote_id=' + encodeURIComponent(q.id)).then(function (data) {
      return (data.groups || []).flatMap(function (g) { return g.items || []; });
    });
  }
  function progress(q) { return read('dyn/l6/progress?quote=' + encodeURIComponent(q.id)); }
  function appendChoices(picker, rows, items, saved, prompt) {
    picker.textContent = '';
    option(picker, '', prompt);
    var seen = new Set();
    rows.forEach(function (row) {
      items(row.data).forEach(function (item) {
        if (seen.has(String(item.id))) return;
        seen.add(String(item.id));
        option(picker, item.id, (rows.length > 1 ? row.q.name + ' · ' : '') + item.label);
      });
    });
    kept(picker, saved);
  }
`;

registerInspectorWidget({
  id: IDS[0]!, lane: "4", owns: [],
  source: { kind: "script", html: () => "", script: controls + context + canvasScript + POPUP_NAME_SCRIPT + `
    function link(parent, label, href) {
      var a = element('a', element('p', parent), label);
      a.setAttribute('href', href);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener');
      return a;
    }
    function showLinks(record, slot, ctx) {
      var timer = readPath(record, 'props.timer_id');
      if (!timer) { element('p', slot, 'Pick a timer in Funnel › Values.'); return; }
      across(slot, ctx, function (q) {
        var id = encodeURIComponent(q.id);
        return Promise.all([read('dyn/l7/settings?quote=' + id),
          read('dyn/r6-p12/timer-prices?quote=' + id + '&timer=' + encodeURIComponent(timer))]);
      }, function (rows) {
        if (!rows.length) element('p', slot, 'Add this section to a funnel to see its timer rules.');
        rows.forEach(function (row) {
          var pop = row.data[0], prices = row.data[1].prices || [];
          var base = '/admin/leadgen/quotes/' + encodeURIComponent(row.q.id) + '/edit';
          var label = rows.length > 1 ? row.q.name + ' · ' : '';
          prices.forEach(function (p) {
            link(slot, label + p.offer_name + ' · ' + p.list_name,
              '/admin/leadgen/dyn/l8/offers/' + encodeURIComponent(p.offer) + '#l8-pricelists');
          });
          if (!prices.length) element('p', slot, label + 'No price list uses this timer.');
          (pop.rules || []).filter(function (r) { return r.trigger.kind === 'timer_end' && r.trigger.timer === 'timer:' + timer; }).forEach(function (rule) {
            var target = (pop.popups || []).find(function (p) { return p.section_public_id === rule.popup; });
            var opens = link(slot, label + 'Pop-up when this timer ends · ' + (target ? target.name : 'Saved pop-up'),
              base + '?popup=' + encodeURIComponent(rule.popup) + '#tab=dyn-popups');
            if (!target) lgPopupName(rule.popup, function (name) { opens.textContent = label + 'Pop-up when this timer ends · ' + name; });
          });
          var targets = new Set((pop.rules || []).map(function (r) { return r.popup; }));
          (pop.part_popups || []).forEach(function (r) { targets.add(r.popup); });
          var available = (pop.popups || []).filter(function (p) { return p.placed || targets.has(p.section_public_id); });
          if (!available.length) {
            link(slot, label + 'Set up a pop-up for this funnel', base + '#tab=dyn-popups');
            return;
          }
          var picker = select(slot, label + 'Pop-up when this timer ends');
          option(picker, '', 'Pick a pop-up');
          available.forEach(function (p) { option(picker, p.section_public_id, p.name); });
          var status = element('p', slot); status.setAttribute('role', 'status');
          var add = button(slot, '+ Open a pop-up when it ends', function () {
            if (!picker.value || add.disabled) return;
            var popup = picker.value;
            add.disabled = true;
            fetch('/api/admin/leadgen/dyn/r6-p12/timer-popups?quote=' + encodeURIComponent(row.q.id), {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ timer: timer, popup: popup })
            }).then(function (response) {
              return response.json().then(function (body) {
                if (!response.ok) throw new Error(body.error || 'Could not add the pop-up rule.');
                cache.delete('dyn/l7/settings?quote=' + encodeURIComponent(row.q.id));
                status.textContent = 'Rule saved. ';
                link(status, 'Open pop-up rule', base + '?popup=' + encodeURIComponent(popup) + '#tab=dyn-popups');
              });
            }).catch(function (error) { status.textContent = error.message; }).finally(function () { add.disabled = !picker.value; });
          });
          add.disabled = true;
          picker.addEventListener('change', function () { add.disabled = !picker.value; });
        });
      });
    }
    // Which steps the page draws (inpage-progress/client/pack.ts renderPart): the part's own names, else the funnel's progress sections, else
    // the funnel's screens, but those only when the part has one of these settings. With none of them the steps are not drawn at all.
    function drawsScreens(record) {
      return readPath(record, 'props.look') === 'filled_circles' || ['props.current_step_from', 'props.current', 'props.labels', 'props.size',
        'design_overrides.featureColor', 'props.dyn.steps', 'props.dyn.limit'].some(function (path) { return readPath(record, path) != null; });
    }
    function stepsNote(slot, ctx) {
      var panel = slot.closest('[data-insp-entry]'), rows = null, asked = panel.p12Steps = {};
      function paint() {
        if (panel.p12Steps !== asked) return;
        var part = typeof selectedNode === 'function' && selectedNode(), draft = part && api.collect(part).record, without = [];
        if (draft && draft.type === 'InPageProgress' && !(readPath(draft, 'props.step_names') || []).length) without = (rows || []).filter(function (row) {
          var map = row.data.settings && row.data.settings.sections && row.data.settings.sections.segments;
          return !(map && map.length);
        });
        // One funnel is "this funnel"; of several, those without sections go by their names.
        var names = rows && rows.length > 1 ? without.map(function (row) { return row.q.name; }) : null;
        var list = names && (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]);
        var why = names ? (names.length > 1 ? 'they have' : 'it has') : 'this funnel has';
        var text = !without.length ? '' : (drawsScreens(draft) ? 'Its steps are the screens' : 'Not shown') + (names ? ' in ' + list : '') + ': ' + why + ' no progress sections.';
        ['content/current-step', 'animation/steps-down-the-page-appear'].forEach(function (name) {
          var field = panel.querySelector('[data-insp-control="part-in-page-progress/' + name + '"]'), note = field && field.querySelector('[data-p12-steps-note]');
          if (!field) return;
          if (!text) { if (note) note.parentNode.removeChild(note); return; }
          if (!note) { note = element('p', field); note.className = 'form-help'; note.setAttribute('data-p12-steps-note', ''); note.setAttribute('role', 'status'); }
          if (note.textContent !== text) note.textContent = text;
        });
      }
      function later() { Promise.resolve().then(paint); }
      if (!panel.p12StepsBound) {
        panel.p12StepsBound = true;
        ['click', 'input', 'change'].forEach(function (type) { panel.addEventListener(type, function () { if (panel.p12StepsPaint) panel.p12StepsPaint(); }); });
      }
      panel.p12StepsPaint = later;
      later(); // another part was picked: what stood here goes at once
      if (typeof fetch !== 'function') return;
      // A funnel that could not be read says nothing here; the lists beside it say so.
      owners(slot, ctx).then(function (quotes) {
        return Promise.all(quotes.map(function (q) { return progress(q).then(function (data) { return { q: q, data: data }; }); }));
      }).then(function (all) { if (panel.p12Steps === asked) { rows = all; paint(); } }).catch(function () {});
    }
    function source(record, slot, ctx) {
      stepsNote(slot, ctx);
      var names = ['A fixed step', 'From where the visitor is', 'From a value'];
      var ids = ['fixed', 'screens', 'value'];
      var stored = readPath(record, 'props.current_step_from') || 'screens';
      var ref = readPath(record, 'props.current_step_value');
      var view = slot.p12 = { source: stored, ref: ref, original: stored, originalRef: ref };
      var press = choices(slot, names, [names[ids.indexOf(stored)]], function (label) {
        view.source = ids[names.indexOf(label)];
        press([label]); picker.hidden = view.source !== 'value';
        api.onInput(ctx.controlId);
      });
      var picker = select(slot, 'Value for the current step');
      picker.hidden = stored !== 'value';
      option(picker, '', 'Pick a value'); kept(picker, ref);
      picker.addEventListener('change', function () { view.ref = picker.value || undefined; api.onInput(ctx.controlId); });
      across(slot, ctx, variableRows, function (rows) { appendChoices(picker, rows, function (x) { return x; }, view.ref, 'Pick a value'); });
    }
    api.widget('r6-p12', {
      populate: function (record, slot, ctx) {
        slot.textContent = ''; slot.p12Request = null; slot.p12 = null;
        var mode = ctx.config.mode;
        if (mode === 'links') { showLinks(record, slot, ctx); return; }
        if (mode === 'source') { source(record, slot, ctx); return; }
        var path = mode === 'step' ? 'props.current' : 'props.dyn.timer_end.screen';
        var original = readPath(record, path);
        var picker = select(slot, mode === 'step' ? 'Step' : 'Screen');
        var view = slot.p12 = { picker: picker, path: path, original: original, value: original };
        option(picker, '', '—'); kept(picker, original);
        picker.addEventListener('change', function () {
          view.value = picker.value === '' ? undefined : mode === 'step' ? Number(picker.value) : picker.value;
          api.onInput(ctx.controlId);
        });
        var sources = [];
        function populateSteps(names) {
          var rows = names && names.length ? [{ data: { screens: names.map(function (name) { return { name: name }; }) } }] : sources;
          appendChoices(picker, rows, function (data) {
            var screens = data.screens || [];
            if (mode === 'screen') return screens.map(function (s) { return { id: s.section_public_id, label: s.name }; });
            var groups = data.settings && data.settings.sections && data.settings.sections.segments;
            return (groups && groups.length ? groups : screens.slice(0, 8)).map(function (s, i) {
              return { id: i + 1, label: (i + 1) + ' · ' + (s.label || s.name) };
            });
          }, view.value, mode === 'step' ? 'Pick a step' : '—');
        }
        if (mode === 'step') {
          // Read unsaved list edits too, without writing the shared progress map.
          var local = function () {
            var inputs = slot.closest('[data-insp-entry]').querySelectorAll('[data-insp-control="part-in-page-progress/content/step-names-for-this-part"] input');
            populateSteps(Array.from(inputs, function (input) { return input.value; }));
          };
          if (readPath(record, 'props.step_names')) populateSteps(readPath(record, 'props.step_names'));
          picker.addEventListener('focus', local);
          picker.addEventListener('pointerdown', local);
        }
        across(slot, ctx, progress, function (rows) {
          sources = rows;
          if (mode === 'step') local();
          else populateSteps();
        });
      },
      collect: function (record, slot, ctx) {
        var view = slot.p12;
        if (!view) return;
        if (ctx.config.mode !== 'source') {
          if (view.value !== view.original) writePath(record, view.path, view.value);
          return;
        }
        if (view.source === 'value' && !view.ref) return;
        if (view.source !== view.original) writePath(record, 'props.current_step_from', view.source);
        if (view.source === 'value' && view.ref !== view.originalRef) writePath(record, 'props.current_step_value', view.ref);
      }
    });` },
});

registerInspectorWidget({
  id: IDS[1]!, lane: "4", owns: [],
  source: { kind: "script", html: () => "", script: controls + `
    var units = ['Hours', 'Minutes', 'Seconds'];
    var formats = ['none', 'hours', 'minutes', 'hours_minutes', 'seconds', 'hours_seconds', 'mmss', 'hmmss'];
    api.widget('r6-p12-2', {
      populate: function (record, slot, ctx) {
        slot.textContent = '';
        var mode = ctx.config.mode;
        var view = slot.p12 = { edits: {}, inputs: [] };
        if (mode === 'times') {
          var steps = readPath(record, 'props.steps') || [];
          var stored = readPath(record, 'props.step_seconds');
          var shared = readPath(record, 'props.fill.seconds') || 4;
          view.stored = stored;
          steps.forEach(function (step, i) {
            var row = element('label', slot, (i + 1) + ' · ' + step + ' ');
            var input = element('input', row);
            input.type = 'number'; input.min = '0.2'; input.max = '60'; input.step = 'any';
            input.setAttribute('aria-label', step + ' · Takes (seconds)');
            input.setAttribute('data-insp-input','');
            input.value = String(stored ? stored[i] : shared);
            view.inputs.push(input);
            input.addEventListener('input', function () { view.touched = true; });
            input.addEventListener('change', function () { view.touched = true; });
          });
          if (stored) button(slot, 'Use the time for each bar', function () {
            view.clear = true; api.onInput(ctx.controlId);
          });
          return;
        }
        var fields = mode === 'format' ? units : ['Show %', 'Tick ✓'];
        var paths = ['props.fill.show', 'props.bars.tick'];
        var original = readPath(record, 'props.dyn.timer_face.format');
        var mask = mode === 'format' ? (original ? formats.indexOf(original) : 6)
          : (readPath(record, paths[0]) === 'none' ? 0 : 1) + (readPath(record, paths[1]) === false ? 0 : 2);
        var initialMask = mask;
        function pressed() { return fields.filter(function (_, i) { return !!(mask & (1 << i)); }); }
        var press = choices(slot, fields, pressed(), function (label) {
          var i = fields.indexOf(label);
          mask ^= 1 << i; press(pressed());
          var path = mode === 'format' ? 'props.dyn.timer_face.format' : paths[i];
          if (mode === 'format' ? mask === initialMask : ((mask ^ initialMask) & (1 << i)) === 0) delete view.edits[path];
          else view.edits[path] = mode === 'format' ? formats[mask] : i === 0 ? (mask & 1 ? 'percent' : 'none') : !!(mask & 2);
          api.onInput(ctx.controlId);
        });
      },
      collect: function (record, slot, ctx) {
        var view = slot.p12;
        if (ctx.config.mode === 'times') {
          if (view.clear) { writePath(record, 'props.step_seconds', undefined); return; }
          if (!view.touched) return;
          var times = view.inputs.map(function (input) { return Number(input.value); });
          if (times.length && times.every(function (n) { return n >= .2 && n <= 60; })) writePath(record, 'props.step_seconds', times);
        } else Object.keys(view.edits).forEach(function (path) { writePath(record, path, view.edits[path]); });
      }
    });` },
});

registerInspectorWidget({
  id: IDS[2]!, lane: "4", owns: ["props.dyn.vars"],
  source: { kind: "script", html: () => "", script: controls + context + `
    var formats = ${JSON.stringify(FORMAT_DEFS.map(f => ({ id: f.id, label: f.label, for: f.for })))};
    api.widget('r6-p12-3', {
      populate: function (record, slot, ctx) {
        slot.textContent = '';
        var spans = cloneRecord(readPath(record, 'props.dyn.vars.spans') || {});
        var view = slot.p12 = { spans: spans, edited: false };
        var panel = slot.closest('[data-insp-entry]');
        var target = select(slot, 'Insert value into');
        function inputs() {
          if (ctx.config.mode === 'timer') return ['words-before', 'words-under-the-digits'].map(function (suffix) {
            var control = panel.querySelector('[data-insp-control="part-timer/content/' + suffix + '"]');
            return [suffix === 'words-before' ? 'Words before' : 'Words under the digits', control && control.querySelector('[data-insp-input]')];
          });
          var list = panel.querySelector('[data-insp-control="part-loading-steps/content/words-under-the-steps/changing-messages-while-it-fills-up-to-8"]');
          return Array.from(list.querySelectorAll('input, textarea')).map(function (input, i) { return ['Message ' + (i + 1), input]; });
        }
        function targets() {
          var old = target.value; target.textContent = '';
          inputs().forEach(function (pair, i) { option(target, i, pair[0]); });
          target.value = old && Number(old) < inputs().length ? old : '0';
        }
        targets(); target.addEventListener('focus', targets);
        var picker = select(slot, 'Value from answers');
        option(picker, '', 'Pick a value');
        var saved = select(slot, 'Format of a value…');
        function listSpans(key) {
          saved.textContent = ''; option(saved, '', 'Format of a value…');
          Object.keys(spans).forEach(function (k) {
            var o = Array.from(picker.children).find(function (item) { return item.value === spans[k].var; });
            option(saved, k, o ? o.textContent : spans[k].var);
          });
          saved.value = key || '';
        }
        listSpans();
        var valueTypes = new Map(), fmt = select(slot, 'Format');
        function formatOptions() {
          fmt.textContent = ''; option(fmt, '', 'Automatic');
          var span = spans[saved.value];
          var type = span && (valueTypes.get(span.var) || (span.var.indexOf('timer:') === 0 ? 'timer' : ''));
          formats.forEach(function (f) { if (!type || f.for.includes(type)) option(fmt, f.id, f.label); });
          kept(fmt, span && span.format);
          fmt.hidden = !span;
        }
        formatOptions();
        saved.addEventListener('change', formatOptions);
        fmt.addEventListener('change', function () {
          var span = spans[saved.value]; if (!span) return;
          if (fmt.value) span.format = fmt.value; else delete span.format;
          view.edited = true;
        });
        across(slot, ctx, variableRows, function (rows) {
          rows.forEach(function (row) { row.data.forEach(function (v) { valueTypes.set(v.id, v.valueType); }); });
          appendChoices(picker, rows, function (items) { return items; }, picker.value, 'Pick a value');
          listSpans(saved.value); formatOptions();
        });
        button(slot, '+ Value', function () {
          var ref = picker.value, pair = inputs()[Number(target.value || 0)];
          if (!ref || !pair || !pair[1]) return;
          var field = pair[1], index = 1;
          while (Object.hasOwn(spans, 'v' + index)) index++;
          var key = 'v' + index, start = field.selectionStart == null ? field.value.length : field.selectionStart;
          var end = field.selectionEnd == null ? start : field.selectionEnd;
          field.value = field.value.slice(0, start) + '{{v:' + key + '}}' + field.value.slice(end);
          spans[key] = { var: ref }; view.edited = true;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          listSpans(key); formatOptions(); api.onInput(ctx.controlId);
        });
      },
      collect: function (record, slot) {
        if (slot.p12.edited) writePath(record, 'props.dyn.vars.spans', slot.p12.spans);
      }
    });` },
});
