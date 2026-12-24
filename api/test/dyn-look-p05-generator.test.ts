// P05 W17 (PLAN-P05 §2.4, §3.2, §5.1): the map generator, the family spec format and the four counts. Written from the
// plan before the build; expectations come from the plan and from the old controls' own drawings, never from map files.
//
// The generator runs as a command in a scratch copy of src/ and scripts/ (never in this checkout), with a specs folder
// that holds only the carry spec and this file's own specs. What the plan leaves open is fixed here:
//   spec.ts      validateFamilySpec(specs: FamilySpec[]) → string[], one line per fault naming the control; [] = clean
//                rowHash(row: MapRow) → string, the content hash of a generated row
//   landed.json  { "<control>": { "hash": rowHash(row), "run": "<run id>" } }
//   generate.ts  a refused spec: exit 1, the control named, no file written
//   P05_STATE, P05_CLASSIFICATION  the state folder and the classification file (neither is in this repo)
//   score.ts     prints the four counts as name=value
//
// The `with` forms are compared by drawing: the part with its old fields, then the part with the generated row's look
// values in place of the control's own field (the second field stays, as after a press). A form the generator ignores
// draws something else. Needs Chromium; without it those cases skip, as in the other look tests.
//
// REQUESTS.csv line 1584: look/project.ts withTargets reads `with`, so its drawn cases run, and such a rule is mapped like any
// other: with a passing proof, never without.
import { spawnSync } from "node:child_process";
import { constants, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import ownSaves from "../scripts/dyn-look/map-gen/own-saves.json";
import { mapUniverse } from "../scripts/dyn-look/map-list";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { popupLookCss, type PopupPart } from "../src/public/leadgen/dynamic/r6-p09/model";
import { assertBindingFields, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { mergedLooks, planLookSave } from "../src/public/leadgen/look/save";
import { shownField } from "../src/public/leadgen/look/write-through";
import { LOOK_ROLES, type Looks } from "../src/public/leadgen/look/shape";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { teardown } from "./helpers/dyn-look-check7-pages";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
type Rule = Obj & { match: { control: string; binding_path?: string } };
const API = fileURLToPath(new URL("..", import.meta.url));
const GEN = "scripts/dyn-look/map-gen", MAP = "src/public/leadgen/look/map";
const CARRY = "p05-carry.json";
const TIMEOUT = 300_000;

const re = (control: string) => `^${control.replace(/[/]/g, "\\/")}$`;
const spec = (...rules: Rule[]) => ({ plan: "P05", family: "ta1", version: 1, rules });

// ---- the rules under test: real controls, today's look keys ----------------------------------------------------------
const CORNERS = "part-dropdown/style/corners", CARD = "part-choice/style/answer-height", FILL = "part-dropdown/style/box-fill", STRENGTH = "part-text/style/box-strength",
  COLOUR = "part-text/style/box-colour", SLIDE = "part-story/animation/slide-change-takes", COUNT = "part-text/animation/count-up-when-shown";
const corners = (more: Obj = {}): Rule => ({
  match: { control: re(CORNERS), binding_path: "design_overrides.corners" }, role: "input", look_kind: "preset", look: ["box.corners.all"],
  options: { sharp: { "box.corners.all": 0 }, rounded: { "box.corners.all": 8 }, pill: { "box.corners.all": 20 } }, desktop: false, ...more,
});
/** Rounded draws 8 px, and 16 px once the box has a fill; Square and Pill keep their size. */
const cornersWithFill = corners({ with: { path: "props.dyn.field_appearance.box_fill", any: { "input:box.corners.all": 16 }, for_options: ["rounded"] } });
/** A fill also hides the border, and rounds a box that has no corners of its own to 16 px. */
const fill: Rule = {
  match: { control: re(FILL), binding_path: "props.dyn.field_appearance.box_fill" }, role: "input", look_kind: "value", look: ["box.fill.colour"],
  with: { path: "design_overrides.corners", values: { rounded: { "input:box.corners.all": 16 } }, absent: { "input:box.corners.all": 16 } },
  companions: { "input:box.border.colour": "#FFFFFF00" }, desktop: false,
};
const strength: Rule = {
  match: { control: re(STRENGTH), binding_path: "props.dyn.text_look.box_strength" }, role: "body_text", look_kind: "preset", look: ["box.fill.colour"],
  options: { solid: { "box.fill.colour": "$with" } }, with: { path: "props.dyn.text_look.box_colour", any: {} }, desktop: false,
};
const slide: Rule = {
  match: { control: re(SLIDE) }, role: "picture", look_kind: "motion", look: ["motion.in.duration_ms"], factor: 1000,
  item_path: "props.dyn.$row.transition_s", rows: ["show_as", "story_settings"], scope: "part",
  old_writes: { "0.5": { "props.dyn.show_as.transition_s": 0.5 } }, desktop: false,
};
const count: Rule = {
  match: { control: re(COUNT), binding_path: "props.dyn.count_up.seconds" }, role: "body_text", look_kind: "motion", look: ["motion.count.duration_ms"],
  factor: 1000, old_writes: { "1.5": { "props.dyn.count_up": { seconds: 1.5 } } }, desktop: false,
};

/** `with` as a list (REQUESTS line 1717): the corners as above, and a clear border as long as the box has no border colour of its own. */
const fillList: Rule = { ...fill, companions: undefined, with: [fill.with, { path: "design_overrides.border_color", absent: { "input:box.border.colour": "#FFFFFF00" } }] };
/** `with.sum` (line 1694): a pop-up stands at its nudge minus its pull up. Each control's rule states the same total. */
const POPUP = "part-popup/style/more-placement", PULL = `${POPUP}/pull-up-over-the-part-above`, NUDGE = `${POPUP}/fine-tune-position-up-to-48-px-each-way`;
const pull = (more: Obj = {}): Rule => ({
  match: { control: re(PULL), binding_path: "dyn.popup_part.pull_up" }, role: "popup", look_kind: "preset", look: ["place.offset_y"],
  options: { sm: { "place.offset_y": -8 }, md: { "place.offset_y": -16 }, lg: { "place.offset_y": -32 } },
  with: { path: "dyn.popup_part.nudge.y", any: { "popup:place.offset_y": "$with" }, sum: true }, desktop: false, ...more,
});
const nudge: Rule = {
  match: { control: re(NUDGE), binding_path: "dyn.popup_part" }, role: "popup", look_kind: "value", look: ["place.offset_x", "place.offset_y"],
  fields: [{ path: "dyn.popup_part.nudge.x", role: "popup", key: "place.offset_x" }, { path: "dyn.popup_part.nudge.y", role: "popup", key: "place.offset_y" }],
  with: { path: "dyn.popup_part.pull_up", sum: true,
    values: { sm: { "popup:place.offset_y": -8 }, md: { "popup:place.offset_y": -16 }, lg: { "popup:place.offset_y": -32 } } },
  old_writes: { "0,4": { "dyn.popup_part.nudge": { x: 0, y: 4 } } }, desktop: false,
};

/** An empty `fields` list (the P05 desk): the control's own value draws nothing, every value comes from `with`. */
const THICKNESS = "part-defaults/buttons/exact-sizes/border-thickness", WIDTH = "box.border.width";
const onlyWith: Rule = {
  match: { control: re(THICKNESS) }, role: "answer_card", look_kind: "value", look: [WIDTH], fields: [],
  with: [{ path: ["dyn.shape.border"], absent: { [`answer_card:${WIDTH}`]: "same", [`input:${WIDTH}`]: "same" } }], desktop: false,
};

/** A form of the plan, not an old drawing: the answer card's height control also sets the weight of the answer text. */
const twoRoles = (more: Obj = {}): Rule => ({
  match: { control: re(CARD), binding_path: "design_overrides.size.height" }, role: "answer_card", look_kind: "preset", look: ["size.min_height"],
  options: { small: { "size.min_height": 52, "answer_text:text.weight": 300 }, medium: { "size.min_height": 68, "answer_text:text.weight": 500 },
    large: { "size.min_height": 96, "answer_text:text.weight": 900 }, ...more }, desktop: false,
});

async function specModule(): Promise<{ validateFamilySpec(specs: unknown[]): readonly string[]; rowHash(row: MapRow): string;
  compile(rule: unknown, control: unknown, base: unknown): { row: MapRow } }> {
  const file = join(API, GEN, "spec.ts");
  if (!existsSync(file)) throw new Error(`W17 is not built: ${GEN}/spec.ts is missing`);
  return import(/* @vite-ignore */ file);
}
const faults = async (...specs: unknown[]) => (await specModule()).validateFamilySpec(specs);
/** Refused, and the fault names the control. */
async function refused(control: string, ...specs: unknown[]) {
  const found = await faults(...specs);
  expect(found.length, `no fault for ${control}`).toBeGreaterThan(0);
  expect(found.join("\n")).toContain(control);
  return found.join("\n");
}

describe("validateFamilySpec refuses a spec that cannot be right (§3.2)", () => {
  it("accepts the published format: options, with, companions, factor, item_path with rows, old_writes", async () => {
    expect(await faults(spec(cornersWithFill, fill, strength, slide, count))).toEqual([]);
  });

  it("B244: tests every value against the look check; letter spacing \"normal\" is refused, 0 is accepted", async () => {
    const tiles = (spacing: unknown) => spec({
      match: { control: re("part-highlight/style/tile-labels") }, role: "helper_text", look_kind: "preset", look: ["text.case", "text.letter_spacing"],
      options: { normal: { "text.case": "none", "text.letter_spacing": spacing }, caps_spaced: { "text.case": "upper", "text.letter_spacing": "0.1em" } },
      old_writes: { normal: { "props.dyn.highlight_style.tile_labels": "normal" }, caps_spaced: { "props.dyn.highlight_style.tile_labels": "caps_spaced" } },
      desktop: false,
    });
    expect(await faults(tiles(0))).toEqual([]);
    await refused("part-highlight/style/tile-labels", tiles("normal"));
  });

  it.each<[string, Rule]>([
    ["options", corners({ options: { sharp: { "box.corners.all": "round" } } })],
    ["options_by_entry", corners({ options_by_entry: { "part-dropdown": { sharp: { "box.corners.all": "round" } } } })],
    ["companions", { ...fill, companions: { "input:box.border.colour": 7 } }],
    ["with.values", { ...fill, with: { ...fill.with, values: { rounded: { "input:box.corners.all": "round" } } } }],
    ["with.absent", { ...fill, with: { ...fill.with, absent: { "input:box.corners.all": "round" } } }],
    ["with.any", corners({ with: { ...cornersWithFill.with, any: { "input:box.corners.all": "round" } } })],
    ["fields", corners({ fields: [{ path: "design_overrides.corners", role: "input", key: "box.corners.all", options: { sharp: "round" } }] })],
  ])("a value the look check refuses inside %s is a fault", async (_where, rule) => {
    await refused(rule.match.control === fill.match.control ? FILL : CORNERS, spec(rule));
  });

  it("row 1569: look_kind must match the key family, with or without fields", async () => {
    const tick = "part-picture-answers/style/tick-on-the-picked-tile";
    const state: Rule = { match: { control: re(tick) }, role: "answer_card", look_kind: "state", look: ["state.picked.tick"],
      options: { true: { "state.picked.tick": "show" }, false: { "state.picked.tick": "hide" } }, desktop: false };
    expect(await faults(spec(state, count))).toEqual([]);
    await refused(COUNT, spec({ ...count, look_kind: "state" }));
    await refused(COUNT, spec({ ...count, look_kind: "value" }));
    await refused(tick, spec({ ...state, look_kind: "preset" }));
    await refused(CORNERS, spec(corners({ look_kind: "motion" })));
    const field = { path: "props.dyn.count_up", role: "body_text", key: "motion.count.duration_ms" };
    await refused(COUNT, spec({ ...count, look_kind: "state", fields: [field] }));
  });

  it("line 1585: only the rule's own look keys decide its kind; a companion or an extra option key may be of another family", async () => {
    const tick = "part-picture-answers/style/tick-on-the-picked-tile";
    const state: Rule = { match: { control: re(tick) }, role: "answer_card", look_kind: "state", look: ["state.picked.tick"],
      options: { true: { "state.picked.tick": "show" }, false: { "state.picked.tick": "hide" } }, desktop: false };
    expect(await faults(spec({ ...state, companions: { "answer_text:text.weight": 700 } }))).toEqual([]);
    expect(await faults(spec({ ...state, options: { true: { "state.picked.tick": "show", "answer_text:text.weight": 700 },
      false: { "state.picked.tick": "hide", "answer_text:text.weight": 400 } } }))).toEqual([]);
  });

  it("an option that names another role is accepted only when every option states every destination", async () => {
    expect(await faults(spec(twoRoles()))).toEqual([]);
    await refused(CARD, spec(twoRoles({ medium: { "size.min_height": 68 } })));
    await refused(CARD, spec(twoRoles({ medium: { "answer_text:text.weight": 500 } })));
  });

  it("the option key \"null\" is refused, and the fault says to leave the option out", async () => {
    const found = await refused(COUNT, spec({ ...count, options: { null: { "motion.count.duration_ms": 0 } } }));
    expect(found).toMatch(/null/);
    expect(found).toMatch(/leave .*out/i);
  });

  it("\"same\" is accepted in companions and in with", async () => {
    expect(await faults(spec({ ...fill, companions: { "input:box.border.colour": "same" },
      with: { ...fill.with, values: { rounded: { "input:box.border.colour": "same" } } } }))).toEqual([]);
  });

  it("`with` as a list and `with.sum` are accepted", async () => {
    expect(await faults(spec(fillList, pull(), nudge))).toEqual([]);
  });

  it.each<[string, Rule, string]>([
    ["a list whose second entry holds a value the look check refuses", { ...fillList, with: [fill.with, { path: "design_overrides.border_color", absent: { "input:box.border.colour": 7 } }] }, FILL],
    ["a list in which two entries can write one key", { ...fillList, with: [fill.with, { path: "design_overrides.border_color", any: { "input:box.corners.all": 20 } }] }, FILL],
    ["the same, with the role left out of one of them", { ...fillList, with: [fill.with, { path: "design_overrides.border_color", any: { "box.corners.all": 20 } }] }, FILL],
    ["sum on a key that takes no number", { ...fill, companions: undefined, with: { path: "design_overrides.border_color", any: { "input:box.fill.colour": "$with" }, sum: true } }, FILL],
    ["sum on a word, for a key that takes a number", pull({ with: { path: "dyn.popup_part.nudge.y", any: { "popup:place.offset_y": "big" }, sum: true } }), PULL],
  ])("refused: %s", async (_name, rule, control) => {
    await refused(control, spec(rule));
  });

  // S0's answer in REQUESTS.csv file line 1854 (amends §3.2), for the shared corners that leave a button with its own alone.
  const FILLED = "props.dyn.field_appearance.box_fill", BORDERED = "design_overrides.border_color", KEY = "input:box.corners.all";
  const twice = (a: Obj, b: Obj) => corners({ with: [{ path: FILLED, any: { [KEY]: 16 }, ...a }, { path: BORDERED, any: { [KEY]: 24 }, ...b }] });
  const NONE = { path: [FILLED, BORDERED], absent: { [KEY]: 16 }, for_options: ["rounded"] };
  /** As a specs file holds it: without the forms left out here. */
  const asFile = (rule: Rule) => JSON.parse(JSON.stringify(rule)) as Rule;
  /** The options stand in `fields` only. */
  const inFields = (name: string) => corners({ options: undefined, with: { ...NONE, absent: { "input:box.border.width": 2 }, for_options: [name] },
    fields: [{ path: "design_overrides.corners", role: "input", key: "box.corners.all", options: { sharp: 0, rounded: 8, pill: 20 } }] });
  it.each<[string, Rule]>([
    ["a list of paths with absent", corners({ with: NONE })],
    ["a list of paths with absent, in a list of entries, one per option", corners({ with: [NONE, { ...NONE, absent: { [KEY]: 24 }, for_options: ["pill"] }] })],
    ["two entries for one key, each for other options", twice({ for_options: ["rounded"] }, { for_options: ["pill", "sharp"] })],
    ["for_options with an option that stands in fields", inFields("rounded")],
  ])("line 1854: accepted: %s", async (_name, rule) => {
    expect(await faults(spec(asFile(rule)))).toEqual([]);
  });
  it.each<[string, Rule]>([
    ["an empty list of paths", corners({ with: { ...NONE, path: [] } })],
    ["a list of paths without absent", corners({ with: { path: NONE.path, for_options: ["rounded"] } })],
    ["a list of paths with any", corners({ with: { ...NONE, absent: undefined, any: { [KEY]: 16 } } })],
    ["a list of paths with absent and any", corners({ with: { ...NONE, any: { "input:box.border.width": 2 } } })],
    ["a list of paths with absent and values", corners({ with: { ...NONE, values: { accent: { "input:box.border.width": 2 } } } })],
    ["a list of paths with absent and sum", corners({ with: { ...NONE, sum: true } })],
    ["two entries for one key and the same option", twice({ for_options: ["rounded"] }, { for_options: ["rounded"] })],
    ["two entries for one key that share one of their options", twice({ for_options: ["rounded", "pill"] }, { for_options: ["pill", "sharp"] })],
    ["two entries for one key, one of them for every option", twice({ for_options: ["rounded"] }, {})],
    ["the same, the other way round", twice({}, { for_options: ["rounded"] })],
    ["for_options with an option that stands nowhere", inFields("oval")],
  ])("line 1854: refused: %s", async (_name, rule) => {
    await refused(CORNERS, spec(asFile(rule)));
  });

  it("an empty `fields` list is accepted beside `with`, where every value comes from", async () => {
    expect(await faults(spec(onlyWith))).toEqual([]);
  });
  it("an empty `fields` list without `with` is refused", async () => {
    const { with: _with, ...bare } = onlyWith;
    expect(await refused(THICKNESS, spec(bare as Rule))).toContain("binding.fields: expected a non-empty array");
  });

  it("two rules on one control are refused, in one file and across files", async () => {
    await refused(CORNERS, spec(corners(), corners()));
    await refused(CORNERS, spec(corners()), { ...spec({ ...corners(), match: { control: "^part-dropdown\\/style\\/corn" } }), plan: "P02" });
  });

  it("a rule that matches no control is refused, and so is a file without a version", async () => {
    await refused("part-dropdown/style/no-such", spec(corners({ match: { control: "^part-dropdown/style/no-such$" } })));
    const { version: _version, ...unversioned } = spec(corners());
    expect((await faults(unversioned)).join("\n")).toMatch(/version/);
  });

  it("a widget row and an unbound row need old_writes", async () => {
    const { old_writes: _writes, ...bare } = count;
    expect(await refused(COUNT, spec(bare as Rule))).toMatch(/old_writes/);
    const unbound = "part-multi-select/style/picked-answer-looks";
    expect(mapUniverse().find(u => u.control === unbound)!.binding, "the control has no binding in the code").toBeNull();
    const rule: Rule = { match: { control: re(unbound) }, role: "answer_card", look_kind: "state", look: ["state.picked.marker"],
      options: { outline: { "state.picked.marker": "outline" } }, desktop: false };
    expect(await refused(unbound, spec(rule))).toMatch(/old_writes/);
    expect(await faults(spec({ ...rule, old_writes: { outline: { "props.selected_marker": "outline" } } }))).toEqual([]);
  });

  it("binding_path matches an owned path or a path below it, and nothing outside", async () => {
    const at = (binding_path: string) => spec({ ...count, match: { control: re(COUNT), binding_path } });
    expect(await faults(at("props.dyn.count_up"))).toEqual([]);
    expect(await faults(at("props.dyn.count_up.seconds"))).toEqual([]);
    for (const outside of ["props.dyn.motion", "props.dyn", "props.dyn.count_up_from"]) await refused(COUNT, at(outside));
  });
});

// ---- the generator as a command, in a scratch copy ---------------------------------------------------------------------
let root = "", state = "", classification = "";
const at = (...p: string[]) => join(root, ...p);
const read = (file: string) => readFileSync(at(file), "utf8");
const mapFiles = () => readdirSync(at(MAP)).filter(f => f.endsWith(".json") && !f.startsWith("_")).sort();
const rowsIn = (files = mapFiles()) => files.flatMap(f => JSON.parse(read(`${MAP}/${f}`)) as MapRow[]);
const rowOf = (control: string) => rowsIn().find(r => r.control === control)!;
let clean: Record<string, string> = {};

function run(script: string, ...flags: string[]) {
  const r = spawnSync(process.execPath, [join(API, "node_modules/tsx/dist/cli.mjs"), `${GEN}/${script}.ts`, ...flags],
    { cwd: root, encoding: "utf8", env: { ...process.env, P05_STATE: state, P05_CLASSIFICATION: classification } });
  return { code: r.status, out: r.stdout + r.stderr };
}
function ok(script: string, ...flags: string[]) {
  const r = run(script, ...flags);
  expect(r.code, `${script}.ts ${flags.join(" ")}\n${r.out}`).toBe(0);
  return r.out;
}
const land = (rows: Record<string, string>) => writeFileSync(at(GEN, "landed.json"),
  JSON.stringify(Object.fromEntries(Object.entries(rows).map(([control, hash]) => [control, { hash, run: "ta1" }])), null, 2) + "\n");
const family = (...rules: Rule[]) => writeFileSync(at(GEN, "families", "p99-ta1.json"), JSON.stringify(spec(...rules)));
/** The candidate rows of these rules, by control. */
function candidates(...rules: Rule[]) {
  family(...rules);
  ok("generate", "--candidates");
  return rowOf;
}

beforeAll(() => {
  if (!existsSync(join(API, GEN, "generate.ts"))) return;
  root = mkdtempSync(join(tmpdir(), "p05-generator-"));
  state = at("state");
  mkdirSync(state);
  for (const dir of ["src", "scripts"]) cpSync(join(API, dir), at(dir), { recursive: true, mode: constants.COPYFILE_FICLONE });
  for (const file of ["package.json", "tsconfig.json"]) cpSync(join(API, file), at(file));
  symlinkSync(join(API, "node_modules"), at("node_modules"));
  // Only the carry spec, and nothing proven: later families and landings cannot change these cases.
  for (const f of readdirSync(at(GEN, "families"))) if (f !== CARRY) rmSync(at(GEN, "families", f));
  classification = at("classification.json");
  // The shape of behaviour-classification-2026-12-22.json, over this copy's own behaviour rows.
  const behaviour = rowsIn().filter(r => r.kind === "behaviour");
  writeFileSync(classification, JSON.stringify({ meta: {}, rows: behaviour.map(r => ({ control: r.control, entry: r.entry,
    verdict: r.control === GUARDED || PENDING.includes(r.control) ? "MISFILED-LOOK" : "TRUE-BEHAVIOUR" })) }));
  land({});
  ok("generate");
  for (const f of [...mapFiles().map(f => `${MAP}/${f}`), `${GEN}/families/${CARRY}`]) clean[f] = read(f);
}, TIMEOUT);
beforeEach(() => {
  if (!root) return;
  for (const [f, text] of Object.entries(clean)) writeFileSync(at(f), text);
  rmSync(at(GEN, "families", "p99-ta1.json"), { force: true });
  land({});
});
afterAll(async () => {
  if (root) rmSync(root, { recursive: true, force: true });
  await teardown();
});
const built = () => { if (!root) throw new Error(`W17 is not built: ${GEN}/generate.ts is missing`); };

/** A behaviour row of a guarded file (§5.1 W18 names it), and two others the classification calls a look. */
const GUARDED = "part-choice/style/circle-side";
const PENDING = ["part-headline/animation/count-up-when-shown", "part-choice/style/side-picture-width"];

describe("generate.ts is the one writer of the map files (§2.4)", () => {
  beforeEach(built);

  it("--check passes on its own output, and a hand edit to a map file fails it and is named", () => {
    ok("generate", "--check");
    const file = `${MAP}/part-dropdown.json`;
    const edited = clean[file]!.replace(/("owner":\s*)"S2"/, '$1"S3"');
    expect(edited, "the edit changes the file").not.toBe(clean[file]);
    writeFileSync(at(file), edited);
    const r = run("generate", "--check");
    expect(r.code).toBe(1);
    expect(r.out).toContain("part-dropdown");
    expect(read(file), "--check writes nothing").toBe(edited);
  }, TIMEOUT);

  it("every universe control keeps exactly one row", () => {
    family(corners());
    ok("generate");
    expect(rowsIn().map(r => r.control).sort()).toEqual(mapUniverse().map(u => u.control).sort());
  }, TIMEOUT);

  it("a refused spec stops the run: exit 1, the control named, no file written", () => {
    family(corners(), corners());
    for (const flags of [["--candidates"], []]) {
      const r = run("generate", ...flags);
      expect(r.code).toBe(1);
      expect(r.out).toContain(CORNERS);
      for (const [f, text] of Object.entries(clean)) expect(read(f), f).toBe(text);
    }
  }, TIMEOUT);

  it("a new candidate is mapped only with a passing hash for that exact row", async () => {
    const { rowHash } = await specModule();
    const row = candidates(corners())(CORNERS);
    expect(row).toMatchObject({ kind: "look", role: "input", look_kind: "preset", look: ["box.corners.all"] });
    ok("generate");
    expect(rowOf(CORNERS).kind, "no proof run").toBe("");
    land({ [CORNERS]: rowHash({ ...row, options: { ...row.options, sharp: { "box.corners.all": 4 } } }) });
    ok("generate");
    expect(rowOf(CORNERS).kind, "the proof is of another version of the row").toBe("");
    land({ [CORNERS]: rowHash(row) });
    ok("generate");
    expect(rowOf(CORNERS)).toEqual(row);
    ok("generate", "--check");
  }, TIMEOUT);

  it("a rule with `with` is mapped by a passing proof only; a row that is mapped already stays as it is until then", async () => {
    const { rowHash } = await specModule();
    const mapped = rowOf(THICKNESS);
    expect(mapped.kind, "mapped before the rule (PLAN-P05 §2.4: a mapped row is never un-mapped)").toBe("look");
    family(cornersWithFill, slide, fillList, pull(), onlyWith);
    ok("generate");
    for (const control of [CORNERS, FILL, PULL]) {
      expect(rowOf(control), control).toMatchObject({ kind: "", look: [], options: {} });
      expect(rowOf(control).why.trim(), "says why it is not mapped").not.toBe("");
    }
    expect(rowOf(THICKNESS)).toEqual(mapped);
    ok("generate", "--candidates");
    const row = rowOf(CORNERS);
    expect(row).toMatchObject({ kind: "look", with: [cornersWithFill.with] });
    expect(rowOf(SLIDE).kind, "a rule beside it").toBe("look");
    expect(rowOf(PULL).kind, "its total can leave the key's range: still listed").toBe("");
    land({ [CORNERS]: rowHash(row) });
    ok("generate");
    expect(rowOf(CORNERS)).toEqual(row);
    expect(rowOf(FILL).kind, "no proof").toBe("");
  }, TIMEOUT);

  it("--report names a sum that can leave the key's range, with the total", () => {
    family(pull());
    ok("generate", "--candidates");
    // Nudge goes from -48 to 48 and "lg" pulls up 32, so the lowest total is -80; place.offset_y takes -48 to 48.
    expect(ok("generate", "--report").split("\n").filter(l => l.includes(PULL) && /-80\b/.test(l))).not.toEqual([]);
  }, TIMEOUT);

  it("an option the matched control does not have is left out of its row, and --report names it", () => {
    const row = candidates(twoRoles({ huge: { "size.min_height": 120, "answer_text:text.weight": 100 } }))(CARD);
    expect(row.kind).toBe("look");
    expect(JSON.stringify(row)).not.toContain("huge");
    const line = ok("generate", "--report").split("\n").filter(l => l.includes(CARD) && l.includes("huge"));
    expect(line).toHaveLength(1);
  }, TIMEOUT);

  it("a carried row without a passing hash stays mapped, and --report names it", () => {
    const carried = rowsIn().filter(r => r.kind === "look");
    expect(carried.length).toBeGreaterThan(300);
    ok("generate");
    expect(rowsIn().filter(r => r.kind === "look")).toEqual(carried);
    const report = ok("generate", "--report");
    for (const control of ["part-choice/style/corners", "part-dropdown/style/border"]) {
      expect(carried.map(r => r.control)).toContain(control);
      expect(report.split("\n").filter(line => line.includes(control)).join("\n"), control).toMatch(/carried/i);
    }
  }, TIMEOUT);

  it("a guarded behaviour row is refiled only by the run that lands its mapping row", async () => {
    const { rowHash } = await specModule();
    const before = rowOf(GUARDED);
    expect(before.kind).toBe("behaviour");
    const row = candidates({ match: { control: re(GUARDED), binding_path: "props.dyn.choice_look.circle_side" }, role: "answer_tick",
      look_kind: "preset", look: ["place.order"], options: { right: { "place.order": "after" } }, desktop: false })(GUARDED);
    expect(row.kind).toBe("look");
    for (const [f, text] of Object.entries(clean)) writeFileSync(at(f), text);
    const r = run("generate");
    expect(r.code).toBe(1);
    expect(r.out).toContain(GUARDED);
    expect(rowOf(GUARDED), "the row is untouched").toEqual(before);
    land({ [GUARDED]: rowHash(row) });
    ok("generate");
    expect(rowOf(GUARDED)).toEqual(row);
  }, TIMEOUT);

  it("the list of kinds for the whole-funnel look stands beside the map folder, never in it", () => {
    expect(JSON.parse(read("src/public/leadgen/look/funnel-look-roles.json"))).toBeInstanceOf(Array);
    expect(mapFiles()).toEqual([...new Set(mapUniverse().map(u => `${u.entry}.json`))].sort());
  });
});

describe("score.ts: four counts that add up (S0 row 1400)", () => {
  beforeEach(built);
  const counts = (out: string) => Object.fromEntries([...out.matchAll(/\b(p05_\w+)=(\d+)/g)].map(m => [m[1], Number(m[2])]));

  it("counts proven, listed and refiled rows once each, and exits 1 when one row is in none of them", async () => {
    const { rowHash } = await specModule();
    const rows = rowsIn(), look = rows.filter(r => r.kind === "look");
    const refiled = [GUARDED, ...PENDING].length;
    expect(refiled).toBe(rows.filter(r => r.kind === "behaviour" && [GUARDED, ...PENDING].includes(r.control)).length);
    // S0: the eight question-card defaults have a proven save outside the look totals, and so has each control on record in own-saves.json.
    const cards = rows.filter(r => r.kind === "" && r.control.startsWith("part-defaults/cards/")).length, saved = Object.keys(ownSaves).length;
    expect(cards).toBe(8);
    const own = cards + saved;
    const listed = rows.filter(r => r.kind === "").length - own;
    const all = Object.fromEntries(look.map(r => [r.control, rowHash(r)]));
    land(all);
    expect(counts(ok("score"))).toMatchObject({ p05_looks: look.length + listed + refiled, p05_proven: look.length,
      p05_listed: listed, p05_refiled: refiled, p05_own_save: own });
    // A mapped row nothing proves: neither proven, listed nor refiled.
    land({ ...all, [look[0]!.control]: "not-this-row" });
    const r = run("score");
    expect(r.code).toBe(1);
    expect(counts(r.out)).toMatchObject({ p05_looks: look.length + listed + refiled, p05_proven: look.length - 1 });
  }, TIMEOUT);
});

// ---- every accepted `with` form, by drawing ------------------------------------------------------------------------------
let browser: Browser | undefined, page: Page | undefined, html = "";
afterAll(() => browser?.close());

/** What the visitor sees of the element: colour, border, corners, weight and height. A fully clear colour is one colour. */
async function drawn(part: Obj, selector: string) {
  if (!page) {
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    const js = new Map([...Object.values(LG_DYN_PACKS).map(p => [p.file, p.js] as const), [LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS] as const]);
    await page.route("**/*", route => {
      if (/^(fetch|xhr|ping)$/.test(route.request().resourceType())) return; // left open, as in helpers/dyn-look-p05-draw.ts
      const { pathname } = new URL(route.request().url()), script = js.get(pathname.split("/").pop()!);
      return pathname === "/" ? route.fulfill({ contentType: "text/html", body: html })
        : script === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: script });
    });
  }
  html = (await drawFourPlaces(lookFixture({ parts: [part] }), 390)).page;
  await page.goto("https://p05.invalid/", { waitUntil: "load" });
  await page.waitForTimeout(300);
  const found = await page.locator(selector).evaluateAll(els => els.map(el => {
    const css = (globalThis as Obj).getComputedStyle(el) as Record<string, string>;
    return { corners: css.borderTopLeftRadius!, fill: css.backgroundColor!, border: css.borderTopColor!, weight: css.fontWeight!, height: css.minHeight! };
  }));
  expect(found, selector).toHaveLength(1);
  const clear = (c: string) => /, 0\)$/.test(c) ? "clear" : c;
  return { corners: found[0]!.corners, fill: clear(found[0]!.fill), border: clear(found[0]!.border), weight: found[0]!.weight, height: found[0]!.height };
}
const dropdown = (corner?: string, filled = false): Obj => ({ ...makePart("part-dropdown", 1),
  ...(corner && { design_overrides: { corners: corner } }), ...(filled && { props: { dyn: { field_appearance: { box_fill: "surface_wash" } } } }) });
