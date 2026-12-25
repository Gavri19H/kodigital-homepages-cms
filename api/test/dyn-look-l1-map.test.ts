// L1 (S2-2.3): the mapping-row files and their loader (draw-api v1 §6). Owner: "the sections are, in the CMS logic, a
// designless card, and the theme define the design language" — each existing control is a row saying which look value
// it means. Checks: every universe control (scripts/dyn-look/map-list.ts, 1,703) has exactly one row, in the file named
// after its entry (look/map/<entry>.json); the loader (look/map/index.ts) and a direct read of map/*.json give the same
// rows; every row has the 11 required fields of `mapping_row` and only supported X64 additions; the lookups and template.
// `planted`: rows built from the universe with one planted fault (a row in two files, a missing field, a row in the
// wrong file) must be reported by the checker.
// Binding (S2-R1, review F1/F6): each row's binding has the fields of look-shape `mapping_row`.binding, each of its
// type (kind, owner, path, valueMap always; owns, clears, typePaths when today's binding has them); every widget row
// has `owns` and path "". `planted`: a generator copy that drops `owns` is reported on every widget row.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { blankRow, mapUniverse } from "../scripts/dyn-look/map-list";
import { lookIndexes, MAP_ROWS, rowsFor, rowsForKey, rowsForRole, type MapRow } from "../src/public/leadgen/look/map/index";
import { companionTargets, rowLookKey } from "../src/public/leadgen/look/project";
import { G1_ROLES, LOOK_ROLES, lookKeyOffered, parseLookKey, validateLook, type RoleId } from "../src/public/leadgen/look/shape";

const API = fileURLToPath(new URL("..", import.meta.url));
const MAP_DIR = join(API, "src/public/leadgen/look/map");
const SHAPE = JSON.parse(readFileSync(join(API, "src/public/leadgen/look/shape.v2.json"), "utf8")) as {
  mapping_row: Record<string, unknown>;
};
const UNIVERSE_SIZE = 1720;
const FIELDS = Object.keys(SHAPE.mapping_row).filter(k => !k.endsWith("?") && k !== "binding_paths_v2");
const OPTIONAL = ["factor", "companions", "role_by_node", "draws"].filter(k => Object.hasOwn(SHAPE.mapping_row, `${k}?`));
const TYPES: Record<string, "string" | "object" | "array" | "boolean"> = {
  control: "string", entry: "string", binding: "object", kind: "string", look_kind: "string", role: "string",
  look: "array", options: "object", desktop: "boolean", why: "string", owner: "string",
};

/** mapping_row.binding fields; a "?" suffix = only when today's binding has it. */
const BINDING = Object.keys(SHAPE.mapping_row.binding as Record<string, unknown>);
const BINDING_FIELDS = BINDING.map(k => k.replace(/\?$/, ""));
const BINDING_KINDS = ["", "scalar", "widget", "action", "readonly"];

/** file name without ".json" → its rows. */
type Files = Record<string, unknown[]>;
type Row = Record<string, unknown>;

const typeOf = (v: unknown) => Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
const idOf = (r: Row) => typeof r.control === "string" ? r.control : JSON.stringify(r.control);

/** Direct read of look/map/*.json; `_`-prefixed files are templates, not rows. */
function readFiles(): Files {
  const files: Files = {};
  for (const f of readdirSync(MAP_DIR).filter(f => f.endsWith(".json") && !f.startsWith("_")).sort()) {
    const data: unknown = JSON.parse(readFileSync(join(MAP_DIR, f), "utf8"));
    if (!Array.isArray(data)) throw new Error(`look/map/${f}: not an array of rows`);
    files[f.slice(0, -".json".length)] = data;
  }
  return files;
}

