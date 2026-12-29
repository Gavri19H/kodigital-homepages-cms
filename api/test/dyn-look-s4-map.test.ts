// S4 session test (CONTRACT §10.5 name; not a rule test). Pins S4's mapping files: every existing Style/Animation
// control of S4's 28 part types and every control of part-defaults has exactly one row (CONTRACT §6 rule 2), look rows
// point at look-shape keys, old stored values are read through the row (no stored conversion), a look row's save adds
// or removes no engine key and leaves the engine decision as it was (CONTRACT §6 rule 4), and a preset chip stores
// exactly what the panel's exact value stores.
// Interface: S2's M3 look core on looks/int a23405e5 (look/index.ts: effectiveLook, planLookSave, lookSaveRequests,
// decideEngine; look/project.ts StoredLooks / OldFieldSource; look/save.ts; map files = JSON arrays, preset `options`
// keyed by valueMap[].stored). What is still read from the core's comments rather than pinned by its types sits in one
// helper marked `// M3:` below: which scope and record hold each binding owner, the `current` each scope takes, and
// what each save request leaves stored.
import { existsSync, readFileSync } from "node:fs";
import { keepsOwnSave } from "../scripts/dyn-look/map-gen/generate";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { sampleForType } from "../src/admin/leadgen/inspector/conformance";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { THEME_RECORD_FONT_NAMES } from "../src/public/leadgen/designs/theme";
import { decideEngine, effectiveLook, lookSaveRequests, planLookSave } from "../src/public/leadgen/look/index";
import type { LookSaveInput, OldFieldSource, StoredLooks } from "../src/public/leadgen/look/index";
import { bindingProblems } from "../scripts/dyn-look/binding-evidence";
import type { MapRow } from "../src/public/leadgen/look/map/index";

const API = fileURLToPath(new URL("..", import.meta.url));
const LOOK_DIR = join(API, "src/public/leadgen/look");

type Obj = Record<string, unknown>;
type Binding = { owner?: string; path?: string; valueMap?: { option: string; stored: unknown; path?: string }[];
  typePaths?: Record<string, string> };
type Row = {
  control: string; entry?: string; kind?: string; look_kind?: string; role?: string; look?: string[]; desktop?: boolean;
  binding?: Binding; options?: Record<string, Record<string, unknown>>; why?: string; owner?: string;
};
type Spec = unknown;
type Shape = {
  values: Record<string, Spec>; states: { names: string[]; values: Record<string, Spec> };
  motion: { phases: string[]; values: Record<string, Spec> }; roles: { id: string }[]; desktop: { suffix: string };
};
type Looks = Record<string, Record<string, unknown>>;
type SaveRequest = { method: string; url: string; body: unknown };
type EffectiveLook = (role: string, src: StoredLooks) => Record<string, unknown>;
type PlanSave = (input: Record<string, unknown>) => SaveRequest[];
type DecideEngine = typeof decideEngine;
type Scope = "theme" | "funnel" | "part";
/** The planLookSave input fields that say where a save goes: scope, targetId, current. */
type Fixture = { scope: Scope; targetId: string; current: unknown };

const asMapRows = (rows: readonly Row[]) => rows as unknown as readonly MapRow[];
const realPlan: PlanSave = input => lookSaveRequests(planLookSave(input as unknown as LookSaveInput));

/** Map file = look/map/<entry>.json, a JSON array of rows. */
function rowsOf(entry: string): Row[] {
  const file = join(LOOK_DIR, "map", `${entry}.json`);
  if (!existsSync(file)) throw new Error(`missing mapping file look/map/${entry}.json`);
  return JSON.parse(readFileSync(file, "utf8"));
}

const shape = (): Shape => JSON.parse(readFileSync(join(LOOK_DIR, "shape.v2.json"), "utf8"));

