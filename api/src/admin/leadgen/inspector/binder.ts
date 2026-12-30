/**
 * A whole `$row` segment in a scalar path or a widget's owns list names the
 * picked list item. For example, use `choices.$row.imageMediaId` and
 * `choices.$row.image_alt` for the Studio picture picker. Row indices start at
 * zero. A missing target or missing list item contributes no edit.
 *
 * On a row pick, call inspector.populate(entryId, record, { row: index }).
 * Without an explicit target, populate uses the Studio's selected choice.
 * Widgets receive the bound index as ctx.row during populate and collect.
 * Direct binder callers supply row on the scalar or widget binding.
 */
import { CATALOGUE } from "./motion-catalogue";
import type { BinderState, Binding, CatalogueControl, ControlId, DesignBinding, EffectiveDesign, WidgetId } from "./types";

export interface PendingChange {
  control: ControlId;
  path: string;
  label: string;
  before: unknown;
  after: unknown;
}

declare module "./types" {
  interface ScalarBinding {
    /** Options that say nothing without a second setting: while `path` is empty, neither is stored and Save says `word`. */
    needs?: readonly { stored: unknown; path: string; word: string }[];
  }
}
// The Studio's own error marks (adapter.ts), in scope where collect is embedded; absent for direct callers.
declare const fields: Record<ControlId, unknown> | undefined;
declare const saveError: ((slot: unknown, title: string, reason: string) => Error) | undefined;
declare const collectedField: ((slot: unknown) => void) | undefined;

type Bindings = Readonly<Record<ControlId, Binding>>;
type ReadControl = (id: ControlId) => unknown;
type RunWidget = (id: WidgetId, scratch: unknown) => void;
type Collected = { record: unknown; changed: boolean; paths: string[] };
type ReportWrite = (control: ControlId, path: string, before: unknown, after: unknown) => void;

export function resolveRowPath(
  record: unknown, path: string, row?: number | ((list: unknown[]) => number | undefined),
): string | undefined {
  if (path.indexOf("$row") === -1) return path;
  var keys = path.split(".");
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]!;
    if (key === "$row") {
      if (!Array.isArray(record)) return undefined;
      var index = typeof row === "function" ? row(record) : row;
      if (index === undefined || !Number.isInteger(index) || index < 0 || index >= record.length
        || !Object.prototype.hasOwnProperty.call(record, index)) return undefined;
      key = keys[i] = String(index);
      if (i + 1 < keys.length && (record[index] === null || typeof record[index] !== "object")) return undefined;
    }
    record = record !== null && typeof record === "object" && Object.prototype.hasOwnProperty.call(record, key)
      ? (record as Record<string, unknown>)[key] : undefined;
  }
  return keys.join(".");
}

export function load(record: unknown, ctx: { live: boolean }): BinderState {
  return { snapshot: JSON.parse(JSON.stringify(record)), touched: new Set<ControlId>(), live: ctx.live };
}

export function touch(state: BinderState, control: ControlId): void {
  // Where a widget and a scalar share a path, the last operator edit wins.
  state.touched.delete(control);
  state.touched.add(control);
}

