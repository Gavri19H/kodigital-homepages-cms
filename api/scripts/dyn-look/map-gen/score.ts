// P05 W17 (PLAN-P05 §5.1, S0 line 1400): four counts over the map files as they stand. Each look row is in exactly one of
// proven, listed or refiled. A mapped row without proof exits 1. Proven own saves are counted separately.
//
//   P05_CLASSIFICATION=<behaviour-classification json> npx tsx scripts/dyn-look/map-gen/score.ts
//   P05_STATE=<state folder> … score.ts --stop    exit 1 after two recorded runs without progress (PLAN-P05 §8)
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lookHeldControls, lookPanelKinds } from "../../../src/admin/leadgen/look-panel/model";
import { MAP_ROWS } from "../../../src/public/leadgen/look/map/index";
import { generate, keepsOwnSave, landedRows, passes } from "./generate";

const HEAD = ["run", "p05_looks", "p05_proven", "p05_listed", "p05_refiled", "candidates", "carried_unproven", "census_reds", "ri_hidden", "p05_own_save"];
function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export function counts() {
  const file = JSON.parse(readFileSync(env("P05_CLASSIFICATION"), "utf8")) as { rows: { control: string; verdict: string }[] };
  const misfiled = new Set(file.rows.filter(r => r.verdict === "MISFILED-LOOK").map(r => r.control)), landed = landedRows();
  const looks = MAP_ROWS.filter(r => !keepsOwnSave(r) && (r.kind === "look" || r.kind === "" || misfiled.has(r.control)));
  const refiled = looks.filter(r => r.kind !== "look" && misfiled.has(r.control)).length;
  return {
    p05_looks: looks.length,
    p05_proven: looks.filter(r => r.kind === "look" && passes(r, landed)).length,
    p05_listed: looks.filter(r => r.kind === "" && !misfiled.has(r.control)).length,
    p05_refiled: refiled,
    p05_own_save: MAP_ROWS.filter(r => keepsOwnSave(r)).length,
  };
}

function print() {
  const c = counts(), sum = c.p05_proven + c.p05_listed + c.p05_refiled;
  console.log(Object.entries(c).map(([k, n]) => `${k}=${n}`).join(" "));
  if (sum !== c.p05_looks) console.error(`the counts do not add up: ${c.p05_looks - sum} mapped rows have no passing proof`);
  return { c, code: sum === c.p05_looks ? 0 : 1 };
}

/** generate.ts --score. The census is a run of its own; without its number the column says "-". */
export function record(census = "-", run = new Date().toISOString().replace(/[-:]|\.\d+/g, "") + "-score"): number {
  const { c, code } = print(), landed = landedRows(), { rows, candidates } = generate(false);
  const carried = rows.filter(r => r.kind === "look" && !passes(r, landed)).length;
  const hidden = lookHeldControls(lookPanelKinds().map(k => k.role)).size;
  const file = join(env("P05_STATE"), "score.tsv");
  if (!existsSync(file)) appendFileSync(file, HEAD.join("\t") + "\n");
  // Append the separate count so historical runs keep the same census and progress columns.
  const { p05_own_save, ...lookCounts } = c;
  appendFileSync(file, [run, ...Object.values(lookCounts), candidates, carried, census, hidden, p05_own_save].join("\t") + "\n");
  return code;
}

/** Two recorded runs in a row with no rise in proven rows and no fall in census reds. Runs without a census number cannot show that. */
function stop(): number {
  const all = readFileSync(join(env("P05_STATE"), "score.tsv"), "utf8").trim().split("\n").slice(1).map(l => l.split("\t"));
  const runs = all.filter(r => /^\d+$/.test(r[7] ?? "")).slice(-3);
  if (all.length > runs.length) console.log(`${all.filter(r => !/^\d+$/.test(r[7] ?? "")).length} runs have no census number and are left out`);
  if (runs.length < 3) { console.log("fewer than three runs with a census number: go on"); return 0; }
  const stuck = runs.slice(1).every((r, i) => Number(r[2]) <= Number(runs[i]![2]) && Number(r[7]) >= Number(runs[i]![7]));
  console.log(stuck ? `stop: no progress in ${runs.slice(1).map(r => r[0]).join(" and ")}` : "go on");
  return stuck ? 1 : 0;
}

if (process.argv[1] && /score\.ts$/.test(process.argv[1])) process.exitCode = process.argv.includes("--stop") ? stop() : print().code;
