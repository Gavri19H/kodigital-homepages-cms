// The full test run cuts long test files into pieces that run on different machines (scripts/ci: pack.mjs, pieces.config.ts,
// piece-runner.mjs, known-red.mjs). Here a small copy of that run: real Vitest runs of fixture files, whole and in pieces.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error A plain script without a declaration file.
import { readBlob } from "../scripts/ci/read-blob.mjs";

const API = join(import.meta.dirname, ".."), VITEST = join(API, "node_modules/vitest/vitest.mjs"), TIMEOUT = 120_000;
interface Task { name: string; type: string; mode: string; tasks?: Task[]; result?: { state?: string }; meta?: { piece?: Record<string, unknown> } }

// Every way to write a case that a cut could harm. Each hook and each case leaves a line in the log.
const KINDS = `
import { appendFileSync } from "node:fs";
import { basename } from "node:path";
import { afterAll, beforeAll, describe, it } from "vitest";
const log = line => appendFileSync(process.env.PIECES_LOG, basename(import.meta.filename) + " " + line + "\\n");
const hooks = name => { beforeAll(() => log("before " + name)); afterAll(() => log("after " + name)); };
const ran = ({ task }) => log("ran " + task.suite?.name);
let tries = 0;
hooks("file");
describe("first", () => { hooks("first"); it("a", ran); it("same", ran); it("same", ran); });
it.each([1, 2])("number %i", () => {});
describe("outer", () => {
  hooks("outer");
  describe.each(["x", "y"])("inner %s", name => { hooks("inner " + name); it("a", ran); it("b", ran); });
  it("last", ran);
});
describe("held", () => { hooks("held"); it.skip("one", ran); it.todo("two"); it("three", ran); });
describe.skip("off", () => { hooks("off"); it("one", ran); it("two", ran); });
describe.concurrent("together", () => { hooks("together"); it("a", ran); it("b", ran); it("c", ran); });
it("second try", { retry: 1 }, () => { if (!tries++) throw Error("first try"); });
it("red", () => { throw Error("red"); });
it.todo("later");
`;
const ONLY = `
import { describe, it } from "vitest";
it("out", () => {}); it.only("in", () => {});
describe("some", () => { it("out", () => {}); it.only("in", () => {}); });
describe.only("all", () => { it("a", () => {}); it("b", () => {}); });
describe("none", () => { it("a", () => {}); it("b", () => {}); });
`;
// A file that collects other cases on another machine.
const GROWS = `
import { it } from "vitest";
for (const name of ["a", "b", ...(process.env.GROWN ?? "c").split(",")]) it(name, () => {});
`;
const FILES: Record<string, { body: string; cuts: number[] }> = {
  "test/kinds2.test.mjs": { body: KINDS, cuts: [0.5] },
  "test/kinds3.test.mjs": { body: KINDS, cuts: [0.09, 0.45] },
  "test/kinds5.test.mjs": { body: KINDS, cuts: [0.2, 0.45, 0.54, 0.8] },
  "test/only.test.mjs": { body: ONLY, cuts: [0.3, 0.6] },
  "test/grows.test.mjs": { body: GROWS, cuts: [0.5] },
};
const NAMES = Object.keys(FILES), PASS = "test/pass.test.mjs";
let root = "", whole: ReturnType<typeof vitest>, pieces: ReturnType<typeof vitest>[];
const at = (...path: string[]) => join(root, ...path);

