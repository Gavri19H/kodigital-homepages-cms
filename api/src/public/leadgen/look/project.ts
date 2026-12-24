// The stored-value projector (draw-api v1 §2–§4, §6): the one place that answers "what is this role's look here, and
// where does each value come from". Owner: "the sections are, in the CMS logic, a designless card, and the theme
// define the design language" — a role's look is read from the part, the funnel's own theme and the saved theme.
// Precedence per (role, key): part > funnel's own > saved theme > design default (absent = not in the result). At each
// level the new key (node.look / theme_json.looks / ThemeRecord.looks) wins over that level's old fields, read through
// the mapping rows. Projection is in memory only (CONTRACT §6 rule 2): old fields stay where they are.
//
// DECISION: a row's `options` keys are the STORED value of the old field (what is in the data, e.g. "sharp"), not the
// editor label ("Square"). A non-string stored value is keyed by its JSON text (true → "true", 12 → "12").
//
// Old field → look value, per `kind: "look"` row of the role whose binding owner the level holds (OWNERS):
//   Read the type-specific or ordinary binding path, or the owned paths of a pathless widget (X64).
//   An option's own path (C6) requires its exact stored value. Approved $row fields keep the authored indices.
//   preset row: applies options[<stored value>] (look key → look value); no such option = nothing.
//   value, state and motion rows: options[<stored value>] when present, else convert the old value for each `look` key.
//   `desktop: true` rows write "<key>@desktop". Within one level a later row (catalogue order) wins over an earlier
//   one: exact controls follow the presets they refine (theme.ts: shape.radius_px ?? corners preset).
// Every value (new key or projected) is checked with validateLook at its level; a failing value is dropped (never
// drawn, no throw) and the next source in precedence order may supply the key.
// Pure: no I/O; runs in the Worker, the editor and tests.
import { isTextSizePx } from "../components/typography";
import { isFunnelColour, ownColourHex } from "../designs/colour";
import { PART_LOOK_TYPES, lookEntryOf } from "../dynamic/r6-m02/looks";
import { bindingFields, companionTargets, indexedField, isRowMembership, primaryPath, rowDestinations, rowLookKey, withDestination } from "./binding-fields";
import type { MapRow } from "./map/index";
import {
  LOOK_SHAPE, parseLookKey, validateLook,
  type LookKey, type LookScope, type LookSpec, type LookValue, type LookValues, type Looks, type RoleId,
} from "./shape";
import shape from "./shape.v2.json";
export { companionTargets, rowLookKey } from "./binding-fields";

// The first key excludes each remaining key, which can coexist with one another.
const partners = new Map<LookKey, LookKey[]>();
const replacing = new Map<LookKey, LookKey[]>();
/** The page draws this value in its own markup, not by a style rule. */
export function drawnInMarkup(key: LookKey): boolean {
  return (LOOK_SHAPE.values[key] as { reader?: string } | undefined)?.reader === "markup";
}
for (const group of shape.exclusive_pairs) {
  // A value drawn by the page's own markup counts at every width, so it excludes the others at every width.
  if (drawnInMarkup(group[0]!)) {
    const others = group.slice(1).flatMap(other => ["", shape.phone.suffix, shape.desktop.suffix].map(suffix => other + suffix));
    partners.set(group[0]!, others);
    // The other way only a value for every width does: one for the computer or the phone leaves the rest of the page as it is.
    for (const other of group.slice(1)) partners.set(other, [group[0]!]);
    for (const suffix of ["", shape.phone.suffix, shape.desktop.suffix]) for (const other of group.slice(1)) {
      replacing.set(other + suffix, [group[0]!, ...group.slice(1).flatMap(key => suffix ? [key, key + suffix] : [key])]);
    }
    continue;
  }
  for (const suffix of ["", shape.phone.suffix, shape.desktop.suffix]) {
    const key = group[0]! + suffix;
    const others = group.slice(1).map(other => other + suffix);
    partners.set(key, others);
    for (const other of others) partners.set(other, [key]);
  }
}

export function exclusivePartners(key: LookKey): readonly LookKey[] {
  return partners.get(key) ?? [];
}

/** The looks that take the place of a width a level below draws (the page template's number): the choice drawn in the
 *  markup, and a width for the same screens, the key itself included. Empty for every other key. */
