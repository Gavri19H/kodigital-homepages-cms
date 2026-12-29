// usage: node scripts/ci/repeat.mjs <part 1..n> <n>: runs the unstable cases (repeat-cases.json) of this part five times, two files at a time.
import { readFileSync } from "node:fs"; import { spawn } from "node:child_process";
const [part, n] = process.argv.slice(2).map(Number), cases = JSON.parse(readFileSync(new URL("./repeat-cases.json", import.meta.url), "utf8"));
const seconds = JSON.parse(readFileSync(new URL("./test-seconds.json", import.meta.url), "utf8")), bins = Array.from({ length: n }, () => ({ load: 0, files: [] }));
for (const [f, c] of Object.entries(cases).sort((a, b) => (seconds["test/" + b[0]] ?? 45) - (seconds["test/" + a[0]] ?? 45))) { const b = bins.reduce((a, x) => x.load < a.load ? x : a); b.files.push(f); b.load += 60 + 30 * c.length; }
const jobs = bins[part - 1].files.flatMap(f => [1, 2, 3, 4, 5].map(k => [f, k])); let red = 0;
const one = ([f, k]) => new Promise(done => { const t = [...new Set(cases[f])].map(x => "^" + x.split(" > ").join(" ").replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "$").join("|");
  let out = ""; const p = spawn("npx", ["vitest", "run", "test/" + f, ...(t ? ["-t", t] : []), "--reporter=verbose", "--maxWorkers=1"], { stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
  p.on("close", code => { out = out.replace(/\x1b\[[0-9;]*m/g, ""); const sum = out.match(/^ +Tests .*$/m)?.[0].trim() ?? "NO RESULT", ran = /\d+ (passed|failed)/.test(sum); if (code || !ran) red++;
    console.log(`REPEAT ${code || !ran ? "RED" : "green"} ${f} ${k}/5 ${sum} ${out.match(/never at rest: \d+/)?.[0] ?? ""}`); if (code || !ran) console.log(out.split("\n").filter(l => !/^ +↓/.test(l)).slice(0, 160).join("\n")); done(); }); });
await Promise.all([0, 1].map(async () => { for (let j; (j = jobs.shift());) await one(j); })); console.log(`REPEAT part ${part}: ${red} red`); process.exit(red ? 1 : 0);
