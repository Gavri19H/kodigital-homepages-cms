import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { std } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { assembleQuestionParts, QUESTION_TILES, spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { EntrySpecPart } from "../src/admin/leadgen/inspector/spec/questions/shared";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";

// Match the production validators used by inspector-engine-conformance.test.ts at spec import time.
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const fixture = new URL("./fixtures/fbc-3-split-parts-questions.before.json", import.meta.url);
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);

function sortedRows<T>(rows: Readonly<Record<string, T>>) {
  return Object.fromEntries(Object.keys(rows).sort().map(id => [id, rows[id]]));
}

function snapshotJson(): string {
  const liveSections: unknown[] = JSON.parse(readFileSync(liveCopy, "utf8"));
  expect(liveSections.length).toBeGreaterThan(0);
  const problems = checkConformance({ catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections })
    .filter(({ entry }) => entry !== null && spec.entries.includes(entry))
    .sort((a, b) => a.check - b.check
      || (a.entry ?? "").localeCompare(b.entry ?? "")
      || (a.control ?? "").localeCompare(b.control ?? "")
      || a.message.localeCompare(b.message));
  return JSON.stringify({
    spec: {
      lane: spec.lane, entries: spec.entries, pending: spec.pending,
      bindings: sortedRows(spec.bindings), pendingReasons: sortedRows(spec.pendingReasons ?? {}),
    },
    typeMapKeys: Object.keys(typeMap),
    typeMap,
    questionTiles: QUESTION_TILES,
    problems,
  }, null, 2) + "\n";
}

it.runIf(process.env.SPEC_SPLIT_WRITE === "1")("captures the original question spec once", () => {
  writeFileSync(fixture, snapshotJson(), { flag: "wx" });
});

it.runIf(process.env.SPEC_SPLIT_PROOF === "1")("matches the question spec, ordered type map, tiles and conformance before the split", () => {
  expect(JSON.parse(snapshotJson())).toStrictEqual(JSON.parse(readFileSync(fixture, "utf8")));
});

function emptyParts(): EntrySpecPart[] {
  return spec.entries.map(entry => ({ entry, bindings: {}, pendingReasons: {}, typeMap: {} }));
}

it("assembles the entry files with only their own controls, reasons, type rows and standard report names", async () => {
  const bindings: Record<string, Binding> = {};
  const reasons: Record<string, string> = {};
  const owners = new Set<string>();
  for (const entry of spec.entries) {
    const { part }: { part: EntrySpecPart } = await import(`../src/admin/leadgen/inspector/spec/questions/${entry}.ts`);
    expect(part.entry).toBe(entry);
    const ids = new Set([...Object.keys(part.bindings), ...Object.keys(part.pendingReasons)]);
    for (const binding of Object.values(part.bindings)) {
      if (binding.kind === "widget") for (const id of binding.covers) ids.add(id);
    }
    for (const id of ids) {
      expect(id.startsWith(entry + "/"), id).toBe(true);
      expect(owners.has(id), id).toBe(false);
      owners.add(id);
    }
    for (const [type, destination] of Object.entries(part.typeMap)) {
      expect(destination, type).toBe(entry);
      expect(typeMap[type], type).toBe(entry);
    }
    Object.assign(bindings, part.bindings);
    Object.assign(reasons, part.pendingReasons);
    const id = entry + "/action/name-in-reports";
    const reportName = std(entry)[id];
    if (!ids.has(id) && reportName) bindings[id] = reportName;
  }
  expect(spec.bindings).toStrictEqual(bindings);
  expect(spec.pendingReasons).toStrictEqual(reasons);
});

it("rejects a control claimed by two parts", () => {
  const parts = emptyParts();
  const id = "part-choice/content/answers";
  parts[0]!.bindings[id] = { kind: "widget", widget: "answers-table", covers: [id], owns: ["choices"] };
  parts[1]!.pendingReasons[id] = "Already owned by Choice.";
  expect(() => assembleQuestionParts(parts)).toThrow(/duplicate.*part-choice\/content\/answers/i);
});

it.each(["binding", "widget cover", "pending reason"] as const)("rejects a %s id from another entry", row => {
  const parts = emptyParts();
  const choice = parts[0]!;
  const foreign = "part-picture-answers/content/answers";
  if (row === "binding") choice.bindings[foreign] = { kind: "action", action: "look-apply" };
  if (row === "widget cover") {
    const id = "part-choice/content/answers";
    choice.bindings[id] = { kind: "widget", widget: "answers-table", covers: [id, foreign], owns: ["choices"] };
  }
  if (row === "pending reason") choice.pendingReasons[foreign] = "Another entry owns this row.";
  expect(() => assembleQuestionParts(parts)).toThrow(foreign);
});

it("rejects a type map row that routes to another entry", () => {
  const parts = emptyParts();
  parts[0]!.typeMap.IconCardAnswerGrid = "part-dropdown";
  expect(() => assembleQuestionParts(parts)).toThrow("IconCardAnswerGrid");
});

it("identifies swapped, missing and extra entry modules", () => {
  const parts = emptyParts();
  expect(() => assembleQuestionParts([parts[1]!, parts[0]!, ...parts.slice(2)])).toThrow(/part-choice|part-picture-answers/);
  expect(() => assembleQuestionParts(parts.slice(0, -1))).toThrow("part-contact");
  expect(() => assembleQuestionParts([...parts, { ...parts[0]!, entry: "part-extra" }])).toThrow("part-extra");
});

it("keeps report names owned by a part, including widget coverage and pending reasons", () => {
  const parts = emptyParts();
  const explicit = "part-choice/action/name-in-reports";
  const covered = "part-picture-answers/action/name-in-reports";
  const pending = "part-multi-select/action/name-in-reports";
  parts[0]!.bindings[explicit] = { kind: "action", action: "look-apply" };
  const answers = "part-picture-answers/content/answers";
  parts[1]!.bindings[answers] = { kind: "widget", widget: "answers-table", covers: [answers, covered], owns: ["choices"] };
  parts[2]!.pendingReasons[pending] = "Waiting for a binding.";
  const { bindings } = assembleQuestionParts(parts);
  expect(bindings[explicit]).toEqual(parts[0]!.bindings[explicit]);
  expect(bindings[covered]).toBeUndefined();
  expect(bindings[pending]).toBeUndefined();
});
