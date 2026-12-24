// Prints the test files of one part. Packs by measured seconds so that all parts take about the same time.
// usage: node scripts/ci/pack.mjs <part 1..n> <n> | alone1 | alone2
import { readdirSync, readFileSync } from "node:fs";
const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const seconds = read("./test-seconds.json"), alone = read("./test-alone.json");
const never = ["test/dyn-look-p05-refile.test.ts", "test/dyn-look-p05-asold.test.ts"];
const all = readdirSync("test", { recursive: true }).map(f => `test/${f}`).filter(f => f.endsWith(".test.ts") && !never.includes(f)).sort();
const missing = alone.filter(f => !all.includes(f));
if (missing.length) throw new Error(`alone list names files that are gone: ${missing}`);
const [part, count] = process.argv.slice(2);
const bins = (files, n) => {
  const out = Array.from({ length: n }, () => ({ load: 0, files: [] }));
  const rest = files.map(f => [f, (seconds[f] ?? 0.5) + 0.7]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (const [file, cost] of rest) { const bin = out.reduce((a, b) => (b.load < a.load ? b : a)); bin.files.push(file); bin.load += cost; }
  return out.map(b => b.files);
};
const parts = bins(all.filter(f => !alone.includes(f)), Number(count)), alones = bins(alone, 2);
if (new Set([...parts, ...alones].flat()).size !== all.length || [...parts, ...alones].flat().length !== all.length) throw new Error("a test file is in no part or in two");
const files = part.startsWith("alone") ? alones[Number(part.slice(5)) - 1] : parts[Number(part) - 1];
if (!files?.length) throw new Error(`no part ${part}`);
console.log(files.join("\n"));
