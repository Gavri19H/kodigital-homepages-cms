// CONTRACT §6 rule 2 / §12 I5 parity: every existing part Style/Animation control and every theme-level look control
// (the universe, scripts/dyn-look/map-list.ts) has exactly one mapping row in look/map/*.json. A row's kind is
// look|behaviour|content; a look row carries look_kind value|preset|state|motion and points at look-shape keys; a
// behaviour/content row says why. A row with an empty kind is listed but not mapped yet.
// Phase target (env LOOKS_PHASE, else the `phase:` line of $MISSION/interface/rule-tests.txt, else G1):
//   G1 = every universe control listed + every row of the four G1 mapping files mapped; G2 = every row mapped.
// The real `it`s fail with "look module missing" until the look core (shape.v1.json, map/) exists.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mapUniverse } from "../scripts/dyn-look/map-list";

const API = fileURLToPath(new URL("..", import.meta.url));
const LOOK = "src/public/leadgen/look";
const MAP_DIR = `${LOOK}/map`;
const SHAPE = `${LOOK}/shape.v1.json`;
const RULE_TESTS = join(API, "../../../interface/rule-tests.txt");
const UNIVERSE_SIZE = 1703;
const KINDS = ["look", "behaviour", "content"];
const LOOK_KINDS = ["value", "preset", "state", "motion"];
const G1_FILES = ["part-choice", "part-headline", "theme-frame", "theme-progress"];
// X8 / CR-S5-1: theme-frame groups other than Background are S5's rows (S5-14), mapped by G2, not part of the G1 target.
const G1_SKIP = /^theme-frame\/(?!background\/)/;
const FIXTURE = JSON.parse(readFileSync(join(API, "test/fixtures/dyn-look-map-list.json"), "utf8")) as {
  base: string; count: number; controls: string[];
};

export type Phase = "G1" | "G2";
export interface MapRow {
  control: string;
  entry?: string;
  kind?: string;
  look_kind?: string;
  look?: readonly string[];
  options?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  why?: string;
  [field: string]: unknown;
}
export interface Parity { problems: string[]; listed: number; mapped: number }

const isMapped = (r: MapRow) =>
  r.kind === "look" ? (r.look?.length ?? 0) > 0 : (r.kind === "behaviour" || r.kind === "content") && !!r.why?.trim();

export function checkParity(
  universe: readonly { control: string }[], rows: readonly MapRow[], shapeKeys: ReadonlySet<string>, phase: Phase,
): Parity {
  const problems: string[] = [];
  const known = new Set(universe.map(u => u.control));
  const seen = new Map<string, number>();
  const mapped = new Set<string>();
  for (const r of rows) {
    const id = typeof r.control === "string" ? r.control : JSON.stringify(r.control);
    if (!known.has(id)) problems.push(`row with no universe control: ${id}`);
    else seen.set(id, (seen.get(id) ?? 0) + 1);
    // An empty kind = listed, not mapped yet (the generated blank row).
    if (r.kind && !KINDS.includes(r.kind)) problems.push(`kind not look|behaviour|content: ${id} (${r.kind})`);
    if (r.kind === "look") {
      if (!r.look_kind || !LOOK_KINDS.includes(r.look_kind)) problems.push(`look row without look_kind: ${id}`);
      const keys = [...(r.look ?? []), ...Object.values(r.options ?? {}).flatMap(o => Object.keys(o))];
      for (const key of new Set(keys)) if (!shapeKeys.has(key)) problems.push(`look key not in shape: ${id} ${key}`);
    }
    if ((r.kind === "behaviour" || r.kind === "content") && !r.why?.trim()) problems.push(`${r.kind} row without why: ${id}`);
    if (isMapped(r)) { if (known.has(id)) mapped.add(id); }
    else if (phase === "G2" || (G1_FILES.includes(r.entry ?? "") && !G1_SKIP.test(id))) problems.push(`not mapped (${phase}): ${id}`);
  }
  for (const u of universe) if (!seen.has(u.control)) problems.push(`missing row: ${u.control}`);
  for (const [id, n] of seen) if (n > 1) problems.push(`duplicate row: ${id} (${n} rows)`);
  return { problems, listed: seen.size, mapped: mapped.size };
}

/** Look-shape keys from shape.v1.json (sessions/S2.md skeleton): values (with <role> expanded over roles), the
 *  state.<name>.<value> and motion.<phase>.<value> keys, and each key's desktop twin. A flat file = its own keys. */
function shapeKeysOf(shape: Record<string, any>): Set<string> {
  const base: string[] = [];
  if (!shape.values) base.push(...Object.keys(shape));
  for (const k of Object.keys(shape.values ?? {})) {
    if (k.includes("<role>")) base.push(...(shape.roles ?? []).map((role: string | { id: string }) => k.replace("<role>", typeof role === "string" ? role : role.id)));
    else base.push(k);
  }
  for (const n of shape.states?.names ?? []) for (const v of Object.keys(shape.states.values ?? {})) base.push(`state.${n}.${v}`);
  for (const p of shape.motion?.phases ?? []) for (const v of Object.keys(shape.motion.values ?? {})) base.push(`motion.${p}.${v}`);
  const suffix = shape.desktop?.suffix ?? "@desktop";
  return new Set(base.flatMap(k => [k, k + suffix]));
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
function loadLook() {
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

describe("universe", () => {
  it("universe is 1,703 at BASE", () => {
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
      const parity = checkParity(universe, rows, shapeKeys, phase);
      console.log(`parity_listed=${parity.listed} parity_mapped=${parity.mapped} phase=${phase}`);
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
});
