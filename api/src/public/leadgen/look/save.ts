// The one save plan (draw-api v1 §2–§4 planLookSave / lookSaveRequests, §6). Owner: "the sections are, in the CMS
// logic, a designless card, and the theme define the design language" — a look value is stored in exactly one place:
// a save writes the new key at the scope saved and clears, in the same save, every old field mapped to that key there that
// supplies no other value (X66: an old choice of several values stays, under the look, while it still supplies one)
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
// deletes one of those keys or an emptied dyn.<group> on a saved theme or inline theme. Empty overrides beside
// theme_id and empty option groups below props.dyn are removed. The route guards against engine switches.
// A path whose leaf is such a key is refused.
// An opened record can be planned without I/O. A batch with a transport reads and versions its own snapshots.
import { locatePart, restoreRequests } from "../../../admin/leadgen/looks-copy/save-plan";
import { advanceFrameTag, frameThemeTag, LOOK_VERSION } from "../../../admin/leadgen/record-etag";
import { sha256Hex } from "../../../leadgen/meta-hash";
import { isFunnelColour } from "../designs/colour";
import { getFunnelDesign } from "../designs/registry";
import { THEME_OWN_VALUE_KEYS } from "../designs/theme";
import { lookResetKeeps } from "../dynamic/r6-m02/look-units";
import { PART_LOOK_TYPES, lookEntryOf } from "../dynamic/r6-m02/looks";
import { bindingFields, indexedField, isPartSpacing, isRowMembership, MAX_MEMBERS, placementRun, ROW, rowDestinations, siblingsAt } from "./binding-fields";
import type { LookChange, RecordKind, SaveLooksOptions, SaveLooksResult } from "./foundation";
import { MAP_ROWS, type MapRow } from "./map/index";
import { bindingHomes, companionTargets, effectiveLook, exclusivePartners, itemMembers, lookSources, lookSpecOf, oldFieldOf, oldToLook, rowLookKey, rowRoles, sizeAbove, STORY_TEXT_SIZE, type OldFieldSource, type StoredLooks } from "./project";
import { sizePairsFor, type SizePairs } from "./size-pairs";
import { declareElements } from "./roles";
import { checkLookKeys, CUSTOM_STYLING, LOOK_SHAPE, SHADOW_NUMBERS, lookValidator, parseLookKey, validateLook, type LookKey, type LookScope, type LookValue, type LookValues, type Looks, type Refused, type RoleId } from "./shape";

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

export type LookSaveInput = { scope: LookScope; targetId: string; current: unknown; rows: readonly MapRow[]
  /** Settings with their own save behind a value shown here (precedence.ts cardsBehind): resetting the value clears them. */
  behind?: Readonly<Record<LookKey, readonly LookClear[]>>
  /** The levels under the one saved, where the caller reads them (plan-route.ts). */
  below?: Omit<StoredLooks, "rows"> } &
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
export function removeLeaf(record: unknown, path: string): void {
  const segs = path.split(".");
  for (const parent of parentsOf(record, segs)) delete parent[segs.at(-1)!];
}
/** The groups that by themselves make a part its kind: an empty props.dyn.icon_list still makes a text a list. */
export function groupsOfKind(node: Obj): string[] {
  const entry = lookEntryOf(PART_LOOK_TYPES, node);
  return entry ? lookResetKeeps(entry, PART_LOOK_TYPES) : [];
}
/** Part validators refuse empty groups below props.dyn. A theme reference likewise accepts only groups holding
 *  a value beside theme_id. Prune just the cleared path, keeping props.dyn, inline theme groups and the groups
 *  that make the part its kind. */
