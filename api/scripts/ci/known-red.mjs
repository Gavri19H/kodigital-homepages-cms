// Run from api after downloading all shard artifacts.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { readBlob } from "./read-blob.mjs";

const shardCount = 36;
const again = ".vitest-reports/again.json"; // the new reds, for again.mjs: only written when nothing else is wrong
rmSync(again, { force: true });
let failures = 0;
function fail(message) {
  console.error(message);
  process.exitCode = 1;
  failures++;
}

function readList(path) {
  const entries = new Map();
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const suffix = / x(\d+)$/.exec(line);
    const count = suffix ? Number(suffix[1]) : 1;
    const name = suffix ? line.slice(0, suffix.index) : line;
    if (!name.includes(" > ") || !Number.isSafeInteger(count) || count < 1) {
      fail(`invalid entry in ${path}: ${line}`);
    } else if (entries.has(name)) {
      fail(`duplicate in ${path}: ${name}`);
    } else {
      entries.set(name, count);
    }
  }
  return entries;
}

const reds = readList("test/known-red.txt");
const skips = readList("test/known-skip.txt");
// Rare or cosmetic faults that the owner lets a release go live with (30 Dec, O149): named one by one, red or green, checked in
// live right after the release and repaired in the next one. Never more than five.
const open = readList("test/may-be-red.txt");
if (open.size > 5) fail(`${open.size} names in test/may-be-red.txt: five at most`);
for (const name of reds.keys()) {
  if (skips.has(name)) fail(`on both lists: ${name}`);
}
for (const name of open.keys()) if (reds.has(name) || skips.has(name)) fail(`on two lists: ${name}`);

const cases = new Map();
const { split } = JSON.parse(readFileSync("scripts/ci/test-pieces.json", "utf8"));
const pieces = new Map(Object.keys(split).map(name => [name, []]));
let fileCount = 0;
let passed = 0;
let failed = 0;

// As in piece-runner.mjs: a describe without a case counts as one.
const countCases = tasks => tasks.reduce((n, t) => n + (t.type === "suite" && t.tasks.length ? countCases(t.tasks) : 1), 0);

const ranIn = new Map(); // a red case -> the file, or the piece of it, that it ran in, as pack.mjs writes it
let part = "";
function visit(task, parent = "") {
  if (typeof task.name !== "string") throw Error("missing task name");
  const name = parent ? `${parent} > ${task.name}` : task.name;
  const state = task.result?.state ?? task.mode;
  if (task.type === "suite") {
    const before = failed;
    for (const child of task.tasks) visit(child, name);
    // A red child also marks its ancestors failed. Only direct errors or
    // unexplained suite failures are independent of those red cases.
    if (task.result?.errors?.length || (state === "fail" && failed === before)) {
      fail(`file failed: ${name}`);
    }
    return;
  }
  if (task.type !== "test") throw Error(`unknown task: ${name}`);
  const counts = cases.get(name) ?? { pass: 0, red: 0, skip: 0 };
  cases.set(name, counts);
  if (state === "pass") {
    counts.pass++;
    passed++;
  } else if (state === "fail") {
    counts.red++;
    ranIn.set(name, part);
    failed++;
  } else if (state === "skip" || state === "todo") {
    if (/^test\/dyn-look-/.test(name)) fail(`look case skipped: ${name}`);
    counts.skip++;
  } else {
    fail(`incomplete case: ${name}`);
  }
}

