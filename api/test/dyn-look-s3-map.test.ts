// S3 session test (CONTRACT §10.5 name; not a rule test). Pins S3's mapping files: every existing Style/Animation
// control of S3's 17 part types and every control of theme-fonts / theme-charts has exactly one row (CONTRACT §6 rule 2),
// look rows point at look-shape keys, old stored values are read through the row (no stored conversion, A11), and a
// look row's save never writes an engine key (CONTRACT §6 rule 4). Interface: draw-api v1 (draft 2026-12-17).
import { existsSync, readFileSync } from "node:fs";
import { keepsOwnSave } from "../scripts/dyn-look/map-gen/generate";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";

const lookDir = fileURLToPath(new URL("../src/public/leadgen/look/", import.meta.url));
const PARTS = ["headline", "subheadline", "text", "highlight", "legal", "iconlist", "trust", "timer", "loading-steps",
  "line-chart", "bars-chart", "plan-stages", "scale", "ring-loader", "rating", "table", "cycle"].map(p => `part-${p}`);
const THEMES = ["theme-fonts", "theme-charts"];
const ENTRIES = [...PARTS, ...THEMES];
const ENGINE_KEYS = ["dyn", "display_mode", "continue_timing"];

type Row = {
  control: string; entry: string; kind?: string; look_kind?: string; role?: string; look?: string[];
  binding?: { owner?: string; path?: string; valueMap?: unknown }; options?: Record<string, Record<string, unknown>>; why?: string;
};

const leaves = (cs: readonly CatalogueControl[]): CatalogueControl[] =>
  cs.flatMap(c => (c.items?.length ? leaves(c.items) : [c]));

/** The universe a map file must cover: S3.md §11 count rule (parts: Style+Animation leaves; theme screens: all leaves). */
export function listed(entry: string): string[] {
  const e = CATALOGUE.find(x => x.id === entry);
  if (!e) throw new Error(`catalogue has no entry ${entry}`);
  return leaves(e.controls)
    .filter(c => c.t !== "note" && (entry.startsWith("theme-") || c.tab === "Style" || c.tab === "Animation"))
    .map(c => c.id);
}

function rowsOf(entry: string): Row[] {
  const file = `${lookDir}map/${entry}.json`;
  if (!existsSync(file)) throw new Error(`missing mapping file look/map/${entry}.json`);
  const json = JSON.parse(readFileSync(file, "utf8"));
  return Array.isArray(json) ? json : json.rows; // ponytail: draft format unnamed; fix to the G1 template
}

/** Problems with one file's rows against its universe (pure, so the planted cases run on it too). */
export function parityProblems(rows: Row[], universe: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.control)) out.push(`duplicate row ${r.control}`);
    seen.add(r.control);
    if (!universe.includes(r.control)) out.push(`row for a control not in the catalogue: ${r.control}`);
    // P05 W18 (S0, REQUESTS.csv line 1903): a refiled row is listed with its owner and has no role, which would hide its old control.
    const owned = r.kind === "" && !r.role && !r.look?.length && /Not mapped yet\. Owner: P\d\d\b/.test(r.why ?? "");
    // S0: a proven own save is complete without a look; the proof is of this very row (its hash).
    if (!owned && !keepsOwnSave(r as unknown as Parameters<typeof keepsOwnSave>[0]) && !["look", "behaviour", "content"].includes(r.kind ?? "") && !(r.kind === "" && /^X20: /.test(r.why ?? ""))) out.push(`row without kind: ${r.control}`);
    if (r.kind === "look" && !["value", "preset", "state", "motion"].includes(r.look_kind ?? "")) out.push(`look row without look_kind: ${r.control}`);
    if (r.kind === "look" && (!r.role || !r.look?.length)) out.push(`look row without role/look keys: ${r.control}`);
    if (r.kind !== "look" && r.kind && !r.why) out.push(`${r.kind} row without why: ${r.control}`);
  }
  for (const id of universe) if (!seen.has(id)) out.push(`no row for ${id}`);
  return out;
}

type Shape = { values: Record<string, unknown>; states: { names: string[]; values: Record<string, unknown> };
  motion: { phases: string[]; values: Record<string, unknown> }; roles: { id: string }[]; desktop: { suffix: string } };
const shape = (): Shape => JSON.parse(readFileSync(`${lookDir}shape.v2.json`, "utf8"));

