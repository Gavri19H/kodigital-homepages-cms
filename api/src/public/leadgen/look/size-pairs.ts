import { MAP_ROWS, type MapRow } from "./map/index";
import { sameSize } from "./project";

type Index = ReadonlyMap<MapRow, readonly MapRow[]>;
export interface SizePairs {
  byName: Index;
  byExact: Index;
}

const scalar = (row: MapRow) => row.binding?.owner === "part" && row.binding.kind === "scalar";
const key = (row: MapRow) => row.entry + " " + row.role;

// Narrow the candidates by entry and role. Only sameSize decides which fields go together.
function numbers(rows: readonly MapRow[]) {
  const groups = new Map<string, MapRow[]>();
  for (const row of rows) if (scalar(row) && !row.binding.valueMap?.length) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return (name: MapRow) => (groups.get(key(name)) ?? []).filter(exact => sameSize(name, exact));
}

function index(rows: readonly MapRow[], matches: (name: MapRow) => readonly MapRow[]): SizePairs {
  const byName = new Map<MapRow, readonly MapRow[]>(), byExact = new Map<MapRow, MapRow[]>();
  for (const name of rows) {
    if (!scalar(name) || !name.binding.valueMap?.length) continue;
    const fields = matches(name);
    if (!fields.length) continue;
    byName.set(name, fields);
    for (const field of fields) {
      const names = byExact.get(field);
      if (names) names.push(name);
      else byExact.set(field, [name]);
    }
  }
  return { byName, byExact };
}

// Only the shipped map is static. Never retain a caller's rows or a plan.
const shipped = new Set(MAP_ROWS);
const candidates = numbers(MAP_ROWS);
const catalogue = index(MAP_ROWS, candidates);

export function exactSizes(name: MapRow): readonly MapRow[] {
  return shipped.has(name) ? catalogue.byName.get(name) ?? [] : candidates(name);
}

export function sizePairsFor(rows: readonly MapRow[]): SizePairs {
  if (rows === MAP_ROWS) return catalogue;
  const part = rows.filter(scalar);
  // Generated maps and rows resolved to another role must be read as supplied.
  if (part.some(row => !shipped.has(row))) return index(part, numbers(part));
  // A caller can pass a subset in a different order. Keep both loops in that order.
  const positions = new Map(part.map((row, i) => [row, i]));
  return index(part, name => exactSizes(name).filter(field => positions.has(field))
    .sort((a, b) => positions.get(a)! - positions.get(b)!));
}
