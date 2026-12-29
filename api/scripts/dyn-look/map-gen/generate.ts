// P05 W17 (PLAN-P05 §2.4, §5.1): the one writer of look/map/*.json. Sources, all beside this file:
//   base-rows.json   what no family spec says: kind, element, owner and reason of every control that has no rule
//   families/*.json  the rules (spec.ts)
//   landed.json      the rows a proof run passed: { "<control>": { "hash", "run" } }; a missing file = none
//   own-saves.json   the controls that keep their old field, each proven by a run that pressed, saved, loaded and drew it:
//                    { "<control>": { "hash", "run", "why" } }; the hash is that of the row as written here
//   failed.json      the rows a proof run refused: { "<control>": { "hash", "run", "difference", "owner" } }; may be missing
//
//   npx tsx scripts/dyn-look/map-gen/generate.ts                the map files: a new rule is mapped only with a passing hash
//   … --controls=id,id  regenerate only these proven controls, retaining release additions outside this catalogue
//   … --candidates   every rule mapped, so the proof can draw it; never commit this output
//   … --check        writes nothing; exit 1 and the file names when a map file is not this generator's output
//   … --report       writes nothing; what is held, unproven or left out, and where the code states another binding
//   … --score [--census <reds>] [--run <id>]   score.ts, and one line in $P05_STATE/score.tsv
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rowRoles } from "../../../src/public/leadgen/look/project";
import type { MapRow } from "../../../src/public/leadgen/look/map/index";
import { codeBinding, compile, controls, isCarry, matches, rowHash, validateFamilySpec, type BaseRow, type FamilyRule, type FamilySpec } from "./spec";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const LOOK = fileURLToPath(new URL("../../../src/public/leadgen/look/", import.meta.url));
/** Their look-changing behaviour rows are refiled only together with their mapping row (S0 line 1399). */
const GUARDED = ["part-choice", "part-headline", "theme-frame", "theme-progress"];

type Proof = { hash: string; run: string; difference?: string; owner?: string };
const json = <T>(file: string, none?: T): T => none !== undefined && !existsSync(file) ? none : JSON.parse(readFileSync(file, "utf8")) as T;
const text = (rows: readonly unknown[]) => rows.length ? `[\n${rows.map(r => JSON.stringify(r)).join(",\n")}\n]\n` : "[]\n";
const listed = (base: BaseRow, row: MapRow, why: string): MapRow => ({
  control: row.control, entry: row.entry, binding: codeBinding(controls().find(u => u.control === row.control)!),
  kind: "", look_kind: "", role: "", look: [], options: {}, desktop: false, why, owner: base.owner,
});

export const passes = (row: MapRow, landed: Record<string, Proof>) => landed[row.control]?.hash === rowHash(row);
export const landedRows = () => json<Record<string, Proof>>(join(HERE, "landed.json"), {});
const ownSaves = () => json<Record<string, Proof & { why: string }>>(join(HERE, "own-saves.json"), {});
/** S0: a proven own save is complete even though it has no look destination. */
export const keepsOwnSave = (r: MapRow, own = ownSaves()) => own[r.control]?.hash === rowHash(r) || r.control.startsWith("part-defaults/cards/")
  && r.kind === "" && r.role === "" && r.look_kind === "" && !r.look.length && !Object.keys(r.options).length
  && r.why === "Keeps its own save: the old setting already draws on the question card, below the frame's own choices. Own save, proven.";

/** Rebuild only the requested controls when working on a family. Release maps also
 * contain later additions outside the generator catalogue. Keep those rows intact. */
