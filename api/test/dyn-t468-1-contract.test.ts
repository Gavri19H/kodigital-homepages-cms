import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { std } from "../src/admin/leadgen/inspector/engine";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

describe("piece 1", () => {
  it("T468.1-6 P10:R7-454 collects copied sections unchanged and isolates each scalar edit", () => {
    const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
    const rows = JSON.parse(readFileSync(liveCopy, "utf8"));
    expect(new Set(rows.map((row: {id:number}) => row.id)).size).toBeGreaterThanOrEqual(50);
    const problems = checkConformance({ catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS,
      widgets: inspectorWidgets(), liveSections: rows }).filter(problem => problem.check === 7);
    console.info("T468.1-6 sections=%d collect failures=%d", rows.length, problems.length);
    expect(problems.map(p => p.message).slice(0, 3).join(" | ")).toBe("");
  }, 30000);

  it("T468.1-13 P10:R8-014 registers each eligible standard control exactly once, including widget rows", () => {
    const types = {
      "bars-chart":"Visual", contact:"Stack", cycle:"Visual", "get-app":"GetApp",
      "loading-steps":"LoadingSteps", name:"NameQuestion", "plan-stages":"PlanStages",
      rating:"Rating", reviews:"Reviews", "ring-loader":"Visual", scale:"Visual",
      story:"Story", timer:"Timer", "in-page-progress":"InPageProgress", "line-chart":"Visual"
    };
    for (const [part, type] of Object.entries(types)) {
      const entry = "part-" + part;
      const ids = (bindings: ReturnType<typeof std>, filter = false) =>
        Object.entries(bindings).flatMap(([id, b]) =>
          filter && b.kind === "scalar" && b.forTypes && !b.forTypes.includes(type) ? [] :
          b.kind === "widget" ? [...new Set([id, ...b.covers])] : [id]);
      const expected = ids(std(entry), true);
      const actual = SPEC_FILES.filter(s => s.entries.includes(entry)).flatMap(s => ids(s.bindings));
      expect.soft(expected.length, entry).toBeGreaterThan(0);
      const bad = expected.filter(id => actual.filter(x => x === id).length !== 1);
      expect.soft(bad.join(", "), entry + " standard claims missing or repeated").toBe("");
      console.info(entry, expected.length, "standard rows");
    }
  });
});