export function badKeys(row: Row, s: Shape): string[] {
  const roles = s.roles.map(r => r.id);
  const ok = (key: string): boolean => {
    const k = key.endsWith(s.desktop.suffix) ? key.slice(0, -s.desktop.suffix.length) : key;
    if (k in s.values && !k.includes("<")) return true;
    const [a, b = "", c = "", ...rest] = k.split(".");
    if (rest.length) return false;
    if (a === "state") return s.states.names.includes(b) && c in s.states.values;
    if (a === "motion") return s.motion.phases.includes(b) && c in s.motion.values;
    return a === "place" && b === "above_after" && roles.includes(c);
  };
  const keys = [...(row.look ?? []), ...Object.values(row.options ?? {}).flatMap(o => Object.keys(o))];
  return [...(row.role && !roles.includes(row.role) ? [`unknown role ${row.role}`] : []), ...keys.filter(k => !ok(k))];
}

const hasEngineKey = (v: unknown): boolean =>
  v !== null && typeof v === "object" &&
  Object.entries(v as Record<string, unknown>).some(([k, x]) => ENGINE_KEYS.includes(k) || hasEngineKey(x));

const setPath = (path: string, value: unknown): Record<string, unknown> => {
  const root: Record<string, unknown> = {};
  const parts = path.split(".");
  parts.reduce<Record<string, unknown>>((o, p, i) => (o[p] = i === parts.length - 1 ? value : {}) as Record<string, unknown>, root);
  return root;
};