// The same function source runs in the Studio island. Its optional observer
// describes the net writes from this pass, including the control that made each one.
function collectEdits(
  state: BinderState,
  bindings: Bindings,
  readControl: ReadControl,
  runWidget: RunWidget,
  report?: ReportWrite,
  loaded?: unknown,
): Collected {
  if (loaded === undefined) loaded = state.snapshot;
  var snapshotText = JSON.stringify(state.snapshot);
  var working: unknown = JSON.parse(snapshotText);
  if (!state.touched.size) return { record: working, changed: false, paths: [] };
  var edited = new Map<string, ControlId>();
  var created = new WeakSet<object>();
  // The Studio embeds collect by source, so its path operations live here.
  var stored = {
    path: function (path: string, row?: number): string | undefined {
      // Literal bindings also run in Studio callers that embed collect alone.
      return path.indexOf("$row") === -1 ? path : resolveRowPath(working, path, row);
    },
    field: function (parent: unknown, key: string): unknown {
      if (parent === null || typeof parent !== "object" || !Object.prototype.hasOwnProperty.call(parent, key)) {
        return undefined;
      }
      return (parent as Record<string, unknown>)[key];
    },
    read: function (root: unknown, path: string): unknown {
      var keys = path.split(".");
      for (var i = 0; i < keys.length; i++) root = stored.field(root, keys[i]!);
      return root;
    },
    update: function (current: unknown, original: unknown, keys: string[], depth: number, value: unknown, objectKey: boolean): unknown {
      if (depth === keys.length) return value;
      if (current === null || typeof current !== "object") {
        if (value === undefined) return current;
        current = {};
        created.add(current as object);
      }
      var parent = current as Record<string, unknown>;
      var key = keys[depth]!;
      var child = stored.field(parent, key);
      var next = stored.update(child, stored.field(original, key), keys, depth + 1, value, !Array.isArray(parent));
      if (next === child) return parent;
      if (next === undefined) {
        delete parent[key];
        if (objectKey && !Array.isArray(parent) && Object.keys(parent).length === 0 &&
            (original === undefined || created.has(parent))) return undefined;
      } else {
        Object.defineProperty(parent, key, { value: next, writable: true, enumerable: true, configurable: true });
      }
      return parent;
    },
    edit: function (control: ControlId, path: string, value: unknown): void {
      if (JSON.stringify(stored.read(working, path)) === JSON.stringify(value)) return;
      var copy = value === undefined ? undefined : JSON.parse(JSON.stringify(value));
      working = stored.update(working, loaded, path.split("."), 0, copy, false);
      edited.set(path, control);
    },
  };

  // X1 (M7, C-31 item 4): a removal also removes the parent objects it leaves empty, so default -> change -> back to
  // default gives the original record. Widgets prune only under props.dyn (up to and including props.dyn); a
  // catalogue-default row prunes any parent of its path except the part's props object itself.
  // FULL-U1: a widget's keeps (the funnel-look reset's kind and content paths) are never pruned, nor anything above them.
  function pruneEmptyDyn(control: ControlId, path: string, anyParent?: boolean, keeps?: readonly string[]): void {
    if (!anyParent && path.indexOf("props.dyn.") !== 0) return;
    for (var parent = path.slice(0, path.lastIndexOf(".")); parent.length > 0 && parent !== "props" &&
        (anyParent || parent.length >= 9); parent = parent.lastIndexOf(".") === -1 ? "" : parent.slice(0, parent.lastIndexOf("."))) {
      if (keeps && keeps.indexOf(parent) !== -1) return;
      var left = stored.read(working, parent);
      if (left === null || typeof left !== "object" || Array.isArray(left) || Object.keys(left as object).length) return;
      stored.edit(control, parent, undefined);
    }
  }

  var coveredBy = new Map<ControlId, ControlId>();
  Object.keys(bindings).forEach(function (id) {
    var binding = bindings[id]!;
    if (binding.kind === "widget") binding.covers.forEach(function (control) { coveredBy.set(control, id); });
  });
  var touchedBindings = new Map<ControlId, ControlId>();
  state.touched.forEach(function (control) {
    var id = coveredBy.get(control) ?? control;
    if (!Object.prototype.hasOwnProperty.call(bindings, id)) return;
    if (bindings[id]!.kind === "widget" && !coveredBy.has(control)) return;
    touchedBindings.delete(id);
    touchedBindings.set(id, control);
  });
  touchedBindings.forEach(function (control, id) {
    var binding = bindings[id]!;
    if (binding.kind === "widget") {
      var row = binding.row;
      var owns = binding.owns.map(function (path) { return stored.path(path, row); })
        .filter(function (path): path is string { return path !== undefined; });
      if (binding.owns.length && !owns.length) return;
      var scratch: unknown = JSON.parse(JSON.stringify(working));
      runWidget(binding.widget, scratch);
      var keeps = binding.keeps;
      owns.forEach(function (path) {
        var next = stored.read(scratch, path);
        var had = stored.read(working, path) !== undefined;
        stored.edit(control, path, next);
        // Only a widget that removed its whole owned group (e.g. the timeline's props.dyn.motion) prunes.
        if (next === undefined && had) pruneEmptyDyn(control, path, false, keeps);
      });
      return;
    }
    if (binding.kind !== "scalar") return;
    var scalarRow = binding.row;
    var path = stored.path(binding.path, scalarRow);
    if (path === undefined) return;
    var scalarPaths = new Map([[binding.path, path]]);
    if (binding.valueMap) binding.valueMap.forEach(function (item) {
      if (item.path === undefined || scalarPaths.has(item.path)) return;
      var resolved = stored.path(item.path, scalarRow);
      if (resolved !== undefined) scalarPaths.set(item.path, resolved);
    });
    if (state.live && binding.lock) {
      var fields = binding.lock.fields;
      var locked = false;
      scalarPaths.forEach(function (resolved, template) {
        if (!state.touched.has("unlock:" + resolved) && (fields.includes(template) ||
            fields.includes(resolved) || fields.includes(resolved.slice(resolved.lastIndexOf(".") + 1)))) locked = true;
      });
      if (locked) return;
    }
    var value = readControl(id);
    if (value === undefined || value === null) return;
    // INT-M18 union: an array is WC-3's superseded siblings; a per-option record is WC-4's (handled below).
    if (binding.clears && Array.isArray(binding.clears) && !(binding.number && value === "")) {
      var supersedes = binding.clears as readonly string[];
      var kept = supersedes.map(function (clear) { return stored.read(working, clear); });
      // The Custom (kept) entry shows a superseded value; it is never written to this path.
      if (kept.some(function (item) { return item !== undefined && item === value; })) return;
      supersedes.forEach(function (clear, index) { if (kept[index] !== undefined) stored.edit(id, clear, undefined); });
    }
    if (binding.older) binding.older.forEach(function (item) {
      if (stored.read(working, item.path) !== undefined) stored.edit(id, item.path, undefined);
    });
    if (binding.olderColour && stored.read(working, binding.olderColour) !== undefined) stored.edit(id, binding.olderColour, undefined);
    if (binding.overruledBy) binding.overruledBy.forEach(function (field) {
      if (stored.read(working, field) !== undefined) stored.edit(id, field, undefined);
    });
    if (binding.presence) {
      if (value === false) stored.edit(id, path, undefined);
      else if (value === true && stored.read(working, path) === undefined) stored.edit(id, path, binding.presence.on);
      return;
    }
    // A missing text field or unchecked switch also has a displayed value.
    // Returning to that value preserves the originally absent (or null) field.
    if (binding.absentOption === undefined && !binding.valueMap && ((value === "" && !binding.storeEmpty) || value === false)) {
      var initial = stored.read(loaded, path);
      if (initial === undefined || initial === null) {
        stored.edit(id, path, initial);
        return;
      }
    }
    var destination = path;
    var picked = value;
    if (binding.owner === "frame" && value === "Follow the template") {
      // Null, not a missing field: the save must also remove a look the funnel stored for this setting, field or not.
      value = null;
    } else if ((value === binding.absentOption && !binding.storeDefault &&
      // An offer's stored default put back is its stored value again, not a change.
      !(binding.owner === "product-offer" && binding.valueMap && binding.valueMap.some(function (item) {
        return item.option === value && item.stored === stored.read(loaded, path!);
      }))) ||
      (value === "" && binding.number && !binding.valueMap)) {
      value = undefined;
    } else if (binding.valueMap && !(binding.colour === "theme-role" && typeof value === "string" && /^own_[0-9a-f]{6}$/i.test(value))) {
      var entry = binding.valueMap.find(function (item) { return item.option === value; });
      if (!entry || entry.stored === undefined) return;
      var mappedPath = scalarPaths.get(entry.path === undefined ? binding.path : entry.path);
      if (mappedPath === undefined) return;
      destination = mappedPath;
      value = entry.stored;
    } else if (binding.number) {
      if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return;
      value = Number(value) * (binding.number.scale ?? 1);
      if (!Number.isFinite(value)) return;
    }
    var candidates = Array.from(scalarPaths.values());
    var pruneEmpty = binding.pruneEmpty === true;
    candidates.forEach(function (candidate) {
      if (value !== undefined && (candidate === destination || destination.indexOf(candidate + ".") === 0)) return;
      var current = stored.read(working, candidate);
      if (current === undefined) return;
      // A path shared with more specific options can hold their parent object.
      // Clear its owned leaves and keep sibling settings and loaded containers.
      if (current !== null && typeof current === "object" && candidates.some(function (other) {
        return other.indexOf(candidate + ".") === 0;
      })) return;
      stored.edit(id, candidate, undefined);
      // X1 (M7): the default removed its value; a props.dyn object it left empty goes too.
      if (pruneEmpty) pruneEmptyDyn(id, candidate, true);
    });
    if (binding.clears && !Array.isArray(binding.clears) && typeof picked === "string" && Object.prototype.hasOwnProperty.call(binding.clears, picked)) {
      (binding.clears as Readonly<Record<string, readonly string[]>>)[picked]!.forEach(function (template) {
        var cleared = stored.path(template, scalarRow);
        if (cleared !== undefined && stored.read(working, cleared) !== undefined) stored.edit(id, cleared, undefined);
      });
    }
    if (value !== undefined && binding.parent) {
      ([] as { path: string; value: unknown }[]).concat(binding.parent).forEach(function (seed) {
        var parentPath = stored.path(seed.path, scalarRow);
        if (parentPath !== undefined && destination.indexOf(parentPath + ".") === 0 && stored.read(working, parentPath) === undefined) {
          stored.edit(id, parentPath, seed.value);
        }
      });
    }
    if (value !== undefined) stored.edit(id, destination, value);
  });

  // A choice that needs a second setting waits until that is there too, in whichever order they were edited.
  Object.keys(bindings).forEach(function (id) {
    var binding = bindings[id]!;
    if (binding.kind !== "scalar" || !binding.needs) return;
    var path = binding.path;
    var field = typeof fields !== "undefined" && fields ? fields[id] : undefined;
    var missing = binding.needs.find(function (need) {
      return (edited.has(path) || edited.has(need.path)) && stored.read(working, path) === need.stored &&
        !String(stored.read(working, need.path) ?? "").trim();
    });
    if (missing) throw field && typeof saveError === "function" ? saveError(field, id, missing.word) : new Error(missing.word);
    if (field && typeof collectedField === "function") collectedField(field);
  });

  // Apply only the net edits to the snapshot. A key cleared and then restored
  // keeps its original position even when another field changed in this save.
  var record = working;
  var paths: string[] = [];
  if (edited.size) {
    record = JSON.parse(snapshotText);
    edited.forEach(function (control, path) {
      var value = stored.read(working, path);
      var before = stored.read(state.snapshot, path);
      if (JSON.stringify(value) === JSON.stringify(before)) return;
      record = stored.update(record, loaded, path.split("."), 0, value, false);
      if (report) report(control, path, before, value);
      paths.push(path);
    });
  }
  return { record, changed: !isUnchanged(state, record), paths: paths.sort() };
}

