// usage: node scripts/ci/repeat.mjs <part>: runs this part's [file, cases, round] of repeat-cases.json, two at a time.
import { readFileSync, writeFileSync } from "node:fs"; import { spawn } from "node:child_process";
const part = Number(process.argv[2]), jobs = JSON.parse(readFileSync(new URL("./repeat-cases.json", import.meta.url), "utf8"))[part - 1]; let red = 0;
const esc = x => x.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const one = ([f, c, k]) => new Promise(done => { const t = [...new Set(c)].map(x => x[0] === "~" ? x.slice(1) : "^" + esc(x.split(" > ").join(" ")) + "$").join("|");
  let out = ""; writeFileSync("/tmp/piece-" + k, `test/${f}#${k}/15`); const at = Date.now(), p = spawn("npx", ["vitest", "run", "test/" + f, ...(t ? ["-t", t] : []), "--config", "scripts/ci/pieces.config.ts", "--reporter=verbose", "--maxWorkers=1"], { env: { ...process.env, TEST_PIECES: "/tmp/piece-" + k }, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
  p.on("close", code => { out = out.replace(/\x1b\[[0-9;]*m/g, ""); const sum = out.match(/^ +Tests .*$/m)?.[0].trim() ?? "NO RESULT", ran = /\d+ (passed|failed)/.test(sum); if (code || !ran) red++;
    console.log(`REPEAT ${code || !ran ? "RED" : "green"} ${f} ${k}/15 ${sum} ${Math.round((Date.now() - at) / 1000)}s ${out.match(/never at rest: \d+/)?.[0] ?? ""} ${c[0] ?? ""}`); if (code || !ran) console.log(out.split("\n").filter(l => !/^ +↓/.test(l)).join("\n").slice(-16000)); done(); }); });
await Promise.all([0, 1].map(async () => { for (let j; (j = jobs.shift());) await one(j); })); console.log(`REPEAT part ${part}: ${red} red`); process.exit(red ? 1 : 0);
