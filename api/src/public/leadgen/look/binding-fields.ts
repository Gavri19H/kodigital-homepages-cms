// CR-S2-35. The catalogue, reader and editor share the same destinations, even without a stored record.
import type { MapBinding, MapRow } from "./map/index";
import { LOOK_SHAPE, indexedLookOffered, validateLook, type LookKey, type LookScope, type LookValue, type RoleId } from "./shape";

/** One path lies strictly inside the other: size.width and size.width.custom_px, never size.width and size.widths. */
export const nestedPaths = (a: string, b: string): boolean => a.startsWith(b + ".") || b.startsWith(a + ".");

/** The stored key of a primary value, option or companion. */
export function rowLookKey(row: MapRow, key: LookKey): LookKey {
  return row.desktop && !key.endsWith("@desktop") ? key + "@desktop" : key;
}

export function primaryPath(b: MapBinding, record?: unknown): string {
  const type = b.owner === "part" && record && typeof record === "object" && !Array.isArray(record)
    && "type" in record && typeof record.type === "string" ? record.type : "";
  return (type && b.typePaths && Object.hasOwn(b.typePaths, type) && b.typePaths[type]) || b.path;
}

export function isPartSpacing(row: MapRow): boolean {
  return row.binding?.owner === "part" && row.binding.path === "props.dyn.spacing.space_above_below"
    && row.look_kind === "preset" && !row.desktop;
}

/** M03's two leaves describe one sibling relationship. Ordinary X64 widgets still read their own paths. */
export function isRowMembership(b: MapBinding): boolean {
  return b?.kind === "action" && b.owner === "part" && b.path === "" && b.owns?.length === 2
    && b.owns.includes("layout.row") && b.owns.includes("layout.mobile");
}

export const ROW = "place.row";
export const MAX_MEMBERS: typeof import("../components/content-schema").LEADGEN_MAX_ROW_MEMBERS = 3;
type Member = Record<string, unknown> & {
  type?: unknown;
  props?: unknown;
  layout?: { row?: string; mobile?: string };
  look?: { slot?: Record<string, unknown> };
};
export function siblingsAt(content: unknown, path: readonly number[]): Member[] {
  let list = (content as { components?: Member[] })?.components;
  for (const index of path.slice(0, -1)) list = list?.[index]?.children as Member[] | undefined;
  return Array.isArray(list) ? list : [];
}

/** Studio edits the shared id while leaving the opened slot values in place. Only stored runs read both. */
export function placementRun(list: Member[], index: number, editor = false) {
  const choice = (i: number) => !editor && list[i]?.look?.slot?.[ROW];
  const joins = (i: number) => {
    if (!list[i] || !list[i + 1] || choice(i) === "own" || choice(i + 1) === "own") return false;
    const id = list[i + 1]?.layout?.row;
    return id ? id === list[i]?.layout?.row : choice(i) === "with_next" || choice(i) === "with_next_keep";
  };
  let first = index, last = index;
  while (joins(first - 1)) first--;
  while (joins(last)) last++;
  const members = list.slice(first, last + 1);
  const keep = members.some((n, i) => n.layout?.mobile === "keep" || (first + i < last && choice(first + i) === "with_next_keep"));
  return { first, last, members, join: keep ? "with_next_keep" : "with_next" };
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

/** A direct item must refer to the same list as its mapped field. */
export function indexedField(role: RoleId, key: LookKey) {
  return LOOK_SHAPE.field_forms?.indexed_markup.find(d => d.role === role && d.key === key);
}

/** Explicit fields grouped by resolved leaf. A type override replaces only the primary path.
 *  An option stored separately requires its exact value, even when owns also names that path. */
export function bindingFields(row: MapRow, record?: unknown) {
  const b = row.binding;
  if (!b?.fields) return [];
  const home = primaryPath(b, record);
  const sources = new Map<string, Field[]>();
  for (const field of b.fields) {
    const path = field.path === b.path ? home : field.path;
    if (!field.path || (field.path !== b.path && !b.owns?.includes(path)
      && !b.valueMap.some(e => e.path === path))) continue;
    const key = rowLookKey(row, field.key);
    if (indexedField(field.role, key) || path.includes("$row") || field.path.includes("$row")) {
      // Only the frame and the component node own lists, even where other owners share their scope.
      const scope = b.owner === "frame" ? "funnel" : b.owner === "part" ? "part" : undefined;
      if (!scope || path !== field.path || !indexedLookOffered(field.role, key, scope, path)) continue;
    }
    const fields = sources.get(path) ?? [];
    fields.push({ ...field, path, key });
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
  return [...primary, ...withDestinations(row), ...companionTargets(row)];
}

/** A `with` value's name ("<role>:<key>", or a key of the row's own role) as its stored destination. */
export function withDestination(row: MapRow, name: string): { role: RoleId; key: LookKey } {
  const colon = name.indexOf(":");
  return { role: colon < 0 ? row.role as RoleId : name.slice(0, colon), key: rowLookKey(row, name.slice(colon + 1)) };
}

/** Every destination a second stored setting can supply (MapRow.with), whatever is stored there now. */
export function withDestinations(row: MapRow): { role: RoleId; key: LookKey }[] {
  return (row.with ?? []).flatMap(w => [...Object.values(w.values ?? {}), w.absent ?? {}, w.any ?? {}])
    .flatMap(values => Object.keys(values)).map(name => withDestination(row, name));
}
