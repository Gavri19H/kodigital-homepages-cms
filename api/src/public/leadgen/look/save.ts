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
// Old fields a plan clears: for every look row of the role that writes a changed key (`desktop` rows: the "@desktop"
// twin), its binding.path, each valueMap entry's own path (C6), binding.owns and binding.clears — at the owners the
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
import type { MapRow } from "./map/index";
import { bindingHomes, effectiveLook, lookSpecOf, oldToLook, type OldFieldSource } from "./project";
import { declareElements } from "./roles";
import { CUSTOM_STYLING, parseLookKey, validateLook, type LookKey, type LookScope, type LookValue, type Looks, type RoleId } from "./shape";

type Obj = Record<string, unknown>;
/** One role's changes: a value sets the key, null removes it. */
export type LookChanges = Record<LookKey, LookValue | null>;
/** An old field the save clears: `owner` = the row's binding owner, `path` = the field, `control` = the row. */
export interface LookClear { owner: string; path: string; control: string }

export interface LookSavePlan {
  scope: LookScope;
  targetId: string;
  role: RoleId | typeof CUSTOM_STYLING;
  /** { <role>: { <key>: value | null } } — always exactly one role; or { custom_styling: "<css>" | null } (draw-api §4). */
  looks: Record<RoleId, LookChanges> | { [CUSTOM_STYLING]: string | null };
  clear: LookClear[];
  /** part scope: the node's index path in the section's components. */
  nodePath?: number[];
  /** The stored records the plan was made from (the input's `current`); lookSaveRequests builds the bodies from it. */
  current: unknown;
}

export type LookSaveInput = { scope: LookScope; targetId: string; current: unknown; rows: readonly MapRow[] } &
  ({ role: RoleId; changes: LookChanges } | { control: { id: string; value: unknown } }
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
/** Saved-theme groups the theme PATCH merges per key over the stored record (themes-handlers.ts mergeThemeBody). */
const THEME_GROUPS: ReadonlySet<string> = new Set([
  "roles", "typography", "controls", "extra_roles", "button_style", "button_defaults", "card_defaults", "scales",
]);
/** Section fields the section PATCH takes whole and that can hold a cleared field below them. */
const SECTION_FIELDS: ReadonlySet<string> = new Set(["dyn", "continue_timing", "design_overrides_json", "image_json"]);
const DESKTOP = "@desktop";
const LG = "/api/admin/leadgen";

const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const optionKey = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
const words = (s: string) => s.replace(/[._]/g, " ");
const clone = <T>(v: T): T => v === undefined ? v : structuredClone(v);

function parseObj(v: unknown): Obj {
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { return {}; }
  }
  return isObj(v) ? v : {};
}

/** The stored keys a look row writes: `look` and every option's keys, with "@desktop" on a desktop row. */
export function rowKeys(row: MapRow): string[] {
  const keys = [...(row.look ?? []), ...Object.values(row.options ?? {}).flatMap(o => Object.keys(o))];
  return [...new Set(keys.map(k => row.desktop && !k.endsWith(DESKTOP) ? k + DESKTOP : k))];
}

