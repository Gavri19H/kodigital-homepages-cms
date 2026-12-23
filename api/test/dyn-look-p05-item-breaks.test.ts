// P05: one planted break per item (PLAN-P05 §5.0 "Planted breaks", INT §24.1). An item closes only when its break was shown
// red and then green on the final build. Each entry names its item and plants ONE fault; the check must be clean without
// the fault and must name the item's row, cell or screen with it.
//
// Two sets. core: runs always; red until the core block builds its target. HELD: needs a row or an element another plan
// brings; the number in the entry is its line in the plan's REQUESTS list. P05_RUN_HELD=1 runs them, and they also run
// one by one: P05_RUN_HELD=1 npx vitest run test/dyn-look-p05-item-breaks.test.ts -t "CAT-12 "
//
// The faults, and the check that must see each one:
//   row    a map row changed here only         → the draws-as-old proof (helpers/dyn-look-p05-asold.ts)
//   unmap  a map row put back to "not mapped"  → dyn-look-i5-parity.test.ts at G2, in a scratch copy
//   cell   one look key no longer drawn        → dyn-look-check7.test.ts for that role, in a scratch copy
//   list   an element kind back on a "not offered" list of the shape
//   press  "Look for the whole funnel" pressed in the real editor: today's press IS the fault (it writes the old store)
//   other  written out below
// Set in the runs of the desk: P05_CLASSIFICATION = behaviour-classification-2026-12-22.json, P05_STATE = the folder with
// the captured saves (oldside-*.json); neither is in this repo.
import { spawnSync } from "node:child_process";
import { constants, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lookHeldControls } from "../src/admin/leadgen/look-panel/model";
import admin from "../src/admin/router";
import { LOOK_ROLES, LOOK_SHAPE } from "../src/public/leadgen/look/index";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { setup, teardown, type Check7Harness } from "./helpers/dyn-look-check7-pages";
import { loadFixture, type Fixture } from "./helpers/dyn-look-p05-fixture-load";
import { ctxCapture, settle } from "./helpers/leadgen-analytics-harness";

type Obj = Record<string, any>;
const HELD = process.env.P05_RUN_HELD !== "1", TIMEOUT = 1_800_000;
/** Held before, green without the work they waited for (review of b3a7df43, REQUESTS line 2535): they run always. */
const LIFTED = new Set(["CRA-097", "CP-E74", "TR-146", "OL-38", "NT-26", "HO-190", "TR-128", "CAT-08", "CAT-28"]);
/** One block for the cases that are still held, and one for the lifted ones, which runs always. */
const blocks = (items: string, what: string, body: (mine: (item: string) => boolean) => void) => {
  describe.skipIf(HELD)(`${items} HELD 1408: ${what}`, () => body(item => !LIFTED.has(item)));
  describe(`${items}: ${what}`, () => body(item => LIFTED.has(item)));
};
const API = join(import.meta.dirname, ".."), HELPER = join(API, "test/helpers/dyn-look-p05-asold.ts"), MAP = "src/public/leadgen/look/map", GEN = "scripts/dyn-look/map-gen";
const rowOf = (control: string): MapRow => {
  const row = MAP_ROWS.find(r => r.control === control);
  if (!row) throw new Error(`no map row ${control}`);
  return row;
};
const isMapped = (r: MapRow) => r.kind === "look" && (r.look.length > 0 || Object.keys(r.options).length > 0 || !!r.binding.fields?.length);
const entries = (table: string) => table.trim().split("\n").map(line => line.trim().split(/ *\| */));

// ---- the scratch copy ----------------------------------------------------------------------------------------------------

let root = "";
const at = (...p: string[]) => join(root, ...p);
function scratch(): string {
  if (root) return root;
  root = mkdtempSync(join(tmpdir(), "p05-breaks-"));
  for (const dir of ["src", "scripts", "test"]) cpSync(join(API, dir), at(dir), { recursive: true, mode: constants.COPYFILE_FICLONE });
  for (const file of readdirSync(API).filter(f => /^(package|tsconfig|vitest).*\.(json|ts)$/.test(f))) cpSync(join(API, file), at(file));
  for (const dir of ["node_modules", "migrations"]) symlinkSync(join(API, dir), at(dir));
  return root;
}
/** `edit` one file of the copy while `run` runs. The edit must change it. */
function edited<T>(file: string, edit: (text: string) => string, run: () => T): T {
  scratch();
  const text = readFileSync(at(file), "utf8"), next = edit(text);
  expect(next === text, `the planted fault changes ${file}`).toBe(false);
  writeFileSync(at(file), next);
  try { return run(); } finally { writeFileSync(at(file), text); }
}
interface Told { title: string; ok: boolean; message: string }
function vitest(file: string, name: string, env: Record<string, string> = {}): Told[] {
  scratch();
  const r = spawnSync(process.execPath, [join(API, "node_modules/vitest/vitest.mjs"), "run", file, "-t", name, "--maxWorkers=1", "--reporter=json"],
    { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, ...env } });
  const json = r.stdout.slice(Math.max(0, r.stdout.indexOf('{"numTotal')));
  if (!json.startsWith("{")) throw new Error(`${file} did not run: ${(r.stdout + r.stderr).slice(-600)}`);
  return (JSON.parse(json) as { testResults: { assertionResults: { title: string; status: string; failureMessages: string[] }[] }[] }).testResults
    .flatMap(f => f.assertionResults).filter(a => a.status === "passed" || a.status === "failed").map(a => ({ title: a.title, ok: a.status === "passed", message: a.failureMessages.join("\n") }));
}
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

// ---- TA2 -----------------------------------------------------------------------------------------------------------------
// R7-238 and R7-452 (W22): planted in dyn-look-p05-binds.test.ts. CRA-108, HO-012, NT-22, OM-02 (W08): dyn-look-p05-moved-in.test.ts.

// row: the draws-as-old proof. ---------------------------------------------------------------------------------------------

interface Result { rows: { control: string; verdict: string; changes: unknown[] }[]; red: string[] }
interface Proof { proveRows(rows: readonly MapRow[]): Promise<Result>; closeProof(): Promise<void> }
const proof = async (): Promise<Proof> => {
  if (!existsSync(HELPER)) throw new Error("the draws-as-old proof is not built: test/helpers/dyn-look-p05-asold.ts");
  return import(HELPER) as Promise<Proof>;
};
afterAll(async () => { if (existsSync(HELPER)) await (await proof()).closeProof(); }, TIMEOUT);

