import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function source(path: string): string {
  return readFileSync(resolve(__dirname, "../..", path), "utf8");
}

export function suite(name: string): string {
  return source("test/dyn-look-" + name + ".test.ts");
}

// Report a sample in the failure line even when the entire matrix is missing.
export function requireNone(action: string, wrong: string[], expected: string) {
  if (wrong.length) {
    const sample = wrong.slice(0, 4).join(", ").replace(/\s+/g, " ").slice(0, 380);
    throw new Error(`${action} — saw ${wrong.length} (${sample}), expected ${expected}`);
  }
}
