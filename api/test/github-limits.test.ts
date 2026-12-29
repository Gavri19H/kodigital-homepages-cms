import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { longerLimits } from "./github-limits";

// Written in two pieces, or GitHub would lengthen the limits inside this text as well.
const probe = `import { afterAll, beforeAll, describe, expect, it, vi } from "vi${"test"}";
vi.mock("node:os", () => ({ hostname: () => "mocked" }));
import { hostname } from "node:os";
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
beforeAll(async () => { await wait(300); }, 200);
describe("limits", () => {
  it("plain", async () => { await wait(300); }, 200);
  it.each([1, 2])("each %i", async () => { await wait(300); }, 200);
  it.skipIf(false)("skipIf", async () => { await wait(300); }, 200);
  it("options", { timeout: 200 }, async () => { await wait(300); });
  it("mock", () => { expect(hostname()).toBe("mocked"); });
  it("hangs", async () => { await wait(1500); }, 200);
});
afterAll(async () => { await wait(300); }, 200);
`;
function run(github: boolean) {
  const file = `test/zz-limits-${github ? "on" : "off"}.test.ts`;
  writeFileSync(file, probe);
  try {
    const { GITHUB_ACTIONS: _, ...env } = process.env;
    const out = spawnSync("npx", ["vitest", "run", file, "--no-color"], { encoding: "utf8", env: { ...env, ...(github ? { GITHUB_ACTIONS: "true" } : {}) } });
    return (out.stdout + out.stderr).replace(/\x1b\[[0-9;]*m/g, "");
  } finally { rmSync(file, { force: true }); }
}
describe("three times the limit on GitHub, and only there", () => {
  it("on GitHub 300 ms fit a limit of 200, 1500 ms still don't", () => {
    const out = run(true);
    expect(/Tests\s+1 failed \| 6 passed/.test(out), out.slice(-1500)).toBe(true);
    expect(out).toContain("timed out in 600ms");
  }, 60_000);
  it("elsewhere the limit is the one written", () => {
    const out = run(false);
    expect(out).toContain("timed out in 200ms");
    expect(out).not.toContain("600ms");
  }, 60_000);
  it("no line moves, other names stay", () => {
    const s = 'import {\n  expect,\n  it as check,\n  type Mock,\n} from "vi' + 'test";\nconst a = 1;';
    const t = longerLimits(s);
    expect(t.split("\n").length).toBe(s.split("\n").length);
    expect(t).toContain("it as __check");
    expect(t).toContain("type Mock");
  });
});
