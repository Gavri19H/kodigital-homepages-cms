// P05 W01, W01c, OM-02: the draws-as-old proof must catch what it is there to catch. Each case plants ONE fault in one
// map row and asks the proof (test/helpers/dyn-look-p05-asold.ts) about that row; the same row without the fault passes.
// Rows are taken from the map by control id and changed here only: no map file is written.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";

interface Change { property: string; before: string; after: string; where: string }
interface Result {
  rows: { control: string; verdict: "proven" | "flagged" | "listed" | "refiled" | "unchanged"; changes: Change[] }[];
  red: string[]; p05_listed: number; p05_refiled: number;
}
interface Proof {
  proveRows(rows: readonly MapRow[]): Promise<Result>;
  editorLeg(rows: readonly MapRow[]): Promise<Result>;
  ratchetFaults(flagged: readonly string[], baseline: readonly string[]): string[];
  g1WithFile(file: string, rows: readonly MapRow[]): readonly string[];
  closeProof(): Promise<void>;
}
const TIMEOUT = 900_000, API = join(import.meta.dirname, ".."), HELPER = join(API, "test/helpers/dyn-look-p05-asold.ts");
const proof = async (): Promise<Proof> => {
  if (!existsSync(HELPER)) throw new Error("the draws-as-old proof is not built: test/helpers/dyn-look-p05-asold.ts");
  return import(HELPER) as Promise<Proof>;
};
afterAll(async () => { if (existsSync(HELPER)) await (await proof()).closeProof(); }, TIMEOUT);

const rowOf = (control: string): MapRow => {
  const row = MAP_ROWS.find(r => r.control === control);
  if (!row) throw new Error(`no map row ${control}`);
  return row;
};
/** The row as the map files hold a row that is not mapped yet. */
const unmapped = (row: MapRow) => ({ ...row, kind: "", role: "", look_kind: "", look: [], options: {}, why: "not mapped yet" }) as unknown as MapRow;
const verdicts = (r: Result) => r.rows.map(x => [x.control, x.verdict]);
/** `row` is the one red row of the run, with what differs. */
const expectFlagged = (r: Result, row: MapRow) => {
  expect(verdicts(r)).toEqual([[row.control, "flagged"]]);
  expect(r.rows[0]!.changes.length).toBeGreaterThan(0);
  for (const c of r.rows[0]!.changes) expect(c.before, c.property).not.toBe(c.after);
  expect(r.red).toHaveLength(1);
  expect(r.red[0]!.startsWith(row.control)).toBe(true);
};
const CORNERS = "part-choice/style/corners", BORDER = "part-email/style/border-colour", GUARDED = "part-headline/style/look", OPEN = "part-button/style/corners";

describe("W01: the proof flags a planted fault and passes the row without it", () => {
  it("two options swapped in one row → flagged", async () => {
    const { proveRows } = await proof(), row = rowOf(CORNERS), [a, ...rest] = Object.keys(row.options);
    const b = rest.find(k => JSON.stringify(row.options[k]) !== JSON.stringify(row.options[a!]))!;
    const good = await proveRows([row]);
    expect([verdicts(good), good.red]).toEqual([[[CORNERS, "proven"]], []]);
    expectFlagged(await proveRows([{ ...row, options: { ...row.options, [a!]: row.options[b]!, [b]: row.options[a!]! } }]), row);
  }, TIMEOUT);

  it("OM-02: a behaviour row that changes a colour, in a file outside the guarded ones → flagged", async () => {
    const { proveRows } = await proof(), row = rowOf(BORDER);
    expectFlagged(await proveRows([{ ...row, kind: "behaviour", look_kind: "", role: "", look: [], options: {}, why: "sets a value of the field" } as MapRow]), row);
  }, TIMEOUT);

  it("CRA-108: the headline's look filed as behaviour → flagged", async () => {
    const { proveRows } = await proof(), row = rowOf(GUARDED);
    expectFlagged(await proveRows([{ ...row, kind: "behaviour", look_kind: "", role: "", look: [], options: {}, why: "picks a headline style" } as MapRow]), row);
  }, TIMEOUT);

  it("a row whose old value and look value both draw nothing → red, never a pass", async () => {
    const { proveRows } = await proof(), row = rowOf(CORNERS), path = "props.dyn.p05_not_read";
    const planted = { ...row, options: Object.fromEntries(Object.keys(row.options).map(k => [k, {}])), look: [],
      binding: { ...row.binding, path, owns: undefined, valueMap: row.binding.valueMap.map(v => ({ ...v, path: "" })) } } as unknown as MapRow;
    const got = await proveRows([planted]);
    expect(got.rows.map(r => r.verdict)).not.toContain("proven");
    expect(got.red.map(line => line.startsWith(CORNERS))).toEqual([true]);
  }, TIMEOUT);

  it("an unmapped row → red in a guarded file, only counted in any other file", async () => {
    const { proveRows } = await proof();
    const guarded = await proveRows([unmapped(rowOf(CORNERS))]), open = await proveRows([unmapped(rowOf(OPEN))]);
    expect(guarded.red.map(line => line.startsWith(CORNERS))).toEqual([true]);
    expect([verdicts(open), open.red, open.p05_listed]).toEqual([[[OPEN, "listed"]], [], 1]);
  }, TIMEOUT);
});

