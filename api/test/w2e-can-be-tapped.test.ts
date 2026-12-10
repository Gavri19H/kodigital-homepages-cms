import { readFileSync } from "node:fs";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-button";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynSectionFields } from "../src/public/leadgen/dynamic/registry";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

// W2-E (walk 07/10/11/13-16): the catalogue's Button › Action › "Can be tapped" → "When the answers
// on this screen are valid" writes the existing section timing { mode: "valid_answers" }.
const canBeTapped = "part-button/action/can-be-tapped";
const rows: { id: number; content_json: string; continue_timing_json?: string | null }[] =
  JSON.parse(readFileSync(new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url), "utf8"));
// Real stored section timings from the live walk page (thecontentandcareer.com/lg/walk, 2026-12-10).
const walkTimer = { mode: "timer", seconds: 8.5, fill: true };
const walkVisual = { mode: "visual" };

function section(timing?: unknown): Record<string, unknown> {
  const row = rows.find(item => item.id === 10)!;
  return { content: JSON.parse(row.content_json), ...(timing === undefined ? {} : { continue_timing: timing }) };
}
function unexpected(control: string): never {
  throw new Error(`Unexpected read of ${control}`);
}
function pick(record: Record<string, unknown>, option: string) {
  const state = load(record, { live: true });
  touch(state, canBeTapped);
  const result = collect(state, spec.bindings, control => control === canBeTapped ? option : unexpected(control), unexpected);
  return { ...result, record: result.record as Record<string, unknown> };
}

it("binds Can be tapped (no longer pending) with every catalogue option", () => {
  expect(spec.pending).not.toContain(canBeTapped);
  const binding = spec.bindings[canBeTapped];
  expect(binding).toMatchObject({ kind: "scalar", owner: "section", path: "continue_timing", absentOption: "Always" });
  const control = CATALOGUE.find(entry => entry.id === "part-button")!.controls
    .flatMap(function all(item): typeof item[] { return item.items ? item.items.flatMap(all) : [item]; })
    .find(item => item.id === canBeTapped)!;
  const mapped = binding!.kind === "scalar" ? binding!.valueMap!.map(item => item.option) : [];
  expect(["Always", ...mapped].sort()).toEqual(control.options!.map(option => option.label).sort());
  const problems = checkConformance({ catalogue: CATALOGUE.filter(entry => entry.id === "part-button"), specs: [spec], keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [] });
  expect(problems, formatProblems(problems)).toEqual([]);
});

it("an untouched save writes nothing on real stored timings", () => {
  for (const timing of [undefined, walkTimer, walkVisual]) {
    const record = section(timing);
    const original = JSON.stringify(record);
    expect(collect(load(record, { live: true }), spec.bindings, unexpected, unexpected)).toEqual({ record, paths: [], changed: false });
    expect(JSON.stringify(record)).toBe(original);
  }
});

it("writes the whole valid-answers timing, replacing a stored timer, and the section validator accepts it", () => {
  ensureDynamicRegistered();
  const field = dynSectionFields().find(item => item.key === "continue_timing")!;
  for (const timing of [undefined, walkTimer, walkVisual]) {
    const result = pick(section(timing), "When the answers on this screen are valid");
    expect(result.paths).toEqual(["continue_timing"]);
    expect(result.record.continue_timing).toEqual({ mode: "valid_answers" });
    expect(field.validate(result.record.continue_timing)).toEqual([]);
  }
  const part = pick(section(walkTimer), "When a part finishes");
  expect(part.record.continue_timing).toEqual({ mode: "visual", after: "unlock" });
  expect(field.validate(part.record.continue_timing)).toEqual([]);
});

it("Always removes the timing object instead of leaving a partial one", () => {
  const result = pick(section({ mode: "valid_answers" }), "Always");
  expect(result.paths).toEqual(["continue_timing"]);
  expect(result.record).not.toHaveProperty("continue_timing");
});
