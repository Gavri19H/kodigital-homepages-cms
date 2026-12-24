import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { afterAll, beforeAll, expect, it } from "vitest";

const api = join(import.meta.dirname, "..");
const script = join(api, "scripts/ci/known-red.mjs");
let root: string;
let reports: string;
/** The number of machines, from the one place that says it. */
const MACHINES = Number(/shardCount = (\d+)/.exec(readFileSync(new URL("../scripts/ci/known-red.mjs", import.meta.url), "utf8"))![1]);
const blob = (n: number) => join(reports, `blob-${n}-${MACHINES}`);
const red = "test/mixed.test.mjs > group > red";
const skip = "test/mixed.test.mjs > group > held";
const green = "test/mixed.test.mjs > group > green";
const twice = "test/repeat.test.mjs > same";
const fail = '() => { throw Error("failed") }';
const pass = 'it("ok", () => {});';

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

beforeAll(async () => {
  root = mkdtempSync(join(api, ".ci-known-red-"));
  reports = join(root, ".vitest-reports");
  mkdirSync(join(root, "test"));
  mkdirSync(join(root, "scripts/ci"), { recursive: true });
  writeFileSync(join(root, "scripts/ci/test-pieces.json"), '{ "split": {} }'); // the pieces have their own test, ci-pieces.test.ts
  const fixtures: Record<string, string> = {
    mixed: `describe("group", () => {
      it("green", () => {});
      it("red", ${fail});
      it.skip("held", () => {});
    });`,
    load: 'throw Error("collection failed");',
    hook: `${pass} afterAll(${fail});`,
    both: `${pass} describe("inner", () => { it("red", ${fail}); afterAll(${fail}); });`,
    sibling: `${pass} it("red", ${fail}); describe("inner", () => { ${pass} });`,
    repeat: `${pass} it("same", ${fail}); it("same", ${fail});`,
    onlyRed: `it("alone", ${fail});`,
    pending: `${pass} describe.skip("group", () => it("child", () => {})); it.todo("later");`,
  };
  for (let i = 2; i <= MACHINES; i++) fixtures[`pass${i}`] = pass;
  for (const [name, body] of Object.entries(fixtures)) {
    writeFileSync(join(root, `test/${name}.test.mjs`),
      `import { afterAll, describe, it } from "@vitest/runner";\n${body}\n`);
  }

  // Isolate Vitest's collector from this test in a thread. Run the tiny files
  // once, serially, and let the installed blob reporter write each result.
  const writer = join(root, "fixtures.mjs");
  writeFileSync(writer, `
    import { workerData } from "node:worker_threads";
    import { join } from "node:path";
    import { startTests } from "@vitest/runner";
    import { ReportersMap, version } from "vitest/node";
    const root = import.meta.dirname;
    const config = { root, setupFiles: [], tags: [], sequence: { hooks: "stack" },
      testTimeout: 5000, hookTimeout: 10000, maxConcurrency: 1, retry: 0 };
    const files = await startTests(workerData.map(name => join(root, "test", name + ".test.mjs")),
      { config, importFile: path => import(path) });
    async function report(name, task, errors = [], reportedVersion = version) {
      const reporter = new ReportersMap.blob({ outputFile: name + ".json" });
      reporter.onInit({ config, version: reportedVersion, projects: [], logger: { log() {} } });
      await reporter.onTestRunEnd([{ task }], errors);
    }
    for (const [index, task] of files.entries()) {
      const name = workerData[index];
      if (name !== "sibling") await report(name, task);
      if (name === "mixed") {
        await report("unhandled", task, [new Error("unhandled")]);
        await report("otherVersion", task, [], version + "-other");
      }
      if (name === "sibling") {
        const inner = task.tasks.find(child => child.name === "inner");
        const result = inner.result;
        inner.result = { state: "fail" };
        await report("failedSuite", task);
        inner.result = result;
        delete inner.tasks[0].result;
        await report("incomplete", task);
      }
    }
  `);
  const worker = new Worker(writer, { workerData: Object.keys(fixtures) });
  expect(await once(worker, "exit")).toEqual([0]);
});

function check({ fixture = "mixed", reds = red, skips = skip, exit = "1", count = MACHINES,
  corrupt, missing, omitExit = false, given }: {
  fixture?: string; reds?: string; skips?: string; exit?: string; count?: number;
  corrupt?: string; missing?: number; omitExit?: boolean; given?: string[];
} = {}) {
  writeFileSync(join(root, "test/known-red.txt"), `# reds\n\n${reds}\n`);
  writeFileSync(join(root, "test/known-skip.txt"), `# skips\n${skips}\n`);
  rmSync(reports, { recursive: true, force: true });
  mkdirSync(reports);
  for (let i = 1; i <= count; i++) {
    const name = i === 1 ? fixture : `pass${i}`;
    if (i !== missing) copyFileSync(join(root, name + ".json"), blob(i) + ".json");
    const file = ({ unhandled: "mixed", otherVersion: "mixed", failedSuite: "sibling", incomplete: "sibling" } as Record<string, string>)[name] ?? name;
    writeFileSync(blob(i) + ".files", (i === 1 && given ? given : [`test/${file}.test.mjs`]).join("\n"));
    if (i !== 1 || !omitExit) writeFileSync(blob(i) + ".exit", (i === 1 ? exit : "0") + "\n");
  }
  if (corrupt !== undefined) writeFileSync(blob(1) + ".json", corrupt);
  const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  if (result.error) throw result.error;
  return { code: result.status, output: result.stdout + result.stderr };
}

