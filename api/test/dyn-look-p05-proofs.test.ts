// P05: the two long proofs of the look map (dyn-look-p05-refile.test.ts, dyn-look-p05-asold.test.ts) are left out of the full
// test run (S0, REQUESTS "ANSWER to P05's question on GitHub's full test run"). This file is in it, so that no other file ever
// joins them unseen: what the full run leaves out is read from vitest itself, against the folder. It needs no setting and
// nothing from outside this repo. One row per kind of control through each proof follows here (point (a) of the same answer).
// Both proofs in full: P05_PROOFS=1 P05_STATE=<folder> P05_CLASSIFICATION=<file> npx vitest run <both files>
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { P05_PROOFS } from "../vitest.config";

const API = join(import.meta.dirname, ".."), REFILE = "test/dyn-look-p05-refile.test.ts", ASOLD = "test/dyn-look-p05-asold.test.ts";
/** vitest in a process of its own, with none of P05's settings but the given ones. */
const vitest = (args: string[], set: Record<string, string> = {}) => {
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(P05_|VITEST)/.test(k))), ...set };
  return spawnSync(process.execPath, [join(API, "node_modules/vitest/vitest.mjs"), ...args], { cwd: API, env, encoding: "utf8", maxBuffer: 1 << 28 });
};

describe("the full test run leaves out exactly the two long proofs", () => {
  /** The test files in the folder that a run of vitest does not have. */
  const leftOut = (set?: Record<string, string>) => {
    const run = vitest(["list", "--filesOnly", "--json"], set), at = run.stdout.indexOf("[");
    if (run.status !== 0 || at < 0) throw new Error(`vitest gave no list: ${run.stdout.slice(-500)}${run.stderr.slice(-1000)}`);
    const has = new Set((JSON.parse(run.stdout.slice(at)) as { file: string }[]).map(f => relative(API, f.file)));
    const all = readdirSync(join(API, "test"), { recursive: true, encoding: "utf8" }).filter(f => f.endsWith(".test.ts")).map(f => join("test", f));
    expect(all.length, "the folder was read").toBeGreaterThan(100);
    return all.filter(f => !has.has(f)).sort();
  };

  it("the list holds these two names and no other", () => expect([...P05_PROOFS].sort()).toEqual([ASOLD, REFILE]));
  it("without P05_PROOFS=1 vitest leaves out these two and nothing else", () => expect(leftOut()).toEqual([ASOLD, REFILE]), 120_000);
  it("with P05_PROOFS=1 it leaves out nothing", () => expect(leftOut({ P05_PROOFS: "1" })).toEqual([]), 120_000);
});