for (let i = 1; i <= shardCount; i++) {
  const base = `.vitest-reports/blob-${i}-${shardCount}`;
  const beforePass = passed;
  const beforeFail = failed;
  try {
    const { files, errors } = readBlob(base + ".json");
    if (errors.length) fail(`shard ${i}: ${errors.length} unhandled errors`);
    // Vitest passes over a file that is excluded or gone without a word. What the part was given has to be in its report.
    const given = readFileSync(base + ".files", "utf8").split(/\r?\n/).filter(Boolean).map(line => line.split("#")[0]);
    if (!given.length) fail(`shard ${i}: no list of files`);
    for (const name of given) if (!files.some(file => file.name === name)) fail(`shard ${i}: never ran: ${name}`);
    for (const file of files) {
      if (file.type !== "suite") throw Error("invalid file task");
      if (file.meta?.piece || pieces.has(file.name)) {
        pieces.set(file.name, [...(pieces.get(file.name) ?? []), { ...file.meta?.piece, found: countCases(file.tasks) }]);
      } else {
        fileCount++;
      }
      part = file.meta?.piece ? `${file.name}#${file.meta.piece.piece}/${file.meta.piece.pieces}` : file.name;
      visit(file);
    }
  } catch (error) {
    fail(`${base}.json: ${error.message}`);
  }
  if (passed === beforePass) fail(`shard ${i}: no passed case`);
  try {
    const code = readFileSync(base + ".exit", "utf8").trim();
    if (!/^(0|[1-9]\d*)$/.test(code)) throw Error("invalid exit code");
    if (code !== "0" && (failed === beforeFail || code !== "1")) {
      fail(`shard ${i}: unexpected exit ${code}`);
    }
  } catch (error) {
    fail(`${base}.exit: ${error.message}`);
  }
}

// Every piece of every split file has to be here exactly once, cut from the same list of cases, without a gap or an overlap.
for (const [name, got] of pieces) {
  const count = (split[name]?.cuts.length ?? 0) + 1;
  got.sort((a, b) => a.piece - b.piece);
  if (got.length !== count || got.some((p, i) => p.piece !== i + 1 || p.pieces !== count)) {
    fail(`pieces of ${name}: expected 1 to ${count}, found ${got.map(p => p.piece ?? "the whole file").join(", ") || "none"}`);
  } else if (got.some(p => p.cases !== got[0].cases || p.names !== got[0].names)) {
    fail(`pieces of ${name}: collected different cases (${got.map(p => p.cases).join(", ")})`);
  } else if (got.some((p, i) => p.from !== (got[i - 1]?.to ?? 0) || p.found !== p.to - p.from) || got.at(-1).to !== got[0].cases) {
    fail(`pieces of ${name}: ${got.map(p => `${p.found} cases for ${p.from} to ${p.to}`).join(", ")} of ${got[0].cases}`);
  }
  if (got.length) fileCount++;
}

const newReds = [];
function compare(list, kind, label) {
  let known = 0;
  let extra = 0;
  for (const [name, counts] of cases) {
    const expected = list.get(name) ?? 0;
    const actual = counts[kind];
    known += Math.min(actual, expected);
    if (kind === "red" && actual === 1 && open.has(name)) {
      console.log(`::warning::goes live red, check it in live and repair it in the next release: ${name}`);
      continue;
    }
    if (actual > expected) {
      extra += actual - expected;
      fail(`new ${label}: ${name}${actual > 1 ? " x" + actual : ""}`);
      if (kind === "red") newReds.push({ name, part: ranIn.get(name) });
    }
  }
  for (const [name, expected] of list) {
    const counts = cases.get(name);
    if (counts && kind === "red" && counts.pass) fail(`listed red passed: ${name}`);
    if (counts && kind === "red" && counts.skip) fail(`listed red skipped: ${name}`);
    if (counts && kind === "skip" && (counts.pass || counts.red)) fail(`listed skip ran: ${name}`);
    const found = counts ? counts.pass + counts.red + counts.skip : 0;
    if (found < expected) fail(`listed ${label} not found (expected ${expected}, found ${found}): ${name}`);
  }
  return { known, extra };
}

for (const name of open.keys()) if (!cases.has(name) || cases.get(name).skip) fail(`in may-be-red.txt but it did not run: ${name}`);
const red = compare(reds, "red", "red");
const skip = compare(skips, "skip", "skip");
console.log(`passed ${passed}, red known ${red.known}, red new ${red.extra}, skipped known ${skip.known}, skipped new ${skip.extra}, files ${fileCount}`);
if (newReds.length && failures === newReds.length) writeFileSync(again, JSON.stringify(newReds));