/** The row passes as it is, and is flagged, by name, with the fault in it. */
async function planted(row: MapRow, fault: MapRow) {
  expect(isMapped(row), `${row.control} is a mapped look row`).toBe(true);
  expect(JSON.stringify(fault) === JSON.stringify(row), "the fault changes the row").toBe(false);
  const { proveRows } = await proof(), good = await proveRows([row]), bad = await proveRows([fault]);
  expect([good.rows.map(r => [r.control, r.verdict]), good.red]).toEqual([[[row.control, "proven"]], []]);
  expect(bad.rows.map(r => [r.control, r.verdict])).toEqual([[row.control, "flagged"]]);
  expect(bad.red.some(line => line.startsWith(row.control))).toBe(true);
}
const text = (v: unknown) => JSON.stringify(v);
/** Two options that store different looks, by their place in the row. */
function pair(row: MapRow): [string, string] | undefined {
  const keys = Object.keys(row.options), a = keys[0];
  const b = keys.find(k => text(row.options[k]) !== text(row.options[a!]));
  return a !== undefined && b !== undefined ? [a, b] : undefined;
}
const swapped = (row: MapRow, [a, b]: [string, string]): MapRow => ({ ...row, options: { ...row.options, [a]: row.options[b]!, [b]: row.options[a]! } });

// W06, W07: per map file, one row with two of its options swapped.
const FILES = entries(`
  CAT-01 | part-addon-offer
  CAT-02 | part-address
  CAT-03 | part-amount
  CAT-04 | part-answer-toast
  CAT-06 | part-bars-chart
  CAT-07 | part-beforeafter
  CAT-08 | part-button
  CAT-09 | part-car
  CAT-10 | part-card
  CAT-11 | part-checkout
  CAT-12 | part-choice
  CAT-13 | part-columns
  CAT-14 | part-contact
  CAT-15 | part-create-account
  CAT-16 | part-cycle
  CAT-17 | part-date
  CAT-18 | part-defaults
  CAT-19 | part-divider
  CAT-20 | part-dropdown
  CAT-21 | part-email
  CAT-22 | part-exit-offer
  CAT-23 | part-foldout
  CAT-24 | part-free-text
  CAT-25 | part-get-app
  CAT-26 | part-grid
  CAT-27 | part-group
  CAT-28 | part-headline
  CAT-29 | part-highlight
  CAT-30 | part-iconlist
  CAT-31 | part-in-page-progress
  CAT-32 | part-legal
  CAT-33 | part-line-chart
  CAT-34 | part-loading-steps
  CAT-35 | part-multi-select
  CAT-36 | part-name
  CAT-37 | part-number
  CAT-38 | part-phone
  CAT-39 | part-picture-answers
  CAT-40 | part-picture
  CAT-41 | part-plan-cards
  CAT-42 | part-plan-stages
  CAT-43 | part-popup
  CAT-44 | part-question-group
  CAT-45 | part-rating
  CAT-46 | part-reviews
  CAT-47 | part-ring-loader
  CAT-48 | part-scale
  CAT-49 | part-scratch
  CAT-50 | part-slider
  CAT-51 | part-slides
  CAT-52 | part-sticky
  CAT-53 | part-story
  CAT-54 | part-subheadline
  CAT-55 | part-table
  CAT-56 | part-text
  CAT-57 | part-tick-box
  CAT-58 | part-timer
  CAT-59 | part-trust
  CAT-60 | part-yes-no
  CAT-61 | part-zip
  CAT-62 | screen-settings
  CAT-63 | theme-charts
  CAT-64 | theme-fonts
  CAT-65 | theme-frame
  CAT-66 | theme-header
  CAT-67 | theme-popups
  CAT-68 | theme-progress`);
blocks("W06, W07", "two options of one row of the file swapped → that row is flagged", mine => {
  for (const [item, entry] of (FILES as [string, string][]).filter(f => mine(f[0]))) it(`${item} ${entry}`, async () => {
    const row = MAP_ROWS.find(r => r.entry === entry && isMapped(r) && pair(r));
    if (!row) throw new Error(`${entry} has no mapped row with two different options`);
    await planted(row, swapped(row, pair(row)!));
  }, TIMEOUT);
});

const DEFAULTS = "part-defaults/shapes/";
/** The row with only some of the element kinds it reaches; 0 is its own kind. A row lists them as fields or as companions. */
const reaching = (row: MapRow, keep: (i: number) => boolean): MapRow => row.binding.fields
  ? { ...row, binding: { ...row.binding, fields: row.binding.fields.filter((_, i) => keep(i)) } }
  : { ...row, companions: Object.fromEntries(Object.entries(row.companions ?? {}).filter((_, i) => keep(i + 1))) };
/** The size typed draws one corner of the first element kind instead of all four. */
const oneCorner = (row: MapRow): MapRow => row.binding.fields
  ? { ...row, binding: { ...row.binding, fields: row.binding.fields.map((f, i) => i ? f : { ...f, key: "box.corners.tl" as typeof f.key }) } }
  : { ...row, look: ["box.corners.tl"] as unknown as MapRow["look"] };
describe("W21: the theme's shared corners, borders and steps draw on every element kind they reach", () => {
  // HELD 2542 (REQUESTS.csv), six cases by name: B176, B177, B178, OM-15 and R8-171 wait for parts that are not built yet;
  // ST-218 draws otherwise since before P05 (equally red on 3013d397).
  it.skipIf(HELD)("B176 HELD 2542: one element kind missing from the corners' companions → flagged", async () => {
    const row = rowOf(`${DEFAULTS}corners`);
    await planted(row, reaching(row, i => i !== 1));
  }, TIMEOUT);
  it.skipIf(HELD)("B177 HELD 2542: the exact corner size draws other corners than the chip of the same size → flagged", async () => {
    const row = rowOf(`${DEFAULTS}corners-exact-the-same-stored-corner-as-corners-above-in-px`);
    await planted(row, oneCorner(row));
  }, TIMEOUT);
  it.skipIf(HELD)("B178 HELD 2542: the border on one element kind only → flagged", async () => {
    const row = rowOf(`${DEFAULTS}borders`);
    await planted(row, reaching(row, i => i === 0));
  }, TIMEOUT);
  it.skipIf(HELD).each([["B179", "shadows"], ["B180", "spacing"]])("%s HELD 1408: one step of the %s scale drawn as the next one → flagged", async (_item, control) => {
    const row = rowOf(DEFAULTS + control), [a, b] = pair(row) ?? [];
    expect([a, b], "two steps that differ").not.toContain(undefined);
    await planted(row, { ...row, options: { ...row.options, [a!]: row.options[b!]! } });
  }, TIMEOUT);
});

