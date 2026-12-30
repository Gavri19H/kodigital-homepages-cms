// The theme look panel's model (CONTRACT §8 F1, draw-api v1 §4, §10 CR-S6-1). Owner: "the sections are, in the CMS
// logic, a designless card, and the theme define the design language" — the panel lists the page's element kinds
// (roles that have elements) and gives each one look with the tabs Box, Text, Size, Placement, States and Motion.
// Everything here is read from the look shape, the role files and the mapping rows: no per-part look code, no second
// stored field. Pure: no I/O. The browser draws it with lookTabs (shell.ts); the plan route (plan-route.ts) sends it.
import { THEME_RECORD_FONT_NAMES } from "../../../public/leadgen/designs/theme";
import { indexedField, isRowMembership } from "../../../public/leadgen/look/binding-fields";
import { MAP_ROWS, columnReadRow, rowsForKey, type MapRow } from "../../../public/leadgen/look/map/index";
import { motionChoices, motionPlayed } from "../../../public/leadgen/look/motion-played";
import { exclusivePartners, lookSpecOf } from "../../../public/leadgen/look/project";
import { ROLES, roleById } from "../../../public/leadgen/look/roles";
import type { LookChanges } from "../../../public/leadgen/look/save";
import {
  LOOK_SHAPE, RADIUS_STEPS, SPACE_STEPS, STATE_NAMES, frameMarkup, lookKeyOffered, lookSpecOn, lookValidator, parseLookKey,
  type LookGroup, type LookScope, type LookSpec, type LookValue, type LookValues, type RoleId, type StateName,
} from "../../../public/leadgen/look/shape";

/** How one look value is edited. `number.text`: stored as "<n><unit>" text ("24px", "50%", "1.3x"), else a number. */
export type LookControl =
  | { kind: "colour"; roles: readonly string[] }
  | { kind: "select"; curve?: boolean; options: readonly string[] }
  | { kind: "toggle" }
  | { kind: "number"; unit: string; min: number; max: number; step: number; text: boolean }
  | { kind: "switch"; alts: readonly LookControl[] }
  | { kind: "object"; fields: Readonly<Record<string, LookControl>> };

export interface LookPanelKey { key: string; label: string; control: LookControl }
/** A preset row's chips: each option writes its look values (the same keys the tab edits). `field` = the key whose exact
 *  field stands beside the chips. `pair` = [the chips' key, the exact key that replaces it]: the one set last is kept, and
 *  the chips' key has no row of its own when `field` is the exact key. */
export interface LookPanelPreset {
  control: string; label: string; options: { label: string; values: LookValues }[];
  field?: string; pair?: readonly [string, string];
}
export interface LookPanelTab { group: LookGroup; label: string; keys: LookPanelKey[]; presets: LookPanelPreset[] }
/** One element kind's look: its tabs in fixed order; `states` = the states its role file declares. */
export interface LookPanelRole {
  role: RoleId; label: string; states: StateName[]; tabs: LookPanelTab[];
  /** Key → the keys that are the same choice in another form (shape.v2.json exclusive_pairs), without "@desktop". */
  rivals: Record<string, readonly string[]>;
  /** @deprecated Older callers may still supply step values. The panel ignores them. */
  drawn?: Record<string, Record<string, LookValues>>;
  /** Funnel scope, whose values hold every level: what the funnel itself stores, and what the levels below draw. */
  levels?: ShadowLevels;
}

/** A level's stored look and the look below it. `steps`: the numbers of each shadow step. `cards`: the numbers the funnel's own
 *  Cards shadow draws, on every width, in the place of what is below. `was`: the level's own step a number took the place of in this visit.
 *  `stored`: the level's own look as last read from the server; an edit of this visit is taken back to it. */
export interface ShadowLevels {
  own: LookValues; below: LookValues; steps: Record<string, LookValues>; cards?: LookValues; was?: Record<string, LookValue>; stored?: LookValues;
}

/** The numbers of the design's shadow steps: a card's own chips. */
export const SHADOW_STEPS = MAP_ROWS.find(row => row.control === "part-card/style/shadow")!.options as Record<string, LookValues>;

/** Everything one edit of a shadow value changes (null = taken away); undefined for another key. Over a step of a level below, a
 *  number is stored whole: the others from the shadow drawn now, and "own" in the step's place, so that the page draws the numbers.
 *  Reset of something of this visit gives the stored value back; else a number gets the value below it back; when none differs any more, the numbers and the mark go. A step replaces both.
 *  Runs in the browser too (embedFn): ES5, nothing from outside. */
