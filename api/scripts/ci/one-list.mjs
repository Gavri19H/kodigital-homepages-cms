// Makes the ONE list of a full run (contract 28.B, B3.3), run from api after all reports are downloaded to .vitest-reports.
// WRONG, then TOO SLOW, then NOT CHECKED; one group per cause (script + why). Prints it, writes it to the run's summary and
// to one-list.md and one-list.json, and ends with 1 when something that counts is on it.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readBlob } from "./read-blob.mjs";

const DIR = ".vitest-reports/", LIMIT = 12, SHARDS = 36, MACHINES = 5, SHOWN = 5;
const text = path => (existsSync(DIR + path) ? readFileSync(DIR + path, "utf8") : "");
const lines = path => text(path).split(/\r?\n/).filter(Boolean);
/** A report that can't be read is a line on the list, never the end of it. */
const json = path => { try { return JSON.parse(text(path)); } catch { return null; } };
const one = value => String(typeof value === "string" ? value : JSON.stringify(value) ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
const needs = JSON.parse(process.env.NEEDS ?? "{}"), block = process.env.SCRIPTS_BLOCK === "true";
const jobs = lines("jobs.jsonl").flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
const all = [];
/** `counts`: it makes the run red. */
const add = (answer, script, why, name, counts = true) => all.push({ answer, script: one(script), why: one(why), name: one(name), counts });
const machine = name => {
  const job = jobs.find(j => j.name === name || j.name.endsWith(` / ${name}`));
  if (!job) return "its machine left no trace";
  const minutes = (Date.parse(job.completed_at) - Date.parse(job.started_at)) / 60000;
  return minutes >= 19.5 ? "its machine hung and was stopped at 20 minutes" : `its machine gave no report (${job.conclusion ?? job.status})`;
};

// 1. The old tests: the judges stay pack.mjs check and known-red.mjs, here their lines are only sorted.
const judge = (...args) => { const r = spawnSync(process.execPath, args, { encoding: "utf8", maxBuffer: 1 << 28 }); return { code: r.status, out: `${r.stdout}\n${r.stderr}`.split("\n").filter(l => l.trim()) }; };
const pack = judge("scripts/ci/pack.mjs", "check", String(SHARDS - 3)), reds = judge("scripts/ci/known-red.mjs");
const lost = new Set(), reason = new Map();
const visit = (task, parent = "") => {
  const name = parent ? `${parent} > ${task.name}` : task.name, error = task.result?.errors?.[0];
  if (error) reason.set(name, String(error.message ?? "").split("\n")[0]);
  for (const child of task.tasks ?? []) visit(child, name);
};
for (let i = 1; i <= SHARDS; i++) {
  const base = `blob-${i}-${SHARDS}`;
  try { readBlob(`${DIR}${base}.json`).files.forEach(f => visit(f)); } catch {
    const given = lines(base + ".files"), why = `part ${i}/${SHARDS}: ${text(base + ".json") ? "its report can't be read" : machine(`tests ${i}/${SHARDS}`)}`;
    const names = given.length ? given : judge("scripts/ci/pack.mjs", i > SHARDS - 3 ? `alone${i - SHARDS + 3}` : String(i), String(SHARDS - 3)).out;
    for (const name of names) { lost.add(name); add("NOT CHECKED", "old tests", why, name); }
  }
}
const lostFiles = new Set([...lost].map(n => n.split("#")[0]));
const lostParts = new Set(all.map(l => /^part (\d+)/.exec(l.why)?.[1]));
for (const l of [...pack.out, ...reds.out]) {
  let m;
  if (/^passed \d+, red known|every test file is on one machine$/.test(l)) continue;
  if ((m = /^script part on (\d+) machines: (.*)$/.exec(l))) add(m[1] === "0" ? "NOT CHECKED" : "WRONG", "test scripts", `on ${m[1]} machines`, m[2], block);
  else if ((m = /^on no machine: (.*)$/.exec(l))) { if (!lost.has(m[1])) add("NOT CHECKED", "old tests", "on no machine", m[1]); }
  else if ((m = /^(?:\S*blob-(\d+)-\d+\.(?:json|exit): |shard (\d+): (?:no passed case|no list of files))/.exec(l)) && lostParts.has(m[1] ?? m[2])) continue;
  else if ((m = /^(new red|file failed): (.*?)( x\d+)?$/.exec(l))) add("WRONG", "old tests", reason.get(m[2]) ?? m[1], m[2] + (m[3] ?? ""));
  else if ((m = /^shard \d+: never ran: (.*)$/.exec(l))) add("NOT CHECKED", "old tests", "given to a machine, never ran", m[1]);
  else if ((m = /^(listed \w+ not found) \(.*?\): (.*)$/.exec(l))) { if (!lostFiles.has(m[2].split(" > ")[0])) add("NOT CHECKED", "old tests", m[1], m[2]); }
  else if ((m = /^((?:new|listed) [a-z ]+): (.*)$/.exec(l))) add("WRONG", "old tests", m[1], m[2]);
  else if ((m = /^pieces of (.*?): /.exec(l))) { if (!lostFiles.has(m[1])) add("NOT CHECKED", "old tests", "pieces of a long file don't fit together", l.slice(10)); }
  else add("WRONG", "old tests", "the count of the reports", l);
}

// 2. The test scripts: the lines they wrote, and the parts that wrote none.
const sums = [], ran = new Map();
for (let i = 1; i <= MACHINES; i++) for (const l of lines(`scripts-${i}.exit`)) { const [file, part, code, seconds] = l.split(" "); ran.set(`${file} ${part}`, { code, seconds }); }
const written = existsSync(DIR) ? readdirSync(DIR).filter(f => /^found-.*\.json$/.test(f)) : [];
for (const f of written) {
  const report = json(f);
  if (!report?.sum || !Array.isArray(report.found)) { add("NOT CHECKED", f, "its report can't be read", f, block); continue; }
  sums.push(report.sum);
  for (const x of report.found) {
    if (x.answer === "RIGHT") continue;
    const name = [x.setting, x.place, x.width, x.value === undefined || x.value === null ? "" : `value ${one(x.value)}`].filter(Boolean).join(", ");
    add(["WRONG", "TOO SLOW"].includes(x.answer) ? x.answer : "NOT CHECKED", x.script, x.why || "no reason given", x.answer === "WRONG" ? `${name}: expected ${one(x.expected)}, got ${one(x.got)}` : name, block);
  }
}
const why = { "no-file": "the script isn't there", "no-time": "no time left on its machine", 124: "it hung and was stopped", 137: "it hung and was stopped" };
for (let i = 1; i <= MACHINES; i++) {
  const given = lines(`scripts-${i}.files`), job = needs.scripts && !existsSync(`${DIR}scripts-${i}.files`);
  if (job) add("NOT CHECKED", "test scripts", machine(`scripts ${i}/${MACHINES}`), `machine ${i}/${MACHINES}`, block);
  for (const name of given) {
    const [file, part] = name.split(" "), stem = file.split("/").at(-1).replace(".test.ts", ""), end = ran.get(name);
    // A script may name its report otherwise than its file; then only the end of its run is known.
    const gave = written.includes(`found-${stem}-${part.replace("/", "-")}.json`);
    if (!end) add("NOT CHECKED", stem, machine(`scripts ${i}/${MACHINES}`), name, block);
    else if (end.code !== "0") add("NOT CHECKED", stem, why[end.code] ?? `it ended with an error (${end.code})${gave ? ", its list may be short" : ""}`, name, block);
    else if (!gave) add("NOT CHECKED", stem, "gave no file", name, block);
  }
}

// 3. Types.
if (needs.types) {
  const code = text("types.exit").trim();
  if (!code) add("NOT CHECKED", "types", machine("type check"), "the whole type check");
  else if (code !== "0") {
    const found = lines("types.txt").flatMap(l => { const m = /^(.+?\(\d+,\d+\)): error (TS\d+: .*)$/.exec(l) ?? /^()error (TS\d+: .*)$/.exec(l); return m ? [m] : []; });
    for (const m of found) add("WRONG", "types", m[2], m[1] || "the project");
    if (!found.length) add("NOT CHECKED", "types", `the type check ended with ${code}`, lines("types.txt").at(-1) ?? "no output");
  }
}

// 4. Speed, two halves. In a run of deploy.yml it is a job of its own.
if (needs.speed && needs.speed.result !== "skipped") {
  const before = all.length;
  for (const half of [1, 2]) {
    const steps = json(`speed/half-${half}/steps.json`), report = json(`speed/half-${half}/report.json`);
    if (!steps) { add("NOT CHECKED", "speed", machine(`speed half ${half}/2`), `half ${half}/2`); continue; }
    for (const [id, step] of Object.entries(steps)) if (step.outcome === "failure" && id !== "audit") add("WRONG", "speed", `the step "${id}" failed`, `half ${half}/2`);
    if (!report || report.error || report.results?.length !== 7) add("NOT CHECKED", "speed", report?.error ?? "not all 7 measurements are there", `half ${half}/2`);
    for (const row of report?.results ?? []) {
      if (row.error) add("NOT CHECKED", "speed", row.error, `${row.type}, ${row.profile}`);
      for (const miss of row.failures ?? []) add("WRONG", "speed", miss.metric, `${row.type}, ${row.profile}: ${one(miss.actual)}, expected ${miss.expected}`);
    }
  }
  if (needs.speed.result !== "success" && all.length === before) add("WRONG", "speed", "the speed check failed without a line", needs.speed.result);
}

// A judge or a machine that says no without a line of its own: never silent.
const counting = script => all.some(l => l.script === script && l.counts);
if ((pack.code !== 0 || reds.code !== 0) && !counting("old tests")) add("WRONG", "old tests", "the count failed without a line", `pack ${pack.code}, count ${reds.code}`);
if (needs.shard && needs.shard.result !== "success" && !counting("old tests")) add("WRONG", "old tests", "a machine failed after its report", needs.shard.result);
if (needs.types && needs.types.result !== "success" && !counting("types")) add("WRONG", "types", "the machine failed", needs.types.result);

// 5. Time, from the start of the run until now.
const started = Date.parse(json("run.json")?.run_started_at), minutes = (Date.now() - started) / 60000;
if (!Number.isFinite(minutes)) add("NOT CHECKED", "whole run", "GitHub didn't tell when it started", "its time", false);
else if (minutes > LIMIT) add("TOO SLOW", "whole run", `longer than ${LIMIT} minutes`, `${minutes.toFixed(1)} minutes`, false);
const took = kind => {
  const t = jobs.filter(j => kind.test(j.name) && j.completed_at).map(j => (Date.parse(j.completed_at) - Date.parse(j.started_at)) / 60000);
  return t.length ? `${t.length} machines, on average ${(t.reduce((a, b) => a + b) / t.length).toFixed(1)}, slowest ${Math.max(...t).toFixed(1)} min` : "no times";
};

const red = all.some(l => l.counts), out = [`# The one list: ${red ? "RED" : "green"}`, ""];
const groups = [];
for (const answer of ["WRONG", "TOO SLOW", "NOT CHECKED"]) {
  const by = new Map();
  for (const l of all.filter(x => x.answer === answer)) { const key = `${l.script}\n${l.why}`; if (!by.has(key)) by.set(key, { answer, script: l.script, why: l.why, counts: l.counts, names: [] }); by.get(key).names.push(l.name); }
  const sorted = [...by.values()].sort((a, b) => b.counts - a.counts || b.names.length - a.names.length);
  groups.push(...sorted);
  out.push(`## ${answer}: ${sorted.reduce((n, g) => n + g.names.length, 0)} in ${sorted.length} groups`, "");
  // Names of what was not checked are all in the list; of the rest the first ones, all are in one-list.json.
  const shown = answer === "NOT CHECKED" ? 200 : SHOWN;
  for (const g of sorted) out.push(`- **${g.names.length} × ${g.script}: ${g.why}**${g.counts ? "" : " (doesn't make the run red)"}`, ...g.names.slice(0, shown).map(n => `  - \`${n.replaceAll("`", "'")}\``), ...(g.names.length > shown ? [`  - and ${g.names.length - shown} more`] : []));
  out.push("");
}
out.push("## Counted", "", `- Old tests: ${reds.out.find(l => l.startsWith("passed ")) ?? "no count"}`,
  ...sums.map(s => `- ${s.script} ${s.part}/${s.of}: reached ${s.reached}, right ${s.right}, wrong ${s.wrong}, not checked ${s.not_checked}, too slow ${s.too_slow}, ${s.seconds} s${s.note ? `, ${one(s.note)}` : ""}`),
  ...(needs.speed?.result === "skipped" ? ["- Speed: not in this list, it is a job of its own in this run"] : []),
  `- Time so far: ${Number.isFinite(minutes) ? minutes.toFixed(1) : "?"} min; tests ${took(/tests \d+\/\d+$/)}; scripts ${took(/scripts \d+\/\d+$/)}; speed ${took(/speed half/)}; types ${took(/type check$/)}`, "");
const list = out.join("\n");
console.log(list);
writeFileSync(DIR + "one-list.md", list);
writeFileSync(DIR + "one-list.json", JSON.stringify({ red, minutes, groups, sums }, null, 1));
// GitHub refuses a summary above 1 MB.
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, list.length > 300_000 ? `${list.slice(0, 300_000)}\n\nCut here; the whole list is the file one-list.` : list);
process.exitCode = red ? 1 : 0;