describe.skipIf(HELD)("W06, W07 HELD 1408: rows filed or captured wrongly", () => {
  it("TR-061: a widget row whose captured save is gone → not measured, and red", async () => {
    const state = process.env.P05_STATE ?? "", files = existsSync(state) ? readdirSync(state).filter(f => /^oldside-.*\.json$/.test(f)) : [];
    if (!files.length) throw new Error("set P05_STATE to the folder with the captured saves (oldside-*.json)");
    const captured = new Set(files.flatMap(f => Object.keys(JSON.parse(readFileSync(join(state, f), "utf8")) as Obj)));
    const row = MAP_ROWS.find(r => r.owner === "S3" && isMapped(r) && r.binding.kind === "widget" && captured.has(r.control))!;
    const { proveRows } = await proof(), good = await proveRows([row]), empty = mkdtempSync(join(tmpdir(), "p05-nocapture-"));
    expect([good.rows.map(r => r.verdict), good.red]).toEqual([["proven"], []]);
    process.env.P05_STATE = empty;
    try {
      const bad = await proveRows([row]);
      expect(bad.rows.map(r => r.verdict)).not.toContain("proven");
      expect(bad.red.some(line => line.startsWith(row.control))).toBe(true);
    } finally { process.env.P05_STATE = state; rmSync(empty, { recursive: true, force: true }); }
  }, TIMEOUT);

  it("OM-01: a row that changes a look left as behaviour → flagged", async () => {
    const row = rowOf("part-highlight/style/look"); // one of the 644 rows filed as behaviour
    await planted(row, { ...row, kind: "behaviour", look_kind: "", role: "", look: [], options: {}, why: "picks how the highlight looks" } as MapRow);
  }, TIMEOUT);
});

// unmap: the mapping check at G2. ------------------------------------------------------------------------------------------

// Each item's own scope, one row of it. All faults stand in one copy; each must be reported by its own name.
const UNMAP = entries(`
  SS-S3-04 | part-trust/style/size
  SS-S4-03 | part-columns/style/align-parts
  SS-S2-05 | part-email/style/look
  SS-S5-04 | theme-header/header/show-the-header
  CP-P03   | part-button/style/look
  CP-V05   | part-choice/style/look
  CP-V24   | theme-fonts/sizes/body-text-size
  HO-066   | part-slides/style/next-slide-peeks-in
  HO-110   | part-text/style/alignment
  NT-21    | part-headline/style/look
  ST-223   | part-grid/style/columns-on-phones
  TR-115   | part-card/style/text-colour-on-the-card`) as [string, string][];
const notMapped = (names: readonly string[]): string[] => {
  const told = vitest("test/dyn-look-i5-parity.test.ts", "rows are well formed and the G2 target is mapped", { LOOKS_PHASE: "G2" });
  expect(told, "the G2 check ran").toHaveLength(1);
  return names.filter(c => told[0]!.message.includes(`${c}`));
};
/** Puts the rows back to "not mapped yet" in the copy's map files. */
function unmapped<T>(controls: readonly string[], run: () => T): T {
  scratch();
  const files = [...new Set(controls.map(c => `${MAP}/${rowOf(c).entry}.json`))], before = files.map(f => readFileSync(at(f), "utf8"));
  files.forEach((f, i) => writeFileSync(at(f), JSON.stringify((JSON.parse(before[i]!) as MapRow[]).map(r => controls.includes(r.control)
    ? { control: r.control, entry: r.entry, binding: r.binding, kind: "", look_kind: "", role: "", look: [], options: {}, desktop: false, why: "not mapped yet", owner: r.owner } : r))));
  try { return run(); } finally { files.forEach((f, i) => writeFileSync(at(f), before[i]!)); }
}
describe.skipIf(HELD)("W06, W07 HELD 1408: a row put back to not mapped → the G2 check names it", () => {
  let good: string[] = [], bad: string[] = [];
  beforeAll(() => {
    const controls = UNMAP.map(([, c]) => c);
    good = notMapped(controls);
    bad = unmapped(controls, () => notMapped(controls));
  }, TIMEOUT);
  for (const [item, control] of UNMAP) it(`${item} ${control}`, () => {
    expect(good, "mapped before the fault").not.toContain(control);
    expect(bad).toContain(control);
  });
});

// cell: check 7. -------------------------------------------------------------------------------------------------------------

/** In the copy, look/css.ts forgets the "<role> <key>" pairs in P05_DROP: nothing else about the drawing changes. */
const DROP = "function drawLooks(scope: string, looks: Looks, breakpoints: LookBreakpoints, opts: LookCssOptions,\n  write: typeof roleRules, extras = false): string {\n";
const forget = (css: string) => css.replace(DROP, `${DROP}  { const gone = ((globalThis as any).process?.env?.P05_DROP ?? "").split(",").filter(Boolean).map((p: string) => p.split(" "));
    if (gone.length && isObj(looks)) looks = Object.fromEntries(Object.entries(looks as any).map(([role, v]: any) => [role, isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !gone.some(([r, g]: string[]) => r === role && (k === g || k.startsWith(g + "@") || g!.endsWith("<role>") && k.startsWith(g!.slice(0, -6)))))) : v])) as any; }
`);
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\<>]/g, "\\$&");
/** The cells of `role` on the page, at one width: which of `keys` are drawn, with `drop` forgotten. */
function cells(role: string, width: string, keys: readonly string[], drop: readonly string[]): Map<string, Told> {
  const names = keys.map(k => `${role} page ${width} ${k}`);
  return edited("src/public/leadgen/look/css.ts", forget, () => {
    const told = vitest("test/dyn-look-check7.test.ts", `^ ?(${names.map(escaped).join("|")})$`, { LOOKS_CHECK7_ROLES: role, P05_DROP: drop.map(k => `${role} ${k}`).join(",") });
    return new Map(keys.map((k, i) => [k, told.find(t => t.title === names[i]) ?? { title: names[i]!, ok: false, message: "check 7 has no such cell" }]));
  });
}
//   item | HELD | element kind | width | the key whose drawing is taken away
const CELLS = entries(`
  ST-109   | 1408 | answer_card    | 390  | place.above_after.<role>
  TR-020   | 1408 | answer_picture | 390  | place.above_after.<role>
  NT-26    | 1408 | headline       | 390  | text.size
  NT-28    | 1408 | picture        | 390  | size.width
  NT-34    | 1408 | body_text      | 390  | box.visible
  NT-38    | 1408 | picture        | 390  | motion.loop.duration_ms
  TR-045   | 1408 | popup          | 390  | motion.out.type
  TR-162   | 1408 | back_button    | 390  | motion.in.type
  OM2-05   | 1408 | chip           | 390  | state.picked.tick
  CT-B7    | 1408 | page           | 1280 | size.width
  CT-X58   | 1408 | page           | 1280 | size.max_width
  TR-039   | 1408 | column         | 1280 | size.width
  R7-084   | 1408 | header_row     | 390  | box.visible
  HO-190   | 1408 | input          | 390  | box.border.colour
  TR-060   | 1408 | pinned_bar     | 390  | place.layout
  TR-106   | 1408 | slot           | 390  | size.width
  CP-E55   | 1408 | footer_row     | 390  | box.pad.top
  NT-01    | 1408 | column         | 390  | box.pad.top
  TR-056   | 1408 | headline       | 390  | text.colour
  TR-083   | 1408 | sub_line       | 390  | text.scale
  TR-128   | 1408 | button         | 390  | box.fill.colour
  TR-145   | 1408 | review_card    | 390  | box.fill.colour
  ST-105   | 1408 | answer_text    | 390  | text.weight
  ST-225   | 1408 | slide_control  | 390  | place.bleed
  HO-011   | 1408 | info_card      | 390  | box.shadow.step
  NT-51    | 1408 | button         | 390  | motion.loop.effect
  CRB-016  | 1408 | brand_strip    | 390  | size.width
  OM-09    | 1408 | answer_tick    | 390  | box.visible`) as [string, string, string, string, string][];