export function dropEmptiedGroups(node: unknown, path: string, scope: "part" | "funnel"): void {
  const segs = path.split(".");
  if (scope === "part") {
    // Only the icon colour: other settings keep an emptied design_overrides (as the inspector's removeEmptyAnswerLook).
    const own = path === "design_overrides.iconColor" && isObj(node) ? node.design_overrides : undefined;
    if (isObj(own) && !Object.keys(own).length) delete (node as Obj).design_overrides;
    if (segs[0] !== "props" || segs[1] !== "dyn") return;
  } else if (!isObj(node) || typeof node.theme_id !== "string") return;
  const keep = scope === "part" ? 2 : 0;
  const kindGroups = scope === "part" ? groupsOfKind(node as Obj) : [];
  for (let n = segs.length - 1; n > keep; n--) {
    const group = segs.slice(0, n).join(".");
    if (kindGroups.includes(group) || group === "props.dyn.count_up") return; // an empty count_up is the switch: it counts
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

const SHADOW = "box.shadow.";
/** The numbers of the design's shadow steps, and of None. */
const SHADOWS = MAP_ROWS.find(row => row.control === "part-card/style/shadow")!.options as Record<string, LookValues>;
/** The looks that take the place of `key`: itself or its partner; a named shadow is a whole shadow. */
const coveredBy = (key: LookKey): LookKey[] => [key, ...exclusivePartners(key), ...(key.startsWith(SHADOW) ? [SHADOW + "step"] : [])];
/** X67: what the theme's button style also draws on the answers and the answer cards (designs/default-funnel/styles.ts,
 *  pushButtonStyleRules). Looks on the main button never cover it. */
const ANSWERS: Readonly<Record<string, readonly LookKey[]>> = {
  outline: ["box.border.width", "box.border.colour"],
  soft: ["box.corners.all", ...["x", "y", "blur", "spread", "colour"].map(name => SHADOW + name)],
};
/** What an old choice draws beyond its look values. A card without a background has no line either, unless a border was picked. */
function alsoDraws(row: MapRow, record: Obj | undefined): { role: RoleId; keys: readonly LookKey[] }[] {
  const { path } = row.binding, stored = optionKey(oldFieldOf(row, record)?.stored);
  if (path === "button_style.fill") return (ANSWERS[stored] ?? []).map(key => ({ role: "answer_card", keys: [key] }));
  return path === "props.background" && stored === "transparent" && row.look.includes("box.border.width")
    && parseObj(parseObj(record?.props).dyn).card_border == null ? [{ role: row.role, keys: ["box.border.width", "box.border.style"] }] : [];
}

/** X66, X67, X70: does the old choice of `row` still supply a value no look covers, after this save?
 *  X68: "Space above and below" is the one exception, never kept. */
function stillSupplies(row: MapRow, rows: readonly MapRow[], scope: LookScope, records: Records, changed: ChangesByRole, reset: (key: LookKey) => boolean) {
  const { binding } = row;
  // A choice of a shadow alone goes as it always did.
  if (row.look.every(key => key.startsWith(SHADOW)) || binding.fields || row.companions || isPartSpacing(row) || row.look.length < 2 || row.look.some(reset)) return false;
  const record = records[OWNERS[scope][binding.owner]!], old = oldFieldOf(row, record);
  if (!old) return false;
  // Another old setting can lie over a value of this one; then this one does not supply it. A place is no such value: the alignment
  // moves only a part that has a width of its own.
  const sources = lookSources(row.role, { old: { [scope]: oldSource(records) }, rows });
  const stored = storedLooksAt(scope, records);
  const covered = (role: RoleId, key: LookKey) => coveredBy(key).some(k => {
    const next = changed[role], prior = stored[role];
    return next && Object.hasOwn(next, k) ? next[k] !== null : isObj(prior) && prior[k] != null;
  });
  // A shadow is one thing: a number typed over an old shadow takes the other numbers along (the carry in the plan).
  const shadow = Object.entries(changed[row.role] ?? {}).some(([k, value]) => value !== null && k.startsWith(SHADOW) && !k.includes("@"));
  return Object.keys(old.look).some(key => (sources[key]?.control === row.control || key.startsWith("place.")) && !(shadow && key.startsWith(SHADOW)) && !covered(row.role, key))
    || alsoDraws(row, record).some(({ role, keys }) => !keys.some(key => covered(role, key)));
}

/** The colour of the line an old choice switched off. */
function lineInk(role: RoleId, theme: Obj): LookValue | undefined {
  if (role === "review_card") return "border";
  const design = getFunnelDesign();
  const own = role === "answer_card" ? design.iconCard.border : role === "info_card" ? design.cardPanel.border : "";
  return role === "info_card" && parseObj(theme.card_defaults).border_role as LookValue || /\bsolid\s+(.+)$/.exec(own)?.[1];
}

/** What a typed value needs beside it to be drawn: a border width a line, where the old choice that stays stored (X66) has none
 *  ("Filled", "None") and on every button without one; an exact height no lowest height. Stored by the press, so a record saved before draws as it did (X71).
 *  A reset takes back what only the reset value needed. */
function besideTyped(role: RoleId, changes: LookChanges, own: Obj, beneath: StoredLooks, node: Obj | undefined) {
  const WIDTH = "box.border.width", STYLE = "box.border.style", COLOUR = "box.border.colour", HEIGHT = "size.height", LEAST = "size.min_height";
  const sources = lookSources(role, beneath), values = effectiveLook(role, beneath);
  const put = (key: LookKey, value: LookValue | null) => { changes[key] = value; if (value === null) delete own[key]; else own[key] = value; };
  const from = (key: LookKey, end: string) => sources[key + end]?.from ?? sources[key]?.from;
  const props = parseObj(node?.props);
  // The design draws no line around a button. One that is off at this level alone (stored so by release 1) goes on too.
  const button = role === "button", off = (value: unknown) => value === undefined || value === "none";
  const lineOff = button ? ["", LOOK_SHAPE.phone.suffix, LOOK_SHAPE.desktop.suffix].some(end => off(values[STYLE + end] ?? values[STYLE]))
    : from(STYLE, "") === "old" && values[STYLE] === "none"
    || role === "info_card" && props.background === "transparent" && parseObj(props.dyn).card_border == null;
  const ink = lineOff ? lineInk(role, parseObj(beneath.old?.theme?.theme)) : undefined;
  const ends = ["", LOOK_SHAPE.phone.suffix, LOOK_SHAPE.desktop.suffix];
  const typed = (key: LookKey) => changes[key] != null, taken = (key: LookKey) => changes[key] === null;
  for (const end of lineOff ? ends : []) {
    if (!taken(WIDTH + end) || typed(STYLE + end) || own[STYLE + end] !== "solid") continue;
    put(STYLE + end, null);
    if (ink !== undefined && own[COLOUR + end] === ink) put(COLOUR + end, null);
  }
  for (const end of lineOff ? ends : []) {
    if (!(Number(own[WIDTH + end]) > 0) || (button ? !off(values[STYLE + end] ?? values[STYLE]) : from(STYLE, end) !== "old" && from(STYLE, end))) continue;
    const bare = (button ? off(own[STYLE + end] ?? own[STYLE]) && !typed(STYLE) && !typed(STYLE + end)
      : own[STYLE] === undefined && own[STYLE + end] === undefined) && (typed(WIDTH + end) || taken(STYLE) || taken(STYLE + end));
    if (bare) put(STYLE + end, "solid");
    if (ink !== undefined && (bare || (own[STYLE + end] ?? own[STYLE] ?? "none") !== "none" && (taken(COLOUR) || taken(COLOUR + end)))
      && own[COLOUR] === undefined && own[COLOUR + end] === undefined && (from(COLOUR, end) ?? "old") === "old") put(COLOUR + end, ink);
  }
  for (const end of from(LEAST, "") === "old" ? ends : []) {
    if (typed(HEIGHT + end) && changes[HEIGHT + end] !== "auto" && own[LEAST + end] === undefined) put(LEAST + end, 0);
    else if (taken(HEIGHT + end) && !typed(LEAST + end) && own[LEAST + end] === 0) put(LEAST + end, null);
  }
}

/** The design's own shadow of an element that no setting gave one; every other element starts from Medium. */
function designShadow(role: RoleId): LookValues {
  const design = getFunnelDesign();
  const text = ({ column: design.questionCard.boxShadow, header_row: design.header.boxShadow, slider_handle: design.rangeQuestion.thumbShadow } as Record<RoleId, string>)[role];
  const [, x, y, blur, r, g, b, a] = /^(\d+)(?:px)? (\d+)px (\d+)px rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(text ?? "") ?? [];
  if (a === undefined) return SHADOWS.md!;
  const ink = [r, g, b, Math.round(Number(a) * 255)].map(n => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
  return Object.fromEntries(SHADOW_NUMBERS.map((key, i) => [key, [Number(x), Number(y), Number(blur), 0, "#" + ink][i]!]));
}

/** X66 for an old choice of a shadow alone: it stays stored, under the numbers, while one of them is still its own; Reset of what was typed
 *  gives it back. A whole shadow chosen in this save, or five numbers that are all others, take its place. */
function shadowStays(row: MapRow, record: Obj | undefined, changes: LookChanges, stored: Obj, chosen: LookChanges) {
  const old = oldFieldOf(row, record)?.look;
  if (!old || SHADOW_NUMBERS.every(name => chosen[name] != null) || chosen[SHADOW + "step"] != null) return false;
  const lends: LookValues = unseen(old) ? designShadow(row.role) : { ...designShadow(row.role), ...old };
  return SHADOW_NUMBERS.some(name => (stored[name] ?? changes[name]) === lends[name]);
}
const unseen = (shadow: LookValues) => /^#[0-9a-f]{6}00$/i.test(String(shadow[SHADOW + "colour"] ?? "#00000000"))
  && SHADOW_NUMBERS.slice(0, 4).every(name => !shadow[name]);

/** A shadow is one thing: a number typed alone moves the shadow in effect, so the save stores the other numbers of that shadow with it, or
 *  those of a soft one where there is none. Reset of the typed number takes them all back, unless another one was typed too. Without the
 *  levels below only the level's own old choice is known. The page draws a stored shadow as before. */
function wholeShadow(role: RoleId, changes: LookChanges, resets: boolean, scope: LookScope, stored: Obj, below: LookSaveInput["below"], old: OldFieldSource, rows: readonly MapRow[]) {
  const STEP = SHADOW + "step", names = SHADOW_NUMBERS;
  if (!Object.keys(changes).some(key => key.startsWith(SHADOW))) return;
  const own = parseObj(mergedLooks({ [role]: stored }, { [role]: changes })?.[role]) as LookValues;
  const lower = effectiveLook(role, { ...below, old: { ...below?.old, [scope]: old }, rows }), choice = effectiveLook(role, { old: { [scope]: old }, rows });
  const line = (from: LookValues, end: string): LookValues => SHADOWS[String(from[STEP + end])]
    ?? Object.fromEntries(names.flatMap(name => from[name + end] === undefined ? [] : [[name, from[name + end]!]]));
  const put = (key: LookKey, value: LookValue | null) => { changes[key] = value; if (value === null) delete own[key]; else own[key] = value; };
  const whole = (shadow: LookValues) => names.every(name => shadow[name] !== undefined);
  for (const end of ["", LOOK_SHAPE.phone.suffix, LOOK_SHAPE.desktop.suffix]) {
    const touched = names.filter(name => changes[name + end] !== undefined), typed = touched.some(name => changes[name + end] !== null);
    const mine = line(own, ""), before = line(stored as LookValues, ""), held = names.filter(name => own[name + end] !== undefined);
    // A number for one width that lay on this level's whole shadow needs its own when that goes, and gives up what a step lent it.
    const alone = end !== "" && whole(before) && !whole(mine), lent = SHADOWS[String(stored[STEP])];
    if (typed === resets || !held.length || !touched.length && !alone || SHADOWS[String(own[STEP + end])]) continue;
    const there = { ...line(lower, end), ...line(choice, end) };
    // The level's own five numbers reach every width; a step's do not.
    if (end && whole(mine) && !SHADOWS[String(own[STEP])]) continue;
    const replaced = SHADOWS[String(stored[STEP + end])];
    let under = typed && replaced ? replaced : { ...(end && whole(mine) ? mine : end ? { ...line(lower, ""), ...line(choice, "") } : {}), ...there };
    if (below) under = unseen(under) ? designShadow(role) : { ...designShadow(role), ...under };
    if (below && resets && own[STEP + end] !== "own" && held.every(name => own[name + end] === under[name])) {
      for (const name of held) put(name + end, null);
      continue;
    }
    if (!below && resets) continue;
    const none = !resets && whole(line(stored as LookValues, end)) && unseen(line(stored as LookValues, end))
      && touched.some(name => changes[name + end] !== null && changes[name + end] !== under[name]);
    for (const name of names) {
      const value = under[name];
      if (value !== undefined && (own[name + end] === undefined || none && changes[name + end] == null
        || resets && alone && lent && own[name + end] === before[name])) put(name + end, value);
    }
  }
}

/** Clears each source field a change replaces. All roles it supplied may lose values. */
function clearsFor(rows: readonly MapRow[], sizes: SizePairs, scope: LookScope, records: Records, changed: ChangesByRole,
  itemPaths: Map<string, string[]>, edited?: MapRow, selected?: Source, reset: (role: RoleId, key: LookKey) => boolean = () => false, stays: (row: MapRow) => boolean = () => false) {
  const clear: LookClear[] = [];
  const touched = ({ role, key }: { role: RoleId; key: LookKey }) => Object.hasOwn(changed[role] ?? {}, key);
  const affected = new Set<RoleId>();
  const seen = new Set<string>();
  // T320.2: an older size without a look value goes when its number is typed, or when the other half of its pair is chosen.
  const typed = (row: MapRow) => (row.draws ?? row.look).some(key => touched({ role: row.role, key }));
  const sizeReplaced = (row: MapRow) => sizes.byName.get(row)?.some(typed)
    || sizes.byExact.get(row)?.some(other => other === edited || typed(row));
  // A number for every screen replaces the whole older name, also where a value of the part's own lies over one of the name's.
  const numbered = (row: MapRow) => sizes.byName.get(row)?.some(other =>
    (other.draws ?? other.look).some(key => changed[other.role]?.[key] != null));
  for (const row of rows) {
    if (row.kind !== "look" && scope === "part" && row.draws && sizeReplaced(row)) {
      const path = row.binding.path;
      if (path && holds(records.node, path)) clear.push({ owner: "part", path, control: row.control });
      continue;
    }
    if (row.kind !== "look" || !held(row, scope)) continue;
    const destinations = rowDestinations(row);
    // Other controls can read the same leaf. Compare all their roles before and after the clear.
    for (const { role } of destinations) affected.add(role);
    if (row.binding.fields?.some(f => indexed(f.path) && !itemPaths.has(f.path) && touched({ role: f.role, key: rowLookKey(row, f.key) }))) {
      throw new Error("Indexed edits are not supported.");
    }
    const owner = row.binding.owner;
    const record = records[OWNERS[scope][owner]!];
    // One side of the part's space typed for one width replaces the old choice too (X68).
    const oneWidth = isPartSpacing(row) && Object.entries(changed[row.role] ?? {}).some(([key, value]) => value !== null
      && destinations.some(t => t.role === row.role && t.key === parseLookKey(key)?.base));
    const others = alsoDraws(row, record).some(({ role, keys }) => keys.flatMap(coveredBy).some(key => touched({ role, key })));
    if (!oneWidth && !others && !destinations.some(touched)) continue;
    if (row !== edited && !row.look.some(key => reset(row.role, key)) && stays(row)) continue;
    if (row !== edited && !numbered(row) && stillSupplies(row, rows, scope, records, changed, key => reset(row.role, key))) continue;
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

/** A copy of the records with the same clears as the outgoing requests. */
function withoutCleared(scope: LookScope, records: Records, clear: readonly LookClear[]): Records {
  const next: Records = { ...records, node: clone(records.node), section: clone(records.section), theme: clone(records.theme), frame: clone(records.frame) };
  for (const c of clear) {
    removeLeaf(next[OWNERS[scope][c.owner]!], c.path);
    if (scope === "part" && c.owner === "part") dropEmptiedGroups(next.node, c.path, scope);
    if (scope === "funnel" && c.owner !== "frame") dropEmptiedGroups(next.theme, c.path, scope);
  }
  return next;
}

// A section record can contain several parts with the same role.
const pairTarget = (path: number[] | undefined, role: RoleId, key: LookKey) => JSON.stringify([path, role, key]);

/** The new looks already stored at the scope saved. */
function storedLooksAt(scope: LookScope, records: Records): Obj {
  const looks = scope === "part" ? records.node?.look : records.theme?.looks;
  return isObj(looks) ? looks : {};
}

/** @internal The planner over a given role registry. `planLookSave` uses the shipped one; the L1 test builds one
 *  whose parts draw test roles (the G1 role files list no elements yet). */
export function lookSavePlanner(deps: {
  declareElements(partType: string): readonly { role: RoleId }[];
  checkMapped?: (looks: ChangesByRole) => ChangesByRole;
  pairWrites?: ReadonlyMap<string, LookValue>;
}) {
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
      if (deps.checkMapped) looks = deps.checkMapped(looks);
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
    const original = { old: { [scope]: oldSource(records) }, rows };
    const itemPaths = new Map<string, string[]>();
    // A reset of a value no look holds takes the old choice itself. A key that only makes way for its partner is no reset.
    const lent = new Set<string>(); // T320.2: a reset given to the card that is its words' own.
    const reset = (dest: RoleId, key: LookKey) => lent.has(dest + " " + key) || "changes" in input && dest === role && input.changes[key] === null
      && ![key, ...exclusivePartners(key)].some(k => input.changes[k] != null || parseObj(stored[dest])[k] != null);
    for (const [dest, changes] of Object.entries(looks)) {
      // Standalone planners keep their detailed validation errors. Batch inputs have already passed this check.
      const [invalid] = checkChanges(dest, changes, scope, !("control" in input)).refused;
      if (invalid) {
        const { key } = invalid;
        if (!parseLookKey(key)) throw new Error(`"${key}" is not a known look setting.`);
        const issue = validateLook({ [dest]: { [key]: changes[key] } }, scope)[0];
        throw new Error(`${issue?.message ?? invalid.reason} (${words(dest)}, saved on the ${scope})`);
      }
      const saved = stored[dest];
      let legacy: LookValues | undefined;
      for (const [key, value] of Object.entries(changes)) {
        // Replace only a previous choice. Keep direct values and companions written in this save.
        if (value !== null) for (const other of exclusivePartners(key)) {
          if (Object.hasOwn(changes, other)) continue;
          const earlier = deps.pairWrites?.get(pairTarget(records.nodePath, dest, other));
          if (earlier !== undefined) {
            if (!("control" in input) && isTwoChoices(key, value, earlier)) throw new Error(eitherOr(key, other));
            continue;
          }
          if ((isObj(saved) && Object.hasOwn(saved, other)) || Object.hasOwn(legacy ??= effectiveLook(dest, original), other)) {
            changes[other] = null;
          }
        }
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

    // T320.2: a typed height takes the place of the whole named one, with the inner space that came with the name; a name takes the number's.
    const sizes = sizePairsFor(scope === "part" ? rows : []);
    for (const [name, fields] of sizes.byName) for (const exact of name.kind === "look" && name.look_kind === "preset" ? fields : []) {
      const key = (exact.draws ?? exact.look)[0], changes = looks[name.role], held = parseObj(stored[name.role]);
      if (!key || name.look.length < 2 || !changes) continue;
      if (name === row) {
        if (Object.hasOwn(held, key) && !Object.hasOwn(changes, key)) changes[key] = null;
      } else if (Object.hasOwn(changes, key)) {
        // Only the name's own values go: a value of the part's own beside an older name stays, one the name alone draws is not carried over.
        const old = oldFieldOf(name, records.node)?.look;
        const names = [old, Object.values(name.options).find(values => name.look.every(k => held[k] === values[k]))].filter(v => v !== undefined);
        for (const k of name.look) if (!Object.hasOwn(changes, k) && (Object.hasOwn(held, k) ? names.some(v => v[k] === held[k]) : old)) changes[k] = null;
      }
    }

    // T320.2: the words of an answer do not take their card's text size on every part, so a number given to the card is stored
    // as the words' own, alone. One the card already holds stays as it was drawn until a size is chosen. A number for every screen
    // takes the card's numbers for one screen along, unless the words had their own there: the card's are not drawn under it.
    // Only a Choice draws its card's numbers: on the others one that was never seen goes.
    for (const [name, fields] of sizes.byName) for (const exact of fields) {
      const above = sizeAbove(exact);
      if (!above) continue;
      const own = [...new Set([name, exact].flatMap(r => [...(r.draws ?? r.look)]))], card = looks[above.role];
      const held = parseObj(stored[name.role]), older = [name, exact].some(r => holds(records.node, r.binding.path));
      for (const key of [above.key, above.key + "@desktop"]) {
        if (!card || !Object.hasOwn(card, key)) continue;
        const value = card[key] ?? null, wide = key !== above.key;
        card[key] = null;
        if (value === null && !Object.hasOwn(held, key) && (wide || !holds(records.node, exact.binding.path))) continue;
        const words = looks[name.role] ??= {};
        if (value === null && words[key] === undefined && !Object.hasOwn(held, key)) lent.add(name.role + " " + key);
        words[key] ??= value;
        if (value !== null && !wide) for (const k of own) if (k !== key && (older || Object.hasOwn(held, k)) && words[k] == null) words[k] = null;
      }
      const words = looks[name.role], cards = parseObj(stored[above.role]);
      if (words?.[above.key] != null) for (const key of [above.key + "@phone", above.key + "@desktop"] as LookKey[]) {
        const value = card && Object.hasOwn(card, key) ? card[key] : cards[key] as LookValue | undefined;
        if (value == null) continue;
        (looks[above.role] ??= {})[key] = null;
        if (exact.entry === "part-choice" && !Object.hasOwn(words, key) && ![key, ...own].some(k => Object.hasOwn(held, k))) words[key] = value;
      }
      if (own.some(k => looks[name.role]?.[k] != null) && Object.hasOwn(cards, above.key)) (looks[above.role] ??= {})[above.key] = null;
    }

    const shadows = (from: Records, resets: boolean) => {
      if (row) return;
      for (const [dest, changes] of Object.entries(looks)) {
        // Under a Column number the page draws the funnel's own Cards shadow whole (precedence.ts), so it is stored as typed.
        if (scope === "funnel" && dest === "column" && typeof parseObj(records.theme?.card_defaults).shadow === "string") continue;
        wholeShadow(dest, changes, resets, scope, parseObj(stored[dest]), input.below, oldSource(from), rows);
      }
    };
    shadows(records, false);

    // Clear the old fields mapped to the changed keys. A cleared field may also have drawn other keys (a preset's
    // stored option, a row with several keys): those are carried over as new keys at this scope (S2-lead ruling on
    // 3.6a) unless this save changes them, a new key is already stored here, or they belong to the control being
    // written (its new value replaces the selected source). A carried key is a changed key too: repeat until stable.
    let clear: LookClear[];
    for (;;) {
      const result = clearsFor(rows, sizes, scope, records, looks, itemPaths, row, selected, reset, old => !!input.below && "changes" in input
        && old.look.every(key => key.startsWith(SHADOW)) && !old.binding.fields && !old.companions
        && shadowStays(old, records[OWNERS[scope][old.binding.owner]!], looks[old.role] ?? {}, parseObj(stored[old.role]), old.role === role ? input.changes : {}));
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
          if (Object.hasOwn(looks[dest] ?? {}, key) || own?.includes(key) || (isObj(saved) && [key, ...exclusivePartners(key)].some(k => Object.hasOwn(saved, k)))
            || JSON.stringify(after[key]) === JSON.stringify(value)) continue;
          const changes: LookChanges = looks[dest] ??= {};
          changes[key] = value;
          carried = true;
        }
      }
      if (!carried) break;
    }
    shadows(withoutCleared(scope, records, clear), true);
    for (const [dest, changes] of Object.entries(looks)) {
      const next = parseObj(mergedLooks(stored, { [dest]: changes })?.[dest]), rest = withoutCleared(scope, records, clear);
      besideTyped(dest, changes, next, { ...input.below, old: { ...input.below?.old, [scope]: oldSource(rest) }, rows }, rest.node);
    }
    // A reset takes the setting that supplies the value as a whole, nothing of it is carried over. A key that only makes
    // way for another choice of the same save is no reset.
    if ("changes" in input) for (const [key, value] of Object.entries(input.changes)) {
      if (value !== null || exclusivePartners(key).some(other => input.changes[other] != null)) continue;
      for (const c of input.behind?.[key] ?? []) {
        if (holds(records[OWNERS[scope][c.owner]!], c.path) && !clear.some(x => x.path === c.path)) clear.push(c);
      }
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

export const NEW_THEME_CONTROLS = { field_height: "medium", button_size: "m", corners: "rounded" } as const;

/** The admin requests that store a plan, in order (draw-api §4): theme → PATCH /themes/:id { looks, cleared groups };
 *  funnel → PUT /funnels/:id/theme ({ looks, dyn } or the whole theme_json for inline fields or saved-theme overrides),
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
      // PATCH removes null keys. Required controls reset to their new-theme values.
      const group = (body[top!] ??= {}) as Obj;
      if (rest.length) {
        group[key!] = without(Object.hasOwn(group, key!) ? group[key!] : parseObj(record[top!])[key!], rest);
      } else {
        group[key!] = top === "controls" && Object.hasOwn(NEW_THEME_CONTROLS, key!)
          ? NEW_THEME_CONTROLS[key as keyof typeof NEW_THEME_CONTROLS] : null;
      }
    }
    return [{ method: "PATCH", url: `${LG}/themes/${id}`, body }];
  }

  if (plan.scope === "funnel") {
    const current = parseObj(plan.current);
    const theme = parseObj(current.theme);
    const themeClears = plan.clear.filter(c => c.owner !== "frame");
    const frameClears = plan.clear.filter(c => c.owner === "frame");
    let body: Obj;
    // A saved theme's overrides, including dyn, can only be changed through theme_json.
    const ref = typeof theme.theme_id === "string";
    if ((ref && themeClears.length) || themeClears.some(c => c.owner === "funnel-theme")) {
      const next = withoutCleared("funnel", { theme }, themeClears).theme!;
      // With the same theme_id the PUT keeps omitted groups. Only the request carries null.
      if (ref) for (const key of THEME_OWN_VALUE_KEYS) {
        if (Object.hasOwn(theme, key) && !Object.hasOwn(next, key)) next[key] = null;
      }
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
  for (const c of plan.clear) if (c.owner === "part") { removeLeaf(node, c.path); dropEmptiedGroups(node, c.path, "part"); }
  const look = mergedLooks(node.look, plan.looks);
  if (look) node.look = look;
  else delete node.look;
  if (node.type === "Story" && isObj(node.props)) {
    const { role, keys, path } = STORY_TEXT_SIZE;
    const edits = (plan.looks as ChangesByRole)[role];
    if (edits && keys.some(key => Object.hasOwn(edits, key))) {
      const sizes = look?.[role];
      if (sizes && keys.some(key => edits[key] != null)) {
        // The mark enables every stored width. On the first size edit, don't wake older, undrawn numbers.
        if (node.props.text_size_drawn !== true) for (const key of keys) {
          if (edits[key] == null) delete sizes[key];
        }
        node.props.text_size_drawn = true;
        // The fluid name still supplies the other widths unless the base size itself changed.
        if (edits[keys[0]!] != null && holds(node, path)) {
          removeLeaf(node, path);
          dropEmptiedGroups(node, path, "part");
          if (isObj(node.props.dyn) && !Object.keys(node.props.dyn).length) delete node.props.dyn;
        }
      } else if (!keys.some(key => sizes?.[key] != null)) delete node.props.text_size_drawn;
    }
  }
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

// Batch saves and undo
export type { LookChange, SaveLooksOptions, SaveLooksResult } from "./foundation";

type SaveRequest = SaveLooksResult["requests"][number];
type ReadRequest = { method: "GET"; url: string };
type RefusalPhase = "check" | "read" | "write";
type BatchOptions = SaveLooksOptions & {
  // The copy log uses the original index for retries. An unknown version key has no edit (-1).
  onRefused?(index: number, refusal: SaveLooksResult["refused"][number], phase: RefusalPhase): void;
  onResponse?(request: ReadRequest | SaveRequest, status: number, undo: boolean): void;
};
type KeysOnly = { scope: LookScope; dryRun: true; fetch?: never };
type OpenedRecord = KeysOnly & { current: unknown; rows?: readonly MapRow[] } & Pick<LookSaveInput, "behind" | "below">;
type StylingChange = Pick<LookChange, "scope" | "targetId"> & { customStyling: string | null };
type SavePreview = { requests: LookSaveRequest[]; refused: SaveLooksResult["refused"] };
type Edit = { change: LookChange; index: number };
type BatchStep = { request: SaveRequest } & (
  | { edit: Edit; record: SaveRecord }
  | { clearOld: NonNullable<SaveLooksOptions["clearOld"]> }
);

// A funnel's theme and frame have separate endpoints. Neither is the saved theme named by theme_id.
const recordKey = (kind: RecordKind, targetId: string) => `${kind}:${targetId}` as const;
function recordKeys({ scope, targetId }: LookChange) {
  const keys = [recordKey(scope, targetId)];
  if (scope === "funnel") keys.push(recordKey("frame", targetId));
  return keys;
}

function atTarget({ scope, targetId, part }: LookChange, refusal: Refused) {
  return { ...refusal, scope, targetId, ...(part && { part }) };
}

const { resolve } = lookValidator(LOOK_SHAPE);
const keyLabel = (key: LookKey) => resolve(key)?.label ?? key;
const eitherOr = (key: LookKey, other: LookKey) => `Choose either ${keyLabel(key)} or ${keyLabel(other)}, not both.`;
/** Do a key and its exclusive partner say two different things? An exact height may keep a minimum beside it that is 0
 *  (it only makes room) or the same number (the copy tool stores it, or a section's own minimum would win). */
const isTwoChoices = (key: LookKey, value: LookValue, other: LookValue) => {
  if (!/^size\.(min_)?height/.test(key)) return true;
  const [exact, minimum] = key.startsWith("size.height") ? [value, other] : [other, value];
  return minimum !== 0 && exact !== `${String(minimum)}px`;
};

/** `direct`: the caller picked these keys. An old field may map to both forms of one choice, so it is not checked. */
function checkChanges(role: RoleId, changes: LookChanges, scope: LookScope, direct = false) {
  // Null resets a known key, even if its value is no longer offered. Never validate null as a stored value.
  const entries = Object.entries(changes);
  const values = Object.fromEntries(entries.filter((e): e is [string, LookValue] => e[1] !== null));
  const checked = checkLookKeys({ [role]: values }, scope);
  const kept: LookChanges = { ...checked.kept[role] };
  for (const [key, value] of entries) {
    if (value !== null) continue;
    if (parseLookKey(key) && !validateLook({ [role]: {} }, scope).length) kept[key] = null;
    else checked.refused.push({ role, key, reason: "This setting is unavailable here." });
  }
  // The save brings a whole shadow and one of its numbers is refused: the others alone would draw another shadow.
  for (const issue of direct ? [...checked.refused] : []) {
    const [name, size] = issue.key.split("@"), end = size === undefined ? "" : `@${size}`;
    if (!SHADOW_NUMBERS.includes(name!) || kept[`box.shadow.step${end}`] !== "own") continue;
    issue.reason += " The shadow stays as it was.";
    for (const key of ["box.shadow.step", ...SHADOW_NUMBERS].map(part => part + end)) {
      if (!Object.hasOwn(kept, key)) continue;
      delete kept[key];
      checked.refused.push({ role, key, reason: issue.reason, held: true });
    }
  }
  // Two forms of one choice in one save: nobody can tell which one was meant, so neither is stored.
  if (direct) {
    const valid = { ...kept };
    for (const [key, value] of Object.entries(valid)) {
      const other = value === null ? undefined
        : exclusivePartners(key).find(k => valid[k] != null && isTwoChoices(key, value, valid[k]!));
      if (!other) continue;
      delete kept[key];
      checked.refused.push({ role, key, reason: eitherOr(key, other) });
    }
  }
  return { kept, refused: checked.refused };
}

/** An editor with an opened record plans one edit synchronously, retaining its section revision and node path.
 *  A proposal can check its keys before it has an admin or any records to plan against.
 *  With a transport, dry runs and writes both plan against the same GET snapshots. */
export function saveLooks(changes: readonly [LookChange | StylingChange], o: OpenedRecord): SavePreview;
export function saveLooks(changes: readonly (LookChange & { control?: never })[], o: KeysOnly): Pick<SaveLooksResult, "refused">;
export function saveLooks(changes: readonly LookChange[], o: BatchOptions): Promise<SaveLooksResult>;
export function saveLooks(changes: readonly (LookChange | StylingChange)[], o: KeysOnly | OpenedRecord | BatchOptions) {
  if ("current" in o && changes.length !== 1) throw new Error("Preview one edit at a time.");
  const refused: SaveLooksResult["refused"] = [];
  const edits: Edit[] = [];
  let clearOldFunnel: Edit | undefined;
  const unknown = o.fetch && o.versions ? new Set(Object.keys(o.versions)) : undefined;
  for (const [index, input] of changes.entries()) {
    if ("customStyling" in input) {
      if (!("current" in o)) throw new Error("Open the theme or funnel to edit custom styling.");
      const plan = planLookSave({ ...input, current: o.current, rows: o.rows ?? MAP_ROWS });
      return { requests: lookSaveRequests(plan), refused };
    }
    const change = { ...input, scope: input.scope ?? o.scope };
    // Even an empty funnel edit identifies the target for a removal refusal.
    if (o.fetch && o.clearOld && change.scope === "funnel") clearOldFunnel ??= { index, change };
    // Match the original targets even when all settings on one target fail validation.
    if (unknown?.size && change.targetId && !/[:\s]/.test(change.targetId)) {
      for (const key of recordKeys(change)) unknown.delete(key);
    }
    if (change.control) {
      // Mapped controls need the stored node and row to resolve their destinations.
      edits.push({ change, index });
      continue;
    }
    const checked = checkChanges(change.role, change.changes, change.scope, true);
    for (const issue of checked.refused) {
      const refusal = atTarget(change, issue);
      refused.push(refusal);
      if (o.fetch) o.onRefused?.(index, refusal, "check");
    }
    if (Object.keys(checked.kept).length) edits.push({ index, change: { ...change, changes: checked.kept } });
  }
  if ("current" in o) {
    const change = edits[0]?.change;
    if (!change) return { requests: [], refused };
    const { scope, targetId, role, changes: values, control } = change;
    const target = { scope, targetId, current: o.current, rows: o.rows ?? MAP_ROWS, behind: o.behind, below: o.below };
    if (control) return { requests: lookSaveRequests(planLookSave({ ...target, control })), refused };
    const preview = (changes: LookChanges) => lookSaveRequests(planLookSave({ ...target, role, changes }));
    try {
      return { requests: preview(values), refused };
    } catch (error) {
      // Like a batch, isolate record-dependent failures (e.g. a missing list item). Rebuild one
      // request set so two part patches never overwrite each other using the same opened revision.
      const kept: LookChanges = {};
      const entries = Object.entries(values);
      for (const [key, value] of entries) {
        try {
          preview({ [key]: value });
          kept[key] = value;
        } catch (issue) {
          refused.push(atTarget(change, { role, key, reason: issue instanceof Error ? issue.message : String(issue) }));
        }
      }
      const count = Object.keys(kept).length;
      if (count === entries.length) throw error;
      return { requests: count ? preview(kept) : [], refused };
    }
  }
  if (!o.fetch) return { refused };
  if (unknown && o.versions) {
    // Only surviving edits load records. Require their opened versions before the first GET.
    const missing = new Map<string, number>();
    for (const { change, index } of edits) {
      for (const key of recordKeys(change)) {
        if (!missing.has(key) && (!Object.hasOwn(o.versions, key) || o.versions[key] == null)) missing.set(key, index);
      }
    }
    const refuseVersion = (key: string, index: number, problem: string) => {
      const [, kind, targetId] = /^([^:\s]+):([^:\s]+)$/.exec(key) ?? [];
      const scope = kind === "frame" ? "funnel" : kind;
      const refusal: SaveLooksResult["refused"][number] = {
        role: "versions", key, reason: `${problem} version key "${key}". Reload and retry.`,
      };
      if (scope === "theme" || scope === "funnel" || scope === "part") {
        refusal.scope = scope;
        refusal.targetId = targetId;
      }
      refused.push(refusal);
      o.onRefused?.(index, refusal, "check");
    };
    for (const key of unknown) refuseVersion(key, -1, "Unknown");
    for (const [key, index] of missing) refuseVersion(key, index, "Missing");
    if (unknown.size || missing.size) {
      return Promise.resolve<SaveLooksResult>({ ok: false, refused, requests: [], written: [] });
    }
  }
  return saveBatch(edits, refused, o, clearOldFunnel);
}

interface SaveRecord {
  kind: RecordKind;
  url: string;
  targetId: string;
  before: Obj;
  beforeVersion: string;
  current: Obj;
  pairWrites: Map<string, LookValue>;
  version: string;
  tagged: boolean;
  frameRecord?: Obj;
}

/** Funnel replies separate own groups from theme_id. Only GET includes looks, so keep the accepted looks on PUT. */
function recordBody(kind: RecordKind, reply: Obj, fallback?: Obj): Obj {
  if (kind === "part") return reply;
  if (kind === "theme") return isObj(reply.item) ? reply.item : fallback ?? reply;
  if (kind === "frame") return reply.frame_config === undefined ? fallback ?? {} : parseObj(reply.frame_config);
  const theme = reply.theme === undefined ? { ...fallback } : { ...parseObj(reply.theme) };
  if (typeof theme.theme_id === "string" && isObj(reply.own)) {
    for (const key of THEME_OWN_VALUE_KEYS) if (Object.hasOwn(reply.own, key)) theme[key] = reply.own[key];
  }
  const looks = parseObj(reply.looks ?? fallback?.looks ?? theme.looks);
  if (Object.keys(looks).length) theme.looks = looks;
  else delete theme.looks;
  return theme;
}

/** Advance a draft without mutating the GET snapshot. A later edit of this record must see every earlier one. */
function afterRequest(kind: RecordKind, current: Obj, request: LookSaveRequest): Obj {
  const body = parseObj(request.body);
  if (kind === "part") return { ...current, ...body };
  if (kind === "frame") return parseObj(body.frame_config_json);
  if (isObj(body.theme_json)) {
    const theme = { ...body.theme_json };
    if (typeof theme.theme_id === "string") {
      for (const key of THEME_OWN_VALUE_KEYS) if (theme[key] === null) delete theme[key];
    }
    return theme;
  }
  const next = { ...current };
  for (const [group, patch] of Object.entries(body)) {
    if (group === "looks") {
      const looks = mergedLooks(current.looks, patch as ChangesByRole);
      if (looks) next.looks = looks;
      else delete next.looks;
    } else {
      const values = { ...parseObj(current[group]) };
      for (const [key, value] of Object.entries(parseObj(patch))) {
        if (value === null) delete values[key];
        else values[key] = value;
      }
      if (Object.keys(values).length) next[group] = values;
      else delete next[group];
    }
  }
  return next;
}

function restoreRecord(record: SaveRecord): LookSaveRequest[] {
  const { kind, targetId, before, current, url } = record;
  if (record.frameRecord) return [{ method: "PUT", url, body: { restore: record.frameRecord } }];
  if (kind === "part") return restoreRequests({ scope: kind, targetId }, before, current);
  // Without a versioned frame snapshot, a saved theme still needs a full PUT for dyn changes.
  if (kind === "funnel" && typeof before.theme_id === "string" && JSON.stringify(before.dyn) !== JSON.stringify(current.dyn)) {
    return [{ method: "PUT", url, body: { theme_json: { ...before, looks: before.looks ?? {} } } }];
  }
  if (kind !== "theme") {
    const field = kind === "frame" ? "frame" : "theme";
    return restoreRequests({ scope: "funnel", targetId }, { [field]: before }, { [field]: current });
  }
  // Saved themes merge each settings group by key. Looks merge one level deeper, by role and key.
  const difference = (was: Obj, now: Obj): Obj => {
    const patch: Obj = {};
    for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
      if (JSON.stringify(was[key]) !== JSON.stringify(now[key])) patch[key] = was[key] ?? null;
    }
    return patch;
  };
  const body: Obj = {};
  for (const group of [...THEME_GROUPS, "dyn", "looks"]) {
    const was = parseObj(before[group]), now = parseObj(current[group]);
    const patch = difference(was, now);
    if (group === "looks") {
      for (const role of Object.keys(patch)) {
        if (isObj(was[role])) patch[role] = difference(was[role], parseObj(now[role]));
      }
    }
    if (Object.keys(patch).length) body[group] = patch;
  }
  return Object.keys(body).length ? [{ method: "PATCH", url, body }] : [];
}

function snapshotJson(body: Obj): string {
  return JSON.stringify(body, (_, v: unknown) => isObj(v)
    ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v);
}

// If a transport omits the ETag, compare fresh snapshots before writing, including on undo.
async function snapshotVersion(body: Obj): Promise<string> {
  return `"look-${await sha256Hex(snapshotJson(body))}"`;
}

// Compression can weaken the same revision on just one of the replies.
function sameVersion(actual: string | undefined, expected: string): boolean {
  return actual?.replace(/^W\//, "") === expected.replace(/^W\//, "");
}

function writeHeaders({ tagged, version }: SaveRecord): Record<string, string> {
  return { "Content-Type": "application/json", ...(tagged && { ...LOOK_VERSION, "If-Match": version }) };
}

class ReadFailure extends Error {}

function readFailure(error: unknown) {
  return error instanceof ReadFailure ? error : new ReadFailure("Could not load the settings. Reload and retry.");
}

async function saveBatch(edits: Edit[], refused: SaveLooksResult["refused"], o: BatchOptions,
  clearOldFunnel?: Edit): Promise<SaveLooksResult> {
  const result: SaveLooksResult = { ok: false, refused, requests: [], written: [] };
  if (o.clearOld && refused.length) return result;
  const clearOld = o.clearOld && snapshotJson(o.clearOld.before) !== snapshotJson(o.clearOld.after) ? o.clearOld : undefined;
  const base = o.admin.replace(/\/+$/, "");
  const records = new Map<string, SaveRecord>();
  const steps: BatchStep[] = [];
  const read = async (kind: RecordKind, path: string, undo = false) => {
    const url = kind === "funnel" ? path + "?looks=1" : path;
    const response = await o.fetch(base + url, { method: "GET", headers: LOOK_VERSION });
    o.onResponse?.({ method: "GET", url }, response.status, undo);
    if (!response.ok) throw new ReadFailure(`Could not load the settings (${response.status}). Reload and retry.`);
    const reply: unknown = await response.json();
    if (!isObj(reply)) throw new Error("Unable to read the current settings.");
    const body = recordBody(kind, reply);
    const tag = response.headers.get("ETag");
    const frameRecord = kind === "frame" && tag && isObj(reply.frame_record) ? reply.frame_record : undefined;
    return { body, version: tag || await snapshotVersion(body), tagged: !!tag, frameRecord };
  };
  const load = async (kind: RecordKind, targetId: string, url: string) => {
    const key = recordKey(kind, targetId);
    if (records.has(key)) return;
    const { body, version, tagged, frameRecord } = await read(kind, url);
    records.set(key, { kind, targetId, url, before: body, beforeVersion: version, current: body, tagged, frameRecord,
      version: o.versions ? o.versions[key]! : version, pairWrites: new Map<string, LookValue>() });
  };
  const report = (index: number, refusal: SaveLooksResult["refused"][number], phase: RefusalPhase) => {
    refused.push(refusal);
    o.onRefused?.(index, refusal, phase);
  };
  const reject = ({ index, change }: Edit, reason: string, phase: RefusalPhase) => {
    const keys = Object.keys(change.changes);
    if (!keys.length && change.control) keys.push(change.control.id);
    for (const key of keys) {
      report(index, atTarget(change, { role: change.role, key, reason }), phase);
    }
  };
  const rejectClearOld = (reason: string, phase: RefusalPhase, failure?: unknown) => {
    if (!clearOld) return;
    // A lone removal has only the quote target and no input edit index.
    const targetId = clearOldFunnel?.change.targetId ?? String(clearOld.quoteId);
    const issues = isObj(failure) && Array.isArray(failure.issues) ? failure.issues.filter(isObj) : [];
    if (!issues.length) issues.push({});
    for (const issue of issues) {
      report(clearOldFunnel?.index ?? -1, { scope: "funnel", targetId, role: "funnel",
        key: typeof issue.path === "string" && issue.path ? issue.path : "part_looks",
        reason: typeof issue.message === "string" && issue.message ? issue.message : reason }, phase);
    }
  };
  // A failed read cancels every pending edit before any record-dependent checks or writes.
  try {
    for (const { change: { scope, targetId } } of edits) {
      const id = encodeURIComponent(targetId);
      if (scope === "funnel") {
        await load(scope, targetId, `${LG}/funnels/${id}/theme`);
        await load("frame", targetId, `${LG}/funnels/${id}/frame`);
      } else {
        await load(scope, targetId, `${LG}/${scope === "theme" ? "themes" : "sections"}/${id}`);
      }
    }
  } catch (error) {
    const reason = readFailure(error).message;
    for (const edit of edits) reject(edit, reason, "read");
    rejectClearOld(reason, "read");
    return result;
  }
  // Plan the entire run before the first write. Keep repeated edits in order, on the same record snapshot.
  for (const edit of edits) {
    const { scope, targetId, part } = edit.change;
    const record = records.get(recordKey(scope, targetId))!;
    const frame = scope === "funnel" ? records.get(recordKey("frame", targetId)) : undefined;
    let mapped: ChangesByRole | undefined;
    const planner = lookSavePlanner({
      declareElements,
      pairWrites: record.pairWrites,
      checkMapped(looks) {
        mapped = {};
        for (const [role, changes] of Object.entries(looks)) {
          const checked = checkChanges(role, changes, scope);
          for (const issue of checked.refused) {
            report(edit.index, atTarget(edit.change, issue), "check");
          }
          if (Object.keys(checked.kept).length) mapped[role] = checked.kept;
        }
        // Keep the accepted destinations separate from clears and carry-overs added by the planner.
        return clone(mapped);
      },
    });
    const plan = (item: Edit) => {
      const { role, changes, control } = item.change;
      const current = scope === "part"
        ? { section: record.current, ...(part && locatePart(record.current, part.partType, part.partIndex)) }
        : frame ? { theme: record.current, frame: frame.current } : record.current;
      const planned = planner({ scope, targetId, current, rows: MAP_ROWS,
        ...(control ? { control } : { role, changes }) });
      const requests = lookSaveRequests(planned);
      for (const [dest, values] of Object.entries(mapped ?? { [role]: changes })) {
        for (const [key, value] of Object.entries(values)) {
          if (!exclusivePartners(key).length) continue;
          const target = pairTarget(planned.nodePath, dest, key);
          if (value === null) record.pairWrites.delete(target); else record.pairWrites.set(target, value);
        }
      }
      for (const q of requests) {
        const target = frame && q.url === frame.url ? frame : record;
        const request = { ...q, headers: writeHeaders(target) };
        steps.push({ edit: item, record: target, request });
        target.current = afterRequest(target.kind, target.current, request);
      }
    };
    try { plan(edit); } catch (error) {
      // Some restrictions depend on the stored part (e.g. an absent list item). Isolate those keys too.
      if (mapped) {
        for (const [role, changes] of Object.entries(mapped)) {
          reject({ ...edit, change: { ...edit.change, role, changes } }, error instanceof Error ? error.message : String(error), "check");
        }
        continue;
      }
      const entries = Object.entries(edit.change.changes);
      if (edit.change.control || entries.length <= 1) {
        reject(edit, error instanceof Error ? error.message : String(error), "check");
        continue;
      }
      for (const [key, value] of entries) {
        const single = { ...edit, change: { ...edit.change, changes: { [key]: value } } };
        try { plan(single); } catch (e) { reject(single, e instanceof Error ? e.message : String(e), "check"); }
      }
    }
  }
  // A planning refusal cancels the entire press, even when the removal is a no-op.
  if (o.clearOld && refused.length) return result;
  if (clearOld) {
    // The quote route checks the whole before snapshot in place of an ETag.
    const { quoteId, before, after } = clearOld;
    steps.push({ clearOld, request: {
      method: "PUT", url: `${LG}/dyn/r6-m02/part-looks?quote=${quoteId}`,
      body: { before, after }, headers: { "Content-Type": "application/json" },
    } });
  }
  result.requests = steps.map(step => step.request);
  if (o.dryRun) return { ...result, ok: true };

  for (const record of records.values()) record.current = record.before;
  const written = new Set<SaveRecord>();
  const restored = new Set<SaveRecord>();
  const lostWrite = (record: SaveRecord, unchanged: boolean) => {
    written.delete(record);
    if (unchanged) result.written = result.written.filter(w => w.url !== record.url);
    else if (!result.written.some(w => w.url === record.url)) result.written.push({ url: record.url, status: 0 });
  };
  const frameTheme = (frame: SaveRecord) => records.get(`funnel:${frame.targetId}`)!;
  const send = async (record: SaveRecord, q: LookSaveRequest, undo: boolean): Promise<number> => {
    const { kind, url, version } = record;
    if (!record.tagged) {
      if (undo && record.frameRecord) return 412;
      try {
        if (!sameVersion((await read(kind, url, undo)).version, version)) return 412;
      } catch (error) { throw readFailure(error); }
    }
    const headers = writeHeaders(record);
    q.headers = headers;
    let response: Response | undefined;
    try {
      response = await o.fetch(base + url, { method: q.method, headers, body: JSON.stringify(q.body) });
    } catch { /* A lost reply and a failed refresh can both follow a commit. */ }
    if (!response || response.status >= 500) {
      const status = response?.status ?? 0;
      if (response) o.onResponse?.({ ...q, headers }, status, undo);
      // Read only for accounting. Never adopt an unacknowledged revision for another write.
      const stored = await read(kind, url, true).catch(() => undefined);
      if (undo) return sameVersion(stored?.version, record.beforeVersion) ? 200 : status;
      if (!sameVersion(stored?.version, version)) {
        // A lost frame PUT may have committed both columns. Report each without undoing just its theme.
        if (record.frameRecord) {
          const now = stored?.frameRecord;
          lostWrite(frameTheme(record), !!now && now.theme_json === record.frameRecord.theme_json);
          lostWrite(record, !!now && now.frame_config_json === record.frameRecord.frame_config_json);
        } else lostWrite(record, sameVersion(stored?.version, record.beforeVersion));
      }
      return status;
    }
    const tag = response.headers.get("ETag");
    // A frame shows theme values. Carry forward only versions accepted by our own writes, including undo.
    if (response.ok && tag && kind === "funnel") {
      const frame = records.get(`frame:${record.targetId}`)!;
      frame.version = advanceFrameTag(frame.version, version, tag);
    }
    if (response.ok && tag && kind === "frame") {
      const themeTag = frameThemeTag(tag);
      if (themeTag) frameTheme(record).version = themeTag;
    }
    if (response.ok && undo && record.frameRecord) {
      // The revision proves both texts came back, even if the response body was cut.
      const stored = tag ?? await read(kind, url, true).then(r => r.version).catch(() => undefined);
      if (!sameVersion(stored, record.beforeVersion)) return 0;
    }
    if (response.ok && !undo) {
      written.delete(record);
      written.add(record);
      result.written.push({ url, status: response.status });
      record.current = afterRequest(kind, record.current, q);
      const reply: unknown = await response.json().catch(() => null);
      if (kind === "part") {
        // A section PATCH can merge someone else's edits to other columns. Only undo fields we wrote.
        if (isObj(reply)) {
          for (const key of Object.keys(parseObj(q.body))) {
            if (Object.hasOwn(reply, key)) record.current[key] = reply[key];
          }
        }
      } else if (kind !== "frame" && isObj(reply)) {
        record.current = recordBody(kind, reply, record.current);
      }
      record.tagged = !!tag;
      record.version = tag || await snapshotVersion(kind === "frame" && isObj(reply)
        ? recordBody(kind, reply, record.current) : record.current);
    }
    o.onResponse?.({ ...q, headers }, response.status, undo);
    return response.status;
  };
  const putPartLooks = async (request: SaveRequest, undo: boolean) => {
    const { method, url, headers, body } = request;
    const response = await o.fetch(base + url, { method, headers, body: JSON.stringify(body) });
    o.onResponse?.(request, response.status, undo);
    return response;
  };
  for (const [index, step] of steps.entries()) {
    const { request } = step;
    let status: number;
    let failedRead: ReadFailure | undefined;
    let failure: unknown;
    try {
      if ("clearOld" in step) {
        const response = await putPartLooks(request, false);
        status = response.status;
        if (response.ok) result.written.push({ url: request.url, status });
        else failure = await response.json().catch(() => null);
      } else {
        status = await send(step.record, request, false);
      }
    } catch (error) {
      if (error instanceof ReadFailure) failedRead = error;
      status = 0;
    }
    if (status >= 200 && status < 300) continue;
    if ("clearOld" in step && (status === 0 || status >= 500)) {
      // The PUT may have committed. Only a successful swap or a 412 rules out a retained removal.
      const { before, after } = step.clearOld;
      const undo = await putPartLooks({ ...request, body: { before: after, after: before } }, true).catch(() => undefined);
      if (!undo?.ok && undo?.status !== 412) result.written.push({ url: request.url, status: 0 });
    }
    const undoOrder = [...written].reverse();
    // An unversioned frame still uses the ordinary PUT, so restore its theme first.
    for (const [i, frame] of undoOrder.entries()) {
      const theme = undoOrder[i + 1];
      if (frame.kind === "frame" && !frame.frameRecord && theme?.kind === "funnel" && frame.targetId === theme.targetId) {
        [undoOrder[i], undoOrder[i + 1]] = [theme, frame];
      }
    }
    for (const done of undoOrder) {
      try {
        const frame = done.kind === "funnel" ? records.get(recordKey("frame", done.targetId)) : undefined;
        // A committed frame owns both columns. For a theme alone, guard the exact GET snapshot
        // with our saved theme, even if the editor supplied a stale version for the frame PUT.
        if (frame?.frameRecord && written.has(frame)) continue;
        const record = frame?.frameRecord
          ? { ...frame, version: advanceFrameTag(frame.beforeVersion, done.beforeVersion, done.version) }
          : done;
        let ok = true;
        const undo = restoreRecord(record);
        for (const q of undo) {
          const code = await send(record, q, true);
          if (code < 200 || code >= 300) ok = false;
        }
        if (ok) {
          for (const target of done.frameRecord ? [done, frameTheme(done)] : [done]) {
            if (undo.length) restored.add(target);
            result.written = result.written.filter(w => w.url !== target.url);
          }
        }
      } catch { /* A failed restore must not prevent the remaining targets from being put back. */ }
    }
    if (status === 409 || status === 412) result.conflict = { url: request.url, status, restored: restored.size };
    // Include restored, failed and unsent edits once, even when an edit spans multiple records.
    const retained = new Set(result.written.map(w => w.url));
    const unsaved = new Set<Edit>();
    for (const [i, item] of steps.entries()) {
      if ("record" in item && (i >= index || !retained.has(item.record.url))) unsaved.add(item.edit);
    }
    const reason = failedRead?.message ?? (status ? `Could not save the changes (${status}). Reload and retry.`
      : "Could not save the changes. Check your connection and retry.");
    const phase = failedRead ? "read" : "write";
    for (const item of unsaved) reject(item, reason, phase);
    // The last step either failed itself or was never sent.
    rejectClearOld(reason, phase, failure);
    return result;
  }
  return { ...result, ok: true };
}
