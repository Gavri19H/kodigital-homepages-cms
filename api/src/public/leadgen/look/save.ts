// The one save plan (draw-api v1 §2–§4 planLookSave / lookSaveRequests, §6). Owner: "the sections are, in the CMS
// logic, a designless card, and the theme define the design language" — a look value is stored in exactly one place:
// a save writes the new key at the scope saved and clears, in the same save, every old field mapped to that key there
// (CONTRACT §6 rule 2, rule test dyn-look-i3-one-owner). Used by the panel's Save (exact value, preset chip = its
// option's keys, reset = null), by an existing control on a newer-engine funnel (it writes THROUGH its mapping row)
// and by S6's apply-proposal. On older-engine funnels existing controls keep today's write path (no plan).
//
// Inputs per scope (draw-api §4): theme → targetId = saved theme id, current = the ThemeRecord; funnel → funnel public
// id, current = { theme: theme_json parsed, frame: frame_config_json parsed }; part → section public id, current =
// { section: section API record, node, nodePath } (nodePath = index path of the node in the section's components;
// optional `entry` = the part's catalogue entry as the editor resolved it, else resolved from the node).
//
// Explicit fields clear only matching sources and declared clears. X64 rows clear binding.path, valueMap entry paths
// (C6), binding.owns and binding.clears for a changed key (its "@desktop" twin for desktop rows) at the owners the
// scope holds (the same reading as project.ts and dyn-look-i3-one-owner): part ← "part" (the node), "section"; funnel ←
// "funnel-theme", "theme" (dyn.* inside the funnel's own theme_json only), "frame"; theme ← "theme". quote-area and
// other owners are behaviour, never cleared. Only fields that hold a value are listed.
// Engine safety (F2): the engine decision reads the presence of the keys dyn / display_mode / continue_timing and of
// theme dyn group keys (registry.ts carriesDynamicKey, usesDynamic). Clearing removes only the leaf field: it never
// deletes one of those keys and never deletes props.dyn or a theme/funnel dyn.<group> that becomes empty (they stay {});
// at part scope an emptied option group below props.dyn is removed (the part validators refuse {}, slice 4.3b).
// A path whose leaf is such a key is refused.
// Pure: no I/O; lookSaveRequests returns the requests, the caller sends them.
import { PART_LOOK_TYPES, lookEntryOf } from "../dynamic/r6-m02/looks";
import { isFunnelColour } from "../designs/colour";
import { bindingFields, indexedField, isRowMembership, MAX_MEMBERS, placementRun, ROW, rowDestinations, siblingsAt } from "./binding-fields";
import type { MapRow } from "./map/index";
import { bindingHomes, companionTargets, effectiveLook, itemMembers, lookSpecOf, oldToLook, rowLookKey, rowRoles, type OldFieldSource } from "./project";
import { declareElements } from "./roles";
import { CUSTOM_STYLING, parseLookKey, validateLook, type LookKey, type LookScope, type LookValue, type LookValues, type Looks, type RoleId } from "./shape";

type Obj = Record<string, unknown>;
/** One role's changes: a value sets the key, null removes it. */
export type LookChanges = Record<LookKey, LookValue | null>;
type ChangesByRole = Record<RoleId, LookChanges>;
/** An old field the save clears: `owner` = the row's binding owner, `path` = the field, `control` = the row. */
export interface LookClear { owner: string; path: string; control: string }

export interface LookSavePlan {
  scope: LookScope;
  targetId: string;
  /** The edited role. Companions and values carried from a cleared field may target other roles. */
  role: RoleId | typeof CUSTOM_STYLING;
  looks: ChangesByRole | { [CUSTOM_STYLING]: string | null };
  clear: LookClear[];
  /** part scope: the node's index path in the section's components. */
  nodePath?: number[];
  /** Other members of the same placement edit, indexed in the selected part's sibling list. */
  siblings?: { index: number; choice: string | null }[];
  /** The stored records the plan was made from (the input's `current`); lookSaveRequests builds the bodies from it. */
  current: unknown;
}

export type LookSaveInput = { scope: LookScope; targetId: string; current: unknown; rows: readonly MapRow[] } &
  ({ role: RoleId; changes: LookChanges } | { control: { id: string; value: unknown; path?: string; row?: number } }
  /** CR-S9-10(1): the theme's or funnel's custom styling, null removes it; never on a part. */
  | { customStyling: string | null });

