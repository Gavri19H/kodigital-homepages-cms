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
        return `inspector.widget(${key}, dynGroupWidget(${jsonForScriptTag(source.groupKey)}, ${jsonForScriptTag(group?.title ?? source.groupKey)}));`;
      }
      case "legacy-dom":
        return `inspector.widget(${key}, legacyWidget(${jsonForScriptTag(source.selector)}, ${jsonForScriptTag(owns)},
      ${islandFunction(source.populate)}, ${islandFunction(source.collect)}));`;
      case "script":
        return source.script ? `(function () {\n${source.script.replace(/<\/script/gi, "<\\/script")}\n}());` : "";
    }
  });

  // Runs inside the inspector closure, after widget() is available. Each dyn
  // group gets a stable scratch identity: existing collectors such as
  // l6_visual_kind repopulate (discarding edits) if given a different object.
  return `
  function failureReason(error, fallback) {
    var detail = typeof error === 'string' ? error : error && error.message;
    if (typeof detail !== 'string' || !detail.trim()) return fallback;
    detail = detail.trim();
    return /[.!?…]$/.test(detail) ? detail : detail + '.';
  }
  function clearFieldError(slot) {
    var alert = slot.querySelector('[data-insp-group-error]');
    if (alert) slot.removeChild(alert);
  }
  function showError(slot, title, action, alert, reason) {
    var caption = slot.closest('[data-insp-control]').querySelector('.form-label');
    var name = (caption && caption.textContent.trim()) || title;
    var message = 'Could not ' + action + ' “' + name + '”. ' + reason;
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
  function saveError(slot, title, reason) {
    var save = document.getElementById('lg-section-save');
    var moved = typeof selectedNode === 'function' && selectedNode() !== activeRecord;
    if (save) save.disabled = moved;
    slot.inspectorBlockedSave = moved && save;
    var message = showError(slot, title, 'save', document.getElementById('lg-section-error'),
      reason + (moved ? ' Reselect the part to try again.' : ''));
    var failure = new Error(message);
    failure.name = 'InspectorSaveError';
    return failure;
  }
  function collectedField(slot) {
    clearFieldError(slot);
    if (slot.inspectorBlockedSave) {
      slot.inspectorBlockedSave.disabled = false;
      slot.inspectorBlockedSave = null;
    }
  }
  function dynGroupWidget(key, title) {
    function group() {
      var registry = window.__LG_STUDIO_DYN__;
      return registry && registry._groups[key];
    }
    return {
      title: title,
      populate: function (record, slot) {
        var impl = group();
        slot.inspectorGroupDraft = null;
        slot.inspectorLoadFailure = '';
        clearFieldError(slot);
        if (!impl) return;
        try {
          var scratch = cloneRecord(record);
          impl.populate(scratch, slot);
          slot.inspectorGroupDraft = scratch;
        } catch (error) {
          console.error('Studio group', key, 'populate', error);
          slot.inspectorLoadFailure = failureReason(error, 'The saved settings could not be read.');
          showError(slot, title, 'load', null, slot.inspectorLoadFailure);
        }
      },
      collect: function (record, slot) {
        var impl = group();
        var scratch = slot.inspectorGroupDraft;
        if (!impl) throw new Error('The editor for this control is unavailable. Reload the section to try again.');
        if (!scratch) throw new Error('The settings did not load. ' + (slot.inspectorLoadFailure || 'Reselect the part to try again.'));
        replaceFields(scratch, cloneRecord(record));
        // studio-slots.ts:168-188. Publish only a successful collection.
        try {
          impl.collect(scratch, slot);
          replaceFields(record, scratch);
        } catch (error) {
          replaceFields(scratch, cloneRecord(record));
          console.error('Studio group', key, 'collect', error);
          throw error;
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
      mount: function (slot, ctx) {
        move(slot);
        // selectComponent calls populateInspector before inspectorApi.select.
        // Capture a legacy edit while its controls still show this owner.
        slot.inspectorRememberEdit = function () {
          try {
            var values = readOwned(activeRecord);
            if (values) {
              slot.inspectorLegacyValues = values;
              slot.inspectorLegacyFailure = '';
              clearFieldError(slot);
            }
          } catch (error) {
            slot.inspectorLegacyFailure = failureReason(error, 'The edited settings could not be read.');
            showError(slot, ctx.controlId, 'read', null, slot.inspectorLegacyFailure);
          }
        };
      },
      populate: function (record, slot) {
        move(slot);
        slot.inspectorLegacyValues = null;
        slot.inspectorLegacyFailure = '';
        if (element && fill) fill(record);
      },
      collect: function (scratch, slot) {
        var values = readOwned(scratch);
        if (!values && slot.inspectorLegacyFailure) throw new Error(slot.inspectorLegacyFailure);
        if (values) slot.inspectorLegacyValues = values;
        else values = slot.inspectorLegacyValues;
        if (values) owns.forEach(function (path) { writePath(scratch, path, values[path]); });
        slot.inspectorLegacyFailure = '';
      }
    };
  }
  var inspector = window.__LG_INSPECTOR__;
  inspector.widget = function (id, impl) {
    if (!impl.collect) { widget(id, impl); return; }
    widget(id, {
      mount: impl.mount && impl.mount.bind(impl),
      populate: impl.populate && impl.populate.bind(impl),
      collect: function (record, slot, ctx) {
        try { impl.collect(record, slot, ctx); }
        catch (error) {
          throw saveError(slot, impl.title || ctx.controlId,
            failureReason(error, 'The edited settings could not be read. Check this control and try again.'));
        }
        collectedField(slot);
      }
    });
  };
  // Studio constructs the request inside its Save listener. Collect during this
  // click's capture phase so a failed draft can cancel the click before any write.
  var saveButton = document.getElementById('lg-section-save');
  if (saveButton) {
    var checkedSave;
    saveButton.addEventListener('click', function (event) {
      checkedSave = null;
      var node = inspector.studio && inspector.studio.selected();
      if (!state || !state.touched.size || node !== activeRecord) return;
      try {
        checkedSave = { owner: node, result: collectRecord(node) };
      } catch (error) {
        event.stopImmediatePropagation();
        if (!error || error.name !== 'InspectorSaveError') {
          var alert = document.getElementById('lg-section-error');
          if (alert) {
            alert.textContent = 'Could not save the selected part. ' + failureReason(error, 'Its settings could not be read.');
            alert.hidden = false;
          }
        }
      }
    }, true);
    inspector.collect = function (node) {
      var checked = checkedSave;
      checkedSave = null;
      // Studio disables Save after migration confirmation and before collectSection
      // (ui-section-studio.ts:20735-20746). A cancelled click leaves it enabled.
      if (checked && saveButton.disabled && checked.owner === node) return checked.result;
      return collectRecord(node);
    };
    inspector.select = function (node) {
      checkedSave = null;
      try { select(node); } catch (error) {
        if (!error || error.name !== 'InspectorSaveError') throw error;
      }
    };
  }
  ${registrations.filter(Boolean).join("\n  ")}`;
}
