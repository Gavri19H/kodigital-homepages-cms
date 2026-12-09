import { existsSync, readFileSync } from "node:fs";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { std } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import type { ScalarBinding, SpecFile } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { VEHICLE_CARD_TYPES } from "../src/leadgen/vehicles/props";
import * as schema from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { vi.unstubAllGlobals(); });

const car = "part-car";
const nameId = car + "/action/name-in-reports";
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);

function carProblems(specs: readonly SpecFile[] = SPEC_FILES, liveSections: readonly unknown[] = []) {
  return checkConformance({ catalogue: CATALOGUE, specs, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections })
    .filter(problem => problem.entry === car);
}

// Keep the shipped vehicle widget and routes. Exercise a scalar even while its control is pending in the spec.
function withCarBinding(id: string, binding: ScalarBinding): SpecFile[] {
  return SPEC_FILES.map(spec => {
    if (!spec.entries.includes(car)) return spec;
    const pendingReasons = { ...spec.pendingReasons };
    delete pendingReasons[id];
    return { ...spec, bindings: { ...spec.bindings, [id]: binding }, pending: spec.pending.filter(key => key !== id), pendingReasons };
  });
}

function reportName(type?: string): SpecFile[] {
  const binding = std(car)[nameId];
  if (binding?.kind !== "scalar") throw new Error("Expected the standard car report-name binding.");
  return withCarBinding(nameId, type ? { ...binding, forTypes: [type] } : binding);
}

it("accepts the shipped car bindings without copied sections", () => {
  expect(carProblems()).toEqual([]);
});

it.each(["DropdownQuestion", "SearchableDropdownQuestion"])("validates the car report name on %s with the entry's tile defaults", type => {
  const validator = vi.spyOn(schema, "validateSectionContent");
  expect(carProblems(reportName(type))).toEqual([]);
  for (const props of [{ choice_source: "vehicle" }, { choice_source: "vehicle", vehicle_asks: "make" }]) {
    expect(validator).toHaveBeenCalledWith({ components: [expect.objectContaining({ type, question_key: "Car make", props })] });
  }
});

it.each([...VEHICLE_CARD_TYPES])("validates the selected featured makes on a %s car sample", type => {
  const specs = withCarBinding(car + "/content/featured-makes-shown-first-required", {
    kind: "scalar", owner: "part", path: "props.vehicle_featured_makes", key: "existing:props.vehicle_featured_makes",
    forTypes: [type], seed: { value: [448] },
  });
  expect(carProblems(specs)).toEqual([]);
});

it("keeps the selected Year above the tile's Make and reports its missing Make field", () => {
  const id = car + "/content/this-question-asks-for";
  const specs = withCarBinding(id, {
    kind: "scalar", owner: "part", path: "props.vehicle_asks", key: "existing:props.vehicle_asks",
    forTypes: ["DropdownQuestion"], valueMap: [
      { option: "Make", stored: "make" }, { option: "Year", stored: "year" }, { option: "Model", stored: "model" },
    ],
  });
  expect(carProblems(specs)).toEqual([expect.objectContaining({
    check: 4, control: id, message: expect.stringContaining("invalid_vehicle_source at components[0].props.vehicle_make_field"),
  })]);
});

it("reports missing vehicle_asks on a copied car question", () => {
  const type = "DropdownQuestion";
  const node = { type, question_id: "car", internal_field: "car_make", props: { choice_source: "vehicle" } };
  const row = { id: 1, content_json: JSON.stringify({ components: [node] }) };
  expect(carProblems(reportName(type), [row])).toEqual([expect.objectContaining({
    check: 4, control: nameId, message: expect.stringContaining("invalid_vehicle_source at components[0].props.vehicle_asks"),
  })]);
});

it.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("accepts the car report name on the local section copy", () => {
  const rows: unknown[] = JSON.parse(readFileSync(liveCopy, "utf8"));
  expect(rows.length).toBeGreaterThan(0);
  expect(carProblems(reportName(), rows)).toEqual([]);
});
