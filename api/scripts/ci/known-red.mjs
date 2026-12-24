// Run from api after downloading all shard artifacts.
import { readFileSync } from "node:fs";
import vitest from "vitest/package.json" with { type: "json" };

const shardCount = 17;
function fail(message) {
  console.error(message);
  process.exitCode = 1;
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

// Vitest 4's BlobReporter writes a flatted table. Strings *inside* table
// objects and arrays are indices. Resolve each slot once, including cycles.
function readBlob(path) {
  const table = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(table) || !Array.isArray(table[0])) throw Error("invalid blob");
  for (const item of table) {
    if (typeof item === "string") continue;
    for (const key of Object.keys(item)) {
      const ref = item[key];
      if (typeof ref !== "string") continue;
      if (!/^\d+$/.test(ref) || !Object.hasOwn(table, ref)) throw Error("invalid blob reference");
      item[key] = table[ref];
    }
  }
  const [version, files, errors] = table[0];
  if (version !== vitest.version || !Array.isArray(files) || !files.length || !Array.isArray(errors)) {
    throw Error("incompatible or empty blob");
  }
  return { files, errors };
}

const reds = readList("test/known-red.txt");
const skips = readList("test/known-skip.txt");
for (const name of reds.keys()) {
  if (skips.has(name)) fail(`on both lists: ${name}`);
}

const cases = new Map();
let fileCount = 0;
let passed = 0;
let failed = 0;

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
    failed++;
  } else if (state === "skip" || state === "todo") {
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
    for (const file of files) {
      if (file.type !== "suite") throw Error("invalid file task");
      fileCount++;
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

function compare(list, kind, label) {
  let known = 0;
  let extra = 0;
  for (const [name, counts] of cases) {
    const expected = list.get(name) ?? 0;
    const actual = counts[kind];
    known += Math.min(actual, expected);
    if (actual > expected) {
      extra += actual - expected;
      fail(`new ${label}: ${name}${actual > 1 ? " x" + actual : ""}`);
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

const red = compare(reds, "red", "red");
const skip = compare(skips, "skip", "skip");
console.log(`passed ${passed}, red known ${red.known}, red new ${red.extra}, skipped known ${skip.known}, skipped new ${skip.extra}, files ${fileCount}`);
