import { FORMAT_DEFS } from "../../../../public/leadgen/dynamic/l1/formats";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "value-ref";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "1",
  owns: [],
  source: {
    kind: "script",
    html: () => `<input class="form-input" type="number" step="any" aria-label="Number">
<input class="form-input" type="search" aria-label="Search values" placeholder="Search values">
<select class="form-select" aria-label="Use a value" data-insp-input><option value="">Use a value</option></select>`,
    script: `
  var catalogues = new Map();
  var formats = ${JSON.stringify(FORMAT_DEFS.map(format => format.id))};
  var refPattern = /^(answer|ready|calc|timer):[A-Za-z0-9_-]+$/;

  // The two shapes accepted by highlight/model.ts readValueRef.
  function numberRef(value) {
    return own(value, 'num') && typeof value.num === 'number' && isFinite(value.num) && Object.keys(value).length === 1;
  }
  function variableRef(value) {
    if (!own(value, 'var') || typeof value.var !== 'string' || !refPattern.test(value.var)) return false;
    var count = Object.keys(value).length;
    return count === 1 || (count === 2 && own(value, 'format') && formats.indexOf(value.format) !== -1);
  }

  function catalogue(quoteId) {
    if (!catalogues.has(quoteId)) {
      var request = fetch('/api/admin/leadgen/dyn/l1/variables?quote_id=' + encodeURIComponent(quoteId))
        .then(function (response) {
          if (!response.ok) throw new Error('Could not load values.');
          return response.json();
        }).then(function (data) {
          var choices = new Map();
          function add(items, prefix) {
            items.forEach(function (item) {
              var ref = prefix + item.id;
              if (refPattern.test(ref)) choices.set(ref, item.label);
            });
          }
          add(data.answers.filter(function (item) { return !item.readOnly; }), '');
          add(data.ready, '');
          add(data.settings.calcs, 'calc:');
          add(data.settings.timers, 'timer:');
          return choices;
        }).catch(function (error) {
          catalogues.delete(quoteId);
          throw error;
        });
      catalogues.set(quoteId, request);
    }
    return catalogues.get(quoteId);
  }

  function removeKept(slot) {
    var kept = slot.querySelector('[data-insp-custom-kept]');
    if (kept) kept.parentNode.removeChild(kept);
  }
  function showSelection(slot) {
    var view = slot.valueRef;
    var value = view.value;
    removeKept(slot);
    view.picker.value = '';
    if (value === undefined || numberRef(value)) return;
    if (variableRef(value)) {
      if (view.loading) return;
      if (view.choices && view.choices.has(value.var)) {
        view.picker.value = value.var;
        return;
      }
    }
    widgets['custom-kept'].populate(view.record, slot, { controlId: view.controlId, value: value });
  }
  function loadChoices(slot, quoteId) {
    var view = slot.valueRef;
    if (quoteId === null || view.loading || view.choices) return;
    view.loading = true;
    view.picker.disabled = true;
    var prompt = view.picker.querySelector('option');
    prompt.textContent = 'Loading values…';
    catalogue(quoteId).then(function (choices) {
      view.choices = choices;
      choices.forEach(function (label, ref) {
        var option = document.createElement('option');
        option.value = ref;
        option.textContent = label;
        view.picker.appendChild(option);
      });
      prompt.textContent = 'Use a value';
      view.filter();
      view.picker.disabled = false;
      view.loading = false;
      // The operator may have selected another part or typed while this was loading.
      showSelection(slot);
    }, function () {
      prompt.textContent = 'Could not load values';
      view.loading = false;
      showSelection(slot);
    });
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var number = slot.querySelector('input');
      var picker = slot.querySelector('select');
      var search = slot.querySelector('input[type="search"]');
      search.hidden = ctx.quoteId === null;
      function filterChoices(event) {
        if (event) event.stopPropagation();
        var query = search.value.trim().toLowerCase();
        Array.prototype.forEach.call(picker.querySelectorAll('option'), function (option) {
          option.hidden = !!option.value && option.textContent.toLowerCase().indexOf(query) === -1;
        });
      }
      search.addEventListener('input', filterChoices);
      search.addEventListener('change', filterChoices);
      var view = slot.valueRef = { number: number, picker: picker, search: search, filter: filterChoices, controlId: ctx.controlId };
      number.setAttribute('aria-label', slot.closest('[data-insp-control]').querySelector('.form-label').textContent);
      if (ctx.quoteId === null) {
        picker.hidden = true;
        picker.disabled = true;
        // Let custom-kept show its visible chip beside the number box.
        picker.removeAttribute('data-insp-input');
      }
      function edit(event) {
        if (event.target === number) {
          if ((number.validity && number.validity.badInput) || !isFinite(Number(number.value))) return;
          view.value = number.value === '' ? undefined : { num: Number(number.value) };
          picker.value = '';
        } else if (event.target === picker && !picker.disabled) {
          if (picker.value && !view.choices.has(picker.value)) return;
          view.value = picker.value ? { var: picker.value } : undefined;
          number.value = '';
        } else return;
        removeKept(slot);
      }
      slot.addEventListener('input', edit);
      slot.addEventListener('change', edit);
    },
    populate: function (record, slot, ctx) {
      var view = slot.valueRef;
      view.record = record;
      view.search.value = '';
      view.filter();
      view.value = readPath(record, ctx.config.path);
      view.number.value = numberRef(view.value) ? String(view.value.num) : '';
      loadChoices(slot, ctx.quoteId);
      showSelection(slot);
    },
    collect: function (scratch, slot, ctx) {
      var view = slot.valueRef;
      var value = view.value;
      if (variableRef(value)) {
        if (!view.choices || !view.choices.has(value.var)) return;
        var stored = readPath(scratch, ctx.config.path);
        if (variableRef(stored)) {
          // The format is a separate setting. Keep it and the stored key order.
          stored.var = value.var;
          return;
        }
      } else if (value !== undefined && !numberRef(value)) return;
      // WC-4m: an optional settings object the validator requires whole (e.g. props.line, visual-model.ts:299–321).
      // A first value is stored inside its complete default; the binding also owns config.parent.path.
      var parent = ctx.config.parent;
      if (value !== undefined && parent && readPath(scratch, parent.path) === undefined) {
        writePath(scratch, parent.path, JSON.parse(JSON.stringify(parent.value)));
      }
      writePath(scratch, ctx.config.path, value);
    }
  });`,
  },
});
