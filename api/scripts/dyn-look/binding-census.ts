// SC14 (§6 rule 2). Inventory the inspector first. A proposed row can add a control to
// the audit, but fixing the row must never remove its original declaration from it.
import { isDeepStrictEqual } from "node:util";
import { mapBinding, mapUniverse, type BlankMapBinding, type UniverseRow } from "./map-list";
import { inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import type { Binding, WidgetBinding } from "../../src/admin/leadgen/inspector/types";
import { MAP_ROWS, type MapRow } from "../../src/public/leadgen/look/map/index";

type Bindings = Readonly<Record<string, Binding>>;
type Cover = { control: string; binding: WidgetBinding };

export interface CensusControl extends UniverseRow {
  /** Direct declaration only. A covered control still has binding null and no owner here. */
  declared: BlankMapBinding;
  covering: readonly Cover[];
  evidence: "direct" | "covered" | "action" | "readonly" | "missing" | "ambiguous";
  blocked: boolean;
  /** Absent if the proposed map has no unique row for this pair. */
  row?: MapRow;
}

export function inspectorBindings(): Bindings {
  return (JSON.parse(inspectorBootstrapJson()) as { bindings: Bindings }).bindings;
}

export const censusKey = ({ entry, control }: Pick<UniverseRow, "entry" | "control">) => `${entry} ${control}`;

// The bootstrap is keyed by full catalogue id. Some Style/Animation controls are
// covered from Content, so walking just the universe's bindings would lose them.
function coveringWidgets(bindings: Bindings) {
  const index = new Map<string, Cover[]>();
  for (const [control, binding] of Object.entries(bindings)) {
    if (binding.kind !== "widget") continue;
    for (const id of new Set(binding.covers)) {
      if (id === control) continue; // The widget's own row is direct.
      index.set(id, [...(index.get(id) ?? []), { control, binding }]);
    }
  }
  return index;
}

function evidenceOf(binding: Binding | null, covering: readonly Cover[]): CensusControl["evidence"] {
  if (covering.length) return covering.length === 1 && !binding ? "covered" : "ambiguous";
  if (binding?.kind === "action" || binding?.kind === "readonly") return binding.kind;
  return binding?.kind === "scalar" || binding?.kind === "widget" ? "direct" : "missing";
}

// Declaration check only. I5 owns the write-through and round-trip proof. Neither
// a path prefix nor another control's widget paths establish a leaf for this control.
const LOOK_OWNERS = new Set(["part", "section", "frame", "theme", "funnel-theme"]);
function storageProblem(row: MapRow, declared: BlankMapBinding): string | undefined {
  const b = row.binding;
  if (declared.kind !== "scalar" && declared.kind !== "widget") return "no direct writable declaration";
  if (!LOOK_OWNERS.has(b.owner) || b.owner !== declared.owner) return `unsupported owner "${b.owner}"`;
  const owned = (b.owns ?? []).filter(p => !b.valueMap.some(e => e.path === p));
  const homes = b.path ? [b.path] : owned;
  if (!homes.length && (!b.valueMap.length || b.valueMap.some(e => !e.path))) return "missing storage path";
  const exact = (path: string) => path === declared.path || declared.owns?.includes(path);
  for (const path of b.path ? [b.path, ...owned] : owned) {
    if (!path || path.split(".").includes("$row") || !exact(path)) return `undeclared path "${path}"`;
  }
  for (const option of b.valueMap) {
    for (const path of option.path === undefined ? homes : [option.path]) {
      const supported = declared.valueMap.length
        ? declared.valueMap.some(e => (e.path ?? declared.path) === path && isDeepStrictEqual(e.stored, option.stored))
        : exact(path);
      if (!path || path.split(".").includes("$row") || !supported) return `undeclared option path "${path}" for ${option.option}`;
    }
  }
}

/** Blocked ids are a separate input, independent of both the inspector and today's map. */
export function bindingCensus(blockedIds: readonly string[], rows: readonly MapRow[] = MAP_ROWS, bindings = inspectorBindings()) {
  const blocked = new Set(blockedIds);
  const covers = coveringWidgets(bindings);
  const proposed = new Map<string, MapRow[]>();
  for (const row of rows) {
    const key = censusKey(row);
    proposed.set(key, [...(proposed.get(key) ?? []), row]);
  }

  const controls = new Map<string, CensusControl>();
  const original: CensusControl[] = [], discovered: CensusControl[] = [];
  const unclassified: CensusControl[] = [], mapped: CensusControl[] = [];
  const problems: string[] = [], storageFailures: string[] = [];
  for (const u of mapUniverse()) {
    const key = censusKey(u);
    if (controls.has(key)) {
      problems.push(`duplicate catalogue control: ${key}`);
      continue;
    }
    const matches = proposed.get(key) ?? [];
    const row = matches.length === 1 ? matches[0] : undefined;
    const covering = covers.get(u.control) ?? [];
    const declared = mapBinding(u.binding);
    const evidence = evidenceOf(u.binding, covering);
    const item = { ...u, declared, covering, evidence, blocked: blocked.has(u.control), row };
    controls.set(key, item);
    if (!declared.path || !declared.owner || item.blocked) original.push(item);
    else if (matches.some(r => !r.binding.path || !r.binding.owner)) discovered.push(item);

    if (!row) problems.push(`${matches.length ? "duplicate" : "missing"} row: ${key}`);
    if (evidence === "missing") problems.push(`missing inspector binding: ${key}`);
    if (evidence === "ambiguous") problems.push(`ambiguous covering widgets: ${key} (${covering.map(c => c.control).join(", ")})`);
    if (!row || evidence === "missing" || evidence === "ambiguous") continue;
    if ((row.binding.kind === "widget" || declared.kind === "widget") && row.binding.path !== "") {
      problems.push(`widget with a primary path: ${key}`);
      continue;
    }
    if (!row.kind || (row.kind === "look" ? !row.role || !row.look_kind || !row.look.length : !row.why.trim())) {
      unclassified.push(item);
      continue;
    }
    const failure = row.kind === "look" && storageProblem(row, declared);
    if (failure) storageFailures.push(`${key}: ${failure}`);
    else mapped.push(item);
  }
  for (const key of proposed.keys()) if (!controls.has(key)) problems.push(`unknown row: ${key}`);
  return { controls, original, discovered, members: [...original, ...discovered], problems, unclassified, storageFailures, mapped };
}
