// Prints the test files of one part. Packs by measured seconds so that all parts take about the same time.
// A long file is packed in pieces, "test/x.test.ts#2/3" (test-pieces.json, run by piece-runner.mjs), each in another part.
// usage: node scripts/ci/pack.mjs <part 1..n> <n> | alone1 to alone3 | minutes <n> | check <n> (the lists the machines were given, .vitest-reports/blob-*.files, hold every test file once)
// The test scripts, test/scripts/*.test.ts, are not packed here but run in parts on machines of their own (test-scripts.json):
//   scripts <machine> <machines>
import { existsSync, readdirSync, readFileSync } from "node:fs";
const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const seconds = read("./test-seconds.json"), alone = read("./test-alone.json"), { split } = read("./test-pieces.json");
const never = ["test/dyn-look-p05-refile.test.ts", "test/dyn-look-p05-asold.test.ts"];
const all = readdirSync("test", { recursive: true }).map(f => `test/${f}`).filter(f => f.endsWith(".test.ts") && !f.startsWith("test/scripts/") && !never.includes(f)).sort();
const missing = [...alone, ...Object.keys(split)].filter(f => !all.includes(f));
if (missing.length) throw new Error(`alone list or test-pieces.json names files that are gone: ${missing}`);
const [part, count] = process.argv.slice(2), ALONE = 3;
/** [what to run, its file, its seconds] for a whole file or for each of its pieces. */
const entries = f => (split[f]?.shares ?? [1]).map((share, i, { length }) => [length > 1 ? `${f}#${i + 1}/${length}` : f, f, (seconds[f] ?? 45) * share + 1.1]);
const bins = (files, n) => {
  const out = Array.from({ length: n }, () => ({ load: 0, longest: 0, names: [], files: new Set() }));
  const rest = files.flatMap(entries).sort((a, b) => b[2] - a[2] || (a[0] < b[0] ? -1 : 1));
  for (const [name, file, cost] of rest) {
    const free = out.filter(b => !b.files.has(file));
    if (!free.length) throw new Error(`${file} has more pieces than there are parts`);
    const bin = free.reduce((a, b) => (b.load < a.load ? b : a));
    bin.names.push(name); bin.files.add(file); bin.load += cost; bin.longest = Math.max(bin.longest, cost);
  }
  return out;
};
/** "test/scripts/x.test.ts 2/3" per part, dealt out to the machines. A script that is not in test-scripts.json runs in one part. */
const scriptParts = () => {
  const plan = existsSync(new URL("./test-scripts.json", import.meta.url)) ? read("./test-scripts.json") : {};
  const here = existsSync("test/scripts") ? readdirSync("test/scripts").filter(f => f.endsWith(".test.ts")).map(f => `test/scripts/${f}`) : [];
  return [...new Set([...Object.keys(plan), ...here])].sort().flatMap(f => Array.from({ length: plan[f] ?? 1 }, (_, i) => `${f} ${i + 1}/${plan[f] ?? 1}`));
};
if (part === "scripts") {
  const machines = Number(process.argv[4]);
  console.log(scriptParts().filter((_, i) => i % machines === Number(count) - 1).join("\n"));
  process.exit();
}
const parts = bins(all.filter(f => !alone.includes(f)), Number(count)), alones = bins(alone, ALONE);
const packed = [...parts, ...alones].flatMap(b => b.names), wanted = all.flatMap(entries).map(e => e[0]);
if (packed.length !== wanted.length || new Set([...packed, ...wanted]).size !== wanted.length) throw new Error("a test file is in no part or in two");
if (part === "minutes") {
  // A part runs two entries at a time, an alone part one; none ends before its longest entry.
  const row = (name, b, lanes) => console.log(`${name}: ${(Math.max(b.load / lanes, b.longest) / 60).toFixed(1)} min, longest entry ${(b.longest / 60).toFixed(1)} min, ${b.names.length} entries`);
  parts.forEach((b, i) => row(i + 1, b, 2));
  alones.forEach((b, i) => row(`alone${i + 1}`, b, 1));
} else if (part === "check") {
  const given = Array.from({ length: Number(count) + ALONE }, (_, i) => `.vitest-reports/blob-${i + 1}-${Number(count) + ALONE}.files`)
    .flatMap(f => (existsSync(f) ? readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean) : []));
  const bad = [...wanted.filter(w => !given.includes(w)).map(w => `on no machine: ${w}`), ...given.filter((g, i) => !wanted.includes(g) || given.indexOf(g) !== i).map(g => `twice or unknown: ${g}`)];
  const dealt = (existsSync(".vitest-reports") ? readdirSync(".vitest-reports") : []).filter(f => /^scripts-\d+\.files$/.test(f)).flatMap(f => readFileSync(`.vitest-reports/${f}`, "utf8").split("\n").filter(Boolean));
  // Said, not thrown: a script does not make the run red yet (SCRIPTS_BLOCK, one-list.mjs).
  for (const s of scriptParts()) { const n = dealt.filter(d => d === s).length; if (n !== 1) console.log(`script part on ${n} machines: ${s}`); }
  if (bad.length) { console.error(bad.join("\n")); process.exitCode = 1; }
  else console.log(`${given.length} entries, every test file is on one machine`);
} else {
  const bin = part.startsWith("alone") ? alones[Number(part.slice(5)) - 1] : parts[Number(part) - 1];
  if (!bin?.names.length) throw new Error(`no part ${part}`);
  console.log(bin.names.join("\n"));
}