// M3: where each binding owner's old field is held (project.ts / save.ts OWNERS): the StoredLooks.old level and the
// OldFieldSource record the projector reads it from, and the save scope with the record planLookSave clears it in.
// Owner "theme" is read and saved as the saved theme (theme scope). Other owners (quote-area:*, offer…) are not look
// storage.
const HELD: Readonly<Record<string, { level: Scope; field: keyof OldFieldSource }>> = {
  part: { level: "part", field: "node" }, section: { level: "part", field: "section" },
  "funnel-theme": { level: "funnel", field: "theme" }, frame: { level: "funnel", field: "frame" },
  theme: { level: "theme", field: "theme" },
};
const heldAt = (b: Binding | undefined) => HELD[b?.owner || "part"];

/** StoredLooks.old with the row's old field set to `value` (undefined = the record without it). */
function oldFields(binding: Binding, value: unknown): NonNullable<StoredLooks["old"]> {
  const at = heldAt(binding)!;
  const record = value === undefined ? {} : setPath(binding.path ?? "", value);
  return { [at.level]: { [at.field]: record } };
}

// M3: planLookSave's targetId / current per scope (save.ts header, draw-api §4). Part: targetId = section public id,
// current = { section: the section API record with content_json = JSON text of { components: [node] }, node,
// nodePath: [0], entry }; funnel: { theme: theme_json parsed, frame: frame_config_json parsed }; theme: the ThemeRecord.
// The scope is the one that holds the row's binding owner. `old` (when given) is stored at the row's binding path
// (the node type's typePaths path for a part owner) before the section text is written.
const SECTION_ID = "s4-fixture-section";
function saveFixture(entry: string, row?: Row, old?: unknown, node?: Obj): Fixture {
  const at = heldAt(row?.binding) ?? HELD.part!;
  const records: Obj = { node: at.level === "part" ? structuredClone(node ?? sampleNode(entry)) : {}, section: { id: SECTION_ID },
    theme: {}, frame: {} };
  if (row && old !== undefined) {
    const record = records[at.field] as Obj;
    const path = (at.field === "node" && row.binding?.typePaths?.[String(record.type)]) || row.binding?.path || "";
    if (path && !path.split(".").includes("$row")) setIn(record, path, old);
  }
  if (at.level === "theme") return { scope: "theme", targetId: "s4-fixture-theme", current: records.theme };
  if (at.level === "funnel") return { scope: "funnel", targetId: "s4-fixture-funnel", current: { theme: records.theme, frame: records.frame } };
  const section = { ...(records.section as Obj), content_json: JSON.stringify({ components: [records.node] }) };
  return { scope: "part", targetId: SECTION_ID, current: { section, node: records.node, nodePath: [0], entry } };
}

/** A stored part of the type the Add part palette inserts (add-part.ts ADD_PART_TYPES), with the required fields
 *  (the same sample node as dyn-look-s4-roles). */
function sampleNode(part: string): Obj {
  const tile = ADD_PART_TYPES[part];
  if (!tile) throw new Error(`add-part.ts stores no part type for ${part}`);
  const { node } = sampleForType(tile.type, tile.type, part, tile.defaultProps);
  const children = tile.childTypes?.map((type, i) => ({ ...sampleForType(type, type, part).node, question_id: `s4_child_${i}` }));
  return (children ? { ...node, children } : node) as Obj;
}

// M3: what the save requests leave stored (save.ts lookSaveRequests): the part save (PATCH /sections/:id) replaces each
// section field it sends whole, content_json included; the theme save and the funnel { looks, dyn } save merge each
// group one level down (a group key's value replaced whole, null = removed); theme_json / frame_config_json replace
// the whole record. Records are { section } (part), { theme, frame } (funnel), { theme } (theme).
function storedBeforeAfter(fx: Fixture, requests: SaveRequest[]): { before: Obj; after: Obj } {
  const cur = (fx.current ?? {}) as Obj;
  const before: Obj = fx.scope === "part" ? { section: cur.section } : fx.scope === "funnel" ? { theme: cur.theme, frame: cur.frame } : { theme: cur };
  const after = structuredClone(before);
  for (const q of requests) {
    const body = isObject(q.body) ? q.body : {};
    const name = fx.scope === "part" ? "section" : fx.scope === "funnel" && q.url.endsWith("/frame") ? "frame" : "theme";
    const whole = body.theme_json ?? body.frame_config_json;
    if (whole !== undefined) { after[name] = structuredClone(whole); continue; }
    const record: Obj = { ...parsed(after[name]) };
    for (const [k, v] of Object.entries(body)) {
      if (fx.scope === "part" || !isObject(v)) { record[k] = v; continue; }
      const group: Obj = { ...parsed(record[k]), ...v };
      for (const [key, x] of Object.entries(group)) if (x === null) delete group[key];
      record[k] = group;
    }
    after[name] = record;
  }
  return { before, after };
}

