import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { generateControls, landedRows } from "../scripts/dyn-look/map-gen/generate";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { themeShapeLengths, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { themeLookSheet, LOOK_SCOPE } from "../src/public/leadgen/look/css";
import { planLookSave } from "../src/public/leadgen/look/save";
import { shownField } from "../src/public/leadgen/look/write-through";
import type { Looks } from "../src/public/leadgen/look/shape";

const design = getFunnelDesign(null);

// A matching CSS number on a few surfaces is insufficient. Check the theme
// variables consumed by the checkout, wheel, pop-up and toast players too.
function compare(control: string, shape: Record<string, string>, variable: string, length: string) {
  const id = "part-defaults/shapes/" + control;
  const { rows, faults } = generateControls([id], true);
  expect(faults).toEqual([]);
  const row = rows[0]!, value = Object.values(shape)[0]!;
  const current = { dyn: { shape } };
  const saved = planLookSave({ scope: "theme", targetId: "theme", current, rows, control: { id, value } });
  const looks = saved.looks as Looks;
  expect(shownField(row, {}, looks)?.stored).toBe(value);
  const old = dynThemeCss(null, undefined, current.dyn as ThemeRecord["dyn"]);
  const drawn = dynThemeCss(null, undefined, undefined, looks) + themeLookSheet(LOOK_SCOPE, { saved: looks }, design.breakpoints);
  expect(old).toContain(variable + ":" + length);
  expect(drawn).not.toContain(variable + ":" + length);
  expect(drawn).not.toBe(old);
}

it("68 holds named defaults while saving the role radii loses the inherited checkout radius", () => {
  for (const corners of ["square", "soft", "rounded", "round", "pill"]) {
    compare("corners", { corners }, "--lg-dyn-shape-radius", themeShapeLengths({ corners }, design).radius!);
  }
});

it("70 holds default border widths while a role save loses the inherited plan and toast stroke", () => {
  for (const border of ["none", "thin", "medium", "thick"]) {
    compare("borders", { border }, "--lg-dyn-shape-border-width", themeShapeLengths({ border }, design).borderWidth!);
  }
});

it("All landed settings regenerate from their proven family rules", () => {
  const ids = Object.entries(landedRows()).filter(([, proof]) => /^dyn-look-s0-(settings|variants|surfaces)\.test\.ts$/.test(proof.run))
    .map(([id]) => id);
  expect(ids).toContain("theme-frame/background/back-button/where");
  const { files, faults } = generateControls(ids);
  expect(faults).toEqual([]);
  for (const [path, generated] of files) expect(readFileSync(path, "utf8"), path).toBe(generated);
});
