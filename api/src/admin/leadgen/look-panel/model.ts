// The theme look panel's model (CONTRACT §8 F1, draw-api v1 §4, §10 CR-S6-1). Owner: "the sections are, in the CMS
// logic, a designless card, and the theme define the design language" — the panel lists the page's element kinds
// (roles that have elements) and gives each one look with the tabs Box, Text, Size, Placement, States and Motion.
// Everything here is read from the look shape, the role files and the mapping rows: no per-part look code, no second
// stored field. Pure: no I/O. The browser draws it with lookTabs (shell.ts); the plan route (plan-route.ts) sends it.
import { THEME_RECORD_FONT_NAMES } from "../../../public/leadgen/designs/theme";
import { indexedField, isRowMembership } from "../../../public/leadgen/look/binding-fields";
import { MAP_ROWS, rowsForKey, type MapRow } from "../../../public/leadgen/look/map/index";
import { lookSpecOf } from "../../../public/leadgen/look/project";
import { ROLES, roleById } from "../../../public/leadgen/look/roles";
import {
  LOOK_SHAPE, RADIUS_STEPS, SPACE_STEPS, STATE_NAMES, lookKeyOffered, lookSpecOn, lookValidator, parseLookKey,
  type LookGroup, type LookScope, type LookSpec, type LookValues, type RoleId, type StateName,
} from "../../../public/leadgen/look/shape";

/** How one look value is edited. `number.text`: stored as "<n><unit>" text ("24px", "50%", "1.3x"), else a number. */
export type LookControl =
  | { kind: "colour"; roles: readonly string[] }
  | { kind: "select"; options: readonly string[] }
  | { kind: "toggle" }
  | { kind: "number"; unit: string; min: number; max: number; step: number; text: boolean }
  | { kind: "switch"; alts: readonly LookControl[] }
  | { kind: "object"; fields: Readonly<Record<string, LookControl>> };

export interface LookPanelKey { key: string; label: string; control: LookControl }
/** A preset row's chips: each option writes its look values (the same keys the tab edits). */
export interface LookPanelPreset { control: string; label: string; options: { label: string; values: LookValues }[] }
export interface LookPanelTab { group: LookGroup; label: string; keys: LookPanelKey[]; presets: LookPanelPreset[] }
/** One element kind's look: its tabs in fixed order; `states` = the states its role file declares. */
export interface LookPanelRole { role: RoleId; label: string; states: StateName[]; tabs: LookPanelTab[] }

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
  { entry: "part-text", kind: "headline" },
  // Inline highlights inherit the heading size scaled by the body text controls.
  { entry: "theme-fonts", control: /^theme-fonts\/sizes\/body-text-size(?:-exact)?$/, kind: "highlight" },
  // Only the buttons draw this role. The switch background belongs to the container.
  { entry: "part-number", control: /^part-number\/style\/(selected-unit-background|switch-text-size|switch-text-weight)$/, kind: "unit_switch" },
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

/** R-i: the old controls the editor hides while a look for each of `kinds` is stored at the funnel's scope: every row
 *  of the kind that is not a look row (a look row reads back from the look). Control id → the kind holding it. */
export function lookHeldControls(kinds: Iterable<string>, rows: readonly MapRow[] = MAP_ROWS): Map<string, { role: RoleId; label: string }> {
  const offered = new Map(lookPanelKinds().map(kind => [kind.role, kind]));
  const held = new Map<string, { role: RoleId; label: string }>();
  for (const role of new Set(kinds)) {
    const kind = offered.get(role);
    if (kind) for (const row of lookKindRows(role, rows)) if (row.kind !== "look" && !held.has(row.control)) held.set(row.control, kind);
  }
  return held;
}

/** The control for one shape rule; null for a form the panel does not edit (a cubic-bezier curve stays as stored). */
export function lookControl(spec: LookSpec, text = false): LookControl | null {
  if (spec === "colour") return { kind: "colour", roles: LOOK_SHAPE.colour_roles };
  if (spec === "font") return { kind: "select", options: THEME_RECORD_FONT_NAMES };
  if (spec === "bool") return { kind: "toggle" };
  if (spec === "curve") return lookControl(LOOK_SHAPE.curve);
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
  if (spec.oneOf && spec.v2 !== undefined) return lookControl(spec.oneOf[0]!, text);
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

/** Markup needs a drawing row. The renderer reads row membership only from the part itself. */
export function panelKeyOffered(role: RoleId, key: string, scope: LookScope = "part"): boolean {
  if (!lookKeyOffered(role, key)) return false;
  const spec = lookSpecOf(key);
  if (typeof spec === "object" && spec.reader === "markup") {
    const base = parseLookKey(key)!.base;
    if (indexedField(role, base)) return false;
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
  for (const row of rows) {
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

/** The panel model of one element kind: tabs Box, Text, Size, Placement, States (only the declared states) and
 *  Motion (in / out × 5 values), each key with its plain-English label and control, and the preset chips. */
export function lookPanelRole(role: RoleId, rows: readonly MapRow[] = MAP_ROWS, scope: LookScope = "part"): LookPanelRole {
  const def = roleById(role);
  if (!def) throw new Error(`"${role}" is not a page element that has a look.`);
  const presets = presetsOf(role, rows);
  const tabs = LOOK_TABS.map(({ group, label }) => ({
    group, label, presets: presets.get(group) ?? [],
    keys: tabKeys(role, group, scope).flatMap(key => {
      const hit = RESOLVE(key);
      // One element, several parts: each part offers only the drawings its own rows hold (ST-184).
      const per = typeof hit?.spec === "object" && "enum_per_role" in hit.spec;
      const spec = hit && lookSpecOn(hit.spec, role); // v2: a per-role value (enum_per_role) as this role's choices
      const values = per && rows !== MAP_ROWS ? new Set(rows.filter(r => r.kind === "look" && r.role === role).flatMap(r => Object.values(r.options).flatMap(o => o[key] ?? []))) : undefined;
      const full = spec && lookControl(spec);
      const control = values && full?.kind === "select" ? { ...full, options: full.options.filter(v => values.has(v)) } : full;
      if (values?.size === 0) return [];
      return hit && control ? [{ key, label: hit.label, control }] : [];
    }),
  }));
  const states = STATE_NAMES.filter(name => Object.hasOwn(def.states ?? {}, name));
  return { role, label: def.label, states, tabs };
}
