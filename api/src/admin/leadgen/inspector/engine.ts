import { CATALOGUE } from "./catalogue.generated";
import { COMPONENT_CATALOG } from "../../../public/leadgen/components/registry";
import { ensureDynamicRegistered } from "../../../public/leadgen/dynamic";
import { ALL_KEYS } from "../../../public/leadgen/dynamic/keys";
import { L3_CONTAINER_TYPES } from "../../../public/leadgen/dynamic/l3/options";
import { dynComponents, dynOptionGroups } from "../../../public/leadgen/dynamic/registry";
import { escapeHtml } from "../../templates/layout";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { widgetClientTable, widgetServerHtml } from "./adapter";
import { collect, isUnchanged, load, resolveRowPath, touch } from "./binder";
import { renderControl, renderTabStrip } from "./render";
import { SPEC_FILES, TYPE_MAPS } from "./spec";
import type { Binding, CatalogueControl, ControlId, InspectorContext, WidgetBinding } from "./types";
import { inspectorWidgets } from "./widgets";

function mergedBindings(): Record<ControlId, Binding> {
  return Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings));
}

function mergedTypeMap(): Record<string, string> {
  return Object.assign(Object.create(null), ...TYPE_MAPS);
}

function flattenControls(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? [control, ...flattenControls(control.items)] : [control]);
}

// Also embedded in the client so a saved node resolves identically on both sides.
function resolveEntry(typeMap: Record<string, string>, node: { type: string; props?: Record<string, unknown> }): string | null {
  if (!node || !node.type) return null;
  var kind = node.props && node.props.kind;
  if (typeof kind === "string") {
    var variant = node.type + ":" + kind;
    if (Object.prototype.hasOwnProperty.call(typeMap, variant)) return typeMap[variant]!;
  }
  return Object.prototype.hasOwnProperty.call(typeMap, node.type) ? typeMap[node.type]! : "part-older";
}

export function renderInspectorV2(ctx: InspectorContext): string {
  const bindings = mergedBindings();
  const widgets = new Map(inspectorWidgets().map(def => [escapeHtml(def.id), def]));
  const panels = CATALOGUE.filter(entry => entry.kind === "part").map(entry => {
    const tabs = entry.tabs.map((tab, index) => {
      const fields = entry.controls.filter(c => c.tab === tab).map(c => renderControl(c, bindings[c.id])).join("");
      return `<section data-insp-tab="${escapeHtml(tab)}"${index ? " hidden" : ""}>${fields}</section>`;
    });
    return `<div data-insp-entry="${escapeHtml(entry.id)}" hidden>${renderTabStrip(entry)}${tabs.join("")}</div>`;
  }).join("");
  // renderControl also renders nested groups. Fill only its bound slot tags,
  // after rendering, so the widget's own markup never undergoes substitution.
  const filled = panels.replace(/<div data-insp-widget-slot="([^"]+)" data-insp-covers="[^"]*">/g, (tag, id: string) => {
    const def = widgets.get(id);
    return def ? tag + widgetServerHtml(def) : tag;
  });
  const quote = ctx.quoteId === null ? "" : ` data-insp-quote-id="${escapeHtml(ctx.quoteId)}"`;
  const changes = `<section aria-labelledby="lg-insp-changes-title"><h3 id="lg-insp-changes-title">Changes waiting to save</h3>`
    + `<ul data-insp-changes><li>Everything else <span>unchanged</span></li></ul>`
    + `<output data-insp-save-label>Save 0 changes</output>`
    + `<p data-insp-no-changes>${ctx.live ? "Opened as live. " : ""}Nothing has been changed, so Save is off and nothing will be written.</p></section>`;
  return `<div class="lg-insp" data-insp-root data-insp-live="${ctx.live}"${quote}>${filled}${changes}</div>`
    + `<script type="application/json" id="lg-inspector-bootstrap">${inspectorBootstrapJson()}</script>`;
}