export function shadowEdit(key: string, value: any, levels: ShadowLevels): Record<string, any> | undefined {
  var at = /^box\.shadow\.(step|x|y|blur|spread|colour)(@\w+)?$/.exec(key);
  if (!at) return undefined;
  var STEP = "box.shadow.step", size = at[2] || "", mark = STEP + size, out: Record<string, any> = {};
  var own: Record<string, any> = levels.own, below: Record<string, any> = levels.below, steps = levels.steps;
  var names = ["x", "y", "blur", "spread", "colour"].map(function (name) { return "box.shadow." + name; });
  var was: Record<string, any> = levels.was = levels.was || {}, marked = own[mark] === "own", over = steps[below[mark]] || steps[below[STEP]];
  /** What this size draws without its own number. */
  function under(name: string, end: string): any {
    var line = steps[own[STEP + end]] || (own[STEP + end] === "own" && steps[was[STEP + end]]) || (!end && levels.cards) || (!levels.cards && steps[below[STEP + end]]);
    if (line || !end) return (line || below)[name];
    if (!levels.cards && below[name + end] !== undefined) return below[name + end];
    return own[STEP] === "own" ? own[name] : under(name, "");
  }
  var stored: Record<string, any> | undefined = levels.stored, back = !!stored && value === null && own[key] !== undefined && own[key] !== stored[key];
  out[key] = back && stored![key] !== undefined ? stored![key] : value;
  if (key === mark) {
    if (back) names.forEach(function (name) { if (own[name + size] !== stored![name + size]) out[name + size] = stored![name + size] ?? null; });
    else if (marked) names.forEach(function (name) { if (own[name + size] !== undefined) out[name + size] = null; });
    delete was[mark];
  } else if (value !== null) {
    if (marked) return out;
    if (!over) {
      // Cards hid the theme's values for one width; five numbers of the funnel's own in its place go on hiding them.
      if (levels.cards && !size && names.every(function (name) { return name === key || own[name] !== undefined; })
        && Object.keys(below).some(function (name) { return /^box\.shadow\..*@/.test(name); })) out[mark] = "own";
      return out;
    }
    names.forEach(function (name) {
      var full = name + size, rest = under(name, size);
      if (full !== key && own[full] === undefined && rest !== undefined) out[full] = rest;
    });
    if (own[mark] !== undefined) was[mark] = own[mark];
    out[mark] = "own";
  } else if (back) {
    if (stored![key] === undefined && marked) out[key] = under(key.slice(0, key.length - size.length), size) ?? null;
    // Nothing of this visit is left in what is drawn: the record is the stored one again, without the numbers filled in.
    if (names.every(function (name) {
      var full = name + size, now = full === key ? out[key] : own[full], before = stored![full];
      return before !== undefined ? now === before : now === undefined || now === null || now === under(name, size);
    })) names.concat(STEP).forEach(function (name) {
      var full = name + size;
      if (own[full] !== stored![full]) out[full] = stored![full] ?? null; else delete out[full];
    });
  } else if (marked) {
    if (over) out[key] = under(key.slice(0, key.length - size.length), size);
    if (out[key] === undefined) out[key] = null;
    if (names.every(function (name) {
      var full = name + size, now = full === key ? out[key] : own[full];
      return over ? now === under(name, size) : now === undefined || now === null;
    })) {
      names.forEach(function (name) { out[name + size] = null; });
      out[mark] = was[mark] || null;
      delete was[mark];
    }
  } else if (levels.cards && !size && own[key] === undefined && !(stored && (stored[key] !== undefined || stored[mark] !== undefined))) {
    // The Cards shadow goes, and with it the single numbers the funnel stored on it: alone they would draw a halo.
    delete levels.cards;
    var left = levels.stored = Object.assign({}, stored);
    names.forEach(function (name) { if (own[name] === undefined) out[name] = null; }); // all of them came from Cards
    ["", "@phone", "@desktop"].forEach(function (end) {
      var held = names.filter(function (name) { return own[name + end] !== undefined; });
      if (held.length < 5 && own[STEP + end] === undefined) held.forEach(function (name) {
        out[name + end] = null;
        delete left[name + end]; // gone for good: a later edit is not taken back to it
      });
    });
  }
  return out;
}

