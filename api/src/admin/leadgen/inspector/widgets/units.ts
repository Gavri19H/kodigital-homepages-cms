import { CHOICE_UNITS_KEY, L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { escapeHtml } from "../../../templates/layout";
import { groups } from "../../dynamic/l2/units";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "units";

function unitsHtml(): string {
  return groups.map(({ key, target, html }) => {
    if (key !== L2_KEYS.units && key !== CHOICE_UNITS_KEY) return "";
    if (target.kind !== "component" || target.forTypes === "*") return "";
    return `<template data-insp-units="${key}" data-types="${escapeHtml(target.forTypes.join(" "))}"><div>${html()}</div></template>`;
  }).join("");
}

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: [`props.dyn.${L2_KEYS.units}`, `props.dyn.${CHOICE_UNITS_KEY}`],
  source: {
    kind: "script",
    html: unitsHtml,
    // adapter.ts:39–47 binds one fixed key or runs a script in the inspector closure.
    // Its dynGroupWidget (99–138) calls the registered Studio group on a scratch copy.
    script: `
  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      if (ctx.quoteId !== null) slot.setAttribute('data-quote-id', String(ctx.quoteId));
      slot.unitsEditors = Array.from(slot.querySelectorAll('template[data-insp-units]'), function (template) {
        var key = template.getAttribute('data-insp-units');
        var panel = template.content.querySelector('div');
        // Radio groups and help IDs share the document with the classic inspector and other parts.
        ['name', 'id', 'aria-describedby'].forEach(function (attr) {
          panel.querySelectorAll('[' + attr + ']').forEach(function (el) {
            el.setAttribute(attr, ctx.controlId + '-' + el.getAttribute(attr));
          });
        });
        // Keep the real inputs inside the shared collector's root and put the
        // catalogue rows around them. Hidden custom/country panels still own visibility.
        if (key === 'units' && ctx.config && ctx.config.rows) Object.keys(ctx.config.rows).forEach(function (id) {
          var row = ctx.covered[id];
          var block = panel.querySelector(ctx.config.rows[id]);
          var drawing = row.querySelector('[data-insp-input], .lg-insp-chips, [data-insp-widget-slot]');
          row.removeChild(drawing);
          var select = block.querySelector('select');
          var title = block.querySelector('legend') || (select && select.parentNode);
          if (title) {
            title.textContent = row.querySelector('.form-label').textContent;
            if (select) title.appendChild(select);
            row.querySelector('.form-label').hidden = true;
          }
          Array.from(block.children).forEach(function (child) { if (child.tagName !== 'LEGEND') row.appendChild(child); });
          block.appendChild(row);
        });
        slot.removeChild(template);
        return { panel: panel, types: template.getAttribute('data-types').split(' '),
          path: 'props.dyn.' + key, group: dynGroupWidget(key, 'Units') };
      });
      // Like studio-slots.ts:138–145, run the collector on input/change. It reveals
      // the custom fields, updates labels and keeps the last valid edit as the user types.
      slot.inspectorRememberEdit = function () {
        if (slot.unitsEditor && slot.inspectorGroupDraft) slot.unitsEditor.group.collect(slot.unitsDraft, slot);
      };
    },
    populate: function (record, slot) {
      var editor = slot.unitsEditors.find(function (item) { return item.types.indexOf(record.type) !== -1; });
      if (slot.unitsEditor !== editor) {
        if (slot.unitsEditor) slot.removeChild(slot.unitsEditor.panel);
        if (editor) slot.appendChild(editor.panel);
        slot.unitsEditor = editor;
      }
      if (!editor) return;
      slot.unitsDraft = cloneRecord(record);
      slot.unitsOriginal = readPath(slot.unitsDraft, editor.path);
      editor.group.populate(record, slot);
    },
    collect: function (scratch, slot) {
      var editor = slot.unitsEditor;
      if (!editor || editor.types.indexOf(scratch.type) === -1) return;
      // The Studio group skips a DOM state it already collected.
      // Keep its draft across input, Save and selection flushes, each with a fresh binder scratch.
      editor.group.collect(slot.unitsDraft, slot);
      var units = readPath(slot.unitsDraft, editor.path);
      writePath(scratch, editor.path, replayValue(slot.unitsOriginal, units, readPath(scratch, editor.path)));
    }
  });`,
  },
});