export function generateControls(ids: readonly string[], candidates = false) {
  const wanted = new Set(ids);
  const specs = readdirSync(join(HERE, "families")).filter(f => f.endsWith(".json"))
    .map(f => json<FamilySpec>(join(HERE, "families", f))).filter(s => !isCarry(s))
    .map(s => ({ ...s, rules: s.rules.filter(rule => matches(rule).hit.some(u => wanted.has(u.control))) }));
  const faults = validateFamilySpec(specs);
  const base = json<Record<string, BaseRow>>(join(HERE, "base-rows.json"));
  const proofs = landedRows(), rows: MapRow[] = [], files = new Map<string, string>();
  for (const spec of specs) for (const rule of spec.rules) for (const u of matches(rule).hit) {
    if (!wanted.delete(u.control)) continue;
    const { row, held } = compile(rule, u, { kind: "", owner: base[u.control]!.owner });
    if (held || (!candidates && !passes(row, proofs))) faults.push(u.control + ": " + (held || "no passing proof"));
    rows.push(row);
  }
  for (const id of wanted) faults.push(id + ": missing rule");
  for (const entry of new Set(rows.map(r => r.entry))) {
    const file = join(LOOK, "map", entry + ".json");
    const current = json<MapRow[]>(file);
    for (const row of rows.filter(r => r.entry === entry)) {
      const i = current.findIndex(r => r.control === row.control);
      if (i < 0) faults.push(row.control + ": missing map row");
      else current[i] = row;
    }
    files.set(file, text(current));
  }
  return { faults, rows, files };
}

export function generate(candidates: boolean) {
  const base = json<Record<string, BaseRow>>(join(HERE, "base-rows.json"));
  const specs = readdirSync(join(HERE, "families")).filter(f => f.endsWith(".json")).sort().map(f => json<FamilySpec>(join(HERE, "families", f)));
  const own = ownSaves(), landed = landedRows(), failed = json<Record<string, Proof>>(join(HERE, "failed.json"), {});
  const faults = validateFamilySpec(specs), report: string[] = [], rows: MapRow[] = [];
  let count = 0;
  const rules = new Map<string, FamilyRule>(), carry = new Map<string, FamilyRule>();
  if (!faults.length) for (const s of specs) for (const rule of s.rules) for (const u of matches(rule).hit) (isCarry(s) ? carry : rules).set(u.control, rule);
  for (const u of faults.length ? [] : controls()) {
    const was = base[u.control], rule = rules.get(u.control);
    if (!was) { faults.push(`${u.control}: no row in base-rows.json`); continue; }
    const carried = was.kind === "look";
    if (was.binding) report.push(`binding ${u.control}: the map file says ${was.binding.kind}, the code says ${codeBinding(u).kind || "none"}`);
    // What the control has until a rule of a sender lands: its carried row, or its row in base-rows.json.
    let today: MapRow = { control: u.control, entry: u.entry, binding: codeBinding(u), kind: was.kind, look_kind: "", role: was.role ?? "",
      look: [], options: {}, desktop: false, why: was.why ?? "", owner: was.owner, ...(was.draws && { draws: was.draws }) };
    const kept = own[u.control];
    if (kept) {
      const row = listed(was, today, `Keeps its own save: ${kept.why}. Own save, proven.`);
      if (rule || was.kind) faults.push(`${u.control}: own-saves.json names a control that has a rule or another kind`);
      if (keepsOwnSave(row, own)) { rows.push(row); continue; }
      report.push(`own save ${u.control}: the proof is of another row: hash ${rowHash(row)}`);
    }
    const old = carry.get(u.control);
    if (old && !carried) { faults.push(`${u.control}: the carry spec holds a row that was not mapped`); continue; }
    if (old) today = compile(old, u, was).row;
    if (!rule) {
      if (carried && !old) faults.push(`${u.control}: a carried row without a rule; a mapped row is never un-mapped`);
      if (carried && !passes(today, landed)) report.push(`carried ${u.control}: mapped, no passing proof of this row`);
      rows.push(today);
      continue;
    }
    const { row, held, dropped, beside } = compile(rule, u, { kind: "", owner: was.owner });
    for (const option of dropped) report.push(`option ${u.control}: the control has no "${option}", left out`);
    if (beside.length) report.push(`beside ${u.control}: old_writes also names ${beside.join(", ")}`);
    const proven = passes(row, landed), guarded = GUARDED.includes(u.entry) && was.kind === "behaviour";
    count++;
    if (!held && (candidates || proven)) { rows.push(row); continue; }
    const no = failed[u.control];
    const why = !held && no?.hash === rowHash(row) ? `Drawn unlike the old setting: ${no.difference}. Not mapped yet. Owner: ${no.owner}.`
      : `${held ?? "A rule exists, but no proof run has passed it yet."} Not mapped yet. Owner: P05.`;
    if (carried && !old) faults.push(`${u.control}: a mapped row keeps its carry rule until the new rule is proven`);
    else if (guarded && !held) faults.push(`${u.control}: a guarded behaviour row is refiled only by the run that lands its mapping row, and nothing proves it`);
    else {
      report.push(`${held ? "held" : "unproven"} ${u.control}: ${why}`);
      // A row held back by X20 names its element and its measured difference: it stays as it is until its rule lands.
      rows.push(carried || guarded || (was.kind === "" && was.role) ? today : listed(was, row, why));
    }
  }
  for (const control of Object.keys(own)) if (!base[control]) faults.push(`${control}: own-saves.json names no control of the catalogue`);
  for (const control of Object.keys(base)) if (!controls().some(u => u.control === control)) faults.push(`${control}: base-rows.json names no control of the catalogue`);
  const files = new Map<string, string>();
  for (const entry of new Set(controls().map(u => u.entry))) files.set(join(LOOK, "map", `${entry}.json`), text(rows.filter(r => r.entry === entry)));
  // W20: an element kind saves for the whole funnel once every row of every entry that draws it has landed.
  // A row ruled behaviour or content blocks nothing; one of the misfiled rows does until it lands.
  const open = new Set(rows.filter(r => r.kind === "" ? !keepsOwnSave(r, own)
    : r.kind === "look" ? !passes(r, landed) : base[r.control]?.misfiled).map(r => r.entry));
  const kinds = (entry: (e: string) => boolean) => new Set(rows.filter(r => entry(r.entry)).flatMap(r => r.kind === "look" ? rowRoles(r) : r.role ? [r.role] : []));
  const blocked = kinds(e => open.has(e));
  if (!candidates) files.set(join(LOOK, "funnel-look-roles.json"), JSON.stringify([...kinds(e => !open.has(e))].filter(r => !blocked.has(r)).sort()) + "\n");
  return { faults, report, rows, files, candidates: count };
}