/** decideEngine's input for stored records (the section as the config's one section; a theme's dyn as themeDyn). */
function engineInput(scope: Scope, stored: Obj): Parameters<DecideEngine>[0] {
  if (scope !== "part") return { config: { sections: [] } as unknown as LeadgenPublicConfig, themeDyn: parsed(parsed(stored.theme).dyn) };
  const { content_json, ...section } = parsed(stored.section);
  const components = parsed(content_json).components ?? [];
  return { config: { sections: [{ ...section, components }] } as unknown as LeadgenPublicConfig };
}

/** The stored look values a plan writes, read from its requests: every `look` / `looks` object at any depth of a body
 *  (content_json is sent as an object), shaped { <role>: { <key>: value } } (null = cleared, skipped). */
function plannedLooks(requests: SaveRequest[]): Looks {
  const out: Looks = {};
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (!isObject(v)) return;
    for (const [k, x] of Object.entries(v)) {
      if ((k === "look" || k === "looks") && isObject(x)) {
        for (const [role, values] of Object.entries(x)) if (isObject(values)) {
          for (const [key, value] of Object.entries(values)) if (value !== null) (out[role] ??= {})[key] = value;
        }
      } else visit(x);
    }
  };
  for (const r of requests) visit(r.body);
  return out;
}

// ---- catalogue universe (count rule at 8f862743) ----
const PARTS = ["button", "choice", "picture-answers", "multi-select", "yes-no", "dropdown", "number", "slider", "date", "email",
  "card", "reviews", "plan-cards", "checkout", "car", "phone", "get-app", "free-text", "zip", "name", "address", "amount",
  "tick-box", "question-group", "contact", "answers-table", "addon-offer", "create-account"].map(p => `part-${p}`);
const ENTRIES = [...PARTS, "part-defaults"];
const S4_TOTAL = 813;
const ENGINE_KEYS = ["dyn", "display_mode", "continue_timing"];

const leaves = (cs: readonly CatalogueControl[]): CatalogueControl[] => cs.flatMap(c => (c.items?.length ? leaves(c.items) : [c]));
function universe(entry: string): string[] {
  const e = CATALOGUE.find(x => x.id === entry);
  if (!e) throw new Error(`catalogue has no entry ${entry}`);
  return leaves(e.controls)
    .filter(c => c.t !== "note" && (entry === "part-defaults" || c.tab === "Style" || c.tab === "Animation"))
    .map(c => c.id);
}