/** The same for a save that does not come from the panel (a copied look, "Use for whole funnel"): its numbers get what their
 *  size needs. A save that names the step itself stays as it is, and so does what the panel only took back. */
export function shadowChanges(changes: LookChanges, levels: ShadowLevels, takenBack: readonly string[] = []): LookChanges {
  const out: LookChanges = {}, own = { ...levels.own }, at = { ...levels, own };
  for (const [key, value] of Object.entries(changes)) {
    const size = key.slice(key.split("@")[0]!.length);
    const edit = !takenBack.includes(key) && !Object.hasOwn(changes, "box.shadow.step" + size) && shadowEdit(key, value, at);
    for (const [k, v] of Object.entries(edit || { [key]: value })) {
      if (k !== key && Object.hasOwn(changes, k)) continue;
      out[k] = v;
      if (v === null) delete own[k]; else own[k] = v;
    }
  }
  return out;
}

export const LOOK_TABS: readonly { group: LookGroup; label: string }[] = [
  { group: "box", label: "Box" }, { group: "text", label: "Text" }, { group: "size", label: "Size" },
  { group: "place", label: "Placement" }, { group: "state", label: "States" }, { group: "motion", label: "Motion" },
];

const RESOLVE = lookValidator(LOOK_SHAPE).resolve;
const AFTER = "place.above_after.";
const DESKTOP = LOOK_SHAPE.desktop.suffix;
const optionKey = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The element kinds the panel lists: roles that have elements, in shape order (reserved roles are not listed). */
export function lookPanelKinds(): { role: RoleId; label: string }[] {
  return ROLES.filter(def => def.elements.length > 0).map(def => ({ role: def.id, label: def.label }));
}

// R-i (CONTRACT §6 rule 2 "Each value is stored once."): map files and role names whose rows write an element kind's
// values while the row's role field does not name that kind (the role field never names page or header_row). A file
// link adds that file's empty-role rows; a role link adds that role's rows; `control` narrows either to matching ids.
const KIND_LINKS: readonly { entry?: string; role?: string; control?: RegExp; kind: RoleId }[] = [
  { entry: "theme-header", kind: "header_row" },
  { entry: "theme-fonts", kind: "headline" },
  // Four old controls stay in the editor while no look draws them (S0, REQUESTS 1933 and 2207): the pull-up here, and
  // part-number's selected-unit-background, switch-text-size and switch-text-weight, which are not linked to unit_switch.
  // Text's count-up switch is no look value: it stays in the editor beside a stored look.
  { entry: "part-text", control: /^(?!.*\/(?:pull-up-over-the-part-above|count-up-when-shown)$)/, kind: "headline" },
  // Inline highlights inherit the heading size scaled by the body text controls.
  { entry: "theme-fonts", control: /^theme-fonts\/sizes\/body-text-size(?:-exact)?$/, kind: "highlight" },
  // The page background group's own rows (not its content-area or back-button sub-groups).
  { entry: "theme-frame", control: /^theme-frame\/background\/[^/]+$/, kind: "page" },
  { role: "frame_background", control: /^theme-frame\/background\/(colour|style)$/, kind: "page" },
  { role: "frame_background", control: /\/content-area\/width-on-desktop$/, kind: "column" },
  // The tick is drawn on the answer card (its picked state).
  { role: "answer_tick", kind: "answer_card" },
];

/** R-i: the map rows that write one element kind's values: rows whose role is the kind, plus the linked rows. */
export function lookKindRows(role: RoleId, rows: readonly MapRow[] = MAP_ROWS): MapRow[] {
  const links = KIND_LINKS.filter(link => link.kind === role);
  return rows.filter(row => row.role === role || links.some(link =>
    (link.role !== undefined ? row.role === link.role : row.entry === link.entry && row.role === "")
    && (!link.control || link.control.test(row.control))));
}

/** R-i: the old controls hidden by a stored funnel look. Look rows read back from the look,
 *  and unclassified rows stay visible. Control id → the kind holding it. */
export function lookHeldControls(kinds: Iterable<string>, rows: readonly MapRow[] = MAP_ROWS): Map<string, { role: RoleId; label: string }> {
  const offered = new Map(lookPanelKinds().map(kind => [kind.role, kind]));
  const held = new Map<string, { role: RoleId; label: string }>();
  for (const role of new Set(kinds)) {
    const kind = offered.get(role);
    if (kind) for (const row of lookKindRows(role, rows)) {
      // Frame look bindings already read through the look. Unmapped fields
      // (including content and behaviour) have no value there to replace them.
      if (row.entry === "theme-header" || row.entry === "theme-frame") continue;
      if (row.kind && row.kind !== "look" && !held.has(row.control)) held.set(row.control, kind);
    }
  }
  return held;
}

