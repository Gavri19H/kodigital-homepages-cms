// CONTRACT §6 rule 2 / §12 I5 parity: every existing part Style/Animation control and every theme-level look control
// (the universe, scripts/dyn-look/map-list.ts) has exactly one mapping row in look/map/*.json. A row's kind is
// look|behaviour|content; a look row carries look_kind value|preset|state|motion and points at look-shape keys; a
// behaviour/content row says why. A row with an empty kind is listed but not mapped yet.
// Phase target (env LOOKS_PHASE, else the `phase:` line of look/rule-tests.txt, else G1):
//   G1 = every universe control listed + every row of the four G1 mapping files mapped; G2 = every row mapped.
// Mapped keys use shape.v2.json. Only the historical X57 absence claims use shape.v1.json.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { generate, keepsOwnSave } from "../scripts/dyn-look/map-gen/generate";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it, vi } from "vitest";

vi.mock("./helpers/dyn-look-check7-pages", async () =>
  (await import("./helpers/dyn-redirect-fixture")).redirectPages());
import { mapUniverse } from "../scripts/dyn-look/map-list";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { THEME_RECORD_FONT_NAMES } from "../src/public/leadgen/designs/theme";
import { MAP_ROWS, type MapRow as LookRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook, lookSources, lookSpecOf, oldFieldOf, type OldFieldSource } from "../src/public/leadgen/look/project";
import { planLookSave } from "../src/public/leadgen/look/save";
import { shownField } from "../src/public/leadgen/look/write-through";
import {
  LOOK_ROLES, lookKeyOffered, lookSpecOn, parseLookKey, validateLook, type LookScope, type LookShape, type LookSpec,
} from "../src/public/leadgen/look/shape";
import { afterAll } from "vitest";
import { LOOK_CSS_TABLE, lookCss } from "../src/public/leadgen/look/css";
import type { LookCssContext, LookCssDecl } from "../src/public/leadgen/look/css";
import { write as writeBox } from "../src/public/leadgen/look/css-v2/box";
import { write as writeMotion } from "../src/public/leadgen/look/css-v2/motion";
import { write as writePlacement } from "../src/public/leadgen/look/css-v2/placement";
import { write as writeStates } from "../src/public/leadgen/look/css-v2/states";
import { LOOK_SCOPE, roleSelectors } from "../src/public/leadgen/look/index";
import { LOOK_SHAPE, type Looks, type LookValue } from "../src/public/leadgen/look/shape";
import type { ProbeResult } from "./helpers/dyn-look-behaviour-probe";
import { fieldProblems, membershipProblems } from "./helpers/dyn-look-binding-probes";

const API = fileURLToPath(new URL("..", import.meta.url));
const LOOK = "src/public/leadgen/look";
const MAP_DIR = `${LOOK}/map`;
const SHAPE = `${LOOK}/shape.v2.json`;
const X57_V1_KEYS: ReadonlySet<string> = shapeKeysOf(JSON.parse(readFileSync(join(API, LOOK, "shape.v1.json"), "utf8")));
const RULE_TESTS = join(API, LOOK, "rule-tests.txt");
// X57 (S0): the G1-file rows that stay unmapped for a §6 rule 2 conflict or a drawing v1 cannot match, by exact id
// ("id | cause | what's missing", S0 installs it); a row is also resolved when its why names a v1 key the shape lacks.
const G1_UNMAPPED = process.env.LOOKS_I5_G1_UNMAPPED ?? join(API, LOOK, "i5-g1-unmapped.txt");
const UNIVERSE_SIZE = 1720;
const KINDS = ["look", "behaviour", "content"];
const LOOK_KINDS = ["value", "preset", "state", "motion"];
const G1_FILES = ["part-choice", "part-headline", "theme-frame", "theme-progress"];
/** INT §22: the files whose rows must all be mapped: the guarded ones, and every file that holds no empty kind. Read from
 *  the rows, so a file joins by itself and joining never turns a row red. */
const g1Files = (rows: readonly MapRow[]) => {
  const waiting = new Set(rows.filter(r => !r.kind).map(r => r.entry ?? ""));
  return new Set([...G1_FILES, ...rows.map(r => r.entry ?? "").filter(e => e && !waiting.has(e))]);
};
// X8 / CR-S5-1: theme-frame groups other than Background are S5's rows (S5-14), mapped by G2, not part of the G1 target.
const G1_SKIP = /^theme-frame\/(?!background\/)/;
const G1_ROLES: readonly string[] = ["page", "column", "progress_row", "progress_track", "progress_fill", "progress_label", "headline", "answer_card", "answer_text", "answer_picture"];
const FIXTURE = JSON.parse(readFileSync(join(API, "test/fixtures/dyn-look-map-list.json"), "utf8")) as {
  base: string; count: number; controls: string[];
};

export type Phase = "G1" | "G2";
export interface MapRow {
  control: string;
  binding?: LookRow["binding"];
  entry?: string;
  kind?: string;
  look_kind?: string;
  role?: string;
  look?: readonly string[];
  options?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  factor?: number;
  companions?: Readonly<Record<string, LookValue>>;
  why?: string;
  [field: string]: unknown;
}
export interface Parity { problems: string[]; listed: number; mapped: number; unmappedG1?: { absentKey: number; listed: number; shortcut: number } }

/** X57: ids of interface/i5-g1-unmapped.txt (each line `id | cause | what's missing`, all three filled). */
export function readG1Unmapped(text: string): Set<string> {
  const ids = new Set<string>();
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [id, cause, missing] = line.split("|").map(part => part.trim());
    if (id && cause && missing) ids.add(id);
  }
  return ids;
}

/** X57 (b): the keys a why names as "v1 key absent: k1, k2" when every one is absent from the shape (a "x.*" key: no
 *  shape key under "x."); null when the why names none or one exists. */
export function absentKeys(why: string | undefined, shapeKeys: ReadonlySet<string>): string[] | null {
  const m = /\(v1 key absent: ([^)]+)\)/.exec(why ?? "");
  if (!m) return null;
  const keys = m[1]!.split(",").map(k => k.trim()).filter(Boolean);
  const present = (k: string) => k.endsWith(".*") ? [...shapeKeys].some(s => s.startsWith(k.slice(0, -1))) : shapeKeys.has(k);
  return keys.length && keys.every(k => !present(k)) ? keys : null;
}

const isMapped = (r: MapRow) =>
  r.kind === "look" ? (r.look?.length ?? 0) > 0 : (r.kind === "behaviour" || r.kind === "content") && !!r.why?.trim();

// Read the declarations themselves. The projector filters invalid destinations, which I5 must report.
function declaredCompanions(row: Pick<MapRow, "role" | "companions">) {
  return Object.entries(row.companions ?? {}).map(([name, value]) => {
    const split = name.indexOf(":");
    return { role: split < 0 ? row.role ?? "" : name.slice(0, split), key: name.slice(split + 1), value };
  });
}

export function checkParity(
  universe: readonly { control: string }[], rows: readonly MapRow[], shapeKeys: ReadonlySet<string>, phase: Phase,
  g1Unmapped: ReadonlySet<string> = new Set(),
): Parity {
  const problems: string[] = [];
  const known = new Set(universe.map(u => u.control));
  const seen = new Map<string, number>();
  const mapped = new Set<string>();
  const unmappedG1 = { absentKey: 0, listed: 0, shortcut: 0 }, mustMap = g1Files(rows);
  for (const r of rows) {
    const id = typeof r.control === "string" ? r.control : JSON.stringify(r.control);
    if (!known.has(id)) problems.push(`row with no universe control: ${id}`);
    else seen.set(id, (seen.get(id) ?? 0) + 1);
    // An empty kind = listed, not mapped yet (the generated blank row).
    if (r.kind && !KINDS.includes(r.kind)) problems.push(`kind not look|behaviour|content: ${id} (${r.kind})`);
    if (r.kind === "look") {
      if (!r.look_kind || !LOOK_KINDS.includes(r.look_kind)) problems.push(`look row without look_kind: ${id}`);
      const keys = [...(r.look ?? []), ...Object.values(r.options ?? {}).flatMap(o => Object.keys(o))];
      const primary = [...new Set(keys)].map(key => ({ role: r.role, key }));
      for (const { role, key } of [...primary, ...declaredCompanions(r), ...(r.binding?.fields ?? [])]) {
        if (!shapeKeys.has(key)) problems.push(`look key not in shape: ${id} ${key}`);
        else if (typeof role === "string" && (!LOOK_ROLES.includes(role) || !lookKeyOffered(role, key))) {
          problems.push(`look key not offered on ${role}: ${id} ${key}`);
        }
      }
    }
    if ((r.kind === "behaviour" || r.kind === "content") && !r.why?.trim()) problems.push(`${r.kind} row without why: ${id}`);
    if (isMapped(r)) { if (known.has(id)) { mapped.add(id); if (g1Unmapped.has(id)) problems.push(`listed in i5-g1-unmapped but mapped: ${id}`); } }
    // S0: a proven own save is complete without a look; the proof is of this very row (its hash).
    else if (keepsOwnSave(r as unknown as Parameters<typeof keepsOwnSave>[0])) continue;
    // X57 (S0): at G1 an unmapped G1-file row is resolved by (b) a why naming v1 keys the shape lacks, a §6 rule 2
    // shortcut (it writes existing mapped values), or (c)/(x) its exact id in interface/i5-g1-unmapped.txt.
    else if (phase === "G1" && mustMap.has(r.entry ?? "") && absentKeys(r.why, X57_V1_KEYS)) unmappedG1.absentKey++;
    else if (phase === "G1" && mustMap.has(r.entry ?? "") && /^§6 rule 2 shortcut\b/.test(r.why ?? "")) unmappedG1.shortcut++;
    else if (phase === "G1" && mustMap.has(r.entry ?? "") && g1Unmapped.has(id)) unmappedG1.listed++;
    // X20: an unmapped row reserved for a role that lands after G1 (role set, not a G1 role) is outside the G1 target.
    else if (phase === "G2" || (mustMap.has(r.entry ?? "") && !G1_SKIP.test(id) && !(typeof r.role === "string" && r.role !== "" && !G1_ROLES.includes(r.role)))) problems.push(`not mapped (${phase}): ${id}`);
  }
  for (const u of universe) if (!seen.has(u.control)) problems.push(`missing row: ${u.control}`);
  for (const [id, n] of seen) if (n > 1) problems.push(`duplicate row: ${id} (${n} rows)`);
  // Only when some row was resolved this way, so results with none keep their exact shape.
  return { problems, listed: seen.size, mapped: mapped.size, ...(unmappedG1.absentKey + unmappedG1.listed + unmappedG1.shortcut ? { unmappedG1 } : {}) };
}

