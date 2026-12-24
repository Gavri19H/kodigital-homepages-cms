// Prints the test files of one part. Packs by measured seconds so that all parts take about the same time.
// usage: node scripts/ci/pack.mjs <part 1..n> <n> | alone
import { readdirSync, readFileSync } from "node:fs";
const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const seconds = read("./test-seconds.json"), alone = read("./test-alone.json");
const never = ["test/dyn-look-p05-refile.test.ts", "test/dyn-look-p05-asold.test.ts"];
const all = readdirSync("test", { recursive: true }).map(f => `test/${f}`).filter(f => f.endsWith(".test.ts") && !never.includes(f)).sort();
const missing = alone.filter(f => !all.includes(f));
if (missing.length) throw new Error(`alone list names files that are gone: ${missing}`);
const [part, count] = process.argv.slice(2);
if (part === "alone") console.log(alone.join("\n"));
else {
  const bins = Array.from({ length: Number(count) }, () => ({ load: 0, files: [] }));
  const rest = all.filter(f => !alone.includes(f)).map(f => [f, (seconds[f] ?? 0.5) + 0.7]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (const [file, cost] of rest) { const bin = bins.reduce((a, b) => (b.load < a.load ? b : a)); bin.files.push(file); bin.load += cost; }
  if (bins.reduce((n, b) => n + b.files.length, 0) + alone.length !== all.length) throw new Error("a test file is in no part");
  console.log(bins[Number(part) - 1].files.join("\n"));
}
