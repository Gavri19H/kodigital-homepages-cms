import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "timer-pick";

// R1-tm: the Timer part picks one of the funnel's Values timers (dynamic/timer/model.ts readTimerProps:
// props.timer_id matches /^t[0-9]{1,4}$/, assigned by l1/area.ts). The list is the Values area of the
// open funnel (/api/admin/leadgen/dyn/l1/variables, settings.timers). config.buttons names the
// "+ New timer" / "Edit this timer" row; both open the funnel's Values tab (#tab=dyn-variables).
registerInspectorWidget({
  id: WIDGET_ID,
  lane: "7b",
  owns: ["props.timer_id"],
  source: {
    kind: "script",
    html: () => `<select class="form-select" aria-label="Timer" data-insp-input><option value="">Pick a timer</option></select>`,
    script: `
  var timerLists = new Map();
  var timerIdPattern = /^t[0-9]{1,4}$/;
  function timerList(quoteId) {
    if (!timerLists.has(quoteId)) {
      var request = fetch('/api/admin/leadgen/dyn/l1/variables?quote_id=' + encodeURIComponent(quoteId))
        .then(function (response) {
          if (!response.ok) throw new Error('Could not load timers.');
          return response.json();
        }).then(function (data) {
          var timers = data && data.settings && Array.isArray(data.settings.timers) ? data.settings.timers : [];
          var choices = new Map();
          timers.forEach(function (timer) {
            if (timer && typeof timer.id === 'string' && timerIdPattern.test(timer.id)) {
              choices.set(timer.id, typeof timer.label === 'string' && timer.label ? timer.label : timer.id);
            }
          });
          return choices;
        }).catch(function (error) {
          timerLists.delete(quoteId);
          throw error;
        });
      timerLists.set(quoteId, request);
    }
    return timerLists.get(quoteId);
  }
  function showTimer(slot) {
    var view = slot.timerPick;
    var kept = view.picker.querySelector('[data-insp-record-option]');
    if (kept) view.picker.removeChild(kept);
    var value = view.value;
    if (typeof value !== 'string' || value === '') { view.picker.value = ''; return; }
    if (!view.choices || !view.choices.has(value)) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = view.loading ? 'Loading timers…' : 'Timer unavailable';
      option.setAttribute('data-insp-record-option', '');
      view.picker.appendChild(option);
    }
    view.picker.value = value;
  }
  function loadTimers(slot) {
    var view = slot.timerPick;
    if (view.quoteId === null || view.loading || view.choices) return;
    view.loading = true;
    var prompt = view.picker.querySelector('option');
    prompt.textContent = 'Loading timers…';
    timerList(view.quoteId).then(function (choices) {
      view.choices = choices;
      var kept = view.picker.querySelector('[data-insp-record-option]');
      if (kept) view.picker.removeChild(kept);
      choices.forEach(function (label, id) {
        var option = document.createElement('option');
        option.value = id;
        option.textContent = label;
        view.picker.appendChild(option);
      });
      prompt.textContent = 'Pick a timer';
      if (!choices.size) {
        var hint = document.createElement('p');
        hint.className = 'form-help';
        hint.textContent = 'Add one in Logic › Variables.';
        view.picker.after(hint);
      }
      view.loading = false;
      // The operator may have picked another part while the list was loading.
      showTimer(slot);
    }, function () {
      prompt.textContent = 'Timers unavailable';
      view.loading = false;
      showTimer(slot);
    });
  }
  function valuesLinks(row, quoteId) {
    if (!row) return;
    var href = quoteId === null ? null
      : '/admin/leadgen/quotes/' + encodeURIComponent(quoteId) + '/edit#tab=dyn-variables';
    Array.prototype.forEach.call(row.querySelectorAll('button[data-insp-action]'), function (button) {
      if (href === null) return;
      var link = document.createElement('a');
      link.setAttribute('href', href);
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener');
      link.setAttribute('data-insp-timer-values', '');
      link.textContent = button.textContent;
      button.parentNode.replaceChild(link, button);
    });
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      var picker = slot.querySelector('select');
      var view = slot.timerPick = { picker: picker, quoteId: ctx.quoteId };
      picker.setAttribute('aria-label', slot.closest('[data-insp-control]').querySelector('.form-label').textContent);
      var buttons = ctx.config && ctx.covered[ctx.config.buttons];
      var context = window.__LG_INSPECTOR__.funnelContext;
      if (ctx.quoteId === null && context) {
        // X3 / ruling C-9: on the Sections list the timers are the ones of the funnel that uses this section.
        view.quoteId = null;
        context().then(function (row) {
          if (!row || row.quote_id == null) return;
          view.quoteId = String(row.quote_id);
          valuesLinks(buttons, view.quoteId);
          loadTimers(slot);
        }, function () {});
      } else valuesLinks(buttons, ctx.quoteId);
      function edit(event) {
        if (event.target !== picker) return;
        var picked = picker.value;
        // The prompt and a kept unknown timer are not choices; a Timer always keeps a timer.
        if (!view.choices || !view.choices.has(picked)) { showTimer(slot); return; }
        view.value = picked;
      }
      slot.addEventListener('input', edit);
      slot.addEventListener('change', edit);
    },
    populate: function (record, slot) {
      var view = slot.timerPick;
      view.value = view.loaded = readPath(record, 'props.timer_id');
      loadTimers(slot);
      showTimer(slot);
    },
    collect: function (scratch, slot) {
      var view = slot.timerPick;
      if (view.value === view.loaded || typeof view.value !== 'string' || !timerIdPattern.test(view.value)) return;
      if (!view.choices || !view.choices.has(view.value)) return;
      writePath(scratch, 'props.timer_id', view.value);
    }
  });`,
  },
});