/** The control for one shape rule; null for a form the panel does not edit. */
export function lookControl(spec: LookSpec, text = false): LookControl | null {
  if (spec === "colour") return { kind: "colour", roles: LOOK_SHAPE.colour_roles };
  if (spec === "font") return { kind: "select", options: THEME_RECORD_FONT_NAMES };
  if (spec === "bool") return { kind: "toggle" };
  if (spec === "curve") {
    const control = lookControl(LOOK_SHAPE.curve);
    return control?.kind === "select" ? { ...control, curve: true } : control;
  }
  if (spec === "space_step") return { kind: "select", options: SPACE_STEPS };
  if (spec === "radius_step") return { kind: "select", options: RADIUS_STEPS };
  if (spec.enum) return { kind: "select", options: spec.enum };
  const number = (range: readonly [number, number], unit: string, step: number): LookControl =>
    ({ kind: "number", unit, min: range[0], max: range[1], step: spec.step ?? step, text });
  if (spec.px) return number(spec.px, "px", 1);
  if (spec.int) return number(spec.int, "", 1);
  if (spec.num) return number(spec.num, spec.unit ?? "", 0.01);
  if (spec.pct) return number(spec.pct, "%", 1);
  // v2: a v1 key widened with new forms keeps its v1 control (oneOf[0]); the new forms are set through mapping rows.
  if (spec.oneOf && spec.v2 !== undefined && !spec.oneOf.some(item => typeof item !== "string" && item.enum?.includes("screen"))) return lookControl(spec.oneOf[0]!, text);
  if (spec.oneOf) {
    const alts = spec.oneOf.map(alt => lookControl(alt, text || typeof spec.stored === "string"))
      .filter((alt): alt is LookControl => alt !== null);
    return alts.length === 1 ? alts[0]! : { kind: "switch", alts };
  }
  if (spec.object) {
    const fields: Record<string, LookControl> = {};
    for (const [name, field] of Object.entries(spec.object)) {
      const control = lookControl(field);
      if (control === null) return null;
      fields[name] = control;
    }
    return { kind: "object", fields };
  }
  return null;
}

/** A movement's choices, less those nothing plays there. */
function playedOnly(role: RoleId, key: string, control: LookControl): LookControl {
  if (control.kind === "select") return { ...control, options: motionChoices(role, key, control.options) };
  if (control.kind !== "switch") return control;
  const alts = control.alts.map(alt => playedOnly(role, key, alt)).filter(alt => alt.kind !== "select" || alt.options.length > 0);
  if (alts.length === 1) return alts[0]!;
  // Two lists of one value are one list to a person.
  return alts.every(alt => alt.kind === "select") ? { kind: "select", options: alts.flatMap(alt => alt.options) } : { kind: "switch", alts };
}

/** Markup needs a drawing row. The renderer reads row membership only from the part itself. */
export function panelKeyOffered(role: RoleId, key: string, scope: LookScope = "part"): boolean {
  if (!lookKeyOffered(role, key) || /^state\.\w+\.spinner\b/.test(key)) return false;
  if (key.startsWith("motion.") && !motionPlayed(role, key, rowsForKey(role, key).some(row => row.kind === "look"), scope)) return false;
  // While pinned, a bar has a fill, a border colour and a shadow of its own (order 211); the progress row also its three old sizes.
  // Other values would change the bar's height or its words under the visitor's thumb, or draw nothing (the tick).
  if (key.startsWith("state.upcoming.") && key !== "state.upcoming.text_weight") return false;
  if (key.startsWith("state.stuck.") && !/\.(fill|border_colour|shadow|above|min_height|pad_y|left|right|max_width)(@|$)/.test(key)) return false;
  const spec = lookSpecOf(key);
  if (typeof spec === "object" && spec.reader === "markup") {
    const base = parseLookKey(key)!.base;
    if (indexedField(role, base) || frameMarkup(role, base)) return false;
    return rowsForKey(role, base).some(row => row.kind === "look" && (scope === "part" || !isRowMembership(row.binding)));
  }
  return true;
}

