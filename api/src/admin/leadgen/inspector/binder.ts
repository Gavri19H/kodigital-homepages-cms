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
import { CATALOGUE } from "./catalogue.generated";
import type { BinderState, Binding, CatalogueControl, ControlId, WidgetId } from "./types";

export interface PendingChange {
  control: ControlId;
  path: string;
  label: string;
  before: unknown;
  after: unknown;
}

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
  report: ReportWrite | undefined = undefined,
  loaded: unknown = state.snapshot,
): Collected {
  var snapshotText = JSON.stringify(state.snapshot);
  var working: unknown = JSON.parse(snapshotText);
  if (!state.touched.size) return { record: working, changed: false, paths: [] };
  var edited = new Map<string, ControlId>();
  var created = new WeakSet<object>();
  // The Studio embeds collect by source, so its path operations live here.
  var stored = {
    path(path: string, row?: number): string | undefined {
      // Literal bindings also run in Studio callers that embed collect alone.
      return path.indexOf("$row") === -1 ? path : resolveRowPath(working, path, row);
    },
    field(parent: unknown, key: string): unknown {
      if (parent === null || typeof parent !== "object" || !Object.prototype.hasOwnProperty.call(parent, key)) {
        return undefined;
      }
      return (parent as Record<string, unknown>)[key];
    },
    read(root: unknown, path: string): unknown {
      var keys = path.split(".");
      for (var i = 0; i < keys.length; i++) root = stored.field(root, keys[i]!);
      return root;
    },
    update(current: unknown, original: unknown, keys: string[], depth: number, value: unknown, objectKey: boolean): unknown {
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
    edit(control: ControlId, path: string, value: unknown): void {
      if (JSON.stringify(stored.read(working, path)) === JSON.stringify(value)) return;
      var copy = value === undefined ? undefined : JSON.parse(JSON.stringify(value));
      working = stored.update(working, loaded, path.split("."), 0, copy, false);
      edited.set(path, control);
    },
  };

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
      owns.forEach(function (path) { stored.edit(control, path, stored.read(scratch, path)); });
      return;
    }
    if (binding.kind !== "scalar") return;
    var path = stored.path(binding.path, binding.row);
    if (path === undefined) return;
    if (state.live && binding.lock && !state.touched.has("unlock:" + path)) {
      var fields = binding.lock.fields;
      if (fields.includes(binding.path) || fields.includes(path) || fields.includes(path.slice(path.lastIndexOf(".") + 1))) return;
    }
    var value = readControl(id);
    if (value === undefined || value === null) return;
    if (value === binding.absentOption) {
      stored.edit(id, path, undefined);
      return;
    }
    // A missing text field or unchecked switch also has a displayed value.
    // Returning to that value preserves the originally absent (or null) field.
    if (binding.absentOption === undefined && !binding.valueMap && (value === "" || value === false)) {
      var initial = stored.read(loaded, path);
      if (initial === undefined || initial === null) {
        stored.edit(id, path, initial);
        return;
      }
    }
    if (binding.valueMap) {
      var entry = binding.valueMap.find(function (item) { return item.option === value; });
      if (!entry || entry.stored === undefined) return;
      value = entry.stored;
    } else if (binding.number) {
      if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return;
      value = Number(value) * (binding.number.scale ?? 1);
      if (!Number.isFinite(value)) return;
    }
    stored.edit(id, path, value);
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