// ---- small helpers ----
function isObject(v: unknown): v is Obj { return v !== null && typeof v === "object" && !Array.isArray(v); }
/** An object record, or the object a JSON text holds; {} otherwise. */
function parsed(v: unknown): Obj {
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return {}; } }
  return isObject(v) ? v : {};
}
function setPath(path: string, value: unknown): Obj {
  const root: Obj = {};
  setIn(root, path, value);
  return root;
}
/** Sets a dotted path in place, keeping what is already stored beside it. */
function setIn(record: Obj, path: string, value: unknown): void {
  const parts = path.split(".");
  let at = record;
  for (const p of parts.slice(0, -1)) at = (isObject(at[p]) ? at[p] : (at[p] = {})) as Obj;
  at[parts.at(-1)!] = value;
}
/** Every path (dotted, list indexes included, JSON text read as its value) whose leaf key is an engine key. */
function enginePaths(v: unknown, at = ""): string[] {
  if (typeof v === "string" && /^\s*[[{]/.test(v)) { try { v = JSON.parse(v); } catch { return []; } }
  if (v === null || typeof v !== "object") return [];
  return Object.entries(v).flatMap(([k, x]) => {
    const p = at ? `${at}.${k}` : k;
    return [...(ENGINE_KEYS.includes(k) ? [p] : []), ...enginePaths(x, p)];
  });
}
const lookKeysOf = (r: Row): string[] => [...(r.look ?? []), ...Object.values(r.options ?? {}).flatMap(o => Object.keys(o))];
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const desk = (r: Row, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [r.desktop && !k.endsWith("@desktop") ? `${k}@desktop` : k, v]));
/** A preset option key's control value: the valueMap `stored` it is keyed by (non-string: its JSON text), else the key. */
function storedOf(r: Row, key: string): unknown {
  const e = r.binding?.valueMap?.find(x => (typeof x.stored === "string" ? x.stored : JSON.stringify(x.stored)) === key);
  return e ? e.stored : key;
}

/** The shape spec a key's value follows (undefined = not a key of the shape). */
function specOf(key: string, s: Shape): Spec | undefined {
  const k = key.endsWith(s.desktop.suffix) ? key.slice(0, -s.desktop.suffix.length) : key;
  if (k in s.values && !k.includes("<")) return s.values[k];
  const [a, b = "", c = "", ...rest] = k.split(".");
  if (rest.length) return undefined;
  if (a === "state" && s.states.names.includes(b)) return s.states.values[c];
  if (a === "motion" && s.motion.phases.includes(b)) return s.motion.values[c];
  if (a === "place" && b === "above_after" && s.roles.some(r => r.id === c)) return s.values["place.above_after.<role>"];
  return undefined;
}

/** A valid sample look value for a shape spec (used as the stored old value and as a control value). */
function sampleOf(spec: Spec): unknown {
  if (spec === "colour") return "#123456";
  if (spec === "font") return THEME_RECORD_FONT_NAMES[0];
  if (spec === "bool") return true;
  if (spec === "curve") return "ease";
  if (!isObject(spec)) return undefined;
  if (Array.isArray(spec.enum)) return spec.enum.find(x => x !== "none") ?? spec.enum[0];
  for (const unit of ["px", "int", "num", "pct"]) {
    const range = spec[unit];
    if (Array.isArray(range)) {
      const n = Math.min(Number(range[1]), Math.max(Number(range[0]), 1));
      return spec.stored ? `${n}${unit === "pct" ? "%" : unit === "num" ? String(spec.unit ?? "") : "px"}` : n;
    }
  }
  if (Array.isArray(spec.oneOf)) {
    const first = spec.oneOf[0];
    return sampleOf(isObject(first) && spec.stored ? { ...first, stored: spec.stored } : first);
  }
  return undefined;
}

/** The control values a look row is saved with: each preset option's stored value, else one sample look value. */
const controlValues = (r: Row, s: Shape): unknown[] =>
  r.look_kind === "preset" ? Object.keys(r.options ?? {}).map(k => storedOf(r, k)) : [sampleOf(specOf(r.look?.[0] ?? "", s))];

// ---- pure checkers (each has a planted test) ----

/** 1. One file's rows against its universe. */
export function parityProblems(rows: Row[], controls: string[], roles: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.control)) out.push(`duplicate row ${r.control}`);
    seen.add(r.control);
    if (!controls.includes(r.control)) out.push(`extra row (not in the catalogue): ${r.control}`);
    const x20 = r.kind === "" && typeof r.role === "string" && r.role !== "" && (r.look ?? []).length === 0 && /^X20: \S/.test(r.why ?? "");
    // P05 W18 (S0, REQUESTS.csv line 1903): a refiled row is listed with its owner and has no role, which would hide its old control.
    const owned = r.kind === "" && !r.role && !r.look?.length && /Not mapped yet\. Owner: P\d\d\b/.test(r.why ?? "");
    // T318: the answers box and the animated part have different owners. Pin the entire unmapped row.
    if (r.control === "part-car/animation/extra-wait-before-it-starts") {
      if (!isDeepStrictEqual(r, {
        control: r.control, entry: "part-car", binding: { kind: "", owner: "", path: "", valueMap: [] },
        kind: "", look_kind: "", role: "", look: [], options: {}, desktop: false, owner: "S4",
        why: "The answers' box is not the part's own box, so a wait in its look never plays: it stays in the part's own setting (dyn.motion.delay_s).",
      })) out.push(`invalid car wait: ${r.control}`);
    } else if (r.control.startsWith("part-defaults/cards/")) {
      // S0: Cards is complete on its question-card binding, with no Column destination.
      if (r.kind !== "" || r.role !== "" || r.look_kind !== "" || r.look?.length !== 0 || Object.keys(r.options ?? {}).length
        || r.why !== "Keeps its own save: the old setting already draws on the question card, below the frame's own choices. Own save, proven.") {
        out.push(`invalid card own save: ${r.control}`);
      }
    // S0: a proven own save is complete without a look; the proof is of this very row (its hash).
    } else if (!x20 && !owned && !keepsOwnSave(r as unknown as Parameters<typeof keepsOwnSave>[0]) && !["look", "behaviour", "content"].includes(r.kind ?? "")) out.push(`row without kind: ${r.control}`);
    if (r.kind === "look") {
      if (!["value", "preset", "state", "motion"].includes(r.look_kind ?? "")) out.push(`look row without look_kind: ${r.control}`);
      if (!r.role || !roles.includes(r.role)) out.push(`look row without a look-shape role: ${r.control} (${r.role})`);
    }
    if ((r.kind === "behaviour" || r.kind === "content") && !r.why?.trim()) out.push(`${r.kind} row without why: ${r.control}`);
  }
  for (const id of controls) if (!seen.has(id)) out.push(`no row for ${id}`);
  return out;
}