/** Runs Vitest as tests-shards.yml does, on lines as pack.mjs prints them; without `packed`, with the usual settings. */
function vitest(report: string, lines: string[], packed = true, env: Record<string, string> = {}) {
  writeFileSync(at(report + ".txt"), lines.join("\n") + "\n");
  writeFileSync(at(report + ".log"), "");
  const run = spawnSync(process.execPath, [VITEST, "run", ...(packed ? ["--config", "scripts/ci/pieces.config.ts"] : []), "--configLoader", "runner", "--no-cache",
    "--maxWorkers", "1", "--reporter=blob", `--outputFile.blob=${report}.json`, ...lines.map(line => line.split("#")[0]!)],
    { cwd: root, encoding: "utf8", env: { ...process.env, ...(packed && { TEST_PIECES: at(report + ".txt") }), PIECES_LOG: at(report + ".log"), ...env } });
  const files = readBlob(at(report + ".json")).files as Task[], log = readFileSync(at(report + ".log"), "utf8").trim().split("\n");
  return { report, code: run.status, cases: (name: string) => files.filter(f => f.name === name).flatMap(f => results(f)), log: (name: string) => log.filter(l => l.startsWith(name.slice(5))), order: log };
}
const results = (task: Task, parent = ""): string[] => {
  const name = parent ? `${parent} > ${task.name}` : task.name;
  return task.type === "test" ? [`${name} = ${task.result?.state ?? task.mode}`] : task.tasks!.flatMap(t => results(t, name));
};
const piecesOf = (name: string) => pieces.slice(0, FILES[name]!.cuts.length + 1);

beforeAll(() => {
  root = mkdtempSync(join(API, ".ci-pieces-"));
  mkdirSync(at("test"));
  cpSync(join(API, "scripts/ci"), at("scripts/ci"), { recursive: true });
  writeFileSync(at("vitest.config.ts"), 'export default { test: { include: ["test/*.test.mjs"], allowOnly: true, fileParallelism: false } };\n');
  for (const [name, { body }] of Object.entries(FILES)) writeFileSync(at(name), body);
  writeFileSync(at(PASS), 'import { it } from "vitest";\nit("ok", () => {});\n');
  writeFileSync(at("scripts/ci/test-pieces.json"), JSON.stringify({ whole: {}, split: Object.fromEntries(NAMES.map(name => [name, { cuts: FILES[name]!.cuts }])) }));
  whole = vitest("whole", NAMES, false);
  pieces = [1, 2, 3, 4, 5].map(k => vitest(`piece${k}`, NAMES.filter(name => FILES[name]!.cuts.length + 1 >= k).map(name => `${name}#${k}/${FILES[name]!.cuts.length + 1}`).reverse()));
  vitest("pass", [PASS]);
}, TIMEOUT);
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

describe("the pieces of a file", () => {
  it("the fixture has what a cut could harm", () => {
    const all = whole.cases("test/kinds5.test.mjs");
    expect(all).toHaveLength(21);
    expect(all.filter(c => c.includes("first > same"))).toHaveLength(2);
    for (const state of ["pass", "fail", "skip", "todo"]) expect(all.some(c => c.endsWith(`= ${state}`)), state).toBe(true);
    expect(whole.cases("test/only.test.mjs").filter(c => c.endsWith("= pass"))).toHaveLength(4);
  });
  it.each(NAMES)("%s: together they are the whole file, by name, result, count and order", name => {
    expect(piecesOf(name).flatMap(p => p.cases(name))).toEqual(whole.cases(name));
    for (const p of piecesOf(name)) expect(p.cases(name).length, p.report).toBeGreaterThan(0);
  });
  it.each(NAMES.filter(name => name.includes("kinds")))("%s: the hooks of a describe run in a piece exactly when one of its cases runs there", name => {
    for (const p of [whole, ...piecesOf(name)]) {
      const log = p.log(name).map(l => l.slice(name.length - 4)), hooks = (when: string) => log.filter(l => l.startsWith(when + " ")).map(l => l.slice(when.length + 1)).sort();
      const inside = new Set(log.filter(l => l.startsWith("ran ")).map(l => l.slice(4)));
      if ([...inside].some(s => s.startsWith("inner"))) inside.add("outer");
      expect(hooks("before"), p.report).toEqual([...inside, "file"].sort());
      expect(hooks("after"), p.report).toEqual(hooks("before"));
    }
  });
  it("a part runs its files in the packed order", () => {
    const first = [...new Set(pieces[0]!.order.map(l => l.split(" ")[0]))];
    expect(first).toEqual(["kinds5.test.mjs", "kinds3.test.mjs", "kinds2.test.mjs"]);
  });
  it("a file that is packed whole runs whole", () => {
    expect(vitest("unsplit", [NAMES[4]!]).cases(NAMES[4]!)).toEqual(whole.cases(NAMES[4]!));
  }, TIMEOUT);
});

