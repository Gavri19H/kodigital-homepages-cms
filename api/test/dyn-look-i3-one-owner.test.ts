// CONTRACT §6 rule 2 / §12 I3 "one owner per look value". Owner: "the sections are, in the CMS logic, a designless
// card, and the theme define the design language". Each look value is stored once: a new-panel save (exact value,
// preset chip = its option's keys, reset = null) and an existing control on a newer-engine funnel (it writes THROUGH
// its mapping row) leave, at the scope saved, exactly one stored location for the value — the new key — and no old
// field mapped to it; a reset leaves none.
// Real part: test roles = env LOOKS_I3_ROLES (comma list) else shape.v1.json g1_roles; rows = look/map/*.json
// (`_` files are templates) with kind "look" of those roles. For each role × key reachable by a row × scope the key
// can live (validateLook = [] there; part scope also needs a part of the funnel drawing the role, declareElements) ×
// each order of the operations, planLookSave → lookSaveRequests is sent to the real admin handlers on sqlite seeded
// from the committed production-config fixture (themes KV from its kv/ file), on one newer-engine funnel, and the
// stored records are read back. Each order starts from the stored records, plus every old field mapped to the key at
// that scope whose row has a valueMap (so a save must clear it). Orders: 24 with a preset row, else 6.
// planLookSave inputs per scope (the draft interface does not pin them; this test's reading):
//   theme  → targetId = saved theme id,    current = the ThemeRecord;
//   funnel → targetId = funnel public id,  current = { theme: theme_json, frame: frame_config_json };
//   part   → targetId = section public id, current = { section: section API record, node, nodePath }.
// The real `it`s fail with "look module missing" until look/index.ts, shape.v1.json and map/ exist.
import "../src/admin/leadgen/inspector/binder";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { AFTER_KEY, PHASE_STATES, phaseKeys } from "../scripts/dyn-look/check7";
import { roleById } from "../src/public/leadgen/look/index";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { sectionRowToApi } from "../src/admin/leadgen/sections-handlers";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { THEME_RECORD_FONT_NAMES } from "../src/public/leadgen/designs/theme";
import { ctxCapture, makeKvStub, settle } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

const API = fileURLToPath(new URL("..", import.meta.url));
const LOOK = "src/public/leadgen/look";
const INDEX = `${LOOK}/index.ts`;
const MAP_DIR = `${LOOK}/map`;
const SHAPE = `${LOOK}/shape.v2.json`; // v2 (CR-S2-24): check 7 phase keys include the v2 keys
const LG = "/api/admin/leadgen";
const THEMES_KEY = "lg-funnel-themes";
const SETUP_MS = 60_000;
// This file is part 1. Parts 2–5 set their part number and import this suite. Every role runs in exactly one part
// (role index % I3_SHARDS); LOOKS_I3_ROLES still names the roles, split the same way.
export const I3_SHARDS = 5;
const I3_PART = Number(process.env.LOOKS_I3_PART_SET ?? "1");
delete process.env.LOOKS_I3_PART_SET; // read once: a later file in the same worker is part 1 again

type Obj = Record<string, unknown>;
export type Scope = "theme" | "funnel" | "part";
export type Op = "preset" | "exact" | "control" | "reset";
const SCOPES: readonly Scope[] = ["theme", "funnel", "part"];
export interface MapRow {
  control: string;
  entry?: string;
  kind?: string;
  look_kind?: string;
  role?: string;
  look?: readonly string[];
  options?: Readonly<Record<string, Readonly<Obj>>>;
  desktop?: boolean;
  binding?: { owner?: string; path?: string; valueMap?: readonly { option?: string; stored?: unknown; path?: string }[] } | null;
}
/** The stored records of one funnel by scope: where the new keys and the old fields live. */
export interface StoredRecords {
  theme?: Obj; // saved ThemeRecord; new keys at .looks
  funnel?: { theme: Obj; frame: Obj }; // leadgen_funnels.theme_json (new keys at .looks) and frame_config_json
  part?: { section: Obj; node: Obj; nodePath?: number[] }; // section API record and the part node (new keys at .look)
}

const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const has = (v: unknown) => v !== undefined && v !== null;

/** Where a scope keeps its new keys, and which old-field owners (binding.owner) it holds, in which record. */
const NEW_PLACE: Record<Scope, (s: StoredRecords) => unknown> = {
  theme: s => s.theme?.looks, funnel: s => s.funnel?.theme.looks, part: s => s.part?.node.look,
};
const OLD_OWNERS: Record<Scope, Readonly<Record<string, (s: StoredRecords) => unknown>>> = {
  theme: { theme: s => s.theme },
  // C-34: owner "theme" also edits the funnel's own dyn group inside theme_json (its dyn.* paths only).
  funnel: { "funnel-theme": s => s.funnel?.theme, theme: s => s.funnel?.theme, frame: s => s.funnel?.frame },
  part: { part: s => s.part?.node, section: s => s.part?.section },
};

/** The look keys a row writes: its `look` keys and every preset option's keys (desktop rows: the @desktop twin). */
export function rowKeys(row: MapRow): string[] {
  const keys = [...(row.look ?? []), ...Object.values(row.options ?? {}).flatMap(o => Object.keys(o))];
  return [...new Set(keys.map(k => row.desktop && !k.endsWith("@desktop") ? `${k}@desktop` : k))];
}

/** The old-field paths a row reads at `scope` (binding.path and every valueMap entry path), [] when its owner is
 *  not kept at that scope. */
function oldPaths(row: MapRow, scope: Scope): string[] {
  const owner = row.binding?.owner ?? "";
  if (!OLD_OWNERS[scope][owner]) return [];
  const paths = [row.binding?.path, ...(row.binding?.valueMap ?? []).map(v => v.path)].filter((p): p is string => !!p);
  return [...new Set(paths)].filter(p => !(scope === "funnel" && owner === "theme" && !p.startsWith("dyn.")));
}

/** Every value held at a dotted path; `$row` walks every list row. */
function valuesAt(record: unknown, path: string): unknown[] {
  let at: unknown[] = [record];
  for (const seg of path.split(".")) {
    at = at.flatMap(v => seg === "$row" ? (Array.isArray(v) ? v : [])
      : v !== null && typeof v === "object" && Object.hasOwn(v, seg) ? [(v as Obj)[seg]] : []);
  }
  return at.filter(has);
}