/** The keys offered in one tab for a role, in shape order. */
function tabKeys(role: RoleId, group: LookGroup, scope: LookScope): string[] {
  if (group === "state") {
    const declared = new Set(Object.keys(roleById(role)?.states ?? {}));
    return STATE_NAMES.filter(name => declared.has(name))
      .flatMap(name => Object.keys(LOOK_SHAPE.states.values).map(value => `state.${name}.${value}`))
      .filter(key => panelKeyOffered(role, key, scope)); // v2: only_on and not_on (X21)
  }
  if (group === "motion") {
    return LOOK_SHAPE.motion.phases.flatMap(phase => Object.keys(LOOK_SHAPE.motion.values).map(value => `motion.${phase}.${value}`))
      .filter(key => panelKeyOffered(role, key, scope)); // v2: only_on_phase
  }
  return Object.keys(LOOK_SHAPE.values).filter(key => key.startsWith(group + ".")).flatMap(key =>
    // One "space above after <kind>" value per element kind the panel lists.
    key.startsWith(AFTER) ? lookPanelKinds().map(kind => AFTER + kind.role) : [key])
    .filter(key => panelKeyOffered(role, key, scope));
}

/** The chips of the role's preset rows (look_kind "preset"): option label from the row's valueMap, values = the
 *  option's look keys ("@desktop" on a desktop row). Rows with the same label and options show once. */
function presetsOf(role: RoleId, rows: readonly MapRow[]): Map<LookGroup, LookPanelPreset[]> {
  const out = new Map<LookGroup, LookPanelPreset[]>();
  const seen = new Set<string>();
  for (const stored of rows) {
    // The Cards settings only read into the Column's look (columnReadRow); their steps are still the Column's chips.
    const row = role === "column" ? columnReadRow(stored) ?? stored : stored;
    if (row.kind !== "look" || row.role !== role || row.look_kind !== "preset") continue;
    const desk = (values: LookValues) => row.desktop
      ? Object.fromEntries(Object.entries(values).map(([k, v]) => [k.endsWith(DESKTOP) ? k : k + DESKTOP, v])) : { ...values };
    const labels = new Map(row.binding.valueMap.map(entry => [optionKey(entry.stored), entry.option]));
    const options = Object.entries(row.options).map(([key, values]) => ({ label: labels.get(key) ?? capital(key.replace(/[._-]/g, " ")), values: desk(values) }));
    const first = options.flatMap(option => Object.keys(option.values))[0];
    const group = first === undefined ? undefined : parseLookKey(first)?.group;
    if (!group || !options.length) continue;
    const label = capital((row.control.split("/").at(-1) ?? row.control).replace(/-/g, " "));
    const id = JSON.stringify([label, options]);
    if (seen.has(id)) continue;
    seen.add(id);
    const list = out.get(group) ?? [];
    list.push({ control: row.control, label, options });
    out.set(group, list);
  }
  return out;
}

const OTHER_NAMES: Readonly<Record<string, string>> = { "place.align": "Line up inside", "size.width": "Exact width" };
const presetKeys = (p: LookPanelPreset) => [...new Set(p.options.flatMap(option => Object.keys(option.values)))];
/** The values a preset stores, as one id: a minimum height counts alone (its paddings and box sizing come with it). */
const presetStores = (p: LookPanelPreset) => {
  const keys = presetKeys(p);
  return keys.includes("size.min_height") ? "size.min_height" : keys.sort().join();
};

/** One stored value = one row with one name (S0, REQUESTS file lines 1991 and 2043). For a theme or a funnel, of several chip rows with one name, or
 *  for one stored value, the theme's own row wins; else the row stays only where all of them have the same options (or, for
 *  different names, where one carries the exact field's name). A picked part has its own rows only, and keeps them all.
 *  A row that is alone for its value gets the exact field beside its chips. */
