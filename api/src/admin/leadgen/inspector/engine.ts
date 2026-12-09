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
  return `<div class="lg-insp" data-insp-root data-insp-live="${ctx.live}"${quote}>${filled}</div>`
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
  function put(record, key, value) {
    Object.defineProperty(record, key, { value: value, writable: true, configurable: true, enumerable: true });
  }
  function writePath(record, path, value) {
    path = resolveRowPath(record, path, activeRow);
    if (path === undefined) return;
    var keys = path.split('.');
    for (var i = 0; i < keys.length - 1; i++) {
      var key = keys[i];
      if (!own(record, key) || !record[key] || typeof record[key] !== 'object') {
        if (value === undefined) return;
        put(record, key, {});
      }
      record = record[key];
    }
    var last = keys[keys.length - 1];
    if (value === undefined) delete record[last];
    else put(record, last, cloneRecord(value));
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
    if (bound !== undefined && owners.length) rowPaths[bound] = { template: path, owners: owners };
    return bound;
  }
  // Replay pending fields against the same list item if the canvas moved it.
  function currentPath(path) {
    var bound = rowPaths[path];
    if (!bound) return path;
    var depth = 0;
    return resolveRowPath(activeRecord, bound.template, function (list) {
      var owner = bound.owners[depth++];
      if (list[activeRow] === owner.item) return activeRow;
      var index = list.indexOf(owner.item);
      if (index !== -1 || list === owner.list) return index;
      // Studio can rebuild the choice objects. Use its saved index/value rule
      // (ui-section-studio.ts:5038–5056) only when the list has been rebuilt.
      if (list === activeRecord.choices && typeof choiceIndexOf === 'function' && owner.item &&
          !list.some(function (item) { return owner.list.indexOf(item) !== -1; })) {
        return choiceIndexOf(activeRecord, { index: activeRow, value: owner.item.value });
      }
      return -1;
    });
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
  function populate(entryId, record, target) {
    var next = entries[entryId];
    var row = target && target.row;
    if (!target && typeof selectedChoiceObject === 'function') {
      var choice = selectedChoiceObject(record);
      row = choice ? record.choices.indexOf(choice) : undefined;
    }
    if (state && record === activeRecord && panel === next && row !== activeRow) {
      // Collect the outgoing row while its fields and widget context still belong to it.
      var focused = document.activeElement;
      if (focused && panel && panel.contains(focused)) focused.blur();
      applyEdits(record, edits());
      state = null;
    }
    if (panel && panel !== next) panel.hidden = true;
    if (record !== activeRecord || panel !== next || !state) {
      state = record ? load(record, { live: live }) : null;
      lastCollected = null;
    }
    activeRecord = record;
    activeRow = row;
    panel = next;
    fields = Object.create(null);
    bindings = Object.create(null);
    rowPaths = Object.create(null);
    if (!record || !panel) return;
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
          populateWidget(id, field, binding, record);
        } else if (binding.kind === 'scalar') {
          field.hidden = path === undefined;
          if (!field.hidden) populateScalar(id, field, binding, record, path);
        }
      });
      updateVisibility();
    } finally { populating = false; }
  }
  // collectSection can install the returned object in the component tree.
  // Rebase only when the caller actually uses it. A read-only collect must
  // still allow a subsequent selection change to commit to the original.
  function acceptCollected(record) {
    if (!lastCollected || lastCollected.record !== record) return;
    state = load(record, { live: live });
    state.touched = lastCollected.touched;
    activeRecord = record;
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
  }
  function edits() {
    return binderCollect(state, bindings, readControl, function (id, scratch) {
      var impl = widgets[data.bindings[id].widget];
      var slot = fields[id].querySelector('[data-insp-widget-slot]');
      if (slot && impl && impl.collect) impl.collect(scratch, slot, widgetContext(id));
    });
  }
  function applyEdits(record, result) {
    result.paths.forEach(function (path) {
      var destination = currentPath(path);
      if (destination === undefined) return;
      var value = readPath(result.record, path);
      if (value === undefined && readPath(record, destination) === undefined) return;
      writePath(record, destination, value);
      // Carry a binder clear through selection changes and concurrent canvas edits.
      // A sibling added on the canvas still owns its parent.
      while (value === undefined && path.lastIndexOf('.') !== -1) {
        path = path.slice(0, path.lastIndexOf('.'));
        destination = destination.slice(0, destination.lastIndexOf('.'));
        var parent = readPath(record, destination);
        if (!parent || typeof parent !== 'object' || Array.isArray(parent) || Object.keys(parent).length ||
            readPath(result.record, path) !== undefined) break;
        writePath(record, destination, undefined);
      }
    });
  }
  function collectRecord(record) {
    acceptCollected(record);
    if (!state || record !== activeRecord) return { record: record, changed: false };
    var result = edits();
    // The canvas may have edited siblings or children since this selection.
    // Preserve those edits when the Studio takes the returned record.
    var moved = result.paths.some(function (path) { return currentPath(path) !== path; });
    if (moved || !isUnchanged(state, record)) {
      var current = cloneRecord(record);
      applyEdits(current, result);
      if (moved) result.changed = JSON.stringify(current) !== JSON.stringify(record);
      result.record = current;
    }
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
    if (state) {
      // As in studio-slots.ts:197-201, flush change while the outgoing DOM
      // still belongs to this record.
      var focused = document.activeElement;
      if (activeRecord !== node && focused && panel && panel.contains(focused)) focused.blur();
      applyEdits(activeRecord, edits());
    }
    state = null;
    populate(resolveEntry(data.typeMap, node), node);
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
    collect: collectRecord, seedNewPart: seedNewPart };
  ${widgetClientTable()}
}());`;
}

export function inspectorBootstrapJson(): string {
  const entries = Object.fromEntries(CATALOGUE.map(entry => [entry.id, {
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