export function inspectorClientScript(): string {
  const bindings = mergedBindings();
  const drawn: Record<string, unknown> = Object.create(null);
  for (const entry of CATALOGUE) {
    for (const control of flattenControls(entry.controls)) {
      const binding = bindings[control.id];
      if (binding?.kind === "scalar" && binding.seed === "drawn") drawn[control.id] = control.drawn;
    }
  }
  return `
(function () {
  var root = document.querySelector('[data-insp-root]');
  var boot = document.getElementById('lg-inspector-bootstrap');
  if (!root || !boot) return;
  var data = JSON.parse(boot.textContent);
  var drawnSeeds = ${jsonForScriptTag(drawn)};
  var resolveEntry = ${resolveEntry.toString()};
  var load = ${load.toString()};
  var touch = ${touch.toString()};
  var isUnchanged = ${isUnchanged.toString()};
  var resolveRowPath = ${resolveRowPath.toString()};
  var binderCollect = ${collect.toString()};
  var live = root.getAttribute('data-insp-live') === 'true';
  var quote = root.getAttribute('data-insp-quote-id');
  var widgets = Object.create(null);
  var entries = Object.create(null);
  var activeRecord, activeRow, panel, state, lastCollected;
  // The selection binder can rebase after collect or a row switch. The save
  // list compares its written paths with the first load of each logical record.
  var opened = new Map();
  var historyWrites = new Map();
  var owner, selectionWrites, draft, studioContent;
  var listeners = [];
  var labels = Object.create(null);
  Object.keys(data.entries || {}).forEach(function (entryId) {
    data.entries[entryId].controls.forEach(function (control) { labels[control.id] = control.label; });
  });
  var changeList = root.querySelector('[data-insp-changes]');
  var saveLabel = root.querySelector('[data-insp-save-label]');
  var noChanges = root.querySelector('[data-insp-no-changes]');
  var published = '[]';
  var fields = Object.create(null);
  var bindings = Object.create(null);
  var rowPaths = Object.create(null);
  var populating = false;

  function each(el, selector, fn) {
    Array.prototype.forEach.call(el.querySelectorAll(selector), fn);
  }
  function cloneRecord(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function own(record, key) {
    return record != null && Object.prototype.hasOwnProperty.call(record, key);
  }
  function readPath(record, path) {
    path = resolveRowPath(record, path, activeRow);
    if (path === undefined) return undefined;
    return path.split('.').reduce(function (parent, key) {
      return own(parent, key) ? parent[key] : undefined;
    }, record);
  }
  function put(record, key, value, original) {
    var restoring = !own(record, key) && own(original, key) && !Array.isArray(record);
    Object.defineProperty(record, key, { value: value, writable: true, configurable: true, enumerable: true });
    if (!restoring) return;
    // Reinsert a cleared key at its loaded position, including after a panel
    // switch. Keep each sibling's value, identity and position relative to its peers.
    var keys = Object.keys(original);
    var position = keys.indexOf(key);
    var following = false;
    Object.keys(record).forEach(function (sibling) {
      if (sibling === key) return;
      var at = keys.indexOf(sibling);
      if (at > position || at === -1) following = true;
      if (following) {
        var descriptor = Object.getOwnPropertyDescriptor(record, sibling);
        delete record[sibling];
        Object.defineProperty(record, sibling, descriptor);
      }
    });
  }
  function writePath(record, path, value, original, initialPath) {
    path = resolveRowPath(record, path, activeRow);
    if (path === undefined) return;
    var keys = path.split('.');
    var initial = initialPath ? initialPath.split('.') : keys;
    for (var i = 0; i < keys.length - 1; i++) {
      var key = keys[i];
      if (!own(record, key) || !record[key] || typeof record[key] !== 'object') {
        if (value === undefined) return;
        put(record, key, {}, original);
      }
      original = own(original, initial[i]) ? original[initial[i]] : undefined;
      record = record[key];
    }
    var last = keys[keys.length - 1];
    if (value === undefined) delete record[last];
    else put(record, last, cloneRecord(value), original);
  }
  function replaceFields(record, source) {
    Object.keys(record).forEach(function (key) { delete record[key]; });
    Object.keys(source).forEach(function (key) { put(record, key, source[key]); });
  }
  function widget(id, impl) {
    widgets[id] = impl;
  }
  function widgetContext(id) {
    var ctx = { owner: 'part', quoteId: quote === null ? null : Number(quote), live: live,
      controlId: id, config: data.bindings[id].config };
    if (activeRow !== undefined) ctx.row = activeRow;
    return ctx;
  }
  function populateWidget(id, field, binding, record) {
    var slot = field.querySelector('[data-insp-widget-slot]');
    var impl = widgets[binding.widget];
    if (!slot || !impl) return;
    var ctx = widgetContext(id);
    if (slot.inspectorMounted !== impl) {
      if (impl.mount) impl.mount(slot, ctx);
      slot.inspectorMounted = impl;
    }
    if (impl.populate) impl.populate(record, slot, ctx);
  }
  function acceptsType(binding, type) {
    return !binding.forTypes || binding.forTypes.indexOf(type) !== -1;
  }
  function press(field, label) {
    each(field, '[data-insp-option]', function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
    });
  }
  function populateScalar(id, field, binding, record, path) {
    // Decorations belong to one value/selection. Start the next populate
    // from the renderer's original scalar before asking the widgets again.
    if (field.inspectorPlainHtml !== undefined) {
      field.innerHTML = field.inspectorPlainHtml;
      delete field.inspectorPlainHtml;
    }
    var stored = readPath(record, path);
    var value = stored === undefined ? binding.absentOption : stored;
    var custom = false;
    if (stored !== undefined && binding.valueMap) {
      var match = binding.valueMap.find(function (item) {
        return JSON.stringify(item.stored) === JSON.stringify(stored);
      });
      value = match && match.option;
      custom = !match;
    } else if (typeof stored === 'number' && binding.number && binding.number.scale) {
      value = stored / binding.number.scale;
    }
    var locked = live && binding.lock && !state.touched.has('unlock:' + path);
    if (custom || locked) field.inspectorPlainHtml = field.innerHTML;
    var input = field.querySelector('[data-insp-input]');
    if (input && path !== binding.path) {
      if (input.hasAttribute('data-insp-unmapped-path')) input.setAttribute('data-insp-unmapped-path', path);
      if (input.hasAttribute('data-insp-default-on-path')) input.setAttribute('data-insp-default-on-path', path);
    }
    var type = field.getAttribute('data-insp-type');
    if (type === 'chips' || type === 'pics') press(field, value);
    else if (input && type === 'toggle') input.checked = stored === true;
    else if (input) input.value = value == null ? '' : String(value);
    if (custom && widgets['custom-kept'] && widgets['custom-kept'].populate) {
      widgets['custom-kept'].populate(record, field, { controlId: id, value: stored });
    }
    if (locked) {
      each(field, '[data-insp-input], [data-insp-option]', function (el) { el.setAttribute('disabled', ''); });
      if (widgets.lock && widgets.lock.populate) {
        widgets.lock.populate(record, field, { controlId: id, path: path, fields: binding.lock.fields });
      }
    }
  }
  function inputValue(type, value, binding) {
    if (value === undefined) return undefined;
    if (type === 'toggle' && binding && binding.valueMap) {
      var match = binding.valueMap.find(function (item) { return item.stored === value; });
      return match ? match.option : binding.absentOption;
    }
    if (type === 'num') return value === '' || !isFinite(Number(value)) ? undefined : Number(value);
    return value;
  }
  function readControl(id) {
    var field = fields[id];
    if (!field) return undefined;
    var type = field.getAttribute('data-insp-type');
    if (type === 'chips' || type === 'pics') {
      var pressed = field.querySelector('[data-insp-option][aria-pressed="true"]');
      return pressed ? pressed.getAttribute('data-insp-option') : undefined;
    }
    var input = field.querySelector('[data-insp-input]');
    return input && inputValue(type, type === 'toggle' ? input.checked : input.value, data.bindings[id]);
  }
  function updateVisibility() {
    Object.keys(bindings).forEach(function (id) {
      var condition = bindings[id].showIf;
      if (condition) fields[id].hidden = condition.equals.indexOf(readControl(condition.control)) === -1;
    });
  }
  function ownedPath(record, path) {
    if (path.indexOf('$row') === -1) return path;
    var owners = [];
    var bound = resolveRowPath(record, path, function (list) {
      owners.push({ list: list, item: list[activeRow] });
      return activeRow;
    });
    if (bound !== undefined && owners.length) rowPaths[bound] = { template: path, owners: owners, row: activeRow };
    return bound;
  }
  // Replay pending fields against the same list item if the canvas moved it.
  function pathForRecord(record, path, bound) {
    if (!bound) return path;
    var depth = 0;
    return resolveRowPath(record, bound.template, function (list) {
      var owner = bound.owners[depth++];
      if (list[bound.row] === owner.item) return bound.row;
      var index = list.indexOf(owner.item);
      if (index !== -1 || list === owner.list) return index;
      // Studio can rebuild the choice objects. Use its saved index/value rule
      // (ui-section-studio.ts:5038–5056) only when the list has been rebuilt.
      if (list === record.choices && typeof choiceIndexOf === 'function' && owner.item &&
          !list.some(function (item) { return owner.list.indexOf(item) !== -1; })) {
        return choiceIndexOf(record, { index: bound.row, value: owner.item.value });
      }
      return -1;
    });
  }
  function currentPath(path) {
    return pathForRecord(activeRecord, path, rowPaths[path]);
  }
  function bindField(id, record) {
    var binding = data.bindings[id];
    if (!binding) return;
    if (binding.kind === 'widget') {
      var owns = binding.owns.filter(function (path) { return ownedPath(record, path) !== undefined; });
      // The callback key identifies the slot even when two slots use one widget.
      if (owns.length || !binding.owns.length) {
        bindings[id] = { kind: 'widget', widget: id, covers: [id].concat(binding.covers), owns: owns, row: activeRow };
      }
    } else if (binding.kind === 'scalar' && acceptsType(binding, record.type)) {
      var path = ownedPath(record, binding.path);
      if (path !== undefined) bindings[id] = path === binding.path ? binding : Object.assign({}, binding, { row: activeRow });
      return path;
    }
  }
  function populate(entryId, record, target, selecting) {
    var next = entries[entryId];
    var row = target && target.row;
    var studio = window.__LG_INSPECTOR__.studio;
    var content = studio && studio.state && studio.state().content;
    // Studio Undo and Redo replace the content tree before selecting again
    // (ui-section-studio.ts restoreSnapshot / refreshAfterHistory).
    var restored = typeof lastSnapshot === 'string' && studioContent && content !== studioContent;
    studioContent = content;
    if (restored && historyWrites.has(lastSnapshot)) {
      var savedWrites = historyWrites.get(lastSnapshot);
      opened.forEach(function (visited) { visited.paths = savedWrites.get(visited) || new Map(); });
    }
    if (!target && typeof selectedChoiceObject === 'function') {
      var choice = selectedChoiceObject(record);
      row = choice ? record.choices.indexOf(choice) : undefined;
    }
    if (state && (selecting || record !== activeRecord || panel !== next || row !== activeRow)) {
      if (!restored) {
        // Flush while the fields and widget context still belong to the outgoing record.
        var focused = document.activeElement;
        if ((record !== activeRecord || row !== activeRow) && focused && panel && panel.contains(focused)) focused.blur();
        if (state.touched.size) applyEdits(activeRecord, edits());
      }
      state = null;
    }
    if (panel && panel !== next) panel.hidden = true;
    if (record !== activeRecord || panel !== next || !state) {
      state = record ? load(record, { live: live }) : null;
      lastCollected = null;
      draft = null;
      owner = null;
      if (record) {
        var key = record.type ? (record.question_id || record) : 'section:' + (record.public_id || record.id || '');
        owner = opened.get(key);
        if (!owner) {
          owner = { snapshot: state.snapshot, paths: new Map() };
          opened.set(key, owner);
        } else if (record !== owner.record) {
          restored = true;
        }
        owner.record = record;
        owner.entry = data.entries && data.entries[entryId];
        selectionWrites = owner.paths;
      }
    }
    var shown = state && state.touched.size ? draftRecord() : record;
    activeRecord = record;
    activeRow = row;
    panel = next;
    fields = Object.create(null);
    bindings = Object.create(null);
    rowPaths = Object.create(null);
    if (!record || !panel) {
      publishChanges(restored);
      return;
    }
    panel.hidden = false;
    populating = true;
    try {
      each(panel, '[data-insp-control]', function (field) {
        var id = field.getAttribute('data-insp-control');
        var binding = data.bindings[id];
        fields[id] = field;
        if (!binding) return;
        var path = bindField(id, record);
        if (binding.kind === 'widget') {
          populateWidget(id, field, binding, shown);
        } else if (binding.kind === 'scalar') {
          field.hidden = path === undefined;
          if (!field.hidden) populateScalar(id, field, binding, shown, path);
        }
      });
      updateVisibility();
    } finally { populating = false; }
    publishChanges(restored);
  }
  // collectSection can install the returned object in the component tree.
  // Rebase only when the caller actually uses it. A read-only collect must
  // still allow a subsequent selection change to commit to the original.
  function acceptCollected(record) {
    if (!lastCollected || lastCollected.record !== record) return;
    state = load(record, { live: live });
    state.touched = lastCollected.touched;
    activeRecord = record;
    owner.record = record;
    selectionWrites = owner.paths;
    draft = null;
    if (Object.keys(rowPaths).length) {
      activeRow = lastCollected.row;
      rowPaths = Object.create(null);
      bindings = Object.create(null);
      Object.keys(fields).forEach(function (id) { bindField(id, record); });
    }
    lastCollected = null;
  }
  function onInput(id) {
    if (!state || populating) return;
    if (lastCollected && typeof selectedNode === 'function') acceptCollected(selectedNode());
    touch(state, id);
    if (lastCollected) lastCollected.touched.add(id);
    var slot = fields[id] && fields[id].querySelector('[data-insp-widget-slot]');
    if (slot && slot.inspectorRememberEdit) slot.inspectorRememberEdit();
    updateVisibility();
    draft = null;
    // Paint a widget preview after its event handlers finish. A synchronous
    // subscriber or Save can request the same draft during the event.
    if (slot && !listeners.length) {
      var editing = state;
      Promise.resolve().then(function () { if (state === editing) afterTouch(); });
    } else afterTouch();
  }
  function edits() {
    var writes = new Map(selectionWrites);
    var result = binderCollect(state, bindings, readControl, function (id, scratch) {
      var impl = widgets[data.bindings[id].widget];
      var slot = fields[id].querySelector('[data-insp-widget-slot]');
      if (slot && impl && impl.collect) impl.collect(scratch, slot, widgetContext(id));
    }, function (control, path, before, after) {
      var bound = rowPaths[path];
      var initial = pathForRecord(owner.snapshot, path, bound);
      if (initial === undefined) initial = path;
      // A widget can explicitly replace a whole object after an earlier edit
      // to one of its fields. Attribute the replaced fields to that write.
      selectionWrites.forEach(function (prior, key) {
        var child = pathForRecord(activeRecord, prior.path, prior.bound);
        if (child && child.indexOf(path + '.') === 0) {
          var suffix = child.slice(path.length + 1);
          if (JSON.stringify(readPath(before, suffix)) !== JSON.stringify(readPath(after, suffix))) writes.delete(key);
        }
      });
      if (JSON.stringify(readPath(owner.snapshot, initial)) === JSON.stringify(after)) writes.delete(initial);
      else writes.set(initial, { control: control, path: path, bound: bound });
    }, owner.snapshot);
    owner.paths = writes;
    draft = result;
    return result;
  }
  function applyEdits(record, result) {
    result.paths.forEach(function (path) {
      var destination = currentPath(path);
      if (destination === undefined) return;
      var value = readPath(result.record, path);
      if (value === undefined && readPath(record, destination) === undefined) return;
      var initial = pathForRecord(owner.snapshot, path, rowPaths[path]) || path;
      writePath(record, destination, value, owner.snapshot, initial);
      // Carry a binder clear through selection changes and concurrent canvas edits.
      // A sibling added on the canvas still owns its parent.
      while (value === undefined && path.lastIndexOf('.') !== -1) {
        path = path.slice(0, path.lastIndexOf('.'));
        destination = destination.slice(0, destination.lastIndexOf('.'));
        initial = initial.slice(0, initial.lastIndexOf('.'));
        var parent = readPath(record, destination);
        if (!parent || typeof parent !== 'object' || Array.isArray(parent) || Object.keys(parent).length ||
            readPath(owner.snapshot, initial) !== undefined || readPath(result.record, path) !== undefined) break;
        writePath(record, destination, undefined);
      }
    });
  }
  function projectEdits(record, result) {
    // The canvas may have edited siblings or children since this selection.
    // Preserve those edits when the Studio takes the returned record.
    var moved = result.paths.some(function (path) { return currentPath(path) !== path; });
    if (moved || (result.changed && state.snapshot !== owner.snapshot) || !isUnchanged(state, record)) {
      var current = cloneRecord(record);
      applyEdits(current, result);
      return { record: current, changed: moved ? JSON.stringify(current) !== JSON.stringify(record) : result.changed };
    }
    return { record: result.record, changed: result.changed };
  }
  function draftRecord() {
    if (!state || !state.touched.size) return activeRecord;
    return projectEdits(activeRecord, draft || edits()).record;
  }
  function partName(visited, record) {
    if (!record.type) return null;
    var nameBinding = data.bindings['fn-outline/part/name-in-the-outline'];
    var name = nameBinding && nameBinding.kind === 'scalar' && readPath(record, nameBinding.path);
    return name || (visited.entry && visited.entry.name) ||
      (typeof typeLabel === 'function' ? typeLabel(record.type) : record.type);
  }
  function changes() {
    var current;
    try { current = draftRecord(); } catch (error) {
      if (error && error.name === 'InspectorSaveError') return [];
      throw error;
    }
    var list = [];
    opened.forEach(function (visited) {
      if (!visited.paths.size) return;
      var record = visited.record;
      // History restores every part, including parts whose panels are closed.
      if (record.question_id && typeof findRef === 'function') {
        var ref = findRef(record.question_id);
        if (!ref) return;
        record = ref.node;
      }
      var effective = record === activeRecord ? current : record;
      var part = partName(visited, effective);
      visited.paths.forEach(function (write, initial) {
        var path = pathForRecord(record, write.path, write.bound);
        if (path === undefined || JSON.stringify(readPath(effective, path)) === JSON.stringify(readPath(visited.snapshot, initial))) return;
        var binding = data.bindings[write.control];
        list.push({ control: write.control, path: path, label: own(labels, write.control) ? labels[write.control] : write.control,
          part: binding && binding.owner === 'section' ? null : part });
      });
    });
    return list;
  }
  function canSave() { return changes().length > 0; }
  function on(event, fn) {
    if (event === 'changes') listeners.push(fn);
  }
  function appendChange(label, status) {
    var row = document.createElement('li');
    row.appendChild(document.createTextNode(label + ' '));
    var value = document.createElement('span');
    value.textContent = status;
    row.appendChild(value);
    changeList.appendChild(row);
  }
  function publishChanges(force) {
    var list = changes();
    var json = JSON.stringify(list);
    if (published !== json) {
      published = json;
      if (changeList) {
        changeList.textContent = '';
        list.forEach(function (change) {
          appendChange(change.label + (change.part ? ', ' + change.part : ''), 'changed');
        });
        appendChange('Everything else', 'unchanged');
        saveLabel.textContent = 'Save ' + list.length + (list.length === 1 ? ' change' : ' changes');
        noChanges.hidden = list.length > 0;
      }
    } else if (!force) return;
    listeners.forEach(function (fn) { fn(list); });
  }
  function afterTouch() {
    publishChanges(true);
    if (!draft || !activeRecord.question_id || typeof historyPush !== 'function' || typeof findRef !== 'function') return;
    var ref = findRef(activeRecord.question_id);
    if (!ref || ref.node !== activeRecord) return;
    // Studio snapshots its tree in historyPush (ui-section-studio.ts:4915).
    // Include this draft in that Undo step while retaining the canvas object
    // and its children until the ordinary select/collect commits the edit.
    ref.list[ref.index] = projectEdits(activeRecord, draft).record;
    try { historyPush(); } finally { ref.list[ref.index] = activeRecord; }
    // Keep attribution alongside the Studio's bounded history. Different
    // controls can write the same stored path in different Undo steps.
    var saved = new Map();
    opened.forEach(function (visited) { if (visited.paths.size) saved.set(visited, visited.paths); });
    historyWrites.set(lastSnapshot, saved);
    var retained = new Set(undoStack.concat(redoStack, lastSnapshot));
    historyWrites.forEach(function (_, key) { if (!retained.has(key)) historyWrites.delete(key); });
  }
  function collectRecord(record) {
    acceptCollected(record);
    if (!state || record !== activeRecord) return { record: record, changed: false };
    var result = projectEdits(record, edits());
    if (result.changed) {
      var touched = new Set();
      state.touched.forEach(function (id) {
        if (id.indexOf('unlock:') !== 0) return;
        var path = currentPath(id.slice('unlock:'.length));
        if (path !== undefined) touched.add('unlock:' + path);
      });
      var row = activeRow;
      var fieldPath = Object.keys(rowPaths)[0];
      if (fieldPath !== undefined) {
        var destination = currentPath(fieldPath);
        var segment = rowPaths[fieldPath].template.split('.').indexOf('$row');
        row = destination === undefined ? undefined : Number(destination.split('.')[segment]);
      }
      lastCollected = { record: result.record, touched: touched, row: row };
    }
    return { record: result.record, changed: result.changed };
  }
  function select(node) {
    populate(resolveEntry(data.typeMap, node), node, undefined, true);
  }
  function seedNewPart(type) {
    var entry = data.entries[resolveEntry(data.typeMap, { type: type })];
    var record = {};
    if (!entry) return record;
    var fromDrawing = Object.create(null);
    var values = Object.create(null);
    entry.controls.forEach(function (control) {
      var id = control.id;
      var binding = data.bindings[id];
      if (!binding || binding.kind !== 'scalar' || !binding.seed || binding.owner !== 'part' ||
          binding.path.indexOf('props.') !== 0 || binding.path.split('.').indexOf('$row') !== -1 || !acceptsType(binding, type)) return;
      if (binding.seed === 'drawn') {
        fromDrawing[id] = binding;
        values[id] = inputValue(control.t, drawnSeeds[id], binding);
      } else writePath(record, binding.path, binding.seed.value);
    });
    var fresh = load(record, { live: false });
    Object.keys(fromDrawing).forEach(function (id) { touch(fresh, id); });
    return binderCollect(fresh, fromDrawing, function (id) { return values[id]; }).record.props || {};
  }

  each(root, '[data-insp-entry]', function (el) { entries[el.getAttribute('data-insp-entry')] = el; });
  function edited(event) {
    var field = event.target.closest('[data-insp-control]');
    if (!field || field.closest('[data-insp-entry]') !== panel || event.target.disabled) return;
    onInput(field.getAttribute('data-insp-control'));
  }
  root.addEventListener('input', edited);
  root.addEventListener('change', edited);
  root.addEventListener('click', function (event) {
    if (!panel || event.target.closest('[data-insp-entry]') !== panel || populating) return;
    var tab = event.target.closest('[data-insp-tab-btn]');
    if (tab) {
      var name = tab.getAttribute('data-insp-tab-btn');
      each(panel, '[data-insp-tab]', function (el) { el.hidden = el.getAttribute('data-insp-tab') !== name; });
      each(panel, '[data-insp-tab-btn]', function (el) { el.setAttribute('aria-selected', String(el === tab)); });
      return;
    }
    var button = event.target.closest('[data-insp-option]');
    var field = button && button.closest('[data-insp-control]');
    if (!field || button.disabled || button.hasAttribute('disabled')) return;
    var id = field.getAttribute('data-insp-control');
    if (!bindings[id] || bindings[id].kind !== 'scalar') return;
    press(field, button.getAttribute('data-insp-option'));
    onInput(id);
  });
  window.__LG_INSPECTOR__ = { widget: widget, select: select, populate: populate, onInput: onInput,
    collect: collectRecord, seedNewPart: seedNewPart, changes: changes, canSave: canSave, on: on };
  ${widgetClientTable()}
}());`;
}

