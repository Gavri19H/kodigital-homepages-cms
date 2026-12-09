import { LEADGEN_THEME_ROLES, REQUIRED_FIELDS, validateSectionContent } from "../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG, type ComponentType } from "../../../public/leadgen/components/registry";
import { ensureDynamicRegistered } from "../../../public/leadgen/dynamic";
import type { KeyDef } from "../../../public/leadgen/dynamic/keys";
import { defaultVisualProps, type VisualKind } from "../../../public/leadgen/dynamic/l6/visual-model";
import { dynComponents, dynOptionGroups } from "../../../public/leadgen/dynamic/registry";
import { MEDIA_PENDING_REF } from "../../../public/view-models/media-url";
import { dynLibraryTiles } from "../dynamic/slots";
import { collect, isUnchanged, load, touch } from "./binder";
import { entryForNode } from "./engine";
import { TYPE_MAPS } from "./spec";
import { PENDING_CONTROLS } from "./spec/pending";
import type {
  Binding, CatalogueControl, CatalogueEntry, ControlId, ExecLane, InspectorWidgetDef, ScalarBinding, SpecFile,
} from "./types";

export interface ConformanceProblem {
  check: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  lane: ExecLane | null;
  entry: string | null;
  control: ControlId | null;
  message: string;
}

export interface ConformanceInput {
  catalogue: readonly CatalogueEntry[];
  specs: readonly SpecFile[];
  keys: readonly KeyDef[];
  widgets: readonly InspectorWidgetDef[];
  liveSections: readonly unknown[];
}

type Report = (check: ConformanceProblem["check"], lane: ExecLane | null, entry: string | null,
  control: ControlId | null, message: string) => void;
type Fields = Record<string, unknown>;
type Part = Fields & { type: string; props?: Fields };
type Sample = { node: Part; content: Fields; nodePath: string };
type LivePart = Sample & { entry: string | null; location: string };