const loads = new Map<string, { good: Map<string, Told>; bad: Map<string, Told> }>();
/** Every item of one element kind and width shares two runs: nothing forgotten, and all of their keys forgotten. */
function cellOf(role: string, width: string, key: string) {
  const id = `${role} ${width}`;
  if (!loads.has(id)) {
    const keys = [...new Set(CELLS.filter(c => c[2] === role && c[3] === width).map(c => c[4]))], extra = keys.includes(key) ? keys : [key];
    loads.set(id, { good: cells(role, width, extra, []), bad: cells(role, width, extra, extra) });
  }
  const { good, bad } = loads.get(id)!;
  return { good: good.get(key)!, bad: bad.get(key)! };
}
function redCell(role: string, width: string, key: string) {
  const { good, bad } = cellOf(role, width, key);
  expect(good.ok, `drawn before the fault: ${good.message.slice(0, 300)}`).toBe(true);
  expect(bad.ok, "still green with its drawing taken away").toBe(false);
  expect(bad.message).toContain(role);
}
it("the cell fault works: a button's font size, drawn today, goes red when its drawing is taken away", () => {
  const good = cells("button", "390", ["text.size", "text.weight"], []), bad = cells("button", "390", ["text.size", "text.weight"], ["text.size"]);
  expect([...good.values()].filter(c => !c.ok).map(c => c.message), "both drawn before the fault").toEqual([]);
  expect([...good.values()].map(c => [c.title, c.ok])).toEqual([["button page 390 text.size", true], ["button page 390 text.weight", true]]);
  expect([...bad.values()].map(c => [c.title, c.ok])).toEqual([["button page 390 text.size", false], ["button page 390 text.weight", true]]);
}, TIMEOUT);
blocks("W23, W24, W25", "one cell's drawing taken away → that cell is red", mine => {
  for (const [item, line, role, width, key] of CELLS.filter(c => mine(c[0]))) it(`${item}${LIFTED.has(item) ? "" : ` HELD ${line}`}: ${role} ${width} ${key}`, () => redCell(role, width, key), TIMEOUT);
});

// list: what the shape does not offer. -----------------------------------------------------------------------------------------

const lists = {
  "above after": (LOOK_SHAPE.values["place.above_after.<role>"] as { not_on?: string[] }).not_on ?? [],
  tick: (LOOK_SHAPE.states.values.tick as { not_on?: string[] }).not_on ?? [],
};
/** Kinds on a list that must be off it: nothing can stand above a page or a progress fill (X17, X39), and only those stay. */
const listFaults = (list: keyof typeof lists, on: readonly string[]) => on.filter(role => !(list === "above after" ? ["page", "progress_fill"] : []).includes(role));
blocks("W23, W24", "an element kind back on a not-offered list → red", mine => {
  it.each(([["CP-E74", "above after", "answer_picture"], ["CP-E80", "above after", "header_row"], ["CT-X21-27", "above after", "frame_background"],
    ["HO-062", "above after", "picture"], ["TR-040", "tick", "answer_text"], ["TR-040", "tick", "progress_label"]] as const).filter(c => mine(c[0])))("%s: %s, %s", (_item, list, role) => {
    expect(listFaults(list, lists[list]).filter(r => r === role), "still on the list").toEqual([]);
    expect(listFaults(list, [...lists[list], role])).toContain(role);
  });
  if (mine("CT-X21-27")) it("CT-X21-27: the list is page and progress fill, and a header row taken off it without a drawing → its cell is red", () => {
    expect([...lists["above after"]].sort()).toEqual(["page", "progress_fill"]);
    redCell("header_row", "390", "place.above_after.<role>");
  }, TIMEOUT);
});

// other. -------------------------------------------------------------------------------------------------------------------------

