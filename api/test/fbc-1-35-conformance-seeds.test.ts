import { existsSync, readFileSync } from "node:fs";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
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

// contract part-car, L1-INT6-2. L3-36 lets the vehicle widget cover the row being tested as a scalar.
function withCarBinding(id: string, binding: ScalarBinding): SpecFile[] {
  return SPEC_FILES.map(spec => {
    if (!spec.entries.includes(car)) return spec;
    const bindings = { ...spec.bindings, [id]: binding };
    for (const [host, field] of Object.entries(bindings)) {
      if (field.kind === "widget" && field.covers.includes(id)) {
        const covers = field.covers.filter(covered => covered !== id);
        const rows = { ...field.config?.rows };
        delete rows[id];
        bindings[host] = { ...field, covers, ...(field.config?.rows && { config: { ...field.config, rows } }) };
      }
    }
    const pendingReasons = { ...spec.pendingReasons };
    delete pendingReasons[id];
    return { ...spec, bindings, pending: spec.pending.filter(key => key !== id), pendingReasons };
  });
}

function reportName(type: string): SpecFile[] {
  const binding = SPEC_FILES.find(file => file.entries.includes(car))?.bindings[nameId];
  if (binding?.kind !== "scalar") throw new Error("Expected the registered car report-name scalar.");
  return withCarBinding(nameId, { ...binding, forTypes: [type] });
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
  // contract part-car, L1-INT6-2. Every applicable scalar validated against this row can report its missing vehicle_asks.
  const problems = carProblems(reportName(type), [row]);
  const refusal = { check: 4, message: expect.stringContaining("invalid_vehicle_source at components[0].props.vehicle_asks on " + type) };
  expect(problems).toContainEqual(expect.objectContaining({ ...refusal, control: nameId }));
  for (const problem of problems) expect(problem, problem.control ?? car).toMatchObject(refusal);
});

it.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("accepts the car report name on the local section copy", () => {
  const rows: unknown[] = JSON.parse(readFileSync(liveCopy, "utf8"));
  expect(rows.length).toBeGreaterThan(0);
  expect(carProblems(SPEC_FILES, rows)).toEqual([]);
});
