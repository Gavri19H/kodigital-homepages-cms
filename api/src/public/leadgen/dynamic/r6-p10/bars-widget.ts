import { controlsScript } from "./editor-controls";
import { pickerScript } from "./pickers";

export const barsWidgetScript = controlsScript + pickerScript + `
  function barLabel(item, index) { return item.label || 'Bar ' + (index + 1); }
  // The list widget's rows are draft objects. Keep the choice with the same
  // object as the list moves or removes it, without touching the stored record.
  function barRowFields(record, view, draw) {
    var list = document.querySelector('[data-insp-control="part-bars-chart/content/bars-1-to-8"] [data-insp-widget-slot]');
    var rowEdits = new Map();
    var previous = [];
    var labels = [];
    var prefix = 'props.bars.items.';
    function draftRows() {
      var draft = list && list.listDraft;
      return draft && draft.owner.question_id === view.id ? draft.rows : null;
    }
    function changeRow(item, index, key, value) {
      var draft = draftRows();
      var row = draft && draft[index];
      if (row) {
        if (value === undefined) delete row[key];
        else row[key] = value;
      }
      var target = row || item;
      if (!rowEdits.has(target)) rowEdits.set(target, new Map());
      rowEdits.get(target).set(key, value);
      p10Edit(view, prefix + index + '.' + key, value);
    }
    view.refreshRows = function (force) {
      var rows = draftRows() || readPath(record, 'props.bars.items') || [];
      if (!force && rows.length === previous.length && rows.every(function (row, i) {
        return row === previous[i] && row.label === labels[i];
      })) return;
      previous = rows.slice();
      labels = rows.map(function (row) { return row.label; });
      view.edits.forEach(function (_, path) { if (path.indexOf(prefix) === 0) view.edits.delete(path); });
      rows.forEach(function (row, index) {
        var edits = rowEdits.get(row);
        if (edits) edits.forEach(function (value, key) { p10Edit(view, prefix + index + '.' + key, value); });
      });
      draw(rows, changeRow);
    };
    return view.refreshRows;
  }
  function barColours(record, slot, view, ctx) {
    var path = 'props.dyn.chart.bar_colour';
    var mode = readPath(record, path);
    var detail;
    var renderRows = barRowFields(record, view, function (rows, change) {
      detail.textContent = '';
      if (mode !== 'per_bar') return;
      rows.forEach(function (item, index) {
        p10Role(detail, barLabel(item, index), item.colour, 'Theme colour', function (value) { change(item, index, 'colour', value); });
      });
    });
    p10Chips(slot, [['One colour', 'one'], ['Colour by position', 'position'], ['A colour per bar', 'per_bar']],
      mode || 'position', function (value) {
        mode = value;
        p10Edit(view, path, value);
        renderRows(true);
        p10Inspector.onInput(ctx.controlId);
      });
    detail = p10Element(slot, 'div');
    renderRows(true);
  }

  function endpoints(record, slot, view) {
    var path = 'props.dyn.chart.bar_ends';
    var stored = readPath(record, path) || {};
    ['first', 'last'].forEach(function (side) {
      p10Role(slot, side === 'first' ? 'First' : 'Last', stored[side], side === 'first' ? 'Theme: Brand' : 'Theme: Success',
        function (value) {
          var result = Object.assign({}, view.edits.has(path) ? view.edits.get(path) : stored);
          if (value === undefined) delete result[side];
          else result[side] = value;
          p10Edit(view, path, Object.keys(result).length ? result : undefined);
        });
    });
  }

  function barAnswer(record, slot, view, ctx) {
    var path = 'props.dyn.chart.bar_answer';
    var saved = readPath(record, path) || '';
    var picker = p10Select(slot, 'Answer whose taps set the order');
    var list = p10Element(slot, 'div');
    var status = p10Element(slot, 'span');
    status.setAttribute('role', 'status');
    var answers = [];
    var choices = barRowFields(record, view, function (items, change) {
      var selected = picker.value;
      list.textContent = '';
      if (!selected) return;
      var answer = answers.find(function (a) { return a.value === selected; });
      items.forEach(function (bar, index) {
        var select = p10Select(list, barLabel(bar, index));
        p10Option(select, '', 'Use the bar’s rule or label');
        var available = answer && answer.choices || [];
        available.forEach(function (c) { p10Option(select, String(c.value), c.label); });
        var current = bar.tap_value;
        if (current && !available.some(function (c) { return String(c.value) === current; })) p10Option(select, current, current);
        select.value = current || '';
        select.addEventListener('change', function () { change(bar, index, 'tap_value', select.value || undefined); });
      });
    });
    function fill(selected) {
      picker.textContent = '';
      p10Option(picker, '', 'Choose an answer');
      answers.forEach(function (a) { p10Option(picker, a.value, a.label); });
      if (selected && !answers.some(function (a) { return a.value === selected; })) p10Option(picker, selected, selected);
      picker.value = selected;
      choices(true);
    }
    fill(saved);
    picker.addEventListener('change', function () {
      p10Edit(view, path, picker.value || undefined);
      choices(true);
    });
    if (typeof fetch === 'function') p10Choices(ctx, 'bar-answers').then(function (result) {
      if (slot.p10View !== view) return;
      answers = result;
      fill(picker.value);
      if (!result.length) status.textContent = 'Add a multi-select question to a funnel that uses this section.';
    }, function () {
      if (slot.p10View === view) status.textContent = 'Could not load the answers.';
    });
  }

  p10Inspector.widget('r6-p10-2', {
    mount: function (slot) {
      p10Inspector.on('changes', function () {
        if (slot.p10View && slot.p10View.refreshRows) slot.p10View.refreshRows(false);
      });
    },
    populate: function (record, slot, ctx) {
      var view = p10View(record, slot, ctx);
      if (ctx.config.mode === 'bar-answer') barAnswer(record, slot, view, ctx);
      else if (ctx.config.mode === 'bar-colour') barColours(record, slot, view, ctx);
      else if (ctx.config.mode === 'bar-ends') endpoints(record, slot, view);
    },
    collect: p10Collect
  });`;