it("HO-109: a stored look hides no more of the wrongly filed controls than the release did; planted: one of them given an element kind → one more", () => {
  const guarded = ["part-choice", "part-headline", "theme-frame", "theme-progress"]; // these wait for their own mapping row (S0 line 1399)
  // The controls that the classification of 2026-12-22 reads as looks: name and kind only, its reasons stay with the plan.
  const wrong = new Set((JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-filed-looks.json", import.meta.url), "utf8")) as { control: string }[])
    .map(r => r.control).filter(c => !guarded.includes(c.split("/")[0]!)));
  const hidden = (rows: readonly MapRow[]) => [...lookHeldControls(LOOK_ROLES, rows).keys()].filter(c => wrong.has(c));
  const left = MAP_ROWS.filter(r => wrong.has(r.control) && r.kind !== "" && r.kind !== "look");
  expect(left.length, `still filed as behaviour, first ${left[0]?.control}`).toBe(0);
  // Hidden at the release through their file's link to an element kind (look-panel/model.ts KIND_LINKS), not through the
  // row; they show again when the hiding is removed (W26). The count must not rise (PLAN-P05 §5 W18).
  const released = ["part-number/style/selected-unit-background", "part-number/style/switch-text-size", "part-number/style/switch-text-weight",
    "part-text/style/more-placement/pull-up-over-the-part-above"];
  const now = hidden(MAP_ROWS), row = MAP_ROWS.find(r => wrong.has(r.control) && r.kind === "" && r.entry === "part-button")!;
  expect(now.filter(c => !released.includes(c))).toEqual([]);
  expect(hidden(MAP_ROWS.map(r => r === row ? { ...r, role: "button" } as MapRow : r)).filter(c => !released.includes(c))).toEqual([row.control]);
});

blocks("W07, W19, W25", "counts, cells and inheritance", mine => {
  if (mine("CT-R2")) it("CT-R2: no control is hidden by a stored look; planted: one row hidden → counted", () => {
    const hidden = (rows: readonly MapRow[]) => [...lookHeldControls(LOOK_ROLES, rows).keys()];
    expect(hidden(MAP_ROWS)).toEqual([]);
    const row = rowOf("part-choice/style/look");
    expect(hidden(MAP_ROWS.map(r => r === row ? { ...r, kind: "behaviour" } as MapRow : r)), "planted").toEqual([row.control]);
  });

  if (mine("CP-A02")) it("CP-A02: every look row is proven, none listed, none waiting; planted: one proof gone → the counts differ", () => {
    const count = () => {
      const r = spawnSync(process.execPath, [join(API, "node_modules/tsx/dist/cli.mjs"), `${GEN}/score.ts`], { cwd: scratch(), encoding: "utf8" });
      const n = (name: string) => Number(new RegExp(`${name}=(\\d+)`).exec(r.stdout)?.[1] ?? NaN);
      return { unproven: n("p05_looks") - n("p05_proven"), listed: n("p05_listed"), waiting: n("p05_refiled") };
    };
    expect(count()).toEqual({ unproven: 0, listed: 0, waiting: 0 });
    const got = edited(`${GEN}/landed.json`, t => { const all = JSON.parse(t) as Obj; delete all[Object.keys(all)[0]!]; return JSON.stringify(all); }, count);
    expect(got.unproven).toBe(1);
  }, TIMEOUT);

  if (mine("CP-A03")) it("CP-A03: one look of the per-part list taken out → check 7 has fewer cells", () => {
    const list = `${GEN}/families/p05-variants.json`, count = () => {
      const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/dyn-look/check7.ts", "--cells-from", list, "--count"], { cwd: scratch(), encoding: "utf8" });
      const n = Number(/cells=(\d+)/.exec(r.stdout)?.[1] ?? NaN);
      expect(n, `check7.ts --cells-from … --count prints cells=<n>: ${(r.stdout + r.stderr).slice(-300)}`).toBeGreaterThan(0);
      return n;
    };
    if (!existsSync(at(list)) && !existsSync(join(API, list))) throw new Error(`${list} is not there yet`);
    const all = count();
    /** Drops the last entry of the first list in the file. */
    const shorter = (t: string) => { let done = false; return JSON.stringify(JSON.parse(t, (_k, v: unknown) => !done && Array.isArray(v) && v.length > 1 ? (done = true, v.slice(0, -1)) : v)); };
    expect(edited(list, shorter, count)).toBeLessThan(all);
  }, TIMEOUT);

  if (mine("CRA-097")) it("CRA-097: the highlighted words taken off check 7's screen → the highlight is no longer measured, and red", () => {
    const name = `^ ?highlight page 390 ${escaped("text.colour")}$`, run = () => vitest("test/dyn-look-check7.test.ts", name, { LOOKS_CHECK7_ROLES: "highlight" });
    expect(run().map(t => t.ok)).toEqual([true]);
    const bad = edited("test/helpers/dyn-look-check7-indicators.ts", t => t.replace('words: ["next step"]', "words: []"), run);
    expect(bad.map(t => t.ok), "no green cell without the words").toEqual([false]);
  }, TIMEOUT);

  if (mine("TR-146")) it("TR-146: a part inside a group does not take the group's motion; planted: the values inherit again → it does", async () => {
    const { themeLookSheet } = await import("../src/public/leadgen/look/css");
    const css = themeLookSheet(".lg-preview", { funnel: { group_box: { "motion.in.duration_ms": 900, "motion.in.delay_ms": 300 } } }, { desktopMin: "1024px", mobileMax: "1023px" });
    const names = [...css.matchAll(/@property (--[\w-]+)/g)].map(x => x[1]!);
    expect(names.length, "the motion values are declared").toBeGreaterThan(0);
    const browser = await chromium.launch();
    try {
      const taken = async (sheet: string) => {
        const page = await browser.newPage();
        const at = /([^{}]+)\{[^{}]*--[\w-]*duration/.exec(sheet.replace(/@property[^{]*\{[^}]*\}/g, ""))?.[1] ?? "";
        expect(at, "the rule that sets the group's duration").toContain(".lg-preview");
        await page.setContent(`<style>${sheet.replace(at, "#parent")}</style><div id="parent"><b id="child">x</b></div>`);
        const same = await page.evaluate(`(${JSON.stringify(names)}).filter(n => { const of = id => getComputedStyle(document.getElementById(id)).getPropertyValue(n); return of("parent") === of("child") && of("parent") !== getComputedStyle(document.body).getPropertyValue(n); })`) as string[];
        await page.close();
        return same;
      };
      expect(await taken(css)).toEqual([]);
      expect((await taken(css.replace(/inherits:\s*false/g, "inherits:true"))).length).toBeGreaterThan(0);
    } finally { await browser.close(); }
  }, TIMEOUT);
});

// press: "Look for the whole funnel", and the per-screen progress settings, in the real editor. ------------------------------------

describe("W20: the press saves the open funnel's own look, in no other store", () => {
  let h: Check7Harness, editor: Awaited<ReturnType<typeof adminBrowser>>, sections: Record<string, string>, quote: number, funnel: string;
  const THEMES = "lg-funnel-themes";
  const open = async () => {
    if (editor) return;
    if (!existsSync(chromium.executablePath())) throw new Error("no Chromium: this test presses in the editor, it is never skipped");
    h = await setup();
    const fixture = JSON.parse(readFileSync(join(API, "test/fixtures/dyn-look-p05-allparts.json"), "utf8")) as Fixture;
    const ids = await loadFixture(async (method, path, body) => {
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, h.env, ctx);
      await settle(promises);
      return { status: res.status, text: await res.text() };
    }, fixture);
    sections = ids.sections; funnel = ids.funnel;
    quote = Number((h.db.prepare("SELECT quote_id FROM leadgen_funnels WHERE public_id=?").get(funnel) as Obj).quote_id);
    editor = await adminBrowser({ environment: h.env } as unknown as CatalogueDb);
    await editor.page.setViewportSize({ width: 1280, height: 1000 });
  };
  afterAll(async () => { await editor?.close(); if (h) await teardown(); }, TIMEOUT);

  const looks = (): Obj => JSON.parse(String((h.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(funnel) as Obj).theme_json)).looks ?? {};
  const settings = (): Obj => Object.fromEntries((h.db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id=?").all(quote) as Obj[]).map(r => [r.area, JSON.parse(r.json)]));
  const themes = () => h.store.get(THEMES);
  /** Opens the screen that holds `entry` and shows its part's settings, those of the whole screen, or another panel. */
  async function show(entry: string, whole = false, panel?: string) {
    const { page } = editor;
    // Two screens of the fixture lack what the press needs: the editor opens a pop-up as an exit offer only when one of
    // its buttons opens a price list, and the answer message has no look of its own to press for the whole funnel.
    const needs: Record<string, [string, Obj]> = {
      "part-exit-offer": ["ContinueButton", { button_action: { do: "price_list", list: "list_sample" } }],
      "part-answer-toast": ["ButtonAnswerGroup", { answer_toast: { look: "outline", corners: "square" } }],
    };
    if (needs[entry]) {
      const [type, dyn] = needs[entry]!, id = sections[entry]!;
      const content = JSON.parse(String((h.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as Obj).content_json)) as Obj;
      const part = content.components.find((c: Obj) => c.type === type);
      part.props = { ...part.props, dyn: { ...part.props?.dyn, ...dyn } };
      h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(content), id);
    }
    for (let tries = 0; ; tries++) try { await page.waitForTimeout(tries * 500); await editor.visit(`/sections/${sections[entry]}/edit?quote_id=${quote}`); break; } catch (e) { if (tries === 4) throw e; }
    await page.locator(panel ? `[data-insp-screen="${panel}"]` : whole ? `[data-outline-view="${entry}"]` : '[data-outline-path="components[1]"] > div > [data-outline-row="part"]').first().evaluate((el: { click(): void }) => el.click());
    await page.waitForTimeout(panel ? 2_000 : 300); // a panel reads its records first
  }
  /** Presses the first button of the control that is not picked, and waits until nothing is being saved. */
  async function press(control: string, label?: string) {
    const { page } = editor, from = editor.requests.length;
    const fault = await page.evaluate(`((id, label) => { const box = document.querySelector('[data-insp-control="' + id + '"]'); if (!box || !box.getClientRects().length && box.closest("[data-insp-entry][hidden]")) return "the editor does not show the control";
      const b = [...box.querySelectorAll("button, input[type=checkbox], [role=switch]")].find(b => !b.disabled && b.getAttribute("aria-pressed") !== "true" && (!label || b.textContent.replace(/\\s+/g, " ").trim().startsWith(label)));
      if (!b) return "nothing to press: " + box.textContent.slice(0, 200); b.click(); return ""; })(${JSON.stringify(control)}, ${JSON.stringify(label ?? "")})`) as string;
    expect(fault, control).toBe("");
    await page.waitForTimeout(1_500);
    if (await page.locator("#lg-section-save").evaluate((b: { disabled: boolean }) => !b.disabled)) {
      await page.locator("#lg-section-save").evaluate((b: { click(): void }) => b.click());
      await page.waitForTimeout(1_500);
    }
    const saves = editor.requests.slice(from).filter(q => q.method !== "GET");
    expect(saves.filter(q => q.status >= 400).map(q => `${q.method} ${q.path} ${q.status} ${String(q.reply).slice(0, 200)}`), "refused saves").toEqual([]);
    return saves.map(q => `${q.method} ${q.path}`);
  }
  async function pressed(entry: string, role: string, whole = false) {
    await open();
    const before = { settings: settings(), themes: themes(), looks: looks() };
    await show(entry, whole);
    const saves = await press(`${entry}/style/look-for-the-whole-funnel`);
    expect.soft(themes() === before.themes, `the saved theme, which other funnels share, was written (${saves.join(", ")})`).toBe(true);
    expect.soft(settings().part_looks?.[entry] ?? {}, "written to the old store").toEqual(before.settings.part_looks?.[entry] ?? {});
    expect.soft(Object.keys(looks()[role] ?? {}).length, `the funnel's own ${role} look (${saves.join(", ")})`).toBeGreaterThan(Object.keys(before.looks[role] ?? {}).length);
  }

  it.skipIf(HELD)("OM-15 HELD 2542: on a funnel with a saved theme, the Button press leaves the theme alone (today's press writes it → red)", () => pressed("part-button", "button"), TIMEOUT);

  it.skipIf(HELD)("R8-171 HELD 2542: whether a screen counts in the progress is stored on that screen, not in the funnel's settings (today it is → red)", async () => {
    await open();
    const section = () => JSON.stringify(h.db.prepare("SELECT content_json, design_overrides_json, dyn_json FROM leadgen_sections WHERE public_id=?").get(sections["part-text"]!));
    // two progress steps, or the setting is switched off
    h.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=? AND area='progress'").run(JSON.stringify({ ...settings().progress,
      sections: { hide_on: [], hide_unmapped: false, segments: [{ label: "One", screens: [sections["part-text"], sections["part-headline"]] }, { label: "Two", screens: [sections["part-email"]] }] } }), quote);
    const before = settings(), own = section();
    await show("part-text", false, "screen-settings");
    const saves = await press("screen-settings/look/count-this-screen-in-the-progress-same-as-this-screen-being-");
    expect(saves, "the press is saved").not.toEqual([]);
    expect.soft(settings(), "written to the funnel's settings").toEqual(before);
    expect.soft(section() === own, "nothing stored on the screen").toBe(false);
  }, TIMEOUT);

  // One element kind each; the role is the one the item names.
  const PRESS = entries(`
    U015 | part-answer-toast     | popup | whole
    U039 | part-beforeafter      | picture
    U109 | part-columns          | group_box
    U122 | part-divider          | divider
    U160 | part-exit-offer       | popup | whole
    U176 | part-foldout          | group_box
    U195 | part-grid             | group_box
    U214 | part-group            | group_box
    U237 | part-in-page-progress | progress_track
    U331 | part-picture          | picture
    U346 | part-popup            | popup | whole
    U360 | part-scratch          | group_box
    U398 | part-slides           | group_box
    U413 | part-sticky           | pinned_bar
    U427 | part-story            | picture`) as [string, string, string, string?][];
  describe.skipIf(HELD)("HELD 1408: each element kind once its rows have landed (today's press → red)", () => {
    for (const [item, entry, role, whole] of PRESS) it(`${item} ${entry} → ${role}`, () => pressed(entry, role, !!whole), TIMEOUT);
  });
});
// ---- end TA2 -------------------------------------------------------------------------------------------------------------