export function replacedBy(key: LookKey): readonly LookKey[] {
  return replacing.get(key) ?? [];
}

/** The old-field records of one level, as stored today: the part's component node and section record, the funnel's
 *  (or saved) theme record and the funnel's frame config. */
export type OldFieldSource = { node?: unknown; theme?: unknown; frame?: unknown; section?: unknown };

/** Everything stored for one place: the new looks at each level, the old-field records at each level, the rows. */
export interface StoredLooks {
  savedTheme?: Looks;
  funnelTheme?: Looks;
  node?: Looks;
  old?: { part?: OldFieldSource; funnel?: OldFieldSource; theme?: OldFieldSource };
  rows: readonly MapRow[];
}

/** Where an effective value comes from: a new key at a level, or an old field (`control` = its row) at `level`. */
export interface LookSource {
  from: LookScope | "old";
  level?: LookScope;
  control?: string;
}

/** The ends of a key that counts for one kind of screen alone. */
const WIDTHS = ["@phone", "@desktop"];
/** Highest precedence first. */
const LEVELS: readonly LookScope[] = ["part", "funnel", "theme"];
const NEW: Readonly<Record<LookScope, (s: StoredLooks) => Looks | undefined>> = {
  part: s => s.node, funnel: s => s.funnelTheme, theme: s => s.savedTheme,
};
/** Which binding owners each level holds, and in which record of its OldFieldSource (the same reading as saveLooks
 *  and dyn-look-i3-one-owner). Owner "theme" inside the funnel's own theme_json = its dyn.* paths only (C-34).
 *  Other owners (quote-area:*, offer, …) are not look storage. */
const OWNERS: Readonly<Record<LookScope, Readonly<Record<string, keyof OldFieldSource>>>> = {
  part: { part: "node", section: "section" },
  funnel: { "funnel-theme": "theme", theme: "theme", frame: "frame" },
  theme: { theme: "theme" },
};
const SHORT_HEX = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;

/** The shape rule of a stored look key (desktop twin included); undefined for an unknown key. */
export function lookSpecOf(key: LookKey): LookSpec | undefined {
  const info = parseLookKey(key);
  if (!info) return undefined;
  const name = info.base.split(".")[2] ?? "";
  if (info.group === "state") return LOOK_SHAPE.states.values[name];
  if (info.group === "motion") return LOOK_SHAPE.motion.values[name];
  return LOOK_SHAPE.values[info.afterRole ? "place.above_after.<role>" : info.base];
}

/** Convert a direct old value for both projection and control saves. Explicit options already use look units.
 *  For a colour rule, own_xxxxxx becomes #xxxxxx and a short #rgb becomes #rrggbb (S2-lead ruling on 3.6a).
 *  An inexact unit conversion returns undefined so validation rejects it without resetting the key. */
export function oldToLook(value: unknown, spec: LookSpec | undefined, factor?: number): unknown {
  if (factor !== undefined) {
    if (typeof value !== "number" || !Number.isFinite(factor) || factor === 0) return undefined;
    const product = value * factor;
    // 1.001 * 1000 falls just below 1001. Accept a whole unit only if it recovers the exact old number.
    const scaled = typeof spec === "object" && spec.int ? Math.round(product) : product;
    if (!Number.isFinite(scaled) || scaled / factor !== value) return undefined;
    value = scaled;
  }
  // A value stored as "<n>px" text with no bare-number form (size.width, size.height): an old number is that many px.
  const alts = typeof spec === "object" ? spec.oneOf ?? [] : [];
  const pxText = typeof spec === "object" && !!spec.stored?.includes('"<n>px"')
    && alts.some(a => typeof a === "object" && a.px !== undefined) && !alts.some(a => typeof a === "object" && a.num !== undefined);
  if (pxText && typeof value === "number" && Number.isFinite(value)) return `${value}px`;
  const colour = spec === "colour" || (typeof spec === "object" && !!spec.oneOf?.includes("colour"));
  if (!colour || typeof value !== "string") return value;
  const short = SHORT_HEX.exec(value);
  return ownColourHex(value) ?? (short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : value);
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const optionKey = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);