export function inspectorBootstrapJson(): string {
  const entries = Object.fromEntries(CATALOGUE.map(entry => [entry.id, {
    name: entry.name,
    tabs: entry.tabs,
    controls: flattenControls(entry.controls).map(({ id, t, label, options }) => ({ id, t, label, options: options ?? [] })),
  }]));
  const widgets = inspectorWidgets().map(({ id, owns, source }) => ({
    id, owns, kind: source.kind,
    ...(source.kind === "legacy-dom" && { selector: source.selector }),
    ...(source.kind === "dyn-group" && { groupKey: source.groupKey }),
  }));
  return jsonForScriptTag({ entries, bindings: mergedBindings(), typeMap: mergedTypeMap(), widgets });
}

export function entryForNode(node: { type: string; props?: Record<string, unknown> }): string | null {
  return resolveEntry(mergedTypeMap(), node);
}

interface StdForm {
  t: CatalogueControl["t"];
  options?: readonly string[];
  binding: Exclude<Binding, WidgetBinding> | Omit<WidgetBinding, "covers">;
}

function stdChips(path: string, key: string, absentOption: string, choices: Readonly<Record<string, string>>,
  forTypes?: readonly string[]): StdForm {
  const valueMap = Object.entries(choices).map(([option, stored]) => ({ option, stored }));
  return {
    t: "chips",
    options: [absentOption, ...Object.keys(choices)],
    binding: { kind: "scalar", owner: "part", path, key, valueMap, absentOption, ...(forTypes && { forTypes }) },
  };
}

