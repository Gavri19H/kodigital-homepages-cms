import { createDynRegistry } from "../../../public/leadgen/dynamic/registry";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { dynInspectorGroups } from "../dynamic/slots";
import type { InspectorWidgetDef, LegacyUse, WidgetBinding } from "./types";

const widgets = createDynRegistry<InspectorWidgetDef>("inspector widget", def => def.id);

export function registerInspectorWidget(def: InspectorWidgetDef): void {
  widgets.register(def);
}

export function inspectorWidgets(): readonly InspectorWidgetDef[] {
  return widgets.read();
}

export function widgetServerHtml(def: InspectorWidgetDef, config?: WidgetBinding["config"]): string {
  const source = def.source;
  switch (source.kind) {
    case "dyn-group": {
      const key = source.groupKey === "$config" ? config?.groupKey : source.groupKey;
      return dynInspectorGroups().find(group => group.key === key)?.html() ?? "";
    }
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

function legacyUseScript(use: LegacyUse): string {
  const options = { selector: use.roots.join(","), fill: use.fill ?? ["record"], save: use.save ?? [], direct: !!use.direct };
  return `Object.assign(${jsonForScriptTag(options)}, { populate: ${islandFunction(use.populate)}, collect: ${islandFunction(use.collect)} })`;
}

export function widgetClientTable(): string {
  const registrations = inspectorWidgets().map(({ id, owns, source }) => {
    const key = jsonForScriptTag(id);
    switch (source.kind) {
      case "dyn-group": {
        const group = dynInspectorGroups().find(item => item.key === source.groupKey);
        const title = group?.title ?? (source.groupKey === "$config" ? "" : source.groupKey);
        return `inspector.widget(${key}, dynGroupWidget(${jsonForScriptTag(source.groupKey)}, ${jsonForScriptTag(title)}));`;
      }
      case "legacy-dom": {
        const fallback = legacyUseScript({ roots: [source.selector], populate: source.populate, collect: source.collect });
        const uses = Object.entries(source.uses ?? {}).map(([name, use]) =>
          `[${jsonForScriptTag(name)}, ${legacyUseScript(use)}]`);
        return `inspector.widget(${key}, legacyWidget(${jsonForScriptTag(owns)}, ${fallback}, new Map([${uses.join(", ")}])));`;
      }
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
  function ownedValues(record, paths) {
    var values = Object.create(null);
    paths.forEach(function (path) {
      var value = readPath(record, path);
      values[path] = value === undefined ? undefined : cloneRecord(value);
    });
    return values;
  }
  // Apply only what a successful collector changed. Another control can edit
  // a sibling inside the same owned object between two passes. Arrays are
  // ordered collections and their edits replace the collection as a whole.
  function replayValue(before, after, current) {
    if (JSON.stringify(before) === JSON.stringify(after)) return current;
    if (JSON.stringify(before) === JSON.stringify(current)) return after;
    function objectOrAbsent(value) {
      return value === undefined || (value !== null && typeof value === 'object' && !Array.isArray(value));
    }
    if (!objectOrAbsent(before) || !objectOrAbsent(after) || !objectOrAbsent(current)) return after;
    var merged = current || {};
    var keys = new Set(Object.keys(before || {}).concat(Object.keys(after || {})));
    keys.forEach(function (key) {
      var value = replayValue(own(before, key) ? before[key] : undefined,
        own(after, key) ? after[key] : undefined, own(merged, key) ? merged[key] : undefined);
      if (value === undefined) delete merged[key];
      else put(merged, key, value);
    });
    return after === undefined && !Object.keys(merged).length ? undefined : merged;
  }
  function widgetInput(record, paths, accepted) {
    if (!accepted) return record;
    var input = cloneRecord(record);
    paths.forEach(function (path) {
      var current = readPath(input, path);
      var value = replayValue(accepted.before[path], accepted.after[path], current);
      if (value !== current) writePath(input, path, value === undefined ? undefined : cloneRecord(value));
    });
    return input;
  }
  function groupRadioOwner(slot, ctx) {
    var radios = slot.querySelectorAll('input[type="radio"][name]');
    if (!radios.length) return;
    // Keep the names used by the group's selectors, with a separate native
    // radio group from every other slot and the hidden classic inspector.
    var form = slot.inspectorRadioForm;
    if (!form) {
      form = document.createElement('form');
      form.setAttribute('id', 'lg-insp-radios-' + ctx.controlId);
      form.hidden = true;
      slot.appendChild(form);
      slot.inspectorRadioForm = form;
    }
    Array.prototype.forEach.call(radios, function (radio) { radio.setAttribute('form', form.id); });
  }
  var nextGroupSlot = 0;
  function rememberGroupIds(slot) {
    if (slot.inspectorAuthoredIds) return;
    slot.inspectorIdPrefix = 'lg-insp-group-' + (++nextGroupSlot) + '-';
    slot.inspectorAuthoredIds = new Set();
    function remember(container) {
      each(container, '[id]', function (el) { slot.inspectorAuthoredIds.add(el.id); });
      each(container, 'template', function (el) { if (el.content) remember(el.content); });
    }
    remember(slot);
  }
  function scopePickerTargets(slot) {
    // The shared picker resolves its input document-wide. Keep literal group
    // selectors intact and scope generated row IDs and their local references.
    var targets = [];
    each(slot, '[data-dyn-var-target]', function (button) {
      var id = button.getAttribute('data-dyn-var-target');
      if (id && !slot.inspectorAuthoredIds.has(id) && id.indexOf(slot.inspectorIdPrefix) !== 0) targets.push(id);
    });
    if (!targets.length) return;
    var renamed = Object.create(null);
    each(slot, '[id]', function (el) {
      var id = el.id;
      if (!slot.inspectorAuthoredIds.has(id) && targets.some(function (base) { return id === base || id.indexOf(base + '-') === 0; })) {
        renamed[id] = slot.inspectorIdPrefix + id;
        el.setAttribute('id', renamed[id]);
      }
    });
    ['data-dyn-var-target', 'for', 'list', 'aria-labelledby', 'aria-describedby', 'aria-controls'].forEach(function (attr) {
      each(slot, '[' + attr + ']', function (el) {
        var ids = el.getAttribute(attr);
        var scoped = ids.replace(/\\S+/g, function (id) { return renamed[id] || id; });
        if (ids !== scoped) el.setAttribute(attr, scoped);
      });
    });
  }
  // Some groups use a literal target selector when binding their controls.
  // The document-level variable picker resolves the visible field during this
  // activation (dynamic/var-picker.ts:259-268). The island keeps its literal ID.
  root.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-dyn-var-target]');
    var slot = button && button.closest('[data-insp-widget-slot]');
    if (!slot || !slot.inspectorAuthoredIds || slot.closest('[data-insp-entry]') !== panel) return;
    var id = button.getAttribute('data-dyn-var-target');
    if (!slot.inspectorAuthoredIds.has(id)) return;
    var field = Array.prototype.find.call(slot.querySelectorAll('input[id], textarea[id]'), function (el) { return el.id === id; });
    if (!field || document.getElementById(id) === field) return;
    var scoped = slot.inspectorIdPrefix + id;
    field.setAttribute('id', scoped);
    button.setAttribute('data-dyn-var-target', scoped);
    function restore(click) {
      if (click && click !== event) return;
      if (field.id === scoped) field.setAttribute('id', id);
      if (button.getAttribute('data-dyn-var-target') === scoped) button.setAttribute('data-dyn-var-target', id);
      if (document.removeEventListener) document.removeEventListener('click', restore);
    }
    document.addEventListener('click', restore, { once: true });
    // Also restore if a later handler stops the click before it reaches the picker.
    if (typeof setTimeout === 'function') setTimeout(restore, 0);
  });
  function dynGroupWidget(sourceKey, title) {
    var configured = sourceKey === '$config';
    function groupKey(ctx) {
      return configured ? ctx.config && ctx.config.groupKey : sourceKey;
    }
    function group(key) {
      var registry = window.__LG_STUDIO_DYN__;
      return typeof key === 'string' && registry && registry._groups[key];
    }
    return {
      title: title,
      populate: function (record, slot, ctx) {
        var key = groupKey(ctx);
        var impl = group(key);
        var drafts = slot.inspectorGroupDrafts || (slot.inspectorGroupDrafts = Object.create(null));
        var session = configured && inputSessions[ctx.controlId];
        var previous = session && drafts[key] && drafts[key].session === session && drafts[key];
        var draft = drafts[key] = { session: session, scratch: null, failure: '', accepted: previous && previous.accepted };
        // The existing Units widget checks this reference before collecting input.
        slot.inspectorGroupDraft = null;
        clearFieldError(slot);
        if (!impl) return;
        if (configured) {
          slot.setAttribute('data-dyn-group', key);
          if (ctx.quoteId !== null) {
            slot.setAttribute('data-quote-id', String(ctx.quoteId));
            slot.setAttribute('data-lg-quote-id', String(ctx.quoteId));
          }
          rememberGroupIds(slot);
          groupRadioOwner(slot, ctx);
        }
        try {
          var scratch = previous && previous.scratch;
          if (scratch) replaceFields(scratch, cloneRecord(record));
          else scratch = cloneRecord(record);
          impl.populate(scratch, slot);
          if (configured) {
            scopePickerTargets(slot);
            groupRadioOwner(slot, ctx);
          }
          draft.scratch = slot.inspectorGroupDraft = scratch;
        } catch (error) {
          console.error('Studio group', key, 'populate', error);
          draft.failure = failureReason(error, 'The saved settings could not be read.');
          showError(slot, title || key, 'load', null, draft.failure);
        }
      },
      collect: function (record, slot, ctx) {
        var key = groupKey(ctx);
        var impl = group(key);
        var draft = slot.inspectorGroupDrafts && slot.inspectorGroupDrafts[key];
        var scratch = draft && draft.scratch;
        if (!impl) throw new Error('The editor for this control is unavailable. Reload the section to try again.');
        if (!scratch) throw new Error('The settings did not load. ' + ((draft && draft.failure) || 'Reselect the part to try again.'));
        var paths = configured && data.bindings[ctx.controlId].owns;
        // Some groups skip an already-collected DOM state (l2/units.ts:249-263).
        var input = widgetInput(record, paths, draft.accepted);
        replaceFields(scratch, cloneRecord(input));
        // studio-slots.ts:168-188. Publish only a successful collection.
        try {
          impl.collect(scratch, slot);
          if (configured) draft.accepted = { before: ownedValues(record, paths), after: ownedValues(scratch, paths) };
          replaceFields(record, scratch);
        } catch (error) {
          replaceFields(scratch, cloneRecord(input));
          console.error('Studio group', key, 'collect', error);
          throw error;
        }
      }
    };
  }

  function legacyWidget(owns, fallback, uses) {
    function useFor(ctx) {
      return ctx.config && own(ctx.config, 'use') ? uses.get(ctx.config.use) : fallback;
    }
    function move(slot, use) {
      if (!use) return;
      if (!use.elements || !use.elements.length) {
        if (use === fallback) {
          var first = document.querySelector(use.selector);
          use.elements = first ? [first] : [];
        } else {
          // One selector list deduplicates matches and keeps document order.
          use.elements = use.selector ? document.querySelectorAll(use.selector) : [];
        }
      }
      Array.prototype.forEach.call(use.elements, function (element) {
        if (element.parentNode !== slot) slot.appendChild(element);
      });
    }
    function callArgs(args, record, slot, ctx) {
      return args.map(function (arg) {
        if (arg === 'record') return record;
        if (arg === 'slot') return slot;
        if (arg === 'changed') return slot.inspectorChanged;
        if (own(arg, 'config')) return own(ctx.config, arg.config) ? ctx.config[arg.config] : undefined;
        return arg.value;
      });
    }
    function ownedPaths(use, ctx) {
      if (use === fallback) return owns;
      var bound = data.bindings[ctx.controlId].owns;
      if (!owns.length) return bound;
      var paths = new Set();
      bound.forEach(function (path) {
        owns.forEach(function (allowed) {
          if (path === allowed || path.indexOf(allowed + '.') === 0) paths.add(path);
          else if (allowed.indexOf(path + '.') === 0) paths.add(allowed);
        });
      });
      return Array.from(paths);
    }
    function keepDirectParents(node, path, ctx) {
      // A Studio writer can clean up the last leaf's parent or create an empty
      // parent on a no-op. Match the binder's treatment of the loaded shape.
      var original = inputSessions[ctx.controlId].owner.snapshot;
      path = resolveRowPath(original, path, ctx.row);
      if (path === undefined) return;
      var keys = path.split('.');
      function keep(parent, loaded, index) {
        if (index === keys.length - 1) return;
        var key = keys[index];
        var saved = own(loaded, key) ? loaded[key] : undefined;
        if (!own(parent, key)) {
          if (!saved || typeof saved !== 'object') return;
          put(parent, key, Array.isArray(saved) ? [] : {}, loaded);
        }
        var current = parent[key];
        if (!current || typeof current !== 'object') return;
        keep(current, saved, index + 1);
        if (!Array.isArray(current) && !Object.keys(current).length && (!saved || typeof saved !== 'object')) {
          if (saved === undefined) delete parent[key];
          else put(parent, key, saved, loaded);
        }
      }
      keep(node, original, 0);
    }
    function readOwned(scratch, slot, ctx) {
      var use = useFor(ctx);
      if (!use || (use === fallback && !use.elements.length) || (!use.direct && !use.collect)) return null;
      var paths = slot.inspectorLegacyPaths;
      // contract scr-answer-offer-map "edited on the question's own Action tab", L3-39: a direct section use reads the live section, not the part
      if (ctx.owner === 'section' && use.direct) {
        var studio = window.__LG_INSPECTOR__.studio;
        var section = studio && typeof studio.state === 'function' && studio.state();
        return section ? ownedValues(section, paths) : null;
      }
      if (ctx.owner !== 'part' || typeof selectedNode !== 'function') return null;
      var node = selectedNode();
      if (!node || node !== activeRecord) return null;
      if (use.direct) {
        paths.forEach(function (path) {
          if (readPath(node, path) === undefined) keepDirectParents(node, path, ctx);
        });
        return ownedValues(node, paths);
      }
      // Studio's collectPhoneFormat writes selectedNode() (ui-section-studio.ts:12532).
      // Keep the original subtrees, including references held by the canvas.
      var original = Object.assign(Object.create(null), node);
      var incremental = use.save.indexOf('changed') !== -1;
      var before = incremental && ownedValues(scratch, paths);
      var input = widgetInput(scratch, paths, slot.inspectorLegacyEdits);
      // Repainting the same selection resets the event target. An incremental
      // editor has already accepted those edits and needs a new element to run.
      if (incremental && !slot.inspectorChanged && slot.inspectorLegacyEdits) return ownedValues(input, paths);
      try {
        replaceFields(node, cloneRecord(input));
        use.collect.apply(undefined, callArgs(use.save, node, slot, ctx));
        var values = ownedValues(node, paths);
        if (incremental) slot.inspectorLegacyEdits = { before: before, after: values };
        return values;
      } finally { replaceFields(node, original); }
    }
    return {
      mount: function (slot, ctx) {
        var use = useFor(ctx);
        move(slot, use);
        if (!use) return;
        slot.inspectorLegacyPaths = ownedPaths(use, ctx);
        if (use.direct) slot.setAttribute('data-insp-direct', '');
        // selectComponent calls populateInspector before inspectorApi.select.
        // Capture a legacy edit while its controls still show this owner.
        slot.inspectorRememberEdit = function () {
          try {
            // A target handler may already have edited the live node. Replay a
            // changed-element collector against the binder snapshot so all its
            // individual edits survive a subsequent collect or selection flush.
            var base = use.save.indexOf('changed') === -1 ? activeRecord : inputSessions[ctx.controlId].state.snapshot;
            var values = readOwned(base, slot, widgetContext(ctx.controlId));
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
      populate: function (record, slot, ctx) {
        var use = useFor(ctx);
        move(slot, use);
        var session = inputSessions[ctx.controlId];
        if (use === fallback || slot.inspectorLegacySession !== session) {
          slot.inspectorLegacyEdits = null;
          slot.inspectorLegacyValues = null;
        }
        slot.inspectorLegacySession = session;
        slot.inspectorLegacyFailure = '';
        if (use && use.populate && (use !== fallback || use.elements.length)) {
          use.populate.apply(undefined, callArgs(use.fill, record, slot, ctx));
        }
      },
      collect: function (scratch, slot, ctx) {
        if (!useFor(ctx)) throw new Error('The editor for this control is unavailable. Reload the section to try again.');
        var values = readOwned(scratch, slot, ctx);
        if (!values && slot.inspectorLegacyFailure) throw new Error(slot.inspectorLegacyFailure);
        if (values) slot.inspectorLegacyValues = values;
        else if (slot.inspectorLegacyEdits) {
          var paths = slot.inspectorLegacyPaths;
          values = ownedValues(widgetInput(scratch, paths, slot.inspectorLegacyEdits), paths);
        } else values = slot.inspectorLegacyValues;
        if (values) slot.inspectorLegacyPaths.forEach(function (path) { writePath(scratch, path, values[path]); });
        slot.inspectorLegacyFailure = '';
      }
    };
  }
  var inspector = window.__LG_INSPECTOR__;
  inspector.widget = function (id, impl) {
    if (!impl.collect) { widget(id, impl); return; }
    widget(id, {
      mount: function (slot, ctx) {
        Object.defineProperty(ctx, 'changed', { value: null, configurable: true });
        function remember(event) {
          if (populating || slot.closest('[data-insp-entry]') !== panel || event.target.disabled) return;
          slot.inspectorChanged = event.target;
          // Input and change already reach onInput through the inspector root.
          if ((event.type === 'click' || event.type === 'dragend') && slot.hasAttribute('data-insp-direct')) onInput(ctx.controlId); // contract part-address "drag to reorder", L3-12: a native drag commits on dragend
          // contract scr-answer-offer-map, L3-39: Studio redrew the row during its own change handler, so the root never sees a control; commit from the slot
          if ((event.type === 'input' || event.type === 'change') && slot.hasAttribute('data-insp-direct') && slot.contains && !slot.contains(event.target)) onInput(ctx.controlId);
        }
        if (!slot.inspectorTracksChanges) {
          slot.inspectorTracksChanges = true;
          ['input', 'change', 'click', 'dragend'].forEach(function (type) { slot.addEventListener(type, remember); });
        }
        if (impl.mount) impl.mount(slot, ctx);
      },
      populate: function (record, slot, ctx) {
        slot.inspectorChanged = null;
        Object.defineProperty(ctx, 'changed', { value: null, configurable: true });
        if (impl.populate) impl.populate(record, slot, ctx);
      },
      collect: function (record, slot, ctx) {
        Object.defineProperty(ctx, 'changed', { value: slot.inspectorChanged, configurable: true });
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
