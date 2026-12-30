// S2-B3 (spec-fix1 R-a): an EXISTING mapped control saved on a newer-engine subject writes THROUGH its mapping row.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language". CONTRACT
// §6 rule 2: "Each value is stored once." ... "for `look` rows, writing through the mapping"; draw-api §3: part >
// funnel's own > saved theme. The editor still writes the control's old field (binder collect); the save path hands
// each old field the save changed to saveLooks (look/save.ts): the new key at
// the control's scope, the old fields mapped to it cleared (leaf only; dyn containers stay). No second converter: the
// old value is read through the row by the projector (project.ts oldFieldOf). The callers decide the engine: an
// older-engine subject never comes here (today's path, byte for byte).
// S2-B4 (read-back): on a newer-engine subject the record the editor opens shows each mapped control's value from the
// new key at its scope, through its row (shownField: the stored value whose forward reading, oldFieldOf, gives exactly
// the stored new keys; an unmatched part preset leaves every chip unpicked), wherever the record lacks that source.
// The view is never stored: a save drops each shown field it sends back as shown (an echo, with the containers the
// stored record lacks) before anything is written.
// "Changed" = the saved old field means other look values than the opened record showed (its own old field, else the
// read-back). A shown field the save removes is the control put back to its default (null: the new keys removed) only
// when the caller says the save was made from the read-back view (`resets`: the Studio's part save) and the save left
// the row's new keys as stored; any other removed field keeps today's path (a planner save that moved it to the new
// key comes through here too). A planner refusal (e.g. the part does not draw the role) keeps today's path for that
// control. Pure: no I/O.
import { lookEntryOf } from "../dynamic/r6-m02/looks";
import { dynOptionGroups } from "../dynamic/registry";
import { isFunnelColour } from "../designs/colour";
import { bindingFields, companionTargets, isPartSpacing, isRowMembership, MAX_MEMBERS, placementRun, ROW, rowDestinations, siblingsAt } from "./binding-fields";
import { MAP_ROWS, type MapRow } from "./map/index";
import { drawnInMarkup, exclusivePartners, bindingHomes, itemMembers, lookSpecOf, oldFieldOf, oldToLook, rowFor, rowLookKey, rowRoles } from "./project";
import { groupsOfKind, mergedLooks, PART_ENTRIES, rowKeys, saveLooks, withCompanions, type LookChange, type LookSaveRequest } from "./save";
import { parseLookKey, validateLook, type LookValues } from "./shape";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  return isObj(a) && isObj(b) && Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}
const optionKey = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
const roleLooks = (looks: unknown, role: string): Obj | undefined => isObj(looks) && isObj(looks[role]) ? looks[role] as Obj : undefined;
const at = (record: unknown, segs: readonly string[]): unknown =>
  segs.reduce<unknown>((v, k) => (isObj(v) || Array.isArray(v)) && Object.hasOwn(v, k) ? (v as Obj)[k] : undefined, record);
function setPath(record: Obj, path: string, value: unknown): Obj {
  const segs = path.split(".");
  let o = record;
  for (const k of segs.slice(0, -1)) o = (isObj(o[k]) || Array.isArray(o[k]) ? o[k] : (o[k] = {})) as Obj;
  o[segs.at(-1)!] = value;
  return record;
}

function dropPath(record: Obj, path: string): void {
  const segs = path.split("."), parent = at(record, segs.slice(0, -1));
  if (isObj(parent)) delete parent[segs.at(-1)!];
}

/** One control a save changed: its row, the node's index path (part scope) and its stored value. */
export interface LookEdit { row: MapRow; value: unknown; nodePath?: number[]; selector?: Selector; editedRun?: number[];
  prune?: Parameters<typeof mergedLooks>[1] }
type Selector = { path?: string; row?: number };
type Source = ReturnType<typeof bindingFields>[number] & { row?: number };

export function controls(rows: readonly MapRow[], record: Obj) {
  const out: { row: MapRow; source?: Source }[] = [];
  for (const row of rows) {
    if (!row.binding.fields) { out.push({ row }); continue; }
    const sources = bindingFields(row, record);
    // Replay the mode change or reset before checking its dependent items, regardless of declaration order.
    for (const source of sources) if (!source.path.includes(".$row.")) out.push({ row, source });
    for (const source of sources) if (source.path.includes(".$row.")) {
      for (const { index } of itemMembers(record, source.path)) out.push({ row, source: { ...source, row: index } });
    }
  }
  return out;
}

/** A removed member has no control to edit. Drop its old index before replaying the surviving fields in draft order. */
function removals(rows: readonly MapRow[], before: unknown, now: Obj, looks: unknown, nodePath?: number[]) {
  const edits: LookEdit[] = [];
  for (const row of rows) for (const { path, fields } of bindingFields(row, now)) {
    if (!path.includes(".$row.")) continue;
    const { role, key } = fields[0]!, prior = at(looks, [role, key, "items"]);
    if (!isObj(prior) || (nodePath && !same(prior, at(now.look, [role, key, "items"])))) continue;
    const live = new Set([...itemMembers(now, path)].map(m => m.index)), items = { ...prior };
    for (const { index } of itemMembers(before, path)) if (!live.has(index)) delete items[index];
    if (!same(prior, items)) edits.push({ row, value: null, nodePath,
      prune: { [role]: { [key]: Object.keys(items).length ? { items } : null } } });
  }
  return edits;
}

export function holdsField(record: Obj, field: { path: string; stored: unknown }): boolean {
  return same(at(record, field.path.split(".")), field.stored);
}

/** Every component node of a section content ({ components: [...] }, children walked) with its index path. */
function* walk(nodes: unknown, path: readonly number[] = []): Generator<[Obj, number[]]> {
  if (!Array.isArray(nodes)) return;
  for (const [i, node] of nodes.entries()) {
    if (!isObj(node)) continue;
    yield [node, [...path, i]];
    yield* walk(node.children, [...path, i]);
  }
}
/** S0-0075: how a headline counts stays in the part's own field until a page script reads motion.count.* (reader.ts: the players read
 *  this field). The group is also the switch ({} counts), so a save that moved its values out switched the counting off. */
const COUNT = "props.dyn.count_up";
const staysInField = (row: MapRow) => row.binding?.owner === "part" && row.look.length === 1 && row.look[0]!.startsWith("motion.count.")
  && bindingHomes(row).some(path => path.startsWith(COUNT + "."));
const counts = (node: Obj | undefined) => isObj(at(node, COUNT.split(".")));
/** The time stays inside what the field takes (dynamic/l3/options.ts), or the whole field would be dropped. */
export const countValue = (path: string, stored: unknown) =>
  path === COUNT + ".seconds" && typeof stored === "number" ? Math.min(10, Math.max(0.3, stored)) : stored;