export interface LookSaveRequest { method: "PATCH" | "PUT"; url: string; body: unknown; headers?: Record<string, string> }

type Field = "node" | "section" | "theme" | "frame";
/** Which binding owners each scope holds, and in which record. */
const OWNERS: Readonly<Record<LookScope, Readonly<Record<string, Field>>>> = {
  part: { part: "node", section: "section" },
  funnel: { "funnel-theme": "theme", theme: "theme", frame: "frame" },
  theme: { theme: "theme" },
};
const PLACE: Readonly<Record<string, string>> = {
  part: "part", section: "section", "funnel-theme": "funnel's own theme", theme: "theme", frame: "funnel's frame",
};
const ENGINE_KEYS: ReadonlySet<string> = new Set(["dyn", "display_mode", "continue_timing"]);
// As in the slot declaration, the inspector also has a button outside the per-kind defaults map.
export const PART_ENTRIES = { ...PART_LOOK_TYPES, ContinueButton: "part-button" };
/** Saved-theme groups the theme PATCH merges per key over the stored record (themes-handlers.ts mergeThemeBody). */
const THEME_GROUPS: ReadonlySet<string> = new Set([
  "roles", "typography", "controls", "extra_roles", "button_style", "button_defaults", "card_defaults", "scales",
]);
/** Section fields the section PATCH takes whole and that can hold a cleared field below them. */
const SECTION_FIELDS: ReadonlySet<string> = new Set(["dyn", "continue_timing", "design_overrides_json", "image_json"]);
const LG = "/api/admin/leadgen";

const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const optionKey = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
const indexed = (path: string) => path.split(".").includes("$row");
const words = (s: string) => s.replace(/[._]/g, " ");
const clone = <T>(v: T): T => v === undefined ? v : structuredClone(v);

function parseObj(v: unknown): Obj {
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { return {}; }
  }
  return isObj(v) ? v : {};
}

/** All keys the row can write on this destination, including every option and companion. */
export function rowKeys(row: MapRow, role = row.role): string[] {
  return [...new Set(rowDestinations(row).filter(t => t.role === role).map(t => t.key))];
}

/** True when the scope keeps the row's old field (owner "theme" inside a funnel's theme_json: its dyn.* only). */
function held(row: MapRow, scope: LookScope, value?: unknown, path?: string): boolean {
  const b = row.binding;
  if (!b || !Object.hasOwn(OWNERS[scope], b.owner)) return false;
  if (scope !== "funnel" || b.owner !== "theme") return true;
  if (path !== undefined && !path.startsWith("dyn.")) return false;
  if (b.fields) return bindingFields(row).some(s => s.path.startsWith("dyn."));
  // An edit targets its own option. A reset or a clear can cover every path held here.
  if (value != null) {
    const option = b.valueMap.find(e => e.path && JSON.stringify(e.stored) === JSON.stringify(value));
    if (option?.path) return option.path.startsWith("dyn.");
  }
  return bindingHomes(row).some(p => p.startsWith("dyn."))
    || (value == null && b.valueMap.some(v => v.stored != null && v.path?.startsWith("dyn.")));
}

/** The old-field paths of a row at `scope`: binding.path, valueMap entry paths, owns and clears; on a part whose type is
 *  listed in typePaths, that type's own path too. */
function oldPaths(row: MapRow, scope: LookScope, nodeType?: unknown, leaves?: string[]): string[] {
  if (!held(row, scope)) return [];
  const b = row.binding;
  // clears: the array form, or every path of the per-option record (the value moves to the new key, so none stays).
  const clears = Array.isArray(b.clears) ? b.clears : Object.values(b.clears ?? {}).flat();
  const typePath = b.owner === "part" && typeof nodeType === "string" ? b.typePaths?.[nodeType] : undefined;
  const paths = leaves ? [...leaves, ...clears.filter(p => !b.fields!.some(f => f.path === p || f.path.startsWith(p + ".")))]
    : [b.path, typePath, ...(b.valueMap ?? []).map(v => v.path), ...(b.owns ?? []), ...clears];
  return [...new Set(paths.filter((p): p is string => typeof p === "string" && p !== ""))]
    .filter(p => !(scope === "funnel" && b.owner === "theme" && !p.startsWith("dyn.")));
}