export const collect: (state: BinderState, bindings: Bindings, readControl: ReadControl, runWidget: RunWidget) => Collected = collectEdits;

const labels = new Map<ControlId, string>();
function indexLabels(controls: readonly CatalogueControl[]): void {
  for (const control of controls) {
    labels.set(control.id, control.label);
    if (control.items) indexLabels(control.items);
  }
}
for (const entry of CATALOGUE) indexLabels(entry.controls);

export function pendingChanges(
  state: BinderState, bindings: Bindings, readControl: ReadControl, runWidget: RunWidget,
): PendingChange[] {
  if (!state.touched.size) return [];
  const writes = new Map<string, PendingChange>();
  const result = collectEdits(state, bindings, readControl, runWidget, (control, path, before, after) => {
    writes.set(path, { control, path, label: labels.get(control) ?? control, before: structuredClone(before), after });
  });
  return result.changed ? result.paths.map(path => writes.get(path)!) : [];
}

export function isUnchanged(state: BinderState, record: unknown): boolean {
  return JSON.stringify(record) === JSON.stringify(state.snapshot);
}

// CR-S8-4 (draw-api §10): a scalar binding's absentOption may also be { byDesign(design) }. Given the effective design
// of the place being edited, each byDesign is called with it and its label becomes the binding's absentOption, so
// collect and every reader keep a string. A string absentOption stays exactly as it is: with no byDesign binding the
// same record comes back.
export function bindingsForDesign(
  bindings: Readonly<Record<ControlId, DesignBinding>>, design: EffectiveDesign,
): Readonly<Record<ControlId, Binding>> {
  let resolved: Record<ControlId, Binding> | undefined;
  for (const id of Object.keys(bindings)) {
    const binding = bindings[id]!;
    if (binding.kind !== "scalar" || typeof binding.absentOption !== "object") continue;
    resolved ??= Object.assign(Object.create(null), bindings) as Record<ControlId, Binding>;
    resolved[id] = { ...binding, absentOption: binding.absentOption.byDesign(design) };
  }
  return resolved ?? bindings as Readonly<Record<ControlId, Binding>>;
}