/** `node` with the counting values an earlier save, or the Looks panel, put into its look back in the field. The look's value is the one
 *  that plays, so it wins, except over a field changed since `was`. The same object when there is none, and for a part that does not
 *  count: its field would switch the counting on. */
function countsInField(node: Obj, rows: readonly MapRow[], was?: Obj): Obj {
  if (!counts(node)) return node;
  let out = node;
  for (const row of rows) {
    const key = row.look[0]!;
    if (!staysInField(row) || roleLooks(node.look, row.role)?.[key] == null) continue;
    const field = shownField(row, { type: node.type }, node.look);
    if (!field) continue;
    if (out === node) out = structuredClone(node);
    const segs = field.path.split("."), own = at(node, segs);
    if (own == null || !was || same(own, at(was, segs))) setPath(out, field.path, countValue(field.path, field.stored));
    const look = mergedLooks(out.look, { [row.role]: { [key]: null } });
    if (look) out.look = look;
    else delete out.look;
  }
  return out;
}

const componentsOf = (content: unknown) => isObj(content) ? content.components : undefined;

/** The part-owner look rows of the node's catalogue entry (the editor's entry resolution, lookEntryOf), each on the element
 *  this node draws. */
export function partLookRows(node: Obj, rows: readonly MapRow[] = MAP_ROWS): MapRow[] {
  const entry = lookEntryOf(PART_ENTRIES, node);
  // Car lists use the dropdown field's width scale. Only cards and buttons draw an answer_list.
  const dropdown = node.type === "DropdownQuestion" || node.type === "SearchableDropdownQuestion";
  return entry ? rows.filter(r => r.entry === entry && r.kind === "look" && r.role !== "" && r.binding?.owner === "part"
    && !(dropdown && r.control === "part-car/style/width")).map(r => rowFor(r, node)) : [];
}

/** S2-B4: what a missing source of `row` shows in `record` for all that source's destinations at the
 *  control's scope (`looks`): the stored value (a preset's option, else the value itself, a "<n>px" text as n, a #RRGGBB
 *  colour as own_RRGGBB) at the path the control reads, whose forward reading gives exactly stored new keys; undefined
 *  when no value of the control means them. */
export function shownField(row: MapRow, record: Obj, looks: unknown, selector?: Selector): { path: string; stored: unknown; look: LookValues } | undefined {
  // The header draws the funnel's size look even when the old frame size is still stored.
  return inverseField(row, row.control === "theme-header/header/logo-size" ? {} : record, looks, selector, false);
}

export function inverseField(row: MapRow, record: Obj, looks: unknown, selector: Selector | undefined, markup: boolean) {
  if (isRowMembership(row.binding)) return;
  const b = row.binding;
  const groups = bindingFields(row, record);
  const source = selector?.path !== undefined ? groups.find(s => s.path === selector.path)
    : groups.length === 1 ? groups[0] : undefined;
  if (b.fields && !source) return;
  const list = source && source.path.includes(".$row.");
  const member = list && [...itemMembers(record, source.path)].find(m => Object.is(m.index, selector?.row));
  if (list ? !member : selector?.row !== undefined) return;
  const firstField = source?.fields[0];
  const values = roleLooks(looks, firstField?.role ?? row.role);
  if (!values || (!source && oldFieldOf(row, record))) return;
  const scope = b.owner === "part" || b.owner === "section" ? "part" : b.owner === "theme" ? "theme" : "funnel";
  const homes = bindingHomes(row, record);
  // With several possible destinations, only an option can identify which field to show.
  const home = source?.path ?? (homes.length === 1 ? homes[0] : undefined);
  const selected = selector?.path ?? source?.path;
  const tries: { path: string; stored: unknown }[] = [];
  const trial = (stored: unknown, path = home) => {
    if (path && stored != null && (selected === undefined || path === selected)) tries.push({ path, stored });
  };
  const options = firstField ? firstField.options ?? {} : row.options;
  for (const [key, option] of Object.entries(options)) {
    if (!source && !Object.keys(option).length) continue;
    const entries = b.valueMap.filter(e => optionKey(e.stored) === key);
    if (!entries.length) {
      // Non-string option keys use JSON text. A typed inspector choice always takes precedence.
      if (source) {
        try { trial(JSON.parse(key)); continue; } catch { /* ordinary string */ }
      }
      // A switch lists no choices, and its key is the JSON text of a boolean: "false" as a text would count as on.
      if (key === "true" || key === "false") trial(key === "true");
      trial(key);
    }
    for (const e of entries) trial(e.stored, e.path || home);
  }
  // A value row can store an option at its own path without a preset in row.options.
  for (const e of b.valueMap) {
    if ((source || e.path) && !Object.hasOwn(options, optionKey(e.stored))) trial(e.stored, e.path ?? (b.path ? homes[0] : home));
  }
  const first = row.look[0];
  const raw = firstField ? values[firstField.key] : first === undefined ? undefined : values[rowLookKey(row, first)];
  const v = member ? isObj(raw) && isObj(raw.items) && Object.keys(raw).length === 1 && Object.hasOwn(raw.items, member.index)
    ? raw.items[member.index] : undefined : raw;
  if (member && (typeof v !== "string" || (!markup && member.item[member.leaf] != null))) return;
  // Only direct numbers need the inverse. The options above already name their stored values.
  const numberTrial = (n: number) => {
    const stored = row.factor === undefined ? n : n / row.factor;
    if (Number.isFinite(stored)) trial(stored);
  };
  if (typeof v === "string" && /^-?\d+(\.\d+)?px$/.test(v)) numberTrial(parseFloat(v));
  if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) trial(`own_${v.slice(1)}`);
  if (typeof v === "number") numberTrial(v);
  else if (v !== undefined) trial(v);
  for (const t of tries) {
    const segs = t.path.split(".");
    if (member ? firstField?.key === "box.bar_colour" && !isFunnelColour(t.stored)
      : segs.includes("$row") || (!markup && at(record, segs) != null)) continue;
    let expected: Record<string, Obj>;
    if (source) {
      const targets = source.values(t.stored, key => oldToLook(t.stored, lookSpecOf(key), row.factor));
      if (!targets || targets.length !== source.fields.length) continue;
      expected = Object.create(null);
      // As in projection, primary values win collisions with constants.
      for (const { role, key, value } of [...companionTargets(row, scope), ...targets]) (expected[role] ??= {})[key] = value;
    } else {
      const field = oldFieldOf(row, setPath({ type: record.type }, t.path, t.stored));
      if (!field || !same(field.stored, t.stored) || !Object.keys(field.look).length) continue;
      expected = withCompanions(row, field.look, scope);
    }
    // Validate the selected leaf in its stored form. Compare the scalar below, independently of its siblings.
    let candidate = expected;
    if (member && firstField) {
      const { role, key } = firstField, keys = expected[role]!;
      candidate = { ...expected, [role]: { ...keys, [key]: { items: { [member.index]: keys[key] } } } };
    }
    if ((source || row.factor !== undefined || row.companions) && validateLook(candidate, scope).length) continue;
    if (Object.entries(expected).every(([role, keys]) => {
      const stored = roleLooks(looks, role);
      return stored && Object.entries(keys).every(([k, x]) => Object.hasOwn(stored, k)
        && same(member && role === firstField?.role && k === firstField.key ? v : stored[k], x));
    })) return member ? { path: member.path, stored: t.stored, look: { [firstField!.key]: { items: { [member.index]: v } } } }
      : { ...t, look: expected[firstField?.role ?? row.role] as LookValues };
  }
  return undefined;
}