/** Every object holding the path's leaf ($row walks every list row). */
function parentsOf(record: unknown, segs: readonly string[]): Obj[] {
  let at: unknown[] = [record];
  for (const seg of segs.slice(0, -1)) {
    at = at.flatMap(v => seg === "$row" ? (Array.isArray(v) ? v : [])
      : (isObj(v) || (Array.isArray(v) && /^(0|[1-9]\d*)$/.test(seg))) && Object.hasOwn(v, seg) ? [(v as Obj)[seg]] : []);
  }
  const leaf = segs.at(-1)!;
  return at.flatMap(v => leaf === "$row" ? [] : isObj(v) && Object.hasOwn(v, leaf) ? [v] : []);
}
const holds = (record: unknown, path: string) => parentsOf(record, path.split(".")).length > 0;

/** Removes the path's leaf in place. Containers stay, even when emptied (engine safety). */
function removeLeaf(record: unknown, path: string): void {
  const segs = path.split(".");
  for (const parent of parentsOf(record, segs)) delete parent[segs.at(-1)!];
}
/** Part scope (4.3b): after a clear, an option group strictly below `props.dyn` (and any container between it and the
 *  leaf) that the clear emptied is removed, because the part validators refuse an empty group (l2/choice-look.ts:136);
 *  `props.dyn` itself stays, even as {} (engine safety). */
function dropEmptiedGroups(node: unknown, path: string): void {
  const segs = path.split(".");
  if (segs[0] !== "props" || segs[1] !== "dyn") return;
  for (let n = segs.length - 1; n >= 3; n--) {
    const key = segs[n - 1]!;
    for (const parent of parentsOf(node, segs.slice(0, n))) {
      const v = parent[key];
      if (isObj(v) && Object.keys(v).length === 0) delete parent[key];
    }
  }
}
/** A copy of `value` without the leaf at `segs`. */
function without(value: unknown, segs: readonly string[]): unknown {
  const copy = clone(value);
  if (segs.length) removeLeaf(copy, segs.join("."));
  return copy;
}

/** null when the save of `scope` can clear the field; else what is missing, in plain English. */
function clearGap(scope: LookScope, owner: string, path: string): string | null {
  const segs = path.split(".");
  if (segs.includes("$row")) return "a look save cannot clear every item in a list";
  const leaf = segs.at(-1)!;
  if (ENGINE_KEYS.has(leaf) || (segs[0] === "dyn" && segs.length === 2)) {
    return `"${path}" decides which page engine the funnel runs, so a look save never removes it`;
  }
  if (scope === "theme" && segs[0] !== "dyn" && !THEME_GROUPS.has(segs[0]!)) {
    return `the theme save can't remove "${path}" (only fields inside the theme's setting groups)`;
  }
  if (scope === "part" && owner === "section" && (!SECTION_FIELDS.has(segs[0]!) || segs.length < 2)) {
    return `the section save can't remove "${path}" (only fields inside ${[...SECTION_FIELDS].join(", ")})`;
  }
  return null;
}

/** The node at `nodePath` in a section's content ({ components: [...] }, children below). */
function nodeAt(content: unknown, nodePath: readonly number[]): Obj | undefined {
  let nodes = isObj(content) ? content.components : undefined;
  let node: unknown;
  for (const i of nodePath) {
    node = Array.isArray(nodes) ? nodes[i] : undefined;
    nodes = isObj(node) ? node.children : undefined;
  }
  return nodePath.length && isObj(node) ? node : undefined;
}

interface Records { node?: Obj; section?: Obj; theme?: Obj; frame?: Obj; nodePath?: number[]; entry?: string }

function rowSiblings(records: Records, value: LookValue | null, draft: unknown) {
  const path = records.nodePath!, at = path.at(-1)!;
  const list = siblingsAt(parseObj(records.section!.content_json), path);
  const run = placementRun(list, at);
  const joining = value === "with_next" || value === "with_next_keep";
  let { first, last } = run;
  // A Studio edit already has its final ids, including any dissolved members of the previous run.
  const edited = Array.isArray(draft) && draft.length === 2 && draft.every(Number.isInteger);
  if (edited) [first, last] = draft as [number, number];
  else if (joining) last = placementRun(list, at + 1).last;
  if (joining && !list[at + 1]) throw new Error("Add a part below this one to place them side by side.");
  if (last - first >= MAX_MEMBERS) throw new Error("A row fits at most three parts.");
  const changes = [];
  for (let index = first; index <= last; index++) {
    if (!list[index] || !lookEntryOf(PART_ENTRIES, list[index]!)) throw new Error("Only Section parts can sit side by side.");
    if (index === at) continue;
    const after = edited ? placementRun(list, index, true) : run;
    const choice = edited ? (index < after.last ? after.join : null)
      : index === last || (index === at - 1 && value === "own") ? null : joining ? value : run.join;
    changes.push({ index, choice });
  }
  return changes;
}