// ---- TA1 -----------------------------------------------------------------------------------------------------------------
// W10, W27 and W28 have their planted breaks in their own test files: dyn-look-p05-offered (ST-184), -chips (ST-174),
// -box (W27), -one-value (W28).

/** One row fault, written short:
 *    a<>b      the two options swapped            a>b    option a draws what option b draws       a>    option a draws nothing
 *    @control  the look goes where that control's look goes      @kind   … to that element kind instead
 *    k=>l      look key k written as l            later  its loop takes 5 s longer
 *    -with     its second condition ignored       -own   only its own element kind, no companion   -next  its first companion is not reached */
function faultOf(row: MapRow, how: string): MapRow {
  const option = (name: string) => { expect(Object.keys(row.options), `${row.control} has the option`).toContain(name); return row.options[name]!; };
  if (how === "-with") return JSON.parse(JSON.stringify(row), (k, v: unknown) => k === "with" ? undefined : v) as MapRow;
  if (how === "-own") return reaching(row, i => i === 0);
  if (how === "-next") return reaching(row, i => i !== 1);
  if (how === "later") {
    const key = "motion.loop.duration_ms", slow = (o: Obj) => ({ ...o, [key]: ((o[key] as number | undefined) ?? 0) + 5000 });
    return { ...row, options: Object.fromEntries(Object.entries(row.options).map(([k, o]) => [k, "motion.loop.effect" in o ? slow(o) : o])) } as MapRow;
  }
  if (how.startsWith("@")) {
    const to = how.slice(1);
    return to.includes("/") ? { ...rowOf(to), control: row.control, entry: row.entry } : { ...row, role: to } as MapRow;
  }
  if (how.includes("=>")) { const [from, to] = how.split("=>") as [string, string]; return JSON.parse(JSON.stringify(row).replaceAll(`"${from}`, `"${to}`)) as MapRow; }
  if (how.includes("<>")) { const [a, b] = how.split("<>") as [string, string]; option(a); option(b); return swapped(row, [a, b]); }
  const [a, b] = how.split(">") as [string, string];
  option(a);
  return { ...row, options: { ...row.options, [a]: b ? option(b) : {} } };
}