/** Check the required fields separately so an optional field can never stand in for a missing one. */
function fieldProblems(where: string, r: Row): string[] {
  const problems: string[] = [];
  const keys = Object.keys(r).sort();
  if (FIELDS.some(k => !Object.hasOwn(r, k)) || keys.some(k => !FIELDS.includes(k) && !OPTIONAL.includes(k))) {
    problems.push(`fields not the ${FIELDS.length} of mapping_row: ${where} ${idOf(r)} (${keys.join(",")})`);
  }
  for (const [field, type] of Object.entries(TYPES)) {
    if (Object.hasOwn(r, field) && typeOf(r[field]) !== type) problems.push(`field ${field} not ${type}: ${where} ${idOf(r)}`);
  }
  if (Object.hasOwn(r, "role_by_node") && !(isRecordOf(r.role_by_node, v => LOOK_ROLES.includes(v as RoleId)) && Object.keys(r.role_by_node as Row).length)) {
    problems.push(`role_by_node must name a known role for each kind: ${where} ${idOf(r)}`);
  }
  // Only a row without look values says what it draws, in keys its role takes.
  if (Object.hasOwn(r, "draws") && !(isStrings(r.draws) && (r.draws as string[]).length && r.kind === "" && !(r.look as unknown[])?.length
    && (r.draws as string[]).every(k => lookKeyOffered(r.role as RoleId, k)))) {
    problems.push(`draws must name look keys of the row's role, on a row without look values: ${where} ${idOf(r)}`);
  }
  if (typeOf(r.binding) === "object") problems.push(...bindingProblems(where, r));
  if (!problems.length) problems.push(...X64_FORMS(r as unknown as MapRow));
  return problems;
}

const isStrings = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === "string");
const isRecordOf = (v: unknown, ok: (x: unknown) => boolean) => typeOf(v) === "object" && Object.values(v as Row).every(ok);
const isValueMapEntry = (v: unknown) => typeOf(v) === "object" && typeof (v as Row).option === "string" && "stored" in (v as Row)
  && Object.keys(v as Row).every(k => ["option", "stored", "path"].includes(k)) && ["undefined", "string"].includes(typeof (v as Row).path);

/** The binding fields of mapping_row, each of its type; a widget row has owns and path "". */
function bindingProblems(where: string, r: Row): string[] {
  const b = r.binding as Row;
  const at = `${where} ${idOf(r)}`;
  const problems: string[] = [];
  for (const k of BINDING) if (!k.endsWith("?") && !(k in b)) problems.push(`binding without ${k}: ${at}`);
  for (const k of Object.keys(b)) if (!BINDING_FIELDS.includes(k)) problems.push(`binding field not in mapping_row: ${at} ${k}`);
  const checks: Record<string, [string, (v: unknown) => boolean]> = {
    kind: ["scalar|widget|action|readonly|\"\"", v => typeof v === "string" && BINDING_KINDS.includes(v)],
    owner: ["string", v => typeof v === "string"],
    path: ["string", v => typeof v === "string"],
    valueMap: ["[{option, stored, path?}]", v => Array.isArray(v) && v.every(isValueMapEntry)],
    owns: ["string[]", isStrings],
    clears: ["string[] or option → string[]", v => isStrings(v) || isRecordOf(v, isStrings)],
    typePaths: ["part type → string", v => isRecordOf(v, x => typeof x === "string")],
  };
  for (const [k, [type, ok]] of Object.entries(checks)) if (k in b && !ok(b[k])) problems.push(`binding.${k} not ${type}: ${at}`);
  if (b.kind === "widget" && !("owns" in b)) problems.push(`widget row without owns: ${at}`);
  if (b.kind === "widget" && b.path !== "") problems.push(`widget row with a binding path: ${at}`);
  return problems;
}