function onePresetPerValue(all: readonly LookPanelPreset[], labels: ReadonlyMap<string, string>, scope: LookScope): LookPanelPreset[] {
  const fieldOf = (p: LookPanelPreset) => {
    const keys = presetKeys(p);
    const key = keys.includes("size.min_height") && labels.has("size.height") ? "size.height"
      : keys.length === 1 ? keys[0]! : keys.find(k => labels.get(k) === p.label);
    return key !== undefined && labels.has(key) ? key : undefined;
  };
  const choose = (list: readonly LookPanelPreset[], same: (p: LookPanelPreset) => string) => list.flatMap(p => {
    const twins = list.filter(q => same(q) === same(p));
    const themes = twins.filter(q => /^(part-defaults|theme-[^/]+)\//.test(q.control));
    const left = themes.length ? themes : twins;
    const name = labels.get(fieldOf(p) ?? "");
    const one = left.find(q => left.length === 1 || q.label === name && left.some(other => other.label !== name))
      ?? (left.every(q => JSON.stringify(q.options) === JSON.stringify(left[0]!.options)) ? left[0]! : undefined);
    if (!one || twins[0] !== p) return [];
    return [left.every(q => q.label === one.label) ? one : { ...one, label: name ?? one.label }];
  });
  const kept = scope === "part" ? all : choose(choose(all, p => p.label), presetStores);
  return kept.map(p => {
    if (kept.some(q => q !== p && presetStores(q) === presetStores(p))) return p;
    const field = fieldOf(p), stores = presetStores(p);
    const pair = stores === "size.min_height" && field === "size.height" ? [stores, field] as const
      : stores === "size.max_width" && labels.has("size.width") ? [stores, "size.width"] as const : undefined;
    return { ...p, ...(field && { field }), ...(pair && { pair }) };
  });
}

/** The panel model of one element kind: tabs Box, Text, Size, Placement, States (only the declared states) and
 *  Motion (in / out × 5 values), each key with its plain-English label and control, and the preset chips. */
export function lookPanelRole(role: RoleId, rows: readonly MapRow[] = MAP_ROWS, scope: LookScope = "part"): LookPanelRole {
  const def = roleById(role);
  if (!def) throw new Error(`"${role}" is not a page element that has a look.`);
  const presets = presetsOf(role, rows);
  const tabs = LOOK_TABS.map(({ group, label }) => {
    const keys = tabKeys(role, group, scope).flatMap((key): LookPanelKey[] => {
      const hit = RESOLVE(key);
      const spec = hit && lookSpecOn(hit.spec, role); // v2: a per-role value (enum_per_role) as this role's choices
      // One element, several parts: each part offers only the drawings its own rows hold (ST-184). Its other settings stay.
      const values = key === "place.variant" && rows !== MAP_ROWS ? new Set(rows.filter(r => r.kind === "look" && r.role === role).flatMap(r => Object.values(r.options).flatMap(o => o[key] ?? []))) : undefined;
      const every = spec && lookControl(spec), full = every && key.startsWith("motion.") ? playedOnly(role, key, every) : every;
      const control = values && full?.kind === "select" ? { ...full, options: full.options.filter(v => values.has(v)) } : full;
      if (values?.size === 0) return [];
      return hit && control ? [{ key, label: hit.label, control }] : [];
    });
    const chips = onePresetPerValue(presets.get(group) ?? [], new Map(keys.map(k => [k.key, k.label])), scope);
    // A value beside chips takes their name. Where chips of another value have its name, it says what else it does.
    const named = (k: LookPanelKey) => chips.find(p => p.field === k.key)?.label
      ?? (chips.some(p => p.label === k.label) ? OTHER_NAMES[k.key] : undefined) ?? k.label;
    return { group, label, presets: chips, keys: keys.map(k => ({ ...k, label: named(k) })) };
  });
  const states = STATE_NAMES.filter(name => Object.hasOwn(def.states ?? {}, name));
  const rivals = Object.fromEntries(tabs.flatMap(tab => tab.keys.flatMap(k => exclusivePartners(k.key).length ? [[k.key, exclusivePartners(k.key)]] : [])));
  return { role, label: def.label, states, tabs, rivals };
}

/** Inventory the actual controls for each declared element. State is part of the shape key. */
export function lookCapabilities(role: RoleId, keys: readonly string[]) {
  const definition = roleById(role);
  const available = new Set((["theme", "funnel", "part"] as const).flatMap(scope =>
    lookPanelRole(role, MAP_ROWS, scope).tabs.flatMap(tab => tab.keys.map(k => k.key))));
  const presets = new Set(MAP_ROWS.filter(row => row.role === role && row.look_kind === "preset").flatMap(row => row.look));
  return (definition?.elements ?? []).flatMap(element => keys.flatMap(key =>
    (["phone", "desktop"] as const).map(width => {
      const base = key.replace(/@(phone|desktop)$/, "");
      const supported = !element.only || element.only.includes(base);
      const capability = !supported ? "NO" : available.has(base) || available.has(base + "@" + width)
        ? "YES" : presets.has(base) ? "PRESET" : "NO";
      return { element, key: base, width, capability };
    })));
}
