// S2-1.7 (CONTRACT §6 rule 2, §12 I5): the mapping-row universe. One row per control the looks mapping must cover:
//   (a) every Style / Animation leaf control of every part entry of the catalogue (1,472 at BASE);
//   (b) every theme-level look control: the tabs listed in THEME_TABS below (148 at BASE).
// Leaf = a control that is not a group (groups are walked into) and not a note. Each row carries today's binding, read
// from the exported bootstrap JSON (the merged spec bindings with catalogue defaults; mergedBindings is not exported).
//
//   npx tsx scripts/dyn-look/map-list.ts           → count per entry (and tab) and the total
//   npx tsx scripts/dyn-look/map-list.ts --json    → the blank mapping rows (interface row format), one per line
//
// Used by test/dyn-look-i5-parity.test.ts; the pinned ids are test/fixtures/dyn-look-map-list.json.
// The inspector modules sit on an import cycle; enter it through binder + engine (as engine users do).
import "../../src/admin/leadgen/inspector/binder";
import { inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import { CATALOGUE } from "../../src/admin/leadgen/inspector/catalogue.generated";
import type { Binding, CatalogueControl, ValueMapEntry } from "../../src/admin/leadgen/inspector/types";

/** Part entries: these tabs. */
export const PART_TABS: readonly string[] = ["Style", "Animation"];
/** Theme-level look screens: entry id → its look tabs ("all" = every tab of the entry). */
export const THEME_TABS: Readonly<Record<string, readonly string[] | "all">> = {
  "theme-fonts": "all",
  "theme-charts": "all",
  "part-defaults": "all",
  "theme-header": "all",
  "theme-progress": "all",
  "theme-frame": ["Background"],
  "theme-popups": "all",
  "screen-settings": ["Look"],
};

export interface UniverseRow {
  control: string;
  entry: string;
  tab: string;
  label: string;
  binding: Binding | null;
}

/** The interface mapping row (sessions/S2.md "mapping_row"), blank except control, entry and binding. */
export interface BlankMapRow {
  control: string;
  entry: string;
  binding: { owner: string; path: string; valueMap: readonly ValueMapEntry[] };
  kind: "";
  look_kind: "";
  role: "";
  look: string[];
  options: Record<string, never>;
  desktop: false;
  why: "";
  owner: "";
}

function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.t === "group" ? leaves(c.items ?? []) : c.t === "note" ? [] : [c]);
}

let bindingsMemo: Readonly<Record<string, Binding>> | undefined;
function bindings(): Readonly<Record<string, Binding>> {
  return bindingsMemo ??= (JSON.parse(inspectorBootstrapJson()) as { bindings: Record<string, Binding> }).bindings;
}

export function mapUniverse(): UniverseRow[] {
  const bound = bindings();
  const rows: UniverseRow[] = [];
  const add = (entry: string, tabs: readonly string[] | "all", controls: readonly CatalogueControl[]) => {
    const top = tabs === "all" ? controls : controls.filter(c => tabs.includes(c.tab));
    for (const c of leaves(top)) rows.push({ control: c.id, entry, tab: c.tab, label: c.label, binding: bound[c.id] ?? null });
  };
  for (const e of CATALOGUE) if (e.kind === "part") add(e.id, PART_TABS, e.controls);
  for (const [id, tabs] of Object.entries(THEME_TABS)) {
    const e = CATALOGUE.find(x => x.id === id);
    if (!e) throw new Error(`map-list: theme-level entry ${id} is not in the catalogue`);
    add(id, tabs, e.controls);
  }
  return rows;
}

export function blankRow(u: UniverseRow): BlankMapRow {
  const b = u.binding as (Binding & { owner?: string; path?: string; valueMap?: readonly ValueMapEntry[] }) | null;
  // types.ts: a widget or read-only binding with no owner edits the part.
  const owner = b?.owner ?? (b?.kind === "widget" || b?.kind === "readonly" ? "part" : "");
  return {
    control: u.control, entry: u.entry, binding: { owner, path: b?.path ?? "", valueMap: b?.valueMap ?? [] },
    kind: "", look_kind: "", role: "", look: [], options: {}, desktop: false, why: "", owner: "",
  };
}

if (process.argv[1] && /map-list\.ts$/.test(process.argv[1])) {
  const universe = mapUniverse();
  if (process.argv.includes("--json")) {
    process.stdout.write("[\n" + universe.map(u => JSON.stringify(blankRow(u))).join(",\n") + "\n]\n");
  } else {
    const counts = new Map<string, number>();
    for (const u of universe) {
      const key = u.entry in THEME_TABS && THEME_TABS[u.entry] !== "all" ? `${u.entry}/${u.tab}` : u.entry;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, n] of counts) console.log(`${key}\t${n}`);
    console.log(`total\t${universe.length}`);
  }
}
