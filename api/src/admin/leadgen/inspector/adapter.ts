import { createDynRegistry } from "../../../public/leadgen/dynamic/registry";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { dynInspectorGroups } from "../dynamic/slots";
import type { InspectorWidgetDef } from "./types";

const widgets = createDynRegistry<InspectorWidgetDef>("inspector widget", def => def.id);

export function registerInspectorWidget(def: InspectorWidgetDef): void {
  widgets.register(def);
}

export function inspectorWidgets(): readonly InspectorWidgetDef[] {
  return widgets.read();
}

export function widgetServerHtml(def: InspectorWidgetDef): string {
  const source = def.source;
  switch (source.kind) {
    case "dyn-group":
      return dynInspectorGroups().find(group => group.key === source.groupKey)?.html() ?? "";
    case "legacy-dom":
      return "";
    case "script":
      return source.html();
  }
}

// Function names come from widget definitions and resolve inside the Studio island.
function islandFunction(name: string): string {
  if (!name) return "null";
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) throw new Error(`Invalid Studio function name "${name}"`);
  return `(typeof ${name} === 'function' ? ${name} : null)`;
}

export function widgetClientTable(): string {
  const registrations = inspectorWidgets().map(({ id, owns, source }) => {
    const key = jsonForScriptTag(id);
    switch (source.kind) {
      case "dyn-group": {
        const group = dynInspectorGroups().find(item => item.key === source.groupKey);
        return `widget(${key}, dynGroupWidget(${jsonForScriptTag(source.groupKey)}, ${jsonForScriptTag(group?.title ?? source.groupKey)}));`;
      }
      case "legacy-dom":
        return `widget(${key}, legacyWidget(${jsonForScriptTag(source.selector)}, ${jsonForScriptTag(owns)},
      ${islandFunction(source.populate)}, ${islandFunction(source.collect)}));`;
      case "script":
        return source.script ? `(function () {\n${source.script.replace(/<\/script/gi, "<\\/script")}\n}());` : "";
    }
  });

  // Runs inside the inspector closure, after widget() is available. Each dyn
  // group gets a stable scratch identity: existing collectors such as
  // l6_visual_kind repopulate (discarding edits) if given a different object.
  return `
  function dynGroupWidget(key, title) {
    function group() {
      var registry = window.__LG_STUDIO_DYN__;
      return registry && registry._groups[key];
    }
    function clearFieldError(slot) {
      var alert = slot.querySelector('[data-insp-group-error]');
      if (alert) slot.removeChild(alert);
    }
    function showError(slot, action, alert, hint) {
      var caption = slot.closest('[data-insp-control]').querySelector('.form-label');
      var name = (caption && caption.textContent.trim()) || title;
      var message = 'Could not ' + action + ' “' + name + '”.' + (hint || '');
      if (!alert) {
        clearFieldError(slot);
        alert = document.createElement('p');
        alert.setAttribute('data-insp-group-error', '');
        alert.setAttribute('role', 'alert');
        alert.className = 'alert alert-error';
        slot.appendChild(alert);
      }
      alert.textContent = message;
      alert.hidden = false;
      return message;
    }
    function saveError(slot) {
      var save = document.getElementById('lg-section-save');
      // Save disables its button before collecting. A direct retry is safe
      // unless selectComponent already moved the Studio to another record.
      var moved = typeof selectedNode === 'function' && selectedNode() !== activeRecord;
      if (save) save.disabled = moved;
      slot.inspectorBlockedSave = moved && save;
      return new Error(showError(slot, 'save', document.getElementById('lg-section-error'),
        moved ? ' Reselect the part to try again.' : ''));
    }
    return {
      populate: function (record, slot) {
        var impl = group();
        slot.inspectorGroupDraft = null;
        clearFieldError(slot);
        if (!impl) return;
        try {
          var scratch = cloneRecord(record);
          impl.populate(scratch, slot);
          slot.inspectorGroupDraft = scratch;
        } catch (error) {
          console.error('Studio group', key, 'populate', error);
          showError(slot, 'load');
        }
      },
      collect: function (record, slot) {
        var impl = group();
        var scratch = slot.inspectorGroupDraft;
        if (!impl || !scratch) throw saveError(slot);
        replaceFields(scratch, cloneRecord(record));
        // studio-slots.ts:168-188. Publish only a successful collection.
        try {
          impl.collect(scratch, slot);
          replaceFields(record, scratch);
        } catch (error) {
          replaceFields(scratch, cloneRecord(record));
          console.error('Studio group', key, 'collect', error);
          throw saveError(slot);
        }
        clearFieldError(slot);
        if (slot.inspectorBlockedSave) {
          slot.inspectorBlockedSave.disabled = false;
          slot.inspectorBlockedSave = null;
        }
      }
    };
  }

  function legacyWidget(selector, owns, fill, save) {
    var element;
    function move(slot) {
      element = element || document.querySelector(selector);
      if (element && element.parentNode !== slot) slot.appendChild(element);
    }
    function readOwned(scratch) {
      if (!element || !save || typeof selectedNode !== 'function') return null;
      var node = selectedNode();
      if (!node || node !== activeRecord) return null;
      // Studio's collectPhoneFormat writes selectedNode() (Studio:12455).
      // Keep the original subtrees, including references held by the canvas.
      var original = Object.assign(Object.create(null), node);
      var values = Object.create(null);
      try {
        replaceFields(node, cloneRecord(scratch));
        save();
        owns.forEach(function (path) { values[path] = readPath(node, path); });
        return values;
      } finally { replaceFields(node, original); }
    }
    return {
      mount: function (slot) {
        move(slot);
        // selectComponent calls populateInspector before inspectorApi.select.
        // Capture a legacy edit while its controls still show this owner.
        slot.inspectorRememberEdit = function () {
          var values = readOwned(activeRecord);
          if (values) slot.inspectorLegacyValues = values;
        };
      },
      populate: function (record, slot) {
        move(slot);
        slot.inspectorLegacyValues = null;
        if (element && fill) fill(record);
      },
      collect: function (scratch, slot) {
        var values = readOwned(scratch) || slot.inspectorLegacyValues;
        if (values) owns.forEach(function (path) { writePath(scratch, path, values[path]); });
      }
    };
  }
  ${registrations.filter(Boolean).join("\n  ")}`;
}