/** The single value at a dotted path; undefined when absent, null, or the path walks list rows ($row). */
function readPath(record: unknown, path: string): unknown {
  let at = record;
  for (const seg of path.split(".")) {
    if (seg === "$row" || at === null || typeof at !== "object" || !Object.hasOwn(at, seg)) return undefined;
    at = (at as Record<string, unknown>)[seg];
  }
  return at ?? undefined;
}

/** Only called with a proved item path. A different block type can still carry a stale list style. */
export function* itemMembers(record: unknown, path: string) {
  const [prefix, leaf] = path.split(".$row.");
  const list = readPath(record, prefix!);
  if (!Array.isArray(list)) return;
  for (const [index, item] of list.entries()) {
    if (!Object.hasOwn(list, index) || !isObj(item) || (leaf === "list_style" && item.type !== "list")) continue;
    yield { index, item, leaf: leaf!, path: path.replace("$row", String(index)) };
  }
}

function validItem(role: RoleId, key: LookKey, level: LookScope, index: number, value: unknown): value is LookValue {
  return value != null && !validateLook({ [role]: { [key]: { items: { [index]: value } } } }, level).length;
}

/** The panel supplies the node itself. A separately cloned save record can still be located by its
 *  section-unique question_id. Never search by row id, which may recur in another container. */
function siblingPosition(node: Record<string, unknown>, section: unknown) {
  let content = readPath(section, "content_json") ?? section;
  if (typeof content === "string") {
    try { content = JSON.parse(content); } catch { return; }
  }
  const roots = readPath(content, "components");
  if (!Array.isArray(roots)) return;
  const lists = new Set<unknown[]>([roots]);
  let match: { list: unknown[]; index: number } | null | undefined;
  for (const list of lists) {
    for (const [index, item] of list.entries()) {
      if (item === node) return { list, index };
      if (!isObj(item)) continue;
      if (typeof node.question_id === "string" && node.question_id && item.question_id === node.question_id) {
        match = match === undefined ? { list, index } : null;
      }
      if (Array.isArray(item.children)) lists.add(item.children);
    }
  }
  return match;
}

// content-schema imports the look API. Keep the bound checked without a runtime import cycle.
const MAX_ROW_MEMBERS: typeof import("../components/content-schema").LEADGEN_MAX_ROW_MEMBERS = 3;
// As in the part save plan, the inspector also offers placement on the button.
const PART_ENTRIES = { ...PART_LOOK_TYPES, ContinueButton: "part-button" };

function legacyJoin(node: unknown, section: unknown) {
  const id = readPath(node, "layout.row");
  if (!isObj(node) || typeof id !== "string" || !id) return;
  const at = siblingPosition(node, section);
  if (!at) return;
  const { list, index } = at;
  const member = (item: unknown) => {
    const slot = readPath(item, "look.slot");
    return readPath(item, "layout.row") === id && !(isObj(slot) && slot["place.row"] === "own");
  };
  if (!member(node) || !member(list[index]) || !member(list[index + 1])) return;
  let first = index, last = index + 1;
  while (member(list[first - 1])) first--;
  while (member(list[last + 1])) last++;
  if (last - first + 1 > MAX_ROW_MEMBERS) return;
  return list.slice(first, last + 1).some(n => readPath(n, "layout.mobile") === "keep") ? "with_next_keep" : "with_next";
}

/** Paths that accept the control's value directly. An option path listed in owns still requires
 *  its option's value. On an ordinary binding, owns is used only for clearing. */
export function bindingHomes(row: MapRow, record?: unknown): readonly string[] {
  const b = row.binding;
  if (!b) return [];
  const home = primaryPath(b, record);
  return home ? [home] : (b.owns ?? []).filter(p => p && !b.valueMap.some(e => e.path === p));
}

/** The old field's stored value for `row` in `record`, or undefined. */
function storedValue(row: MapRow, record: unknown, read: (path: string) => unknown): unknown {
  for (const path of bindingHomes(row, record)) {
    const at = read(path);
    if (at !== undefined) return at;
  }
  for (const e of row.binding?.valueMap ?? []) {
    if (!e.path || e.stored == null) continue;
    const there = read(e.path);
    if (there !== undefined && JSON.stringify(there) === JSON.stringify(e.stored)) return there;
  }
  return undefined;
}

