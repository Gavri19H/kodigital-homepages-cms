import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import type { EntrySpecPart } from "../src/admin/leadgen/inspector/spec/offer-screens/shared";
import * as offerScreens from "../src/admin/leadgen/inspector/spec/screens-offers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const { spec } = offerScreens;
const fixture = new URL("./fixtures/fbc-9b-split-screens-offers.before.json", import.meta.url);
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);

function sortedKeys<T>(rows: Readonly<Record<string, T>>) {
  return Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a.localeCompare(b)));
}

function capture() {
  const liveSections: unknown[] = JSON.parse(readFileSync(liveCopy, "utf8"));
  expect(liveSections.length).toBeGreaterThan(0);
  const problems = checkConformance({
    catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections,
  }).filter(problem => problem.entry !== null && spec.entries.includes(problem.entry));
  problems.sort((a, b) => a.check - b.check
    || (a.entry ?? "").localeCompare(b.entry ?? "")
    || (a.control ?? "").localeCompare(b.control ?? "")
    || a.message.localeCompare(b.message));
  return {
    spec: {
      lane: spec.lane,
      entries: spec.entries,
      pending: spec.pending,
      bindings: sortedKeys(spec.bindings),
      pendingReasons: sortedKeys(spec.pendingReasons ?? {}),
    },
    problems,
  };
}

const writing = process.env.SPEC_SPLIT_WRITE === "1";
it.runIf(writing)("captures the original offer screen spec and conformance problems once", () => {
  expect(offerScreens).not.toHaveProperty("assembleOfferScreens");
  writeFileSync(fixture, JSON.stringify(capture(), null, 2) + "\n", { flag: "wx" });
});

it.runIf(process.env.SPEC_SPLIT_PROOF === "1")("matches the spec and conformance problems captured before the split", () => {
  expect(capture()).toStrictEqual(JSON.parse(readFileSync(fixture, "utf8")));
});

function emptyParts(): EntrySpecPart[] {
  return spec.entries.map(entry => ({ entry, bindings: {}, pendingReasons: {} }));
}

// Only the one-time capture runs against the original source, before the entry modules exist.
describe.skipIf(writing && !("assembleOfferScreens" in offerScreens))("offer screen assembly", () => {
  it("merges each entry module's own bindings and pending reasons in order", async () => {
    const parts = await Promise.all(spec.entries.map(async entry => {
      const { part }: { part: EntrySpecPart } = await import(`../src/admin/leadgen/inspector/spec/offer-screens/${entry}.ts`);
      expect(part.entry).toBe(entry);
      const covers = Object.values(part.bindings).flatMap(binding => binding.kind === "widget" ? binding.covers : []);
      for (const id of [...Object.keys(part.bindings), ...covers, ...Object.keys(part.pendingReasons)]) {
        expect(id.startsWith(entry + "/"), id).toBe(true);
      }
      return part;
    }));
    const bindings = Object.assign({}, ...parts.map(part => part.bindings));
    const pendingReasons = Object.assign({}, ...parts.map(part => part.pendingReasons));
    expect(spec.bindings).toStrictEqual(bindings);
    expect(spec.pendingReasons).toStrictEqual(pendingReasons);
    expect(Object.keys(spec.bindings)).toEqual(Object.keys(bindings));
    expect(Object.keys(spec.pendingReasons ?? {})).toEqual(Object.keys(pendingReasons));
  });

  it("rejects a reordered, missing or extra entry", () => {
    const parts = emptyParts();
    const last = parts.at(-1)!;
    expect(() => offerScreens.assembleOfferScreens([...parts].reverse())).toThrow(parts[0]!.entry);
    expect(() => offerScreens.assembleOfferScreens(parts.slice(0, -1))).toThrow(last.entry);
    expect(() => offerScreens.assembleOfferScreens([...parts, { ...last, entry: "scr-extra" }])).toThrow("scr-extra");
  });

  it("rejects a covered id repeated in another part's pending reasons", () => {
    const parts = emptyParts();
    const first = parts[0]!;
    const widgetId = first.entry + "/test/widget";
    const duplicate = first.entry + "/test/covered";
    first.bindings[widgetId] = { kind: "widget", widget: "build-checklist", covers: [widgetId, duplicate], owns: [] };
    parts[1]!.pendingReasons[duplicate] = "Pending";
    expect(() => offerScreens.assembleOfferScreens(parts)).toThrow("Duplicate offer screen control " + duplicate);
  });

  it.each(["binding", "widget cover", "pending reason"])("rejects an id from another entry used as a %s", site => {
    const parts = emptyParts();
    const first = parts[0]!;
    const foreign = parts[1]!.entry + "/test/foreign";
    if (site === "binding") {
      first.bindings[foreign] = { kind: "readonly", source: "check", describe: "Test" };
    } else if (site === "widget cover") {
      first.bindings[first.entry + "/test/widget"] = { kind: "widget", widget: "build-checklist", covers: [foreign], owns: [] };
    } else {
      first.pendingReasons[foreign] = "Pending";
    }
    expect(() => offerScreens.assembleOfferScreens(parts)).toThrow(foreign);
  });
});