if (process.argv[1] && /generate\.ts$/.test(process.argv[1])) {
  const flags = process.argv.slice(2);
  const selected = flags.find(f => f.startsWith("--controls="));
  const wrong = flags.filter(f => f.startsWith("--") && f !== selected && !["--candidates", "--check", "--report", "--score", "--census", "--run"].includes(f));
  if (wrong.length) throw new Error(`unknown option ${wrong.join(", ")}`);
  if (selected && flags.some(f => f !== selected && f !== "--check")) throw new Error("--controls supports only --check");
  const { faults, report, files } = selected
    ? { ...generateControls(selected.slice("--controls=".length).split(",")), report: [] }
    : generate(flags.includes("--candidates"));
  if (faults.length) {
    console.error(faults.join("\n") + `\n${faults.length} faults, nothing written`);
    process.exit(1);
  }
  if (flags.includes("--report")) console.log(report.join("\n"));
  else if (flags.includes("--check")) {
    const differs = [...files].filter(([file, out]) => !existsSync(file) || readFileSync(file, "utf8") !== out).map(([file]) => file.slice(LOOK.length));
    if (differs.length) console.error(`not the generator's output: ${differs.join(", ")}`);
    process.exitCode = differs.length ? 1 : 0;
  } else if (flags.includes("--score")) {
    const value = (flag: string) => flags.includes(flag) ? flags[flags.indexOf(flag) + 1] : undefined;
    // Not awaited: score.ts imports this file, and would wait for it to finish first.
    void import("./score").then(({ record }) => { process.exitCode = record(value("--census"), value("--run")); });
  } else for (const [file, out] of files) if (!existsSync(file) || readFileSync(file, "utf8") !== out) writeFileSync(file, out);
}