/** Enumerate each version's own roles, legal state and motion pairs, and responsive suffixes. */
function shapeKeysOf(shape: Partial<LookShape>): Set<string> {
  const base: string[] = [];
  if (!shape.values) base.push(...Object.keys(shape));
  for (const k of Object.keys(shape.values ?? {})) {
    if (k.includes("<role>")) base.push(...(shape.roles ?? []).map((role: string | { id: string }) => k.replace("<role>", typeof role === "string" ? role : role.id)));
    else base.push(k);
  }
  if (shape.states) for (const name of shape.states.names) for (const [key, spec] of Object.entries(shape.states.values)) {
    if (typeof spec === "object" && spec.only_on?.includes(name) === false) continue;
    base.push(`state.${name}.${key}`);
  }
  if (shape.motion) for (const phase of shape.motion.phases) for (const [key, spec] of Object.entries(shape.motion.values)) {
    if (typeof spec === "object" && spec.only_on_phase?.includes(phase) === false) continue;
    base.push(`motion.${phase}.${key}`);
  }
  const suffixes = ["", shape.desktop?.suffix ?? "@desktop"];
  if (shape.phone) suffixes.push(shape.phone.suffix);
  return new Set(base.flatMap(k => suffixes.map(suffix => k + suffix)));
}

function readPhase(): Phase {
  const env = process.env.LOOKS_PHASE;
  if (env) {
    if (env !== "G1" && env !== "G2") throw new Error(`LOOKS_PHASE must be G1 or G2, got ${env}`);
    return env;
  }
  if (existsSync(RULE_TESTS)) {
    const m = /^#?\s*phase:\s*(G1|G2)\s*$/m.exec(readFileSync(RULE_TESTS, "utf8"));
    if (m) return m[1] as Phase;
  }
  return "G1";
}

let loaded: { rows: MapRow[]; shapeKeys: Set<string> } | undefined;
export function loadLook() {
  if (loaded) return loaded;
  const absent = [SHAPE, MAP_DIR].filter(p => !existsSync(join(API, p)));
  if (absent.length) throw new Error(`look module missing: ${absent.join(", ")}`);
  const shapeKeys = shapeKeysOf(JSON.parse(readFileSync(join(API, SHAPE), "utf8")));
  // `_`-prefixed files are templates (look/map/_template.json), not rows.
  const rows = readdirSync(join(API, MAP_DIR)).filter(f => f.endsWith(".json") && !f.startsWith("_")).sort().flatMap(f => {
    const data: unknown = JSON.parse(readFileSync(join(API, MAP_DIR, f), "utf8"));
    if (!Array.isArray(data)) throw new Error(`${MAP_DIR}/${f}: not an array of rows`);
    return data as MapRow[];
  });
  return loaded = { rows, shapeKeys };
}

const universe = mapUniverse();
const catalogue = new Set(universe.map(u => u.control));

describe("universe", () => {
  it("universe is 1,703 at BASE; 1,720 with F10's 7 controls, 5 progress controls, the Icon list's space, Bars' All bars take and 3 of Loading steps", () => {
    expect(new Set(universe.map(u => u.control)).size).toBe(universe.length);
    expect(universe).toHaveLength(UNIVERSE_SIZE);
  });

  it("universe equals the pinned control list (test/fixtures/dyn-look-map-list.json)", () => {
    expect(FIXTURE.count).toBe(FIXTURE.controls.length);
    expect(universe.map(u => u.control)).toEqual(FIXTURE.controls);
  });
});

describe("real mapping rows", () => {
  const phase = readPhase();
  const result = (): Parity => {
    try {
      const { rows, shapeKeys } = loadLook();
      const listedIds = existsSync(G1_UNMAPPED) ? readG1Unmapped(readFileSync(G1_UNMAPPED, "utf8")) : new Set<string>();
      const parity = checkParity(universe, rows, shapeKeys, phase, listedIds);
      console.log(`parity_listed=${parity.listed} parity_mapped=${parity.mapped} phase=${phase}`);
      console.log(`unmapped_g1_absent_key=${parity.unmappedG1?.absentKey ?? 0} unmapped_g1_listed=${parity.unmappedG1?.listed ?? 0} `
        + `unmapped_g1_shortcut=${parity.unmappedG1?.shortcut ?? 0} (X57; list ${existsSync(G1_UNMAPPED) ? listedIds.size : "missing"})`);
      return parity;
    } catch (error) {
      console.log(`parity_listed=0 parity_mapped=0 phase=${phase}`);
      throw error;
    }
  };

  it(`every universe control has exactly one row (listed ${UNIVERSE_SIZE}/${UNIVERSE_SIZE})`, () => {
    const parity = result();
    expect(parity.problems.filter(p => /^(missing row|duplicate row|row with no universe control):/.test(p))).toEqual([]);
    expect(parity.listed).toBe(UNIVERSE_SIZE);
  });

  it(`rows are well formed and the ${phase} target is mapped`, () => {
    expect(result().problems).toEqual([]);
    const height = MAP_ROWS.find(r => r.control === "part-choice/style/answer-height");
    expect(height).toMatchObject({
      role: "answer_card", kind: "", look: [], look_kind: "",
      why: "X20: old height also caps the answer grid at max-width 100%, which no answer_card look draws",
    });
    expect(height?.options).toEqual({});
    expect(height).not.toHaveProperty("companions");
  });

  it("S0 settings match their generated rows and pass strict write-through", () => {
    const { rows, files, faults } = generate(false, "s0-settings");
    expect(faults).toEqual([]);
    expect(rows.length).toBeGreaterThan(0);
    for (const [file, expected] of files) expect(readFileSync(file, "utf8"), file).toBe(expected);
    for (const row of rows) {
      expect(row.kind, row.control).toBe("look");
      expect(strictProblems(row), row.control).toEqual([]);
    }
  });

  it("every row with a kind passes the strict mapped checks (S2-R2R3: role, key group, desktop, options, write-through, why)", () => {
    const problems = MAP_ROWS.flatMap(strictProblems);
    const byCheck: Record<string, number> = {};
    for (const p of problems) byCheck[p.check] = (byCheck[p.check] ?? 0) + 1;
    const failing = new Set(problems.map(p => p.control));
    const strict = MAP_ROWS.filter(r => isMapped(r as unknown as MapRow) && !failing.has(r.control)).length;
    console.log(`strict_rows_with_kind=${MAP_ROWS.filter(r => r.kind).length} strict_mapped=${strict} `
      + `strict_rows_failing=${failing.size} strict_by_check=${JSON.stringify(byCheck)}`);
    expect(problems.map(p => `${p.check}: ${p.control} ${p.detail}`)).toEqual([]);
  });
});

describe("X57: an unmapped G1-file row is resolved only by an absent v1 key, a shortcut or S0's exact list", () => {
  const shapeKeys = new Set(["box.fill.colour", "state.picked.fill"]);
  const choice = universe.find(u => u.entry === "part-choice")!;
  const row = (why: string): MapRow => ({ control: choice.control, entry: "part-choice", kind: "", why });
  const problems = (r: MapRow, listed: ReadonlySet<string> = new Set()) =>
    checkParity([choice], [r], shapeKeys, "G1", listed).problems.filter(p => p.startsWith("not mapped (G1)"));
  it("resolves a why naming absent keys, a shortcut and a listed id", () => {
    expect(problems(row("X20: … (v1 key absent: place.offset_x, state.stuck.*)"))).toEqual([]);
    expect(problems(row("§6 rule 2 shortcut (S0): writes the look rows' stored values"))).toEqual([]);
    expect(problems(row("X20: theme-relative"), readG1Unmapped(`${choice.control} | theme scale | a token value type`))).toEqual([]);
  });
  it("planted: a why naming a key the shape has, a half-absent list, no reason, or a list line missing a field stays unmapped", () => {
    expect(problems(row("X20: … (v1 key absent: box.fill.colour)"))).toHaveLength(1);
    expect(problems(row("X20: … (v1 key absent: place.offset_x, box.fill.colour)"))).toHaveLength(1);
    expect(problems(row("X20: … (v1 key absent: state.picked.*)"))).toHaveLength(1);
    expect(problems(row("X20: a look the v1 shape cannot draw yet"))).toHaveLength(1);
    expect(problems(row("X20: theme-relative"), readG1Unmapped(`${choice.control} | theme scale |`))).toHaveLength(1);
  });
});

