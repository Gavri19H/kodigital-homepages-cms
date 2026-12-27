import { FUNNEL_TOKEN_ROLE_LABELS } from "../../../../../public/leadgen/designs/theme";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { table, partKey, columnHeadings, columnsPath, tableRows, rowsPath } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-table";

export const bindings: Record<ControlId, Binding> = {
  ...std(table),
  [entry + "/content/values-from-answers"]: {
    kind: "widget", widget: "r6-p06-2", covers: [entry + "/content/values-from-answers"],
    owns: [rowsPath], config: { mode: "cell-values" },
  },
  [entry + "/style/last-column"]: {
    kind: "widget", widget: "r6-p06-2", covers: [entry + "/style/last-column"], owns: ["props.last_column"],
    config: { mode: "last-column" },
  },
  // table/model.ts:29–39,68–87. The label column counts toward the stored width.
  [columnHeadings]: {
    kind: "widget", owner: "part", widget: "list", covers: [columnHeadings], owns: [columnsPath],
    config: { mode: "values", path: columnsPath, max: 5, row: "text" },
  },
  // table/model.ts:42–87. The list uses the saved headings and edits each cell's text in place, preserving its spans.
  [tableRows]: {
    kind: "widget", widget: "list", covers: [tableRows], owns: [rowsPath],
    config: { mode: "values", path: rowsPath, max: 30, row: { fields: [] } },
  },
  // table/model.ts:119–137 accepts these explicit styles. Their KeyDefs seed newly added Tables.
  [table + "/style/look"]: {
    ...partKey("K6b-16", "Table"), valueMap: [
      { option: "Lines", stored: "lines" }, { option: "Striped", stored: "striped" }, { option: "Card", stored: "card" },
    ],
  },
  [table + "/style/text-size"]: {
    ...partKey("K6b-32", "Table"), valueMap: [{ option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }],
  },
  [table + "/style/alignment"]: {
    ...partKey("K6b-33", "Table"), valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "centre" }],
  },
  [table + "/animation/rows-appear"]: {
    ...partKey("K6b-17", "Table"), absentOption: "All at once", valueMap: [{ option: "One by one", stored: "one_by_one" }],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");

export const tableValueScript = String.raw`
  // The row editor owns moves, additions and each cell's text. Attach references to the same draft
  // cell, so moving a row also moves the map and a later text edit keeps its formats.
  function cellValues(record, slot, ctx) {
    var panel = panelOf(slot);
    var rowField = entryRow(panel, 'content/rows');
    var rowSlot = rowField.querySelector('[data-insp-widget-slot]');
    var rowId = rowField.getAttribute('data-insp-control');
    var tools = element(slot, 'div'), list = element(slot, 'div');
    var selected = null;
    function find(field) {
      var draft = rowSlot.listDraft;
      if (!draft || !field || field.tagName !== 'INPUT') return null;
      var row = field.closest('li');
      if (!row || row.closest('[data-insp-widget-slot]') !== rowSlot) return null;
      var r = Array.from(draft.list.children).indexOf(row);
      var c = Array.from(row.querySelectorAll('input')).indexOf(field);
      var cell = draft.rows[r] && draft.rows[r][c];
      return cell && { row: r, column: c, cell: cell, field: field, draft: draft };
    }
    function current() {
      return find(selected) || find(rowSlot.querySelector('li input'));
    }
    function setMap(at, spans) {
      var prior = at.cell.spans || {};
      if (JSON.stringify(prior) === JSON.stringify(spans)) return;
      if (Object.keys(spans).length) at.cell.spans = spans;
      else delete at.cell.spans;
      at.draft.edited = true;
      if (at.draft.inlineEdits) {
        if (!at.draft.inlineEdits.has(at.row)) at.draft.inlineEdits.set(at.row, new Set());
        at.draft.inlineEdits.get(at.row).add(at.column + '.spans');
      }
      inspector.onInput(rowId);
    }
    function draw(at) {
      var spans = at && at.cell.spans || {};
      if (at) putSpans(at.field, spans);
      formatList(list, spans, ctx, function (key, format) {
        // Re-locate the cell after the row editor draws new inputs.
        if (!at || !find(at.field)) return;
        var next = cloneRecord(at.cell.spans || {});
        if (!next[key]) return;
        if (format === undefined) delete next[key].format;
        else next[key].format = format;
        putSpans(at.field, next);
        setMap(at, next);
      });
    }
    if (panel.closest('[data-builder-studio]')) {
      tools.hidden = true;
      function decorateCells() {
        rowSlot.querySelectorAll('li input').forEach(function (field) {
          if (!find(field)) return;
          field.studioFormat = function () {
            var at = find(field);
            if (!at) return false;
            draw(at);
            return focusFormat(list, field);
          };
          if (field.cellPicker) return;
          var pick = document.createElement('button');
          pick.type = 'button';
          pick.textContent = '+ Variable';
          picker(pick, field, ctx);
          field.cellPicker = pick;
          pick.addEventListener('click', function () { active(field); });
          field.after(pick);
        });
      }
      if (slot.cellObserver) slot.cellObserver.disconnect();
      slot.cellObserver = new MutationObserver(decorateCells);
      slot.cellObserver.observe(rowSlot, { childList:true, subtree:true });
      decorateCells();
    }
    var add = buttonPair(tools, function () {
      var at = current();
      if (at) { selected = at.field; putSpans(at.field, at.cell.spans); }
      return at && at.field;
    }, ctx, function () { var at = current(); draw(at); return at && focusFormat(list, at.field); });
    function active(field) {
      var at = find(field);
      if (at) { selected = at.field; draw(at); }
    }
    function edit(field) {
      var at = find(field);
      if (!at) return;
      selected = at.field;
      // Only remove a formerly referenced span when this edit removed its text. Keep historical
      // orphan references and their formats if someone merely opens or changes another cell.
      var original = at.cell.spans || {};
      var spans = field.hasAttribute('data-dyn-spans') ? picked(field) : original;
      var before = field.p06LastText === undefined ? at.cell.text : field.p06LastText;
      var next = Object.assign(Object.create(null), original);
      Object.keys(spans).forEach(function (key) { if (hasToken(field.value, key)) next[key] = spans[key]; });
      Object.keys(original).forEach(function (key) {
        if (hasToken(before, key) && !hasToken(field.value, key)) delete next[key];
      });
      field.p06LastText = field.value;
      setMap(at, next);
      draw(at);
    }
    visitPanel(slot, 'focusin', function (field) {
      active(field);
      var at = find(field);
      if (at) field.p06LastText = at.cell.text;
    });
    visitPanel(slot, 'input', edit);
    visitPanel(slot, 'change', edit);
    var initial = current();
    draw(initial);
    if (!initial) {
      var hint = element(slot, 'p', null, 'Add a row and choose a cell to insert a value.');
      hint.className = 'form-help';
      add.addEventListener('click', function () { if (!current()) rowField.scrollIntoView(); else hint.hidden = true; });
    }
  }

  function lastColumn(record, slot, ctx) {
    var roles = ${JSON.stringify(FUNNEL_TOKEN_ROLE_LABELS)};
    var value = record.props && record.props.last_column;
    var buttons = element(slot, 'div');
    buttons.className = 'studio-segmented lg-insp-chips';
    var names = ['Same as the others', 'Bold', 'Bold, in a theme colour'];
    var colour = element(slot, 'select', 'Last column colour');
    Object.keys(roles).forEach(function (role) { option(colour, role, roles[role]); });
    colour.setAttribute('data-insp-colour-pick', '');
    setColour(colour, value && value !== 'bold' ? value : 'brand_primary');
    function draw() {
      var index = value === undefined ? 0 : value === 'bold' ? 1 : 2;
      Array.from(buttons.children).forEach(function (button, i) { button.setAttribute('aria-pressed', String(i === index)); });
      colour.hidden = index !== 2;
    }
    names.forEach(function (name, i) {
      element(buttons, 'button', null, name).addEventListener('click', function () {
        value = i === 0 ? undefined : i === 1 ? 'bold' : colour.value;
        draw(); inspector.onInput(ctx.controlId);
      });
    });
    colour.addEventListener('change', function () { value = colour.value; draw(); });
    draw();
    slot.p06Collect = function (scratch) { writePath(scratch, 'props.last_column', value); };
  }`;