/** The number of machines, from the one place that says it; three of them run the files that need a machine alone. */
const MACHINES = Number(/shardCount = (\d+)/.exec(readFileSync(join(API, "scripts/ci/known-red.mjs"), "utf8"))![1]), ALONE = 3;

describe("the merged result", () => {
  /** The merge step over these reports; the other parts hold one passed case each. */
  const merge = (reports: string[], change?: (blob: string) => string) => {
    const states = (state: RegExp) => {
      const names = NAMES.flatMap(name => whole.cases(name)).filter(c => state.test(c)).map(c => c.replace(/ = \w+$/, ""));
      return [...new Set(names)].map(n => `${n} x${names.filter(m => m === n).length}`).join("\n");
    };
    writeFileSync(at("test/known-red.txt"), states(/ = fail$/));
    writeFileSync(at("test/may-be-red.txt"), "# none\n");
    writeFileSync(at("test/known-skip.txt"), states(/ = (skip|todo)$/));
    rmSync(at(".vitest-reports"), { recursive: true, force: true });
    mkdirSync(at(".vitest-reports"));
    for (let i = 0; i < MACHINES; i++) {
      const text = readFileSync(at((reports[i] ?? "pass") + ".json"), "utf8"), red = reports[i] && /"state":"fail"|"fail"/.test(text);
      writeFileSync(at(`.vitest-reports/blob-${i + 1}-${MACHINES}.json`), i === 0 && change ? change(text) : text);
      writeFileSync(at(`.vitest-reports/blob-${i + 1}-${MACHINES}.exit`), red ? "1" : "0");
      cpSync(at((reports[i] ?? "pass") + ".txt"), at(`.vitest-reports/blob-${i + 1}-${MACHINES}.files`));
    }
    const run = spawnSync(process.execPath, [at("scripts/ci/known-red.mjs")], { cwd: root, encoding: "utf8" });
    return { code: run.status, output: run.stdout + run.stderr };
  };
  const ALL = ["piece1", "piece2", "piece3", "piece4", "piece5"];
  /** Red, and one of the reasons is this one. */
  const red = (result: ReturnType<typeof merge>, reason: string) => { expect(result.code, result.output).toBe(1); expect(result.output).toContain(reason); };

  it("all pieces → green, no new skip, and a split file counts once", () => {
    const { code, output } = merge(ALL);
    expect(code, output).toBe(0);
    expect(output).toContain(`red new 0, skipped known 19, skipped new 0, files ${MACHINES}`);
  });
  it("a lost piece → red", () => red(merge(ALL.slice(0, 4)), "pieces of test/kinds5.test.mjs: expected 1 to 5, found 1, 2, 3, 4"));
  it("a lost piece whose cases are on no list → red", () => {
    vitest("only-first", ["test/grows.test.mjs#1/2"]);
    const rest = NAMES.filter(name => !name.includes("grows"));
    [1, 2].forEach(k => vitest(`rest${k}`, rest.map(name => `${name}#${k}/${FILES[name]!.cuts.length + 1}`)));
    const { code, output } = merge(["only-first", "rest1", "rest2", "piece3", "piece4", "piece5"]);
    expect([code, output.trim().split("\n").filter(l => !l.startsWith("passed "))]).toEqual([1, ["pieces of test/grows.test.mjs: expected 1 to 2, found 1"]]);
  }, TIMEOUT);
  it("a split file that is nowhere → red", () => red(merge([]), "pieces of test/grows.test.mjs: expected 1 to 2, found none"));
  it("a piece twice → red", () => red(merge([...ALL, "piece5"]), "pieces of test/kinds5.test.mjs: expected 1 to 5, found 1, 2, 3, 4, 5, 5"));
  it("a split file that ran whole → red", () => red(merge([...ALL, "unsplit"]), "pieces of test/grows.test.mjs: expected 1 to 2, found 1, 2, the whole file"));
  it.each([["another number of cases", "c,d", "collected different cases (3, 4)"], ["as many cases with another name", "d", "collected different cases (3, 3)"]])("%s on one machine → red", (_what, grown, reason) => {
    vitest("grown", ["test/grows.test.mjs#2/2"], true, { GROWN: grown });
    vitest("first", ["test/grows.test.mjs#1/2"]);
    red(merge(["first", "grown"]), `pieces of test/grows.test.mjs: ${reason}`);
  }, TIMEOUT);
  it("two pieces that don't meet → red", () => {
    red(merge(ALL, text => text.replace(/("pieces":5,)"from":0,"to":4/, '$1"from":1,"to":5')), "pieces of test/kinds5.test.mjs: 4 cases for 1 to 5, ");
  });
  it("a piece that reports fewer cases than it ran → red", () => {
    const drop = (text: string) => {
      const table = JSON.parse(text); // the report holds each value once and names it by its place
      const file = table.find((x: Record<string, string>) => x.type && x.tasks && table[Number(x.name)] === "test/grows.test.mjs");
      table[Number(file.tasks)].pop();
      return JSON.stringify(table);
    };
    red(merge(ALL, drop), "pieces of test/grows.test.mjs: 1 cases for 0 to 2, 1 cases for 2 to 3 of 3");
  });
});

