// S4 session test (CONTRACT §10.5 name; not a rule test). Pins S4's mapping files: every existing Style/Animation
// control of S4's 28 part types and every control of part-defaults has exactly one row (CONTRACT §6 rule 2), look rows
// point at look-shape keys, old stored values are read through the row (no stored conversion), a look row's save never
// writes an engine key (CONTRACT §6 rule 4), and a preset chip stores exactly what the panel's exact value stores.
// Interface: draw-api v1 (DRAFT 2026-12-17). Every draft assumption sits in one helper marked `// DRAFT:` below.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { THEME_RECORD_FONT_NAMES } from "../src/public/leadgen/designs/theme";

const API = fileURLToPath(new URL("..", import.meta.url));
const LOOK_DIR = join(API, "src/public/leadgen/look");

type Binding = { owner?: string; path?: string; valueMap?: unknown };
type Row = {
  control: string; entry?: string; kind?: string; look_kind?: string; role?: string; look?: string[];
  binding?: Binding; options?: Record<string, Record<string, unknown>>; why?: string; owner?: string;
};
type Spec = unknown;
type Shape = {
  values: Record<string, Spec>; states: { names: string[]; values: Record<string, Spec> };
  motion: { phases: string[]; values: Record<string, Spec> }; roles: { id: string }[]; desktop: { suffix: string };
};
type Looks = Record<string, Record<string, unknown>>;
type SaveRequest = { method: string; url: string; body: unknown };
type EffectiveLook = (role: string, src: { oldFields?: unknown; rows: Row[] }) => Record<string, unknown>;
type PlanSave = (input: Record<string, unknown>) => SaveRequest[];
type DecideEngine = (input: { config: unknown }) => "dyn" | "classic";

// DRAFT: look module = api/src/public/leadgen/look/index.ts with the draw-api §4 exports. A variable specifier keeps
// tsc from resolving a module that does not exist yet; a missing module fails each test with this message.
const LOOK_INDEX = "../src/public/leadgen/look/index";
async function lookModule(): Promise<{
  effectiveLook: EffectiveLook; planLookSave(i: Record<string, unknown>): unknown;
  lookSaveRequests(plan: unknown): SaveRequest[]; decideEngine?: DecideEngine;
}> {
  try { return await import(/* @vite-ignore */ LOOK_INDEX); }
  catch (e) { throw new Error(`look module missing: api/src/public/leadgen/look/index.ts (${String(e).split("\n")[0]})`); }
}

// DRAFT: map file = look/map/<entry>.json; either a JSON array of rows or { "rows": [...] } (draw-api §6).
function rowsOf(entry: string): Row[] {
  const file = join(LOOK_DIR, "map", `${entry}.json`);
  if (!existsSync(file)) throw new Error(`missing mapping file look/map/${entry}.json`);
  const json = JSON.parse(readFileSync(file, "utf8"));
  return Array.isArray(json) ? json : json.rows;
}

// DRAFT: the shape lives in the repo at look/shape.v1.json (S2's layout) once G1 lands; until then the interface draft.
function shape(): Shape {
  const inRepo = join(LOOK_DIR, "shape.v1.json");
  return JSON.parse(readFileSync(existsSync(inRepo) ? inRepo : join(API, "../../../interface/look-shape.v1.json"), "utf8"));
}

// DRAFT: OldFieldSource shape unknown until G1. Assumed: one object per binding owner holding that owner's stored
// record ("part" → node), the binding path set inside it.
function oldFieldSource(binding: Binding, value: unknown): Record<string, unknown> {
  const owner = !binding.owner || binding.owner === "part" ? "node" : binding.owner;
  return { [owner]: value === undefined ? {} : setPath(binding.path ?? "", value) };
}

