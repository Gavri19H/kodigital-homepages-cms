import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generateCatalogue } from "../scripts/inspector/spec-gen";
import { CATALOGUE, CATALOGUE_SHA } from "../src/admin/leadgen/inspector/catalogue.generated";
import { ENTRY_OWNER } from "../src/admin/leadgen/inspector/spec/index";
import type { CatalogueControl, CatalogueEntry } from "../src/admin/leadgen/inspector/types";

const apiDir = fileURLToPath(new URL("../", import.meta.url));
const specsDir = resolve(apiDir, "../../funnel-cms-plan/lanes/FINAL/catalogue/specs");
const shipped = join(apiDir, "src/admin/leadgen/inspector/catalogue.generated.ts");

function readable(dir: string): boolean {
  try { accessSync(dir, constants.R_OK | constants.X_OK); return true; }
  catch { return false; }
}

function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [control, ...flatten(control.items ?? [])]);
}

function assertCatalogue(entries: readonly CatalogueEntry[]): void {
  expect(entries).toHaveLength(101);
  expect(new Set(entries.map(e => e.id))).toEqual(new Set(Object.keys(ENTRY_OWNER)));
  const nodes = entries.flatMap(entry => {
    const controls = flatten(entry.controls);
    expect(controls.filter(c => !entry.tabs.includes(c.tab)).map(c => c.id)).toEqual([]);
    return controls;
  });
  expect(new Set(nodes.map(c => c.id)).size).toBe(nodes.length);
  const notes = nodes.filter(c => c.t === "note");
  // R5-A4: owner-approved "Circle side" row + its note on Choice and Multi-select (2026-12-10): +2 notes, +2 new controls.
  expect(notes).toHaveLength(879);
  expect(notes.every(c => c.id.split("/").at(-1)!.length <= 60)).toBe(true);
  expect(nodes.filter(c => c.t === "group")).toHaveLength(248);
  const controls = nodes.filter(c => c.t !== "group" && c.t !== "note");
  // W2-G: Ring loader "Ring" + Line chart "A dot travels along the line" / "Running value label": +3 new controls.
  // W2-J (C-8): Screen settings "Back button" (Theme / Hide on this screen): +1 new control (approved specs regenerated in R6-INT).
  expect(controls).toHaveLength(3389);
  expect(controls.filter(c => c.isNew)).toHaveLength(436);
  expect(controls.filter(c => c.label === "")).toHaveLength(58);
}

describe("shipped inspector catalogue", () => {
  it("contains every registered entry and all its controls in their declared tabs", () => {
    assertCatalogue(CATALOGUE);
  });

  it("preserves the Button's tabs, shared Advanced group, picture choices and per-option new flag", () => {
    const button = CATALOGUE.find(e => e.id === "part-button")!;
    expect(button.tabs).toEqual(["Content", "Style", "Animation", "Action"]);
    const controls = new Map(flatten(button.controls).map(c => [c.id, c]));
    expect(controls.get("part-button/content/advanced/part-id")).toMatchObject({
      label: "Part id", groupPath: ["Advanced"], drawn: "c_7f3a2c", suffix: "read-only",
    });
    // catalogue drawings ship (W0 review M5)
    expect(controls.get("part-button/style/look")?.options).toEqual([
      { label: "Filled", isNew: false, m: "m-bf" },
      { label: "Outline", isNew: false, m: "m-bo" },
      { label: "Soft", isNew: false, m: "m-bs" },
      { label: "Text link", isNew: false, m: "m-bl" },
    ]);
    expect(controls.get("part-button/action/can-be-tapped")?.options).toContainEqual({
      label: "When the answers on this screen are valid", isNew: true,
    });
  });

  it("numbers repeat ids in order and uses parent-list positions for unlabelled controls", () => {
    const colours = CATALOGUE.find(e => e.id === "theme-colours")!;
    expect(colours.controls.filter(c => c.label === "Brand and buttons").map(c => c.id)).toEqual([
      "theme-colours/main/brand-and-buttons", "theme-colours/main/brand-and-buttons-2",
    ]);
    function checkPositions(list: readonly CatalogueControl[]): void {
      list.forEach((c, index) => {
        if (c.label === "") expect(c.id.split("/").at(-1)).toBe(`${c.t}-${index + 1}`);
        if (c.items) checkPositions(c.items);
      });
    }
    for (const entry of CATALOGUE) {
      for (const tab of entry.tabs) checkPositions(entry.controls.filter(c => c.tab === tab));
    }
  });
});

function withCopy(run: (copy: string, out: string) => void): void {
  const temp = mkdtempSync(join(tmpdir(), "inspector-catalogue-"));
  try {
    const copy = join(temp, "specs");
    cpSync(specsDir, copy, { recursive: true });
    run(copy, join(temp, "catalogue.generated.ts"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function cli(copy: string, out: string, ...flags: string[]): void {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/inspector/spec-gen.ts", copy, "--out", out, ...flags],
    { cwd: apiDir, encoding: "utf8", stdio: "pipe" });
}

function changeLabel(file: string, before: string, after: string): void {
  const source = readFileSync(file, "utf8");
  const updated = source.replace(`label:'${before}'`, `label:'${after}'`);
  expect(updated).not.toBe(source);
  writeFileSync(file, updated);
}

describe.skipIf(!readable(specsDir))("approved catalogue sources", () => {
  it("reproduces the shipped bytes and hashes all nine chapters in load order", () => {
    const { entries, sha, text } = generateCatalogue(specsDir);
    assertCatalogue(entries);
    const chapters = readdirSync(specsDir).filter(f => f.endsWith(".js")).sort();
    expect(chapters).toHaveLength(9);
    const hash = createHash("sha256");
    for (const file of chapters) hash.update(readFileSync(join(specsDir, file)));
    expect(sha).toBe(hash.digest("hex"));
    expect(sha).toBe(CATALOGUE_SHA);
    expect(Buffer.from(text).equals(readFileSync(shipped))).toBe(true);
  });

  it("checks equal bytes and reports the first stale entry after one copied label changes", () => {
    withCopy((copy, out) => {
      cli(copy, out);
      const original = readFileSync(out);
      expect(original.equals(readFileSync(shipped))).toBe(true);
      cli(copy, out, "--check");
      changeLabel(join(copy, "00-sample.js"), "Label", "LABEL");
      const line = original.toString("utf8").split("\n").findIndex(s => s.includes('"id":"part-button"')) + 1;
      expect(() => cli(copy, out, "--check")).toThrow(expect.objectContaining({
        status: 1, stderr: expect.stringMatching(new RegExp(`stale at line ${line}\\n[\\s\\S]*"label":"LABEL"`)),
      }));
      expect(readFileSync(out).equals(original)).toBe(true);
    });
  });

  it("exits 1 and names an id that still collides after numbering", () => {
    withCopy((copy, out) => {
      changeLabel(join(copy, "40-theme.js"), "Success", "Brand and buttons 2");
      expect(() => cli(copy, out)).toThrow(expect.objectContaining({
        status: 1, stderr: expect.stringContaining('Duplicate catalogue id "theme-colours/main/brand-and-buttons-2"'),
      }));
    });
  });
});