describe("the packing", () => {
  const pack = (cwd: string, ...args: string[]) => spawnSync(process.execPath, ["scripts/ci/pack.mjs", ...args], { cwd, encoding: "utf8" });
  const lines = (cwd: string, part: string, count: string) => pack(cwd, part, count).stdout.trim().split("\n");
  it("the full run holds every entry once, and no part two pieces of one file", () => {
    const parts = [...Array.from({ length: MACHINES - ALONE }, (_, i) => String(i + 1)), "alone1", "alone2", "alone3"].map(part => lines(API, part, String(MACHINES - ALONE)));
    const { split } = JSON.parse(readFileSync(join(API, "scripts/ci/test-pieces.json"), "utf8")) as { split: Record<string, { cuts: number[] }> };
    for (const part of parts) expect(new Set(part.map(l => l.split("#")[0])).size).toBe(part.length);
    const all = parts.flat();
    expect(new Set(all).size).toBe(all.length);
    for (const [name, { cuts }] of Object.entries(split)) {
      expect(all.filter(l => l.split("#")[0] === name).sort()).toEqual([...cuts, 1].map((_, i) => `${name}#${i + 1}/${cuts.length + 1}`).sort());
    }
    const alone = JSON.parse(readFileSync(join(API, "scripts/ci/test-alone.json"), "utf8")) as string[];
    expect([...new Set(parts.slice(MACHINES - ALONE).flat().map(l => l.split("#")[0]!))].sort()).toEqual([...alone].sort());
  });
  it("more pieces than parts, or a split file that is gone → an error", () => {
    const dir = at("packing"), json = (name: string, value: unknown) => writeFileSync(join(dir, "scripts/ci", name), JSON.stringify(value));
    mkdirSync(join(dir, "test"), { recursive: true });
    cpSync(join(API, "scripts/ci/pack.mjs"), join(dir, "scripts/ci/pack.mjs"));
    for (const name of ["long", "short", "one", "two"]) writeFileSync(join(dir, `test/${name}.test.ts`), "");
    json("test-seconds.json", { "test/long.test.ts": 600, "test/short.test.ts": 100 });
    json("test-alone.json", ["test/one.test.ts", "test/two.test.ts"]);
    json("test-pieces.json", { split: { "test/long.test.ts": { cuts: [0.5], shares: [0.5, 0.5] } } });
    expect([lines(dir, "1", "2"), lines(dir, "2", "2")]).toEqual([["test/long.test.ts#1/2", "test/short.test.ts"], ["test/long.test.ts#2/2"]]);
    expect(pack(dir, "1", "1").stderr).toContain("test/long.test.ts has more pieces than there are parts");
    json("test-pieces.json", { split: { "test/gone.test.ts": { cuts: [0.5], shares: [0.5, 0.5] } } });
    expect(pack(dir, "1", "2").stderr).toContain("names files that are gone: test/gone.test.ts");
  });
});