/** The row as `node` draws it: the element follows the kind of text (role_by_node). A Text part without a kind is a heading
 *  (components/presets.ts renderTextBlock). Without a node, or with a node of no known type, the row stays as stored. */
export function rowFor(row: MapRow, node: unknown): MapRow {
  if (!row.role_by_node || !isObj(node) || typeof node.type !== "string") return row;
  const kind = isObj(node.props) && typeof node.props.role === "string" ? node.props.role : "heading";
  const role = Object.hasOwn(row.role_by_node, kind) ? row.role_by_node[kind]! : row.role;
  if (role === row.role) return row;
  const fields = row.binding.fields?.map(f => f.role === row.role ? { ...f, role } : f);
  return { ...row, role, ...(fields && { binding: { ...row.binding, fields } }) };
}

/** Each role a row can supply, once, even when several constants share a destination. */
export function rowRoles(row: MapRow): RoleId[] {
  return row.binding?.fields || row.companions || row.with ? [...new Set(rowDestinations(row).map(t => t.role))] : [row.role];
}

export function legacyValues(row: MapRow, stored: unknown): LookTarget[] {
  // A stored number the page never drew as the text's size (dynamic/l3/options.ts) is none here either.
  if (row.control === "part-text/style/exact-size" && !isTextSizePx(stored)) return [];
  const key = optionKey(stored);
  const option = Object.hasOwn(row.options, key) ? row.options[key] : undefined;
  const pairs: [LookKey, unknown][] = option ? Object.entries(option)
    : row.look_kind === "preset" ? [] : row.look.map(k => [k, oldToLook(stored, lookSpecOf(k), row.factor)]);
  return pairs.map(([k, value]) => ({ role: row.role, key: rowLookKey(row, k), value }));
}

export interface LookTarget { role: RoleId; key: LookKey; value: unknown;
  /** It stands only because the second setting stores nothing. */
  absent?: boolean }

/** `value` with "same" and "$with" replaced, also inside a value; undefined when a part of it has no value. */
function filledIn(value: unknown, by: Readonly<Record<string, unknown>>): unknown {
  if (typeof value === "string" && Object.hasOwn(by, value)) return by[value];
  if (!isObj(value)) return value;
  const entries = Object.entries(value).map(([k, v]) => [k, filledIn(v, by)] as const);
  return entries.some(([, v]) => v === undefined) ? undefined : Object.fromEntries(entries);
}

/** The one reader of MapRow.with (S0 line 1584; PLAN-P05 §3.2): `own` = what the control's stored value supplies by itself,
 *  `second` = the old value at another path, `shown` = what the editor shows there when no old value is left. An entry
 *  that applies wins over the control's own value for the same key; with `sum` its number is added to it. */
export function withTargets(row: MapRow, stored: unknown, own: readonly LookTarget[], second: (path: string) => unknown,
  shown: (path: string) => unknown = () => undefined): LookTarget[] {
  if (!row.with || stored == null) return [...own];
  const option = optionKey(stored);
  const entries = row.with.filter(w => !w.for_options || w.for_options.includes(option));
  const direct = (raw: unknown, key: LookKey) => raw === undefined ? undefined : oldToLook(raw, lookSpecOf(key), row.factor);
  const source = entries.map(w => typeof w.path === "string" ? second(w.path) ?? shown(w.path) : undefined).find(raw => raw !== undefined);
  // In an option only "$with" stands for another value: "same" would be the option's own name.
  const out: LookTarget[] = own.map(t => ({ ...t, value: filledIn(t.value, { $with: direct(source, t.key) }) }));
  for (const w of entries) {
    const paths = typeof w.path === "string" ? [w.path] : w.path;
    const raw = paths.map(second).find(v => v !== undefined);
    const other = raw ?? (typeof w.path === "string" ? shown(w.path) : undefined);
    const state = other === undefined ? undefined : w.values && Object.hasOwn(w.values, optionKey(other)) ? w.values[optionKey(other)] : w.any;
    const absent = raw === undefined && state === undefined;
    for (const [name, given] of Object.entries((absent ? w.absent : state) ?? {})) {
      const { role, key } = withDestination(row, name);
      const at = out.findIndex(t => t.role === role && t.key === key), before = out[at]?.value;
      let value = filledIn(given, { same: direct(stored, key), $with: direct(other, key) });
      if (value === undefined) continue;
      if (w.sum && typeof value === "number" && typeof before === "number") value += before;
      const target = { role, key, value, ...(absent && { absent }) };
      if (at < 0) out.push(target);
      else out[at] = target;
    }
  }
  return out.filter(t => t.value !== undefined);
}