describe("W01: the carried rows still flagged may only become fewer", () => {
  const baseline = ["part-a/style/x", "part-b/style/y"];
  it("the same rows, or fewer → pass", async () => {
    const { ratchetFaults } = await proof();
    expect([ratchetFaults(baseline, baseline), ratchetFaults(["part-b/style/y"], baseline), ratchetFaults([], baseline)]).toEqual([[], [], []]);
  });
  it("a row the baseline did not name → red, also when the count is not higher", async () => {
    const { ratchetFaults } = await proof(), faults = ratchetFaults(["part-a/style/x", "part-c/style/z"], baseline);
    expect(faults.join("\n")).toContain("part-c/style/z");
    expect(faults.join("\n")).not.toContain("part-a/style/x");
  });
  it("one above the baseline's count → red", async () => {
    const { ratchetFaults } = await proof();
    expect(ratchetFaults([...baseline, "part-c/style/z"], baseline).length).toBeGreaterThan(0);
    expect(ratchetFaults([...baseline, "part-a/style/x"], baseline).length, "a row counted twice").toBeGreaterThan(0);
  });
});

describe("W01: a map file joins the guarded list only when every row has a kind", () => {
  it("one row with an empty kind → refused, by file and control", async () => {
    const { g1WithFile } = await proof(), rows = MAP_ROWS.filter(r => r.entry === "part-button").map(r => ({ ...r, kind: r.kind || "behaviour" }) as MapRow);
    expect(g1WithFile("part-button", rows)).toContain("part-button");
    const one = rows.map(r => r.control === OPEN ? unmapped(r) : r);
    expect(() => g1WithFile("part-button", one)).toThrow(OPEN);
    expect(() => g1WithFile("part-button", one)).toThrow("part-button");
  });
});

describe("W01c: the editor leg", () => {
  it("a row whose control still writes the old field → flagged; one that writes its look → passes", async () => {
    const { editorLeg } = await proof(), row = rowOf(CORNERS);
    const old = MAP_ROWS.find(r => r.control === "part-choice/style/side-picture-width")!; // today it stores its old field
    expect(old.look).toEqual([]);
    expect(verdicts(await editorLeg([row]))).toEqual([[CORNERS, "proven"]]);
    const claimed = { ...old, kind: "look", look_kind: "value", role: "answer_picture", look: ["size.width"] } as unknown as MapRow;
    expectFlagged(await editorLeg([claimed]), old);
  }, TIMEOUT);
});

describe("W01: no browser is a failure, not a skip", () => {
  it("the parity file without Chromium → red", () => {
    const empty = mkdtempSync(join(tmpdir(), "p05-no-browser-"));
    try {
      const run = spawnSync(process.execPath, [join(API, "node_modules/vitest/vitest.mjs"), "run", "test/dyn-look-i5-parity.test.ts", "--maxWorkers=1", "-t", "draws as its old field|changes no look property"],
        { cwd: API, encoding: "utf8", timeout: 300_000, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: empty } });
      const failed = Number(/Tests .*?(\d+) failed/.exec(run.stdout.replace(/\u001b\[[0-9;]*m/g, ""))?.[1] ?? 0);
      expect([run.status, failed > 0], run.stdout.slice(-1500)).toEqual([1, true]);
    } finally { rmSync(empty, { recursive: true }); }
  }, 320_000);
});
