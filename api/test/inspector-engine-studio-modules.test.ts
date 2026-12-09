import { describe, expect, it } from "vitest";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { module as libraryBox } from "../src/admin/leadgen/studio/library-box";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import { module as play } from "../src/admin/leadgen/studio/play";

const cases = [
  { mod: outline, key: "outline", region: "left", root: /^<section\b[^>]*\sclass="studio-outline"/ },
  { mod: addPart, key: "add-part", region: "left", root: /^<section\b[^>]*\sclass="studio-parts"/ },
  { mod: libraryBox, key: "library-box", region: "left" },
  { mod: preview, key: "preview", region: "top" },
  { mod: play, key: "play", region: "top" },
];

describe("Studio modules", () => {
  it.each(cases)("$key renders its expected output for the $region region", ({ mod, key, region, root }) => {
    expect(mod.key).toBe(key);
    expect(mod.region).toBe(region);
    const html = mod.html({ sectionPublicId: null, quoteId: null, live: false });
    if (root) {
      // contract Outline and Add Part module output, L1-39
      expect(html.trimStart()).toMatch(root);
      expect(mod.css.trim()).not.toBe("");
      expect(mod.script.trim()).not.toBe("");
    } else {
      expect(html).toBe("");
      expect(mod.css).toBe("");
      expect(mod.script).toBe("");
    }
  });

  it("exports five distinct module keys", () => {
    const keys = cases.map(({ mod }) => mod.key);
    expect(keys).toHaveLength(5);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