function rejects(options: Parameters<typeof check>[0], ...messages: string[]) {
  const { code, output } = check(options);
  expect(code, output).toBe(1);
  for (const message of messages) expect(output).toContain(message);
}

it("accepts an exact match and counts all shards", () => {
  const { code, output } = check();
  expect(code, output).toBe(0);
  expect(output).toContain(`passed ${MACHINES}, red known 1, red new 0, skipped known 1, skipped new 0, files ${MACHINES}`);
});
it("rejects a file that never ran", () => {
  rejects({ given: ["test/mixed.test.mjs", "test/pass3.test.mjs"] }, "shard 1: never ran: test/pass3.test.mjs");
  rejects({ given: [] }, "shard 1: no list of files");
});
it("names an extra red", () => rejects({ reds: "" }, red, "red new 1"));
it("rejects a listed red that passed", () => rejects({ reds: red + "\n" + green }, green, "passed"));
it("names both sides of a rename", () => rejects({ reds: red + " old" }, "new red: " + red + "\n", red + " old", "not found"));
it("rejects a listed red that was skipped", () =>
  rejects({ reds: red + "\n" + skip, skips: "" }, "listed red skipped: " + skip, "skipped new 1"));
it("rejects an unhandled error alongside a known red", () =>
  rejects({ fixture: "unhandled" }, "shard 1: 1 unhandled errors"));
it("rejects exit 137 alongside a known red", () =>
  rejects({ exit: "137" }, "shard 1: unexpected exit 137"));
it("rejects a case without a result alongside a known red", () =>
  rejects({ fixture: "incomplete", reds: "test/sibling.test.mjs > red", skips: "" },
    "incomplete case: test/sibling.test.mjs > inner > ok"));
it("rejects a failed suite without errors or red children alongside a known red", () =>
  rejects({ fixture: "failedSuite", reds: "test/sibling.test.mjs > red", skips: "" },
    "file failed: test/sibling.test.mjs > inner"));
it("rejects a report from another Vitest version alongside a known red", () =>
  rejects({ fixture: "otherVersion" }, `blob-1-${MACHINES}.json: incompatible or empty blob`));
it("rejects a file that cannot load", () => rejects({ fixture: "load", reds: "", skips: "" }, "file failed: test/load.test.mjs"));
it("rejects a file hook failure with only passing cases", () =>
  rejects({ fixture: "hook", reds: "", skips: "" }, "file failed: test/hook.test.mjs"));
it("detects a suite hook failure alongside a known red", () =>
  rejects({ fixture: "both", reds: "test/both.test.mjs > inner > red", skips: "" }, "file failed: test/both.test.mjs > inner"));
it("rejects an empty report", () => rejects({ corrupt: "" }, `blob-1-${MACHINES}.json`));
it("rejects an unreadable report", () => rejects({ corrupt: "[" }, `blob-1-${MACHINES}.json`));
it("requires a result even with an exit file", () => rejects({ missing: 6 }, `blob-6-${MACHINES}.json`));
it("rejects a run with the last machine missing", () => rejects({ count: MACHINES - 1 }, `blob-${MACHINES}-${MACHINES}.json`, `blob-${MACHINES}-${MACHINES}.exit`));
it("requires a valid exit code", () => {
  rejects({ omitExit: true }, `blob-1-${MACHINES}.exit`);
  rejects({ exit: "" }, `blob-1-${MACHINES}.exit`);
});
it("rejects a nonzero exit without a red case", () =>
  rejects({ fixture: "pass2", reds: "", skips: "" }, "shard 1", "exit 1"));
it("requires a pass in each shard", () =>
  rejects({ fixture: "onlyRed", reds: "test/onlyRed.test.mjs > alone", skips: "" }, "shard 1", "no passed case"));
it("names a new skip", () => rejects({ skips: "" }, skip, "skipped new 1"));
it("rejects a listed skip that ran", () => rejects({ skips: skip + "\n" + green }, green, "ran"));
it("rejects a missing skip", () => rejects({ skips: skip + " old" }, skip + " old", "not found"));
it("counts skipped suites and todo cases", () => {
  const result = check({ fixture: "pending", exit: "0", reds: "",
    skips: "test/pending.test.mjs > group > child\ntest/pending.test.mjs > later" });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("skipped known 2");
});
it("counts repeated names exactly", () => {
  const options = { fixture: "repeat", skips: "" };
  const result = check({ ...options, reds: twice + " x2" });
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain("red known 2");
  rejects({ ...options, reds: twice }, twice, "red new 1");
  rejects({ ...options, reds: twice + " x3" }, twice, "not found");
});
it("rejects duplicate entries on either list", () => {
  rejects({ reds: red + "\n" + red }, "duplicate", red);
  rejects({ skips: skip + "\n" + skip }, "duplicate", skip);
});
it("rejects the same name on both lists", () => rejects({ skips: skip + "\n" + red }, "both lists", red));