/** 2. Keys (row.look and every preset option's keys) that are not look-shape keys. */
export function badKeys(rows: Row[], s: Shape): string[] {
  return rows.filter(r => r.kind === "look").flatMap(r => lookKeysOf(r).filter(k => specOf(k, s) === undefined).map(k => `${r.control}: ${k}`));
}

/** 3. Value rows read an old stored field as their look keys; an absent field gives no key. */
export function projectionProblems(rows: Row[], look: EffectiveLook, s: Shape): string[] {
  const out: string[] = [];
  for (const r of rows.filter(x => x.kind === "look" && x.look_kind === "value")) {
    const row = r as MapRow;
    if (row.binding?.fields?.length) {
      out.push(...bindingProblems(row));
      continue;
    }
    if (!r.binding || !r.binding.path) { out.push(`${r.control}: value row without binding path`); continue; }
    if (!heldAt(r.binding)) { out.push(`${r.control}: binding owner ${r.binding.owner} is not look storage`); continue; }
    const keys = r.look ?? [];
    const present = look(r.role!, { old: oldFields(r.binding, sampleOf(specOf(keys[0] ?? "", s))), rows: asMapRows([r]) });
    for (const k of keys) if (!(k in present)) out.push(`${r.control}: stored old field not read as ${k}`);
    const absent = look(r.role!, { old: oldFields(r.binding, undefined), rows: asMapRows([r]) });
    for (const k of keys) if (k in absent) out.push(`${r.control}: absent old field gave ${k}`);
  }
  return out;
}

/** 4. A look row's save (its old field stored, then written through the row) adds or removes no engine key — the
 *  paths whose leaf is dyn / display_mode / continue_timing, at any depth of the stored records — and does not change
 *  decideEngine's answer. */