/** The places holding a value for (role, key) at `scope`: the new key, plus every old field named by a look row of
 *  that role mapped to the key. */
export function storedLocations(s: StoredRecords, rows: readonly MapRow[], role: string, key: string, scope: Scope): string[] {
  const out: string[] = [];
  const place = NEW_PLACE[scope](s);
  if (isObj(place) && isObj(place[role]) && has(place[role][key])) out.push(`new ${scope}.${role}.${key}`);
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.kind !== "look" || row.role !== role || !rowKeys(row).includes(key)) continue;
    const owner = row.binding?.owner ?? "";
    for (const path of oldPaths(row, scope)) {
      const id = `old ${owner}:${path}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (valuesAt(OLD_OWNERS[scope][owner]!(s), path).length) out.push(id);
    }
  }
  return out;
}

/** I3 checker (pure): after a set (preset/exact/control) exactly one location, the new key; after reset none. */
export function checkOneOwner(s: StoredRecords, rows: readonly MapRow[], role: string, key: string, scope: Scope, op: Op): string[] {
  const locations = storedLocations(s, rows, role, key, scope);
  const want = op === "reset" ? 0 : 1;
  const where = `${scope} ${role} ${key} after ${op}`;
  const problems: string[] = [];
  if (locations.length !== want) problems.push(`${where}: ${locations.length} stored locations, want ${want} [${locations.join(", ")}]`);
  const old = locations.filter(l => l.startsWith("old "));
  if (old.length) problems.push(`${where}: old field left [${old.join(", ")}]`);
  return problems;
}

// S2-R2R3 (interface review F1, m): every binding kind is seeded. Besides restore's valueMap plant, each case seeds,
// for every look row of the role mapped to the key whose owner the scope holds (restore's reach: part ← "part" of the
// part's entry, funnel ← "frame" and, in an inline theme_json, "funnel-theme"/"theme" dyn.* fields, theme ← "theme"):
// binding.path of a row without valueMap, each binding.owns path, each binding.clears path (array form and every
// option's paths of the per-option record) and, at part scope, binding.typePaths[<the node's type>]. After every
// new-panel save (preset chip, exact value, reset) none of them may hold a value.
export type SeedKind = "path" | "owns" | "clears" | "clears-record" | "typePaths";
export interface Seed { kind: SeedKind; owner: string; path: string }
type SeedBinding = NonNullable<MapRow["binding"]> & {
  owns?: readonly string[];
  clears?: readonly string[] | Readonly<Record<string, readonly string[]>>;
  typePaths?: Readonly<Record<string, string>>;
};

/** The old fields of `row` to seed at `scope` (a part node of type `nodeType`); [] when its owner is not kept there. */
export function seedPathsOf(row: MapRow, scope: Scope, nodeType?: string): Seed[] {
  const b = row.binding as SeedBinding | null | undefined;
  const owner = b?.owner ?? "";
  if (!b || !OLD_OWNERS[scope][owner]) return [];
  const out: Seed[] = [];
  if (!b.valueMap?.length && b.path) out.push({ kind: "path", owner, path: b.path });
  for (const path of b.owns ?? []) out.push({ kind: "owns", owner, path });
  if (Array.isArray(b.clears)) for (const path of b.clears) out.push({ kind: "clears", owner, path });
  else for (const path of Object.values(b.clears ?? {}).flat()) out.push({ kind: "clears-record", owner, path });
  const typed = scope === "part" && nodeType && b.typePaths && Object.hasOwn(b.typePaths, nodeType) ? b.typePaths[nodeType] : undefined;
  if (typed) out.push({ kind: "typePaths", owner, path: typed });
  const seen = new Set<string>();
  return out.filter(s => {
    const id = `${s.owner} ${s.path}`;
    if (!s.path || s.path.split(".").includes("$row") || seen.has(id)) return false;
    seen.add(id);
    return !(scope === "funnel" && owner === "theme" && !s.path.startsWith("dyn."));
  });
}

/** Writes `value` at every seed path of `record` (shorter paths first, so a deeper seed keeps its own leaf). */
export function seedRecord(record: Obj, seeds: readonly Seed[], value: unknown): void {
  for (const s of [...seeds].sort((a, b) => a.path.split(".").length - b.path.split(".").length)) {
    const segs = s.path.split(".");
    let at = record;
    for (const seg of segs.slice(0, -1)) at = isObj(at[seg]) ? at[seg] as Obj : (at[seg] = {}) as Obj;
    at[segs.at(-1)!] = value;
  }
}

/** I3 seed check (pure): every seed still holding a value after a save, as one problem; [] when none is left. */
export function seedsLeft(s: StoredRecords, scope: Scope, seeds: readonly Seed[], where: string): string[] {
  const left = seeds.filter(seed => valuesAt(OLD_OWNERS[scope][seed.owner]?.(s), seed.path).length > 0);
  return left.length ? [`${where}: seeded old field left [${left.map(x => `${x.kind} ${x.owner}:${x.path}`).join(", ")}]`] : [];
}

// ---- real part ----

interface LookModule {
  validateLook(v: unknown, where: Scope): unknown[];
  declareElements(partType: string): { role: string }[];
  planLookSave(i: Obj): unknown;
  lookSaveRequests(plan: unknown): { method: string; url: string; body: unknown }[];
}
interface Loaded { look: LookModule; shape: Obj; rows: MapRow[]; roles: string[] }

let loading: Promise<Loaded> | undefined;
function loadLook(): Promise<Loaded> {
  return loading ??= (async () => {
    const absent = [INDEX, SHAPE, MAP_DIR].filter(p => !existsSync(join(API, p)));
    if (absent.length) throw new Error(`look module missing: ${absent.join(", ")}`);
    const look = await import(/* @vite-ignore */ pathToFileURL(join(API, INDEX)).href) as LookModule;
    const shape = JSON.parse(readFileSync(join(API, SHAPE), "utf8")) as Obj;
    const rows = readdirSync(join(API, MAP_DIR)).filter(f => f.endsWith(".json") && !f.startsWith("_")).sort()
      .flatMap(f => JSON.parse(readFileSync(join(API, MAP_DIR, f), "utf8")) as MapRow[]);
    const env = process.env.LOOKS_I3_ROLES?.split(",").map(r => r.trim()).filter(Boolean);
    const all = env?.length ? env : shape.g1_roles as string[];
    return { look, shape, rows, roles: all.filter((_, i) => i % I3_SHARDS === I3_PART - 1) };
  })();
}

/** A valid sample of a shape value (mid-range number, 2nd enum member, `stored` string forms). */
function sample(spec: unknown): unknown {
  if (spec === "colour") return "#336699";
  if (spec === "font") return THEME_RECORD_FONT_NAMES[1] ?? THEME_RECORD_FONT_NAMES[0];
  if (spec === "bool") return true;
  if (spec === "curve") return "ease-out";
  if (!isObj(spec)) throw new Error(`no sample for ${JSON.stringify(spec)}`);
  if (Array.isArray(spec.enum)) return spec.enum[spec.enum.length > 1 ? 1 : 0];
  for (const unit of ["px", "int", "num", "pct"]) {
    const r = spec[unit];
    if (Array.isArray(r)) {
      const step = typeof spec.step === "number" ? spec.step : 1;
      return Number((r[0] + Math.round((r[1] - r[0]) / 2 / step) * step).toFixed(4));
    }
  }
  if (Array.isArray(spec.oneOf)) {
    const first = spec.oneOf[0] as Obj;
    const v = sample(first);
    if (typeof spec.stored !== "string" || typeof v !== "number") return v;
    return `${v}${first.px ? "px" : first.pct ? "%" : String(first.unit ?? "")}`;
  }
  throw new Error(`no sample for ${JSON.stringify(spec)}`);
}
function exactValue(shape: Obj, key: string, role?: string): unknown {
  const base = key.replace(/@(?:desktop|phone)$/, "");
  const [group, , value] = base.split(".");
  const of = (o: unknown) => (isObj(o) && isObj(o.values) ? o.values : {}) as Obj;
  if (group === "state") { const s = of(shape.states)[value ?? ""]; const own = isObj(s) && isObj(s.enum_per_role) && role !== undefined ? s.enum_per_role[role] : undefined; return sample(Array.isArray(own) ? { enum: own } : s); }
  if (group === "motion") return sample(of(shape.motion)[value ?? ""]);
  const spec = of(shape)[base.startsWith("place.above_after.") ? "place.above_after.<role>" : base];
  // v2 enum_per_role (place.variant): this role's own choices.
  const perRole = isObj(spec) && isObj(spec.enum_per_role) && role !== undefined ? spec.enum_per_role[role] : undefined;
  return sample(Array.isArray(perRole) ? { enum: perRole } : spec);
}

interface Part { sectionId: number; publicId: string; nodePath: number[]; entry: string; contentJson?: string }
interface Harness {
  db: SqliteDb; env: Env; store: Map<string, string>; kv: string;
  funnel: { id: number; public_id: string; theme_json: string | null; frame_config_json: string | null };
  themeId: string; parts: Map<string, Part>; sections: Map<number, LeadgenSectionRow>;
}

const parseObj = (s: unknown): Obj => { try { const v = typeof s === "string" ? JSON.parse(s) : null; return isObj(v) ? v : {}; } catch { return {}; } };
function* walk(nodes: unknown, path: number[] = []): Generator<[Obj, number[]]> {
  if (!Array.isArray(nodes)) return;
  for (const [i, node] of nodes.entries()) {
    if (!isObj(node)) continue;
    yield [node, [...path, i]];
    yield* walk(node.children, [...path, i]);
  }
}
function nodeAt(content: unknown, nodePath: number[]): Obj {
  let nodes = isObj(content) ? content.components : undefined;
  let node: unknown;
  for (const i of nodePath) { node = Array.isArray(nodes) ? nodes[i] : undefined; nodes = isObj(node) ? node.children : undefined; }
  if (!isObj(node)) throw new Error(`part node gone at ${nodePath.join("/")}`);
  return node;
}

let harness: Promise<Harness> | undefined;
function setup(l: Loaded): Promise<Harness> {
  return harness ??= (async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("No external requests")));
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const env = makeEnv(db);
    const { kv, store } = makeKvStub();
    // A save's cache purge lists by prefix; the stub's list ignores it and would wipe the themes key.
    env.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(o?: { prefix?: string }) {
        return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
      },
    });
    store.set(THEMES_KEY, JSON.stringify(themes));
    const funnels = db.prepare("SELECT id, public_id, theme_json, frame_config_json FROM leadgen_funnels ORDER BY id").all() as Harness["funnel"][];
    let best: { funnel: Harness["funnel"]; parts: Map<string, Part>; sections: Map<number, LeadgenSectionRow> } | undefined;
    for (const funnel of funnels) {
      const res = await admin.request(`${LG}/funnels/${encodeURIComponent(funnel.public_id)}/engine`, {}, env, ctxCapture().ctx);
      if (!res.ok || (await res.json() as { dyn_engine?: boolean }).dyn_engine !== true) continue;
      const rows = db.prepare(`SELECT DISTINCT s.* FROM leadgen_sections s
        JOIN leadgen_funnel_variant_sections vs ON vs.section_id = s.id
        JOIN leadgen_funnel_variants v ON v.id = vs.variant_id WHERE v.funnel_id = ? ORDER BY s.id`).all(funnel.id) as LeadgenSectionRow[];
      const parts = new Map<string, Part>();
      for (const row of rows) {
        for (const [node, nodePath] of walk(parseObj(row.content_json).components)) {
          const entry = lookEntryOf(PART_ENTRIES, node);
          if (!entry) continue;
          for (const { role } of l.look.declareElements(entry)) {
            if (l.roles.includes(role) && !parts.has(role)) parts.set(role, { sectionId: row.id, publicId: row.public_id, nodePath, entry });
          }
        }
      }
      if (!best || parts.size > best.parts.size) best = { funnel, parts, sections: new Map(rows.map(r => [r.id, r])) };
    }
    if (!best) throw new Error("no newer-engine funnel in the fixture");
    const own = parseObj(best.funnel.theme_json).theme_id;
    const themeId = typeof own === "string" && own in themes ? own : Object.keys(themes).sort()[0]!;
    return { db, env, store, kv: store.get(THEMES_KEY)!, funnel: best.funnel, themeId, parts: best.parts, sections: best.sections };
  })();
}

function readStored(h: Harness, { scope, part }: Case): StoredRecords {
  if (scope === "theme") return { theme: (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId] };
  if (scope === "funnel") {
    const r = h.db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE id = ?").get(h.funnel.id) as Obj;
    return { funnel: { theme: parseObj(r.theme_json), frame: parseObj(r.frame_config_json) } };
  }
  if (!part) throw new Error("Missing part target");
  const row = h.db.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(part.sectionId) as LeadgenSectionRow;
  const section = sectionRowToApi(row) as unknown as Obj;
  return { part: { section, node: nodeAt(section.content_json, part.nodePath), nodePath: part.nodePath } };
}

function setPath(record: Obj, path: string, value: unknown): void {
  const segs = path.split(".");
  let at = record;
  for (const seg of segs.slice(0, -1)) at = isObj(at[seg]) ? at[seg] as Obj : (at[seg] = {}) as Obj;
  at[segs.at(-1)!] = value;
}

/** Back to the fixture's records for `scope`, then plant the old fields mapped to (role, key) that have a valueMap. */
function restore(h: Harness, l: Loaded, { scope, role, key, part }: Case): number {
  const plant = (record: Obj, owner: string, entry?: string) => {
    let n = 0;
    for (const row of l.rows) {
      const first = row.binding?.valueMap?.[0];
      if (row.kind !== "look" || row.role !== role || row.binding?.owner !== owner || !first || !rowKeys(row).includes(key)) continue;
      if (entry && row.entry !== entry) continue;
      const path = first.path ?? row.binding?.path;
      if (!path || path.includes("$row") || !oldPaths(row, scope).includes(path)) continue;
      setPath(record, path, first.stored);
      n++;
    }
    return n;
  };
  if (scope === "theme") {
    const all = JSON.parse(h.kv) as Record<string, Obj>;
    const n = plant(all[h.themeId]!, "theme");
    h.store.set(THEMES_KEY, JSON.stringify(all));
    return n;
  }
  if (scope === "funnel") {
    const theme = parseObj(h.funnel.theme_json), frame = parseObj(h.funnel.frame_config_json);
    // Owner "funnel-theme"/"theme" fields sit in theme_json only for an inline theme (a theme_id refuses other keys).
    const inline = Object.keys(theme).length > 0 && !("theme_id" in theme);
    const n = (inline ? plant(theme, "funnel-theme") + plant(theme, "theme") : 0) + plant(frame, "frame");
    const json = (o: Obj, before: string | null) => Object.keys(o).length || before !== null ? JSON.stringify(o) : null;
    h.db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ? WHERE id = ?")
      .run(n ? json(theme, h.funnel.theme_json) : h.funnel.theme_json, n ? json(frame, h.funnel.frame_config_json) : h.funnel.frame_config_json, h.funnel.id);
    return n;
  }
  if (!part) throw new Error(`Missing part target for ${role} ${key}`);
  const row = { ...h.sections.get(part.sectionId)! };
  if (part.contentJson) row.content_json = part.contentJson;
  const content = parseObj(row.content_json);
  const node = nodeAt(content, part.nodePath);
  if (lookEntryOf(PART_ENTRIES, node) !== part.entry) throw new Error(`Wrong part entry for ${role} ${key}`);
  const n = plant(node, "part", part.entry);
  const cols = Object.keys(row).filter(c => c !== "id");
  h.db.prepare(`UPDATE leadgen_sections SET ${cols.map(c => `"${c}" = ?`).join(", ")} WHERE id = ?`)
    .run(...cols.map(c => c === "content_json" && n ? JSON.stringify(content) : (row as unknown as Obj)[c]), row.id);
  return n;
}

interface Case { role: string; key: string; scope: Scope; part?: Part; ops: Op[]; value: unknown; preset?: Obj; control?: { id: string; value: unknown } }

/** S2-R3b: every shape value of check 7's current phase for `role` (phaseKeys: a value the role is not offered, shape
 *  `not_on`, is skipped; state keys only for the states the role declares), place.above_after.<role> stored as
 *  place.above_after.headline (the instance phaseKeys checks). A key no row maps gets exact + reset (casesFor). */
function phaseLookKeys(role: string): string[] {
  const def = roleById(role);
  return def ? phaseKeys(def).keys.map(k => k === AFTER_KEY ? "place.above_after.headline" : k) : [];
}

function casesFor(h: Harness, l: Loaded, role: string, problems: string[]): Case[] {
  const roleRows = l.rows.filter(r => r.kind === "look" && r.role === role);
  const out: Case[] = [];
  for (const key of [...new Set([...roleRows.flatMap(rowKeys), ...phaseLookKeys(role)])].sort()) {
    let value: unknown;
    try { value = exactValue(l.shape, key, role); } catch (e) { problems.push(`${role} ${key}: ${(e as Error).message}`); continue; }
    const presetRow = roleRows.find(r => r.look_kind === "preset" && Object.values(r.options ?? {}).some(o => key in o));
    const preset = presetRow && Object.values(presetRow.options!).find(o => key in o) as Obj;
    for (const scope of SCOPES) {
      if (scope === "part" && !h.parts.has(role)) continue;
      if (l.look.validateLook({ [role]: { [key]: value } }, scope).length) continue;
      // The old control: a row mapped to the key whose old field is kept at this scope.
      const candidates = roleRows.filter(r => rowKeys(r).includes(key) && oldPaths(r, scope).length > 0);
      let part = scope === "part" ? h.parts.get(role) : undefined;
      let row = candidates.find(r => r.binding?.owner !== "part" || r.entry === part?.entry);
      if (!row && part && candidates.length) {
        // Some controls exist only on vehicle questions. Use the same fixture node and path for the whole order.
        const content = parseObj(h.sections.get(part.sectionId)!.content_json);
        const node = nodeAt(content, part.nodePath);
        node.props = { ...(isObj(node.props) ? node.props : {}),
          choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1] };
        const entry = lookEntryOf(PART_ENTRIES, node);
        row = candidates.find(r => r.entry === entry);
        if (!entry || !row || !l.look.declareElements(entry).some(e => e.role === role))
          throw new Error(`No matching part for ${role} ${key}`);
        part = { ...part, entry, contentJson: JSON.stringify(content) };
      }
      const option = row?.look_kind === "preset" ? Object.entries(row.options ?? {}).find(([, o]) => key in o)?.[0] : undefined;
      const control = row && { id: row.control, value: option ?? value };
      const ops: Op[] = [...(preset ? ["preset" as const] : []), "exact", ...(control ? ["control" as const] : []), "reset"];
      out.push({ role, key, scope, part, ops, value, ...(preset && { preset }), ...(control && { control }) });
    }
  }
  return out;
}

/** X56 (S0): the state.<state>.tick cases a role no longer runs, by name (role key scope): check 7's phase leaves the
 *  tick out on a role that draws none (phaseKeys), so casesFor builds none; the scopes are the ones casesFor would use. */
function droppedTickCases(h: Harness, l: Loaded, role: string): string[] {
  const def = roleById(role);
  const kept = new Set([...l.rows.filter(r => r.kind === "look" && r.role === role).flatMap(rowKeys), ...phaseLookKeys(role)]);
  const keys = PHASE_STATES.filter(name => def?.states?.[name]).map(name => `state.${name}.tick`).filter(key => !kept.has(key));
  return keys.flatMap(key => SCOPES.filter(scope => (scope !== "part" || h.parts.has(role)) &&
    !l.look.validateLook({ [role]: { [key]: exactValue(l.shape, key) } }, scope).length).map(scope => `${role} ${key} ${scope}`));
}

function orders<T>(items: readonly T[]): T[][] {
  return items.length <= 1 ? [[...items]] : items.flatMap((x, i) => orders([...items.slice(0, i), ...items.slice(i + 1)]).map(rest => [x, ...rest]));
}

function shardPlan(inventory: readonly { cases: { permutations: Op[][] }[] }[]) {
  const expected = { cases: 0, orders: 0, ops: 0 };
  for (const { cases } of inventory) {
    expected.cases += cases.length;
    for (const { permutations } of cases) {
      expected.orders += permutations.length;
      for (const order of permutations) expected.ops += order.length;
    }
  }
  // CI took 239,579 ms for 4,332 operations (~55 ms each). Allow over twice that time, plus a unit
  // per case and per restore/seed. Leave Vitest time to report a guard failure and the counts.
  const budgetMs = SETUP_MS + 120 * (expected.cases + expected.orders + expected.ops);
  return { expected, budgetMs, timeoutMs: budgetMs + 60_000 };
}

function stopMatrix(elapsedMs: number, budgetMs: number, ordersRun: number, problems: string[]): boolean {
  if (elapsedMs > budgetMs || problems.length > 200) {
    problems.push(`stopped after ${ordersRun} orders (${Math.round(elapsedMs)} ms of ${budgetMs} ms, ${problems.length} problems)`);
    return true;
  }
  return false;
}

async function apply(h: Harness, l: Loaded, c: Case, op: Op): Promise<string[]> {
  const where = `${c.scope} ${c.role} ${c.key} after ${op}`;
  const stored = readStored(h, c);
  const target = c.scope === "theme" ? { targetId: h.themeId, current: stored.theme }
    : c.scope === "funnel" ? { targetId: h.funnel.public_id, current: stored.funnel }
    : { targetId: c.part!.publicId, current: stored.part };
  const input = { scope: c.scope, ...target, rows: l.rows, ...(op === "control" ? { control: c.control } : {
    role: c.role, changes: op === "preset" ? c.preset : { [c.key]: op === "exact" ? c.value : null },
  }) };
  try {
    for (const req of l.look.lookSaveRequests(l.look.planLookSave(input))) {
      const { ctx, promises } = ctxCapture();
      const res = await admin.request(req.url.startsWith("/api/") ? req.url : LG + req.url, {
        method: req.method, headers: { "content-type": "application/json" }, body: JSON.stringify(req.body),
      }, h.env, ctx);
      await settle(promises);
      if (!res.ok) return [`${where}: ${req.method} ${c.scope} save refused ${res.status} ${(await res.text()).slice(0, 160)}`];
    }
  } catch (e) {
    return [`${where}: ${(e as Error).message}`];
  }
  const after = readStored(h, c);
  const field = countField(c);
  return field ? checkCount(after, c, field, op) : checkOneOwner(after, l.rows, c.role, c.key, c.scope, op);
}

/** S0-0075 (1eb2f73a): how a headline counts has one place too, the part's own count_up, which is also the switch; the look keeps none.
 *  Here the save gets seconds in place of the look's milliseconds. */
const COUNT_FIELDS: Readonly<Record<string, string>> = { "motion.count.from": "from", "motion.count.duration_ms": "seconds", "motion.count.in_turn": "in_turn" };
/** The headline alone: every other role keeps its count in the look. */
const countField = (c: Case) => c.scope === "part" && c.role === "headline" ? COUNT_FIELDS[c.key] : undefined;
function checkCount(s: StoredRecords, c: Case, field: string, op: Op): string[] {
  const node = s.part!.node, own = valuesAt(node, `props.dyn.count_up.${field}`);
  const want = op === "reset" ? [] : [field === "seconds" ? Number(c.value) / 1000 : c.value];
  const problems: string[] = [];
  if (JSON.stringify(own) !== JSON.stringify(want)) problems.push(`part ${c.role} ${c.key} after ${op}: count_up.${field} holds ${JSON.stringify(own)}, want ${JSON.stringify(want)}`);
  if (has(((node.look as Obj | undefined)?.[c.role] as Obj | undefined)?.[c.key])) problems.push(`part ${c.role} ${c.key} after ${op}: also stored in the look`);
  return problems;
}

/** After restore: seeds every binding kind's old fields (seedPathsOf) of the case's rows into the stored records. */
function seedOwned(h: Harness, l: Loaded, c: Case): Seed[] {
  const plant = (record: Obj, owner: string, entry?: string, nodeType?: string): Seed[] => {
    const seeds = l.rows.filter(r => r.kind === "look" && r.role === c.role && r.binding?.owner === owner
      && rowKeys(r).includes(c.key) && (!entry || r.entry === entry)).flatMap(r => seedPathsOf(r, c.scope, nodeType));
    seedRecord(record, seeds, c.value);
    return seeds;
  };
  if (c.scope === "theme") {
    const all = JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>;
    const seeds = plant(all[h.themeId]!, "theme");
    if (seeds.length) h.store.set(THEMES_KEY, JSON.stringify(all));
    return seeds;
  }
  if (c.scope === "funnel") {
    const r = h.db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE id = ?").get(h.funnel.id) as Obj;
    const theme = parseObj(r.theme_json), frame = parseObj(r.frame_config_json);
    const inline = Object.keys(theme).length > 0 && !("theme_id" in theme);
    const themeSeeds = inline ? [...plant(theme, "funnel-theme"), ...plant(theme, "theme")] : [];
    const frameSeeds = plant(frame, "frame");
    if (themeSeeds.length || frameSeeds.length) {
      h.db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ? WHERE id = ?").run(
        themeSeeds.length ? JSON.stringify(theme) : r.theme_json, frameSeeds.length ? JSON.stringify(frame) : r.frame_config_json, h.funnel.id);
    }
    return [...themeSeeds, ...frameSeeds];
  }
  const part = c.part!;
  const row = h.db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(part.sectionId) as Obj;
  const content = parseObj(row.content_json);
  const node = nodeAt(content, part.nodePath);
  const seeds = plant(node, "part", part.entry, typeof node.type === "string" ? node.type : undefined);
  if (seeds.length) h.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(content), part.sectionId);
  return seeds;
}

afterAll(() => { vi.unstubAllGlobals(); });

describe("parts (S0 2026-12-19)", () => {
  it("every role runs in one part: parts 2 to I3_SHARDS each have their file, and no other part file exists", () => {
    const parts = readdirSync(join(API, "test")).filter(f => /^dyn-look-i3-one-owner-\d+\.test\.ts$/.test(f)).sort();
    expect(parts).toEqual(Array.from({ length: I3_SHARDS - 1 }, (_, i) => `dyn-look-i3-one-owner-${i + 2}.test.ts`).sort());
  });
});

describe("real save plans on the fixture", async () => {
  // Vitest needs the timeout at registration. Generate once, before starting the matrix clock.
  const l = await loadLook();
  const h = await setup(l);
  const generationProblems: string[] = [];
  const inventory = l.roles.map(role => ({
    role,
    cases: casesFor(h, l, role, generationProblems).map(c => ({ ...c, permutations: orders(c.ops) })),
  }));
  const { expected, budgetMs, timeoutMs } = shardPlan(inventory);

  it("every test role has a reachable key and a scope to test", () => {
    const empty = inventory.filter(r => !r.cases.length).map(r => r.role);
    console.log(`i3_roles=${l.roles.length} i3_roles_with_parts=${h.parts.size} i3_theme_records=${Object.keys(themes).length}`);
    expect(empty).toEqual([]);
  }, SETUP_MS);

  it("scales with cases and permutations so the last role runs past the former cutoff", () => {
    const simple = { permutations: orders<Op>(["exact", "reset"]) };
    const full = { permutations: orders<Op>(["preset", "exact", "control", "reset"]) };
    expect(shardPlan([{ cases: [full] }]).budgetMs).toBeGreaterThan(shardPlan([{ cases: [simple] }]).budgetMs);

    // At 56 ms/op, 45 four-operation cases alone cost 241,920 ms. A short role override can leave a part empty.
    const tail = inventory.length ? inventory : [{ role: "last", cases: [simple] }];
    const expanded = [{ role: "first", cases: Array.from({ length: 45 }, () => full) }, ...tail];
    const larger = shardPlan(expanded);
    expect(larger.budgetMs).toBeGreaterThan(budgetMs);
    expect(larger.timeoutMs).toBeGreaterThan(timeoutMs);
    expect(larger.timeoutMs).toBeGreaterThan(larger.budgetMs);

    const completedRoles = (limitMs: number) => {
      const completed: string[] = [];
      const problems: string[] = [];
      let elapsed = 0, count = 0;
      for (const { role, cases } of expanded) {
        for (const { permutations } of cases) for (const order of permutations) {
          if (stopMatrix(elapsed, limitMs, count, problems)) return completed;
          elapsed += order.length * 56;
          count++;
        }
        completed.push(role);
      }
      return completed;
    };
    expect(completedRoles(240_000)).toEqual([]);
    expect(completedRoles(larger.budgetMs)).toEqual(expanded.map(r => r.role));
  });

  it("role × key × scope × order of (preset chip, exact value, old control, reset) leaves one stored location", async () => {
    const started = performance.now();
    const n = { cases: 0, orders: 0, ops: 0, planted: 0 };
    const problems = [...generationProblems];
    const perRole = new Map<string, number>(); // S2-R2R3: cases run per test role (0 = the role was tested vacuously)
    const partPerRole = new Map<string, number>(); // S2-R3b: part-scope cases run per test role
    const seeded: Record<SeedKind, number> = { path: 0, owns: 0, clears: 0, "clears-record": 0, typePaths: 0 };
    const roles = l.roles;
    let tickSkipped = 0;
    try {
      outer: for (const { role, cases } of inventory) {
        for (const name of droppedTickCases(h, l, role)) {
          tickSkipped++;
          console.log(`i3 skipped by design: ${name}: G2: tick draws nothing on this role (X21 not_on, S0 handoff)`);
        }
        for (const c of cases) {
          for (const order of c.permutations) {
            if (stopMatrix(performance.now() - started, budgetMs, n.orders, problems)) break outer;
            n.orders++;
            n.planted += restore(h, l, c);
            const seeds = seedOwned(h, l, c);
            for (const s of seeds) seeded[s.kind]++;
            for (const op of order) {
              n.ops++;
              const found = await apply(h, l, c, op);
              if (!found.length && op !== "control") found.push(...seedsLeft(readStored(h, c), c.scope, countField(c) ? seeds.filter(x => !x.path.startsWith("props.dyn.count_up.")) : seeds, `${c.scope} ${c.role} ${c.key} after ${op}`));
              problems.push(...found.map(p => `${p} (order ${order.join(">")})`));
              if (found.length) break;
            }
          }
          n.cases++;
          perRole.set(role, (perRole.get(role) ?? 0) + 1);
          if (c.scope === "part") partPerRole.set(role, (partPerRole.get(role) ?? 0) + 1);
        }
      }
    } finally {
      console.log(`i3_cases=${n.cases} i3_orders=${n.orders} i3_ops=${n.ops} i3_old_planted=${n.planted} i3_problems=${problems.length} i3_ms=${Math.round(performance.now() - started)}`
        + ` i3_part=${I3_PART} i3_budget_ms=${budgetMs} i3_timeout_ms=${timeoutMs}`);
      console.log(`i3_cases_per_role=${JSON.stringify(Object.fromEntries(roles.map(r => [r, perRole.get(r) ?? 0])))} i3_seeded=${JSON.stringify(seeded)}`);
      console.log(`i3_part_cases_per_role=${JSON.stringify(Object.fromEntries(roles.map(r => [r, partPerRole.get(r) ?? 0])))}`);
      console.log(`i3_tick_skipped_by_design=${tickSkipped}`);
    }
    expect(roles.filter(role => !perRole.get(role)), "test roles that ran 0 cases").toEqual([]);
    expect({ count: problems.length, first: problems.slice(0, 40) }).toEqual({ count: 0, first: [] });
    expect(n).toMatchObject(expected);
  }, timeoutMs);
});

describe("planted", () => {
  const role = "answer_card";
  const key = "box.corners.all";
  const rows: MapRow[] = [
    { control: "planted/style/corners", entry: "part-choice", kind: "look", look_kind: "value", role, look: [key],
      binding: { owner: "part", path: "design_overrides.corners", valueMap: [{ option: "Rounded", stored: "rounded" }] } },
    { control: "planted/style/look", entry: "part-choice", kind: "look", look_kind: "preset", role,
      options: { soft: { [key]: 12, "box.fill.colour": "surface_wash" } }, binding: { owner: "part", path: "props.dyn.card_look.look" } },
  ];
  const at = (node: Obj): StoredRecords => ({ part: { section: {}, node } });
  const card = { type: "ButtonAnswerGroup" };
  // Each case first proves the clean records pass: one location (the new key) after a set, none after a reset.
  const planted = (records: StoredRecords, op: Op): string[] => {
    const clean = at({ ...card, look: { [role]: { [key]: 12 } } });
    expect(storedLocations(clean, rows, role, key, "part")).toEqual([`new part.${role}.${key}`]);
    expect(checkOneOwner(clean, rows, role, key, "part", op === "reset" ? "exact" : op)).toEqual([]);
    expect(checkOneOwner(at(card), rows, role, key, "part", "reset")).toEqual([]);
    return checkOneOwner(records, rows, role, key, "part", op);
  };

  it("a writer that set the new key and left the old field is reported (2 locations)", () => {
    const kept = at({ ...card, look: { [role]: { [key]: 12 } }, design_overrides: { corners: "rounded" } });
    expect(storedLocations(kept, rows, role, key, "part")).toHaveLength(2);
    expect(planted(kept, "exact")).toEqual([
      `part ${role} ${key} after exact: 2 stored locations, want 1 [new part.${role}.${key}, old part:design_overrides.corners]`,
      `part ${role} ${key} after exact: old field left [old part:design_overrides.corners]`,
    ]);
  });

  it("a preset chip that wrote its key twice (new key + old field) is reported", () => {
    const twice = at({ ...card, look: { [role]: { [key]: 12, "box.fill.colour": "surface_wash" } }, props: { dyn: { card_look: { look: "soft" } } } });
    expect(storedLocations(twice, rows, role, key, "part")).toEqual([`new part.${role}.${key}`, "old part:props.dyn.card_look.look"]);
    expect(planted(twice, "preset")).toEqual([
      `part ${role} ${key} after preset: 2 stored locations, want 1 [new part.${role}.${key}, old part:props.dyn.card_look.look]`,
      `part ${role} ${key} after preset: old field left [old part:props.dyn.card_look.look]`,
    ]);
  });

  it("a reset that left the old field is reported", () => {
    const left = at({ ...card, design_overrides: { corners: "rounded" } });
    expect(planted(left, "reset")).toEqual([
      `part ${role} ${key} after reset: 1 stored locations, want 0 [old part:design_overrides.corners]`,
      `part ${role} ${key} after reset: old field left [old part:design_overrides.corners]`,
    ]);
  });
});

describe("planted", () => {
  const role = "answer_card";
  const key = "box.corners.all";
  const base = { entry: "part-choice", kind: "look", look_kind: "value", role, look: [key], options: {}, desktop: false };
  // One row per binding kind, all mapped to (answer_card, box.corners.all) at owner "part".
  const rows: MapRow[] = [
    { ...base, control: "planted/style/corner-size", binding: { owner: "part", path: "", valueMap: [], owns: ["design_overrides.card_radius"] } as SeedBinding },
    { ...base, control: "planted/style/corner-px", binding: { owner: "part", path: "design_overrides.corners_px", valueMap: [], clears: ["design_overrides.corners_custom"] } as SeedBinding },
    { ...base, control: "planted/style/corner-step", binding: { owner: "part", path: "props.dyn.card_look.radius", valueMap: [],
      clears: { None: ["props.dyn.card_look.radius_style"], Small: ["props.dyn.card_look.radius_note"] } } as SeedBinding },
  ];
  const typed: MapRow = { ...base, control: "planted/style/corner-typed",
    binding: { owner: "part", path: "props.radius", valueMap: [], typePaths: { ButtonAnswerGroup: "props.answer_radius", ImageChoice: "props.image_radius" } } as SeedBinding };
  const all = [...rows, typed];
  const at = (node: Obj): StoredRecords => ({ part: { section: {}, node } });
  const seededNode = (seeds: readonly Seed[]): Obj => {
    const node: Obj = { type: "ButtonAnswerGroup", design_overrides: { corners: "rounded" } };
    seedRecord(node, seeds, 12);
    return node;
  };
  const dropLeaf = (record: Obj, path: string) => {
    const segs = path.split(".");
    let parent: unknown = record;
    for (const seg of segs.slice(0, -1)) parent = isObj(parent) ? parent[seg] : undefined;
    if (isObj(parent)) delete parent[segs.at(-1)!];
  };

  it("seeds: every binding kind is seeded at its owner's scope (typePaths: the node's type only)", () => {
    expect(all.flatMap(r => seedPathsOf(r, "part", "ButtonAnswerGroup")).map(s => `${s.kind} ${s.owner}:${s.path}`)).toEqual([
      "owns part:design_overrides.card_radius",
      "path part:design_overrides.corners_px", "clears part:design_overrides.corners_custom",
      "path part:props.dyn.card_look.radius", "clears-record part:props.dyn.card_look.radius_style",
      "clears-record part:props.dyn.card_look.radius_note",
      "path part:props.radius", "typePaths part:props.answer_radius",
    ]);
    expect(all.flatMap(r => seedPathsOf(r, "theme"))).toEqual([]);
    expect(all.flatMap(r => seedPathsOf(r, "funnel"))).toEqual([]);
  });

  it("seeds: a save plan that clears only binding.path is caught by the owns/clears/typePaths seeds", () => {
    const seeds = all.flatMap(r => seedPathsOf(r, "part", "ButtonAnswerGroup"));
    const where = `part ${role} ${key} after exact`;
    // Clean proof: every seed removed + the new key → nothing left.
    const clean = seededNode(seeds);
    for (const s of seeds) dropLeaf(clean, s.path);
    clean.look = { [role]: { [key]: 12 } };
    expect(seedsLeft(at(clean), "part", seeds, where)).toEqual([]);
    // The bad plan: the new key set, only each row's binding.path removed.
    const bad = seededNode(seeds);
    for (const r of all) if (r.binding?.path) dropLeaf(bad, r.binding.path);
    bad.look = { [role]: { [key]: 12 } };
    expect(checkOneOwner(at(bad), all, role, key, "part", "exact")).toEqual([]); // the binding.path check alone misses it
    expect(seedsLeft(at(bad), "part", seeds, where)).toEqual([`${where}: seeded old field left [`
      + "owns part:design_overrides.card_radius, clears part:design_overrides.corners_custom, "
      + "clears-record part:props.dyn.card_look.radius_style, clears-record part:props.dyn.card_look.radius_note, "
      + "typePaths part:props.answer_radius]"]);
  });

  it("seeds: the real save plan (look/save.ts) clears binding.path, owns, clears and the per-option clears record", async () => {
    const { lookSavePlanner, lookSaveRequests } = await import("../src/public/leadgen/look/save");
    const plan = lookSavePlanner({ declareElements: () => [{ role }] });
    const seeds = rows.flatMap(r => seedPathsOf(r, "part", "ButtonAnswerGroup"));
    expect(seeds.map(s => s.kind)).toEqual(["owns", "path", "clears", "path", "clears-record", "clears-record"]);
    for (const [op, changes] of [["exact", { [key]: 12 }], ["reset", { [key]: null }]] as const) {
      const current = { section: { content_json: { components: [seededNode(seeds)] } }, nodePath: [0], entry: "part-choice" };
      const requests = lookSaveRequests(plan({ scope: "part", targetId: "sec_planted", current, rows: rows as never, role, changes }));
      expect(requests).toHaveLength(1);
      const saved = ((requests[0]!.body as Obj).content_json as { components: Obj[] }).components[0]!;
      expect(seedsLeft(at(saved), "part", seeds, `part ${role} ${key} after ${op}`)).toEqual([]);
      expect(checkOneOwner(at(saved), rows, role, key, "part", op)).toEqual([]);
      expect(saved.design_overrides).toEqual({ corners: "rounded" });
    }
  });
});

describe("planted", () => {
  // S2-R3b: a key no row maps (the role's one row maps another key) has one place only, the new key: after exact it
  // must be there, after reset it must be gone.
  const role = "page";
  const key = "box.fill.colour";
  const rows: MapRow[] = [
    { control: "planted/frame/fill-type", entry: "theme-frame", kind: "look", look_kind: "value", role, look: ["box.fill.type"],
      binding: { owner: "theme", path: "planted.frame.fill_type", valueMap: [{ option: "Solid", stored: "solid" }] } },
  ];
  /** A theme-scope planner over ThemeRecord.looks: exact sets the key, reset removes it; `drop` / `keep` are the faults. */
  const save = (theme: Obj, op: "exact" | "reset", fault?: "drop" | "keep"): StoredRecords => {
    const looks = structuredClone(isObj(theme.looks) ? theme.looks : {}) as Record<string, Obj>;
    const mine: Obj = { ...looks[role] };
    if (op === "exact" && fault !== "drop") mine[key] = "#336699";
    if (op === "reset" && fault !== "keep") delete mine[key];
    return { theme: { ...theme, looks: { ...looks, [role]: mine } } };
  };

  it("a key no row maps: a planner that drops it on exact is reported (0 locations, want 1)", () => {
    expect(rows.some(r => rowKeys(r).includes(key))).toBe(false);
    const clean = save({}, "exact");
    expect(storedLocations(clean, rows, role, key, "theme")).toEqual([`new theme.${role}.${key}`]);
    expect(checkOneOwner(clean, rows, role, key, "theme", "exact")).toEqual([]);
    expect(checkOneOwner(save({}, "exact", "drop"), rows, role, key, "theme", "exact")).toEqual([
      `theme ${role} ${key} after exact: 0 stored locations, want 1 []`,
    ]);
  });

  it("a key no row maps: a planner that leaves it after reset is reported (1 location, want 0)", () => {
    const set = save({}, "exact").theme!;
    expect(checkOneOwner(save(set, "reset"), rows, role, key, "theme", "reset")).toEqual([]);
    expect(checkOneOwner(save(set, "reset", "keep"), rows, role, key, "theme", "reset")).toEqual([
      `theme ${role} ${key} after reset: 1 stored locations, want 0 [new theme.${role}.${key}]`,
    ]);
  });
});
