import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const names = JSON.parse(readFileSync(new URL("held-groups.json", import.meta.url), "utf8"))[Number(process.argv[2])];
const pattern = `^(?:${names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`;
const run = spawnSync("npx", ["vitest", "run", "test/dyn-look-p05-item-breaks.test.ts", "--maxWorkers=1", "--reporter=verbose", "-t", pattern], { stdio: "inherit" });
process.exit(run.status ?? 1);
