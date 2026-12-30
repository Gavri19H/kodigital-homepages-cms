// node api/test/walk/way.mjs /path/to/unpacked-artifacts
import { readFileSync } from "node:fs";
import { join } from "node:path";

const folder = process.argv[2];
if (!folder) throw Error("Expected a folder containing live-way and new-way");
const presses = new Map();
for (const source of ["live", "new"]) {
  const file = join(folder, source + "-way", "steps.jsonl");
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    const action = row.action.replace(/^Save · .*/, "Save");
    if (!presses.has(action)) presses.set(action, new Map());
    const key = [source, row.width, row.pass].join("-");
    const passes = presses.get(action);
    if (passes.has(key)) throw Error("Duplicate " + key + " " + action);
    passes.set(key, row);
  }
}

function cell(passes, source, width) {
  const rows = (width === 1280 ? [1, 2, 3] : [1]).map(pass => passes.get([source, width, pass].join("-")));
  if (rows.some(row => !row)) return "missing";
  if (rows.some(row => row.failed)) return "failed";
  const median = get => rows.map(get).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
  return [
    median(row => row.ms),
    median(row => row.server.reduce((sum, call) => sum + call.rounds, 0)),
    median(row => Math.max(0, ...row.server.map(call => call.chain))),
    median(row => row.page.sum),
  ].join(" / ");
}

console.log("| Press · ms / rounds / max chain / page long-task ms | 1280 median live | 1280 median new | 390 live | 390 new |");
console.log("|---|---:|---:|---:|---:|");
for (const [action, passes] of presses) {
  const cells = [1280, 390].flatMap(width => ["live", "new"].map(source => cell(passes, source, width)));
  console.log("| " + [action, ...cells].join(" | ") + " |");
}
