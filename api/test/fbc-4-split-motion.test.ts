import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import type { EntrySpecPart } from "../src/admin/leadgen/inspector/spec/motion/shared";
import * as motion from "../src/admin/leadgen/inspector/spec/parts-motion";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const fixture = new URL("./fixtures/fbc-4-split-parts-motion.before.json", import.meta.url);
const sections = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const writeBefore = process.env.SPEC_SPLIT_WRITE === "1";

function sortedRows<T>(rows: Readonly<Record<string, T>>) {
  return Object.fromEntries(Object.keys(rows).sort().map(key => [key, rows[key]]));
}

function snapshot() {
  const { lane, entries, pending, bindings, pendingReasons } = motion.spec;
  const liveSections: unknown[] = JSON.parse(readFileSync(sections, "utf8"));
  expect(liveSections.length).toBeGreaterThan(0);
  const problems = checkConformance({
    catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections,
  }).filter(problem => problem.entry !== null && entries.includes(problem.entry))
    .sort((a, b) => a.check - b.check
      || (a.entry ?? "").localeCompare(b.entry ?? "")
      || (a.control ?? "").localeCompare(b.control ?? "")
      || a.message.localeCompare(b.message));
  return {
    spec: { lane, entries, pending, bindings: sortedRows(bindings), pendingReasons: sortedRows(pendingReasons ?? {}) },
    typeMapKeys: Object.keys(motion.typeMap),
    typeMap: motion.typeMap,
    problems,
  };
}

it.runIf(writeBefore)("captures the original motion spec and conformance results once", () => {
  expect("assembleMotionParts" in motion).toBe(false);
  writeFileSync(fixture, JSON.stringify(snapshot(), null, 2) + "\n", { flag: "wx" });
});

it.runIf(process.env.SPEC_SPLIT_PROOF === "1")("matches the original motion spec and conformance results", () => {
  expect(snapshot()).toStrictEqual(JSON.parse(readFileSync(fixture, "utf8")));
});

// The one-time capture runs before the entry modules exist.
describe.skipIf(writeBefore && !("assembleMotionParts" in motion))("motion entry modules", () => {
  function testParts(changes: Record<string, Partial<EntrySpecPart>> = {}): EntrySpecPart[] {
    return motion.spec.entries.map(entry => ({ entry, bindings: {}, pendingReasons: {}, typeMap: {}, ...changes[entry] }));
  }

  it("keeps each module's rows with its entry and merges all rows in entry order", async () => {
    const parts = await Promise.all(motion.spec.entries.map(async entry => {
      const module: { part: EntrySpecPart } = await import(`../src/admin/leadgen/inspector/spec/motion/${entry}.ts`);
      return module.part;
    }));
    expect(parts.map(part => part.entry)).toEqual(motion.spec.entries);
    const seen = new Set<string>();
    for (const part of parts) {
      const ids = [...Object.keys(part.bindings), ...Object.keys(part.pendingReasons)];
      for (const binding of Object.values(part.bindings)) {
        if (binding.kind === "widget") ids.push(...binding.covers);
      }
      for (const id of new Set(ids)) {
        expect(id.startsWith(part.entry + "/"), id).toBe(true);
        expect(seen.has(id), id).toBe(false);
        seen.add(id);
      }
      for (const [key, target] of Object.entries(part.typeMap)) expect(target, key).toBe(part.entry);
    }
    expect(motion.spec.bindings).toEqual(Object.assign({}, ...parts.map(part => part.bindings)));
    expect(motion.spec.pendingReasons).toEqual(Object.assign({}, ...parts.map(part => part.pendingReasons)));
    const types = Object.assign({}, ...parts.map(part => part.typeMap));
    expect(motion.typeMap).toEqual(types);
    expect(Object.keys(motion.typeMap)).toEqual(Object.keys(types));
  });

  const ring = "part-ring-loader";
  const line = "part-line-chart";
  const fills = ring + "/content/fills";
  const startsAt = line + "/content/starts-at";
  const widget = { kind: "widget", widget: "advanced", covers: [fills], owns: [] } as const;

  it("allows a widget to cover its own id and rejects the same id in another part", () => {
    const parts = testParts({ [ring]: { bindings: { [fills]: widget } } });
    expect(() => motion.assembleMotionParts(parts)).not.toThrow();
    parts.find(part => part.entry === line)!.pendingReasons[fills] = "Pending";
    expect(() => motion.assembleMotionParts(parts)).toThrow(`Duplicate motion control "${fills}"`);
  });

  const foreignRows: [string, Partial<EntrySpecPart>][] = [
    ["binding", { bindings: { [fills]: { kind: "action", action: "raw-view" } } }],
    ["widget cover", { bindings: { [startsAt]: widget } }],
    ["pending reason", { pendingReasons: { [fills]: "Pending" } }],
  ];
  it.each(foreignRows)("rejects a foreign %s id", (_kind, rows) => {
    expect(() => motion.assembleMotionParts(testParts({ [line]: rows }))).toThrow(fills);
  });

  it("rejects a type-map row pointing to a different entry", () => {
    const parts = testParts({ [ring]: { typeMap: { "Visual:line": line } } });
    expect(() => motion.assembleMotionParts(parts)).toThrow("Visual:line");
  });

  it("names missing, extra and out-of-order entries", () => {
    const parts = testParts();
    expect(() => motion.assembleMotionParts(parts.slice(0, -1))).toThrow(parts.at(-1)!.entry);
    expect(() => motion.assembleMotionParts([...parts, parts[0]!])).toThrow(parts[0]!.entry);
    expect(() => motion.assembleMotionParts([...parts].reverse())).toThrow(parts[0]!.entry);
  });
});