// W02 core. Box height: 44/52/60 are the old field's own values (S0 line 1779), so a row that says 48 is the fault.
const LANDED = entries(`
  ST-178     | part-multi-select/style/gap-between-answers | 0.25rem<>2rem
  HO-189     | part-email/style/box-corner-radius          | box.corners.all=>box.corners.tl
  ST-218     | part-headline/style/more-placement/space-above-and-below-overrides-the-section-gap | xs<>xl
  box height | part-email/style/box-height                 | small<>medium`) as [string, string, string][];
describe("W02: a row that came back stores another old value → flagged", () => {
  for (const [item, control, how] of LANDED) it.skipIf(HELD && item === "ST-218")(`${item}${item === "ST-218" ? " HELD 2542" : ""} ${control}: ${how}`, async () => {
    const row = rowOf(control);
    await planted(row, faultOf(row, how));
  }, TIMEOUT);
});

// W02 (rows not mapped today), W11 to W16. The names are the old controls' stored values.
const VARIANTS = entries(`
  TR-149 | 1408 | part-choice/style/answers-per-row              | 1<>2
  U246   | 1408 | part-multi-select/style/look                   | list_ticks<>pills
  OL-46  | 1408 | part-picture-answers/style/look                | @part-choice/style/look
  R7-095 | 1408 | part-choice/style/look                         | tall_cards>
  ST-111 | 1408 | part-choice/style/look                         | list_circles>tall_cards
  U279   | 1408 | part-picture-answers/style/look                | photo_band<>label_under
  U297   | 1408 | part-picture-answers/style/label-style         | @answer_card
  U453   | 1408 | part-yes-no/style/look                         | side_by_side<>stacked
  U455   | 1408 | part-yes-no/style/yes-button/look              | @part-yes-no/style/no-button/look
  U460   | 1408 | part-yes-no/style/no-button/look               | @part-yes-no/style/yes-button/look
  B068   | 1408 | part-car/style/look                            | logo_tiles<>list_circles
  B016   | 1408 | part-address/style/look                        | above<>underline
  B030   | 1408 | part-amount/style/look                         | big>above
  B111   | 1408 | part-contact/style/look                        | -own
  B124   | 1408 | part-create-account/style/field-look           | @part-email/style/look
  B125   | 1408 | part-create-account/style/labels               | @input
  B173   | 1408 | part-defaults/fields/field-look                | -with
  B174   | 1408 | part-defaults/fields/label                     | -next
  B191   | 1408 | part-email/style/look                          | label_above<>underline
  B206   | 1408 | part-free-text/style/look                      | label_above<>underline
  B347   | 1408 | part-name/style/look                           | above<>underline
  B362   | 1408 | part-number/style/look                         | big<>stepper
  B376   | 1408 | part-number/style/live-line-look               | @input
  B390   | 1408 | part-phone/style/look                          | label_above<>underline
  B604   | 1408 | part-zip/style/look                            | above<>underline
  U127   | 1408 | part-dropdown/style/look                       | closed>arrow
  U368   | 1408 | part-slider/style/look                         | ruler<>stepper
  U369   | 1408 | part-slider/style/value-shown                  | hidden>big_above
  U043   | 1408 | part-button/style/look                         | text_link>fill
  ST-085 | 1408 | part-button/style/look                         | outline>soft
  U336   | 1408 | part-popup/style/button-look                   | @popup
  U152   | 1408 | part-exit-offer/style/decline-as               | text_link>
  B002   | 1408 | part-addon-offer/style/skip-as                 | text_link<>button
  U164   | 1408 | part-foldout/style/look                        | lines<>plain
  ST-087 | 1408 | part-foldout/style/look                        | cards>lines
  U386   | 1408 | part-slides/style/move-between-slides-with     | tabs>dots
  ST-088 | 1408 | part-slides/style/move-between-slides-with     | dashes<>arrows
  U417   | 1408 | part-story/style/look                          | big_text<>card
  B263   | 1408 | part-iconlist/style/look                       | tick_list<>cards
  B587   | 1408 | part-trust/style/badges-look                   | pills<>stacked
  B443   | 1408 | part-question-group/style/look                 | label_left_right<>label_above
  B538   | 1408 | part-table/style/look                          | lines>
  U115   | 1408 | part-divider/style/line                        | dashed>thin
  U339   | 1408 | part-popup/style/close-button                  | none>
  U003   | 1408 | part-answer-toast/style/look                   | soft<>solid
  B236   | 1408 | part-highlight/style/look                      | card<>solid_panel
  B328   | 1408 | part-loading-steps/style/look                  | checklist<>ring
  B491   | 1408 | part-ring-loader/style/look                    | ring<>half
  B510   | 1408 | part-scale/style/marker                        | pin>line
  B456   | 1408 | part-rating/style/look                         | laurel>stars
  B566   | 1408 | part-timer/style/digits-look                   | plain<>boxes
  B427   | 1408 | part-plan-stages/style/tabs-look               | pills<>underline
  U225   | 1408 | part-in-page-progress/style/look               | numbered<>dots
  ST-133 | 1408 | part-in-page-progress/style/look               | segments>
  U226   | 1408 | part-in-page-progress/style/labels             | hidden>under
  U227   | 1408 | part-in-page-progress/style/done-steps         | tick>number
  U229   | 1408 | part-in-page-progress/style/current-step       | state.picked.fill=>box.fill.colour
  U018   | 1408 | part-beforeafter/style/look                    | slider<>side_by_side
  U352   | 1408 | part-scratch/style/cover-pattern               | stripes>sparkles
  B221   | 1408 | part-get-app/style/badge-look                  | store_badge<>button_look
  B183   | 1408 | part-defaults/checkout-plans/plans-shown-as    | list>cards
  B001   | 1408 | part-addon-offer/style/price-lines-look        | boxed<>plain
  B407   | 1408 | part-plan-cards/style/price-look               | plain<>price_tag
  B410   | 1408 | part-plan-cards/style/badge-look               | pill<>text_only
  B411   | 1408 | part-plan-cards/style/ribbon-look              | band_above_card<>corner_tag
  B185   | 1408 | part-defaults/checkout-plans/crossed-price     | strike>
  B282   | 1408 | part-legal/style/links                         | brand_primary>
  B137   | 1408 | part-cycle/style/lines                         | solid<>dashed
  B533   | 1408 | part-subheadline/style/look                    | small_caps>plain
  B588   | 1408 | part-trust/style/logos                         | greyed_out>original
  U061   | 1408 | part-checkout/style/summary-look               | lines<>boxed
  U064   | 1505 | part-checkout/style/card-fields                | boxed<>filled
  ST-091 | 1505 | part-checkout/style/card-fields                | filled>funnel_default
  B155   | 1408 | part-cycle/animation/lines                     | @chart_label
  B523   | 1408 | part-scale/animation/marker                    | slides>at_value
  U041   | 1408 | part-beforeafter/animation/handle-hint         | wiggles_until_first_touch>slides_once_show_moves
  U242   | 1408 | part-in-page-progress/animation/current-step   | @progress_track
  U384   | 1408 | part-slider/animation/while-dragging           | state.pressed.=>state.hover.
  B601   | 1408 | part-trust/animation/logos                     | later`) as [string, string, string, string][];
