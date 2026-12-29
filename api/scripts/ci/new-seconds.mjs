// Takes over the seconds each test file really needed. usage: node scripts/ci/new-seconds.mjs <folder with the downloaded blob-* folders of a complete run>
import { readFileSync, writeFileSync, readdirSync } from "node:fs"; import { readBlob } from "./read-blob.mjs";
const d = process.argv[2], sum = {}, old = JSON.parse(readFileSync(new URL("./test-seconds.json", import.meta.url), "utf8"));
for (const b of readdirSync(d)) for (const f of readdirSync(`${d}/${b}`).filter(f => f.endsWith(".json"))) for (const x of readBlob(`${d}/${b}/${f}`).files) {
  const n = x.filepath.replace(/^.*\/api\//, ""), s = ((x.result?.duration ?? 0) + (x.collectDuration ?? 0) + (x.setupDuration ?? 0) + (x.prepareDuration ?? 0) + (x.environmentLoad ?? 0)) / 1000; sum[n] = (sum[n] ?? 0) + s; }
let more = 0; const far = [];
for (const [n, s] of Object.entries(sum)) { const o = old[n]; if (o === undefined || Math.abs(o - s) > 15) { far.push([n, o, Math.round(s)]); more++; } old[n] = Math.max(1, Math.round(s * 10) / 10); }
writeFileSync(new URL("./test-seconds.json", import.meta.url), JSON.stringify(Object.fromEntries(Object.entries(old).sort()), null, 0).replace(/,"/g, ',\n"') + "\n");
console.log(Object.keys(sum).length, "files,", more, "far off"); console.log(far.sort((a, b) => b[2] - a[2]).slice(0, 12).map(x => x.join(" ")).join("\n"));