function recordsOf(scope: LookScope, current: unknown): Records {
  if (scope === "theme") return { theme: parseObj(current) };
  const cur = parseObj(current);
  if (scope === "funnel") return { theme: parseObj(cur.theme), frame: parseObj(cur.frame) };
  const section = parseObj(cur.section);
  const nodePath = Array.isArray(cur.nodePath) && cur.nodePath.every(i => Number.isInteger(i) && i >= 0)
    ? cur.nodePath as number[] : undefined;
  const node = nodePath && nodeAt(parseObj(section.content_json), nodePath);
  if (!node) throw new Error("The part to save was not found in its section. Reload the section and try again.");
  return { section, node, nodePath, ...(typeof cur.entry === "string" && { entry: cur.entry }) };
}

/** The save and its inverse must agree on every destination. As in projection, a direct value wins a collision. */
export function withCompanions(row: MapRow, primary: LookValues, scope: LookScope): Looks {
  if (!row.companions || !Object.keys(primary).length) return { [row.role]: primary };
  const looks: Looks = { [row.role]: { ...primary } };
  for (const { role, key, value } of companionTargets(row, scope)) {
    const values: LookValues = looks[role] ??= {};
    if (!Object.hasOwn(values, key)) values[key] = value;
  }
  return looks;
}

type Source = ReturnType<typeof bindingFields>[number];
const valuesOf = (row: MapRow, source: Source, raw: unknown) =>
  source.values(raw, key => oldToLook(raw, lookSpecOf(key), row.factor)) ?? [];
// A constant cannot replace a primary on a different leaf, even during a reset.
const fieldConstants = (row: MapRow, scope: LookScope) => companionTargets(row, scope).filter(t =>
  !row.binding.fields?.some(f => f.role === t.role && rowLookKey(row, f.key) === t.key));

/** A reset removes the selected leaf's destinations, or the whole control for X64 rows. */
function controlChanges(row: MapRow, value: unknown, scope: LookScope, source?: Source): ChangesByRole {
  if (source) {
    const targets = value == null ? source.fields.map(f => ({ ...f, value: null })) : valuesOf(row, source, value);
    const looks: ChangesByRole = Object.create(null);
    if (!targets.length) return {};
    for (const t of [...targets, ...fieldConstants(row, scope)]) {
      const changes: LookChanges = looks[t.role] ??= {};
      if (!Object.hasOwn(changes, t.key)) changes[t.key] = value == null ? null : t.value as LookValue;
    }
    return { ...looks };
  }
  const key = optionKey(value);
  const option = row.options && Object.hasOwn(row.options, key) ? row.options[key] : undefined;
  if (value === null || value === undefined || (option && Object.keys(option).length === 0)) {
    return Object.fromEntries(rowRoles(row).map(role => [role, Object.fromEntries(rowKeys(row, role).map(k => [k, null]))]));
  }
  if (!option && row.look_kind === "preset") throw new Error(`"${key}" is not one of the choices of this control (${row.control}).`);
  const primary: [LookKey, LookValue][] = option ? Object.entries(option)
    : (row.look ?? []).map(k => [k, oldToLook(value, lookSpecOf(k), row.factor) as LookValue]);
  return withCompanions(row, Object.fromEntries(primary.map(([k, v]) => [rowLookKey(row, k), v])), scope);
}