/** True when the scope keeps the row's old field (owner "theme" inside a funnel's theme_json: its dyn.* only). */
function held(row: MapRow, scope: LookScope, value?: unknown): boolean {
  const b = row.binding;
  if (!b || !Object.hasOwn(OWNERS[scope], b.owner)) return false;
  if (scope !== "funnel" || b.owner !== "theme") return true;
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
function oldPaths(row: MapRow, scope: LookScope, nodeType?: unknown): string[] {
  if (!held(row, scope)) return [];
  const b = row.binding;
  // clears: the array form, or every path of the per-option record (the value moves to the new key, so none stays).
  const clears = Array.isArray(b.clears) ? b.clears : Object.values(b.clears ?? {}).flat();
  const typePath = b.owner === "part" && typeof nodeType === "string" ? b.typePaths?.[nodeType] : undefined;
  const paths = [b.path, typePath, ...(b.valueMap ?? []).map(v => v.path), ...(b.owns ?? []), ...clears];
  return [...new Set(paths.filter((p): p is string => typeof p === "string" && p !== ""))]
    .filter(p => !(scope === "funnel" && b.owner === "theme" && !p.startsWith("dyn.")));
}

/** Every object holding the path's leaf ($row walks every list row). */
function parentsOf(record: unknown, segs: readonly string[]): Obj[] {
  let at: unknown[] = [record];
  for (const seg of segs.slice(0, -1)) {
    at = at.flatMap(v => seg === "$row" ? (Array.isArray(v) ? v : []) : isObj(v) && Object.hasOwn(v, seg) ? [v[seg]] : []);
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

/** The look values a control's value means through its row (draw-api §4: a preset row's value is the option key, a
 *  value row's value is the look value after its options). null / absent = the control back to its default. */
function controlChanges(row: MapRow, value: unknown): LookChanges {
  const desk = (k: string) => row.desktop && !k.endsWith(DESKTOP) ? k + DESKTOP : k;
  if (value === null || value === undefined) return Object.fromEntries(rowKeys(row).map(k => [k, null]));
  const key = optionKey(value);
  const option = row.options && Object.hasOwn(row.options, key) ? row.options[key] : undefined;
  if (option) return Object.fromEntries(Object.entries(option).map(([k, v]) => [desk(k), v]));
  if (row.look_kind === "preset") throw new Error(`"${key}" is not one of the choices of this control (${row.control}).`);
  return Object.fromEntries((row.look ?? []).map(k => [desk(k), oldToLook(value, lookSpecOf(k), row.factor) as LookValue]));
}

/** Every old field to clear at `scope` for rows of `role` that write one of `changed` (present fields only). */
function clearsFor(rows: readonly MapRow[], role: RoleId, scope: LookScope, records: Records, changed: ReadonlySet<string>): LookClear[] {
  const clear: LookClear[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.kind !== "look" || row.role !== role || !held(row, scope) || !rowKeys(row).some(k => changed.has(k))) continue;
    const owner = row.binding.owner;
    const record = records[OWNERS[scope][owner]!];
    for (const path of oldPaths(row, scope, records.node?.["type"])) {
      const id = `${owner} ${path}`;
      if (seen.has(id) || !holds(record, path)) continue;
      const gap = clearGap(scope, owner, path);
      if (gap) throw new Error(`Can't save: the old ${PLACE[owner] ?? owner} setting ${row.control} must be cleared, but ${gap}.`);
      seen.add(id);
      clear.push({ owner, path, control: row.control });
    }
  }
  return clear;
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
    const { scope, targetId, rows } = input;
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

    let role: RoleId;
    let changes: LookChanges;
    let entry: string | null | undefined;
    if ("control" in input) {
      const row = rows.find(r => r.control === input.control?.id);
      if (!row) throw new Error(`"${String(input.control?.id)}" is not a known control.`);
      if (row.kind !== "look" || !row.role) {
        throw new Error(`This control (${row.control}) does not set a look value; it keeps its own save.`);
      }
      if (!held(row, scope, input.control.value)) {
        const owner = row.binding?.owner ?? "";
        throw new Error(`This control's setting is kept on the ${PLACE[owner] ?? (owner || "nowhere")}, not on the ${scope}; save it there.`);
      }
      role = row.role;
      changes = controlChanges(row, input.control.value);
      entry = row.entry;
    } else {
      role = input.role;
      changes = isObj(input.changes) ? input.changes as LookChanges : {};
      entry = records.node && (records.entry ?? lookEntryOf(PART_LOOK_TYPES, records.node));
    }
    if (Object.keys(changes).length === 0) throw new Error("Nothing to save: no look value changed.");
    if (typeof role !== "string" || validateLook({ [role]: {} }, scope).length) {
      throw new Error(`"${String(role)}" is not a page element that has a look.`);
    }
    for (const [key, value] of Object.entries(changes)) {
      if (!parseLookKey(key)) throw new Error(`"${key}" is not a known look setting.`);
      if (value === null) continue;
      const issue = validateLook({ [role]: { [key]: value } }, scope)[0];
      if (issue) throw new Error(`${issue.message} (${words(role)}, saved on the ${scope})`);
    }
    if (scope === "part" && !(entry && deps.declareElements(entry).some(e => e.role === role))) {
      throw new Error(`This part does not draw the ${words(role)}, so it can't have its own ${words(role)} look. Set it on the theme or the funnel instead.`);
    }

    // Clear the old fields mapped to the changed keys. A cleared field may also have drawn other keys (a preset's
    // stored option, a row with several keys): those are carried over as new keys at this scope (S2-lead ruling on
    // 3.6a) unless this save changes them, a new key is already stored here, or they belong to the control being
    // written (its new value replaces the whole row). A carried key is a changed key too: repeat until stable.
    const looks: LookChanges = { ...changes };
    const stored = storedLooksAt(scope, records)[role];
    const own: ReadonlySet<string> = new Set("control" in input ? rowKeys(rows.find(r => r.control === input.control.id)!) : []);
    let clear: LookClear[];
    for (;;) {
      clear = clearsFor(rows, role, scope, records, new Set(Object.keys(looks)));
      const before = effectiveLook(role, { old: { [scope]: oldSource(records) }, rows });
      const after = effectiveLook(role, { old: { [scope]: oldSource(withoutCleared(scope, records, clear)) }, rows });
      const carry = Object.entries(before).filter(([key, value]) => !Object.hasOwn(looks, key) && !own.has(key)
        && !(isObj(stored) && Object.hasOwn(stored, key)) && JSON.stringify(after[key]) !== JSON.stringify(value));
      if (!carry.length) break;
      for (const [key, value] of carry) looks[key] = value;
    }
    return {
      scope, targetId, role, looks: { [role]: looks }, clear,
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
