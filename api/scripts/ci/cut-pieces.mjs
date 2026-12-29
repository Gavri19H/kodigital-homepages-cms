// Cuts the long files anew by the case times of a finished full run and rewrites test-pieces.json.
// usage: node scripts/ci/cut-pieces.mjs <folder with the downloaded blob-*.json reports>
// A file over LONGEST seconds (test-seconds.json) is cut, unless test-pieces.json lists it under "whole" with the reason. The
// cuts only balance the time: which cases a piece runs follows from the case count alone (piece-runner.mjs).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readBlob } from "./read-blob.mjs";

const LONGEST = 240, MOST = 24; // a file can have one piece on each machine at most
const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const seconds = read("./test-seconds.json"), { whole } = read("./test-pieces.json");
const folder = process.argv[2], runs = new Map();
for (const path of readdirSync(folder, { recursive: true }).filter(f => /blob-[^/]*\.json$/.test(f))) {
  for (const file of readBlob(join(folder, path)).files) runs.set(file.name, [...(runs.get(file.name) ?? []), file]);
}
const timesOf = task => (task.type === "suite" && task.tasks.length ? task.tasks.flatMap(timesOf) : [(task.result?.duration ?? 0) / 1000]);
/** Where a new piece starts when none may take longer than `most`; every piece pays the file's own hooks. */
const cutsFor = (times, hooks, most) => {
  const cuts = [];
  let sum = hooks;
  times.forEach((t, i) => { if (sum + t > most) { cuts.push(i); sum = hooks; } sum += t; });
  return cuts;
};
const split = {};
for (const [name, time] of Object.entries(seconds).filter(([, s]) => s > LONGEST).sort((a, b) => b[1] - a[1])) {
  if (whole[name]) continue;
  const files = runs.get(name)?.sort((a, b) => (a.meta?.piece?.piece ?? 0) - (b.meta?.piece?.piece ?? 0));
  if (!files) throw new Error(`${name} is not in the reports`);
  const times = files.flatMap(timesOf), sum = times.reduce((a, b) => a + b, 0);
  const hooks = Math.max(0, files[0].result.duration / 1000 - timesOf(files[0]).reduce((a, b) => a + b, 0));
  // A little over the longest case, so that the small cases beside it don't get a piece of their own.
  let low = hooks + Math.max(...times) * 1.05, high = hooks + sum;
  while (high - low > 0.05) { const most = (low + high) / 2; if (cutsFor(times, hooks, most).length < Math.min(MOST, Math.ceil(time / LONGEST))) high = most; else low = most; }
  const at = cutsFor(times, hooks, high);
  if (!at.length) continue; // one case is nearly the whole file
  const share = (from, to) => (hooks + times.slice(from, to).reduce((a, b) => a + b, 0)) / (hooks + sum);
  split[name] = { cuts: at.map(i => Number((i / times.length).toFixed(6))), shares: [0, ...at].map((from, k) => Number(share(from, at[k]).toFixed(3))) };
}
const line = ([name, value]) => `    ${JSON.stringify(name)}: ${JSON.stringify(value)}`;
const block = o => `{\n${Object.entries(o).map(line).join(",\n")}\n  }`;
writeFileSync(new URL("./test-pieces.json", import.meta.url), `{\n  "whole": ${block(whole)},\n  "split": ${block(split)}\n}\n`);
