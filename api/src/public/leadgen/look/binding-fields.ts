// CR-S2-35. The catalogue, reader and editor share the same destinations, even without a stored record.
import type { MapBinding, MapRow } from "./map/index";
import { validateLook, type LookKey, type LookScope, type LookValue, type RoleId } from "./shape";

/** The stored key of a primary value, option or companion. */
export function rowLookKey(row: MapRow, key: LookKey): LookKey {
  return row.desktop && !key.endsWith("@desktop") ? key + "@desktop" : key;
}

export function primaryPath(b: MapBinding, record?: unknown): string {
  const type = b.owner === "part" && record && typeof record === "object" && !Array.isArray(record)
    && "type" in record && typeof record.type === "string" ? record.type : "";
  return (type && b.typePaths && Object.hasOwn(b.typePaths, type) && b.typePaths[type]) || b.path;
}

/** M03's two leaves describe one sibling relationship. Ordinary X64 widgets still read their own paths. */
export function isRowMembership(b: MapBinding): boolean {
  return b?.kind === "action" && b.owner === "part" && b.path === "" && b.owns?.length === 2
    && b.owns.includes("layout.row") && b.owns.includes("layout.mobile");
}

/** X64 constants are qualified and validated on their own role. */
export function companionTargets(row: MapRow, level: LookScope = "part"): { role: RoleId; key: LookKey; value: LookValue }[] {
  const targets = [];
  for (const [name, value] of Object.entries(row.companions ?? {})) {
    const colon = name.indexOf(":");
    const role = colon < 0 ? row.role : name.slice(0, colon);
    const key = rowLookKey(row, name.slice(colon + 1));
    if (!validateLook({ [role]: { [key]: value } }, level).length) targets.push({ role, key, value });
  }
  return targets;
}

type Field = NonNullable<MapBinding["fields"]>[number];

/** Explicit fields grouped by resolved leaf. A type override replaces only the primary path.
 *  An option stored separately requires its exact value, even when owns also names that path. */
export function bindingFields(row: MapRow, record?: unknown) {
  const b = row.binding;
  if (!b?.fields) return [];
  const home = primaryPath(b, record);
  const sources = new Map<string, Field[]>();
  for (const field of b.fields) {
    const path = field.path === b.path ? home : field.path;
    if (!field.path || path.split(".").includes("$row") || (field.path !== b.path && !b.owns?.includes(path)
      && !b.valueMap.some(e => e.path === path))) continue;
    const fields = sources.get(path) ?? [];
    fields.push({ ...field, path, key: rowLookKey(row, field.key) });
    sources.set(path, fields);
  }
  return Array.from(sources, ([path, fields]) => {
    const choices = b.valueMap.filter(e => (e.path ?? (home || path)) === path);
    // Explicit options already use look units. Only direct values need the projector's unit conversion.
    function values(stored: unknown, direct: (key: LookKey) => unknown) {
      if (stored == null || (choices.length && !choices.some(e => JSON.stringify(e.stored) === JSON.stringify(stored)))) return;
      const option = typeof stored === "string" ? stored : JSON.stringify(stored);
      return fields.flatMap(({ role, key, options }) => {
        if (options && !Object.hasOwn(options, option)) return [];
        return [{ role, key, value: options ? options[option] : direct(key) }];
      });
    }
    return { path, fields, values };
  });
}

export function rowDestinations(row: MapRow): { role: RoleId; key: LookKey }[] {
  const primary = row.binding?.fields ? bindingFields(row).flatMap(s => s.fields)
    : [...row.look, ...Object.values(row.options).flatMap(o => Object.keys(o))]
      .map(key => ({ role: row.role, key: rowLookKey(row, key) }));
  return [...primary, ...companionTargets(row)];
}
