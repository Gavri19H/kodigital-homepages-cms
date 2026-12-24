// The press of "Look for the whole funnel" (D-75; PLAN-P05 W20, S0 rows 896, 1397, 1398): it writes only the funnel
// open in Studio, never a saved theme, which other funnels share.
// Pure: no I/O. funnelOwnBody is ES5, it is embedded in the editor (widgets/r6/p11.ts).
import { bindingHomes, effectiveLook, rowFor, rowRoles } from "../../look/project";
import type { MapRow } from "../../look/map/index";
import { declareElements } from "../../look/roles";
import { PART_ENTRIES } from "../../look/save";
import type { LookValues, Looks, RoleId } from "../../look/shape";
import { lookEntryOf, M02_ENTRY_SET } from "./looks";

type Obj = Record<string, any>;
/** The quote's stored area "part_looks": per part kind, its values by dotted part path. */
export type PartLooks = Record<string, Record<string, unknown>>;
const isLookObject = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** The PUT /funnels/:id/theme body that keeps `values` ({ group: { field: value } }) on the funnel itself. On a saved
 *  theme they stand beside theme_id as the funnel's own values (designs/theme.ts withFunnelOwnValues), where an object
 *  field replaces the saved theme's whole, so it starts from what the funnel shows now. `reply` = GET
 *  /funnels/:id/theme; `saved` = the saved theme's record, null when it was deleted (the funnel then has no theme). */
export function funnelOwnBody(reply: Obj, saved: Obj | null, values: Obj): { theme_json: Obj } {
  var theme = reply.theme || {};
  var ref = typeof theme.theme_id === "string";
  // Values beside a deleted theme draw nothing today, so they go with it (frame-handlers.ts putFunnelOwnDyn).
  var stored = ref ? (saved && reply.own) || {} : theme;
  var next = ref ? (saved ? { theme_id: theme.theme_id } : {}) as Obj : JSON.parse(JSON.stringify(theme));
  Object.keys(values).forEach(function (group) {
    var own = stored[group] || {}, under = (ref && saved && saved[group]) || {};
    next[group] = Object.assign({}, own);
    Object.keys(values[group]).forEach(function (field) {
      var value = values[group][field];
      next[group][field] = value && typeof value === "object"
        ? Object.assign({}, own[field] === undefined ? under[field] : own[field], value) : value;
    });
  });
  return { theme_json: next };
}

/** What a colour picked on a pop-up or on a message becomes in the funnel's look for Pop-up: the fill, and black or white text, whichever
 *  reads better on it (designs/colour.ts ownColourInk). A theme colour can change, so its text is not stored: the look draws the theme's own
 *  text for it (look/css.ts), and a stored one goes. So does the rest of the colour the funnel `had`: a second colour, values for phones and
 *  computers. `colour` null takes the funnel's colour back. Self-contained: the editor carries this function too. */