const card: Obj = { ...makePart("part-choice", 1), design_overrides: { size: { height: "large" } } };
const ANSWER = '[data-question-id="q_check7_1"] [data-lg-choice="option_1"]';
const SELECT = 'select[data-question-id="q_check7_1"]', TEXT = '[data-question-id="t1"]';
const text = (solid: boolean): Obj => ({ type: "TextBlock", question_id: "t1", props: { role: "body", text: "Some words",
  dyn: { text_look: { background: "soft_box_theme_colour", box_colour: "accent", ...(solid && { box_strength: "solid" }) } } } });

function looksOf(row: MapRow, node: Obj): Looks {
  const looks = LOOK_ROLES.map(role => [role, effectiveLook(role, { old: { part: { node } }, rows: [row] })] as const);
  return Object.fromEntries(looks.filter(([, values]) => Object.keys(values).length));
}
/** The part after the control was used: its own field gone, the row's look values stored, everything else kept. */
function pressed(row: MapRow, node: Obj, path: string): Obj {
  const next: Obj = { ...structuredClone(node), look: looksOf(row, node) };
  const keys = path.split("."), leaf = keys.pop()!;
  delete keys.reduce((o, k) => o[k], next)[leaf];
  return next;
}

describe("forms that need no new reader (§3.2)", () => {
  it("an option that names another role becomes one field per destination: both are drawn, saved and shown again", async () => {
    built();
    const row = candidates(twoRoles())(CARD);
    const path = "design_overrides.size.height";
    expect(row.binding.fields).toHaveLength(2);
    expect(row.binding.fields).toEqual(expect.arrayContaining([
      { path, role: "answer_card", key: "size.min_height", options: { small: 52, medium: 68, large: 96 } },
      { path, role: "answer_text", key: "text.weight", options: { small: 300, medium: 500, large: 900 } },
    ]));
    assertBindingFields(row);
    const next = pressed(row, card, path);
    expect(next.look).toEqual({ answer_card: { "size.min_height": 96 }, answer_text: { "text.weight": 900 } });
    expect((await drawn(card, ANSWER)).weight, "the old page").not.toBe("900");
    expect(await drawn(next, ANSWER)).toMatchObject({ height: "96px", weight: "900" });
    // The editor shows the stored look as Large again, and saving Small over it leaves nothing of Large behind.
    expect(shownField(row, { type: card.type }, next.look)?.stored).toBe("large");
    const section = { content_json: { components: [next] } };
    const plan = planLookSave({ scope: "part", targetId: "s1", current: { section, nodePath: [0], entry: "part-choice" }, rows: [row],
      control: { id: CARD, value: "small" } } as Parameters<typeof planLookSave>[0]);
    expect(mergedLooks(next.look, plan.looks)).toEqual({ answer_card: { "size.min_height": 52 }, answer_text: { "text.weight": 300 } });
  }, TIMEOUT);

  it("\"same\" in companions: the second destination takes the control's own stored value", async () => {
    built();
    const { with: _with, ...plain } = fill;
    const row = candidates({ ...plain, companions: { "input:box.border.colour": "same" } } as Rule)(FILL);
    assertBindingFields(row);
    const after = await drawn(pressed(row, dropdown(undefined, true), "props.dyn.field_appearance.box_fill"), SELECT);
    expect(after.fill).toBe((await drawn(dropdown(undefined, true), SELECT)).fill);
    expect(after.border).toBe(after.fill);
  }, TIMEOUT);

  // Its first users, the Yes and No buttons, need P02's per-answer key before they can be drawn (PLAN-P02 A2-2).
  it("rows as a list: the rule is applied once per name", () => {
    built();
    const row = candidates(slide)(SLIDE);
    expect(JSON.stringify(row)).not.toContain("$row");
    for (const name of ["show_as", "story_settings"]) {
      expect(looksOf(row, { type: "Story", question_id: "s1", props: { dyn: { [name]: { transition_s: 0.5 } } } }), name)
        .toEqual({ picture: { "motion.in.duration_ms": 500 } });
    }
  }, TIMEOUT);

  // The old drawings themselves, so a held case below can never pass on two pages that both ignore the fields.
  it("the old fields draw what the with rules say", async () => {
    const corner = async (part: Obj) => (await drawn(part, SELECT)).corners;
    expect([await corner(dropdown("rounded")), await corner(dropdown("rounded", true)), await corner(dropdown("pill", true)),
      await corner(dropdown(undefined, true)), await corner(dropdown())]).toEqual(["8px", "16px", "20px", "16px", "12px"]);
    expect((await drawn(text(true), TEXT)).fill).not.toBe((await drawn(text(false), TEXT)).fill);
  }, TIMEOUT);
});