/** A change to any destination clears the source field. All roles it supplied may lose values. */
function clearsFor(rows: readonly MapRow[], scope: LookScope, records: Records, changed: ChangesByRole,
  itemPaths: Map<string, string[]>, edited?: MapRow, selected?: Source) {
  const clear: LookClear[] = [];
  const touched = ({ role, key }: { role: RoleId; key: LookKey }) => Object.hasOwn(changed[role] ?? {}, key);
  const affected = new Set<RoleId>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.kind !== "look" || !held(row, scope)) continue;
    const destinations = rowDestinations(row);
    // Other controls can read the same leaf. Compare all their roles before and after the clear.
    for (const { role } of destinations) affected.add(role);
    if (row.binding.fields?.some(f => indexed(f.path) && !itemPaths.has(f.path) && touched({ role: f.role, key: rowLookKey(row, f.key) }))) {
      throw new Error("Indexed edits are not supported.");
    }
    if (!destinations.some(touched)) continue;
    const owner = row.binding.owner;
    const record = records[OWNERS[scope][owner]!];
    let leaves: string[] | undefined;
    if (row.binding.fields && !isRowMembership(row.binding)) {
      const constant = fieldConstants(row, scope).some(touched);
      leaves = bindingFields(row, record).filter(source => {
        if (row === edited) return source.path === selected?.path;
        if (!held(row, scope, undefined, source.path)) return false;
        if (indexed(source.path)) return source.fields.some(touched);
        const segs = source.path.split(".");
        const parent = parentsOf(record, segs)[0];
        if (!parent) return source.fields.some(touched);
        const targets = valuesOf(row, source, parent[segs.at(-1)!]);
        return targets.some(touched) || (constant && targets.length > 0);
      }).flatMap(s => itemPaths.get(s.path) ?? [s.path]);
      if (!leaves.length) continue;
    }
    for (const path of oldPaths(row, scope, records.node?.["type"], leaves)) {
      const id = `${owner} ${path}`;
      if (!holds(record, path)) continue;
      if (seen.has(id)) continue;
      const gap = clearGap(scope, owner, path);
      if (gap) throw new Error(`Can't save: the old ${PLACE[owner] ?? owner} setting ${row.control} must be cleared, but ${gap}.`);
      seen.add(id);
      clear.push({ owner, path, control: row.control });
    }
  }
  return { clear, affected };
}

/** The old-field records of the scope, as the projector reads them. */
const oldSource = (r: Records): OldFieldSource => ({ node: r.node, section: r.section, theme: r.theme, frame: r.frame });

/** A copy of the records with the cleared fields removed (leaf only). */
function withoutCleared(scope: LookScope, records: Records, clear: readonly LookClear[]): Records {
  const next: Records = { ...records, node: clone(records.node), section: clone(records.section), theme: clone(records.theme), frame: clone(records.frame) };
  for (const c of clear) {
    removeLeaf(next[OWNERS[scope][c.owner]!], c.path);
    if (scope === "part" && c.owner === "part") dropEmptiedGroups(next.node, c.path);
  }
  return next;
}

/** The new looks already stored at the scope saved. */
function storedLooksAt(scope: LookScope, records: Records): Obj {
  const looks = scope === "part" ? records.node?.look : records.theme?.looks;
  return isObj(looks) ? looks : {};
}

/** @internal The planner over a given role registry. `planLookSave` uses the shipped one; the L1 test builds one
 *  whose parts draw test roles (the G1 role files list no elements yet). */
