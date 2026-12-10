import { describe, expect, it } from "vitest";
import { buildEntryOwner, ENTRY_OWNER, SPEC_FILES, TYPE_MAPS } from "../src/admin/leadgen/inspector/spec/index";
import { typeMap as buttonTypes } from "../src/admin/leadgen/inspector/spec/parts-button";
import { typeMap as questionTypes } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { typeMap as contentTypes } from "../src/admin/leadgen/inspector/spec/parts-content";
import { typeMap as layoutTypes } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { typeMap as motionTypes } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { typeMap as offerTypes } from "../src/admin/leadgen/inspector/spec/parts-offers";
import type { SpecFile } from "../src/admin/leadgen/inspector/types";

describe("inspector spec registry", () => {
  it("lists all 12 files in the L1 table order", () => {
    expect(SPEC_FILES).toHaveLength(12);
    expect(SPEC_FILES.map(file => file.lane)).toEqual(["3", "3", "4", "4", "4", "8b", "2", "1", "6b", "10", "9a", "9b"]);
    // L4-15 moved part-divider into parts-content (L1-INT6-2)
    expect(SPEC_FILES.map(file => file.entries.length)).toEqual([1, 20, 12, 7, 15, 10, 6, 2, 1, 9, 6, 12]);
    expect(SPEC_FILES[2]!.entries).toContain("part-divider"); // contract part-divider, L1-INT6-2
  });

  it("assigns each of the 101 distinct entries to its file's lane", () => {
    const entries = SPEC_FILES.flatMap(file => file.entries);
    expect(entries).toHaveLength(101);
    expect(new Set(entries).size).toBe(101);
    expect(Object.keys(ENTRY_OWNER)).toHaveLength(101);
    for (const file of SPEC_FILES) {
      for (const entry of file.entries) {
        expect(ENTRY_OWNER[entry]).toBe(file.lane);
      }
    }
  });

  // contract part-plan-cards, L9a-36
  it("exposes the six parts type maps for entryForNode", () => {
    expect(TYPE_MAPS).toHaveLength(6);
    expect(TYPE_MAPS[0]).toBe(buttonTypes);
    expect(TYPE_MAPS[1]).toBe(questionTypes);
    expect(TYPE_MAPS[2]).toBe(contentTypes);
    expect(TYPE_MAPS[3]).toBe(layoutTypes);
    expect(TYPE_MAPS[4]).toBe(motionTypes);
    expect(TYPE_MAPS[5]).toBe(offerTypes);
  });

  it.each(["3", "4"] as const)("rejects a repeated entry from lanes 3 and %s", lane => {
    const files: SpecFile[] = [
      { lane: "3", entries: ["part-button"], bindings: {}, pending: [] },
      { lane, entries: ["part-button"], bindings: {}, pending: [] },
    ];
    expect(() => buildEntryOwner(files)).toThrow(/^Duplicate inspector entry "part-button"$/);
  });
});