// DRAFT: LookSavePlan is not defined in the draft. The stored look values a plan writes are read from its requests:
// every `look` / `looks` object at any depth of a body, shaped { <role>: { <key>: value } } (null = cleared, skipped).
function plannedLooks(requests: SaveRequest[]): Looks {
  const out: Looks = {};
  const visit = (v: unknown): void => {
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

// DRAFT: how planLookSave learns a part's engine is not in the draft. Older engine = a section with no dyn /
// display_mode / continue_timing key and no dyn part type; newer = the same plus the engine marker beside it.
const olderEngineFixture = () => ({ components: [{ type: "ContinueButton", props: { label: "Continue" } }] });
const newerEngineFixture = () => ({ ...olderEngineFixture(), engine: "dyn" });

// DRAFT: decideEngine's config is LeadgenPublicConfig; only `sections[].components` matter for this fixture.
const fixtureConfig = (looks: Looks) => ({ sections: [{ components: olderEngineFixture().components.map(c => ({ ...c, look: looks })) }] });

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
function isObject(v: unknown): v is Record<string, unknown> { return v !== null && typeof v === "object" && !Array.isArray(v); }
function setPath(path: string, value: unknown): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  const parts = path.split(".");
  parts.reduce<Record<string, unknown>>((o, p, i) => (o[p] = i === parts.length - 1 ? value : {}) as Record<string, unknown>, root);
  return root;
}
const hasEngineKey = (v: unknown): boolean =>
  v !== null && typeof v === "object" &&
  Object.entries(v as Record<string, unknown>).some(([k, x]) => ENGINE_KEYS.includes(k) || hasEngineKey(x));
const lookKeysOf = (r: Row): string[] => [...(r.look ?? []), ...Object.values(r.options ?? {}).flatMap(o => Object.keys(o))];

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

// ---- pure checkers (each has a planted test) ----

/** 1. One file's rows against its universe. */
export function parityProblems(rows: Row[], controls: string[], roles: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.control)) out.push(`duplicate row ${r.control}`);
    seen.add(r.control);
    if (!controls.includes(r.control)) out.push(`extra row (not in the catalogue): ${r.control}`);
    if (!["look", "behaviour", "content"].includes(r.kind ?? "")) out.push(`row without kind: ${r.control}`);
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
export function projectionProblems(rows: Row[], effectiveLook: EffectiveLook, s: Shape): string[] {
  const out: string[] = [];
  for (const r of rows.filter(x => x.kind === "look" && x.look_kind === "value")) {
    if (!r.binding?.path) { out.push(`${r.control}: value row without binding path`); continue; }
    const keys = r.look ?? [];
    const present = effectiveLook(r.role!, { oldFields: oldFieldSource(r.binding, sampleOf(specOf(keys[0] ?? "", s))), rows: [r] });
    for (const k of keys) if (!(k in present)) out.push(`${r.control}: stored old field not read as ${k}`);
    const absent = effectiveLook(r.role!, { oldFields: oldFieldSource(r.binding, undefined), rows: [r] });
    for (const k of keys) if (k in absent) out.push(`${r.control}: absent old field gave ${k}`);
  }
  return out;
}

/** 4. A look row's save on an older-engine part writes no engine key and keeps the engine classic. */
export function engineProblems(rows: Row[], plan: PlanSave, s: Shape, decide?: DecideEngine): string[] {
  const out: string[] = [];
  for (const r of rows.filter(x => x.kind === "look")) {
    const values = r.look_kind === "preset" ? Object.keys(r.options ?? {}) : [sampleOf(specOf(r.look?.[0] ?? "", s))];
    for (const value of values) {
      const requests = plan({ scope: "part", targetId: "t", current: olderEngineFixture(), rows, control: { id: r.control, value } });
      if (requests.some(q => hasEngineKey(q.body))) out.push(`${r.control}=${String(value)} writes an engine key`);
      if (decide && decide({ config: fixtureConfig(plannedLooks(requests)) }) !== "classic") out.push(`${r.control}=${String(value)} turns the engine on`);
    }
  }
  return out;
}

