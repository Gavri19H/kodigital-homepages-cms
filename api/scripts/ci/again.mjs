// Run from api after known-red.mjs found new reds and nothing else wrong. A slow machine turned three different cases
// red by time-out in run 51927960435 on a commit whose whole run had been green. So a few new reds run again: the same
// files, or the same pieces of long files, one after the other, alone on this machine, twice. Every named case has to pass both times and nothing
// else may be red. One failure here is a failure of the run. The names are printed: each is a test to repair.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative } from "node:path";

const list = ".vitest-reports/again.json", report = ".vitest-reports/again-run.json", piece = ".vitest-reports/again-part.txt";
const most = 10, times = 2;
const stop = message => { console.error(message); process.exit(1); };

if (!existsSync(list)) stop("not only new reds: nothing runs again");
const reds = JSON.parse(readFileSync(list, "utf8"));
if (!reds.length || reds.length > most) stop(`${reds.length} new reds: more than ${most} are no accident`);
const known = new Set(["test/known-red.txt", "test/may-be-red.txt"].flatMap(file => readFileSync(file, "utf8").split(/\r?\n/)).map(line => line.trim().replace(/ x\d+$/, "")));
const parts = [...new Set(reds.map(red => red.part))];

if (process.env.GITHUB_ACTIONS === "true" && spawnSync("bash", ["scripts/ci/install-browser.sh"], { stdio: "inherit" }).status !== 0) {
  stop("no browser");
}
for (let time = 1; time <= times; time++) {
  for (const part of parts) {
    const file = part.split("#")[0];
    rmSync(report, { force: true });
    writeFileSync(piece, part);
    const run = spawnSync("npx", ["vitest", "run", "--config", "scripts/ci/pieces.config.ts", "--no-file-parallelism", "--reporter=default", "--reporter=json", `--outputFile.json=${report}`, file],
      { encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, TEST_PIECES: piece } });
    const said = `${run.stdout}${run.stderr}`;
    const bad = why => stop(`${said.slice(-6000)}\nred again (time ${time}): ${why}`);
    if (!existsSync(report)) bad(`${file}: no report`);
    const results = JSON.parse(readFileSync(report, "utf8")).testResults;
    if (results.length !== 1 || relative(process.cwd(), results[0].name) !== file) bad(`${file}: another file ran`);
    const cases = results[0].assertionResults.map(c => ({ name: [file, ...c.ancestorTitles, c.title].join(" > "), status: c.status }));
    const red = cases.filter(c => c.status === "failed");
    for (const c of red) if (!known.has(c.name)) bad(c.name);
    if (/Unhandled (Error|Rejection)|Failed Suites/.test(said) || (run.status !== 0 && !(run.status === 1 && red.length))) bad(`${file}: exit ${run.status}`);
    for (const { name } of reds.filter(red => red.part === part)) {
      const same = cases.filter(c => c.name === name);
      if (!same.length || same.some(c => c.status !== "passed")) bad(name);
    }
  }
}
for (const { name } of reds) console.log(`::warning::red on a busy machine, green alone ${times} times, its test needs a repair: ${name}`);
