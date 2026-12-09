import { describe, expect, it } from "vitest";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { module as libraryBox } from "../src/admin/leadgen/studio/library-box";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import { module as play } from "../src/admin/leadgen/studio/play";

const cases = [
  { stub: outline, key: "outline", region: "left" },
  { stub: addPart, key: "add-part", region: "left" },
  { stub: preview, key: "preview", region: "top" },
  { stub: play, key: "play", region: "top" },
];

describe("Studio module stubs", () => {
  it.each(cases)("$key exports an empty stub for the $region region", ({ stub, key, region }) => {
    expect(stub.key).toBe(key);
    expect(stub.region).toBe(region);
    expect(stub.html({} as never)).toBe("");
    expect(stub.css).toBe("");
    expect(stub.script).toBe("");
  });

  // contract fn-add-part "From the library", L2-06 (standing ruling 1)
  it("renders the library section search in the left region", () => {
    expect(libraryBox.key).toBe("library-box");
    expect(libraryBox.region).toBe("left");
    expect(libraryBox.html({} as never)).toContain('placeholder="Name, activity or vertical"');
  });

  it("exports five distinct module keys", () => {
    const keys = [...cases.map(({ stub }) => stub.key), libraryBox.key];
    expect(keys).toHaveLength(5);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
