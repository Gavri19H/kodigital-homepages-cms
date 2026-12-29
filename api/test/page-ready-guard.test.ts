import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import baseline from "./fixed-waits.json";

const allowed: Record<string, number> = baseline;
function check(file: string, source: string) {
  const n = source.match(/\bwaitForTimeout(?:["']\s*\])?\s*(?:\?\.)?\s*\(/g)?.length ?? 0;
  const limit = allowed[file] ?? 0;
  if (n > limit) throw new Error(`${file} has ${n} fixed waits (allowed ${limit}), use ready()`);
}

it("keeps fixed waits within each file's budget", () => {
  const root = new URL("./", import.meta.url);
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (/\.[cm]?[jt]sx?$/.test(file)) check(file, readFileSync(new URL(file, root), "utf8"));
  }
});

it("rejects a planted wait in both a new file and an existing file", () => {
  const plant = "page." + "waitForTimeout" + "(1);";
  const [file, n] = Object.entries(allowed)[0]!;
  expect(() => check("planted.ts", plant)).toThrow("use ready()");
  expect(() => check(file, plant.repeat(n + 1))).toThrow("use ready()");
});