export function popupColourLook(colour: string | null, had?: Obj): Record<string, string | null> {
  var out: Record<string, string | null> = {};
  Object.keys(had || {}).forEach(function (key) { if (/^(box\.fill\.|text\.colour)/.test(key)) out[key] = null; });
  if (colour === null) return out;
  if (!/^own_[0-9a-fA-F]{6}$/.test(colour)) return Object.assign(out, { "box.fill.colour": colour, "text.colour": null });
  var parts = [4, 6, 8].map(function (at) {
    var c = parseInt(colour.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return Object.assign(out, { "box.fill.colour": "#" + colour.slice(4), "text.colour": 0.2126 * parts[0]! + 0.7152 * parts[1]! + 0.0722 * parts[2]! > 0.179 ? "#000000" : "#ffffff" });
}

export interface FunnelLookPress {
  /** Per element kind, what the funnel's own looks take; the part gives up the same keys in the same save. */
  carried: Looks;
  /** The quote's part_looks after the press; the input itself when nothing moves. */
  partLooks: PartLooks;
  /** Button and Card have no place in part_looks: true when a value of the press would be stored nowhere. */
  lost?: true;
}

function lookValueAt(record: unknown, path: string): unknown {
  let at = record;
  for (const key of path.split(".")) {
    if (!isLookObject(at) || !Object.hasOwn(at, key)) return undefined;
    at = at[key];
  }
  return at;
}

function putLookValue(record: Obj, path: string, value: unknown): void {
  const keys = path.split(".");
  let at = record;
  for (const key of keys.slice(0, -1)) at = isLookObject(at[key]) ? at[key] : (at[key] = {});
  at[keys.at(-1)!] = structuredClone(value);
}

/** Every path a row's old value can stand at. */
function oldHomesOf(row: MapRow): string[] {
  const b = row.binding;
  return [...new Set([...bindingHomes(row), ...Object.values(b?.typePaths ?? {}), ...(b?.fields ?? []).map(f => f.path),
    ...(b?.valueMap ?? []).map(e => e.path), ...(b?.owns ?? [])])].filter((p): p is string => !!p && !p.includes("$"));
}

/** What an old value draws through its row alone, as "role key". */
function rowDraws(row: MapRow, node: Obj): string[] {
  return rowRoles(row).flatMap(role =>
    Object.keys(effectiveLook(role, { old: { part: { node } }, rows: [row] })).map(key => `${role} ${key}`));
}

/** Where a part sits, nothing else: "role key" of every row that draws only that (Alignment). Never the funnel's look:
 *  one press on Email would move every other field too. A width keeps the side margins that belong to it. */
const PART_SPOT = /^\S+ place\.(left|right|above|below|offset_[xy])(@|$)/;
function spotDraws(rows: readonly MapRow[], node: Obj): Set<string> {
  return new Set(rows.filter(row => row.kind === "look").map(row => rowDraws(row, node))
    .filter(drawn => drawn.every(at => PART_SPOT.test(at))).flat());
}

/** One entry without the values whose every look key is in `replaced`. All its other values stay as stored. */
function withoutReplaced(entry: Record<string, unknown>, rows: readonly MapRow[], replaced: ReadonlySet<string>): Record<string, unknown> {
  const node: Obj = {};
  for (const [path, value] of Object.entries(entry)) putLookValue(node, path, value);
  const goes = new Set(rows.filter(row => {
    const drawn = row.kind === "look" ? rowDraws(row, node) : [];
    return drawn.length > 0 && drawn.every(at => replaced.has(at));
  }));
  // A value another setting also reads, whole or a piece of it, stays until that setting is carried too.
  const kept = rows.filter(row => !goes.has(row)).flatMap(oldHomesOf);
  const out = structuredClone(entry);
  for (const leaf of [...goes].flatMap(oldHomesOf)) {
    if (kept.some(path => path === leaf || path.startsWith(leaf + "."))) continue;
    for (const top of Object.keys(out)) {
      if (top === leaf) delete out[top];
      else if (leaf.startsWith(top + ".") && isLookObject(out[top])) {
        if (dropLookLeaf(out[top], leaf.slice(top.length + 1).split(".")) && Object.keys(out[top]).length === 0) delete out[top];
      }
    }
  }
  return out;
}

/** Deletes the leaf and every group it leaves empty; false when it was not there. */
function dropLookLeaf(record: Obj, keys: string[]): boolean {
  const [key, ...rest] = keys as [string, ...string[]];
  if (!Object.hasOwn(record, key)) return false;
  if (!rest.length) return delete record[key];
  if (!isLookObject(record[key]) || !dropLookLeaf(record[key], rest)) return false;
  if (Object.keys(record[key]).length === 0) delete record[key];
  return true;
}

function mergeLookGroups(under: Obj, over: Obj): Obj {
  const out: Obj = { ...under };
  for (const [key, value] of Object.entries(over)) out[key] = isLookObject(out[key]) && isLookObject(value) ? mergeLookGroups(out[key], value) : value;
  return out;
}

/** The press on one part. `kinds` = look/funnel-look-roles.json; `look` = the part's own values by path, as the editor
 *  sends them; `others` = the own looks of the quote's other funnels. No listed kind on the part: today's write. */
export function planFunnelLookPress(input: {
  node: Obj; look: Record<string, unknown>; kinds: readonly RoleId[]; rows: readonly MapRow[];
  partLooks: PartLooks; others: readonly (Looks | undefined)[];
}): FunnelLookPress {
  const { node, look, rows, partLooks, others } = input;
  const entry = lookEntryOf(PART_ENTRIES, node);
  if (!entry) throw new Error("This kind of part has no funnel look.");
  const own = rows.filter(r => r.entry === entry && r.binding?.owner === "part").map(r => rowFor(r, node));
  // Only what the press takes today: a part's place and its words are never the funnel's look (look-units.ts).
  const taken = (row: MapRow) => oldHomesOf(row).some(home => Object.keys(look).some(path => home === path || home.startsWith(path + ".")));
  const carried: Looks = {};
  for (const role of new Set(declareElements(entry).map(el => el.role).filter(r => input.kinds.includes(r)))) {
    const placed = own.filter(r => r.kind === "look" && rowRoles(r).includes(role));
    const movable = new Set(placed.filter(taken).map(row => rowDraws(row, node)).filter(drawn => !drawn.every(at => PART_SPOT.test(at))).flat());
    const values = effectiveLook(role, { ...(isLookObject(node["look"]) && { node: node["look"] as Looks }), old: { part: { node } }, rows: own });
    // A value set in the look panel has no old field: it is carried unless it is the part's place.
    const keep = Object.entries(values).filter(([key]) => movable.has(`${role} ${key}`) || !key.startsWith("place."));
    if (keep.length) carried[role] = Object.fromEntries(keep) as LookValues;
  }
  const keys = Object.entries(carried).flatMap(([role, values]) => Object.keys(values as LookValues).map(key => [role, key] as const));
  const stored = M02_ENTRY_SET.has(entry);
  if (!keys.length) return { carried, partLooks: stored ? { ...partLooks, [entry]: look } : partLooks };
  const here = new Set(keys.map(([role, key]) => `${role} ${key}`));
  const everywhere = new Set(keys.filter(([role, key]) => others.every(looks =>
    isLookObject(looks?.[role]) && Object.hasOwn(looks[role] as Obj, key))).map(([role, key]) => `${role} ${key}`));
  const next: PartLooks = {};
  for (const [name, values] of Object.entries(partLooks)) {
    const left = withoutReplaced(values, rows.filter(r => r.entry === name && r.binding?.owner === "part"), everywhere);
    if (Object.keys(left).length) next[name] = left;
  }
  // What this press does not carry is stored as today, beside the values of the same group that stay.
  const rest = withoutReplaced(look, own, here);
  const left = Object.keys(stored ? rest : withoutReplaced(rest, own, spotDraws(own, node))).length > 0;
  if (left && stored) next[entry] = mergeLookGroups(next[entry] ?? {}, rest);
  return { carried, partLooks: next, ...(left && !stored && { lost: true as const }) };
}
