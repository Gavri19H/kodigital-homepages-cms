import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const API = fileURLToPath(new URL("..", import.meta.url));

describe("CI inputs", () => {
  it("includes both I5 files and matches each available mission original byte for byte", () => {
    for (const name of ["rule-tests.txt", "i5-g1-unmapped.txt"]) {
      const copy = join(API, "src/public/leadgen/look", name);
      const original = join(API, "../../../interface", name);
      expect(existsSync(copy), copy).toBe(true);
      if (existsSync(original)) {
        expect(readFileSync(copy).equals(readFileSync(original)), name).toBe(true);
      }
    }
  });
});