export function engineProblems(rows: Row[], plan: PlanSave, s: Shape, fixtureFor: (r: Row, old: unknown) => Fixture,
  decide?: DecideEngine): string[] {
  const out: string[] = [];
  for (const r of rows.filter(x => x.kind === "look")) {
    for (const value of controlValues(r, s)) {
      const label = `${r.control}=${String(value)}`;
      const fx = fixtureFor(r, value);
      let requests: SaveRequest[];
      try { requests = plan({ ...fx, rows, control: { id: r.control, value } }); }
      catch (e) { out.push(`${label}: save refused: ${message(e)}`); continue; }
      const { before, after } = storedBeforeAfter(fx, requests);
      const was = new Set(enginePaths(before));
      const now = new Set(enginePaths(after));
      for (const p of now) if (!was.has(p)) out.push(`${label} adds engine key ${p}`);
      for (const p of was) if (!now.has(p)) out.push(`${label} removes engine key ${p}`);
      if (decide && decide(engineInput(fx.scope, before)) !== decide(engineInput(fx.scope, after))) {
        out.push(`${label} changes the engine decision`);
      }
    }
  }
  return out;
}

/** 5. A preset chip (control value = the option's stored value) stores what the panel stores for the option's values:
 *  one stored key per value. */
export function presetProblems(rows: Row[], plan: PlanSave, fixtureFor: (r: Row) => Fixture): string[] {
  const out: string[] = [];
  for (const r of rows.filter(x => x.kind === "look" && x.look_kind === "preset")) {
    for (const [option, changes] of Object.entries(r.options ?? {})) {
      const want = desk(r, changes);
      const base = { ...fixtureFor(r), rows };
      let chip: Looks, panel: Looks;
      try {
        chip = plannedLooks(plan({ ...base, control: { id: r.control, value: storedOf(r, option) } }));
        panel = plannedLooks(plan({ ...base, role: r.role, changes: want }));
      } catch (e) { out.push(`${r.control}=${option}: save refused: ${message(e)}`); continue; }
      if (!isDeepStrictEqual(chip, panel)) out.push(`${r.control}=${option}: chip stores ${JSON.stringify(chip)}, panel stores ${JSON.stringify(panel)}`);
      if (!isDeepStrictEqual(chip, { [r.role ?? ""]: want })) out.push(`${r.control}=${option}: stores ${JSON.stringify(chip)}, not one key per value ${JSON.stringify(want)}`);
    }
  }
  return out;
}