/** The first old value at `path` in the records of one level, the control's own record first. */
export const secondIn = (records: readonly unknown[]) => (path: string): unknown =>
  records.map(record => readPath(record, path)).find(value => value !== undefined);

/** Read every independent leaf before adding constants so a primary always wins a collision. */
function project(row: MapRow, record: unknown, role = row.role, level: LookScope = row.binding?.owner === "frame" ? "funnel" : "part",
  join?: ReturnType<typeof legacyJoin>, records: readonly unknown[] = [record]) {
  const dynOnly = level === "funnel" && row.binding?.owner === "theme";
  const membership = isRowMembership(row.binding);
  const read = (path: string) => {
    if (membership) return path === "layout.row" ? join : undefined;
    return dynOnly && !path.startsWith("dyn.") ? undefined : readPath(record, path);
  };
  let stored: unknown;
  let primary: LookTarget[] = [];
  if (row.binding?.fields?.length) {
    for (const source of bindingFields(row, record)) {
      const convert = (raw: unknown) => source.values(raw, key => oldToLook(raw, lookSpecOf(key), row.factor));
      if (source.path.includes(".$row.")) {
        // Each approved list path has exactly one destination. An invalid leaf cannot erase a sibling.
        const { role: target, key } = source.fields[0]!;
        const items: Record<string, LookValue> = {};
        for (const { index, item, leaf } of itemMembers(record, source.path)) {
          const raw = readPath(item, leaf);
          if (key === "box.bar_colour" && !isFunnelColour(raw)) continue;
          const value = convert(raw)?.[0]?.value;
          if (!validItem(target, key, level, index, value)) continue;
          stored ??= raw;
          items[index] = value;
        }
        if (Object.keys(items).length) primary.push({ role: target, key, value: { items } });
        continue;
      }
      const raw = read(source.path);
      const values = convert(raw);
      if (!values) continue;
      stored ??= raw;
      primary.push(...values);
    }
  } else {
    stored = storedValue(row, record, read);
    // With an empty list of fields every value comes from the second setting.
    if (stored !== undefined && !row.binding?.fields) primary.push(...legacyValues(row, stored));
  }
  if (stored === undefined) return;
  primary = withTargets(row, stored, primary, secondIn(records));
  // Take-out is a write shortcut. Only a mapping that supplies the actual join can be its source.
  if (membership && !primary.some(t => t.role === "slot" && t.key === "place.row" && t.value === join)) return;
  const out = primary.filter(t => t.role === role).map(t => [t.key, t.value] as const);
  if (row.companions && primary.some(t => !validateLook({ [t.role]: { [t.key]: t.value } }, level).length)) {
    for (const target of companionTargets(row, level)) {
      if (target.role === role && !out.some(([k]) => k === target.key)) out.push([target.key, target.value]);
    }
  }
  return { stored, out, primary };
}

/** What the old field of `row` draws now, its second setting included, on every role. */
export function drawnTargets(row: MapRow, record: unknown, level: LookScope, records: readonly unknown[]): readonly LookTarget[] {
  return project(row, record, row.role, level, undefined, records)?.primary ?? [];
}

/** S2-B3/B4: `row`'s old field in `record` as this file reads it: the stored value (a valueMap entry's `stored` when it
 *  is kept at its own path) and the look values for row.role; undefined when the record holds none.
 *  For explicit fields, stored names the first populated leaf and look combines all leaves for row.role. */
export function oldFieldOf(row: MapRow, record: unknown): { stored: unknown; look: LookValues } | undefined {
  const result = project(row, record);
  return result && { stored: result.stored, look: Object.fromEntries(result.out) as LookValues };
}

