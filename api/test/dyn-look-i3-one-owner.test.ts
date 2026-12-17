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
import { describeRedUntil } from "./helpers/dyn-look-ci";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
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
const SHAPE = `${LOOK}/shape.v1.json`;
const LG = "/api/admin/leadgen";
const THEMES_KEY = "lg-funnel-themes";
const BUDGET_MS = 55_000;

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
    return { look, shape, rows, roles: env?.length ? env : shape.g1_roles as string[] };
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
function exactValue(shape: Obj, key: string): unknown {
  const base = key.replace(/@desktop$/, "");
  const [group, , value] = base.split(".");
  const of = (o: unknown) => (isObj(o) && isObj(o.values) ? o.values : {}) as Obj;
  if (group === "state") return sample(of(shape.states)[value ?? ""]);
  if (group === "motion") return sample(of(shape.motion)[value ?? ""]);
  return sample(of(shape)[base.startsWith("place.above_after.") ? "place.above_after.<role>" : base]);
}

interface Part { sectionId: number; publicId: string; nodePath: number[]; entry: string }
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
let started = 0; // the runtime budget counts from the first setup
function setup(l: Loaded): Promise<Harness> {
  return harness ??= (async () => {
    started = Date.now();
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
          const entry = entryForNode(node as { type: string; props?: Obj });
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

function readStored(h: Harness, scope: Scope, role: string): StoredRecords {
  if (scope === "theme") return { theme: (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId] };
  if (scope === "funnel") {
    const r = h.db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE id = ?").get(h.funnel.id) as Obj;
    return { funnel: { theme: parseObj(r.theme_json), frame: parseObj(r.frame_config_json) } };
  }
  const part = h.parts.get(role)!;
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
function restore(h: Harness, l: Loaded, scope: Scope, role: string, key: string): number {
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
  const part = h.parts.get(role)!;
  const row = { ...h.sections.get(part.sectionId)! };
  const content = parseObj(row.content_json);
  const n = plant(nodeAt(content, part.nodePath), "part", part.entry);
  const cols = Object.keys(row).filter(c => c !== "id");
  h.db.prepare(`UPDATE leadgen_sections SET ${cols.map(c => `"${c}" = ?`).join(", ")} WHERE id = ?`)
    .run(...cols.map(c => c === "content_json" && n ? JSON.stringify(content) : (row as unknown as Obj)[c]), row.id);
  return n;
}

interface Case { role: string; key: string; scope: Scope; ops: Op[]; value: unknown; preset?: Obj; control?: { id: string; value: unknown } }

function casesFor(h: Harness, l: Loaded, role: string, problems: string[]): Case[] {
  const roleRows = l.rows.filter(r => r.kind === "look" && r.role === role);
  const out: Case[] = [];
  for (const key of [...new Set(roleRows.flatMap(rowKeys))].sort()) {
    let value: unknown;
    try { value = exactValue(l.shape, key); } catch (e) { problems.push(`${role} ${key}: ${(e as Error).message}`); continue; }
    const presetRow = roleRows.find(r => r.look_kind === "preset" && Object.values(r.options ?? {}).some(o => key in o));
    const preset = presetRow && Object.values(presetRow.options!).find(o => key in o) as Obj;
    for (const scope of SCOPES) {
      if (scope === "part" && !h.parts.has(role)) continue;
      if (l.look.validateLook({ [role]: { [key]: value } }, scope).length) continue;
      // The old control: a row mapped to the key whose old field is kept at this scope.
      const row = roleRows.find(r => rowKeys(r).includes(key) && oldPaths(r, scope).length > 0);
      const option = row?.look_kind === "preset" ? Object.entries(row.options ?? {}).find(([, o]) => key in o)?.[0] : undefined;
      const control = row && { id: row.control, value: option ?? value };
      const ops: Op[] = [...(preset ? ["preset" as const] : []), "exact", ...(control ? ["control" as const] : []), "reset"];
      out.push({ role, key, scope, ops, value, ...(preset && { preset }), ...(control && { control }) });
    }
  }
  return out;
}

function orders<T>(items: readonly T[]): T[][] {
  return items.length <= 1 ? [[...items]] : items.flatMap((x, i) => orders([...items.slice(0, i), ...items.slice(i + 1)]).map(rest => [x, ...rest]));
}

async function apply(h: Harness, l: Loaded, c: Case, op: Op): Promise<string[]> {
  const where = `${c.scope} ${c.role} ${c.key} after ${op}`;
  const stored = readStored(h, c.scope, c.role);
  const target = c.scope === "theme" ? { targetId: h.themeId, current: stored.theme }
    : c.scope === "funnel" ? { targetId: h.funnel.public_id, current: stored.funnel }
    : { targetId: h.parts.get(c.role)!.publicId, current: stored.part };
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
  return checkOneOwner(readStored(h, c.scope, c.role), l.rows, c.role, c.key, c.scope, op);
}

afterAll(() => { vi.unstubAllGlobals(); });

describeRedUntil("M3")("real save plans on the fixture", () => {
  it("every test role has a reachable key and a scope to test", async () => {
    const l = await loadLook();
    const h = await setup(l);
    const empty = l.roles.filter(role => casesFor(h, l, role, []).length === 0);
    console.log(`i3_roles=${l.roles.length} i3_roles_with_parts=${h.parts.size} i3_theme_records=${Object.keys(themes).length}`);
    expect(empty).toEqual([]);
  }, 60_000);

  it("role × key × scope × order of (preset chip, exact value, old control, reset) leaves one stored location", async () => {
    const t0 = Date.now();
    const n = { cases: 0, orders: 0, ops: 0, planted: 0 };
    const problems: string[] = [];
    try {
      const l = await loadLook();
      const h = await setup(l);
      outer: for (const role of l.roles) {
        for (const c of casesFor(h, l, role, problems)) {
          n.cases++;
          for (const order of orders(c.ops)) {
            if (Date.now() - started > BUDGET_MS || problems.length > 200) {
              problems.push(`stopped after ${n.orders} orders (${Date.now() - started} ms incl. setup, ${problems.length} problems)`);
              break outer;
            }
            n.orders++;
            n.planted += restore(h, l, c.scope, c.role, c.key);
            for (const op of order) {
              n.ops++;
              const found = await apply(h, l, c, op);
              problems.push(...found.map(p => `${p} (order ${order.join(">")})`));
              if (found.length) break;
            }
          }
        }
      }
    } finally {
      console.log(`i3_cases=${n.cases} i3_orders=${n.orders} i3_ops=${n.ops} i3_old_planted=${n.planted} i3_problems=${problems.length} i3_ms=${Date.now() - t0}`);
    }
    expect({ count: problems.length, first: problems.slice(0, 40) }).toEqual({ count: 0, first: [] });
  }, 60_000);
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