describe("planted", () => {
  const shapeKeys = new Set(["box.fill.colour"]);
  const target = universe.find(u => u.entry === "part-choice")!.control;
  const full = (): MapRow[] => universe.map(u => ({ control: u.control, entry: u.entry, kind: "content", why: "planted" }));
  const planted = (change: (rows: MapRow[]) => void): Parity => {
    expect(checkParity(universe, full(), shapeKeys, "G2")).toEqual({ problems: [], listed: UNIVERSE_SIZE, mapped: UNIVERSE_SIZE });
    const rows = full();
    change(rows);
    return checkParity(universe, rows, shapeKeys, "G2");
  };
  const at = (rows: MapRow[]) => rows.findIndex(r => r.control === target);

  it("a deleted row is reported and listed drops to n-1", () => {
    const parity = planted(rows => { rows.splice(at(rows), 1); });
    expect(parity.problems).toEqual([`missing row: ${target}`]);
    expect(parity.listed).toBe(UNIVERSE_SIZE - 1);
  });

  it("a look row with an unknown key (box.nope) is reported", () => {
    const parity = planted(rows => { rows[at(rows)] = { control: target, entry: "part-choice", kind: "look", look_kind: "value", look: ["box.nope"] }; });
    expect(parity.problems).toEqual([`look key not in shape: ${target} box.nope`]);
  });

  it("a look row without look_kind is reported", () => {
    const parity = planted(rows => { rows[at(rows)] = { control: target, entry: "part-choice", kind: "look", look: ["box.fill.colour"] }; });
    expect(parity.problems).toEqual([`look row without look_kind: ${target}`]);
  });

  it("a duplicate row is reported", () => {
    const parity = planted(rows => { rows.push({ ...rows[at(rows)]! }); });
    expect(parity.problems).toEqual([`duplicate row: ${target} (2 rows)`]);
    expect(parity.listed).toBe(UNIVERSE_SIZE);
  });

  it("planted: a proven own save passes; changed after its proof, or without one, it is caught", () => {
    const own = MAP_ROWS.find(r => r.control === "part-choice/style/more-style/width-in-its-row") as unknown as MapRow;
    const problems = (at: string, row: MapRow) => checkParity(universe, full().map(r => r.control === at ? row : r), shapeKeys, "G2").problems;
    expect(problems(own.control, own)).toEqual([]);
    expect(problems(own.control, { ...own, binding: { ...own.binding, path: "props.dyn.another" } as MapRow["binding"] })).toEqual([`not mapped (G2): ${own.control}`]);
    expect(problems(target, { ...own, control: target })).toEqual([`not mapped (G2): ${target}`]);
  });

  it("X57: v2 additions still count as absent in v1 at G1, but one remaining unmapped row fails G2", () => {
    const current = loadLook().shapeKeys;
    const rows = full();
    const deferred = rows[at(rows)]!;
    deferred.kind = "";
    deferred.why = "X20: (v1 key absent: place.offset_x, state.stuck.*, text.size@phone)";
    expect(checkParity(universe, rows, current, "G1")).toEqual({
      problems: [], listed: UNIVERSE_SIZE, mapped: UNIVERSE_SIZE - 1, unmappedG1: { absentKey: 1, listed: 0, shortcut: 0 },
    });
    expect(checkParity(universe, rows, current, "G2")).toEqual({
      problems: [`not mapped (G2): ${target}`], listed: UNIVERSE_SIZE, mapped: UNIVERSE_SIZE - 1,
    });
    deferred.why = "X20: (v1 key absent: place.offset_x, place.above_after.headline@desktop)";
    expect(checkParity(universe, rows, current, "G1").problems).toEqual([`not mapped (G1): ${target}`]);
  });
});

// ---- S2-R2R3 (interface review F8, F1, m): "mapped" is strict ----
// A row with a kind counts as mapped only if every check below holds; each failure is named by its check:
//   kind           kind is look|behaviour|content
//   role           a look row's role is a shape role offering every declared and option key
//   look_kind      a look row's look_kind is value|preset|state|motion
//   key-parse      every `look` and option key parses (parseLookKey); a look row writes at least one key
//   key-group      every key is in the group its look_kind allows: value/preset → box/text/size/place, state → state.*,
//                  motion → motion.*
//   desktop        a desktop row's keys take "@desktop" (a phone key cannot also take a desktop suffix)
//   options-cover  a preset row's options cover every stored value of its binding (valueMap[].stored, JSON text for
//                  non-strings) and the binding's absentOption when it has one
//   options-valid  each option's values pass validateLook({ [role]: values }, <scope of the row's owner>)
//   write-through  the control's sample (each valueMap stored value; a preset without valueMap: each option; else a
//                  shape sample of its first key) written through the binding (its path, or the entry's own C6 path)
//                  into a synthetic record at the row's owner and projected by effectiveLook gives the option's values
//                  (the valid ones; options-valid reports the rest) or the value in each `look` key: a valid look value
//                  X64: without a primary path, each owned or option path must exist in the inspector binding and
//                  round-trip through the projector and editor to the same path and stored value
//                  X64 factors and companions: exact units, source ownership and all destinations in projection,
//                  save, motion CSS and read-back, including rows with a primary path
//   why            a behaviour/content row says why
// A row with an empty kind is listed, not mapped: checkParity reports it for the phase target.

export type MapCheck =
  | "kind" | "role" | "look_kind" | "key-parse" | "key-group" | "desktop" | "options-cover" | "options-valid"
  | "write-through" | "why";
export interface StrictProblem { check: MapCheck; control: string; detail: string }

const BOX_TEXT_SIZE_PLACE = ["box", "text", "size", "place"];
const GROUP_OF: Readonly<Record<string, readonly string[]>> = {
  value: BOX_TEXT_SIZE_PLACE, preset: BOX_TEXT_SIZE_PLACE, state: ["state"], motion: ["motion"],
};
/** The level and old-field record effectiveLook reads a binding owner at (project.ts OWNERS; "theme" = the saved theme). */
const OWNER_AT: Readonly<Record<string, readonly [LookScope, keyof OldFieldSource]>> = {
  part: ["part", "node"], section: ["part", "section"], "funnel-theme": ["funnel", "theme"], frame: ["funnel", "frame"],
  theme: ["theme", "theme"],
};
const DESKTOP = "@desktop";
const textOf = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
const storedKey = (row: LookRow, key: string) => row.desktop && !key.endsWith(DESKTOP) ? key + DESKTOP : key;

/** A valid sample of a shape value: mid-range number on its step, 2nd enum member, the `stored` string form. */
function sampleOf(spec: LookSpec | undefined, role?: string): unknown {
  if (spec && role) spec = lookSpecOn(spec, role) ?? undefined;
  if (spec === "colour") return "#336699";
  if (spec === "font") return THEME_RECORD_FONT_NAMES[1] ?? THEME_RECORD_FONT_NAMES[0];
  if (spec === "bool") return true;
  if (spec === "curve") return "ease-out";
  if (spec === undefined || typeof spec === "string") return undefined;
  if (spec.enum) return spec.enum[spec.enum.length > 1 ? 1 : 0];
  for (const unit of ["px", "int", "num", "pct"] as const) {
    const r = spec[unit];
    if (r) return Number((r[0] + Math.round((r[1] - r[0]) / 2 / (spec.step ?? 1)) * (spec.step ?? 1)).toFixed(4));
  }
  if (spec.oneOf?.length) {
    const first = spec.oneOf[0]!;
    const v = sampleOf(first);
    if (typeof spec.stored !== "string" || typeof v !== "number" || typeof first === "string") return v;
    return `${v}${first.px ? "px" : first.pct ? "%" : first.unit ?? ""}`;
  }
  if (spec.object) return Object.fromEntries(Object.entries(spec.object).map(([k, s]) => [k, sampleOf(s)]));
  return undefined;
}

function setAt(record: Record<string, unknown>, path: string, value: unknown): void {
  const segs = path.split(".");
  let at = record;
  for (const seg of segs.slice(0, -1)) {
    const next = at[seg];
    at = next !== null && typeof next === "object" && !Array.isArray(next) ? next as Record<string, unknown> : (at[seg] = {}) as Record<string, unknown>;
  }
  at[segs.at(-1)!] = value;
}

/** X64: check every declared destination against the inspector before setAt can create any fields. */
function storageProblems(row: LookRow): string[] {
  const b = row.binding;
  if (!b.path && !b.owns?.length && !b.valueMap.some(e => e.path !== undefined)) return ["the binding has no primary, owned or option path"];
  const issues = bindingProblems(row);
  if (issues.length) return issues;
  const proof = bindingEvidence(row)!;
  const scalar = proof.binding.kind === "scalar" ? proof.binding : undefined;
  if (b.path && scalar?.valueMap?.some(option => !b.valueMap.some(e => e.option === option.option &&
    (e.path ?? b.path) === (option.path ?? scalar.path) && isDeepStrictEqual(e.stored, option.stored))))
    issues.push("missing inspector option at " + b.path);
  if (!isDeepStrictEqual(b.typePaths, scalar?.typePaths) || (b.typePaths && !b.path))
    issues.push("typePaths differ from the inspector: " + JSON.stringify(scalar?.typePaths));
  if (!isDeepStrictEqual(b.clears, scalar?.clears)) issues.push("clears differ from the inspector: " + JSON.stringify(b.clears));
  if (!row.binding.fields && proof.paths.some(p => p.includes("$row")))
    issues.push("indexed writer requires binding.fields for " + proof.paths.join(", "));
  return issues;
}