/** A setting the page draws in its own markup (Content / Full) is out of force while the scope's looks hold a value that
 *  excludes it (a fixed width): the editor then marks no option, and pressing one, also the stored one, is an edit. */
function outOfForce(row: MapRow, looks: unknown): boolean {
  const held = row.binding?.owner === "frame" && row.look_kind === "value" ? roleLooks(looks, row.role) : undefined;
  return !!held && row.look.some(key => drawnInMarkup(key) && exclusivePartners(key).some(other => held[other] != null));
}

/** What the page draws in place of a setting that is out of force, in words: every width that is set, then what the
 *  other screens follow. Shown under the setting, since a value for another screen size has no field of its own. */
export function inForce(row: MapRow, frame: Obj, looks: unknown): string | undefined {
  if (!outOfForce(row, looks)) return;
  const held = roleLooks(looks, row.role)!, key = row.look.find(drawnInMarkup)!;
  const set = exclusivePartners(key).filter(other => held[other] != null);
  const words = set.map(other => {
    const value = held[other], on = other.endsWith("@desktop") ? "desktop" : other.endsWith("@phone") ? "phones" : "every screen";
    return `${other.startsWith("size.max_width") ? "at most " : ""}${typeof value === "number" ? value + "px" : value} on ${on}`;
  });
  const own = held[key] ?? oldFieldOf(row, frame)?.stored;
  const choice = row.binding.valueMap.find(entry => same(entry.stored, own))?.option ?? "The template's width";
  return `In force: ${words.join(", ")}.${set.some(other => !other.includes("@")) ? "" : ` ${choice} on other screens.`}`;
}

/** An old choice of the part that stays stored under a look of one of its values (save.ts stillSupplies). No option means that mix, so
 *  the view shows none and holds the choice's other values as looks: `paths` its fields, `keys` the typed looks, `carry` the others. */
function overridden(row: MapRow, record: Obj) {
  if (row.binding.owner !== "part" || row.look_kind !== "preset" || row.binding.fields || row.companions || row.look.length < 2
    || isPartSpacing(row)) return;
  const values = roleLooks(record.look, row.role), own = values && oldFieldOf(row, record);
  // A choice of a shadow alone still counts beside numbers for one width.
  const shadow = row.look.every(key => key.startsWith("box.shadow."));
  if (!own || shadow && !row.look.some(key => values[key] !== undefined)) return;
  // A transparent card draws no line either, unless a border was picked for it.
  const lineless = own.look["box.border.style"] === "none" || (own.stored === "transparent" && row.look.includes("box.border.style")
    && at(record, ["props", "dyn", "card_border"]) == null);
  const supplied: LookValues = lineless ? { ...own.look, "box.border.width": 0 } : own.look;
  const keys = Object.keys(values).filter(key => {
    const base = parseLookKey(key)?.base;
    return base && !(shadow && base !== key) && [base, ...exclusivePartners(base)].some(k => Object.hasOwn(supplied, k));
  });
  if (!keys.length) return;
  // The line a typed width brought is one thing: its colour goes with it when the choice is pressed again.
  if (lineless) keys.push(...Object.keys(values).filter(key => key.startsWith("box.border.colour") && !keys.includes(key)
    && values[key.replace("colour", "width")] !== undefined));
  const paths = new Set(bindingHomes(row, record).filter(path => at(record, path.split(".")) !== undefined));
  for (const e of row.binding.valueMap) if (e.path && holdsField(record, { path: e.path, stored: e.stored })) paths.add(e.path);
  const carry: LookValues = Object.fromEntries(Object.entries(supplied).filter(([key]) =>
    ![key, ...exclusivePartners(key)].some(k => Object.hasOwn(values, k))));
  // "Outline only" is the card's own line, and the design draws that without a look; the map's name for its colour is a darker grey.
  if (row.binding.path === "props.background" && own.stored === "outline") delete carry["box.border.colour"];
  return { control: row.control, role: row.role, stored: own.stored, paths, keys, values, carry };
}

/** The old choices that stay stored under the looks of `node` and that its view leaves out: the plan route's reply names them on the part,
 *  so the save of a part whose stored record has no look yet still finds them. */