export function std(entryId: string): Readonly<Record<ControlId, Binding>> {
  const entry = CATALOGUE.find(item => item.id === entryId);
  if (!entry || entry.kind !== "part" || entry.readOnly || entry.inside) return {};

  // Specs spread std() during the engine/spec import cycle. Build the forms at call time.
  const timeline = { kind: "widget", widget: "timeline", owns: ["props.dyn.motion"] } as const;
  const forms: Readonly<Record<string, StdForm>> = {
    "Part id": { t: "text", binding: { kind: "readonly", source: "computed", describe: "question_id" } },
    "Raw part data": {
      t: "btns", options: ["View", "Edit raw data…"],
      binding: { kind: "widget", widget: "advanced", owns: ["props", "layout", "conditional"] },
    },
    // content-schema.ts:2473–2485 and ui-section-studio.ts:12091–12098.
    "Width in its row": stdChips("layout.width", "existing:layout.width", "Auto", {
      Small: "s", Medium: "m", Large: "l", Full: "full",
    }),
    "Fine-tune position (up to 48 px each way)": {
      t: "btns", options: ["← 4 px", "→ 4 px", "↑ 4 px", "↓ 4 px", "Reset"],
      binding: { kind: "action", action: "nudge" },
    },
    // dynamic/l3/options.ts:457–462 limits this option to containers.
    "Pull up over the part above": stdChips("props.dyn.pull_up.step", "existing:props.dyn.pull_up.step", "None", {
      Small: "sm", Medium: "md", Large: "lg",
    }, L3_CONTAINER_TYPES),
    "Space above and below (overrides the section gap)": stdChips("props.dyn.spacing.space_above_below",
      "K6a-01", "Section gap", { None: "none", "Extra small": "xs", Small: "s", Medium: "m", Large: "l", "Extra large": "xl" }),
    "How it appears": { t: "chips", options: ["Funnel default", "None", "Fade up", "Slide in", "Pop"], binding: timeline },
    "Starts": {
      t: "chips", options: ["With the section timing", "When the part above finishes", "When scrolled into view"],
      binding: timeline,
    },
    "Extra wait before it starts": { t: "num", binding: timeline },
    "Keeps drawing attention": { t: "chips", options: ["No", "Pulse", "Shine", "Float"], binding: timeline },
    "Show when": { t: "rule", binding: { kind: "widget", widget: "rules", owns: ["conditional"] } },
    "Name in reports": {
      t: "text",
      // Studio clears a blank Analytics label (ui-section-studio.ts:10378–10380, 10423).
      binding: { kind: "scalar", owner: "part", path: "question_key", key: "existing:question_key",
        absentOption: "", lock: { fields: ["question_key"], when: "live" } },
    },
  };

  const bindings: Record<ControlId, Binding> = {};
  const motionIds: ControlId[] = [];
  for (const control of flattenControls(entry.controls)) {
    const form = forms[control.label];
    if (!form || form.t !== control.t) continue;
    const options = form.options ?? [];
    const drawnOptions = control.options ?? [];
    if (options.length !== drawnOptions.length || !options.every((label, i) => label === drawnOptions[i]!.label)) continue;
    const binding = form.binding;
    if (binding.kind === "scalar" && !binding.key.startsWith("existing:") &&
        !ALL_KEYS.some(key => key.id === binding.key && key.record === binding.owner && key.path === binding.path)) continue;
    if (binding.kind === "scalar" && binding.path.startsWith("props.dyn.")) {
      // The section save path checks the group's forTypes and calls validate(value, node).
      // A shared binding must accept every offered value on every type it covers.
      ensureDynamicRegistered();
      const [, , groupKey, ...fields] = binding.path.split(".");
      const group = dynOptionGroups().find(def => def.key === groupKey);
      if (!group || !binding.valueMap?.length) continue;
      const types = [...Object.keys(COMPONENT_CATALOG), ...dynComponents().map(def => def.type)];
      const values = binding.valueMap.map(({ stored }) =>
        fields.reduceRight<unknown>((value, field) => ({ [field]: value }), stored));
      const intendedTypes = binding.forTypes ?? types;
      const accepted = intendedTypes.every(type => types.includes(type) &&
        (group.forTypes === "*" || group.forTypes.includes(type)) &&
        values.every(value => group.validate(value, { type, props: { dyn: { [group.key]: value } } }).length === 0));
      if (!intendedTypes.length || !accepted) continue;
    }
    if (binding === timeline) motionIds.push(control.id);
    else bindings[control.id] = binding.kind === "widget" ? { ...binding, covers: [control.id] } : binding;
  }
  if (motionIds.length) bindings[motionIds[0]!] = { ...timeline, covers: motionIds };
  return bindings;
}

// Specs call this during the import cycle, before esbuild initializes its name helper.
export function allControlsOf(entries: readonly string[]): ControlId[] {
  const ids: ControlId[] = [];
  for (const entry of CATALOGUE) {
    if (!entries.includes(entry.id)) continue;
    for (const control of flattenControls(entry.controls)) {
      if (control.t !== "group" && control.t !== "note") ids.push(control.id);
    }
  }
  return ids;
}