/** Use the old control's representation for a shape sample. An explicit option already names its stored value. */
function controlSample(row: LookRow): unknown {
  const key = row.look[0]!;
  const sample = sampleOf(lookSpecOf(key), row.role);
  if (typeof sample === "string" && /^#[0-9a-f]{6}$/i.test(sample)) return "own_" + sample.slice(1);
  const value = /^size\.(width|height)$/.test(parseLookKey(key)!.base) ? parseFloat(String(sample)) : sample;
  return row.factor !== undefined && typeof value === "number" ? value / row.factor : value;
}

/** Independent of oldToLook. Named seconds fields establish the unit even if a wrong factor inverts perfectly. */
function expectedDirect(row: LookRow, path: string, key: string, stored: unknown): unknown {
  const base = parseLookKey(key)!.base;
  const ms = base.startsWith("motion.") && base.endsWith("_ms");
  const factor = ms && /(^|[._])(seconds|s)$/.test(path) ? 1000
    : ms && /(^|[._])(milliseconds|ms)$/.test(path) ? 1 : row.factor;
  let value = stored;
  if (factor !== undefined) {
    if (typeof stored !== "number") return undefined;
    const spec = lookSpecOf(key);
    const product = stored * factor;
    const scaled = typeof spec === "object" && spec.int ? Math.round(product) : product;
    if (!Number.isFinite(scaled) || scaled / factor !== stored) return undefined;
    value = scaled;
  }
  if (typeof value === "number" && /^size\.(width|height)$/.test(base)) return `${value}px`;
  if (typeof value === "string" && /^own_[0-9a-f]{6}$/i.test(value)) return "#" + value.slice(4);
  if (typeof value === "string" && /^#[0-9a-f]{3}$/i.test(value)) return "#" + [...value.slice(1)].map(c => c + c).join("");
  return value;
}

/** Save the actual populated source. Editing any destination directly must also clear that field once,
 *  keep its other values and leave the already converted units alone. */
function saveProblem(row: LookRow, scope: LookScope, source: Partial<Record<keyof OldFieldSource, Record<string, unknown>>>,
  path: string, stored: unknown, expected: Looks): string | undefined {
  const current = scope === "part"
    ? { entry: row.entry, nodePath: [0], section: { ...source.section, content_json: { components: [source.node ?? {}] } } }
    : scope === "theme" ? source.theme : source;
  const input = { scope, current, rows: [row], targetId: "i5" };
  const clear = [{ owner: row.binding.owner, path, control: row.control }];
  try {
    const plan = planLookSave({ ...input, control: { id: row.control, value: stored } });
    if (plan.scope !== scope || plan.role !== row.role || !isDeepStrictEqual(plan.clear, clear) || !isDeepStrictEqual(plan.looks, expected)) {
      return `save at ${plan.scope} gives ${JSON.stringify(plan.looks)}, clears ${JSON.stringify(plan.clear)}, `
        + `want ${JSON.stringify(expected)} at ${scope} clearing ${JSON.stringify(clear)}`;
    }
    const saved = plan.looks as Looks;
    const empty = { type: source.node?.type };
    const shown = shownField(row, empty, saved);
    if (!isDeepStrictEqual(shown, { path, stored, look: expected[row.role] })) return `did not round-trip (shown ${JSON.stringify(shown)})`;
    for (const { role, key } of declaredCompanions(row)) {
      const partial = { ...saved[role] };
      delete partial[storedKey(row, key)];
      if (shownField(row, empty, { ...saved, [role]: partial })) return `read back without ${role}:${key}`;
    }
    const level = scope === "part" ? "node" : scope === "theme" ? "savedTheme" : "funnelTheme";
    const src = { rows: [row], old: { [scope]: source }, [level]: saved };
    for (const [role, changes] of Object.entries(expected)) {
      const owners = Object.fromEntries(Object.keys(changes).map(k => [k, { from: scope }]));
      if (!isDeepStrictEqual(effectiveLook(role, src), changes) || !isDeepStrictEqual(lookSources(role, src), owners)) {
        return `stored keys at ${scope} did not take precedence on ${role}`;
      }
      const direct = planLookSave({ ...input, role, changes });
      if (direct.scope !== scope || direct.role !== role || !isDeepStrictEqual(direct.clear, clear) || !isDeepStrictEqual(direct.looks, expected)) {
        return `direct edit of ${role} gives ${JSON.stringify(direct.looks)}, clears ${JSON.stringify(direct.clear)}`;
      }
      for (const [key, value] of Object.entries(changes)) {
        const info = parseLookKey(key)!;
        if (!info.phase || !info.base.endsWith("_ms")) continue;
        const declaration = `--lg-look-play-${info.phase}-${info.base.split(".")[2]}:${value}ms!important`;
        // Isolate this destination so another role or breakpoint cannot supply the declaration.
        const css = lookCss(LOOK_SCOPE, { [role]: { [key]: saved[role]![key]! } }, { desktopMin: "900px", mobileMax: "899px" },
          scope === "part" ? { partScope: "[data-lg-look]" } : {});
        const drawn = css.match(/--lg-look-play-[\w-]+:[^;}]+/g) ?? [];
        if (!isDeepStrictEqual(drawn, [declaration]) || info.desktop !== css.includes("@container lg-page (min-width:")
          || !!info.phone !== css.includes("@container lg-page (max-width:")) {
          return `${role} ${key} drew ${JSON.stringify(drawn)}, want ${declaration}`;
        }
      }
    }
  } catch (error) {
    return `save or read-back failed: ${error}`;
  }
}

/** write-through: each sample of the row's control, written into a synthetic record and projected by effectiveLook. */
function writeThrough(row: LookRow, scope: LookScope): string[] {
  const b = row.binding;
  const at = OWNER_AT[b?.owner ?? ""];
  if (!at) return [`owner "${b?.owner ?? ""}" is not a level effectiveLook reads (${Object.keys(OWNER_AT).join(", ")})`];
  // Synthetic scalar rule tests have no catalogue writer. Every real control must prove its entry as well as its id.
  const out = !b.path || b.fields || catalogue.has(row.control) ? storageProblems(row) : [];
  if (out.length) return out;
  const preset = row.look_kind === "preset";
  const exact = !b.path || row.factor !== undefined || row.companions !== undefined ||
    (catalogue.has(row.control) && (!!b.typePaths || b.valueMap.some(e => e.path)));
  if (row.factor !== undefined && (!Number.isFinite(row.factor) || row.factor === 0)) return ["factor must be finite and nonzero"];
  const proof = bindingEvidence(row);
  if (proof?.paths.includes("layout.row")) return membershipProblems(row, proof);
  if (b.fields) {
    const constants: Looks = {};
    for (const { role, key, value } of declaredCompanions(row)) (constants[role] ??= {})[storedKey(row, key)] = value;
    return fieldProblems(row, scope, at[1], constants, controlSample, expectedDirect, setAt);
  }
  // A path listed in both owns and valueMap takes only its option values. Probe every other home separately.
  const homes = b.path ? [b.path] : (b.owns ?? []).filter(p => !b.valueMap.some(e => e.path === p));
  const samples: { stored: unknown; path: string; type?: string }[] = [];
  const values: unknown[] = [];
  for (const { path, stored } of b.valueMap) {
    if (b.path && stored === undefined) continue;
    if (path) samples.push({ path, stored });
    else values.push(stored);
  }
  const needsSample = !b.valueMap.length || (!b.path && homes.length && !values.length);
  if (exact || (preset && needsSample)) {
    values.push(...Object.keys(row.options).filter(k => !b.valueMap.some(e => textOf(e.stored) === k)));
  }
  if (needsSample && !preset && row.look.length) values.push(controlSample(row));
  if (values.length && !homes.length) return ["a stored option has no path"];
  for (const path of homes) {
    if (!b.path && !values.length) out.push(`no sample for ${b.owner}:${path}`);
    for (const stored of values) samples.push({ path, stored });
  }
  if (b.owner === "part") for (const [type, path] of Object.entries(b.typePaths ?? {})) {
    for (const stored of values) samples.push({ path, stored, type });
  }
  if (exact && !samples.length && !out.length) return ["no stored value to round-trip"];
  const declared = row;
  for (const { stored, path, type } of samples) {
    // Type-specific inspector paths may target a different element. Check that
    // declared destination independently of the projector, including direct saves.
    const role = type && declared.role_by_node?.[type];
    const row = role ? { ...declared, role } : declared;
    if (path.split(".").includes("$row")) { out.push(`${b.owner}:${path} walks list rows ($row), so effectiveLook reads no old value`); continue; }
    const option = Object.hasOwn(row.options, textOf(stored)) ? row.options[textOf(stored)] : undefined;
    if (!option && preset) {
      if (exact) out.push(`no preset to round-trip ${JSON.stringify(stored)} at ${b.owner}:${path}`);
      continue; // options-cover reports the missing option
    }
    const want: Record<string, unknown> = {};
    if (option) {
      for (const [k, v] of Object.entries(option)) if (!validateLook({ [row.role]: { [k]: v } }, scope).length) want[storedKey(row, k)] = v;
    } else {
      for (const k of row.look) want[storedKey(row, k)] = expectedDirect(row, path, k, stored);
    }
    const label = `stored ${JSON.stringify(stored)} at ${b.owner}:${path}`;
    if (Object.values(want).includes(undefined)) {
      out.push(`${label} has no exact conversion to ${row.look.join(", ")}`);
      continue;
    }
    const expected: Record<string, Record<string, unknown>> = { [row.role]: want };
    if (Object.keys(want).length) for (const { role, key, value } of declaredCompanions(row)) {
      const dest: Record<string, unknown> = expected[role] ??= {};
      const k = storedKey(row, key);
      if (!Object.hasOwn(dest, k)) dest[k] = value;
    }
    const record: Record<string, unknown> = type ? { type } : {};
    setAt(record, path, stored);
    const source = { [at[1]]: record };
    const src = { old: { [scope]: source }, rows: [row] };
    const before = out.length;
    for (const role of row.companions ? LOOK_ROLES : [row.role]) {
      const values = expected[role] ?? {};
      const got = effectiveLook(role, src);
      if (!isDeepStrictEqual(got, values)) {
        out.push(`${label}${role === row.role ? "" : " on " + role} gives ${JSON.stringify(got)}, want ${JSON.stringify(values)}`);
      } else if (exact && expected[role]) {
        const owner = { from: "old", level: scope, control: row.control };
        const sources = Object.fromEntries(Object.keys(values).map(k => [k, owner]));
        if (!isDeepStrictEqual(lookSources(role, src), sources)) out.push(`${label} lost ownership of ${role}`);
      }
    }
    if (!exact || out.length !== before) continue;
    const field = oldFieldOf(row, record);
    if (!isDeepStrictEqual(field, { stored, look: want })) out.push(`${label} did not round-trip (read ${JSON.stringify(field)})`);
    else {
      const problem = saveProblem(row, scope, source, path, stored, expected as Looks);
      if (problem) out.push(`${label} ${problem}`);
    }
  }
  return out;
}

// W09 (PLAN-P05): P01's list of role × key pairs that were withdrawn and come back with their drawing (a TSV whose head
// names the columns `role` and `key`). A pair on it is a look even while the shape does not offer it. The path comes in
// LOOKS_REOFFER_LIST. A list that is named but cannot be read is an error, never an empty list. Without the variable
// (the CMS repo's own CI) the shape alone decides.
let reofferSaid = false;
const reofferRead = new Map<string, ReadonlySet<string>>();
export function reofferPairs(): ReadonlySet<string> {
  const file = process.env.LOOKS_REOFFER_LIST;
  if (file === undefined) {
    if (!reofferSaid) console.log("re-offer list not read");
    reofferSaid = true;
    return new Set();
  }
  let pairs = reofferRead.get(file);
  if (pairs) return pairs;
  let text: string;
  try { text = readFileSync(file, "utf8"); } catch (cause) { throw new Error(`LOOKS_REOFFER_LIST: cannot read "${file}"`, { cause }); }
  const [head = [], ...lines] = text.split(/\r?\n/).filter(l => l.trim() && !l.startsWith("#")).map(l => l.split("\t").map(c => c.trim()));
  const role = head.indexOf("role"), key = head.indexOf("key");
  if (role < 0 || key < 0) throw new Error(`LOOKS_REOFFER_LIST: "${file}" has no head line with the columns role and key`);
  pairs = new Set(lines.map((cells, i) => {
    if (!LOOK_ROLES.includes(cells[role] ?? "") || !parseLookKey(cells[key] ?? ""))
      throw new Error(`LOOKS_REOFFER_LIST: "${file}" row ${i + 1} is not a role and a look key: ${cells.join(" ")}`);
    return `${cells[role]} ${cells[key]}`;
  }));
  reofferRead.set(file, pairs);
  return pairs;
}

/** The strict checks of one mapping row; [] for a strictly mapped row and for a row with an empty kind. */
export function strictProblems(row: LookRow): StrictProblem[] {
  const out: StrictProblem[] = [];
  const add = (check: MapCheck, detail: string) => { out.push({ check, control: row.control, detail }); };
  if (!row.kind) return out;
  if (!KINDS.includes(row.kind)) { add("kind", `kind "${row.kind}" is not look, behaviour or content`); return out; }
  if (row.kind !== "look") {
    if (!row.why?.trim()) add("why", `a ${row.kind} row must say why`);
    // The approved item writers are visual even if a proposed classification strips all destination metadata.
    if (row.binding?.fields || bindingEvidence(row)?.paths.some(path =>
      LOOK_SHAPE.field_forms!.indexed_markup.some(f => f.path === path && (lookKeyOffered(f.role, f.key) || reofferPairs().has(`${f.role} ${f.key}`)))))
      add("kind", "a visual field must be classified as look");
    return out;
  }
  const roleOk = LOOK_ROLES.includes(row.role);
  if (!roleOk) add("role", `"${row.role}" is not a shape role`);
  const groups = GROUP_OF[row.look_kind];
  if (!groups) add("look_kind", `look_kind "${row.look_kind}" is not value, preset, state or motion`);
  const options = Object.entries(row.options ?? {});
  const keys = [...new Set([...(row.look ?? []), ...options.flatMap(([, o]) => Object.keys(o))])];
  if (!keys.length) add("key-parse", "the row writes no look key");
  let canProject = keys.length > 0;
  if (row.companions !== undefined && (!row.companions || typeof row.companions !== "object" || Array.isArray(row.companions))) {
    canProject = false;
    add("options-valid", "companions must map destination keys to constants");
  }
  const companions = declaredCompanions(row);
  const fields = row.binding?.fields;
  if (fields !== undefined && (!Array.isArray(fields) || fields.some(f => !f || typeof f.key !== "string" ||
    typeof f.path !== "string" || typeof f.role !== "string")))
    return [...out, { check: "write-through", control: row.control, detail: "invalid binding.fields" }];
  for (const { role, key } of [...keys.map(key => ({ role: row.role, key })), ...companions, ...(fields ?? [])]) {
    const info = parseLookKey(key);
    if (!info) { canProject = false; add("key-parse", `"${key}" is not a look key`); }
    else if (groups && !groups.includes(info.group)) add("key-group", `"${key}" is a ${info.group} key; look_kind ${row.look_kind} takes ${groups.join("/")}`);
    if (info && roleOk && (!LOOK_ROLES.includes(role) || !lookKeyOffered(role, key))) {
      canProject = false;
      add("role", `"${key}" is not offered on "${role}"`);
    }
    if (row.desktop && parseLookKey(storedKey(row, key))?.desktop !== true) add("desktop", `"${key}" does not take "${DESKTOP}"`);
  }
  const b = row.binding;
  const scope = OWNER_AT[b?.owner ?? ""]?.[0] ?? "theme";
  for (const { path, role, key, options } of fields ?? []) for (const [name, value] of Object.entries(options ?? {})) {
    const candidate = path.split(".").includes("$row") ? { items: { 0: value } } : value;
    const issues = validateLook({ [role]: { [storedKey(row, key)]: candidate } }, scope);
    if (issues.length) add("options-valid", `${role}:${key} option ${name} at ${scope} scope: ${issues.map(i => i.message).join(" ")}`);
  }
  if (row.look_kind === "preset" && !fields) {
    const absent = (b as { absentOption?: unknown } | undefined)?.absentOption;
    const stored = [...(b?.valueMap ?? []).filter(e => e.stored !== undefined).map(e => textOf(e.stored)), ...(absent === undefined ? [] : [String(absent)])];
    for (const s of new Set(stored)) if (!Object.hasOwn(row.options ?? {}, s)) add("options-cover", `stored value ${JSON.stringify(s)} has no option`);
  }
  if (roleOk) {
    for (const [name, values] of options) {
      const issues = validateLook({ [row.role]: values }, scope);
      if (issues.length) add("options-valid", `option ${JSON.stringify(name)} at ${scope} scope: ${issues.map(i => i.message).join(" ")}`);
    }
  }
  for (const { role, key, value } of companions) {
    const issues = validateLook({ [role]: { [storedKey(row, key)]: value } }, scope);
    if (issues.length) {
      canProject = false;
      add("options-valid", `companion ${role}:${key} at ${scope} scope: ${issues.map(i => i.message).join(" ")}`);
    }
  }
  if (roleOk && groups && canProject) for (const p of writeThrough(row, scope)) add("write-through", p);
  return out;
}

describe("planted", () => {
  const value: LookRow = {
    control: "planted/style/corner-size", entry: "part-choice", kind: "look", look_kind: "value", role: "answer_card",
    look: ["box.corners.all"], options: {}, desktop: false, why: "", owner: "S2",
    binding: { kind: "scalar", owner: "part", path: "props.dyn.card_look.radius_px", valueMap: [] },
  };
  const preset: LookRow = {
    ...value, control: "planted/style/corners", look_kind: "preset",
    binding: { kind: "scalar", owner: "part", path: "design_overrides.corners", valueMap: [
      { option: "Square", stored: "sharp" }, { option: "Rounded", stored: "rounded" },
      { option: "Round", stored: true, path: "design_overrides.round" },
    ] },
    options: { sharp: { "box.corners.all": 0 }, rounded: { "box.corners.all": 12 }, true: { "box.corners.all": 999 } },
  };
  const behaviour: LookRow = { ...value, control: "planted/animation/play-when", kind: "behaviour", look_kind: "", role: "", look: [], why: "decides when the part plays" };
  const checksOf = (row: LookRow) => strictProblems(row).map(p => p.check);
  // Each case first proves its good row passes every check, then that the one bad row is caught by its own check.
  const planted = (good: LookRow, bad: LookRow): MapCheck[] => {
    expect(strictProblems(good)).toEqual([]);
    return checksOf(bad);
  };

  const keyProblems = (row: LookRow) => checkParity([row], [{ ...row }], loadLook().shapeKeys, "G2").problems;

  it("v2: mapped values, expanded roles, states and motion accept both responsive suffixes", () => {
    const { shapeKeys } = loadLook();
    // The shape counts place.above_after.<role> once. Each expansion has base, phone and desktop keys.
    expect(shapeKeys.size).toBe((LOOK_SHAPE.count.total! - 1 + LOOK_ROLES.length) * 3);
    expect([...shapeKeys].filter(key => !parseLookKey(key))).toEqual([]);
    for (const [role, look_kind, base] of [
      ["slot", "value", "place.offset_x"], ["answer_card", "value", "place.above_after.answer_list"],
      ["progress_row", "state", "state.no_step.visible"], ["big_number", "motion", "motion.count.from"],
    ] as const) for (const suffix of ["", "@phone", "@desktop"]) {
      const key = base + suffix;
      const row = { ...value, role, look_kind, look: [key] };
      expect(keyProblems(row), key).toEqual([]);
      expect(strictProblems(row), key).toEqual([]);
    }
  });

  it("v2: illegal state/value and phase/value pairs stay out of the key set, including option keys", () => {
    const state: LookRow = { ...value, look_kind: "state", look: ["state.hover.marker@phone"] };
    const motion: LookRow = { ...value, look_kind: "motion", look: ["motion.loop.effect"], options: { run: { "motion.loop.type@desktop": "fade" } } };
    expect(keyProblems(state)).toEqual([`look key not in shape: ${state.control} state.hover.marker@phone`]);
    expect(keyProblems(motion)).toEqual([`look key not in shape: ${motion.control} motion.loop.type@desktop`]);
    expect(checksOf(state)).toEqual(["key-parse"]);
    expect(checksOf(motion)).toEqual(["key-parse", "options-valid"]);
  });

  it("v2: mapped keys must be offered on the role and enum values must belong to that role", () => {
    const variant = { ...value, role: "progress_label", look: ["place.variant@phone"] };
    expect(strictProblems(variant)).toEqual([]);
    expect(checksOf({ ...variant, role: "headline" })).toEqual(["role"]);
    const badOption = { ...variant, options: { show: { "place.variant@phone": "list" } } };
    expect(checksOf(badOption)).toEqual(["options-valid"]);
    const optionOnly = { ...value, role: "progress_label", options: { bold: { "text.weight": 700 } } };
    expect(keyProblems(optionOnly)).toEqual([`look key not offered on progress_label: ${value.control} text.weight`]);
    expect(checksOf(optionOnly)).toEqual(["role", "options-valid"]);
    // The valid preset options never write these declared keys, so write-through alone cannot catch them.
    for (const [role, key] of [["headline", "place.variant"], ["progress_label", "text.weight@desktop"]] as const) {
      const bad = { ...preset, role, look: [key] };
      expect(keyProblems(bad)).toEqual([`look key not offered on ${role}: ${bad.control} ${key}`]);
      expect(checksOf(bad)).toEqual(["role"]);
    }
  });

  it("strict: the good rows (value, preset with a JSON-text option and a C6 path, behaviour, desktop) pass", () => {
    for (const row of [value, preset, behaviour, { ...value, desktop: true }, { ...value, look_kind: "state", look: ["state.picked.fill"] }]) {
      expect(strictProblems(row as LookRow)).toEqual([]);
    }
  });

  it("strict: a kind other than look|behaviour|content → kind", () => {
    expect(planted(value, { ...value, kind: "style" as LookRow["kind"] })).toEqual(["kind"]);
  });

  it("strict: an unknown role → role", () => {
    expect(planted(value, { ...value, role: "nope" })).toEqual(["role"]);
  });

  it("strict: an unknown look_kind → look_kind", () => {
    expect(planted(value, { ...value, look_kind: "style" as LookRow["look_kind"] })).toEqual(["look_kind"]);
  });

  it("strict: a key that does not parse → key-parse", () => {
    expect(planted(value, { ...value, look: ["box.nope"] })).toEqual(["key-parse"]);
  });

  it("strict: a state key on a value row → key-group", () => {
    expect(planted(value, { ...value, look: ["state.picked.fill"] })).toEqual(["key-group"]);
  });

  it("strict: a desktop row whose key has no desktop twin → desktop (with key-parse: shape v1 gives every key a twin)", () => {
    expect(planted({ ...value, desktop: true }, { ...value, desktop: true, look: ["box.nope"] })).toEqual(["key-parse", "desktop"]);
  });

  it("strict: a stored value with no option → options-cover", () => {
    const bad = { ...preset, binding: { ...preset.binding, valueMap: [...preset.binding.valueMap, { option: "Pill", stored: "pill" }] } };
    expect(planted(preset, bad)).toEqual(["options-cover"]);
  });

  it("strict: the binding's absentOption with no option → options-cover", () => {
    expect(planted(preset, { ...preset, binding: { ...preset.binding, absentOption: "Theme" } as LookRow["binding"] })).toEqual(["options-cover"]);
  });

  it("strict: an option value outside the shape → options-valid", () => {
    expect(planted(preset, { ...preset, options: { ...preset.options, rounded: { "box.corners.all": 5000 } } })).toEqual(["options-valid"]);
  });

  it("strict: a stored value that is not a look value, with no option to translate it → write-through", () => {
    const bad: LookRow = { ...value, look: ["text.align"], binding: { ...value.binding, valueMap: [{ option: "Left", stored: "start" }] } };
    expect(planted(value, bad)).toEqual(["write-through"]);
    expect(strictProblems(bad)[0]!.detail).toBe('stored "start" at part:props.dyn.card_look.radius_px gives {}, want {"text.align":"start"}');
  });

  it("strict: a look row whose owner effectiveLook never reads, or with no path → write-through", () => {
    expect(planted(value, { ...value, binding: { ...value.binding, owner: "quote-area:flow" } })).toEqual(["write-through"]);
    expect(planted(value, { ...value, binding: { kind: "widget", owner: "part", path: "", valueMap: [], owns: ["design_overrides.size"] } })).toEqual(["write-through"]);
  });

  const from = "props.dyn.count_up.from";
  const missing = "props.dyn.count_up.unstored";
  const count: LookRow = {
    ...value, control: "part-headline/animation/count-up-from", entry: "part-headline", role: "headline",
    look_kind: "motion", look: ["motion.count.from"],
    binding: { kind: "widget", owner: "part", path: "", owns: [from], valueMap: [] },
  };

  it("X64: a widget round-trips zero through its owned path and still needs a path", () => {
    expect(strictProblems(count)).toEqual([]);
    expect(checksOf({ ...count, binding: { ...count.binding, owns: [] } })).toEqual(["write-through"]);
  });

  it("X64: each option must return its own stored value on the real option path", () => {
    const path = "dyn.shape.corners";
    const row: LookRow = {
      ...preset, control: "part-defaults/shapes/corners", entry: "part-defaults",
      binding: { kind: "scalar", owner: "theme", path: "", valueMap: [
        { option: "Square", stored: "square", path }, { option: "Rounded", stored: "rounded", path },
      ] },
      options: { square: { "box.corners.all": 0 }, rounded: { "box.corners.all": 12 } },
    };
    expect(strictProblems(row)).toEqual([]);
    expect(strictProblems({ ...row, binding: { ...row.binding, owns: [path] } })).toEqual([]);
    // The inspector stores exact radii here, but never the named corner options.
    const wrong = "dyn.shape.radius_px";
    const valueMap = row.binding.valueMap.map(e => e.stored === "rounded" ? { ...e, path: wrong } : e);
    expect(strictProblems({ ...row, binding: { ...row.binding, valueMap } })).toEqual([
      expect.objectContaining({ check: "write-through", detail: expect.stringContaining(wrong) }),
    ]);
    // Both options still project, but only the first can be recovered from the shared look.
    const ambiguous = { ...row, options: { ...row.options, rounded: row.options.square! } };
    expect(strictProblems(ambiguous)).toEqual([
      expect.objectContaining({ check: "write-through", detail: expect.stringContaining("rounded") }),
    ]);
  });

  it("X64: an invented owned path or a path owned by another control fails write-through", () => {
    for (const path of [missing, "props.dyn.count_up.in_turn"]) {
      expect(strictProblems({ ...count, binding: { ...count.binding, owns: [path] } })).toEqual([
        expect.objectContaining({ check: "write-through", detail: expect.stringContaining(path) }),
      ]);
    }
  });

  it("X64: a working path cannot hide an unsupported owned or option path", () => {
    const zero = { option: "Zero", stored: 0, path: from };
    const one = { option: "One", stored: 1, path: missing };
    expect(strictProblems({ ...count, binding: { ...count.binding, owns: [], valueMap: [zero] } })).toEqual([]);
    for (const binding of [
      { ...count.binding, owns: [from, missing] }, { ...count.binding, owns: [missing, from] },
      { ...count.binding, valueMap: [one] }, { ...count.binding, owns: [missing], valueMap: [zero] },
      { ...count.binding, owns: [], valueMap: [zero, one] }, { ...count.binding, owns: [], valueMap: [one, zero] },
    ]) {
      expect(strictProblems({ ...count, binding })).toEqual([
        expect.objectContaining({ check: "write-through", detail: expect.stringContaining(missing) }),
      ]);
    }
  });

  const duration = "motion.count.duration_ms";
  const seconds = "props.dyn.count_up.seconds";
  const timed: LookRow = {
    ...count, control: "part-headline/animation/count-up-time", look: [duration], factor: 1000,
    binding: { ...count.binding, owns: [seconds] },
  };

  it("X64: seconds round-trip through stored and drawn milliseconds, leaving explicit options in look units", () => {
    expect(strictProblems(timed)).toEqual([]);
    const valueMap = [{ option: "Zero", stored: 0 }, { option: "Fraction", stored: 1.001 }, { option: "Short", stored: 2 }];
    expect(strictProblems({ ...timed, desktop: true, binding: { ...timed.binding, valueMap },
      options: { "2": { [duration]: 625 } } })).toEqual([]);
    // The scalar path has a different owner. Only the delay is in seconds, the companion is already in ms.
    expect(strictProblems({
      ...timed, control: "planted/animation/delay", entry: "theme-progress", role: "progress_row",
      look: ["motion.in.delay_ms@phone"], companions: { "progress_fill:motion.in.duration_ms@phone": 250 },
      binding: { kind: "scalar", owner: "frame", path: "progress.delay_s", valueMap: [] },
    })).toEqual([]);
  });

  it("X64: a reversible wrong unit and a lossy fraction both fail strict write-through", () => {
    const binding = { ...timed.binding, valueMap: [{ option: "Two", stored: 2 }] };
    const row = { ...timed, binding };
    // Both 2 and 2000 are valid whole milliseconds. A matching inverse alone would accept the wrong unit.
    expect(planted(row, { ...row, factor: 1 })).toEqual(["write-through"]);
    expect(checksOf({ ...timed, binding: { ...binding, valueMap: [...binding.valueMap, { option: "Inexact", stored: 1.2345 }] } }))
      .toEqual(["write-through"]);
  });

  const paired: LookRow = {
    ...preset, role: "answer_text", desktop: true,
    companions: { "box.pad.top": 0, "answer_text:box.corners.all": 8,
      "answer_card:place.variant": "list", "answer_picture:box.visible@desktop": false },
  };

  it("X64: every preset path saves its local and cross-role desktop constants once, with the option taking precedence", () => {
    expect(keyProblems(paired)).toEqual([]);
    expect(strictProblems(paired)).toEqual([]);
  });

  it("X64: an invalid companion cannot disappear behind a valid primary or another destination", () => {
    const wrong = { ...paired, companions: { ...paired.companions, "progress_label:text.weight": 700 } };
    expect(keyProblems(wrong)).toEqual([`look key not offered on progress_label: ${paired.control} text.weight`]);
    expect(planted(paired, wrong)).toContain("role");
    expect(checksOf({ ...paired, companions: { ...paired.companions, "answer_card:place.variant": "label" } }))
      .toContain("options-valid");
  });

  it("strict: a behaviour row with an empty why → why", () => {
    expect(planted(behaviour, { ...behaviour, why: " " })).toEqual(["why"]);
  });

  describe("W09: a withdrawn pair on P01's re-offer list is still a look", () => {
    const bars = MAP_ROWS.find(r => r.control === "part-bars-chart/style/colour")!;
    // The bars' colour, wrongly filed as behaviour. The control's own binding names the per-bar field.
    const { fields: _, ...binding } = bars.binding!;
    const filed = { ...bars, kind: "behaviour", look_kind: "", role: "", look: [], why: "sets a value of the bar", binding } as LookRow;
    const flagged = [{ check: "kind", control: filed.control, detail: "a visual field must be classified as look" }];
    /** Runs `body` with LOOKS_REOFFER_LIST at a list holding `text` (undefined: no variable; null: a path without a file). */
    const withList = (text: string | null | undefined, body: (file: string) => void) => {
      const before = process.env.LOOKS_REOFFER_LIST, dir = mkdtempSync(join(tmpdir(), "p05-w09-")), file = join(dir, "reoffer-list.tsv");
      try {
        if (text) writeFileSync(file, text);
        if (text === undefined) delete process.env.LOOKS_REOFFER_LIST; else process.env.LOOKS_REOFFER_LIST = file;
        body(file);
      } finally {
        if (before === undefined) delete process.env.LOOKS_REOFFER_LIST; else process.env.LOOKS_REOFFER_LIST = before;
        rmSync(dir, { recursive: true });
      }
    };
    /** Runs `body` while the per-bar field stands for a pair the shape does not offer today. */
    const withdrawn = (body: () => void) => {
      const forms = LOOK_SHAPE.field_forms!.indexed_markup as unknown as { path: string; role: string; key: string }[];
      const at = forms.findIndex(f => f.path === "props.bars.items.$row.colour"), own = forms[at]!;
      expect(lookKeyOffered("progress_row", "place.variant")).toBe(false);
      forms[at] = { ...own, role: "progress_row", key: "place.variant" };
      try { body(); } finally { forms[at] = own; }
    };

    it("planted: the field's pair is off offer and on the list → flagged; not on the list → the shape alone decides", () => {
      withdrawn(() => {
        withList("role\tkey\tdrawn\nbutton\tplace.layout\tno\nprogress_row\tplace.variant\tno\n", () => expect(strictProblems(filed)).toEqual(flagged));
        withList("drawn\tkey\trole\nno\tplace.variant\tprogress_row\n", () => expect(strictProblems(filed)).toEqual(flagged));
        withList("role\tkey\nbutton\tplace.layout\n", () => expect(strictProblems(filed)).toEqual([]));
        withList("role\tkey\n", () => expect(strictProblems(filed)).toEqual([])); // every pair is back: the list is empty
        withList(undefined, () => expect(strictProblems(filed)).toEqual([]));
      });
      withList(undefined, () => expect(strictProblems(filed)).toEqual(flagged)); // offered today, as before
    });

    it("planted: a named list that is missing or is not such a list → an error that names the path", () => {
      withdrawn(() => {
        for (const text of [null, "a\tb\nprogress_row\tplace.variant\n", "role\tkey\nprogress_row\tno such key\n", "role\tkey\nno_such_role\tplace.variant\n"])
          withList(text, file => expect(() => strictProblems(filed), String(text)).toThrow(file));
      });
    });

    it("the list this run was given can be read", () => { reofferPairs(); });
  });
});

// ---- S2-B6a/B6b (fix round 1; CONTRACT §6 rule 2, state/S2/spec-fix1.md R-b): a mapped look row draws as its old field ----
// "Parity = every row present and, for `look` rows, writing through the mapping": a look row says the control's stored
// value IS these look values, so the two must draw the same. Per kind "look" row of the G1 map files that maps something
// (look keys or options), each option value the row carries (the R-b probe's writes: each valueMap `stored`, else
// samples from the row's catalogue control) is drawn twice on the check-7 harness's newer-engine fixture funnel, both
// times with every old-field path the row owns removed first: once with the old field written through its binding,
// once with the row's look values for that value (options[<stored value>], else the stored value in each `look` key
// through oldToLook) stored at the row's look level (part: the part's own look; frame: the funnel's own looks; theme:
// the saved theme's looks). Chromium compares the two, at 390 and 1280 (a theme-level row also on the classic bar
// drawing), on the shape's property list (R-b's, test/helpers/dyn-look-behaviour-probe.ts drawsAsOld) over every element
// the part type draws. Any difference = the row maps the control to something else than it draws. A state row (drawn
// only in its state) and a motion row (custom properties nothing reads yet, CR-S5-6) are printed as not probed, as is
// a row whose writes draw nothing on the fixture. Needs Chromium (heavy lock); without it, red. Every map file, in the four
// places, is drawn by test/dyn-look-p05-asold.test.ts; these cases keep the guarded files in every gate.
const ASOLD_TIMEOUT = 900_000;

describe("a mapped look row draws as its old field (CONTRACT §6 rule 2: look rows write through the mapping)", () => {
  type Probe = Awaited<ReturnType<typeof import("./helpers/dyn-look-behaviour-probe").behaviourProbe>>;
  let opened: Promise<Probe> | undefined;
  const open = () => opened ??= (async () => {
    const { chromium } = await import("playwright");
    if (!existsSync(chromium.executablePath())) throw new Error("draws-as-old: no Chromium for Playwright on this machine, so nothing was drawn (npx playwright install chromium)");
    const { behaviourProbe } = await import("./helpers/dyn-look-behaviour-probe");
    return behaviourProbe(lookWriterDeclarations());
  })();
  /** Set once the P05 proof was opened. Closing it also closes the check-7 database this probe draws from, so only after the last case; the R-b cases set up their own. */
  let closeProof: (() => Promise<void>) | undefined;
  afterAll(async () => { await (await opened?.catch(() => null))?.close(); await closeProof?.(); }, ASOLD_TIMEOUT);
  const mappedRows = () => MAP_ROWS.filter(r => r.kind === "look" && G1_FILES.includes(r.entry)
    && (r.look.length > 0 || Object.keys(r.options).length > 0));
  const ROW_CASES = mappedRows().map(r => [r.control, r] as const);

  // One case per row, so the full test run can cut this file between any two rows (scripts/ci/test-pieces.json).
  it("every mapped look row of the guarded map files has one case of its own below", () => {
    const rows = mappedRows();
    expect(new Set(rows.map(r => r.control)).size).toBe(rows.length);
    expect(ROW_CASES.map(([control]) => control)).toEqual(rows.map(r => r.control));
    expect(G1_FILES.filter(file => !rows.some(r => r.entry === file))).toEqual([]);
  });

  it.each(ROW_CASES)("%s: its old field and its look values draw the same, or the log says why it is not drawn", async (_control, row) => {
    const probe = await open();
    const result = await probe.drawsAsOld([row]);
    const probed = result.rows.filter(r => r.unprobed === undefined);
    const flagged = rbFlagged(result);
    expect(result.rows.map(r => r.control)).toEqual([row.control]);
    for (const r of result.rows) if (r.unprobed !== undefined) console.log(`draws-as-old not probed: ${r.control} (${r.unprobed})`);
    for (const r of result.rows) for (const c of r.changes) console.log(`draws-as-old ${r.control} old ${c.property} ${c.before}, look ${c.after} [${c.where}]`);
    for (const control of result.inert ?? []) console.log(`draws-as-old inert (no write changes the fixture page): ${control}`);
    console.log(`asold_json ${JSON.stringify({ control: row.control, probed: probed.length,
      writes: probed.reduce((n, r) => n + r.writes, 0), flagged: flagged.length, inert: result.inert?.length ?? 0, loads: result.loads })}`);
    expect(flagged).toEqual([]);
    // No write changes this probe's page (it has no footer), so its equal drawing proves nothing: such a row is drawn on
    // the P05 fixture funnel, where a row that still changes nothing is red.
    if (result.inert?.length) {
      const proof = await import("./helpers/dyn-look-p05-asold");
      closeProof = proof.closeProof;
      expect((await proof.proveRows([row])).red).toEqual([]);
    }
  }, ASOLD_TIMEOUT);

  it("planted: a preset row with two options' look values swapped is flagged (the row as it is passes)", async () => {
    const probe = await open();
    const row = mappedRows().find(r => r.control === "part-choice/style/corners")!;
    expect(rbFlagged(await probe.drawsAsOld([row]))).toEqual([]);
    const a = Object.keys(row.options)[0]!;
    const b = Object.keys(row.options).find(k => JSON.stringify(row.options[k]) !== JSON.stringify(row.options[a]))!;
    const swapped: LookRow = { ...row, options: { ...row.options, [a]: row.options[b]!, [b]: row.options[a]! } };
    expect(rbFlagged(await probe.drawsAsOld([swapped])).map(line => line.split(" changes ")[0])).toEqual([row.control]);
  }, ASOLD_TIMEOUT);
});

// ---- S2-B5 / R-b (CONTRACT §6 rule 2 + S0 X20; state/S2/spec-fix1.md R-b): a behaviour row changes no look property ----
// Each existing control's row has a kind; `behaviour` = it stays as it is, outside the look shape (e.g. "Stuck to the
// bottom"). X20: a visual control the v1 shape cannot draw yet is a look, not behaviour. So no `behaviour` row of the
// map files may change anything a look-shape value draws. Per behaviour row, each option value the row carries is
// written through its binding into the check-7 harness's newer-engine fixture funnel, the visitor page is redrawn, and
// in Chromium the computed styles of every element the part type draws (look/roles/*.ts declareElements) are compared
// with the page drawn without the write, using the Chromium longhands of LOOK_CSS_TABLE and the v2 writers
// (test/helpers/dyn-look-behaviour-probe.ts). Any change = the row is visual and must be
// `look` (X20: `look` + unmapped when no role element draws it yet). A row the probe cannot write is printed as not
// probed, with why. Chromium runs under the browser lock (tools/heavy.sh run); no Chromium → these cases fail.
const RB_TIMEOUT = 900_000;
// S0 ruling, fix round 1: R-b allows named exceptions. X20: "Truly behavioural rows, such as
// sticky-only, stay behaviour"; §6 rule 2's behaviour example is "Stuck to the bottom". "Stays on top while scrolling"
// is the stick itself, and the white background it draws only while stuck is part of the stick. Its changes are still
// printed, as are the changes of the other named exceptions.
const RB_STICK_EXCEPTION = "theme-progress/look/stays-on-top-while-scrolling";
// S0 recorded decision X38 (CONTRACT, 2026-12-18T08:52:50Z): the chart-track row stores the charts' own track colour
// (dyn.visuals.track), the default under progress_track box.fill.colour. "Only one workable answer: the row stays
// behaviour". Its changes are still printed.
const RB_TRACK_EXCEPTION = "theme-progress/look/track-same-colour-as-chart-colours-track";
// X65 (§6 rule 4): progress.style picks the frame progress packs, an engine input.
const RB_STYLE_EXCEPTION = "theme-progress/style/style";

function writerContext(role: string, values: Record<string, LookValue>): LookCssContext {
  return { role, has: key => Object.hasOwn(values, key), get: key => values[key] };
}

/** Collect the v1 table and the parallel v2 writers' declarations before Chromium expands their properties.
 *  Exercise the helpers with every offered enum, boolean and oneOf alternative, otherwise a shape sample. */
export function lookWriterDeclarations(): LookCssDecl[] {
  const out = new Map<string, LookCssDecl>();
  const add = (decls: readonly LookCssDecl[]) => { for (const d of decls) out.set(d.join("\u0000"), d); };
  const keyOf = (key: string) => key.replace("<role>", LOOK_ROLES[0]!);
  const valuesOf = (spec: LookSpec | undefined): unknown[] => spec === "bool" ? [true, false]
    : typeof spec === "object" && spec.enum ? [...spec.enum]
    : typeof spec === "object" && spec.oneOf ? spec.oneOf.flatMap(valuesOf) : [sampleOf(spec)];
  for (const entry of LOOK_CSS_TABLE.values) {
    for (const role of LOOK_ROLES) for (const key of entry.keys) for (const v of valuesOf(lookSpecOf(keyOf(key)))) {
      add(entry.write({ role, has: k => entry.keys.includes(k),
        get: k => (k === key ? v : sampleOf(lookSpecOf(keyOf(k)))) as LookValue | undefined }));
    }
  }
  for (const [name, write] of Object.entries(LOOK_CSS_TABLE.states)) {
    for (const v of valuesOf(LOOK_SHAPE.states.values[name])) add(write(v as LookValue));
  }
  // Preserve the full table sweep, including the properties it already checks on loop and count.
  for (const phase of LOOK_SHAPE.motion.phases) {
    for (const [name, css] of Object.entries(LOOK_CSS_TABLE.motion)) {
      add([[`--lg-look-play-${phase}-${name}`, css(sampleOf(LOOK_SHAPE.motion.values[name]) as LookValue)]]);
    }
  }

  // The helpers see unsuffixed keys. lookSpecOf rejects illegal state/phase pairs before we sample them.
  for (const key of shapeKeysOf(LOOK_SHAPE)) {
    if (key.includes("@")) continue;
    const spec = lookSpecOf(key);
    if (!spec || (typeof spec === "object" && spec.reader === "markup")) continue;
    const { state, phase } = parseLookKey(key)!;
    for (const role of LOOK_ROLES) {
      const offered = lookSpecOn(spec, role);
      if (!offered) continue;
      for (const value of valuesOf(offered)) {
        if (value === undefined) continue;
        const values = { [key]: value as LookValue };
        const c = writerContext(role, values);
        if (state) add(writeStates(c, state));
        else if (phase) add(writeMotion(c, phase));
        else {
          add(writeBox(c));
          add(writePlacement(c));
          // Border suppression depends on a stored style. Bleed depends on order and explicit padding.
          if (key === "box.border.sides") add(writeBox(writerContext(role, { ...values, "box.border.style": "solid" })));
          if (key === "place.order") add(writePlacement(writerContext(role, { ...values, "place.bleed": true })));
          if (key === "place.bleed") for (const edge of ["left", "right"]) {
            add(writePlacement(writerContext(role, { ...values, [`box.pad.${edge}`]: 0 })));
          }
        }
      }
    }
  }
  return [...out.values()];
}

describe("I5 look writer inventory", () => {
  // Exercise the helpers directly from the shape fields, independently of the inventory's expanded keys.
  const samples = (role: string, key: string, spec: LookSpec): readonly LookValue[] => {
    if (!lookKeyOffered(role, key) || (typeof spec === "object" && spec.reader === "markup")) return [];
    if (typeof spec === "object" && spec.enum) return spec.enum;
    if (spec === "bool" || (typeof spec === "object" && spec.oneOf?.includes("bool"))) return [true, false];
    return [sampleOf(spec, role) as LookValue];
  };

  // Compare pairs before Chromium expands shorthands. Two enum members can set the same property differently.
  const missing = (inventory: LookCssDecl[], expected: LookCssDecl[]) => {
    const actual = new Set(inventory.map(d => d.join("\u0000")));
    return [...new Set(expected.filter(d => !actual.has(d.join("\u0000"))).map(([property]) => property))].sort();
  };

  it("covers the box and placement writers on every offered role, including conditional edges and layers", () => {
    const expected: LookCssDecl[] = [];
    for (const role of LOOK_ROLES) {
      const draw = (values: Record<string, LookValue>) => {
        const c = writerContext(role, values);
        for (const write of [writeBox, writePlacement]) expected.push(...write(c));
      };
      for (const [key, spec] of Object.entries(LOOK_SHAPE.values)) {
        for (const value of samples(role, key, spec)) draw({ [key]: value });
      }
      for (const sides of ["top", "bottom"]) draw({ "box.border.sides": sides, "box.border.style": "dashed" });
      for (const order of ["before", "after"]) draw({ "place.bleed": true, "place.order": order });
      for (const edge of ["left", "right"]) draw({ "place.bleed": true, [`box.pad.${edge}`]: 8 });
    }
    expect(missing(lookWriterDeclarations(), expected)).toEqual([]);
  });

  it("covers legal state and motion declarations, including every phase's own enum options", () => {
    const expected: LookCssDecl[] = [];
    const { states, motion } = LOOK_SHAPE;
    const motionProperties = new Set(motion.phases.flatMap(phase =>
      Object.keys(LOOK_CSS_TABLE.motion).map(field => `--lg-look-play-${phase}-${field}`)));
    for (const [group, names, fields, write] of [
      ["state", states.names, states.values, writeStates],
      ["motion", motion.phases, motion.values, writeMotion],
    ] as const) {
      for (const name of names) for (const [field, spec] of Object.entries(fields)) {
        const key = `${group}.${name}.${field}`;
        for (const role of LOOK_ROLES) for (const value of samples(role, key, spec)) {
          if (group === "motion") motionProperties.add(`--lg-look-play-${name}-${field}`);
          expected.push(...write(writerContext(role, { [key]: value }), name));
        }
      }
    }
    const inventory = lookWriterDeclarations();
    expect(missing(inventory, expected)).toEqual([]);
    expect(new Set(inventory.map(([p]) => p).filter(p => p.startsWith("--lg-look-play-")))).toEqual(motionProperties);
  });

  it("planted: dropping a placement property reports exactly the missing property", () => {
    const expected = writePlacement(writerContext("headline", { "place.self": "stretch" }));
    const inventory = lookWriterDeclarations();
    expect(missing(inventory, expected)).toEqual([]);
    expect(missing(inventory.filter(([p]) => p !== "justify-self"), expected)).toEqual(["justify-self"]);
  });
});

/** One line per flagged row: "<control> changes <property> (<before> → <after>) [<option> at <width>, <element>]"
 *  for the first property it changed, then the others it changed. */
export function rbFlagged(result: ProbeResult): string[] {
  return result.rows.filter(r => r.changes.length).map(r => {
    const [first, ...rest] = r.changes;
    return `${r.control} changes ${first!.property} (${first!.before} → ${first!.after}) [${first!.where}]`
      + (rest.length ? `; also ${rest.map(c => c.property).join(", ")}` : "");
  });
}

describe("R-b: a behaviour row changes no look property (CONTRACT §6 rule 2, X20)", () => {
  type Probe = Awaited<ReturnType<typeof import("./helpers/dyn-look-behaviour-probe").behaviourProbe>>;
  let opened: Promise<Probe> | undefined;
  /** The probe over the check-7 harness, or null without Chromium. Loaded on first use (the other I5 cases need no
   *  browser and no fixture database). */
  const open = () => opened ??= (async () => {
    const { chromium } = await import("playwright");
    if (!existsSync(chromium.executablePath())) throw new Error("R-b: no Chromium for Playwright on this machine, so nothing was drawn (npx playwright install chromium)");
    const { behaviourProbe } = await import("./helpers/dyn-look-behaviour-probe");
    return behaviourProbe(lookWriterDeclarations());
  })();
  afterAll(async () => {
    if (!opened) return;
    await (await opened.catch(() => null))?.close();
    await (await import("./helpers/dyn-look-check7-pages")).teardown();
  }, RB_TIMEOUT);

  it("every behaviour row of the map files: its option values written and drawn change no look property", async () => {
    const probe = await open();
    const rows = MAP_ROWS.filter(r => r.kind === "behaviour");
    const result = await probe.probe(rows);
    const probed = result.rows.filter(r => r.unprobed === undefined);
    const flagged = rbFlagged({ ...result, rows: result.rows.filter(r =>
      r.control !== RB_STICK_EXCEPTION && r.control !== RB_TRACK_EXCEPTION && r.control !== RB_STYLE_EXCEPTION) });
    console.log(`R-b property list (${probe.props.length}): ${probe.props.join(" ")}`);
    for (const r of result.rows) if (r.unprobed !== undefined) console.log(`R-b not probed: ${r.control} (${r.unprobed})`);
    for (const r of result.rows) for (const c of r.changes) console.log(`R-b ${r.control} changes ${c.property} (${c.before} → ${c.after}) [${c.where}]`);
    if (result.rows.some(r => r.control === RB_STICK_EXCEPTION && r.changes.length)) console.log(`R-b exception (X20, §6 rule 2: stays behaviour): ${RB_STICK_EXCEPTION}`);
    if (result.rows.some(r => r.control === RB_TRACK_EXCEPTION && r.changes.length)) console.log(`R-b exception (X38: stays behaviour): ${RB_TRACK_EXCEPTION}`);
    if (result.rows.some(r => r.control === RB_STYLE_EXCEPTION && r.changes.length)) console.log(`R-b exception (X65: stays behaviour): ${RB_STYLE_EXCEPTION}`);
    if (result.noise.length) console.log(`R-b noise, never compared: ${result.noise.join("; ")}`);
    console.log(`rb_json ${JSON.stringify({ behaviour_rows: rows.length, probed: probed.length, not_probed: rows.length - probed.length,
      writes: probed.reduce((n, r) => n + r.writes, 0), flagged: flagged.length, passed: probed.length - flagged.length,
      loads: result.loads, noise: result.noise.length })}`);
    expect(flagged).toEqual([]);
  }, RB_TIMEOUT);

  it("planted: a visual row filed as behaviour is flagged; a drawing pinned to the bottom (no shape property) is not, a padding is", async () => {
    const probe = await open();
    // A known visual row: the first part-choice look preset row with stored options, presented as behaviour.
    const visual = MAP_ROWS.find(r => r.entry === "part-choice" && r.kind === "look" && r.look_kind === "preset"
      && r.binding.kind === "scalar" && r.binding.valueMap.length > 0)!;
    const filedAsBehaviour: LookRow = { ...visual, kind: "behaviour", look_kind: "", role: "", look: [], options: {}, why: "planted" };
    expect(rbFlagged(await probe.probe([filedAsBehaviour])).map(line => line.split(" changes ")[0])).toEqual([visual.control]);
    // A real behaviour row whose writes draw nothing (it first passes as it is); its drawings planted to pin the
    // progress row to the bottom (position sticky, bottom 0: no shape property) stay green, and the pin reaches the
    // page (the non-shape properties change); the same plant with a padding (a shape property) is flagged.
    const quiet = MAP_ROWS.find(r => r.kind === "behaviour" && r.binding.owner === "frame"
      && r.binding.path === "back.history_fallback")!;
    expect(rbFlagged(await probe.probe([quiet]))).toEqual([]);
    const plant = (decls: string) => (html: string) =>
      html.replace("</head>", `<style>${LOOK_SCOPE} ${roleSelectors("progress_row")[0]}{${decls}}</style></head>`);
    const pinned = await probe.probe([quiet], { other: ["position", "bottom"], plant: plant("position:sticky!important;bottom:0!important") });
    expect(rbFlagged(pinned)).toEqual([]);
    expect(pinned.others.get(quiet.control)?.map(c => c.property)).toContain("bottom");
    const padded = await probe.probe([quiet], { plant: plant("padding-top:13px!important") });
    expect(rbFlagged(padded)).toHaveLength(1);
    expect(padded.rows[0]!.changes.find(c => c.property === "padding-top")?.after).toBe("13px");
  }, RB_TIMEOUT);
});