describe("dyn-look-s3-map", () => {
  describe("parity per part type", () => {
    it("planted: a deleted row, a duplicated row and a row without kind are each caught", () => {
      const u = ["a", "b"];
      const a: Row = { control: "a", entry: "x", kind: "behaviour", why: "w" };
      const b: Row = { control: "b", entry: "x", kind: "content", why: "w" };
      expect(parityProblems([a, b], u)).toEqual([]);
      expect(parityProblems([b], u)).toEqual(["no row for a"]);
      expect(parityProblems([a, b, a], u)).toEqual(["duplicate row a"]);
      expect(parityProblems([{ control: "a", entry: "x", why: "w" }, b], u)).toEqual(["row without kind: a"]);
    });
    it("planted: an empty kind without an X20 explanation is caught", () => {
      expect(parityProblems([{ control: "a", entry: "x", kind: "" }], ["a"])).toEqual(["row without kind: a"]);
    });
    it("planted: a proven own save passes; changed after its proof, or without one, it is caught", () => {
      const control = "part-headline/style/more-placement/width-in-its-row", other = "part-headline/style/alignment";
      const row = (JSON.parse(readFileSync(`${lookDir}map/part-headline.json`, "utf8")) as Row[]).find(r => r.control === control)!;
      expect(parityProblems([row], [control])).toEqual([]);
      expect(parityProblems([{ ...row, binding: { ...row.binding, path: "props.dyn.another" } }], [control])).toEqual([`row without kind: ${control}`]);
      expect(parityProblems([{ ...row, control: other }], [other])).toEqual([`row without kind: ${other}`]);
    });
    it("planted: a refiled row passes only with an owner in its why, and without a role", () => {
      const row = { control: "a", entry: "x", kind: "", role: "", why: "Changes the width. Not mapped yet. Owner: P03." };
      expect(parityProblems([row], ["a"])).toEqual([]);
      for (const bad of [{ why: "" }, { why: undefined }, { why: "Not mapped yet." }, { why: "Not mapped yet. Owner: ." }, { role: "button" }]) expect(parityProblems([{ ...row, ...bad }], ["a"]), JSON.stringify(bad)).toEqual(["row without kind: a"]);
    });
    it("universe = 418 part controls + 20 theme controls (413 at 8f862743, +1 the Icon list's space between icon and words, +1 Bars' All bars take, +3 Loading steps)", () => {
      expect(PARTS.reduce((n, e) => n + listed(e).length, 0)).toBe(418);
      expect(THEMES.reduce((n, e) => n + listed(e).length, 0)).toBe(20);
      // P01: the other 15 spacing rows join the existing Headline and Text presets.
      const spacing = PARTS.flatMap(rowsOf).filter(r => r.binding?.path === "props.dyn.spacing.space_above_below");
      expect(spacing.filter(r => r.kind === "look" && r.look_kind === "preset").map(r => r.entry)).toEqual(PARTS);
      expect(spacing.filter(r => r.role === "slot")).toHaveLength(15);
    });
    // X57: ids in i5-g1-unmapped.txt may stay kind-less until S0 empties that list at G2.
    const g1Open = new Set(readFileSync(process.env.LOOKS_I5_G1_UNMAPPED ?? `${lookDir}i5-g1-unmapped.txt`, "utf8")
      .split("\n").filter(l => l && !l.startsWith("#")).map(l => l.split(" | ")[0]!.trim()));
    for (const entry of ENTRIES) it(entry, () => expect(parityProblems(rowsOf(entry), listed(entry))
      .filter(p => !g1Open.has(p.replace(/^row without kind: /, "")))).toEqual([]));
  });

  describe("every look row targets a key in look-shape.v2.json", () => {
    it("planted: a misspelled key is caught", () => {
      expect(badKeys({ control: "a", entry: "x", kind: "look", role: "body_text", look: ["text.sizee"] }, shape())).toEqual(["text.sizee"]);
    });
    for (const entry of ENTRIES) it(entry, () => {
      const s = shape();
      expect(rowsOf(entry).filter(r => r.kind === "look").flatMap(r => badKeys(r, s).map(k => `${r.control}: ${k}`))).toEqual([]);
    });
  });

  describe("read projection", () => {
    // Each option a control can store is read through its row to the look values the row names; absent stays absent.
    // ponytail: option values from the row itself (the I1 corpus is hashes only in this public repo).
    // binding owner → [level, record] of effectiveLook's `old` (look/project.ts OWNERS).
    const OLD_AT: Record<string, [string, string]> = {
      part: ["part", "node"], section: ["part", "section"], "funnel-theme": ["funnel", "theme"], frame: ["funnel", "frame"], theme: ["theme", "theme"],
    };
    const projectionProblems = async (rows: Row[], drop = false): Promise<string[]> => {
      const { effectiveLook } = await import("../src/public/leadgen/look/index");
      const out: string[] = [];
      for (const r of rows.filter(x => x.kind === "look" && x.binding?.path)) {
        const at = OLD_AT[r.binding!.owner ?? ""];
        if (!at) continue; // not look storage (quote-area, offer…): S2's I3/I5 judge those rows
        const old = (record: unknown) => ({ [at[0]]: { [at[1]]: record } });
        const absent = effectiveLook(r.role!, { old: old({}), rows: [r] } as never);
        for (const k of r.look ?? []) if (k in absent) out.push(`${r.control}: absent old field gave ${k}`);
        for (const [stored, want] of Object.entries(r.options ?? {})) {
          const got = effectiveLook(r.role!, { old: old(setPath(r.binding!.path!, stored)), rows: [drop ? { ...r, options: {} } : r] } as never);
          for (const [k, v] of Object.entries(want)) if (got[k] !== v) out.push(`${r.control}=${stored}: ${k} ${String(got[k])} ≠ ${String(v)}`);
        }
      }
      return out;
    };
    it("planted: a row whose projection drops a stored option is caught", async () => {
      const row: Row = { control: "p", entry: "part-text", kind: "look", look_kind: "preset", role: "body_text", look: ["text.size"],
        binding: { owner: "part", path: "props.dyn.s3_planted_size", valueMap: [] }, options: { big: { "text.size": 24 } } };
      expect(await projectionProblems([row])).toEqual([]);
      expect(await projectionProblems([row], true)).not.toEqual([]);
    });
    for (const entry of ENTRIES) it(entry, async () => expect(await projectionProblems(rowsOf(entry))).toEqual([]));
  });

  describe("no row writes an engine key", () => {
    const engineProblems = async (rows: Row[]): Promise<string[]> => {
      const { planLookSave, lookSaveRequests } = await import("../src/public/leadgen/look/index");
      const out: string[] = [];
      for (const r of rows.filter(x => x.kind === "look")) {
        const values = Object.keys(r.options ?? {}).length ? Object.keys(r.options!) : [1];
        const partScope = ["part", "section"].includes(r.binding?.owner ?? "part");
        // older-engine fixture: no dyn / display_mode / continue_timing key anywhere (draw-api §4 `current` per scope)
        const node = { type: "TextBlock", props: { text: "x" } };
        const current = partScope
          ? { section: { content_json: JSON.stringify({ components: [node] }) }, nodePath: [0], entry: r.entry }
          : r.binding?.owner === "theme" ? { name: "fixture" } : { theme: {}, frame: {} };
        const scope = partScope ? "part" : r.binding?.owner === "theme" ? "theme" : "funnel";
        for (const value of values) {
          let plan;
          try { plan = planLookSave({ scope, targetId: "s3-fixture", current, rows: [r], control: { id: r.control, value } } as never); }
          catch { continue; } // a refused save writes nothing; save refusals are S2's I3
          for (const req of lookSaveRequests(plan)) if (hasEngineKey(req.body)) out.push(`${r.control}=${String(value)} writes an engine key`);
        }
      }
      return out;
    };
    it("planted: a body carrying props.dyn is caught", () => {
      expect(hasEngineKey(setPath("props.dyn.x", 1))).toBe(true);
      expect(hasEngineKey({ look: { body_text: { "text.size": 16 } } })).toBe(false);
    });
    for (const entry of ENTRIES) it(entry, async () => expect(await engineProblems(rowsOf(entry))).toEqual([]));
  });
});