function isObject(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readPath(record: unknown, path: string): unknown {
  for (const key of path.split(".")) {
    if (record === null || typeof record !== "object" || !Object.hasOwn(record, key)) return undefined;
    record = (record as Fields)[key];
  }
  return record;
}

// Compute the expected JSON independently of the binder, including siblings and key order.
function withValue<T extends Fields>(record: T, path: string, value: unknown): T {
  const copy = structuredClone(record);
  let parent: Fields = copy;
  const keys = path.split(".");
  const last = keys.pop()!;
  for (const key of keys) {
    let child = Object.hasOwn(parent, key) ? parent[key] : undefined;
    if (child === null || typeof child !== "object") {
      if (value === undefined) return copy;
      child = {};
      Object.defineProperty(parent, key, { value: child, enumerable: true, configurable: true, writable: true });
    }
    parent = child as Fields;
  }
  if (value === undefined) delete parent[last];
  else Object.defineProperty(parent, last, { value, enumerable: true, configurable: true, writable: true });
  return copy;
}

function readLiveParts(rows: readonly unknown[], report: Report): LivePart[] {
  const parts: LivePart[] = [];
  function visit(content: Fields, listPath: string, location: string): void {
    const nodes = readPath(content, listPath);
    if (!Array.isArray(nodes)) {
      report(7, null, null, null, `${location} must be a component array.`);
      return;
    }
    nodes.forEach((node: unknown, index) => {
      const at = `${location}[${index}]`;
      const nodePath = `${listPath}.${index}`;
      if (!isObject(node) || typeof node.type !== "string") {
        report(7, null, null, null, `${at} has no component type.`);
        return;
      }
      try {
        const part = node as Part;
        parts.push({ node: part, content, nodePath, entry: entryForNode(part), location: at });
      } catch (error) {
        report(7, null, null, null, `${at} could not resolve its entry. ${error}`);
      }
      if (node.children !== undefined) visit(content, nodePath + ".children", at + ".children");
    });
  }
  rows.forEach((row, index) => {
    const rowId = isObject(row) ? row.id : null;
    const location = `Section ${typeof rowId === "number" || typeof rowId === "string" ? rowId : index}`;
    if (!isObject(row) || typeof row.content_json !== "string") {
      report(7, null, null, null, `${location} has no content_json string.`);
      return;
    }
    try {
      const content: unknown = JSON.parse(row.content_json);
      if (isObject(content)) visit(content, "components", location + " components");
      else report(7, null, null, null, `${location} has no section content object.`);
    } catch (error) {
      report(7, null, null, null, `${location} could not read content_json. ${error}`);
    }
  });
  return parts;
}

function* walkControls(controls: readonly CatalogueControl[]): Generator<CatalogueControl> {
  for (const control of controls) {
    yield control;
    if (control.items) yield* walkControls(control.items);
  }
}

function recordMatches(key: KeyDef, binding: ScalarBinding, entry: string, id: ControlId): boolean {
  if (key.record === binding.owner) return true;
  if (binding.owner !== "part" || !key.record.startsWith("part-type:")) return false;
  const type = key.record.slice("part-type:".length);
  if (binding.forTypes) return binding.forTypes.length > 0 && binding.forTypes.every(t => t === type);
  return key.backs.includes(id) || samplesForEntry(entry, [type]).length > 0;
}

// Values in the record are distinct from the operator's input (mapped labels and scaled numbers).
function selections(binding: ScalarBinding, control: CatalogueControl): { input: unknown; stored: unknown }[] {
  if (binding.valueMap) {
    return binding.valueMap.filter(item => item.option !== binding.absentOption)
      .map(item => ({ input: item.option, stored: item.stored }));
  }
  if (binding.colour) return LEADGEN_THEME_ROLES.map(role => ({ input: role, stored: role }));
  const seed = typeof binding.seed === "object" ? binding.seed.value : control.drawn;
  let inputs: unknown[];
  if (binding.number || control.t === "num") {
    const { min = -Infinity, max = Infinity, step = 1, scale = 1 } = binding.number ?? {};
    const start = Math.max(min, Math.min(max, typeof seed === "number" ? seed : 1));
    return [start, start + step, start - step].filter(n => n >= min && n <= max)
      .map(input => ({ input, stored: input * scale }));
  }
  if (control.t === "toggle") inputs = [true, false];
  else inputs = [seed, "Conformance", "Edited"];
  return inputs.filter(input => input != null && input !== binding.absentOption)
    .map(input => ({ input, stored: input }));
}

// For types absent from the copy, start with the fields used by the Studio's makeNode.
// The section validator still decides acceptance.
function sampleForType(type: string, mapKey: string): Sample {
  let node: Part = { type, question_id: "conformance" };
  if (Object.hasOwn(REQUIRED_FIELDS, type)) {
    const required = REQUIRED_FIELDS[type as ComponentType];
    if (required.internalField) node.internal_field = "field_conformance";
    if (required.choices) {
      node.choices = [1, 2].map(n => ({
        label: `Option ${n}`, value: `option_${n}`, analytics_id: `option_${n}`,
        ...(required.choiceIcon ? { icon: "★" } : {}),
        ...(required.choiceImage ? { imageMediaId: MEDIA_PENDING_REF, image_alt: `Option ${n}` } : {}),
      }));
    }
    const props: Fields = {};
    for (const key of required.textProps ?? []) props[key] = key === "logoMediaId" ? MEDIA_PENDING_REF : "Conformance";
    for (const key of required.numericProps ?? []) props[key] = key === "max" ? 100 : 0;
    if (Object.keys(props).length) node.props = props;
  }
  // Type:kind is the stored props.kind discriminator. Keep the entire equality value, including any '='.
  const suffix = mapKey.slice(type.length + 1);
  const predicate = mapKey.startsWith(type + ":") ? "props.kind=" + suffix : suffix;
  const equals = predicate.indexOf("=");
  const path = predicate.slice(0, equals < 0 ? undefined : equals);
  const value = equals < 0 ? true : predicate.slice(equals + 1);
  if (type === "Visual") {
    const kind = path === "props.kind" && typeof value === "string" ? value : "line";
    node.props = defaultVisualProps(kind as VisualKind);
  } else if (type === "BigNumber") {
    ensureDynamicRegistered();
    node.props = dynLibraryTiles().find(tile => tile.defaultType === type)?.defaultProps;
  }
  if (path) {
    const stored = readPath(node, path);
    if (value === true) {
      if (stored == null || stored === false) node = withValue(node, path, true);
    } else if (stored === undefined || String(stored) !== value) {
      // Equality compares String(stored), but the component validator still expects its stored type.
      let replacement: string | number | boolean = value;
      if (typeof stored === "number") {
        const number = Number(value);
        if (Number.isFinite(number) && String(number) === value) replacement = number;
      } else if (typeof stored === "boolean" && (value === "true" || value === "false")) {
        replacement = value === "true";
      }
      node = withValue(node, path, replacement);
    }
  }
  return { node, content: { components: [node] }, nodePath: "components.0" };
}

function samplesForEntry(entry: string, types: readonly string[], allowUnmapped = false): Sample[] {
  const typeMap: Record<string, string> = Object.assign(Object.create(null), ...TYPE_MAPS);
  const entryKeys = Object.keys(typeMap).filter(key => typeMap[key] === entry);
  const samples: Sample[] = [];
  for (const type of types) {
    const keys = entryKeys.filter(key => key === type || key.startsWith(type + ":") || key.startsWith(type + "?"));
    if (!keys.length && !allowUnmapped && entryForNode({ type }) !== entry) continue;
    for (const key of keys.length ? keys : [type]) {
      const sample = sampleForType(type, key);
      // An explicit forTypes also serves views with no type-map key, even if the primary panel owns this type's route.
      if ((allowUnmapped && !keys.length) || entryForNode(sample.node) === entry) samples.push(sample);
    }
  }
  return samples;
}

function checkExisting(binding: ScalarBinding, control: CatalogueControl, entry: string,
  parts: readonly LivePart[]): string | undefined {
  ensureDynamicRegistered();
  const groupKey = binding.path.startsWith("props.dyn.") ? binding.path.split(".")[2] : undefined;
  const group = groupKey === undefined ? undefined : dynOptionGroups().find(def => def.key === groupKey);
  if (groupKey !== undefined && !group) return `Unknown option group "${groupKey}" for ${binding.path}.`;

  const samples: Sample[] = parts.filter(({ entry: resolved, node }) =>
    (resolved === entry || (resolved === null && binding.forTypes !== undefined)) &&
    (!binding.forTypes || binding.forTypes.includes(node.type)));
  if (!samples.length) {
    const types = binding.forTypes ?? [...Object.keys(COMPONENT_CATALOG), ...dynComponents().map(def => def.type)];
    samples.push(...samplesForEntry(entry, types, binding.forTypes !== undefined));
  }
  if (!samples.length) return `No component type to validate ${binding.path} for ${entry}.`;

  function rejection(sample: Sample, value: unknown): string | undefined {
    const node = withValue(sample.node, binding.path, value);
    if (group && group.forTypes !== "*" && !group.forTypes.includes(node.type)) {
      return `${group.key} is unavailable on ${node.type}`;
    }
    const issues = group
      ? group.validate(readPath(node, "props.dyn." + group.key), node)
      : validateSectionContent(withValue(sample.content, sample.nodePath, node)).errors;
    return issues[0] && `${issues[0].code} at ${issues[0].path} on ${node.type}`;
  }
  const choices = selections(binding, control);
  // A binding that only clears a field still needs evidence that its stored path is accepted.
  const values = binding.valueMap && choices.length ? choices.map(choice => choice.stored) : [choices[0]?.stored];
  for (const selected of values) {
    let reason: string | undefined;
    const accepted = samples.some(sample => {
      const stored = readPath(sample.node, binding.path);
      const value = binding.valueMap && choices.length ? selected : stored ?? selected;
      reason = value === undefined ? "no stored value to validate" : rejection(sample, value);
      return reason === undefined;
    });
    if (!accepted) return `Validator refused ${binding.path} (${reason}).`;
  }
}

function checkOptions(binding: ScalarBinding, control: CatalogueControl, issue: (message: string) => void): void {
  const labels = new Set(control.options?.map(option => option.label));
  const mapped = new Set(binding.valueMap?.map(item => item.option));
  for (const option of mapped) {
    if (!labels.has(option)) issue(`Mapped option "${option}" is absent from the catalogue.`);
  }
  if (control.options && binding.absentOption !== undefined && !labels.has(binding.absentOption)) {
    issue(`Absent option "${binding.absentOption}" is absent from the catalogue.`);
  }
  for (const label of labels) {
    if (label !== binding.absentOption && !mapped.has(label)) issue(`Catalogue option "${label}" has no stored mapping.`);
  }
}

function unexpectedControl(id: string): never {
  throw new Error(`Unexpected binder callback for ${id}.`);
}

function checkLivePart(part: LivePart, lane: ExecLane, controls: ReadonlyMap<ControlId, CatalogueControl>,
  entryBindings: Record<ControlId, Binding>, report: Report): void {
  const applicable = Object.entries(entryBindings).filter(([, b]) =>
    b.kind !== "scalar" || (b.owner === "part" && (!b.forTypes || b.forTypes.includes(part.node.type))));
  if (!applicable.length) return;
  const bindings = Object.fromEntries(applicable);
  const issue = (id: string, message: string) => report(7, lane, part.entry, id, `${part.location} — ${message}`);
  const original = JSON.stringify(part.node);
  try {
    const state = load(part.node, { live: true });
    const result = collect(state, bindings, unexpectedControl, unexpectedControl);
    if (result.changed !== false || result.paths.length || !isUnchanged(state, result.record) ||
        JSON.stringify(result.record) !== original) {
      // Attribute an untouched change (including an unmatched stored value) to its actual binding.
      const affected = applicable.filter(([, b]) => {
        const paths = b.kind === "scalar" ? [b.path] : b.kind === "widget" ? b.owns : [];
        return paths.some(path => JSON.stringify(readPath(result.record, path)) !== JSON.stringify(readPath(part.node, path)));
      });
      for (const [id] of affected.length ? affected : applicable) issue(id, "Untouched collect did not preserve the original JSON and change state.");
    }
  } catch (error) {
    for (const [id] of applicable) issue(id, `Untouched collect failed. ${error}`);
  }

  for (const [id, binding] of applicable) {
    if (binding.kind !== "scalar") continue;
    const path = binding.path;
    const probe = (before: Part, input: unknown, stored: unknown): void => {
      const expected = JSON.stringify(withValue(before, path, stored));
      const state = load(before, { live: true });
      touch(state, id);
      if (binding.lock) touch(state, "unlock:" + path);
      const result = collect(state, bindings, key => key === id ? input : unexpectedControl(key), unexpectedControl);
      if (result.changed !== true || result.paths.length !== 1 || result.paths[0] !== path ||
          JSON.stringify(result.record) !== expected) {
        issue(id, `Selecting "${input}" must ${stored === undefined ? "remove" : "change"} only ${path}.`);
      }
    };
    try {
      const old = readPath(part.node, path);
      const choices = selections(binding, controls.get(id)!);
      const choice = choices.find(item => JSON.stringify(item.stored) !== JSON.stringify(old)) ?? choices[0];
      if (choice) {
        if (choice.stored === undefined) issue(id, `Selecting "${choice.input}" supplies no value for ${path}.`);
        else {
          // If the only selectable value is already stored, exercise it from an absent field on a copy.
          const before = JSON.stringify(choice.stored) === JSON.stringify(old) ? withValue(part.node, path, undefined) : part.node;
          probe(before, choice.input, choice.stored);
        }
      }
      if (binding.absentOption !== undefined) {
        const before = old === undefined ? withValue(part.node, path, choice?.stored ?? "Custom (kept)") : part.node;
        probe(before, binding.absentOption, undefined);
      }
    } catch (error) {
      issue(id, `Could not exercise ${path}. ${error}`);
    }
  }
}

export function checkConformance(input: ConformanceInput): ConformanceProblem[] {
  const problems: ConformanceProblem[] = [];
  const report: Report = (check, lane, entry, control, message) => problems.push({ check, lane, entry, control, message });
  const entries = new Set(input.catalogue.map(entry => entry.id));
  const controls = new Map<ControlId, CatalogueControl>();
  const entryOf = new Map<ControlId, string>();
  for (const entry of input.catalogue) {
    for (const control of walkControls(entry.controls)) {
      controls.set(control.id, control);
      entryOf.set(control.id, entry.id);
    }
  }
  const owners = new Map<string, ExecLane[]>();
  for (const spec of input.specs) {
    for (const entry of spec.entries) {
      owners.set(entry, [...(owners.get(entry) ?? []), spec.lane]);
      if (!entries.has(entry)) report(3, spec.lane, entry, null, "Spec declares an entry absent from the catalogue.");
    }
  }
  for (const entry of entries) {
    const lanes = owners.get(entry) ?? [];
    if (!lanes.length) report(3, null, entry, null, "No spec declares this entry.");
    if (lanes.length > 1) {
      for (const lane of new Set(lanes)) report(3, lane, entry, null, `Entry declared more than once (lanes ${lanes.join(", ")}).`);
    }
  }

  const keys = new Map(input.keys.map(key => [key.id, key]));
  const widgets = new Set(input.widgets.map(widget => widget.id));
  const claims = new Map<ControlId, number>();
  const bound = new Set<ControlId>();
  const pendingWithoutReason = new Set<ControlId>();
  const parts = readLiveParts(input.liveSections, report);
  for (const spec of input.specs) {
    function claim(id: ControlId): void {
      const entry = entryOf.get(id);
      claims.set(id, (claims.get(id) ?? 0) + 1);
      if (entry === undefined) {
        const prefix = id.split("/")[0]!;
        report(2, spec.lane, entries.has(prefix) ? prefix : null, id, "Spec names a control absent from the catalogue.");
      } else if (!spec.entries.includes(entry)) {
        const lanes = owners.get(entry);
        report(3, spec.lane, entry, id, lanes
          ? `This spec claims a control from another spec (owner lane ${lanes.join(", ")}).`
          : "This spec claims a control whose entry has no owner.");
      }
    }
    for (const id of spec.pending) {
      claim(id);
      const reason = spec.pendingReasons?.[id] ?? PENDING_CONTROLS[id];
      if (typeof reason !== "string" || !reason.trim()) pendingWithoutReason.add(id);
    }
    const byEntry = new Map<string, Record<ControlId, Binding>>();
    for (const [id, binding] of Object.entries(spec.bindings)) {
      claim(id);
      bound.add(id);
      const entry = entryOf.get(id);
      if (binding.kind === "widget") {
        if (!widgets.has(binding.widget)) report(6, spec.lane, entry ?? null, id, `Unknown widget "${binding.widget}".`);
        for (const covered of new Set(binding.covers)) {
          bound.add(covered);
          if (covered !== id) claim(covered);
          if (!entry || entryOf.get(covered) !== entry) {
            report(6, spec.lane, entry ?? null, covered, `Widget at ${id} covers a control outside its entry.`);
          }
        }
      }
      if (entry === undefined) continue;
      const bindings = byEntry.get(entry) ?? Object.create(null) as Record<ControlId, Binding>;
      bindings[id] = binding;
      byEntry.set(entry, bindings);
      if (binding.kind !== "scalar") continue;
      const control = controls.get(id)!;
      try {
        const existing = binding.key.startsWith("existing:");
        const key = keys.get(binding.key);
        const child = key !== undefined && binding.path.startsWith(key.path + ".");
        if (!existing && (!key || (!child && key.path !== binding.path) || !recordMatches(key, binding, entry, id))) {
          report(4, spec.lane, entry, id, `Key "${binding.key}" does not match ${binding.owner} at ${binding.path}.`);
        } else if (existing || child) {
          const probe = child && key.record.startsWith("part-type:") && !binding.forTypes
            ? { ...binding, forTypes: [key.record.slice("part-type:".length)] } : binding;
          const problem = checkExisting(probe, control, entry, parts);
          if (problem) report(4, spec.lane, entry, id, problem);
        }
      } catch (error) {
        report(4, spec.lane, entry, id, `Could not validate ${binding.path}. ${error}`);
      }
      checkOptions(binding, control, message => report(5, spec.lane, entry, id, message));
    }
    for (const part of parts) {
      const bindings = part.entry === null ? undefined : byEntry.get(part.entry);
      if (bindings) checkLivePart(part, spec.lane, controls, bindings, report);
    }
  }
  for (const spec of input.specs) {
    for (const id of Object.keys(spec.pendingReasons ?? {})) {
      if (bound.has(id) || !spec.pending.includes(id)) {
        report(1, spec.lane, entryOf.get(id) ?? null, id, bound.has(id)
          ? "A bound control has a local pending reason."
          : "A local pending reason names a control outside this spec's pending list.");
      }
    }
  }
  for (const [id, control] of controls) {
    if (control.t === "note" || control.t === "group") continue;
    const count = claims.get(id) ?? 0;
    if (count === 1 && !pendingWithoutReason.has(id)) continue;
    const entry = entryOf.get(id)!;
    for (const lane of new Set(owners.get(entry) ?? [null])) {
      report(1, lane, entry, id, count === 1
        ? "Pending control needs a nonblank reason in pendingReasons or PENDING_CONTROLS."
        : `Expected one binding or pending slot, found ${count}.`);
    }
  }
  return problems;
}

export function formatProblems(problems: readonly ConformanceProblem[]): string {
  const groups = new Map<string, string[]>();
  for (const { lane, entry, control, check, message } of problems) {
    const name = lane ?? "unassigned";
    const lines = groups.get(name) ?? [];
    lines.push(`  [${check}] ${control ?? entry ?? "Live sections"} — ${message}`);
    groups.set(name, lines);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
    .map(([lane, lines]) => [`Lane ${lane}`, ...lines].join("\n")).join("\n");
}