export function keptPresets(node: unknown, rows: readonly MapRow[] = MAP_ROWS): Obj | undefined {
  if (!isObj(node) || !isObj(node.look)) return;
  const kept = partLookRows(node, rows).flatMap(row => {
    const mixed = overridden(row, node);
    return mixed ? [[row.control, { fields: Object.fromEntries([...mixed.paths].map(path => [path, at(node, path.split("."))])), carry: mixed.carry }]] : [];
  });
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/** `content` (`before` as stored) with those choices back under every control nobody picked an option of since, and without the list and the
 *  fields the view added on such a part; the same object when there is none. */
export function partKeptBack(before: unknown, content: Obj, rows: readonly MapRow[] = MAP_ROWS): Obj {
  const listed = [...walk(componentsOf(content))].filter(([node]) => Object.hasOwn(node, "kept_presets"));
  if (!listed.length) return content;
  const out = structuredClone(content), opened = byQuestion(before);
  for (const [, nodePath] of listed) {
    const list = siblingsAt(out, nodePath) as Obj[], node = list[nodePath.at(-1)!]!, kept = node.kept_presets, local = partLookRows(node, rows);
    const stored: Obj = structuredClone(opened.get(node.question_id as string) ?? { type: node.type });
    delete node.kept_presets;
    let back = false;
    for (const row of local) {
      const own = isObj(kept) && kept[row.control];
      if (!isObj(own) || !isObj(own.fields)) continue;
      const fields = Object.entries(own.fields), looks = roleLooks(node.look, row.role);
      if (Array.isArray(node.unmatched_presets) && node.unmatched_presets.includes(row.control)) {
        if (fields.some(([path]) => at(node, path.split(".")) !== undefined)) continue;
        for (const [path, value] of fields) setPath(node, path, value);
        back = true;
      } else if (!fields.every(([path, value]) => same(at(node, path.split(".")), value))) continue;
      // The same option pressed again takes back what was typed over it.
      else for (const key of overridden(row, node)?.keys ?? []) delete looks?.[key];
      for (const [path, value] of fields) setPath(stored, path, value);
      for (const [key, value] of Object.entries(isObj(own.carry) ? own.carry : {})) if (looks && same(looks[key], value)) delete looks[key];
      if (looks && !Object.keys(looks).length) delete (node.look as Obj)[row.role];
      if (isObj(node.look) && !Object.keys(node.look).length) delete node.look;
    }
    if (back) list[nodePath.at(-1)!] = withoutEchoes({ ...stored, look: node.look }, node, local.filter(row => !staysInField(row)), node.look) as typeof node;
  }
  return out;
}

/** The editor view distinguishes a custom value from a missing preset (the default). A part carries the controls whose
 *  stored look none of their options means; a frame has its own list (`unmatched`), so no save can store it. */
export function readBack(record: Obj, rows: readonly MapRow[], looks: unknown, owner: "part" | "frame" | "theme" = "part", unmatched = new Set<string>()): Obj {
  const matched = new Set<string>();
  const candidates: MapRow[] = [], hidden = owner === "frame" ? rows.filter(row => outOfForce(row, looks)) : [];
  const shown = controls(rows, record).flatMap(({ row, source }) => {
    if (hidden.includes(row)) return [];
    const field = shownField(row, record, looks, source);
    if (row.binding.owner === owner && row.binding.kind !== "widget" && row.look_kind === "preset") {
      if (field) {
        for (const key of Object.keys(field.look)) matched.add(row.role + ":" + key);
      } else if (!oldFieldOf(row, record)) candidates.push(row);
    }
    return field ?? [];
  });
  // Presets can overlap. A matching border chip alone does not imply a custom background.
  for (const row of candidates) {
    // The stored rival wins on the page (an exact text size beside Small, Medium, Large), so no chip is the value, not the default either.
    if (owner === "part" && rowDestinations(row).some(({ role, key }) => exclusivePartners(key).some(rival => roleLooks(looks, role)?.[rival] != null))) {
      unmatched.add(row.control);
      continue;
    }
    const stored = rowDestinations(row).filter(({ role, key }) => roleLooks(looks, role)?.[key] != null);
    if (!stored.some(({ role, key }) => !matched.has(role + ":" + key))) continue;
    // A partial match cannot select a chip, but one option may still explain every stored key.
    const compatible = Object.values(row.options).some(option => {
      const primary = Object.fromEntries(Object.entries(option).map(([key, value]) => [rowLookKey(row, key), value]));
      const expected = withCompanions(row, primary, owner === "part" ? "part" : "funnel");
      return stored.every(({ role, key }) => same(expected[role]?.[key], roleLooks(looks, role)?.[key]));
    });
    if (!compatible) unmatched.add(row.control);
  }
  for (const row of hidden) unmatched.add(row.control);
  const mixed = rows.flatMap(row => overridden(row, record) ?? []);
  for (const { control } of mixed) unmatched.add(control);
  const flagged = owner === "part" && unmatched.size > 0, stale = hidden.filter(row => oldFieldOf(row, record));
  if (!shown.length && !flagged && !stale.length) return record;
  const out = structuredClone(record);
  for (const row of stale) {
    const segs = bindingHomes(row)[0]!.split(".");
    delete (at(out, segs.slice(0, -1)) as Obj)[segs.at(-1)!];
  }
  for (const f of shown) setPath(out, f.path, structuredClone(f.stored));
  for (const { role, paths, carry } of mixed) {
    Object.assign(roleLooks(out.look, role)!, carry);
    for (const path of paths) dropPath(out, path);
  }
  if (flagged) out.unmatched_presets = [...unmatched];
  return out;
}

// A section rollback restores the original field and removes the saved pair in
// the same PATCH. That field is neither a read-back echo nor another chip edit.
function restoresSpacing(row: MapRow, now: Obj, looks: unknown): boolean {
  return isPartSpacing(row) && row.look.every(key =>
    roleLooks(looks, row.role)?.[key] != null && roleLooks(now.look, row.role)?.[key] == null);
}

/** `now` without the fields of `rows` the save sent back as the view showed them on `stored` (removed, with each
 *  container on the path that `stored` lacks); the same object when there is none. */
function withoutEchoes(stored: Obj, now: Obj, rows: readonly MapRow[], looks: unknown): Obj {
  let out = now;
  for (const { row, source } of controls(rows, stored)) {
    if (restoresSpacing(row, now, looks)) continue;
    const mixed = overridden(row, stored);
    if (mixed) {
      const field = oldFieldOf(row, now), untouched = Array.isArray(now.unmatched_presets) && now.unmatched_presets.includes(row.control);
      // A planner's save keeps the old field too; one value of it typed equal to the old one is an edit, no echo of the view.
      const view = Object.entries(mixed.carry).every(([key, value]) => same(roleLooks(now.look, row.role)?.[key], value));
      const echo = untouched || (field && (view || !same(field.stored, mixed.stored)));
      // "Default" takes the control's own values out of the view (inspector dropUnmatchedLook), not what the view added to them.
      const added = Object.entries(mixed.carry).filter(([key, value]) => (echo || (!field && !row.look.includes(key)))
        && same(roleLooks(now.look, row.role)?.[key], value));
      if (out === now && (added.length || (untouched && !field))) out = structuredClone(now);
      if (untouched && !field) for (const path of mixed.paths) setPath(out, path, structuredClone(at(stored, path.split("."))));
      for (const [key] of added) delete roleLooks(out.look, row.role)![key];
    }
    const f = shownField(row, stored, looks, source);
    if (!f || !(source ? holdsField(out, f) : same(oldFieldOf(row, out)?.look, f.look))) continue;
    if (out === now) out = structuredClone(now);
    const segs = f.path.split("."), leaf = segs.at(-1)!, home = at(stored, segs.slice(0, -1));
    // A leaf the stored record keeps (e.g. null) goes back as stored; else it and its new empty containers go.
    if (isObj(home) && Object.hasOwn(home, leaf)) { (at(out, segs.slice(0, -1)) as Obj)[leaf] = structuredClone(home[leaf]); continue; }
    for (let n = segs.length; n > 0; n--) {
      const parent = at(out, segs.slice(0, n - 1)), leaf = segs[n - 1]!;
      const had = at(stored, segs.slice(0, n));
      // A group below props.dyn that held a setting of its own, cleared in this save, goes too: the part check refuses
      // an empty one (as save.ts dropEmptiedGroups). A group stored empty stays as stored, and so does one that makes the kind.
      const cleared = n > 2 && segs[0] === "props" && segs[1] === "dyn" && isObj(had) && Object.keys(had).length > 0
        && !groupsOfKind(stored).includes(segs.slice(0, n).join("."));
      if (!isObj(parent) || (n < segs.length && (!isObj(parent[leaf]) || Object.keys(parent[leaf] as Obj).length
        || (had !== undefined && !cleared)))) break;
      delete parent[leaf];
    }
  }
  return out;
}

/** The edit of `row` between the record the editor opened (`stored`, shown through the read-back) and the saved one
 *  (`now`); null when it is no change to write through. `looks` / `nowLooks`: the scope's new keys before / in the save. */
function editOf(row: MapRow, stored: Obj | undefined, now: Obj, looks: unknown, nowLooks: unknown, resets: boolean, source?: Source) {
  if (source) {
    const index = source.row;
    const selector = { path: source.path, ...(index !== undefined && { row: index }) };
    const segs = source.path.replace("$row", String(index)).split(".");
    const own = at(stored, segs), next = at(now, segs);
    const was = own ?? (stored && shownField(row, stored, looks, selector)?.stored);
    if (next != null) return same(next, was) ? null : { value: next, selector };
    if (!resets || was == null || own != null) return null;
    const kept = [...source.fields, ...companionTargets(row)].every(({ role, key }) =>
      same(roleLooks(looks, role)?.[key], roleLooks(nowLooks, role)?.[key]));
    return kept ? { value: null, selector } : null;
  }
  // A copied part brings its old choice and the looks over it along: nobody picked anything.
  if (!stored && overridden(row, now)) return null;
  const mixed = resets && stored && overridden(row, stored);
  if (mixed && same(oldFieldOf(row, now)?.stored, mixed.stored) && mixed.keys.every(key => same(roleLooks(nowLooks, row.role)?.[key], mixed.values[key]))) {
    // The view showed no option, so the same one here was pressed again: it takes back what was typed over it.
    return { value: null, prune: { [row.role]: Object.fromEntries(mixed.keys.map(key => [key, null])) } };
  }
  const off = outOfForce(row, looks);
  const own = stored && !off && oldFieldOf(row, stored);
  const was = (stored && !off && shownField(row, stored, looks)) || own || undefined;
  const next = oldFieldOf(row, now);
  if (next && !resets && restoresSpacing(row, now, looks)) return null;
  if (next) return same(next.look, was?.look) ? null : { value: next.stored };
  if (!resets || !was || own) return null;
  const kept = rowRoles(row).every(role => rowKeys(row, role).every(k =>
    same(roleLooks(looks, role)?.[k], roleLooks(nowLooks, role)?.[k])));
  return kept ? { value: null } : null;
}

const byQuestion = (content: unknown) => {
  const opened = new Map<string, Obj>();
  for (const [node] of walk(componentsOf(content))) {
    if (typeof node.question_id === "string" && !opened.has(node.question_id)) opened.set(node.question_id, node);
  }
  return opened;
};

const membershipRows = (rows: readonly MapRow[]) => rows.filter(r => r.kind === "look" && isRowMembership(r.binding));
function storedJoin(node: Obj) {
  const choice = roleLooks(node.look, "slot")?.[ROW];
  return choice === "with_next" || choice === "with_next_keep" ? choice : undefined;
}
type Group = { ids: unknown[]; join: string; shown?: string };
const unchanged = (a?: Group, b?: Group) => a?.join === b?.join && same(a?.ids, b?.ids);

/** Compare ordered members, never the arbitrary token. The terminal member may have no look at all. */
function groups(content: unknown, rows: readonly MapRow[], editor = false) {
  const result = new Map<unknown, Group>(), actions = membershipRows(rows);
  if (!actions.length) return result;
  const ids = new Set([...walk(componentsOf(content))].map(([n]) => at(n, ["layout", "row"])));
  let serial = 0;
  for (const [node, path] of walk(componentsOf(content))) {
    if (result.has(node.question_id)) continue;
    const run = placementRun(siblingsAt(content, path), path.at(-1)!, editor);
    if (run.members.length < 2 || run.members.length > MAX_MEMBERS) continue;
    const group: Group = { ids: run.members.map(n => n.question_id), join: run.join };
    if (!editor && run.members.some(storedJoin)) {
      const id = run.members[0]?.layout?.row;
      if (id && run.members.every(n => n.layout?.row === id)) group.shown = id;
      else {
        do { group.shown = "row_" + serial++; } while (ids.has(group.shown));
      }
    }
    for (const id of group.ids) result.set(id, group);
  }
  return result;
}

function membershipEdits(before: unknown, after: unknown, rows: readonly MapRow[]) {
  const old = groups(before, rows), next = groups(after, rows, true), edits: LookEdit[] = [];
  const visited = new Set<unknown>();
  for (const [node, path] of walk(componentsOf(after))) {
    const id = node.question_id;
    if (visited.has(id) || unchanged(old.get(id), next.get(id))) continue;
    const list = siblingsAt(after, path), first = path.at(-1)!;
    let last = first;
    while (list[last + 1] && [old, next].some(m => m.get(list[last]!.question_id)?.ids.includes(list[last + 1]!.question_id))) last++;
    const affected = list.slice(first, last + 1);
    if (affected.length > MAX_MEMBERS) continue;
    for (const n of affected) visited.add(n.question_id);
    // Taking out the middle leaves the old id on two now isolated siblings.
    const removed = affected.find(n => !n.layout?.row && !next.has(n.question_id));
    const selected = removed ?? node;
    const actions = membershipRows(partLookRows(selected, rows));
    const shortcut = removed && actions.find(r => r.options.own?.[ROW] === "own");
    const row = shortcut || actions.find(r => r.look_kind === "value");
    if (!row) continue;
    const value = removed ? (shortcut || affected.length === 3 ? "own" : null) : next.get(id)?.join ?? null;
    edits.push({ row, nodePath: [...path.slice(0, -1), list.indexOf(selected)], value, editedRun: [first, last] });
  }
  return edits;
}

/** Part scope: the controls of `after` (a section content) whose old field changed from `before` (the stored
 *  content, as the editor was shown it). A node is matched by its question id; a node new in this save is compared
 *  with nothing. `resets`: the save was made from the read-back view. */
export function partLookEdits(before: unknown, after: unknown, rows: readonly MapRow[] = MAP_ROWS, resets = false): LookEdit[] {
  const opened = byQuestion(before);
  const out: LookEdit[] = resets && membershipRows(rows).length ? membershipEdits(before, after, rows) : [];
  for (const [node, nodePath] of walk(componentsOf(after))) {
    const was = typeof node.question_id === "string" ? opened.get(node.question_id) : undefined;
    const local = partLookRows(node, rows);
    const prior = was?.look && at(was, ["props", "role"]) !== at(node, ["props", "role"]) ? partLookRows(was, rows) : [];
    if (was?.look) out.push(...removals(local, was, node, was.look, nodePath));
    for (const { row, source } of controls(local, node)) {
      if (isRowMembership(row.binding) || staysInField(row)) continue;
      // Compare against the kind the editor opened, then write real changes to the new kind.
      // A kind with no look of its own still inherits the part's settings.
      const shown = row.role_by_node && roleLooks(was?.look, row.role) && prior.find(r => r.control === row.control);
      const edit = editOf(shown || row, was, node, was?.look, node.look, resets, source);
      if (edit) out.push({ row, nodePath, ...edit });
    }
  }
  return out;
}

/** S2-B4: a section content as the editor is shown it (each part's shown fields set; the same object when none). */
export function partReadBack(content: unknown, rows: readonly MapRow[] = MAP_ROWS): unknown {
  let out: Obj | undefined;
  const runs = groups(content, rows);
  for (const [node, nodePath] of walk(componentsOf(content))) {
    let shown = node;
    if (isObj(node.look)) {
      const local = partLookRows(node, rows), whole = countsInField(node, local);
      shown = readBack(whole, local.filter(row => !staysInField(row)), whole.look);
    }
    const run = runs.get(node.question_id);
    if (run?.shown) {
      shown = setPath(structuredClone(shown), "layout.row", run.shown);
      if (run.join === "with_next_keep") setPath(shown, "layout.mobile", "keep");
      // A copy or a retry must carry only the row the editor can change.
      if (storedJoin(node)) {
        const look = mergedLooks(shown.look, { slot: { [ROW]: null } });
        if (look) shown.look = look;
        else delete shown.look;
      }
    }
    if (shown === node) continue;
    out ??= structuredClone(content) as Obj;
    const list = nodePath.slice(0, -1).reduce<unknown>((nodes, i) => (nodes as Obj[])[i]!.children, out.components) as Obj[];
    list[nodePath.at(-1)!] = { ...shown, ...(node.children !== undefined && { children: list[nodePath.at(-1)!]!.children }) };
  }
  return out ?? content;
}

/** S2-B4: `after` without the shown fields the save sent back unchanged (the same object when none). `readBack`: false for a
 *  save that is not the Studio's: a part it sends without any look keeps its fields, or their value would be stored nowhere. */
export function partWithoutEchoes(before: unknown, after: Obj, rows: readonly MapRow[] = MAP_ROWS, readBack = true): Obj {
  const opened = byQuestion(before);
  const old = groups(before, rows), next = groups(after, rows, true);
  let out: Obj | undefined;
  for (const [node, nodePath] of walk(componentsOf(after))) {
    const was = typeof node.question_id === "string" ? opened.get(node.question_id) : undefined;
    let kept = was && isObj(was.look) && (readBack || isObj(node.look)) ? withoutEchoes(was, node, partLookRows(was, rows).filter(row => !staysInField(row)), was.look) : node;
    if (Object.hasOwn(kept, "unmatched_presets")) {
      kept = { ...kept };
      delete kept.unmatched_presets;
    }
    const run = old.get(node.question_id);
    if (readBack && was && run?.shown && unchanged(run, next.get(node.question_id)) && isObj(kept.layout)) {
      const layout = { ...kept.layout };
      for (const k of ["row", "mobile"]) {
        if (isObj(was.layout) && Object.hasOwn(was.layout, k)) layout[k] = was.layout[k];
        else delete layout[k];
      }
      kept = { ...kept, layout };
      if (!was.layout && !Object.keys(layout).length) delete kept.layout;
      const join = storedJoin(was);
      if (join) kept.look = mergedLooks(kept.look, { slot: { [ROW]: join } });
      // Preserve key order too when the edit was elsewhere.
      if (same(kept, was)) kept = was;
    }
    if (kept === node) continue;
    out ??= structuredClone(after);
    const list = nodePath.slice(0, -1).reduce<unknown>((nodes, i) => (nodes as Obj[])[i]!.children, out.components) as Obj[];
    list[nodePath.at(-1)!] = { ...kept, ...(node.children !== undefined && { children: list[nodePath.at(-1)!]!.children }) };
  }
  return out ?? after;
}

/** `after` with the counting values of every part back in its field (countsInField); the same object when there is none to put back. */
export function partCountsInField(before: unknown, after: Obj, rows: readonly MapRow[] = MAP_ROWS): Obj {
  const opened = byQuestion(before);
  let out: Obj | undefined;
  for (const [node, nodePath] of walk(componentsOf(after))) {
    const kept = isObj(node.look) ? countsInField(node, partLookRows(node, rows), opened.get(node.question_id as string)) : node;
    if (kept === node) continue;
    out ??= structuredClone(after);
    const list = siblingsAt(out, nodePath) as Obj[], i = nodePath.at(-1)!;
    list[i] = { ...kept, ...(node.children !== undefined && { children: list[i]!.children }) };
  }
  return out ?? after;
}

/** True for a number the part's own setting refuses, such as 61 where the box ends at 60. */
function refusedNumber(content: unknown, { row, value, nodePath }: LookEdit): boolean {
  const [, key, field] = /^props\.dyn\.(\w+)\.(\w+)$/.exec(typeof value === "number" ? row.binding?.path ?? "" : "") ?? [];
  const stored = key && nodePath && siblingsAt(content, nodePath)[nodePath.at(-1)!];
  if (!stored) return false;
  const node = setPath(structuredClone(stored), row.binding.path!, value) as Obj & { props: { dyn: Obj } };
  const group = dynOptionGroups().find(def => def.key === key && (def.forTypes === "*" || def.forTypes.includes(String(node.type))));
  return !!group?.validate(node.props.dyn[key], node).some(issue => issue.path === field);
}

/** The keys of the stored `looks` that are the last choice of `row` and nothing else: the key the choices are about (its first one), and
 *  what that choice brought along. A value set by hand beside it stays (an inner space that is not the choice's own), and so does
 *  one that says nothing about the choice and belongs to a setting of its own as well (Width writes auto margins, Alignment too). */
function stepKeys(row: MapRow, looks: Obj | undefined, rows: readonly MapRow[]): string[] {
  const main = row.look[0], options = Object.values(row.options);
  if (!main || looks?.[main] === undefined) return [];
  const choice = options.find(option => same(option[main], looks[main])), along = Object.keys(choice ?? {}).filter(key => key !== main);
  if (!along.every(key => same(choice![key], looks[key]))) return [main];
  return [main, ...along.filter(key => options.some(option => Object.hasOwn(option, key) && !same(option[key], choice![key]))
    || !rows.some(other => other.control !== row.control && other.role === row.role && other.look.includes(key as never)))];
}

/** A Card's or a Group's height: a height that may grow in the look (look/css.ts), but a fixed one in the old field. */
const growsInLook = (row: MapRow) => (row.role === "info_card" || row.role === "group_box") && row.look.includes("size.height");

/** True when another kind of the same Text (Heading, Helper) has its own value of this setting: the old field holds one for all kinds. */
const variesByKind = (row: MapRow, looks: unknown) => !!row.role_by_node && isObj(looks) && Object.entries(looks).some(([role, own]) =>
  role !== row.role && isObj(own) && row.look.some(key => own[key] !== undefined));

/** `content` with each edit written through its row (in row order: a later control wins, as the projector reads
 *  them); the same object when no edit could be planned. A value the old field holds stays there, so that release 1 still
 *  takes the record. A refused number or bar colour stays in its old field, where
 *  the save's own check names it. Removed list items leave first, so the edits meet the list as it now is; then the list's
 *  own edits, then the rest. */
export function writePartEdits(content: Obj, edits: readonly LookEdit[], rows: readonly MapRow[] = MAP_ROWS): Obj {
  let out = content;
  const turn = (edit: LookEdit) => edit.prune ? 0 : edit.selector?.row !== undefined ? 1 : 2;
  for (const edit of [...edits].sort((a, b) => turn(a) - turn(b))) {
    const { row, value, nodePath, selector, editedRun, prune } = edit;
    if (refusedNumber(out, edit)) continue;
    if (prune && nodePath) {
      out = structuredClone(out);
      const node = siblingsAt(out, nodePath)[nodePath.at(-1)!]!, look = mergedLooks(node.look, prune);
      if (look) node.look = look;
      else delete node.look;
      continue;
    }
    const control = { id: row.control, value, ...selector };
    const node = nodePath && siblingsAt(out, nodePath)[nodePath.at(-1)!];
    const plan = (content_json: Obj) => planned({ scope: "part", targetId: "write-through", role: row.role, changes: {}, control },
      { section: { content_json }, nodePath, editedRun }, rows.map(r => rowFor(r, node)));
    const bar = selector?.row !== undefined && row.binding.fields?.find(f => f.key === "box.bar_colour" && f.path === selector.path);
    if (bar) {
      out = barColour(out, nodePath!, bar.role, plan);
      continue;
    }
    const preset = row.look_kind === "preset";
    const inField = value != null && !selector && !!node && !growsInLook(row) && !variesByKind(row, node.look)
      && same(oldFieldOf(row, node)?.stored, value);
    const requests = inField ? undefined : plan(out);
    // Also for a value no look can say (a height dragged to its own pixels, beside Small / Medium / Large): the look of the last
    // choice goes, or that one would be drawn instead of the old field.
    if (node && (inField || (!requests && !selector && preset && isObj(value)))) {
      const look = mergedLooks(node.look, Object.fromEntries(rowRoles(row).map(role => [role, Object.fromEntries((preset
        ? stepKeys(row, roleLooks(node.look, role), partLookRows(node, rows)) : rowKeys(row, role)).map(key => [key, null]))])));
      if (same(look, node.look)) continue;
      out = structuredClone(out);
      const own = siblingsAt(out, nodePath!)[nodePath!.at(-1)!]!;
      if (look) own.look = look;
      else delete own.look;
      continue;
    }
    const body = requests?.length === 1 ? requests[0]!.body as Obj : undefined;
    // Only the part's own fields: a plan that clears a section column keeps today's path (no such row today).
    if (body && Object.keys(body).length === 1 && isObj(body.content_json)) out = body.content_json;
  }
  return out;
}

/** `content` with one bar's own colour written. The plan takes it only while "A colour per bar" is on, but the colour is kept in every
 *  mode, so it is planned with that mode lent and the part's own mode put back. */
function barColour(content: Obj, nodePath: number[], role: string, plan: (content: Obj) => LookSaveRequest[] | undefined): Obj {
  const MODE = "box.bar_colour_mode", nodeOf = (c: Obj) => siblingsAt(c, nodePath)[nodePath.at(-1)!]!;
  const was = roleLooks(nodeOf(content).look, role)?.[MODE], lent = structuredClone(content);
  setPath(nodeOf(lent), `look.${role}`, { ...roleLooks(nodeOf(lent).look, role), [MODE]: "per_bar" });
  const requests = plan(lent), body = requests?.length === 1 ? requests[0]!.body as Obj : undefined;
  if (!body || Object.keys(body).length !== 1 || !isObj(body.content_json)) return content;
  const kept = roleLooks(nodeOf(body.content_json).look, role);
  if (kept) {
    if (was === undefined) delete kept[MODE];
    else kept[MODE] = was;
  }
  return body.content_json;
}

/** A choice of `row` that has no look value ("Medium", "Centre"): saved as a look alone it reads as nothing chosen. */
export function looklessChoice(row: MapRow, value: unknown): boolean {
  const key = optionKey(value);
  return value != null && Object.hasOwn(row.options, key) && !Object.keys(row.options[key]!).length;
}

/** The frame settings with such a choice: a pick there is not the same as no pick, so they also offer "Follow the
 *  template" (inspector/render.ts). The editor sends null for it. */
export const followsTemplate = (row: MapRow): boolean => row.kind === "look" && row.binding?.owner === "frame" &&
  Object.values(row.options).some(look => !Object.keys(look).length);

/** A control's id in the words of its panel, with its group: "theme-progress/look/thickness" is "Progress thickness",
 *  "theme-header/header/show-the-header" is "Show the header". The label's help text in brackets is left out. */
export function settingName(control: string): string {
  const [entry = "", ...path] = control.split("/").map(slug => slug.replace(/-/g, " "));
  if (!path.length) return entry;
  const words = path.at(-1)!.replace(/(?<=.) (e g|from site settings|must contain|icons with) .*$/, "");
  const area = entry === "theme frame" ? path.at(-2)! : entry.replace("theme ", "");
  const name = area.split(" ").some(word => word.length > 3 && words.split(" ").includes(word)) ? words
    : words.startsWith("show the ") ? words.replace("show the ", `show the ${area} `) : `${area} ${words}`;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The one field of a page-frame setting that is stored as a look. A save that merely lacks it is no reset (the planner
 *  sends such frames), so the inspector sends null for a setting the person cleared (engine.ts saveOwner). Not the logo
 *  strip: its layout has a null of its own. */
export function clearedByNull(row: MapRow): string | undefined {
  if (row.kind !== "look" || row.binding?.owner !== "frame") return;
  const homes = bindingHomes(row);
  return homes.length === 1 && !homes[0]!.includes("$row") && !homes[0]!.startsWith("brand_logos.") ? homes[0] : undefined;
}

/** Takes those nulls out of the sent frame; each is an edit that also removes the funnel's stored look. */
export function takeCleared(frame: Obj, rows: readonly MapRow[] = MAP_ROWS): LookEdit[] {
  return rows.flatMap(row => {
    const segs = clearedByNull(row)?.split(".");
    if (!segs || at(frame, segs) !== null) return [];
    for (let n = segs.length; n > 0; n--) { // the field, then the groups it leaves empty
      const parent = at(frame, segs.slice(0, n - 1)) as Obj, value = parent[segs[n - 1]!];
      if (isObj(value) && Object.keys(value).length) break;
      delete parent[segs[n - 1]!];
    }
    return [{ row, value: null }];
  });
}

const frameRows = (rows: readonly MapRow[]) => rows.filter(r => r.kind === "look" && r.role !== "" && r.binding?.owner === "frame");

/** Funnel scope (S2-B3b, the frame save): the frame-owner look controls of `after` (the frame config saved) whose old
 *  field changed from `before` (the stored one, as the editor was shown it with the funnel's own looks `looks`).
 *  `cleared`: the fields a person emptied; any other missing field was only not sent. */
export function frameLookEdits(before: unknown, after: Obj, looks: unknown, rows: readonly MapRow[] = MAP_ROWS, cleared: readonly string[] = []): LookEdit[] {
  const local = frameRows(rows), fields = controls(local, after);
  // The planner sends a raw frame after the theme PUT. Its missing echoes are not editor resets.
  const clearing = fields.some(({ source }) => {
    if (source?.row === undefined) return false;
    const path = source.path.replace("$row", String(source.row)).split(".");
    return at(before, path) != null && at(after, path) == null;
  });
  return removals(local, before, after, looks).concat(fields.flatMap(({ row, source }) => {
    const path = row.binding && "path" in row.binding ? String(row.binding.path) : "";
    const emptied = cleared.some(c => path === c || path.startsWith(c + "."));
    const edit = editOf(row, isObj(before) ? before : {}, after, looks, looks, emptied || (!clearing && source?.row !== undefined), source);
    return edit ? [{ row, ...edit }] : [];
  }));
}

/** S2-B4: the stored frame config as the editor is shown it with the funnel's own looks (the same object when none). */
export function frameReadBack(frame: Obj, looks: unknown, rows: readonly MapRow[] = MAP_ROWS, unmatched?: Set<string>): Obj {
  return readBack(frame, frameRows(rows), looks, "frame", unmatched);
}

/** S2-B4: the saved frame config without the shown fields the save sent back unchanged (the same object when none). */
export function frameWithoutEchoes(before: unknown, after: Obj, looks: unknown, rows: readonly MapRow[] = MAP_ROWS): Obj {
  const stored = isObj(before) ? before : {};
  let out = withoutEchoes(stored, after, frameRows(rows).filter(row => !outOfForce(row, looks)), looks);
  // The view leaves out a field that is out of force: a save that does not set it keeps what is stored.
  for (const row of frameRows(rows)) if (outOfForce(row, looks) && !oldFieldOf(row, after)) {
    const kept = oldFieldOf(row, stored);
    if (kept) out = setPath(structuredClone(out), bindingHomes(row)[0]!, kept.stored);
  }
  return out;
}

/** The funnel's theme_json and frame config with each frame edit written through its row. A companion may also
 *  clear a field on the funnel's own theme. undefined when no edit could be planned. `kept`: the lookless choices that
 *  something below the funnel contradicts; they stay in their frame field, or the value below would show again. */
export function writeFrameEdits(funnelId: string, theme: Obj, frame: Obj, edits: readonly LookEdit[],
  rows: readonly MapRow[] = MAP_ROWS, kept: readonly LookEdit[] = []): { theme: Obj; frame: Obj } | undefined {
  let out: { theme: Obj; frame: Obj } | undefined;
  for (const edit of edits) {
    const { row, value, selector, prune } = edit;
    const current = out ?? { theme, frame };
    if (prune) {
      out = { ...current, theme: { ...current.theme, looks: mergedLooks(current.theme.looks, prune) } };
      if (!out.theme.looks) delete out.theme.looks;
      continue;
    }
    const control = { id: row.control, value, ...selector };
    const requests = planned({ scope: "funnel", targetId: funnelId, role: row.role, changes: {}, control }, current, rows);
    if (!requests && selector?.row !== undefined) throw new Error("Choose a valid setting for an existing frame item.");
    const body = requests?.[0]?.body as Obj | undefined;
    if (!body) continue;
    const cleared = requests!.find(r => r.url.endsWith("/frame"))?.body as Obj | undefined;
    let next: Obj;
    if (isObj(body.theme_json)) next = body.theme_json;
    else if (isObj(body.looks)) {
      next = { ...current.theme };
      if (isObj(body.dyn)) next.dyn = { ...(isObj(next.dyn) ? next.dyn : {}), ...body.dyn };
      const merged = mergedLooks(current.theme.looks, body.looks as Parameters<typeof mergedLooks>[1]);
      if (merged) next.looks = merged;
      else delete next.looks;
    } else continue;
    out = { theme: next, frame: isObj(cleared?.frame_config_json) ? cleared.frame_config_json : current.frame };
    if (kept.includes(edit)) out.frame = setPath(structuredClone(out.frame), bindingHomes(row)[0]!, value);
  }
  return out;
}

/** The requests of a plan, or undefined when the planner refuses it (today's path for that control). */
function planned(change: LookChange, current: unknown, rows: readonly MapRow[]): LookSaveRequest[] | undefined {
  try {
    return saveLooks([change], { scope: change.scope, current, rows, dryRun: true }).requests;
  } catch {
    return undefined;
  }
}