/** 5. A preset chip stores what the panel stores for the option's values: one stored key per value. */
export function presetProblems(rows: Row[], plan: PlanSave): string[] {
  const out: string[] = [];
  for (const r of rows.filter(x => x.kind === "look" && x.look_kind === "preset")) {
    for (const [option, changes] of Object.entries(r.options ?? {})) {
      const base = { scope: "part", targetId: "t", current: newerEngineFixture(), rows };
      const chip = plannedLooks(plan({ ...base, control: { id: r.control, value: option } }));
      const panel = plannedLooks(plan({ ...base, role: r.role, changes }));
      if (!isDeepStrictEqual(chip, panel)) out.push(`${r.control}=${option}: chip stores ${JSON.stringify(chip)}, panel stores ${JSON.stringify(panel)}`);
      if (!isDeepStrictEqual(chip, { [r.role ?? ""]: changes })) out.push(`${r.control}=${option}: stores ${JSON.stringify(chip)}, not one key per value ${JSON.stringify(changes)}`);
    }
  }
  return out;
}

const viaModule = async (): Promise<PlanSave> => {
  const m = await lookModule();
  return input => m.lookSaveRequests(m.planLookSave(input));
};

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
      binding: { owner: "part", path: "props.s4_planted" } };
    it("planted: an effectiveLook that drops one value is caught", () => {
      const drops: EffectiveLook = (_role, src) =>
        JSON.stringify(src.oldFields).includes("s4_planted") ? { "box.fill.colour": "#123456" } : {};
      expect(projectionProblems([row], drops, shape())).toEqual(["p: stored old field not read as box.border.colour"]);
    });
    it("planted: an effectiveLook that invents a value for an absent field is caught", () => {
      expect(projectionProblems([row], () => ({ "box.fill.colour": 1, "box.border.colour": 1 }), shape()))
        .toEqual(["p: absent old field gave box.fill.colour", "p: absent old field gave box.border.colour"]);
    });
    it.each(ENTRIES)("%s", async entry => {
      const rows = rowsOf(entry);
      const { effectiveLook } = await lookModule();
      expect(projectionProblems(rows, effectiveLook, shape())).toEqual([]);
    });
  });

  describe("no row writes an engine key", () => {
    const row: Row = { control: "c", kind: "look", look_kind: "value", role: "button", look: ["box.fill.colour"] };
    it("planted: a request body carrying props.dyn.x is caught", () => {
      const fake: PlanSave = () => [{ method: "PUT", url: "/x", body: setPath("props.dyn.x", 1) }];
      expect(engineProblems([row], fake, shape())).toEqual(["c=#123456 writes an engine key"]);
      expect(engineProblems([row], () => [{ method: "PUT", url: "/x", body: { look: { button: { "box.fill.colour": "#123456" } } } }], shape())).toEqual([]);
    });
    it.each(ENTRIES)("%s", async entry => {
      const rows = rowsOf(entry);
      const m = await lookModule();
      expect(engineProblems(rows, await viaModule(), shape(), m.decideEngine)).toEqual([]);
    });
  });

  describe("preset chips write the same stored value as the exact value", () => {
    const row: Row = { control: "c", kind: "look", look_kind: "preset", role: "button", look: ["box.corners.all"],
      options: { Pill: { "box.corners.all": 999 } } };
    const honest: PlanSave = () => [{ method: "PATCH", url: "/s", body: { look: { button: { "box.corners.all": 999 } } } }];
    it("planted: an option that writes a second field is caught", () => {
      expect(presetProblems([row], honest)).toEqual([]);
      const extra: PlanSave = i => [{ method: "PATCH", url: "/s", body: { look: { button: { "box.corners.all": 999,
        ...(i.control ? { "box.corners.tl": 999 } : {}) } } } }];
      expect(presetProblems([row], extra)).toHaveLength(2);
    });
    it.each(ENTRIES)("%s", async entry => {
      const rows = rowsOf(entry);
      expect(presetProblems(rows, await viaModule())).toEqual([]);
    });
  });
});