describe("line 1584 · each accepted form of with draws what the old fields drew", () => {
  const cases: [string, Rule, string, Obj, string, string][] = [
    ["any: a second field that is stored with a value the rule does not list", cornersWithFill, CORNERS, dropdown("rounded", true), "design_overrides.corners", SELECT],
    ["for_options: the other options keep their own value", cornersWithFill, CORNERS, dropdown("pill", true), "design_overrides.corners", SELECT],
    ["any does not apply when the second field stores nothing", cornersWithFill, CORNERS, dropdown("rounded"), "design_overrides.corners", SELECT],
    ["absent: a second field that stores nothing", fill, FILL, dropdown(undefined, true), "props.dyn.field_appearance.box_fill", SELECT],
    ["absent does not apply when the second field is stored", fill, FILL, dropdown("pill", true), "props.dyn.field_appearance.box_fill", SELECT],
    ["$with: the second field's own value", strength, STRENGTH, text(true), "props.dyn.text_look.box_strength", TEXT],
  ];
  it.each(cases)("%s", async (_name, rule, control, node, path, selector) => {
    built();
    const row = candidates(rule)(control);
    expect(row.kind).toBe("look");
    expect(await drawn(pressed(row, node, path), selector)).toEqual(await drawn(node, selector));
  }, TIMEOUT);

  it("$with: a second value the look check refuses never reaches the page", () => {
    built();
    const node = text(true);
    node.props.dyn.text_look.box_colour = "not a colour";
    expect(looksOf(candidates(strength)(STRENGTH), node)).toEqual({});
  }, TIMEOUT);

  it("\"same\" inside with: the control's own stored value, on the destination the entry names", async () => {
    built();
    const rule = { ...fill, companions: undefined, with: { path: fill.with.path, values: { rounded: { "input:box.border.colour": "same" } } } };
    const after = async (corner: string) => drawn(pressed(candidates(rule as Rule)(FILL), dropdown(corner, true), "props.dyn.field_appearance.box_fill"), SELECT);
    const rounded = await after("rounded"), pill = await after("pill");
    expect(rounded.border).toBe(rounded.fill);
    expect(pill.border).not.toBe(pill.fill);
  }, TIMEOUT);

  it.each<[string, string | undefined, string | undefined]>([
    ["both entries apply", undefined, undefined], ["only the first applies", "rounded", "accent"], ["only the second applies", "pill", undefined], ["none applies", "pill", "accent"],
  ])("a list: %s", async (_name, corner, border) => {
    built();
    const node = dropdown(corner, true);
    if (border) node.design_overrides = { ...node.design_overrides, border_color: border };
    expect(await drawn(pressed(candidates(fillList)(FILL), node, "props.dyn.field_appearance.box_fill"), SELECT)).toEqual(await drawn(node, SELECT));
  }, TIMEOUT);

  // The expected place is the old pop-up drawing's own (r6-p09/model.ts), never this file's arithmetic.
  const oldPlace = (part: PopupPart) => {
    const at = /translate:(-?\d+)px (-?\d+)px/.exec(popupLookCss("#p", part));
    return { x: Number(at?.[1] ?? 0), y: Number(at?.[2] ?? 0) };
  };
  const newPlace = (rows: MapRow[], part: PopupPart) => {
    const section = { dyn: { popup_part: part } };
    return effectiveLook("popup", { old: { part: { node: section, section } }, rows }) as Obj;
  };

  // The generator lists both rules (their total can leave the key's range, the --report case above), so the reader gets the rows themselves.
  const sumRows = async () => {
    const { compile } = await specModule();
    return ([[NUDGE, nudge], [PULL, pull()]] as const).map(([control, rule]) =>
      compile(rule, mapUniverse().find(u => u.control === control), { kind: "", owner: "" }).row);
  };

  it("sum: a nudge and a pull up give the old total, whichever row comes first; one alone gives its own value", async () => {
    const rows = await sumRows();
    expect(oldPlace({ nudge: { x: 0, y: 4 }, pull_up: "sm" }).y).toBe(-4);
    const parts: PopupPart[] = [{ nudge: { x: 0, y: 4 }, pull_up: "sm" }, { nudge: { x: 6, y: -10 }, pull_up: "lg" }, { nudge: { x: 0, y: 40 }, pull_up: "md" },
      { nudge: { x: 0, y: 4 } }, { pull_up: "sm" }, { nudge: { x: 6, y: 0 }, pull_up: "md" }];
    for (const part of parts) for (const order of [rows, [...rows].reverse()]) {
      expect(newPlace(order, part)["place.offset_y"] ?? 0, `${JSON.stringify(part)} ${order[0]!.control}`).toBe(oldPlace(part).y);
      expect(newPlace(order, part)["place.offset_x"] ?? 0, JSON.stringify(part)).toBe(oldPlace(part).x);
    }
  }, TIMEOUT);

  it("sum: a total outside the key's range gives no look value, and is never cut to fit", async () => {
    const rows = await sumRows();
    const part: PopupPart = { nudge: { x: 0, y: -48 }, pull_up: "lg" };
    expect(oldPlace(part).y).toBe(-80);
    for (const order of [rows, [...rows].reverse()]) expect(newPlace(order, part)).not.toHaveProperty(["place.offset_y"]);
  }, TIMEOUT);
});