describe("dyn-look-s4-map", () => {
  describe("parity per part type", () => {
    const u = ["a", "b"];
    const good: Row[] = [{ control: "a", kind: "look", look_kind: "value", role: "button", look: ["box.fill.colour"], binding: { path: "p" } },
      { control: "b", kind: "content", why: "w" }];
    it("planted: a deleted row, a duplicated row and a row without kind are each caught", () => {
      expect(parityProblems(good, u, ["button"])).toEqual([]);
      expect(parityProblems(good.slice(1), u, ["button"])).toEqual(["no row for a"]);
      expect(parityProblems([...good, good[1]!], u, ["button"])).toEqual(["duplicate row b"]);
      expect(parityProblems([{ ...good[0]!, kind: undefined }, good[1]!], u, ["button"])).toEqual(["row without kind: a"]);
    });
    it("planted: a refiled row passes only with an owner in its why, and without a role", () => {
      const row = { control: "a", kind: "", role: "", why: "Changes the width. Not mapped yet. Owner: P03." };
      expect(parityProblems([row, good[1]!], u, ["button"])).toEqual([]);
      for (const bad of [{ why: "" }, { why: undefined }, { why: "Not mapped yet." }, { why: "Not mapped yet. Owner: ." }, { role: "button" }]) expect(parityProblems([{ ...row, ...bad }, good[1]!], u, ["button"]), JSON.stringify(bad)).toEqual(["row without kind: a"]);
    });
    it("planted: a proven own save passes; changed after its proof, or without one, it is caught", () => {
      const control = "part-button/style/more-style/width-in-its-row", other = "part-button/style/alignment";
      const row = (JSON.parse(readFileSync(join(LOOK_DIR, "map/part-button.json"), "utf8")) as Row[]).find(r => r.control === control)!;
      expect(parityProblems([row], [control], ["button"])).toEqual([]);
      expect(parityProblems([{ ...row, binding: { ...row.binding, path: "props.dyn.another" } as Row["binding"] }], [control], ["button"])).toEqual([`row without kind: ${control}`]);
      expect(parityProblems([{ ...row, control: other }], [other], ["button"])).toEqual([`row without kind: ${other}`]);
    });
    it("planted: only a card with the exact own-save reason and no look destination passes", () => {
      const control = "part-defaults/cards/background";
      const row = { control, kind: "", role: "", look_kind: "", look: [], options: {},
        why: "Keeps its own save: the old setting already draws on the question card, below the frame's own choices. Own save, proven." };
      const check = (r: Row) => parityProblems([r], [r.control], ["column"]);
      expect(check(row)).toEqual([]);
      for (const bad of [{ why: "Own save, proven." }, { why: "Not mapped yet. Owner: P05." },
        { role: "column" }, { look_kind: "value" }, { look: ["box.fill.colour"] }, { options: { none: {} } }]) {
        expect(check({ ...row, ...bad })).toEqual([`invalid card own save: ${control}`]);
      }
      expect(check({ ...row, control: "a" })).toEqual(["row without kind: a"]);
    });
    it("planted: an extra row, a look row with an unknown role and a content row without why are caught", () => {
      expect(parityProblems([...good, { control: "c", kind: "content", why: "w" }], u, ["button"])).toEqual(["extra row (not in the catalogue): c"]);
      expect(parityProblems([{ ...good[0]!, role: "buton" }, good[1]!], u, ["button"])).toEqual(["look row without a look-shape role: a (buton)"]);
      expect(parityProblems([good[0]!, { control: "b", kind: "content" }], u, ["button"])).toEqual(["content row without why: b"]);
    });
    it(`S4 universe = ${S4_TOTAL} controls (recount at 8f862743; a catalogue change must be noticed)`, () => {
      expect(ENTRIES.reduce((n, e) => n + universe(e).length, 0)).toBe(S4_TOTAL);
    });
    describe.each(ENTRIES)("%s", entry => {
      it("one row per catalogue control, each with a valid kind", () => {
        expect(parityProblems(rowsOf(entry), universe(entry), shape().roles.map(r => r.id))).toEqual([]);
      });
    });
  });

  describe("every look row targets a key in look-shape.v1.json", () => {
    it("planted: a misspelled key is caught; state, motion, place.above_after and @desktop keys pass", () => {
      const row: Row = { control: "a", kind: "look", look_kind: "preset", role: "button",
        look: ["box.fill.colour", "state.picked.fill", "motion.in.curve", "place.above_after.headline", "text.size@desktop"],
        options: { x: { "box.fil.colour": "accent" } } };
      expect(badKeys([row], shape())).toEqual(["a: box.fil.colour"]);
    });
    it.each(ENTRIES)("%s", entry => expect(badKeys(rowsOf(entry), shape())).toEqual([]));
  });

  describe("read projection", () => {
    const row: Row = { control: "p", kind: "look", look_kind: "value", role: "button", look: ["box.fill.colour", "box.border.colour"],
      options: {}, desktop: false, binding: { owner: "part", path: "props.s4_planted", valueMap: [] } };
    it("planted: an effectiveLook that drops one value is caught", () => {
      const drops: EffectiveLook = (_role, src) =>
        JSON.stringify(src.old).includes("s4_planted") ? { "box.fill.colour": "#123456" } : {};
      expect(projectionProblems([row], drops, shape())).toEqual(["p: stored old field not read as box.border.colour"]);
    });
    it("planted: an effectiveLook that invents a value for an absent field is caught", () => {
      expect(projectionProblems([row], () => ({ "box.fill.colour": 1, "box.border.colour": 1 }), shape()))
        .toEqual(["p: absent old field gave box.fill.colour", "p: absent old field gave box.border.colour"]);
    });
    it("planted: the real effectiveLook reads the planted row's old field (fixture check)", () => {
      expect(projectionProblems([row], effectiveLook, shape())).toEqual([]);
    });
    it.each(ENTRIES)("%s", entry => {
      expect(projectionProblems(rowsOf(entry), effectiveLook, shape())).toEqual([]);
    });
  });

  describe("no row writes an engine key", () => {
    const row: Row = { control: "c", kind: "look", look_kind: "value", role: "button", look: ["box.fill.colour"] };
    const button = (props: Obj) => ({ type: "ContinueButton", props: { label: "Continue", ...props } });
    const at = (node: Obj) => (): Fixture => saveFixture("part-button", undefined, undefined, node);
    const saves = (node: Obj): PlanSave => () => [{ method: "PATCH", url: "/s", body: { content_json: { components: [node] } } }];
    const look = { look: { button: { "box.fill.colour": "#123456" } } };
    it("planted: a request that adds props.dyn.x to a node that had none is caught", () => {
      const adds = saves(button({ dyn: { x: 1 } }));
      expect(engineProblems([row], adds, shape(), at(button({})))).toEqual(["c=#123456 adds engine key section.content_json.components.0.props.dyn"]);
      expect(engineProblems([row], adds, shape(), at(button({})), decideEngine))
        .toEqual(["c=#123456 adds engine key section.content_json.components.0.props.dyn", "c=#123456 changes the engine decision"]);
      expect(engineProblems([row], saves({ ...button({}), ...look }), shape(), at(button({})), decideEngine)).toEqual([]);
    });
    it("planted: a request that removes an existing props.dyn is caught; clearing a field below it (props.dyn kept as {}) is not", () => {
      const stored = button({ dyn: { button_look: { look: "fill" } } });
      expect(engineProblems([row], saves({ ...button({}), ...look }), shape(), at(stored), decideEngine))
        .toEqual(["c=#123456 removes engine key section.content_json.components.0.props.dyn", "c=#123456 changes the engine decision"]);
      expect(engineProblems([row], saves({ ...button({ dyn: {} }), ...look }), shape(), at(stored), decideEngine)).toEqual([]);
    });
    it("planted: the real plan clears an old field below props.dyn and keeps props.dyn (fixture check)", () => {
      const real: Row = { control: "part-choice/style/card-colour", entry: "part-choice", kind: "look", look_kind: "value",
        role: "answer_card", look: ["box.fill.colour"], desktop: false, options: {},
        binding: { owner: "part", path: "props.dyn.choice_look.card_colour", valueMap: [] } };
      const fx = (r: Row, old: unknown) => saveFixture("part-choice", r, old);
      expect(engineProblems([real], realPlan, shape(), fx, decideEngine)).toEqual([]);
      const { after } = storedBeforeAfter(fx(real, "#123456"), realPlan({ ...fx(real, "#123456"), rows: [real],
        control: { id: real.control, value: "#123456" } }));
      expect(enginePaths(after)).toContain("section.content_json.components.0.props.dyn");
      expect(plannedLooks(realPlan({ ...fx(real, "#123456"), rows: [real], control: { id: real.control, value: "#123456" } })))
        .toEqual({ answer_card: { "box.fill.colour": "#123456" } });
    });
    it.each(ENTRIES)("%s", entry => {
      expect(engineProblems(rowsOf(entry), realPlan, shape(), (r, old) => saveFixture(entry, r, old), decideEngine)).toEqual([]);
    });
  });

  describe("preset chips write the same stored value as the exact value", () => {
    const row: Row = { control: "c", kind: "look", look_kind: "preset", role: "button", look: ["box.corners.all"],
      options: { Pill: { "box.corners.all": 999 } } };
    const honest: PlanSave = () => [{ method: "PATCH", url: "/s", body: { look: { button: { "box.corners.all": 999 } } } }];
    const fx = () => saveFixture("part-button");
    it("planted: an option that writes a second field is caught", () => {
      expect(presetProblems([row], honest, fx)).toEqual([]);
      const extra: PlanSave = i => [{ method: "PATCH", url: "/s", body: { look: { button: { "box.corners.all": 999,
        ...(i.control ? { "box.corners.tl": 999 } : {}) } } } }];
      expect(presetProblems([row], extra, fx)).toHaveLength(2);
    });
    it.each(ENTRIES)("%s", entry => {
      expect(presetProblems(rowsOf(entry), realPlan, r => saveFixture(entry, r))).toEqual([]);
    });
  });
});