export function lookSavePlanner(deps: { declareElements(partType: string): readonly { role: RoleId }[] }) {
  return function plan(input: LookSaveInput): LookSavePlan {
    const { scope, targetId } = input;
    if (!Object.hasOwn(OWNERS, scope)) throw new Error(`A look is saved on a theme, a funnel or a part, not "${String(scope)}".`);
    if (typeof targetId !== "string" || targetId.trim() === "") throw new Error(`Say which ${scope} to save the look on.`);
    if ("customStyling" in input) {
      if (scope === "part") throw new Error("Custom styling is kept on a theme or a funnel, not on a part.");
      const css = input.customStyling;
      const issue = css === null ? undefined : validateLook({ [CUSTOM_STYLING]: css }, scope)[0];
      if (issue) throw new Error(issue.message);
      return { scope, targetId, role: CUSTOM_STYLING, looks: { [CUSTOM_STYLING]: css }, clear: [], current: input.current };
    }
    const records = recordsOf(scope, input.current);
    const entry = records.entry ?? (records.node && lookEntryOf(PART_ENTRIES, records.node));
    const rows = scope === "part" ? input.rows.filter(r => r.binding?.owner !== "part" || r.entry === entry) : input.rows;

    let role: RoleId;
    let looks: ChangesByRole;
    let row: MapRow | undefined;
    let selected: Source | undefined;
    if ("control" in input) {
      const matches = rows.filter(r => r.control === input.control?.id);
      if (matches.length > 1) throw new Error("This control is ambiguous.");
      row = matches[0];
      if (!row) throw new Error(`"${String(input.control?.id)}" is not a known control.`);
      if (row.kind !== "look" || !row.role) {
        throw new Error(`This control (${row.control}) does not set a look value; it keeps its own save.`);
      }
      const { value, path } = input.control;
      const b = row.binding;
      const list = path !== undefined ? indexed(path) : b?.fields
        ? b.fields.some(f => indexed(f.path)) : oldPaths(row, scope, records.node?.type).some(indexed);
      const index = input.control.row;
      if (list ? !b?.fields || index === undefined || !Number.isSafeInteger(index) || index < 0 || Object.is(index, -0) : index !== undefined)
        throw new Error("Indexed edits require an item and a declared list field.");
      if (b?.fields) {
        const sources = bindingFields(row, records.node).filter(s => path === undefined || path === s.path);
        if (sources.length !== 1) throw new Error("Select one declared source path for this control.");
        selected = sources[0]!;
      } else if (path !== undefined && !bindingHomes(row, records.node).includes(path)
        && !b?.valueMap.some(e => e.path === path && (value == null || JSON.stringify(e.stored) === JSON.stringify(value)))) {
        throw new Error("This path is not a source for this control.");
      }
      if (!held(row, scope, value, selected?.path ?? path)) {
        const owner = row.binding?.owner ?? "";
        throw new Error(`This control's setting is kept on the ${PLACE[owner] ?? (owner || "nowhere")}, not on the ${scope}; save it there.`);
      }
      looks = controlChanges(row, value, scope, selected);
      if (list && value != null) {
        const field = selected!.fields[0]!, change = looks[field.role];
        if (field.key === "box.bar_colour" && !isFunnelColour(value)) throw new Error("Choose a bar colour.");
        if (change) change[field.key] = { items: { [index!]: change[field.key] } };
      }
      role = looks[row.role] ? row.role : Object.keys(looks)[0] ?? row.role;
    } else {
      role = input.role;
      looks = { [role]: isObj(input.changes) ? { ...input.changes } : {} };
    }
    if (!Object.keys(looks[role] ?? {}).length) throw new Error("Nothing to save: no look value changed.");
    if (typeof role !== "string" || validateLook({ [role]: {} }, scope).length) {
      throw new Error(`"${String(role)}" is not a page element that has a look.`);
    }
    const stored = storedLooksAt(scope, records);
    const itemPaths = new Map<string, string[]>();
    for (const [dest, changes] of Object.entries(looks)) {
      for (const [key, value] of Object.entries(changes)) {
        if (!parseLookKey(key)) throw new Error(`"${key}" is not a known look setting.`);
        const issue = value !== null && validateLook({ [dest]: { [key]: value } }, scope)[0];
        if (issue) throw new Error(`${issue.message} (${words(dest)}, saved on the ${scope})`);
        const field = indexedField(dest, key);
        if (!field) continue;
        const { path } = field, index = "control" in input ? input.control.row : undefined;
        if (field.scope !== scope || !rows.some(r => r.kind === "look" && bindingFields(r, records.node).some(s => s.path === path))
          || (value !== null && (!isObj(value) || !isObj(value.items)))) throw new Error("Choose a mapped list item.");
        const members = [...itemMembers(scope === "part" ? records.node : records.frame, path)];
        const patch = isObj(value) && isObj(value.items) ? value.items : index === undefined ? null : { [index]: null };
        const touched = members.filter(m => !patch || Object.hasOwn(patch, m.index));
        if (patch && touched.length !== Object.keys(patch).length) throw new Error("The selected list item is missing.");
        itemPaths.set(path, touched.map(m => m.path));
        if (key === "box.bar_colour" && value !== null) {
          const mode = "box.bar_colour_mode";
          const effective = Object.hasOwn(changes, mode) ? changes[mode]
            : effectiveLook(dest, { rows, node: stored as Looks, old: { part: records } })[mode];
          if (effective !== "per_bar" || Object.values(patch!).some(v => typeof v === "string" && /^#[0-9a-f]{8}$/i.test(v)))
            throw new Error("Choose a colour per bar and use a theme colour or six hex digits.");
        }
        // A sparse edit replaces only the supplied indices. Never copy legacy siblings into looks.
        const prior = parseObj(parseObj(stored[dest])[key]).items;
        const items = Object.fromEntries(members.map(({ index: i }) => [i, !patch || Object.hasOwn(patch, i)
          ? patch?.[i] : isObj(prior) ? prior[i] : undefined]).filter(([, v]) => v != null));
        changes[key] = Object.keys(items).length ? { items } : null;
      }
    }

    // Clear the old fields mapped to the changed keys. A cleared field may also have drawn other keys (a preset's
    // stored option, a row with several keys): those are carried over as new keys at this scope (S2-lead ruling on
    // 3.6a) unless this save changes them, a new key is already stored here, or they belong to the control being
    // written (its new value replaces the selected source). A carried key is a changed key too: repeat until stable.
    const original = { old: { [scope]: oldSource(records) }, rows };
    let clear: LookClear[];
    for (;;) {
      const result = clearsFor(rows, scope, records, looks, itemPaths, row, selected);
      clear = result.clear;
      if (!clear.length) break;
      const cleared = { old: { [scope]: oldSource(withoutCleared(scope, records, clear)) }, rows };
      let carried = false;
      for (const dest of result.affected) {
        const before = effectiveLook(dest, original);
        const after = effectiveLook(dest, cleared);
        const own = selected ? selected.fields.filter(f => f.role === dest).map(f => f.key) : row && rowKeys(row, dest);
        const saved = stored[dest];
        for (const [key, value] of Object.entries(before)) {
          if (Object.hasOwn(looks[dest] ?? {}, key) || own?.includes(key) || (isObj(saved) && Object.hasOwn(saved, key))
            || JSON.stringify(after[key]) === JSON.stringify(value)) continue;
          const changes: LookChanges = looks[dest] ??= {};
          changes[key] = value;
          carried = true;
        }
      }
      if (!carried) break;
    }
    if (scope === "part") {
      const elements = entry ? deps.declareElements(entry) : [];
      for (const dest of Object.keys(looks)) {
        if (!elements.some(e => e.role === dest)) {
          throw new Error(`This part does not draw the ${words(dest)}, so it can't have its own ${words(dest)} look. Set it on the theme or the funnel instead.`);
        }
      }
    }
    const choice = looks.slot?.[ROW];
    if (scope !== "part" && Object.entries(looks.slot ?? {}).some(([key, value]) => value !== null && parseLookKey(key)?.base === ROW)) {
      throw new Error("Set row placement on the part itself.");
    }
    const membership = scope === "part" && choice !== undefined && rows.some(r => r.kind === "look" && isRowMembership(r.binding));
    return {
      scope, targetId, role, looks, clear,
      ...(membership && { siblings: rowSiblings(records, choice, parseObj(input.current).editedRun) }),
      ...(records.nodePath && { nodePath: [...records.nodePath] }), current: input.current,
    };
  };
}

/** The save plan of one look edit: the new keys at the scope saved and the old fields mapped to them, cleared.
 *  Throws a plain-English Error for a value the scope can't hold, a part that does not draw the role, a control that
 *  is not a look control or is kept elsewhere, and an old field the scope's save can't remove. */
export const planLookSave: (input: LookSaveInput) => LookSavePlan = lookSavePlanner({ declareElements });

/** `stored` looks with the plan's changes merged per role and key (null removes; an emptied role is removed);
 *  undefined when nothing is left. */
export function mergedLooks(stored: unknown, changes: LookSavePlan["looks"]): Looks | undefined {
  const out: Obj = isObj(stored) ? clone(stored) : {};
  for (const [role, values] of Object.entries(changes) as [string, LookChanges | string | null][]) {
    if (!isObj(values)) { if (values === null) delete out[role]; else out[role] = values; continue; }
    const kept: Obj = isObj(out[role]) ? out[role] as Obj : {};
    for (const [key, value] of Object.entries(values)) {
      if (value === null) delete kept[key];
      else kept[key] = value;
    }
    if (Object.keys(kept).length) out[role] = kept;
    else delete out[role];
  }
  return Object.keys(out).length ? out as Looks : undefined;
}

/** A dyn group (replaced whole by the saves) without the cleared leaves: `body.dyn[group]`, built from `stored`. */
function clearDynLeaf(body: Obj, stored: Obj, path: string): void {
  const [, group, ...rest] = path.split(".");
  const dyn = (body.dyn ??= {}) as Obj;
  dyn[group!] = without(Object.hasOwn(dyn, group!) ? dyn[group!] : parseObj(stored.dyn)[group!], rest);
}

/** The admin requests that store a plan, in order (draw-api §4): theme → PATCH /themes/:id { looks, cleared groups };
 *  funnel → PUT /funnels/:id/theme ({ looks, dyn } or, when a funnel-theme field is cleared, the whole theme_json),
 *  then PUT /funnels/:id/frame when a frame field is cleared; part → PATCH /sections/:id { content_json with the
 *  node's look merged and its old fields removed, cleared section fields }. Nothing else in any record changes. */
export function lookSaveRequests(plan: LookSavePlan): LookSaveRequest[] {
  const id = encodeURIComponent(plan.targetId);
  for (const c of plan.clear) {
    const gap = clearGap(plan.scope, c.owner, c.path);
    if (gap) throw new Error(`Can't save: ${gap}.`);
  }
  if (plan.scope === "theme") {
    const record = parseObj(plan.current);
    const body: Obj = { looks: plan.looks };
    for (const { path } of plan.clear) {
      const [top, key, ...rest] = path.split(".");
      if (top === "dyn") { clearDynLeaf(body, record, path); continue; }
      // The theme PATCH merges each group per key over the stored record: null = not set.
      const group = (body[top!] ??= {}) as Obj;
      group[key!] = rest.length ? without(Object.hasOwn(group, key!) ? group[key!] : parseObj(record[top!])[key!], rest) : null;
    }
    return [{ method: "PATCH", url: `${LG}/themes/${id}`, body }];
  }

  if (plan.scope === "funnel") {
    const current = parseObj(plan.current);
    const theme = parseObj(current.theme);
    const themeClears = plan.clear.filter(c => c.owner !== "frame");
    const frameClears = plan.clear.filter(c => c.owner === "frame");
    let body: Obj;
    if (themeClears.some(c => c.owner === "funnel-theme")) {
      // {dyn, looks} can't reach the inline theme's other fields: the whole theme_json goes back, changed only there.
      const next = clone(theme);
      for (const { path } of themeClears) removeLeaf(next, path);
      next.looks = mergedLooks(theme.looks, plan.looks) ?? {};
      body = { theme_json: next };
    } else {
      body = { looks: plan.looks };
      for (const { path } of themeClears) clearDynLeaf(body, theme, path);
    }
    const requests: LookSaveRequest[] = [{ method: "PUT", url: `${LG}/funnels/${id}/theme`, body }];
    if (frameClears.length) {
      const frame = clone(parseObj(current.frame));
      for (const { path } of frameClears) removeLeaf(frame, path);
      requests.push({ method: "PUT", url: `${LG}/funnels/${id}/frame`, body: { frame_config_json: frame } });
    }
    return requests;
  }

  const current = parseObj(plan.current);
  const section = parseObj(current.section);
  const content = clone(parseObj(section.content_json));
  const node = nodeAt(content, plan.nodePath ?? []);
  if (!node) throw new Error("The part to save was not found in its section. Reload the section and try again.");
  if (plan.siblings) {
    const list = siblingsAt(content, plan.nodePath!);
    for (const { index, choice } of plan.siblings) {
      const member = list[index]!;
      removeLeaf(member, "layout.row");
      removeLeaf(member, "layout.mobile");
      const look = mergedLooks(member.look, { slot: { [ROW]: choice } });
      if (look) member.look = look;
      else delete member.look;
    }
  }
  for (const c of plan.clear) if (c.owner === "part") { removeLeaf(node, c.path); dropEmptiedGroups(node, c.path); }
  const look = mergedLooks(node.look, plan.looks);
  if (look) node.look = look;
  else delete node.look;
  const body: Obj = { content_json: content };
  for (const c of plan.clear) {
    if (c.owner !== "section") continue;
    const [field, ...rest] = c.path.split(".");
    body[field!] = without(Object.hasOwn(body, field!) ? body[field!] : section[field!], rest);
  }
  // draw-api §4: the section revision the editor opened (its ETag) goes back as If-Match, so the PATCH refuses a save
  // over someone else's change to content_json (sections-handlers.ts If-Match check, 412).
  const revision = typeof section.revision === "string" && section.revision ? section.revision : undefined;
  return [{ method: "PATCH", url: `${LG}/sections/${id}`, body, ...(revision && { headers: { "If-Match": revision } }) }];
}
