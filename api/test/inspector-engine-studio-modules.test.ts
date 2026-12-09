import { describe, expect, it } from "vitest";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { module as libraryBox } from "../src/admin/leadgen/studio/library-box";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import { module as play } from "../src/admin/leadgen/studio/play";

const cases = [
  { stub: preview, key: "preview", region: "top" },
  { stub: play, key: "play", region: "top" },
];

describe("Studio module stubs", () => {
  it.each(cases.filter(({ stub }) => stub !== preview))("$key exports an empty stub for the $region region", ({ stub, key, region }) => {
    expect(stub.key).toBe(key);
    expect(stub.region).toBe(region);
    expect(stub.html({} as never)).toBe("");
    expect(stub.css).toBe("");
    expect(stub.script).toBe("");
  });

  // contract A12, L2-05
  it("mounts the funnel preview from the top region", () => {
    expect(preview.key).toBe("preview");
    expect(preview.region).toBe("top");
    expect(preview.html({} as never)).toContain("Preview in");
    expect(preview.css).toContain(".studio-preview-canvas");
    expect(preview.script).toContain("window.__LG_INSPECTOR__.module('preview'");
  });

  // contract L2-01/L2-02, standing ruling 1 (L2-INT2-1)
  it.each([
    { panel: outline, key: "outline" },
    { panel: addPart, key: "add-part" },
  ])("$key renders in the left region", ({ panel, key }) => {
    const ctx = { sectionPublicId: null, quoteId: null, live: false };
    expect(panel.key).toBe(key);
    expect(panel.region).toBe("left");
    expect(panel.html(ctx).trim()).not.toBe("");
  });

  // contract fn-add-part "From the library", L2-06 (standing ruling 1)
  it("renders the library section search in the left region", () => {
    expect(libraryBox.key).toBe("library-box");
    expect(libraryBox.region).toBe("left");
    expect(libraryBox.html({} as never)).toContain('placeholder="Name, activity or vertical"');
  });

  it("exports five distinct module keys", () => {
    const keys = [outline.key, addPart.key, ...cases.map(({ stub }) => stub.key), libraryBox.key];
    expect(keys).toHaveLength(5);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
