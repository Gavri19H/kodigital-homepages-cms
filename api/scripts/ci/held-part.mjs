import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
const part = process.env.PART, breaks = /^breaks-(\d+)$/.exec(part);
const args = ["vitest", "run", `test/dyn-look-p05-${breaks ? "item-breaks" : part}.test.ts`, "--reporter=verbose", "--reporter=json", `--outputFile.json=held-${part}.json`];
if (breaks) {
  const names = JSON.parse(readFileSync(new URL("held-groups.json", import.meta.url), "utf8"))[Number(breaks[1])];
  args.push("-t", `^(?:${names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`);
}
const run = spawnSync("npx", args, { stdio: "inherit" });
console.log(`Vitest exit code ${run.status}`);
// Reds are expected here. The run only fails when it left no report.
process.exit(existsSync(`held-${part}.json`) ? 0 : 1);