/** First valid value per key or item. A mixed key reports its highest-precedence contributor. */
function walk(role: RoleId, src: StoredLooks): Map<LookKey, { value: LookValue; source: LookSource }> {
  const out = new Map<LookKey, { value: LookValue; source: LookSource }>();
  const excluded = new Map<LookKey, LookScope>();
  const offer = (key: LookKey, value: unknown, level: LookScope, source: LookSource) => {
    const prior = out.get(key);
    const indexed = indexedField(role, key);
    if (indexed?.scope === level) {
      if (!isObj(value) || !isObj(value.items) || Object.keys(value).length !== 1) return;
      const record = level === "part" ? src.old?.part?.node : src.old?.funnel?.frame;
      let items = value.items;
      if (source.from !== "old" && record !== undefined) {
        items = {};
        for (const { index } of itemMembers(record, indexed.path)) {
          if (!Object.hasOwn(value.items, index)) continue;
          const item = value.items[index];
          if (validItem(role, key, level, index, item)) items[index] = item;
        }
      }
      if (prior) {
        if (!isObj(prior.value) || !isObj(prior.value.items)) return;
        items = { ...items, ...prior.value.items };
      }
      value = { items };
    } else if (prior) return;
    if (validateLook({ [role]: { [key]: value } }, level, true).length) return;
    // Even a hidden funnel choice blocks its theme partners. Keep same-level companions together.
    for (const other of exclusivePartners(key)) if (!excluded.has(other)) excluded.set(other, level);
    if (excluded.has(key) && excluded.get(key) !== level) return;
    out.set(key, { value: value as LookValue, source: prior?.source ?? source });
  };
  const rows = src.rows.map(r => rowFor(r, src.old?.part?.node)).filter(r => r.kind === "look" && rowRoles(r).includes(role));
  for (const level of LEVELS) {
    const looks = NEW[level](src);
    const own = looks && Object.hasOwn(looks, role) ? looks[role] : undefined;
    if (isObj(own)) for (const [key, value] of Object.entries(own)) offer(key, value, level, { from: level });
    const old = src.old?.[level];
    if (!old) continue;
    const join = level === "part" && role === "slot" && old.section && !out.has("place.row")
      && rows.some(row => isRowMembership(row.binding)) ? legacyJoin(old.node, old.section) : undefined;
    // The panel passes all entries. Shared paths can have different presets on different parts.
    const entry = level === "part" && isObj(old.node) ? lookEntryOf(PART_ENTRIES, old.node) : null;
    const hasOwnJoin = join && entry && rows.some(r => r.entry === entry && isRowMembership(r.binding));
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]!;
      if (entry && row.binding?.owner === "part" && row.entry !== entry) {
        // An isolated binding can explicitly target this type without the node's subtype selector.
        const typeOverride = src.rows.length === 1 && primaryPath(row.binding, old.node) !== row.binding.path;
        const sharedJoin = !hasOwnJoin && isRowMembership(row.binding);
        if (!typeOverride && !sharedJoin) continue;
      }
      const field = OWNERS[level][row.binding?.owner ?? ""];
      if (!field) continue;
      const record = old[field];
      if (record === undefined || record === null) continue;
      const result = project(row, record, role, level, join, [record, ...Object.values(old)]);
      if (!result) continue;
      for (const [key, value] of result.out) offer(key, value, level, { from: "old", level, control: row.control });
      if (row.replaces && (out.get(row.replaces)?.value === "own" || result.out.some(([key]) => out.get(key)?.source.control === row.control))) {
        for (const key of [row.replaces, ...row.look.flatMap(name => WIDTHS.map(end => name + end)), ...WIDTHS.map(end => row.replaces + end)]) {
          if (!excluded.has(key)) excluded.set(key, level);
        }
      }
    }
  }
  return out;
}

/** The effective look of `role` at one place: every key some level supplies, by precedence; design default = absent.
 *  The panel's view (old fields included through the mapping); old fields still draw through today's code. */
export function effectiveLook(role: RoleId, src: StoredLooks): LookValues {
  const out: LookValues = {};
  for (const [key, { value }] of walk(role, src)) out[key] = value;
  return out;
}

/** Where each value of effectiveLook(role, src) comes from (S6 "different here": grey theme values, dot changed ones). */
export function lookSources(role: RoleId, src: StoredLooks): Record<LookKey, LookSource> {
  const out: Record<LookKey, LookSource> = {};
  for (const [key, { source }] of walk(role, src)) out[key] = source;
  return out;
}
