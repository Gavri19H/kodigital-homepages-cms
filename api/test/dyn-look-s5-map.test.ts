// S5 slice S5-0 — mapping rows of S5's 15 part entries and 5 theme entries (draw-api v1 DRAFT §6, look-shape.v1.json).
// Pattern: each rule is a pure checker returning a list of problems; one test runs it on the real data, and
// "planted: …" tests run it on a mutated copy / synthetic fixture to prove the checker catches the violation.
// The look core (api/src/public/leadgen/look/) is built by S2; until then every real-data test is red on purpose.
import { existsSync, readFileSync } from "node:fs";
import { keepsOwnSave } from "../scripts/dyn-look/map-gen/generate";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { PART_LOOK_TYPES, lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(TEST_DIR, "..");
const LOOK_DIR = path.join(API_ROOT, "src/public/leadgen/look");
// Worktree = $MISSION/wt/S5, so $MISSION/interface is four levels up from api/test.
const INTERFACE_DIR = process.env.LOOKS_INTERFACE ?? path.resolve(TEST_DIR, "../../../../interface");
const SHAPE_FILE = path.join(LOOK_DIR, "shape.v2.json");

const PART_COUNTS: Record<string, number> = {
  "part-picture": 26, "part-group": 24, "part-popup": 16, "part-beforeafter": 28, "part-divider": 15,
  "part-story": 22, "part-columns": 18, "part-grid": 20, "part-slides": 25, "part-foldout": 18,
  "part-sticky": 17, "part-in-page-progress": 22, "part-scratch": 19, "part-exit-offer": 13, "part-answer-toast": 17,
};
const THEME_COUNTS: Record<string, number> = {
  "theme-header": 21, "theme-progress": 26, "theme-frame": 89, "theme-popups": 12, "screen-settings": 21,
};
const PART_TOTAL = 300;
const THEME_TOTAL = 169;
const ENTRIES = [...Object.keys(PART_COUNTS), ...Object.keys(THEME_COUNTS)];
const KINDS = ["look", "behaviour", "content"];
const LOOK_KINDS = ["value", "preset", "state", "motion"];
const ENGINE_NAMES = ["dyn", "display_mode", "continue_timing"];

// ---------- types ----------
interface MapRow {
  control: string;
  entry?: string;
  binding?: { owner?: string; path?: string; valueMap?: unknown };
  kind?: string;
  look_kind?: string;
  role?: string;
  look?: string[];
  options?: Record<string, Record<string, unknown>>;
  desktop?: boolean;
  why?: string;
  owner?: string;
}
type Looks = Record<string, Record<string, unknown>>;
type EffectiveLookFn = (role: string, src: { savedTheme?: Looks; funnelTheme?: Looks; node?: Looks; old?: Record<string, Record<string, unknown>>; rows: MapRow[] }) => Record<string, unknown>;
interface SaveRequest { method: string; url: string; body: unknown }
interface LookCore {
  effectiveLook: EffectiveLookFn;
  planLookSave: (i: Record<string, unknown>) => unknown;
  lookSaveRequests: (plan: unknown) => SaveRequest[];
}
interface Shape {
  values: Record<string, unknown>;
  states: { names: string[]; values: Record<string, unknown> };
  motion: { phases: string[]; values: Record<string, unknown> };
  roles: { id: string }[];
  desktop: { suffix: string };
}

// ---------- loaders ----------
const rel = (p: string): string => path.relative(API_ROOT, p);

async function loadCore(): Promise<LookCore> {
  const file = path.join(LOOK_DIR, "index.ts");
  if (!existsSync(file)) throw new Error(`look core missing: ${rel(file)} (S2 builds it)`);
  let mod: Record<string, unknown>;
  try {
    mod = (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
  } catch (e) {
    throw new Error(`look core missing: ${rel(file)} failed to load: ${(e as Error).message}`);
  }
  for (const fn of ["effectiveLook", "planLookSave", "lookSaveRequests"]) {
    if (typeof mod[fn] !== "function") throw new Error(`look core missing: ${rel(file)} does not export ${fn}()`);
  }
  return mod as unknown as LookCore;
}

function mapFile(entry: string): string {
  return path.join(LOOK_DIR, "map", `${entry}.json`);
}

function loadMap(entry: string): MapRow[] {
  const file = mapFile(entry);
  if (!existsSync(file)) throw new Error(`map file missing: ${rel(file)}`);
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(parsed)) throw new Error(`map file ${rel(file)} is not a JSON array`);
  return parsed as MapRow[];
}

function loadAllMaps(): Record<string, MapRow[]> {
  const missing = ENTRIES.filter((e) => !existsSync(mapFile(e))).map((e) => rel(mapFile(e)));
  if (missing.length > 0) throw new Error(`map file missing (${missing.length}/${ENTRIES.length}): ${missing.join(", ")}`);
  return Object.fromEntries(ENTRIES.map((e) => [e, loadMap(e)]));
}

function loadShape(): Shape {
  if (!existsSync(SHAPE_FILE)) throw new Error(`look shape missing: ${SHAPE_FILE} (set LOOKS_INTERFACE to the interface folder)`);
  return JSON.parse(readFileSync(SHAPE_FILE, "utf8")) as Shape;
}

// ---------- catalogue universe ----------
function leaves(controls: readonly CatalogueControl[], out: CatalogueControl[] = []): CatalogueControl[] {
  for (const c of controls) {
    if (c.t === "group") leaves(c.items ?? [], out);
    else if (c.t !== "note") out.push(c);
  }
  return out;
}

function expectedControls(entryId: string): string[] {
  const entry = CATALOGUE.find((e) => e.id === entryId);
  if (!entry) throw new Error(`catalogue has no entry ${entryId}`);
  const all = leaves(entry.controls);
  const kept = entryId in PART_COUNTS ? all.filter((c) => c.tab === "Style" || c.tab === "Animation") : all;
  return kept.map((c) => c.id);
}

// ---------- small utils ----------
function getPath(obj: unknown, p: string): unknown {
  let cur: unknown = obj;
  for (const seg of p.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

function setPath(obj: Record<string, unknown>, p: string, value: unknown): Record<string, unknown> {
  const segs = p.split(".");
  let cur = obj;
  segs.forEach((seg, i) => {
    if (i === segs.length - 1) cur[seg] = value;
    else {
      if (cur[seg] === null || typeof cur[seg] !== "object") cur[seg] = {};
      cur = cur[seg] as Record<string, unknown>;
    }
  });
  return obj;
}

const isLook = (r: MapRow): boolean => r.kind === "look";
const segments = (key: string): string[] => key.split(/[.@]/);
const hasEngineSegment = (key: string): boolean => segments(key).some((s) => ENGINE_NAMES.includes(s));
const optionKeys = (r: MapRow): string[] => Object.values(r.options ?? {}).flatMap((o) => Object.keys(o ?? {}));

// ---------- checker 1: parity ----------
function parityProblems(entry: string, rows: unknown, expected: string[]): string[] {
  if (!Array.isArray(rows)) return [`${entry}: rows are not an array`];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of (rows as MapRow[]).entries()) {
    const r = raw ?? ({} as MapRow);
    const at = `${entry}[${i}] ${r.control ?? "<no control>"}`;
    if (typeof r.control !== "string" || r.control === "") problems.push(`${at}: no control id`);
    else if (seen.has(r.control)) problems.push(`${at}: duplicate row`);
    else seen.add(r.control);
    // S0 X20: a visual control the v1 shape cannot draw yet is an UNMAPPED look — kind "", its role named, no keys,
    // why "X20: …" (S2's own rows use this form; I5 counts it; G2 needs it mapped). Anything else must have a kind.
    const x20 = r.kind === "" && typeof r.role === "string" && r.role !== "" && (r.look ?? []).length === 0 && /^X20: \S/.test(r.why ?? "");
    // P05 W18 (S0, REQUESTS.csv line 1903): a refiled row is listed with its owner and has no role, which would hide its old control.
    const owned = r.kind === "" && !r.role && !r.look?.length && /Not mapped yet\. Owner: P\d\d\b/.test(r.why ?? "");
    // S0: a proven own save is complete without a look; the proof is of this very row (its hash).
    if (!x20 && !owned && !keepsOwnSave(r as unknown as Parameters<typeof keepsOwnSave>[0]) && !KINDS.includes(r.kind ?? "")) problems.push(`${at}: kind "${String(r.kind)}" not in ${KINDS.join("|")} (nor an X20 unmapped look: kind "", role, why "X20: …")`);
    if (r.kind === "look") {
      if (!LOOK_KINDS.includes(r.look_kind ?? "")) problems.push(`${at}: look row look_kind "${String(r.look_kind)}" not in ${LOOK_KINDS.join("|")}`);
      if (typeof r.role !== "string" || r.role === "") problems.push(`${at}: look row has no role`);
    }
    if ((r.kind === "behaviour" || r.kind === "content") && (typeof r.why !== "string" || r.why.trim() === "")) {
      problems.push(`${at}: ${r.kind} row has no why`);
    }
  }
  const want = new Set(expected);
  for (const id of expected) if (!seen.has(id)) problems.push(`${entry}: missing row for ${id}`);
  for (const id of seen) if (!want.has(id)) problems.push(`${entry}: row for ${id} is not a control of this entry`);
  return problems;
}

// ---------- checker 2: look keys exist in the shape ----------
function validKeys(shape: Shape): Set<string> {
  const roleIds = shape.roles.map((r) => r.id);
  const base: string[] = [];
  for (const k of Object.keys(shape.values)) {
    if (k.includes("<role>")) for (const id of roleIds) base.push(k.replace("<role>", id));
    else base.push(k);
  }
  for (const n of shape.states.names) for (const v of Object.keys(shape.states.values)) base.push(`state.${n}.${v}`);
  for (const p of shape.motion.phases) for (const v of Object.keys(shape.motion.values)) base.push(`motion.${p}.${v}`);
  const { desktop, phone } = shape as Shape & { phone: { suffix: string } };
  return new Set([...base, ...base.map((k) => k + desktop.suffix), ...base.map((k) => k + phone.suffix)]);
}

function shapeProblems(entry: string, rows: MapRow[], shape: Shape): string[] {
  const keys = validKeys(shape);
  const roleIds = new Set(shape.roles.map((r) => r.id));
  const problems: string[] = [];
  for (const r of rows.filter(isLook)) {
    const at = `${entry} ${r.control}`;
    if (!roleIds.has(r.role ?? "")) problems.push(`${at}: role "${String(r.role)}" is not a look-shape role`);
    const look = r.look ?? [];
    if (look.length === 0 && optionKeys(r).length === 0) problems.push(`${at}: look row names no look key`);
    for (const k of look) if (!keys.has(k)) problems.push(`${at}: look key "${k}" is not in look-shape.v1.json`);
    for (const [opt, vals] of Object.entries(r.options ?? {})) {
      for (const k of Object.keys(vals ?? {})) if (!keys.has(k)) problems.push(`${at}: option "${opt}" key "${k}" is not in look-shape.v1.json`);
    }
  }
  return problems;
}

// ---------- checker 3: read projection (old field → effective look) ----------
function rowKeys(r: MapRow): string[] {
  // Assumed: a row with desktop:true reads into the @desktop twin unless its look key already names it (draw-api §4: "A desktop:true row's keys carry @desktop").
  return (r.look ?? []).map((k) => (r.desktop === true && !k.endsWith("@desktop") ? `${k}@desktop` : k));
}

function sampleForSpec(spec: unknown, key: string): unknown {
  if (spec === "colour") return "#123456";
  if (spec === "font") return "Inter";
  if (spec === "bool") return true;
  if (spec === "curve") return "ease";
  if (spec && typeof spec === "object") {
    const s = spec as Record<string, unknown>;
    if (Array.isArray(s.enum)) return s.enum[s.enum.length > 1 ? 1 : 0];
    for (const t of ["px", "int", "num", "pct"]) {
      const range = s[t];
      if (Array.isArray(range)) {
        const [lo, hi] = range as [number, number];
        const n = Math.max(lo, Math.min(hi, 8));
        if (typeof s.stored === "string") return t === "num" && s.unit === "x" ? `${n}x` : `${n}${t === "pct" ? "%" : "px"}`;
        return n;
      }
    }
    if (Array.isArray(s.oneOf) && s.oneOf.length > 0) {
      const first = sampleForSpec(s.oneOf[0], key);
      return typeof s.stored === "string" && typeof first === "number" ? `${first}px` : first;
    }
  }
  throw new Error(`no sample for look key ${key}`);
}

function specFor(shape: Shape, key: string): unknown {
  const k = key.replace(/@desktop$/, "");
  if (k in shape.values) return shape.values[k];
  if (k.startsWith("place.above_after.")) return shape.values["place.above_after.<role>"];
  const m = /^(state|motion)\.[^.]+\.(.+)$/.exec(k);
  if (m) return m[1] === "state" ? shape.states.values[m[2]!] : shape.motion.values[m[2]!];
  return undefined;
}

function sampleValue(r: MapRow, shape: Shape): unknown {
  const vm = r.binding?.valueMap;
  if (Array.isArray(vm) && vm.length > 0 && vm[0] && typeof vm[0] === "object" && "stored" in vm[0]) {
    return (vm[0] as { stored: unknown }).stored;
  }
  const key = (r.look ?? [])[0] ?? "";
  return sampleForSpec(specFor(shape, key), key);
}
// owner ("part" | "section" | "theme" | "funnel-theme" | "frame" …) holding the old fields at binding.path.
// Binding owner → (level, record) exactly as look/project.ts OWNERS reads them (draw-api §4, frozen at G1).
const OLD_AT: Readonly<Record<string, readonly [string, string]>> = {
  part: ["part", "node"], section: ["part", "section"],
  "funnel-theme": ["funnel", "theme"], frame: ["funnel", "frame"], theme: ["theme", "theme"],
};
function oldFieldsFor(r: MapRow, value: unknown): Record<string, Record<string, unknown>> {
  const at = OLD_AT[r.binding?.owner ?? "part"];
  if (!at) return {}; // quote-area:*, offer, …: not look storage
  const record: Record<string, unknown> = {};
  if (value !== undefined && r.binding?.path) setPath(record, r.binding.path, value);
  return { [at[0]]: { [at[1]]: record } };
}

function readProjectionProblems(entry: string, checkRows: MapRow[], effRows: MapRow[], eff: EffectiveLookFn, shape: Shape): string[] {
  const problems: string[] = [];
  for (const r of checkRows) {
    if (!isLook(r) || r.look_kind !== "value" || !r.binding?.path || !r.role) continue;
    const at = `${entry} ${r.control} (${r.binding.path})`;
    const withValue = eff(r.role, { old: oldFieldsFor(r, sampleValue(r, shape)), rows: effRows });
    for (const k of rowKeys(r)) if (!(k in (withValue ?? {}))) problems.push(`${at}: old field set but effectiveLook(${r.role}) has no "${k}"`);
    const absent = eff(r.role, { old: oldFieldsFor(r, undefined), rows: effRows });
    for (const k of rowKeys(r)) if (k in (absent ?? {})) problems.push(`${at}: old field absent but effectiveLook(${r.role}) has "${k}" (absent must stay absent)`);
  }
  return problems;
}

// ---------- checker 4: no row writes an engine key ----------
function engineKeyProblems(entry: string, rows: MapRow[]): string[] {
  const problems: string[] = [];
  for (const r of rows.filter(isLook)) {
    for (const k of r.look ?? []) if (hasEngineSegment(k)) problems.push(`${entry} ${r.control}: look key "${k}" uses an engine name`);
    for (const k of optionKeys(r)) if (hasEngineSegment(k)) problems.push(`${entry} ${r.control}: option key "${k}" uses an engine name`);
  }
  return problems;
}

function visitPaths(value: unknown, at: string[], visit: (p: string[], v: unknown) => void): void {
  visit(at, value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) visitPaths(v, [...at, k], visit);
  }
}

/** A save body may echo an engine key unchanged; it must never set a new value under one or clear (null) one. */
function engineBodyProblems(where: string, body: unknown, current: unknown): string[] {
  const problems: string[] = [];
  visitPaths(body, [], (p, v) => {
    if (!p.some((s) => ENGINE_NAMES.includes(s))) return;
    const leaf = v === null || typeof v !== "object" || Array.isArray(v);
    if (!leaf) return;
    const key = p.join(".");
    if (v === null) problems.push(`${where}: body clears engine key ${key}`);
    else if (JSON.stringify(getPath(current, key)) !== JSON.stringify(v)) problems.push(`${where}: body sets engine key ${key}`);
  });
  return problems;
}

// `current` per scope as draw-api §4 (frozen): part → { section, node, nodePath }, funnel → { theme, frame }, theme → the
// ThemeRecord. planLookSave does not choose the engine: on older-engine funnels the editor never calls it (draw-api §4),
// so only the newer-engine plan is checked here.
function saveFixture(entry: string, r: MapRow, value: unknown): Record<string, unknown> | null {
  const at = OLD_AT[r.binding?.owner ?? "part"];
  if (!at) return null;
  const record: Record<string, unknown> = {};
  setPath(record, r.binding?.path ?? "", value);
  function partNode(fields: Record<string, unknown>) {
    for (const [key, mapped] of Object.entries(PART_LOOK_TYPES)) {
      if (mapped !== entry) continue;
      const [type, needs = ""] = key.split(/[?:]/);
      const node: Record<string, unknown> = { ...structuredClone(fields), type };
      // "Stack?props.dyn.show_as.mode=slides", "ImageBlock?props.dyn.compare": give the part the setting its entry needs.
      if (key.includes("?")) for (const need of needs.split("&").filter(n => !n.startsWith("!"))) {
        const [at, value] = need.split("=") as [string, string | undefined];
        if (getPath(node, at) === undefined) setPath(node, at, value ?? {});
      }
      if (lookEntryOf(PART_LOOK_TYPES, node) === entry) return node;
    }
    throw new Error(`Cannot build a typed node for ${entry}`);
  }
  const current = at[0] === "theme" ? record
    : at[0] === "funnel" ? { theme: {}, frame: {}, [at[1]]: record }
    // draw-api §4: part → { section, nodePath }; the node is read at nodePath in section.content_json.components.
    : at[1] === "section" ? { section: { ...record, content_json: { components: [partNode({})] } }, nodePath: [0] }
    : { section: { content_json: { components: [partNode(record)] } }, nodePath: [0] };
  return { scope: at[0], targetId: "s5-fixture", current, control: { id: r.control, value } };
}

function engineSaveProblems(entry: string, rows: MapRow[], core: LookCore, shape: Shape): string[] {
  const problems: string[] = [];
  for (const r of rows) {
    if (!isLook(r) || !r.binding?.path || !hasEngineSegment(r.binding.path)) continue;
    const at = `${entry} ${r.control} (${r.binding.path})`;
    const value = sampleValue(r, shape);
    const newer = saveFixture(entry, r, value);
    if (!newer) continue;
    const newerPlan = core.planLookSave({ ...newer, rows });
    if (newerPlan) {
      for (const [i, req] of core.lookSaveRequests(newerPlan).entries()) {
        problems.push(...engineBodyProblems(`${at} newer request ${i} ${req.method} ${req.url}`, req.body, newer.current));
      }
    }
  }
  return problems;
}

// ---------- stub used only by planted tests (no core today) ----------
const stubEffectiveLook: EffectiveLookFn = (role, src) => {
  const out: Record<string, unknown> = {};
  for (const r of src.rows) {
    if (r.role !== role || !isLook(r) || r.look_kind !== "value" || !r.binding?.path) continue;
    const at = OLD_AT[r.binding.owner ?? "part"];
    const v = at ? getPath(src.old?.[at[0]]?.[at[1]], r.binding.path) : undefined;
    if (v !== undefined) for (const k of rowKeys(r)) out[k] = v;
  }
  return out;
};

function syntheticRows(entry: string): MapRow[] {
  return expectedControls(entry).map((control) => ({ control, entry, kind: "behaviour", why: "synthetic" }));
}

// =====================================================================
describe("dyn-look-s5-map", () => {
  describe("parity per part type and theme screen", () => {
    for (const entry of ENTRIES) {
      it(entry, () => {
        const want = { ...PART_COUNTS, ...THEME_COUNTS }[entry];
        const expected = expectedControls(entry);
        expect(expected.length, `catalogue control count for ${entry} changed since 8f862743`).toBe(want);
        expect(Object.values(PART_COUNTS).reduce((a, b) => a + b, 0)).toBe(PART_TOTAL);
        expect(Object.values(THEME_COUNTS).reduce((a, b) => a + b, 0)).toBe(THEME_TOTAL);
        const problems = parityProblems(entry, loadMap(entry), expected);
        expect(problems, problems.slice(0, 20).join("\n")).toEqual([]);
      });
    }

    const base = (): MapRow[] => {
      const rows = syntheticRows("part-sticky");
      rows[0] = { ...rows[0]!, kind: "look", look_kind: "value", role: "pinned_bar", look: ["box.fill.colour"], why: undefined };
      return rows;
    };
    it("planted: the synthetic full row set has no problems (sanity)", () => {
      expect(parityProblems("part-sticky", base(), expectedControls("part-sticky"))).toEqual([]);
    });
    it("planted: a deleted row is reported", () => {
      const rows = base().slice(1);
      expect(parityProblems("part-sticky", rows, expectedControls("part-sticky")).length).toBeGreaterThan(0);
    });
    it("planted: a duplicated row is reported", () => {
      const rows = base();
      rows.push({ ...rows[2]! });
      expect(parityProblems("part-sticky", rows, expectedControls("part-sticky")).length).toBeGreaterThan(0);
    });
    it("planted: a row without kind is reported", () => {
      const rows = base();
      rows[3] = { ...rows[3]!, kind: undefined };
      expect(parityProblems("part-sticky", rows, expectedControls("part-sticky")).length).toBeGreaterThan(0);
    });
    it("planted: an X20 unmapped look passes only with its role and an X20 why", () => {
      const entry = "part-picture";
      const base = syntheticRows(entry);
      const ok = base.map((r, i) => (i === 0 ? { ...r, kind: "", role: "picture", look: [], why: "X20: no v1 key draws it yet" } : r));
      expect(parityProblems(entry, ok, expectedControls(entry))).toEqual([]);
      const noRole = base.map((r, i) => (i === 0 ? { ...r, kind: "", role: "", look: [], why: "X20: no v1 key draws it yet" } : r));
      expect(parityProblems(entry, noRole, expectedControls(entry)).length).toBeGreaterThan(0);
      const noWhy = base.map((r, i) => (i === 0 ? { ...r, kind: "", role: "picture", look: [], why: "later" } : r));
      expect(parityProblems(entry, noWhy, expectedControls(entry)).length).toBeGreaterThan(0);
    });
    it("planted: a proven own save passes; changed after its proof, or without one, it is caught", () => {
      const entry = "part-picture", control = "part-picture/style/more-placement/width-in-its-row";
      const file = new URL("../src/public/leadgen/look/map/part-picture.json", import.meta.url);
      const own = (JSON.parse(readFileSync(file, "utf8")) as MapRow[]).find(r => r.control === control)!;
      const bad = (change: Partial<MapRow>) => parityProblems(entry, syntheticRows(entry).map(r => r.control === control ? { ...own, ...change } : r), expectedControls(entry));
      expect(bad({})).toEqual([]);
      expect(bad({ owner: "S9", binding: { ...own.binding, path: "props.dyn.another" } as MapRow["binding"] })).toHaveLength(1);
      const other = syntheticRows(entry).find(r => r.control !== control && r.control.startsWith("part-picture/style/"))!.control;
      expect(parityProblems(entry, syntheticRows(entry).map(r => r.control === other ? { ...own, control: other } : r), expectedControls(entry))).toHaveLength(1);
    });
    it("planted: a refiled row passes only with an owner in its why, and without a role", () => {
      const entry = "part-picture", base = syntheticRows(entry);
      const found = (more: object) => parityProblems(entry, base.map((r, i) => (i === 0 ? { ...r, kind: "", role: "", look: [], why: "Changes the width. Not mapped yet. Owner: P03.", ...more } : r)), expectedControls(entry));
      expect(found({})).toEqual([]);
      for (const bad of [{ why: "" }, { why: undefined }, { why: "Not mapped yet." }, { why: "Not mapped yet. Owner: ." }, { role: "picture" }]) expect(found(bad), JSON.stringify(bad)).toHaveLength(1);
    });
    it("planted: a look row without look_kind is reported", () => {
      const rows = base();
      rows[0] = { ...rows[0]!, look_kind: undefined };
      expect(parityProblems("part-sticky", rows, expectedControls("part-sticky")).length).toBeGreaterThan(0);
    });
  });

  describe("every look row targets a key in look-shape.v1.json", () => {
    it("every look row targets a key in look-shape.v1.json", () => {
      const shape = loadShape();
      const maps = loadAllMaps();
      const problems = Object.entries(maps).flatMap(([e, rows]) => shapeProblems(e, rows, shape));
      expect(problems, problems.slice(0, 20).join("\n")).toEqual([]);
    });

    const good = (): MapRow[] => [
      { control: "x/style/fill", kind: "look", look_kind: "value", role: "header_row", look: ["box.fill.colour"] },
      { control: "x/style/look", kind: "look", look_kind: "preset", role: "picture", look: [], options: { Round: { "box.corners.all": 16, "place.above_after.headline@desktop": 8 } } },
      { control: "x/style/hover", kind: "look", look_kind: "state", role: "popup", look: ["state.hover.fill", "motion.in.duration_ms@desktop"] },
    ];
    it("planted: valid keys pass (sanity)", () => {
      expect(shapeProblems("synthetic", good(), loadShape())).toEqual([]);
    });
    it("planted: a misspelled look key is reported", () => {
      const rows = good();
      rows[0] = { ...rows[0]!, look: ["box.fil.colour"] };
      expect(shapeProblems("synthetic", rows, loadShape()).length).toBeGreaterThan(0);
    });
    it("planted: a misspelled option key is reported", () => {
      const rows = good();
      rows[1] = { ...rows[1]!, options: { Round: { "box.corner.all": 16 } } };
      expect(shapeProblems("synthetic", rows, loadShape()).length).toBeGreaterThan(0);
    });
    it("planted: an unknown role is reported", () => {
      const rows = good();
      rows[0] = { ...rows[0]!, role: "headr_row" };
      expect(shapeProblems("synthetic", rows, loadShape()).length).toBeGreaterThan(0);
    });
  });

  describe("read projection", () => {
    it("read projection", async () => {
      const shape = loadShape();
      const maps = loadAllMaps();
      const core = await loadCore();
      const problems = Object.entries(maps).flatMap(([e, rows]) => readProjectionProblems(e, rows, rows, core.effectiveLook, shape));
      expect(problems, problems.slice(0, 20).join("\n")).toEqual([]);
    });

    const rows = (): MapRow[] => [
      { control: "part-picture/style/corners", kind: "look", look_kind: "value", role: "picture", look: ["box.corners.all"], binding: { owner: "part", path: "props.style.radius" } },
      { control: "theme-header/header/bg", kind: "look", look_kind: "value", role: "header_row", look: ["box.fill.colour"], binding: { owner: "theme", path: "frame.header.background" } },
    ];
    it("planted: full rows project and absent stays absent (sanity)", () => {
      expect(readProjectionProblems("synthetic", rows(), rows(), stubEffectiveLook, loadShape())).toEqual([]);
    });
    it("planted: a rows list without the row loses the key", () => {
      const all = rows();
      const problems = readProjectionProblems("synthetic", all, all.slice(1), stubEffectiveLook, loadShape());
      expect(problems.length).toBeGreaterThan(0);
    });
  });

  describe("no row writes an engine key", () => {
    it("no row writes an engine key", async () => {
      const shape = loadShape();
      const maps = loadAllMaps();
      const keyProblems = Object.entries(maps).flatMap(([e, rows]) => engineKeyProblems(e, rows));
      expect(keyProblems, keyProblems.slice(0, 20).join("\n")).toEqual([]);
      const core = await loadCore();
      const saveProblems = Object.entries(maps).flatMap(([e, rows]) => engineSaveProblems(e, rows, core, shape));
      expect(saveProblems, saveProblems.slice(0, 20).join("\n")).toEqual([]);
    });

    it("planted: a row whose look key is display_mode is reported", () => {
      const rows: MapRow[] = [{ control: "part-popup/style/shape", kind: "look", look_kind: "value", role: "popup", look: ["display_mode"] }];
      expect(engineKeyProblems("synthetic", rows).length).toBeGreaterThan(0);
    });
    it("planted: an option key under dyn is reported", () => {
      const rows: MapRow[] = [{ control: "part-sticky/style/side", kind: "look", look_kind: "preset", role: "pinned_bar", look: [], options: { Top: { "dyn.stick.side": "top" } } }];
      expect(engineKeyProblems("synthetic", rows).length).toBeGreaterThan(0);
    });
    it("planted: a body that only sets look keys passes (sanity)", () => {
      const current = { props: { dyn: { stick: { side: "top" } } } };
      const body = { look: { pinned_bar: { "box.fill.colour": "#000000" } }, props: { dyn: { stick: { side: "top" } } } };
      expect(engineBodyProblems("synthetic", body, current)).toEqual([]);
    });
    it("planted: a request body that clears props.dyn.stick is reported", () => {
      const current = { props: { dyn: { stick: { side: "top" } } } };
      const body = { look: { pinned_bar: { "box.fill.colour": "#000000" } }, props: { dyn: { stick: null } } };
      expect(engineBodyProblems("synthetic", body, current).length).toBeGreaterThan(0);
    });
    it("planted: a request body that sets display_mode is reported", () => {
      expect(engineBodyProblems("synthetic", { display_mode: "popup" }, {}).length).toBeGreaterThan(0);
    });
  });
});