function checkFiles(universe: readonly { control: string; entry: string }[], files: Files): string[] {
  const problems: string[] = [];
  const known = new Map(universe.map(u => [u.control, u.entry]));
  const at = new Map<string, string[]>();
  for (const [file, rows] of Object.entries(files)) {
    for (const raw of rows) {
      const r = (raw ?? {}) as Row;
      const id = idOf(r);
      problems.push(...fieldProblems(`${file}.json`, r));
      if (r.entry !== file) problems.push(`row in the wrong file: ${id} (entry ${String(r.entry)}) in ${file}.json`);
      at.set(id, [...(at.get(id) ?? []), file]);
    }
  }
  for (const [id, entry] of known) {
    const list = at.get(id) ?? [];
    if (list.length === 0) problems.push(`missing row: ${id}`);
    else if (list.length > 1) problems.push(`duplicate row: ${id} in ${list.map(f => `${f}.json`).join(", ")}`);
    else if (list[0] !== entry) problems.push(`row not in its entry file: ${id} in ${list[0]}.json, entry ${entry}`);
  }
  for (const id of at.keys()) if (!known.has(id)) problems.push(`row with no universe control: ${id}`);
  return problems;
}

const universe = mapUniverse();
const entries = [...new Set(universe.map(u => u.entry))];

// Load I5 after collection so this suite can use its strict reader checks without collecting its tests.
let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

describe("real mapping files", () => {
  it(`every universe control has exactly one row, in map/<entry>.json (${UNIVERSE_SIZE})`, () => {
    const files = readFiles();
    const rows = Object.values(files).flat();
    console.log(`map_files=${Object.keys(files).length} map_rows=${rows.length} universe=${universe.length}`);
    expect(universe).toHaveLength(UNIVERSE_SIZE);
    expect(Object.keys(files).sort()).toEqual([...entries].sort());
    expect(checkFiles(universe, files)).toEqual([]);
    expect(rows).toHaveLength(UNIVERSE_SIZE);
    // P01: 29 new spacing presets join 23 existing ones. Three flattened layouts and four section controls stay local.
    const spacing = MAP_ROWS.filter(r => r.control.endsWith("/space-above-and-below-overrides-the-section-gap"));
    expect(spacing.filter(r => r.kind === "look" && r.binding.path === "props.dyn.spacing.space_above_below")).toHaveLength(52);
    expect(spacing.filter(r => r.kind === "")).toHaveLength(7);
  });

  it("the loader and a direct read of map/*.json give the same rows, in catalogue order", () => {
    const files = readFiles();
    expect(MAP_ROWS).toHaveLength(UNIVERSE_SIZE);
    expect(MAP_ROWS).toEqual(entries.flatMap(e => files[e] ?? []));
    expect(MAP_ROWS.map(r => r.control)).toEqual(universe.map(u => u.control));
    for (const e of entries) expect(rowsFor(e)).toEqual(files[e]);
    expect(rowsFor("no-such-entry")).toEqual([]);
  });

  it(`every loaded row has the ${FIELDS.length} fields of mapping_row`, () => {
    expect(FIELDS).toHaveLength(11);
    expect(Object.keys(TYPES).sort()).toEqual([...FIELDS].sort());
    expect(MAP_ROWS.flatMap(r => fieldProblems(`${r.entry}.json`, r as unknown as Row))).toEqual([]);
  });

  it("rowsForRole / rowsForKey return the look rows of a role / of a role's key", () => {
    const look = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "");
    // S0, REQUESTS.csv file line 2300: a row belongs to a role that its main role, an entry of binding.fields or a companion names.
    const named = (r: MapRow, role: string) => r.role === role || !!r.binding.fields?.some(f => f.role === role) || companionTargets(r).some(t => t.role === role);
    const wrong = (rows: readonly MapRow[], of: (role: MapRow["role"]) => readonly MapRow[]) => LOOK_ROLES.filter(role => JSON.stringify(of(role)) !== JSON.stringify(rows.filter(r => named(r, role))));
    expect(wrong(look, role => rowsForRole(role as RoleId))).toEqual([]);
    // planted: a row listed under a role that nothing in it names, and a row with two roles that is missing under its second.
    const button = look.find(r => r.role === "button" && !named(r, "headline"))!;
    expect(wrong(look, role => role === "headline" ? [...rowsForRole(role), button] : rowsForRole(role as RoleId))).toEqual(["headline"]);
    const two = { ...look.find(r => r.control === "part-defaults/buttons/exact-sizes/height")!, binding: { kind: "scalar", owner: "funnel-theme", path: "button_defaults.min_height_px", valueMap: [],
      fields: (["button", "input"] as const).map(role => ({ path: "button_defaults.min_height_px", role, key: "size.min_height" })) } } as unknown as MapRow, { byRole } = lookIndexes([two]);
    expect(wrong([two], role => byRole.get(role) ?? [])).toEqual([]);
    expect(wrong([two], role => role === "input" ? [] : byRole.get(role) ?? [])).toEqual(["input"]);
    for (const r of look) {
      const keys = [...r.look, ...Object.values(r.options).flatMap(o => Object.keys(o))];
      for (const k of keys) expect(rowsForKey(r.role, r.desktop ? `${k}@desktop` : k)).toContain(r);
    }
    expect(rowsForRole(G1_ROLES[0]!).every(r => r.kind === "look")).toBe(true);
    expect(rowsForKey("headline", "box.nope")).toEqual([]);
  });

  it("_template.json: a look/value row, a look/preset row with options, a behaviour row with why; not loaded", () => {
    const rows = JSON.parse(readFileSync(join(MAP_DIR, "_template.json"), "utf8")) as MapRow[];
    expect(rows.map(r => [r.kind, r.look_kind])).toEqual([["look", "value"], ["look", "preset"], ["behaviour", ""]]);
    expect(rows.flatMap(r => fieldProblems("_template.json", r as unknown as Row))).toEqual([]);
    const [value, preset, behaviour] = rows as [MapRow, MapRow, MapRow];
    for (const r of [value, preset]) {
      expect(LOOK_ROLES).toContain(r.role);
      expect(r.look.length).toBeGreaterThan(0);
      for (const k of r.look) expect(parseLookKey(k), k).not.toBeNull();
    }
    expect(Object.keys(preset.options)).toEqual(preset.binding.valueMap.map(v => String(v.stored)));  // keys = stored values (draw-api §6)
    for (const values of Object.values(preset.options)) expect(validateLook({ [preset.role]: values }, "theme")).toEqual([]);
    expect(behaviour.why.trim()).not.toBe("");
    const loaded = new Set(MAP_ROWS.map(r => r.control));
    expect(rows.filter(r => loaded.has(r.control))).toEqual([]);
  });
});