const twoSwapped = async (control: string) => {
  const row = rowOf(control), two = pair(row);
  expect(two, `${control} has two options that differ`).toBeDefined();
  await planted(row, swapped(row, two!));
};
describe.skipIf(HELD)("W02, W11 to W16: an option drawn as another, on another element or not at all → flagged", () => {
  for (const [item, line, control, how] of VARIANTS) it(`${item} HELD ${line}: ${control} ${how}`, async () => {
    const row = rowOf(control);
    await planted(row, faultOf(row, how));
  }, TIMEOUT);

  // These rows have no stored names in the map today, or one option only: the first two that differ.
  it.each([["U418", "part-story/style/shows-progress-with"], ["B476", "part-reviews/style/more-style/star-style"],
    ["U162", "part-exit-offer/animation/new-price"]])("%s HELD 1408: %s, two options swapped", (_item, control) => twoSwapped(control), TIMEOUT);
});
it("OL-38: theme-progress/look/position-on-phones, two options swapped → flagged", () => twoSwapped("theme-progress/look/position-on-phones"), TIMEOUT);

// unmap. R8-186: one of the eight input parts left on its old field. CP-A04: one of the rows it stands for put back.
describe.skipIf(HELD)("W11, W12 HELD 1408: a row put back to not mapped → the G2 check names it", () => {
  const ROWS = [["R8-186", "part-name/style/look"], ["CP-A04", "part-car/style/look"]] as const;
  it.each(ROWS)("%s %s", (_item, control) => {
    expect(notMapped([control]), "mapped before the fault").toEqual([]);
    expect(unmapped([control], () => notMapped([control]))).toEqual([control]);
  }, TIMEOUT);
});

// W03: a mapped row written back to the list of rows that may stay unmapped.
const LISTED = entries(`
  CT-X57 | part-headline/style/width
  HO-084 | part-choice/style/answer-height
  TR-038 | part-headline/animation/how-it-appears
  TR-070 | theme-progress/look/width
  ST-024 | part-choice/style/answer-text
  HO-089 | part-choice/style/pictures-and-icons-on-the-answers/size`) as [string, string][];
describe.skipIf(HELD)("W03 HELD 1408: a row back on the X57 list → red at G2", () => {
  let good: string[] = [], bad: string[] = [];
  beforeAll(() => {
    const controls = LISTED.map(([, c]) => c);
    good = notMapped(controls);
    bad = edited("src/public/leadgen/look/i5-g1-unmapped.txt", t => `${t.trimEnd()}\n${controls.map(c => `${c} | (x) planted | planted`).join("\n")}\n`, () => notMapped(controls));
  }, TIMEOUT);
  for (const [item, control] of LISTED) it(`${item} ${control}`, () => {
    expect(good, "mapped, and off the list").not.toContain(control);
    expect(bad).toContain(control);
  });
});

// Markup values: the drawing takes them through look/reader.ts, so that is where the fault forgets them.
const READ = "export function markupRecord<T>(record: T, looks: Looks | undefined, rows: readonly MapRow[]): T {\n";
const unread = (reader: string) => reader.replace(READ, `${READ}  { const gone = ((globalThis as any).process?.env?.P05_DROP ?? "").split(",").filter(Boolean);
    if (gone.length && looks) looks = Object.fromEntries(Object.entries(looks as any).map(([role, v]: any) => [role, isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !gone.includes(role + " " + k.split("@")[0]))) : v])) as any; }
`);
const markupCells = (role: string, width: string, key: string, drop: boolean) =>
  edited("src/public/leadgen/look/reader.ts", unread, () => cells(role, width, [key], drop ? [key] : [])).get(key)!;
describe.skipIf(HELD)("W11, W12, W14 HELD 1408: one element kind's variant no longer read → its cell is red", () => {
  it.each([["TR-102", "answer_card", "1280"], ["ST-210", "brand_strip", "390"], ["ST-090", "input", "390"], ["ST-089", "group_box", "390"]])("%s: %s at %s", (_item, role, width) => {
    const good = markupCells(role, width, "place.variant", false), bad = markupCells(role, width, "place.variant", true);
    expect(good.ok, `drawn before the fault: ${good.message.slice(0, 300)}`).toBe(true);
    expect(bad.ok, "still green with its drawing taken away").toBe(false);
  }, TIMEOUT);
});

/** A setting of the Content tab: filed as content, and it writes no look. */
const contentFaults = (row: MapRow | undefined) => !row ? ["no such row"]
  : [...(row.kind === "content" ? [] : [`kind ${row.kind || "empty"}`]), ...row.look, ...Object.values(row.options).flatMap(o => Object.keys(o)), ...(row.binding.fields ?? []).map(f => f.key)];
describe.skipIf(HELD)("W11, W14, W16: content settings and the lists per element kind", () => {
  // M3 built this setting without the map row the case looks for; dyn-look-p05-answer-type proves the setting itself. S0 is asked if it may go.
  it.skip("CRB-006 NOT RUN, S0 asked: proven by dyn-look-p05-answer-type; M3 built it without the map row looked for here: the two Choice looks that change the part's type are one Content setting; planted: it writes a look key → red", () => {
    const row = MAP_ROWS.find(r => r.entry === "part-choice" && ["Buttons", "Icon cards"].every(o => r.binding.valueMap.some(v => v.option === o)));
    expect(contentFaults(row)).toEqual([]);
    expect(contentFaults({ ...row!, look: ["place.variant"] } as MapRow)).toEqual(["place.variant"]);
  });
  it("U019 HELD 1505: where the handle starts is content; planted: written as a look key → red", () => {
    const row = rowOf("part-beforeafter/style/handle-starts-at");
    expect(contentFaults(row)).toEqual([]);
    expect(contentFaults({ ...row, look: ["place.offset_x"] } as MapRow)).toEqual(["place.offset_x"]);
  });
  it("ST-158 HELD 1408: each element kind's list has every value its part draws; planted: one value gone → the part no longer offers it", () => {
    const shape = "src/public/leadgen/look/shape.v2.json", run = () => vitest("test/dyn-look-p05-offered.test.ts", "exactly its own options");
    const good = run();
    expect(good.filter(t => !t.ok).map(t => t.title)).toEqual([]);
    const bad = edited(shape, t => { const s = JSON.parse(t) as Obj, of = s.values["place.variant"].enum_per_role; of.answer_card = of.answer_card.filter((v: string) => v !== "pills"); return JSON.stringify(s); }, run);
    expect(bad.filter(t => !t.ok).map(t => t.title).join()).toContain("part-choice/style/look");
  }, TIMEOUT);
  // The owner decides if there is a look for returning visitors at all (P05-R-03). R7-223 follows that answer.
  it.todo("R6A-17 HELD 1505: planted: a returning visitor sees the first-visit look → red");
  it.todo("R7-223 HELD 1505: planted: a theme used only by a look rule does not count as in use → red");
});
// ---- end TA1 -------------------------------------------------------------------------------------------------------------