describe("planted", () => {
  const target = universe.find(u => u.entry === "part-choice")!.control;
  const clean = (): Files => {
    const files: Files = {};
    for (const u of universe) (files[u.entry] ??= []).push(blankRow(u));
    return files;
  };
  const planted = (change: (files: Files) => void): string[] => {
    expect(checkFiles(universe, clean())).toEqual([]);
    const files = clean();
    change(files);
    return checkFiles(universe, files);
  };
  const rowOf = (files: Files) => files["part-choice"]!.find(r => (r as Row).control === target) as Row;

  it("a row added to two files is reported as a duplicate", () => {
    const problems = planted(files => { files["part-headline"]!.push({ ...rowOf(files) }); });
    expect(problems).toEqual([
      `row in the wrong file: ${target} (entry part-choice) in part-headline.json`,
      `duplicate row: ${target} in part-choice.json, part-headline.json`,
    ]);
  });

  it("a row without one of the 11 fields is reported", () => {
    const problems = planted(files => { delete rowOf(files).why; });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^fields not the 11 of mapping_row: part-choice\\.json ${target} `));
  });

  it("a row moved to another entry's file is reported", () => {
    const problems = planted(files => {
      const row = rowOf(files);
      files["part-choice"] = files["part-choice"]!.filter(r => r !== row);
      files["part-headline"]!.push({ ...row, entry: "part-headline" });
    });
    expect(problems).toEqual([`row not in its entry file: ${target} in part-headline.json, entry part-choice`]);
  });

  it("a generator copy that drops owns is reported on every widget row", () => {
    const widgets = universe.filter(u => u.binding?.kind === "widget");
    expect(widgets.length).toBeGreaterThan(0);
    const problems = planted(files => {
      for (const rows of Object.values(files)) for (const r of rows) delete ((r as Row).binding as Row).owns;
    });
    expect(problems).toEqual(widgets.map(u => `widget row without owns: ${u.entry}.json ${u.control}`));
  });
});

// I5 checks each path against the inspector and exercises projection, save and inverse read-back.
// A successful round trip cannot prove an addition the reader never uses.
const X64_FORMS = (r: MapRow): string[] => {
  const factor = Object.hasOwn(r, "factor");
  const companions = Object.hasOwn(r, "companions");
  const pathless = r.kind === "look" && r.binding?.path === "";
  if (!factor && !companions && !pathless) return [];
  if (r.kind !== "look") return [`${r.control}: factor and companions require a look row`];

  const problems: string[] = [];
  if (factor && (!Number.isFinite(r.factor) || r.factor === 0)) problems.push(`${r.control}: factor must be finite and nonzero`);
  if (companions && typeOf(r.companions) !== "object") problems.push(`${r.control}: companions must be an object`);
  if (!isStrings(r.look)) problems.push(`${r.control}: look must contain only keys`);
  if (!isRecordOf(r.options, v => typeOf(v) === "object")) problems.push(`${r.control}: options must map to look values`);
  if (problems.length) return problems;

  const strict = i5.strictProblems(r);
  for (const { check, detail } of strict) {
    const paths = pathless && r.binding.owns?.length && check === "write-through" ? "owns paths with no binding path: " : "";
    problems.push(`${r.control}: ${paths}${check}: ${detail}`);
  }

  // Only direct values can be scaled. Explicit options already use look units.
  const direct = r.look_kind !== "preset" && r.look.length > 0;
  if (factor && !direct) problems.push(`${r.control}: factor requires a direct value`);
  if (companions && !strict.length) {
    // An option can override a companion, but the constants must contribute to at least one write.
    const primary = Object.values(r.options).map(values => Object.keys(values));
    if (direct) primary.push([...r.look]);
    const targets = companionTargets(r);
    const contributes = primary.some(keys => {
      const written = new Set(keys.map(k => rowLookKey(r, k)));
      return written.size > 0 && targets.some(t => t.role !== r.role || !written.has(t.key));
    });
    if (!contributes) problems.push(`${r.control}: companions add no destination to any primary value`);
  }
  return problems;
};

describe("X64 forms wait for their reader", () => {
  it("no look row carries factor, companions, or owns paths with no binding path", () => {
    expect(MAP_ROWS.filter(r => r.kind === "look").flatMap(X64_FORMS)).toEqual([]);
  });
  it("planted: a row with each form is reported", () => {
    const row = { ...MAP_ROWS.find(r => r.control === "part-car/style/answer-height")!, factor: 1000, companions: { "size.min_height": 0 } } as MapRow;
    const owns = { ...row, binding: { ...row.binding, path: "", owns: ["design_overrides.x"] } } as MapRow;
    expect(X64_FORMS(row)).toHaveLength(2);
    expect(X64_FORMS(owns)).toEqual(expect.arrayContaining([expect.stringContaining("owns paths with no binding path")]));
  });
});

describe("X64 mapping rows", () => {
  const timed: MapRow = {
    ...MAP_ROWS.find(r => r.control === "part-headline/animation/count-up-time")!,
    kind: "look", look_kind: "motion", look: ["motion.count.duration_ms"], why: "",
    factor: 1000, companions: { "motion.count.from": 0 },
  };
  const check = (row: unknown) => checkFiles([timed], { [timed.entry]: [row] });

  it("accepts owned and per-option paths, factors and local or qualified companions through strict I5", () => {
    const border = MAP_ROWS.find(r => r.control === "part-choice/style/border")!;
    const valueMap = border.binding.valueMap.map(e => ({ ...e, path: e.path ?? border.binding.path }));
    const byOption = { ...border, binding: { ...border.binding, path: "", valueMap }, companions: { "answer_text:box.pad.top": 0 } };
    const { companions, ...scaled } = timed;
    for (const row of [scaled, timed, byOption]) {
      expect(i5.strictProblems(row)).toEqual([]);
      expect(checkFiles([row], { [row.entry]: [row] })).toEqual([]);
      expect(X64_FORMS(row)).toEqual([]);
    }
  });

  it("optional fields cannot replace a required field or change its type", () => {
    const { why, ...missing } = timed;
    expect(check(missing)).toEqual([expect.stringContaining("fields not the 11 of mapping_row")]);
    expect(check({ ...timed, desktop: 1 })).toEqual([expect.stringContaining("field desktop not boolean")]);
    expect(check({ ...timed, binding: { ...timed.binding, owns: [1] } })).toEqual([expect.stringContaining("binding.owns not string[]")]);
  });

  it("rejects malformed optional fields, unknown fields and shape metadata", () => {
    for (const role_by_node of [null, [], {}, { heading: "unknown" }, { heading: 1 }]) {
      expect(check({ ...timed, role_by_node })).toEqual([expect.stringContaining("role_by_node must name a known role")]);
    }
    const plain = MAP_ROWS.find(r => r.control === "part-text/style/size")!, refused = "draws must name look keys";
    const said = (row: object) => checkFiles([plain], { [plain.entry]: [row] }).filter(p => p.includes(refused)).length;
    expect(said(plain)).toBe(0);
    for (const draws of [null, [], ["text.size", 1], ["no.such_key"], ["size.row_width"]]) expect(said({ ...plain, draws }), String(draws)).toBe(1);
    expect(check({ ...timed, draws: ["motion.enter.delay"] })).toEqual([expect.stringContaining(refused)]);
    expect(check({ ...timed, kind: "behaviour" })).toEqual([expect.stringContaining("require a look row")]);
    for (const factor of ["1000", null, 0, Infinity, NaN]) {
      expect(check({ ...timed, factor })).toEqual([expect.stringContaining("factor must be finite and nonzero")]);
    }
    expect(check({ ...timed, factor: 1 })).toContainEqual(expect.stringContaining("write-through:"));
    for (const companions of [null, []]) {
      expect(check({ ...timed, companions })).toEqual([expect.stringContaining("companions must be an object")]);
    }
    for (const companions of [{ "motion.count.from": "0" }, { ...timed.companions, "unknown:motion.count.from": 0 }]) {
      expect(check({ ...timed, companions })).toContainEqual(expect.stringContaining("options-valid: companion "));
    }
    for (const key of ["factor?", "companions?", "binding_paths_v2", "extra"]) {
      expect(check({ ...timed, [key]: true })).toEqual([expect.stringContaining("fields not the 11 of mapping_row")]);
    }
    expect(check({ ...timed, binding: { ...timed.binding, factor: 1000 } })).toEqual([expect.stringContaining("binding field not in mapping_row")]);
  });

  it("a supported path cannot cover for an owned or option path belonging to another control", () => {
    const path = "props.dyn.count_up.from";
    const binding = timed.binding;
    for (const bad of [
      { ...binding, owns: [...binding.owns!, path] },
      { ...binding, valueMap: [{ option: "One", stored: 1, path }] },
    ]) {
      expect(check({ ...timed, binding: bad })).toEqual([expect.stringContaining(path)]);
    }
    const { factor, companions, ...bare } = timed;
    expect(check({ ...bare, binding: { ...binding, owns: [] } })).toEqual([expect.stringContaining("no primary, owned or option path")]);
  });
});
